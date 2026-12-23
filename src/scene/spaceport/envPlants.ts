import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** A repeatable stream of numbers in 0…1: the same port on every visit. */
export function randomStream(seed: number) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}

const color = new THREE.Color();
/** Gives a geometry one colour, darker toward its underside: the shade inside a crown, without a shadow. */
function tint(geometry: THREE.BufferGeometry, hex: number, shade: number, from: number, to: number) {
  const position = geometry.getAttribute('position'), colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const lit = THREE.MathUtils.lerp(shade, 1, THREE.MathUtils.smoothstep(position.getY(i), from, to));
    color.setHex(hex).multiplyScalar(lit).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** An irregular rounded mass with soft normals. */
function blob(random: () => number, at: readonly [number, number, number], size: readonly [number, number, number], hex: number, detail = 0, shade = .42, least = .8, spread = .36) {
  const source = new THREE.IcosahedronGeometry(1, detail), position = source.getAttribute('position'), moved = new Map<string, number>();
  const normal = source.getAttribute('normal'), p = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    const key = p.toArray().map((n) => n.toFixed(2)).join();
    let r = moved.get(key);
    if (r === undefined) moved.set(key, r = least + random() * spread);
    normal.setXYZ(i, p.x, p.y * .8 + .3, p.z);
    position.setXYZ(i, at[0] + p.x * size[0] * r, at[1] + p.y * size[1] * r, at[2] + p.z * size[2] * r);
  }
  source.deleteAttribute('uv');
  source.normalizeNormals();
  return tint(source, hex, shade, at[1] - size[1], at[1] + size[1] * .7);
}

function stem(from: readonly [number, number, number], to: readonly [number, number, number], bottom: number, top: number, hex: number) {
  const a = new THREE.Vector3(...from), axis = new THREE.Vector3(...to).sub(a), length = axis.length();
  const geometry = new THREE.CylinderGeometry(top, bottom, length, 5, 1, true).toNonIndexed();
  geometry.applyMatrix4(new THREE.Matrix4().compose(a.addScaledVector(axis, .5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()), new THREE.Vector3(1, 1, 1)));
  geometry.deleteAttribute('uv');
  return tint(geometry, hex, 1, 0, 1);
}

function merge(parts: THREE.BufferGeometry[]) {
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return merged;
}

/** Japanese black pine, one unit tall: a leaning trunk under flat, layered pads of needles. */
export function blackPine(low: boolean) {
  const random = randomStream(77), bark = 0x5a4a3c, needles = 0x4d7040;
  const parts = [stem([0, -.04, 0], [.07, .45, .03], .036, .026, bark), stem([.07, .45, .03], [-.03, .86, -.02], .026, .01, bark)];
  // Each layer is a few overlapping tufts, not one plate.
  const layers: readonly (readonly [number, number, number, number, number])[] = [[.2, .5, .08, .2, 2], [-.2, .63, -.05, .2, 2], [.08, .77, -.1, .17, 2], [-.03, .92, .02, .15, 2]];
  for (const [x, y, z, r, tufts] of layers) for (let i = 0; i < (low ? 1 : tufts); i++) {
    const a = i / tufts * Math.PI * 2 + y * 9, off = low ? 0 : r * .62, size = low ? r * 1.4 : r * (.78 + random() * .3);
    parts.push(blob(random, [x + Math.cos(a) * off, y + (random() - .5) * .06, z + Math.sin(a) * off], [size, r * .62, size * .9], needles));
  }
  parts.push(stem([.06, .42, .03], [-.2, .62, -.05], .016, .008, bark));
  return merge(parts);
}

/** Warm-coast evergreen (tabunoki, camphor), one unit tall: a short trunk and a broad, billowing crown. */
export function broadleaf() {
  const random = randomStream(31), parts = [
    stem([0, -.04, 0], [.01, .42, 0], .045, .028, 0x66594a),
    blob(random, [0, .72, 0], [.3, .27, .3], 0x527a3c),
    blob(random, [.22, .52, .1], [.23, .2, .22], 0x4a7036),
    blob(random, [-.2, .55, .11], [.24, .2, .22], 0x4e753a),
    blob(random, [-.02, .54, -.22], [.25, .2, .22], 0x4a7036),
  ];
  return merge(parts);
}

/** A stand of trees on a far hillside, one unit across: the forest's outline, not its trees. */
export function thicket() {
  const random = randomStream(5);
  return blob(random, [0, .16, 0], [.46, .36, .42], 0x426a35, 0, .4);
}

/** Sea-worn rock, about one unit in radius. */
export function boulder(low: boolean) {
  const rock = blob(randomStream(12), [0, 0, 0], [1, .84, .8], 0x77736b, low ? 0 : 1, .45, .62, .58);
  rock.deleteAttribute('normal');
  rock.computeVertexNormals();
  return rock;
}
