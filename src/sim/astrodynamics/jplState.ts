// Pure JPL Keplerian ephemeris -> float64 SI state vectors (r, v, pole)
// and 2-body interplanetary Lambert transfer baseline planner.
// Zero Three.js or DOM imports.

import { BODIES, type Body, type OrbitElements } from '../../data/bodies';
import { daysSinceJ2000, spinFrame } from '../../data/ephemeris';
import { AU_M, BODY_GRAVITY, DAY_S, norm3, sub3, type Vec3 } from './constants';
import { solveKeplerElliptic } from './elements';
import { type LambertSolution, solveLambert, transferDeltaV } from './lambert';
import { type PropagationResult, propagateOrbit } from './propagator';

const DEG_TO_RAD = Math.PI / 180;
const JULIAN_CENTURY_S = 36_525 * DAY_S;
const DAY_MS = 86_400_000;

export interface PlanetStateSI {
  readonly epochMs: number;
  /** Heliocentric J2000 ecliptic position, m. */
  readonly r: Vec3;
  /** Exact analytical time derivative of the JPL ephemeris position in J2000 ecliptic frame, m/s. */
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

  const Px = cw * co - sw * so * ci;
  const Py = cw * so + sw * co * ci;
  const Pz = sw * si;

  const Qx = -sw * co - cw * so * ci;
  const Qy = -sw * so + cw * co * ci;
  const Qz = cw * si;

  const Wx = so * si;
  const Wy = -co * si;
  const Wz = ci;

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
 * Plan and numerically verify a heliocentric 2-body Lambert transfer between two catalog planets
 * at real JPL ephemeris positions, propagating the resulting trajectory with DOPRI5.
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
