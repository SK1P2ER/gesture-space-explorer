// High-precision float64 ODE integrators for orbital dynamics (pure SI units, no Three.js/DOM,
// matching the simulation/scene boundary documented in docs/physics-bridge.md):
// - integrateRK4: fixed-step 4th-order Runge-Kutta (with Kahan summation)
// - integrateVelocityVerlet: fixed-step 2nd-order symplectic (time-reversible, conservative)
// - integrateYoshida4: fixed-step 4th-order symplectic composition (with Kahan summation)
// - integrateDopri5: adaptive Dormand-Prince RK5(4) with FSAL, PI step control, and 4th-order dense output
//
// Epoch-invariance contract: all integrators advance internal time in elapsed seconds from t0
// and reconstruct absolute epoch (t0 + elapsed) only when evaluating accel() or publishing samples.
// This avoids IEEE 754 ULP loss and premature termination when |t0| ~ 1e9 s (Unix/J2000 epochs)
// and integration spans or sub-steps are milliseconds or smaller.

import type { Vec3 } from './constants';

export type AccelFn = (t: number, r: Vec3, v: Vec3) => Vec3;

export interface TrajectoryPoint {
  readonly t: number;
  readonly r: Vec3;
  readonly v: Vec3;
}

export interface IntegrationResult {
  readonly t: number;
  readonly r: Vec3;
  readonly v: Vec3;
  readonly steps: number;
  readonly rejectedSteps: number;
  readonly evaluations: number;
  readonly samples: readonly TrajectoryPoint[];
}

export interface FixedStepOptions {
  /** Fixed step size magnitude, seconds (> 0). Sign is derived from tEnd - t0. */
  readonly stepS: number;
  /** Record a trajectory sample every N steps (default: 0 = endpoints only). */
  readonly sampleEvery?: number;
}

export interface Dopri5Options {
  /** Relative error tolerance (default: 1e-10). */
  readonly rtol?: number;
  /** Absolute error tolerance (default: 1e-12). */
  readonly atol?: number;
  /** Initial step size guess magnitude, seconds. */
  readonly initialStepS?: number;
  /** Minimum allowed step size magnitude, seconds (default: 1e-6). */
  readonly minStepS?: number;
  /** Maximum allowed step size magnitude, seconds (default: Infinity). */
  readonly maxStepS?: number;
  /** Maximum accepted + rejected step attempts (default: 200_000). */
  readonly maxSteps?: number;
  /** Optional uniform dense-output sampling interval, seconds (uses 4th-order polynomial interpolation). */
  readonly denseSampleIntervalS?: number;
}

export interface Rk78Options {
  /** Relative error tolerance (default: 1e-13). */
  readonly rtol?: number;
  /** Absolute error tolerance (default: 1e-13). */
  readonly atol?: number;
  /** Initial step size guess magnitude, seconds. */
  readonly initialStepS?: number;
  /** Minimum allowed step size magnitude, seconds (default: 1e-6). */
  readonly minStepS?: number;
  /** Maximum allowed step size magnitude, seconds (default: Infinity). */
  readonly maxStepS?: number;
  /** Maximum accepted + rejected step attempts (default: 200_000). */
  readonly maxSteps?: number;
  /** Optional uniform sample interval, seconds (steps land cleanly at each sample for full 8th-order output). */
  readonly sampleIntervalS?: number;
  /** Alias for sampleIntervalS matching Dopri5Options so adaptive integrators share a common call shape. */
  readonly denseSampleIntervalS?: number;
}

// Kahan compensated addition for a 6-component state vector to suppress roundoff drift over long arcs.
function kahanAdd6(sum: Float64Array, comp: Float64Array, delta: readonly number[]): void {
  for (let i = 0; i < 6; i++) {
    const y = delta[i] - comp[i];
    const next = sum[i] + y;
    comp[i] = next - sum[i] - y;
    sum[i] = next;
  }
}

function kahanAdd3(sum: Float64Array, comp: Float64Array, offset: number, dx: number, dy: number, dz: number): void {
  const y0 = dx - comp[offset];
  const t0 = sum[offset] + y0;
  comp[offset] = t0 - sum[offset] - y0;
  sum[offset] = t0;

  const y1 = dy - comp[offset + 1];
  const t1 = sum[offset + 1] + y1;
  comp[offset + 1] = t1 - sum[offset + 1] - y1;
  sum[offset + 1] = t1;

  const y2 = dz - comp[offset + 2];
  const t2 = sum[offset + 2] + y2;
  comp[offset + 2] = t2 - sum[offset + 2] - y2;
  sum[offset + 2] = t2;
}

function snapshot(t: number, state: Float64Array): TrajectoryPoint {
  return {
    t,
    r: [state[0], state[1], state[2]],
    v: [state[3], state[4], state[5]],
  };
}

