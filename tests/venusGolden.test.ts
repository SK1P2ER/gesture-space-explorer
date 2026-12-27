import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { ATMOSPHERE_SHELL } from '../src/data/scale';
import { createVenusHalo } from '../src/venus/halo';
import { createVenusMaterial } from '../src/venus/material';

it('keeps the golden shell within the existing atmospheric clearance as the planet is scaled', () => {
  const halo = createVenusHalo();
  const planet = new THREE.Group();
  planet.add(halo);
  try {
    for (const radius of [1, 1.96, 4]) {
      planet.scale.setScalar(radius);
      planet.updateMatrixWorld();
      const bounds = new THREE.Box3().setFromObject(halo, true);
      const edge = radius * ATMOSPHERE_SHELL;
      for (const axis of ['x', 'y', 'z'] as const) {
        expect(bounds.min[axis]).toBeCloseTo(-edge, 5);
        expect(bounds.max[axis]).toBeCloseTo(edge, 5);
      }
    }
    expect(halo.material.uniforms.shellDepth.value).toBeCloseTo(ATMOSPHERE_SHELL - 1);
    expect(halo.material).toMatchObject({
      side: THREE.BackSide, depthTest: true, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
    });
  } finally {
    planet.remove(halo);
    halo.geometry.dispose();
    halo.material.dispose();
  }
});

it('uses the packed cloud data unchanged, repeating longitude and preserving the north-to-south UVs', () => {
  const pixels = new Uint8Array([45, 93, 175, 255, 73, 82, 10, 255]);
  const original = pixels.slice();
  const texture = new THREE.DataTexture(pixels, 2, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = true;
  texture.wrapT = THREE.RepeatWrapping;
  const disposed = vi.fn();
  texture.addEventListener('dispose', disposed);
  const a = createVenusMaterial(texture);
  const b = createVenusMaterial(texture);
  try {
    expect(a.uniforms.uClouds.value).toBe(texture);
    expect(a.transparent).toBe(false);
    expect(a.depthWrite).toBe(true);
    expect(texture.colorSpace).toBe(THREE.NoColorSpace);
    expect(texture.flipY).toBe(false);
    expect(texture.wrapS).toBe(THREE.RepeatWrapping);
    expect(texture.wrapT).toBe(THREE.ClampToEdgeWrapping);
    a.uniforms.uTime.value = 42;
    expect(b.uniforms.uTime.value).toBe(0);
    expect(texture.image.data).toEqual(original);
  } finally {
    a.dispose();
    b.dispose();
    texture.dispose();
  }
  expect(disposed).toHaveBeenCalledTimes(1);
});

it('restores the original surface and halo and leaves the shared mesh intact', async () => {
  const { installGoldenVenus } = await import('../src/venus');
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(), new THREE.MeshStandardMaterial());
  const atmosphere = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  const tilt = new THREE.Group();
  mesh.scale.setScalar(1.7);
  tilt.add(mesh, atmosphere);
  const node = { mesh, atmosphere, tilt } as unknown as Parameters<typeof installGoldenVenus>[0];
  const original = mesh.material;
  const texture = new THREE.Texture<HTMLImageElement>();
  const disposed = vi.fn();
  texture.addEventListener('dispose', disposed);
  const loader = vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(texture);
  try {
    await expect(installGoldenVenus(node)).rejects.toThrow('offline');
    expect(mesh.material).toBe(original);
    expect(atmosphere.visible).toBe(true);
    const effect = await installGoldenVenus(node);
    expect(atmosphere.visible).toBe(false);
    expect(tilt.getObjectByName('Venus golden limb')?.scale.equals(mesh.scale)).toBe(true);
    effect.advance(.02);
    expect((node.mesh.material as THREE.ShaderMaterial).uniforms.uTime.value).toBe(.02);
    effect.dispose();
    expect(mesh.material).toBe(original);
    expect(tilt.children).toEqual([mesh, atmosphere]);
    expect(atmosphere.visible).toBe(true);
    expect(disposed).toHaveBeenCalledOnce();
  } finally {
    loader.mockRestore();
    mesh.geometry.dispose();
    original.dispose();
    atmosphere.geometry.dispose();
    atmosphere.material.dispose();
  }
});
