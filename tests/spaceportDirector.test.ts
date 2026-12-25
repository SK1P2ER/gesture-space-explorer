import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ARM, armPose, createBoardingBridge, HATCH_DECK, STACK_AT_HATCH } from '../src/scene/spaceport/boardingBridge';
import { CameraDirector } from '../src/scene/spaceport/cameraDirector';
import { createKit } from '../src/scene/spaceport/kit';
import { SpaceportDesign } from '../src/scene/spaceport';
import { PLAN } from '../src/scene/spaceport/layout';
import { createLighting } from '../src/scene/spaceport/lighting';
import { P24_SUN_DIRECTION } from '../src/scene/p24BlenderLook';
import { previewDay, SkyState, sunDirection } from '../src/scene/spaceport/skyModel';
import { createTransport, trainOffset } from '../src/scene/spaceport/transport';
import { type DesignContext, type DesignFrame, VIEWPOINTS } from '../src/scene/spaceport/types';
import { groundAt, type SiteBox, type SpaceportSite } from '../src/scene/spaceportCollision';

const site = JSON.parse(readFileSync(new URL('../public/spaceport/site.json', import.meta.url), 'utf8')) as SpaceportSite;
const DT = 1 / 60;
const LANDSCAPE = 16 / 9, PORTRAIT = 390 / 844;
const makeCamera = (aspect: number) => new THREE.PerspectiveCamera(40, aspect, .4, 18000);
const context = (low = false, host: DesignContext['host'] = 'ground'): DesignContext => {
  const scene = new THREE.Scene();
  scene.add(new THREE.DirectionalLight(0xffffff, 3), new THREE.HemisphereLight(0xffffff, 0x777777, 1.2));
  return { scene, model: new THREE.Group(), site, kit: createKit(), low, host };
};
const frame = (over: Partial<DesignFrame> = {}): DesignFrame => ({ dt: DT, time: 0, low: false, reduced: false, night: 0, sunElevation: 40, prep: 0, camera: makeCamera(LANDSCAPE), ...over });
const triangles = (root: THREE.Object3D) => {
  let count = 0, calls = 0;
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    calls++; count += (node.geometry.index ?? node.geometry.getAttribute('position')).count / 3 * (node instanceof THREE.InstancedMesh ? node.count : 1);
  });
  return { count, calls };
};

/** Solid parts of the master plan, without any safety margin. */
const solids: SiteBox[] = [
  ...site.colliders,
  { min: [...PLAN.terminal.bounds.min], max: [...PLAN.terminal.bounds.max] },
  { min: [-11, 7, -9], max: [11, 70, 9] },
  { min: [PLAN.accessTower[0] - 4, 7, PLAN.accessTower[2] - 4], max: [PLAN.accessTower[0] + 4, 54, PLAN.accessTower[2] + 4] },
  { min: [PLAN.missionControl[0] - 30, 3, PLAN.missionControl[2] - 30], max: [PLAN.missionControl[0] + 30, 40, PLAN.missionControl[2] + 30] },
];