function validateFixedStep(stepS: number): void {
  if (!Number.isFinite(stepS) || stepS <= 0) {
    throw new RangeError('Fixed integration step size must be finite and positive.');
  }
}

/**
 * Classic 4th-order Runge-Kutta (fixed step, Kahan-compensated).
 * Accurate on short arcs; non-symplectic (energy drifts secularly over very long arcs).
 */
export function integrateRK4(
  accel: AccelFn,
  t0: number,
  r0: Vec3,
  v0: Vec3,
  tEnd: number,
  options: FixedStepOptions,
): IntegrationResult {
  validateFixedStep(options.stepS);
  const span = tEnd - t0;
  const state = Float64Array.from([r0[0], r0[1], r0[2], v0[0], v0[1], v0[2]]);
  const comp = new Float64Array(6);
  const samples: TrajectoryPoint[] = [snapshot(t0, state)];
  if (span === 0) {
    return { t: t0, r: r0, v: v0, steps: 0, rejectedSteps: 0, evaluations: 0, samples };
  }

  const count = Math.max(1, Math.ceil(Math.abs(span) / options.stepS));
  const dt = span / count;
  const half = 0.5 * dt;
  const sixth = dt / 6;
  const sampleEvery = options.sampleEvery ?? 0;
  let evaluations = 0;

  for (let step = 0; step < count; step++) {
    // Accumulate substage offsets in elapsed seconds before adding t0 so large epochs only round once.
    const elapsed = step * dt;
    const r1: Vec3 = [state[0], state[1], state[2]];
    const v1: Vec3 = [state[3], state[4], state[5]];
    const a1 = accel(t0 + elapsed, r1, v1);

    const r2: Vec3 = [r1[0] + half * v1[0], r1[1] + half * v1[1], r1[2] + half * v1[2]];
    const v2: Vec3 = [v1[0] + half * a1[0], v1[1] + half * a1[1], v1[2] + half * a1[2]];
    const a2 = accel(t0 + (elapsed + half), r2, v2);

    const r3: Vec3 = [r1[0] + half * v2[0], r1[1] + half * v2[1], r1[2] + half * v2[2]];
    const v3: Vec3 = [v1[0] + half * a2[0], v1[1] + half * a2[1], v1[2] + half * a2[2]];
    const a3 = accel(t0 + (elapsed + half), r3, v3);

    const r4: Vec3 = [r1[0] + dt * v3[0], r1[1] + dt * v3[1], r1[2] + dt * v3[2]];
    const v4: Vec3 = [v1[0] + dt * a3[0], v1[1] + dt * a3[1], v1[2] + dt * a3[2]];
    const a4 = accel(t0 + (elapsed + dt), r4, v4);
    evaluations += 4;

    kahanAdd6(state, comp, [
      sixth * (v1[0] + 2 * v2[0] + 2 * v3[0] + v4[0]),
      sixth * (v1[1] + 2 * v2[1] + 2 * v3[1] + v4[1]),
      sixth * (v1[2] + 2 * v2[2] + 2 * v3[2] + v4[2]),
      sixth * (a1[0] + 2 * a2[0] + 2 * a3[0] + a4[0]),
      sixth * (a1[1] + 2 * a2[1] + 2 * a3[1] + a4[1]),
      sixth * (a1[2] + 2 * a2[2] + 2 * a3[2] + a4[2]),
    ]);

    if (sampleEvery > 0 && (step + 1) % sampleEvery === 0 && step + 1 < count) {
      samples.push(snapshot(t0 + (step + 1) * dt, state));
    }
  }

  const end = snapshot(tEnd, state);
  samples.push(end);
  return { t: end.t, r: end.r, v: end.v, steps: count, rejectedSteps: 0, evaluations, samples };
}

/**
 * 2nd-order Symplectic Velocity-Verlet (Störmer-Verlet, Kahan-compensated).
 * Time-reversible and phase-space preserving for conservative forces a(t, r).
 */
