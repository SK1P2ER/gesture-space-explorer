import { describe, expect, it } from 'vitest';
import {
  type AccelFn,
  integrateDopri5,
  integrateRK4,
  integrateRk78,
  integrateRk78Fixed,
  integrateVelocityVerlet,
  integrateYoshida4,
  integrateYoshida6,
} from '../src/sim/astrodynamics/integrators';

const gravity: AccelFn = (_, r) => {
  const factor = -3.986004418e14 / Math.hypot(...r) ** 3;
  return [factor * r[0], factor * r[1], factor * r[2]];
};

// Adaptive integrators share the same elapsed-time stepping and dense/uniform sample contract.
for (const integrate of [integrateDopri5, integrateRk78]) {
  describe(integrate.name, () => {
    it.each([0, 8e8, 1.8e9])('integrates sub-millisecond endpoints at epoch %s', (start) => {
      for (const dt of [0.0005, -0.0005]) {
        const end = start + dt;
        const result = integrate(() => [0, 0, 0], start, [0, 0, 0], [1000, 0, 0], end);
        expect(result.steps).toBeGreaterThan(0);
        expect(result.t).toBe(end);
        expect(result.r[0]).toBeCloseTo(1000 * (end - start), 12);
      }
    });

    it.each([19642.125, -19642.125])('is epoch invariant over %s seconds', (span) => {
      const run = (start: number) =>
        integrate(gravity, start, [7e6, 0, 0], [0, 7546, 0], start + span, { rtol: 1e-12, atol: 1e-9 });
      const baseline = run(0);
      for (const start of [8e8, 1.8e9]) {
        const shifted = run(start);
        expect(shifted.r).toEqual(baseline.r);
        expect(shifted.v).toEqual(baseline.v);
      }
    });

    it.each([1, -1])('preserves absolute force times and samples in direction %s', (dir) => {
      const start = 1.8e9;
      const result = integrate((t) => [t - start, 0, 0], start, [0, 0, 0], [0, 0, 0], start + dir * 10, {
        initialStepS: 2,
        denseSampleIntervalS: 2,
        atol: 1e-5,
      });
      expect(result.samples.map((p) => p.t)).toEqual([0, 2, 4, 6, 8, 10].map((t) => start + dir * t));
      for (const p of result.samples) expect(p.r[0]).toBeCloseTo((p.t - start) ** 3 / 6, 4);
    });
  });
}

// Fixed-step integrators obey the same elapsed-time substage contract at large epochs.
for (const integrate of [
  integrateRK4,
  integrateVelocityVerlet,
  integrateYoshida4,
  integrateYoshida6,
  integrateRk78Fixed,
]) {
  describe(integrate.name, () => {
    it.each([0, 8e8, 1.8e9])('integrates sub-millisecond endpoints at epoch %s', (start) => {
      for (const dt of [0.0005, -0.0005]) {
        const end = start + dt;
        const result = integrate(() => [0, 0, 0], start, [0, 0, 0], [1000, 0, 0], end, { stepS: 1e-4 });
        expect(result.steps).toBeGreaterThan(0);
        expect(result.t).toBe(end);
        expect(result.r[0]).toBeCloseTo(1000 * (end - start), 12);
      }
    });

    it.each([19642.125, -19642.125])('is epoch invariant over %s seconds', (span) => {
      const run = (start: number) =>
        integrate(gravity, start, [7e6, 0, 0], [0, 7546, 0], start + span, { stepS: 20 });
      const baseline = run(0);
      for (const start of [8e8, 1.8e9]) {
        const shifted = run(start);
        expect(shifted.r).toEqual(baseline.r);
        expect(shifted.v).toEqual(baseline.v);
      }
    });

    it.each([1, -1])('preserves absolute force times and samples in direction %s', (dir) => {
      const start = 1.8e9;
      const result = integrate((t) => [t - start, 0, 0], start, [0, 0, 0], [0, 0, 0], start + dir * 10, {
        stepS: 0.01,
        sampleEvery: 200,
      });
      expect(result.samples.map((p) => p.t)).toEqual([0, 2, 4, 6, 8, 10].map((t) => start + dir * t));
      for (const p of result.samples) expect(p.r[0]).toBeCloseTo((p.t - start) ** 3 / 6, 3);
    });
  });
}
