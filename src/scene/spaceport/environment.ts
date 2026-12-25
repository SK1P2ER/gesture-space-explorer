import * as THREE from 'three';
import { authoredName, Footprint, type Piece, trim } from './envAuthored';
import { blackPine, boulder, broadleaf, randomStream, thicket } from './envPlants';
import { lines, noise, rocky, SEA_LEVEL, sheet, Terrain } from './envTerrain';
import { disposeGeometry } from './kit';
import { PLAN } from './layout';
import type { DesignContext, DesignPart } from './types';

/** Trees keep this far (metres) from what the new port builds or where its cameras fly: [x, z, radius]. */
const CLEARINGS: readonly (readonly [number, number, number])[] = [
  [-175, 85, 62], [0, 0, 98], [PLAN.missionControl[0], PLAN.missionControl[2], 52], [PLAN.observationDeck[0], PLAN.observationDeck[2], 34],
  [128, -40, 46], [-30, -200, 45], [-55, -150, 30],
];

export function createEnvironment({ model, site, low, host }: DesignContext): DesignPart {
  const root = new THREE.Group(), casters = new THREE.Group();
  root.name = 'T26 | environment';
  const terrain = new Terrain(site), paved = new Footprint();
  const sea = trimAuthored(model, low, host, paved, casters);
  root.add(casters);

  // ── Ground: one sheet from the campus to the hills on the horizon ──
  const core = low ? 24 : 12, dz = site.terrain.dz * (low ? 2 : 1), z0 = site.terrain.z;
  const xs = lines([[-840, -360, core * 2], [-360, 408, core], [408, 840, core * 2]], [-6800, 6800], low ? 1.42 : 1.2);
  const zs = lines([[z0, z0 + 350, site.terrain.dz * (low ? 6 : 3)], [z0 + 350, z0 + 840, site.terrain.dz * 2], [z0 + 840, z0 + 1120, dz]], [-6800, 700], low ? 1.42 : 1.2);
  const height = (x: number, z: number) => terrain.height(x, z);
  const grass = new THREE.Color(0x5f8040), lush = new THREE.Color(0x48703a), woods = new THREE.Color(0x36562f);
  const sand = new THREE.Color(0xd2c19a), wet = new THREE.Color(0x9a8b6c), rock = new THREE.Color(0x7c776d);
  const land = sheet(xs, zs, height, (a, b, c, d) => Math.max(a, b, c, d) < SEA_LEVEL - 3, (x, z, y, slope, out) => {
    out.copy(grass).lerp(lush, noise(x / 46, z / 41) * .7 + noise(x / 13, z / 14) * .3).lerp(woods, terrain.forest(x, z));
    const shore = z > 60 || Math.abs(x) > 840 ? 1 - THREE.MathUtils.smoothstep(y + noise(x / 38, z / 38) * 1.6, 1.8, 4.4) : 0;
    out.lerp(sand, shore * (1 - rocky(x))).lerp(wet, 1 - THREE.MathUtils.smoothstep(y, -1.4, .3)).lerp(rock, THREE.MathUtils.smoothstep(slope, .09, .24));
  });
  const soil = groundMaterial();
  const ground = new THREE.Mesh(land, soil);
  ground.name = 'T26 | Island'; ground.receiveShadow = true;
  root.add(ground);

  // ── Sea: to the horizon, in the authored water's own (already animated, already lit) material ──
  const ownWater = sea ? null : new THREE.MeshStandardMaterial({ name: 'T26 | Water', vertexColors: true, roughness: .4 });
  const deep = new THREE.Color().setRGB(.015, .098, .165), shallow = new THREE.Color().setRGB(.032, .328, .392);
  const wx = lines([[-1200, -480, 60], [-480, 480, low ? 48 : 20], [480, 1200, 60]], [-9500, 9500], 1.6);
  const wz = lines([[90, 360, low ? 36 : 15], [360, 760, 80]], [-7600, 9500], 1.6);
  const water = new THREE.Mesh(sheet(wx, wz, () => SEA_LEVEL, (_a, _b, _c, _d, x, z) => z < 1200 && [-1, 0, 1].every((i) => [-1, 0, 1].every((j) => height(x + i * reachOf(wx, x), z + j * reachOf(wz, z)) > SEA_LEVEL + .6)), (x, z, _y, _slope, out) => {
    const depth = SEA_LEVEL - height(x, z);
    out.copy(shallow).lerp(deep, THREE.MathUtils.smoothstep(depth, -.4, 6.6));
  }), sea ?? ownWater!);
  water.name = 'T26 | Ocean'; water.receiveShadow = !low;
  root.add(water);

  // ── Planting and rocks ──
  const nature = new THREE.MeshStandardMaterial({ name: 'T26 | Planting', vertexColors: true, roughness: .95 });
  const stone = new THREE.MeshStandardMaterial({ name: 'T26 | Coastal rock', vertexColors: true, roughness: .9, flatShading: true });
  const random = randomStream(2126), pose = new THREE.Object3D(), tone = new THREE.Color();
  type Spot = { x: number; y: number; z: number; scale: number; wide: number };
  const plant = (name: string, geometry: THREE.BufferGeometry, material: THREE.Material, spots: Spot[], shadow: boolean) => {
    const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
    mesh.name = `T26 | ${name}`;
    spots.forEach((spot, i) => {
      pose.position.set(spot.x, spot.y, spot.z); pose.rotation.set(0, random() * Math.PI * 2, 0); pose.scale.set(spot.scale * spot.wide, spot.scale, spot.scale * spot.wide);
      pose.updateMatrix(); mesh.setMatrixAt(i, pose.matrix);
      mesh.setColorAt(i, tone.setHSL(.24 + random() * .05, .12 * random(), .78 + random() * .2));
    });
    mesh.castShadow = shadow && !low; mesh.receiveShadow = false;
    mesh.computeBoundingSphere();
    root.add(mesh);
    return mesh;
  };
  const open = (x: number, z: number, radius: number) => paved.free(x, z, radius)
    && !CLEARINGS.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r + radius)
    && !(x > PLAN.terminal.bounds.min[0] - 8 - radius && x < PLAN.terminal.bounds.max[0] + 8 + radius && z > PLAN.terminal.bounds.min[2] - 14 - radius && z < -56 + radius)
    && !(Math.abs(z - PLAN.maglev.z) < 13 + radius && x < PLAN.maglev.to + 10);
  /** Trees gather in groves around these centres: [x, z, radius, share]. */
  const groves = [[-262, -40, 46, 3], [-222, -12, 34, 2], [-300, 60, 60, 2], [-262, -150, 40, 2], [-150, -262, 70, 3], [40, -190, 70, 3], [70, -262, 90, 3], [220, -262, 80, 2], [345, -120, 60, 2], [330, 60, 70, 3], [60, 100, 44, 1], [-110, 60, 30, 1], [-20, 118, 40, 1], [-330, -220, 90, 3], [-90, 150, 40, 1], [165, 78, 26, 1], [420, -20, 90, 2]];
  const lot = groves.flatMap((grove) => Array.from({ length: grove[3] }, () => grove));
  const grow = (count: number, min: number, max: number, spacing: number, coastal: boolean) => {
    const spots: Spot[] = [];
    for (let attempt = 0; spots.length < count && attempt < count * 14; attempt++) {
      const [cx, cz, r] = lot[Math.floor(random() * lot.length)], a = random() * Math.PI * 2, d = r * Math.sqrt(random()) * 1.15;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, y = height(x, z), scale = min + random() * (max - min);
      if (y < (coastal ? 3.4 : 5) || (!coastal && z > 70) || !open(x, z, scale * .3) || spots.some((s) => Math.hypot(s.x - x, s.z - z) < spacing)) continue;
      spots.push({ x, y, z, scale, wide: .9 + random() * .35 });
    }
    return spots;
  };
  plant('Black pines', blackPine(low), nature, grow(low ? 50 : 140, 9, 15, 6, true), true);
  // The forecourt's two beds: clipped evergreens, set low in the soil.
  const beds: Spot[] = [-200.4, -197.6, -150.4, -147.6].flatMap((x) => [-83, -79, -75, -71].map((z) => ({ x: x + random(), y: 4.9, z, scale: 4.6 + random() * .8, wide: 1.15 })));
  plant('Broadleaf trees', broadleaf(), nature, [...beds, ...grow(low ? 44 : 150, 8, 14, 7, false)], true);
  const stands: Spot[] = [], wanted = low ? 460 : 1900;
  for (let attempt = 0; stands.length < wanted && attempt < 24000; attempt++) {
    const near = random() < .62, angle = random() * Math.PI * 2, d = near ? 300 + random() * 800 : 900 + random() * 2300;
    const x = Math.cos(angle) * d, z = Math.sin(angle) * d * .95 - 120;
    if (terrain.forest(x, z) < .3 + random() * .5) continue;
    const scale = (near ? 17 : 34) + random() * (near ? 16 : 34);
    if (!open(x, z, scale * .5)) continue;
    stands.push({ x, y: height(x, z) - scale * .06, z, scale: scale * .8, wide: 1.3 });
  }
  plant('Woodland', thicket(), nature, stands, false);

  // Sea-worn rocks where the land meets the water, and a few stacks standing off the capes.
  const rocks: Spot[] = [], groups = low ? 16 : 40;
  for (let attempt = 0; rocks.length < groups * 3 && attempt < 4000; attempt++) {
    const x = -1500 + random() * 3000, z = 70 + random() * 330;
    if (Math.abs(height(x, z) + 1.4) > .9 || noise(x / 90 + 5, 2) < .52 || Math.hypot(x - 200, z - 283) < 70 || (x > -20 && x < 330 && z < 160)) continue;
    for (let i = 0; i < 3; i++) {
      const px = x + (random() - .5) * 34, pz = z + (random() - .3) * 26, scale = 1 + random() ** 3 * 5.5;
      rocks.push({ x: px, y: SEA_LEVEL - scale * .15, z: pz, scale, wide: 1 + random() * .5 });
    }
  }
  // The rocky bay: boulders shoulder to shoulder along the foot of the face.
  for (let x = -104; x < 336; x += low ? 10 : 8) {
    let z = 96;
    while (z < 260 && height(x, z) > 1.5) z += 2;
    if (z >= 260) continue;
    for (let i = 0; i < (low ? 1 : 2); i++) {
      const scale = 1.3 + random() ** 2 * 4.2;
      rocks.push({ x: x + random() * 5, y: random() * 2.4 - 1 - i * .8, z: z + random() * 4 + i * 5, scale, wide: .85 + random() * .8 });
    }
  }
  for (const [x, z, scale] of [[-470, 420, 13], [-492, 434, 8], [560, 420, 17], [586, 404, 9], [598, 432, 6], [1180, 420, 34], [1130, 450, 17], [-1260, 480, 28]]) rocks.push({ x, y: SEA_LEVEL + scale * .25, z, scale: scale * 1.35, wide: .5 });
  plant('Coastal rocks', boulder(low), stone, rocks, false);

  return {
    root,
    dispose() {
      for (const proxy of casters.children) ((proxy as THREE.Mesh).material as THREE.Material).dispose();
      disposeGeometry(root);
      soil.dispose(); nature.dispose(); stone.dispose(); ownWater?.dispose();
    },
  };
}

