import { afterEach, expect, it, vi } from 'vitest';

const sample = { pose: 'fist', hand: true, raw: true, strict: false, waiting: true, progress: 0 };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('does not access the preview without explicit boarding debug opt-in', async () => {
  vi.stubGlobal('location', { search: '?debug&boardingDebug=0' });
  const { updateBoardingDebug } = await import('../src/ui/boardingDebug');
  expect(() => updateBoardingDebug(sample)).not.toThrow();
});

it('shows the current raw/strict split, release and hold only in the camera preview', async () => {
  vi.stubGlobal('location', { search: '?boardingDebug=1' });
  const append = vi.fn();
  const label = { remove: vi.fn(), style: { cssText: '' }, setAttribute: vi.fn(), textContent: '' };
  vi.stubGlobal('document', {
    querySelector: (selector: string) => selector === '#preview .mirror' ? { append } : null,
    createElement: () => label,
  });
  const { updateBoardingDebug } = await import('../src/ui/boardingDebug');
  updateBoardingDebug(sample);
  expect(label.textContent).toBe('fist\nR1 S0 WAIT');
  expect(label.style.cssText).toContain('pointer-events:none');
  updateBoardingDebug({ ...sample, waiting: false, strict: true, progress: 0.5 });
  expect(label.textContent).toBe('fist\nR1 S1 50%');
  updateBoardingDebug({ ...sample, hand: false, waiting: false });
  expect(label.textContent).toBe('no hand\nR- S- 0%');
  expect(append).toHaveBeenCalledExactlyOnceWith(label);
  updateBoardingDebug(null);
  expect(label.remove).toHaveBeenCalledOnce();
});
