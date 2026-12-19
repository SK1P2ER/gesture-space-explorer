// Coupled mutual N-body gravitational integrator for planetary systems and test particles.
// Pure float64 SI math (m, s, m^3/s^2) — zero Three.js or DOM imports, honoring the
// simulation/scene boundary in docs/physics-bridge.md.
//
// Design highlights:
// - Barycentric (center-of-mass) inertial integration so total linear momentum P = 0 is exact,
//   with optional heliocentric output translation for direct alignment with SolarSystem rendering.
// - Pairwise symmetric O(N^2 / 2) force kernel guaranteeing discrete Newton's 3rd-law balance
//   for massive bodies (mu > 0) while supporting massless test particles (mu = 0) at zero back-reaction.
// - Symplectic Drift-Kick-Drift (DKD) compositions (Velocity-Verlet 2nd, Yoshida-4 4th, Yoshida-6 6th)
//   with Kahan compensated summation on flat Float64Array buffers (zero inner-loop allocations) and
//   elapsed-time stepping for large-epoch invariance.
// - Mu-scaled energy and angular momentum invariants (avoiding the ~22 ppm uncertainty in G).

import { BODY_GRAVITY, DAY_S, norm3, SOLAR_RADIUS_M, sub3, type Vec3 } from './constants';
import { findOrbitingBody, planetStateSI } from './jplState';

export type NBodyIntegratorKind = 'verlet' | 'yoshida4' | 'yoshida6';
export type NBodyOutputFrame = 'barycentric' | 'heliocentric';

export interface NBodyBodyInit {
  readonly id: string;
  /** Standard gravitational parameter GM, m^3/s^2 (0 for massless test particles). */
  readonly mu: number;
  /** Initial inertial position, m. */
  readonly r: Vec3;
  /** Initial inertial velocity, m/s. */
  readonly v: Vec3;
}

export interface NBodySimulationOptions {
  /** Symplectic integrator order (default: 'yoshida6'). */
  readonly integrator?: NBodyIntegratorKind;
  /** Fixed time step magnitude, s (> 0). Sign is derived from tEnd - t0 (forward or backward). */
  readonly stepS: number;
  /** Record a trajectory snapshot every N steps (default: 0 = initial & final only). */
  readonly sampleEvery?: number;
  /** Optional gravitational softening length epsilon, m (default: 0 = exact Newtonian). */
  readonly softeningM?: number;
  /** Shift initial states into the zero-momentum barycentric frame before integrating (default: true). */
  readonly shiftToBarycenter?: boolean;
  /** Frame used for published snapshot positions & velocities (default: 'barycentric'). */
  readonly outputFrame?: NBodyOutputFrame;
  /** Reference body index subtracted when outputFrame === 'heliocentric' (default: 0). */
  readonly referenceBodyIndex?: number;
}

export interface NBodyBodyState {
  readonly id: string;
  readonly mu: number;
  readonly r: Vec3;
  readonly v: Vec3;
}

export interface NBodyInvariants {
  /** Mu-scaled total mechanical energy sum(0.5*mu_i*v_i^2) - sum_{i<j}(mu_i*mu_j/r_ij), m^5/s^4. */
  readonly scaledEnergy: number;
  /** Relative mechanical energy drift |E(t) - E(t0)| / |E(t0)| (0 if E(t0) === 0). */
  readonly relativeEnergyDrift: number;
  /** Mu-scaled total angular momentum sum(mu_i * (r_i x v_i)), m^5/s^3. */
  readonly scaledAngularMomentum: Vec3;
  /** Relative angular momentum drift |L(t) - L(t0)| / |L(t0)| (0 if |L(t0)| === 0). */
  readonly relativeAngularMomentumDrift: number;
  /** Center-of-mass (barycenter) position in the integration frame, m. */
  readonly barycenterPosM: Vec3;
  /** Center-of-mass drift |r_bary(t) - r_bary(t0)|, m. */
  readonly barycenterDriftM: number;
  /** Reference body (index 0, e.g. Sun) distance from system barycenter, m. */
  readonly centralReflexOffsetM: number;
}

export interface NBodySnapshot {
  readonly t: number;
  readonly bodies: readonly NBodyBodyState[];
  readonly invariants: NBodyInvariants;
}

