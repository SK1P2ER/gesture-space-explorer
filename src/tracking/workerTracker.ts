import type { HandLandmarkerResult } from '@mediapipe/tasks-vision';
import type { Config } from '../config';
import type { HandTracker } from './handTracker';
import { DetectorBudget } from './mobileDetectorInput';
import { StillHandCadence } from './stillHandCadence';
import type { HandFrame } from './types';
import { WorkerTimings } from './workerTimings';

export function useHandWorker(ua: string, search: string) {
  const params = new URLSearchParams(search);
  return /Android/i.test(ua) && !params.has('handDelegate') && ['cpu', 'gpu', 'auto'].includes(params.get('handWorker') ?? '')
    && typeof Worker !== 'undefined' && typeof createImageBitmap === 'function' && typeof OffscreenCanvas !== 'undefined';
}

/** One frame in flight at a time. Camera images stay local and a busy detector
 * skips to fresh input rather than accumulating video frames behind a queue. */
export async function createWorkerTracker(
  cfg: Config['tracking'], engine: { loader: Blob; binary: Blob }, model: ArrayBuffer,
  convert: (result: HandLandmarkerResult, t: number) => HandFrame, signal?: AbortSignal,
  delegate: HandTracker['delegate'] = 'CPU',
  observe?: (start: number, end: number) => void,
  redmi = false,
): Promise<HandTracker> {
  signal?.throwIfAborted();
  const worker = new Worker(new URL('./hand.worker.ts', import.meta.url), { name: 'mobile-hand' });
  const edge = redmi ? 384 : undefined;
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
      const startupMs = delegate === 'GPU' ? 15_000 : 6000;
      const timer = setTimeout(() => reject(new Error('Hand worker startup timeout')), startupMs);
      signal?.addEventListener('abort', abort, { once: true });
      stopRun = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      };
      worker.onerror = e => { e.preventDefault(); reject(new Error(e.message)); };
      worker.onmessage = ({ data }) => data.ready ? resolve() : reject(new Error(data.error));
      worker.postMessage({ cfg, ...engine, model, delegate, edge });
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
      const timings = WorkerTimings.forDashboard(cfg.numHands);
      let copyMs = 0, postedAt = 0, bitmapEdge = 0;
      const budget = new DetectorBudget();
      let cadence = redmi ? new StillHandCadence() : undefined;
      const videoClock = typeof video.requestVideoFrameCallback === 'function';
      const stop = () => {
        if (stopped) return;
        stopped = true;
        cadence = undefined;
        timings?.clear();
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
          const end = performance.now();
          timings?.record(copyMs, postedAt, end, data.ms, bitmapEdge);
          observe?.(data.t, end);
          const age = end - data.t;
          budget.record(age);
          const frame = age > 250 ? { t: data.t, hands: [] } : convert(data.result, data.t);
          cadence?.record(frame);
          onFrame(frame, data.ms);
          // If video advanced during inference, sample the current video now
          // rather than waiting a further camera period for a new callback.
          if (redmi && performance.now() - latestAt <= 50) void submit(latestMedia);
        } catch (e) { fail(e); }
      };
      function schedule() {
        callback = videoClock ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
      }
      function tick(_now: number, meta?: VideoFrameCallbackMetadata) {
        if (stopped) return;
        try {
          schedule();
          const media = meta?.mediaTime ?? video.currentTime;
          if (media !== latestMedia) {
            latestAt = performance.now();
            latestMedia = media;
          }
          void submit(media);
        } catch (e) { fail(e); }
      }
      async function submit(media: number) {
        try {
          if (stopped || busy || document.hidden || video.readyState < 2 || media === lastMedia) return;
          if (cadence && !cadence.ready(performance.now())) return;
          lastMedia = media;
          busy = true;
          lastTs = Math.max(lastTs + 1, performance.now());
          watchdog = setTimeout(() => fail(new Error('Hand worker stalled')), 3000);
          const w = video.videoWidth, h = video.videoHeight;
          const scale = (edge ?? budget.edge) / Math.max(w, h);
          const copyStart = timings ? performance.now() : 0;
          const bitmap = await createImageBitmap(video, scale < 1 ? {
            resizeWidth: Math.max(1, Math.round(w * scale)), resizeHeight: Math.max(1, Math.round(h * scale)),
          } : undefined);
          if (stopped || document.hidden) {
            bitmap.close();
            clearTimeout(watchdog);
            busy = false;
            return;
          }
          if (timings) {
            copyMs = performance.now() - copyStart;
            bitmapEdge = Math.max(bitmap.width, bitmap.height);
            postedAt = performance.now();
          }
          try { worker.postMessage({ bitmap, t: lastTs }, [bitmap]); }
          catch (e) { bitmap.close(); throw e; }
        } catch (e) { fail(e); }
      }
      schedule();
      return stop;
    },
  };
}
