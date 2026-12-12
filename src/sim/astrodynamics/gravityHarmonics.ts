// Nonsingular Cartesian spherical-harmonic gravity model (Cunningham / Montenbruck & Gill V_nm, W_nm recursion)
// with authentic EGM2008 4x4 Earth geopotential, ECI <-> ECEF frame rotation, and exact Jacobi integral invariant.
// Pure float64 SI math — zero polar singularities, zero trigonometry inside the harmonic recurrence.

import { BODY_GRAVITY, cross3, dot3, POLE_Z, unit3, type Vec3 } from './constants';
import type { ForceModel } from './forces';

export interface HarmonicTerm {
  /** Degree n (>= 2). */
  readonly n: number;
  /** Order m (0 <= m <= n). */
  readonly m: number;
  /** Fully normalized cosine Stokes coefficient C_bar_{n,m}. */
  readonly cNorm: number;
  /** Fully normalized sine Stokes coefficient S_bar_{n,m} (0 when m = 0). */
  readonly sNorm: number;
}

export interface GravityFieldModel {
  readonly name: string;
  /** Standard gravitational parameter GM, m^3/s^2. */
  readonly mu: number;
  /** Reference equatorial radius R_eq, m. */
  readonly radiusEq: number;
  /** Maximum harmonic degree N. */
  readonly maxDegree: number;
  /** Sidereal body rotation rate about the north pole, rad/s. */
  readonly spinRateRadS: number;
  /** Fully normalized zonal, tesseral, and sectoral harmonic terms. */
  readonly terms: readonly HarmonicTerm[];
}

/**
 * Authentic EGM2008 4x4 Earth geopotential (fully normalized Stokes coefficients, NGA/NASA).
 * Captures oblateness (J2), pear-shaped asymmetry (J3), equatorial ellipticity (C22, S22),
 * and degree-3/4 regional gravity anomalies.
 */
export const EGM2008_EARTH_4X4: GravityFieldModel = {
  name: 'EGM2008 4x4 (Earth)',
  mu: BODY_GRAVITY.earth.mu,
  radiusEq: BODY_GRAVITY.earth.radiusEq,
  maxDegree: 4,
  spinRateRadS: BODY_GRAVITY.earth.spinRateRadS,
  terms: [
    { n: 2, m: 0, cNorm: -4.84165143790815e-4, sNorm: 0 },
    { n: 2, m: 1, cNorm: -2.06615509074176e-10, sNorm: 1.38441389137979e-9 },
    { n: 2, m: 2, cNorm: 2.43938357328313e-6, sNorm: -1.40027370385934e-6 },
    { n: 3, m: 0, cNorm: 9.57161207093473e-7, sNorm: 0 },
    { n: 3, m: 1, cNorm: 2.03046201047364e-6, sNorm: 2.48200415856872e-7 },
    { n: 3, m: 2, cNorm: 9.04787894809528e-7, sNorm: -6.19005475177618e-7 },
    { n: 3, m: 3, cNorm: 7.21321757121568e-7, sNorm: 1.41434926192941e-6 },
    { n: 4, m: 0, cNorm: 5.39965866638991e-7, sNorm: 0 },
    { n: 4, m: 1, cNorm: -5.36157389388867e-7, sNorm: -4.73567346518086e-7 },
    { n: 4, m: 2, cNorm: 3.50501623962649e-7, sNorm: 6.62480026275829e-7 },
    { n: 4, m: 3, cNorm: 9.90856766672321e-7, sNorm: -2.00956723567452e-7 },
    { n: 4, m: 4, cNorm: -1.88519633023033e-7, sNorm: 3.08803882149194e-7 },
  ],
};

export interface CompiledGravityField {
  readonly name: string;
  readonly mu: number;
  readonly radiusEq: number;
  readonly maxDegree: number;
  readonly spinRateRadS: number;
  readonly includeCentral: boolean;
  /** Row stride = maxDegree + 1. */
  readonly stride: number;
  /** Flat unnormalized C_{n,m} coefficients indexed by n * stride + m. */
  readonly cUnnorm: Float64Array;
  /** Flat unnormalized S_{n,m} coefficients indexed by n * stride + m. */
  readonly sUnnorm: Float64Array;
}

export interface HarmonicFrameOptions {
  /** Initial body prime-meridian rotation angle at t = 0, rad (default: 0). */
  readonly theta0Rad?: number;
  /** Body north-pole unit vector in the inertial frame (default: [0, 0, 1]). */
  readonly pole?: Vec3;
}

function factorial(k: number): number {
  let acc = 1;
  for (let i = 2; i <= k; i++) acc *= i;
  return acc;
}

/** Convert fully normalized Stokes coefficients (C_bar, S_bar) to unnormalized (C, S). */
export function unnormalizeHarmonic(
  n: number,
  m: number,
  cNorm: number,
  sNorm: number,
): { readonly c: number; readonly s: number } {
  const k = m === 0 ? 1 : 2;
  const factor = Math.sqrt((k * (2 * n + 1) * factorial(n - m)) / factorial(n + m));
  return { c: cNorm * factor, s: sNorm * factor };
}

