import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { SiteBox } from '../spaceportCollision';
import { beam, rib, shellEdges, strut, surface } from './envShapes';
import { Batch, disposeGeometry } from './kit';
import { PLAN } from './layout';
import type { DesignContext, DesignPart } from './types';

const { lerp } = THREE.MathUtils;
const FLOOR = PLAN.terminal.entrance.floor - .1;
const [DOOR_FROM, DOOR_TO] = PLAN.terminal.entrance.x;
const DOOR_X = (DOOR_FROM + DOOR_TO) / 2;

/**
 * A roof in the Japanese manner: straight ridge line rising a little toward its ends, slopes that flatten as they fall
 * (sori), deep eaves whose corners turn up.
 */
interface Roof { x: number; half: number; back: number; front: number; bow: number; ridgeAt: number; ridge: number; eave: number; rise: number }
const MAIN: Roof = { x: -162, half: 56, back: -198, front: -95, bow: 9, ridgeAt: .46, ridge: 38, eave: 25.2, rise: 3.6 };
const LANTERN: Roof = { x: -162, half: 41, back: -167, front: -133, bow: 3, ridgeAt: .5, ridge: 45, eave: 41, rise: 1.8 };
const ARRIVALS: Roof = { x: -222, half: 21, back: -182, front: -106, bow: 5, ridgeAt: .46, ridge: 24, eave: 17.6, rise: 1.8 };
const DEPARTURES: Roof = { x: -90, half: 23, back: -150, front: -95, bow: 3, ridgeAt: .5, ridge: 37.2, eave: 33.4, rise: 1.6 };

/** The roof's upper surface at u, v ∈ 0…1 (west→east, back→front). */
const roofAt = (roof: Roof) => (u: number, v: number, out: THREE.Vector3) => {
  const s = u * 2 - 1, corner = Math.abs(s) ** 3;
  const t = v < roof.ridgeAt ? (roof.ridgeAt - v) / roof.ridgeAt : (v - roof.ridgeAt) / (1 - roof.ridgeAt);
  const ridge = roof.ridge + roof.rise * .7 * s * s, eave = roof.eave + roof.rise * corner;
  return out.set(roof.x + roof.half * s, eave + (ridge - eave) * (1 - t) ** 1.65 + t ** 7 * .8, lerp(roof.back + roof.bow * s * s, roof.front - roof.bow * s * s, v));
};
/** Height of the roof's upper surface above a point on the plan. */
function roofHeight(roof: Roof, x: number, z: number) {
  const u = (x - roof.x) / roof.half / 2 + .5, s = u * 2 - 1;
  const back = roof.back + roof.bow * s * s, front = roof.front - roof.bow * s * s;
  return roofAt(roof)(u, THREE.MathUtils.clamp((z - back) / (front - back), 0, 1), new THREE.Vector3()).y;
}

function addRoof(batch: Batch, roof: Roof, low: boolean, depth: number, seams: number) {
  const nu = low ? 14 : 32, nv = low ? 9 : 16, top = roofAt(roof), p = new THREE.Vector3();
  batch.add('ceramic', surface(nu, nv, top));
  batch.add('wood', surface(nu, low ? 5 : 8, (u, v, out) => { top(u, v, out); out.y -= depth; }, true));
  for (const edge of shellEdges(nu, low ? 5 : 8, top, depth)) batch.add('titanium', edge);
  // Standing seams, the rhythm of a tiled roof; a heavier ridge cap; rafters under the eaves.
  const line = (u: number, from: number, to: number, n: number, drop: number) => Array.from({ length: n + 1 }, (_, i) => { top(u, lerp(from, to, i / n), p); return new THREE.Vector3(p.x, p.y - drop, p.z); });
  for (let i = 0; i <= seams; i++) batch.add('ceramic', rib(line(.004 + .992 * i / seams, .004, .996, low ? 7 : 14, .02), i % 4 ? .22 : .5, i % 4 ? .24 : .42));
  const rafters = seams;
  for (let i = 1; i < rafters; i++) {
    const [a, , b] = line(i / rafters, .8, .985, 2, depth + .28);
    batch.add('titanium', beam([a.x, a.y, a.z], [b.x, b.y, b.z], .34, .6));
  }
}

