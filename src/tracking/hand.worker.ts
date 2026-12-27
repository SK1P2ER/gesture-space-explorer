import { HandLandmarker } from '@mediapipe/tasks-vision';
import type { Config } from '../config';

type Init = {
  delegate: 'GPU' | 'CPU'; cfg: Config['tracking']; loader: Blob; binary: Blob; model: ArrayBuffer; edge?: number; adaptiveSolo?: boolean;
};
let detector: HandLandmarker;
let cfgHands: number;
let solo: HandLandmarker | undefined;
let streak = 0;
let label = '';
let lastScan = -Infinity;
let lastFrame = -Infinity;

// Keep the full graph for acquisition. In solo mode reserve at least every
// third frame and the first capture at/after 200 ms for second-hand discovery.
// Count stable full scans only. An ambiguous, lost or paired result cancels
// the fast path immediately. No camera images or landmarks are retained.
let quickFrames = 0;
function detect(bitmap: ImageBitmap, t: number) {
  if (t <= lastFrame || t - lastFrame > 250) streak = 0;
  lastFrame = t;
  if (solo && streak >= 4 && quickFrames < 2 && t - lastScan < 200) {
    try {
      const result = solo.detectForVideo(bitmap, t);
      quickFrames++;
      if (result.landmarks.length !== 1 || result.handedness[0]?.[0]?.categoryName !== label ||
          !(result.handedness[0]?.[0]?.score >= .7)) streak = 0;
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
  const side = result.handedness[0]?.[0];
  if (result.landmarks.length === 1 && side?.score >= .7 && side.categoryName) {
    streak = label === side.categoryName ? streak + 1 : 1;
    label = side.categoryName;
  } else streak = 0;
  return { result, fastPath: false };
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
      canvas: new OffscreenCanvas(1, 1),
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
    self.postMessage({ ready: true });
  } finally {
    URL.revokeObjectURL(wasmLoaderPath);
    URL.revokeObjectURL(wasmBinaryPath);
  }
}

self.onmessage = async ({ data }: MessageEvent<Init | { bitmap: ImageBitmap; t: number }>) => {
  try {
    if ('cfg' in data) return await init(data);
    const start = performance.now();
    const { result, fastPath } = detect(data.bitmap, data.t);
    self.postMessage({ t: data.t, ms: performance.now() - start, detectorHands: fastPath ? 1 : cfgHands,
      result: { landmarks: result.landmarks, handedness: result.handedness } });
  } catch (e) {
    self.postMessage({ error: String(e) });
  } finally {
    if ('bitmap' in data) data.bitmap.close();
  }
};
