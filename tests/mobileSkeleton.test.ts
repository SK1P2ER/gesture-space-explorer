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

it('reduces preview lag on a consistent 5 Hz sweep using velocity per millisecond', () => {
  const first = frame(0, .4), last = frame(100, .43), raw = frame(300, .49);
  const short = mobileSkeletonTransition(raw, last, 490);
  const sustained = mobileSkeletonTransition(raw, last, 490, first);
  expect(point(sustained.sample!(490))[0]).toBeGreaterThan(point(short.sample!(490))[0]);
  expect(point(sustained.target)[0]).toBeCloseTo(.49 + .06 * 180 / 200);
  expect(sustained.sample!(550)).toBe(sustained.target);
  expect(point(raw)[0]).toBe(.49);
});

it('snaps directly to a reversal, sharp turn or deceleration and rejects palm outliers', () => {
  const first = frame(0, .35), last = frame(180, .45);
  for (const raw of [frame(360, .38), frame(360, .45, .59), frame(360, .48)]) {
    const result = mobileSkeletonTransition(raw, last, 540, first);
    expect(result.sample).toBeNull();
    expect(result.target).toBe(raw);
  }
  const outlier = frame(360, .45);
  outlier.hands[0].landmarks[9][0] += .14;
  expect(mobileSkeletonTransition(outlier, last, 540, first).sample).toBeNull();
});

it('caps sustained motion, respects image edges and requires recent unambiguous history', () => {
  const raw = frame(360, .7), last = frame(180, .6);
  expect(point(mobileSkeletonTransition(raw, last, 530, frame(0, .5)).target)[0]).toBeCloseTo(.78);
  const weak = frame(0, .5);
  weak.hands[0].score = .2;
  for (const older of [weak, frame(-100, .5), { t: 0, hands: [] }]) {
    expect(point(mobileSkeletonTransition(raw, last, 530, older).target)[0]).toBeCloseTo(.755);
  }
  const edge = mobileSkeletonTransition(frame(360, .99), frame(180, .89), 530, frame(0, .79));
  expect(point(edge.target)[0]).toBeCloseTo(1);
});

function pair(t: number, x: number, rightX: number): HandFrame {
  const left = frame(t, x), right = frame(t, rightX);
  right.hands[0].handedness = 'Right';
  return { t, hands: [...left.hands, ...right.hands] };
}

it('projects paired palms independently across reordered detections and leaves raw gestures untouched', () => {
  const older = pair(0, .1, .9), last = pair(150, .2, .8), raw = pair(300, .3, .7);
  last.hands.reverse();
  const copy = structuredClone(raw);
  const result = mobileSkeletonTransition(raw, last, 470, older);
  expect(point(result.sample!(470))[0]).toBeGreaterThan(.3);
  expect(point(result.target)[0]).toBeCloseTo(.355);
  expect(result.target.hands[1].landmarks[8][0]).toBeCloseTo(.645);
  expect(result.sample!(550)).toBe(result.target);
  expect(raw).toEqual(copy);
  const reversal = mobileSkeletonTransition(pair(450, .2, .6), raw, 600, last);
  expect(point(reversal.target)[0]).toBe(.2);
  expect(reversal.target.hands[1].landmarks[8][0]).toBeLessThan(.6);
});

it('drops paired lead on overlap, loss, duplicate labels, stale poses and ambiguous identity', () => {
  const older = pair(0, .3, .7), last = pair(150, .35, .65), raw = pair(300, .4, .6);
  const weak = structuredClone(raw), duplicate = structuredClone(raw);
  weak.hands[0].score = .4;
  duplicate.hands[0].handedness = 'Right';
  for (const f of [weak, duplicate, pair(300, .42, .58), pair(300, .6, .4)]) {
    expect(mobileSkeletonTransition(f, last, 420, older).sample).toBeNull();
  }
  expect(mobileSkeletonTransition(raw, last, 551, older).sample).toBeNull();
  expect(mobileSkeletonTransition(raw, last, 420, frame(0, .3)).sample).toBeNull();
  expect(mobileSkeletonTransition(raw, frame(150, .35), 420, older).sample).toBeNull();
});

it('interpolates just the remaining paired sweep without deferring the first stroke or queuing poses', () => {
  const older = pair(0, .1, .9), last = pair(150, .2, .8), raw = pair(300, .3, .7);
  const { target, sample } = mobileSkeletonTransition(raw, last, 460, older);
  const first = sample!(460), mid = sample!(496), late = sample!(524);
  expect(point(first)[0]).toBeCloseTo(.344);
  expect(point(mid)[0]).toBeGreaterThan(point(first)[0]);
  expect(point(late)[0]).toBeGreaterThan(point(mid)[0]);
  expect(point(late)[0]).toBeLessThan(point(target)[0]);
  expect(mid.hands[1].landmarks[8][0]).toBeCloseTo(1 - point(mid)[0]);
  expect(mid.t).toBe(raw.t);
  expect(sample!(532)).toBe(target);
  expect(sample!(950)).toBe(target);
  const next = mobileSkeletonTransition(pair(450, .4, .6), raw, 610, last);
  expect(point(next.sample!(610))[0]).toBeCloseTo(.444);
  expect(point(raw)[0]).toBe(.3);
});

it('does not prolong a correction on nearly expired paired frames', () => {
  const { target, sample } = mobileSkeletonTransition(pair(300, .3, .7), pair(150, .2, .8), 530, pair(0, .1, .9));
  expect(sample!(550)).toBe(target);
});

it('adds only a bounded residual for high-confidence paired sweeps and cancels on braking', () => {
  const older = pair(0, .2, .8), last = pair(160, .23, .77), raw = pair(320, .26, .74);
  const strong = mobileSkeletonTransition(raw, last, 470, older);
  const weaker = structuredClone(raw);
  weaker.hands[0].score = .75;
  const weak = mobileSkeletonTransition(weaker, last, 470, older);
  expect(point(strong.sample!(470))[0]).toBeCloseTo(point(weak.sample!(470))[0], 8);
  expect(point(strong.target)[0]).toBeCloseTo(.26 + .03 * 180 / 160, 8);
  expect(point(weak.target)[0]).toBeCloseTo(.29, 8);
  const braking = mobileSkeletonTransition(pair(320, .248, .752), last, 470, older);
  expect(braking.sample).toBeNull();
  expect(point(braking.target)[0]).toBe(.248);
});
