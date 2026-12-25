import * as THREE from 'three';
import { groundAt, type SiteBox } from '../spaceportCollision';
import { PLAN } from './layout';
import { createPaintMaterial, PaintBatch } from './skyPaint';
import type { DesignContext, DesignPart } from './types';

/**
 * The line ends at the port: the assembly building (x -107…-33, z -277…-211) stands across its eastward path, and an
 * arrival station beside the terminal needs no through track.
 */
/** The terminal's north wall (terminal.ts), where the station's covered walkway goes in. */
const TERMINAL_WALL = PLAN.terminal.northWall;
const { z: LINE_Z, deck: DECK, stationX: STATION } = PLAN.maglev;
const WEST = -745, EAST = -119, PORTAL = -690;
const PLATFORM = 62;
const TRAIN = { cars: 3, car: 19, gap: .5, width: 3.6, height: 3.7 };
const TRAIN_LENGTH = TRAIN.cars * TRAIN.car + (TRAIN.cars - 1) * TRAIN.gap;
/** Seconds: glide in, dwell, glide out, away in the tunnel. */
const CYCLE = { arrive: 17, dwell: 16, leave: 17, away: 14 };
const TOTAL = CYCLE.arrive + CYCLE.dwell + CYCLE.leave + CYCLE.away;

/** The train's distance west of its berth. Speed and acceleration are continuous; it stands at the platform at time 0. */
export function trainOffset(time: number): number {
  const far = STATION - WEST + TRAIN_LENGTH, t = (time + CYCLE.arrive + CYCLE.dwell * .4) % TOTAL;
  if (t < CYCLE.arrive) return far * (1 - t / CYCLE.arrive) ** 3;
  if (t < CYCLE.arrive + CYCLE.dwell) return 0;
  const leaving = (t - CYCLE.arrive - CYCLE.dwell) / CYCLE.leave;
  return leaving < 1 ? far * leaving ** 3 : far;
}

