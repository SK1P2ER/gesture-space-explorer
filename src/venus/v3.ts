import * as THREE from 'three';
import type { BodyNode } from '../planets/planet';
import { createV3Material } from './v3Material';
import { createV3Halo } from './v3Halo';
export { createVenusV3Focus as createVenusFocus } from './v3Focus';

type Tier = 'lite' | 'high' | 'ultra';
const maps = {
  lite: new URL('./density1024.webp', import.meta.url),
  high: new URL('./density2048.webp', import.meta.url),
  ultra: new URL('./density4096.webp', import.meta.url),
};
export async function installVenusV3(node: BodyNode, tier: Tier) {
  const loader = new THREE.TextureLoader();
  const texture = await loader.loadAsync(maps[tier].href);
  const field = tier === 'ultra' ? new URL('./weather2048.webp', import.meta.url) : new URL('./weather1024.webp', import.meta.url);
  const weather = await loader.loadAsync(field.href).catch(error => {
    texture.dispose();
    throw error;
  });
  const fine = tier === 'ultra' ? new URL('./sulfur2048.webp', import.meta.url) : new URL('./sulfur1024.webp', import.meta.url);
  const detail = tier === 'lite' ? null : await loader.loadAsync(fine.href).catch(() => null);
  const original = node.mesh.material;
  const originalHalo = node.atmosphere;
  const visible = originalHalo?.visible ?? true;
  const material = createV3Material(texture, detail, tier, weather);
  const halo = createV3Halo(weather);
  node.mesh.add(halo);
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
      node.mesh.remove(halo);
      node.mesh.material = original;
      if (originalHalo) originalHalo.visible = visible;
      halo.geometry.dispose();
      halo.material.dispose();
      material.dispose();
      texture.dispose();
      detail?.dispose();
      weather.dispose();
    },
  };
}
