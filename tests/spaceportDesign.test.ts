import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve as path } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { followEye } from '../src/scene/followPath';
import { SpaceportCollision, type SiteBox, type SpaceportSite } from '../src/scene/spaceportCollision';
import { CameraDirector, SpaceportDesign, VIEWPOINTS } from '../src/scene/spaceport';
import { PLAN } from '../src/scene/spaceport/layout';
import type { DesignFrame } from '../src/scene/spaceport/types';

/**
 * Tanegashima 2126 (?flags=spaceport2126), without WebGL.
 *
 * The model is the SHIPPED campus (public/spaceport/tanegashima-m03.glb), not a stand-in: GLTFLoader parses it here with the
 * app's own Draco decoder run in Node, so names, hierarchy, transforms, bounds and triangles are the real ones. Only its
 * images are left out (Node has no image decoder), so the authored materials have no maps.
 */
const DIR = 'public/spaceport/';
const site = JSON.parse(readFileSync(`${DIR}site.json`, 'utf8')) as SpaceportSite;
const LANDING = { x: -175, z: 85, radius: 32 };

type Draco = Record<string, any>;
let draco: Draco;
let glb: ArrayBuffer;

/** The GLB without its images and textures. */
function withoutImages(file: Buffer): ArrayBuffer {
  const size = file.readUInt32LE(12), json = JSON.parse(file.subarray(20, 20 + size).toString());
  delete json.images; delete json.textures; delete json.samplers;
  const strip = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) if (/Texture$/.test(key)) delete (value as Record<string, unknown>)[key]; else strip(child);
  };
  strip(json.materials);
  const text = Buffer.from(JSON.stringify(json)), length = Math.ceil(text.length / 4) * 4, chunk = Buffer.alloc(length, 32);
  text.copy(chunk);
  const head = Buffer.alloc(20), bin = file.subarray(20 + size);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + length + bin.length, 8);
  head.writeUInt32LE(length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  const out = Buffer.concat([head, chunk, bin]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}

/** What DRACOLoader's worker does, on this thread. */
const dracoLoader = {
  preload() { return this; },
  async decodeDracoFile(buffer: ArrayBuffer, done: (geometry: THREE.BufferGeometry) => void, ids: Record<string, number>) {
    const decoder = new draco.Decoder(), mesh = new draco.Mesh(), data = new Int8Array(buffer);
    if (!decoder.DecodeArrayToMesh(data, data.byteLength, mesh).ok()) throw new Error('Draco');
    const geometry = new THREE.BufferGeometry(), points = mesh.num_points(), faces = mesh.num_faces();
    for (const [name, id] of Object.entries(ids)) {
      const attribute = decoder.GetAttributeByUniqueId(mesh, id), size = attribute.num_components(), bytes = points * size * 4, ptr = draco._malloc(bytes);
      decoder.GetAttributeDataArrayForAllPoints(mesh, attribute, draco.DT_FLOAT32, bytes, ptr);
      geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(draco.HEAPF32.buffer, ptr, points * size).slice(), size));
      draco._free(ptr);
    }
    const bytes = faces * 12, ptr = draco._malloc(bytes);
    decoder.GetTrianglesUInt32Array(mesh, bytes, ptr);
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(draco.HEAPF32.buffer, ptr, faces * 3).slice(), 1));
    draco._free(ptr); draco.destroy(mesh); draco.destroy(decoder);
    done(geometry);
  },
};

beforeAll(async () => {
  const source = readFileSync(`${DIR}draco/draco_decoder.js`, 'utf8');
  const create = new Function('require', '__dirname', '__filename', `${source};return DracoDecoderModule;`)(createRequire(import.meta.url), path(`${DIR}draco`), path(`${DIR}draco/draco_decoder.js`)) as (config: object) => unknown;
  // The module is promise-like: wrap it, or awaiting it never settles.
  draco = (await new Promise<{ module: Draco }>((resolve) => { create({ onModuleLoaded: (module: Draco) => resolve({ module }) }); })).module;
  glb = withoutImages(readFileSync(`${DIR}tanegashima-m03.glb`));
}, 60_000);

async function campus() {
  const gltf = await new GLTFLoader().setDRACOLoader(dracoLoader as never).parseAsync(glb.slice(0), '');
  const scene = new THREE.Scene();
  scene.add(gltf.scene);
  scene.updateMatrixWorld(true);
  return { scene, model: gltf.scene };
}
type Campus = Awaited<ReturnType<typeof campus>>;
const install = (c: Campus, host: 'ground' | 'preview' = 'ground', low = false) => new SpaceportDesign({ ...c, site, low, host });

