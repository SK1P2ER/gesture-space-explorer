import { HandLandmarker } from '@mediapipe/tasks-vision';
import type { Config } from '../config';

type Init = {
  delegate: 'GPU' | 'CPU'; cfg: Config['tracking']; loader: Blob; binary: Blob; model: ArrayBuffer;
};
let detector: HandLandmarker;

// The main thread owns the bounded, integrity-checked asset queue. Nothing is
// downloaded again here. Object URLs live only for the duration of init.
async function init({ cfg, loader, binary, model, delegate }: Init) {
  const wasmLoaderPath = URL.createObjectURL(loader);
  const wasmBinaryPath = URL.createObjectURL(binary);
  try {
    detector = await HandLandmarker.createFromOptions({ wasmLoaderPath, wasmBinaryPath }, {
      baseOptions: { modelAssetBuffer: new Uint8Array(model), delegate },
      canvas: new OffscreenCanvas(1, 1),
      runningMode: 'VIDEO', ...cfg,
    });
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
