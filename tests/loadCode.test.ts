import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadCode } from '../src/net/loadCode';

interface Link { rel: string; href: string; onload(): void; onerror(): void; remove(): void }
/** The page's style sheet links; `answers` says for each new one whether it arrives. */
const links: Link[] = [], answers: boolean[] = [];
const link = (href: string) => { const own: Link = { rel: 'stylesheet', href, onload() {}, onerror() {}, remove: () => { links.splice(links.indexOf(own), 1); } }; return own; };
beforeEach(() => {
  vi.useFakeTimers(); links.length = answers.length = 0;
  vi.stubGlobal('document', {
    querySelectorAll: () => [...links], createElement: () => link(''),
    head: { append: (own: Link) => { links.push(own); const ok = answers.shift(); queueMicrotask(() => (ok ? own.onload() : own.onerror())); } },
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const lost = () => new TypeError('Failed to fetch dynamically imported module: https://x/a.js');

it('asks for a lost piece of code again, up to three times', async () => {
  const load = vi.fn().mockRejectedValueOnce(lost()).mockRejectedValueOnce(lost()).mockResolvedValueOnce('module'), loading = loadCode(load);
  await vi.runAllTimersAsync();
  expect(await loading).toBe('module');
  const never = vi.fn(async () => { throw lost(); }), failed = loadCode(never).catch((e: Error) => e.message);
  await vi.runAllTimersAsync();
  expect(await failed).toContain('Failed to fetch'); expect(never).toHaveBeenCalledTimes(3);
});
it('brings a lost style sheet before the code: Vite does not ask for it a second time', async () => {
  links.push(link('https://x/other.css'), link('https://x/hud.css')); answers.push(false, true);
  const load = vi.fn().mockRejectedValueOnce(new Error('Unable to preload CSS for https://x/hud.css')).mockResolvedValueOnce('module');
  const loading = loadCode(load);
  await vi.runAllTimersAsync();
  expect(await loading).toBe('module'); expect(load).toHaveBeenCalledTimes(2); expect(answers).toEqual([]);
  expect(links.map((l) => l.href)).toEqual(['https://x/other.css', 'https://x/hud.css']);
});
it('gives up when the style sheet is lost three times', async () => {
  answers.push(false, false);
  const load = vi.fn(async () => { throw new Error('Unable to preload CSS for https://x/hud.css'); }), failed = loadCode(load).catch((e: Error) => e.message);
  await vi.runAllTimersAsync();
  expect(await failed).toBe('Unable to preload CSS for https://x/hud.css'); expect(load).toHaveBeenCalledTimes(1);
});
it('does not repeat code that fails by itself', async () => {
  const load = vi.fn(async () => { throw new RangeError('broken'); });
  await expect(loadCode(load)).rejects.toThrow('broken'); expect(load).toHaveBeenCalledTimes(1);
});
