import * as THREE from 'three';
import { PLAN } from './layout';
import { P24_CAMERAS } from '../p24BlenderLook';
import type { ViewpointId } from './types';

type Point = readonly [number, number, number];
export interface Shot { eye: Point; target: Point }

/**
 * The lens is fixed by the host (62° across, whatever the shape of the screen), so a shot is framed by where the eye
 * stands. Upright phones see a tall, narrow slice: they come closer and look a little lower, which keeps the subject
 * between the top bar and the controls. Every shot looks down by at least 4°, the least the orbit controls allow.
 */
const SHOTS: Record<ViewpointId, { wide: Shot; tall: Shot }> = {
  coast: { wide: { eye: [30, 84, 380], target: [-50, 36, -20] }, tall: { eye: [-60, 47, 224], target: [-28, 30, 0] } },
  terminal: { wide: { eye: [-292, 62, 22], target: [-140, 16, -122] }, tall: { eye: [-262, 46, 6], target: [-146, 30, -122] } },
  deck: { wide: { eye: [-128, 47, 178], target: [6, 31, 0] }, tall: { eye: [-104, 40, 176], target: [-14, 27, 6] } },
  vehicle: { wide: { eye: [-72, 47, 62], target: [-4, 39, -4] }, tall: { eye: [-62, 48, 66], target: [-5, 38, -4] } },
  bridge: { wide: { eye: [-112, 58, -30], target: [-33, 34, -36] }, tall: { eye: [-104, 54, -20], target: [-24, 37, -27] } },
};

/**
 * The Launch Preview's and the mission departure's pad shot. The authored one looks past the new access tower, which
 * would stand in front of the rocket; from the landing-zone side the tower and its arm are beside it.
 */
export const PAD_SHOT = { eye: [-150, 70, 40], forward: [.943, -.214, -.252], horizontalFov: P24_CAMERAS.pad.horizontalFov, orbitDistance: 159 } satisfies typeof P24_CAMERAS.pad;

/** What a scripted move flies over: solid volumes of the master plan and the authored site, [min, max]. */
const OBSTACLES: readonly (readonly [Point, Point])[] = [
  [PLAN.terminal.bounds.min, PLAN.terminal.bounds.max],
  [[-46, 0, -46], [46, 74, 46]], // the pad: rocket, service tower, boarding arm
  [[-90, 0, -110], [-28, 60, -26]], // sky bridge and access tower
  [[-190, 0, -245], [-118, 28, -200]], // arrival station
  [[-110, 0, -280], [-30, 88, -208]], // assembly building
  [[103, 0, -141], [145, 80, -98]], // control tower
  [[PLAN.missionControl[0] - 45, 0, PLAN.missionControl[2] - 45], [PLAN.missionControl[0] + 45, 60, PLAN.missionControl[2] + 45]],
  [[240, 0, -197], [308, 34, -129]], // energy dome
  [[PLAN.observationDeck[0] - 26, 0, PLAN.observationDeck[2] - 26], [PLAN.observationDeck[0] + 26, 30, PLAN.observationDeck[2] + 26]],
  [[-106, 0, 64], [-94, 68, 76]], [[94, 0, 64], [106, 68, 76]], // lightning masts
];
const MARGIN = 5, SAMPLES = 48;
/** The hills around the campus stay below this, and the island beyond them below the same height near the port. */
const HILLS = 60;

const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

function inside(x: number, y: number, z: number) {
  for (const [min, max] of OBSTACLES) {
    if (x > min[0] - MARGIN && x < max[0] + MARGIN && y > min[1] - MARGIN && y < max[1] + MARGIN && z > min[2] - MARGIN && z < max[2] + MARGIN) return true;
  }
  return false;
}

/** Moves the ground camera between viewpoints. The visitor's own input always wins: `cancel()` stops it where it is. */
export class CameraDirector {
  constructor(private readonly shots = SHOTS, private readonly blocked = inside) {}
  /** The viewpoint shown or being approached; null once the visitor has moved the camera. */
  active: ViewpointId | null = 'coast';
  private running = false;
  private elapsed = 0;
  private duration = 0;
  private lift = 0;
  private readonly fromEye = new THREE.Vector3();
  private readonly fromTarget = new THREE.Vector3();
  private readonly toEye = new THREE.Vector3();
  private readonly toTarget = new THREE.Vector3();

  get moving() { return this.running; }

  pose(id: ViewpointId, aspect: number, eye: THREE.Vector3, target: THREE.Vector3) {
    const shot = this.shots[id][aspect < .8 ? 'tall' : 'wide'];
    eye.set(...shot.eye); target.set(...shot.target);
  }

  goTo(id: ViewpointId, camera: THREE.PerspectiveCamera, target: THREE.Vector3, reduced: boolean) {
    this.pose(id, camera.aspect, this.toEye, this.toTarget);
    this.active = id;
    this.fromEye.copy(camera.position); this.fromTarget.copy(target);
    const distance = this.fromEye.distanceTo(this.toEye);
    if (reduced || distance + this.fromTarget.distanceTo(this.toTarget) < .01) {
      this.running = false; camera.position.copy(this.toEye); target.copy(this.toTarget); return;
    }
    this.lift = this.clearance();
    // Longer ways take longer, but far from proportionally: 1.2 s next door … 2.2 s across the port.
    this.duration = THREE.MathUtils.clamp(1.05 + (distance + this.lift) / 360, 1.2, 2.2);
    this.elapsed = 0; this.running = true;
  }

  /** @returns true while a scripted move owns the camera */
  update(dt: number, camera: THREE.PerspectiveCamera, target: THREE.Vector3): boolean {
    if (!this.running) return false;
    this.elapsed += Math.max(0, dt);
    if (this.elapsed >= this.duration) {
      camera.position.copy(this.toEye); target.copy(this.toTarget); this.running = false;
      return true;
    }
    const s = smoother(this.elapsed / this.duration);
    camera.position.lerpVectors(this.fromEye, this.toEye, s);
    camera.position.y += this.lift * arc(s);
    target.lerpVectors(this.fromTarget, this.toTarget, s);
    return true;
  }

  cancel() { this.running = false; this.active = null; }

  /** The lowest arc over everything that stands on the way (0: the straight line is free). */
  private clearance(): number {
    const { fromEye: a, toEye: b } = this;
    for (let lift = 0; lift < 260; lift += 10) {
      let clear = true;
      for (let i = 1; i < SAMPLES && clear; i++) {
        const s = i / SAMPLES, x = a.x + (b.x - a.x) * s, z = a.z + (b.z - a.z) * s, y = a.y + (b.y - a.y) * s + lift * arc(s);
        // A move that starts close to a wall (the visitor may stand anywhere) is judged once it has left it.
        if (s > .06 && s < .94 || i % 2) clear = !this.blocked(x, y, z) || (s < .1 && this.blocked(a.x, a.y, a.z));
        if (clear && s > .25 && s < .75 && (Math.abs(x) > 420 || z < -300)) clear = y > HILLS;
      }
      if (clear) return lift;
    }
    return 260;
  }
}

/** 0 at both ends, 1 half-way, and already steep at the start: up first, then across. */
const arc = (s: number) => { const d = 2 * s - 1; return 1 - d * d; };
