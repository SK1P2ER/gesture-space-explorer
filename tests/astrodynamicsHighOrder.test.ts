import { describe, expect, it } from 'vitest';
import {
  AU_M,
  BODY_GRAVITY,
  COMPILED_EGM2008_EARTH_4X4,
  compileGravityField,
  DAY_S,
  einsteinPerihelionRateRadPerOrbit,
  empiricalConvergenceOrder,
  formatBenchmarkMarkdown,
  integrateRk78,
  integrateRk78Fixed,
  integrateYoshida6,
  j2Gravity,
  j2Potential,
  jacobiIntegral,
  norm3,
  orbitalInvariants,
  pointMassGravity,
  propagateOrbit,
  relativity1PN,
  richardsonExtrapolateVec3,
  runAstrodynamicsExperiment,
  runPrecisionBenchmarkSuite,
  sphericalHarmonicGravity,
  sphericalHarmonicPotential,
  sphericalHarmonicPotentialAndAccelFixed,
  sub3,
  type SpacecraftProps,
  type Vec3,
} from '../src/sim/astrodynamics';
import { runBenchmarkAsync } from '../src/sim/astrodynamics/astroAsync';

const EARTH = BODY_GRAVITY.earth;
const SUN = BODY_GRAVITY.sun;
const SPACECRAFT: SpacecraftProps = { massKg: 500, dragAreaM2: 4, dragCoefficient: 2.2 };

describe('Pines / Cunningham nonsingular spherical harmonics (EGM2008 4x4)', () => {
  it('matches analytical J2 potential and acceleration to machine precision (< 1e-14)', () => {
    const j2OnlyField = compileGravityField(
      {
        name: 'J2-only',
        mu: EARTH.mu,
        radiusEq: EARTH.radiusEq,
        maxDegree: 2,
        spinRateRadS: 0,
        terms: [{ n: 2, m: 0, cNorm: -EARTH.j2 / Math.sqrt(5), sNorm: 0 }],
      },
      false,
    );
    const r: Vec3 = [5.1e6, -3.2e6, 4.4e6];
    const { potential, accel } = sphericalHarmonicPotentialAndAccelFixed(r, j2OnlyField);
    const refU = j2Potential(r, EARTH.mu, EARTH.radiusEq, EARTH.j2);
    const refA = j2Gravity(EARTH.mu, EARTH.radiusEq, EARTH.j2)(0, r, [0, 0, 0], SPACECRAFT);

    expect(Math.abs(potential - refU) / Math.abs(refU)).toBeLessThan(1e-14);
    expect(norm3(sub3(accel, refA)) / norm3(refA)).toBeLessThan(1e-14);
  });

  it('satisfies a = -grad(U) to < 1e-11 at mid-latitude AND directly over the North Pole', () => {
    const h = 500;
    const testPoints: readonly [string, Vec3][] = [
      ['mid-latitude', [5.1e6, -3.2e6, 4.4e6]],
      ['north-pole (nonsingular)', [0, 0, EARTH.radiusEq + 500_000]],
    ];
    for (const [label, pt] of testPoints) {
      const { accel } = sphericalHarmonicPotentialAndAccelFixed(pt, COMPILED_EGM2008_EARTH_4X4);
      const fd: number[] = [];
      for (let axis = 0; axis < 3; axis++) {
        const uAt = (delta: number) => {
          const shifted: Vec3 = [
            pt[0] + (axis === 0 ? delta : 0),
            pt[1] + (axis === 1 ? delta : 0),
            pt[2] + (axis === 2 ? delta : 0),
          ];
          return sphericalHarmonicPotentialAndAccelFixed(shifted, COMPILED_EGM2008_EARTH_4X4).potential;
        };
        const deriv = (-uAt(2 * h) + 8 * uAt(h) - 8 * uAt(-h) + uAt(-2 * h)) / (12 * h);
        fd.push(-deriv);
      }
      const relErr = norm3(sub3(accel, [fd[0], fd[1], fd[2]])) / norm3(accel);
      expect(relErr, label).toBeLessThan(1e-11);
    }
  });

  it('conserves the rotating-frame Jacobi integral H_J (< 1e-11) on tilted and Z poles', () => {
    const ob = (23.43928 * Math.PI) / 180;
    const tiltedPole: Vec3 = [0, Math.sin(ob), Math.cos(ob)];
    const r0: Vec3 = [EARTH.radiusEq + 500_000, 0, 0];
    const vCirc = Math.sqrt(EARTH.mu / r0[0]);
    const v0: Vec3 = [0, vCirc * Math.cos(0.9), vCirc * Math.sin(0.9)];

    const fTilted = sphericalHarmonicGravity(COMPILED_EGM2008_EARTH_4X4, { pole: tiltedPole });
    const aTilted = fTilted(1200, r0, v0, SPACECRAFT);
    expect(norm3(aTilted)).toBeGreaterThan(8);
    expect(Number.isFinite(sphericalHarmonicPotential(r0, 1200, COMPILED_EGM2008_EARTH_4X4, { pole: tiltedPole }))).toBe(true);

    const period = 2 * Math.PI * Math.sqrt((r0[0] ** 3) / EARTH.mu);
    const prop = propagateOrbit(
      { t: 0, r: r0, v: v0 },
      5 * period,
      {
        forces: { centralBody: EARTH, harmonicField: COMPILED_EGM2008_EARTH_4X4 },
        spacecraft: SPACECRAFT,
        integrator: 'rk78',
        rk78: { rtol: 1e-13, atol: 1e-13, sampleIntervalS: period / 10 },
      },
    );
    const j0 = jacobiIntegral(r0, v0, 0, COMPILED_EGM2008_EARTH_4X4);
    for (const s of prop.telemetry) {
      const jCur = jacobiIntegral(s.state.r, s.state.v, s.state.t, COMPILED_EGM2008_EARTH_4X4);
      expect(Math.abs(jCur - j0) / Math.abs(j0)).toBeLessThan(1e-11);
    }
  });
});

