import * as THREE from 'three';
import { createSkyDome } from './skyDome';
import { P24_SUN_DIRECTION } from '../p24BlenderLook';
import { paintSkyReflection, PREVIEW_ELEVATION, SkyState } from './skyModel';
import { createPaintMaterial, PaintBatch } from './skyPaint';
import { groundAt } from '../spaceportCollision';
import type { DesignContext, DesignPart } from './types';

/** Floodlight masts round the pad, outside the exhaust zone: [x, z]. */
const MASTS = [[48, 26], [8, 54], [30, -48]] as const;
const MAST_TOP = 38;
/** Amber beacons along the edge of the square pad deck (its top is at y = 8.55). */
const BEACONS = 32, BEACON_EDGE = 48, DECK_TOP = 8.55;

/** Real light on the rocket: two spots on desktop, one on low quality. Everything else on the pad only glows. */
const FLOODS = [
  { at: [-62, 40, 58], power: 21000 },
  { at: [58, 40, -44], power: 14000 },
] as const;

export function createLighting({ scene, kit, site, low, host }: DesignContext): DesignPart {
  const root = new THREE.Group();
  root.name = 'T26 | lighting';
  const state = new SkyState(), ground = host === 'ground';
  const setSky = (elevation: number) => {
    state.set(elevation);
    if (!ground && elevation === PREVIEW_ELEVATION.day) state.sunDirection.fromArray(P24_SUN_DIRECTION).normalize(); // see previewDay()
  };
  setSky(40);

  // Pad masts, lamp heads and amber beacons.
  const paint = createPaintMaterial(), masts = new PaintBatch(), up = new THREE.Vector3(0, 1, 0);
  const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ name: 'T26 | Pad lamps' }), MASTS.length * 4 + BEACONS);
  lamps.name = 'T26 | pad lamps';
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), at = new THREE.Vector3(), size = new THREE.Vector3(), aim = new THREE.Matrix4();
  let lamp = 0;
  for (const [x, z] of MASTS) {
    const base = groundAt(site, x, z);
    masts.strut('titanium', at.set(x, base - .5, z).clone(), size.set(x, MAST_TOP, z).clone(), .55, .24, 6);
    const yaw = Math.atan2(-x, -z);
    masts.box('navy', [5.4, 2.5, .35], [x, MAST_TOP, z], yaw).box('concrete', [2.4, 1, 2.4], [x, base + .3, z]);
    aim.lookAt(at.set(0, 34, 0), size.set(x, MAST_TOP, z), up);
    turn.setFromRotationMatrix(aim);
    for (let i = 0; i < 4; i++) {
      at.set(i % 2 ? 1.3 : -1.3, i < 2 ? .6 : -.6, .34).applyQuaternion(turn).add(size.set(x, MAST_TOP, z));
      lamps.setMatrixAt(lamp++, matrix.compose(at, turn, size.set(2.2, .85, .16)));
    }
  }
  for (let i = 0; i < BEACONS; i++) {
    const side = Math.floor(i * 4 / BEACONS), along = (i % (BEACONS / 4)) / (BEACONS / 4) * 2 - 1;
    // Clockwise round the square, so that the running light turns one way.
    const [x, z] = [[along, -1], [1, along], [-along, 1], [-1, -along]][side];
    lamps.setMatrixAt(lamp++, matrix.makeScale(.9, .6, .9).setPosition(x * BEACON_EDGE, DECK_TOP + .3, z * BEACON_EDGE));
  }
  root.add(masts.build('T26 | pad masts', paint.material), lamps);
  const white = new THREE.Color(), amber = new THREE.Color();
  const paintLamps = (night: number, prep: number, time: number) => {
    white.setRGB(1, .93, .82).multiplyScalar(.35 + night * 1.3 + prep * 2.2);
    for (let i = 0; i < MASTS.length * 4; i++) lamps.setColorAt(i, white);
    for (let i = 0; i < BEACONS; i++) {
      // One slow light runs round the ring while the pad is being cleared.
      const wave = .5 + .5 * Math.cos(time * 2.4 - i / BEACONS * Math.PI * 4);
      amber.setRGB(1, .27, .015).multiplyScalar(.28 + night * .3 + prep * (.25 + .95 * wave ** 3));
      lamps.setColorAt(MASTS.length * 4 + i, amber);
    }
    lamps.instanceColor!.needsUpdate = true;
  };
  paintLamps(0, 0, 0);

  const floods = (low ? FLOODS.slice(0, 1) : FLOODS).map(({ at: from, power }) => {
    const light = new THREE.SpotLight(0xffeedb, 0, 190, .42, .75, 2);
    light.position.fromArray(from); light.target.position.set(0, 36, 0);
    light.userData.power = power;
    root.add(light, light.target);
    return light;
  });

  // Glass and metal of the new buildings mirror this sky; the authored port keeps its own materials.
  const { glass, titanium, ceramic, navy } = kit.materials;
  const mirrors = low ? [glass, titanium] : [glass, titanium, ceramic, navy, paint.material];
  let reflection = paintSkyReflection(state), reflected = 40, reflectedAt = 0;
  const reflect = () => { for (const material of mirrors) { material.envMap = reflection; material.envMapIntensity = material === ceramic || material === paint.material ? .35 : .9; } };
  reflect();

  // The Launch Preview has its own fog and lights, and its own sky at sunset and night; by day it shows this one.
  const dome = createSkyDome(low);
  root.add(dome.mesh);
  const hostSky = ground ? null : scene.getObjectByName('Preview daylight sky');
  const fog = new THREE.FogExp2(0xffffff, state.fog);
  let sun: THREE.DirectionalLight | null = null, fill: THREE.HemisphereLight | null = null, hostStars: THREE.Points | null = null;
  if (ground) {
    for (const child of scene.children) {
      if (child instanceof THREE.DirectionalLight) sun = child;
      else if (child instanceof THREE.HemisphereLight) fill = child;
      else if (child instanceof THREE.Points) hostStars = child;
    }
  }
  // The shadow map is redrawn only when something moves, so it can afford twice the detail.
  const shadow = (sun as THREE.DirectionalLight | null)?.shadow, shadowBefore = shadow && { size: shadow.mapSize.x, normalBias: shadow.normalBias };
  const setShadow = (mapSize: number, normalBias: number) => {
    if (!shadow) return;
    shadow.mapSize.set(mapSize, mapSize); shadow.normalBias = normalBias;
    shadow.map?.dispose(); shadow.map = null;
  };
  if (shadowBefore) setShadow(low ? shadowBefore.size : 2048, .9);
  const before = {
    fog: scene.fog, background: scene.background,
    sun: sun && { color: sun.color.clone(), position: sun.position.clone(), intensity: sun.intensity },
    fill: fill && { color: fill.color.clone(), ground: fill.groundColor.clone(), intensity: fill.intensity },
  };

  let prep = -1, night = -1, elevation = NaN, clock = 0, glowing = 0;
  return {
    root,
    update(frame) {
      clock += frame.dt;
      if (frame.sunElevation !== elevation) { setSky(elevation = frame.sunElevation); dome.set(state); }
      dome.setTime(frame.time);
      if (!ground) {
        dome.mesh.visible = elevation === PREVIEW_ELEVATION.day;
        if (hostSky) hostSky.visible = !dome.mesh.visible;
      } else {
        fog.color.copy(state.haze); fog.density = state.fog;
        scene.fog = fog; scene.background = null;
        if (sun) { sun.color.copy(state.sun); sun.intensity = state.sunIntensity; sun.position.copy(state.lightDirection).multiplyScalar(800); }
        if (fill) { fill.color.copy(state.fill); fill.groundColor.copy(state.bounce); fill.intensity = state.fillIntensity; }
        if (hostStars) hostStars.visible = false;
      }
      // A new reflection costs a few milliseconds: only for a visible change of light, and at most twice a second.
      if (Math.abs(elevation - reflected) > (elevation > 20 ? 8 : 1.5) && clock - reflectedAt > .5 && !(elevation > 40 && reflected >= 40) && !(elevation < -14 && reflected < -14)) {
        const old = reflection;
        reflection = paintSkyReflection(state); reflect(); old.dispose();
        reflected = elevation; reflectedAt = clock;
      }
      const moving = frame.prep > 0 && !frame.reduced;
      if (frame.prep !== prep || frame.night !== night || (moving && clock - glowing > .05)) {
        prep = frame.prep; night = frame.night; glowing = clock;
        paint.setGlow(.5 + night * 1.6);
        paintLamps(night, prep, frame.time);
        for (const light of floods) light.intensity = light.userData.power * (night * (.42 + .58 * prep) + (1 - night) * prep * .12);
      }
    },
    dispose() {
      root.removeFromParent();
      dome.dispose();
      if (hostSky) hostSky.visible = true;
      for (const mesh of [root.children[0] as THREE.Mesh, lamps]) mesh.geometry.dispose();
      lamps.dispose(); (lamps.material as THREE.Material).dispose(); paint.material.dispose();
      for (const light of floods) light.dispose();
      for (const material of mirrors) material.envMap = null;
      reflection.dispose();
      if (!ground) return;
      if (scene.fog === fog) { scene.fog = before.fog; scene.background = before.background; }
      if (shadowBefore) setShadow(shadowBefore.size, shadowBefore.normalBias);
      if (sun && before.sun) { sun.color.copy(before.sun.color); sun.position.copy(before.sun.position); sun.intensity = before.sun.intensity; }
      if (fill && before.fill) { fill.color.copy(before.fill.color); fill.groundColor.copy(before.fill.ground); fill.intensity = before.fill.intensity; }
    },
  };
}