/** Precompute flat unnormalized coefficient tables for fast zero-trig Cunningham evaluation. */
export function compileGravityField(model: GravityFieldModel, includeCentral = true): CompiledGravityField {
  const maxDegree = model.maxDegree;
  const stride = maxDegree + 1;
  const cUnnorm = new Float64Array(stride * stride);
  const sUnnorm = new Float64Array(stride * stride);
  if (includeCentral) {
    cUnnorm[0] = 1;
  }
  for (const term of model.terms) {
    if (term.n < 0 || term.n > maxDegree || term.m < 0 || term.m > term.n) continue;
    const { c, s } = unnormalizeHarmonic(term.n, term.m, term.cNorm, term.sNorm);
    const idx = term.n * stride + term.m;
    cUnnorm[idx] = c;
    sUnnorm[idx] = term.m === 0 ? 0 : s;
  }
  return {
    name: model.name,
    mu: model.mu,
    radiusEq: model.radiusEq,
    maxDegree,
    spinRateRadS: model.spinRateRadS,
    includeCentral,
    stride,
    cUnnorm,
    sUnnorm,
  };
}

/** Precompiled Earth EGM2008 4x4 field including central monopole C_{0,0} = 1. */
export const COMPILED_EGM2008_EARTH_4X4 = compileGravityField(EGM2008_EARTH_4X4, true);

/**
 * Evaluate exact gravitational potential energy U (m^2/s^2, negative for bound attraction)
 * and body-fixed Cartesian acceleration a = -grad(U) (m/s^2) using the nonsingular
 * Cunningham / Montenbruck & Gill (2000, Eq. 3.29-3.33) V_{n,m}, W_{n,m} recurrence.
 * Valid everywhere outside r = 0, including directly over the North and South Poles.
 */
export function sphericalHarmonicPotentialAndAccelFixed(
  rFixed: Vec3,
  field: CompiledGravityField,
): { readonly potential: number; readonly accel: Vec3 } {
  const [x, y, z] = rFixed;
  const r2 = x * x + y * y + z * z;
  const rMag = Math.sqrt(r2);
  const R = field.radiusEq;
  const rho = R / r2;
  const xR = x * rho;
  const yR = y * rho;
  const zR = z * rho;
  const R2 = R * rho;

  const deg = field.maxDegree;
  const dim = deg + 2; // need V_{n+1, m+1} up to n = deg + 1
  const V = new Float64Array(dim * dim);
  const W = new Float64Array(dim * dim);

  V[0] = R / rMag;
  W[0] = 0;

  for (let m = 0; m <= deg + 1; m++) {
    if (m > 0) {
      const f = 2 * m - 1;
      const prevIdx = (m - 1) * dim + (m - 1);
      const curIdx = m * dim + m;
      const vPrev = V[prevIdx];
      const wPrev = W[prevIdx];
      V[curIdx] = f * (xR * vPrev - yR * wPrev);
      W[curIdx] = f * (xR * wPrev + yR * vPrev);
    }
    if (m + 1 <= deg + 1) {
      const f = 2 * m + 1;
      const baseIdx = m * dim + m;
      const subIdx = (m + 1) * dim + m;
      V[subIdx] = f * zR * V[baseIdx];
      W[subIdx] = f * zR * W[baseIdx];
    }
    for (let n = m + 2; n <= deg + 1; n++) {
      const invDen = 1 / (n - m);
      const a = (2 * n - 1) * zR * invDen;
      const b = (n + m - 1) * R2 * invDen;
      const idx = n * dim + m;
      const idx1 = (n - 1) * dim + m;
      const idx2 = (n - 2) * dim + m;
      V[idx] = a * V[idx1] - b * V[idx2];
      W[idx] = a * W[idx1] - b * W[idx2];
    }
  }

  let uSum = 0;
  let ax = 0;
  let ay = 0;
  let az = 0;
  const stride = field.stride;
  const C = field.cUnnorm;
  const S = field.sUnnorm;

  for (let n = 0; n <= deg; n++) {
    const c0 = C[n * stride];
    if (c0 !== 0) {
      uSum += c0 * V[n * dim];
      ax += -c0 * V[(n + 1) * dim + 1];
      ay += -c0 * W[(n + 1) * dim + 1];
      az += (n + 1) * (-c0 * V[(n + 1) * dim]);
    }
    for (let m = 1; m <= n; m++) {
      const idxCS = n * stride + m;
      const cnm = C[idxCS];
      const snm = S[idxCS];
      if (cnm === 0 && snm === 0) continue;

      uSum += cnm * V[n * dim + m] + snm * W[n * dim + m];
      const fac = (n - m + 2) * (n - m + 1);
      const vPlus = V[(n + 1) * dim + (m + 1)];
      const wPlus = W[(n + 1) * dim + (m + 1)];
      const vMinus = V[(n + 1) * dim + (m - 1)];
      const wMinus = W[(n + 1) * dim + (m - 1)];
      const vSame = V[(n + 1) * dim + m];
      const wSame = W[(n + 1) * dim + m];

      ax += 0.5 * (-cnm * vPlus - snm * wPlus + fac * (cnm * vMinus + snm * wMinus));
      ay += 0.5 * (-cnm * wPlus + snm * vPlus + fac * (-cnm * wMinus + snm * vMinus));
      az += (n - m + 1) * (-cnm * vSame - snm * wSame);
    }
  }

  const potential = -(field.mu / R) * uSum;
  const scale = field.mu / (R * R);
  return {
    potential,
    accel: [scale * ax, scale * ay, scale * az],
  };
}

