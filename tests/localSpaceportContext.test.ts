import { expect, it, vi } from 'vitest';
import { GroundContext } from '../src/scene/localSpaceportContext';

function setup() {
  const canvas = Object.assign(new EventTarget(), { dataset: {} }) as HTMLCanvasElement;
  const invalidate = vi.fn();
  const context = new GroundContext(canvas, invalidate);
  const lose = () => canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  const restore = () => canvas.dispatchEvent(new Event('webglcontextrestored'));
  return { canvas, invalidate, context, lose, restore };
}

it('keeps the same ground lease and invalidates once per restoration', () => {
  const { canvas, invalidate, context, lose, restore } = setup();
  restore();
  expect(invalidate).not.toHaveBeenCalled();
  for (let cycle = 1; cycle <= 2; cycle++) {
    expect(lose()).toBe(false);
    expect(context.ready).toBe(false);
    expect(canvas.dataset.groundContext).toBe('lost');
    restore();
    restore();
    expect(invalidate).toHaveBeenCalledTimes(cycle);
    expect(context.ready).toBe(true);
    expect(canvas.dataset.groundContext).toBe('restored');
  }
});

it('does not intercept forced context loss or resurrect a disposed view', () => {
  const { context, invalidate, lose, restore } = setup();
  lose();
  context.dispose();
  context.dispose();
  expect(lose()).toBe(true);
  restore();
  expect(context.ready).toBe(false);
  expect(invalidate).not.toHaveBeenCalled();
});