export function integrateVelocityVerlet(
  accel: AccelFn,
  t0: number,
  r0: Vec3,
  v0: Vec3,
  tEnd: number,
  options: FixedStepOptions,
): IntegrationResult {
  validateFixedStep(options.stepS);
  const span = tEnd - t0;
  const state = Float64Array.from([r0[0], r0[1], r0[2], v0[0], v0[1], v0[2]]);
  const comp = new Float64Array(6);
  const samples: TrajectoryPoint[] = [snapshot(t0, state)];
  if (span === 0) {
    return { t: t0, r: r0, v: v0, steps: 0, rejectedSteps: 0, evaluations: 0, samples };
  }

  const count = Math.max(1, Math.ceil(Math.abs(span) / options.stepS));
  const dt = span / count;
  const half = 0.5 * dt;
  const sampleEvery = options.sampleEvery ?? 0;

  let a = accel(t0, [state[0], state[1], state[2]], [state[3], state[4], state[5]]);
  let evaluations = 1;

  for (let step = 0; step < count; step++) {
    // Half kick
    kahanAdd3(state, comp, 3, half * a[0], half * a[1], half * a[2]);
    // Full drift
    kahanAdd3(state, comp, 0, dt * state[3], dt * state[4], dt * state[5]);
    // Evaluate acceleration at new position
    const tNext = t0 + (step + 1) * dt;
    a = accel(tNext, [state[0], state[1], state[2]], [state[3], state[4], state[5]]);
    evaluations += 1;
    // Second half kick
    kahanAdd3(state, comp, 3, half * a[0], half * a[1], half * a[2]);

    if (sampleEvery > 0 && (step + 1) % sampleEvery === 0 && step + 1 < count) {
      samples.push(snapshot(tNext, state));
    }
  }

  const end = snapshot(tEnd, state);
  samples.push(end);
  return { t: end.t, r: end.r, v: end.v, steps: count, rejectedSteps: 0, evaluations, samples };
}

// Yoshida 4th-order symplectic composition coefficients (exact algebraic roots of 2^(1/3))
const CBRT2 = 2 ** (1 / 3);
const YOSHIDA_W1 = 1 / (2 - CBRT2);
const YOSHIDA_W0 = -CBRT2 / (2 - CBRT2);
const YOSHIDA_C: readonly [number, number, number, number] = [
  0.5 * YOSHIDA_W1,
  0.5 * (YOSHIDA_W1 + YOSHIDA_W0),
  0.5 * (YOSHIDA_W1 + YOSHIDA_W0),
  0.5 * YOSHIDA_W1,
];
const YOSHIDA_D: readonly [number, number, number] = [YOSHIDA_W1, YOSHIDA_W0, YOSHIDA_W1];

/**
 * 4th-order Symplectic Yoshida integrator (3-stage Verlet composition, Kahan-compensated).
 * Preserves shadow Hamiltonian (bounded energy oscillation with no secular drift) at O(h^4) accuracy.
 * Intended for conservative gravitational systems (e.g., two-body, J2, N-body without drag).
 */
export function integrateYoshida4(
  accel: AccelFn,
  t0: number,
  r0: Vec3,
  v0: Vec3,
  tEnd: number,
  options: FixedStepOptions,
): IntegrationResult {
  validateFixedStep(options.stepS);
  const span = tEnd - t0;
  const state = Float64Array.from([r0[0], r0[1], r0[2], v0[0], v0[1], v0[2]]);
  const comp = new Float64Array(6);
  const samples: TrajectoryPoint[] = [snapshot(t0, state)];
  if (span === 0) {
    return { t: t0, r: r0, v: v0, steps: 0, rejectedSteps: 0, evaluations: 0, samples };
  }

  const count = Math.max(1, Math.ceil(Math.abs(span) / options.stepS));
  const dt = span / count;
  const sampleEvery = options.sampleEvery ?? 0;
  let evaluations = 0;

  for (let step = 0; step < count; step++) {
    // Accumulate substage drifts in elapsed seconds so small dt near large t0 never drops mantissa bits.
    let elapsedSub = step * dt;
    for (let s = 0; s < 3; s++) {
      const c = YOSHIDA_C[s] * dt;
      kahanAdd3(state, comp, 0, c * state[3], c * state[4], c * state[5]);
      elapsedSub += c;
      const a = accel(t0 + elapsedSub, [state[0], state[1], state[2]], [state[3], state[4], state[5]]);
      evaluations += 1;
      const d = YOSHIDA_D[s] * dt;
      kahanAdd3(state, comp, 3, d * a[0], d * a[1], d * a[2]);
    }
    const cEnd = YOSHIDA_C[3] * dt;
    kahanAdd3(state, comp, 0, cEnd * state[3], cEnd * state[4], cEnd * state[5]);

    if (sampleEvery > 0 && (step + 1) % sampleEvery === 0 && step + 1 < count) {
      samples.push(snapshot(t0 + (step + 1) * dt, state));
    }
  }

  const end = snapshot(tEnd, state);
  samples.push(end);
  return { t: end.t, r: end.r, v: end.v, steps: count, rejectedSteps: 0, evaluations, samples };
}

