import { describe, expect, it } from 'vitest';
import { DestinationPicker, type PickerInput } from '../src/app/destinationPicker';

const view = { width: 392, height: 784 };
const targets = [{ baseId: 'jezero', x: 196, y: 392, r: 28 }, { baseId: 'moon', x: 330, y: 392, r: 28 }];
const ctx = { active: true, mobile: true, selected: 'jezero', atlas: true, terminal: 'select' as const, confirmByGesture: true };
function sample(t: number, pose: 'point' | 'fist' = 'point'): PickerInput {
  return { t, hand: true, pose, rawPose: pose, thumbsUp: false, pointer: { x: pose === 'point' ? .5 : 330 / 392, y: .5 } };
}

describe('mobile atlas at Redmi detector cadence', () => {
  it.each([185, 232, 328])('retains the pointer and freezes a scan through a fist at %i ms', gap => {
    const picker = new DestinationPicker();
    for (let n = 0; n < 6; n++) {
      expect(picker.observe(sample(n * gap), targets, view, ctx)).toEqual({});
      if (n) expect(picker.cursorAt((n + 1) * gap - 1, 392, 784)?.x).toBe(.5);
    }
    expect(picker.scanned).toBe(true);
    for (let n = 6; n < 8; n++) {
      expect(picker.observe(sample(n * gap, 'fist'), targets, view, ctx)).toEqual({});
      expect(picker.cursorAt((n + 1) * gap - 1, 392, 784)?.x).toBe(.5);
    }
    expect(picker.observe(sample(8 * gap, 'fist'), targets, view, ctx)).toEqual({ confirm: true });
    expect(picker.observe(sample(9 * gap, 'fist'), targets, view, ctx)).toEqual({});
  });

  it.each(['loss', 'stall', 'rotation', 'camera off'])('never carries a scan across %s', reason => {
    const picker = new DestinationPicker();
    for (const t of [0, 185, 417, 650, 978, 1210]) picker.observe(sample(t), targets, view, ctx);
    expect(picker.scanned).toBe(true);
    if (reason === 'loss') picker.observe({ ...sample(1300), hand: false, pointer: null, pose: null }, targets, view, ctx);
    if (reason === 'rotation') picker.setViewport(784, 392);
    if (reason === 'camera off') picker.trackingLost();
    const t = reason === 'stall' ? 1611 : 1442;
    expect(picker.cursorAt(t, 392, 784)).toBeNull();
    for (let n = 0; n < 6; n++) expect(picker.observe(sample(t + n * 232, 'fist'), targets, view, ctx)).toEqual({});
    expect(picker.scanned).toBe(false);
  });

  it('retains desktop expiry even on a narrow window', () => {
    const picker = new DestinationPicker();
    for (let n = 0; n < 10; n++) picker.observe(sample(n * 232), targets, view, { ...ctx, mobile: false });
    expect(picker.cursorAt(9 * 232 + 141, 392, 784)).toBeNull();
    expect(picker.scanned).toBe(false);
  });
});

describe('late mobile preview and isolated detector misses', () => {
  const missing = (t: number): PickerInput => ({ t, hand: false, pose: null, pointer: null, thumbsUp: false });

  it('keeps the actual reply visible between camera results without buying lock time', () => {
    const picker = new DestinationPicker();
    const feed = (t: number, pose: 'point' | 'fist' = 'point') =>
      picker.observe(sample(t, pose), targets, view, { ...ctx, receivedAt: t + 240 });
    for (const t of [0, 155, 360, 605]) {
      expect(feed(t)).toEqual({});
      expect(picker.cursorAt(t + 484, 392, 784)?.x).toBe(.5);
      expect(picker.scanned).toBe(t === 605);
    }
    for (const t of [820, 1060]) {
      expect(feed(t, 'fist')).toEqual({});
      expect(picker.displayCursor(t + 478, 392, 784, false)).toMatchObject({ state: 'fist', pointer: { x: .5 } });
      expect(picker.cursorAt(t + 501, 392, 784)).toBeNull();
    }
    expect(feed(1300, 'fist')).toEqual({ confirm: true });
  });

  it('pauses only partial dwell across one miss, then needs a fresh point and more dwell', () => {
    const picker = new DestinationPicker();
    for (const t of [0, 180, 395]) picker.observe(sample(t), targets, view, ctx);
    expect(picker.focusProgress).toBeCloseTo(2 / 3);
    picker.observe(missing(640), targets, view, ctx);
    expect(picker.cursorAt(650, 392, 784)).toBeNull();
    expect(picker.observe(sample(885), targets, view, ctx)).toEqual({});
    expect(picker.focusProgress).toBeCloseTo(2 / 3);
    expect(picker.scanned).toBe(false);
    picker.observe(sample(1080), targets, view, ctx);
    expect(picker.scanned).toBe(true);
  });

  it.each(['miss', 'other', 'fist', 'stall', 'reset'])('does not reuse suspended dwell after %s', scenario => {
    const picker = new DestinationPicker();
    for (const t of [0, 180, 395]) picker.observe(sample(t), targets, view, ctx);
    picker.observe(missing(585), targets, view, ctx);
    if (scenario === 'reset') picker.trackingLost();
    const next = scenario === 'miss' ? missing(760)
      : scenario === 'other' ? { ...sample(760), pointer: { x: 330 / 392, y: .5 } }
      : sample(scenario === 'stall' ? 1000 : 760, scenario === 'fist' ? 'fist' : 'point');
    expect(picker.observe(next, targets, view, ctx)).toEqual({});
    expect(picker.focusProgress).toBe(0);
    expect(picker.scanned).toBe(false);
  });

  it('does not change desktop grace or revive expired replies', () => {
    for (const [mobile, receivedAt] of [[false, 200], [true, 251]] as const) {
      const picker = new DestinationPicker();
      picker.observe(sample(0), targets, view, { ...ctx, mobile, receivedAt });
      expect(picker.cursorAt(300, 392, 784)).toBeNull();
    }
  });
});
