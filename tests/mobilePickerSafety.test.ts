import { describe, expect, it } from 'vitest';
import { DestinationPicker, type PickerInput } from '../src/app/destinationPicker';

function mobileBooking() {
  const picker = new DestinationPicker();
  const view = { width: 392, height: 784 };
  const targets = [{ baseId: 'jezero', x: 196, y: 392, r: 28 }];
  let t = 0;
  function observe(gesture: 'point' | 'fist' | 'palm' | 'thumb' | null, boarding = false) {
    const pose = gesture === 'thumb' ? 'fist' : gesture;
    t += 232;
    const sample: PickerInput = {
      t, pose, rawPose: pose ?? undefined, hand: gesture !== null, palmX: .5,
      pointer: pose === 'point' ? { x: .5, y: .5 } : null,
      thumbsUp: gesture === 'thumb', boardingThumb: gesture === 'thumb',
    };
    return picker.observe(sample, targets, view, {
      active: true, mobile: true, selected: 'jezero', confirmByGesture: true,
      atlas: !boarding, terminal: boarding ? 'confirm' : 'select', boarding,
    });
  }
  for (let n = 0; n < 6; n++) expect(observe('point')).toEqual({});
  expect(picker.scanned).toBe(true);
  expect(observe('fist')).toEqual({});
  expect(observe('fist')).toEqual({});
  expect(picker.confirmProgress).toBeGreaterThan(0);
  return { picker, observe };
}

describe('Redmi atlas booking safety', () => {
  it.each(['standDown', 'trackingLost', 'reset'] as const)('discards a partial fist across %s', reset => {
    const { picker, observe } = mobileBooking();
    picker[reset]();
    for (let n = 0; n < 8; n++) expect(observe('fist')).toEqual({});
    expect(picker.scanned).toBe(false);
    expect(picker.confirmProgress).toBe(0);
  });

  it('keeps a booking fist and carried thumb from launching, even after a dropout', () => {
    const { observe } = mobileBooking();
    expect(observe('fist')).toEqual({ confirm: true });
    const hold = (gesture: 'fist' | 'palm' | 'thumb', frames: number) => {
      for (let n = 0; n < frames; n++) expect(observe(gesture, true)).toEqual({});
    };
    hold('fist', 12);
    hold('thumb', 12);
    hold('palm', 3);
    hold('thumb', 7);
    expect(observe(null, true)).toEqual({});
    hold('thumb', 12);
    hold('palm', 3);
    hold('thumb', 8);
    expect(observe('thumb', true)).toEqual({ confirm: true });
    hold('thumb', 12);
  });
});
