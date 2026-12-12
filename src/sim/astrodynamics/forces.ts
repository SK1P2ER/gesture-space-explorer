// Pluggable high-precision force models in SI units (m, s, kg):
// - Central point-mass gravity
// - Coordinate-independent J2 zonal harmonic + exact potential U_J2
// - Battin numerically stable 3rd-body gravity (avoids catastrophic cancellation)
// - Ellipsoidal altitude + layered exponential & Harris-Priester atmospheres + relative-wind drag
// - Solar radiation pressure with conical umbra/penumbra shadow model

import {
  add3,
  AU_M,
  cross3,
  dot3,
  norm3,
  normSq3,
  POLE_Z,
  scale3,
  SOLAR_PRESSURE_1AU,
  SOLAR_RADIUS_M,
  SPEED_OF_LIGHT_M_S,
  sub3,
  type Vec3,
  ZERO3,
} from './constants';

export interface SpacecraftProps {
  /** Spacecraft mass, kg. */
  readonly massKg: number;
  /** Drag cross-sectional area, m^2. */
  readonly dragAreaM2: number;
  /** Drag coefficient C_D, dimensionless (typically ~2.0-2.2). */
  readonly dragCoefficient: number;
  /** Solar radiation pressure area, m^2 (defaults to dragAreaM2 if omitted). */
  readonly srpAreaM2?: number;
  /** Reflectivity coefficient C_R in [1, 2] (1 = blackbody, 2 = mirror). */
  readonly reflectivity?: number;
}

/** Acceleration contribution at epoch `t` (seconds) for inertial position `r` (m) and velocity `v` (m/s). */
export type ForceModel = (t: number, r: Vec3, v: Vec3, spacecraft: SpacecraftProps) => Vec3;

/** Atmosphere density provider returning kg/m^3 for altitude (m) and optional Sun direction. */
export type AtmosphereModel = (altitudeM: number, r: Vec3, t: number) => number;

/** Combine multiple force models into one total acceleration function. */
export function composeForces(...models: readonly ForceModel[]): ForceModel {
  return (t, r, v, spacecraft) => {
    let ax = 0;
    let ay = 0;
    let az = 0;
    for (const model of models) {
      const a = model(t, r, v, spacecraft);
      ax += a[0];
      ay += a[1];
      az += a[2];
    }
    return [ax, ay, az];
  };
}

/** Central inverse-square point-mass gravitational acceleration: -mu * r / |r|^3. */
export function pointMassGravity(mu: number): ForceModel {
  return (_t, r) => {
    const rMag = norm3(r);
    const c = -mu / (rMag * rMag * rMag);
    return [c * r[0], c * r[1], c * r[2]];
  };
}

/**
 * J2 perturbation potential U_J2 (m^2/s^2) such that a_J2 = -grad(U_J2).
 * Total conserved mechanical energy under point-mass + J2 is: v^2/2 - mu/r + j2Potential(...).
 */
export function j2Potential(r: Vec3, mu: number, radiusEq: number, j2: number, pole: Vec3 = POLE_Z): number {
  const r2 = normSq3(r);
  const rMag = Math.sqrt(r2);
  const s = dot3(r, pole);
  const sinLatSq = (s * s) / r2;
  return (0.5 * mu * j2 * radiusEq * radiusEq) / (r2 * rMag) * (3 * sinLatSq - 1);
}

/**
 * Coordinate-independent J2 zonal harmonic perturbation acceleration:
 *   a_J2 = -(3/2) * J2 * mu * R_eq^2 / r^5 * [(1 - 5*(s/r)^2) * r + 2 * s * pole]
 * Works in any inertial frame given the central body's north-pole unit vector `pole`.
 */
export function j2Gravity(mu: number, radiusEq: number, j2: number, pole: Vec3 = POLE_Z): ForceModel {
  const coeff = -1.5 * j2 * mu * radiusEq * radiusEq;
  return (_t, r) => {
    const r2 = normSq3(r);
    const rMag = Math.sqrt(r2);
    const r5 = r2 * r2 * rMag;
    const s = dot3(r, pole);
    const c = coeff / r5;
    const f = 1 - (5 * s * s) / r2;
    return [
      c * (f * r[0] + 2 * s * pole[0]),
      c * (f * r[1] + 2 * s * pole[1]),
      c * (f * r[2] + 2 * s * pole[2]),
    ];
  };
}

