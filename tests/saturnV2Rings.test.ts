import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createV2Profile, createV2Rings } from '../src/saturn/v2Rings';

it.each([8192,4096,2048])('keeps the divisions open at width %i', width => {
  const profile = createV2Profile(width);
  const data = profile.image.data as Uint8Array;
  const sample = (u:number, c = 3) => data[4 * Math.floor(u * width) + c];
  expect(data.length).toBe(width * 4);
  expect(profile.minFilter).toBe(THREE.LinearMipmapLinearFilter);
  expect(profile.generateMipmaps).toBe(true);
  expect(sample(.69)).toBe(0);
  expect(sample(.912)).toBe(0);
  expect(sample(.292)).toBeGreaterThan(sample(.12));
  expect(sample(.292,0)).toBeGreaterThan(sample(.292,2));
  expect(sample(.55,0)).toBeLessThan(sample(.55,2));
  profile.dispose();
});

it('extends the dust mesh without moving the optical span or owning the profile', () => {
  const profile = createV2Profile(2048);
  const disposed = vi.fn();
  profile.addEventListener('dispose', disposed);
  const rings = createV2Rings(profile, 2.36, 4.66, 2);
  expect(rings.geometry.parameters.innerRadius).toBeLessThan(2.36);
  expect(rings.geometry.parameters.outerRadius).toBeGreaterThan(4.66);
  expect(rings.material.uniforms.uSpan.value.toArray()).toEqual([1.18, 2.33]);
  expect(rings.material.uniforms.uProfile.value).toBe(profile);
  expect(rings.material.uniforms.uTime.value).toBe(0);
  expect(rings.material.forceSinglePass).toBe(true);
  expect(rings.material.depthWrite).toBe(false);
  rings.material.dispose();
  rings.geometry.dispose();
  expect(disposed).not.toHaveBeenCalled();
  profile.dispose();
});
