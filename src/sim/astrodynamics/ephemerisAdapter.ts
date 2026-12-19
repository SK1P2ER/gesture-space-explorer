// Bridge between JPL approximate Keplerian elements (src/data/ephemeris.ts, src/data/bodies.ts)
// and the float64 SI astrodynamics core, plus self-contained numerical verification experiments.
// Pure float64 math — zero Three.js or DOM imports so it runs cleanly inside Web Workers and Node.

import { BODIES, type Body, type OrbitElements } from '../../data/bodies';
import { daysSinceJ2000, spinFrame } from '../../data/ephemeris';
import { AU_M, BODY_GRAVITY, DAY_S, EARTH_SSO_RAAN_RATE_RAD_S, norm3, sub3, type Vec3 } from './constants';
import { coeToRv, orbitalInvariants, secularJ2Rates, solveKeplerElliptic, sunSynchronousInclination } from './elements';
import {
  EARTH_STANDARD_LAYERS,
  einsteinPerihelionRateRadPerOrbit,
  harrisPriesterAtmosphere,
  layeredExponentialAtmosphere,
  type SpacecraftProps,
} from './forces';
import { COMPILED_EGM2008_EARTH_4X4, jacobiIntegral } from './gravityHarmonics';
import { type LambertSolution, solveLambert, transferDeltaV } from './lambert';
import { type PropagationResult, propagateOrbit } from './propagator';

const DEG_TO_RAD = Math.PI / 180;
const JULIAN_CENTURY_S = 36_525 * DAY_S;
const DAY_MS = 86_400_000;
const RAD_TO_DEG = 180 / Math.PI;
const ARCSEC_PER_RAD = RAD_TO_DEG * 3600;
const EARTH_DEFAULT_SPACECRAFT: SpacecraftProps = {
  massKg: 450,
  dragAreaM2: 6,
  dragCoefficient: 2.2,
  srpAreaM2: 8,
  reflectivity: 1.3,
};

export interface PlanetStateSI {
  readonly epochMs: number;
  /** Heliocentric J2000 ecliptic position, m. */
  readonly r: Vec3;
  /** Exact analytical time derivative of the approximate Keplerian position in J2000 ecliptic frame, m/s. */
  readonly v: Vec3;
  /** Body north-pole unit vector in J2000 ecliptic frame. */
  readonly pole: Vec3;
}

export interface InterplanetaryTransferOptions {
  /** Prograde (counter-clockwise about +Z ecliptic north) when true (default: true). */
  readonly prograde?: boolean;
  /** Number of uniform DOPRI5 dense-output samples along the transfer arc (default: 180). */
  readonly samples?: number;
}

export interface InterplanetaryDeltaV {
  /** Departure hyperbolic excess speed v_inf, m/s. */
  readonly departureVInfMs: number;
  /** Arrival hyperbolic excess speed v_inf, m/s. */
  readonly arrivalVInfMs: number;
  /** Total impulsive delta-v (departure + arrival), m/s. */
  readonly totalDeltaVMs: number;
  /** Characteristic launch energy C3 = v_inf_dep^2, km^2/s^2. */
  readonly c3Km2S2: number;
}

export interface InterplanetaryTransferPlan {
  readonly fromBodyId: string;
  readonly toBodyId: string;
  readonly departureMs: number;
  readonly arrivalMs: number;
  readonly tofDays: number;
  readonly branch: 'short' | 'long';
  readonly orbitType: 'elliptic' | 'parabolic' | 'hyperbolic';
  readonly departureState: PlanetStateSI;
  readonly arrivalState: PlanetStateSI;
  readonly lambert: LambertSolution;
  readonly deltaV: InterplanetaryDeltaV;
  readonly propagation: PropagationResult;
  /** |r_propagated(arrival) - r_target(arrival)|, m. */
  readonly arrivalPositionErrorM: number;
  /** |v_propagated(arrival) - v2_lambert|, m/s. */
  readonly arrivalVelocityErrorMs: number;
}

export type ExperimentId =
  | 'earth-mars-lambert'
  | 'sso-j2'
  | 'leo-drag'
  | 'rk4-vs-symplectic'
  | 'egm2008-4x4'
  | 'mercury-1pn';
export type AtmospherePreset = 'layered' | 'harris-priester';

export interface ExperimentRequest {
  readonly id: ExperimentId;
  /** Reference epoch in Unix ms (used by earth-mars-lambert for planet positions). */
  readonly epochMs: number;
  /** Earth-to-Mars time of flight, days (clamped to 90..450, default 200). */
  readonly tofDays?: number;
  /** Atmosphere model for leo-drag (default 'layered'). */
  readonly atmosphere?: AtmospherePreset;
}

export interface ExperimentMetric {
  readonly label: string;
  readonly value: string;
  readonly detail?: string;
}

export interface ExperimentAnomaly {
  readonly severity: 'info' | 'warn' | 'alert';
  readonly code: string;
  readonly message: string;
}

export interface DriftSeries {
  readonly label: string;
  readonly color: string;
  /** [normalizedProgress (0..1), absRelativeEnergyDrift] pairs for plotting. */
  readonly points: readonly [number, number][];
}

export interface TrajectoryTrack {
  readonly id: string;
  readonly label: string;
  readonly colorHex: number;
  readonly cssColor: string;
  /** Sampled positions in SI meters in the report's frame. */
  readonly positionsM: readonly Vec3[];
}

export interface ExperimentMarker {
  readonly label: string;
  readonly colorHex: number;
  readonly positionM: Vec3;
}

