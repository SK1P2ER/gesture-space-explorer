import { describe, expect, it } from 'vitest';
import { MobileGovernor } from '../src/performance/mobileGovernor';

function run(governor: MobileGovernor, hz: number, seconds: number) {
  const changes: number[] = [];
  for (let i = 0; i < hz * seconds; i++) {
    if (governor.frame(1000 / hz)) changes.push(governor.scale);
  }
  return changes;
}

describe('mobile adaptive presentation', () => {
  it('ignores spikes and pauses and clears incomplete pressure windows', () => {
    const g = new MobileGovernor();
    for (const pause of [251, 15_000, NaN, Infinity, 0, -1]) {
      expect(run(g, 20, 1.5)).toEqual([]);
      expect(g.frame(pause)).toBe(false);
    }
    for (let i = 0; i < 12; i++) {
      expect(g.frame(130)).toBe(false);
      expect(run(g, 60, 1)).toEqual([]);
    }
    expect(g.scale).toBe(1);
    expect(g.reducedEffects).toBe(false);
  });

  it('separates degradation and recovery thresholds with a settling period after resizing', () => {
    const g = new MobileGovernor();
    expect(run(g, 40, 2)).toEqual([0.85]);
    expect(g.tier).toBe('balanced');
    expect(g.reducedEffects).toBe(true);
    expect(run(g, 20, 1.5)).toEqual([]);
    expect(run(g, 45, 10)).toEqual([]);
    expect(run(g, 60, 4)).toEqual([]);
    expect(run(g, 60, 2)).toEqual([1]);
    expect(g.tier).toBe('high');
  });

  it('holds economy on a 30 Hz display and recovers on sustained 60 Hz', () => {
    const g = new MobileGovernor();
    expect(run(g, 20, 30)).toEqual([0.85, 0.75, 0.65]);
    expect(g.targetFps).toBe(30);
    expect(run(g, 30, 30)).toEqual([0.75]);
    expect(g.tier).toBe('economy');
    expect(run(g, 60, 15)).toEqual([0.85, 1]);
    expect(g.targetFps).toBe(60);
  });

  it('extends the cooldown if a recovery immediately overloads the device', () => {
    const g = new MobileGovernor();
    expect(run(g, 40, 2)).toEqual([0.85]);
    expect(run(g, 60, 7)).toEqual([1]);
    expect(run(g, 40, 4)).toEqual([0.85]);
    expect(run(g, 60, 18)).toEqual([]);
    expect(run(g, 60, 10)).toEqual([1]);
  });

  it('keeps quality through a pause but restores full resolution on explicit reset', () => {
    const g = new MobileGovernor();
    run(g, 20, 15);
    g.resetTiming();
    expect(g.scale).toBe(0.65);
    expect(g.frame(120_000)).toBe(false);
    expect(g.scale).toBe(0.65);
    g.reset();
    expect(g.scale).toBe(1);
    expect(g.tier).toBe('high');
    expect(g.shouldDraw(0)).toBe(true);
  });

  it.each([60, 90, 120, 144])('paces both targets on %i Hz without drift', hz => {
    const g = new MobileGovernor();
    function count() {
      let frames = 0;
      for (let i = 0; i < hz * 10; i++) {
        if (g.shouldDraw(1000 * i / hz)) frames++;
      }
      return frames;
    }
    expect(count()).toBe(600);
    run(g, 20, 15);
    expect(count()).toBe(300);
    expect(g.targetMs).toBeCloseTo(1000 / 60);
  });

  it('does not replay missed slots and always honors explicit draws', () => {
    const g = new MobileGovernor();
    expect(g.shouldDraw(1)).toBe(true);
    expect(g.shouldDraw(3)).toBe(false);
    expect(g.shouldDraw(3, true)).toBe(true);
    expect(g.shouldDraw(10_000)).toBe(true);
    expect(g.shouldDraw(10_001)).toBe(false);
    expect(g.shouldDraw(0)).toBe(true);
    expect(g.shouldDraw(NaN)).toBe(false);
  });
});
