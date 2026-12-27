import {expect,it} from 'vitest';
import {redmiSkeletonTransition} from '../src/tracking/steadyHand';
import type {HandFrame} from '../src/tracking/types';

function frame(t: number, x: number): HandFrame {
  return { t, hands: [{ handedness: 'Left', score: .94,
    landmarks: Array.from({ length: 21 }, (_, i) => [x, .5 - .002 * i, 0]) }] };
}
const wrist = (f: HandFrame) => f.hands[0].landmarks[0][0];

it('dampens stationary tremor at irregular intervals without introducing sweep lag', () => {
  let previous: HandFrame | null = null, older: HandFrame | null = null, displayed: HandFrame | null = null;
  let t = 0, energy = 0, sweepError = 0;
  for (let i = 0; i < 120; i++) {
    t += [68, 134, 92, 197, 155, 84][i % 6];
    const noise = [.008, -.006, .007, -.008, .006, -.007, .002, -.003][i % 8];
    const pose = frame(t, .5 + noise);
    const age = [104, 121, 139, 172, 136, 111][i % 6];
    const next = redmiSkeletonTransition(pose, previous, t + age, older, displayed);
    displayed = next.target;
    energy += (wrist(displayed) - .5) ** 2;
    expect(wrist(pose)).toBe(.5 + noise);
    older = previous;
    previous = pose;
  }
  expect(Math.sqrt(energy / 120)).toBeLessThan(.0035);
  for (let i = 1; i <= 8; i++) {
    t += 150;
    const pose = frame(t, .5 + .04 * i);
    const next = redmiSkeletonTransition(pose, previous, t + 120, older, displayed);
    const atReceipt = next.sample?.(t + 120) ?? next.target;
    sweepError += Math.abs(wrist(atReceipt) - (wrist(pose) + .032));
    displayed = next.target;
    older = previous;
    previous = pose;
  }
  expect(sweepError / 8).toBeLessThan(.002);
});

it('requires direction evidence for small lead, but follows moving fingers immediately', () => {
  const a = frame(0, .4), b = frame(150, .415), c = frame(300, .43);
  b.hands[0].landmarks[8][0] = .5;
  const first = redmiSkeletonTransition(b, a, 310, null, a);
  expect(first.sample).toBeNull();
  expect(wrist(first.target)).toBeLessThan(.415);
  expect(first.target.hands[0].landmarks[8][0]).toBe(.5);
  const continued = redmiSkeletonTransition(c, b, 460, a, first.target);
  expect(wrist(continued.target)).toBeGreaterThan(.43);
  const lost = { t: 450, hands: [] };
  expect(redmiSkeletonTransition(lost, c, 600, b, continued.target).target.hands).toEqual([]);
  const fresh = frame(600, .431);
  expect(redmiSkeletonTransition(fresh, lost, 720, c, lost).target).toBe(fresh);
});
