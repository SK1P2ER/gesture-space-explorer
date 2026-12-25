import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CITY_MATRIX, inPort } from '../src/scene/spaceport2127/place';
import { directorFor, FOLLOW, PAD_SHOT, SHOTS } from '../src/scene/spaceport2127/shots';
import { VIEWPOINTS } from '../src/scene/spaceport/types';

describe('Tanegashima 2127 stands around the application\'s rocket', () => {
  it('the city file\'s Shuttle lands exactly on the application\'s: same place, size and heading', () => {
    const { shuttle } = JSON.parse(readFileSync('public/spaceport2127/manifest.json', 'utf8')) as { shuttle: { objects: { matrix_world: number[][] }[] } };
    const m = shuttle.objects[0].matrix_world.flat() as Parameters<THREE.Matrix4['set']>;
    const up = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1);
    const placed = new THREE.Matrix4().set(...m).premultiply(up).multiply(up.clone().invert()).premultiply(CITY_MATRIX);
    const at = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3();
    placed.decompose(at, turn, size);
    expect(at.distanceTo(new THREE.Vector3(0, 13, 0))).toBeLessThan(.001);
    // The authored stack is the same model turned by half a circle: its nose is 56.1 m high.
    expect(new THREE.Vector3(0, 0, 1).applyQuaternion(turn).distanceTo(new THREE.Vector3(0, 0, -1))).toBeLessThan(.001);
    expect(size.y * .9500235914).toBeCloseTo(56.1, 1);
  });
  it('every viewpoint has a shot the orbit controls can hold, for wide and upright screens', () => {
    const Director = directorFor(() => 0), eye = new THREE.Vector3(), target = new THREE.Vector3();
    for (const id of VIEWPOINTS) for (const aspect of [16 / 9, .58]) {
      new Director().pose(id, aspect, eye, target);
      const way = eye.clone().sub(target);
      expect(way.length(), id).toBeGreaterThan(35); expect(way.length(), id).toBeLessThan(1400);
      expect(way.angleTo(new THREE.Vector3(0, 1, 0)), id).toBeLessThan(Math.PI * .48);
    }
    expect(Object.keys(SHOTS).sort()).toEqual([...VIEWPOINTS].sort());
  });
  it('the launch camera looks at the rocket and stays clear of the pad', () => {
    expect(new THREE.Vector3(...PAD_SHOT.forward).length()).toBeCloseTo(1, 6);
    for (const [, x, , z] of FOLLOW) expect(Math.hypot(x, z)).toBeGreaterThan(120);
    expect(inPort(0, 0, 12.6).distanceTo(new THREE.Vector3(0, 13, 0))).toBeLessThan(.001);
  });
});
