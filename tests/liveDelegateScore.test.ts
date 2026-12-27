import { expect, it } from 'vitest';
import { LiveDelegateScore, recordHandPresentation } from '../src/tracking/liveDelegateScore';

function windowOfHands(score: LiveDelegateScore, delegate: 'CPU' | 'GPU', frames: number, age: number) {
  const sample = score.observe(1, delegate);
  for (let i = 1; i <= 24; i++) {
    for (let j = 0; j < frames; j++) recordHandPresentation();
    sample(i * 100, i * 100 + age, true);
  }
}

it('considers either scene contention or hand latency on the next choice', () => {
  for (const [frames, age] of [[2, 70], [4, 160]]) {
    const score = new LiveDelegateScore();
    windowOfHands(score, 'GPU', frames, age);
    expect(score.choose(1, 'GPU')).toBe('CPU');
    expect(score.choose(2, 'GPU')).toBe('GPU');
    windowOfHands(score, 'CPU', 4, 80);
    expect(score.choose(1, 'GPU')).toBe('CPU');
  }
});

it('keeps a good synthetic winner and rejects a worse live alternative', () => {
  const score = new LiveDelegateScore();
  windowOfHands(score, 'CPU', 3, 120);
  expect(score.choose(1, 'CPU')).toBe('CPU');
  windowOfHands(score, 'CPU', 1, 140);
  expect(score.choose(1, 'CPU')).toBe('GPU');
  windowOfHands(score, 'GPU', 1, 200);
  expect(score.choose(1, 'CPU')).toBe('CPU');
});

it('ignores short, interrupted, stale and absent-hand samples', () => {
  const score = new LiveDelegateScore();
  for (const [age, positive, step] of [[120, true, 100], [90, false, 100], [270, true, 100], [100, true, 600]] as const) {
    const sample = score.observe(1, 'GPU');
    for (let i = 1; i <= 50; i++) {
      recordHandPresentation();
      sample(i * step, i * step + age, positive && i % 20 !== 0);
    }
  }
  expect(score.choose(1, 'GPU')).toBe('GPU');
});
