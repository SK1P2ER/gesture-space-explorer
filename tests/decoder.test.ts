import { afterEach, expect, it, vi } from 'vitest';
import { fetchDecoder } from '../src/net/decoder';
import { loadAsset } from '../src/net/assetQueue';

vi.mock('../src/net/assetQueue', () => ({ loadAsset: vi.fn() }));
afterEach(() => { vi.restoreAllMocks(); vi.resetAllMocks(); });
const file = { data: new ArrayBuffer(8), type: '' };

it('keeps no decoder URL when the sibling fails or allocation fails, then shares a good retry', async () => {
  const create = vi.spyOn(URL, 'createObjectURL');
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.mocked(loadAsset).mockResolvedValueOnce(file).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(file);
  await expect(fetchDecoder()).rejects.toThrow('offline');
  expect(create).not.toHaveBeenCalled();
  create.mockReturnValueOnce('blob:temp').mockImplementationOnce(() => { throw new Error('allocation'); });
  await expect(fetchDecoder()).rejects.toThrow('allocation');
  expect(revoke).toHaveBeenCalledWith('blob:temp');
  create.mockReturnValueOnce('blob:js').mockReturnValueOnce('blob:wasm');
  const pair = await fetchDecoder();
  expect(pair).toEqual({ js: 'blob:js', wasm: 'blob:wasm' });
  expect(await fetchDecoder()).toBe(pair);
  expect(create).toHaveBeenCalledTimes(4);
});