/** A rounded car body along +x, lofted through rings; `nose` tapers that end. */
function carBody(length: number, noseStart: boolean, noseEnd: boolean, sides: number) {
  const rings: [number, number][] = [];
  const taper: [number, number][] = [[0, .12], [.6, .42], [1.8, .68], [3.6, .88], [6, 1]];
  if (noseStart) rings.push(...taper); else rings.push([0, 1]);
  if (noseEnd) rings.push(...taper.map(([x, s]) => [length - x, s] as [number, number]).reverse()); else rings.push([length, 1]);
  const point = ([x, s]: [number, number], i: number) => {
    const angle = i / sides * Math.PI * 2, c = Math.cos(angle), n = Math.sin(angle);
    const z = TRAIN.width / 2 * Math.sign(c) * Math.abs(c) ** .6 * (.35 + .65 * s);
    const y = TRAIN.height * (.5 + .5 * Math.sign(n) * Math.abs(n) ** .7);
    return [x, y * (y > .9 ? .3 + .7 * s : 1), z];
  };
  const positions: number[] = [];
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < sides; i++) {
    const a = point(rings[r], i), b = point(rings[r + 1], i), c = point(rings[r + 1], i + 1), d = point(rings[r], i + 1);
    positions.push(...a, ...c, ...b, ...a, ...d, ...c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

const shift = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);

export function createTransport({ site, low, kit }: DesignContext): DesignPart {
  const root = new THREE.Group();
  root.name = 'T26 | transport';
  const paint = createPaintMaterial();
  paint.material.side = THREE.DoubleSide;
  const line = new PaintBatch(), colliders: SiteBox[] = [];

  // Guideway: one slender girder with a raised centre rail and a light line on the side toward the port.
  const length = EAST - WEST, middle = (EAST + WEST) / 2;
  const girder = new THREE.Shape([[-1.9, 0], [1.9, 0], [1.7, -.5], [.8, -1.7], [-.8, -1.7], [-1.7, -.5]].map(([x, y]) => new THREE.Vector2(x, y)));
  line.add('concrete', new THREE.ExtrudeGeometry(girder, { depth: length, bevelEnabled: false }), new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(WEST, DECK, LINE_Z));
  line.box('navy', [length, .5, .8], [middle, DECK + .25, LINE_Z]);
  line.box('cyan', [length, .12, .08], [middle, DECK - .2, LINE_Z + 1.92]);
  for (let x = PORTAL + 42; x < EAST; x += 41) {
    const ground = groundAt(site, x, LINE_Z);
    if (ground > DECK - 3) continue;
    line.strut('concrete', new THREE.Vector3(x, ground - 1, LINE_Z), new THREE.Vector3(x, DECK - 1.5, LINE_Z), .75, 1.15, low ? 6 : 10);
  }
  // It leaves the hills through this portal; the train waits out of sight behind it.
  const portalGround = groundAt(site, PORTAL, LINE_Z);
  for (const side of [-1, 1]) line.box('concrete', [70, 14, 2.4], [PORTAL - 35, DECK - 1, LINE_Z + side * 4.2]);
  line.box('concrete', [70, 1.6, 10.8], [PORTAL - 35, DECK + 6, LINE_Z]).box('rubber', [.4, 9, 7], [PORTAL - 69, DECK + 2, LINE_Z]);
  line.box('concrete', [9, DECK - portalGround, 9], [PORTAL - 4, (DECK + portalGround) / 2 - 2, LINE_Z]);

  // Arrival station: platform on the port side, one wing roof on branching columns.
  const platformZ = LINE_Z + 6.2;
  line.box('ceramic', [PLATFORM, .7, 8], [STATION, DECK + .15, platformZ]).box('wood', [PLATFORM - 3, .06, 6.4], [STATION, DECK + .53, platformZ + .4]);
  line.box('cyan', [PLATFORM, .05, .22], [STATION, DECK + .53, LINE_Z + 2.7]);
  const roof = new THREE.PlaneGeometry(PLATFORM + 10, 17, low ? 8 : 16, 6).rotateX(-Math.PI / 2), points = roof.getAttribute('position');
  for (let i = 0; i < points.count; i++) {
    const u = points.getX(i) / (PLATFORM / 2 + 5), v = points.getZ(i) / 8.5;
    points.setXYZ(i, points.getX(i), 7.2 + 1.5 * v * v - 1.4 * u * u, points.getZ(i) * (1 - .22 * u * u) + 3.2);
  }
  roof.computeVertexNormals();
  line.add('ceramic', roof.clone(), shift(STATION, DECK, LINE_Z)).add('wood', roof, shift(STATION, DECK - .3, LINE_Z));
  for (let i = -2; i <= 2; i++) {
    const x = STATION + i * 13, ground = groundAt(site, x, platformZ);
    line.strut('ceramic', new THREE.Vector3(x, ground - .5, platformZ + 1.5), new THREE.Vector3(x, DECK, platformZ + 1.5), .6, .5, 8);
    for (const side of [-1, 1]) line.strut('titanium', new THREE.Vector3(x, DECK + .4, platformZ + 2.6), new THREE.Vector3(x + side * 4, DECK + 7.1 - .35 * i * i, platformZ - 2 + side * .6), .24, .14, 6);
    line.box('warm', [6, .08, .16], [x, DECK + 6.5 - .3 * i * i, platformZ - 2]);
  }
  // Covered way to the terminal.
  const walkFrom = platformZ + 4, walkTo = TERMINAL_WALL + .4;
  line.box('ceramic', [5, .7, walkTo - walkFrom], [STATION, DECK + .15, (walkFrom + walkTo) / 2]).box('ceramic', [6, .3, walkTo - walkFrom], [STATION, DECK + 4.2, (walkFrom + walkTo) / 2]);
  for (const side of [-1, 1]) line.box('glass', [.12, 3.4, walkTo - walkFrom], [STATION + side * 2.4, DECK + 2.3, (walkFrom + walkTo) / 2]);
  for (const z of [walkFrom + 11, walkTo - 11]) for (const side of [-1, 1]) {
    line.strut('ceramic', new THREE.Vector3(STATION + side * 2, groundAt(site, STATION + side * 2, z) - .5, z), new THREE.Vector3(STATION + side * 2, DECK, z), .4, .34, 8);
  }
  // Where it enters the terminal's upper floor.
  for (const side of [-1, 1]) line.box('ceramic', [.7, 5.4, 1.6], [STATION + side * 3.1, DECK + 2.2, TERMINAL_WALL - .6]);
  line.box('ceramic', [6.9, .7, 1.6], [STATION, DECK + 4.8, TERMINAL_WALL - .6]);
  colliders.push({ min: [STATION - 3.5, DECK - 1, LINE_Z + 13], max: [STATION + 3.5, DECK + 5.2, TERMINAL_WALL] });
  colliders.push({ min: [STATION - PLATFORM / 2 - 5, 3, LINE_Z - 5], max: [STATION + PLATFORM / 2 + 5, DECK + 9, LINE_Z + 13] });

  // Service vehicles parked on the apron, part of the same mesh.
  for (const [x, z, yaw] of [[37, 22, 2.1], [32, 29, 2.3], [-15, 41, .4], [-36, 25, -1]] as const) {
    const place = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 8.5, z);
    const put = (color: 'ceramic' | 'navy' | 'rubber' | 'amber', size: [number, number, number], at: [number, number, number]) => line.add(color, new THREE.BoxGeometry(...size), shift(...at).premultiply(place));
    put('ceramic', [2.3, 1.5, 5.4], [0, 1.35, 0]); put('navy', [2.05, .7, 1.7], [0, 2.4, 1.5]); put('rubber', [2.36, .5, 4.4], [0, .45, 0]); put('amber', [1, .14, .3], [0, 2.85, 1.5]);
  }
  root.add(line.build('T26 | railway', paint.material));

  const cars = new PaintBatch();
  for (let i = 0; i < TRAIN.cars; i++) {
    const first = i === 0, last = i === TRAIN.cars - 1;
    const body = carBody(TRAIN.car, first, last, low ? 10 : 20);
    cars.add((center) => {
      const cockpit = (first && center.x < 3.6) || (last && center.x > TRAIN.car - 3.6);
      if (cockpit) return center.y > 1.6 && center.y < 3.1 ? 'glass' : 'ceramic';
      return center.y > 1.75 && center.y < 2.95 ? 'glass' : center.y < .9 ? 'navy' : 'ceramic';
    }, body, shift(i * (TRAIN.car + TRAIN.gap) - TRAIN_LENGTH / 2, .35, 0));
  }
  for (const side of [-1, 1]) cars.box('cyan', [TRAIN_LENGTH - 9, .1, .06], [0, 1.55, side * (TRAIN.width / 2 + .01)]);
  const train = cars.build('T26 | train', paint.material);
  train.traverse((node) => { node.castShadow = false; }); // it moves, and the shadow map is only redrawn when the port changes
  train.position.set(STATION, DECK + .3, LINE_Z);
  root.add(train);

  let night = -1;
  return {
    root, colliders,
    update(frame) {
      const offset = frame.reduced || frame.low ? 0 : trainOffset(frame.time);
      train.position.x = STATION - offset;
      train.visible = offset < STATION - PORTAL + TRAIN_LENGTH;
      if (frame.night !== night) paint.setGlow(.55 + (night = frame.night) * 1.7);
      if (paint.material.envMap !== kit.materials.glass.envMap) { paint.material.envMap = kit.materials.glass.envMap; paint.material.envMapIntensity = .35; }
    },
    dispose() {
      root.traverse((node) => { if (node instanceof THREE.Mesh) node.geometry.dispose(); });
      root.removeFromParent(); paint.material.dispose();
    },
  };
}
