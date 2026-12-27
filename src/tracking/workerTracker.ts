import type { HandLandmarkerResult } from '@mediapipe/tasks-vision';
import type { Config } from '../config';
import { HandAudit } from './handAudit';
import type { HandTracker } from './handTracker';
import { DetectorBudget, TwoHandBudget } from './mobileDetectorInput';
import { StillHandCadence } from './stillHandCadence';
import type { HandFrame } from './types';
import { WorkerTimings } from './workerTimings';

const REDMI_EDGE = 384;

// Unlike the paired-hand budget, this includes discovery and rejected frames.
// A slow scene can otherwise spend every scan at full resolution without ever
// producing a valid pair. Keep the field of view and both detectors intact.
class LitePressure {
  private score = 0;
  private fast = 0;
  private reducedSince?: number;
  private slowTracked = 0;

  constructor(private readonly single: boolean) {}

  record(age: number, hands: number, now: number) {
    if (this.reducedSince === undefined) {
      // The solo graph can spend less on copying and input conversion before
      // repeated 120 ms misses. An isolated spike must not resize the graph.
      const busy = this.single ? 105 : 145;
      this.score = Math.max(0, this.score + (age > 250 ? 2 : age > busy ? 1 : -1));
      if (this.score >= (this.single ? 4 : 6)) this.reducedSince = now;
      return;
    }
    // Reduce input a second step only when an acquired solo hand remains
    // slow at 320. Search, including expired replies, gets detail back at
    // once. Keep a stable edge while tracking to avoid repeated resizes.
    if (this.single) {
      if (!hands) this.slowTracked = 0;
      else if (this.slowTracked < 4) this.slowTracked = age > 105 ? this.slowTracked + 1 : 0;
    }
    this.fast = age < (this.single ? 70 : 90) ? this.fast + 1 : 0;
    // Retry high detail during a prolonged search even under sustained
    // pressure. A fresh streak is required to downshift after each recovery.
    if (this.fast >= 24 || (!hands && now - this.reducedSince >= 4000)) {
      this.score = this.fast = this.slowTracked = 0;
      this.reducedSince = undefined;
    }
  }

  get edge() {
    if (this.reducedSince === undefined) return undefined;
    return this.slowTracked >= 4 ? 256 : 320;
  }
}

export function useHandWorker(ua: string, search: string) {
  const params = new URLSearchParams(search);
  return /Android/i.test(ua) && !params.has('handDelegate') && ['cpu', 'gpu', 'auto'].includes(params.get('handWorker') ?? '')
    && typeof Worker !== 'undefined' && typeof createImageBitmap === 'function' && typeof OffscreenCanvas !== 'undefined';
}

/** One frame in flight at a time. Camera images stay local and a busy detector
 * skips to fresh input rather than accumulating video frames behind a queue. */
