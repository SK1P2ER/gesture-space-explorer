import { describe, expect, it } from 'vitest';
import { DestinationPicker } from '../src/app/destinationPicker';

type Gesture = 'palm' | 'thumb' | 'loose' | null;

function boarding(gaps: number[], mobile = true) {
  const picker = new DestinationPicker();
  const view = { width: 392, height: 784 };
  let time = 0, frame = 0;
  function observe(gesture: Gesture, gap = gaps[frame++ % gaps.length], x = .5) {
    const pose = gesture === 'palm' ? 'palm' : gesture === null ? null : 'fist';
    time += gap;
    return picker.observe({
      t: time, hand: gesture !== null, pose, rawPose: pose ?? undefined, pointer: null,
      palmX: x, thumbsUp: gesture === 'thumb' || gesture === 'loose', boardingThumb: gesture === 'thumb',
    }, [], view, {
      active: true, selected: 'jezero', confirmByGesture: true, mobile,
      terminal: 'confirm', boarding: true, atlas: false,
    });
  }
  function hold(gesture: Gesture, count: number) {
    for (let n = 0; n < count; n++) expect(observe(gesture)).toEqual({});
  }
  return { picker, observe, hold };
}

describe('mobile boarding with sparse detections', () => {
  it.each([
    { gaps: [328] },
    { gaps: [232, 328, 246, 301, 262] },
  ])('keeps the palm gate and requires nine strict thumb frames at $gaps ms', ({ gaps }) => {
    const { hold, observe } = boarding(gaps);
    hold('thumb', 12);
    hold('palm', 4);
    hold('thumb', 7);
    hold('loose', 1);
    hold('thumb', 8);
    expect(observe('thumb')).toEqual({ confirm: true });
    hold('thumb', 12);
    hold('palm', 4);
    hold('thumb', 12);
  });

  it.each(['hand loss', 'stall', 'camera stop'])('discards an almost complete launch after %s', reason => {
    const { picker, hold, observe } = boarding([328]);
    hold('palm', 4);
    hold('thumb', 8);
    expect(picker.confirmProgress).toBeGreaterThan(0);
    if (reason === 'hand loss') expect(observe(null)).toEqual({});
    else if (reason === 'stall') expect(observe('thumb', 401)).toEqual({});
    else picker.trackingLost();
    hold('thumb', 12);
    expect(picker.waitingRelease).toBe(true);
    hold('palm', 4);
    hold('thumb', 8);
    expect(observe('thumb')).toEqual({ confirm: true });
  });

  it('cancels a partial launch with four slow palm samples and requires a fresh palm', () => {
    const { hold, observe } = boarding([328]);
    hold('palm', 4);
    hold('thumb', 7);
    for (const x of [.3, .4, .5]) expect(observe('palm', 328, x)).toEqual({});
    expect(observe('palm', 328, .6)).toEqual({ cancel: true });
    hold('thumb', 12);
  });

  it('rejects an isolated stall after fast mobile samples', () => {
    const { hold, observe, picker } = boarding([50]);
    hold('palm', 8);
    hold('thumb', 16);
    expect(observe('thumb', 328)).toEqual({});
    expect(picker.waitingRelease).toBe(true);
    hold('thumb', 20);
  });

  it('keeps the desktop 250 ms cutoff even in a narrow viewport', () => {
    const { hold, observe, picker } = boarding([250], false);
    hold('palm', 3);
    hold('thumb', 8);
    expect(observe('thumb', 251)).toEqual({});
    hold('thumb', 12);
    expect(picker.waitingRelease).toBe(true);
    hold('palm', 3);
    hold('thumb', 8);
    expect(observe('thumb')).toEqual({ confirm: true });
  });
});