/**
 * Battin numerically stable third-body gravitational perturbation.
 * Eliminates catastrophic cancellation when |r| << |r3| (e.g. Sun perturbing a LEO satellite).
 * `thirdBodyPositionAt(t)` returns the perturbing body's position relative to the central body (m).
 */
export function thirdBodyGravity(muThird: number, thirdBodyPositionAt: (t: number) => Vec3): ForceModel {
  return (t, r) => {
    const r3 = thirdBodyPositionAt(t);
    const d = sub3(r, r3);
    const dMag = norm3(d);
    const r3Sq = normSq3(r3);
    const q = dot3(r, sub3(r, scale3(r3, 2))) / r3Sq;
    const fq = (q * (3 + 3 * q + q * q)) / (1 + (1 + q) ** 1.5);
    const c = -muThird / (dMag * dMag * dMag);
    return scale3(add3(r, scale3(r3, fq)), c);
  };
}

/**
 * Exact geodetic ellipsoidal altitude (m) above a reference oblate spheroid with arbitrary pole.
 * Accounts for polar flattening (~21.4 km on Earth), which strongly affects LEO atmospheric density.
 */
export function ellipsoidalAltitude(r: Vec3, radiusEq: number, flattening: number, pole: Vec3 = POLE_Z): number {
  const z = dot3(r, pole);
  const r2 = normSq3(r);
  if (flattening === 0) return Math.sqrt(r2) - radiusEq;
  const p = Math.sqrt(Math.max(0, r2 - z * z));
  const b = radiusEq * (1 - flattening);
  if (p < 1e-9) return Math.abs(z) - b;
  const e2 = flattening * (2 - flattening);
  let lat = Math.atan2(z, p * (1 - e2));
  for (let i = 0; i < 6; i++) {
    const s = Math.sin(lat);
    const n = radiusEq / Math.sqrt(1 - e2 * s * s);
    const next = Math.atan2(z + e2 * n * s, p);
    if (Math.abs(next - lat) < 1e-14) {
      lat = next;
      break;
    }
    lat = next;
  }
  const s = Math.sin(lat);
  const c = Math.cos(lat);
  const n = radiusEq / Math.sqrt(1 - e2 * s * s);
  return Math.abs(c) > 1e-6 ? p / c - n : Math.abs(z) / Math.abs(s) - n * (1 - e2);
}

/** Simple single-scale-height exponential atmosphere: rho = rho0 * exp(-(h - h0) / H). */
export function exponentialAtmosphere(
  refDensityKgM3: number,
  refAltitudeM: number,
  scaleHeightM: number,
  maxAltitudeM = 1_500_000,
): AtmosphereModel {
  return (altitudeM) => {
    if (altitudeM > maxAltitudeM) return 0;
    return refDensityKgM3 * Math.exp(-(altitudeM - refAltitudeM) / scaleHeightM);
  };
}

export interface AtmosphereLayer {
  /** Base altitude of layer, m. */
  readonly h0M: number;
  /** Density at h0M, kg/m^3. */
  readonly rho0: number;
  /** Scale height H in this band, m. */
  readonly scaleHeightM: number;
}

/**
 * Earth layered exponential atmosphere (Vallado Table 8-4, CIRA-72 / US Standard 1976, 0-1000 km).
 */