export interface NBodySimulationResult {
  readonly integrator: NBodyIntegratorKind;
  readonly outputFrame: NBodyOutputFrame;
  readonly t0: number;
  readonly tEnd: number;
  readonly steps: number;
  readonly forceEvaluations: number;
  /** Initial barycenter offset subtracted when shiftToBarycenter is true, m. */
  readonly initialBarycenterOffsetM: Vec3;
  /** Initial barycenter velocity subtracted when shiftToBarycenter is true, m/s. */
  readonly initialBarycenterVelocityMs: Vec3;
  readonly initial: NBodySnapshot;
  readonly final: NBodySnapshot;
  readonly samples: readonly NBodySnapshot[];
  readonly maxRelativeEnergyDrift: number;
  readonly maxRelativeAngularMomentumDrift: number;
  readonly maxBarycenterDriftM: number;
  readonly maxCentralReflexOffsetM: number;
}

export type SolarSystemPlanetId =
  | 'mercury'
  | 'venus'
  | 'earth'
  | 'mars'
  | 'jupiter'
  | 'saturn'
  | 'uranus'
  | 'neptune';

export const SOLAR_SYSTEM_PLANETS: readonly SolarSystemPlanetId[] = [
  'mercury',
  'venus',
  'earth',
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
];

export interface SolarSystemNBodyOptions {
  /** Start epoch, Unix milliseconds. */
  readonly epochMs: number;
  /** Propagation duration, days (positive for forward, negative for backward). */
  readonly durationDays: number;
  /** Planets to include alongside the Sun (default: all 8 major planets). */
  readonly planetIds?: readonly SolarSystemPlanetId[];
  /** Optional extra massive bodies or massless test particles (spacecraft/asteroids) in heliocentric SI. */
  readonly extraBodies?: readonly NBodyBodyInit[];
  /** Symplectic integrator (default: 'yoshida6'). */
  readonly integrator?: NBodyIntegratorKind;
  /** Fixed step magnitude, s (default: 0.5 day = 43,200 s — resolves Mercury ~176 steps/orbit). */
  readonly stepS?: number;
  /** Number of evenly spaced snapshots requested across the span (default: 180). */
  readonly targetSamples?: number;
  /** Output coordinate frame (default: 'heliocentric' for direct 3D SolarSystem overlay alignment). */
  readonly outputFrame?: NBodyOutputFrame;
}

export interface SolarSystemNBodyResult {
  readonly epochMs: number;
  readonly durationDays: number;
  readonly simulation: NBodySimulationResult;
  /** Peak Sun reflex offset from the Solar System Barycenter, in solar radii. */
  readonly maxSunWobbleSolarRadii: number;
  /** Final 3D position difference (km) between coupled N-body and analytical 2-body Keplerian ephemeris per planet. */
  readonly planetDivergenceKm: Readonly<Record<string, number>>;
}

// Symplectic Drift-Kick-Drift (DKD) composition tableaux.
// Each method has m kicks (dCoeffs) interleaved with m + 1 drifts (cCoeffs).
interface SymplecticTableau {
  readonly c: readonly number[];
  readonly d: readonly number[];
}

const CBRT2 = 2 ** (1 / 3);
const Y4_W1 = 1 / (2 - CBRT2);
const Y4_W0 = -CBRT2 / (2 - CBRT2);

// Yoshida 1990 (Phys. Lett. A 150) 6th-order Solution A — shortest exact IEEE 754 float64 literals.
const Y6_W1 = -1.17767998417887;
const Y6_W2 = 0.235573213359357;
const Y6_W3 = 0.7845136104775573;
const Y6_W0 = 1 - 2 * (Y6_W1 + Y6_W2 + Y6_W3);
const Y6_D: readonly number[] = [Y6_W3, Y6_W2, Y6_W1, Y6_W0, Y6_W1, Y6_W2, Y6_W3];

const TABLEAUX: Record<NBodyIntegratorKind, SymplecticTableau> = {
  verlet: {
    c: [0.5, 0.5],
    d: [1],
  },
  yoshida4: {
    c: [0.5 * Y4_W1, 0.5 * (Y4_W1 + Y4_W0), 0.5 * (Y4_W1 + Y4_W0), 0.5 * Y4_W1],
    d: [Y4_W1, Y4_W0, Y4_W1],
  },
  yoshida6: {
    c: [
      0.5 * Y6_D[0],
      0.5 * (Y6_D[0] + Y6_D[1]),
      0.5 * (Y6_D[1] + Y6_D[2]),
      0.5 * (Y6_D[2] + Y6_D[3]),
      0.5 * (Y6_D[3] + Y6_D[4]),
      0.5 * (Y6_D[4] + Y6_D[5]),
      0.5 * (Y6_D[5] + Y6_D[6]),
      0.5 * Y6_D[6],
    ],
    d: Y6_D,
  },
};

