// Classical orbital elements <-> Cartesian state (r, v), Kepler solvers (Halley 3rd-order),
// two-body orbital invariants, and exact analytical secular J2 precession rates.

import {
  cross3,
  dot3,
  EARTH_SSO_RAAN_RATE_RAD_S,
  norm3,
  normSq3,
  POLE_Z,
  type Vec3,
} from './constants';

const TWO_PI = 2 * Math.PI;

export interface ClassicalElements {
  /** Semi-major axis, m (negative for hyperbolic orbits). */
  readonly semiMajorAxisM: number;
  /** Orbital eccentricity, dimensionless (>= 0). */
  readonly eccentricity: number;
  /** Inclination relative to equatorial plane, rad [0, pi]. */
  readonly inclinationRad: number;
  /** Right ascension of ascending node (Omega), rad [0, 2*pi). */
  readonly raanRad: number;
  /** Argument of periapsis (omega), rad [0, 2*pi). */
  readonly argPeriapsisRad: number;
  /** True anomaly (nu), rad [0, 2*pi). */
  readonly trueAnomalyRad: number;
}

export interface OrbitalInvariants {
  /** Specific mechanical energy (v^2 / 2 - mu / r), m^2/s^2. */
  readonly specificEnergy: number;
  /** Specific angular momentum vector (r x v), m^2/s. */
  readonly angularMomentum: Vec3;
  /** Magnitude of specific angular momentum, m^2/s. */
  readonly angularMomentumMag: number;
  /** Polar component of angular momentum (r x v) . pole, conserved under J2. */
  readonly axialAngularMomentum: number;
  /** Laplace-Runge-Lenz eccentricity vector (points toward periapsis). */
  readonly eccentricityVec: Vec3;
  /** Semi-major axis a = -mu / (2 * E), m. */
  readonly semiMajorAxisM: number;
  /** Orbital period, s (null for parabolic / hyperbolic orbits). */
  readonly periodS: number | null;
}

export interface SecularJ2Rates {
  /** Mean motion n = sqrt(mu / a^3), rad/s. */
  readonly meanMotionRadS: number;
  /** Secular RAAN drift dOmega/dt, rad/s. */
  readonly raanRateRadS: number;
  /** Secular argument-of-periapsis drift domega/dt, rad/s. */
  readonly argPeriapsisRateRadS: number;
}

