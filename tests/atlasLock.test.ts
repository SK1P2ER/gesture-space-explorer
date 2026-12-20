import { describe, expect, it } from 'vitest';
import { DestinationPicker, type PickerContext } from '../src/app/destinationPicker';

const view = { width: 1000, height: 600 };
const worlds = [
  { baseId: 'jezero', x: 200, y: 300, r: 36 },
  { baseId: 'conamara', x: 650, y: 300, r: 60 },
];
const mars = { x: .2, y: .5 };
const jupiter = { x: .65, y: .5 };

function scan(atlas = true) {
  const picker = new DestinationPicker();
  const ctx: PickerContext = { active: true, atlas, terminal: 'select', selected: null, confirmByGesture: true };
  let t = -50;
  const cursor = () => picker.cursorAt(t, view.width, view.height);
  function feed(x: number, pose: 'point' | 'fist' = 'point', rawPose = pose) {
    t += 50;
    const previewPoint = { x, y: .5 };
    const input = {
      t, pose, rawPose, previewPoint, hand: true, thumbsUp: false,
      pointer: pose === 'point' && rawPose === 'point' ? previewPoint : null,
    };
    const action = picker.observe(input, worlds, view, ctx);
    if (action.select) ctx.selected = action.select;
    return action;
  }
  for (let i = 0; i < 9; i++) expect(feed(.23)).toEqual({});
  expect(cursor()?.x).toBeCloseTo(.23);
  expect(feed(.23)).toEqual({ select: 'jezero' });
  return { picker, cursor, feed };
}

describe('atlas scan lock', () => {
  it('centres only after dwell and stays still under fingertip jitter', () => {
    const { cursor, feed } = scan();
    expect(cursor()).toEqual(mars);
    for (const x of [.18, .22, .17, .21]) {
      expect(feed(x)).toEqual({});
      expect(cursor()).toEqual(mars);
    }
  });

  it('freezes while the index curls across Jupiter, then confirms the original Mars scan once', () => {
    const { cursor, feed } = scan();
    expect(feed(.65, 'point', 'fist')).toEqual({});
    expect(cursor()).toEqual(mars);
    for (let i = 0; i < 6; i++) {
      expect(feed(.65, 'fist')).toEqual({});
      expect(cursor()).toEqual(mars);
    }
    expect(feed(.65, 'fist')).toEqual({ confirm: true });
    expect(feed(.65, 'fist')).toEqual({});
  });

  it('allows deliberate repointing and requires a new dwell before selecting Jupiter', () => {
    const { cursor, feed, picker } = scan();
    for (let i = 0; i < 9; i++) expect(feed(.65)).toEqual({});
    expect(picker.scanned).toBe(false);
    expect(cursor()?.x).toBeCloseTo(jupiter.x);
    const actions = Array.from({ length: 5 }, () => feed(.65)).filter(a => a.select);
    expect(actions).toEqual([{ select: 'conamara' }]);
    expect(cursor()).toEqual(jupiter);
  });

  it.each(['trackingLost', 'reset', 'screenChanged', 'setViewport'] as const)('clears the lock on %s', action => {
    const { picker, cursor, feed } = scan();
    if (action === 'setViewport') picker.setViewport(view.height, view.width);
    else picker[action]();
    expect(cursor()).toBeNull();
    expect(picker.scanned).toBe(false);
    for (let i = 0; i < 9; i++) expect(feed(.65, 'fist')).toEqual({});
  });

  it('does not restore a stale scan if the hand returns as a fist after a dropout', () => {
    const { picker } = scan();
    const ctx = { active:true, atlas:true, terminal:'select' as const, selected:'jezero', confirmByGesture:true };
    picker.observe({ t:550, hand:false, pose:null, pointer:null, thumbsUp:false }, worlds, view, ctx);
    for (let t=700; t<=1100; t+=50) {
      expect(picker.observe({ t, hand:true, pose:'fist', pointer:null, thumbsUp:false }, worlds, view, ctx)).toEqual({});
    }
    expect(picker.scanned).toBe(false);
  });

  it('keeps the classic pointer at the fingertip and hides it on fist', () => {
    const { cursor, feed } = scan(false);
    expect(cursor()?.x).toBeCloseTo(.23);
    feed(.65, 'fist');
    expect(cursor()).toBeNull();
  });
});
