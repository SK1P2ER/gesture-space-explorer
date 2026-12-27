import { HandLandmarker } from '@mediapipe/tasks-vision';
import type { Config } from '../config';

type Init = {
  delegate: 'GPU' | 'CPU'; cfg: Config['tracking']; loader: Blob; binary: Blob; model: ArrayBuffer; edge?: number;
};
let detector: HandLandmarker;

// The main thread owns the bounded, integrity-checked asset queue. Nothing is
// downloaded again here. Object URLs live only for the duration of init.
async function init({ cfg, loader, binary, model, delegate, edge = 640 }: Init) {
  const wasmLoaderPath = URL.createObjectURL(loader);
  const wasmBinaryPath = URL.createObjectURL(binary);
  try {
    detector = await HandLandmarker.createFromOptions({ wasmLoaderPath, wasmBinaryPath }, {
      baseOptions: { modelAssetBuffer: new Uint8Array(model), delegate },
      canvas: new OffscreenCanvas(1, 1),
      runningMode: 'VIDEO', ...cfg,
    });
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
    const result = detector.detectForVideo(data.bitmap, data.t);
    self.postMessage({ t: data.t, ms: performance.now() - start,
      result: { landmarks: result.landmarks, handedness: result.handedness } });
  } catch (e) {
    self.postMessage({ error: String(e) });
  } finally {
    if ('bitmap' in data) data.bitmap.close();
  }
};
