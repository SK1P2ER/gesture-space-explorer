import { describe, expect, it } from 'vitest';
import {
  AU_M,
  BODY_GRAVITY,
  DAY_S,
  integrateNBody,
  type NBodyBodyInit,
  norm3,
  runAstrodynamicsExperiment,
  SOLAR_RADIUS_M,
  SOLAR_SYSTEM_PLANETS,
  simulateSolarSystemNBody,
  sub3,
} from '../src/sim/astrodynamics';

// Chenciner & Montgomery (2000) planar equal-mass Figure-8 three-body choreography (G = m = 1).
const FIG8_PERIOD = 6.32591398;
const FIG8_BODIES: readonly NBodyBodyInit[] = [
  { id: 'b1', mu: 1, r: [0.97000436, -0.24308753, 0], v: [0.466203685, 0.43236573, 0] },
  { id: 'b2', mu: 1, r: [-0.97000436, 0.24308753, 0], v: [0.466203685, 0.43236573, 0] },
  { id: 'b3', mu: 1, r: [0, 0, 0], v: [-0.93240737, -0.86473146, 0] },
];

describe('Coupled mutual N-body integrator (src/sim/astrodynamics/nbody.ts)', () => {
  it('closes the Chenciner-Montgomery Figure-8 3-body choreography and conserves invariants', () => {
    const res = integrateNBody(FIG8_BODIES, 0, FIG8_PERIOD, {
      integrator: 'yoshida6',
      stepS: 0.01,
      sampleEvery: 20,
    });

    const maxReturnErr = Math.max(
      ...res.final.bodies.map((b, i) => norm3(sub3(b.r, FIG8_BODIES[i].r))),
    );
    expect(maxReturnErr).toBeLessThan(1e-6);
    expect(res.maxRelativeEnergyDrift).toBeLessThan(1e-11);
    expect(res.maxBarycenterDriftM).toBeLessThan(1e-13);
    expect(res.samples.length).toBeGreaterThan(20);
  });

  it('matches theoretical convergence orders O(h^2), O(h^4), and O(h^6) on the 3-body Figure-8', () => {
    const ref = integrateNBody(FIG8_BODIES, 0, 2, { integrator: 'yoshida6', stepS: 0.0005 });
    const rmsError = (res: ReturnType<typeof integrateNBody>) => {
      let sumSq = 0;
      for (let i = 0; i < 3; i++) {
        const d = sub3(res.final.bodies[i].r, ref.final.bodies[i].r);
        sumSq += d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      }
      return Math.sqrt(sumSq);
    };

    const cases = [
      { integrator: 'verlet' as const, h1: 0.02, h2: 0.01, minOrder: 1.9, maxOrder: 2.1 },
      { integrator: 'yoshida4' as const, h1: 0.04, h2: 0.02, minOrder: 3.85, maxOrder: 4.15 },
      { integrator: 'yoshida6' as const, h1: 0.08, h2: 0.04, minOrder: 5.75, maxOrder: 6.25 },
    ];
    for (const c of cases) {
      const e1 = rmsError(integrateNBody(FIG8_BODIES, 0, 2, { integrator: c.integrator, stepS: c.h1 }));
      const e2 = rmsError(integrateNBody(FIG8_BODIES, 0, 2, { integrator: c.integrator, stepS: c.h2 }));
      const order = Math.log2(e1 / e2);
      expect(order).toBeGreaterThan(c.minOrder);
      expect(order).toBeLessThan(c.maxOrder);
    }
  });

  it('maintains Lagrange L4 equilateral triangle equilibrium with a massless Trojan test particle', () => {
    const muSun = BODY_GRAVITY.sun.mu;
    const muJup = BODY_GRAVITY.jupiter.mu;
    const aJup = 5.20336301 * AU_M;
    const omega = Math.sqrt((muSun + muJup) / aJup ** 3);
    const periodJup = (2 * Math.PI) / omega;
    const cos60 = 0.5;
    const sin60 = Math.sqrt(3) / 2;

    const bodies: readonly NBodyBodyInit[] = [
      { id: 'sun', mu: muSun, r: [0, 0, 0], v: [0, 0, 0] },
      { id: 'jupiter', mu: muJup, r: [aJup, 0, 0], v: [0, omega * aJup, 0] },
      {
        id: 'trojan-l4',
        mu: 0,
        r: [aJup * cos60, aJup * sin60, 0],
        v: [-omega * aJup * sin60, omega * aJup * cos60, 0],
      },
    ];

    const res = integrateNBody(bodies, 0, periodJup, {
      integrator: 'yoshida6',
      stepS: 2 * DAY_S,
      sampleEvery: 40,
    });

    const [sun, jup, trojan] = res.final.bodies;
    const rSunTrojan = norm3(sub3(trojan.r, sun.r));
    const rJupTrojan = norm3(sub3(trojan.r, jup.r));
    expect(Math.abs(rSunTrojan / aJup - 1)).toBeLessThan(1e-13);
    expect(Math.abs(rJupTrojan / aJup - 1)).toBeLessThan(1e-13);

    // Exact analytical Sun-barycenter reflex offset for Sun-Jupiter binary (~1.066 solar radii).
    const expectedSunReflexM = (muJup / (muSun + muJup)) * aJup;
    expect(Math.abs(res.maxCentralReflexOffsetM / expectedSunReflexM - 1)).toBeLessThan(1e-12);
    expect(res.maxCentralReflexOffsetM / SOLAR_RADIUS_M).toBeGreaterThan(1.0);
    expect(res.maxRelativeEnergyDrift).toBeLessThan(1e-13);
    expect(res.maxRelativeAngularMomentumDrift).toBeLessThan(1e-13);
  });

  it('is bit-for-bit epoch invariant across large Unix/J2000 epochs and time-reversible', () => {
    const baseline = integrateNBody(FIG8_BODIES, 0, 2.5, { integrator: 'yoshida6', stepS: 0.01 });
    for (const t0 of [8e8, 1.8e9]) {
      const shifted = integrateNBody(FIG8_BODIES, t0, t0 + 2.5, { integrator: 'yoshida6', stepS: 0.01 });
      for (let i = 0; i < 3; i++) {
        expect(shifted.final.bodies[i].r).toEqual(baseline.final.bodies[i].r);
        expect(shifted.final.bodies[i].v).toEqual(baseline.final.bodies[i].v);
      }
    }

    // Forward 1 year then backward 1 year on the full 9-body Solar System recovers initial state < 1 m.
    const epochMs = Date.UTC(2026, 10, 15);
    const fwd = simulateSolarSystemNBody({
      epochMs,
      durationDays: 365.25,
      integrator: 'yoshida6',
      stepS: 0.5 * DAY_S,
      outputFrame: 'barycentric',
      targetSamples: 20,
    }).simulation;
    const back = integrateNBody(fwd.final.bodies, fwd.tEnd, fwd.t0, {
      integrator: 'yoshida6',
      stepS: 0.5 * DAY_S,
      shiftToBarycenter: false,
      outputFrame: 'barycentric',
    });

    const maxRecoveryErrM = Math.max(
      ...back.final.bodies.map((b, i) => norm3(sub3(b.r, fwd.initial.bodies[i].r))),
    );
    expect(maxRecoveryErrM).toBeLessThan(1);
  });

  it('simulates the coupled 9-body Solar System with machine-precision invariants and realistic wobble', () => {
    const res = simulateSolarSystemNBody({
      epochMs: Date.UTC(2026, 10, 15),
      durationDays: 730.5,
      integrator: 'yoshida6',
      stepS: 0.5 * DAY_S,
      outputFrame: 'heliocentric',
      targetSamples: 120,
    });

    const sim = res.simulation;
    expect(sim.final.bodies).toHaveLength(1 + SOLAR_SYSTEM_PLANETS.length);
    // Heliocentric output places the Sun at the origin for direct Three.js scene alignment.
    expect(sim.final.bodies[0].id).toBe('sun');
    expect(norm3(sim.final.bodies[0].r)).toBe(0);
    expect(norm3(sim.final.bodies[0].v)).toBe(0);

    // Symplectic conservation invariants in the underlying barycentric inertial frame.
    expect(sim.maxRelativeEnergyDrift).toBeLessThan(1e-11);
    expect(sim.maxRelativeAngularMomentumDrift).toBeLessThan(1e-13);
    expect(sim.maxBarycenterDriftM).toBeLessThan(1e-3);
    expect(res.maxSunWobbleSolarRadii).toBeGreaterThan(0.5);
    expect(res.maxSunWobbleSolarRadii).toBeLessThan(2.5);

    // Every planet shows finite, realistic mutual perturbation vs analytical 2-body Keplerian elements.
    for (const id of SOLAR_SYSTEM_PLANETS) {
      const divKm = res.planetDivergenceKm[id];
      expect(Number.isFinite(divKm)).toBe(true);
      expect(divKm).toBeGreaterThan(100);
      expect(divKm).toBeLessThan(2_000_000);
    }
  });

  it('builds a valid solar-nbody Lab experiment report with tracks, playback, and conservation series', () => {
    const report = runAstrodynamicsExperiment({
      id: 'solar-nbody',
      epochMs: Date.UTC(2026, 10, 15),
    });

    expect(report.id).toBe('solar-nbody');
    expect(report.frame).toBe('heliocentric');
    expect(report.hostBodyId).toBe('sun');
    expect(report.tracks).toHaveLength(5);
    expect(report.metrics).toHaveLength(4);
    expect(report.driftSeries).toHaveLength(2);
    expect(report.maxRelativeEnergyDrift).toBeLessThan(1e-11);
    expect(report.playback.samples.length).toBeGreaterThan(50);
    expect(report.anomalies.some((a) => a.code === 'BARYCENTER_WOBBLE')).toBe(true);
    expect(report.anomalies.some((a) => a.code === 'SYMPLECTIC_CONSERVATION')).toBe(true);
  });

  it('rejects invalid configurations cleanly', () => {
    expect(() => integrateNBody([FIG8_BODIES[0]], 0, 1, { stepS: 0.1 })).toThrow(RangeError);
    expect(() => integrateNBody(FIG8_BODIES, 0, 1, { stepS: 0 })).toThrow(RangeError);
    expect(() =>
      integrateNBody(
        [
          { id: 'a', mu: 1, r: [0, 0, 0], v: [0, 0, 0] },
          { id: 'b', mu: 1, r: [0, 0, 0], v: [0, 0, 0] },
        ],
        0,
        1,
        { stepS: 0.1 },
      ),
    ).toThrow(RangeError);
    expect(() =>
      integrateNBody(
        [
          { id: 'a', mu: -1, r: [0, 0, 0], v: [0, 0, 0] },
          { id: 'b', mu: 1, r: [1, 0, 0], v: [0, 0, 0] },
        ],
        0,
        1,
        { stepS: 0.1 },
      ),
    ).toThrow(RangeError);
  });
});
