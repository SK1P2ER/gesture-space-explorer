import { describe, expect, it, vi } from 'vitest';
import { AtlasTargets } from '../src/ui/atlasTargets';

const field = { x: 20, y: 90, width: 790, height: 410 };

describe('Atlas gesture target measurements', () => {
  it('reuses all nine stationary hit boxes across 120 frames', () => {
    const measure = vi.fn(() => Array.from({ length: 9 }, (_, i) => ({ x: i * 50, y: 50, r: 20, baseId: String(i) })));
    const cache = new AtlasTargets(measure);
    const first = cache.read(field, 1200, 700, 'cape');
    for (let n = 0; n < 120; n++) expect(cache.read({ ...field }, 1200, 700, 'cape')).toBe(first);
    expect(measure).toHaveBeenCalledTimes(1);
  });

  it('refreshes after scrolling, container resize, viewport change, base change and reopen', () => {
    const measure = vi.fn(() => []);
    const cache = new AtlasTargets(measure);
    cache.read(field, 1200, 700, 'cape');
    const scrolled = { ...field, y: 32 };
    cache.read(scrolled, 1200, 700, 'cape');
    const resized = { ...scrolled, height: 300 };
    cache.read(resized, 1200, 700, 'cape');
    cache.read(resized, 700, 1200, 'cape');
    cache.read(resized, 700, 1200, 'jezero');
    cache.clear();
    cache.read(resized, 700, 1200, 'jezero');
    expect(measure).toHaveBeenCalledTimes(6);
  });
});
