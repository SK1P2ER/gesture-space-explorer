import * as THREE from 'three';
import { expect, it } from 'vitest';
import { applyJourneyCamera } from '../src/scene/journeyCamera';

type Flight = Parameters<typeof applyJourneyCamera>[1];
function setup(t: number, seconds = 14) {
  const camera = new THREE.PerspectiveCamera(50, 1, .1, 1000);
  camera.position.set(0, 2.8, 8);
  camera.lookAt(0, 0, -8);
  const rocket = new THREE.Group();
  rocket.rotation.x = -Math.PI / 2;
  function node(x: number, z: number) {
    const mesh = new THREE.Group();
    mesh.position.set(x, 0, z);
    return {body: {mesh}};
  }
  const trip: Flight = { from: node(0, 50), to: node(12, -24), seconds, elapsed: t * seconds, lookBack: null, lander: false };
  return {camera, trip, rocket};
}

it('leaves chase, separation and final handoff exactly as supplied', () => {
  for (const fraction of [.05, .35, .39, .98, 1]) {
    const {camera, trip, rocket} = setup(fraction);
    if (fraction === .39) trip.lookBack = .56;
    const before = camera.clone();
    applyJourneyCamera(camera, trip, rocket);
    expect(camera.position).toEqual(before.position);
    expect(camera.quaternion.angleTo(before.quaternion)).toBeLessThan(1e-6);
  }
});

it('tracks the rocket from the side then passes it without changing the vehicle or elapsed time', () => {
  for (const fraction of [.23, .61]) {
    const {camera, trip, rocket} = setup(fraction);
    const before = rocket.toJSON();
    applyJourneyCamera(camera, trip, rocket);
    expect(camera.position.x).toBeGreaterThan(6);
    expect(camera.position.z < 0).toBe(fraction > .5);
    expect(rocket.position.clone().project(camera).lengthSq()).toBeLessThan(1.4);
    expect(rocket.toJSON()).toEqual(before);
    expect(trip.elapsed).toBe(fraction * 14);
  }
});

it('faces the live destination at approach and stays above the surface', () => {
  const {camera, trip, rocket} = setup(.84);
  trip.to.body.mesh.position.set(1, 0, -3);
  trip.to.body.mesh.scale.setScalar(4);
  applyJourneyCamera(camera, trip, rocket);
  expect(camera.position.distanceTo(trip.to.body.mesh.position)).toBeGreaterThanOrEqual(4.239);
  const centre = trip.to.body.mesh.position.clone().project(camera);
  expect(Math.hypot(centre.x, centre.y)).toBeLessThan(1e-6);
});

it('keeps short and long departures continuous across shot boundaries', () => {
  for (const seconds of [5, 14]) {
    let previous = new THREE.Quaternion();
    for (let i = 0; i <= 500; i++) {
      const {camera, trip, rocket} = setup(i / 500, seconds);
      applyJourneyCamera(camera, trip, rocket);
      if (i) expect(previous.angleTo(camera.quaternion)).toBeLessThan(.15);
      previous = camera.quaternion;
    }
  }
});

it('keeps the rocket in the portrait frame throughout both tracking moves', () => {
  for (let step = 10; step <= 70; step++) {
    const {camera, trip, rocket} = setup(step / 100);
    camera.aspect = 390 / 844;
    camera.updateProjectionMatrix();
    applyJourneyCamera(camera, trip, rocket);
    const point = rocket.position.clone().project(camera);
    expect(Math.max(Math.abs(point.x), Math.abs(point.y))).toBeLessThan(.86);
  }
});
