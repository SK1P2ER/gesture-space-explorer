import { expect, it } from 'vitest';
import { AtlasViewClock, drawBehindAtlas } from '../src/performance/atlasRender';

it('skips covered mobile base draws and resumes on the first uncovered frame', () => {
  expect([false, true, true, false].map(visible => drawBehindAtlas(true, true, visible, false)))
    .toEqual([true, false, false, true]);
});

it('keeps desktop, captures and launch or docking transitions drawing', () => {
  expect(drawBehindAtlas(false, true, true, false)).toBe(true);
  expect(drawBehindAtlas(true, true, true, true)).toBe(true);
  expect(drawBehindAtlas(true, false, true, false)).toBe(true);
});

it('paces covered visuals without losing elapsed time or delaying a capture', () => {
  const clock = new AtlasViewClock();
  expect(clock.advance(true, 0.06)).toBeNull();
  expect(clock.advance(true, 0.05)).toBeCloseTo(0.11);
  expect(clock.advance(true, 0.02)).toBeNull();
  expect(clock.advance(false, 0.01)).toBeCloseTo(0.03);
  expect(clock.advance(false, 0.01)).toBe(0.01);
});
