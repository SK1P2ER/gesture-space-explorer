import { loadAsset } from './assetQueue';
import { SharedLoad } from './sharedLoad';

const decoder = new SharedLoad<{ js: string; wasm: string }>();

/** Keep only a complete decoder pair. A missing sibling must not orphan an object URL on each retry. */
export const fetchDecoder = (signal?: AbortSignal) => decoder.get('draco', async (end) => {
  const [script, binary] = await Promise.all(['draco_wasm_wrapper.js', 'draco_decoder.wasm'].map((name) =>
    loadAsset(`${import.meta.env.BASE_URL}spaceport/draco/${name}`, { signal: end, priority: 1 })));
  end.throwIfAborted();
  const js = URL.createObjectURL(new Blob([script.data]));
  try {
    return { js, wasm: URL.createObjectURL(new Blob([binary.data])) };
  } catch (error) {
    URL.revokeObjectURL(js);
    throw error;
  }
}, signal);
