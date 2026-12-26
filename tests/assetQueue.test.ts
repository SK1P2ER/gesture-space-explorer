import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetError, AssetQueue } from '../src/net/assetQueue';

const ok = (text = 'data') => new Response(text, { headers: { 'content-type': 'text/plain' } });
const reset = () => new TypeError('Failed to fetch');
const text = (data: ArrayBuffer) => new TextDecoder().decode(data);
/** An answer whose body breaks after the first bytes, as a connection reset does. */
const broken = () => {
  let sent = false;
  return new Response(new ReadableStream<Uint8Array>({
    pull(c) { if (sent) c.error(new TypeError('network error')); else { sent = true; c.enqueue(new Uint8Array([1, 2, 3])); } },
  }, { highWaterMark: 0 }));
};
/** A request that stays open until the test answers it, or until it is aborted. */
function hanging() {
  const open: { url: string; signal: AbortSignal; answer(r: Response): void }[] = [];
  const fetch = vi.fn((url: string, init?: RequestInit) => new Promise<Response>((answer, reject) => {
    const signal = init!.signal!;
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    open.push({ url, signal, answer });
  }));
  return { fetch, open };
}
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('retries', () => {
  it('loads a file whose connection breaks before the answer', async () => {
    const fetch = vi.fn().mockRejectedValueOnce(reset()).mockResolvedValueOnce(ok());
    const loading = new AssetQueue({ fetch }).load('a');
    await vi.runAllTimersAsync();
    const asset = await loading;
    expect(text(asset.data)).toBe('data'); expect(asset.type).toBe('text/plain'); expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('starts again when the connection breaks in the middle of the file, and keeps no half of it', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(broken()).mockResolvedValueOnce(ok('whole'));
    const loading = new AssetQueue({ fetch }).load('a');
    await vi.runAllTimersAsync();
    expect(text((await loading).data)).toBe('whole'); expect(fetch).toHaveBeenCalledTimes(2);
  });

  /** The first `size` bytes of "0123456789", then a reset. */
  const cut = (size: number, headers: Record<string, string> = { etag: '"v1"' }) => {
    let sent = false;
    return new Response(new ReadableStream<Uint8Array>({
      pull(c) { if (sent) c.error(new TypeError('network error')); else { sent = true; c.enqueue(new TextEncoder().encode('0123456789'.slice(0, size))); } },
    }, { highWaterMark: 0 }), { headers: { 'content-length': '10', ...headers } });
  };
  const rest = (from: number, body = '0123456789'.slice(from)) => new Response(body, { status: 206, headers: { etag: '"v1"', 'content-range': `bytes ${from}-9/10`, 'content-length': String(body.length) } });

  const integrity = { a: [10, createHash('sha256').update('0123456789').digest('hex')] } as const;
  const packed = { etag: 'W/"v1"', 'content-encoding': 'br' };
  it('resumes a pinned compressed start only with exact plain range and verified decoded bytes', async () => {
    vi.useRealTimers();
    const fetch = vi.fn().mockResolvedValueOnce(cut(4, packed)).mockResolvedValueOnce(rest(4));
    const asset = await new AssetQueue({ fetch, integrity, baseMs: 0 }).load('/a?v=1');
    expect(text(asset.data)).toBe('0123456789');
    expect(fetch.mock.calls[1][1].headers).toEqual({ Range: 'bytes=4-', 'If-Range': '"v1"' });
  });

  it.each(['wrong bytes', 'weak tag', 'encoded', 'wrong range'])('discards a bad packed continuation (%s) before retry', async (why) => {
    vi.useRealTimers();
    const bad = rest(4, why === 'wrong bytes' ? 'xxxxxx' : '456789');
    if (why === 'weak tag') bad.headers.set('etag', 'W/"v1"');
    if (why === 'encoded') bad.headers.set('content-encoding', 'br');
    if (why === 'wrong range') bad.headers.set('content-range', 'bytes 3-9/10');
    const fetch = vi.fn().mockResolvedValueOnce(cut(4, packed)).mockResolvedValueOnce(bad).mockResolvedValueOnce(ok('0123456789'));
    const seen: number[] = [];
    const asset = await new AssetQueue({ fetch, integrity, baseMs: 0 }).load('a', { onProgress: v => seen.push(v) });
    expect(text(asset.data)).toBe('0123456789');
    expect(fetch.mock.calls[2][1].headers).toBeUndefined();
    expect(fetch.mock.calls[2][1].cache).toBe('reload');
    expect(seen.filter(v => v === 1)).toHaveLength(1);
  });

  it.each(['01234', 'abcdefghij', '01234567890'])('never reports a clean EOF on invalid packed bytes %s as complete', async body => {
    vi.useRealTimers();
    const fetch = vi.fn(async () => new Response(body, { headers: packed }));
    const progress = vi.fn();
    await expect(new AssetQueue({ fetch, integrity, attempts: 1 }).load('a', { onProgress: progress })).rejects.toThrow();
    expect(progress).not.toHaveBeenCalledWith(1);
  });

  it('goes on where a broken file stopped, still within three tries', async () => {
    const seen: number[] = [], fetch = vi.fn().mockResolvedValueOnce(cut(4)).mockResolvedValueOnce(new Response('', { status: 503 })).mockResolvedValueOnce(rest(4));
    const loading = new AssetQueue({ fetch }).load('a', { onProgress: (p) => seen.push(p) });
    await vi.runAllTimersAsync();
    expect(text((await loading).data)).toBe('0123456789'); expect(fetch).toHaveBeenCalledTimes(3); expect(seen).toEqual([.4, 1]);
    expect(fetch.mock.calls[0][1].headers).toBeUndefined();
    expect(fetch.mock.calls[2][1].headers).toEqual({ Range: 'bytes=4-', 'If-Range': '"v1"' });
  });
  describe('a large file', () => {
    /** Two bytes from `from` on, then a reset. */
    const two = (from: number, tag = '"v1"') => {
      let sent = false;
      return new Response(new ReadableStream<Uint8Array>({
        pull(c) { if (sent) c.error(new TypeError('network error')); else { sent = true; c.enqueue(new TextEncoder().encode('0123456789'.slice(from, from + 2))); } },
      }, { highWaterMark: 0 }), { status: from ? 206 : 200, headers: { ...(tag && { etag: tag }), ...(from && { 'content-range': `bytes ${from}-9/10` }) } });
    };
    it('does not use up a try that brought a good part of it', async () => {
      const fetch = vi.fn(async (_: string, init?: RequestInit) => { const from = Number(/\d+/.exec((init!.headers as Record<string, string> | undefined)?.Range ?? '0')); return from === 8 ? rest(8) : two(from); });
      const loading = new AssetQueue({ fetch, stepBytes: 2 }).load('a');
      await vi.runAllTimersAsync();
      expect(text((await loading).data)).toBe('0123456789'); expect(fetch).toHaveBeenCalledTimes(5);
    });
    it('gives up after three tries in a row that brought too little', async () => {
      const fetch = vi.fn().mockResolvedValueOnce(two(0)).mockRejectedValue(reset()), loading = new AssetQueue({ fetch, stepBytes: 2 }).load('a').catch(() => 'failed');
      await vi.runAllTimersAsync();
      expect(await loading).toBe('failed'); expect(fetch).toHaveBeenCalledTimes(4);
    });
    it('counts every try when the file has to begin anew each time', async () => {
      const fetch = vi.fn(async () => two(0, '')), loading = new AssetQueue({ fetch, stepBytes: 2 }).load('a').catch(() => 'failed');
      await vi.runAllTimersAsync();
      expect(await loading).toBe('failed'); expect(fetch).toHaveBeenCalledTimes(3);
    });
  });
  it.each([
    ['the server sends the whole file', () => new Response('whole')],
    ['the file has no ETag', () => new Response('whole'), {}],
  ] as const)('starts again when %s', async (_, answer, headers?: Record<string, string>) => {
    const fetch = vi.fn().mockResolvedValueOnce(headers ? cut(4, headers) : cut(4)).mockResolvedValueOnce(answer()), loading = new AssetQueue({ fetch }).load('a');
    await vi.runAllTimersAsync();
    expect(text((await loading).data)).toBe('whole');
    if (headers) expect(fetch.mock.calls[1][1].headers).toBeUndefined();
  });
  it.each([
    ['a weak ETag', 'W/"v1"', ''],
    ['a malformed ETag', 'v1', ''],
    ['a compressed start with a weak ETag', 'W/"v1"', 'br'],
    ['a compressed start with a strong ETag', '"v1"', 'gzip'],
  ])('starts fresh without a build digest after %s', async (_, etag, encoding) => {
    const start = cut(4, { etag, 'content-encoding': encoding });
    const fetch = vi.fn().mockResolvedValueOnce(start).mockResolvedValueOnce(ok('new file'));
    const loading = new AssetQueue({ fetch }).load('a');
    await vi.runAllTimersAsync();
    expect(text((await loading).data)).toBe('new file');
    expect(fetch.mock.calls[1][1].headers).toBeUndefined();
  });
  it.each([
    ['a changed ETag', '"v2"', 'bytes 4-9/10', 'EFGHIJ'],
    ['a missing ETag', '', 'bytes 4-9/10', '456789'],
    ['a weak ETag', 'W/"v1"', 'bytes 4-9/10', '456789'],
    ['a partial tail', '"v1"', 'bytes 4-5/10', '45'],
    ['a changed size', '"v1"', 'bytes 4-10/11', '4567890'],
    ['an impossible end', '"v1"', 'bytes 4-10/10', '4567890'],
    ['an unknown size', '"v1"', 'bytes 4-9/*', '456789'],
    ['a malformed range', '"v1"', 'bytes 4-9/10junk', '456789'],
    ['an inconsistent length header', '"v1"', 'bytes 4-9/10', '456789', '7'],
    ['an oversized body', '"v1"', 'bytes 4-9/10', '4567890'],
  ])('discards bytes after %s in a 206', async (_, etag, range, body, length?: string) => {
    const part = new Response(body, { status: 206, headers: { etag, 'content-range': range, ...(length && { 'content-length': length }) } });
    const fetch = vi.fn().mockResolvedValueOnce(cut(4)).mockResolvedValueOnce(part).mockResolvedValueOnce(ok('new file'));
    const loading = new AssetQueue({ fetch }).load('a');
    await vi.runAllTimersAsync();
    expect(text((await loading).data)).toBe('new file');
    expect(fetch.mock.calls[2][1].headers).toBeUndefined();
  });
  it('learns the total from a range and never returns a short file when the start had no length', async () => {
    const initial = cut(4);
    initial.headers.delete('content-length');
    const part = new Response('45', { status: 206, headers: { etag: '"v1"', 'content-range': 'bytes 4-9/10' } });
    const fetch = vi.fn().mockResolvedValueOnce(initial).mockResolvedValueOnce(part).mockResolvedValueOnce(rest(6));
    const loading = new AssetQueue({ fetch }).load('a');
    await vi.runAllTimersAsync();
    expect(text((await loading).data)).toBe('0123456789');
    expect(fetch.mock.calls[2][1].headers).toEqual({ Range: 'bytes=6-', 'If-Range': '"v1"' });
  });
  it.each([
    ['an oversized body', { 'content-length': '2' }],
    ['malformed length', { 'content-length': '1e1' }],
    ['unsafe length', { 'content-length': '9007199254740992' }],
    ['a range in a full response', { 'content-range': 'bytes 4-5/10' }],
  ] as const)('never accepts 200 with %s', async (_, headers) => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response('wrong', { headers })).mockResolvedValueOnce(ok('new file'));
    const loading = new AssetQueue({ fetch }).load('a');
    await vi.runAllTimersAsync();
    expect(text((await loading).data)).toBe('new file');
  });
  it.each([
    ['a compressed part', () => new Response('zip', { status: 206, headers: { 'content-range': 'bytes 4-9/10', 'content-encoding': 'br' } })],
    ['another part', () => rest(2)],
    ['a refusal of the range', () => new Response('', { status: 416 })],
  ])('drops what it has when the server answers with %s', async (_, answer) => {
    const fetch = vi.fn().mockResolvedValueOnce(cut(4)).mockResolvedValueOnce(answer()).mockResolvedValueOnce(new Response('whole')), loading = new AssetQueue({ fetch }).load('a');
    await vi.runAllTimersAsync();
    expect(text((await loading).data)).toBe('whole'); expect(fetch.mock.calls[2][1].headers).toBeUndefined();
  });
  it('does not take a file that ends too early for a whole one', async () => {
    const short = new Response('0123', { headers: { etag: '"v1"', 'content-length': '10' } });
    const fetch = vi.fn().mockResolvedValueOnce(short).mockResolvedValueOnce(rest(4)), loading = new AssetQueue({ fetch }).load('a');
    await vi.runAllTimersAsync();
    expect(text((await loading).data)).toBe('0123456789');
  });

  it.each([408, 429, 500, 502, 503, 504])('tries HTTP %i three times, then gives up with its status', async (status) => {
    const fetch = vi.fn(async () => new Response('', { status }));
    const loading = new AssetQueue({ fetch }).load('a').catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    const error = await loading;
    expect(error).toBeInstanceOf(AssetError); expect((error as AssetError).status).toBe(status); expect(fetch).toHaveBeenCalledTimes(3);
  });

  it.each([400, 401, 403, 404, 410])('never retries HTTP %i', async (status) => {
    const fetch = vi.fn(async () => new Response('', { status }));
    const loading = new AssetQueue({ fetch }).load('a').catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    expect((await loading as AssetError).status).toBe(status); expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('ends a request that stays silent, and tries again', async () => {
    const { fetch, open } = hanging(), loading = new AssetQueue({ fetch, stallMs: 1000, random: () => 0 }).load('a');
    await vi.advanceTimersByTimeAsync(1000);
    expect(open[0].signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(250);
    expect(open).toHaveLength(2);
    open[1].answer(ok()); await settle();
    expect(text((await loading).data)).toBe('data');
  });
});

describe('backoff', () => {
  it.each([[0, 250, 500], [1, 500, 1000]])('doubles, with jitter (random %d: %d ms, then %d ms)', async (random, first, second) => {
    const fetch = vi.fn(async () => { throw reset(); });
    const loading = new AssetQueue({ fetch, random: () => random, baseMs: 500 }).load('a').catch(() => 'failed');
    await vi.advanceTimersByTimeAsync(first - 1); expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1); expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(second - 1); expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1); expect(fetch).toHaveBeenCalledTimes(3);
    expect(await loading).toBe('failed');
  });

  it('waits as long as the server asks, within reason', async () => {
    const answer = (after: string) => new Response('', { status: 429, headers: { 'retry-after': after } });
    const fetch = vi.fn().mockResolvedValueOnce(answer('3')).mockResolvedValueOnce(answer('3600')).mockResolvedValueOnce(ok());
    const loading = new AssetQueue({ fetch }).load('a');
    await vi.advanceTimersByTimeAsync(2999); expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1); expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10_000); expect(fetch).toHaveBeenCalledTimes(3);
    await loading;
  });
});

