import { CameraDirector as Director, type Shot } from '../spaceport/cameraDirector';
import type { ViewpointId } from '../spaceport/types';
import type { FollowStop } from '../followPath';
import { inPort } from './place';

type Point = [number, number, number];
const at = (x: number, y: number, z: number): Point => inPort(x, y, z).toArray() as Point;
const shot = (eye: Point, target: Point): Shot => ({ eye: at(...eye), target: at(...target) });

/** Written in the city file's axes (z up, metres; the rocket stands at 0, 0). Upright phones stand closer. */
export const SHOTS: Record<ViewpointId, { wide: Shot; tall: Shot }> = {
  coast: { wide: shot([-250, -330, 165], [-150, 40, 20]), tall: shot([-215, -270, 135], [-120, 10, 25]) },
  terminal: { wide: shot([-95, -170, 62], [-172, -85, 22]), tall: shot([-70, -185, 66], [-165, -80, 26]) },
  deck: { wide: shot([-150, -260, 46], [-30, -90, 8]), tall: shot([-140, -240, 52], [-45, -95, 8]) },
  vehicle: { wide: shot([26, -104, 50], [0, 0, 38]), tall: shot([24, -100, 54], [0, 0, 38]) },
  bridge: { wide: shot([-30, -110, 58], [-52, -30, 18]), tall: shot([-20, -115, 62], [-50, -30, 20]) },
};

/** The shot of the pad before liftoff, for the Launch Preview and the mission's departure. */
const padEye = at(140, -95, 60), padTarget = at(0, 0, 40), padWay: Point = [0, 1, 2].map((i) => padTarget[i] - padEye[i]) as Point, far = Math.hypot(...padWay);
export const PAD_SHOT = { eye: padEye, forward: padWay.map((x) => x / far) as Point, horizontalFov: .792883, orbitDistance: far };

/** A landing is watched from the seaward side of the boarding bridge: the service tower stands beside the pad, not before it. */
const side = at(15, -100, 0), reach = Math.hypot(side[0], side[2]);
export const LANDING_SIDE = [side[0] / reach, side[2] / reach] as const;

/** Where the camera follows the rising rocket from: over the open sea, so no building comes between. */
export const FOLLOW: readonly FollowStop[] = ([[1, 150, -100, 40], [240, 150, -100, 34], [288, 165, -110, 50], [384, 200, -135, 125], [480, 235, -160, 305]] as const)
  .map(([frame, x, y, z]) => [frame, ...at(x, y, z)] as const);

/** The city's camera moves: over everything the height map knows, instead of a list of boxes. */
export function directorFor(heightAt: (x: number, z: number) => number) {
  return class extends Director {
    constructor() { super(SHOTS, (x, y, z) => y < heightAt(x, z) + 6); }
  };
}
