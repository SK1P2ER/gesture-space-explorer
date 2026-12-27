import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadLiteModel, wantsLiteModel } from '../src/tracking/liteModel';

const model = readFileSync('assets/models/hand_landmarker.lite.v1.task');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('experimental Lite opt-in', () => {
  it('requires a single explicit Lite selection', () => {
    for (const search of ['', '?handModel=full', '?lite', '?handModel=other', '?handModel=lite&handModel=full']) {
      expect(wantsLiteModel(search)).toBe(false);
    }
    expect(wantsLiteModel('?lang=en&handModel=lite')).toBe(true);
    expect(wantsLiteModel('?handModel=LITE')).toBe(true);
  });

  it('loads the pinned local task through the normal asset queue', async () => {
    const fetch = vi.fn(async () => new Response(new Uint8Array(model)));
    vi.stubGlobal('fetch', fetch);
    const progress = vi.fn();
    const { data } = await loadLiteModel(progress);
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/models/hand_landmarker.lite.v1.task', { signal: expect.any(AbortSignal) });
    expect(progress).toHaveBeenLastCalledWith(1);
    expect(Buffer.from(data).equals(model)).toBe(true);
  });

  it('rejects same-size corrupt bytes on every retry', async () => {
    const damaged = new Uint8Array(model);
    damaged[damaged.length - 1] ^= 1;
    const fetch = vi.fn(async () => new Response(damaged));
    vi.stubGlobal('fetch', fetch);
    await expect(loadLiteModel(vi.fn())).rejects.toThrow('digest mismatch');
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('does not start a transfer after cancellation or without Web Crypto', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(loadLiteModel(vi.fn(), AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
    vi.stubGlobal('crypto', undefined);
    await expect(loadLiteModel(vi.fn())).rejects.toThrow('verified');
    expect(fetch).not.toHaveBeenCalled();
  });
});
