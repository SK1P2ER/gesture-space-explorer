import { expect, it } from 'vitest';
import { DetectorBudget, TwoHandBudget } from '../src/tracking/mobileDetectorInput';

it('targets 12 Hz only on Lite pairs and restores acquisition detail on dropout', () => {
  const lite = new TwoHandBudget(true);
  const full = new TwoHandBudget(false);
  let t = 0;
  const feed = (n: number, ms: number, hands = 2) => {
    for (let i = 0; i < n; ++i) {
      t += ms;
      for (const budget of [lite, full]) budget.record(ms, hands, t, ms - 2);
    }
    return [lite.edge, full.edge];
  };
  expect(feed(15, 83)).toEqual([384, 384]);
  expect(feed(3, 100)).toEqual([384, 384]);
  expect(feed(1, 100)).toEqual([320, 384]);
  expect(feed(60, 75)).toEqual([320, 384]);
  expect(feed(60, 60)).toEqual([384, 384]);
  expect(feed(140, 100)).toEqual([384, 384]);
  expect(feed(15, 100)).toEqual([320, 384]);
  expect(feed(1, 100, 1)).toEqual([384, 384]);
  expect(feed(15, 100)).toEqual([384, 384]);
});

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

it('only reduces input after sustained late two-hand results and waits for stable headroom', () => {
  const budget = new TwoHandBudget();
  let now = 0;
  const feed = (count: number, ms: number, hands = 2) => {
    for (let i = 0; i < count; i++) budget.record(ms, hands, now += ms);
    return budget.edge;
  };
  expect(feed(15, 150, 1)).toBe(384);
  expect(feed(11, 150)).toBe(384);
  now += 800;
  expect(feed(11, 150)).toBe(384);
  expect(feed(1, 120)).toBe(384);
  expect(feed(12, 121)).toBe(320);
  expect(feed(59, 90)).toBe(320);
  expect(feed(1, 100)).toBe(320);
  expect(feed(60, 90)).toBe(384);
  expect(feed(99, 150)).toBe(384);
  expect(feed(12, 150)).toBe(320);
  expect(feed(1, 150, 1)).toBe(384);
  expect(feed(12, 150)).toBe(384);
});

it('drops reduced detail after a gap or stale reply and starts every session at 384', () => {
  for (const [age, gap] of [[251, 0], [150, 501], [NaN, 0]]) {
    const budget = new TwoHandBudget();
    for (let i = 1; i <= 12; i++) budget.record(150, 2, i * 150);
    expect(budget.edge).toBe(320);
    expect(new TwoHandBudget().edge).toBe(384);
    budget.record(age, 2, 2051 + gap);
    expect(budget.edge).toBe(384);
  }
});

it('reacts to persistent severe pair latency despite isolated fast frames, never across dropouts', () => {
  const budget = new TwoHandBudget();
  let now = 0;
  const record = (ms = 190, hands = 2) => {
    budget.record(ms, hands, now += ms);
    return budget.edge;
  };
  for (let i = 0; i < 5; i++) expect(record()).toBe(384);
  expect(record(190, 1)).toBe(384);
  for (const ms of [180, 190, 170, 98, 175, 200, 180]) expect(record(ms)).toBe(384);
  expect(record()).toBe(320);
  expect(record(251)).toBe(384);
  for (let i = 0; i < 60; i++) expect(record()).toBe(384);
});

it('requires four fresh, CPU-bound pairs and reverts on the first missing hand', () => {
  const budget = new TwoHandBudget();
  let t = 0;
  const reply = (ms = 150, hands = 2, cpu = 140) => {
    budget.record(ms, hands, t += ms, cpu);
    return budget.edge;
  };
  for (const interrupt of [() => reply(150, 2, 60), () => reply(150, 1), () => reply(251)]) {
    for (let i = 0; i < 3; ++i) expect(reply()).toBe(384);
    expect(interrupt()).toBe(384);
  }
  for (let i = 0; i < 3; ++i) expect(reply()).toBe(384);
  t += 600;
  for (let i = 0; i < 3; ++i) expect(reply()).toBe(384);
  expect(reply()).toBe(320);
  expect(reply(150, 1)).toBe(384);
  for (let i = 0; i < 10; ++i) expect(reply()).toBe(384);
});
