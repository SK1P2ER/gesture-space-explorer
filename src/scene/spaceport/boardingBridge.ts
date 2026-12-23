import * as THREE from 'three';
import { smoothstep } from '../cameraTween';
import { groundAt, type SiteBox } from '../spaceportCollision';
import { PLAN } from './layout';
import { createPaintMaterial, PaintBatch, type PaintColor } from './skyPaint';
import type { DesignContext, DesignPart } from './types';

/** Walking level of the sky bridge, all the way from the terminal gate to the access tower. */
export const BRIDGE_DECK = PLAN.bridgeGate[1];
/** The access tower's lift takes passengers from there to the orbiter's hatch. */
export const HATCH_DECK = 44;

/** The orbiter, tank and boosters at hatch height (measured from the authored stack, y 40…52), in pad metres. */
export const STACK_AT_HATCH: readonly SiteBox[] = [
  { min: [-2.5, 40, -3.6], max: [2.5, 52, 1] },
  { min: [-7.7, 40, .3], max: [7.7, 52, 8.6] },
];

/** The boarding arm turns on the tower corner nearest the pad; its nose slides out the last metres to the hatch. */
export const ARM = { pivot: [-29, -29] as const, length: 33.4, nose: 2, halfWidth: 1.9, height: 3.6, docked: Math.atan2(25.6, 24.6), swing: -1.36 };

const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
/** Where the arm is for a launch preparation of `prep`: first the nose draws in, then the arm swings clear. */
export function armPose(prep: number, out: { yaw: number; nose: number }) {
  const p = Math.min(1, Math.max(0, prep));
  out.nose = ARM.nose * (1 - smoothstep(Math.min(1, p / .22)));
  out.yaw = ARM.docked + ARM.swing * smoother(Math.max(0, (p - .14) / .86));
  return out;
}

/** A rounded portal: outline of a walkway `width` wide and `height` high, from the floor up and over. */
function portal(width: number, height: number, steps: number): THREE.Vector2[] {
  const points: THREE.Vector2[] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = Math.PI * i / steps, c = Math.cos(angle), s = Math.sin(angle);
    points.push(new THREE.Vector2(width / 2 * Math.sign(c) * Math.abs(c) ** .55, height * s ** .55));
  }
  return points;
}

/** A thin rib that follows the portal, extruded `depth` along +z. */
function rib(width: number, height: number, thickness: number, depth: number, steps: number) {
  const outer = portal(width + thickness * 2, height + thickness, steps), inner = portal(width, height, steps).reverse();
  return new THREE.ExtrudeGeometry(new THREE.Shape([...outer, ...inner]), { depth, bevelEnabled: false });
}

