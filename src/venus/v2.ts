import * as THREE from 'three';
import type { BodyNode } from '../planets/planet';
import { createV2Material } from './v2Material';
import { createV2Halo } from './v2Halo';
export { createVenusFocus } from './focus';

type Tier = 'lite' | 'high' | 'ultra';
const maps = {
  lite: new URL('./density1024.webp', import.meta.url),
  high: new URL('./density2048.webp', import.meta.url),
  ultra: new URL('./density4096.webp', import.meta.url),
};
export async function installVenusV2(node: BodyNode, tier: Tier) {
  const loader = new THREE.TextureLoader();
  const texture = await loader.loadAsync(maps[tier].href);
  const fine = tier === 'ultra' ? new URL('./fine2048.webp', import.meta.url) : new URL('./fine512.webp', import.meta.url);
  const detail = tier === 'lite' ? null : await loader.loadAsync(fine.href).catch(() => null);
  const original = node.mesh.material;
  const originalHalo = node.atmosphere;
  const visible = originalHalo?.visible ?? true;
  const material = createV2Material(texture, detail, tier);
  const halo = createV2Halo();
  halo.scale.copy(node.mesh.scale);
  node.tilt.add(halo);
  node.mesh.material = material;
  if (originalHalo) originalHalo.visible = false;
  let elapsed = 0;
  return {
    conserve(active: boolean) { material.uniforms.uConserve.value = active; },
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
      detail?.dispose();
    },
  };
}
