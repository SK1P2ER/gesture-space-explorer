import { describe, expect, it } from 'vitest';
import { AtlasMotion } from '../src/app/atlasMotion';

const start = { x: .3, y: .4 };
const next = { x: .35, y: .4 };

describe('mobile atlas display between sparse detections', () => {
  it.each([232, 328])('eases a step at %i ms without extrapolation or delayed lock', (gap) => {
    const motion = new AtlasMotion();
    motion.mobileIntervalMs = gap;
    motion.frame(0, start, 'idle', false);
    let x = start.x;
    for (let t = 16; t < gap; t += 16) {
      const shown = motion.frame(t, next, 'scanning', false).pointer!;
      expect(shown.y).toBe(next.y);
      expect(shown.x).toBeGreaterThanOrEqual(x);
      expect(shown.x).toBeLessThanOrEqual(next.x);
      if (t === 16) expect(shown.x).toBeLessThan(.315);
      x = shown.x;
    }
    expect(x).toBeGreaterThan(.348);
    expect(motion.frame(gap, next, 'lost', false).pointer!.x).toBe(x);
    expect(motion.frame(gap + 16, start, 'fist', false).pointer).toEqual(start);
  });

  it('respects reduced motion and clears mobile timing on reset', () => {
    const motion = new AtlasMotion();
    motion.mobileIntervalMs = 328;
    motion.frame(0, start, 'idle', false);
    expect(motion.frame(16, next, 'idle', true).pointer).toEqual(next);
    expect(motion.frame(32, null, 'lost', false).pointer).toBeNull();
    const desktop = new AtlasMotion();
    for (const cursor of [desktop, motion]) cursor.frame(48, start, 'idle', false);
    expect(motion.frame(64, next, 'idle', false)).toEqual(desktop.frame(64, next, 'idle', false));
  });
});
