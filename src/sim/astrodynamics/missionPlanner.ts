// Interplanetary N-body mission planner:
// - Full N-body heliocentric propagation (Sun + Battin 3rd-body Venus/Jupiter/Saturn + 1PN GR)
// - 3x3 central-difference Newton-Raphson shooting differential corrector (converges < 1 m over 200M+ km)
// - 2D Porkchop launch-window grid solver (departure date x time-of-flight C3 & total delta-v contours)
// Pure float64 SI math — zero Three.js or DOM imports.

import { heliocentric } from '../../data/ephemeris';
import { AU_M, BODY_GRAVITY, DAY_S, norm3, sub3, type Vec3 } from './constants';
import {
  findOrbitingBody,
  type InterplanetaryDeltaV,
  type InterplanetaryTransferPlan,
  type PlanetStateSI,
  planInterplanetaryTransfer,
  planetStateSI,
} from './jplState';
import { solveLambert, transferDeltaV } from './lambert';
import { type PropagationResult, propagateOrbit, type ThirdBodySpec } from './propagator';

const DAY_MS = 86_400_000;

export type InterplanetaryPerturberId = 'venus' | 'jupiter' | 'saturn';

export interface NBodyTransferOptions {
  /** Planetary perturbers included via Battin 3rd-body gravity (default: ['venus', 'jupiter', 'saturn']). */
  readonly perturberIds?: readonly InterplanetaryPerturberId[];
  /** Include Sun 1PN General Relativity acceleration (default: true). */
  readonly includeRelativity1PN?: boolean;
  /** Number of dense-output trajectory samples along the converged N-body transfer (default: 150). */
  readonly samples?: number;
  /** Maximum Newton-Raphson differential-corrector iterations (default: 6). */
  readonly maxIterations?: number;
  /** Target arrival miss distance tolerance, m (default: 1.0 m). */
  readonly targetMissM?: number;
}

export interface NBodyTransferPlan {
  readonly fromBodyId: string;
  readonly toBodyId: string;
  readonly departureMs: number;
  readonly arrivalMs: number;
  readonly tofDays: number;
  readonly perturberIds: readonly InterplanetaryPerturberId[];
  readonly includeRelativity1PN: boolean;
  readonly twoBodyPlan: InterplanetaryTransferPlan;
  /** How far the naive 2-body Lambert departure burn misses the target under full N-body dynamics, km. */
  readonly uncorrectedMissKm: number;
  /** Converged N-body arrival miss distance after differential correction, m. */
  readonly correctedMissM: number;
  /** Magnitude of deterministic N-body velocity correction |v1_nbody - v1_lambert|, m/s. */
  readonly correctionDeltaVMs: number;
  readonly correctedV1: Vec3;
  readonly correctedV2: Vec3;
  readonly correctedDeltaV: InterplanetaryDeltaV;
  readonly iterations: number;
  readonly nBodyPropagation: PropagationResult;
}

export interface PorkchopGridOptions {
  readonly fromBodyId?: string;
  readonly toBodyId?: string;
  /** Start epoch of departure window, Unix ms. */
  readonly windowStartMs: number;
  /** Span of departure dates covered, days (default: 120). */
  readonly windowSpanDays?: number;
  /** Minimum flight time, days (default: 140). */
  readonly tofMinDays?: number;
  /** Maximum flight time, days (default: 320). */
  readonly tofMaxDays?: number;
  /** Departure grid columns (default: 20). */
  readonly cols?: number;
  /** Time-of-flight grid rows (default: 15). */
  readonly rows?: number;
}

export interface PorkchopCellSummary {
  readonly col: number;
  readonly row: number;
  readonly departureMs: number;
  readonly tofDays: number;
  readonly c3Km2S2: number;
  readonly arrivalVInfKms: number;
  readonly totalDeltaVKms: number;
}

