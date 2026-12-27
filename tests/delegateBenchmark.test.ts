import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { DelegateBenchmark } from '../src/tracking/delegateBenchmark';
import { recordHandPresentation } from '../src/tracking/liveDelegateScore';

const assets = { cfg: { ...config.tracking, numHands: 1 }, loader: new Blob(), binary: new Blob(), model: new ArrayBuffer(8) };
const workers: Trial[] = [];
const times = { CPU: [400, 42, 43, 200, 41, 40], GPU: [3, 47, 49, 46, 48, 47] };
let stall = '';
let invalid = '';
let concurrent = false;
let subject: DelegateBenchmark;
const dataset: Record<string, string> = {};

class Trial {
  onmessage?: (event: { data: unknown }) => void;
  delegate!: keyof typeof times;
  closed = false;
  probes = 0;
  constructor() {
    if (workers.some(w => !w.closed)) concurrent = true;
    workers.push(this);
  }
  postMessage(message: { delegate?: keyof typeof times; t: number }) {
    if (message.delegate) {
      this.delegate = message.delegate;
      if (stall !== this.delegate) this.onmessage?.({ data: { ready: true } });
    } else {
      const ms = times[this.delegate][this.probes++];
      this.onmessage?.({ data: { t: message.t, ms: invalid === this.delegate ? NaN : ms, result: {} } });
    }
  }
  terminate() { this.closed = true; }
}