/** Kahan-compensated in-place update: target[k] += scale * rate[k] for all 3*N components. */
function kahanAdvance(target: Float64Array, comp: Float64Array, rate: Float64Array, scale: number): void {
  const len = target.length;
  for (let k = 0; k < len; k++) {
    const y = scale * rate[k] - comp[k];
    const next = target[k] + y;
    comp[k] = next - target[k] - y;
    target[k] = next;
  }
}

/**
 * Compute pairwise symmetric Newtonian gravitational accelerations in-place on flat Float64Arrays.
 * Evaluates each unordered pair (i, j) once (O(N^2 / 2)) so discrete linear momentum is balanced
 * to machine precision; massless test particles (mu === 0) feel all massive bodies without back-reaction.
 */
export function computeNBodyAccelerations(
  pos: Float64Array,
  mus: Float64Array,
  acc: Float64Array,
  softeningSq = 0,
): void {
  const n = mus.length;
  acc.fill(0);
  for (let i = 0; i < n; i++) {
    const muI = mus[i];
    const i3 = i * 3;
    const xi = pos[i3];
    const yi = pos[i3 + 1];
    const zi = pos[i3 + 2];
    for (let j = i + 1; j < n; j++) {
      const muJ = mus[j];
      if (muI === 0 && muJ === 0) continue;
      const j3 = j * 3;
      const dx = pos[j3] - xi;
      const dy = pos[j3 + 1] - yi;
      const dz = pos[j3 + 2] - zi;
      const r2 = dx * dx + dy * dy + dz * dz + softeningSq;
      if (!(r2 > 0)) {
        throw new RangeError(`Coincident bodies (${i}, ${j}) encountered in N-body acceleration.`);
      }
      const invR = 1 / Math.sqrt(r2);
      const invR3 = invR / r2;
      if (muJ !== 0) {
        const sI = muJ * invR3;
        acc[i3] += sI * dx;
        acc[i3 + 1] += sI * dy;
        acc[i3 + 2] += sI * dz;
      }
      if (muI !== 0) {
        const sJ = muI * invR3;
        acc[j3] -= sJ * dx;
        acc[j3 + 1] -= sJ * dy;
        acc[j3 + 2] -= sJ * dz;
      }
    }
  }
}

/** Compute center-of-mass (barycenter) position and velocity weighted by GM (mu). */
export function computeBarycenter(
  pos: Float64Array,
  vel: Float64Array,
  mus: Float64Array,
): { readonly totalMu: number; readonly r: Vec3; readonly v: Vec3 } {
  let totalMu = 0;
  let rx = 0;
  let ry = 0;
  let rz = 0;
  let vx = 0;
  let vy = 0;
  let vz = 0;
  for (let i = 0; i < mus.length; i++) {
    const mu = mus[i];
    if (mu <= 0) continue;
    const i3 = i * 3;
    totalMu += mu;
    rx += mu * pos[i3];
    ry += mu * pos[i3 + 1];
    rz += mu * pos[i3 + 2];
    vx += mu * vel[i3];
    vy += mu * vel[i3 + 1];
    vz += mu * vel[i3 + 2];
  }
  if (!(totalMu > 0)) {
    return { totalMu: 0, r: [0, 0, 0], v: [0, 0, 0] };
  }
  const invMu = 1 / totalMu;
  return {
    totalMu,
    r: [rx * invMu, ry * invMu, rz * invMu],
    v: [vx * invMu, vy * invMu, vz * invMu],
  };
}

