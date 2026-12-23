import * as THREE from 'three';
import { CameraTween, FLIGHT_MS, smoothstep } from '../cameraTween';
import { P24_CAMERAS, p24CameraPose } from '../p24BlenderLook';
import type { ViewpointId } from './types';

/** Moves the ground camera between viewpoints. The visitor's own input always wins: `cancel()` stops it where it is. */
export class CameraDirector {
  /** The viewpoint shown or being approached; null once the visitor has moved the camera. */
  active: ViewpointId | null = 'coast';
  private move: { tween: CameraTween; eye: THREE.Vector3; target: THREE.Vector3 } | null = null;

  get moving() { return this.move !== null; }

  pose(_id: ViewpointId, _aspect: number, eye: THREE.Vector3, target: THREE.Vector3) {
    p24CameraPose(P24_CAMERAS.overview, eye, target);
  }

  goTo(id: ViewpointId, camera: THREE.PerspectiveCamera, target: THREE.Vector3, reduced: boolean) {
    const toEye = new THREE.Vector3(), toTarget = new THREE.Vector3();
    this.pose(id, camera.aspect, toEye, toTarget);
    this.active = id;
    if (reduced) { this.move = null; camera.position.copy(toEye); target.copy(toTarget); return; }
    this.move = { tween: new CameraTween(camera.position, target, { durationMs: FLIGHT_MS, ease: smoothstep, arc: true }), eye: toEye, target: toTarget };
  }

  /** @returns true while a scripted move owns the camera */
  update(dt: number, camera: THREE.PerspectiveCamera, target: THREE.Vector3): boolean {
    if (!this.move) return false;
    if (this.move.tween.step(dt * 1000, this.move.eye, this.move.target, camera.position, target)) this.move = null;
    return true;
  }

  cancel() { this.move = null; this.active = null; }
}
