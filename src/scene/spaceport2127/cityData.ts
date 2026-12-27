import * as THREE from 'three';
import { within } from '../../net/sharedLoad';
import { createSource, isClear, merge, meshesOf, type SourceMesh, type Surfaces } from './assets';
import type { RampStop } from './materials';
import { CITY_MATRIX } from './place';

export type Tier = 'high' | 'medium' | 'low';

/** Plant distances in metres (end of the near, middle and far model), share of far plants kept, and shadow map size. */
export const TIERS: Record<Tier, { plants: readonly [number, number, number]; keep: number; lod: Readonly<Record<string, number>>; base: number; shadow: number; crowd: boolean; phone?: boolean; least?: number }> = {
  high: { plants: [110, 420, 1e9], keep: 1, lod: {}, base: 0, shadow: 2048, crowd: true },
  medium: { plants: [45, 200, 2600], keep: .8, lod: { terminal: 0, launch: 0 }, base: 1, shadow: 1024, crowd: true },
  // Phones: the walkers and the wakes of the boats alone are 19 MB, so they stay out.
  // Their graphics cards draw few triangles: they get models of their own (*_phone.glb), and what is smaller than
  // `least` (radius by distance, about 3 pixels) is left out.
  low: { plants: [0, 70, 1000], keep: .4, lod: {}, base: 2, shadow: 0, crowd: false, phone: true, least: .004 },
};

/** How long the city waits for its crowd; the whole city has 40 s (main.ts). */
const CROWD_MS = 28_000;

interface PlantKind { count: number; offset: number; boulder?: boolean }
export interface Actor {
  name: string; proto: string; kind: 'body' | 'wheel' | 'rotor'; parent: string; offset: number; samples: number;
  radius: number; local: [number, number, number]; matrix: number[][]; sign: number;
}
interface SkinFile { mesh: string; index: string; rotation: string; position: string; vertices: number; bones: number; samples: number }
interface Manifest {
  modules: Record<string, { lods: { file: string }[] }>;
  materials: Surfaces;
  plants: { files: { file: string }[]; prototypes: Record<string, PlantKind> };
  actors: { files: { file: string }[]; tracks: string; list: Actor[] };
  people: SkinFile; wakes: SkinFile;
}
export interface Look { sun: { direction: [number, number, number]; strength: number; color: [number, number, number] }; exposure: number; water_ramp: RampStop[] }

export interface Skin { geometry: THREE.BufferGeometry; bones: Float32Array; width: number; height: number; perRow: number; rows: number; samples: number }
export interface PlantData { lods: (THREE.BufferGeometry | null)[]; boulder: boolean; count: number; matrices: Float32Array; spheres: Float32Array }
export interface Sky { width: number; height: number; type: THREE.TextureDataType; picture: Uint16Array | Float32Array; probe: Uint16Array | Float32Array }
/** Heights of ground and buildings, in the application's port: x and z of the first cell, cell size, cells per side. */
export interface Heights { start: number; step: number; size: number; values: number[] }

export interface CityData {
  tier: Tier; look: Look; sky: Sky; ocean: THREE.BufferGeometry;
  modules: { name: string; solid: THREE.BufferGeometry | null; clear: THREE.BufferGeometry | null }[];
  plants: PlantData[];
  actors: { list: Actor[]; tracks: Float32Array; groups: { geometry: THREE.BufferGeometry; clear: boolean; ids: number[] }[] };
  people: Skin | null; wakes: Skin | null;
  heights: Heights;
}

/** The file's axes (z up) to three's (y up), and back. */
export const UP = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1);
export const DOWN = UP.clone().invert();
const key = (name: string) => name.replace(/[^A-Za-z0-9]/g, '').toLowerCase();