describe('Tanegashima 2126 camera director', () => {
  for (const aspect of [LANDSCAPE, PORTRAIT]) for (const from of VIEWPOINTS) for (const to of VIEWPOINTS) if (from !== to) {
    it(`${from} to ${to} at ${aspect.toFixed(2)}: arrives exactly, smoothly, and clear of everything solid`, () => {
      const director = new CameraDirector(), camera = makeCamera(aspect), target = new THREE.Vector3();
      director.goTo(from, camera, target, true);
      const eye = new THREE.Vector3(), look = new THREE.Vector3();
      director.pose(to, aspect, eye, look);
      const start = camera.position.clone(), goal = eye.clone().sub(start), flat = goal.clone().setY(0).normalize();
      const obstacles = [...solids, ...(createdBridge.colliders ?? [])].map((box) => new THREE.Box3(new THREE.Vector3(...box.min), new THREE.Vector3(...box.max)));
      director.goTo(to, camera, target, false);
      let last = camera.position.clone(), lastAlong = 0, lastStep = 0, frames = 0;
      while (director.moving && frames++ < 1000) {
        expect(director.update(DT, camera, target)).toBe(true);
        const along = camera.position.clone().sub(start).dot(flat), step = camera.position.distanceTo(last);
        expect(along).toBeGreaterThanOrEqual(lastAlong - 1e-6);
        expect(Math.abs(step - lastStep)).toBeLessThan(1.2); // no jump in speed either
        expect(camera.position.y).toBeGreaterThan(groundAt(site, camera.position.x, camera.position.z) + 3);
        for (const box of obstacles) expect(box.containsPoint(camera.position), `${camera.position.toArray()} in ${box.min.toArray()}`).toBe(false);
        last = camera.position.clone(); lastAlong = along; lastStep = step;
      }
      expect(frames * DT).toBeGreaterThan(1.15); expect(frames * DT).toBeLessThan(2.3);
      expect(camera.position.toArray()).toEqual(eye.toArray()); expect(target.toArray()).toEqual(look.toArray());
      expect(director.active).toBe(to); expect(director.update(DT, camera, target)).toBe(false);
    });
  }

  it('keeps every pose inside what the orbit controls allow, so they do not move it', () => {
    const director = new CameraDirector(), eye = new THREE.Vector3(), look = new THREE.Vector3();
    for (const aspect of [LANDSCAPE, PORTRAIT]) for (const id of VIEWPOINTS) {
      director.pose(id, aspect, eye, look);
      const offset = new THREE.Spherical().setFromVector3(eye.clone().sub(look));
      expect(offset.phi, id).toBeLessThan(Math.PI * .48);
      expect(offset.radius, id).toBeGreaterThan(35); expect(offset.radius, id).toBeLessThan(1400);
    }
  });

  it('the visitor can stop it at any moment, and a new choice starts from where it is', () => {
    const director = new CameraDirector(), camera = makeCamera(LANDSCAPE), target = new THREE.Vector3();
    director.goTo('coast', camera, target, true);
    director.goTo('bridge', camera, target, false);
    for (let i = 0; i < 40; i++) director.update(DT, camera, target);
    const reached = camera.position.clone();
    director.goTo('deck', camera, target, false);
    director.update(DT, camera, target);
    expect(camera.position.distanceTo(reached)).toBeLessThan(.5);
    for (let i = 0; i < 20; i++) director.update(DT, camera, target);
    director.cancel();
    const held = camera.position.clone();
    expect(director.active).toBeNull(); expect(director.moving).toBe(false);
    expect(director.update(DT, camera, target)).toBe(false);
    expect(camera.position.toArray()).toEqual(held.toArray());
  });

  it('cuts at once with reduced motion', () => {
    const director = new CameraDirector(), camera = makeCamera(LANDSCAPE), target = new THREE.Vector3(), eye = new THREE.Vector3(), look = new THREE.Vector3();
    director.goTo('vehicle', camera, target, true);
    director.pose('vehicle', LANDSCAPE, eye, look);
    expect(camera.position.toArray()).toEqual(eye.toArray()); expect(target.toArray()).toEqual(look.toArray());
    expect(director.moving).toBe(false); expect(director.active).toBe('vehicle');
  });
});

const createdBridge = createBoardingBridge(context());

