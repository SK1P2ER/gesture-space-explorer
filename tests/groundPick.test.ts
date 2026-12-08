import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GroundPick } from '../src/scene/groundPick';

// A base whose group is scaled 1/1000: one base unit is 1/1000 of a scene unit, and the ground is a sphere of
// radius 1000 base units under the group's origin.
const R = 1000;
const base = (x = 0) => {
  const g = new THREE.Group();
  g.position.set(x, 0, 0);
  g.scale.setScalar(1 / R);
  return g;
};
/** A camera at `eye`, looking at `target`, both in base units around a base at scene x = `x`. */
const camera = (eye: [number, number, number], target: [number, number, number], x = 0) => {
  const c = new THREE.PerspectiveCamera(60, 1, 1e-5, 10);
  c.position.set(x + eye[0] / R, eye[1] / R, eye[2] / R);
  c.lookAt(x + target[0] / R, target[1] / R, target[2] / R);
  c.updateMatrixWorld();
  return c;
};
const groundHeight = (px: number, pz: number) => Math.sqrt(Math.max(0, R * R - px * px - pz * pz)) - R;

afterEach(() => vi.restoreAllMocks());

describe('GroundPick', () => {
  it('hits the curved ground, beyond where the flat plane would be', () => {
    // 10 units up, looking down at 20 units ahead: the flat plane is met at z = -20; the ground curves away below it.
    const hit = new GroundPick().at(base(), camera([0, 10, 0], [0, 0, -20]), 0.5, 0.5);
    expect(hit).not.toBeNull();
    const [px, pz] = hit!;
    expect(px).toBeCloseTo(0, 6);
    expect(pz).toBeLessThan(-20);
    // On the ray (height falls 10 per 20 ahead) and on the ground, to within a hair.
    const rayHeight = 10 - (-pz / 20) * 10;
    expect(Math.abs(rayHeight - groundHeight(px, pz))).toBeLessThan(1e-3);
  });

  it("answers in the base group's own units, wherever the group stands", () => {
    const here = new GroundPick().at(base(), camera([3, 10, 0], [3, 0, -20]), 0.5, 0.5)!;
    const there = new GroundPick().at(base(5), camera([3, 10, 0], [3, 0, -20], 5), 0.5, 0.5)!;
    expect(there[0]).toBeCloseTo(here[0], 6);
    expect(there[1]).toBeCloseTo(here[1], 6);
    expect(here[0]).toBeCloseTo(3, 6);
  });

  it('maps the screen point (0–1, y down) through the camera', () => {
    const pick = new GroundPick();
    const cam = camera([0, 10, 0], [0, 0, -20]);
    const [, centre] = pick.at(base(), cam, 0.5, 0.5)!;
    const [, lower] = pick.at(base(), cam, 0.5, 0.7)!; // lower on the screen: nearer the camera
    const [right] = pick.at(base(), cam, 0.7, 0.5)!;
    expect(lower).toBeGreaterThan(centre);
    expect(right).toBeGreaterThan(0);
  });

  it('returns null for a ray parallel to the ground', () => {
    expect(new GroundPick().at(base(), camera([0, 10, 0], [0, 10, -20]), 0.5, 0.5)).toBeNull();
  });

  it('returns null when the ground is behind the camera', () => {
    // Looking up: the ray meets the ground's plane only behind the camera.
    expect(new GroundPick().at(base(), camera([0, 10, 0], [0, 20, -20]), 0.5, 0.5)).toBeNull();
  });

  it('reuses one Raycaster for every pick', () => {
    const cast = vi.spyOn(THREE.Raycaster.prototype, 'setFromCamera');
    const pick = new GroundPick();
    const cam = camera([0, 10, 0], [0, 0, -20]);
    pick.at(base(), cam, 0.5, 0.5);
    pick.at(base(), cam, 0.2, 0.8);
    pick.at(base(), camera([0, 10, 0], [0, 10, -20]), 0.5, 0.5);
    expect(cast).toHaveBeenCalledTimes(3);
    const [first, ...rest] = cast.mock.contexts;
    expect(first).toBeInstanceOf(THREE.Raycaster);
    for (const ray of rest) expect(ray).toBe(first);
  });
});
