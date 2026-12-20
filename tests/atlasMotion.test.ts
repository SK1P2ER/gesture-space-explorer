import { describe, expect, it } from 'vitest';
import { AtlasMotion } from '../src/app/atlasMotion';
import { DestinationPicker, PICKER, type PickerInput } from '../src/app/destinationPicker';

const start = { x: 0.25, y: 0.5 };
const end = { x: 0.5, y: 0.5 };

describe('AtlasMotion', () => {
  it.each([30, 60, 120])('follows a step without overshoot at %i Hz', (hz) => {
    const motion = new AtlasMotion();
    motion.frame(0, start, 'idle', false);
    let x = start.x;
    for (let frame = 1; frame <= hz / 10; frame++) {
      const next = motion.frame((frame * 1000) / hz, end, 'idle', false).pointer!;
      expect(next.x).toBeGreaterThan(x);
      expect(next.x).toBeLessThanOrEqual(end.x);
      expect(next.y).toBe(end.y);
      x = next.x;
      if (frame === hz / 30) {
        const fraction = (x - start.x) / (end.x - start.x);
        expect(fraction).toBeGreaterThan(0.8);
        expect(fraction).toBeLessThan(0.92);
      }
    }
    expect(end.x - x).toBeLessThan(0.005);
  });

  it('holds through a missed detection and eases out of lock more gently than a sweep', () => {
    const motion = new AtlasMotion();
    motion.frame(0, start, 'locked', false);
    expect(motion.frame(16, end, 'lost', false)).toEqual({ pointer: start, state: 'lost' });
    const release = motion.frame(32, end, 'idle', false);
    expect(release.state).toBe('moving');
    expect(release.pointer!.x).toBeGreaterThan(start.x);
    motion.reset();
    expect(motion.frame(48, start, 'idle', false).pointer).toEqual(start);
    const sweep = motion.frame(64, end, 'idle', false);
    expect(sweep.pointer!.x).toBeGreaterThan(release.pointer!.x);
  });

  it('uses the current position immediately after a gap, missing pointer or reduced motion', () => {
    const motion = new AtlasMotion();
    motion.frame(0, start, 'idle', false);
    expect(motion.frame(16, end, 'idle', true)).toEqual({ pointer: end, state: 'idle' });
    expect(motion.frame(300, start, 'idle', false).pointer).toEqual(start);
    expect(motion.frame(316, null, 'lost', false)).toEqual({ pointer: null, state: undefined });
    expect(motion.frame(332, end, 'idle', false).pointer).toEqual(end);
  });
});

const view = { width: 400, height: 400 };
const targets = [
  { baseId: 'jezero', x: 100, y: 200, r: 28 },
  { baseId: 'kraken', x: 200, y: 200, r: 28 },
];
function atlas() {
  const picker = new DestinationPicker();
  const ctx = { active: true, selected: 'jezero', atlas: true, terminal: 'select' as const, confirmByGesture: true };
  const point = (t: number, x: number, rawPose: PickerInput['rawPose'] = 'point') =>
    picker.observe(
      { t, pose: 'point', rawPose, pointer: { x: x / 400, y: 0.5 }, hand: true, thumbsUp: false },
      targets,
      view,
      ctx,
    );
  const draw = (t: number) => picker.displayCursor(t, view.width, view.height, false);
  return { picker, point, draw };
}

describe('Atlas display cursor', () => {
  it('pulls the display towards the target between detections without earning dwell or changing hit tests', () => {
    const { picker, point, draw } = atlas();
    point(0, 160);
    const near = draw(0);
    expect(near.state).toBe('near');
    expect(near.pointer!.x).toBeGreaterThan(0.4);
    expect(near.pointer!.x).toBeLessThan(0.5);
    for (let t = 50; t < PICKER.selectMs; t += 50) {
      expect(point(t, 160)).toEqual({});
      draw(t);
    }
    const progress = picker.focusProgress;
    const a = draw(416);
    const b = draw(432);
    expect(a.state).toBe('scanning');
    expect(a.pointer!.x).toBeGreaterThan(near.pointer!.x);
    expect(b.pointer!.x).toBeGreaterThan(a.pointer!.x);
    expect(picker.cursorAt(432, 400, 400)?.x).toBeCloseTo(0.4);
    expect(picker.focusProgress).toBe(progress);
    expect(picker.scanned).toBe(false);
    expect(point(450, 160)).toEqual({ select: 'kraken' });
    expect(draw(450).state).toBe('locked');
  });

  it('does not pull the cursor back off a nearly scanned planet on one uncertain pose', () => {
    const { picker, point, draw } = atlas();
    for (let t = 0; t <= 400; t += 50) {
      point(t, 140);
      draw(t);
    }
    const before = draw(416).pointer!;
    const progress = picker.focusProgress;
    picker.observe({ t: 433, pose: 'point', rawPose: 'none', pointer: null, previewPoint: end,
      hand: true, thumbsUp: false }, targets, view,
      { active: true, selected: 'jezero', atlas: true, terminal: 'select', confirmByGesture: true });
    expect(draw(449).pointer).toEqual(before);
    expect(picker.focusProgress).toBe(progress);
    expect(point(466, 140)).toEqual({});
    expect(picker.focusProgress).toBe(progress);
  });

  it('requires fresh dwell after the camera stalls past the atlas grace period', () => {
    const { picker, point, draw } = atlas();
    for (let t = 0; t <= 400; t += 50) point(t, 160);
    expect(draw(601).pointer).toBeNull();
    expect(point(615, 160)).toEqual({});
    expect(picker.focusProgress).toBe(0);
    expect(picker.scanned).toBe(false);
  });

  it('pins a curling fingertip immediately and releases on deliberate retargeting', () => {
    const { picker, point, draw } = atlas();
    for (let t = 0; t <= PICKER.selectMs; t += 50) {
      point(t, 140);
      draw(t);
    }
    expect(point(466, 200, 'fist')).toEqual({});
    expect(draw(466)).toEqual({ pointer: start, state: 'fist' });
    expect(picker.confirmProgress).toBe(0);
    expect(point(516, 200)).toEqual({});
    expect(picker.scanned).toBe(false);
    const next = draw(516);
    expect(next.state).toBe('near');
    expect(next.pointer!.x).toBeGreaterThan(start.x);
    expect(next.pointer!.x).toBeLessThan(end.x);
    picker.trackingLost();
    expect(draw(532).pointer).toBeNull();
  });
});
