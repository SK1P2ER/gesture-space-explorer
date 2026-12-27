import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision';
import type { Config } from '../config';
import { loadAsset } from '../net/assetQueue';
import { loadLiteModel, wantsLiteModel } from './liteModel';
import { withFullRecovery } from './liteRecovery';
import { handProfile } from './handProfile';
import { solarSearch } from './solarPolicy';
import { DelegateBenchmark } from './delegateBenchmark';
import { WorkerChoice } from './workerChoice';
import { DetectorBudget, MobileDetectorInput } from './mobileDetectorInput';
import { wasmFlavor } from './workerTimings';
import { createWorkerTracker, useHandWorker } from './workerTracker';
import type { HandFrame } from './types';

const choice = new WorkerChoice();
const benchmark = new DelegateBenchmark();
const BASE = import.meta.env.BASE_URL;
const WASM_PATH = `${BASE}mediapipe/${__MEDIAPIPE_VERSION__}/wasm`;
const MODEL_PATH = `${BASE}models/hand_landmarker.v1.task`;

export type Delegate = 'GPU' | 'CPU';

export interface HandTracker {
  delegate: Delegate;
  /** Stops inference and closes the owned MediaPipe task. Safe to call repeatedly. */
  dispose(): void;
  /**
   * Starts the per-video-frame detection loop. Returns a stop function.
   * A failing frame is skipped; `onFatal` fires (and the loop stops) only if
   * detection keeps failing, so one bad frame can't silently kill gestures.
   */
  run(
    video: HTMLVideoElement,
    onFrame: (frame: HandFrame, detectMs: number) => void,
    onFatal: (error: unknown) => void,
  ): () => void;
}

const MAX_CONSECUTIVE_FAILURES = 30; // ~1 s of frames

// Safari's GPU delegate is unreliable: it can initialize fine and then
// return nothing. Go straight to CPU there unless explicitly overridden
// via ?handDelegate=gpu (e.g. for iPadOS 17+ Safari A/B testing).
const SAFARI_UA = /^((?!chrome|chromium|android|crios|fxios|edg).)*safari/i;

export function resolveInitialDelegate(userAgent: string, search = ''): Delegate {
  const override = new URLSearchParams(search).get('handDelegate')?.toLowerCase();
  if (override === 'gpu') return 'GPU';
  if (override === 'cpu') return 'CPU';
  return SAFARI_UA.test(userAgent) ? 'CPU' : 'GPU';
}

type Engine = { wasmLoaderPath: string; wasmBinaryPath: string };
/**
 * MediaPipe fetches its engine with a single try. It is fetched here instead, and MediaPipe finds it on the page.
 * The 13.5 MB file comes packed (4 MB, made by scripts/copy-mediapipe-assets.mjs).
 * The queue handles retries and checks whether interrupted downloads can resume.
 */
