import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { heliocentric } from '../src/data/ephemeris';
import {
  AU_M,
  findOrbitingBody,
  norm3,
  planInterplanetaryTransfer,
  planetStateSI,
  runAstrodynamicsExperiment,
  sub3,
  type Vec3,
} from '../src/sim/astrodynamics';
import { runExperimentAsync } from '../src/sim/astrodynamics/astroAsync';
import * as ephemerisAdapter from '../src/sim/astrodynamics/ephemerisAdapter';
import * as elements from '../src/sim/astrodynamics/elements';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('ephemerisAdapter — JPL analytical state vectors in SI', () => {
  it('matches heliocentric() positions and 4th-order finite-difference velocities to < 1e-10', () => {
    const epochMs = Date.UTC(2026, 10, 15, 0, 0, 0);
    const dtS = 3600;
    const dtMs = dtS * 1000;

    for (const [id, minSpeedKms, maxSpeedKms] of [
      ['earth', 28.5, 31.0],
      ['mars', 21.5, 26.8],
    ] as const) {
      const body = findOrbitingBody(id);
      const state = planetStateSI(body, epochMs);

      const refAu = heliocentric(body.orbit, epochMs);
      const refM: Vec3 = [refAu[0] * AU_M, refAu[1] * AU_M, refAu[2] * AU_M];
      expect(norm3(sub3(state.r, refM)) / norm3(refM)).toBeLessThan(1e-12);

      const p1 = heliocentric(body.orbit, epochMs + dtMs);
      const m1 = heliocentric(body.orbit, epochMs - dtMs);
      const p2 = heliocentric(body.orbit, epochMs + 2 * dtMs);
      const m2 = heliocentric(body.orbit, epochMs - 2 * dtMs);
      const vFd: Vec3 = [
        ((-p2[0] + 8 * p1[0] - 8 * m1[0] + m2[0]) / (12 * dtS)) * AU_M,
        ((-p2[1] + 8 * p1[1] - 8 * m1[1] + m2[1]) / (12 * dtS)) * AU_M,
        ((-p2[2] + 8 * p1[2] - 8 * m1[2] + m2[2]) / (12 * dtS)) * AU_M,
      ];
      expect(norm3(sub3(state.v, vFd)) / norm3(vFd)).toBeLessThan(1e-10);

      const speedKms = norm3(state.v) / 1000;
      expect(speedKms).toBeGreaterThan(minSpeedKms);
      expect(speedKms).toBeLessThan(maxSpeedKms);
      expect(Math.abs(norm3(state.pole) - 1)).toBeLessThan(1e-12);
    }
  });

  it('rejects bodies without heliocentric Keplerian elements', () => {
    expect(() => findOrbitingBody('sun')).toThrow(RangeError);
    expect(() => findOrbitingBody('nonexistent')).toThrow(RangeError);
  });
});

describe('planInterplanetaryTransfer — live Earth → Mars Lambert + DOPRI5', () => {
  it('solves the Nov 2026 Earth-to-Mars window with realistic delta-v and < 10 m arrival residual', () => {
    const depMs = Date.UTC(2026, 10, 15, 0, 0, 0);
    const plan = planInterplanetaryTransfer('earth', 'mars', depMs, 200, { samples: 90 });

    expect(plan.branch).toBe('short');
    expect(plan.orbitType).toBe('elliptic');
    expect(plan.deltaV.departureVInfMs).toBeGreaterThan(2500);
    expect(plan.deltaV.departureVInfMs).toBeLessThan(5000);
    expect(plan.deltaV.c3Km2S2).toBeGreaterThan(8);
    expect(plan.deltaV.c3Km2S2).toBeLessThan(25);
    expect(plan.deltaV.totalDeltaVMs).toBeLessThan(11_000);
    expect(plan.arrivalPositionErrorM).toBeLessThan(10);
    expect(plan.propagation.maxRelativeEnergyDrift).toBeLessThan(1e-11);
    expect(plan.propagation.telemetry.length).toBeGreaterThanOrEqual(90);
  });
});

