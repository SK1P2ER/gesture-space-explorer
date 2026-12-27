import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { installVenusV3 } from '../src/venus/v3';

function makeVenus() {
  const original = new THREE.MeshStandardMaterial();
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(), original);
  const atmosphere = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  const tilt = new THREE.Group();
  mesh.scale.setScalar(1.7);
  tilt.add(mesh, atmosphere);
  const node = { mesh, atmosphere, tilt } as unknown as Parameters<typeof installVenusV3>[0];
  const release = () => {
    mesh.geometry.dispose();
    original.dispose();
    atmosphere.geometry.dispose();
    atmosphere.material.dispose();
  };
  return { node, mesh, original, atmosphere, tilt, release };
}

it.each(['atlas', 'weather'])('keeps the original planet and frees any loaded maps on %s failure', async stage => {
  const { node, mesh, original, atmosphere, release } = makeVenus();
  const loader = vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync');
  const atlas = new THREE.Texture<HTMLImageElement>();
  const free = vi.spyOn(atlas, 'dispose');
  if (stage === 'weather') loader.mockResolvedValueOnce(atlas);
  loader.mockRejectedValue(new Error('offline'));
  try {
    await expect(installVenusV3(node, 'high')).rejects.toThrow();
    expect(mesh.material).toBe(original);
    expect(mesh.children).toHaveLength(0);
    expect(atmosphere.visible).toBe(true);
    expect(free).toHaveBeenCalledTimes(stage === 'weather' ? 1 : 0);
  } finally {
    loader.mockRestore();
    release();
  }
});

it.each([
  ['lite', 2, false],
  ['high', 3, false],
  ['ultra', 4, false],
  ['high', 3, true],
] as const)('V3 %s loads %i layers, optional detail failure %s', async (tier, decks, missing) => {
  const { node, mesh, original, atmosphere, release } = makeVenus();
  const atlas = new THREE.Texture<HTMLImageElement>();
  const weather = new THREE.Texture<HTMLImageElement>();
  const detail = new THREE.Texture<HTMLImageElement>();
  const free = [atlas, weather, detail].map(map => vi.spyOn(map, 'dispose'));
  const loader = vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync')
    .mockResolvedValueOnce(atlas).mockResolvedValueOnce(weather);
  if (missing) loader.mockRejectedValueOnce(new Error('optional map missing'));
  else loader.mockResolvedValueOnce(detail);
  const detailed = tier !== 'lite' && !missing;
  try {
    const effect = await installVenusV3(node, tier);
    const material = node.mesh.material as THREE.ShaderMaterial;
    const shell = mesh.children[0] as THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
    try {
      expect(loader).toHaveBeenCalledTimes(tier === 'lite' ? 2 : 3);
      expect(material.uniforms.uAtlas.value).toBe(atlas);
      expect(material.uniforms.uWeather.value).toBe(weather);
      expect(material.uniforms.uDetail.value).toBe(detailed ? detail : null);
      expect(material.defines.DECKS).toBe(decks);
      expect(material.defines.MICRO_DETAIL).toBe(detailed ? 1 : 0);
      expect(atmosphere.visible).toBe(false);
      expect(shell.scale.toArray()).toEqual([1, 1, 1]);
      expect(shell.material.uniforms.uWeather.value).toBe(weather);
      effect.advance(.02);
      expect(material.uniforms.uTime.value).toBeCloseTo(.02);
      for (const active of [true, false]) {
        effect.conserve(active);
        expect(material.uniforms.uConserve.value).toBe(active);
      }
    } finally {
      effect.dispose();
    }
    expect(mesh.material).toBe(original);
    expect(mesh.children).toHaveLength(0);
    expect(atmosphere.visible).toBe(true);
    expect(free.map(spy => spy.mock.calls.length)).toEqual([1, 1, detailed ? 1 : 0]);
  } finally {
    loader.mockRestore();
    release();
  }
});
