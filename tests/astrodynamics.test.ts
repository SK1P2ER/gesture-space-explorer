import { describe, expect, it } from 'vitest';
import {
  AU_M,
  atmosphericDrag,
  BODY_GRAVITY,
  coeToRv,
  conicalShadowFactor,
  DAY_S,
  EARTH_STANDARD_LAYERS,
  ellipsoidalAltitude,
  harrisPriesterAtmosphere,
  integrateDopri5,
  integrateRK4,
  integrateVelocityVerlet,
  integrateYoshida4,
  j2Gravity,
  j2Potential,
  layeredExponentialAtmosphere,
  norm3,
  orbitalInvariants,
  pointMassGravity,
  propagateOrbit,
  rvToCoe,
  scale3,
  secularJ2Rates,
  solarRadiationPressure,
  solveKeplerElliptic,
  solveKeplerHyperbolic,
  solveLambert,
  sub3,
  sunSynchronousInclination,
  thirdBodyGravity,
  transferDeltaV,
  type SpacecraftProps,
  type Vec3,
} from '../src/sim/astrodynamics';

const EARTH = BODY_GRAVITY.earth;
const SUN = BODY_GRAVITY.sun;

const DEFAULT_SPACECRAFT: SpacecraftProps = {
  massKg: 500,
  dragAreaM2: 4,
  dragCoefficient: 2.2,
  srpAreaM2: 6,
  reflectivity: 1.4,
};

const earthTwoBody = (r: Vec3) => pointMassGravity(EARTH.mu)(0, r, [0, 0, 0], DEFAULT_SPACECRAFT);

describe('Kepler solvers & classical orbital elements', () => {
  it('solves elliptic and hyperbolic Kepler equations to machine precision', () => {
    for (const [M, e] of [
      [0.3, 0],
      [1.2, 0.25],
      [2.8, 0.85],
      [0.05, 0.99],
      [-2.1, 0.7],
    ] as const) {
      const E = solveKeplerElliptic(M, e);
      const residual = Math.sin(E - e * Math.sin(E) - M);
      expect(Math.abs(residual)).toBeLessThan(1e-14);
    }

    for (const [M, e] of [
      [0.5, 1.05],
      [3.2, 2.5],
      [-4.0, 1.8],
    ] as const) {
      const H = solveKeplerHyperbolic(M, e);
      expect(Math.abs(e * Math.sinh(H) - H - M)).toBeLessThan(1e-13);
    }
  });

  it('round-trips classical orbital elements <-> Cartesian (r, v) for elliptic and hyperbolic orbits', () => {
    const elliptic = {
      semiMajorAxisM: 12_500_000,
      eccentricity: 0.35,
      inclinationRad: (51.6 * Math.PI) / 180,
      raanRad: (125.4 * Math.PI) / 180,
      argPeriapsisRad: (242.1 * Math.PI) / 180,
      trueAnomalyRad: (67.8 * Math.PI) / 180,
    };
    const { r, v } = coeToRv(elliptic, EARTH.mu);
    const back = rvToCoe(r, v, EARTH.mu);
    expect(Math.abs(back.semiMajorAxisM - elliptic.semiMajorAxisM) / elliptic.semiMajorAxisM).toBeLessThan(1e-12);
    expect(Math.abs(back.eccentricity - elliptic.eccentricity)).toBeLessThan(1e-12);
    expect(Math.abs(back.inclinationRad - elliptic.inclinationRad)).toBeLessThan(1e-12);
    expect(Math.abs(back.raanRad - elliptic.raanRad)).toBeLessThan(1e-12);
    expect(Math.abs(back.argPeriapsisRad - elliptic.argPeriapsisRad)).toBeLessThan(1e-12);
    expect(Math.abs(back.trueAnomalyRad - elliptic.trueAnomalyRad)).toBeLessThan(1e-12);

    const hyperbolic = {
      semiMajorAxisM: -15_000_000,
      eccentricity: 1.6,
      inclinationRad: (28.5 * Math.PI) / 180,
      raanRad: (40 * Math.PI) / 180,
      argPeriapsisRad: (110 * Math.PI) / 180,
      trueAnomalyRad: (30 * Math.PI) / 180,
    };
    const hypState = coeToRv(hyperbolic, EARTH.mu);
    const hypBack = rvToCoe(hypState.r, hypState.v, EARTH.mu);
    expect(Math.abs(hypBack.semiMajorAxisM - hyperbolic.semiMajorAxisM) / Math.abs(hyperbolic.semiMajorAxisM)).toBeLessThan(
      1e-12,
    );
    expect(Math.abs(hypBack.eccentricity - hyperbolic.eccentricity)).toBeLessThan(1e-12);
  });
});

