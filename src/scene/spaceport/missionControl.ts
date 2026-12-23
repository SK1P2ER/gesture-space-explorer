import * as THREE from 'three';
import { groundAt, type SiteBox } from '../spaceportCollision';
import { beam, drum, hoop, strut, surface } from './envShapes';
import { Batch, disposeGeometry } from './kit';
import { PLAN } from './layout';
import type { DesignContext, DesignPart } from './types';

/** Mission Control on the coast, and the public deck above the shore. */
export function createMissionControl({ kit, site, low }: DesignContext): DesignPart {
  const batch = new Batch(), colliders: SiteBox[] = [], sides = low ? 24 : 56;
  const [mx, , mz] = PLAN.missionControl, [dx, , dz] = PLAN.observationDeck;
  const mission = Math.max(6, groundAt(site, mx, mz)), deck = Math.max(6, groundAt(site, dx, dz));
  building(batch, mx, mission, mz, sides, low);
  colliders.push({ min: [mx - 30, mission - 1, mz - 20], max: [mx + 30, mission + 18, mz + 20] }, { min: [mx - 23, mission + 18, mz - 11], max: [mx - 9, mission + 31, mz + 3] });
  viewingDeck(batch, dx, deck, dz, sides, low);
  colliders.push({ min: [dx - 16, deck + 10, dz - 9], max: [dx + 16, deck + 17.5, dz + 9] }, { min: [dx - 3, deck, dz - 3], max: [dx + 3, deck + 10, dz + 3] });

  const root = new THREE.Group();
  root.name = 'T26 | missionControl';
  root.add(batch.build(kit, 'Mission control'));

  // Status lights: a slow breath, never a blink.
  const lamp = new THREE.MeshStandardMaterial({ name: 'T26 | Status light', color: 0xbff4f4, emissive: 0x54dfe6, roughness: .5 });
  const lights = new Batch();
  for (const [x, y, z, s] of [[mx + 12, 41.5, mz - 3, .7], [mx + 12, 30, mz - 3, .5], [mx - 16, 34.4, mz - 4, .6], [dx, 17.4, dz, .4]]) lights.box('cyan', [s, s, s], [x, y - 6 + (x === dx ? deck : mission), z]);
  lights.add('cyan', hoop([mx, mission + 15.05, mz], 23.2, 14.2, .1, sides, 3));
  const lit = lights.build(kit, 'Mission control status');
  for (const mesh of lit.children) if (mesh instanceof THREE.Mesh) mesh.material = lamp;
  root.add(lit);

  // One dish follows the sky slowly.
  const dish = new Batch();
  dish.add('ceramic', surface(low ? 12 : 22, 4, (u, v, out) => { const a = u * Math.PI * 2, r = .15 + v * 4.6; out.set(Math.cos(a) * r, r * r * .085, Math.sin(a) * r); }));
  dish.add('titanium', surface(low ? 12 : 22, 4, (u, v, out) => { const a = u * Math.PI * 2, r = .15 + v * 4.6; out.set(Math.cos(a) * r, r * r * .085 - .12, Math.sin(a) * r); }, true));
  for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; dish.add('titanium', strut([Math.cos(a) * 3.6, 1.1, Math.sin(a) * 3.6], [0, 3.6, 0], .1, .08, 4)); }
  dish.box('navy', [.7, .8, .7], [0, 3.6, 0]);
  const head = new THREE.Group();
  head.name = 'Tracking dish';
  head.add(dish.build(kit, 'Tracking dish'));
  head.position.set(mx + 1, mission + 20.6, mz + 3);
  head.rotation.order = 'YXZ';
  head.rotation.set(.7, .4, 0);
  root.add(head);

  return {
    root, colliders,
    update(frame) {
      lamp.emissiveIntensity = (.5 + frame.night * 1.3) * (frame.reduced ? 1 : .82 + .18 * Math.sin(frame.time * 1.4));
      head.rotation.y = frame.reduced ? .4 : .4 + Math.sin(frame.time * .045) * .6;
    },
    dispose() { disposeGeometry(root); lamp.dispose(); },
  };
}