export interface PorkchopGrid {
  readonly fromBodyId: string;
  readonly toBodyId: string;
  readonly windowStartMs: number;
  readonly windowSpanDays: number;
  readonly tofMinDays: number;
  readonly tofMaxDays: number;
  readonly cols: number;
  readonly rows: number;
  readonly departureMsList: readonly number[];
  readonly tofDaysList: readonly number[];
  /** Row-major (row * cols + col) launch energy C3, km^2/s^2 (NaN if singular). */
  readonly c3Km2S2: readonly number[];
  /** Row-major (row * cols + col) total impulsive delta-v, km/s (NaN if singular). */
  readonly totalDeltaVKms: readonly number[];
  readonly bestC3: PorkchopCellSummary;
  readonly bestTotal: PorkchopCellSummary;
}

const CRUISE_SPACECRAFT = { massKg: 1000, dragAreaM2: 0, dragCoefficient: 0 } as const;

/** Exact 3x3 linear system solver A*x = b using Gaussian elimination with partial pivoting. */
function solveLinear3x3(A: readonly [Vec3, Vec3, Vec3], b: Vec3): Vec3 | null {
  const m = [
    [A[0][0], A[0][1], A[0][2], b[0]],
    [A[1][0], A[1][1], A[1][2], b[1]],
    [A[2][0], A[2][1], A[2][2], b[2]],
  ];

  for (let col = 0; col < 3; col++) {
    let pivotRow = col;
    let pivotAbs = Math.abs(m[col][col]);
    for (let r = col + 1; r < 3; r++) {
      const cand = Math.abs(m[r][col]);
      if (cand > pivotAbs) {
        pivotAbs = cand;
        pivotRow = r;
      }
    }
    if (!(pivotAbs > 1e-18)) return null;
    if (pivotRow !== col) {
      const tmp = m[col];
      m[col] = m[pivotRow];
      m[pivotRow] = tmp;
    }
    const diag = m[col][col];
    for (let r = col + 1; r < 3; r++) {
      const factor = m[r][col] / diag;
      for (let c = col; c < 4; c++) {
        m[r][c] -= factor * m[col][c];
      }
    }
  }

  const x = [0, 0, 0];
  for (let r = 2; r >= 0; r--) {
    let rhs = m[r][3];
    for (let c = r + 1; c < 3; c++) rhs -= m[r][c] * x[c];
    x[r] = rhs / m[r][r];
  }
  return [x[0], x[1], x[2]];
}

function buildPerturberSpecs(
  perturberIds: readonly InterplanetaryPerturberId[],
  departureMs: number,
): ThirdBodySpec[] {
  return perturberIds.map((id) => {
    const body = findOrbitingBody(id);
    const mu = BODY_GRAVITY[id].mu;
    return {
      mu,
      positionAt: (t: number): Vec3 => {
        const pAu = heliocentric(body.orbit, departureMs + t * 1000);
        return [pAu[0] * AU_M, pAu[1] * AU_M, pAu[2] * AU_M];
      },
    };
  });
}

/**
 * Solve a full N-body perturbed interplanetary transfer between two catalog planets using:
 * 1. Analytical 2-body Lambert initial guess on live JPL ephemeris states;
 * 2. Uncorrected N-body propagation to quantify planetary + relativistic miss distance;
 * 3. 3x3 central-difference Newton-Raphson shooting differential corrector to hit target arrival within < 1 m.
 */
