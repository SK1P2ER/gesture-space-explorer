import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LaunchIgnition } from '../src/scene/launchIgnition';

function setup() {
  const scene = new THREE.Scene();
  const rocket = new THREE.Group();
  const booster = new THREE.Group();
  const flame = new THREE.Group();
  flame.name = 'flame';
  booster.add(flame);
  rocket.add(booster);
  scene.add(rocket);
  return { scene, rocket, booster, flame, fx: new LaunchIgnition(scene) };
}

describe('launch ignition', () => {
  it('tracks visible engine offsets and orientation without touching rocket state', () => {
    const { scene, rocket, booster, flame, fx } = setup();
    rocket.position.set(10, 2, -3);
    rocket.scale.setScalar(2);
    rocket.rotation.z = Math.PI / 2;
    flame.position.x = 0.3;
    const before = rocket.toJSON();
    fx.update(rocket, 0.2, false, false);
    expect(rocket.toJSON()).toEqual(before);
    const glow = scene.children[1] as THREE.Sprite;
    expect(glow.position.x).toBeCloseTo(10.18);
    expect(glow.position.y).toBeCloseTo(2.6);
    expect(glow.material.depthWrite).toBe(false);
    const right = flame.clone();
    right.name = 'flame:booster-right';
    booster.add(right);
    fx.update(rocket, 0.4, false, false);
    expect(scene.children).toHaveLength(3);
    booster.visible = false;
    fx.update(rocket, 0.5, false, false);
    expect(scene.children).toEqual([rocket]);
    fx.dispose();
  });

  it('fades, detaches on skip, exit or reduced settings and reuses resources on replay', () => {
    const { scene, rocket, fx } = setup();
    fx.update(rocket, 0.2, false, false);
    const glow = scene.children[1] as THREE.Sprite;
    const peak = glow.material.opacity;
    fx.update(rocket, 1.4, false, false);
    expect(glow.material.opacity).toBeLessThan(peak);
    fx.update(rocket, 10, false, false);
    expect(glow.parent).toBeNull();
    fx.update(rocket, 0.2, true, false);
    fx.update(rocket, 0.2, false, true);
    expect(scene.children).toHaveLength(1);
    fx.update(rocket, 0.2, false, false);
    expect(scene.children[1]).toBe(glow);
    fx.update(null, 0, false, false);
    expect(glow.parent).toBeNull();
    fx.dispose();
  });
});
