import * as THREE from 'three';
import { keepAbove, LOOK_BACK_SECONDS, type Mission } from '../app/mission';
import { SEPARATE_AT } from './rocketKit';

type Endpoint = { body: { mesh: THREE.Object3D } };
type Flight = Pick<NonNullable<Mission['trip']>, 'elapsed' | 'seconds' | 'lookBack' | 'lander'> & { from: Endpoint; to: Endpoint };
const { smootherstep, clamp } = THREE.MathUtils;
const eye = new THREE.Vector3(), look = new THREE.Vector3(), forward = new THREE.Vector3();
const right = new THREE.Vector3(), up = new THREE.Vector3(), centre = new THREE.Vector3();
const aim = new THREE.Vector3();
const rotation = new THREE.Matrix4(), orientation = new THREE.Quaternion();

/** Frame the actual rocket after Mission has set the chase camera for this frame.
 * No stored animation time. Skips, pauses and quality changes follow the trip. */
export function applyJourneyCamera(camera: THREE.PerspectiveCamera, trip: Flight, rocket: THREE.Group): void {
  const t = trip.elapsed / trip.seconds;
  if (t <= .1 || t >= .97 || trip.lookBack !== null) return;

  // Leave the authored booster shot untouched. On a short hop avoid cramming
  // the full tracking move into the fraction of a second left after separation.
  const start = SEPARATE_AT + (trip.lander ? 0 : LOOK_BACK_SECONDS + .1) / trip.seconds;
  const side = smootherstep(t, .1, .22) * (1 - smootherstep(t, .24, SEPARATE_AT));
  const pass = clamp((t - start) / (.76 - start), 0, 1);
  const fly = smootherstep(pass, 0, .46) * (1 - smootherstep(pass, .54, 1))
    * smootherstep((.76 - start) * trip.seconds, .45, 2.8);
  const passenger = smootherstep(t, .70, .82) * (1 - smootherstep(t, .865, .97));
  if (side + fly + passenger === 0) return;

  const pos = rocket.position;
  const back = Math.max(.6, rocket.scale.y * 8);
  forward.set(0, 1, 0).applyQuaternion(rocket.quaternion);
  right.set(1, 0, 0).applyQuaternion(camera.quaternion);
  up.crossVectors(right, forward).normalize();

  // Interpolate the aim point in world space. Blending the view quaternion
  // independently from the eye lets the rocket escape a portrait lens.
  aim.set(0, 0, -camera.position.distanceTo(pos)).applyQuaternion(camera.quaternion).add(camera.position);
  // Move on an arc instead of interpolating a chord through the vehicle.
  const angle = 1.15 * side + 1.78 * fly;
  eye.copy(pos).addScaledVector(forward, -back * Math.cos(angle))
    .addScaledVector(right, back * Math.sin(angle))
    .addScaledVector(up, back * (.35 - .18 * side + .14 * fly));
  camera.position.lerp(eye, side + fly);
  // Passenger sightline just over the nose. Keep the near plane clear even
  // when the chase view has already been pushed out by the arriving world.
  eye.copy(pos).addScaledVector(forward, back * .28).addScaledVector(up, back * .32);
  if (passenger > 0) {
    // Frame the limb before descending. A close chase can already be almost
    // on the surface by the time the passenger view takes over.
    const mesh = trip.to.body.mesh;
    mesh.getWorldPosition(centre);
    const radius = mesh.getWorldScale(look).x;
    const halfAngle = THREE.MathUtils.degToRad(camera.fov * .5);
    const fit = Math.atan(Math.tan(halfAngle) * Math.min(1, camera.aspect));
    const distance = radius / Math.sin(fit * .85);
    keepAbove(eye, centre, THREE.MathUtils.lerp(distance, radius * 1.06, smootherstep(t, .82, .96)));
    camera.position.lerp(eye, passenger);
  }
  for (const node of [trip.from, trip.to]) {
    const mesh = node.body.mesh;
    mesh.getWorldPosition(centre);
    const radius = mesh.getWorldScale(look).x * 1.06;
    if (camera.position.distanceToSquared(centre) < 1e-16) camera.position.addScaledVector(up, radius);
    keepAbove(camera.position, centre, radius);
  }
  if (side + fly > 0) {
    look.copy(pos).addScaledVector(forward, back * (.08 - .16 * pass) * Math.min(1, camera.aspect));
    rotation.lookAt(camera.position, aim.lerp(look, side + fly), up);
    camera.quaternion.setFromRotationMatrix(rotation);
  }
  if (passenger > 0) {
    // Last centre sampled above is the destination, including orbital motion.
    rotation.lookAt(camera.position, centre, up);
    camera.quaternion.slerp(orientation.setFromRotationMatrix(rotation), passenger);
  }
  camera.updateMatrixWorld();
}