export function solveNBodyTransfer(
  fromBodyId: string,
  toBodyId: string,
  departureMs: number,
  tofDays: number,
  options: NBodyTransferOptions = {},
): NBodyTransferPlan {
  const perturberIds: readonly InterplanetaryPerturberId[] = options.perturberIds ?? ['venus', 'jupiter', 'saturn'];
  const includeRelativity1PN = options.includeRelativity1PN ?? true;
  const samples = Math.max(20, Math.round(options.samples ?? 150));
  const maxIterations = options.maxIterations ?? 6;
  const targetMissM = options.targetMissM ?? 1;

  const twoBodyPlan = planInterplanetaryTransfer(fromBodyId, toBodyId, departureMs, tofDays, { samples });
  const tofS = tofDays * DAY_S;
  const r1 = twoBodyPlan.departureState.r;
  const r2 = twoBodyPlan.arrivalState.r;
  const thirdBodies = buildPerturberSpecs(perturberIds, departureMs);

  const shoot = (v1: Vec3, rtol: number, denseInterval?: number): PropagationResult =>
    propagateOrbit(
      { t: 0, r: r1, v: v1 },
      tofS,
      {
        forces: {
          centralBody: BODY_GRAVITY.sun,
          thirdBodies,
          includeRelativity1PN,
        },
        spacecraft: CRUISE_SPACECRAFT,
        integrator: 'dopri5',
        dopri5: {
          rtol,
          atol: rtol,
          initialStepS: DAY_S,
          denseSampleIntervalS: denseInterval,
        },
      },
    );

  // Measure uncorrected 2-body Lambert arrival error inside the full N-body force model
  let vCur: Vec3 = twoBodyPlan.lambert.v1;
  let curErrVec = sub3(shoot(vCur, 1e-11).finalState.r, r2);
  let curMissM = norm3(curErrVec);
  const uncorrectedMissKm = curMissM / 1000;

  let iterations = 0;
  const dvFd = 1e-2; // 1 cm/s velocity perturbation for central-FD Jacobian d(r_f)/d(v1)

  while (curMissM > targetMissM && iterations < maxIterations) {
    const col0p = shoot([vCur[0] + dvFd, vCur[1], vCur[2]], 1e-10).finalState.r;
    const col0m = shoot([vCur[0] - dvFd, vCur[1], vCur[2]], 1e-10).finalState.r;
    const col1p = shoot([vCur[0], vCur[1] + dvFd, vCur[2]], 1e-10).finalState.r;
    const col1m = shoot([vCur[0], vCur[1] - dvFd, vCur[2]], 1e-10).finalState.r;
    const col2p = shoot([vCur[0], vCur[1], vCur[2] + dvFd], 1e-10).finalState.r;
    const col2m = shoot([vCur[0], vCur[1], vCur[2] - dvFd], 1e-10).finalState.r;

    const inv2Dv = 1 / (2 * dvFd);
    const J: [Vec3, Vec3, Vec3] = [
      [(col0p[0] - col0m[0]) * inv2Dv, (col1p[0] - col1m[0]) * inv2Dv, (col2p[0] - col2m[0]) * inv2Dv],
      [(col0p[1] - col0m[1]) * inv2Dv, (col1p[1] - col1m[1]) * inv2Dv, (col2p[1] - col2m[1]) * inv2Dv],
      [(col0p[2] - col0m[2]) * inv2Dv, (col1p[2] - col1m[2]) * inv2Dv, (col2p[2] - col2m[2]) * inv2Dv],
    ];

    const step = solveLinear3x3(J, [-curErrVec[0], -curErrVec[1], -curErrVec[2]]);
    if (!step) break;

    // Backtracking line search safeguard so difficult geometries never diverge
    let alpha = 1;
    let improved = false;
    while (alpha >= 0.125) {
      const vNext: Vec3 = [
        vCur[0] + alpha * step[0],
        vCur[1] + alpha * step[1],
        vCur[2] + alpha * step[2],
      ];
      const nextErrVec = sub3(shoot(vNext, 1e-11).finalState.r, r2);
      const nextMissM = norm3(nextErrVec);
      if (nextMissM < curMissM) {
        vCur = vNext;
        curErrVec = nextErrVec;
        curMissM = nextMissM;
        improved = true;
        break;
      }
      alpha *= 0.5;
    }
    iterations += 1;
    if (!improved) break;
  }

  // Final high-resolution dense-sampled propagation along the converged N-body transfer
  const nBodyPropagation = shoot(vCur, 1e-11, tofS / samples);
  const correctedMissM = norm3(sub3(nBodyPropagation.finalState.r, r2));
  const correctedV2 = nBodyPropagation.finalState.v;
  const rawDv = transferDeltaV({ v1: vCur, v2: correctedV2 }, twoBodyPlan.departureState.v, twoBodyPlan.arrivalState.v);

  return {
    fromBodyId,
    toBodyId,
    departureMs,
    arrivalMs: twoBodyPlan.arrivalMs,
    tofDays,
    perturberIds,
    includeRelativity1PN,
    twoBodyPlan,
    uncorrectedMissKm,
    correctedMissM,
    correctionDeltaVMs: norm3(sub3(vCur, twoBodyPlan.lambert.v1)),
    correctedV1: vCur,
    correctedV2,
    correctedDeltaV: {
      departureVInfMs: rawDv.departureVInf,
      arrivalVInfMs: rawDv.arrivalVInf,
      totalDeltaVMs: rawDv.totalDeltaV,
      c3Km2S2: (rawDv.departureVInf / 1000) ** 2,
    },
    iterations,
    nBodyPropagation,
  };
}