describe('Force models (calculus self-checks & physical consistency)', () => {
  it('matches J2 vector acceleration against -grad(U_J2) for a tilted planetary pole', () => {
    const ob = (23.43928 * Math.PI) / 180;
    const pole: Vec3 = [0, Math.sin(ob), Math.cos(ob)];
    const r: Vec3 = [5.1e6, -3.2e6, 4.4e6];
    const analytic = j2Gravity(EARTH.mu, EARTH.radiusEq, EARTH.j2, pole)(0, r, [0, 0, 0], DEFAULT_SPACECRAFT);

    // 4th-order central finite difference of U_J2 at optimal step h ~ r * eps^(1/5)
    const h = 500;
    const uAt = (p: Vec3) => j2Potential(p, EARTH.mu, EARTH.radiusEq, EARTH.j2, pole);
    const fd: number[] = [];
    for (let axis = 0; axis < 3; axis++) {
      const shift = (delta: number): Vec3 => [
        r[0] + (axis === 0 ? delta : 0),
        r[1] + (axis === 1 ? delta : 0),
        r[2] + (axis === 2 ? delta : 0),
      ];
      const deriv = (-uAt(shift(2 * h)) + 8 * uAt(shift(h)) - 8 * uAt(shift(-h)) + uAt(shift(-2 * h))) / (12 * h);
      fd.push(-deriv);
    }
    const relErr = norm3(sub3(analytic, [fd[0], fd[1], fd[2]])) / norm3(analytic);
    expect(relErr).toBeLessThan(1e-11);
  });

  it('computes Battin third-body gravity accurately at LEO / 1 AU without cancellation blow-up', () => {
    const rLeo: Vec3 = [6.878e6, 1.2e6, -0.5e6];
    const rSun: Vec3 = [AU_M, 0.2 * AU_M, 0.05 * AU_M];
    const battin = thirdBodyGravity(SUN.mu, () => rSun)(0, rLeo, [0, 0, 0], DEFAULT_SPACECRAFT);

    // First-order tidal approximation: (mu / r3^3) * (3 * (r . r3_hat) * r3_hat - r)
    const r3Mag = norm3(rSun);
    const r3Hat = scale3(rSun, 1 / r3Mag);
    const proj = rLeo[0] * r3Hat[0] + rLeo[1] * r3Hat[1] + rLeo[2] * r3Hat[2];
    const tidal: Vec3 = scale3(sub3(scale3(r3Hat, 3 * proj), rLeo), SUN.mu / (r3Mag ** 3));
    const relDiff = norm3(sub3(battin, tidal)) / norm3(tidal);
    // Exact Battin agrees with linear tidal gravity to O(r / r3) ~ 5e-5 at 1 AU
    expect(relDiff).toBeLessThan(2e-4);
    expect(norm3(battin)).toBeGreaterThan(1e-7);
  });

  it('computes exact WGS84 ellipsoidal altitude and conical umbra/penumbra/sunlit factors', () => {
    const hEq = ellipsoidalAltitude([EARTH.radiusEq + 400_000, 0, 0], EARTH.radiusEq, EARTH.flattening);
    const bPole = EARTH.radiusEq * (1 - EARTH.flattening);
    const hPole = ellipsoidalAltitude([0, 0, bPole + 400_000], EARTH.radiusEq, EARTH.flattening);

    const lat = (45 * Math.PI) / 180;
    const e2 = EARTH.flattening * (2 - EARTH.flattening);
    const nLat = EARTH.radiusEq / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
    const p45 = (nLat + 400_000) * Math.cos(lat);
    const z45 = (nLat * (1 - e2) + 400_000) * Math.sin(lat);
    const h45 = ellipsoidalAltitude([p45, 0, z45], EARTH.radiusEq, EARTH.flattening);

    expect(Math.abs(hEq - 400_000)).toBeLessThan(1e-8);
    expect(Math.abs(hPole - 400_000)).toBeLessThan(1e-8);
    expect(Math.abs(h45 - 400_000)).toBeLessThan(1e-7);

    const sunPos: Vec3 = [AU_M, 0, 0];
    expect(conicalShadowFactor([EARTH.radiusEq + 500_000, 0, 0], sunPos, EARTH.radiusEq)).toBe(1);
    expect(conicalShadowFactor([-(EARTH.radiusEq + 500_000), 0, 0], sunPos, EARTH.radiusEq)).toBe(0);
    const penumbra = conicalShadowFactor([-(EARTH.radiusEq + 500_000), EARTH.radiusEq - 15_000, 0], sunPos, EARTH.radiusEq);
    expect(penumbra).toBeGreaterThan(0);
    expect(penumbra).toBeLessThan(1);

    const srpDay = solarRadiationPressure(() => sunPos, EARTH.radiusEq)(
      0,
      [EARTH.radiusEq + 500_000, 0, 0],
      [0, 0, 0],
      DEFAULT_SPACECRAFT,
    );
    const srpUmbra = solarRadiationPressure(() => sunPos, EARTH.radiusEq)(
      0,
      [-(EARTH.radiusEq + 500_000), 0, 0],
      [0, 0, 0],
      DEFAULT_SPACECRAFT,
    );
    expect(srpDay[0]).toBeLessThan(0); // pushes away from +X Sun
    expect(norm3(srpUmbra)).toBe(0);
  });

  it('models co-rotating relative wind and Harris-Priester diurnal density bulge', () => {
    const r: Vec3 = [EARTH.radiusEq + 400_000, 0, 0];
    const vCirc = Math.sqrt(EARTH.mu / r[0]);
    const atmo = layeredExponentialAtmosphere(EARTH_STANDARD_LAYERS);
    const dragRotating = atmosphericDrag(atmo, EARTH.radiusEq, EARTH.flattening, EARTH.spinRateRadS);
    const dragStatic = atmosphericDrag(atmo, EARTH.radiusEq, EARTH.flattening, 0);

    // Prograde equatorial orbit moves with Earth's spin -> lower relative wind -> lower drag
    const aProRot = norm3(dragRotating(0, r, [0, vCirc, 0], DEFAULT_SPACECRAFT));
    const aProStat = norm3(dragStatic(0, r, [0, vCirc, 0], DEFAULT_SPACECRAFT));
    expect(aProRot).toBeLessThan(aProStat);

    // Retrograde equatorial orbit moves against Earth's spin -> higher drag
    const aRetRot = norm3(dragRotating(0, r, [0, -vCirc, 0], DEFAULT_SPACECRAFT));
    expect(aRetRot).toBeGreaterThan(aProStat);

    // Harris-Priester dayside bulge (+X shifted 30 deg east toward +Y) > nightside (-X)
    const hp = harrisPriesterAtmosphere(() => [1, 0, 0]);
    const dayRho = hp(400_000, [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6), 0], 0);
    const nightRho = hp(400_000, [-Math.cos(Math.PI / 6), -Math.sin(Math.PI / 6), 0], 0);
    expect(dayRho).toBeGreaterThan(nightRho * 2);
  });
});

