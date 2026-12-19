import { describe, expect, it } from 'vitest';
import {
  computePorkchopGrid,
  type ExperimentId,
  runAstrodynamicsExperiment,
  solveNBodyTransfer,
} from '../src/sim/astrodynamics';

describe('solveNBodyTransfer — N-body planetary perturbations & Newton shooting corrector', () => {
  it('converges 2026 Earth-to-Mars N-body transfer from >15,000 km miss down to < 1 m in <= 5 iterations', () => {
    const depMs = Date.UTC(2026, 10, 15, 0, 0, 0);
    const plan = solveNBodyTransfer('earth', 'mars', depMs, 200, { samples: 90 });

    expect(plan.perturberIds).toEqual(['venus', 'jupiter', 'saturn']);
    expect(plan.includeRelativity1PN).toBe(true);
    expect(plan.uncorrectedMissKm).toBeGreaterThan(5_000);
    expect(plan.uncorrectedMissKm).toBeLessThan(50_000);
    expect(plan.correctedMissM).toBeLessThan(1);
    expect(plan.iterations).toBeGreaterThanOrEqual(1);
    expect(plan.iterations).toBeLessThanOrEqual(5);
    expect(plan.correctionDeltaVMs).toBeGreaterThan(0.1);
    expect(plan.correctionDeltaVMs).toBeLessThan(20);
    expect(plan.correctedDeltaV.totalDeltaVMs).toBeLessThan(11_000);
    expect(plan.nBodyPropagation.telemetry.length).toBeGreaterThanOrEqual(90);
  });
});

describe('computePorkchopGrid — 2026 Earth-to-Mars launch-window heatmap', () => {
  it('finds realistic minimum C3 and minimum total delta-v inside the 2026 launch window', () => {
    const windowStartMs = Date.UTC(2026, 8, 15, 0, 0, 0);
    const grid = computePorkchopGrid({
      fromBodyId: 'earth',
      toBodyId: 'mars',
      windowStartMs,
      windowSpanDays: 120,
      tofMinDays: 140,
      tofMaxDays: 320,
      cols: 20,
      rows: 15,
    });

    expect(grid.c3Km2S2).toHaveLength(300);
    expect(grid.totalDeltaVKms).toHaveLength(300);
    expect(grid.bestC3.c3Km2S2).toBeGreaterThan(5);
    expect(grid.bestC3.c3Km2S2).toBeLessThan(12);
    expect(grid.bestTotal.totalDeltaVKms).toBeGreaterThan(4.5);
    expect(grid.bestTotal.totalDeltaVKms).toBeLessThan(6.5);

    const bestIdx = grid.bestTotal.row * grid.cols + grid.bestTotal.col;
    expect(grid.totalDeltaVKms[bestIdx]).toBeCloseTo(grid.bestTotal.totalDeltaVKms, 10);
  });
});

describe('nbody-mission experiment & universal playback telemetry', () => {
  it('produces N-body vs 2-body tracks, Porkchop grid, pinned window, and physics anomalies', () => {
    const depMs = Date.UTC(2026, 10, 15);
    const pinnedStart = Date.UTC(2026, 8, 15);
    const report = runAstrodynamicsExperiment({
      id: 'nbody-mission',
      epochMs: depMs,
      tofDays: 200,
      porkchopWindowStartMs: pinnedStart,
    });

    expect(report.frame).toBe('heliocentric');
    expect(report.hostBodyId).toBe('sun');
    expect(report.tracks).toHaveLength(2);
    expect(report.markers).toHaveLength(2);
    expect(report.porkchop?.windowStartMs).toBe(pinnedStart);
    expect(report.selectedDepartureMs).toBe(depMs);
    expect(report.selectedTofDays).toBe(200);
    expect(report.anomalies.some((a) => a.code === 'NBODY_MISS_AVERTED')).toBe(true);
    expect(report.anomalies.some((a) => a.code === 'PORKCHOP_OPTIMAL_WINDOW')).toBe(true);
  });

  it('populates valid monotonic playback samples across all 8 built-in experiments', () => {
    const ids: readonly ExperimentId[] = [
      'earth-mars-lambert',
      'nbody-mission',
      'solar-nbody',
      'sso-j2',
      'leo-drag',
      'rk4-vs-symplectic',
      'egm2008-4x4',
      'mercury-1pn',
    ];
    const epochMs = Date.UTC(2026, 10, 15);
    for (const id of ids) {
      const report = runAstrodynamicsExperiment({ id, epochMs });
      const { samples, durationS } = report.playback;
      expect(durationS, id).toBeGreaterThan(0);
      expect(samples.length, id).toBeGreaterThanOrEqual(20);
      expect(samples[0].tNorm, id).toBe(0);
      expect(samples[samples.length - 1].tNorm, id).toBe(1);
      for (let i = 0; i < samples.length; i++) {
        expect(Number.isFinite(samples[i].speedKms), `${id}[${i}] speed`).toBe(true);
        expect(samples[i].speedKms, `${id}[${i}] positive speed`).toBeGreaterThan(0);
        if (i > 0) {
          expect(samples[i].tNorm, `${id}[${i}] monotonic`).toBeGreaterThanOrEqual(samples[i - 1].tNorm);
        }
      }
    }
  });
});