describe('boarding bridge', () => {
  it('never touches the rocket while it docks or retracts, and ends well clear of it', () => {
    const pose = { yaw: 0, nose: 0 }, stack = STACK_AT_HATCH.map((box) => new THREE.Box3(new THREE.Vector3(...box.min), new THREE.Vector3(...box.max)));
    let previous = -1;
    for (let step = 0; step <= 200; step++) {
      armPose(step / 200, pose);
      const reach = ARM.length + pose.nose, sin = Math.sin(pose.yaw), cos = Math.cos(pose.yaw);
      let gap = Infinity;
      for (let along = 0; along <= 1; along += .02) for (const side of [-1, 0, 1]) for (const y of [HATCH_DECK, HATCH_DECK + ARM.height]) {
        const z = reach * along, x = side * ARM.halfWidth;
        const point = new THREE.Vector3(ARM.pivot[0] + cos * x + sin * z, y, ARM.pivot[1] - sin * x + cos * z);
        for (const box of stack) gap = Math.min(gap, box.distanceToPoint(point));
      }
      expect(gap, `prep ${step / 200}`).toBeGreaterThan(.3);
      if (step === 0) expect(gap).toBeLessThan(2.5); // it does reach the hatch
      if (step === 200) expect(gap).toBeGreaterThan(20);
      expect(-pose.yaw).toBeGreaterThanOrEqual(-ARM.docked - 1e-9);
      if (step) expect(Math.abs(pose.yaw - previous)).toBeLessThan(.03);
      previous = pose.yaw;
    }
  });

  it('the model stays inside the dimensions that test uses', () => {
    const arm = createdBridge.root.getObjectByName('T26 | boarding arm')!, box = new THREE.Box3();
    arm.updateMatrixWorld(true);
    const inverse = arm.matrixWorld.clone().invert();
    const point = new THREE.Vector3();
    arm.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const position = node.geometry.getAttribute('position');
      for (let i = 0; i < position.count; i++) box.expandByPoint(point.fromBufferAttribute(position, i).applyMatrix4(node.matrixWorld).applyMatrix4(inverse));
    });
    expect(Math.max(-box.min.x, box.max.x)).toBeLessThanOrEqual(ARM.halfWidth);
    expect(box.max.z).toBeLessThanOrEqual(ARM.length + ARM.nose + .3);
    expect(box.max.y).toBeLessThanOrEqual(5);
  });
});

