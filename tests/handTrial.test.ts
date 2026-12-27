import { expect, it } from 'vitest';
import { scoreHandTrial } from '../src/performance/handTrial';

const trial = {startMs: 100, endMs: 500, expected: 'both'} as const;
const frame = (t: number, ...labels: string[]) => ({t, labels});

it('distinguishes a correct count from duplicate or unknown identities', () => {
  const frames = [frame(100, 'RIGHT', 'Left'), frame(200, 'Left', 'Left'), frame(300, '', 'right')];
  expect(scoreHandTrial(trial, frames)).toMatchObject({
    samples: 3, countAccuracy: 1, identityAccuracy: 1 / 3, dropouts: 0, firstCorrectMs: 0,
  });
});

it.each(['left', 'right'] as const)('scores %s independently of capture order and repeated polls', expected => {
  const frames = [frame(300, expected), frame(200, expected === 'left' ? 'Right' : 'Left'),
    frame(300, expected), frame(99), frame(500)];
  expect(scoreHandTrial({...trial, expected}, frames)).toMatchObject({
    samples: 2, countCorrect: 2, identityCorrect: 1, identityAccuracy: 0.5, firstCorrectMs: 200,
  });
  expect(frames[0].t).toBe(300);
});

it('counts contiguous losses and clips a trailing loss at the window end', () => {
  const frames = [frame(110), frame(180, 'Left'), frame(250, 'left', 'right'), frame(400, 'Right')];
  expect(scoreHandTrial(trial, frames)).toMatchObject({
    missing: 3, dropouts: 2, dropoutMs: 240, maxDropoutMs: 140, maxGapMs: 150, firstCorrectMs: 150,
  });
});

it('distinguishes no detected hands from no telemetry', () => {
  const neutral = {...trial, expected: 'none' as const};
  expect(scoreHandTrial(neutral, [])).toMatchObject({
    countAccuracy: null, identityAccuracy: null, maxGapMs: 400, dropouts: 0, firstCorrectMs: null,
  });
  expect(scoreHandTrial(neutral, [frame(100), frame(200, 'Right')], [{t: 120, gesture: 'launch'}]))
    .toMatchObject({samples: 2, extra: 1, dropouts: 0, countAccuracy: 0.5, identityAccuracy: 0.5, falseGestures: 1});
});

it('counts extra and duplicate commands and assigns a boundary event to only one trial', () => {
  const command = {...trial, expectedGesture: 'launch'};
  const events = [100, 140, 500].map(t => ({t, gesture: 'launch'}));
  events.push({t: 300, gesture: 'back'});
  expect(scoreHandTrial(command, [], events)).toMatchObject({matchedGestures: 1, falseGestures: 2, missedGestures: 0});
  expect(scoreHandTrial(command, [], events.slice(2))).toMatchObject({matchedGestures: 0, falseGestures: 1, missedGestures: 1});
});

it('rejects a clock mismatch or invalid boundary', () => {
  for (const endMs of [NaN, 99, 100, Infinity]) expect(() => scoreHandTrial({...trial, endMs}, [])).toThrow(RangeError);
});