/** Front glazing line of the main hall: bowed toward the pad, level with the authored doors at the entrance. */
const frontage = (x: number) => -112.3 - 9.5 * ((x - DOOR_X) / 50) ** 2;

export function createTerminal({ kit, low }: DesignContext): DesignPart {
  const batch = new Batch();
  const deepMain = 1.15;
  addRoof(batch, MAIN, low, deepMain, low ? 14 : 36);
  addRoof(batch, LANTERN, low, .7, low ? 8 : 26);
  addRoof(batch, ARRIVALS, low, .8, low ? 6 : 13);
  addRoof(batch, DEPARTURES, low, .8, low ? 6 : 15);

  // Clerestory between the two main roofs: it lights the hall, and carries the upper one.
  const drumZ = (LANTERN.back + LANTERN.front) / 2;
  for (const [side, flip] of [[1, true], [-1, false]] as const) batch.add('glass', surface(low ? 10 : 28, 1, (u, v, out) => {
    const x = lerp(-197, -127, u), z = drumZ + side * 9.5;
    out.set(x, v ? roofHeight(LANTERN, x, z) - .5 : roofHeight(MAIN, x, z) - .4, z);
  }, flip));
  for (const x of [-197, -127]) batch.box('ceramic', [.5, 9, 19.6], [x, 38.6, drumZ]);
  for (let i = 0; i <= (low ? 10 : 24); i++) {
    const x = lerp(-196.6, -127.4, i / (low ? 10 : 24)), z = drumZ + 9.9;
    batch.box('titanium', [.3, roofHeight(LANTERN, x, z) - roofHeight(MAIN, x, z), .7], [x, (roofHeight(LANTERN, x, z) + roofHeight(MAIN, x, z)) / 2 - .3, z]);
  }

  // Terrace, broad steps toward the forecourt.
  batch.box('concrete', [172, 5.4, 94], [-154, FLOOR - 2.7, -145.4]);
  for (let i = 0; i < 6; i++) batch.box('concrete', [58, 4, 1.5], [-153, FLOOR - 2.55 - i * .55, -98.4 + 1.4 * (i + .5)]);
  batch.box('concrete', [66, .5, 25], [-173, 6.1, -77]);
  // Forecourt beds and a still water basin.
  for (const x of [-198, -148]) { batch.box('ceramic', [7.4, .8, 17], [x, 6.6, -76.5]); }
  batch.box('navy', [32, .5, 11], [-173, 6.35, -75]); batch.box('titanium', [30.8, .1, 9.8], [-173, 6.62, -75]);
  for (const x of [-188, -118]) batch.box('ceramic', [11, 1.3, 5], [x, FLOOR - 2.6, -94]);

  // The great front window.
  const underside = (x: number, z: number) => roofHeight(MAIN, x, z) - deepMain;
  const window = (from: number, to: number, y0: number | null, n: number) => batch.add('glass', surface(n, 4, (u, v, out) => {
    const x = lerp(from, to, u), z = frontage(x), head = underside(x, z) - .1;
    out.set(x, lerp(y0 ?? FLOOR, head, v), z + (lerp(y0 ?? FLOOR, head, v) - FLOOR) * .045);
  }, true));
  window(-210, DOOR_FROM - 1.4, null, low ? 7 : 18); window(DOOR_TO + 1.4, -107, null, low ? 6 : 14); window(DOOR_FROM - 1.4, DOOR_TO + 1.4, 15.4, 5);
  const bays = low ? 16 : 34;
  for (let i = 0; i <= bays; i++) {
    const x = lerp(-210, -107, i / bays), z = frontage(x), head = underside(x, z) - .1, foot = x > DOOR_FROM - 1.3 && x < DOOR_TO + 1.3 ? 15.4 : FLOOR;
    batch.add('ceramic', beam([x, foot, z + .35 + (foot - FLOOR) * .045], [x, head, z + .35 + (head - FLOOR) * .045], .26, .85));
  }
  const band = (y: number, height: number, out: number, material: 'ceramic' | 'titanium' | 'amber') => {
    const n = low ? 9 : 24;
    for (let i = 0; i < n; i++) {
      const a = lerp(-210.4, -106.6, i / n), b = lerp(-210.4, -106.6, (i + 1) / n);
      batch.add(material, beam([a, y, frontage(a) + out], [b, y, frontage(b) + out], .9, height));
    }
  };
  band(15.8, 1.1, .35, 'ceramic'); band(21.2, .45, .4, 'titanium'); band(15.1, .14, .7, 'amber');
  // Back and end walls of the main hall, up to the roof.
  const wall = (x0: number, z0: number, x1: number, z1: number, material: 'ceramic' | 'glass', roof: Roof, y0: number, thick: number) => batch.add(material, surface(12, 1, (u, v, out) => {
    const x = lerp(x0, x1, u), z = lerp(z0, z1, u);
    out.set(x, v ? roofHeight(roof, x, z) - thick + .1 : y0, z);
  }, true));
  wall(-107, PLAN.terminal.northWall, -210, PLAN.terminal.northWall, 'ceramic', MAIN, FLOOR, deepMain);
  wall(-210, -186, -210, frontage(-210), 'ceramic', MAIN, FLOOR, deepMain);
  wall(-107, frontage(-107), -107, -186, 'glass', MAIN, FLOOR, deepMain);

  // Entrance: a cedar-lined vestibule behind the authored doors, which stay free.
  batch.box('glass', [16.4, 5.2, .3], [DOOR_X, FLOOR + 2.6, -120]);
  batch.box('wood', [16.8, .3, 8], [DOOR_X, 15.35, -116.2]);
  for (const x of [DOOR_FROM - 1.4, DOOR_TO + 1.4]) batch.box('wood', [.7, 5.3, 8.4], [x, FLOOR + 2.65, -115.9]);
  for (let i = 0; i < 5; i++) batch.box('amber', [.16, .08, 6.4], [DOOR_X - 6 + i * 3, 15.15, -116.2]);

  // Front columns: a trunk that opens into two arms under the eaves.
  for (const x of [-206, -191, -176, -130, -115]) {
    const z = frontage(x) + 9.5, y = 17.4;
    batch.add('ceramic', strut([x, FLOOR - 3, z], [x, y, z], .85, .62, low ? 6 : 10));
    for (const [dx, dz] of [[-5.4, 1.4], [5.4, 1.4], [0, -5]]) batch.add('ceramic', strut([x, y - .4, z], [x + dx, underside(x + dx, z + dz) + .2, z + dz], .5, .32, low ? 5 : 8));
    batch.box('titanium', [2, .5, 2], [x, FLOOR + .25, z]);
  }

  // Arrivals wing (west): a lower hall under its own roof, with a sheltered kerb.
  const west = (x: number) => -121 - 3.5 * ((x + 224) / 18) ** 2;
  batch.add('glass', surface(low ? 4 : 10, 1, (u, v, out) => { const x = lerp(-239, -209, u), z = west(x); out.set(x, v ? roofHeight(ARRIVALS, x, z) - .75 : FLOOR, z); }, true));
  for (let i = 0; i <= 9; i++) { const x = lerp(-239, -209.6, i / 9), z = west(x) + .3; batch.box('ceramic', [.24, roofHeight(ARRIVALS, x, z) - .8 - FLOOR, .7], [x, (roofHeight(ARRIVALS, x, z) - .8 + FLOOR) / 2, z]); }
  wall(-209, -174, -239, -174, 'ceramic', ARRIVALS, FLOOR, .8);
  wall(-239, -174, -239, west(-239), 'ceramic', ARRIVALS, FLOOR, .8);
  for (const x of [-237, -225, -213]) batch.add('ceramic', strut([x, FLOOR - 1, -112], [x, roofHeight(ARRIVALS, x, -112) - .7, -112], .42, .34, low ? 5 : 8));

  // Departures pier (east): a glazed lounge on piers, level with the bridge it opens onto.
  const [gateX, gateY, gateZ] = PLAN.bridgeGate, floor = gateY;
  const pier: readonly (readonly [number, number])[] = [[-108, -110], [-74, -106], [-71, -110], [-71, -138], [-74, -142], [-108, -142]];
  const outline = new THREE.Shape(pier.map(([x, z]) => new THREE.Vector2(x, -z)));
  const slab = (y: number, height: number, grow: number) => {
    const g = new THREE.ExtrudeGeometry(outline, { depth: height, bevelEnabled: false });
    return g.applyMatrix4(new THREE.Matrix4().makeTranslation(-90, 0, -124).multiply(new THREE.Matrix4().makeScale(grow, 1, grow)).multiply(new THREE.Matrix4().makeTranslation(90, 0, 124)).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)).setPosition(-90 + 90 * grow, y, -124 + 124 * grow));
  };
  batch.add('ceramic', slab(floor - 1.3, 1.3, 1.05));
  batch.add('wood', slab(floor - 1.42, .12, 1.03));
  for (let i = 0; i < pier.length - 1; i++) {
    const [ax, az] = pier[i], [bx, bz] = pier[i + 1];
    const doorway = i === 0;
    // The front pane is parted for the bridge's portal.
    const panes: readonly (readonly [number, number])[] = doorway ? [[0, (gateX - 4 - ax) / (bx - ax)], [(gateX + 4 - ax) / (bx - ax), 1]] : [[0, 1]];
    for (const [from, to] of panes) wall(lerp(ax, bx, from), lerp(az, bz, from), lerp(ax, bx, to), lerp(az, bz, to), 'glass', DEPARTURES, floor, .8);
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / (low ? 7 : 3.4)));
    for (let k = 0; k < n; k++) {
      const x = lerp(ax, bx, k / n), z = lerp(az, bz, k / n);
      if (doorway && Math.abs(x - gateX) < 4) continue;
      const y = roofHeight(DEPARTURES, x, z) - .7;
      batch.box('ceramic', [.26, y - floor, .26], [x, (y + floor) / 2, z]);
    }
  }
  const portalZ = lerp(-110, -106, (gateX + 108) / 34);
  for (const x of [gateX - 3.9, gateX + 3.9]) batch.box('navy', [.7, 7, (gateZ - portalZ) + 3], [x, floor + 3.5, (gateZ + portalZ) / 2 - .5]);
  batch.box('navy', [8.5, .8, (gateZ - portalZ) + 3], [gateX, floor + 7.2, (gateZ + portalZ) / 2 - .5]);
  batch.box('ceramic', [8.4, .7, 5], [gateX, floor - .35, gateZ - 2.5]);
  batch.box('cyan', [6.8, .12, .12], [gateX, floor + 6.7, gateZ + .1]);
  // Piers and the lift hall beneath it.
  batch.add('glass', surface(14, 1, (u, v, out) => { const a = -u * Math.PI * 2; out.set(-90 + Math.cos(a) * 9, lerp(FLOOR, floor - 1, v), -127 + Math.sin(a) * 8); }, false));
  for (const [x, z] of [[-102, -113], [-90, -112], [-76, -110], [-75, -137], [-90, -139], [-102, -138]]) batch.add('ceramic', strut([x, 4.5, z], [x, floor - 1, z], .8, .6, low ? 6 : 10));

  const root = new THREE.Group();
  root.name = 'T26 | terminal';

  // SPACE LINE on the roof (read from the air) and over the doors (read from the kerb); wing names on their fronts.
  batch.box('navy', [40.5, 6.2, .5], [DOOR_X, 19.4, -110.9]);
  const lettering = createLettering();
  const signs: THREE.BufferGeometry[] = [];
  const sign = (row: readonly [number, number, number, number], n: number, m: number, at: (u: number, v: number, out: THREE.Vector3) => void) => {
    const geometry = surface(n, m, (u, v, out) => at(u, v, out)), uv = new Float32Array((n + 1) * (m + 1) * 2);
    for (let j = 0, k = 0; j <= m; j++) for (let i = 0; i <= n; i++) { uv[k++] = lerp(row[0], row[1], i / n); uv[k++] = lerp(row[2], row[3], j / m); }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    signs.push(geometry);
  };
  const top = roofAt(MAIN);
  sign(ROWS.roof, 24, 6, (u, v, out) => { top(lerp(.12, .88, u), lerp(.665, .855, v), out); out.y += .5; });
  const upright = (x0: number, x1: number, y0: number, y1: number, z: (x: number) => number) => (u: number, v: number, out: THREE.Vector3) => { const x = lerp(x0, x1, u); out.set(x, lerp(y1, y0, v), z(x)); };
  sign(ROWS.front, 6, 1, upright(-172, -134, 17.1, 21.7, () => -110.55));
  sign(ROWS.arrivals, 1, 1, upright(-233, -215, 14.6, 17, () => -119.6));
  sign(ROWS.departures, 1, 1, upright(-104, -89.5, floor + 5.4, floor + 7.3, (x) => lerp(-110, -106, (x + 108) / 34) + .5));
  const words = new THREE.Mesh(mergeGeometries(signs), lettering.material);
  for (const geometry of signs) geometry.dispose();
  words.name = 'Terminal lettering'; words.receiveShadow = true;
  root.add(batch.build(kit, 'Passenger terminal'), words);

  return {
    root,
    colliders: COLLIDERS,
    update(frame) { lettering.material.emissiveIntensity = frame.night * .75; },
    dispose() { disposeGeometry(root); lettering.texture?.dispose(); lettering.material.dispose(); },
  };
}