/** Loads the city once. Several views draw from it (city.ts); nothing here belongs to a renderer. */
export async function loadCity(tier: Tier, signal?: AbortSignal, onFile?: () => void): Promise<CityData> {
  const source = createSource(signal, onFile), t = TIERS[tier];
  try {
    const [manifest, look] = await Promise.all([source.json<Manifest>('manifest.json'), source.json<Look>('look.json')]);
    const surfaces = manifest.materials;

    const module = async (name: string) => {
      const { lods } = manifest.modules[name], list = meshesOf(await source.glb(t.phone ? `${name}_phone.glb` : lods[Math.min(t.lod[name] ?? t.base, lods.length - 1)].file));
      const result = { name, solid: merge(list.filter((m) => !isClear(m, surfaces)), surfaces), clear: merge(list.filter((m) => isClear(m, surfaces)), surfaces) };
      for (const m of list) m.material.dispose();
      return result;
    };

    /** The meshes of a file by the named part they belong to. */
    const parts = (root: THREE.Object3D, names: Set<string>) => {
      const found = new Map<string, SourceMesh[]>();
      root.updateWorldMatrix(true, true);
      for (const mesh of meshesOf(root)) {
        let node: THREE.Object3D | null = mesh;
        while (node && !names.has(key(node.name))) node = node.parent;
        if (!node) continue;
        const list = found.get(key(node.name));
        if (list) list.push(mesh); else found.set(key(node.name), [mesh]);
      }
      return found;
    };

    const plants = async (): Promise<PlantData[]> => {
      const { files, prototypes } = manifest.plants, names = new Set(Object.keys(prototypes).map((n) => key(`K_${n}`)));
      const [places, ...roots] = await Promise.all([source.bytes('plants.bin'), ...files.map((f) => source.glb(f.file))]);
      const rows = new Float32Array(places), lods = roots.map((root) => parts(root, names)), m = new THREE.Matrix4();
      return Object.entries(prototypes).map(([name, kind]) => {
        const geometries = lods.map((found) => merge(found.get(key(`K_${name}`)) ?? [], surfaces));
        const reach = Math.max(0, ...geometries.map((g) => (g?.boundingSphere ? g.boundingSphere.center.length() + g.boundingSphere.radius : 0)));
        const matrices = new Float32Array(kind.count * 16), spheres = new Float32Array(kind.count * 4);
        for (let i = 0; i < kind.count; i++) {
          const a = rows.subarray(kind.offset + i * 12, kind.offset + i * 12 + 12);
          m.set(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8], a[9], a[10], a[11], 0, 0, 0, 1).premultiply(UP).multiply(DOWN).toArray(matrices, i * 16);
          spheres.set([m.elements[12], m.elements[13], m.elements[14], reach * m.getMaxScaleOnAxis()], i * 4);
        }
        return { lods: geometries, boulder: !!kind.boulder, count: kind.count, matrices, spheres };
      });
    };

    const actors = async () => {
      const { list, files, tracks } = manifest.actors, [root, track] = await Promise.all([source.glb(t.phone ? 'actors_phone.glb' : files[0].file), source.bytes(tracks)]);
      const found = parts(root, new Set(list.map((a) => key(`P_${a.proto}`)))), byKind = new Map<string, number[]>();
      list.forEach((a, i) => { const ids = byKind.get(a.proto); if (ids) ids.push(i); else byKind.set(a.proto, [i]); });
      const groups: CityData['actors']['groups'] = [];
      for (const [proto, ids] of byKind) {
        const own = found.get(key(`P_${proto}`)) ?? [];
        for (const clear of [false, true]) {
          const geometry = merge(own.filter((m) => isClear(m, surfaces) === clear), surfaces);
          if (geometry) groups.push({ geometry, clear, ids });
        }
      }
      return { list, tracks: new Float32Array(track), groups };
    };

    // 19 MB of walkers and wakes: they come last, and a city without them is better than none.
    const skin = async (file: SkinFile): Promise<Skin | null> => within(CROWD_MS, signal, async (end) => {
      const [mesh, index, rotation, position] = await Promise.all([file.mesh, file.index, file.rotation, file.position].map((name) => source.bytes(name, { signal: end, priority: .5 })));
      return unpackSkin(file, new Float32Array(mesh), new Uint32Array(index), new Uint16Array(rotation), new Float32Array(position));
    }).catch((error) => {
      signal?.throwIfAborted();
      console.warn(`The city opens without ${file.mesh}`, error);
      return null;
    });

    const [sky, sea, modules, plantData, actorData, people, wakes] = await Promise.all([
      source.hdr('sky.hdr').then((file) => prepareSky(file as Parameters<typeof prepareSky>[0])),
      source.glb(t.phone ? 'ocean_phone.glb' : 'ocean_lod0.glb'),
      Promise.all(Object.keys(manifest.modules).filter((n) => n !== 'ocean').map(module)),
      plants(), actors(),
      t.crowd ? skin(manifest.people) : null, t.crowd ? skin(manifest.wakes) : null,
    ]);
    const ocean = meshesOf(sea)[0];
    ocean.updateWorldMatrix(true, false);
    return {
      tier, look, sky, modules, plants: plantData, actors: actorData, people, wakes,
      ocean: ocean.geometry.applyMatrix4(ocean.matrixWorld),
      heights: measureHeights(modules.flatMap((m) => [m.solid, m.clear])),
    };
  } finally { source.dispose(); }
}

