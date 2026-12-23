import * as THREE from 'three';

/** GLTFLoader turns the spaces of authored names into underscores. */
export const authoredName = (object: THREE.Object3D) => object.name.replace(/[_ ]+/g, ' ').trim();

/** One connected piece of an authored palette batch. */
export interface Piece { min: THREE.Vector3; max: THREE.Vector3; triangles: number; size: number }

/**
 * The authored campus is exported as a few merged batches. This removes pieces of one by rewriting its index: whole
 * connected pieces that `dropPiece` picks, and single triangles whose centre `dropAt` picks.
 */
export function trim(mesh: THREE.Mesh, dropPiece: ((piece: Piece) => boolean) | null, dropAt: ((x: number, y: number, z: number) => boolean) | null = null) {
  const { geometry } = mesh, position = geometry.getAttribute('position'), index = geometry.getIndex();
  if (!index) return;
  const count = index.count, root = new Int32Array(position.count);
  const pieces = new Map<number, Piece>();
  const find = (k: number) => { while (root[k] !== k) k = root[k] = root[root[k]]; return k; };
  if (dropPiece) {
    // Vertices are split along hard edges: join them where they coincide (to 2 cm).
    const at = new Map<string, number>();
    for (let k = 0; k < root.length; k++) {
      const key = `${Math.round(position.getX(k) * 50)},${Math.round(position.getY(k) * 50)},${Math.round(position.getZ(k) * 50)}`;
      const first = at.get(key);
      if (first === undefined) at.set(key, k);
      root[k] = first ?? k;
    }
    for (let k = 0; k < count; k += 3) {
      const a = find(index.getX(k));
      root[find(index.getX(k + 1))] = a; root[find(index.getX(k + 2))] = a;
    }
    const p = new THREE.Vector3();
    for (let k = 0; k < count; k++) {
      const id = find(index.getX(k));
      let piece = pieces.get(id);
      if (!piece) pieces.set(id, piece = { min: new THREE.Vector3(Infinity, Infinity, Infinity), max: new THREE.Vector3(-Infinity, -Infinity, -Infinity), triangles: 0, size: 0 });
      p.fromBufferAttribute(position, index.getX(k)); piece.min.min(p); piece.max.max(p); piece.triangles += 1 / 3;
    }
    for (const piece of pieces.values()) { piece.size = piece.max.distanceTo(piece.min); piece.triangles = Math.round(piece.triangles); }
  }
  const dropped = new Set<number>();
  for (const [id, piece] of pieces) if (dropPiece!(piece)) dropped.add(id);
  const kept: number[] = [];
  for (let k = 0; k < count; k += 3) {
    const a = index.getX(k), b = index.getX(k + 1), c = index.getX(k + 2);
    if (dropPiece && dropped.has(find(a))) continue;
    if (dropAt?.((position.getX(a) + position.getX(b) + position.getX(c)) / 3, (position.getY(a) + position.getY(b) + position.getY(c)) / 3, (position.getZ(a) + position.getZ(b) + position.getZ(c)) / 3)) continue;
    kept.push(a, b, c);
  }
  if (!kept.length) { mesh.visible = false; return; }
  if (kept.length === count) return;
  geometry.setIndex(kept);
}

/** Which 4 m squares of the campus are paved or built on (seen from above): no tree grows there. */
export class Footprint {
  private readonly cells = new Set<number>();
  private key(x: number, z: number) { return Math.floor(x / 4) * 4096 + Math.floor(z / 4); }
  add(mesh: THREE.Mesh) {
    const position = mesh.geometry.getAttribute('position'), index = mesh.geometry.getIndex();
    if (!index) return;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let k = 0; k < index.count; k += 3) {
      a.fromBufferAttribute(position, index.getX(k)); b.fromBufferAttribute(position, index.getX(k + 1)); c.fromBufferAttribute(position, index.getX(k + 2));
      const steps = Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 3);
      for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps - i; j++) {
        const u = i / steps || 0, v = j / steps || 0;
        this.cells.add(this.key(a.x + (b.x - a.x) * u + (c.x - a.x) * v, a.z + (b.z - a.z) * u + (c.z - a.z) * v));
      }
    }
  }
  free(x: number, z: number, radius: number): boolean {
    for (let dx = -radius; dx <= radius + .1; dx += 4) for (let dz = -radius; dz <= radius + .1; dz += 4) if (this.cells.has(this.key(x + dx, z + dz))) return false;
    return true;
  }
}