export const EARTH_STANDARD_LAYERS: readonly AtmosphereLayer[] = [
  { h0M: 0, rho0: 1.225, scaleHeightM: 7_249 },
  { h0M: 25_000, rho0: 3.899e-2, scaleHeightM: 6_349 },
  { h0M: 50_000, rho0: 1.057e-3, scaleHeightM: 8_382 },
  { h0M: 80_000, rho0: 1.905e-5, scaleHeightM: 5_794 },
  { h0M: 100_000, rho0: 5.297e-7, scaleHeightM: 5_877 },
  { h0M: 120_000, rho0: 2.438e-8, scaleHeightM: 9_473 },
  { h0M: 150_000, rho0: 2.07e-9, scaleHeightM: 22_523 },
  { h0M: 200_000, rho0: 2.789e-10, scaleHeightM: 37_105 },
  { h0M: 250_000, rho0: 7.248e-11, scaleHeightM: 45_546 },
  { h0M: 300_000, rho0: 2.418e-11, scaleHeightM: 53_628 },
  { h0M: 350_000, rho0: 9.518e-12, scaleHeightM: 53_298 },
  { h0M: 400_000, rho0: 3.725e-12, scaleHeightM: 58_515 },
  { h0M: 450_000, rho0: 1.585e-12, scaleHeightM: 60_828 },
  { h0M: 500_000, rho0: 6.967e-13, scaleHeightM: 63_822 },
  { h0M: 600_000, rho0: 1.454e-13, scaleHeightM: 71_835 },
  { h0M: 700_000, rho0: 3.614e-14, scaleHeightM: 88_667 },
  { h0M: 800_000, rho0: 1.17e-14, scaleHeightM: 124_640 },
  { h0M: 900_000, rho0: 5.245e-15, scaleHeightM: 181_050 },
  { h0M: 1_000_000, rho0: 3.019e-15, scaleHeightM: 268_000 },
];

/** Mars reference exponential layers (0-300 km). */
export const MARS_STANDARD_LAYERS: readonly AtmosphereLayer[] = [
  { h0M: 0, rho0: 0.02, scaleHeightM: 11_100 },
  { h0M: 50_000, rho0: 2.2e-4, scaleHeightM: 9_000 },
  { h0M: 100_000, rho0: 8.5e-7, scaleHeightM: 7_500 },
  { h0M: 150_000, rho0: 1.1e-9, scaleHeightM: 10_500 },
  { h0M: 200_000, rho0: 9.5e-12, scaleHeightM: 16_000 },
  { h0M: 300_000, rho0: 1.8e-14, scaleHeightM: 28_000 },
];

/** Piecewise exponential density interpolation over altitude layers. */
export function layeredExponentialAtmosphere(
  layers: readonly AtmosphereLayer[],
  maxAltitudeM = 1_500_000,
): AtmosphereModel {
  return (altitudeM) => {
    if (altitudeM > maxAltitudeM || layers.length === 0) return 0;
    let layer = layers[0];
    for (let i = 1; i < layers.length; i++) {
      if (altitudeM >= layers[i].h0M) layer = layers[i];
      else break;
    }
    return layer.rho0 * Math.exp(-(altitudeM - layer.h0M) / layer.scaleHeightM);
  };
}

// Harris-Priester reference table for medium solar activity (F10.7 ~ 150, Montenbruck & Gill Table 3.6):
// [altitude_km, rho_min (g/km^3 = 1e-12 kg/m^3), rho_max (g/km^3 = 1e-12 kg/m^3)]
const HP_TABLE: readonly (readonly [number, number, number])[] = [
  [100, 497_400, 497_400],
  [120, 24_900, 24_900],
  [140, 3_845, 3_845],
  [160, 1_128, 1_305],
  [180, 463.0, 622.9],
  [200, 224.9, 349.1],
  [250, 52.57, 102.5],
  [300, 16.01, 37.9],
  [350, 5.66, 16.14],
  [400, 2.228, 7.56],
  [450, 0.942, 3.742],
  [500, 0.421, 1.942],
  [600, 0.0989, 0.575],
  [700, 0.0307, 0.189],
  [800, 0.013, 0.0689],
  [900, 0.00688, 0.0286],
  [1000, 0.00419, 0.0138],
];

/**
 * Harris-Priester diurnal Earth atmosphere model (100-1000 km).
 * Captures day/night thermal bulge lagged ~30 deg east of the sub-solar point.
 */
