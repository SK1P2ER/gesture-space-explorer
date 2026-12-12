// Universal-variable Lambert boundary-value solver (zero-revolution, elliptic/parabolic/hyperbolic,
// short-way and long-way branches) for realistic interplanetary and cislunar transfer orbits.

import { cross3, dot3, norm3, scale3, sub3, type Vec3 } from './constants';
import { type ClassicalElements, rvToCoe } from './elements';

export interface LambertOptions {
  /** Transfer direction: true = prograde (counter-clockwise about +Z), false = retrograde. Default: true. */
  readonly prograde?: boolean;
  /** Relative time-of-flight convergence tolerance (default: 1e-13). */
  readonly tolerance?: number;
  /** Maximum solver iterations (default: 120). */
  readonly maxIterations?: number;
}

export interface LambertSolution {
  /** Required departure velocity vector at r1, m/s. */
  readonly v1: Vec3;
  /** Arrival velocity vector at r2, m/s. */
  readonly v2: Vec3;
  /** Transfer angle delta-nu, rad (0, 2*pi). */
  readonly transferAngleRad: number;
  /** Universal variable z (>0 elliptic, 0 parabolic, <0 hyperbolic). */
  readonly z: number;
  /** Lagrange coefficients f, g, gDot relating r1/r2 and v1/v2. */
  readonly f: number;
  readonly g: number;
  readonly gDot: number;
  /** Transfer orbit classical elements at departure. */
  readonly elements: ClassicalElements;
  /** Residual time-of-flight error (computed - target), s. */
  readonly tofErrorS: number;
}

/** Stumpff function C(z) with exact 5-term Taylor series near z = 0 (avoids 0/0 at parabolic limit). */
export function stumpffC(z: number): number {
  if (z > 1e-6) {
    const s = Math.sqrt(z);
    return (1 - Math.cos(s)) / z;
  }
  if (z < -1e-6) {
    const s = Math.sqrt(-z);
    return (Math.cosh(s) - 1) / -z;
  }
  return 0.5 - z / 24 + (z * z) / 720 - (z * z * z) / 40_320 + (z * z * z * z) / 3_628_800;
}

/** Stumpff function S(z) with exact 5-term Taylor series near z = 0 (avoids 0/0 at parabolic limit). */
export function stumpffS(z: number): number {
  if (z > 1e-6) {
    const s = Math.sqrt(z);
    return (s - Math.sin(s)) / (s * s * s);
  }
  if (z < -1e-6) {
    const s = Math.sqrt(-z);
    return (Math.sinh(s) - s) / (s * s * s);
  }
  return 1 / 6 - z / 120 + (z * z) / 5_040 - (z * z * z) / 362_880 + (z * z * z * z) / 39_916_800;
}

/**
 * Solve the two-body Lambert boundary-value problem: find departure velocity `v1` at `r1`
 * and arrival velocity `v2` at `r2` that connect `r1 -> r2` in `tofS` seconds under `mu`.
 */
export function solveLambert(
  r1: Vec3,
  r2: Vec3,
  tofS: number,
  mu: number,
  options: LambertOptions = {},
): LambertSolution {
  if (!(tofS > 0) || !Number.isFinite(tofS)) {
    throw new RangeError('Time of flight tofS must be finite and positive.');
  }
  if (!(mu > 0) || !Number.isFinite(mu)) {
    throw new RangeError('Gravitational parameter mu must be finite and positive.');
  }
  const prograde = options.prograde ?? true;
  const tol = options.tolerance ?? 1e-13;
  const maxIter = options.maxIterations ?? 120;

  const r1Mag = norm3(r1);
  const r2Mag = norm3(r2);
  if (!(r1Mag > 0) || !(r2Mag > 0)) {
    throw new RangeError('Departure and arrival position vectors must be non-zero.');
  }

  const c12 = cross3(r1, r2);
  const cosDnu = Math.max(-1, Math.min(1, dot3(r1, r2) / (r1Mag * r2Mag)));
  const rawAngle = Math.acos(cosDnu);
  const transferAngleRad = (c12[2] >= 0) === prograde ? rawAngle : 2 * Math.PI - rawAngle;

  if (Math.abs(Math.sin(transferAngleRad)) < 1e-12) {
    throw new RangeError('Lambert transfer angle is singular (0 or 180 deg transfer plane is undefined).');
  }

  const A = Math.sin(transferAngleRad) * Math.sqrt((r1Mag * r2Mag) / (1 - cosDnu));
  const sqrtMu = Math.sqrt(mu);

  const yOf = (zVal: number): number => {
    const c = stumpffC(zVal);
    const s = stumpffS(zVal);
    return r1Mag + r2Mag + (A * (zVal * s - 1)) / Math.sqrt(c);
  };

  const tofOf = (zVal: number): number => {
    const y = yOf(zVal);
    if (!(y > 0)) return Number.NaN;
    const c = stumpffC(zVal);
    const s = stumpffS(zVal);
    return ((y / c) ** 1.5 * s + A * Math.sqrt(y)) / sqrtMu;
  };

  const tParabolic = tofOf(0);
  let zLo: number;
  let zHi: number;

  if (Number.isFinite(tParabolic) && tofS < tParabolic) {
    // Fast hyperbolic branch (z < 0)
    zHi = 0;
    zLo = -1;
    for (let k = 0; k < 40; k++) {
      const tVal = tofOf(zLo);
      if (Number.isNaN(tVal) || tVal <= tofS) break;
      zLo *= 2;
    }
  } else {
    // Elliptic branch (0 <= z < 4*pi^2)
    zLo = 0;
    zHi = 4 * Math.PI * Math.PI - 1e-7;
  }

  let z = 0.5 * (zLo + zHi);
  let tCur = Number.NaN;
  for (let i = 0; i < maxIter; i++) {
    z = 0.5 * (zLo + zHi);
    const y = yOf(z);
    if (!(y > 0)) {
      if (A > 0) zLo = z;
      else zHi = z;
      continue;
    }
    tCur = tofOf(z);
    if (Math.abs(tCur - tofS) <= tol * tofS) break;
    if (tCur < tofS) zLo = z;
    else zHi = z;
  }

  const y = yOf(z);
  if (!(y > 0) || !Number.isFinite(tCur)) {
    throw new Error('Lambert solver failed to converge to a physical trajectory.');
  }

  const f = 1 - y / r1Mag;
  const g = A * Math.sqrt(y / mu);
  const gDot = 1 - y / r2Mag;
  const v1 = scale3(sub3(r2, scale3(r1, f)), 1 / g);
  const v2 = scale3(sub3(scale3(r2, gDot), r1), 1 / g);

  return {
    v1,
    v2,
    transferAngleRad,
    z,
    f,
    g,
    gDot,
    elements: rvToCoe(r1, v1, mu),
    tofErrorS: tCur - tofS,
  };
}

/** Total impulsive delta-v (departure + arrival) for a Lambert transfer between two body velocity states. */
export function transferDeltaV(
  solution: Pick<LambertSolution, 'v1' | 'v2'>,
  departureBodyVel: Vec3,
  arrivalBodyVel: Vec3,
): { departureVInf: number; arrivalVInf: number; totalDeltaV: number } {
  const departureVInf = norm3(sub3(solution.v1, departureBodyVel));
  const arrivalVInf = norm3(sub3(solution.v2, arrivalBodyVel));
  return {
    departureVInf,
    arrivalVInf,
    totalDeltaV: departureVInf + arrivalVInf,
  };
}
