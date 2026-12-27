import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { ATMOSPHERE_SHELL } from '../src/data/scale';
import { createV3Halo } from '../src/venus/v3Halo';

it('retains the original limb radius and attenuates background light without writing depth', () => {
  const weather = new THREE.Texture();
  const halo = createV3Halo(weather);
  try {
    halo.geometry.computeBoundingSphere();
    expect(halo.geometry.boundingSphere?.radius).toBeCloseTo(ATMOSPHERE_SHELL, 5);
    expect(halo.material.uniforms.shellDepth.value).toBeCloseTo(ATMOSPHERE_SHELL - 1);
    expect(halo.material).toMatchObject({
      side: THREE.BackSide, depthTest: true, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
  } finally {
    halo.material.dispose();
    halo.geometry.dispose();
    weather.dispose();
  }
});

it('borrows the weather atlas without changing sampler state or taking ownership', () => {
  const weather = new THREE.Texture();
  const dispose = vi.spyOn(weather, 'dispose');
  weather.wrapS = THREE.RepeatWrapping;
  weather.flipY = false;
  const version = weather.version;
  const halo = createV3Halo(weather);
  try {
    expect(halo.material.uniforms.uWeather.value).toBe(weather);
    expect(weather).toMatchObject({ wrapS: THREE.RepeatWrapping, flipY: false, version });
  } finally {
    halo.material.dispose();
    halo.geometry.dispose();
    expect(dispose).not.toHaveBeenCalled();
    weather.dispose();
  }
});
