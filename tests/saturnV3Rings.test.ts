import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { createV2Profile } from '../src/saturn/v2Rings';
import { createV3Rings } from '../src/saturn/v3Rings';

it.each([2048,4096,8192])('shares the shadow profile and owns only its scattering data at width %i', width => {
  const profile = createV2Profile(width);
  const dust = new THREE.Texture();
  const releaseDust = vi.spyOn(dust,'dispose');
  const releaseProfile = vi.spyOn(profile,'dispose');
  const ring = createV3Rings(profile,2.36,4.66,2,dust);
  const {uniforms} = ring.material;
  const lut = uniforms.uPhase.value as THREE.DataTexture;
  const releaseLut = vi.spyOn(lut,'dispose');
  expect(ring.material.defines.FINE_ICE).toBe(width === 8192 ? 1 : 0);
  expect(uniforms.uSpan.value.toArray()).toEqual([1.18,2.33]);
  expect(uniforms.uProfile.value).toBe(profile);
  expect(uniforms.uDust.value).toBe(dust);
  expect(dust.wrapS).toBe(THREE.RepeatWrapping);
  expect(dust.wrapT).toBe(THREE.RepeatWrapping);
  expect(ring.material.forceSinglePass).toBe(true);
  expect(ring.material.depthWrite).toBe(false);
  expect(ring.geometry.parameters.innerRadius).toBeCloseTo(2.14);
  expect(ring.geometry.parameters.outerRadius).toBeCloseTo(4.77);
  ring.geometry.dispose();
  ring.material.dispose();
  expect(releaseLut).toHaveBeenCalledOnce();
  expect(releaseProfile).not.toHaveBeenCalled();
  expect(releaseDust).not.toHaveBeenCalled();
  profile.dispose();
  dust.dispose();
});

it('attenuates the forward peak and raises scattered return as the ice gets denser', () => {
  const profile = createV2Profile(2048);
  const dust = new THREE.Texture();
  const ring = createV3Rings(profile,1.18,2.33,1,dust);
  const lut = ring.material.uniforms.uPhase.value as THREE.DataTexture;
  const {width,height,data} = lut.image;
  if (!data) throw new Error('missing scattering table');
  const sample = (x:number,y:number,c:number) => (data as Uint8Array)[4*(y*width+x)+c];
  for (let y=1;y<height;y++) {
    expect(sample(0,y,0)).toBeLessThan(sample(0,y-1,0));
    expect(sample(width-1,y,1)).toBeGreaterThan(sample(width-1,y-1,1));
    expect(sample(0,y,2)).toBeGreaterThanOrEqual(sample(0,y-1,2));
  }
  expect(sample(0,0,0)).toBe(255);
  expect(sample(width-1,height-1,1)).toBe(255);
  expect(sample(0,height-1,2)).toBeGreaterThan(200);
  ring.material.dispose();
  ring.geometry.dispose();
  profile.dispose();
  dust.dispose();
});
