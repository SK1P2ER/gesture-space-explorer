import { expect, it } from 'vitest';
import { DetectorBudget } from '../src/tracking/mobileDetectorInput';

it('does not oscillate across brief stalls, moderate load or brief headroom', () => {
  const budget = new DetectorBudget();
  const feed = (count: number, ms: number) => {
    for (let i = 0; i < count; i++) budget.record(ms);
    return budget.edge;
  };
  expect(feed(2, 150)).toBe(640);
  expect(feed(1, 50)).toBe(640);
  expect(feed(2, 51)).toBe(640);
  expect(feed(1, 51)).toBe(480);
  expect(feed(30, 65)).toBe(384);
  expect(feed(59, 30)).toBe(384);
  expect(feed(1, 31)).toBe(384);
  expect(feed(59, 30)).toBe(384);
  expect(feed(1, 30)).toBe(480);
  expect(feed(120, 20)).toBe(640);
});
