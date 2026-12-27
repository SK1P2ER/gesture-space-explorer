import { HandLandmarker } from '@mediapipe/tasks-vision';
import type { Config } from '../config';

type Init = {
  modelKind?: 'lite' | 'full';
  delegate: 'GPU' | 'CPU'; cfg: Config['tracking']; loader: Blob; binary: Blob; model: ArrayBuffer; edge?: number; adaptiveSolo?: boolean;
};
let modelKind: 'lite' | 'full' = 'full';
let detector: HandLandmarker;
let cfgHands: number;
let solo: HandLandmarker | undefined;
let streak = 0;
let label = '';
let lastScan = -Infinity;
let lastFrame = -Infinity;
let fullUntil = -Infinity;
const SCAN_MS = 200;
const REACQUIRE_MS = 1000;

// Retain only a transient palm anchor in worker memory. A stable, confident
// solo pose can spend one extra frame on the cheaper graph. The next full
// scan starts on the first capture at/beyond the deadline or frame cap.
// Neither deadline bounds when the asynchronous result reaches the UI.
let quickFrames = 0;
let stillSince = Infinity;
let anchorX = 0, anchorY = 0;

function observePalm(result: ReturnType<HandLandmarker['detectForVideo']>, t: number) {
  const palm = result.landmarks[0]?.[9];
  if (!streak || !palm || !Number.isFinite(palm.x + palm.y) ||
      !(result.handedness[0]?.[0]?.score >= .85)) {
    const wasStable = stillSince !== Infinity;
    stillSince = Infinity;
    return wasStable;
  }
  if (stillSince === Infinity) {
    anchorX = palm.x;
    anchorY = palm.y;
    stillSince = t;
  } else if ((palm.x - anchorX) ** 2 + (palm.y - anchorY) ** 2 > .035 ** 2) {
    stillSince = Infinity;
    return true;
  }
  return false;
}

function detect(bitmap: ImageBitmap, t: number) {
  // The optional two-hand scheduler has no work in a single graph session.
  // Keep using the same VIDEO graph so MediaPipe retains its ROI across frames.
  if (cfgHands === 1) return { result: detector.detectForVideo(bitmap, t), fastPath: false };
  if (t <= lastFrame) fullUntil = -Infinity;
  if (t <= lastFrame || t - lastFrame > 250) {
    streak = 0;
    stillSince = Infinity;
  }
  // A slow solo frame would otherwise start just before the scan
  // deadline and postpone the second hand for an entire inference.
  // Estimate the next solo cost only from a previous solo interval.
  const nextSolo = quickFrames > 0 ? t - lastFrame : 0;
  lastFrame = t;
  const stable = streak >= 5 && t - stillSince >= 750;
  // A motionless first hand says nothing about the other hand entering.
  // Allow extra cheap captures only within the ordinary scan budget.
  const scanDue = t - lastScan + nextSolo >= SCAN_MS;
  if (solo && t >= fullUntil && streak >= 4 && !scanDue && quickFrames < (stable ? 3 : 2)) {
    try {
      const result = solo.detectForVideo(bitmap, t);
      quickFrames++;
      if (result.landmarks.length !== 1 || result.handedness[0]?.[0]?.categoryName !== label ||
          !(result.handedness[0]?.[0]?.score >= .7)) streak = 0;
      // Motion or uncertainty ends the extended interval immediately.
      // Keep the ordinary cadence available during a continuous sweep.
      if (observePalm(result, t)) quickFrames = 3;
      return { result, fastPath: true };
    } catch {
      // Optional graph failure must never take away the normal tracker.
      try { solo.close(); } catch { /* worker termination also releases WASM */ }
      solo = undefined;
    }
  }
  const result = detector.detectForVideo(bitmap, t);
  lastScan = t;
  quickFrames = 0;
  // A hand that has just left view often re-enters. Keep discovery
  // active through short occlusions, even after four fast solo replies.
  if (result.landmarks.length === 2) fullUntil = t + REACQUIRE_MS;
  const side = result.handedness[0]?.[0];
  if (result.landmarks.length === 1 && side?.score >= .7 && side.categoryName) {
    streak = label === side.categoryName ? streak + 1 : 1;
    label = side.categoryName;
  } else streak = 0;
  if (solo) {
    if (streak <= 1) stillSince = Infinity;
    observePalm(result, t);
  }
  return { result, fastPath: false };
}