describe('Numerical integrators (convergence order, conservation, reversibility)', () => {
  it('matches the analytic Kepler state and energy at an off-period endpoint', () => {
    const a = 10_000_000;
    const e = 0.3;
    const meanMotionRadS = Math.sqrt(EARTH.mu / a ** 3);
    // Choose E = π/2 so this reference needs no implementation of the Kepler solver.
    const durationS = (Math.PI / 2 - e) / meanMotionRadS;
    const r0: Vec3 = [a * (1 - e), 0, 0];
    const v0: Vec3 = [0, Math.sqrt((EARTH.mu / a) * ((1 + e) / (1 - e))), 0];
    const expectedPosition: Vec3 = [-a * e, a * Math.sqrt(1 - e * e), 0];
    const expectedEnergy = -EARTH.mu / (2 * a);
    const stepS = durationS / 200;
    const accel = (_t: number, r: Vec3) => earthTwoBody(r);

    const cases = [
      ['Verlet', integrateVelocityVerlet(accel, 0, r0, v0, durationS, { stepS }), 300, 4e-5],
      ['RK4', integrateRK4(accel, 0, r0, v0, durationS, { stepS }), 0.2, 1e-9],
      ['Yoshida4', integrateYoshida4(accel, 0, r0, v0, durationS, { stepS }), 0.2, 1e-8],
      ['DOPRI5', integrateDopri5(accel, 0, r0, v0, durationS, { initialStepS: stepS, rtol: 1e-12, atol: 1e-9 }),
        0.005, 1e-10],
    ] as const;
    for (const [name, result, positionToleranceM, relativeEnergyTolerance] of cases) {
      const energy = norm3(result.v) ** 2 / 2 - EARTH.mu / norm3(result.r);
      expect(norm3(sub3(result.r, expectedPosition)), name).toBeLessThan(positionToleranceM);
      expect(Math.abs((energy - expectedEnergy) / expectedEnergy), name).toBeLessThan(relativeEnergyTolerance);
    }
  });

  it('verifies empirical convergence orders: Verlet O(h^2), RK4 O(h^4), Yoshida4 O(h^4)', () => {
    const a0 = 10_000_000;
    const e0 = 0.25;
    const rp = a0 * (1 - e0);
    const vp = Math.sqrt((EARTH.mu * (1 + e0)) / (a0 * (1 - e0)));
    const T0 = 2 * Math.PI * Math.sqrt((a0 ** 3) / EARTH.mu);
    const r0: Vec3 = [rp, 0, 0];
    const v0: Vec3 = [0, vp, 0];
    const accel = (_t: number, r: Vec3) => earthTwoBody(r);

    const measureOrder = (
      run: (stepS: number) => { r: Vec3 },
      nCoarse: number,
      nFine: number,
    ): number => {
      const errCoarse = norm3(sub3(run(T0 / nCoarse).r, r0));
      const errFine = norm3(sub3(run(T0 / nFine).r, r0));
      return Math.log2(errCoarse / errFine);
    };

    const verletOrder = measureOrder((stepS) => integrateVelocityVerlet(accel, 0, r0, v0, T0, { stepS }), 400, 800);
    const rk4Order = measureOrder((stepS) => integrateRK4(accel, 0, r0, v0, T0, { stepS }), 400, 800);
    const yoshidaOrder = measureOrder((stepS) => integrateYoshida4(accel, 0, r0, v0, T0, { stepS }), 400, 800);

    expect(verletOrder).toBeGreaterThan(1.95);
    expect(verletOrder).toBeLessThan(2.05);
    expect(rk4Order).toBeGreaterThan(3.9);
    expect(rk4Order).toBeLessThan(4.2);
    expect(yoshidaOrder).toBeGreaterThan(3.95);
    expect(yoshidaOrder).toBeLessThan(4.05);
  });

  it('preserves eccentric orbit invariants and dense-output accuracy with DOPRI5', () => {
    const a0 = 10_000_000;
    const e0 = 0.3;
    const rp = a0 * (1 - e0);
    const vp = Math.sqrt((EARTH.mu * (1 + e0)) / (a0 * (1 - e0)));
    const T0 = 2 * Math.PI * Math.sqrt((a0 ** 3) / EARTH.mu);
    const r0: Vec3 = [rp, 0, 0];
    const v0: Vec3 = [0, vp, 0];

    const inv0 = orbitalInvariants(r0, v0, EARTH.mu);
    const res = integrateDopri5((_t, r) => earthTwoBody(r), 0, r0, v0, 10 * T0, {
      rtol: 1e-12,
      atol: 1e-12,
      denseSampleIntervalS: T0 / 12,
    });
    const invF = orbitalInvariants(res.r, res.v, EARTH.mu);

    expect(norm3(sub3(res.r, r0))).toBeLessThan(0.05); // < 5 cm after 10 eccentric orbits
    expect(Math.abs(invF.specificEnergy - inv0.specificEnergy) / Math.abs(inv0.specificEnergy)).toBeLessThan(1e-10);
    expect(Math.abs(invF.angularMomentumMag - inv0.angularMomentumMag) / inv0.angularMomentumMag).toBeLessThan(1e-11);
    expect(norm3(sub3(invF.eccentricityVec, inv0.eccentricityVec))).toBeLessThan(1e-10);

    // Dense output samples maintain exact circular radius at arbitrary interpolated times
    const rc = 7_000_000;
    const vc = Math.sqrt(EARTH.mu / rc);
    const denseRes = integrateDopri5((_t, r) => earthTwoBody(r), 0, [rc, 0, 0], [0, vc, 0], 2000, {
      rtol: 1e-10,
      atol: 1e-11,
      denseSampleIntervalS: 100,
    });
    expect(denseRes.samples.length).toBeGreaterThanOrEqual(20);
    for (const pt of denseRes.samples) {
      expect(Math.abs(norm3(pt.r) - rc) / rc).toBeLessThan(1e-9);
    }
  });

  it('demonstrates symplectic Yoshida4 bounded energy vs RK4 secular drift over 50 orbits', () => {
    const a0 = 10_000_000;
    const e0 = 0.25;
    const rp = a0 * (1 - e0);
    const vp = Math.sqrt((EARTH.mu * (1 + e0)) / (a0 * (1 - e0)));
    const T0 = 2 * Math.PI * Math.sqrt((a0 ** 3) / EARTH.mu);
    const r0: Vec3 = [rp, 0, 0];
    const v0: Vec3 = [0, vp, 0];
    const stepS = T0 / 80;
    const duration = 50 * T0;

    const rk4 = propagateOrbit(
      { t: 0, r: r0, v: v0 },
      duration,
      { forces: { centralBody: EARTH }, spacecraft: DEFAULT_SPACECRAFT, integrator: 'rk4', stepS, sampleEvery: 80 },
    );
    const y4 = propagateOrbit(
      { t: 0, r: r0, v: v0 },
      duration,
      { forces: { centralBody: EARTH }, spacecraft: DEFAULT_SPACECRAFT, integrator: 'yoshida4', stepS, sampleEvery: 80 },
    );

    expect(y4.maxRelativeEnergyDrift).toBeLessThan(1e-7);
    expect(rk4.maxRelativeEnergyDrift).toBeGreaterThan(y4.maxRelativeEnergyDrift * 1000);
  });

  it('is time-reversible under conservative J2 gravity for both Yoshida4 and DOPRI5', () => {
    const { r: r0, v: v0 } = coeToRv(
      {
        semiMajorAxisM: EARTH.radiusEq + 600_000,
        eccentricity: 0.05,
        inclinationRad: (65 * Math.PI) / 180,
        raanRad: 0.4,
        argPeriapsisRad: 1.1,
        trueAnomalyRad: 0.2,
      },
      EARTH.mu,
    );
    const duration = 12_000;
    const cfg = {
      forces: { centralBody: EARTH, includeJ2: true },
      spacecraft: DEFAULT_SPACECRAFT,
    };

    for (const integrator of ['yoshida4', 'dopri5'] as const) {
      const fwd = propagateOrbit({ t: 0, r: r0, v: v0 }, duration, {
        ...cfg,
        integrator,
        stepS: 10,
        dopri5: { rtol: 1e-12, atol: 1e-12 },
      });
      const bwd = propagateOrbit(fwd.finalState, -duration, {
        ...cfg,
        integrator,
        stepS: 10,
        dopri5: { rtol: 1e-12, atol: 1e-12 },
      });
      expect(norm3(sub3(bwd.finalState.r, r0)) / norm3(r0)).toBeLessThan(1e-10);
      expect(norm3(sub3(bwd.finalState.v, v0)) / norm3(v0)).toBeLessThan(1e-10);
    }
  });
});