// Dormand-Prince 5(4) Butcher tableau (Hairer, Nørsett, Wanner — DOPRI5)
const DP_A21 = 1 / 5;
const DP_A31 = 3 / 40;
const DP_A32 = 9 / 40;
const DP_A41 = 44 / 45;
const DP_A42 = -56 / 15;
const DP_A43 = 32 / 9;
const DP_A51 = 19372 / 6561;
const DP_A52 = -25360 / 2187;
const DP_A53 = 64448 / 6561;
const DP_A54 = -212 / 729;
const DP_A61 = 9017 / 3168;
const DP_A62 = -355 / 33;
const DP_A63 = 46732 / 5247;
const DP_A64 = 49 / 176;
const DP_A65 = -5103 / 18656;
const DP_B1 = 35 / 384;
const DP_B3 = 500 / 1113;
const DP_B4 = 125 / 192;
const DP_B5 = -2187 / 6784;
const DP_B6 = 11 / 84;

// Embedded error estimator (5th order minus 4th order)
const DP_E1 = 71 / 57600;
const DP_E3 = -71 / 16695;
const DP_E4 = 71 / 1920;
const DP_E5 = -17253 / 339200;
const DP_E6 = 22 / 525;
const DP_E7 = -1 / 40;

// 4th-order continuous dense-output polynomial coefficients (Hairer, Nørsett, Wanner)
const DP_D1 = -12715105075 / 11282082432;
const DP_D3 = 87487479700 / 32700410799;
const DP_D4 = -10690763975 / 1880347072;
const DP_D5 = 701980252875 / 199316789632;
const DP_D6 = -1453857185 / 822651844;
const DP_D7 = 69997945 / 29380423;

function evalRhs(accel: AccelFn, t: number, y: Float64Array, out: Float64Array): void {
  const a = accel(t, [y[0], y[1], y[2]], [y[3], y[4], y[5]]);
  out[0] = y[3];
  out[1] = y[4];
  out[2] = y[5];
  out[3] = a[0];
  out[4] = a[1];
  out[5] = a[2];
}

/**
 * Adaptive Dormand-Prince 5(4) Runge-Kutta integrator with:
 * - FSAL (First Same As Last): 6 force evaluations per accepted step
 * - Hairer-Nørsett-Wanner PI step-size controller for smooth adaptive stepping
 * - 4th-order continuous dense output so sampling decouples cleanly from internal step sizes
 * Supports both forward (tEnd > t0) and backward (tEnd < t0) propagation and non-conservative forces (drag/thrust).
 */