function wrapTwoPi(angle: number): number {
  const m = angle % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

/**
 * Solve elliptic Kepler's equation M = E - e * sin(E) using Halley's 3rd-order method.
 * Converges to IEEE 754 float64 precision (~1e-15) in 3-5 iterations up to e < 1.
 */
export function solveKeplerElliptic(meanAnomalyRad: number, eccentricity: number): number {
  if (!Number.isFinite(meanAnomalyRad) || !Number.isFinite(eccentricity) || eccentricity < 0 || eccentricity >= 1) {
    throw new RangeError('Elliptic Kepler solver requires 0 <= e < 1 and finite M.');
  }
  const m = wrapTwoPi(meanAnomalyRad);
  const M = m > Math.PI ? m - TWO_PI : m;
  let E = eccentricity < 0.8 ? M + eccentricity * Math.sin(M) : Math.PI * (M >= 0 ? 1 : -1);
  for (let i = 0; i < 30; i++) {
    const s = Math.sin(E);
    const c = Math.cos(E);
    const f = E - eccentricity * s - M;
    const fp = 1 - eccentricity * c;
    const fpp = eccentricity * s;
    const step = (2 * f * fp) / (2 * fp * fp - f * fpp);
    E -= step;
    if (Math.abs(step) <= 1e-15 * (1 + Math.abs(E))) break;
  }
  return E;
}

/**
 * Solve hyperbolic Kepler's equation M = e * sinh(H) - H using Halley's 3rd-order method.
 */
export function solveKeplerHyperbolic(meanAnomalyRad: number, eccentricity: number): number {
  if (!Number.isFinite(meanAnomalyRad) || !Number.isFinite(eccentricity) || eccentricity <= 1) {
    throw new RangeError('Hyperbolic Kepler solver requires e > 1 and finite M.');
  }
  if (meanAnomalyRad === 0) return 0;
  let H = Math.asinh(meanAnomalyRad / eccentricity);
  for (let i = 0; i < 40; i++) {
    const sh = Math.sinh(H);
    const ch = Math.cosh(H);
    const f = eccentricity * sh - H - meanAnomalyRad;
    const fp = eccentricity * ch - 1;
    const fpp = eccentricity * sh;
    const step = (2 * f * fp) / (2 * fp * fp - f * fpp);
    H -= step;
    if (Math.abs(step) <= 1e-15 * (1 + Math.abs(H))) break;
  }
  return H;
}

/** Convert classical orbital elements (SI, equatorial inertial frame) to Cartesian (r, v). */
export function coeToRv(elements: ClassicalElements, mu: number): { r: Vec3; v: Vec3 } {
  const {
    semiMajorAxisM: a,
    eccentricity: e,
    inclinationRad: inc,
    raanRad: raan,
    argPeriapsisRad: argP,
    trueAnomalyRad: nu,
  } = elements;
  if (!(mu > 0)) throw new RangeError('Gravitational parameter mu must be positive.');
  if (e < 0) throw new RangeError('Eccentricity must be non-negative.');
  const p = a * (1 - e * e);
  if (!(p > 0)) throw new RangeError('Semi-latus rectum p = a(1 - e^2) must be positive.');

  const cosNu = Math.cos(nu);
  const sinNu = Math.sin(nu);
  const rMag = p / (1 + e * cosNu);
  const rPqw: Vec3 = [rMag * cosNu, rMag * sinNu, 0];
  const factor = Math.sqrt(mu / p);
  const vPqw: Vec3 = [-factor * sinNu, factor * (e + cosNu), 0];

  const cO = Math.cos(raan);
  const sO = Math.sin(raan);
  const cw = Math.cos(argP);
  const sw = Math.sin(argP);
  const ci = Math.cos(inc);
  const si = Math.sin(inc);

  // Perifocal (PQW) -> Equatorial Inertial rotation matrix columns P and Q
  const px = cO * cw - sO * sw * ci;
  const py = sO * cw + cO * sw * ci;
  const pz = sw * si;
  const qx = -cO * sw - sO * cw * ci;
  const qy = -sO * sw + cO * cw * ci;
  const qz = cw * si;

  return {
    r: [px * rPqw[0] + qx * rPqw[1], py * rPqw[0] + qy * rPqw[1], pz * rPqw[0] + qz * rPqw[1]],
    v: [px * vPqw[0] + qx * vPqw[1], py * vPqw[0] + qy * vPqw[1], pz * vPqw[0] + qz * vPqw[1]],
  };
}

/** Convert Cartesian (r, v) in equatorial inertial frame to classical orbital elements. */
export function rvToCoe(r: Vec3, v: Vec3, mu: number): ClassicalElements {
  if (!(mu > 0)) throw new RangeError('Gravitational parameter mu must be positive.');
  const rMag = norm3(r);
  const vSq = normSq3(v);
  const h = cross3(r, v);
  const hMag = norm3(h);
  if (!(hMag > 0)) throw new RangeError('Rectilinear orbit has zero angular momentum.');

  const nVec: Vec3 = [-h[1], h[0], 0];
  const nMag = Math.hypot(nVec[0], nVec[1]);

  const vxh = cross3(v, h);
  const eVec: Vec3 = [
    vxh[0] / mu - r[0] / rMag,
    vxh[1] / mu - r[1] / rMag,
    vxh[2] / mu - r[2] / rMag,
  ];
  const e = norm3(eVec);

  const energy = 0.5 * vSq - mu / rMag;
  const a = Math.abs(energy) > 1e-15 ? -mu / (2 * energy) : Number.POSITIVE_INFINITY;
  const inc = Math.acos(Math.max(-1, Math.min(1, h[2] / hMag)));

  const raan = nMag > 1e-12 ? wrapTwoPi(Math.atan2(nVec[1], nVec[0])) : 0;

  let argP = 0;
  if (e > 1e-11) {
    if (nMag > 1e-12) {
      const cosW = Math.max(-1, Math.min(1, dot3(nVec, eVec) / (nMag * e)));
      argP = eVec[2] >= 0 ? Math.acos(cosW) : TWO_PI - Math.acos(cosW);
    } else {
      argP = wrapTwoPi(Math.atan2(eVec[1], eVec[0]));
      if (h[2] < 0) argP = wrapTwoPi(-argP);
    }
  }

  let nu = 0;
  if (e > 1e-11) {
    const cosNu = Math.max(-1, Math.min(1, dot3(eVec, r) / (e * rMag)));
    nu = dot3(r, v) >= 0 ? Math.acos(cosNu) : TWO_PI - Math.acos(cosNu);
  } else if (nMag > 1e-12) {
    const cosU = Math.max(-1, Math.min(1, dot3(nVec, r) / (nMag * rMag)));
    nu = r[2] >= 0 ? Math.acos(cosU) : TWO_PI - Math.acos(cosU);
  } else {
    nu = wrapTwoPi(Math.atan2(r[1], r[0]));
    if (h[2] < 0) nu = wrapTwoPi(-nu);
  }

  return {
    semiMajorAxisM: a,
    eccentricity: e,
    inclinationRad: inc,
    raanRad: wrapTwoPi(raan),
    argPeriapsisRad: wrapTwoPi(argP),
    trueAnomalyRad: wrapTwoPi(nu),
  };
}

/** Exact two-body orbital invariants (and polar angular momentum component for J2). */
export function orbitalInvariants(r: Vec3, v: Vec3, mu: number, pole: Vec3 = POLE_Z): OrbitalInvariants {
  const rMag = norm3(r);
  const vSq = normSq3(v);
  const specificEnergy = 0.5 * vSq - mu / rMag;
  const angularMomentum = cross3(r, v);
  const angularMomentumMag = norm3(angularMomentum);
  const axialAngularMomentum = dot3(angularMomentum, pole);
  const vxh = cross3(v, angularMomentum);
  const eccentricityVec: Vec3 = [
    vxh[0] / mu - r[0] / rMag,
    vxh[1] / mu - r[1] / rMag,
    vxh[2] / mu - r[2] / rMag,
  ];
  const semiMajorAxisM = Math.abs(specificEnergy) > 1e-15 ? -mu / (2 * specificEnergy) : Number.POSITIVE_INFINITY;
  const periodS = specificEnergy < 0 ? TWO_PI * Math.sqrt((semiMajorAxisM ** 3) / mu) : null;
  return {
    specificEnergy,
    angularMomentum,
    angularMomentumMag,
    axialAngularMomentum,
    eccentricityVec,
    semiMajorAxisM,
    periodS,
  };
}

/** First-order secular J2 nodal and apsidal precession rates (analytical mean theory). */
export function secularJ2Rates(
  mu: number,
  radiusEq: number,
  j2: number,
  semiMajorAxisM: number,
  eccentricity: number,
  inclinationRad: number,
): SecularJ2Rates {
  if (!(semiMajorAxisM > 0) || eccentricity < 0 || eccentricity >= 1) {
    throw new RangeError('Secular J2 rates require a bound elliptic orbit (a > 0, 0 <= e < 1).');
  }
  const n = Math.sqrt(mu / (semiMajorAxisM ** 3));
  const p = semiMajorAxisM * (1 - eccentricity * eccentricity);
  const ratioSq = (radiusEq / p) ** 2;
  const cosI = Math.cos(inclinationRad);
  return {
    meanMotionRadS: n,
    raanRateRadS: -1.5 * n * j2 * ratioSq * cosI,
    argPeriapsisRateRadS: 0.75 * n * j2 * ratioSq * (5 * cosI * cosI - 1),
  };
}

/** Inclination (rad) giving a Sun-synchronous orbit for the given semi-major axis and eccentricity. */
export function sunSynchronousInclination(
  mu: number,
  radiusEq: number,
  j2: number,
  semiMajorAxisM: number,
  eccentricity = 0,
  targetRaanRateRadS = EARTH_SSO_RAAN_RATE_RAD_S,
): number {
  const n = Math.sqrt(mu / (semiMajorAxisM ** 3));
  const p = semiMajorAxisM * (1 - eccentricity * eccentricity);
  const cosI = -targetRaanRateRadS / (1.5 * n * j2 * (radiusEq / p) ** 2);
  if (Math.abs(cosI) > 1) {
    throw new RangeError('No Sun-synchronous inclination exists at this semi-major axis.');
  }
  return Math.acos(cosI);
}