async function fetchEngine(paths: Engine, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<{ loader: Blob; binary: Blob; wasm: string }> {
  signal?.throwIfAborted();
  const packed = typeof DecompressionStream === 'function';
  const [loader, engine] = await Promise.all([
    loadAsset(paths.wasmLoaderPath, { signal, priority: 3 }),
    loadAsset(paths.wasmBinaryPath + (packed ? '.gzip' : ''), { signal, onProgress, priority: 3 }),
  ]);
  signal?.throwIfAborted();
  let binary = engine.data;
  const [a, b] = new Uint8Array(engine.data, 0, Math.min(2, engine.data.byteLength));
  if (a === 0x1f && b === 0x8b) {
    // Written in one piece: a stream of many small ones waits for a frame between each two.
    const { readable, writable } = new DecompressionStream('gzip'), writer = writable.getWriter(), unpacked = new Response(readable).arrayBuffer();
    await Promise.all([writer.write(new Uint8Array(engine.data)), writer.close(), unpacked]);
    binary = await unpacked;
  }
  signal?.throwIfAborted();
  return {
    wasm: wasmFlavor(paths.wasmBinaryPath),
    loader: new Blob([loader.data], { type: 'text/javascript' }),
    binary: new Blob([binary], { type: 'application/wasm' }),
  };
}

export async function createHandTracker(
  cfg: Config['tracking'],
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
  mobileLive?: () => boolean,
): Promise<HandTracker> {
  signal?.throwIfAborted();
  const shares = [0, 0], report = (which: number) => (fraction: number) => { shares[which] = fraction; onProgress((shares[0] + shares[1]) / 2); };
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const search = solarSearch(ua, typeof location !== 'undefined' ? location.search : '');
  const modes = new URLSearchParams(search).getAll('handWorker');
  const mode = modes[0];
  const { single, redmi } = handProfile(ua, search);
  const workerConfig = single ? { ...cfg, numHands: 1 } : cfg;
  const requestLite = wantsLiteModel(search) && modes.length === 1 &&
    (mode !== 'gpu' || redmi) && useHandWorker(ua, search) && mobileLive?.();
  const compareGpu = requestLite && mode === 'gpu';
  const full = (abort?: AbortSignal, onProgress?: (fraction: number) => void) =>
    loadAsset(MODEL_PATH, { signal: abort, onProgress, priority: 3 });
  const paths = FilesetResolver.forVisionTasks(WASM_PATH);
  // Only SIMD-capable Android workers may use Lite. GPU comparison requires
  // the explicit Redmi profile. Auto and default delegate choices stay unchanged.
  const [engine, loaded] = await Promise.all([
    paths.then(p => fetchEngine(p, report(0), signal)),
    requestLite ? paths.then(async p => {
      if (wasmFlavor(p.wasmBinaryPath) === 'simd') {
        try { return { lite: true, ...await loadLiteModel(report(1), signal) }; }
        catch { signal?.throwIfAborted(); }
      }
      return full(signal, report(1));
    }) : full(signal, report(1)),
  ]);
  signal?.throwIfAborted();
  let model: {data: ArrayBuffer} = loaded;
  if ('lite' in loaded) {
    const cpuWorker = (bytes: ArrayBuffer, abort: AbortSignal | undefined, isLite: boolean) =>
      createWorkerTracker(workerConfig, engine, bytes, toFrame, abort, 'CPU', undefined,
        redmi, undefined, redmi && workerConfig.numHands === 2 && mode === 'auto', isLite);
    const startFullCpu = async (abort: AbortSignal) => cpuWorker((await full(abort)).data, abort, false);
    const startLiteCpu = async (abort?: AbortSignal) =>
      withFullRecovery(await cpuWorker(loaded.data, abort, true), startFullCpu, abort);
    if (compareGpu && mobileLive?.()) {
      try {
        // Reserve time for a warm CPU retry within the camera startup budget.
        const gpu = await createWorkerTracker(workerConfig, engine, loaded.data, toFrame, signal, 'GPU',
          undefined, redmi, performance.now() + 8000, false, true);
        return withFullRecovery(gpu, async abort => {
          try { return await startLiteCpu(abort); }
          catch { abort.throwIfAborted(); return startFullCpu(abort); }
        }, signal);
      } catch {
        signal?.throwIfAborted();
      }
    }
    if (mobileLive?.()) {
      try { return await startLiteCpu(signal); }
      catch { signal?.throwIfAborted(); }
    }
    model = await full(signal, report(1));
    signal?.throwIfAborted();
  }
  if (mobileLive?.() && useHandWorker(ua, search)) {
    const adaptive = redmi && mode === 'auto';
    // Redmi Auto starts directly on CPU for both supported hand counts.
    // Keep the deadline for cleanup and fallback on a slow startup.
    const workerDeadline = adaptive ? performance.now() + 17_000 : undefined;
    const selected = adaptive
      ? await benchmark.choose({ cfg: workerConfig, ...engine, model: model.data }, signal, true)
      : mode === 'auto' ? choice.choose() : mode === 'gpu' && !compareGpu ? 'GPU' : 'CPU';
    if (selected) {
      try {
        return await createWorkerTracker(workerConfig, engine, model.data, toFrame, signal, selected,
          adaptive ? benchmark.live.observe(workerConfig.numHands, selected) :
            mode === 'auto' ? choice.observe(selected) : undefined, redmi, workerDeadline,
          adaptive && workerConfig.numHands === 2);
      } catch (e) {
        signal?.throwIfAborted();
        if (mode === 'auto') (adaptive ? benchmark : choice).failed(selected);
        console.warn('[tracker] Worker unavailable, using the normal detector', e);
      }
    }
  }

  // Allocate URLs only once both downloads have succeeded. Cancellation must release
  // them even while the non-abortable MediaPipe initializer is still pending.
  const fileset: Engine = { wasmLoaderPath: '', wasmBinaryPath: '' };
  const revoke = () => {
    signal?.removeEventListener('abort', revoke);
    if (fileset.wasmLoaderPath) URL.revokeObjectURL(fileset.wasmLoaderPath);
    if (fileset.wasmBinaryPath) URL.revokeObjectURL(fileset.wasmBinaryPath);
  };
  const create = (delegate: Delegate) =>
    HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer: new Uint8Array(model.data), delegate },
      runningMode: 'VIDEO',
      numHands: cfg.numHands,
      minHandDetectionConfidence: cfg.minHandDetectionConfidence,
      minHandPresenceConfidence: cfg.minHandPresenceConfidence,
      minTrackingConfidence: cfg.minTrackingConfidence,
    });

  let delegate: Delegate = compareGpu ? 'CPU' : resolveInitialDelegate(ua, search);
  let landmarker: HandLandmarker;
  try {
    fileset.wasmLoaderPath = URL.createObjectURL(engine.loader);
    fileset.wasmBinaryPath = URL.createObjectURL(engine.binary);
    signal?.addEventListener('abort', revoke, { once: true });
    try {
      landmarker = await create(delegate);
    } catch (e) {
      signal?.throwIfAborted();
      if (delegate === 'CPU') throw e;
      console.warn('[tracker] GPU delegate failed, falling back to CPU', e);
      delegate = 'CPU';
      landmarker = await create(delegate);
    }
  } finally {
    if (!signal?.aborted) revoke();
  }

  // MediaPipe creation is not abortable. A task created after cancellation is still ours to close.
  if (signal?.aborted) {
    landmarker.close();
    signal.throwIfAborted();
  }
  let disposed = false;
  let stopRun = () => {};

  return {
    delegate,
    dispose() {
      if (disposed) return;
      disposed = true;
      stopRun();
      landmarker.close();
    },
    run(video, onFrame, onFatal) {
      if (disposed) throw new Error('Hand tracker is disposed');
      stopRun();
      let stopped = false;
      let videoCallback: number | null = null;
      let animationCallback: number | null = null;
      const mobileInput = mobileLive && new MobileDetectorInput();
      const budget = mobileLive && /Android/i.test(ua) ? new DetectorBudget() : undefined;
      let lastVideoTime = -1;
      let lastTs = 0;
      let failures = 0;

      const stop = () => {
        if (stopped) return;
        stopped = true;
        mobileInput?.dispose();
        if (videoCallback !== null) video.cancelVideoFrameCallback?.(videoCallback);
        if (animationCallback !== null) cancelAnimationFrame(animationCallback);
        videoCallback = animationCallback = null;
      };

      const tick = (_now: number, metadata?: VideoFrameCallbackMetadata) => {
        videoCallback = animationCallback = null;
        if (stopped || disposed) return;
        // The playback clock can advance on a repeated frame or be rounded
        // across distinct frames. Prefer the submitted frame's timestamp.
        const live = mobileLive?.() === true;
        const time = live && metadata && Number.isFinite(metadata.mediaTime) ? metadata.mediaTime : video.currentTime;
        if (!document.hidden && video.readyState >= 2 && time !== lastVideoTime) {
          lastVideoTime = time;
          const ts = Math.max(performance.now(), lastTs + 1); // must strictly increase
          lastTs = ts;
          try {
            const start = performance.now();
            const result = live && mobileInput
              ? mobileInput.detect(video, input => landmarker.detectForVideo(input, ts), budget?.edge)
              : landmarker.detectForVideo(video, ts);
            const frame = toFrame(result, ts);
            const elapsed = performance.now() - start;
            if (live) budget?.record(elapsed);
            onFrame(frame, elapsed);
            failures = 0;
          } catch (e) {
            if (failures === 0) console.error('[tracker] frame failed', e);
            if (++failures >= MAX_CONSECUTIVE_FAILURES) {
              stop();
              onFatal(e);
              return;
            }
          }
        }
        if (!stopped && !disposed) schedule();
      };

      const schedule = () => {
        try {
          if ('requestVideoFrameCallback' in video) videoCallback = video.requestVideoFrameCallback(tick);
          else animationCallback = requestAnimationFrame(tick);
        } catch (e) {
          stop();
          onFatal(e);
        }
      };

      stopRun = stop;
      schedule();
      return stop;
    },
  };
}

function toFrame(result: HandLandmarkerResult, t: number): HandFrame {
  return {
    t,
    hands: result.landmarks.map((lms, i) => {
      const category = result.handedness[i]?.[0];
      return {
        handedness: category?.categoryName === 'Left' ? 'Left' : 'Right',
        score: category?.score ?? 0,
        landmarks: lms.map((p) => [p.x, p.y, p.z]),
      };
    }),
  };
}
