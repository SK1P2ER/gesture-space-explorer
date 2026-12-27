import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { createV4Bands } from '../src/saturn/v4Bands';

it.each([
  ['ultra', 5], ['balanced', 4], ['high', 2], ['lite', 1],
] as const)('configures %s cloud layers without changing the shared ice profile', (tier, layers) => {
  const polar = new THREE.Texture();
  const atlas = new THREE.Texture();
  const profile = new THREE.Texture();
  const detail = new THREE.Texture();
  const flow = new THREE.Texture();
  const released = vi.fn();
  for (const map of [atlas, profile, detail, flow, polar]) map.addEventListener('dispose', released);
  const version = profile.version;
  const material = createV4Bands(atlas, profile, 1.18, 2.33, detail, flow, tier, polar);
  try {
    expect(material.name).toBe('Saturn V4 atmospheric bands');
    expect(material.defines.DECKS).toBe(layers);
    const u = material.uniforms;
    expect(u.uTime.value).toBe(0);
    expect(u.uConserve.value).toBe(false);
    expect(u.uProfile.value).toBe(profile);
    expect(u.uRadii.value.toArray()).toEqual([1.18, 2.33]);
    expect(profile.version).toBe(version);
    expect(u.uPolar.value).toBe(polar);
    expect(polar.flipY).toBe(false);
    expect(polar.wrapS).toBe(THREE.ClampToEdgeWrapping);
    expect(polar.wrapT).toBe(THREE.ClampToEdgeWrapping);
    expect(polar.colorSpace).toBe(THREE.NoColorSpace);
    expect(u.uDetail.value).toBe(detail);
    expect(u.uFlow.value).toBe(flow);
    expect(u.uAtlas.value).toBe(atlas);
    for (const map of [atlas, detail, flow]) {
      expect(map.flipY).toBe(false);
      expect(map.colorSpace).toBe(THREE.NoColorSpace);
      expect(map.wrapS).toBe(THREE.RepeatWrapping);
      expect(map.wrapT).toBe(map === detail ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping);
    }
  } finally {
    material.dispose();
    expect(released).not.toHaveBeenCalled();
    for (const map of [atlas, profile, detail, flow, polar]) map.dispose();
  }
});
