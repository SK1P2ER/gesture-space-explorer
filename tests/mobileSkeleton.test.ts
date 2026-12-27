import { expect, it } from 'vitest';
import { mobileSkeletonTransition } from '../src/tracking/steadyHand';
import type { HandFrame } from '../src/tracking/types';

function frame(t: number, x: number, y = .5): HandFrame {
  return { t, hands: [{ handedness: 'Left', score: .95, landmarks:
    Array.from({ length: 21 }, (_, i) => [x, y - i * .002, i * .001]) }] };
}
const point = (f: HandFrame) => f.hands[0].landmarks[8];

it('uses monotonic dispatch age for display, without changing a recorded pose or timestamp', () => {
  const old = frame(10, .4), raw = frame(110, .44), original = structuredClone(raw);
  const fast = mobileSkeletonTransition(raw, old, 120);
  const slow = mobileSkeletonTransition(raw, old, 190);
  expect(point(fast.sample!(120))[0]).toBeCloseTo(.444);
  expect(point(slow.sample!(190))[0]).toBeCloseTo(.472);
  expect(point(slow.sample!(200))[0]).toBeCloseTo(.476);
  expect(slow.sample!(210)).toBe(slow.target);
  expect(slow.sample!(500)).toBe(slow.target);
  expect(slow.target.t).toBe(raw.t);
  expect(raw).toEqual(original);
});

it('keeps raw axes for the shared video mirror and caps displacement at 5.5% even on slow mobile', () => {
  const old = frame(0, .5), raw = frame(180, .38, .66);
  const { target } = mobileSkeletonTransition(raw, old, 410);
  const [x, y, z] = point(target);
  expect(x).toBeLessThan(.38);
  expect(y).toBeGreaterThan(.66);
  expect(Math.hypot(x - .38, y - point(raw)[1])).toBeCloseTo(.055);
  expect(z).toBe(point(raw)[2]);
  expect(y - target.hands[0].landmarks[0][1]).toBeCloseTo(-.016);
});

it('does not project lost, stale, ambiguous, discontinuous or jittering data', () => {
  const old = frame(0, .4), raw = frame(100, .44);
  const right = frame(100, .44);
  right.hands[0].handedness = 'Right';
  const low = frame(100, .44);
  low.hands[0].score = .3;
  const pair = { t: 100, hands: [...old.hands, ...raw.hands] };
  for (const f of [right, low, pair, { t: 100, hands: [] }, frame(100, .401), frame(100, .9), frame(0, .44)]) {
    expect(mobileSkeletonTransition(f, old, 180).sample).toBeNull();
  }
  expect(mobileSkeletonTransition(raw, null, 180).sample).toBeNull();
  expect(mobileSkeletonTransition(raw, old, 351).sample).toBeNull();
  expect(mobileSkeletonTransition(raw, old, 99).sample).toBeNull();
  expect(mobileSkeletonTransition(frame(260, .44), old, 280).sample).toBeNull();
});

it('never mistakes a moving fingertip for palm translation', () => {
  const raw = frame(90, .4);
  point(raw)[0] += .1;
  const result = mobileSkeletonTransition(raw, frame(0, .4), 160);
  expect(result.sample).toBeNull();
  expect(result.target).toEqual(raw);
});
