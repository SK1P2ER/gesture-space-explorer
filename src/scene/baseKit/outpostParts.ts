import * as THREE from 'three';

type Part = ['hullFlat' | 'dark' | 'window' | 'safety' | 'guidance', THREE.BufferGeometry];
const box = (w: number, h: number, d: number, x: number, y: number, z: number) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const ring = (inner: number, outer: number, y: number, seg: number) =>
  new THREE.RingGeometry(inner, outer, seg).rotateX(-Math.PI / 2).translate(0, y, 0);

/** Dark recessed work well, ceramic yoke and titanium rails for the sample head. */
export function iceDrillParts(high: boolean): Part[] {
  const n = high ? 24 : 12;
  const parts: Part[] = [
    ['dark', new THREE.CylinderGeometry(0.157, 0.168, 0.040, n).translate(0, 0.027, 0)],
    ['hullFlat', ring(0.081, 0.151, 0.0475, n)],
    ['safety', ring(0.074, 0.080, 0.048, n)],
    ['dark', new THREE.CylinderGeometry(0.014, 0.023, 0.35, n).translate(0, 0.24, 0)],
    ['hullFlat', new THREE.CylinderGeometry(0.065, 0.049, 0.068, n).translate(0, 0.317, 0)],
    ['hullFlat', new THREE.CapsuleGeometry(0.029, 0.164, 2, n).rotateZ(Math.PI / 2).translate(0, 0.428, 0)],
    ['guidance', box(0.062, 0.010, 0.004, 0, 0.427, 0.03)],
  ];
  for (const x of [-0.103, 0.103]) {
    parts.push(['hullFlat', box(0.036, 0.377, 0.065, x, 0.232, 0)]);
    parts.push(['dark', box(0.010, 0.33, 0.023, x * 0.79, 0.213, 0.024)]);
  }
  return parts;
}

/** A sheltered transfer station on piles, with recessed windows and a cyan entry lintel. */
export function shoreTerminalParts(high: boolean): Part[] {
  const parts: Part[] = [
    ['dark', box(0.45, 0.024, 0.32, 0, 0.045, 0)],
    ['dark', box(0.389, 0.109, 0.234, 0, 0.112, -0.016)],
    ['hullFlat', new THREE.CapsuleGeometry(0.040, 0.37, high ? 4 : 2, high ? 20 : 10).rotateZ(Math.PI / 2).scale(1, 0.62, 3.8).translate(0, 0.176, 0)],
    ['hullFlat', box(0.136, 0.023, 0.077, 0, 0.031, 0.127)],
    ['guidance', box(0.10, 0.009, 0.005, 0, 0.144, 0.104)],
  ];
  for (const x of [-0.16, -0.105, 0.105, 0.16]) {
    parts.push(['dark', box(0.020, 0.064, 0.022, x, 0.035, 0.09)]);
    parts.push(['window', box(0.034, 0.027, 0.005, x, 0.112, 0.103)]);
  }
  return parts;
}
