import { afterEach, expect, it, vi } from 'vitest';
import { AtlasLight } from '../src/ui/atlasLight';

afterEach(() => vi.unstubAllGlobals());

function fixture() {
  const hint = { isConnected: false, textContent: '', setAttribute() {}, remove() { this.isConnected = false; } };
  const ctx = {
    canvas: { width: 16, height: 12 },
    drawImage: vi.fn(), clearRect: vi.fn(),
    getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(16 * 12 * 4).fill(30) })),
  };
  let open = true;
  const root = { lang: 'en' };
  vi.stubGlobal('document', {
    documentElement: root,
    body: { classList: { contains: (key: string) => open && key === 'atlas-open' } },
    createElement: (tag: string) => tag === 'canvas' ? { getContext: () => ctx } : hint,
  });
  const video = { readyState: 2 } as HTMLVideoElement;
  const status = { after() { hint.isConnected = true; } } as HTMLElement;
  return { light: new AtlasLight(video, status), ctx, hint, root, close: () => { open = false; } };
}

it('samples at most twice per second on sustained hand loss, clears pixels and localizes the hint', () => {
  const { light, ctx, hint, root } = fixture();
  for (let t = 0; t < 1000; t += 20) light.update(t, false);
  expect(ctx.drawImage).toHaveBeenCalledTimes(2);
  expect(ctx.clearRect).toHaveBeenCalledTimes(2);
  expect(hint.isConnected).toBe(false);
  light.update(1000, false);
  expect(hint.isConnected).toBe(true);
  expect(hint.textContent).toBe('Light your hand');
  root.lang = 'ja';
  light.update(1500, false);
  expect(hint.textContent).toBe('手元を明るく');
  root.lang = 'my';
  light.update(2000, false);
  expect(hint.textContent).toBe('လက်ကို အလင်းပေးပါ');
  light.update(2010, true);
  expect(hint.isConnected).toBe(false);
  light.update(2040, false);
  expect(ctx.drawImage).toHaveBeenCalledTimes(5);
});

it('does not suggest more light in a bright scene or interrupt tracking on failed readback', () => {
  const { light, ctx, hint, close } = fixture();
  ctx.getImageData.mockReturnValue({ data: new Uint8ClampedArray(16 * 12 * 4).fill(150) });
  for (const t of [0, 500, 1000]) light.update(t, false);
  expect(hint.isConnected).toBe(false);
  ctx.getImageData.mockImplementationOnce(() => { throw Error('readback denied'); });
  light.update(1500, false);
  expect(ctx.clearRect).toHaveBeenCalledTimes(4);
  close();
  light.update(2000, false);
  expect(ctx.drawImage).toHaveBeenCalledTimes(4);
});