describe('concurrency', () => {
  it('keeps at most three requests open and starts the next when one ends', async () => {
    const { fetch, open } = hanging(), queue = new AssetQueue({ fetch });
    const all = Promise.all(['a', 'b', 'c', 'd', 'e', 'f'].map((n) => queue.load(n)));
    await settle(); expect(open.map((o) => o.url)).toEqual(['a', 'b', 'c']);
    open[1].answer(ok()); await settle(); expect(open.map((o) => o.url)).toEqual(['a', 'b', 'c', 'd']);
    for (let i = 0; i < 6; i++) { open[i].answer(ok()); await settle(); }
    expect(await all).toHaveLength(6);
  });

  it('holds its place until the whole body has arrived', async () => {
    let end = () => {};
    const slow = new Response(new ReadableStream({ start(c) { end = () => c.close(); } }));
    const fetch = vi.fn().mockResolvedValueOnce(slow).mockResolvedValueOnce(ok()), queue = new AssetQueue({ fetch, limit: 1 });
    const both = [queue.load('a'), queue.load('b')];
    await settle(); expect(fetch).toHaveBeenCalledTimes(1);
    end(); await settle(); expect(fetch).toHaveBeenCalledTimes(2);
    await Promise.all(both);
  });

  it('never exceeds the cap while many files are being retried', async () => {
    let now = 0, most = 0; const tries = new Map<string, number>();
    const fetch = vi.fn(async (url: string) => {
      most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 20)); now--;
      const n = (tries.get(url) ?? 0) + 1; tries.set(url, n);
      if (n < 3) throw reset();
      return ok();
    });
    const queue = new AssetQueue({ fetch }), all = Promise.all(Array.from({ length: 30 }, (_, i) => queue.load(`f${i}`)));
    await vi.runAllTimersAsync();
    expect(await all).toHaveLength(30); expect(most).toBe(3); expect(fetch).toHaveBeenCalledTimes(90);
  });

  it('gives its place away while it waits to retry', async () => {
    const fetch = vi.fn().mockRejectedValueOnce(reset()).mockImplementation(async () => ok()), queue = new AssetQueue({ fetch, limit: 1 });
    const both = [queue.load('a'), queue.load('b')];
    await settle(); expect(fetch.mock.calls.map((c) => c[0])).toEqual(['a', 'b']);
    await vi.runAllTimersAsync(); await Promise.all(both);
  });

  it('takes what is needed first, and equal files in their order', async () => {
    const { fetch, open } = hanging(), queue = new AssetQueue({ fetch, limit: 1 });
    const all = [queue.load('a'), queue.load('planet'), queue.load('city1', { priority: 1 }), queue.load('hand', { priority: 2 }), queue.load('city2', { priority: 1 })];
    for (let i = 0; i < 5; i++) { await settle(); open[i].answer(ok()); }
    await Promise.all(all);
    expect(open.map((o) => o.url)).toEqual(['a', 'hand', 'city1', 'city2', 'planet']);
  });
});