export interface ExperimentReport {
  readonly id: ExperimentId;
  readonly title: string;
  readonly subtitle: string;
  readonly frame: 'heliocentric' | 'planet';
  readonly hostBodyId: string;
  readonly hostRadiusM: number;
  readonly integratorLabel: string;
  readonly computeMs: number;
  readonly steps: number;
  readonly evaluations: number;
  readonly maxRelativeEnergyDrift: number;
  readonly metrics: readonly ExperimentMetric[];
  readonly anomalies: readonly ExperimentAnomaly[];
  readonly tracks: readonly TrajectoryTrack[];
  readonly markers?: readonly ExperimentMarker[];
  readonly driftSeries: readonly DriftSeries[];
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/** Look up a heliocentric planet/dwarf body by id from the catalog. */
export function findOrbitingBody(bodyId: string): Body & { orbit: OrbitElements } {
  const body = BODIES.find((b) => b.id === bodyId);
  if (!body?.orbit) {
    throw new RangeError(`Body "${bodyId}" does not have JPL heliocentric Keplerian elements`);
  }
  return body as Body & { orbit: OrbitElements };
}

/**
 * Compute heliocentric J2000 ecliptic position (m) and exact analytical velocity (m/s)
 * directly from a body's JPL Keplerian elements at `ms` (Unix milliseconds).
 *
 * Uses Halley 3rd-order Kepler solving plus exact chain-rule differentiation of both
 * the perifocal coordinates (including secular a, e rates) and the 3-1-3 orientation matrix.
 */
export function planetStateSI(body: Pick<Body, 'orbit' | 'pole' | 'spin'>, ms: number): PlanetStateSI {
  if (!body.orbit) {
    throw new RangeError('planetStateSI requires a body with Keplerian orbit elements');
  }
  const { orbit } = body;
  const T = daysSinceJ2000(ms) / 36_525;
  const dTdt = 1 / JULIAN_CENTURY_S;

  const a = orbit.a[0] + orbit.a[1] * T;
  const da = orbit.a[1] * dTdt;
  const e = orbit.e[0] + orbit.e[1] * T;
  const de = orbit.e[1] * dTdt;

  const inc = (orbit.i[0] + orbit.i[1] * T) * DEG_TO_RAD;
  const dInc = orbit.i[1] * DEG_TO_RAD * dTdt;
  const Ldeg = orbit.L[0] + orbit.L[1] * T;
  const dL = orbit.L[1] * DEG_TO_RAD * dTdt;
  const periDeg = orbit.peri[0] + orbit.peri[1] * T;
  const dPeri = orbit.peri[1] * DEG_TO_RAD * dTdt;
  const nodeDeg = orbit.node[0] + orbit.node[1] * T;
  const dNode = orbit.node[1] * DEG_TO_RAD * dTdt;

  const argPeri = (periDeg - nodeDeg) * DEG_TO_RAD;
  const dArgPeri = dPeri - dNode;
  const asc = nodeDeg * DEG_TO_RAD;
  const dAsc = dNode;

  const Mdeg = ((((Ldeg - periDeg + 180) % 360) + 360) % 360) - 180;
  const M = Mdeg * DEG_TO_RAD;
  const dM = dL - dPeri;

  const E = solveKeplerElliptic(M, e);
  const cosE = Math.cos(E);
  const sinE = Math.sin(E);
  const oneMinusECosE = 1 - e * cosE;
  const dE = (dM + de * sinE) / oneMinusECosE;

  const beta = Math.sqrt(1 - e * e);
  const xp = a * (cosE - e);
  const yp = a * beta * sinE;
  const dxp = da * (cosE - e) + a * (-sinE * dE - de);
  const dyp = da * beta * sinE + a * (((-e * de) / beta) * sinE + beta * cosE * dE);

  const cw = Math.cos(argPeri);
  const sw = Math.sin(argPeri);
  const co = Math.cos(asc);
  const so = Math.sin(asc);
  const ci = Math.cos(inc);
  const si = Math.sin(inc);

  // Perifocal unit basis vectors P, Q and orbit normal W = P x Q in J2000 ecliptic frame.
  const Px = cw * co - sw * so * ci;
  const Py = cw * so + sw * co * ci;
  const Pz = sw * si;

  const Qx = -sw * co - cw * so * ci;
  const Qy = -sw * so + cw * co * ci;
  const Qz = cw * si;

  const Wx = so * si;
  const Wy = -co * si;
  const Wz = ci;

  // Exact analytical derivatives of P and Q under 3-1-3 Euler angle rates (dArgPeri, dAsc, dInc).
  const dPx = dArgPeri * Qx - dAsc * Py + dInc * sw * Wx;
  const dPy = dArgPeri * Qy + dAsc * Px + dInc * sw * Wy;
  const dPz = dArgPeri * Qz + dInc * sw * Wz;

  const dQx = -dArgPeri * Px - dAsc * Qy + dInc * cw * Wx;
  const dQy = -dArgPeri * Py + dAsc * Qx + dInc * cw * Wy;
  const dQz = -dArgPeri * Pz + dInc * cw * Wz;

  const r: Vec3 = [
    (Px * xp + Qx * yp) * AU_M,
    (Py * xp + Qy * yp) * AU_M,
    (Pz * xp + Qz * yp) * AU_M,
  ];
  const v: Vec3 = [
    (Px * dxp + dPx * xp + Qx * dyp + dQx * yp) * AU_M,
    (Py * dxp + dPy * xp + Qy * dyp + dQy * yp) * AU_M,
    (Pz * dxp + dPz * xp + Qz * dyp + dQz * yp) * AU_M,
  ];

  return {
    epochMs: ms,
    r,
    v,
    pole: spinFrame(body, ms).pole,
  };
}

/**
 * Plan and numerically verify a heliocentric Lambert transfer between two catalog planets
 * at positions from JPL approximate Keplerian elements, propagating the resulting trajectory with DOPRI5.
 */
export function planInterplanetaryTransfer(
  fromBodyId: string,
  toBodyId: string,
  departureMs: number,
  tofDays: number,
  options: InterplanetaryTransferOptions = {},
): InterplanetaryTransferPlan {
  if (!Number.isFinite(tofDays) || tofDays <= 0) {
    throw new RangeError('tofDays must be positive');
  }
  const fromBody = findOrbitingBody(fromBodyId);
  const toBody = findOrbitingBody(toBodyId);
  const arrivalMs = departureMs + tofDays * DAY_MS;
  const tofS = tofDays * DAY_S;

  const departureState = planetStateSI(fromBody, departureMs);
  const arrivalState = planetStateSI(toBody, arrivalMs);
  const muSun = BODY_GRAVITY.sun.mu;

  const lambert = solveLambert(departureState.r, arrivalState.r, tofS, muSun, {
    prograde: options.prograde ?? true,
  });
  const branch: 'short' | 'long' = lambert.transferAngleRad <= Math.PI ? 'short' : 'long';
  const orbitType: 'elliptic' | 'parabolic' | 'hyperbolic' =
    lambert.z > 1e-6 ? 'elliptic' : lambert.z < -1e-6 ? 'hyperbolic' : 'parabolic';

  const rawDv = transferDeltaV(lambert, departureState.v, arrivalState.v);
  const deltaV: InterplanetaryDeltaV = {
    departureVInfMs: rawDv.departureVInf,
    arrivalVInfMs: rawDv.arrivalVInf,
    totalDeltaVMs: rawDv.totalDeltaV,
    c3Km2S2: (rawDv.departureVInf / 1000) ** 2,
  };

  const samples = Math.max(10, Math.round(options.samples ?? 180));
  const propagation = propagateOrbit(
    { t: 0, r: departureState.r, v: lambert.v1 },
    tofS,
    {
      forces: { centralBody: BODY_GRAVITY.sun },
      spacecraft: { massKg: 1000, dragAreaM2: 0, dragCoefficient: 0 },
      integrator: 'dopri5',
      dopri5: { rtol: 1e-12, atol: 1e-12, denseSampleIntervalS: tofS / samples },
    },
  );

  const arrivalPositionErrorM = norm3(sub3(propagation.finalState.r, arrivalState.r));
  const arrivalVelocityErrorMs = norm3(sub3(propagation.finalState.v, lambert.v2));

  return {
    fromBodyId,
    toBodyId,
    departureMs,
    arrivalMs,
    tofDays,
    branch,
    orbitType,
    departureState,
    arrivalState,
    lambert,
    deltaV,
    propagation,
    arrivalPositionErrorM,
    arrivalVelocityErrorMs,
  };
}

function downsampleDrift(
  telemetry: PropagationResult['telemetry'],
  maxPoints = 96,
): readonly [number, number][] {
  const n = telemetry.length;
  if (n === 0) return [];
  if (n === 1) return [[0, Math.abs(telemetry[0].relativeEnergyDrift)]];
  const stride = Math.max(1, Math.floor((n - 1) / (maxPoints - 1)));
  const out: [number, number][] = [];
  for (let i = 0; i < n; i += stride) {
    out.push([i / (n - 1), Math.abs(telemetry[i].relativeEnergyDrift)]);
  }
  if (out[out.length - 1][0] < 1) {
    out.push([1, Math.abs(telemetry[n - 1].relativeEnergyDrift)]);
  }
  return out;
}

function unwrapAngleDelta(startRad: number, endRad: number): number {
  let delta = endRad - startRad;
  while (delta > Math.PI) delta -= 2 * Math.PI;
  while (delta < -Math.PI) delta += 2 * Math.PI;
  return delta;
}

function formatSci(value: number): string {
  if (value === 0) return '0';
  return value.toExponential(2);
}

function runEarthMarsLambert(epochMs: number, rawTofDays?: number): ExperimentReport {
  const t0 = nowMs();
  const tofDays = Math.min(450, Math.max(90, Math.round(rawTofDays ?? 200)));
  const plan = planInterplanetaryTransfer('earth', 'mars', epochMs, tofDays, { samples: 180 });
  const computeMs = nowMs() - t0;

  const anomalies: ExperimentAnomaly[] = [];
  if (plan.deltaV.totalDeltaVMs > 12_000) {
    anomalies.push({
      severity: 'warn',
      code: 'OUT_OF_WINDOW',
      message: `Outside optimal Earth–Mars launch window (Δv = ${(plan.deltaV.totalDeltaVMs / 1000).toFixed(2)} km/s); adjust date or TOF.`,
    });
  }
  if (plan.orbitType === 'hyperbolic') {
    anomalies.push({
      severity: 'info',
      code: 'HYPERBOLIC_TRANSFER',
      message: 'Fast hyperbolic heliocentric arc (a < 0) selected for this flight time.',
    });
  }
  if (plan.arrivalPositionErrorM < 10 && plan.propagation.maxRelativeEnergyDrift < 1e-11) {
    anomalies.push({
      severity: 'info',
      code: 'CONSERVATION_OK',
      message: `Sun-only two-body model: Lambert vs DOPRI5 arrival difference ${plan.arrivalPositionErrorM.toFixed(3)} m (|ΔE/E₀| = ${formatSci(plan.propagation.maxRelativeEnergyDrift)}).`,
    });
  }

  return {
    id: 'earth-mars-lambert',
    title: 'Earth → Mars Lambert Transfer',
    subtitle: 'Universal-variable Lambert BVP + Dormand–Prince RK5(4) dense propagation using JPL approximate Keplerian elements',
    frame: 'heliocentric',
    hostBodyId: 'sun',
    hostRadiusM: BODY_GRAVITY.sun.radiusEq,
    integratorLabel: 'DOPRI5 (rtol=1e-12)',
    computeMs,
    steps: plan.propagation.steps,
    evaluations: plan.propagation.evaluations,
    maxRelativeEnergyDrift: plan.propagation.maxRelativeEnergyDrift,
    metrics: [
      {
        label: 'Departure Δv₁ / C₃',
        value: `${(plan.deltaV.departureVInfMs / 1000).toFixed(2)} km/s`,
        detail: `C₃ = ${plan.deltaV.c3Km2S2.toFixed(1)} km²/s²`,
      },
      {
        label: 'Arrival Δv₂ / Total',
        value: `${(plan.deltaV.arrivalVInfMs / 1000).toFixed(2)} / ${(plan.deltaV.totalDeltaVMs / 1000).toFixed(2)} km/s`,
        detail: `${plan.branch === 'short' ? 'Type I (short)' : 'Type II (long)'} · ${plan.orbitType}`,
      },
      {
        label: 'DOPRI5 Arrival Residual',
        value: `${plan.arrivalPositionErrorM.toFixed(3)} m`,
        detail: `Δv err ${formatSci(plan.arrivalVelocityErrorMs)} m/s`,
      },
      {
        label: 'Max Energy Drift |ΔE/E₀|',
        value: formatSci(plan.propagation.maxRelativeEnergyDrift),
        detail: `${tofDays} d TOF · Δν ${(plan.lambert.transferAngleRad * RAD_TO_DEG).toFixed(1)}°`,
      },
    ],
    anomalies,
    tracks: [
      {
        id: 'lambert-transfer',
        label: 'DOPRI5 Transfer Arc',
        colorHex: 0xffa64d,
        cssColor: '#ffa64d',
        positionsM: plan.propagation.telemetry.map((sample) => sample.state.r),
      },
    ],
    markers: [
      { label: 'Earth (Dep)', colorHex: 0x56d4ff, positionM: plan.departureState.r },
      { label: 'Mars (Arr)', colorHex: 0xff6b4a, positionM: plan.arrivalState.r },
    ],
    driftSeries: [
      {
        label: 'DOPRI5',
        color: '#ffa64d',
        points: downsampleDrift(plan.propagation.telemetry),
      },
    ],
  };
}

function runSsoJ2(): ExperimentReport {
  const t0 = nowMs();
  const earth = BODY_GRAVITY.earth;
  const a = earth.radiusEq + 500_000;
  const inc = sunSynchronousInclination(earth.mu, earth.radiusEq, earth.j2, a, 0);
  const init = coeToRv(
    {
      semiMajorAxisM: a,
      eccentricity: 0,
      inclinationRad: inc,
      raanRad: 0,
      argPeriapsisRad: 0,
      trueAnomalyRad: 0,
    },
    earth.mu,
  );
  const periodS = 2 * Math.PI * Math.sqrt((a * a * a) / earth.mu);
  const orbits = 45;
  const durationS = orbits * periodS;
  const stepS = periodS / 96;

  const ref = propagateOrbit(
    { t: 0, r: init.r, v: init.v },
    periodS,
    {
      forces: { centralBody: earth, includeJ2: false },
      spacecraft: EARTH_DEFAULT_SPACECRAFT,
      integrator: 'yoshida4',
      stepS,
      sampleEvery: 2,
    },
  );
  const perturbed = propagateOrbit(
    { t: 0, r: init.r, v: init.v },
    durationS,
    {
      forces: { centralBody: earth, includeJ2: true },
      spacecraft: EARTH_DEFAULT_SPACECRAFT,
      integrator: 'yoshida4',
      stepS,
      sampleEvery: 3,
    },
  );
  const computeMs = nowMs() - t0;

  const first = perturbed.telemetry[0];
  const last = perturbed.telemetry[perturbed.telemetry.length - 1];
  const dRaanRad = unwrapAngleDelta(first.elements.raanRad, last.elements.raanRad);
  const measuredDegDay = (dRaanRad / durationS) * DAY_S * RAD_TO_DEG;
  const predictedDegDay =
    secularJ2Rates(earth.mu, earth.radiusEq, earth.j2, a, 0, inc).raanRateRadS * DAY_S * RAD_TO_DEG;
  const targetDegDay = EARTH_SSO_RAAN_RATE_RAD_S * DAY_S * RAD_TO_DEG;
  // Follow the J₂ propagation regression test's tolerance for this demo.
  const toleranceDegDay = 0.02;
  const rateErrorDegDay = Math.abs(measuredDegDay - targetDegDay);
  const withinTolerance = rateErrorDegDay < toleranceDegDay;
  const hzDrift =
    Math.abs(last.axialAngularMomentum - first.axialAngularMomentum) / Math.abs(first.axialAngularMomentum);

  const anomalies: ExperimentAnomaly[] = [
    {
      severity: withinTolerance ? 'info' : 'warn',
      code: 'J2_NODAL_PRECESSION',
      message: `Measured ${measuredDegDay.toFixed(4)} °/day vs solar target ${targetDegDay.toFixed(4)} °/day. Absolute difference ${rateErrorDegDay.toFixed(4)} °/day, ${withinTolerance ? 'within' : 'outside'} the ${toleranceDegDay} °/day demo tolerance.`,
    },
  ];
  if (perturbed.maxRelativeEnergyDrift < 1e-7 && hzDrift < 1e-11) {
    anomalies.push({
      severity: 'info',
      code: 'SYMPLECTIC_INVARIANTS',
      message: `Yoshida-4 preserved E(J₂) within ${formatSci(perturbed.maxRelativeEnergyDrift)} and polar h_z within ${formatSci(hzDrift)}.`,
    });
  }

  return {
    id: 'sso-j2',
    title: '500 km Sun-Synchronous J₂ Precession',
    subtitle: `${orbits}-orbit Yoshida-4 propagation with WGS84 J₂ potential vs ideal Keplerian reference`,
    frame: 'planet',
    hostBodyId: 'earth',
    hostRadiusM: earth.radiusEq,
    integratorLabel: 'Yoshida-4 Symplectic',
    computeMs,
    steps: perturbed.steps,
    evaluations: perturbed.evaluations,
    maxRelativeEnergyDrift: perturbed.maxRelativeEnergyDrift,
    metrics: [
      {
        label: 'Measured Ω̇ vs Analytical',
        value: `${measuredDegDay.toFixed(4)} °/day`,
        detail: `Analytic ${predictedDegDay.toFixed(4)} · Sun ${targetDegDay.toFixed(4)} °/day`,
      },
      {
        label: 'Inclination (SSO)',
        value: `${(inc * RAD_TO_DEG).toFixed(2)}°`,
        detail: `ΔΩ = ${(dRaanRad * RAD_TO_DEG).toFixed(2)}° over ${(durationS / DAY_S).toFixed(2)} d`,
      },
      {
        label: 'Max Energy Drift |ΔE_J2/E₀|',
        value: formatSci(perturbed.maxRelativeEnergyDrift),
        detail: 'Symplectic bounded error',
      },
      {
        label: 'Polar h_z Conservation',
        value: formatSci(hzDrift),
        detail: 'Exact axial symmetry invariant',
      },
    ],
    anomalies,
    tracks: [
      {
        id: 'two-body-ref',
        label: 'Ideal 2-Body Reference',
        colorHex: 0x56d4ff,
        cssColor: '#56d4ff',
        positionsM: ref.telemetry.map((sample) => sample.state.r),
      },
      {
        id: 'j2-perturbed',
        label: 'J₂ Precessing Ribbon',
        colorHex: 0xffa64d,
        cssColor: '#ffa64d',
        positionsM: perturbed.telemetry.map((sample) => sample.state.r),
      },
    ],
    driftSeries: [
      {
        label: 'Yoshida-4 (J₂)',
        color: '#ffa64d',
        points: downsampleDrift(perturbed.telemetry),
      },
    ],
  };
}

function runLeoDrag(atmospherePreset: AtmospherePreset = 'layered'): ExperimentReport {
  const t0 = nowMs();
  const earth = BODY_GRAVITY.earth;
  const a0 = earth.radiusEq + 300_000;
  const inc = 51.6 * DEG_TO_RAD;
  const init = coeToRv(
    {
      semiMajorAxisM: a0,
      eccentricity: 0,
      inclinationRad: inc,
      raanRad: 0,
      argPeriapsisRad: 0,
      trueAnomalyRad: 0,
    },
    earth.mu,
  );
  const periodS = 2 * Math.PI * Math.sqrt((a0 * a0 * a0) / earth.mu);
  const durationS = 6 * 3600;
  const orbits = durationS / periodS;

  const atmosphere =
    atmospherePreset === 'harris-priester'
      ? harrisPriesterAtmosphere(() => [1, 0, 0])
      : layeredExponentialAtmosphere(EARTH_STANDARD_LAYERS);

  const ref = propagateOrbit(
    { t: 0, r: init.r, v: init.v },
    periodS,
    {
      forces: { centralBody: earth, includeJ2: false },
      spacecraft: EARTH_DEFAULT_SPACECRAFT,
      integrator: 'yoshida4',
      stepS: periodS / 72,
      sampleEvery: 1,
    },
  );
  const decayed = propagateOrbit(
    { t: 0, r: init.r, v: init.v },
    durationS,
    {
      forces: { centralBody: earth, includeJ2: true, atmosphere },
      spacecraft: EARTH_DEFAULT_SPACECRAFT,
      integrator: 'dopri5',
      dopri5: { rtol: 1e-10, atol: 1e-10, denseSampleIntervalS: durationS / 360 },
    },
  );
  const computeMs = nowMs() - t0;

  const first = decayed.telemetry[0];
  const last = decayed.telemetry[decayed.telemetry.length - 1];
  const deltaAM = last.elements.semiMajorAxisM - first.elements.semiMajorAxisM;
  const decayPerOrbitM = Math.abs(deltaAM) / orbits;
  const deltaEJkg = last.specificEnergy - first.specificEnergy;
  let peakDrag = 0;
  let monotonicEnergy = true;
  for (let i = 0; i < decayed.telemetry.length; i++) {
    const sample = decayed.telemetry[i];
    if (sample.dragAccelMag > peakDrag) peakDrag = sample.dragAccelMag;
    if (i > 0 && sample.specificEnergy > decayed.telemetry[i - 1].specificEnergy + 1e-6) {
      monotonicEnergy = false;
    }
  }

  const anomalies: ExperimentAnomaly[] = [];
  if (decayPerOrbitM > 50) {
    anomalies.push({
      severity: 'alert',
      code: 'ORBIT_DECAY_THRESHOLD',
      message: `Semi-major axis decaying at ${decayPerOrbitM.toFixed(1)} m/orbit (> 50 m/orbit threshold); reboost required to sustain 300 km LEO.`,
    });
  }
  anomalies.push({
    severity: 'info',
    code: 'DISSIPATIVE_DRAG_CHECK',
    message: monotonicEnergy
      ? `Mechanical energy decreased monotonically by ${Math.abs(deltaEJkg).toFixed(1)} J/kg across ${orbits.toFixed(1)} orbits.`
      : 'Non-monotonic energy oscillation detected.',
  });

  return {
    id: 'leo-drag',
    title: '300 km LEO J₂ + Atmospheric Drag',
    subtitle: `6-hour DOPRI5 propagation (i = 51.6°, ${atmospherePreset === 'harris-priester' ? 'Harris–Priester diurnal bulge' : 'US Standard layered'})`,
    frame: 'planet',
    hostBodyId: 'earth',
    hostRadiusM: earth.radiusEq,
    integratorLabel: 'DOPRI5 (rtol=1e-10)',
    computeMs,
    steps: decayed.steps,
    evaluations: decayed.evaluations,
    maxRelativeEnergyDrift: decayed.maxRelativeEnergyDrift,
    metrics: [
      {
        label: 'Semi-Major Axis Δa',
        value: `${deltaAM.toFixed(1)} m`,
        detail: `${decayPerOrbitM.toFixed(1)} m/orbit over ${orbits.toFixed(1)} orbits`,
      },
      {
        label: 'Energy Dissipated ΔE',
        value: `${deltaEJkg.toFixed(1)} J/kg`,
        detail: monotonicEnergy ? 'Strictly monotonic dissipation' : 'Oscillating',
      },
      {
        label: 'Peak Drag Accel',
        value: `${(peakDrag * 1e6).toFixed(2)} μm/s²`,
        detail: `Cd·A/m = ${((EARTH_DEFAULT_SPACECRAFT.dragCoefficient * EARTH_DEFAULT_SPACECRAFT.dragAreaM2) / EARTH_DEFAULT_SPACECRAFT.massKg).toFixed(4)} m²/kg`,
      },
      {
        label: 'Altitude (Start → End)',
        value: `${(first.altitudeM / 1000).toFixed(2)} → ${(last.altitudeM / 1000).toFixed(2)} km`,
        detail: atmospherePreset === 'harris-priester' ? 'Harris–Priester F10.7=150' : 'US Std 76 Layered',
      },
    ],
    anomalies,
    tracks: [
      {
        id: 'nominal-leo',
        label: 'Undamped Reference',
        colorHex: 0x56d4ff,
        cssColor: '#56d4ff',
        positionsM: ref.telemetry.map((sample) => sample.state.r),
      },
      {
        id: 'drag-leo',
        label: 'J₂ + Drag Trajectory',
        colorHex: 0xffa64d,
        cssColor: '#ffa64d',
        positionsM: decayed.telemetry.map((sample) => sample.state.r),
      },
    ],
    driftSeries: [
      {
        label: 'Dissipative |ΔE/E₀|',
        color: '#ff6b4a',
        points: downsampleDrift(decayed.telemetry),
      },
    ],
  };
}

function runRk4VsSymplectic(): ExperimentReport {
  const t0 = nowMs();
  const earth = BODY_GRAVITY.earth;
  const a = 10_000_000;
  const e = 0.25;
  const inc = 28.5 * DEG_TO_RAD;
  const init = coeToRv(
    {
      semiMajorAxisM: a,
      eccentricity: e,
      inclinationRad: inc,
      raanRad: 0,
      argPeriapsisRad: 0,
      trueAnomalyRad: 0,
    },
    earth.mu,
  );
  const periodS = 2 * Math.PI * Math.sqrt((a * a * a) / earth.mu);
  const orbits = 50;
  const durationS = orbits * periodS;
  const stepsPerOrbit = 80;
  const sampleEvery = 4;
  const samplesPerOrbit = stepsPerOrbit / sampleEvery;
  const stepS = periodS / stepsPerOrbit;

  const rk4 = propagateOrbit(
    { t: 0, r: init.r, v: init.v },
    durationS,
    {
      forces: { centralBody: earth },
      spacecraft: EARTH_DEFAULT_SPACECRAFT,
      integrator: 'rk4',
      stepS,
      sampleEvery,
    },
  );
  const yoshida = propagateOrbit(
    { t: 0, r: init.r, v: init.v },
    durationS,
    {
      forces: { centralBody: earth },
      spacecraft: EARTH_DEFAULT_SPACECRAFT,
      integrator: 'yoshida4',
      stepS,
      sampleEvery,
    },
  );
  const yoshida6 = propagateOrbit(
    { t: 0, r: init.r, v: init.v },
    durationS,
    {
      forces: { centralBody: earth },
      spacecraft: EARTH_DEFAULT_SPACECRAFT,
      integrator: 'yoshida6',
      stepS,
      sampleEvery,
    },
  );
  const computeMs = nowMs() - t0;

  // Sample per-orbit returns (t = k * T) to isolate secular drift from bounded periodic shadow-Hamiltonian oscillation.
  const rk4ReturnSeries: [number, number][] = [];
  const yoshidaReturnSeries: [number, number][] = [];
  const yoshida6ReturnSeries: [number, number][] = [];
  for (let orbit = 0; orbit <= orbits; orbit++) {
    const idx = Math.min(orbit * samplesPerOrbit, rk4.telemetry.length - 1);
    const tNorm = orbit / orbits;
    rk4ReturnSeries.push([tNorm, Math.abs(rk4.telemetry[idx].relativeEnergyDrift)]);
    yoshidaReturnSeries.push([tNorm, Math.abs(yoshida.telemetry[idx].relativeEnergyDrift)]);
    yoshida6ReturnSeries.push([tNorm, Math.abs(yoshida6.telemetry[idx].relativeEnergyDrift)]);
  }
  const rk4SecularDrift = Math.abs(rk4.telemetry[rk4.telemetry.length - 1].relativeEnergyDrift);
  const yoshidaSecularDrift = Math.abs(yoshida.telemetry[yoshida.telemetry.length - 1].relativeEnergyDrift);
  const yoshida6SecularDrift = Math.abs(yoshida6.telemetry[yoshida6.telemetry.length - 1].relativeEnergyDrift);
  const ratio4 = rk4SecularDrift / Math.max(yoshidaSecularDrift, 1e-16);
  const finalPosDiffKm = norm3(sub3(rk4.finalState.r, yoshida6.finalState.r)) / 1000;

  const anomalies: ExperimentAnomaly[] = [];
  if (rk4SecularDrift > 1e-6) {
    anomalies.push({
      severity: 'warn',
      code: 'RK4_SECULAR_DRIFT',
      message: `Non-symplectic RK4 accumulated ${formatSci(rk4SecularDrift)} secular energy drift (${finalPosDiffKm.toFixed(1)} km phase error) over ${orbits} orbits.`,
    });
  }
  anomalies.push({
    severity: 'info',
    code: 'SYMPLECTIC_ADVANTAGE',
    message: `Yoshida-4 held 50-orbit return drift to ${formatSci(yoshidaSecularDrift)} (${Math.round(ratio4).toLocaleString('en-US')}× tighter than RK4); 6th-order Yoshida-6 reached ${formatSci(yoshida6SecularDrift)} (near float64 precision).`,
  });

  return {
    id: 'rk4-vs-symplectic',
    title: '50-Orbit Energy Staircase: RK4 vs Yoshida-4 vs Yoshida-6',
    subtitle: `Eccentric orbit (e = ${e}, a = 10,000 km) at identical fixed step h = T/80`,
    frame: 'planet',
    hostBodyId: 'earth',
    hostRadiusM: earth.radiusEq,
    integratorLabel: 'RK4 / Yoshida-4 / Yoshida-6 (h = T/80)',
    computeMs,
    steps: rk4.steps + yoshida.steps + yoshida6.steps,
    evaluations: rk4.evaluations + yoshida.evaluations + yoshida6.evaluations,
    maxRelativeEnergyDrift: yoshida6SecularDrift,
    metrics: [
      {
        label: 'RK4 50-Orbit Drift',
        value: formatSci(rk4SecularDrift),
        detail: 'Secular linear drift',
      },
      {
        label: 'Yoshida-4 Drift (O(h⁴))',
        value: formatSci(yoshidaSecularDrift),
        detail: `${Math.round(ratio4).toLocaleString('en-US')}× tighter than RK4`,
      },
      {
        label: 'Yoshida-6 Drift (O(h⁶))',
        value: formatSci(yoshida6SecularDrift),
        detail: `Peak ${formatSci(yoshida6.maxRelativeEnergyDrift)}`,
      },
      {
        label: 'RK4 Phase Divergence',
        value: `${finalPosDiffKm.toFixed(1)} km`,
        detail: '|r_RK4 − r_Yoshida6| after 50 orbits',
      },
    ],
    anomalies,
    tracks: [
      {
        id: 'yoshida6-track',
        label: 'Yoshida-6 (6th-Order Symplectic)',
        colorHex: 0x4de89a,
        cssColor: '#4de89a',
        positionsM: yoshida6.telemetry.slice(-81).map((sample) => sample.state.r),
      },
      {
        id: 'rk4-track',
        label: 'RK4 (Secular Drift)',
        colorHex: 0xffa64d,
        cssColor: '#ffa64d',
        positionsM: rk4.telemetry.slice(-81).map((sample) => sample.state.r),
      },
    ],
    driftSeries: [
      {
        label: 'RK4',
        color: '#ffa64d',
        points: rk4ReturnSeries,
      },
      {
        label: 'Yoshida-4',
        color: '#56d4ff',
        points: yoshidaReturnSeries,
      },
      {
        label: 'Yoshida-6',
        color: '#4de89a',
        points: yoshida6ReturnSeries,
      },
    ],
  };
}

function runEgm2008Harmonics(): ExperimentReport {
  const t0 = nowMs();
  const earth = BODY_GRAVITY.earth;
  const a = earth.radiusEq + 500_000;
  const inc = 51.6 * DEG_TO_RAD;
  const init = coeToRv(
    {
      semiMajorAxisM: a,
      eccentricity: 0,
      inclinationRad: inc,
      raanRad: 0,
      argPeriapsisRad: 0,
      trueAnomalyRad: 0,
    },
    earth.mu,
  );
  const periodS = 2 * Math.PI * Math.sqrt((a * a * a) / earth.mu);
  const orbits = 15;
  const durationS = orbits * periodS;

  const egm = propagateOrbit(
    { t: 0, r: init.r, v: init.v },
    durationS,
    {
      forces: { centralBody: earth, harmonicField: COMPILED_EGM2008_EARTH_4X4 },
      spacecraft: EARTH_DEFAULT_SPACECRAFT,
      integrator: 'rk78',
      rk78: { rtol: 1e-13, atol: 1e-13, sampleIntervalS: periodS / 24 },
    },
  );
  const j2Only = propagateOrbit(
    { t: 0, r: init.r, v: init.v },
    durationS,
    {
      forces: { centralBody: earth, includeJ2: true },
      spacecraft: EARTH_DEFAULT_SPACECRAFT,
      integrator: 'rk78',
      rk78: { rtol: 1e-13, atol: 1e-13, sampleIntervalS: periodS / 24 },
    },
  );
  const computeMs = nowMs() - t0;

  const j0 = jacobiIntegral(init.r, init.v, 0, COMPILED_EGM2008_EARTH_4X4);
  const jScale = Math.max(Math.abs(j0), 1e-12);
  let maxJacobiDrift = 0;
  const jacobiPoints: [number, number][] = [];
  const inertialPoints: [number, number][] = [];
  const totalSamples = egm.telemetry.length;
  const stride = Math.max(1, Math.floor((totalSamples - 1) / 95));

  for (let i = 0; i < totalSamples; i++) {
    const s = egm.telemetry[i];
    const jDrift =
      Math.abs(jacobiIntegral(s.state.r, s.state.v, s.state.t, COMPILED_EGM2008_EARTH_4X4) - j0) / jScale;
    if (jDrift > maxJacobiDrift) maxJacobiDrift = jDrift;
    if (i % stride === 0 || i === totalSamples - 1) {
      const tNorm = i / Math.max(1, totalSamples - 1);
      inertialPoints.push([tNorm, Math.abs(s.relativeEnergyDrift)]);
      jacobiPoints.push([tNorm, jDrift]);
    }
  }

  const divergenceKm = norm3(sub3(egm.finalState.r, j2Only.finalState.r)) / 1000;
  const anomalies: ExperimentAnomaly[] = [
    {
      severity: 'info',
      code: 'TESSERAL_ENERGY_EXCHANGE',
      message: `Rotating triaxial harmonics (C₂₂/S₂₂, J₃, J₄) exchanged ${formatSci(egm.maxRelativeEnergyDrift)} inertial energy and shifted the spacecraft ${divergenceKm.toFixed(2)} km away from J₂-only over ${orbits} orbits.`,
    },
  ];
  if (maxJacobiDrift < 1e-11) {
    anomalies.push({
      severity: 'info',
      code: 'JACOBI_INVARIANT_OK',
      message: `Co-rotating Jacobi Hamiltonian H_J = ½v² + U_EGM2008 − ω·h_z conserved to ${formatSci(maxJacobiDrift)} with 8th-order RK7(8).`,
    });
  }

  return {
    id: 'egm2008-4x4',
    title: 'EGM2008 4×4 Harmonics vs J₂',
    subtitle: `${orbits}-orbit rotating-Earth Cunningham nonsingular 4×4 gravity (i = 51.6°, RK7(8))`,
    frame: 'planet',
    hostBodyId: 'earth',
    hostRadiusM: earth.radiusEq,
    integratorLabel: 'Fehlberg RK7(8) (rtol=1e-13)',
    computeMs,
    steps: egm.steps,
    evaluations: egm.evaluations,
    maxRelativeEnergyDrift: maxJacobiDrift,
    metrics: [
      {
        label: '4×4 vs J₂ Divergence',
        value: `${divergenceKm.toFixed(3)} km`,
        detail: `Over ${orbits} orbits (${(durationS / 3600).toFixed(1)} h)`,
      },
      {
        label: 'Jacobi |ΔH_J / H_J0|',
        value: formatSci(maxJacobiDrift),
        detail: 'Exact rotating-frame invariant',
      },
      {
        label: 'Inertial |ΔE / E₀|',
        value: formatSci(egm.maxRelativeEnergyDrift),
        detail: 'Tesseral C₂₂/S₂₂ torque exchange',
      },
      {
        label: 'Harmonic Field',
        value: 'EGM2008 4×4',
        detail: 'Nonsingular over poles',
      },
    ],
    anomalies,
    tracks: [
      {
        id: 'j2-baseline',
        label: 'J₂-Only Baseline',
        colorHex: 0x56d4ff,
        cssColor: '#56d4ff',
        positionsM: j2Only.telemetry.slice(-73).map((sample) => sample.state.r),
      },
      {
        id: 'egm2008-4x4-track',
        label: 'EGM2008 4×4 (Rotating ECEF)',
        colorHex: 0xffa64d,
        cssColor: '#ffa64d',
        positionsM: egm.telemetry.slice(-73).map((sample) => sample.state.r),
      },
    ],
    driftSeries: [
      {
        label: 'Inertial |ΔE/E₀|',
        color: '#ffa64d',
        points: inertialPoints,
      },
      {
        label: 'Jacobi |ΔH_J/H_J0|',
        color: '#56d4ff',
        points: jacobiPoints,
      },
    ],
  };
}

function runMercury1PN(): ExperimentReport {
  const t0 = nowMs();
  const sun = BODY_GRAVITY.sun;
  const aMerc = 0.38709893 * AU_M;
  const eMerc = 0.20563069;
  const rp = aMerc * (1 - eMerc);
  const vp = Math.sqrt((sun.mu * (1 + eMerc)) / (aMerc * (1 - eMerc)));
  const periodS = 2 * Math.PI * Math.sqrt((aMerc ** 3) / sun.mu);
  const orbits = 20;
  const durationS = orbits * periodS;

  const prop = propagateOrbit(
    { t: 0, r: [rp, 0, 0], v: [0, vp, 0] },
    durationS,
    {
      forces: { centralBody: sun, includeRelativity1PN: true },
      spacecraft: EARTH_DEFAULT_SPACECRAFT,
      integrator: 'rk78',
      rk78: { rtol: 1e-13, atol: 1e-13, sampleIntervalS: periodS / 12 },
    },
  );
  const computeMs = nowMs() - t0;

  const finalInv = orbitalInvariants(prop.finalState.r, prop.finalState.v, sun.mu);
  const dOmegaRad = Math.atan2(finalInv.eccentricityVec[1], finalInv.eccentricityVec[0]);
  const measuredArcsecC = (dOmegaRad / durationS) * JULIAN_CENTURY_S * ARCSEC_PER_RAD;
  const einsteinArcsecC =
    (einsteinPerihelionRateRadPerOrbit(sun.mu, aMerc, eMerc) / periodS) * JULIAN_CENTURY_S * ARCSEC_PER_RAD;
  const relErr = Math.abs(measuredArcsecC - einsteinArcsecC) / einsteinArcsecC;

  // Measure per-orbit perihelion advance residual vs Einstein's exact linear prediction
  const advanceErrorSeries: [number, number][] = [];
  const samplesPerOrbit = 12;
  const einsteinPerOrbit = einsteinPerihelionRateRadPerOrbit(sun.mu, aMerc, eMerc);
  for (let orbit = 1; orbit <= orbits; orbit++) {
    const idx = Math.min(orbit * samplesPerOrbit, prop.telemetry.length - 1);
    const s = prop.telemetry[idx];
    const inv = orbitalInvariants(s.state.r, s.state.v, sun.mu);
    const obs = Math.atan2(inv.eccentricityVec[1], inv.eccentricityVec[0]);
    const expected = orbit * einsteinPerOrbit;
    advanceErrorSeries.push([orbit / orbits, Math.abs(obs - expected) / expected]);
  }

  const anomalies: ExperimentAnomaly[] = [];
  if (relErr < 1e-4) {
    anomalies.push({
      severity: 'info',
      code: 'EINSTEIN_1PN_VERIFIED',
      message: `1PN Schwarzschild RK7(8) integration reproduced Einstein's 42.9805"/century perihelion advance within ${(relErr * 100).toFixed(4)}%.`,
    });
  }

  // Show one clean high-resolution revolution in the 3D heliocentric view (sampleIntervalS = T/12 -> 13 pts/orbit; re-sample 1 orbit densely for visual smoothness)
  const displayOrbit = propagateOrbit(
    { t: 0, r: [rp, 0, 0], v: [0, vp, 0] },
    periodS,
    {
      forces: { centralBody: sun, includeRelativity1PN: true },
      spacecraft: EARTH_DEFAULT_SPACECRAFT,
      integrator: 'rk78',
      rk78: { rtol: 1e-12, atol: 1e-12, sampleIntervalS: periodS / 120 },
    },
  );

  return {
    id: 'mercury-1pn',
    title: 'Mercury 1PN General Relativity',
    subtitle: `${orbits}-orbit Schwarzschild 1PN propagation with 8th-order Fehlberg RK7(8)`,
    frame: 'heliocentric',
    hostBodyId: 'sun',
    hostRadiusM: sun.radiusEq,
    integratorLabel: 'Fehlberg RK7(8) (rtol=1e-13)',
    computeMs,
    steps: prop.steps,
    evaluations: prop.evaluations,
    maxRelativeEnergyDrift: relErr,
    metrics: [
      {
        label: 'Measured Precession',
        value: `${measuredArcsecC.toFixed(4)} "/c`,
        detail: `${orbits} orbits (${(durationS / (365.25 * DAY_S)).toFixed(2)} yr)`,
      },
      {
        label: 'Einstein Analytical',
        value: `${einsteinArcsecC.toFixed(4)} "/c`,
        detail: '6πμ / (c² a (1 − e²))',
      },
      {
        label: 'Relative Error',
        value: formatSci(relErr),
        detail: `${(relErr * 100).toFixed(4)}% vs 1915 GR`,
      },
      {
        label: 'Total Advance Δϖ',
        value: `${(dOmegaRad * ARCSEC_PER_RAD).toFixed(4)}"`,
        detail: `${(einsteinPerOrbit * ARCSEC_PER_RAD).toFixed(4)}" / orbit`,
      },
    ],
    anomalies,
    tracks: [
      {
        id: 'mercury-1pn-orbit',
        label: 'Mercury 1PN Relativistic Orbit',
        colorHex: 0x4de89a,
        cssColor: '#4de89a',
        positionsM: displayOrbit.telemetry.map((sample) => sample.state.r),
      },
    ],
    markers: [
      { label: 'Perihelion', colorHex: 0xffa64d, positionM: [rp, 0, 0] },
    ],
    driftSeries: [
      {
        label: '|Δϖ_num − Δϖ_GR| / Δϖ_GR',
        color: '#4de89a',
        points: advanceErrorSeries,
      },
    ],
  };
}

/** Run one of the six built-in astrodynamics verification experiments synchronously. */
export function runAstrodynamicsExperiment(request: ExperimentRequest): ExperimentReport {
  switch (request.id) {
    case 'earth-mars-lambert':
      return runEarthMarsLambert(request.epochMs, request.tofDays);
    case 'sso-j2':
      return runSsoJ2();
    case 'leo-drag':
      return runLeoDrag(request.atmosphere);
    case 'rk4-vs-symplectic':
      return runRk4VsSymplectic();
    case 'egm2008-4x4':
      return runEgm2008Harmonics();
    case 'mercury-1pn':
      return runMercury1PN();
  }
}