/**
 * Compute a 2D Porkchop launch-window grid (departure date x time of flight) of launch C3
 * and total impulsive delta-v using universal-variable Lambert solutions on live JPL ephemeris.
 */
export function computePorkchopGrid(options: PorkchopGridOptions): PorkchopGrid {
  const fromBodyId = options.fromBodyId ?? 'earth';
  const toBodyId = options.toBodyId ?? 'mars';
  const windowStartMs = options.windowStartMs;
  const windowSpanDays = options.windowSpanDays ?? 120;
  const tofMinDays = options.tofMinDays ?? 140;
  const tofMaxDays = options.tofMaxDays ?? 320;
  const cols = Math.max(4, Math.round(options.cols ?? 20));
  const rows = Math.max(4, Math.round(options.rows ?? 15));

  const fromBody = findOrbitingBody(fromBodyId);
  const toBody = findOrbitingBody(toBodyId);
  const muSun = BODY_GRAVITY.sun.mu;

  const departureMsList: number[] = [];
  const departureStates: PlanetStateSI[] = [];
  for (let col = 0; col < cols; col++) {
    const depMs = windowStartMs + (col / (cols - 1)) * windowSpanDays * DAY_MS;
    departureMsList.push(depMs);
    departureStates.push(planetStateSI(fromBody, depMs));
  }

  const tofDaysList: number[] = [];
  for (let row = 0; row < rows; row++) {
    tofDaysList.push(tofMinDays + (row / (rows - 1)) * (tofMaxDays - tofMinDays));
  }

  const c3Km2S2 = new Array<number>(rows * cols).fill(Number.NaN);
  const totalDeltaVKms = new Array<number>(rows * cols).fill(Number.NaN);

  let bestC3: PorkchopCellSummary = {
    col: 0,
    row: 0,
    departureMs: departureMsList[0],
    tofDays: tofDaysList[0],
    c3Km2S2: Number.POSITIVE_INFINITY,
    arrivalVInfKms: Number.POSITIVE_INFINITY,
    totalDeltaVKms: Number.POSITIVE_INFINITY,
  };
  let bestTotal: PorkchopCellSummary = { ...bestC3 };

  for (let col = 0; col < cols; col++) {
    const dep = departureStates[col];
    const depMs = departureMsList[col];
    for (let row = 0; row < rows; row++) {
      const tofDays = tofDaysList[row];
      const arr = planetStateSI(toBody, depMs + tofDays * DAY_MS);
      const idx = row * cols + col;
      try {
        const lam = solveLambert(dep.r, arr.r, tofDays * DAY_S, muSun, { prograde: true, tolerance: 1e-10 });
        const dv = transferDeltaV(lam, dep.v, arr.v);
        const depKms = dv.departureVInf / 1000;
        const arrKms = dv.arrivalVInf / 1000;
        const c3 = depKms * depKms;
        const tot = dv.totalDeltaV / 1000;
        c3Km2S2[idx] = c3;
        totalDeltaVKms[idx] = tot;

        if (c3 < bestC3.c3Km2S2) {
          bestC3 = { col, row, departureMs: depMs, tofDays, c3Km2S2: c3, arrivalVInfKms: arrKms, totalDeltaVKms: tot };
        }
        if (tot < bestTotal.totalDeltaVKms) {
          bestTotal = { col, row, departureMs: depMs, tofDays, c3Km2S2: c3, arrivalVInfKms: arrKms, totalDeltaVKms: tot };
        }
      } catch {
        // Leave singular 180-deg transfer cells as NaN
      }
    }
  }

  return {
    fromBodyId,
    toBodyId,
    windowStartMs,
    windowSpanDays,
    tofMinDays,
    tofMaxDays,
    cols,
    rows,
    departureMsList,
    tofDaysList,
    c3Km2S2,
    totalDeltaVKms,
    bestC3,
    bestTotal,
  };
}
