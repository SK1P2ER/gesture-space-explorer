// Deterministic numerical-calculus convergence, Richardson extrapolation, conservation,
// EGM2008 4x4 Jacobi invariant, and Einstein 1PN General Relativity benchmark suite.
// Pure float64 SI math — zero Three.js or DOM imports.

import { AU_M, BODY_GRAVITY, DAY_S, norm3, sub3, type Vec3 } from './constants';
import { coeToRv, orbitalInvariants } from './elements';
import { einsteinPerihelionRateRadPerOrbit, pointMassGravity, relativity1PN } from './forces';
import { COMPILED_EGM2008_EARTH_4X4, jacobiIntegral } from './gravityHarmonics';
import {
  integrateRK4,
  integrateRk78,
  integrateRk78Fixed,
  integrateVelocityVerlet,
  integrateYoshida4,
  integrateYoshida6,
} from './integrators';
import { propagateOrbit } from './propagator';

const DEG_TO_RAD = Math.PI / 180;
const ARCSEC_PER_RAD = (180 / Math.PI) * 3600;
const JULIAN_CENTURY_S = 36_525 * DAY_S;
const BENCH_SPACECRAFT = { massKg: 500, dragAreaM2: 4, dragCoefficient: 2.2 } as const;

export interface ConvergenceBenchmarkEntry {
  readonly name: string;
  readonly theoreticalOrder: number;
  readonly empiricalOrder: number;
  readonly errCoarseM: number;
  readonly errFineM: number;
  readonly richardsonErrM: number;
  readonly richardsonGain: number;
}

export interface ConservationBenchmarkEntry {
  readonly name: string;
  readonly steps: number;
  readonly evaluations: number;
  readonly maxOscillationDrift: number;
  readonly secularReturnDrift: number;
}