export function harrisPriesterAtmosphere(
  sunDirectionAt: (t: number) => Vec3,
  options?: { exponent?: number; apexLagRad?: number; solarScale?: number; pole?: Vec3 },
): AtmosphereModel {
  const nExp = options?.exponent ?? 2; // 2 for low inclination, up to 6 for polar
  const lag = options?.apexLagRad ?? Math.PI / 6; // 30 deg east of Sun
  const solarScale = options?.solarScale ?? 1;
  const pole = options?.pole ?? POLE_Z;
  const cosLag = Math.cos(lag);
  const sinLag = Math.sin(lag);

  return (altitudeM, r, t) => {
    const hKm = altitudeM / 1000;
    if (hKm < 100 || hKm > 1000) return 0;

    let idx = 0;
    for (let i = 0; i < HP_TABLE.length - 1; i++) {
      if (hKm >= HP_TABLE[i][0] && hKm <= HP_TABLE[i + 1][0]) {
        idx = i;
        break;
      }
    }
    const [h0, min0, max0] = HP_TABLE[idx];
    const [h1, min1, max1] = HP_TABLE[idx + 1];
    const dh = h1 - h0;
    const hScaleMin = dh / Math.log(min0 / min1);
    const hScaleMax = dh / Math.log(max0 / max1);
    const rhoMin = min0 * Math.exp(-(hKm - h0) / hScaleMin) * 1e-12;
    const rhoMax = max0 * Math.exp(-(hKm - h0) / hScaleMax) * 1e-12;

    // Rotate Sun unit vector around pole by apex lag (Rodrigues formula)
    const sunRaw = sunDirectionAt(t);
    const sunNorm = norm3(sunRaw);
    const sHat: Vec3 = [sunRaw[0] / sunNorm, sunRaw[1] / sunNorm, sunRaw[2] / sunNorm];
    const pxs = cross3(pole, sHat);
    const pds = dot3(pole, sHat);
    const apex: Vec3 = [
      sHat[0] * cosLag + pxs[0] * sinLag + pole[0] * pds * (1 - cosLag),
      sHat[1] * cosLag + pxs[1] * sinLag + pole[1] * pds * (1 - cosLag),
      sHat[2] * cosLag + pxs[2] * sinLag + pole[2] * pds * (1 - cosLag),
    ];

    const rNorm = norm3(r);
    const cosPsi = Math.max(-1, Math.min(1, dot3(r, apex) / rNorm));
    const cosHalfPsi = Math.sqrt(Math.max(0, 0.5 * (1 + cosPsi)));
    return solarScale * (rhoMin + (rhoMax - rhoMin) * cosHalfPsi ** nExp);
  };
}

/**
 * Atmospheric drag acceleration using ellipsoidal altitude and co-rotating atmosphere wind:
 *   v_rel = v - omega_planet x r
 *   a_drag = -0.5 * rho(h) * (C_D * A / m) * |v_rel| * v_rel
 */
export function atmosphericDrag(
  atmosphere: AtmosphereModel,
  radiusEq: number,
  flattening: number,
  spinRateRadS: number,
  pole: Vec3 = POLE_Z,
): ForceModel {
  const omegaVec = scale3(pole, spinRateRadS);
  return (t, r, v, spacecraft) => {
    const h = ellipsoidalAltitude(r, radiusEq, flattening, pole);
    const rho = atmosphere(h, r, t);
    if (!(rho > 0)) return ZERO3;
    const vAtm = cross3(omegaVec, r);
    const vRel = sub3(v, vAtm);
    const speed = norm3(vRel);
    const ballistic = (spacecraft.dragCoefficient * spacecraft.dragAreaM2) / spacecraft.massKg;
    const c = -0.5 * rho * ballistic * speed;
    return [c * vRel[0], c * vRel[1], c * vRel[2]];
  };
}

/**
 * Conical shadow illumination factor nu in [0, 1] (Montenbruck & Gill eq. 3.85):
 *   1 = full sunlight, (0, 1) = penumbra, 0 = umbra.
 * Both `rSpacecraft` and `rSun` are relative to the occulting planet center (m).
 */
