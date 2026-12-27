import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { cinematicPose } from '../src/saturn/v4Path';

it('approaches the outer rings, skims the ice and pulls out to the signature view', () => {
  const pose = (t: number) => cinematicPose(t, 1.2);
  expect(pose(-1)).toEqual(pose(0));
  expect(pose(0).eye.length()).toBeGreaterThan(6);
  expect(pose(8).eye.length()).toBeLessThan(2.6);
  const skim = pose(12);
  expect(skim.eye.y).toBeLessThan(.1);
  expect(Math.hypot(skim.eye.x, skim.eye.z)).toBeLessThan(2.33);
  expect(skim.target.y).toBeLessThan(0);
  expect(pose(24).eye.y).toBeGreaterThan(1);
  expect(pose(12)).toEqual(skim);
  const end = pose(30);
  expect(end.eye.distanceTo(new Vector3(0,.39,1).setLength(3))).toBeLessThan(1e-10);
  expect(end.target.length()).toBe(0);
  expect(Math.abs(end.bank)).toBe(0);
  expect(pose(31)).toEqual(end);
});

it.each([-Math.PI, -1, 0, 1, Math.PI])('crosses shadow %f smoothly and safely', shadow => {
  const transit = cinematicPose(17.5, shadow);
  expect(transit.eye.x).toBeCloseTo(1.71 * Math.sin(shadow));
  expect(transit.eye.z).toBeCloseTo(1.71 * Math.cos(shadow));
  const hz = 120;
  let prev = cinematicPose(0, shadow);
  let velocity = new Vector3();
  let direction = prev.target.clone().sub(prev.eye);
  let clearance = Infinity, look = Infinity, acceleration = 0, turn = 0, roll = 0;
  for (let frame = 1; frame <= 30 * hz; frame++) {
    const pose = cinematicPose(frame / hz, shadow);
    const next = pose.target.clone().sub(pose.eye);
    const speed = pose.eye.clone().sub(prev.eye).multiplyScalar(hz);
    clearance = Math.min(clearance, pose.eye.y, pose.eye.length() - 1);
    look = Math.min(look, Math.hypot(next.x, next.z));
    acceleration = Math.max(acceleration, speed.distanceTo(velocity) * hz);
    turn = Math.max(turn, next.angleTo(direction) * hz);
    roll = Math.max(roll, Math.abs(pose.bank - prev.bank) * hz);
    prev = pose;
    velocity = speed;
    direction = next;
  }
  expect(clearance).toBeGreaterThan(.08);
  expect(look).toBeGreaterThan(1);
  expect(acceleration).toBeLessThan(1.5);
  expect(turn).toBeLessThan(.8);
  expect(roll).toBeLessThan(.06);
});
