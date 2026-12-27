import { afterEach, expect, it, vi } from 'vitest';
import { DebugOverlay } from '../src/ui/debugOverlay';
import type { HandFrame } from '../src/tracking/types';
import type { Recorder } from '../src/ui/recorder';
import type { Config } from '../src/config';

function hand(t: number, x: number): HandFrame {
  return { t, hands: [{ handedness: 'Left', score: .9, landmarks: Array.from({ length: 21 }, () => [x, .4, 0]) }] };
}

function fixture(redmi = true, reduced = false) {
  vi.useFakeTimers();
  const ctx = { stroke: vi.fn(), fill: vi.fn(), clearRect: vi.fn(), moveTo: vi.fn(), arc: vi.fn(), beginPath() {}, lineTo() {} };
  const canvas = { clientWidth: 80, clientHeight: 100, width: 0, height: 0, getContext: () => ctx };
  let resize!: () => void;
  const video = { videoWidth: 480, videoHeight: 640, addEventListener: (_: string, cb: () => void) => { resize = cb; } };
  const classList = { toggle() {}, contains: () => false };
  const root = { style: { setProperty() {} }, classList, querySelector: () => video, querySelectorAll: () => [], addEventListener() {} };
  vi.stubGlobal('document', { body: { classList }, createElement: () => ({ setAttribute() {} }), querySelector: (s: string) => s === '#preview canvas' ? canvas : root });
  vi.stubGlobal('devicePixelRatio', 2);
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('ResizeObserver', class {
    constructor(private cb: (records: unknown[]) => void) {}
    observe() { this.cb([{ contentRect: { width: 45.75, height: 61 } }]); }
  });
  const queue = new Map<number, () => void>();
  let seq = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => { queue.set(++seq, cb); return seq; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => queue.delete(id));
  const step = (ms: number) => {
    vi.advanceTimersByTime(ms);
    const jobs = Array.from(queue.values());
    queue.clear();
    for (const job of jobs) job();
  };
  const overlay = new DebugOverlay({} as Config, {} as Recorder, () => true, redmi);
  overlay.show(.75);
  overlay.onFrame(hand(performance.now(), .4), 10);
  step(90);
  overlay.onFrame(hand(performance.now(), .45), 10);
  return { overlay, ctx, queue, step, canvas, resize };
}
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('paints detections immediately and settles between 3D renders, then expires without a render', () => {
  const { overlay, ctx, canvas, step, queue } = fixture();
  expect([canvas.width, canvas.height]).toEqual([92, 122]);
  expect(ctx.stroke).toHaveBeenCalledTimes(2);
  expect(ctx.fill).toHaveBeenCalledTimes(2);
  expect(ctx.arc).toHaveBeenCalledTimes(42);
  overlay.onRender(performance.now());
  expect(ctx.stroke).toHaveBeenCalledTimes(2);
  step(16);
  expect(ctx.stroke).toHaveBeenCalledTimes(3);
  step(50);
  expect(queue.size).toBe(0);
  expect(ctx.stroke).toHaveBeenCalledTimes(4);
  step(450);
  expect(ctx.clearRect).toHaveBeenCalledTimes(5);
});

it.each(['hide', 'loss', 'resize'])('cancels preview ticks on %s', reason => {
  const { overlay, resize, ctx, queue, step } = fixture();
  expect(queue.size).toBe(1);
  if (reason === 'hide') overlay.hide();
  if (reason === 'loss') overlay.onFrame({ t: performance.now(), hands: [] }, 1);
  if (reason === 'resize') {
    resize();
    overlay.onFrame(hand(performance.now() - 5, .5), 10);
  }
  expect(queue.size).toBe(0);
  step(550);
  expect(ctx.stroke).toHaveBeenCalledTimes(2);
  expect(ctx.clearRect).toHaveBeenCalledTimes(3);
});

it('keeps reduced motion direct and leaves non-Redmi interpolation on render', () => {
  const reduced = fixture(true, true);
  expect(reduced.queue.size).toBe(0);
  reduced.overlay.hide();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  const legacy = fixture(false);
  expect(legacy.queue.size).toBe(0);
  legacy.overlay.onRender(performance.now() + 20);
  expect(legacy.ctx.stroke).toHaveBeenCalledTimes(3);
});

it('bridges one missing Redmi detection with stationary pixels and no false hand', () => {
  const { overlay, ctx, step, queue } = fixture();
  step(80);
  const before = ctx.clearRect.mock.calls.length;
  const strokes = ctx.stroke.mock.calls.length;
  const empty = { t: performance.now(), hands: [] };
  overlay.onFrame(empty, 42);
  expect(queue.size).toBe(0);
  step(100);
  expect(ctx.clearRect).toHaveBeenCalledTimes(before);
  expect(ctx.stroke).toHaveBeenCalledTimes(strokes);
  expect(empty.hands).toEqual([]);
  step(16);
  expect(ctx.clearRect).toHaveBeenCalledTimes(before + 1);
});

it('never extends a retained pose on a second miss or a stale capture', () => {
  const { overlay, ctx, step } = fixture();
  step(60);
  ctx.clearRect.mockClear();
  overlay.onFrame({ t: performance.now(), hands: [] }, 40);
  step(20);
  overlay.onFrame({ t: performance.now(), hands: [] }, 15);
  expect(ctx.clearRect).toHaveBeenCalledTimes(1);
  overlay.onFrame(hand(performance.now(), .45), 15);
  step(320);
  overlay.onFrame({ t: performance.now(), hands: [] }, 20);
  ctx.clearRect.mockClear();
  step(31);
  expect(ctx.clearRect).toHaveBeenCalledTimes(1);
});

it('reacquires directly without blending through a gap or clearing the new pose early', () => {
  const { overlay, ctx, step, queue } = fixture();
  step(80);
  overlay.onFrame({ t: performance.now(), hands: [] }, 30);
  step(70);
  const next = hand(performance.now(), .72);
  overlay.onFrame(next, 30);
  expect(queue.size).toBe(0);
  expect(ctx.arc.mock.calls.at(-1)?.[0]).toBeCloseTo(.72 * 92);
  ctx.clearRect.mockClear();
  step(100);
  expect(ctx.clearRect).not.toHaveBeenCalled();
});

it.each(['hide', 'resize'])('clears held pixels immediately on %s', reason => {
  const { overlay, resize, ctx, step } = fixture();
  step(60);
  ctx.clearRect.mockClear();
  overlay.onFrame({ t: performance.now(), hands: [] }, 30);
  expect(ctx.clearRect).not.toHaveBeenCalled();
  if (reason === 'hide') overlay.hide();
  else resize();
  expect(ctx.clearRect).toHaveBeenCalledTimes(1);
  step(500);
  expect(ctx.clearRect).toHaveBeenCalledTimes(1);
});

it.each(['reduced', 'non-Redmi', 'invalid'])('does not bridge %s', reason => {
  const { overlay, ctx, step } = fixture(reason !== 'non-Redmi', reason === 'reduced');
  step(80);
  ctx.clearRect.mockClear();
  overlay.onFrame({ t: performance.now(), hands: [] }, reason === 'invalid' ? 0 : 40);
  expect(ctx.clearRect).toHaveBeenCalledTimes(1);
});
