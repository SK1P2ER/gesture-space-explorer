import { expect, it } from 'vitest';
import { mobileSkeletonTransition } from '../src/tracking/steadyHand';
import type { HandFrame } from '../src/tracking/types';

// Simulated sensor samples 160 ms apart, 150 ms delivery delay, 30 Hz display.
// A repeated triangle sweep gives known coordinates even between detections.
// Include stops at direction changes rather than measuring only smooth intervals.
function pair(t: number): HandFrame {
  const offset = .12 - Math.abs((t % 2560) - 1280) * .0001875;
  return { t, hands: (['Left', 'Right'] as const).map((handedness, i) => ({
    handedness, score: .95,
    landmarks: Array.from({ length: 21 }, (_, j) => [.25 + i * .5 + offset, .5 - j * .002, 0]),
  })) };
}

function replay() {
  const samples = Array.from({ length: 161 }, (_, i) => pair(i * 160));
  const errors: number[] = [], steps: number[] = [];
  let previousX: number | undefined;
  let corrections = 0;
  for (let n = 0; n < 768; n++) {
    const now = 150 + n * 1000 / 30;
    const i = Math.floor((now - 150) / 160);
    const { target, sample } = mobileSkeletonTransition(samples[i], samples[i-1] ?? null,
      samples[i].t + 150, samples[i-2] ?? null);
    const shown = sample?.(now) ?? target;
    const x = shown.hands[0].landmarks[0][0];
    if (previousX !== undefined) {
      const step = Math.abs(x - previousX);
      steps.push(step);
      if (step > 1e-8 && Math.floor((n-1) * 1000 / 30 / 160) === i) corrections++;
    }
    previousX = x;
    errors.push(Math.abs(x - pair(now).hands[0].landmarks[0][0]));
  }
  const mean = (values: number[]) => values.reduce((sum, x) => sum + x, 0) / values.length;
  return { corrections, meanError: mean(errors), rmsStep: Math.sqrt(mean(steps.map(x => x*x))) };
}
/* End replay */

it('distributes paired corrections across display ticks while bounding wrist error', () => {
  // Measured by replaying the same trace against each historical transition.
  // Distances and steps are fractions of preview width, not sensor latencies.
  const phase10 = { meanError: .039349 };
  const phase11 = { corrections: 139, meanError: .023982, rmsStep: .016913 };
  const phase13 = { meanError: .02411265, rmsStep: .01669291 };
  const current = replay();
  expect(current.corrections).toBeGreaterThan(phase11.corrections * 1.5);
  expect(current.rmsStep).toBeLessThan(phase11.rmsStep);
  expect(current.meanError).toBeLessThan(phase10.meanError);
  expect(current.meanError).toBeLessThan(phase13.meanError * .96);
  expect(current.rmsStep).toBeLessThanOrEqual(phase13.rmsStep);
  expect(current.meanError).toBeLessThan(phase11.meanError + .0005);
});
