import { afterEach, expect, it, vi } from 'vitest';
import { mountHandTrials } from '../src/performance/handProtocol';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('matches timed physical cues, excludes expired replies and separates discrete commands', () => {
  vi.useFakeTimers();
  const win = Object.assign(new EventTarget(), { setInterval, clearInterval });
  const button = { style: {}, dataset: { results: '' }, onclick: () => {} };
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    createElement: () => button, body: { append: vi.fn() },
  }));
  const action = mountHandTrials();
  const sample = (labels: string[], reason = 'ok') => win.dispatchEvent(new CustomEvent('hand-audit',
    { detail: { labels, reason, t: performance.now() } }));
  sample([]);
  button.onclick();
  vi.advanceTimersByTime(2000);
  sample([], 'expired');
  action(performance.now(), 'rotate');
  vi.advanceTimersByTime(200);
  sample([]);
  action(performance.now(), 'confirm');
  vi.advanceTimersByTime(6000);
  sample(['Right']);
  vi.advanceTimersByTime(28000);
  const [none, left, right] = JSON.parse(button.dataset.results);
  expect(none).toMatchObject({ samples: 1, falseGestures: 1 });
  expect(left.identityAccuracy).toBe(1);
  expect(right.identityAccuracy).toBeNull();
});