function measureRawInvariants(
  pos: Float64Array,
  vel: Float64Array,
  mus: Float64Array,
  softeningSq: number,
  refIndex: number,
): {
  readonly scaledEnergy: number;
  readonly scaledAngularMomentum: Vec3;
  readonly barycenterPosM: Vec3;
  readonly centralReflexOffsetM: number;
} {
  const n = mus.length;
  let kinetic = 0;
  let potential = 0;
  let lx = 0;
  let ly = 0;
  let lz = 0;

  for (let i = 0; i < n; i++) {
    const muI = mus[i];
    if (muI <= 0) continue;
    const i3 = i * 3;
    const xi = pos[i3];
    const yi = pos[i3 + 1];
    const zi = pos[i3 + 2];
    const vxi = vel[i3];
    const vyi = vel[i3 + 1];
    const vzi = vel[i3 + 2];

    kinetic += 0.5 * muI * (vxi * vxi + vyi * vyi + vzi * vzi);
    lx += muI * (yi * vzi - zi * vyi);
    ly += muI * (zi * vxi - xi * vzi);
    lz += muI * (xi * vyi - yi * vxi);

    for (let j = i + 1; j < n; j++) {
      const muJ = mus[j];
      if (muJ <= 0) continue;
      const j3 = j * 3;
      const dx = pos[j3] - xi;
      const dy = pos[j3 + 1] - yi;
      const dz = pos[j3 + 2] - zi;
      const r = Math.sqrt(dx * dx + dy * dy + dz * dz + softeningSq);
      potential -= (muI * muJ) / r;
    }
  }

  const bary = computeBarycenter(pos, vel, mus);
  const r3 = refIndex * 3;
  const centralReflexOffsetM = Math.hypot(
    pos[r3] - bary.r[0],
    pos[r3 + 1] - bary.r[1],
    pos[r3 + 2] - bary.r[2],
  );

  return {
    scaledEnergy: kinetic + potential,
    scaledAngularMomentum: [lx, ly, lz],
    barycenterPosM: bary.r,
    centralReflexOffsetM,
  };
}

/**
 * Propagate a coupled mutual N-body system from t0 to tEnd using a symplectic DKD integrator.
 * All internal stepping advances in elapsed seconds from t0 with Kahan summation, making the
 * numerical trajectory bit-for-bit epoch invariant at large Unix/J2000 timestamps.
 */
