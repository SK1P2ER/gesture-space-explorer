import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { createIce } from '../src/saturn/ice';

it.each([['ultra', 80000], ['balanced', 35000], ['high', 12000], ['lite', 3000]] as const)(
  'uses one fixed orbital buffer and respects the %s draw budget',
  (tier, total) => {
    const atlas = new THREE.Texture(), profile = new THREE.Texture();
    const ice = createIce(profile, atlas, 2, tier);
    const { mesh } = ice;
    const attr = mesh.geometry.getAttribute('aOrbitSeed');
    expect(attr.count).toBe(total);
    expect(mesh.visible).toBe(false);
    expect(mesh.geometry.instanceCount).toBe(0);
    const snapshot = attr.array.slice();
    let minR = Infinity, maxR = 0;
    for (let i = 0; i < total; i++) {
      const r = attr.getY(i);
      minR = Math.min(minR, r);
      maxR = Math.max(maxR, r);
    }
    expect(minR).toBeGreaterThan(1.18);
    expect(maxR).toBeLessThan(2.33);
    ice.update(12, 1, false);
    expect(mesh.visible).toBe(true);
    expect(mesh.geometry.instanceCount).toBe(total);
    expect(mesh.material.uniforms.uTime.value).toBe(12);
    ice.update(13, .5, true);
    expect(mesh.geometry.instanceCount).toBe(total / 4);
    expect(mesh.material.uniforms.uClose.value).toBe(.5);
    ice.update(13, 0, true);
    expect(mesh.visible).toBe(false);
    expect(mesh.geometry.instanceCount).toBe(0);
    expect(attr.array.every((v, i) => v === snapshot[i])).toBe(true);
    const freed = vi.fn();
    profile.addEventListener('dispose', freed);
    atlas.addEventListener('dispose', freed);
    const parent = new THREE.Group();
    parent.add(mesh);
    ice.dispose();
    expect(parent.children).toHaveLength(0);
    expect(freed).not.toHaveBeenCalled();
    profile.dispose();
    atlas.dispose();
  },
);