describe('leaving', () => {
  it('starts nothing for a signal that is already aborted', async () => {
    const fetch = vi.fn(), left = AbortSignal.abort();
    await expect(new AssetQueue({ fetch }).load('a', { signal: left })).rejects.toBe(left.reason);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('ends open requests, forgets waiting ones and does not retry', async () => {
    const { fetch, open } = hanging(), queue = new AssetQueue({ fetch, limit: 1 }), leave = new AbortController();
    const mine = Promise.allSettled([queue.load('a', { signal: leave.signal }), queue.load('b', { signal: leave.signal })]);
    const other = queue.load('c');
    await settle(); leave.abort(); await settle();
    expect(open[0].signal.aborted).toBe(true); expect(open.map((o) => o.url)).toEqual(['a', 'c']);
    expect((await mine).every((r) => r.status === 'rejected' && r.reason === leave.signal.reason)).toBe(true);
    open[1].answer(ok()); await other;
    await vi.runAllTimersAsync(); expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('ends a file that waits for its next try at once', async () => {
    const fetch = vi.fn(async () => { throw reset(); }), leave = new AbortController();
    const loading = new AssetQueue({ fetch }).load('a', { signal: leave.signal }).catch((e: unknown) => e);
    await settle(); leave.abort();
    expect(await loading).toBe(leave.signal.reason); expect(vi.getTimerCount()).toBe(0);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('ends a body that is still arriving', async () => {
    const leave = new AbortController();
    const fetch = vi.fn(async (_: string, init?: RequestInit) => new Response(new ReadableStream({ start(c) { init!.signal!.addEventListener('abort', () => c.error(init!.signal!.reason)); } })));
    const loading = new AssetQueue({ fetch }).load('a', { signal: leave.signal }).catch((e: unknown) => e);
    await settle(); leave.abort();
    expect(await loading).toBe(leave.signal.reason); await vi.runAllTimersAsync(); expect(fetch).toHaveBeenCalledTimes(1);
  });
});

it('reports progress up to the whole file', async () => {
  const seen: number[] = [], body = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(1)); c.enqueue(new Uint8Array(3)); c.close(); } });
  await new AssetQueue({ fetch: async () => new Response(body, { headers: { 'content-length': '4' } }) }).load('a', { onProgress: (p) => seen.push(p) });
  expect(seen).toEqual([.25, 1]);
});

it('does not report completion after a valid-sized prefix if more data follows', async () => {
  const body = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(4)); c.enqueue(new Uint8Array(1)); c.close(); } });
  const fetch = vi.fn().mockResolvedValueOnce(new Response(body, { headers: { 'content-length': '4' } }));
  const progress = vi.fn();
  await expect(new AssetQueue({ fetch, attempts: 1 }).load('a', { onProgress: progress })).rejects.toThrow('Excess bytes');
  expect(progress).not.toHaveBeenCalledWith(1);
});