export function integrateDopri5(
  accel: AccelFn,
  t0: number,
  r0: Vec3,
  v0: Vec3,
  tEnd: number,
  options: Dopri5Options = {},
): IntegrationResult {
  const rtol = options.rtol ?? 1e-10;
  const atol = options.atol ?? 1e-12;
  const minStepS = options.minStepS ?? 1e-6;
  const maxStepS = options.maxStepS ?? Number.POSITIVE_INFINITY;
  const maxSteps = options.maxSteps ?? 200_000;
  const denseInterval = options.denseSampleIntervalS ?? 0;

  if (!(rtol > 0) || !(atol > 0)) throw new RangeError('Tolerances rtol and atol must be positive.');
  if (denseInterval < 0 || !Number.isFinite(denseInterval)) {
    throw new RangeError('denseSampleIntervalS must be finite and non-negative.');
  }

  const y = Float64Array.from([r0[0], r0[1], r0[2], v0[0], v0[1], v0[2]]);
  const samples: TrajectoryPoint[] = [snapshot(t0, y)];
  const span = tEnd - t0;
  if (span === 0) {
    return { t: t0, r: r0, v: v0, steps: 0, rejectedSteps: 0, evaluations: 0, samples };
  }

  const dir = span > 0 ? 1 : -1;
  const initialMag = options.initialStepS ?? Math.min(Math.abs(span), 10);
  let h = dir * Math.min(Math.abs(span), Math.min(maxStepS, Math.max(minStepS, initialMag)));
  // Step in elapsed seconds from 0 to span; only force evaluations and published samples add back t0.
  // Stepping directly in absolute epoch loses precision on sub-millisecond spans when |t0| ~ 1e9 s.
  const atElapsed: AccelFn = (elapsed, r, v) => accel(t0 + elapsed, r, v);
  let t = 0;
  let nextSampleT = denseInterval > 0 ? dir * denseInterval : Number.POSITIVE_INFINITY;

  const k1 = new Float64Array(6);
  const k2 = new Float64Array(6);
  const k3 = new Float64Array(6);
  const k4 = new Float64Array(6);
  const k5 = new Float64Array(6);
  const k6 = new Float64Array(6);
  const k7 = new Float64Array(6);
  const yTmp = new Float64Array(6);
  const yNext = new Float64Array(6);

  evalRhs(atElapsed, t, y, k1);
  let evaluations = 1;
  let accepted = 0;
  let rejected = 0;
  let prevErr = 1e-4;

  while ((span - t) * dir > 0) {
    if (accepted + rejected >= maxSteps) {
      throw new Error(`DOPRI5 exceeded maxSteps (${maxSteps}) at t=${t0 + t}.`);
    }
    const remaining = span - t;
    const isFinalStep = Math.abs(h) >= Math.abs(remaining);
    if (isFinalStep) h = remaining;

    for (let i = 0; i < 6; i++) yTmp[i] = y[i] + h * DP_A21 * k1[i];
    evalRhs(atElapsed, t + 0.2 * h, yTmp, k2);

    for (let i = 0; i < 6; i++) yTmp[i] = y[i] + h * (DP_A31 * k1[i] + DP_A32 * k2[i]);
    evalRhs(atElapsed, t + 0.3 * h, yTmp, k3);

    for (let i = 0; i < 6; i++) yTmp[i] = y[i] + h * (DP_A41 * k1[i] + DP_A42 * k2[i] + DP_A43 * k3[i]);
    evalRhs(atElapsed, t + 0.8 * h, yTmp, k4);

    for (let i = 0; i < 6; i++) {
      yTmp[i] = y[i] + h * (DP_A51 * k1[i] + DP_A52 * k2[i] + DP_A53 * k3[i] + DP_A54 * k4[i]);
    }
    evalRhs(atElapsed, t + (8 / 9) * h, yTmp, k5);

    for (let i = 0; i < 6; i++) {
      yTmp[i] = y[i] + h * (DP_A61 * k1[i] + DP_A62 * k2[i] + DP_A63 * k3[i] + DP_A64 * k4[i] + DP_A65 * k5[i]);
    }
    evalRhs(atElapsed, t + h, yTmp, k6);

    for (let i = 0; i < 6; i++) {
      yNext[i] = y[i] + h * (DP_B1 * k1[i] + DP_B3 * k3[i] + DP_B4 * k4[i] + DP_B5 * k5[i] + DP_B6 * k6[i]);
    }
    evalRhs(atElapsed, t + h, yNext, k7);
    evaluations += 6;

    let errSq = 0;
    for (let i = 0; i < 6; i++) {
      const ei = h * (DP_E1 * k1[i] + DP_E3 * k3[i] + DP_E4 * k4[i] + DP_E5 * k5[i] + DP_E6 * k6[i] + DP_E7 * k7[i]);
      const scale = atol + rtol * Math.max(Math.abs(y[i]), Math.abs(yNext[i]));
      const ratio = ei / scale;
      errSq += ratio * ratio;
    }
    const err = Math.sqrt(errSq / 6);

    if (!Number.isFinite(err)) {
      throw new Error(`DOPRI5 encountered non-finite error estimate at t=${t0 + t}.`);
    }

    if (err <= 1) {
      const tNext = isFinalStep ? span : t + h;

      // Dense-output 4th-order interpolation for every requested sample in (t, tNext].
      // Checking (t0 + nextSampleT - tEnd) * dir < 0 avoids emitting a duplicate endpoint sample
      // even when nextSampleT lies within half an ULP of tEnd at large epochs.
      if (denseInterval > 0) {
        while ((tNext - nextSampleT) * dir >= 0 && (t0 + nextSampleT - tEnd) * dir < 0) {
          const theta = (nextSampleT - t) / h;
          const theta1 = 1 - theta;
          const interp = new Float64Array(6);
          for (let i = 0; i < 6; i++) {
            const c0 = y[i];
            const c1 = yNext[i] - y[i];
            const c2 = h * k1[i] - c1;
            const c3 = c1 - h * k7[i] - c2;
            const c4 =
              h * (DP_D1 * k1[i] + DP_D3 * k3[i] + DP_D4 * k4[i] + DP_D5 * k5[i] + DP_D6 * k6[i] + DP_D7 * k7[i]);
            interp[i] = c0 + theta * (c1 + theta1 * (c2 + theta * (c3 + theta1 * c4)));
          }
          samples.push(snapshot(t0 + nextSampleT, interp));
          // Recompute from sample count rather than += to avoid cumulative rounding drift.
          nextSampleT = samples.length * dir * denseInterval;
        }
      }

      t = tNext;
      y.set(yNext);
      k1.set(k7); // FSAL reuse
      accepted += 1;

      // Hairer-Nørsett-Wanner PI step controller (alpha = 0.7/5 = 0.14, beta = 0.4/5 = 0.08)
      const fac = Math.min(5, Math.max(0.2, 0.9 * Math.max(err, 1e-16) ** -0.14 * Math.max(prevErr, 1e-4) ** 0.06));
      prevErr = Math.max(err, 1e-4);
      const nextMag = Math.min(maxStepS, Math.max(minStepS, Math.abs(h) * fac));
      h = dir * nextMag;
    } else {
      rejected += 1;
      const fac = Math.max(0.2, 0.9 * err ** -0.2);
      const nextMag = Math.abs(h) * fac;
      if (nextMag < minStepS) {
        throw new Error(`DOPRI5 step size underflow (${nextMag} s < ${minStepS} s) at t=${t0 + t}.`);
      }
      h = dir * nextMag;
    }
  }

  const end = snapshot(tEnd, y);
  samples.push(end);
  return { t: end.t, r: end.r, v: end.v, steps: accepted, rejectedSteps: rejected, evaluations, samples };
}