describe('runAstrodynamicsExperiment — all 4 built-in verification presets', () => {
  it('produces verified conservation report in-window and OUT_OF_WINDOW warning off-window', () => {
    const inWindow = runAstrodynamicsExperiment({
      id: 'earth-mars-lambert',
      epochMs: Date.UTC(2026, 10, 15),
      tofDays: 200,
    });
    expect(inWindow.frame).toBe('heliocentric');
    expect(inWindow.hostBodyId).toBe('sun');
    expect(inWindow.tracks).toHaveLength(1);
    expect(inWindow.markers).toHaveLength(2);
    expect(inWindow.anomalies.some((a) => a.code === 'CONSERVATION_OK')).toBe(true);
    expect(inWindow.anomalies.some((a) => a.code === 'OUT_OF_WINDOW')).toBe(false);

    const offWindow = runAstrodynamicsExperiment({
      id: 'earth-mars-lambert',
      epochMs: Date.UTC(2027, 7, 1),
      tofDays: 200,
    });
    expect(offWindow.anomalies.some((a) => a.code === 'OUT_OF_WINDOW')).toBe(true);
  });

  it('runs the 45-orbit Sun-synchronous J2 experiment with symplectic invariants intact', () => {
    const report = runAstrodynamicsExperiment({
      id: 'sso-j2',
      epochMs: Date.UTC(2026, 10, 15),
    });
    expect(report.frame).toBe('planet');
    expect(report.hostBodyId).toBe('earth');
    expect(report.tracks).toHaveLength(2);
    expect(report.maxRelativeEnergyDrift).toBeLessThan(1e-7);
    const diagnostic = report.anomalies.find((a) => a.code === 'J2_NODAL_PRECESSION');
    expect(diagnostic?.severity).toBe('info');
    expect(diagnostic?.message).toContain(`Measured ${report.metrics[0].value} vs solar target 0.9856 °/day`);
    expect(diagnostic?.message).toContain('within the 0.02 °/day demo tolerance');
    expect(report.anomalies.some((a) => a.code === 'SYMPLECTIC_INVARIANTS')).toBe(true);
  });

  it('warns when the propagated J₂ rate misses the solar target', () => {
    // A polar orbit has near-zero nodal precession, unlike the intended SSO.
    const inclination = vi.spyOn(elements, 'sunSynchronousInclination').mockReturnValueOnce(Math.PI / 2);
    try {
      const report = runAstrodynamicsExperiment({ id: 'sso-j2', epochMs: Date.UTC(2026, 10, 15) });
      const diagnostic = report.anomalies.find((a) => a.code === 'J2_NODAL_PRECESSION');
      expect(diagnostic?.severity).toBe('warn');
      expect(diagnostic?.message).toContain('Absolute difference 0.9856 °/day, outside the 0.02 °/day demo tolerance');
    } finally {
      inclination.mockRestore();
    }
  });

  it('runs 300 km LEO J2 + drag for both layered and Harris-Priester atmospheres', () => {
    const layered = runAstrodynamicsExperiment({
      id: 'leo-drag',
      epochMs: Date.UTC(2026, 10, 15),
      atmosphere: 'layered',
    });
    const hp = runAstrodynamicsExperiment({
      id: 'leo-drag',
      epochMs: Date.UTC(2026, 10, 15),
      atmosphere: 'harris-priester',
    });

    for (const report of [layered, hp]) {
      expect(report.frame).toBe('planet');
      expect(report.tracks).toHaveLength(2);
      expect(report.anomalies.some((a) => a.code === 'ORBIT_DECAY_THRESHOLD')).toBe(true);
      expect(report.anomalies.some((a) => a.code === 'DISSIPATIVE_DRAG_CHECK')).toBe(true);
    }
    expect(layered.metrics[0].value).not.toBe(hp.metrics[0].value);
  });

  it('demonstrates > 10,000x secular energy conservation gain for Yoshida-4 over RK4 across 50 orbits', () => {
    const report = runAstrodynamicsExperiment({
      id: 'rk4-vs-symplectic',
      epochMs: Date.UTC(2026, 10, 15),
    });
    expect(report.frame).toBe('planet');
    expect(report.driftSeries).toHaveLength(2);
    const rk4Points = report.driftSeries[0].points;
    const yoshidaPoints = report.driftSeries[1].points;
    expect(rk4Points).toHaveLength(51);
    expect(yoshidaPoints).toHaveLength(51);

    const rk4FinalDrift = rk4Points[rk4Points.length - 1][1];
    const yoshidaFinalDrift = yoshidaPoints[yoshidaPoints.length - 1][1];
    expect(rk4FinalDrift).toBeGreaterThan(1e-5);
    expect(yoshidaFinalDrift).toBeLessThan(1e-8);
    expect(rk4FinalDrift / yoshidaFinalDrift).toBeGreaterThan(10_000);
    expect(report.maxRelativeEnergyDrift).toBeCloseTo(2.54e-5, 7);
    expect(report.maxRelativeEnergyDrift).toBeGreaterThan(yoshidaFinalDrift);

    // The exact return is periapsis on the x-axis, a(1-e) = 7,500 km.
    const rk4 = report.tracks.find((track) => track.id === 'rk4-track')!.positionsM;
    const yoshida = report.tracks.find((track) => track.id === 'yoshida4-track')!.positionsM;
    const finalRk4 = rk4[rk4.length - 1];
    const errorKm = norm3(sub3(finalRk4, [7_500_000, 0, 0])) / 1000;
    const separationKm = norm3(sub3(finalRk4, yoshida[yoshida.length - 1])) / 1000;
    expect(errorKm).toBeCloseTo(412.16, 2);
    expect(separationKm).toBeCloseTo(643.9, 1);
    expect(report.anomalies.find((a) => a.code === 'RK4_SECULAR_DRIFT')?.message)
      .toContain(`${errorKm.toFixed(1)} km of position error`);
    expect(report.metrics.find((m) => m.label === 'Final Solver Separation')?.value)
      .toBe(`${separationKm.toFixed(1)} km`);
    expect(report.anomalies.some((a) => a.code === 'SYMPLECTIC_ADVANTAGE')).toBe(true);
  });
});