const camera = new THREE.PerspectiveCamera(40, 1.6, .4, 18000);
camera.position.set(-300, 140, 330);
const frame = (over: Partial<DesignFrame> = {}): DesignFrame =>
  ({ dt: 1 / 60, time: 1, low: false, reduced: false, night: 0, sunElevation: 40, prep: 0, camera, ...over });
const SKIES = { day: { night: 0, sunElevation: 40 }, sunset: { night: .35, sunElevation: 4 }, night: { night: 1, sunElevation: -20 } };

/** The rocket and the service arms: every node under an authored CTRL root. */
function launchVehicle(model: THREE.Object3D) {
  const nodes = new Set<THREE.Object3D>();
  model.traverse((o) => { if (/^CTRL[_ |]/.test(o.name)) o.traverse((child) => nodes.add(child)); });
  return [...nodes];
}
const materialsOf = (o: THREE.Object3D) => { const m = (o as THREE.Mesh).material; return !m ? [] : Array.isArray(m) ? m : [m]; };
const state = (o: THREE.Object3D) => {
  const mesh = o as THREE.Mesh;
  o.updateWorldMatrix(true, false);
  let shown = true;
  for (let n: THREE.Object3D | null = o; n; n = n.parent) shown &&= n.visible;
  return {
    name: o.name, parent: o.parent?.uuid, visible: o.visible, shown, layers: o.layers.mask, world: o.matrixWorld.toArray(), children: o.children.map((c) => c.uuid),
    geometry: mesh.geometry?.uuid, vertices: mesh.geometry?.getAttribute('position').count, version: mesh.geometry && (mesh.geometry.getAttribute('position') as THREE.BufferAttribute).version,
    materials: materialsOf(o).map((m) => [m.uuid, m.version, m.visible, m.opacity, (m as THREE.MeshStandardMaterial).color?.getHex(), (m as THREE.MeshStandardMaterial).emissive?.getHex(), (m as THREE.MeshStandardMaterial).emissiveIntensity]),
  };
};

type Disposable = { dispose(): void; addEventListener(type: 'dispose', listener: () => void): void };
/** Every GPU resource reachable from `root`: geometries, instance buffers, materials and the textures they hold. */
function resources(root: THREE.Object3D) {
  const found = new Map<Disposable, string>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) found.set(mesh.geometry as never, `geometry of ${o.name}`);
    if (o instanceof THREE.InstancedMesh) found.set(o as never, `instances of ${o.name}`);
    for (const m of materialsOf(o)) {
      found.set(m as never, `material ${m.name}`);
      const values: unknown[] = Object.values(m);
      if (m instanceof THREE.ShaderMaterial) values.push(...Object.values(m.uniforms).map((u) => u.value));
      for (const v of values) if (v instanceof THREE.Texture) found.set(v as never, `texture ${v.name} of ${m.name}`);
    }
  });
  return found;
}

/** Calls `visit` with every triangle vertex below `root`, in world space (instances included). */
function vertices(root: THREE.Object3D, visit: (p: THREE.Vector3, owner: THREE.Object3D) => void) {
  const p = new THREE.Vector3(), m = new THREE.Matrix4();
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.geometry) return;
    const position = mesh.geometry.getAttribute('position');
    const each = (world: THREE.Matrix4) => { for (let i = 0; i < position.count; i++) visit(p.fromBufferAttribute(position, i).applyMatrix4(world), o); };
    if (o instanceof THREE.InstancedMesh) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); each(m.premultiply(o.matrixWorld)); }
    else each(o.matrixWorld);
  });
}