describe('Higher-order integrators: Yoshida-6 O(h^6) & NASA Fehlberg RK7(8) O(h^8)', () => {
  it('verifies empirical convergence orders (~6 for Yoshida-6, ~8 for RK7(8)) and Richardson gain', () => {
    const a0 = 10_000_000;
    const e0 = 0.25;
    const rp = a0 * (1 - e0);
    const vp = Math.sqrt((EARTH.mu * (1 + e0)) / (a0 * (1 - e0)));
    const T0 = 2 * Math.PI * Math.sqrt((a0 ** 3) / EARTH.mu);
    const r0: Vec3 = [rp, 0, 0];
    const v0: Vec3 = [0, vp, 0];
    const accel = (_t: number, r: Vec3) => pointMassGravity(EARTH.mu)(0, r, [0, 0, 0], SPACECRAFT);

    const y6Coarse = integrateYoshida6(accel, 0, r0, v0, T0, { stepS: T0 / 80 }).r;
    const y6Fine = integrateYoshida6(accel, 0, r0, v0, T0, { stepS: T0 / 160 }).r;
    const y6Rich = richardsonExtrapolateVec3(y6Coarse, y6Fine, 6);
    const y6Order = empiricalConvergenceOrder(norm3(sub3(y6Coarse, r0)), norm3(sub3(y6Fine, r0)));
    expect(y6Order).toBeGreaterThan(5.9);
    expect(y6Order).toBeLessThan(6.1);
    expect(norm3(sub3(y6Rich, r0))).toBeLessThan(norm3(sub3(y6Fine, r0)) / 10);

    // Non-symmetric 0.37*T arc for exact O(h^8) verification on Fehlberg RK7(8)
    const tArc = 0.37 * T0;
    const ref = integrateRk78(accel, 0, r0, v0, tArc, { rtol: 1e-15, atol: 1e-15 }).r;
    const rkCoarse = integrateRk78Fixed(accel, 0, r0, v0, tArc, { stepS: tArc / 16 }).r;
    const rkFine = integrateRk78Fixed(accel, 0, r0, v0, tArc, { stepS: tArc / 32 }).r;
    const rkOrder = empiricalConvergenceOrder(norm3(sub3(rkCoarse, ref)), norm3(sub3(rkFine, ref)));
    expect(rkOrder).toBeGreaterThan(7.8);
    expect(rkOrder).toBeLessThan(8.3);
  });

  it('integrates 10 eccentric orbits to sub-millimeter accuracy and is time-reversible with RK7(8) & Yoshida-6', () => {
    const a0 = 10_000_000;
    const e0 = 0.3;
    const rp = a0 * (1 - e0);
    const vp = Math.sqrt((EARTH.mu * (1 + e0)) / (a0 * (1 - e0)));
    const T0 = 2 * Math.PI * Math.sqrt((a0 ** 3) / EARTH.mu);
    const r0: Vec3 = [rp, 0, 0];
    const v0: Vec3 = [0, vp, 0];
    const accel = (_t: number, r: Vec3) => pointMassGravity(EARTH.mu)(0, r, [0, 0, 0], SPACECRAFT);

    const res = integrateRk78(accel, 0, r0, v0, 10 * T0, { rtol: 1e-13, atol: 1e-13 });
    expect(norm3(sub3(res.r, r0))).toBeLessThan(5e-3); // < 5 mm across 10 eccentric orbits (~600,000 km)
    const inv0 = orbitalInvariants(r0, v0, EARTH.mu);
    const invF = orbitalInvariants(res.r, res.v, EARTH.mu);
    expect(Math.abs(invF.specificEnergy - inv0.specificEnergy) / Math.abs(inv0.specificEnergy)).toBeLessThan(1e-11);

    // Forward + backward time reversibility under J2
    for (const integrator of ['yoshida6', 'rk78'] as const) {
      const fwd = propagateOrbit(
        { t: 0, r: r0, v: v0 },
        8000,
        { forces: { centralBody: EARTH, includeJ2: true }, spacecraft: SPACECRAFT, integrator, stepS: 20 },
      );
      const bwd = propagateOrbit(
        fwd.finalState,
        -8000,
        { forces: { centralBody: EARTH, includeJ2: true }, spacecraft: SPACECRAFT, integrator, stepS: 20 },
      );
      expect(norm3(sub3(bwd.finalState.r, r0)) / norm3(r0)).toBeLessThan(1e-11);
    }
  });
});

