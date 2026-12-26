import { afterEach, expect, it, vi } from 'vitest';
import { SharedLoad, within } from '../src/net/sharedLoad';

afterEach(() => { vi.useRealTimers(); });
function work() {
  const signals: AbortSignal[] = [], answers: ((v: string) => void)[] = [];
  return { signals, answers, run: (signal: AbortSignal) => new Promise<string>((resolve, reject) => { signals.push(signal); answers.push(resolve); signal.addEventListener('abort', () => reject(signal.reason)); }) };
}

it('loads once for several views and keeps the result', async () => {
  const w = work(), shared = new SharedLoad<string>(), a = shared.get('high', w.run), b = shared.get('high', w.run);
  w.answers[0]('city');
  expect(await Promise.all([a, b, shared.get('high', w.run)])).toEqual(['city', 'city', 'city']); expect(w.signals).toHaveLength(1);
});
it('goes on while another view still needs it, and stops when the last one leaves', async () => {
  const w = work(), shared = new SharedLoad<string>(), one = new AbortController(), two = new AbortController();
  const a = shared.get('high', w.run, one.signal).catch(() => 'left'), b = shared.get('high', w.run, two.signal).catch(() => 'left');
  one.abort(); expect(await a).toBe('left'); expect(w.signals[0].aborted).toBe(false);
  two.abort(); expect(await b).toBe('left'); expect(w.signals[0].aborted).toBe(true);
  const again = shared.get('high', w.run); w.answers[1]('city'); expect(await again).toBe('city');
});
it('keeps a finished result when its view leaves', async () => {
  const w = work(), shared = new SharedLoad<string>(), one = new AbortController(), a = shared.get('high', w.run, one.signal);
  w.answers[0]('city'); await a; one.abort();
  expect(await shared.get('high', w.run)).toBe('city'); expect(w.signals).toHaveLength(1);
});
it('forgets a failure, so the next visit can load again', async () => {
  const shared = new SharedLoad<string>();
  await expect(shared.get('high', async () => { throw new Error('no'); })).rejects.toThrow('no');
  expect(await shared.get('high', async () => 'city')).toBe('city');
});
it('ends the work when time is up, and when the view leaves', async () => {
  vi.useFakeTimers();
  const w = work(), late = within(1000, undefined, w.run).catch((e: Error) => e.message);
  await vi.advanceTimersByTimeAsync(1000); expect(await late).toBe('No answer within 1000 ms'); expect(w.signals[0].aborted).toBe(true);
  const leave = new AbortController(), left = within(1000, leave.signal, w.run).catch((e: unknown) => e);
  leave.abort(); expect(await left).toBe(leave.signal.reason); expect(w.signals[1].aborted).toBe(true); expect(vi.getTimerCount()).toBe(0);
});

it('a failed optional download cancels its siblings without cancelling the city', async () => {
  const parent = new AbortController(), w = work(), failure = new Error('missing skin');
  const download = within(1000, parent.signal, end => Promise.all([w.run(end), Promise.reject(failure)]));
  await expect(download).rejects.toBe(failure);
  expect(w.signals[0].reason).toBe(failure);
  expect(parent.signal.aborted).toBe(false);
});

it('the last rejected shared view releases its sibling downloads', async () => {
  const shared = new SharedLoad<string[]>(), w = work(), failure = new Error('broken mesh');
  const load = (end: AbortSignal) => Promise.all([w.run(end), Promise.reject(failure)]);
  const views = await Promise.allSettled([shared.get('city', load), shared.get('city', load)]);
  expect(views.every(v => v.status === 'rejected' && v.reason === failure)).toBe(true);
  expect(w.signals).toHaveLength(1);
  expect(w.signals[0].aborted).toBe(true);
});