describe('light, sky and railway', () => {
  it('the light changes without a jump from noon to night, and shadows never come from below the ground', () => {
    const state = new SkyState();
    let last: number[] | null = null;
    for (let elevation = 70; elevation >= -30; elevation -= .25) {
      state.set(elevation);
      const now = [...state.haze.toArray(), ...state.zenith.toArray(), ...state.fill.toArray(), state.sunIntensity, state.fillIntensity];
      expect(now.every(Number.isFinite)).toBe(true);
      expect(state.lightDirection.y).toBeGreaterThan(.2); expect(state.lightDirection.length()).toBeCloseTo(1);
      if (last) for (let i = 0; i < now.length; i++) expect(Math.abs(now[i] - last[i])).toBeLessThan(.2);
      last = now;
    }
    expect(state.set(-4.5).sunIntensity).toBe(0); // the Sun hands over to the Moon in the dark
    expect(state.set(-20).stars).toBe(1); expect(state.set(40).stars).toBe(0);
    expect(sunDirection(2, new THREE.Vector3()).z).toBeLessThan(-.8); // sunset over land, west
  });

  it('gives the scene its own fog and lights back', () => {
    const input = context(), sun = input.scene.children[0] as THREE.DirectionalLight, fill = input.scene.children[1] as THREE.HemisphereLight;
    const fog = input.scene.fog = new THREE.Fog(0x123456, 1, 2), position = sun.position.clone();
    const part = createLighting(input);
    input.scene.add(part.root);
    part.update!(frame({ sunElevation: 3, night: .3, prep: .5 }));
    expect(input.scene.fog).not.toBe(fog); expect(sun.position.distanceTo(position)).toBeGreaterThan(100);
    part.dispose();
    expect(input.scene.fog).toBe(fog); expect(sun.position.toArray()).toEqual(position.toArray());
    expect(sun.intensity).toBe(3); expect(fill.intensity).toBe(1.2); expect(sun.shadow.mapSize.x).toBe(512);
    expect(input.kit.materials.glass.envMap).toBeNull();
    expect(input.scene.children).toHaveLength(2);
  });

  it('in the Launch Preview it shows its sky by day only, and leaves the light to the preview', () => {
    const input = context(false, 'preview'), sun = input.scene.children[0] as THREE.DirectionalLight;
    const hostSky = new THREE.Mesh(); hostSky.name = 'Preview daylight sky'; input.scene.add(hostSky);
    const part = createLighting(input), sky = part.root.getObjectByName('T26 | sky')!;
    for (const [sunElevation, night, day] of [[40, 0, true], [4, .35, false], [-20, 1, false], [40, 0, true]] as const) {
      part.update!(frame({ night, sunElevation }));
      expect([sky.visible, hostSky.visible]).toEqual([day, !day]);
      expect(input.scene.fog).toBeNull(); expect(sun.intensity).toBe(3);
    }
    part.dispose();
    expect(hostSky.visible).toBe(true);
  });

  it('the Launch Preview has the midday colours of the ground view, with the Sun where its shadows are drawn from', () => {
    const day = previewDay(), noon = new SkyState().set(40);
    expect(day.horizon).toEqual(noon.haze.toArray()); expect(day.zenith).toEqual(noon.zenith.toArray());
    expect(day.horizon[2]).toBeGreaterThan(day.horizon[0]); // blue, not dusk
    expect(day.sun).toEqual(P24_SUN_DIRECTION);
  });

  it('no part draws with a sky reflection that has been let go', () => {
    const { kit: _, ...input } = context(false, 'ground'), design = new SpaceportDesign(input);
    const gone = new Set<THREE.Texture>(), watched = new Set<THREE.Texture>();
    for (const sunElevation of [40, 12, 4, -6, -20, 30]) {
      design.update(frame({ dt: 1, sunElevation }));
      design.root.traverse((node) => {
        const map = ((node as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.envMap;
        if (!map) return;
        expect(gone.has(map), `${node.name} at ${sunElevation}°`).toBe(false);
        if (!watched.has(map)) { watched.add(map); map.addEventListener('dispose', () => gone.add(map)); }
      });
    }
    expect(gone.size).toBeGreaterThan(2);
    design.dispose();
    expect(gone.size).toBe(watched.size);
  });

  it('the covered walkway runs from the platform into the terminal wall, on legs', () => {
    const part = createTransport(context(false, 'ground'));
    const { stationX, deck, z } = PLAN.maglev, wall = PLAN.terminal.northWall;
    expect(part.colliders!.some((c) => c.min[0] < stationX && c.max[0] > stationX && c.min[1] < deck && c.max[1] > deck + 4 && c.min[2] <= z + 13 && c.max[2] >= wall)).toBe(true);
    const mesh = part.root.getObjectByName('T26 | railway') as THREE.Mesh;
    mesh.updateMatrixWorld(true);
    for (let at = z + 12; at < wall; at += 2) {
      const hit = new THREE.Raycaster(new THREE.Vector3(stationX, deck + 2.5, at), new THREE.Vector3(0, -1, 0), 0, 4).intersectObject(mesh);
      expect(hit.length, `floor at z ${at}`).toBeGreaterThan(0);
    }
    part.dispose();
  });

  it('the train moves without jumps, stops at the platform, and stands there with reduced motion', () => {
    for (let t = 0; t < 200; t += .1) if (Math.abs(trainOffset(t + .1) - trainOffset(t)) > 15) {
      expect(trainOffset(t)).toBeGreaterThan(600); // only out of sight, at full line speed
    }
    expect(trainOffset(0)).toBe(0);
    const part = createTransport(context());
    part.update!(frame({ time: 30, reduced: true }));
    expect(part.root.getObjectByName('T26 | train')!.position.x).toBe(PLAN.maglev.stationX);
  });

  it('stays within its share of the triangle and draw-call budget', () => {
    for (const [low, maxTriangles, maxCalls] of [[false, 15000, 12], [true, 6500, 12]] as const) {
      let count = 0, calls = 0;
      for (const create of [createBoardingBridge, createTransport, createLighting]) { const cost = triangles(create(context(low)).root); count += cost.count; calls += cost.calls; }
      console.info(`cinematic parts, low=${low}: ${count} triangles, ${calls} draw calls`);
      expect(count).toBeLessThan(maxTriangles); expect(calls).toBeLessThanOrEqual(maxCalls);
    }
  });
});