export function integrateNBody(
  initialBodies: readonly NBodyBodyInit[],
  t0: number,
  tEnd: number,
  options: NBodySimulationOptions,
): NBodySimulationResult {
  const n = initialBodies.length;
  if (n < 2) {
    throw new RangeError('integrateNBody requires at least 2 bodies.');
  }
  if (!Number.isFinite(options.stepS) || options.stepS <= 0) {
    throw new RangeError('N-body stepS must be finite and positive.');
  }
  const softeningM = options.softeningM ?? 0;
  if (!Number.isFinite(softeningM) || softeningM < 0) {
    throw new RangeError('N-body softeningM must be finite and non-negative.');
  }

  const integrator: NBodyIntegratorKind = options.integrator ?? 'yoshida6';
  const outputFrame: NBodyOutputFrame = options.outputFrame ?? 'barycentric';
  const shiftToBarycenter = options.shiftToBarycenter ?? true;
  const refIndex = options.referenceBodyIndex ?? 0;
  if (!Number.isInteger(refIndex) || refIndex < 0 || refIndex >= n) {
    throw new RangeError(`referenceBodyIndex (${refIndex}) is out of range [0, ${n - 1}].`);
  }

  const ids = initialBodies.map((b) => b.id);
  const mus = new Float64Array(n);
  const pos = new Float64Array(n * 3);
  const vel = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    const b = initialBodies[i];
    if (!Number.isFinite(b.mu) || b.mu < 0) {
      throw new RangeError(`Body "${b.id}" mu must be finite and non-negative.`);
    }
    mus[i] = b.mu;
    const i3 = i * 3;
    pos[i3] = b.r[0];
    pos[i3 + 1] = b.r[1];
    pos[i3 + 2] = b.r[2];
    vel[i3] = b.v[0];
    vel[i3 + 1] = b.v[1];
    vel[i3 + 2] = b.v[2];
  }

  // Transform to exact zero-momentum barycentric frame unless explicitly disabled.
  const bary0 = computeBarycenter(pos, vel, mus);
  const initialBarycenterOffsetM: Vec3 = shiftToBarycenter ? bary0.r : [0, 0, 0];
  const initialBarycenterVelocityMs: Vec3 = shiftToBarycenter ? bary0.v : [0, 0, 0];
  if (shiftToBarycenter && bary0.totalMu > 0) {
    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      pos[i3] -= bary0.r[0];
      pos[i3 + 1] -= bary0.r[1];
      pos[i3 + 2] -= bary0.r[2];
      vel[i3] -= bary0.v[0];
      vel[i3 + 1] -= bary0.v[1];
      vel[i3 + 2] -= bary0.v[2];
    }
  }

  const softeningSq = softeningM * softeningM;
  const raw0 = measureRawInvariants(pos, vel, mus, softeningSq, refIndex);
  const e0Abs = Math.abs(raw0.scaledEnergy);
  const l0Norm = norm3(raw0.scaledAngularMomentum);

  const buildSnapshot = (t: number): NBodySnapshot => {
    const raw = measureRawInvariants(pos, vel, mus, softeningSq, refIndex);
    const relativeEnergyDrift = e0Abs > 0 ? Math.abs(raw.scaledEnergy - raw0.scaledEnergy) / e0Abs : 0;
    const relativeAngularMomentumDrift =
      l0Norm > 0 ? norm3(sub3(raw.scaledAngularMomentum, raw0.scaledAngularMomentum)) / l0Norm : 0;
    const barycenterDriftM = norm3(sub3(raw.barycenterPosM, raw0.barycenterPosM));

    const r3 = refIndex * 3;
    const ox = outputFrame === 'heliocentric' ? pos[r3] : 0;
    const oy = outputFrame === 'heliocentric' ? pos[r3 + 1] : 0;
    const oz = outputFrame === 'heliocentric' ? pos[r3 + 2] : 0;
    const ovx = outputFrame === 'heliocentric' ? vel[r3] : 0;
    const ovy = outputFrame === 'heliocentric' ? vel[r3 + 1] : 0;
    const ovz = outputFrame === 'heliocentric' ? vel[r3 + 2] : 0;

    const bodies: NBodyBodyState[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      bodies[i] = {
        id: ids[i],
        mu: mus[i],
        r: [pos[i3] - ox, pos[i3 + 1] - oy, pos[i3 + 2] - oz],
        v: [vel[i3] - ovx, vel[i3 + 1] - ovy, vel[i3 + 2] - ovz],
      };
    }

    return {
      t,
      bodies,
      invariants: {
        scaledEnergy: raw.scaledEnergy,
        relativeEnergyDrift,
        scaledAngularMomentum: raw.scaledAngularMomentum,
        relativeAngularMomentumDrift,
        barycenterPosM: raw.barycenterPosM,
        barycenterDriftM,
        centralReflexOffsetM: raw.centralReflexOffsetM,
      },
    };
  };

  const initial = buildSnapshot(t0);
  const samples: NBodySnapshot[] = [initial];
  let maxRelativeEnergyDrift = 0;
  let maxRelativeAngularMomentumDrift = 0;
  let maxBarycenterDriftM = 0;
  let maxCentralReflexOffsetM = initial.invariants.centralReflexOffsetM;

  const span = tEnd - t0;
  if (span === 0) {
    return {
      integrator,
      outputFrame,
      t0,
      tEnd,
      steps: 0,
      forceEvaluations: 0,
      initialBarycenterOffsetM,
      initialBarycenterVelocityMs,
      initial,
      final: initial,
      samples,
      maxRelativeEnergyDrift,
      maxRelativeAngularMomentumDrift,
      maxBarycenterDriftM,
      maxCentralReflexOffsetM,
    };
  }

  const count = Math.max(1, Math.ceil(Math.abs(span) / options.stepS));
  const dt = span / count;
  const sampleEvery = options.sampleEvery ?? 0;
  const { c: cCoeffs, d: dCoeffs } = TABLEAUX[integrator];
  const stages = dCoeffs.length;

  const posComp = new Float64Array(n * 3);
  const velComp = new Float64Array(n * 3);
  const acc = new Float64Array(n * 3);
  let forceEvaluations = 0;

  const trackExtrema = (snap: NBodySnapshot) => {
    const inv = snap.invariants;
    if (inv.relativeEnergyDrift > maxRelativeEnergyDrift) maxRelativeEnergyDrift = inv.relativeEnergyDrift;
    if (inv.relativeAngularMomentumDrift > maxRelativeAngularMomentumDrift) {
      maxRelativeAngularMomentumDrift = inv.relativeAngularMomentumDrift;
    }
    if (inv.barycenterDriftM > maxBarycenterDriftM) maxBarycenterDriftM = inv.barycenterDriftM;
    if (inv.centralReflexOffsetM > maxCentralReflexOffsetM) maxCentralReflexOffsetM = inv.centralReflexOffsetM;
  };

  for (let step = 0; step < count; step++) {
    for (let s = 0; s < stages; s++) {
      kahanAdvance(pos, posComp, vel, cCoeffs[s] * dt);
      computeNBodyAccelerations(pos, mus, acc, softeningSq);
      forceEvaluations += 1;
      kahanAdvance(vel, velComp, acc, dCoeffs[s] * dt);
    }
    kahanAdvance(pos, posComp, vel, cCoeffs[stages] * dt);

    if (sampleEvery > 0 && (step + 1) % sampleEvery === 0 && step + 1 < count) {
      const snap = buildSnapshot(t0 + (step + 1) * dt);
      trackExtrema(snap);
      samples.push(snap);
    }
  }

  const final = buildSnapshot(tEnd);
  trackExtrema(final);
  samples.push(final);

  return {
    integrator,
    outputFrame,
    t0,
    tEnd,
    steps: count,
    forceEvaluations,
    initialBarycenterOffsetM,
    initialBarycenterVelocityMs,
    initial,
    final,
    samples,
    maxRelativeEnergyDrift,
    maxRelativeAngularMomentumDrift,
    maxBarycenterDriftM,
    maxCentralReflexOffsetM,
  };
}

