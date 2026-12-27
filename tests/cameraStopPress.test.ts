import { expect, it } from 'vitest';
import { CameraStopPress } from '../src/ui/idle';

it('keeps the stop target in place through release until a native click', () => {
  const press = new CameraStopPress();
  expect(press.holding(0)).toBe(false);
  press.begin(4);
  expect(press.holding(4000)).toBe(true);
  press.release(4, 4000);
  expect(press.holding(4210)).toBe(true);
  press.clear();
  expect(press.holding(4210)).toBe(false);
});

it('ignores unrelated fingers and clears a cancelled stop immediately', () => {
  const press = new CameraStopPress();
  press.begin(7);
  press.release(8, 100);
  press.clear(8);
  expect(press.holding(900)).toBe(true);
  press.clear(7);
  expect(press.holding(900)).toBe(false);
});

it('bounds the hold after a drag with no click and allows a fresh press', () => {
  const press = new CameraStopPress();
  press.begin(1);
  press.release(1, 40);
  expect(press.holding(540)).toBe(false);
  press.begin(2);
  press.release(1, 600);
  expect(press.holding(1200)).toBe(true);
  press.clear();
  expect(press.holding(1200)).toBe(false);
});
