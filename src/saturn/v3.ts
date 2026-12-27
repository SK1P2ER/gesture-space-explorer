import * as THREE from 'three';
import type { CameraRig } from '../scene/cameraRig';
import type { BodyNode } from '../planets/planet';
import { createViews } from './views';
import { createV3Ice } from './v3Ice';
import { createTour } from './tour';
import { createV3Rings } from './v3Rings';
import { createV2Profile } from './v2Rings';
import { createV3Bands } from './v3Bands';
import { createSaturnSky } from './sky';

type Tier = 'ultra' | 'balanced' | 'high' | 'lite';
export async function installSaturnV3(node: BodyNode, tier: Tier, rig: CameraRig, scene: THREE.Scene, ownSky: boolean) {
  const old = node.tilt.children.find(o => o instanceof THREE.Mesh && o.geometry instanceof THREE.RingGeometry);
  if (!old || !node.body.ring) throw new Error('Saturn ring missing');
  const { inner, outer } = node.body.ring;
  const r = node.body.radius;
  const ultra = tier === 'ultra', lite = tier === 'lite';
  const urls = ultra ? [
    new URL('./belts4096.webp',import.meta.url),new URL('./wisps2048.webp',import.meta.url),
    new URL('./flow2048.webp',import.meta.url),new URL('./fracture2048.webp',import.meta.url),
    new URL('./polar2048.webp',import.meta.url),new URL('./dust1024.webp',import.meta.url)
  ] : lite ? [
    new URL('./belts1024.webp',import.meta.url),new URL('./wisps512.webp',import.meta.url),
    new URL('./flow512.webp',import.meta.url),new URL('./fracture512.webp',import.meta.url),
    new URL('./polar512.webp',import.meta.url),new URL('./dust256.webp',import.meta.url)
  ] : [
    new URL('./belts2048.webp',import.meta.url),new URL('./wisps1024.webp',import.meta.url),
    new URL('./flow1024.webp',import.meta.url),new URL('./fracture512.webp',import.meta.url),
    new URL('./polar1024.webp',import.meta.url),new URL('./dust512.webp',import.meta.url)
  ];
  const loader = new THREE.TextureLoader();
  const results = await Promise.allSettled(urls.map(url=>loader.loadAsync(url.href)));
  const maps = results.flatMap(item=>item.status === 'fulfilled' ? [item.value] : []);
  if (maps.length !== urls.length) {
    maps.forEach(map=>map.dispose());
    throw new Error('Incomplete Saturn V2 texture set');
  }
  const [atlas,detail,flow,crystal,polar,dust] = maps;
  const profile = createV2Profile(ultra ? 8192 : lite ? 2048 : 4096);
  const bands = createV3Bands(atlas,profile,inner,outer,detail,flow,tier,polar);
  const rings = createV3Rings(profile,inner*r,outer*r,r,dust);
  const ice = createV3Ice(profile,crystal,r,tier);
  const sky = ownSky ? createSaturnSky(scene) : null;
  const views = createViews(node,rig);
  const tour = createTour(node,rig);
  const original = node.mesh.material;
  const halo = node.atmosphere;
  const visible = old.visible, haze = halo?.visible ?? false;
  old.visible = false;
  if (halo) halo.visible = false;
  node.mesh.material = bands;
  node.tilt.add(rings,ice.mesh);
  let time = 0, close = 0, limited = false;
  return {
    stop: tour.stop,
    apply(){
      const pass = tour.apply();
      ice.update(time,Math.max(pass,close),limited);
    },
    update(dt:number, focus:boolean, overview:boolean, hide:boolean, conserve:boolean, lang:'en'|'my'|'ja') {
      views.update(focus,hide,lang);
      tour.update(dt,focus,lang);
      sky?.update(dt,focus,rig.reducedMotion);
      if ((focus || overview) && !tour.paused && !rig.reducedMotion && !document.hidden) time += Math.min(.1,dt);
      bands.uniforms.uTime.value = rings.material.uniforms.uTime.value = time;
      bands.uniforms.uConserve.value = !focus || conserve;
      rings.material.uniforms.uConserve.value = !focus || conserve;
      limited = conserve;
      close = focus ? 1-THREE.MathUtils.smoothstep(rig.zoomDistance/r,2.35,4.2) : 0;
    },
    dispose() {
      sky?.dispose();
      tour.dispose();
      views.dispose();
      ice.dispose();
      node.mesh.material = original;
      old.visible = visible;
      if (halo) halo.visible = haze;
      node.tilt.remove(rings);
      rings.material.dispose();
      rings.geometry.dispose();
      bands.dispose();
      profile.dispose();
      maps.forEach(map=>map.dispose());
    }
  };
}
