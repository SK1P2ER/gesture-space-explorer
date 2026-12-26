import { describe, expect, it } from 'vitest';
import { FrameMetrics } from '../src/performance/frameMetrics';

const empty = { samples: 0, fps: null, medianMs: null, p95Ms: null };

describe('rendered frame cadence', () => {
  it('requires a pair of timestamps and counts intervals, including a start at zero', () => {
    const frames = new FrameMetrics();
    expect(frames.snapshot()).toEqual(empty);
    frames.record(0);
    expect(frames.snapshot()).toEqual(empty);
    frames.record(20);
    expect(frames.snapshot()).toEqual({ samples: 1, fps: 50, medianMs: 20, p95Ms: 20 });
  });

  it('uses elapsed time for unevenly paced frames and preserves a captured baseline', () => {
    const frames = new FrameMetrics();
    for (const time of [0, 30, 40]) frames.record(time);
    const baseline = frames.snapshot();
    expect(baseline).toEqual({ samples: 2, fps: 50, medianMs: 20, p95Ms: 30 });
    frames.record(55);
    expect(frames.snapshot().medianMs).toBe(15);
    frames.reset();
    frames.record(75);
    expect(frames.snapshot()).toEqual(empty);
    expect(baseline.fps).toBe(50);
    expect(baseline.samples).toBe(2);
  });

  it('retains hitches and reports nearest-rank p95 without averaging FPS readings', () => {
    const frames = new FrameMetrics();
    frames.record(0);
    for (let i = 0; i < 20; ++i) frames.record(400 + i * 20);
    expect(frames.snapshot().p95Ms).toBe(20);
    expect(frames.snapshot().fps).toBeCloseTo(20_000 / 780);
    frames.record(1180);
    expect(frames.snapshot().p95Ms).toBe(400);
  });

  it('evicts the oldest timings after several wraps without sorting the ring in place', () => {
    const frames = new FrameMetrics();
    for (let i = 0; i <= 300; ++i) frames.record(i * 10);
    for (let i = 1; i <= 120; ++i) {
      frames.record(3000 + i * 25);
      expect(frames.snapshot().fps).toBeCloseTo(120_000 / (1200 + 15 * i));
    }
    expect(frames.snapshot()).toEqual({ samples: 120, fps: 40, medianMs: 25, p95Ms: 25 });
  });

  it('ignores duplicate or invalid timestamps and keeps fractional frame times', () => {
    const frames = new FrameMetrics();
    for (const time of [1, 1, NaN, Infinity, -1, 13.5]) frames.record(time);
    expect(frames.snapshot()).toEqual({ samples: 1, fps: 80, medianMs: 12.5, p95Ms: 12.5 });
  });

  it.each([0, 1120, 60000])('resumes from a fresh timestamp after a discontinuity at %i', time => {
    const frames = new FrameMetrics();
    frames.record(100);
    frames.record(120);
    frames.record(time);
    expect(frames.snapshot()).toEqual(empty);
    frames.record(time + 25);
    expect(frames.snapshot()).toEqual({ samples: 1, fps: 40, medianMs: 25, p95Ms: 25 });
  });
});
