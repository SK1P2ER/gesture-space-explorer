import * as THREE from 'three';
import type { CameraRig } from '../scene/cameraRig';
import type { BodyNode } from '../planets/planet';
import { createViews } from './v4Views';
import { createV3Ice } from './v4Ice';
import { createTour } from './v4Tour';
import { createV4Rings } from './v4Rings';
import { createV2Profile } from './v2Rings';
import { createV4Bands } from './v4Bands';
import { createSaturnSky } from './v4Sky';

type Tier = 'ultra' | 'balanced' | 'high' | 'lite';
export async function installSaturnV3(node: BodyNode, tier: Tier, rig: CameraRig, scene: THREE.Scene, ownSky: boolean) {
  const old = node.tilt.children.find(o => o instanceof THREE.Mesh && o.geometry instanceof THREE.RingGeometry);
  if (!old || !node.body.ring) throw new Error('Saturn ring missing');
  const { inner, outer } = node.body.ring;
  const r = node.body.radius;
  const ultra = tier === 'ultra', lite = tier === 'lite';
  const urls = ultra ? [
    new URL('./v4belts4096.webp',import.meta.url),new URL('./wisps2048.webp',import.meta.url),
    new URL('./flow2048.webp',import.meta.url),new URL('./v4fracture2048.webp',import.meta.url),
    new URL('./v4polar2048.webp',import.meta.url),new URL('./v4dust1024.webp',import.meta.url)
  ] : lite ? [
    new URL('./v4belts1024.webp',import.meta.url),new URL('./wisps512.webp',import.meta.url),
    new URL('./flow512.webp',import.meta.url),new URL('./v4fracture512.webp',import.meta.url),
    new URL('./v4polar512.webp',import.meta.url),new URL('./v4dust256.webp',import.meta.url)
  ] : [
    new URL('./v4belts2048.webp',import.meta.url),new URL('./wisps1024.webp',import.meta.url),
    new URL('./flow1024.webp',import.meta.url),new URL('./v4fracture512.webp',import.meta.url),
    new URL('./v4polar1024.webp',import.meta.url),new URL('./v4dust512.webp',import.meta.url)
  ];
  if(ownSky) urls.push(ultra ? new URL('./v4sky2048.webp',import.meta.url) : lite ? new URL('./v4sky512.webp',import.meta.url) : new URL('./v4sky1024.webp',import.meta.url));
  const loader = new THREE.TextureLoader();
  const results = await Promise.allSettled(urls.map(url=>loader.loadAsync(url.href)));
  const maps = results.flatMap(item=>item.status === 'fulfilled' ? [item.value] : []);
  if (maps.length !== urls.length) {
    maps.forEach(map=>map.dispose());
    throw new Error('Incomplete Saturn V4 texture set');
  }
  const [atlas,detail,flow,crystal,polar,dust] = maps;
  const profile = createV2Profile(ultra ? 8192 : lite ? 2048 : 4096);
  const bands = createV4Bands(atlas,profile,inner,outer,detail,flow,tier,polar);
  const rings = createV4Rings(profile,inner*r,outer*r,r,dust);
  const ice = createV3Ice(profile,crystal,r,tier);
  const sky = ownSky ? createSaturnSky(scene,maps[6]) : null;
  const views = createViews(node,rig);
  const tour = createTour(node,rig,views);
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
