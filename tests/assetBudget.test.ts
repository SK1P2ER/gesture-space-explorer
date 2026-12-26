import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AssetQueue } from '../src/net/assetQueue';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function offline() {
  const win = Object.assign(new EventTarget(), { navigator: { onLine: false } });
  vi.stubGlobal('window', win);
  return win;
}

it('waits offline without using a slot, then resumes once', async () => {
  const win = offline();
  const fetch = vi.fn(async () => new Response('hi'));
  const q = new AssetQueue({ fetch, limit: 1 });
  const pending = q.load('pending');
  await vi.advanceTimersByTimeAsync(2000);
  expect(fetch).not.toHaveBeenCalled();
  win.navigator.onLine = true;
  await q.load('other');
  win.dispatchEvent(new Event('online'));
  await pending;
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});

it('aborting while offline forgets the request even when the network returns', async () => {
  const win = offline(), fetch = vi.fn(), stop = new AbortController();
  const task = new AssetQueue({ fetch }).load('camera', { signal: stop.signal });
  stop.abort();
  await expect(task).rejects.toBe(stop.signal.reason);
  win.dispatchEvent(new Event('online'));
  await vi.runAllTimersAsync();
  expect(fetch).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it('ends both offline wait and a request that keeps receiving bytes at the absolute deadline', async () => {
  const win = offline();
  const fetch = vi.fn(async (_url: string, init?: RequestInit) => new Response(new ReadableStream({
    start(c) {
      const id = setInterval(() => c.enqueue(new Uint8Array(1)), 25);
      init!.signal!.addEventListener('abort', () => { clearInterval(id); c.error(init!.signal!.reason); });
    },
  })));
  const queue = new AssetQueue({ fetch, deadlineMs: 400, stallMs: 100 });
  const stalled = queue.load('offline').catch((e) => e);
  win.navigator.onLine = true;
  const slow = queue.load('slow').catch((e) => e);
  await vi.advanceTimersByTimeAsync(410);
  expect((await slow).name).toBe('TimeoutError');
  expect((await stalled).name).toBe('TimeoutError');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

it('caps requests even when each broken range advances the download', async () => {
  let n = 0;
  const fetch = vi.fn(async () => {
    const from = n++;
    let sent = false;
    return new Response(new ReadableStream({
      pull(c) {
        if (sent) c.error(new TypeError('reset'));
        else { sent = true; c.enqueue(new Uint8Array(1)); }
      },
    }, { highWaterMark: 0 }), {
      status: from ? 206 : 200,
      headers: { etag: '"v1"', 'content-length': String(20-from), ...(from && { 'content-range': 'bytes '+from+'-19/20' }) },
    });
  });
  const task = new AssetQueue({ fetch, baseMs: 5, maxRequests: 5, stepBytes: 1 }).load('asset').catch((e) => e);
  await vi.runAllTimersAsync();
  expect(await task).toBeInstanceOf(Error);
  expect(fetch).toHaveBeenCalledTimes(5);
  expect(vi.getTimerCount()).toBe(0);
});

it('cancels before the first fetch even when a slot was granted synchronously', async () => {
  const stop = new AbortController(), fetch = vi.fn();
  const pending = new AssetQueue({ fetch }).load('model', { signal: stop.signal });
  stop.abort();
  await expect(pending).rejects.toBe(stop.signal.reason);
  expect(fetch).not.toHaveBeenCalled();
});

it('rechecks connectivity after waiting for a slot without charging an attempt', async () => {
  const win = offline();
  win.navigator.onLine = true;
  let finish = () => {};
  const fetch = vi.fn(async (url: string) => {
    if (url === 'first') await new Promise<void>((resolve) => { finish = resolve; });
    return new Response('ok');
  });
  const queue = new AssetQueue({ fetch, limit: 1, maxRequests: 1 });
  const first = queue.load('first'), second = queue.load('second');
  await vi.advanceTimersByTimeAsync(0);
  win.navigator.onLine = false;
  finish();
  await first;
  expect(fetch).toHaveBeenCalledTimes(1);
  win.navigator.onLine = true;
  win.dispatchEvent(new Event('online'));
  await second;
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});

it('returns control to Retry after a sustained outage and never replays stale work', async () => {
  const win = offline(), fetch = vi.fn(async () => new Response('ok'));
  const queue = new AssetQueue({ fetch });
  const pending = queue.load('model').catch((e: unknown) => e);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await pending).toMatchObject({ name: 'NetworkError' });
  expect(vi.getTimerCount()).toBe(0);
  win.navigator.onLine = true;
  win.dispatchEvent(new Event('online'));
  await queue.load('model');
  expect(fetch).toHaveBeenCalledTimes(1);
});
