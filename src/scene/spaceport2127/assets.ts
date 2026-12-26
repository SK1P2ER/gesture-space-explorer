import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { type AssetOptions, loadAsset } from '../../net/assetQueue';
import { fetchDecoder } from '../../net/decoder';

/** One entry of the city's material table (manifest.json). */
export interface CitySurface { color: number[]; rough: number; metal: number; strength: number; emit: number[]; alpha: number }
export type Surfaces = Record<string, CitySurface | undefined>;

const BASE = `${import.meta.env.BASE_URL}spaceport2127/`;

/** Fetches the city's files; the decoder's workers live only as long as the loading. */
export function createSource(signal?: AbortSignal, onFile?: () => void) {
  const draco = new DRACOLoader().setWorkerLimit(Math.min(4, navigator.hardwareConcurrency || 2));
  const decoder = fetchDecoder(signal).then((files) => { draco.setDecoderPath(files); });
  decoder.catch(() => {}); // reported by the files that need it
  const gltf = new GLTFLoader().setDRACOLoader(draco);
  const bytes = async (name: string, options?: AssetOptions) => {
    const asset = await loadAsset(BASE + name, { signal, priority: 1, ...options });
    onFile?.();
    return asset.data;
  };
  return {
    bytes,
    json: async <T>(name: string) => JSON.parse(new TextDecoder().decode(await bytes(name))) as T,
    glb: async (name: string) => {
      const [data] = await Promise.all([bytes(name), decoder]);
      return (await gltf.parseAsync(data, '')).scene;
    },
    hdr: async (name: string) => new HDRLoader().parse(await bytes(name)),
    dispose: () => draco.dispose(),
  };
}
export type Source = ReturnType<typeof createSource>;

export type SourceMesh = THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
export function meshesOf(root: THREE.Object3D): SourceMesh[] {
  const list: SourceMesh[] = [];
  root.traverse((node) => { if (node instanceof THREE.Mesh) list.push(node as SourceMesh); });
  return list;
}
const surfaceName = (mesh: SourceMesh) => (mesh.material.name || '').replace(/^X_/, '').replace(/\.\d+$/, '');
export const isClear = (mesh: SourceMesh, surfaces: Surfaces) => (surfaces[surfaceName(mesh)]?.alpha ?? 1) < .9;

const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
const PLAIN: CitySurface = { color: [.5, .5, .5], rough: .6, metal: 0, strength: 0, emit: [0, 0, 0], alpha: 1 };

/** Which window or paving pattern the shader draws (materials.ts reads it from aRM.w). */
function pattern(name: string) {
  if (/interior|train_lit/i.test(name)) return 1;
  if (/facade/i.test(name)) return .5;
  if (/glass_blue|warmglass/i.test(name)) return .25;
  return name === 'T27_plaza' ? .05 : name === 'T27_roof_pv' ? .02 : 0;
}

/** Joins meshes into one geometry; their material values move into the vertices, so one material draws them all. */
export function merge(list: readonly SourceMesh[], surfaces: Surfaces): THREE.BufferGeometry | null {
  let vertices = 0, indices = 0;
  for (const { geometry } of list) { vertices += geometry.attributes.position.count; indices += geometry.index?.count ?? geometry.attributes.position.count; }
  if (!vertices) return null;
  const position = new Float32Array(vertices * 3), normal = new Int8Array(vertices * 4), colour = new Uint8Array(vertices * 4), rough = new Uint8Array(vertices * 4);
  const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices), p = new THREE.Vector3(), turn = new THREE.Matrix3();
  let v = 0, k = 0;
  for (const mesh of list) {
    mesh.updateWorldMatrix(true, false);
    const g = mesh.geometry, at = g.attributes.position, n = g.attributes.normal, own = g.attributes.color, name = surfaceName(mesh);
    const s = surfaces[name] ?? PLAIN, glows = s.strength * Math.max(...s.emit) > .6, painted = own && name === 'X_white';
    const base = (glows ? s.emit.map((x) => x / Math.max(...s.emit)) : s.color).map((x) => byte(Math.sqrt(x)));
    const values = [byte(painted ? .9 : s.rough), byte(s.metal), glows ? byte(Math.min(1, s.strength / 4 + .15)) : 0, byte(pattern(name))];
    turn.getNormalMatrix(mesh.matrixWorld);
    for (let i = 0; i < at.count; i++) {
      const o = (v + i) * 4;
      p.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld).toArray(position, (v + i) * 3);
      p.fromBufferAttribute(n, i).applyMatrix3(turn).normalize();
      normal[o] = p.x * 127; normal[o + 1] = p.y * 127; normal[o + 2] = p.z * 127;
      if (painted) { colour[o] = byte(Math.sqrt(own.getX(i))); colour[o + 1] = byte(Math.sqrt(own.getY(i))); colour[o + 2] = byte(Math.sqrt(own.getZ(i))); }
      else colour.set(base, o);
      colour[o + 3] = 255;
      rough.set(values, o);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) index[k + i] = g.index.getX(i) + v;
    else for (let i = 0; i < at.count; i++) index[k + i] = i + v;
    k += g.index?.count ?? at.count; v += at.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(position, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
  out.setAttribute('color', new THREE.BufferAttribute(colour, 4, true));
  out.setAttribute('aRM', new THREE.BufferAttribute(rough, 4, true));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere(); out.computeBoundingBox();
  return out;
}

/** A second handle on the same data: each renderer frees its own without touching the other's. */
export function share(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) out.setAttribute(name, attribute);
  out.setIndex(source.index); out.boundingBox = source.boundingBox; out.boundingSphere = source.boundingSphere;
  return out;
}
