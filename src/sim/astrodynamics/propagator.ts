// High-level 6-DOF spacecraft state propagator with pluggable force models,
// selectable numerical integrators, and physical telemetry diagnostics.

import {
  type BodyGravityParams,
  IDENTITY_QUAT,
  norm3,
  normalizeQuat,
  POLE_Z,
  type Quat,
  type Vec3,
  ZERO3,
} from './constants';
import { type ClassicalElements, orbitalInvariants, rvToCoe } from './elements';
import {
  type AtmosphereModel,
  atmosphericDrag,
  composeForces,
  ellipsoidalAltitude,
  type ForceModel,
  j2Gravity,
  j2Potential,
  pointMassGravity,
  relativity1PN,
  solarRadiationPressure,
  type SpacecraftProps,
  thirdBodyGravity,
} from './forces';
import {
  type CompiledGravityField,
  sphericalHarmonicGravity,
  sphericalHarmonicPotential,
} from './gravityHarmonics';
import {
  type Dopri5Options,
  type IntegrationResult,
  integrateDopri5,
  integrateRK4,
  integrateRk78,
  integrateVelocityVerlet,
  integrateYoshida4,
  integrateYoshida6,
  type Rk78Options,
} from './integrators';

export type IntegratorKind = 'dopri5' | 'rk78' | 'yoshida6' | 'yoshida4' | 'verlet' | 'rk4';

/**
 * Full 6-DOF spacecraft state vector x = [r, v, q, omega, m] in SI units.
 * Translational dynamics (r, v) are integrated with float64 ODE solvers; attitude kinematics (q, omega)
 * propagate cleanly alongside and remain ready for gravity-gradient / aerodynamic torque extensions.
 */
export interface SpacecraftState {
  /** Epoch time, s. */
  readonly t: number;
  /** Inertial position relative to central body, m. */
  readonly r: Vec3;
  /** Inertial velocity relative to central body, m/s. */
  readonly v: Vec3;
  /** Attitude quaternion [x, y, z, w] (body -> inertial). */
  readonly q: Quat;
  /** Body-frame angular velocity, rad/s. */
  readonly omega: Vec3;
  /** Spacecraft mass, kg. */
  readonly massKg: number;
}

export interface ThirdBodySpec {
  readonly mu: number;
  readonly positionAt: (t: number) => Vec3;
}

export interface PropagatorForceConfig {
  /** Central body physical constants (mu, R_eq, flattening, J2, spinRate). */
  readonly centralBody: BodyGravityParams;
  /** Central body north-pole unit vector in the integration frame (default: [0, 0, 1]). */
  readonly pole?: Vec3;
  /** Include J2 oblateness perturbation (default: false; ignored when harmonicField is set). */
  readonly includeJ2?: boolean;
  /** Optional compiled spherical-harmonic gravity field (e.g. EGM2008 4x4); replaces point-mass + J2 when includeCentral is true. */
  readonly harmonicField?: CompiledGravityField;
  /** Initial body rotation angle at t = 0 for rotating spherical harmonics, rad (default: 0). */
  readonly harmonicTheta0Rad?: number;
  /** Include 1PN General Relativity Schwarzschild correction (default: false). */
  readonly includeRelativity1PN?: boolean;
  /** Optional third-body gravitational perturbers (Battin stable formulation). */
  readonly thirdBodies?: readonly ThirdBodySpec[];
  /** Optional atmosphere density model for relative-wind aerodynamic drag. */
  readonly atmosphere?: AtmosphereModel;
  /** Optional Sun position provider (relative to central body, m) for solar radiation pressure. */
  readonly sunPositionAt?: (t: number) => Vec3;
  /** Enable conical shadow eclipse for SRP (default: true when sunPositionAt is set). */
  readonly srpShadow?: boolean;
  /** Additional custom force models. */
  readonly extraForces?: readonly ForceModel[];
}

export interface PropagateOptions {
  readonly forces: PropagatorForceConfig;
  readonly spacecraft: SpacecraftProps;
  readonly integrator?: IntegratorKind;
  /** Fixed step size for rk4 / verlet / yoshida4, s (default: 10). */
  readonly stepS?: number;
  /** Sample every N steps for fixed-step integrators (default: 1). */
  readonly sampleEvery?: number;
  /** Options forwarded to DOPRI5 adaptive integrator. */
  readonly dopri5?: Dopri5Options;
  /** Options forwarded to Fehlberg RK7(8) adaptive 8th-order integrator. */
  readonly rk78?: Rk78Options;
}