// Yoshida 6th-order symplectic composition coefficients (Yoshida 1990, Phys. Lett. A 150, Solution A, 7 stages)
const Y6_W1 = -1.17767998417887;
const Y6_W2 = 0.235573213359357;
const Y6_W3 = 0.7845136104775573;
const Y6_W0 = 1 - 2 * (Y6_W1 + Y6_W2 + Y6_W3);
const Y6_D: readonly number[] = [Y6_W3, Y6_W2, Y6_W1, Y6_W0, Y6_W1, Y6_W2, Y6_W3];
const Y6_C: readonly number[] = [
  0.5 * Y6_D[0],
  0.5 * (Y6_D[0] + Y6_D[1]),
  0.5 * (Y6_D[1] + Y6_D[2]),
  0.5 * (Y6_D[2] + Y6_D[3]),
  0.5 * (Y6_D[3] + Y6_D[4]),
  0.5 * (Y6_D[4] + Y6_D[5]),
  0.5 * (Y6_D[5] + Y6_D[6]),
  0.5 * Y6_D[6],
];

/**
 * 6th-order Symplectic Yoshida integrator (7-stage palindrome composition, Kahan-compensated).
 * Preserves a shadow Hamiltonian to O(h^6) with zero secular energy drift and exact time reversibility.
 */
export function integrateYoshida6(
  accel: AccelFn,
  t0: number,
  r0: Vec3,
  v0: Vec3,
  tEnd: number,
  options: FixedStepOptions,
): IntegrationResult {
  validateFixedStep(options.stepS);
  const span = tEnd - t0;
  const state = Float64Array.from([r0[0], r0[1], r0[2], v0[0], v0[1], v0[2]]);
  const comp = new Float64Array(6);
  const samples: TrajectoryPoint[] = [snapshot(t0, state)];
  if (span === 0) {
    return { t: t0, r: r0, v: v0, steps: 0, rejectedSteps: 0, evaluations: 0, samples };
  }

  const count = Math.max(1, Math.ceil(Math.abs(span) / options.stepS));
  const dt = span / count;
  const sampleEvery = options.sampleEvery ?? 0;
  let evaluations = 0;

  for (let step = 0; step < count; step++) {
    // Accumulate substage drifts in elapsed seconds so small dt near large t0 never drops mantissa bits.
    let elapsedSub = step * dt;
    for (let s = 0; s < 7; s++) {
      const c = Y6_C[s] * dt;
      kahanAdd3(state, comp, 0, c * state[3], c * state[4], c * state[5]);
      elapsedSub += c;
      const a = accel(t0 + elapsedSub, [state[0], state[1], state[2]], [state[3], state[4], state[5]]);
      evaluations += 1;
      const d = Y6_D[s] * dt;
      kahanAdd3(state, comp, 3, d * a[0], d * a[1], d * a[2]);
    }
    const cEnd = Y6_C[7] * dt;
    kahanAdd3(state, comp, 0, cEnd * state[3], cEnd * state[4], cEnd * state[5]);

    if (sampleEvery > 0 && (step + 1) % sampleEvery === 0 && step + 1 < count) {
      samples.push(snapshot(t0 + (step + 1) * dt, state));
    }
  }

  const end = snapshot(tEnd, state);
  samples.push(end);
  return { t: end.t, r: end.r, v: end.v, steps: count, rejectedSteps: 0, evaluations, samples };
}