const COLLIDERS: readonly SiteBox[] = [
  { min: [-240, 6, -186], max: [-107, 16.2, -122] },
  { min: [-242, 16.2, -190], max: [-203, 26, -108] },
  { min: [-214, 16.2, -196], max: [-108, 47, -114] },
  { min: [-112, 22, -146], max: [-68, 39, -98] },
  { min: [-100, 6, -136], max: [-80, 22, -118] },
];

/** Left, right, top and bottom of each word on the lettering sheet (uv, v up). */
const ROWS = { roof: [0, 1, 1, .64], front: [0, 1, .64, .28], arrivals: [0, .5, .27, .01], departures: [.5, 1, .27, .01] } as const satisfies Record<string, readonly [number, number, number, number]>;

/** All of the terminal's words on one 1024 × 256 sheet: navy for the white roof, white for the glass. */
function createLettering() {
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  const material = new THREE.MeshStandardMaterial({ name: 'T26 | Lettering', roughness: .6, transparent: true, alphaTest: .35, depthWrite: false, emissive: 0xffffff, emissiveIntensity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  if (!canvas) return { material, texture: null };
  canvas.width = 1024; canvas.height = 256;
  const pen = canvas.getContext('2d')!;
  pen.textAlign = 'center'; pen.textBaseline = 'middle';
  const word = (text: string, x: number, y: number, width: number, size: number, fill: string, style: string) => {
    pen.font = `${style} ${size}px "Segoe UI","Hiragino Sans","Noto Sans JP",Roboto,Arial,sans-serif`;
    pen.fillStyle = fill;
    pen.save(); pen.translate(x, y); pen.scale(width / pen.measureText(text).width, 1); pen.fillText(text, 0, 0); pen.restore();
  };
  word('SPACE LINE', 512, 48, 960, 104, '#12273d', 'italic 900');
  word('SPACE LINE', 512, 140, 960, 104, '#f4fbfb', 'italic 900');
  word('到着 ARRIVALS', 256, 222, 460, 50, '#f4fbfb', '700');
  word('出発 DEPARTURES', 768, 222, 480, 50, '#f4fbfb', '700');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8; texture.name = 'T26 | Lettering';
  material.map = texture; material.emissiveMap = texture;
  return { material, texture };
}
