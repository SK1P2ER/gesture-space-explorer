import { hasAssetDigest, loadAsset } from '../net/assetQueue';

const LITE_PATH = 'models/hand_landmarker.lite.v1.task';

/** Explicit lab opt-in only. Ambiguous or unsupported values retain Full. */
export function wantsLiteModel(search: string): boolean {
  const models = new URLSearchParams(search).getAll('handModel');
  return models.length === 1 && models[0].toLowerCase() === 'lite';
}

/**
 * The copy step pins the source digest. Vite includes the public copy in
 * AssetQueue's integrity map keyed by the root-relative path. Fail closed
 * when this deployment cannot verify the bytes through that same queue.
 */
export async function loadLiteModel(
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<{ data: ArrayBuffer }> {
  signal?.throwIfAborted();
  if (!globalThis.crypto?.subtle || import.meta.env.BASE_URL !== '/' ||
      !hasAssetDigest(LITE_PATH, '13ba3f685a8a3e92ad018163bb97b4745ebae2e3a5c1161e2c834e596d5495f1')) {
    throw new Error('Lite requires verified root-relative assets');
  }
  const model = await loadAsset(`/${LITE_PATH}`, { signal, onProgress, priority: 3 });
  signal?.throwIfAborted();
  return model;
}
