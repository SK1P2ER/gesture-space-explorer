import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { flybyPose } from '../src/saturn/path';

it('starts and ends in the same overview and is deterministic when scrubbed', () => {
  const overview = { eye: new Vector3(0,2,5), target: new Vector3() };
  for (const t of [-1,0,20,21]) expect(flybyPose(t)).toEqual(overview);
  const middle = flybyPose(11);
  flybyPose(17);
  expect(flybyPose(11)).toEqual(middle);
});

it('clears the ice envelope, planet and camera singularities throughout the flyby', () => {
  let minHeight = Infinity, minRadius = Infinity, minLook = Infinity;
  let peakSpeed = 0, peakTurn = 0, contact = 0;
  const hz = 240;
  let previous = flybyPose(0);
  let direction = previous.target.clone().sub(previous.eye);
  for (let frame = 1; frame <= 20 * hz; frame++) {
    const pose = flybyPose(frame / hz);
    const next = pose.target.clone().sub(pose.eye);
    minHeight = Math.min(minHeight, pose.eye.y);
    minRadius = Math.min(minRadius, pose.eye.length());
    minLook = Math.min(minLook, Math.hypot(next.x, next.z));
    peakSpeed = Math.max(peakSpeed, pose.eye.distanceTo(previous.eye) * hz);
    peakTurn = Math.max(peakTurn, next.angleTo(direction) * hz);
    // Conservative ice bound includes particle altitude and geometric extent.
    if (pose.eye.length() <= 1 || (Math.abs(pose.eye.y) <= .05 &&
        Math.hypot(pose.eye.x, pose.eye.z) <= 2.39)) contact++;
    previous = pose;
    direction = next;
  }
  expect(contact).toBe(0);
  expect(minHeight).toBeGreaterThanOrEqual(.085);
  expect(minRadius).toBeGreaterThan(1.45);
  expect(minLook).toBeGreaterThan(1);
  expect(peakSpeed).toBeLessThan(2);
  expect(peakTurn).toBeLessThan(.8);
});

it('crosses the outer ring and passes above Cassini before the exit', () => {
  const radius = (t:number) => {
    const {eye} = flybyPose(t);
    return Math.hypot(eye.x,eye.z);
  };
  expect(radius(4)).toBeGreaterThan(3.8);
  expect(radius(9)).toBeLessThan(2.33);
  expect(radius(11)).toBeGreaterThan(2.02);
  expect(radius(14.5)).toBeCloseTo(1.98);
  expect(flybyPose(14.5).eye.y).toBeCloseTo(.1);
  expect(flybyPose(18).eye.y).toBeGreaterThan(1);
});
