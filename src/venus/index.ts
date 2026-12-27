import * as THREE from 'three';
import type { BodyNode } from '../planets/planet';
import { createVenusHalo } from './halo';
import { createVenusMaterial } from './material';

/** Replace only the shading. Keep picking, orbital coordinates and the normal texture manager intact. */
export async function installGoldenVenus(node: BodyNode) {
  const texture = await new THREE.TextureLoader().loadAsync(new URL('./clouds.jpg', import.meta.url).href);
  const original = node.mesh.material;
  const originalHalo = node.atmosphere;
  const visible = originalHalo?.visible ?? true;
  const material = createVenusMaterial(texture);
  const halo = createVenusHalo();
  halo.scale.copy(node.mesh.scale);
  node.tilt.add(halo);
  node.mesh.material = material;
  if (originalHalo) originalHalo.visible = false;
  let elapsed = 0;
  return {
    advance(dt: number) {
      elapsed += Math.min(.1, Math.max(0, dt));
      material.uniforms.uTime.value = elapsed;
    },
    dispose() {
      node.tilt.remove(halo);
      node.mesh.material = original;
      if (originalHalo) originalHalo.visible = visible;
      halo.geometry.dispose();
      halo.material.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