describe('runExperimentAsync — Worker failures and cancellation', () => {
  it('returns an unavailable error when Worker is unavailable in Node', async () => {
    const result = await runExperimentAsync({
      id: 'sso-j2',
      epochMs: Date.UTC(2026, 10, 15),
    });
    expect(result).toMatchObject({ ok: false, error: 'unavailable' });
  });

  it('terminates a silent Worker at the timeout without running the experiment synchronously', async () => {
    const terminate = vi.fn();
    const runSync = vi.spyOn(ephemerisAdapter, 'runAstrodynamicsExperiment');
    class SilentWorker {
      postMessage() {}
      terminate = terminate;
    }
    vi.stubGlobal('Worker', SilentWorker);
    vi.useFakeTimers();
    try {
      const result = runExperimentAsync({ id: 'sso-j2', epochMs: Date.UTC(2026, 10, 15) });
      await vi.advanceTimersByTimeAsync(10_000);
      await expect(result).resolves.toMatchObject({ ok: false, error: 'timeout' });
      expect(terminate).toHaveBeenCalledOnce();
      expect(runSync).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      runSync.mockRestore();
    }
  });

  it('rejects with AbortError when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      runExperimentAsync({ id: 'sso-j2', epochMs: Date.UTC(2026, 10, 15) }, controller.signal),
    ).rejects.toThrow(/cancelled/i);
  });
});

describe('architecture & security invariants', () => {
  it('keeps Three.js and DOM out of src/sim/astrodynamics/', () => {
    const dir = path.join(root, 'src', 'sim', 'astrodynamics');
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.ts')) continue;
      const src = readFileSync(path.join(dir, file), 'utf8');
      expect(src, `${file} must not import three`).not.toMatch(/from\s+['"]three/);
      expect(src, `${file} must not reference document`).not.toMatch(/\bdocument\./);
    }
  });

  it('loads astrodynamics lazily behind ?flags=astrodynamics with zero static runtime imports in main.ts', () => {
    const mainSrc = readFileSync(path.join(root, 'src', 'main.ts'), 'utf8');
    const staticRuntimeImports = mainSrc
      .split('\n')
      .filter((line) => /^\s*import\s+(?!type\b).*astrodynamics/i.test(line));
    expect(staticRuntimeImports).toEqual([]);
    expect(mainSrc).toContain("FLAGS.has('astrodynamics')");
    expect(mainSrc).toContain("import('./app/astrodynamicsLab')");
  });

  it('builds the Astrodynamics Lab UI without innerHTML or external network URLs', () => {
    const panelSrc = readFileSync(path.join(root, 'src', 'ui', 'astrodynamicsPanel.ts'), 'utf8');
    expect(panelSrc).not.toContain('innerHTML');
    expect(panelSrc).not.toContain('outerHTML');
    expect(panelSrc).not.toContain('insertAdjacentHTML');
    const urls = panelSrc.match(/https?:\/\/[^\s'"]+/g) ?? [];
    expect(urls).toEqual(['http://www.w3.org/2000/svg']);
  });
});
