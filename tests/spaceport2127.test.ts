import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { meanLight } from '../src/scene/spaceport2127/city';
import { TIERS } from '../src/scene/spaceport2127/cityData';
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

describe('Tanegashima 2127 on phones', () => {
  const triangles = (file: string) => {
    const b = readFileSync(`public/spaceport2127/${file}`), json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as
      { meshes: { primitives: { indices: number }[] }[]; accessors: { count: number }[] };
    return json.meshes.flatMap((m) => m.primitives).reduce((sum, p) => sum + json.accessors[p.indices].count / 3, 0);
  };
  it('every part has a phone model, and together they stay under 140 000 triangles', () => {
    const { modules } = JSON.parse(readFileSync('public/spaceport2127/manifest.json', 'utf8')) as { modules: Record<string, unknown> };
    const names = [...Object.keys(modules).filter((n) => n !== 'ocean'), 'actors'];
    const all = names.map((n) => triangles(`${n}_phone.glb`));
    expect(Math.min(...all)).toBeGreaterThan(500);
    expect(all.reduce((a, b) => a + b)).toBeLessThan(140_000);
  });
  it('the models the desktop tiers ask for are there', () => {
    const { modules } = JSON.parse(readFileSync('public/spaceport2127/manifest.json', 'utf8')) as { modules: Record<string, { lods: { file: string }[] }> };
    for (const tier of [TIERS.high, TIERS.medium]) for (const [name, { lods }] of Object.entries(modules)) if (name !== 'ocean')
      expect(existsSync(`public/spaceport2127/${lods[Math.min(tier.lod[name] ?? tier.base, lods.length - 1)].file}`), name).toBe(true);
  });
  it('the plain light is the average of each half of the sky', () => {
    const width = 16, height = 8, probe = new Float32Array(width * height * 4);
    for (let i = 0; i < width * height; i++) probe.set(i < width * height / 2 ? [1, 2, 3, 1] : [.5, .25, .125, 1], i * 4);
    const { sky, ground } = meanLight({ width, height, type: THREE.FloatType, probe, picture: probe });
    expect([sky.r, sky.g, sky.b].map((x) => +x.toFixed(4))).toEqual([1, 2, 3]);
    expect([ground.r, ground.g, ground.b].map((x) => +x.toFixed(4))).toEqual([.5, .25, .125]);
  });
});