// The Tasks Vision input adapter uses a WebGL upload canvas even for WASM
// CPU inference. This canvas never renders the scene or the preview. Avoid
// depth and multisample backbuffers when its input dimensions change.
function inputCanvas(uploadOnly: boolean) {
  const canvas = new OffscreenCanvas(1, 1);
  if (uploadOnly) {
    try {
      // This surface is private to Tasks Vision. Request low-latency access
      // without changing visible canvas presentation. Browsers may ignore the hint.
      canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, desynchronized: true });
    } catch {
      // Let MediaPipe try its own context negotiation on a fresh canvas.
      return new OffscreenCanvas(1, 1);
    }
  }
  return canvas;
}

// The main thread owns the bounded, integrity-checked asset queue. Nothing is
// downloaded again here. Object URLs live only for the duration of init.
async function init({ cfg, loader, binary, model, delegate, edge = 640, adaptiveSolo }: Init) {
  const wasmLoaderPath = URL.createObjectURL(loader);
  const wasmBinaryPath = URL.createObjectURL(binary);
  try {
    const start = performance.now();
    const create = (numHands: number) => HandLandmarker.createFromOptions({ wasmLoaderPath, wasmBinaryPath }, {
      baseOptions: { modelAssetBuffer: new Uint8Array(model), delegate },
      canvas: inputCanvas(modelKind === 'lite' && delegate === 'CPU' && cfg.numHands === 1 && edge === 384),
      runningMode: 'VIDEO', ...cfg, numHands,
    });
    cfgHands = cfg.numHands;
    detector = await create(cfgHands);
    // Never rebuild a graph per frame. Use the same verified weights for
    // the optional single-hand graph and skip it on slow or low-RAM devices.
    const ram = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    if (adaptiveSolo && delegate === 'CPU' && cfg.numHands === 2 &&
        ram !== undefined && ram >= 4 && performance.now() - start < 1500) {
      try { solo = await create(1); } catch { solo = undefined; }
    }
    // GPU setup can continue into the first inference. Pay that cost before
    // accepting live frames. Never publish the synthetic result.
    if (delegate === 'GPU') {
      const canvas = new OffscreenCanvas(edge, Math.round(edge * 0.75));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('GPU warm-up canvas unavailable');
      context.fillRect(0, 0, canvas.width, canvas.height);
      const blank = canvas.transferToImageBitmap();
      try { detector.detectForVideo(blank, 0); }
      finally { blank.close(); }
    }
    self.postMessage(modelKind === 'lite' && delegate === 'GPU'
      ? { ready: true, modelKind, delegate, warmed: true }
      : { ready: true });
  } finally {
    URL.revokeObjectURL(wasmLoaderPath);
    URL.revokeObjectURL(wasmBinaryPath);
  }
}

self.onmessage = async ({ data }: MessageEvent<Init | { bitmap: ImageBitmap; t: number }>) => {
  try {
    if ('cfg' in data) {
      modelKind = data.modelKind ?? 'full';
      return await init(data);
    }
    const start = performance.now();
    const { result, fastPath } = detect(data.bitmap, data.t);
    self.postMessage({ modelKind, t: data.t, ms: performance.now() - start, detectorHands: fastPath ? 1 : cfgHands,
      result: { landmarks: result.landmarks, handedness: result.handedness } });
  } catch (e) {
    self.postMessage({ error: String(e) });
  } finally {
    if ('bitmap' in data) data.bitmap.close();
  }
};
