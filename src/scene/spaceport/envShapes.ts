import * as THREE from 'three';

type Point = readonly [number, number, number];
type SurfaceAt = (u: number, v: number, out: THREE.Vector3) => void;

/** A smooth patch of nu × nv quads over u, v ∈ 0…1. It faces ∂v × ∂u (up, when u runs along x and v along z). */
export function surface(nu: number, nv: number, at: SurfaceAt, flip = false): THREE.BufferGeometry {
  const points = new Float32Array((nu + 1) * (nv + 1) * 3), index: number[] = [], p = new THREE.Vector3();
  for (let j = 0, k = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { at(i / nu, j / nv, p); p.toArray(points, k); k += 3; }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + nu + 1, c = a + 1, d = b + 1;
    if (flip) index.push(a, c, b, c, d, b); else index.push(a, b, c, c, b, d);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** The four edges closing a shell between `top` and the same surface lowered by `depth`. */
export function shellEdges(nu: number, nv: number, top: SurfaceAt, depth: number): THREE.BufferGeometry[] {
  const edge = (n: number, along: (s: number, out: THREE.Vector3) => void, flip: boolean) =>
    surface(n, 1, (s, down, out) => { along(s, out); out.y -= down * depth; }, flip);
  return [
    edge(nu, (s, out) => top(s, 1, out), false), edge(nu, (s, out) => top(s, 0, out), true),
    edge(nv, (s, out) => top(0, s, out), false), edge(nv, (s, out) => top(1, s, out), true),
  ];
}

/** A low rib laid along a line of points: two sides and a top. */
export function rib(points: readonly THREE.Vector3[], width: number, height: number): THREE.BufferGeometry {
  const section = [[-.5, 0], [-.5, 1], [.5, 1], [.5, 0]], side = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const position: number[] = [];
  const corner = (i: number, k: number) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], p = points[i];
    side.subVectors(b, a).cross(up).normalize();
    return [p.x + side.x * section[k][0] * width, p.y + section[k][1] * height, p.z + side.z * section[k][0] * width];
  };
  for (let i = 0; i + 1 < points.length; i++) for (let k = 0; k < 3; k++) {
    const a = corner(i, k), b = corner(i + 1, k), c = corner(i, k + 1), d = corner(i + 1, k + 1);
    position.push(...a, ...c, ...b, ...c, ...d, ...b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** A round member from a to b. */
export function strut(a: Point, b: Point, bottom: number, top = bottom, sides = 6): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), axis = to.clone().sub(from), length = axis.length();
  const geometry = new THREE.CylinderGeometry(top, bottom, length, sides, 1, true);
  return geometry.applyMatrix4(new THREE.Matrix4().compose(from.add(to).multiplyScalar(.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()), new THREE.Vector3(1, 1, 1)));
}

/** A rectangular member from a to b (width across, height up). */
export function beam(a: Point, b: Point, width: number, height: number): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), length = from.distanceTo(to);
  const matrix = new THREE.Matrix4().lookAt(from, to, Math.abs(to.y - from.y) > length * .99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0));
  return new THREE.BoxGeometry(width, height, length).applyMatrix4(matrix.setPosition(from.add(to).multiplyScalar(.5)));
}

/** An upright elliptical drum (or a flared one: `flare` scales its top). */
export function drum(at: Point, rx: number, rz: number, height: number, sides: number, flare = 1, open = false): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(flare, 1, height, sides, 1, open).applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(at[0], at[1] + height / 2, at[2]), new THREE.Quaternion(), new THREE.Vector3(rx, 1, rz)));
}

/** A horizontal elliptical ring of thickness `tube` (handrails, light lines, edge trims). */
export function hoop(at: Point, rx: number, rz: number, tube: number, sides: number, around = 4): THREE.BufferGeometry {
  const point = (u: number, v: number, out: THREE.Vector3) => {
    const a = u * Math.PI * 2, b = v * Math.PI * 2;
    out.set(at[0] + Math.cos(a) * (rx + Math.cos(b) * tube), at[1] + Math.sin(b) * tube, at[2] + Math.sin(a) * (rz + Math.cos(b) * tube));
  };
  return surface(sides, around, point);
}