describe('Orbital perturbation validation (J2 Sun-synchronous & LEO drag decay)', () => {
  it('reproduces Earth Sun-synchronous J2 nodal precession while conserving E_J2 and h_z', () => {
    const aSso = EARTH.radiusEq + 500_000;
    const inc = sunSynchronousInclination(EARTH.mu, EARTH.radiusEq, EARTH.j2, aSso, 0);
    const meanMotionRadS = Math.sqrt(EARTH.mu / aSso ** 3);
    // NASA GSFC GDC Orbit Primer, first-order secular RAAN rate with p = a for a circular orbit.
    const expectedRaanRate = -1.5 * meanMotionRadS * EARTH.j2 * (EARTH.radiusEq / aSso) ** 2 * Math.cos(inc);
    const reportedRaanRate = secularJ2Rates(EARTH.mu, EARTH.radiusEq, EARTH.j2, aSso, 0, inc).raanRateRadS;
    expect(Math.abs(reportedRaanRate - expectedRaanRate)).toBeLessThan(1e-15);
    const period = (2 * Math.PI) / meanMotionRadS;

    const { r: r0, v: v0 } = coeToRv(
      {
        semiMajorAxisM: aSso,
        eccentricity: 0,
        inclinationRad: inc,
        raanRad: 0,
        argPeriapsisRad: 0,
        trueAnomalyRad: 0,
      },
      EARTH.mu,
    );

    const orbits = 15;
    const duration = orbits * period;
    const res = propagateOrbit(
      { t: 0, r: r0, v: v0 },
      duration,
      {
        forces: { centralBody: EARTH, includeJ2: true },
        spacecraft: DEFAULT_SPACECRAFT,
        integrator: 'yoshida4',
        stepS: period / 360,
        sampleEvery: 360,
      },
    );

    const first = res.telemetry[0];
    const last = res.telemetry[res.telemetry.length - 1];
    const elapsedDays = duration / DAY_S;
    const measuredDegPerDay = ((last.elements.raanRad * 180) / Math.PI) / elapsedDays;
    const analyticDegPerDay = (expectedRaanRate * DAY_S * 180) / Math.PI;

    expect(Math.abs(analyticDegPerDay - 0.9856)).toBeLessThan(0.0001);
    expect(Math.abs(measuredDegPerDay - analyticDegPerDay)).toBeLessThan(0.02);
    expect(res.maxRelativeEnergyDrift).toBeLessThan(1e-11);
    expect(
      Math.abs(last.axialAngularMomentum - first.axialAngularMomentum) / Math.abs(first.axialAngularMomentum),
    ).toBeLessThan(1e-13);
  });

  it('monotonically decays semi-major axis and energy in 300 km LEO with atmospheric drag', () => {
    const r0: Vec3 = [EARTH.radiusEq + 300_000, 0, 0];
    const v0: Vec3 = [0, Math.sqrt(EARTH.mu / r0[0]), 0];
    const res = propagateOrbit(
      { t: 0, r: r0, v: v0 },
      6 * 3600,
      {
        forces: {
          centralBody: EARTH,
          includeJ2: true,
          atmosphere: layeredExponentialAtmosphere(EARTH_STANDARD_LAYERS),
        },
        spacecraft: DEFAULT_SPACECRAFT,
        integrator: 'dopri5',
        dopri5: { rtol: 1e-10, atol: 1e-11, denseSampleIntervalS: 3600 },
      },
    );

    const first = res.telemetry[0];
    const last = res.telemetry[res.telemetry.length - 1];
    expect(first.dragAccelMag).toBeGreaterThan(1e-6);
    for (let i = 1; i < res.telemetry.length; i++) {
      expect(res.telemetry[i].specificEnergy).toBeLessThan(res.telemetry[i - 1].specificEnergy);
    }
    expect(last.elements.semiMajorAxisM).toBeLessThan(first.elements.semiMajorAxisM - 100);
  });
});