// NASA Fehlberg RK7(8) 13-stage exact rational Butcher tableau (NASA TR R-287, 1968).
// Uses 8th-order local extrapolation (b8) with embedded 7th-order error estimate (b8 - b7).
const RK78_C: readonly number[] = [0, 2 / 27, 1 / 9, 1 / 6, 5 / 12, 1 / 2, 5 / 6, 1 / 6, 2 / 3, 1 / 3, 1, 0, 1];
const RK78_A: readonly (readonly number[])[] = [
  [],
  [2 / 27],
  [1 / 36, 1 / 12],
  [1 / 24, 0, 1 / 8],
  [5 / 12, 0, -25 / 16, 25 / 16],
  [1 / 20, 0, 0, 1 / 4, 1 / 5],
  [-25 / 108, 0, 0, 125 / 108, -65 / 27, 125 / 54],
  [31 / 300, 0, 0, 0, 61 / 225, -2 / 9, 13 / 900],
  [2, 0, 0, -53 / 6, 704 / 45, -107 / 9, 67 / 90, 3],
  [-91 / 108, 0, 0, 23 / 108, -976 / 135, 311 / 54, -19 / 60, 17 / 6, -1 / 12],
  [2383 / 4100, 0, 0, -341 / 164, 4496 / 1025, -301 / 82, 2133 / 4100, 45 / 82, 45 / 164, 18 / 41],
  [3 / 205, 0, 0, 0, 0, -6 / 41, -3 / 205, -3 / 41, 3 / 41, 6 / 41, 0],
  [-1777 / 4100, 0, 0, -341 / 164, 4496 / 1025, -289 / 82, 2193 / 4100, 51 / 82, 33 / 164, 12 / 41, 0, 1],
];
const RK78_B8: readonly number[] = [0, 0, 0, 0, 0, 34 / 105, 9 / 35, 9 / 35, 9 / 280, 9 / 280, 0, 41 / 840, 41 / 840];
const RK78_ERR_COEFF = 41 / 840;

function rk78SingleStep(
  accel: AccelFn,
  t: number,
  y: Float64Array,
  h: number,
  stages: readonly Float64Array[],
  yTmp: Float64Array,
  yNext: Float64Array,
  errVec: Float64Array,
): void {
  evalRhs(accel, t, y, stages[0]);
  for (let s = 1; s < 13; s++) {
    const row = RK78_A[s];
    for (let j = 0; j < 6; j++) {
      let sum = 0;
      for (let m = 0; m < row.length; m++) {
        const coeff = row[m];
        if (coeff !== 0) sum += coeff * stages[m][j];
      }
      yTmp[j] = y[j] + h * sum;
    }
    evalRhs(accel, t + RK78_C[s] * h, yTmp, stages[s]);
  }
  for (let j = 0; j < 6; j++) {
    const k5 = stages[5][j];
    const k6 = stages[6][j];
    const k7 = stages[7][j];
    const k8 = stages[8][j];
    const k9 = stages[9][j];
    const k11 = stages[11][j];
    const k12 = stages[12][j];
    yNext[j] =
      y[j] +
      h *
        (RK78_B8[5] * k5 +
          RK78_B8[6] * k6 +
          RK78_B8[7] * k7 +
          RK78_B8[8] * k8 +
          RK78_B8[9] * k9 +
          RK78_B8[11] * k11 +
          RK78_B8[12] * k12);
    errVec[j] = h * RK78_ERR_COEFF * (k11 + k12 - stages[0][j] - stages[10][j]);
  }
}

/** Fixed-step 8th-order Fehlberg RK7(8) (primarily for empirical O(h^8) convergence verification). */
export function integrateRk78Fixed(
  accel: AccelFn,
  t0: number,
  r0: Vec3,
  v0: Vec3,
  tEnd: number,
  options: FixedStepOptions,
): IntegrationResult {
  validateFixedStep(options.stepS);
  const span = tEnd - t0;
  const y = Float64Array.from([r0[0], r0[1], r0[2], v0[0], v0[1], v0[2]]);
  const samples: TrajectoryPoint[] = [snapshot(t0, y)];
  if (span === 0) {
    return { t: t0, r: r0, v: v0, steps: 0, rejectedSteps: 0, evaluations: 0, samples };
  }

  const count = Math.max(1, Math.ceil(Math.abs(span) / options.stepS));
  const dt = span / count;
  const sampleEvery = options.sampleEvery ?? 0;
  const stages = Array.from({ length: 13 }, () => new Float64Array(6));
  const yTmp = new Float64Array(6);
  const yNext = new Float64Array(6);
  const errVec = new Float64Array(6);

  const atElapsed: AccelFn = (elapsed, r, v) => accel(t0 + elapsed, r, v);
  for (let step = 0; step < count; step++) {
    rk78SingleStep(atElapsed, step * dt, y, dt, stages, yTmp, yNext, errVec);
    y.set(yNext);
    if (sampleEvery > 0 && (step + 1) % sampleEvery === 0 && step + 1 < count) {
      samples.push(snapshot(t0 + (step + 1) * dt, y));
    }
  }

  const end = snapshot(tEnd, y);
  samples.push(end);
  return { t: end.t, r: end.r, v: end.v, steps: count, rejectedSteps: 0, evaluations: count * 13, samples };
}

/**
 * Adaptive 8th-order NASA Fehlberg RK7(8) integrator (13 stages, exact rational coefficients).
 * Supports both forward and backward integration, velocity-dependent forces (drag, 1PN relativity),
 * and full-order uniform sampling for scientific benchmarks.
 */