export function conicalShadowFactor(
  rSpacecraft: Vec3,
  rSun: Vec3,
  bodyRadiusM: number,
  sunRadiusM = SOLAR_RADIUS_M,
): number {
  const rDist = norm3(rSpacecraft);
  if (rDist <= bodyRadiusM) return 0;
  const sVec = sub3(rSun, rSpacecraft);
  const sDist = norm3(sVec);
  const a = Math.asin(Math.min(1, sunRadiusM / sDist));
  const b = Math.asin(Math.min(1, bodyRadiusM / rDist));
  const cosC = Math.max(-1, Math.min(1, dot3(scale3(rSpacecraft, -1), sVec) / (rDist * sDist)));
  const c = Math.acos(cosC);

  if (a + b <= c) return 1;
  if (c <= Math.abs(b - a)) return b >= a ? 0 : 1 - (b / a) ** 2;

  const x = (c * c + a * a - b * b) / (2 * c);
  const y = Math.sqrt(Math.max(0, a * a - x * x));
  const area =
    a * a * Math.acos(Math.max(-1, Math.min(1, x / a))) +
    b * b * Math.acos(Math.max(-1, Math.min(1, (c - x) / b))) -
    c * y;
  return Math.max(0, Math.min(1, 1 - area / (Math.PI * a * a)));
}

/**
 * Solar radiation pressure (cannonball model) with conical planetary eclipse shadow.
 * `sunPositionAt(t)` returns the Sun's position relative to the central body (m).
 */
export function solarRadiationPressure(
  sunPositionAt: (t: number) => Vec3,
  occultingBodyRadiusM: number,
  pressure1Au = SOLAR_PRESSURE_1AU,
): ForceModel {
  return (t, r, _v, spacecraft) => {
    const rSun = sunPositionAt(t);
    const nu = occultingBodyRadiusM > 0 ? conicalShadowFactor(r, rSun, occultingBodyRadiusM) : 1;
    if (nu <= 0) return ZERO3;
    const toSun = sub3(rSun, r);
    const distSun = norm3(toSun);
    const area = spacecraft.srpAreaM2 ?? spacecraft.dragAreaM2;
    const cr = spacecraft.reflectivity ?? 1.3;
    const mag = (nu * pressure1Au * (AU_M / distSun) ** 2 * cr * area) / spacecraft.massKg;
    // Pressure pushes away from the Sun (-toSun / distSun)
    const c = -mag / distSun;
    return [c * toSun[0], c * toSun[1], c * toSun[2]];
  };
}

/**
 * First-order Post-Newtonian (1PN) General Relativity Schwarzschild acceleration (IERS 2010 Eq. 10.12):
 *   a_1PN = (mu / (c^2 * r^3)) * [ (4*mu/r - v^2) * r + 4 * (r . v) * v ]
 * Reproduces Einstein's anomalous perihelion advance (42.9805 arcsec/century for Mercury).
 */
export function relativity1PN(mu: number): ForceModel {
  const invC2 = 1 / (SPEED_OF_LIGHT_M_S * SPEED_OF_LIGHT_M_S);
  return (_t, r, v) => {
    const r2 = normSq3(r);
    const rMag = Math.sqrt(r2);
    const v2 = normSq3(v);
    const rv = dot3(r, v);
    const coeff = (mu * invC2) / (r2 * rMag);
    const termR = (4 * mu) / rMag - v2;
    const termV = 4 * rv;
    return [
      coeff * (termR * r[0] + termV * v[0]),
      coeff * (termR * r[1] + termV * v[1]),
      coeff * (termR * r[2] + termV * v[2]),
    ];
  };
}

/**
 * Analytical Einstein 1PN secular perihelion advance per orbit, radians:
 *   Delta_varpi = 6 * pi * mu / (c^2 * a * (1 - e^2))
 */
export function einsteinPerihelionRateRadPerOrbit(
  mu: number,
  semiMajorAxisM: number,
  eccentricity: number,
): number {
  if (!(mu > 0) || !(semiMajorAxisM > 0) || eccentricity < 0 || eccentricity >= 1) {
    throw new RangeError('Einstein perihelion rate requires mu > 0, a > 0, and 0 <= e < 1.');
  }
  const c2 = SPEED_OF_LIGHT_M_S * SPEED_OF_LIGHT_M_S;
  return (6 * Math.PI * mu) / (c2 * semiMajorAxisM * (1 - eccentricity * eccentricity));
}