export interface TelemetrySample {
  readonly state: SpacecraftState;
  /** Specific mechanical energy (includes U_J2 when includeJ2 is enabled), m^2/s^2. */
  readonly specificEnergy: number;
  /** Relative mechanical energy drift (E - E0) / |E0|. */
  readonly relativeEnergyDrift: number;
  /** Specific angular momentum magnitude |r x v|, m^2/s. */
  readonly angularMomentumMag: number;
  /** Polar angular momentum (r x v) . pole, conserved under central + J2. */
  readonly axialAngularMomentum: number;
  /** Geodetic ellipsoidal altitude above central body, m. */
  readonly altitudeM: number;
  /** Instantaneous atmospheric drag acceleration magnitude, m/s^2. */
  readonly dragAccelMag: number;
  /** Osculating two-body classical elements (in equatorial frame when pole = [0, 0, 1]). */
  readonly elements: ClassicalElements;
}

export interface PropagationResult {
  readonly integrator: IntegratorKind;
  readonly finalState: SpacecraftState;
  readonly telemetry: readonly TelemetrySample[];
  readonly maxRelativeEnergyDrift: number;
  readonly steps: number;
  readonly rejectedSteps: number;
  readonly evaluations: number;
}

/** Propagate attitude quaternion q(t + dt) for constant body angular velocity omega (exact exponential map). */
function propagateConstantAttitude(q0: Quat, omega: Vec3, dt: number): Quat {
  const wMag = norm3(omega);
  if (wMag === 0 || dt === 0) return normalizeQuat(q0);
  const halfAngle = 0.5 * wMag * dt;
  const s = Math.sin(halfAngle) / wMag;
  const dq: Quat = [omega[0] * s, omega[1] * s, omega[2] * s, Math.cos(halfAngle)];
  // Quaternion product q0 * dq
  const [x1, y1, z1, w1] = q0;
  const [x2, y2, z2, w2] = dq;
  return normalizeQuat([
    w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2,
    w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2,
    w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2,
    w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2,
  ]);
}

/**
 * Propagate a spacecraft state forward (or backward) by `durationS` seconds under the configured
 * force models and numerical integrator, returning full state and physical conservation telemetry.
 */