/** Width of the grid cell around `at`. */
function reachOf(grid: readonly number[], at: number): number {
  const i = Math.max(1, grid.findIndex((v) => v > at));
  return (grid[i] - grid[i - 1]) / 2;
}

/** Meadow and canopy grain, drawn in the material: no texture, and it fades before it can shimmer. */
function groundMaterial() {
  const material = new THREE.MeshStandardMaterial({ name: 'T26 | Ground', vertexColors: true, roughness: 1 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vGround;
float t26hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float t26noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(t26hash(i), t26hash(i + vec2(1.0, 0.0)), f.x), mix(t26hash(i + vec2(0.0, 1.0)), t26hash(i + vec2(1.0)), f.x), f.y);
}`).replace('#include <color_fragment>', `#include <color_fragment>
{
  float away = length(vViewPosition);
  float fine = t26noise(vGround.xz * 0.55) * (1.0 - smoothstep(120.0, 420.0, away));
  float broad = t26noise(vGround.xz * 0.085) * (1.0 - smoothstep(900.0, 2600.0, away));
  float stand = t26noise(vGround.xz * 0.021);
  diffuseColor.rgb *= 0.80 + 0.12 * fine + 0.16 * broad + 0.14 * stand;
}`);
  };
  material.customProgramCacheKey = () => 't26-ground';
  return material;
}

/**
 * Retires what the new port replaces and thins what it keeps. Nothing under a CTRL node (rocket, arms) is touched.
 * Returns the authored ocean's material: its water shader is driven by the host scene.
 */
function trimAuthored(model: THREE.Group, low: boolean, host: DesignContext['host'], paved: Footprint, casters: THREE.Group): THREE.Material | null {
  let sea: THREE.Material | null = null;
  const meshes: THREE.Mesh[] = [];
  model.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    for (let node: THREE.Object3D | null = object; node; node = node.parent) if (/^(CTRL|FX|Arrival)\b/.test(authoredName(node))) return;
    meshes.push(object);
  });
  for (const mesh of meshes) {
    const [kind, place = ''] = authoredName(mesh).split(' | ');
    const palette = /^PAL (Static|Glass|Emissive|Foliage)$/.exec(kind)?.[1];
    if (!palette) {
      const material = mesh.material as THREE.Material;
      if (material.name === 'Web open ocean') sea = material;
      if (/^(Web |WEB\b)/.test(kind)) mesh.visible = false;
      continue;
    }
    if (palette === 'Foliage' || place === 'Hills' || (low && place === 'Coastal Park')) { mesh.visible = false; continue; }
    if (place === 'Terminal') {
      // The launch presentation plays its passenger arrival at the authored kerb and doors: keep exactly those.
      if (host === 'ground' || palette === 'Emissive') mesh.visible = false;
      else trim(mesh, ({ min, max }) => !(min.x > -182 && max.x < -122 && min.z > -114 && max.z < -97.5 && min.y > 9.4 && max.y < 17.2));
      continue;
    }
    // The road to the old assembly hall goes with the hall; the maglev runs there now.
    const oldRoad = place === 'Pad Plaza' ? (x: number, _y: number, z: number) => x > -112 && x < 12 && z < (x > -62 ? -101 : -112) : null;
    // Bolts and studs cost as much as a building. Words stay whole, or (small signs on a phone) go whole.
    const detail = !low ? 1.3 : place === 'Research and Energy' ? 2.8 : palette === 'Emissive' ? 1 : 4.2;
    trim(mesh, (piece) => (isGlyph(piece) ? low && standing(piece) : piece.size < detail) || surplus(piece, place, palette) || (low && surplusOnPhones(piece, place, palette)), oldRoad);
    if (palette === 'Static') paved.add(mesh);
    // Flat paving and far, low plant cast nothing that can be seen.
    if (/^(Coastal Park|Research and Energy|Coast and Offshore)$/.test(place) || palette === 'Emissive') mesh.castShadow = false;
    if (place === 'Pad Plaza' && palette === 'Static' && !low) castTallPieces(mesh, casters);
  }
  return sea;
}

/** A letter of an authored sign: flat, and not a plain box. */
const isGlyph = ({ min, max, triangles }: Piece) => Math.min(max.x - min.x, max.y - min.y, max.z - min.z) < .06 && triangles !== 12 && triangles !== 2;
const standing = ({ min, max }: Piece) => max.y - min.y > .1;

/** Authored pieces the new port replaces, or that cost far more than they show. */
function surplus({ min, max, triangles }: Piece, place: string, palette: string): boolean {
  if (palette !== 'Static') return false;
  const wide = max.x - min.x, tall = max.y - min.y;
  // The road to the old hall; a pipe that ended at the old terminal; the basalt strips (the rocky shore is new); a small dais of 1,728 triangles.
  return (place === 'Pad Plaza' && min.z < -210)
    || (place === 'Pad Plaza' && min.x < -110 && max.x > 20 && max.x < 30 && min.y > 7.5)
    || (place === 'Coast and Offshore' && triangles > 200 && min.y < 0 && max.y < 7 && wide > 120)
    || (place === 'Research and Energy' && triangles > 1700 && wide < 9 && tall < 1);
}

/** Thin rings, kerb lines and handrails a phone cannot resolve. */
function surplusOnPhones({ min, max, triangles, size }: Piece, place: string, palette: string): boolean {
  const tall = max.y - min.y;
  if (palette === 'Emissive') return triangles > 500 && tall < .5 && size > 60;
  if (palette !== 'Static') return false;
  return (place === 'Pad Plaza' && (triangles === 2976 || triangles === 792 || triangles === 1152) && tall < 1)
    || (place === 'Research and Energy' && triangles > 480 && tall < 1.1)
    || (place === 'Coast and Offshore' && triangles > 1000);
}

/** Paving casts no shadow worth drawing: only the standing pieces of a batch go into the shadow map. */
function castTallPieces(mesh: THREE.Mesh, into: THREE.Group) {
  const index = mesh.geometry.getIndex();
  if (!index || !mesh.castShadow) return;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', mesh.geometry.getAttribute('position').clone());
  geometry.setIndex(index.clone());
  const proxy = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ name: 'T26 | Shadow only', colorWrite: false, depthWrite: false }));
  proxy.name = 'T26 | Shadow of the standing campus';
  trim(proxy, (piece) => piece.max.y - piece.min.y < 2.5);
  proxy.castShadow = true; mesh.castShadow = false;
  into.add(proxy);
}