interface PoleBasis {
  readonly fastZ: boolean;
  readonly e1: Vec3;
  readonly e2: Vec3;
  readonly e3: Vec3;
}

function buildPoleBasis(pole: Vec3): PoleBasis {
  if (pole[0] === 0 && pole[1] === 0 && pole[2] === 1) {
    return { fastZ: true, e1: [1, 0, 0], e2: [0, 1, 0], e3: POLE_Z };
  }
  const e3 = unit3(pole);
  const ref: Vec3 = Math.abs(e3[2]) < 0.9 ? POLE_Z : [1, 0, 0];
  const e1 = unit3(cross3(ref, e3));
  const e2 = cross3(e3, e1);
  return { fastZ: false, e1, e2, e3 };
}

function inertialToBodyFixed(r: Vec3, theta: number, basis: PoleBasis): Vec3 {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  if (basis.fastZ) {
    return [c * r[0] + s * r[1], -s * r[0] + c * r[1], r[2]];
  }
  const px = dot3(r, basis.e1);
  const py = dot3(r, basis.e2);
  const pz = dot3(r, basis.e3);
  return [c * px + s * py, -s * px + c * py, pz];
}

function bodyFixedToInertial(a: Vec3, theta: number, basis: PoleBasis): Vec3 {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const ix = c * a[0] - s * a[1];
  const iy = s * a[0] + c * a[1];
  const iz = a[2];
  if (basis.fastZ) {
    return [ix, iy, iz];
  }
  const { e1, e2, e3 } = basis;
  return [
    ix * e1[0] + iy * e2[0] + iz * e3[0],
    ix * e1[1] + iy * e2[1] + iz * e3[1],
    ix * e1[2] + iy * e2[2] + iz * e3[2],
  ];
}

/**
 * Full rotating spherical-harmonic gravitational ForceModel in the inertial frame.
 * Transforms ECI -> ECEF by theta(t) = theta0 + spinRate * t, evaluates nonsingular
 * Cunningham harmonics, and rotates the resulting acceleration back to ECI.
 */
export function sphericalHarmonicGravity(
  field: CompiledGravityField,
  options: HarmonicFrameOptions = {},
): ForceModel {
  const theta0 = options.theta0Rad ?? 0;
  const basis = buildPoleBasis(options.pole ?? POLE_Z);
  return (t, r) => {
    const theta = theta0 + field.spinRateRadS * t;
    const rFixed = inertialToBodyFixed(r, theta, basis);
    const { accel } = sphericalHarmonicPotentialAndAccelFixed(rFixed, field);
    return bodyFixedToInertial(accel, theta, basis);
  };
}

/** Evaluate exact spherical-harmonic potential U(r, t) (m^2/s^2) for an inertial position at epoch t. */
export function sphericalHarmonicPotential(
  rInertial: Vec3,
  t: number,
  field: CompiledGravityField,
  options: HarmonicFrameOptions = {},
): number {
  const theta = (options.theta0Rad ?? 0) + field.spinRateRadS * t;
  const basis = buildPoleBasis(options.pole ?? POLE_Z);
  const rFixed = inertialToBodyFixed(rInertial, theta, basis);
  return sphericalHarmonicPotentialAndAccelFixed(rFixed, field).potential;
}

/**
 * Exact Jacobi Hamiltonian invariant for a spacecraft orbiting a uniformly rotating non-axisymmetric body:
 *   H_J = 0.5 * |v|^2 + U_harm(r_fixed) - (omega_body * pole) . (r x v)
 * Unlike inertial mechanical energy (which oscillates via tesseral C_{2,2}/S_{2,2} torque),
 * H_J is strictly conserved under rotating spherical-harmonic gravity.
 */
export function jacobiIntegral(
  rInertial: Vec3,
  vInertial: Vec3,
  t: number,
  field: CompiledGravityField,
  options: HarmonicFrameOptions = {},
): number {
  const pole = options.pole ? unit3(options.pole) : POLE_Z;
  const potential = sphericalHarmonicPotential(rInertial, t, field, options);
  const v2 = dot3(vInertial, vInertial);
  const h = cross3(rInertial, vInertial);
  const hz = dot3(h, pole);
  return 0.5 * v2 + potential - field.spinRateRadS * hz;
}