describe.each(['ground', 'preview'] as const)('Tanegashima 2126 installed in the %s scene', (host) => {
  it('never hides, moves or edits the rocket and the service arms', async () => {
    const c = await campus();
    const nodes = launchVehicle(c.model);
    // The names this contract hangs on are really in the model.
    expect(nodes.filter((o) => /Shuttle_ascent/.test(o.name)).length).toBeGreaterThan(0);
    expect(nodes.filter((o) => /Service_arm/.test(o.name)).length).toBeGreaterThan(1);
    const before = nodes.map(state);
    const design = install(c, host);
    expect(nodes.map(state)).toEqual(before);
    for (const sky of Object.values(SKIES)) for (const prep of [0, .5, 1]) for (const low of [false, true]) design.update(frame({ ...sky, prep, low }));
    expect(nodes.map(state)).toEqual(before);
    design.dispose();
    expect(nodes.map(state)).toEqual(before);
  });

  it('adds one root, and takes everything it added away again', async () => {
    const c = await campus();
    const before = [...c.scene.children], background = c.scene.background, fog = c.scene.fog;
    const design = install(c, host);
    expect(design.root.parent).toBe(c.scene);
    expect(c.scene.children).toContain(c.model);
    for (const sky of Object.values(SKIES)) design.update(frame(sky));
    design.dispose();
    expect(design.root.parent).toBeNull();
    expect(c.scene.children).toEqual(before);
    expect(c.scene.background).toBe(background);
    expect(c.scene.fog).toBe(fog);
    expect(() => design.dispose()).not.toThrow(); // twice is harmless
  });

  it('leaves no geometry, material or texture alive once the design and then the model are disposed', async () => {
    const c = await campus();
    const alive = new Map<Disposable, string>();
    const disposals = new Map<Disposable, number>();
    const track = (from: Map<Disposable, string>) => {
      for (const [resource, label] of from) if (!disposals.has(resource)) {
        disposals.set(resource, 0); alive.set(resource, label);
        resource.addEventListener('dispose', () => { disposals.set(resource, disposals.get(resource)! + 1); alive.delete(resource); });
      }
    };
    track(resources(c.model));
    const authored = new Set(disposals.keys());
    const design = install(c, host);
    track(resources(c.scene));
    for (const sky of Object.values(SKIES)) for (const low of [false, true]) { design.update(frame({ ...sky, low, prep: .5 })); track(resources(c.scene)); }
    design.dispose();
    const own = [...disposals.keys()].filter((r) => !authored.has(r));
    expect(own.length).toBeGreaterThan(0);
    // The host frees what is in its model afterwards; anything the design swapped into it may be freed there, but nothing may be left.
    for (const resource of resources(c.model).keys()) resource.dispose();
    expect([...alive.values()]).toEqual([]);
  });
});

describe('Tanegashima 2126 every frame', () => {
  it('updates by day, sunset and night, Low and High, through the launch preparation, with and without motion', async () => {
    for (const built of [true, false]) {
      const design = install(await campus(), 'ground', built);
      for (const sky of Object.values(SKIES)) for (const low of [true, false]) for (const reduced of [true, false]) for (const prep of [0, .25, .5, 1]) {
        design.update(frame({ ...sky, low, reduced, prep, time: reduced ? 0 : 12.5 }));
        design.root.updateMatrixWorld(true);
        design.root.traverse((o) => { if (!o.matrixWorld.elements.every(Number.isFinite)) throw new Error(`${o.name}: not a finite transform`); });
      }
      design.dispose();
    }
  });

  it('reduced motion stands still: frames that differ only in their dt draw the same poses', async () => {
    const design = install(await campus());
    const poses = () => { const out: number[] = []; design.root.updateMatrixWorld(true); design.root.traverse((o) => out.push(...o.matrixWorld.elements.map((n) => +n.toFixed(6)))); return out; };
    design.update(frame({ reduced: true, time: 0, prep: 0 }));
    const still = poses();
    for (let i = 0; i < 120; i++) design.update(frame({ reduced: true, time: 0, prep: 0, dt: 1 / 30 }));
    expect(poses()).toEqual(still);
    design.dispose();
  });
});

