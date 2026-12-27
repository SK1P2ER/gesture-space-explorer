import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { createV2Profile } from '../src/saturn/v2Rings';
import { createV4Rings } from '../src/saturn/v4Rings';

it.each([2048,4096,8192])('shares the shadow profile and owns only its scattering data at width %i', width => {
  const profile = createV2Profile(width);
  const dust = new THREE.Texture();
  const releaseDust = vi.spyOn(dust,'dispose');
  const releaseProfile = vi.spyOn(profile,'dispose');
  const ring = createV4Rings(profile,2.36,4.66,2,dust);
  const {uniforms} = ring.material;
  const lut = uniforms.uPhase.value as THREE.DataTexture;
  const releaseLut = vi.spyOn(lut,'dispose');
  const strands = uniforms.uRinglets.value as THREE.DataTexture;
  const releaseStrands = vi.spyOn(strands,'dispose');
  expect(strands.image.width).toBe(width);
  expect(strands.image.height).toBe(1);
  expect(strands.image.data?.length).toBe(width * 4);
  expect(strands.generateMipmaps).toBe(true);
  expect(strands.minFilter).toBe(THREE.LinearMipmapLinearFilter);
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
  expect(releaseStrands).toHaveBeenCalledOnce();
  expect(releaseProfile).not.toHaveBeenCalled();
  expect(releaseDust).not.toHaveBeenCalled();
  profile.dispose();
  dust.dispose();
});

it('resolves thousands of radial peaks with progressively wider spacing in the other channels', () => {
  const profile = createV2Profile(8192);
  const dust = new THREE.Texture();
  const ring = createV4Rings(profile,1.18,2.33,1,dust);
  const strands = ring.material.uniforms.uRinglets.value as THREE.DataTexture;
  const pixels = strands.image.data as Uint8Array;
  const counts = [0,1,2].map(channel => {
    let count = 0;
    for (let i = 4 + channel; i < pixels.length - 4; i += 4) {
      if (pixels[i] > pixels[i-4] && pixels[i] >= pixels[i+4]) count++;
    }
    return count;
  });
  expect(counts[0]).toBeGreaterThan(70);
  expect(counts[1]).toBeGreaterThan(counts[0]);
  expect(counts[1]).toBeGreaterThan(350);
  expect(counts[2]).toBeGreaterThan(2000);
  ring.material.dispose();
  ring.geometry.dispose();
  profile.dispose();
  dust.dispose();
});

it('attenuates the forward peak and raises scattered return as the ice gets denser', () => {
  const profile = createV2Profile(2048);
  const dust = new THREE.Texture();
  const ring = createV4Rings(profile,1.18,2.33,1,dust);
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

it.each([2048,4096])('keeps the full ring pattern when filtering to width %i', width => {
  const dust = new THREE.Texture();
  const profiles = [createV2Profile(8192),createV2Profile(width)];
  const rings = profiles.map(p => createV4Rings(p,1.18,2.33,1,dust));
  const [full, filtered] = rings.map(r =>
    (r.material.uniforms.uRinglets.value as THREE.DataTexture).image.data as Uint8Array);
  const stride = 8192 / width;
  const expected = new Uint8Array(width * 4);
  for (let i=0; i<expected.length; ++i) {
    let sum = 0;
    const offset = Math.floor(i/4)*stride*4 + i%4;
    for (let j=0; j<stride; ++j) sum += full[offset+4*j];
    expected[i] = Math.round(sum/stride);
  }
  expect(filtered.every((value, i) => value === expected[i])).toBe(true);
  for (const ring of rings) {
    ring.geometry.dispose();
    ring.material.dispose();
  }
  profiles.forEach(p => p.dispose());
  dust.dispose();
});
