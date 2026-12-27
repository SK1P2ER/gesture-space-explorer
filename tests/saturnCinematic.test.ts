import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { BODIES } from '../src/data/bodies';
import type { BodyNode } from '../src/planets/planet';
import { installSaturn } from '../src/saturn';

function saturnFixture() {
  const body = BODIES.find(b => b.id === 'saturn')!;
  const original = new THREE.MeshStandardMaterial();
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(), original);
  mesh.scale.setScalar(body.radius);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(body.ring!.inner * body.radius, body.ring!.outer * body.radius),
    new THREE.MeshStandardMaterial(),
  );
  const atmosphere = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  const tilt = new THREE.Group();
  tilt.add(mesh, ring, atmosphere);
  const node = { body, mesh, atmosphere, tilt } as unknown as BodyNode;
  function checkRestored() {
    expect(mesh.material).toBe(original);
    expect(tilt.children).toEqual([mesh, ring, atmosphere]);
    expect(ring.visible).toBe(true);
    expect(atmosphere.visible).toBe(true);
  }
  function release() {
    for (const child of [mesh, ring, atmosphere]) {
      child.geometry.dispose();
      child.material.dispose();
    }
  }
  return { node, mesh, tilt, ring, atmosphere, checkRestored, release };
}

it('leaves Saturn and its rings untouched if the belt atlas is unavailable', async () => {
  const fixture = saturnFixture();
  const loader = vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockRejectedValue(new Error('offline'));
  try {
    await expect(installSaturn(fixture.node, true)).rejects.toThrow();
    fixture.checkRestored();
  } finally {
    loader.mockRestore();
    fixture.release();
  }
});

it.each([
  { mobile: false, low: false, size: 4096 },
  { mobile: true, low: false, size: 2048 },
  { mobile: true, low: true, size: 1024 },
])('shares the ring shadow profile, animates and releases Saturn at $size', async ({ mobile, low, size }) => {
  const fixture = saturnFixture();
  const { node, tilt, ring, atmosphere } = fixture;
  const atlas = new THREE.Texture<HTMLImageElement>();
  const freeAtlas = vi.spyOn(atlas, 'dispose');
  const loader = vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockResolvedValue(atlas);
  try {
    const effect = await installSaturn(node, mobile, low);
    const bands = node.mesh.material as THREE.ShaderMaterial;
    const profile = bands.uniforms.uProfile.value as THREE.DataTexture;
    const freeProfile = vi.spyOn(profile, 'dispose');
    try {
      expect(loader).toHaveBeenCalledOnce();
      expect(loader.mock.calls[0][0]).toContain('belts' + size);
      expect(ring.visible).toBe(false);
      expect(atmosphere.visible).toBe(false);
      expect(bands.uniforms.uAtlas.value).toBe(atlas);
      const ice = tilt.children.find(o => o instanceof THREE.Mesh && o.material.name === 'Saturn ice and dust') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
      expect(ice.material.uniforms.uProfile.value).toBe(profile);
      expect(ice.material.uniforms.uSpan.value.x).toBeCloseTo(bands.uniforms.uRadii.value.x);
      expect(ice.material.uniforms.uSpan.value.y).toBeCloseTo(bands.uniforms.uRadii.value.y);
      effect.advance(.02);
      expect(bands.uniforms.uTime.value).toBeCloseTo(.02);
    } finally {
      effect.dispose();
    }
    fixture.checkRestored();
    expect(freeProfile).toHaveBeenCalledOnce();
    expect(freeAtlas).toHaveBeenCalledOnce();
  } finally {
    loader.mockRestore();
    fixture.release();
  }
});