describe('Tanegashima 2126 clearances', () => {
  let design: SpaceportDesign, added: readonly SiteBox[];
  beforeAll(async () => {
    design = install(await campus());
    added = design.site.colliders.slice(site.colliders.length);
  });

  it('keeps the authored colliders and adds only valid boxes', () => {
    expect(design.site.colliders.slice(0, site.colliders.length)).toEqual(site.colliders);
    expect({ ...design.site, colliders: null }).toEqual({ ...site, colliders: null });
    for (const box of added) for (let axis = 0; axis < 3; axis++) {
      expect(Number.isFinite(box.min[axis]) && Number.isFinite(box.max[axis]), JSON.stringify(box)).toBe(true);
      expect(box.min[axis], JSON.stringify(box)).toBeLessThan(box.max[axis]);
    }
  });

  it('leaves landing zone 02 free: no collider and nothing standing on it', () => {
    for (const { min, max } of added) {
      const dx = Math.max(min[0] - LANDING.x, 0, LANDING.x - max[0]), dz = Math.max(min[2] - LANDING.z, 0, LANDING.z - max[2]);
      expect(Math.hypot(dx, dz), JSON.stringify({ min, max })).toBeGreaterThanOrEqual(LANDING.radius);
    }
    const standing = new Map<string, number>();
    vertices(design.root, (p, o) => {
      // Up to 0.5 m over the pad (its centre is at 7.025 m) is paint and lights in the surface.
      if (p.y > site.landing.center[1] + .5 && p.y < 400 && Math.hypot(p.x - LANDING.x, p.z - LANDING.z) < LANDING.radius) standing.set(o.name, Math.max(standing.get(o.name) ?? 0, p.y));
    });
    expect([...standing]).toEqual([]);
  });

  it('keeps the launch camera path clear, and its view of the pad', () => {
    const inside = (p: number[], box: SiteBox, margin = 3) => p.every((v, i) => v >= box.min[i] - margin && v <= box.max[i] + margin);
    const ray = new THREE.Raycaster(), eye = new THREE.Vector3(), to = new THREE.Vector3(), hit = new THREE.Vector3(), direction = new THREE.Vector3();
    const boxes = added.map((b) => new THREE.Box3(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max)));
    design.update(frame({ prep: 1 })); design.root.updateMatrixWorld(true);
    const problems: string[] = [];
    for (let f = 1; f <= 480; f += 1) {
      eye.fromArray(followEye(f));
      for (const box of added) if (inside(eye.toArray(), box)) problems.push(`frame ${f}: eye inside ${JSON.stringify(box)}`);
      for (const h of [41, 80, 160, 300]) {
        to.set(0, h, 0); direction.subVectors(to, eye).normalize();
        ray.set(eye, direction);
        for (const [i, box] of boxes.entries()) if (ray.ray.intersectBox(box, hit) && hit.distanceTo(eye) < to.distanceTo(eye)) problems.push(`frame ${f}: collider ${JSON.stringify(added[i])} blocks the view at ${h} m`);
        if (f % 24 !== 1) continue;
        ray.near = 0; ray.far = eye.distanceTo(to) - PLAN.padClearRadius;
        for (const o of ray.intersectObject(design.root, true).slice(0, 1)) problems.push(`frame ${f}: ${o.object.name} hides the vehicle at ${h} m`);
      }
    }
    expect(problems).toEqual([]);
  });

  // PLAN.padClearRadius exempts the retractable span. The arm's hinge stands 41 m out and the arm is 1.9 m wide to each side,
  // so its inner edge is about 39 m from the pad centre however far it swings: retracted, it answers to its own two limits.
  it('keeps every part but the boarding arm out of the 40 m exhaust clearance; the retracted arm stays 38 m from the pad centre and 20 m from the rocket', async () => {
    const isArm = (name: string) => /boarding arm/i.test(name);
    const intruders = (prep: number) => {
      design.update(frame({ prep }));
      const found = new Map<string, number>();
      vertices(design.root, (p, o) => {
        const r = Math.hypot(p.x, p.z);
        if (p.y > 8 && p.y < 120 && r < PLAN.padClearRadius - .01) found.set(o.name, Math.min(found.get(o.name) ?? Infinity, +r.toFixed(1)));
      });
      return found;
    };
    for (const prep of [0, .5, 1]) expect([...intruders(prep)].filter(([name]) => !isArm(name)), `prep ${prep}`).toEqual([]);

    const rocket = new THREE.Box3();
    (await campus()).model.traverse((o) => { if (/Shuttle_ascent/.test(o.name) && (o as THREE.Mesh).isMesh) rocket.expandByObject(o, true); });
    expect(rocket.isEmpty()).toBe(false);
    design.update(frame({ prep: 1 }));
    let axis = Infinity, stack = Infinity, seen = 0;
    vertices(design.root, (p, o) => {
      if (!isArm(o.name)) return;
      seen++; axis = Math.min(axis, Math.hypot(p.x, p.z)); stack = Math.min(stack, rocket.distanceToPoint(p));
    });
    expect(seen).toBeGreaterThan(0);
    expect(axis).toBeGreaterThanOrEqual(38);
    expect(stack).toBeGreaterThanOrEqual(20);
  });
});