/** Rigid bones, one per vertex; every sample of every bone is three rows of a float texture. */
function unpackSkin(file: SkinFile, mesh: Float32Array, index: Uint32Array, rotation: Uint16Array, position: Float32Array): Skin {
  const { vertices: n, bones, samples } = file, half = THREE.DataUtils.fromHalfFloat;
  const perRow = Math.min(bones, 682), rows = Math.ceil(bones / perRow), data = new Float32Array(perRow * 3 * rows * samples * 4);
  for (let s = 0; s < samples; s++) for (let b = 0; b < bones; b++) {
    const to = ((s * rows + Math.floor(b / perRow)) * perRow * 3 + (b % perRow) * 3) * 4, r0 = (s * bones + b) * 9, p0 = (s * bones + b) * 3;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) data[to + r * 4 + c] = half(rotation[r0 + r * 3 + c]);
      data[to + r * 4 + 3] = position[p0 + r];
    }
  }
  const colour = new Uint8Array(n * 4), surface = new Uint8Array(n * 4), normal = new Int8Array(n * 4), second = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) { colour[i * 4 + c] = Math.sqrt(Math.min(1, mesh[n * 6 + i * 4 + c])) * 255; normal[i * 4 + c] = mesh[n * 3 + i * 3 + c] * 127; }
    colour[i * 4 + 3] = 255; surface[i * 4] = 190; surface[i * 4 + 2] = mesh[n * 6 + i * 4 + 3] > 0 ? 160 : 0;
    second[i * 2] = mesh[n * 14 + i]; second[i * 2 + 1] = mesh[n * 15 + i];
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.slice(0, n * 3), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
  geometry.setAttribute('color', new THREE.BufferAttribute(colour, 4, true));
  geometry.setAttribute('aRM', new THREE.BufferAttribute(surface, 4, true));
  geometry.setAttribute('aBone', new THREE.BufferAttribute(mesh.slice(n * 10, n * 11), 1));
  geometry.setAttribute('aPos2', new THREE.BufferAttribute(mesh.slice(n * 11, n * 14), 3));
  geometry.setAttribute('aTwo', new THREE.BufferAttribute(second, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return { geometry, bones: data, width: perRow * 3, height: rows * samples, perRow, rows, samples };
}

/** The sky picture turned to three's axes, its sun disc limited, and a softer copy that lights the surfaces. */
function prepareSky(file: { data: Uint16Array | Float32Array; width: number; height: number; type: THREE.TextureDataType }): Sky {
  const { width, height, type } = file, half = type === THREE.HalfFloatType, D = THREE.DataUtils, picture = file.data.slice(), row = width * 4;
  // The picture's centre is the file's +y (three's -z); three expects +x there.
  for (let y = 0; y < height; y++) {
    const line = file.data.subarray(y * row, (y + 1) * row);
    picture.set(line.subarray(width, row), y * row); picture.set(line.subarray(0, width), y * row + width * 3);
  }
  const limit = half ? D.toHalfFloat(6) : 6, probe = picture.slice();
  for (let i = 0; i < picture.length; i += 4) {
    const c = [0, 1, 2].map((k) => { const v = picture[i + k] = Math.min(picture[i + k], limit); return half ? D.fromHalfFloat(v) : v; });
    const grey = c[0] * .2126 + c[1] * .7152 + c[2] * .0722;
    [1.06, 1, .93].forEach((tint, k) => { const v = c[k] * .42 + grey * .58 * tint; probe[i + k] = half ? D.toHalfFloat(v) : v; });
  }
  return { width, height, type, picture, probe };
}

/** The highest surface in every cell, so that the camera stays above roofs and trees' ground without a list of walls. */
function measureHeights(list: readonly (THREE.BufferGeometry | null)[]): Heights {
  const step = 10, size = 321, start = -step * (size - 1) / 2, values = new Array<number>(size * size).fill(0);
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const mark = (x: number, y: number, z: number) => {
    const i = Math.round((x - start) / step), j = Math.round((z - start) / step);
    if (i >= 0 && j >= 0 && i < size && j < size && values[j * size + i] < y) values[j * size + i] = y;
  };
  for (const g of list) {
    if (!g?.index) continue;
    const at = g.attributes.position, index = g.index;
    for (let i = 0; i < index.count; i += 3) {
      for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(at, index.getX(i + k)).applyMatrix4(CITY_MATRIX);
      const [a, b, c] = v, far = Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z), Math.abs(a.x - c.x), Math.abs(a.z - c.z), Math.abs(b.x - c.x), Math.abs(b.z - c.z));
      const n = Math.min(60, Math.max(1, Math.ceil(far / 6)));
      for (let p = 0; p <= n; p++) for (let q = 0; q <= n - p; q++) {
        const s = p / n, t = q / n, r = 1 - s - t;
        mark(a.x * r + b.x * s + c.x * t, a.y * r + b.y * s + c.y * t, a.z * r + b.z * s + c.z * t);
      }
    }
  }
  return { start, step, size, values };
}