beforeEach(() => {
  workers.length = 0;
  stall = invalid = '';
  concurrent = false;
  subject = new DelegateBenchmark();
  vi.useFakeTimers();
  vi.stubGlobal('Worker', Trial);
  vi.stubGlobal('document', { getElementById: () => ({ dataset }) });
  vi.stubGlobal('OffscreenCanvas', class {
    getContext() { return { fillRect() {} }; }
    transferToImageBitmap() { return { close() {} }; }
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('warms each delegate separately, picks its median and reuses complete evidence only for the same hand count', async () => {
  expect(await subject.choose(assets)).toBe('CPU');
  expect(workers.map(w => [w.delegate, w.probes, w.closed])).toEqual([['CPU', 6, true], ['GPU', 6, true]]);
  expect(concurrent).toBe(false);
  expect(dataset).toMatchObject({ benchmarkCpuMs: '42.00', benchmarkGpuMs: '47.00', benchmarkCached: 'false' });
  expect(await subject.choose(assets)).toBe('CPU');
  expect(dataset.benchmarkCached).toBe('true');
  expect(workers).toHaveLength(2);
  await subject.choose({ ...assets, cfg: { ...assets.cfg, numHands: 2 } });
  expect(workers).toHaveLength(4);
  expect(vi.getTimerCount()).toBe(0);
});

it('can prefer a faster GPU and excludes a cached delegate on live startup failure', async () => {
  const original = times.GPU;
  times.GPU = [200, 20, 30, 40, 15, 70];
  try {
    expect(await subject.choose(assets)).toBe('GPU');
    subject.failed('GPU');
    expect(await subject.choose(assets)).toBe('CPU');
    subject.failed('CPU');
    expect(await subject.choose(assets)).toBeNull();
    expect(workers).toHaveLength(2);
  } finally { times.GPU = original; }
});

it('discards invalid scores, terminates stalled workers and retries incomplete evidence on restart', async () => {
  stall = 'CPU';
  const first = subject.choose(assets);
  await vi.advanceTimersByTimeAsync(3500);
  expect(await first).toBe('GPU');
  expect(workers.every(w => w.closed)).toBe(true);
  stall = '';
  invalid = 'CPU';
  expect(await subject.choose(assets)).toBe('GPU');
  invalid = '';
  expect(await subject.choose(assets)).toBe('CPU');
  expect(workers).toHaveLength(6);
  expect(vi.getTimerCount()).toBe(0);
});

it('stops immediately on camera cancellation without probing the next delegate', async () => {
  stall = 'CPU';
  const abort = new AbortController();
  const first = subject.choose(assets, abort.signal);
  abort.abort();
  await expect(first).rejects.toMatchObject({ name: 'AbortError' });
  expect(workers).toHaveLength(1);
  expect(workers[0].closed).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

it('uses real render pressure only between camera starts and still excludes failed delegates', async () => {
  expect(await subject.choose(assets)).toBe('CPU');
  const sample = subject.live.observe(1, 'CPU');
  for (let i = 1; i <= 24; i++) {
    recordHandPresentation();
    sample(i * 100, i * 100 + 80, true);
  }
  expect(dataset.benchmarkWinner).toBe('CPU');
  expect(await subject.choose(assets)).toBe('GPU');
  expect(workers).toHaveLength(2);
  subject.failed('GPU');
  expect(await subject.choose(assets)).toBe('CPU');
});

it.each([1, 2])('starts %i-hand Redmi Auto on CPU without probing or presenting stale benchmark times', async numHands => {
  const current = { ...assets, cfg: { ...assets.cfg, numHands } };
  await subject.choose(current);
  expect(dataset).toMatchObject({ benchmarkPolicy: 'probe', benchmarkCpuMs: '42.00', benchmarkGpuMs: '47.00' });
  expect(workers).toHaveLength(2);

  expect(await subject.choose(current, undefined, true)).toBe('CPU');
  expect(dataset).toMatchObject({
    benchmarkPolicy: 'cpu-first', benchmarkWinner: 'CPU',
    benchmarkCpuMs: '', benchmarkGpuMs: '', benchmarkCached: 'false',
  });
  expect(workers).toHaveLength(2);
  expect(vi.getTimerCount()).toBe(0);
});

it('retains CPU after healthy hands, trials GPU under pressure and keeps that decision page-local', async () => {
  const start = () => subject.choose(assets, undefined, true);
  const sample = (delegate: 'CPU' | 'GPU', frames: number) => {
    const observe = subject.live.observe(1, delegate);
    for (let i = 1; i <= 24; i++) {
      for (let j = 0; j < frames; j++) recordHandPresentation();
      observe(i * 100, i * 100 + 80, true);
    }
  };
  expect(await start()).toBe('CPU');
  sample('CPU', 4);
  expect(await start()).toBe('CPU');
  sample('CPU', 1);
  expect(dataset.benchmarkWinner).toBe('CPU');
  expect(await start()).toBe('GPU');
  sample('GPU', 4);
  expect(await start()).toBe('GPU');
  expect(await new DelegateBenchmark().choose(assets, undefined, true)).toBe('CPU');
  expect(workers).toHaveLength(0);
});

it('respects cancellation and failure exclusions without live or synthetic probes in CPU-first mode', async () => {
  const abort = new AbortController();
  abort.abort();
  await expect(subject.choose(assets, abort.signal, true)).rejects.toMatchObject({ name: 'AbortError' });
  subject.failed('CPU');
  expect(await subject.choose(assets, undefined, true)).toBe('GPU');
  subject.failed('GPU');
  expect(await subject.choose(assets, undefined, true)).toBeNull();
  expect(dataset.benchmarkWinner).toBe('main');
  expect(workers).toHaveLength(0);
});

it('keeps two-hand CPU pressure local to that hand count until restart, and skips failed workers', async () => {
  const two = { ...assets, cfg: { ...assets.cfg, numHands: 2 } };
  const start = () => subject.choose(two, undefined, true);
  expect(await start()).toBe('CPU');
  const observe = subject.live.observe(2, 'CPU');
  for (let i = 1; i <= 24; i++) {
    recordHandPresentation();
    observe(i * 100, i * 100 + 80, true);
  }
  expect(dataset.benchmarkWinner).toBe('CPU');
  expect(await subject.choose(assets, undefined, true)).toBe('CPU');
  expect(await start()).toBe('GPU');
  subject.failed('GPU');
  expect(await start()).toBe('CPU');
  subject.failed('CPU');
  expect(await start()).toBeNull();
  expect(workers).toHaveLength(0);
  expect(vi.getTimerCount()).toBe(0);
});
