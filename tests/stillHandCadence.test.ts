import { expect, it } from 'vitest';
import { StillHandCadence } from '../src/tracking/stillHandCadence';
import type { Hand } from '../src/tracking/types';

function pose(x = 0.5): Hand {
  return { handedness: 'Left', score: 1, landmarks: Array.from({length:21}, () => [x, 0.5, 0]) };
}

it('allows Lite a second 30 Hz camera tick for a steady hand and bypasses the cap for discovery', () => {
  const cadence = new StillHandCadence(true);
  for (let t = 0; t <= 900; t += 100) cadence.record({t, hands: [pose()]});
  expect(cadence.ready(900 + 1000 / 30)).toBe(false);
  expect(cadence.ready(900 + 2000 / 30)).toBe(true);
  cadence.record({t: 970, hands: [pose()]}, true);
  expect(cadence.ready(980)).toBe(true);
  cadence.record({t: 1010, hands: [pose(), pose()]});
  expect(cadence.ready(1020)).toBe(true);
});

it('keeps full speed for a slow pan and caps only a sustained fixed pose', () => {
  const cadence = new StillHandCadence();
  for (let i = 0; i < 20; i++) {
    cadence.record({ t: i * 100, hands: [pose(0.4 + i * 0.006)] });
    expect(cadence.ready(i * 100 + 90)).toBe(true);
  }
  for (let i = 0; i <= 8; i++) cadence.record({ t: 2000 + i * 100, hands: [pose(0.68 + i % 2 * 0.008)] });
  expect(cadence.ready(2924)).toBe(false);
  expect(cadence.ready(2925)).toBe(true);
});

it.each([[], [pose(), pose()], [{...pose(), handedness:'Right' as const}], [pose(0.65)]].map(hands => ({hands})))(
  'resets immediately on a change of tracking state %#', ({hands}) => {
    const cadence = new StillHandCadence();
    for (let t = 0; t <= 800; t += 100) cadence.record({t, hands:[pose()]});
    expect(cadence.ready(890)).toBe(false);
    cadence.record({t:940, hands});
    expect(cadence.ready(990)).toBe(true);
    cadence.record({t:1050, hands:[pose()]});
    expect(cadence.ready(1100)).toBe(true);
  });

it.each([4, 8, 12, 16, 20, 'palm'] as const)('wakes on subtle motion of %s without waiting for a second sample', index => {
  const cadence = new StillHandCadence();
  for (let t = 0; t <= 800; t += 100) cadence.record({t, hands:[pose()]});
  expect(cadence.ready(890)).toBe(false);
  const hand = pose(index === 'palm' ? 0.51 : 0.5);
  if (index !== 'palm') hand.landmarks[index][0] += 0.013;
  cadence.record({t:940, hands:[hand]});
  expect(cadence.ready(960)).toBe(true);
});

it('allows immediate discovery after a solo probe without disabling the steady cap for other frames', () => {
  const cadence = new StillHandCadence();
  for (let t = 0; t <= 900; t += 150) cadence.record({ t, hands: [pose()] });
  expect(cadence.ready(980)).toBe(false);
  cadence.record({ t: 1050, hands: [pose()] }, true);
  expect(cadence.ready(1130)).toBe(true);
  cadence.record({ t: 1130, hands: [pose()] });
  expect(cadence.ready(1210)).toBe(false);
});
