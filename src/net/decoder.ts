import { loadAsset } from './assetQueue';
import { SharedLoad } from './sharedLoad';

const decoder = new SharedLoad<{ js: string; wasm: string }>();

/** The Draco decoder, for DRACOLoader.setDecoderPath. The loader itself tries only once; here it gets files that have arrived. */
export const fetchDecoder = (signal?: AbortSignal) => decoder.get('draco', async (end) => {
  const [js, wasm] = await Promise.all(['draco_wasm_wrapper.js', 'draco_decoder.wasm'].map(async (name) =>
    URL.createObjectURL(new Blob([(await loadAsset(`${import.meta.env.BASE_URL}spaceport/draco/${name}`, { signal: end, priority: 1 })).data]))));
  return { js, wasm };
}, signal);