export function integrateRk78(
  accel: AccelFn,
  t0: number,
  r0: Vec3,
  v0: Vec3,
  tEnd: number,
  options: Rk78Options = {},
): IntegrationResult {
  const rtol = options.rtol ?? 1e-13;
  const atol = options.atol ?? 1e-13;
  const minStepS = options.minStepS ?? 1e-6;
  const maxStepS = options.maxStepS ?? Number.POSITIVE_INFINITY;
  const maxSteps = options.maxSteps ?? 200_000;
  const sampleInterval = options.sampleIntervalS ?? options.denseSampleIntervalS ?? 0;

  if (!(rtol > 0) || !(atol > 0)) {
    throw new RangeError('RK7(8) rtol and atol must be positive.');
  }
  if (sampleInterval < 0 || !Number.isFinite(sampleInterval)) {
    throw new RangeError('RK7(8) sampleIntervalS must be finite and non-negative.');
  }

  const span = tEnd - t0;
  const y = Float64Array.from([r0[0], r0[1], r0[2], v0[0], v0[1], v0[2]]);
  const samples: TrajectoryPoint[] = [snapshot(t0, y)];
  if (span === 0) {
    return { t: t0, r: r0, v: v0, steps: 0, rejectedSteps: 0, evaluations: 0, samples };
  }

  const dir = span > 0 ? 1 : -1;
  const initialMag = options.initialStepS ?? Math.min(Math.abs(span), 60);
  let h = dir * Math.min(Math.abs(span), Math.min(maxStepS, Math.max(minStepS, initialMag)));
  // Step in elapsed seconds from 0 to span; only force evaluations and published samples add back t0.
  const atElapsed: AccelFn = (elapsed, r, v) => accel(t0 + elapsed, r, v);
  let t = 0;
  let nextSampleT = sampleInterval > 0 ? dir * sampleInterval : Number.POSITIVE_INFINITY;

  const stages = Array.from({ length: 13 }, () => new Float64Array(6));
  const yTmp = new Float64Array(6);
  const yNext = new Float64Array(6);
  const errVec = new Float64Array(6);
  let evaluations = 0;
  let accepted = 0;
  let rejected = 0;

  while ((span - t) * dir > 0) {
    if (accepted + rejected >= maxSteps) {
      throw new Error(`RK7(8) exceeded maxSteps (${maxSteps}) at t=${t0 + t}.`);
    }

    const remaining = span - t;
    let hTry = h;
    let clampedToEnd = false;
    let clampedToSample = false;

    if (sampleInterval > 0 && (nextSampleT - t) * dir > 0 && (t0 + nextSampleT - tEnd) * dir < 0) {
      const toSample = nextSampleT - t;
      if (Math.abs(hTry) >= Math.abs(toSample)) {
        hTry = toSample;
        clampedToSample = true;
      }
    }
    if (Math.abs(hTry) >= Math.abs(remaining)) {
      hTry = remaining;
      clampedToEnd = true;
      clampedToSample = false;
    }

    rk78SingleStep(atElapsed, t, y, hTry, stages, yTmp, yNext, errVec);
    evaluations += 13;

    let errSq = 0;
    for (let j = 0; j < 6; j++) {
      const scale = atol + rtol * Math.max(Math.abs(y[j]), Math.abs(yNext[j]));
      const ratio = errVec[j] / scale;
      errSq += ratio * ratio;
    }
    const err = Math.sqrt(errSq / 6);
    if (!Number.isFinite(err)) {
      throw new Error(`RK7(8) encountered non-finite error estimate at t=${t0 + t}.`);
    }

    if (err <= 1) {
      t = clampedToEnd ? span : clampedToSample ? nextSampleT : t + hTry;
      y.set(yNext);
      accepted += 1;

      if (clampedToSample) {
        samples.push(snapshot(t0 + nextSampleT, y));
        nextSampleT = samples.length * dir * sampleInterval;
      }
      if (!clampedToSample && !clampedToEnd) {
        const fac = err === 0 ? 4 : Math.min(4, Math.max(0.2, 0.9 * err ** (-1 / 8)));
        const nextMag = Math.min(maxStepS, Math.max(minStepS, Math.abs(hTry) * fac));
        h = dir * nextMag;
      }
    } else {
      rejected += 1;
      const fac = Math.max(0.1, Math.min(0.5, 0.9 * err ** (-1 / 8)));
      const nextMag = Math.abs(hTry) * fac;
      if (nextMag < minStepS) {
        throw new Error(`RK7(8) step size underflow (${nextMag} s < ${minStepS} s) at t=${t0 + t}.`);
      }
      h = dir * nextMag;
    }
  }

  const end = snapshot(tEnd, y);
  samples.push(end);
  return { t: end.t, r: end.r, v: end.v, steps: accepted, rejectedSteps: rejected, evaluations, samples };
}
