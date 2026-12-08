import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dustFor } from '../src/data/atmosphere';
import { baseById } from '../src/data/bases';
import { BASE_LAYER } from '../src/scene/baseKit/baseLighting';
import type { BaseNode } from '../src/scene/bases';
import { MissionRocket } from '../src/scene/missionRocket';
import { PadDust } from '../src/scene/padDust';
import { Rocket, type RocketOptions } from '../src/scene/rocketKit';

afterEach(() => {
  vi.restoreAllMocks();
});

const makePad = (baseId: string): BaseNode => {
  const mesh = new THREE.Group();
  const tilt = new THREE.Group();
  const group = new THREE.Group();
  group.position.set(10, 0, 0);
  group.scale.setScalar(0.1);
  group.updateMatrixWorld(true);
  mesh.updateMatrixWorld(true);
  tilt.updateMatrixWorld(true);
  return {
    base: baseById(baseId)!,
    group,
    body: { mesh, tilt, body: { radius: 1 } },
    pad: group,
  } as unknown as BaseNode;
};

describe('MissionRocket', () => {
  it('builds lazily on first group() read, adds rocket and dust to the scene, and disposes each once on free()', () => {
    const scene = new THREE.Scene();
    const opts: RocketOptions = { quality: 'high', textureSize: 64 };
    const vehicle = new MissionRocket(scene, () => opts);

    expect(vehicle.stats()).toBeNull();
    expect(vehicle.roots()).toEqual([]);
    expect(scene.children).toHaveLength(0);

    const rocketDispose = vi.spyOn(Rocket.prototype, 'dispose');
    const dustDispose = vi.spyOn(PadDust.prototype, 'dispose');

    const group = vehicle.group(true);
    expect(vehicle.group(true)).toBe(group);
    expect(vehicle.roots()).toHaveLength(2);
    expect(vehicle.roots()[0]).toBe(group);
    expect(scene.children).toEqual(vehicle.roots());
    expect(vehicle.stats()).not.toBeNull();

    vehicle.free();
    vehicle.free(); // second free must be a no-op
    expect(rocketDispose).toHaveBeenCalledTimes(1);
    expect(dustDispose).toHaveBeenCalledTimes(1);
    expect(vehicle.stats()).toBeNull();
    expect(vehicle.roots()).toEqual([]);
    expect(scene.children).toHaveLength(0);
  });

  it('rebuilds when quality options change and preserves booster separation on rebuild', () => {
    const scene = new THREE.Scene();
    let opts: RocketOptions = { quality: 'high', textureSize: 64 };
    const vehicle = new MissionRocket(scene, () => opts);

    const rocketDispose = vi.spyOn(Rocket.prototype, 'dispose');
    const dustDispose = vi.spyOn(PadDust.prototype, 'dispose');
    const separate = vi.spyOn(Rocket.prototype, 'separate');

    const first = vehicle.group(true);
    expect(separate).not.toHaveBeenCalled();

    // Unchanged options keep the existing rocket and dust.
    vehicle.sync();
    expect(vehicle.group(true)).toBe(first);
    expect(rocketDispose).not.toHaveBeenCalled();

    // Changing quality frees once and rebuilds with booster separated when stacked=false.
    opts = { quality: 'low', textureSize: 64 };
    vehicle.sync();
    expect(rocketDispose).toHaveBeenCalledTimes(1);
    expect(dustDispose).toHaveBeenCalledTimes(1);

    const rebuilt = vehicle.group(false);
    expect(rebuilt).not.toBe(first);
    expect(separate).toHaveBeenCalledTimes(1);
    expect(separate).toHaveBeenCalledWith(true);

    vehicle.free();
  });

  it('caches layer/shadow updates by key and reapplies them after a rebuild', () => {
    const scene = new THREE.Scene();
    let opts: RocketOptions = { quality: 'high', textureSize: 64 };
    const vehicle = new MissionRocket(scene, () => opts);
    const setShadows = vi.spyOn(Rocket.prototype, 'setShadows');

    vehicle.group(true);
    vehicle.setLayers(true, true, true, true);
    vehicle.setLayers(true, true, true, true); // same key: no redundant work
    expect(setShadows).toHaveBeenCalledTimes(1);
    expect(setShadows).toHaveBeenLastCalledWith(true);

    const [rocketRoot, dustRoot] = vehicle.roots();
    expect(rocketRoot.layers.test(new THREE.Layers())).toBe(false);
    const baseLayer = new THREE.Layers();
    baseLayer.set(BASE_LAYER);
    expect(rocketRoot.layers.test(baseLayer)).toBe(true);
    expect(dustRoot.layers.test(baseLayer)).toBe(true);

    // Changing quality resets the cached layer key on the rebuilt kit.
    opts = { quality: 'low', textureSize: 64 };
    vehicle.sync();
    vehicle.group(true);
    vehicle.setLayers(true, true, true, true);
    expect(setShadows).toHaveBeenCalledTimes(2);
    expect(setShadows).toHaveBeenLastCalledWith(true);

    vehicle.free();
  });

  it('retains night dimming and active pad across settling dust frames', () => {
    const scene = new THREE.Scene();
    const vehicle = new MissionRocket(scene, () => ({ quality: 'low', textureSize: 64 }));
    const camera = new THREE.PerspectiveCamera();
    const dustUpdate = vi.spyOn(PadDust.prototype, 'update');
    const rocketNight = vi.spyOn(Rocket.prototype, 'setNight');

    // Setting night before build stores it safely without throwing.
    vehicle.setNight(0.65, true);
    expect(rocketNight).not.toHaveBeenCalled();

    vehicle.group(true);
    vehicle.setNight(0.65, true);
    expect(rocketNight).toHaveBeenCalledWith(0.65, true);

    const jezero = makePad('jezero');
    const expectedDust = dustFor(jezero.base.body);
    vehicle.updateDust(0.05, camera, 0.8, jezero);
    expect(vehicle.dustPad).toBe(jezero);
    expect(dustUpdate).toHaveBeenLastCalledWith(
      0.05,
      expect.anything(),
      camera,
      0.8,
      expectedDust.amount,
      expectedDust.color,
      0.65,
    );

    // Subsequent frame with activePad=null keeps settling on the remembered pad.
    vehicle.updateDust(0.05, camera, 0, null);
    expect(vehicle.dustPad).toBe(jezero);
    expect(dustUpdate).toHaveBeenLastCalledWith(
      0.05,
      expect.anything(),
      camera,
      0,
      expectedDust.amount,
      expectedDust.color,
      0.65,
    );

    vehicle.free();
  });
});
