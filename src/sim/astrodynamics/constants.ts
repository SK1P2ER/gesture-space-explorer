// Physical constants (SI units: m, s, kg, rad) and 3D double-precision vector math
// for orbital dynamics propagation. Pure float64 math; no Three.js or DOM imports.

export type Vec3 = readonly [number, number, number];
export type Quat = readonly [number, number, number, number];

/** Astronomical Unit (IAU 2012 exact definition), metres. */
export const AU_M = 149_597_870_700;

/** Seconds per Julian day. */
export const DAY_S = 86_400;

/** Speed of light in vacuum (exact SI definition), m/s. */
export const SPEED_OF_LIGHT_M_S = 299_792_458;

/** Solar radiation pressure at 1 AU (L_sun / (4*pi*AU^2*c)), N/m^2. */
export const SOLAR_PRESSURE_1AU = 4.56e-6;

/** Mean solar radius, metres. */
export const SOLAR_RADIUS_M = 696_340_000;

/** Target Earth Sun-synchronous nodal precession rate (2*pi / tropical year), rad/s. */
export const EARTH_SSO_RAAN_RATE_RAD_S = (2 * Math.PI) / (365.24219 * DAY_S);

export interface BodyGravityParams {
  /** Standard gravitational parameter GM, m^3/s^2. */
  readonly mu: number;
  /** Equatorial radius, m. */
  readonly radiusEq: number;
  /** Geometric flattening (R_eq - R_pol) / R_eq, dimensionless. */
  readonly flattening: number;
  /** Zonal harmonic J2 (oblateness), dimensionless. */
  readonly j2: number;
  /** Sidereal rotation rate about the north pole, rad/s. */
  readonly spinRateRadS: number;
}

/**
 * Physical gravity and shape parameters (WGS84 / EGM2008 / JPL / IAU) in SI units.
 * All orbital propagation runs strictly in float64 SI units, never compressed scene scale.
 */
export const BODY_GRAVITY = {
  sun: {
    mu: 1.32712440018e20,
    radiusEq: SOLAR_RADIUS_M,
    flattening: 9e-6,
    j2: 2.2e-7,
    spinRateRadS: 2.8653e-6,
  },
  mercury: {
    mu: 2.203178e13,
    radiusEq: 2_440_530,
    flattening: 0.0009,
    j2: 5.03e-5,
    spinRateRadS: 1.24001e-6,
  },
  venus: {
    mu: 3.24858592e14,
    radiusEq: 6_051_800,
    flattening: 0,
    j2: 4.458e-6,
    spinRateRadS: -2.9924e-7,
  },
  earth: {
    mu: 3.986004418e14,
    radiusEq: 6_378_137,
    flattening: 1 / 298.257223563,
    j2: 1.08262668e-3,
    spinRateRadS: 7.292115e-5,
  },
  moon: {
    mu: 4.902800066e12,
    radiusEq: 1_738_100,
    flattening: 0.0012,
    j2: 2.0326e-4,
    spinRateRadS: 2.6617e-6,
  },
  mars: {
    mu: 4.2828375214e13,
    radiusEq: 3_396_190,
    flattening: 0.0058860075555,
    j2: 1.96045e-3,
    spinRateRadS: 7.08821812e-5,
  },
  jupiter: {
    mu: 1.26686534e17,
    radiusEq: 71_492_000,
    flattening: 0.06487,
    j2: 1.46966e-2,
    spinRateRadS: 1.75853e-4,
  },
  saturn: {
    mu: 3.7931187e16,
    radiusEq: 60_268_000,
    flattening: 0.09796,
    j2: 1.62907e-2,
    spinRateRadS: 1.63785e-4,
  },
  uranus: {
    mu: 5.793939e15,
    radiusEq: 25_559_000,
    flattening: 0.02293,
    j2: 3.5107e-3,
    spinRateRadS: -1.01237e-4,
  },
  neptune: {
    mu: 6.836529e15,
    radiusEq: 24_764_000,
    flattening: 0.01708,
    j2: 3.536e-3,
    spinRateRadS: 1.08338e-4,
  },
  europa: {
    mu: 3.202739e12,
    radiusEq: 1_560_800,
    flattening: 0.001,
    j2: 4.355e-4,
    spinRateRadS: 2.0478e-5,
  },
  titan: {
    mu: 8.978138845e12,
    radiusEq: 2_574_730,
    flattening: 0,
    j2: 3.346e-5,
    spinRateRadS: 4.5607e-6,
  },
} as const satisfies Record<string, BodyGravityParams>;

export type GravityBodyId = keyof typeof BODY_GRAVITY;

export const ZERO3: Vec3 = [0, 0, 0];
export const POLE_Z: Vec3 = [0, 0, 1];
export const IDENTITY_QUAT: Quat = [0, 0, 0, 1];

export function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scale3(a: Vec3, k: number): Vec3 {
  return [a[0] * k, a[1] * k, a[2] * k];
}

export function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function normSq3(a: Vec3): number {
  return a[0] * a[0] + a[1] * a[1] + a[2] * a[2];
}

export function norm3(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

export function unit3(a: Vec3): Vec3 {
  const n = norm3(a);
  if (!(n > 0)) throw new RangeError('Cannot normalize a zero-length vector.');
  return [a[0] / n, a[1] / n, a[2] / n];
}

export function normalizeQuat(q: Quat): Quat {
  const n = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!(n > 0)) throw new RangeError('Cannot normalize a zero-length quaternion.');
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}