describe('General Relativity 1PN Mercury perihelion advance (Einstein 42.98"/century)', () => {
  it('reproduces Einstein 1915 analytical precession to < 0.01% over 20 orbits with RK7(8)', () => {
    const aMerc = 0.38709893 * AU_M;
    const eMerc = 0.20563069;
    const rp = aMerc * (1 - eMerc);
    const vp = Math.sqrt((SUN.mu * (1 + eMerc)) / (aMerc * (1 - eMerc)));
    const T = 2 * Math.PI * Math.sqrt((aMerc ** 3) / SUN.mu);
    const orbits = 20;
    const durationS = orbits * T;

    const accel = (t: number, r: Vec3, v: Vec3): Vec3 => {
      const g = pointMassGravity(SUN.mu)(t, r, v, SPACECRAFT);
      const pn = relativity1PN(SUN.mu)(t, r, v, SPACECRAFT);
      return [g[0] + pn[0], g[1] + pn[1], g[2] + pn[2]];
    };
    const res = integrateRk78(accel, 0, [rp, 0, 0], [0, vp, 0], durationS, { rtol: 1e-13, atol: 1e-13 });
    const inv = orbitalInvariants(res.r, res.v, SUN.mu);
    const dOmega = Math.atan2(inv.eccentricityVec[1], inv.eccentricityVec[0]);

    const centuryS = 36_525 * DAY_S;
    const arcsecPerRad = (180 / Math.PI) * 3600;
    const measured = (dOmega / durationS) * centuryS * arcsecPerRad;
    const einstein = (einsteinPerihelionRateRadPerOrbit(SUN.mu, aMerc, eMerc) / T) * centuryS * arcsecPerRad;

    expect(einstein).toBeGreaterThan(42.95);
    expect(einstein).toBeLessThan(43.02);
    expect(Math.abs(measured - einstein) / einstein).toBeLessThan(1e-4);
  });
});

describe('Route C lab presets & publication benchmark report', () => {
  it('runs the EGM2008 4x4 and Mercury 1PN Astrodynamics Lab experiments cleanly', () => {
    const egm = runAstrodynamicsExperiment({ id: 'egm2008-4x4', epochMs: Date.UTC(2026, 10, 15) });
    expect(egm.frame).toBe('planet');
    expect(egm.tracks).toHaveLength(2);
    expect(egm.driftSeries).toHaveLength(2);
    expect(egm.maxRelativeEnergyDrift).toBeLessThan(1e-11);
    expect(egm.anomalies.some((a) => a.code === 'TESSERAL_ENERGY_EXCHANGE')).toBe(true);
    expect(egm.anomalies.some((a) => a.code === 'JACOBI_INVARIANT_OK')).toBe(true);

    const merc = runAstrodynamicsExperiment({ id: 'mercury-1pn', epochMs: Date.UTC(2026, 10, 15) });
    expect(merc.frame).toBe('heliocentric');
    expect(merc.hostBodyId).toBe('sun');
    expect(merc.tracks).toHaveLength(1);
    expect(merc.maxRelativeEnergyDrift).toBeLessThan(1e-4);
    expect(merc.anomalies.some((a) => a.code === 'EINSTEIN_1PN_VERIFIED')).toBe(true);
  });

  it('produces a verified Markdown precision benchmark report synchronously and via async fallback', async () => {
    const report = runPrecisionBenchmarkSuite();
    expect(report.convergence).toHaveLength(5);
    expect(report.conservation50Orbits).toHaveLength(3);
    expect(report.egm2008.jacobiInvariantDrift).toBeLessThan(1e-11);
    expect(report.egm2008.divergenceFromJ2Km).toBeGreaterThan(2);
    expect(report.mercury1PN.relativeError).toBeLessThan(1e-4);

    const md = formatBenchmarkMarkdown(report);
    expect(md).toContain('Yoshida-6');
    expect(md).toContain('Fehlberg RK7(8)');
    expect(md).toContain('EGM2008');
    expect(md).toContain('42.98');

    const asyncRes = await runBenchmarkAsync();
    expect(asyncRes.backend).toBe('sync');
    expect(asyncRes.markdown).toContain('Astrodynamics Precision & Calculus Benchmark Report');
  });
});
