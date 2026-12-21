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