export function propagateOrbit(
  initial: Pick<SpacecraftState, 't' | 'r' | 'v'> & Partial<Pick<SpacecraftState, 'q' | 'omega' | 'massKg'>>,
  durationS: number,
  options: PropagateOptions,
): PropagationResult {
  const { forces, spacecraft } = options;
  const { centralBody } = forces;
  const pole = forces.pole ?? POLE_Z;
  const integrator: IntegratorKind = options.integrator ?? 'dopri5';
  const q0 = normalizeQuat(initial.q ?? IDENTITY_QUAT);
  const omega0 = initial.omega ?? ZERO3;
  const massKg = initial.massKg ?? spacecraft.massKg;
  const props: SpacecraftProps = { ...spacecraft, massKg };

  const forceModels: ForceModel[] = [];
  const harmonicField = forces.harmonicField;
  const harmonicOpts = { theta0Rad: forces.harmonicTheta0Rad ?? 0, pole };
  if (harmonicField) {
    if (!harmonicField.includeCentral) {
      forceModels.push(pointMassGravity(centralBody.mu));
    }
    forceModels.push(sphericalHarmonicGravity(harmonicField, harmonicOpts));
  } else {
    forceModels.push(pointMassGravity(centralBody.mu));
    if (forces.includeJ2 && centralBody.j2 !== 0) {
      forceModels.push(j2Gravity(centralBody.mu, centralBody.radiusEq, centralBody.j2, pole));
    }
  }
  if (forces.includeRelativity1PN) {
    forceModels.push(relativity1PN(centralBody.mu));
  }
  for (const tb of forces.thirdBodies ?? []) {
    forceModels.push(thirdBodyGravity(tb.mu, tb.positionAt));
  }
  const dragModel = forces.atmosphere
    ? atmosphericDrag(forces.atmosphere, centralBody.radiusEq, centralBody.flattening, centralBody.spinRateRadS, pole)
    : null;
  if (dragModel) forceModels.push(dragModel);

  if (forces.sunPositionAt) {
    const occultRadius = forces.srpShadow === false ? 0 : centralBody.radiusEq;
    forceModels.push(solarRadiationPressure(forces.sunPositionAt, occultRadius));
  }
  for (const extra of forces.extraForces ?? []) {
    forceModels.push(extra);
  }

  const totalForce = composeForces(...forceModels);
  const accel = (t: number, r: Vec3, v: Vec3) => totalForce(t, r, v, props);
  const tEnd = initial.t + durationS;

  let raw: IntegrationResult;
  switch (integrator) {
    case 'dopri5':
      raw = integrateDopri5(accel, initial.t, initial.r, initial.v, tEnd, options.dopri5);
      break;
    case 'rk78':
      raw = integrateRk78(accel, initial.t, initial.r, initial.v, tEnd, options.rk78);
      break;
    case 'yoshida6':
      raw = integrateYoshida6(accel, initial.t, initial.r, initial.v, tEnd, {
        stepS: options.stepS ?? 10,
        sampleEvery: options.sampleEvery ?? 0,
      });
      break;
    case 'yoshida4':
      raw = integrateYoshida4(accel, initial.t, initial.r, initial.v, tEnd, {
        stepS: options.stepS ?? 10,
        sampleEvery: options.sampleEvery ?? 0,
      });
      break;
    case 'verlet':
      raw = integrateVelocityVerlet(accel, initial.t, initial.r, initial.v, tEnd, {
        stepS: options.stepS ?? 10,
        sampleEvery: options.sampleEvery ?? 0,
      });
      break;
    case 'rk4':
      raw = integrateRK4(accel, initial.t, initial.r, initial.v, tEnd, {
        stepS: options.stepS ?? 10,
        sampleEvery: options.sampleEvery ?? 0,
      });
      break;
  }

  const computeEnergy = (t: number, r: Vec3, v: Vec3): number => {
    if (harmonicField) {
      const kinetic = 0.5 * (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
      const pot = sphericalHarmonicPotential(r, t, harmonicField, harmonicOpts);
      return harmonicField.includeCentral ? kinetic + pot : kinetic - centralBody.mu / norm3(r) + pot;
    }
    const base = orbitalInvariants(r, v, centralBody.mu, pole).specificEnergy;
    return forces.includeJ2 && centralBody.j2 !== 0
      ? base + j2Potential(r, centralBody.mu, centralBody.radiusEq, centralBody.j2, pole)
      : base;
  };

  const e0 = computeEnergy(initial.t, initial.r, initial.v);
  const eScale = Math.max(Math.abs(e0), 1e-12);
  let maxRelativeEnergyDrift = 0;

  const telemetry: TelemetrySample[] = raw.samples.map((pt) => {
    const inv = orbitalInvariants(pt.r, pt.v, centralBody.mu, pole);
    const specificEnergy = computeEnergy(pt.t, pt.r, pt.v);
    const relativeEnergyDrift = (specificEnergy - e0) / eScale;
    const absDrift = Math.abs(relativeEnergyDrift);
    if (absDrift > maxRelativeEnergyDrift) maxRelativeEnergyDrift = absDrift;

    const dragAccelMag = dragModel ? norm3(dragModel(pt.t, pt.r, pt.v, props)) : 0;
    const altitudeM = ellipsoidalAltitude(pt.r, centralBody.radiusEq, centralBody.flattening, pole);
    const state: SpacecraftState = {
      t: pt.t,
      r: pt.r,
      v: pt.v,
      q: propagateConstantAttitude(q0, omega0, pt.t - initial.t),
      omega: omega0,
      massKg,
    };
    return {
      state,
      specificEnergy,
      relativeEnergyDrift,
      angularMomentumMag: inv.angularMomentumMag,
      axialAngularMomentum: inv.axialAngularMomentum,
      altitudeM,
      dragAccelMag,
      elements: rvToCoe(pt.r, pt.v, centralBody.mu),
    };
  });

  const finalState = telemetry[telemetry.length - 1].state;
  return {
    integrator,
    finalState,
    telemetry,
    maxRelativeEnergyDrift,
    steps: raw.steps,
    rejectedSteps: raw.rejectedSteps,
    evaluations: raw.evaluations,
  };
}