describe('Tanegashima 2126 viewpoints', () => {
  it.each([16 / 9, 4 / 3, 1, 844 / 390, 390 / 844, 390 / 664])('rest where the orbit controls and the walls leave them, at aspect %f', async (aspect) => {
    const design = install(await campus());
    const collision = new SpaceportCollision(design.site), director = new CameraDirector();
    const eye = new THREE.Vector3(), target = new THREE.Vector3(), problems: string[] = [];
    for (const id of VIEWPOINTS) {
      director.pose(id, aspect, eye, target);
      const offset = eye.clone().sub(target), distance = offset.length(), polar = offset.angleTo(new THREE.Vector3(0, 1, 0));
      // localSpaceportScene.ts: minDistance 35, maxDistance 1400, maxPolarAngle .48π. Outside them the view jumps on arrival.
      if (distance < 35 || distance > 1400) problems.push(`${id}: ${distance.toFixed(0)} m from its target`);
      if (polar > Math.PI * .48) problems.push(`${id}: looks up past the orbit limit (${THREE.MathUtils.radToDeg(polar).toFixed(1)}°)`);
      const rest = collision.constrain(eye, eye);
      if (rest.distanceTo(eye) > .01) problems.push(`${id}: pushed ${rest.distanceTo(eye).toFixed(1)} m out of a building or the ground`);
    }
    design.dispose();
    expect(problems).toEqual([]);
  });

  it('a visitor who takes the camera stops the move where it is; reduced motion jumps', () => {
    const director = new CameraDirector(), view = new THREE.PerspectiveCamera(40, 1.6), target = new THREE.Vector3(0, 20, 0), eye = new THREE.Vector3(), at = new THREE.Vector3();
    view.position.set(400, 200, 400);
    director.goTo('terminal', view, target, false);
    expect(director.active).toBe('terminal');
    expect(director.update(.05, view, target)).toBe(true);
    const held = view.position.clone();
    director.cancel();
    expect(director.active).toBeNull();
    expect(director.update(1, view, target)).toBe(false);
    expect(view.position.toArray()).toEqual(held.toArray());
    director.goTo('deck', view, target, true);
    director.pose('deck', view.aspect, eye, at);
    expect(view.position.distanceTo(eye)).toBeLessThan(1e-6);
    expect(target.distanceTo(at)).toBeLessThan(1e-6);
    expect(director.moving).toBe(false);
  });
});

describe('Tanegashima 2126 and 2127 load on their own', () => {
  /** `import … from`, `export … from` and bare imports; type-only ones are erased by the build. import() is not static. */
  const statics = (file: string) => [...readFileSync(file, 'utf8').matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^'"();]*?\sfrom\s*)?['"]([^'"]+)['"]/gm)].map((m) => m[1]);
  it('no module outside src/scene/spaceport and src/ui/spaceport imports the design statically, except as a type', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).map((f) => `src/${f.replaceAll('\\', '/')}`)
      .filter((f) => f.endsWith('.ts') && !/^src\/(scene|ui)\/spaceport(2127)?\//.test(f));
    expect(files.length).toBeGreaterThan(100);
    const bad = files.flatMap((f) => statics(f).filter((from) => /(^|\/)spaceport(2127)?(\/|$)/.test(from)).map((from) => `${f} → ${from}`));
    expect(bad).toEqual([]);
    expect(statics('src/scene/localSpaceport.ts')).toEqual(['../net/loadCode']); // every other import there is a type or import()
  });
  it('2127 is the default, and neither Guided nor the AstroLife hub sets a loader', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toMatch(/const spaceport2126 = FLAGS\.has\('spaceport2126'\) && !FLAGS\.has\('spaceport2127'\) && !shellCode && !guided;/);
    expect(main).toMatch(/const spaceport2127 = !spaceport2126 && \(FLAGS\.has\('spaceport2127'\) \|\| \(!FLAGS\.has\('spaceport2125'\) && !cityTooHeavy\)\) && !shellCode && !guided;/);
    // The HUD's loader is covered at run time: tests/browser/spaceport-2126.test.mjs, "flag off".
    const loaders = main.split('\n').filter((line) => /import\(['"]\.\/scene\/spaceport(2127)?['"/]/.test(line));
    expect(loaders.length).toBe(2);
    for (const line of loaders) expect(line).toMatch(/^(else )?if \(spaceport212[67]\) /);
  });
});