/** The skin between two arc steps of the portal, `length` along +z. */
function shell(width: number, height: number, length: number, steps: number, from: number, to: number) {
  const outline = portal(width, height, steps), positions: number[] = [];
  for (let i = from; i < to; i++) {
    const a = outline[i], b = outline[i + 1];
    positions.push(a.x, a.y, 0, b.x, b.y, 0, b.x, b.y, length, a.x, a.y, 0, b.x, b.y, length, a.x, a.y, length);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

const shift = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);

function passenger(batch: PaintBatch, coat: PaintColor, x: number, z: number, height = 1.7) {
  batch.add(coat, new THREE.CylinderGeometry(.17, .25, height * .82, 6), shift(x, height * .41, z));
  batch.add('skin', new THREE.IcosahedronGeometry(.13, 0), shift(x, height * .92, z));
}

/** One straight gallery along +z from z = 0, floor at y = 0. */
function gallery(paint: PaintBatch, glass: THREE.BufferGeometry[], { width, height, length, pitch, steps }: { width: number; height: number; length: number; pitch: number; steps: number }) {
  // Box girder with a chamfered belly.
  const girder = new THREE.Shape([[-width / 2 - .35, 0], [width / 2 + .35, 0], [width / 2 + .35, -.35], [width / 2 - .7, -1.25], [-width / 2 + .7, -1.25], [-width / 2 - .35, -.35]].map(([x, y]) => new THREE.Vector2(x, y)));
  paint.add('ceramic', new THREE.ExtrudeGeometry(girder, { depth: length, bevelEnabled: false }));
  paint.box('wood', [width - .7, .06, length], [0, .03, length / 2]);
  const bays = Math.max(1, Math.round(length / pitch));
  for (let i = 0; i <= bays; i++) {
    const z = Math.min(length - .28, i * length / bays);
    paint.add('titanium', rib(width, height, .2, .28, steps), shift(0, 0, z));
    if (i < bays) paint.box('ceramic', [width - .7, .02, .22], [0, .07, z + length / bays / 2]);
  }
  const lid = Math.max(1, Math.round(steps * .3));
  paint.add('ceramic', shell(width + .12, height + .1, length, steps, (steps - lid) >> 1, (steps + lid) >> 1).scale(1, 1, 1));
  glass.push(shell(width, height, length, steps, 0, steps));
  for (const side of [-1, 1]) {
    paint.box('titanium', [.06, .06, length], [side * (width / 2 - .42), 1.05, length / 2]);
    paint.box('cyan', [.1, .06, length], [side * (width / 2 - .3), .09, length / 2]);
    paint.box('cyan', [.05, .1, length], [side * (width / 2 + .36), -.17, length / 2]); // the light line seen from the coast
  }
}

export function createBoardingBridge({ site, low, kit }: DesignContext): DesignPart {
  const root = new THREE.Group();
  root.name = 'T26 | boardingBridge';
  const paint = createPaintMaterial();
  paint.material.side = THREE.DoubleSide;
  const glazing = new THREE.MeshStandardMaterial({ name: 'T26 | Clear glazing', color: 0x9fc6d2, roughness: .08, metalness: .1, transparent: true, opacity: .26, depthWrite: false, side: THREE.DoubleSide });
  const steps = low ? 6 : 12;
  const glazed = (parts: THREE.BufferGeometry[], name: string) => {
    const batch = new PaintBatch();
    for (const part of parts) batch.add('ceramic', part);
    const mesh = batch.build(name, glazing);
    mesh.castShadow = mesh.receiveShadow = false;
    return mesh;
  };

  // The fixed bridge, built along +z and turned into place.
  const [gx, , gz] = PLAN.bridgeGate, [tx, , tz] = PLAN.accessTower;
  const run = Math.hypot(tx - gx, tz - gz), yaw = Math.atan2(tx - gx, tz - gz);
  const length = run - 4 / Math.cos(yaw); // to the face of the 8 m tower
  const fixed = new PaintBatch(), panes: THREE.BufferGeometry[] = [];
  gallery(fixed, panes, { width: 4.4, height: 3.5, length, pitch: low ? 10 : 5, steps });
  for (const s of [13, 37, 61]) {
    const ground = groundAt(site, gx + Math.sin(yaw) * s, gz + Math.cos(yaw) * s) - BRIDGE_DECK;
    for (const side of [-1, 1]) {
      fixed.strut('ceramic', new THREE.Vector3(side * 1.1, ground - .5, s), new THREE.Vector3(side * 1.9, -1, s), .62, .38, low ? 6 : 10);
    }
    fixed.box('navy', [4.2, .5, .9], [0, -1.35, s]).box('concrete', [5.2, 1, 3], [0, ground + .2, s]);
  }
  if (!low) {
    const coats: PaintColor[] = ['navy', 'ceramic', 'titanium', 'concrete', 'navy', 'wood'];
    for (const [i, [x, z]] of ([[-.9, 11], [-.3, 12], [1, 27], [-1.1, 44], [-1.1, 45.2], [.8, 58], [.2, 70.5]] as const).entries()) passenger(fixed, coats[i % coats.length], x, z, 1.62 + (i * 7 % 5) * .04);
  }
  const bridge = new THREE.Group();
  bridge.position.set(gx, BRIDGE_DECK, gz); bridge.rotation.y = yaw;
  bridge.add(fixed.build('T26 | sky bridge', paint.material), glazed(panes, 'T26 | sky bridge glass'));

  // The boarding arm.
  const span = new PaintBatch(), spanPanes: THREE.BufferGeometry[] = [];
  gallery(span, spanPanes, { width: 2.7, height: 2.9, length: ARM.length, pitch: low ? 8.35 : 4.175, steps });
  // Truss under the gallery, deepest at the pivot.
  const bays = 6;
  for (const side of [-1, 1]) for (let i = 0; i < bays; i++) {
    const z0 = i * ARM.length / bays * .9, z1 = (i + 1) * ARM.length / bays * .9;
    const drop = (z: number) => -1.3 - 2.6 * (1 - z / (ARM.length * .9));
    span.strut('titanium', new THREE.Vector3(side * .95, drop(z0), z0), new THREE.Vector3(side * .95, drop(z1), z1), .13, .13, 5);
    span.strut('titanium', new THREE.Vector3(side * .95, drop(z0), z0), new THREE.Vector3(side * .95, -1.2, z1), .09, .09, 5);
  }
  // Hinge column on the tower corner.
  span.add('titanium', new THREE.CylinderGeometry(1.5, 1.5, 9.4, low ? 10 : 18), shift(0, -.6, 0));
  for (const y of [-5, 3.9]) span.add('navy', new THREE.CylinderGeometry(1.8, 1.8, .5, low ? 10 : 18), shift(0, y, 0));
  const arm = new THREE.Group();
  arm.name = 'T26 | boarding arm';
  arm.position.set(ARM.pivot[0], HATCH_DECK, ARM.pivot[1]);
  // The nose: a white room with a soft collar, sleeved over the arm's end.
  const collar = new PaintBatch();
  collar.box('ceramic', [3.5, .3, 3.2], [0, -.3, -1.6]).box('ceramic', [3.5, .25, 3.2], [0, 3.2, -1.6]);
  for (const side of [-1, 1]) collar.box('ceramic', [.2, 3.3, 3.2], [side * 1.68, 1.45, -1.6]).box('amber', [.06, .12, 2.8], [side * 1.81, 2.6, -1.6]);
  for (let i = 0; i < 3; i++) collar.add('rubber', rib(2.2 + i * .25, 2.6 + i * .1, .22, .16, steps), shift(0, 0, -.2 - i * .3));
  const nose = collar.build('T26 | boarding arm nose', paint.material);
  arm.add(span.build('T26 | boarding arm span', paint.material), glazed(spanPanes, 'T26 | boarding arm glass'), nose);
  root.add(bridge, arm);

  const pose = { yaw: 0, nose: 0 };
  const place = (prep: number) => { armPose(prep, pose); arm.rotation.y = pose.yaw; nose.position.z = ARM.length + pose.nose; };
  place(0);

  const colliders: SiteBox[] = [], pieces = 8;
  for (let i = 0; i < pieces; i++) {
    const a = i / pieces * length, b = (i + 1) / pieces * length, sin = Math.sin(yaw), cos = Math.cos(yaw);
    colliders.push({ min: [gx + sin * a - 2.4, BRIDGE_DECK - 2, gz + cos * a - 2.4], max: [gx + sin * b + 2.4, BRIDGE_DECK + 4, gz + cos * b + 2.4] });
  }

  let prep = 0, night = -1;
  return {
    root, colliders,
    update(frame) {
      if (frame.prep !== prep) place(prep = frame.prep);
      if (frame.night !== night) paint.setGlow(.55 + (night = frame.night) * 1.7);
      if (glazing.envMap !== kit.materials.glass.envMap) glazing.envMap = paint.material.envMap = kit.materials.glass.envMap;
      paint.material.envMapIntensity = .35;
    },
    dispose() {
      root.traverse((node) => { if (node instanceof THREE.Mesh) node.geometry.dispose(); });
      root.removeFromParent();
      paint.material.dispose(); glazing.dispose();
    },
  };
}