/** Three stepped decks of glass under broad white slabs, the largest window toward the sea. */
function building(batch: Batch, x: number, y: number, z: number, sides: number, low: boolean) {
  batch.add('concrete', drum([x, y - 2.5, z], 35, 25, 3, sides, .985));
  const floors: readonly (readonly [number, number, number, number])[] = [[27, 17.5, .5, 4.6], [24.5, 15.5, 6, 4], [21, 12.6, 11, 4.2]];
  floors.forEach(([rx, rz, dy, h], i) => {
    batch.add('glass', drum([x, y + dy, z], rx, rz, h, sides, 1.035, true));
    // The slab above: a rounded nose, cantilevered as a sun shade.
    const over = 1.13, sy = y + dy + h;
    batch.add('ceramic', drum([x, sy, z], rx * over - .5, rz * over - .5, .45, sides, 1.02));
    batch.add('ceramic', drum([x, sy + .45, z], rx * over, rz * over, .7, sides, .985));
    batch.add('amber', hoop([x, sy - .02, z], rx * 1.045, rz * 1.045, .07, sides, 3));
    const fins = low ? 14 : 34;
    for (let k = 0; k < fins; k++) {
      const a = (k + .5) / fins * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      batch.add('ceramic', beam([x + c * rx * 1.012, y + dy, z + s * rz * 1.012], [x + c * rx * 1.05, sy + .1, z + s * rz * 1.05], .22, .5));
    }
    if (i < 2) batch.add('titanium', hoop([x, sy + 2.1, z], rx * over - .7, rz * over - .7, .07, sides, 3));
  });
  batch.box('ceramic', [9, 5.4, 6], [x, y + 2.7, z - 18.5]);
  batch.box('glass', [6, 3.6, .3], [x, y + 2.3, z - 21.6]);
  // Roof: radome on a drum, dish pedestal, antenna mast.
  const roof = y + 16.3;
  batch.add('navy', drum([x, roof, z], 15, 8.6, .8, sides, .97));
  batch.add('titanium', drum([x - 16, roof - .4, z - 4], 3.6, 3.6, 4, low ? 10 : 20));
  batch.add('ceramic', new THREE.IcosahedronGeometry(5.6, low ? 1 : 2), new THREE.Matrix4().makeTranslation(x - 16, roof + 7.8, z - 4));
  batch.add('titanium', drum([x + 1, roof + .6, z + 3], 1.3, 1.3, 3.8, low ? 8 : 14, .7));
  batch.add('ceramic', strut([x + 12, roof - .3, z - 3], [x + 12, roof + 12, z - 3], .6, .4, low ? 6 : 10));
  batch.add('titanium', strut([x + 12, roof + 12, z - 3], [x + 12, roof + 19, z - 3], .22, .06, 5));
  for (const h of [6, 9.5]) batch.add('navy', drum([x + 12, roof + h, z - 3], 1.5, 1.5, .5, low ? 8 : 14));
}

/** An oval deck on raking columns; a ramp winds up around its core. */
function viewingDeck(batch: Batch, x: number, y: number, z: number, sides: number, low: boolean) {
  const rx = 15, rz = 8.4, floor = y + 11;
  batch.add('concrete', drum([x, y - 2, z], 12, 9, 2.4, sides, .97));
  batch.add('ceramic', drum([x, y, z], 2.4, 2.4, 11, low ? 12 : 22));
  for (let i = 0; i < 6; i++) { const a = (i + .5) / 6 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); batch.add('ceramic', strut([x + c * 5.6, y - .4, z + s * 4], [x + c * 11, floor - .6, z + s * 6], .5, .34, low ? 5 : 8)); }
  batch.add('ceramic', drum([x, floor - 1, z], rx * .93, rz * .93, .55, sides, 1.07));
  batch.add('ceramic', drum([x, floor - .45, z], rx, rz, .4, sides));
  batch.add('wood', drum([x, floor - .05, z], rx - .5, rz - .5, .08, sides));
  batch.add('cyan', hoop([x, floor - .7, z], rx - .1, rz - .1, .09, sides, 3));
  // Railing: posts, handrail, glass.
  const posts = low ? 16 : 36;
  for (let i = 0; i < posts; i++) { const a = i / posts * Math.PI * 2; batch.box('titanium', [.12, 1.2, .12], [x + Math.cos(a) * (rx - .25), floor + .6, z + Math.sin(a) * (rz - .25)]); }
  batch.add('titanium', hoop([x, floor + 1.22, z], rx - .25, rz - .25, .08, sides, 4));
  batch.add('titanium', hoop([x, floor + .65, z], rx - .25, rz - .25, .035, sides, 3));
  // Shade canopy: a shallow upturned dish on the core.
  batch.add('ceramic', strut([x, floor, z], [x, floor + 4.4, z], .7, .5, low ? 8 : 14));
  batch.add('ceramic', drum([x, floor + 4.2, z], 2.6, 1.6, .9, sides, 3.4));
  batch.add('titanium', drum([x, floor + 5.1, z], 8.84, 5.44, .16, sides));
  for (const s of [-1, 1]) { batch.box('wood', [4.4, .16, .7], [x + s * 6.4, floor + .5, z + 3.4]); batch.box('titanium', [3.6, .42, .4], [x + s * 6.4, floor + .22, z + 3.4]); }
  // Spiral ramp.
  const turns = 1.35, steps = low ? 16 : 40, inner = 3.1, outer = 5;
  const spiral = (r: number, lift: number) => (u: number) => { const a = .6 + u * turns * Math.PI * 2; return [x + Math.cos(a) * r, y + .2 + u * 10.4 + lift, z + Math.sin(a) * r] as const; };
  const at = (r: number, lift: number) => spiral(r, lift);
  batch.add('concrete', surface(steps, 1, (u, v, out) => { out.set(...at(v ? inner : outer, 0)(u)); }));
  batch.add('concrete', surface(steps, 1, (u, v, out) => { out.set(...at(v ? inner : outer, -.3)(u)); }, true));
  for (const lift of [0, 1]) batch.add(lift ? 'titanium' : 'ceramic', surface(steps, 1, (u, v, out) => { out.set(...at(outer, lift ? (v ? 1.16 : 1.04) : (v ? .1 : -.4))(u)); }));
  batch.add('ceramic', surface(steps, 1, (u, v, out) => { out.set(...at(outer, v ? .1 : -.4)(u)); }, true));
}
