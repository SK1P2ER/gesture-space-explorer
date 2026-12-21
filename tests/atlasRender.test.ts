import { expect, it } from 'vitest';
import { drawBehindAtlas } from '../src/performance/atlasRender';

it('skips covered mobile base draws and resumes on the first uncovered frame', () => {
  expect([false, true, true, false].map(visible => drawBehindAtlas(true, true, visible, false)))
    .toEqual([true, false, false, true]);
});

it('keeps desktop, captures and launch or docking transitions drawing', () => {
  expect(drawBehindAtlas(false, true, true, false)).toBe(true);
  expect(drawBehindAtlas(true, true, true, true)).toBe(true);
  expect(drawBehindAtlas(true, false, true, false)).toBe(true);
});