describe('Lambert interplanetary transfer solver + DOPRI5 propagation verification', () => {
  it('matches Vallado Example 7-5 departure and arrival velocities in SI', () => {
    // Vallado's textbook case as transcribed by poliastro. See docs/astrodynamics-verification.md.
    const departureM: Vec3 = [15_945_340, 0, 0];
    const arrivalM: Vec3 = [12_214_833.99, 10_249_467.31, 0];
    const expectedDepartureMps: Vec3 = [2058.925, 2915.956, 0];
    const expectedArrivalMps: Vec3 = [-3451.569, 910.301, 0];
    const solution = solveLambert(departureM, arrivalM, 4560, EARTH.mu, { prograde: true });

    expect(norm3(sub3(solution.v1, expectedDepartureMps))).toBeLessThan(0.05);
    expect(norm3(sub3(solution.v2, expectedArrivalMps))).toBeLessThan(0.05);
  });

  it('connects Earth -> Mars across short-way elliptic, long-way elliptic, and fast hyperbolic transfers', () => {
    const r1: Vec3 = [AU_M, 0, 0];
    const makeMarsPos = (deg: number): Vec3 => {
      const rad = (deg * Math.PI) / 180;
      return [1.524 * AU_M * Math.cos(rad), 1.524 * AU_M * Math.sin(rad), 0.03 * AU_M];
    };

    const cases = [
      { label: 'short elliptic (200d)', r2: makeMarsPos(145), tof: 200 * DAY_S, expectHyperbolic: false },
      { label: 'long elliptic (300d)', r2: makeMarsPos(215), tof: 300 * DAY_S, expectHyperbolic: false },
      { label: 'fast hyperbolic (40d)', r2: makeMarsPos(145), tof: 40 * DAY_S, expectHyperbolic: true },
    ] as const;

    const sunAccel = (_t: number, r: Vec3) => pointMassGravity(SUN.mu)(0, r, [0, 0, 0], DEFAULT_SPACECRAFT);

    for (const tc of cases) {
      const sol = solveLambert(r1, tc.r2, tc.tof, SUN.mu, { prograde: true });
      expect(Math.abs(sol.tofErrorS) / tc.tof, tc.label).toBeLessThan(1e-12);
      if (tc.expectHyperbolic) {
        expect(sol.z, tc.label).toBeLessThan(0);
        expect(sol.elements.eccentricity, tc.label).toBeGreaterThan(1);
      } else {
        expect(sol.z, tc.label).toBeGreaterThan(0);
        expect(sol.elements.eccentricity, tc.label).toBeLessThan(1);
      }

      // Propagate (r1, v1) forward by tof with DOPRI5 and verify arrival at r2 within metres over >200M km
      const prop = integrateDopri5(sunAccel, 0, r1, sol.v1, tc.tof, { rtol: 1e-12, atol: 1e-6 });
      expect(norm3(sub3(prop.r, tc.r2)), `${tc.label} arrival position`).toBeLessThan(5);
      expect(norm3(sub3(prop.v, sol.v2)), `${tc.label} arrival velocity`).toBeLessThan(1e-4);
    }

    // Check impulsive delta-v helper on nominal Earth->Mars Hohmann-like transfer
    const sol = solveLambert(r1, makeMarsPos(145), 200 * DAY_S, SUN.mu);
    const vEarth: Vec3 = [0, Math.sqrt(SUN.mu / AU_M), 0];
    const marsAng = (145 * Math.PI) / 180;
    const vMarsMag = Math.sqrt(SUN.mu / (1.524 * AU_M));
    const vMars: Vec3 = [-vMarsMag * Math.sin(marsAng), vMarsMag * Math.cos(marsAng), 0];
    const dv = transferDeltaV(sol, vEarth, vMars);
    expect(dv.departureVInf).toBeGreaterThan(2000);
    expect(dv.arrivalVInf).toBeGreaterThan(2000);
    expect(dv.totalDeltaV).toBeCloseTo(dv.departureVInf + dv.arrivalVInf, 6);
  });
});
