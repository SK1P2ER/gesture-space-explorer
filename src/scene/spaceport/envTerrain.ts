import * as THREE from 'three';
import type { SpaceportSite } from '../spaceportCollision';

const smooth = THREE.MathUtils.smoothstep;
const hash = (x: number, z: number) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
/** Value noise, 0…1. */
export function noise(x: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(hash(i, j), hash(i + 1, j), a), THREE.MathUtils.lerp(hash(i, j + 1), hash(i + 1, j + 1), a), b);
}

export const SEA_LEVEL = -1;
/** Seabed the shallows run down to. */
const DEEP = -8;

/** 1 along the rocky bay, 0 along the beaches on either side. */
export const rocky = (x: number) => smooth(x, -118, -70) * (1 - smooth(x, 300, 370));

/**
 * The island: the surveyed campus grid from site.json, continued beyond its edges by hills and capes. The grid's own
 * heights are kept wherever a visitor can stand, so the camera's floor (groundAt) and the drawn ground agree.
 */
export class Terrain {
  private readonly heights: Float32Array;
  constructor(private readonly site: SpaceportSite) {
    const t = site.terrain;
    // The survey is cut away beneath pavements (a flat 3 m). Fill it to just under them, so no ditch shows beside a road.
    this.heights = Float32Array.from(t.heights, (h, k) => {
      const x = t.x + (k % t.columns) * t.dx, z = t.z + Math.floor(k / t.columns) * t.dz;
      let y = h < 5.7 && z < (x > 0 && x < 330 ? 104 : 130) ? 5.7 : h;
      // The bay in front of the pad is a rocky shore: a short, steep face instead of a ramp.
      if (z > 104) y = THREE.MathUtils.lerp(y, THREE.MathUtils.lerp(DEEP, Math.max(y, 5.4), smooth(y, -3, 2.4)), rocky(x));
      // The terminal's terrace is level.
      const outside = Math.max(-248 - x, x + 58, -214 - z, z + 84, 0);
      if (outside < 30) y = Math.min(y, THREE.MathUtils.lerp(9.4, Math.max(y, 9.4), outside / 30));
      return y;
    });
  }

  /** Where the shore lies at x, beyond the surveyed grid. */
  coast(x: number): number {
    const away = Math.max(0, Math.abs(x) - 1500);
    return 215 + 70 * Math.sin(x / 390 + 1.1) + 34 * Math.sin(x / 151) - away * .55 - (away * .012) ** 2;
  }

  private wild(x: number, z: number): number {
    const inland = Math.min(this.coast(x) - z, z + 6300);
    if (inland < 0) return Math.max(DEEP, SEA_LEVEL + inland * .05);
    const cape = smooth(Math.abs(x), 1000, 1700) * 46 * noise(x / 420 + 9, 3.3);
    const ridge = 26 + 150 * smooth(inland, 250, 1900) * (.4 + .75 * noise(x / 760 + 4.2, z / 640 + 1.7));
    const relief = 34 * (noise(x / 210, z / 190) - .4) * smooth(inland, 120, 800);
    return SEA_LEVEL + (ridge + cape + relief) * smooth(inland, -20, 330) + 3 * smooth(inland, 0, 40);
  }

  height(x: number, z: number): number {
    const t = this.site.terrain, right = t.x + (t.columns - 1) * t.dx, bottom = t.z + (t.rows - 1) * t.dz;
    const cx = THREE.MathUtils.clamp(x, t.x, right), cz = THREE.MathUtils.clamp(z, t.z, bottom);
    const outside = Math.hypot(x - cx, z - cz), known = this.grid(cx, cz);
    if (outside === 0) return known;
    return THREE.MathUtils.lerp(known, this.wild(x, z), smooth(outside, 0, 420));
  }

  private grid(x: number, z: number): number {
    const t = this.site.terrain, u = (x - t.x) / t.dx, v = (z - t.z) / t.dz;
    const a = Math.min(t.columns - 2, Math.floor(u)), b = Math.min(t.rows - 2, Math.floor(v)), h = this.heights, k = b * t.columns + a;
    return THREE.MathUtils.lerp(THREE.MathUtils.lerp(h[k], h[k + 1], u - a), THREE.MathUtils.lerp(h[k + t.columns], h[k + t.columns + 1], u - a), v - b);
  }

  /** 0 open meadow … 1 closed forest. The campus is mown; woods begin at its edge and cover the hills. */
  forest(x: number, z: number): number {
    const campus = Math.max(-330 - x, x - 400, -300 - z, 0);
    const wood = smooth(campus, 0, 260) * smooth(noise(x / 170 + 2, z / 150 + 7) + smooth(campus, 200, 700) * .75, .38, .72);
    return wood * smooth(this.height(x, z), 6, 13);
  }
}

/** Grid lines from `from` to `to`, `step` apart, then widening by `growth` out to ±`reach`. */
export function lines(ranges: readonly (readonly [number, number, number])[], reach: readonly [number, number], growth: number): number[] {
  const out: number[] = [];
  for (const [from, to, step] of ranges) for (let v = from; v < to - step * .25; v += step) out.push(v);
  out.push(ranges[ranges.length - 1][1]);
  for (let step = ranges[0][2] * 1.6; out[0] > reach[0]; step *= growth) out.unshift(Math.max(reach[0], out[0] - step));
  for (let step = ranges[ranges.length - 1][2] * 1.6; out[out.length - 1] < reach[1]; step *= growth) out.push(Math.min(reach[1], out[out.length - 1] + step));
  return out;
}

/** One indexed mesh over the lines xs × zs, leaving out the cells `skip` rejects. */
export function sheet(xs: readonly number[], zs: readonly number[], y: (x: number, z: number) => number, skip: (a: number, b: number, c: number, d: number, x: number, z: number) => boolean, paint: (x: number, z: number, y: number, slope: number, out: THREE.Color) => void) {
  const n = xs.length, heights = new Float32Array(n * zs.length), used = new Int32Array(n * zs.length).fill(-1);
  zs.forEach((z, j) => { xs.forEach((x, i) => { heights[j * n + i] = y(x, z); }); });
  const position: number[] = [], index: number[] = [];
  const vertex = (i: number, j: number) => {
    const k = j * n + i;
    if (used[k] < 0) { used[k] = position.length / 3; position.push(xs[i], heights[k], zs[j]); }
    return used[k];
  };
  for (let j = 0; j + 1 < zs.length; j++) for (let i = 0; i + 1 < n; i++) {
    const k = j * n + i, a = heights[k], b = heights[k + 1], c = heights[k + n], d = heights[k + n + 1];
    if (skip(a, b, c, d, (xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2)) continue;
    const A = vertex(i, j), B = vertex(i + 1, j), C = vertex(i, j + 1), D = vertex(i + 1, j + 1);
    // Split each cell along its flatter diagonal: ridges and the shoreline stay smooth.
    if (Math.abs(a - d) < Math.abs(b - c)) index.push(A, C, D, A, D, B); else index.push(A, C, B, B, C, D);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const normal = geometry.getAttribute('normal'), colors = new Float32Array(position.length), color = new THREE.Color();
  for (let k = 0; k < normal.count; k++) {
    paint(position[k * 3], position[k * 3 + 2], position[k * 3 + 1], 1 - normal.getY(k), color);
    color.toArray(colors, k * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