/**
 * Build heliocentric SI initial states for the Sun + requested planets at `epochMs`.
 * Earth uses the combined Earth-Moon gravitational parameter (mu_Earth + mu_Moon) because
 * JPL Standish approximate Keplerian elements represent the Earth-Moon Barycenter (EMB).
 */
export function buildSolarSystemNBodyInitialState(
  epochMs: number,
  planetIds: readonly SolarSystemPlanetId[] = SOLAR_SYSTEM_PLANETS,
  extraBodies: readonly NBodyBodyInit[] = [],
): NBodyBodyInit[] {
  const bodies: NBodyBodyInit[] = [
    { id: 'sun', mu: BODY_GRAVITY.sun.mu, r: [0, 0, 0], v: [0, 0, 0] },
  ];

  for (const id of planetIds) {
    const catalogBody = findOrbitingBody(id);
    const state = planetStateSI(catalogBody, epochMs);
    const mu =
      id === 'earth'
        ? BODY_GRAVITY.earth.mu + BODY_GRAVITY.moon.mu
        : BODY_GRAVITY[id].mu;
    bodies.push({ id, mu, r: state.r, v: state.v });
  }

  for (const extra of extraBodies) {
    bodies.push(extra);
  }
  return bodies;
}

/**
 * Simulate the coupled mutual N-body Solar System from live JPL approximate Keplerian initial
 * states and quantify both the Sun's barycentric reflex wobble and planetary perturbations vs
 * unperturbed 2-body Keplerian ephemeris.
 */
export function simulateSolarSystemNBody(options: SolarSystemNBodyOptions): SolarSystemNBodyResult {
  const { epochMs, durationDays } = options;
  if (!Number.isFinite(durationDays) || durationDays === 0) {
    throw new RangeError('Solar System N-body durationDays must be finite and non-zero.');
  }

  const planetIds = options.planetIds ?? SOLAR_SYSTEM_PLANETS;
  const integrator: NBodyIntegratorKind = options.integrator ?? 'yoshida6';
  const stepS = options.stepS ?? 0.5 * DAY_S;
  const targetSamples = Math.max(12, Math.round(options.targetSamples ?? 180));
  const outputFrame: NBodyOutputFrame = options.outputFrame ?? 'heliocentric';

  const durationS = durationDays * DAY_S;
  const totalSteps = Math.max(1, Math.ceil(Math.abs(durationS) / stepS));
  const sampleEvery = Math.max(1, Math.floor(totalSteps / targetSamples));

  const initialBodies = buildSolarSystemNBodyInitialState(epochMs, planetIds, options.extraBodies);
  const simulation = integrateNBody(initialBodies, 0, durationS, {
    integrator,
    stepS,
    sampleEvery,
    shiftToBarycenter: true,
    outputFrame,
    referenceBodyIndex: 0,
  });

  // Compare each planet's final heliocentric position against the analytical 2-body JPL catalog.
  const endMs = epochMs + durationDays * 86_400_000;
  const sunFinal = simulation.final.bodies[0].r;
  const planetDivergenceKm: Record<string, number> = {};
  for (let i = 0; i < planetIds.length; i++) {
    const id = planetIds[i];
    const bodyFinal = simulation.final.bodies[i + 1].r;
    const helioFinal: Vec3 =
      outputFrame === 'heliocentric' ? bodyFinal : sub3(bodyFinal, sunFinal);
    const keplerEnd = planetStateSI(findOrbitingBody(id), endMs).r;
    planetDivergenceKm[id] = norm3(sub3(helioFinal, keplerEnd)) / 1000;
  }

  return {
    epochMs,
    durationDays,
    simulation,
    maxSunWobbleSolarRadii: simulation.maxCentralReflexOffsetM / SOLAR_RADIUS_M,
    planetDivergenceKm,
  };
}
