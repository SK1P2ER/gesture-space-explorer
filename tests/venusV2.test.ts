import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { installVenusV2 } from '../src/venus/v2';

function makeVenus() {
  const original = new THREE.MeshStandardMaterial();
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(), original);
  const atmosphere = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  const tilt = new THREE.Group();
  mesh.scale.setScalar(1.7);
  tilt.add(mesh, atmosphere);
  const node = { mesh, atmosphere, tilt } as unknown as Parameters<typeof installVenusV2>[0];
  const release = () => {
    mesh.geometry.dispose();
    original.dispose();
    atmosphere.geometry.dispose();
    atmosphere.material.dispose();
  };
  return { node, mesh, original, atmosphere, tilt, release };
}

it('leaves the existing Venus untouched when the V2 atlas fails to load', async () => {
  const { node, mesh, original, atmosphere, tilt, release } = makeVenus();
  const loader = vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockRejectedValue(new Error('offline'));
  try {
    await expect(installVenusV2(node, 'lite')).rejects.toThrow();
    expect(mesh.material).toBe(original);
    expect(atmosphere.visible).toBe(true);
    expect(tilt.children).toEqual([mesh, atmosphere]);
  } finally {
    loader.mockRestore();
    release();
  }
});

it.each(['lite', 'high'] as const)('installs and releases the %s V2 cloud deck without replacing the planet', async tier => {
  const { node, mesh, original, atmosphere, tilt, release } = makeVenus();
  const atlas = new THREE.Texture<HTMLImageElement>();
  const detail = new THREE.Texture<HTMLImageElement>();
  const freeAtlas = vi.spyOn(atlas, 'dispose');
  const freeDetail = vi.spyOn(detail, 'dispose');
  const loader = vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync')
    .mockResolvedValueOnce(atlas).mockResolvedValueOnce(detail);
  const high = tier === 'high';
  try {
    const effect = await installVenusV2(node, tier);
    try {
      expect(loader).toHaveBeenCalledTimes(high ? 2 : 1);
      const material = node.mesh.material as THREE.ShaderMaterial;
      expect(material.uniforms.uAtlas.value).toBe(atlas);
      expect(material.uniforms.uDetail.value).toBe(high ? detail : null);
      expect(material.defines.DECKS).toBe(high ? 2 : 1);
      expect(atmosphere.visible).toBe(false);
      expect(tilt.children).toHaveLength(3);
      const shell = tilt.children.find(child => child !== mesh && child !== atmosphere);
      expect(shell?.scale.equals(mesh.scale)).toBe(true);
      effect.advance(.02);
      expect(material.uniforms.uTime.value).toBeCloseTo(.02);
    } finally {
      effect.dispose();
    }
    expect(mesh.material).toBe(original);
    expect(tilt.children).toEqual([mesh, atmosphere]);
    expect(atmosphere.visible).toBe(true);
    expect(freeAtlas).toHaveBeenCalledOnce();
    expect(freeDetail).toHaveBeenCalledTimes(high ? 1 : 0);
  } finally {
    loader.mockRestore();
    release();
  }
});
