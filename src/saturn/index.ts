import * as THREE from 'three';
import type { BodyNode } from '../planets/planet';
import { createRingProfile } from './profile';
import { createSaturnRings } from './rings';
import { createSaturnBands } from './bands';

export async function installSaturn(node: BodyNode, mobile: boolean, low = false) {
  const oldRing = node.tilt.children.find(o => o instanceof THREE.Mesh && o.geometry instanceof THREE.RingGeometry);
  if (!node.body.ring || !oldRing) throw new Error('Missing planetary ring');
  const {inner, outer} = node.body.ring;
  const radius = node.body.radius;
  const url = low ? new URL('./belts1024.webp', import.meta.url)
    : mobile ? new URL('./belts2048.webp', import.meta.url) : new URL('./belts4096.webp', import.meta.url);
  const atlas = await new THREE.TextureLoader().loadAsync(url.href);
  const profile = createRingProfile();
  const bands = createSaturnBands(atlas, profile, inner, outer);
  const rings = createSaturnRings(profile, inner * radius, outer * radius, radius);
  const original = node.mesh.material;
  const wasVisible = oldRing.visible;
  const halo = node.atmosphere;
  const haloVisible = halo?.visible ?? false;
  oldRing.visible = false;
  if (halo) halo.visible = false;
  node.mesh.material = bands;
  node.tilt.add(rings);
  return {
    advance(dt: number) { bands.uniforms.uTime.value += Math.min(.1, Math.max(0, dt)); },
    dispose() {
      node.tilt.remove(rings);
      node.mesh.material = original;
      oldRing.visible = wasVisible;
      if (halo) halo.visible = haloVisible;
      rings.geometry.dispose();
      rings.material.dispose();
      bands.dispose();
      atlas.dispose();
      profile.dispose();
    },
  };
}