export interface PrecisionBenchmarkReport {
  readonly convergence: readonly ConvergenceBenchmarkEntry[];
  readonly conservation50Orbits: readonly ConservationBenchmarkEntry[];
  readonly egm2008: {
    readonly orbits: number;
    readonly steps: number;
    readonly inertialEnergyShift: number;
    readonly jacobiInvariantDrift: number;
    readonly divergenceFromJ2Km: number;
  };
  readonly mercury1PN: {
    readonly orbits: number;
    readonly steps: number;
    readonly measuredArcsecPerCentury: number;
    readonly einsteinArcsecPerCentury: number;
    readonly relativeError: number;
  };
  readonly totalComputeMs: number;
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/** Empirical convergence order p = log(errCoarse / errFine) / log(refinementRatio). */
export function empiricalConvergenceOrder(errCoarse: number, errFine: number, refinementRatio = 2): number {
  if (!(errCoarse > 0) || !(errFine > 0) || !(refinementRatio > 1)) {
    throw new RangeError('Convergence order requires positive errors and refinementRatio > 1.');
  }
  return Math.log(errCoarse / errFine) / Math.log(refinementRatio);
}

/** Scalar Richardson extrapolation for a p-th order method evaluated at step h and h/2. */
export function richardsonExtrapolate(coarse: number, fine: number, order: number): number {
  const factor = 2 ** order;
  return (factor * fine - coarse) / (factor - 1);
}

/** 3D vector Richardson extrapolation for a p-th order method evaluated at step h and h/2. */
export function richardsonExtrapolateVec3(coarse: Vec3, fine: Vec3, order: number): Vec3 {
  return [
    richardsonExtrapolate(coarse[0], fine[0], order),
    richardsonExtrapolate(coarse[1], fine[1], order),
    richardsonExtrapolate(coarse[2], fine[2], order),
  ];
}

/**
 * Execute the full float64 numerical-calculus and physics benchmark suite:
 * - Empirical convergence orders (O(h^2) through O(h^8)) + Richardson extrapolation gain
 * - 50-orbit energy conservation staircase (RK4 vs Yoshida-4 vs Yoshida-6 at identical step h = T/80)
 * - Rotating Earth EGM2008 4x4 Jacobi Hamiltonian conservation and vs-J2 divergence
 * - Mercury 1PN General Relativity perihelion advance vs Einstein analytical prediction
 */
export function runPrecisionBenchmarkSuite(): PrecisionBenchmarkReport {
  const tStart = nowMs();
  const earth = BODY_GRAVITY.earth;
  const sun = BODY_GRAVITY.sun;

  // 1. Empirical convergence orders + Richardson extrapolation on eccentric Earth orbit (a = 10,000 km, e = 0.25)
  const a0 = 10_000_000;
  const e0 = 0.25;
  const rp = a0 * (1 - e0);
  const vp = Math.sqrt((earth.mu * (1 + e0)) / (a0 * (1 - e0)));
  const T0 = 2 * Math.PI * Math.sqrt((a0 ** 3) / earth.mu);
  const r0: Vec3 = [rp, 0, 0];
  const v0: Vec3 = [0, vp, 0];
  const earthAccel = (_t: number, r: Vec3) => pointMassGravity(earth.mu)(0, r, [0, 0, 0], BENCH_SPACECRAFT);

  const measureFullOrbit = (
    name: string,
    theoreticalOrder: number,
    run: (stepS: number) => { readonly r: Vec3 },
    nCoarse: number,
  ): ConvergenceBenchmarkEntry => {
    const coarse = run(T0 / nCoarse).r;
    const fine = run(T0 / (2 * nCoarse)).r;
    const rich = richardsonExtrapolateVec3(coarse, fine, theoreticalOrder);
    const errCoarseM = norm3(sub3(coarse, r0));
    const errFineM = norm3(sub3(fine, r0));
    const richardsonErrM = norm3(sub3(rich, r0));
    return {
      name,
      theoreticalOrder,
      empiricalOrder: empiricalConvergenceOrder(errCoarseM, errFineM, 2),
      errCoarseM,
      errFineM,
      richardsonErrM,
      richardsonGain: errFineM / Math.max(richardsonErrM, 1e-16),
    };
  };

  // Non-symmetric 0.37*T arc for RK7(8) so exact O(h^8) leading term is isolated cleanly from closed-orbit cancellation.
  const tArc = 0.37 * T0;
  const arcRef = integrateRk78(earthAccel, 0, r0, v0, tArc, { rtol: 1e-15, atol: 1e-15 }).r;
  const rk78Coarse = integrateRk78Fixed(earthAccel, 0, r0, v0, tArc, { stepS: tArc / 16 }).r;
  const rk78Fine = integrateRk78Fixed(earthAccel, 0, r0, v0, tArc, { stepS: tArc / 32 }).r;
  const rk78Rich = richardsonExtrapolateVec3(rk78Coarse, rk78Fine, 8);
  const rk78ErrC = norm3(sub3(rk78Coarse, arcRef));
  const rk78ErrF = norm3(sub3(rk78Fine, arcRef));
  const rk78ErrRich = norm3(sub3(rk78Rich, arcRef));

  const convergence: ConvergenceBenchmarkEntry[] = [
    measureFullOrbit('Velocity-Verlet', 2, (stepS) => integrateVelocityVerlet(earthAccel, 0, r0, v0, T0, { stepS }), 400),
    measureFullOrbit('RK4 (Kahan)', 4, (stepS) => integrateRK4(earthAccel, 0, r0, v0, T0, { stepS }), 400),
    measureFullOrbit('Yoshida-4 (Symplectic)', 4, (stepS) => integrateYoshida4(earthAccel, 0, r0, v0, T0, { stepS }), 400),
    measureFullOrbit('Yoshida-6 (Symplectic)', 6, (stepS) => integrateYoshida6(earthAccel, 0, r0, v0, T0, { stepS }), 80),
    {
      name: 'Fehlberg RK7(8)',
      theoreticalOrder: 8,
      empiricalOrder: empiricalConvergenceOrder(rk78ErrC, rk78ErrF, 2),
      errCoarseM: rk78ErrC,
      errFineM: rk78ErrF,
      richardsonErrM: rk78ErrRich,
      richardsonGain: rk78ErrF / Math.max(rk78ErrRich, 1e-16),
    },
  ];

  // 2. 50-orbit energy conservation staircase at fixed step h = T0 / 80
  const orbits50 = 50;
  const step50 = T0 / 80;
  const dur50 = orbits50 * T0;
  const conservation50Orbits: ConservationBenchmarkEntry[] = (
    [
      ['RK4 (non-symplectic)', 'rk4'],
      ['Yoshida-4 (symplectic)', 'yoshida4'],
      ['Yoshida-6 (symplectic)', 'yoshida6'],
    ] as const
  ).map(([name, integrator]) => {
    const res = propagateOrbit(
      { t: 0, r: r0, v: v0 },
      dur50,
      {
        forces: { centralBody: earth },
        spacecraft: BENCH_SPACECRAFT,
        integrator,
        stepS: step50,
        sampleEvery: 4,
      },
    );
    const last = res.telemetry[res.telemetry.length - 1];
    return {
      name,
      steps: res.steps,
      evaluations: res.evaluations,
      maxOscillationDrift: res.maxRelativeEnergyDrift,
      secularReturnDrift: Math.abs(last.relativeEnergyDrift),
    };
  });

  // 3. Rotating Earth EGM2008 4x4 (15 orbits, 500 km LEO, i = 51.6 deg)
  const aLeo = earth.radiusEq + 500_000;
  const incLeo = 51.6 * DEG_TO_RAD;
  const initLeo = coeToRv(
    {
      semiMajorAxisM: aLeo,
      eccentricity: 0,
      inclinationRad: incLeo,
      raanRad: 0,
      argPeriapsisRad: 0,
      trueAnomalyRad: 0,
    },
    earth.mu,
  );
  const tLeo = 2 * Math.PI * Math.sqrt((aLeo ** 3) / earth.mu);
  const orbitsEgm = 15;
  const durEgm = orbitsEgm * tLeo;
  const egmRes = propagateOrbit(
    { t: 0, r: initLeo.r, v: initLeo.v },
    durEgm,
    {
      forces: { centralBody: earth, harmonicField: COMPILED_EGM2008_EARTH_4X4 },
      spacecraft: BENCH_SPACECRAFT,
      integrator: 'rk78',
      rk78: { rtol: 1e-13, atol: 1e-13, sampleIntervalS: tLeo / 20 },
    },
  );
  const j2Res = propagateOrbit(
    { t: 0, r: initLeo.r, v: initLeo.v },
    durEgm,
    {
      forces: { centralBody: earth, includeJ2: true },
      spacecraft: BENCH_SPACECRAFT,
      integrator: 'rk78',
      rk78: { rtol: 1e-13, atol: 1e-13 },
    },
  );
  const j0 = jacobiIntegral(initLeo.r, initLeo.v, 0, COMPILED_EGM2008_EARTH_4X4);
  let maxJacobiDrift = 0;
  for (const sample of egmRes.telemetry) {
    const jCur = jacobiIntegral(sample.state.r, sample.state.v, sample.state.t, COMPILED_EGM2008_EARTH_4X4);
    const drift = Math.abs(jCur - j0) / Math.abs(j0);
    if (drift > maxJacobiDrift) maxJacobiDrift = drift;
  }
  const divergenceFromJ2Km = norm3(sub3(egmRes.finalState.r, j2Res.finalState.r)) / 1000;

  // 4. Mercury 1PN General Relativity perihelion advance (20 orbits, RK7(8) rtol=1e-13)
  const aMerc = 0.38709893 * AU_M;
  const eMerc = 0.20563069;
  const rpMerc = aMerc * (1 - eMerc);
  const vpMerc = Math.sqrt((sun.mu * (1 + eMerc)) / (aMerc * (1 - eMerc)));
  const tMerc = 2 * Math.PI * Math.sqrt((aMerc ** 3) / sun.mu);
  const orbitsMerc = 20;
  const durMerc = orbitsMerc * tMerc;
  const mercAccel = (t: number, r: Vec3, v: Vec3): Vec3 => {
    const g = pointMassGravity(sun.mu)(t, r, v, BENCH_SPACECRAFT);
    const pn = relativity1PN(sun.mu)(t, r, v, BENCH_SPACECRAFT);
    return [g[0] + pn[0], g[1] + pn[1], g[2] + pn[2]];
  };
  const mercRes = integrateRk78(mercAccel, 0, [rpMerc, 0, 0], [0, vpMerc, 0], durMerc, {
    rtol: 1e-13,
    atol: 1e-13,
  });
  const mercInv = orbitalInvariants(mercRes.r, mercRes.v, sun.mu);
  const dOmegaRad = Math.atan2(mercInv.eccentricityVec[1], mercInv.eccentricityVec[0]);
  const measuredArcsecPerCentury = (dOmegaRad / durMerc) * JULIAN_CENTURY_S * ARCSEC_PER_RAD;
  const einsteinArcsecPerCentury =
    (einsteinPerihelionRateRadPerOrbit(sun.mu, aMerc, eMerc) / tMerc) * JULIAN_CENTURY_S * ARCSEC_PER_RAD;
  const relativeError = Math.abs(measuredArcsecPerCentury - einsteinArcsecPerCentury) / einsteinArcsecPerCentury;

  return {
    convergence,
    conservation50Orbits,
    egm2008: {
      orbits: orbitsEgm,
      steps: egmRes.steps,
      inertialEnergyShift: egmRes.maxRelativeEnergyDrift,
      jacobiInvariantDrift: maxJacobiDrift,
      divergenceFromJ2Km,
    },
    mercury1PN: {
      orbits: orbitsMerc,
      steps: mercRes.steps,
      measuredArcsecPerCentury,
      einsteinArcsecPerCentury,
      relativeError,
    },
    totalComputeMs: nowMs() - tStart,
  };
}

/** Render a PrecisionBenchmarkReport as publication-ready GitHub-Flavored Markdown tables. */
export function formatBenchmarkMarkdown(report: PrecisionBenchmarkReport): string {
  const lines: string[] = [
    '# Astrodynamics Precision & Calculus Benchmark Report',
    '',
    '## 1. Empirical Convergence Orders & Richardson Extrapolation',
    '| Integrator | Theoretical | Empirical Order | Fine Error (m) | Richardson Error (m) | Gain |',
    '|---|---:|---:|---:|---:|---:|',
  ];
  for (const row of report.convergence) {
    lines.push(
      `| ${row.name} | O(h^${row.theoreticalOrder}) | ${row.empiricalOrder.toFixed(3)} | ${row.errFineM.toExponential(2)} | ${row.richardsonErrM.toExponential(2)} | ${row.richardsonGain.toFixed(1)}× |`,
    );
  }
  lines.push(
    '',
    '## 2. 50-Orbit Energy Conservation Staircase (e = 0.25, h = T/80)',
    '| Integrator | Steps | Force Evals | Peak |ΔE/E₀| | 50-Orbit Return |ΔE/E₀| |',
    '|---|---:|---:|---:|---:|',
  );
  for (const row of report.conservation50Orbits) {
    lines.push(
      `| ${row.name} | ${row.steps} | ${row.evaluations} | ${row.maxOscillationDrift.toExponential(2)} | ${row.secularReturnDrift.toExponential(2)} |`,
    );
  }
  lines.push(
    '',
    '## 3. Rotating Earth EGM2008 4×4 Spherical Harmonics (15 Orbits, 500 km LEO)',
    `- RK7(8) steps: ${report.egm2008.steps}`,
    `- Inertial mechanical energy exchange (tesseral C₂₂/S₂₂): ${report.egm2008.inertialEnergyShift.toExponential(2)}`,
    `- Rotating-frame Jacobi Hamiltonian conservation |ΔH_J/H_J0|: ${report.egm2008.jacobiInvariantDrift.toExponential(2)}`,
    `- 15-orbit position divergence vs J₂-only model: ${report.egm2008.divergenceFromJ2Km.toFixed(3)} km`,
    '',
    '## 4. General Relativity 1PN Mercury Perihelion Advance',
    `- Orbits integrated (RK7(8), rtol=1e-13): ${report.mercury1PN.orbits} (${report.mercury1PN.steps} steps)`,
    `- Measured precession: ${report.mercury1PN.measuredArcsecPerCentury.toFixed(4)} "/century`,
    `- Einstein analytical prediction: ${report.mercury1PN.einsteinArcsecPerCentury.toFixed(4)} "/century`,
    `- Relative error: ${report.mercury1PN.relativeError.toExponential(2)}`,
    '',
    `_Computed in ${report.totalComputeMs.toFixed(1)} ms (IEEE 754 float64 SI)._`,
  );
  return lines.join('\n');
}