export async function createWorkerTracker(
  cfg: Config['tracking'], engine: { loader: Blob; binary: Blob; wasm?: string }, model: ArrayBuffer,
  convert: (result: HandLandmarkerResult, t: number) => HandFrame, signal?: AbortSignal,
  delegate: HandTracker['delegate'] = 'CPU',
  observe?: (start: number, end: number, positive: boolean) => void,
  redmi = false,
  startupDeadline?: number,
  adaptTwoHands = false,
  isLite = false,
): Promise<HandTracker> {
  signal?.throwIfAborted();
  const worker = new Worker(new URL('./hand.worker.ts', import.meta.url), { name: 'mobile-hand' });
  const edge = redmi ? REDMI_EDGE : undefined;
  let disposed = false;
  let stopRun = () => {};
  function dispose() {
    if (disposed) return;
    disposed = true;
    stopRun();
    signal?.removeEventListener('abort', dispose);
    worker.terminate();
  }
  try {
    await new Promise<void>((resolve, reject) => {
      const abort = () => reject(signal?.reason);
      const limit = delegate === 'GPU' ? 15_000 : 6000;
      const startupMs = startupDeadline === undefined ? limit : Math.min(limit, startupDeadline - performance.now());
      if (startupMs <= 0) return reject(new Error('Hand worker startup timeout'));
      const timer = setTimeout(() => reject(new Error('Hand worker startup timeout')), startupMs);
      signal?.addEventListener('abort', abort, { once: true });
      stopRun = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      };
      worker.onerror = e => { e.preventDefault(); reject(new Error(e.message)); };
      worker.onmessage = ({ data }) => {
        if (!data?.ready) return reject(new Error(data?.error ?? 'Hand worker unavailable'));
        if (isLite && delegate === 'GPU' &&
            (data.modelKind !== 'lite' || data.delegate !== 'GPU' || data.warmed !== true)) {
          return reject(new Error('Unverified Lite GPU warm-up'));
        }
        resolve();
      };
      const adaptiveSolo = redmi && adaptTwoHands && cfg.numHands === 2 && delegate === 'CPU';
      worker.postMessage({ cfg, ...engine, model, modelKind: isLite ? 'lite' : 'full', delegate, edge, adaptiveSolo });
    });
    stopRun();
    signal?.throwIfAborted();
    signal?.addEventListener('abort', dispose, { once: true });
  } catch (e) {
    dispose();
    throw e;
  }

  return {
    delegate,
    dispose,
    run(video, onFrame, onFatal) {
      if (disposed) throw new Error('Disposed worker');
      stopRun();
      let stopped = false, busy = false, lastMedia = -1, lastTs = 0;
      // Keep only the newest camera timestamp, never a queue of camera images.
      let latestMedia = -1, latestAt = -Infinity;
      let callback: number;
      let watchdog: ReturnType<typeof setTimeout>;
      const timings = WorkerTimings.forDashboard(cfg.numHands, delegate, engine.wasm);
      const audit = HandAudit.start(isLite);
      const freshLite = redmi && isLite && delegate === 'CPU';
      const soloLite = freshLite && cfg.numHands === 1;
      const pressure = freshLite ? new LitePressure(soloLite) : undefined;
      let reuseMs = 50;
      let invalid = 0;
      let prepMs = 0, didReplace = false;
      // Stage durations use the main clock except for the worker's own
      // detection duration. The residual includes both message hops and
      // main-thread contention. No attempt to infer sensor exposure time.
      function costs(end: number, ms?: number) {
        const inferenceMs = ms !== undefined && Number.isFinite(ms) && ms >= 0 ? ms : null;
        const dispatchMs = inferenceMs === null ? null : Math.max(0, end - postedAt - inferenceMs);
        return { prepMs, copyMs, inferenceMs, dispatchMs, edge: bitmapEdge, replaced: didReplace };
      }
      let copyMs = 0, postedAt = 0, bitmapEdge = 0;
      const budget = redmi ? undefined : new DetectorBudget();
      const twoHandBudget = redmi && adaptTwoHands && cfg.numHands === 2 ? new TwoHandBudget(isLite) : undefined;
      // Only the dimensions are reusable. Never cache the actual camera bitmap.
      let width = 0, height = 0, target = 0;
      let resize: ImageBitmapOptions | undefined;
      let cadence = redmi ? new StillHandCadence(isLite) : undefined;
      const videoClock = typeof video.requestVideoFrameCallback === 'function';
      const stop = () => {
        if (stopped) return;
        stopped = true;
        cadence = undefined;
        timings?.clear();
        audit?.clear();
        clearTimeout(watchdog);
        if (videoClock) video.cancelVideoFrameCallback(callback);
        else cancelAnimationFrame(callback);
      };
      stopRun = stop;
      const fail = (error: unknown) => {
        if (stopped) return;
        stop();
        onFatal(error);
      };
      worker.onerror = e => fail(new Error(e.message));
      worker.onmessage = ({ data }) => {
        if (stopped) return;
        if (data.error) return fail(new Error(data.error));
        if (data.t !== lastTs || !busy) return;
        clearTimeout(watchdog);
        busy = false;
        if (document.hidden) return;
        try {
          // Do not act on gestures delayed by a long stall or suspension.
          if (isLite) {
            if (!validLiteResult(data.result, cfg.numHands)) {
              if (++invalid >= 3) return fail(new Error('Malformed Lite tracking results'));
              const lost = { t: data.t, hands: [] };
              const now = performance.now();
              audit?.begin(lost, Array.isArray(data.result?.landmarks) ? data.result.landmarks.length : null, now, 'malformed', costs(now, data.ms));
              onFrame(lost, 0);
              audit?.finish();
              return;
            }
            invalid = 0;
          }
          const end = performance.now();
          const age = end - data.t;
          timings?.record(copyMs, postedAt, end, data.ms, bitmapEdge, data.result?.landmarks?.length === 2, age, data.detectorHands);
          budget?.record(age);
          const frame = age > 250 ? { t: data.t, hands: [] } : convert(data.result, data.t);
          twoHandBudget?.record(age, frame.hands.length, end, delegate === 'CPU' ? data.ms : 0);
          pressure?.record(age, frame.hands.length, end);
          observe?.(data.t, end, frame.hands.length > 0);
          // Do not delay a second-hand scan after a quick solo reply.
          cadence?.record(frame, !!twoHandBudget && delegate === 'CPU' && data.detectorHands === 1);
          if (stopped) return;
          // Snapshot diagnostics before the next copy changes its timing.
          audit?.begin(frame, data.result?.landmarks?.length ?? null, end, age > 250 ? 'expired' : 'ok', costs(end, data.ms));
          // On Lite, also overlap the next camera copy with HUD work during
          // pointing, fist and rediscovery. Only one detector runs at a time.
          const eager = freshLite || (redmi && frame.hands.length === 2);
          if (eager) sampleLatest();
          if (!stopped) {
            onFrame(frame, data.ms);
            audit?.finish();
          }
          if (!eager) sampleLatest();
        } catch (e) { fail(e); }
      };
      function sampleLatest() {
        if (redmi && performance.now() - latestAt <= reuseMs) void submit(latestMedia);
      }
      function schedule() {
        callback = videoClock ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
      }
      function tick(_now: number, meta?: VideoFrameCallbackMetadata) {
        if (stopped) return;
        try {
          schedule();
          const media = meta?.mediaTime ?? video.currentTime;
          if (media !== latestMedia) {
            const now = performance.now();
            if (soloLite && meta) {
              // A callback queued behind a busy renderer can look new even
              // though the compositor presented its frame much earlier.
              // Discount that delay from eager reuse only. Keep the audit
              // timestamps and the next direct camera tick unchanged.
              const period = (media - latestMedia) * 1000;
              const fastCamera = period >= 25 && period <= 45;
              const steady = Math.abs(now - latestAt - period) <= 8;
              const reduced = pressure?.edge !== undefined;
              const delay = now - meta.presentationTime;
              const lag = delay >= 0 && delay <= 250 ? delay : 0;
              // Media timestamps still indicate fast capture when callbacks
              // jitter. Retain the 50 ms fallback for slow cameras and gaps.
              reuseMs = fastCamera && (reduced || steady)
                ? (reduced ? 12 : period - 8) - lag : 50;
            }
            latestAt = now;
            latestMedia = media;
          }
          // A busy frame only updates the timestamp. Avoid allocating
          // a no-op Promise for every skipped camera tick during inference.
          if (!busy) void submit(media);
        } catch (e) { fail(e); }
      }
      async function submit(media: number, replaced = false) {
        try {
          if (stopped || busy || document.hidden || video.readyState < 2 || media === lastMedia) return;
          const now = performance.now();
          if (cadence && !cadence.ready(now)) return;
          const w = video.videoWidth, h = video.videoHeight;
          if (!w || !h) return;
          const limit = pressure?.edge ?? budget?.edge ?? twoHandBudget?.edge ?? REDMI_EDGE;
          if (w !== width || h !== height || limit !== target) {
            width = w;
            height = h;
            target = limit;
            const scale = limit / Math.max(w, h);
            resize = scale < 1 ? {
              resizeWidth: Math.max(1, Math.round(w * scale)), resizeHeight: Math.max(1, Math.round(h * scale)),
            } : undefined;
          }
          lastMedia = media;
          busy = true;
          lastTs = Math.max(lastTs + 1, now);
          watchdog = setTimeout(() => fail(new Error('Hand worker stalled')), 3000);
          const copyStart = timings || audit ? performance.now() : 0;
          if (audit) {
            prepMs = Math.max(0, copyStart - latestAt);
            didReplace = replaced;
          }
          const bitmap = await createImageBitmap(video, resize);
          if (stopped || document.hidden) {
            bitmap.close();
            clearTimeout(watchdog);
            busy = false;
            return;
          }
          const copiedAt = performance.now();
          if (timings || audit) {
            copyMs = copiedAt - copyStart;
            bitmapEdge = Math.max(bitmap.width, bitmap.height);
          }
          if (redmi && copiedAt - lastTs > 250) {
            // Delivery already missed the gesture deadline. Discard locally
            // and release any held gesture without paying for stale inference.
            bitmap.close();
            clearTimeout(watchdog);
            busy = false;
            const lost = { t: lastTs, hands: [] };
            twoHandBudget?.record(copiedAt - lastTs, 0, copiedAt);
            pressure?.record(copiedAt - lastTs, 0, copiedAt);
            cadence?.record(lost);
            audit?.begin(lost, null, null, 'copy-timeout', costs(copiedAt));
            onFrame(lost, 0);
            audit?.finish();
            sampleLatest();
            return;
          }
          // A long asynchronous copy can consume most of the latency
          // budget. Replace it once if a fresh frame arrived meanwhile.
          // Never retry in a loop when the camera outruns bitmap creation.
          // A superseded Lite copy older than a 24 Hz video interval
          // leaves little headroom for detection during a slow render.
          const copyBudget = soloLite && pressure?.edge ? 30 : freshLite ? 42 : 100;
          if (redmi && (freshLite || cfg.numHands === 2) && !replaced && copiedAt - lastTs > copyBudget
            && latestMedia !== media && copiedAt - latestAt <= reuseMs && video.readyState >= 2
            && video.videoWidth && video.videoHeight) {
            bitmap.close();
            clearTimeout(watchdog);
            busy = false;
            void submit(latestMedia, true);
            return;
          }
          if (timings || audit) postedAt = copiedAt;
          try { worker.postMessage({ bitmap, t: lastTs }, [bitmap]); }
          catch (e) { bitmap.close(); throw e; }
        } catch (e) { fail(e); }
      }
      schedule();
      return stop;
    },
  };
}

// An empty scene is valid. Never feed a partial skeleton to gesture consumers.
function validLiteResult(result: HandLandmarkerResult, max: number) {
  if (!Array.isArray(result?.landmarks) || !Array.isArray(result.handedness) ||
      result.landmarks.length > max || result.landmarks.length !== result.handedness.length) return false;
  for (let i = 0; i < result.landmarks.length; i++) {
    const points = result.landmarks[i], side = result.handedness[i]?.[0];
    if (!Array.isArray(points) || points.length !== 21 || !Number.isFinite(side?.score) ||
        side.score < 0 || side.score > 1 || (side.categoryName !== 'Left' && side.categoryName !== 'Right')) return false;
    for (const p of points) {
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return false;
    }
  }
  return true;
}
