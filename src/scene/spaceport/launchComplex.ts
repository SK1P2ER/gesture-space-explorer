import * as THREE from 'three';
import { groundAt, type SiteBox } from '../spaceportCollision';
import { beam, drum, hoop, strut } from './envShapes';
import { Batch, disposeGeometry } from './kit';
import { PLAN } from './layout';
import type { DesignContext, DesignPart } from './types';

/** Tank farm inside the authored service-road loop, east of the pad. */
const FARM = { x: 132, z: -44 } as const;

/** What stands around the authored pad: the lift tower the sky bridge lands on, the flame outlet, water, fuel and masts. */
export function createLaunchComplex({ kit, site, low }: DesignContext): DesignPart {
  const batch = new Batch(), colliders: SiteBox[] = [];
  accessTower(batch, low);
  const [tx, , tz] = PLAN.accessTower;
  colliders.push({ min: [tx - 4.6, 6, tz - 4.6], max: [tx + 4.6, 54, tz + 4.6] });

  flameOutlet(batch, low);
  // Water-deluge posts around the apron, leaning in over its edge.
  for (let i = 0; i < 8; i++) {
    const a = (i + .5) / 8 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    if (Math.abs(a - Math.PI / 2) < .3 || Math.hypot(c * 54 - tx, s * 54 - tz) < 14) continue;
    batch.add('ceramic', strut([c * 56, 6.6, s * 56], [c * 55.4, 13, s * 55.4], .55, .38, low ? 5 : 8));
    batch.add('ceramic', strut([c * 55.4, 12.8, s * 55.4], [c * 52, 15, s * 52], .38, .3, low ? 5 : 8));
    batch.add('navy', strut([c * 52.3, 14.8, s * 52.3], [c * 50.6, 14.4, s * 50.6], .3, .62, low ? 5 : 8));
  }
  // Guidance lights set in the apron: a cyan ring, amber where the walk from the terminal meets it.
  const studs = low ? 24 : 48;
  for (let i = 0; i < studs; i++) {
    const a = i / studs * Math.PI * 2;
    batch.box(Math.abs(a - Math.PI * 1.25) < .3 ? 'amber' : 'cyan', [.9, .16, .5], [Math.cos(a) * 60, 7.22, Math.sin(a) * 60], -a);
  }

  // Lightning masts, outside the ring road on the landward side (the authored pair stands toward the sea).
  for (const [x, z] of [[-92, -58], [92, -66]]) {
    const y = groundAt(site, x, z) || 6;
    batch.add('concrete', drum([x, y - 1, z], 2.6, 2.6, 2.2, low ? 8 : 14, .82));
    batch.add('ceramic', strut([x, y + 1, z], [x, 52, z], .95, .42, low ? 6 : 10));
    batch.add('titanium', strut([x, 52, z], [x, 74, z], .3, .06, 5));
    for (const h of [30, 52]) batch.add('navy', drum([x, h, z], 1, 1, .7, 8));
    batch.box('amber', [.6, .6, .6], [x, 53.2, z]);
  }

  tankFarm(batch, low, colliders);
  const root = new THREE.Group();
  root.name = 'T26 | launchComplex';
  root.add(batch.build(kit, 'Launch complex'));
  return { root, colliders, dispose() { disposeGeometry(root); } };
}

function accessTower(batch: Batch, low: boolean) {
  const [x, base, z] = PLAN.accessTower, half = 4, top = 50.5, y0 = base - 1.2;
  batch.box('concrete', [11, 1.8, 11], [x, base - .1, z]);
  // White lift shaft in a navy frame; glazed lobbies where the bridge (24 m) and the boarding arm (44 m) dock.
  batch.box('ceramic', [4.4, top - y0, 4.4], [x - .6, (top + y0) / 2, z - .6]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) batch.box('navy', [.62, top - y0, .62], [x + sx * (half - .3), (top + y0) / 2, z + sz * (half - .3)]);
  const levels = [12, 18, 24, 30.6, 37.3, 44, 50.3];
  levels.forEach((y, i) => {
    const lobby = y === 24 || y === 44;
    batch.box(lobby ? 'ceramic' : 'navy', lobby ? [half * 2 + 1, .5, half * 2 + 1] : [half * 2, .34, half * 2], [x, y - .25, z]);
    if (lobby) {
      batch.box('ceramic', [half * 2 + 1, .4, half * 2 + 1], [x, y + 4.5, z]);
      batch.box('amber', [half * 2 + .7, .12, half * 2 + .7], [x, y + 4.22, z]);
      // Glass to the two landward sides; open to the bridge and the arm.
      batch.box('glass', [.16, 4.2, half * 2 - 1], [x - half + .2, y + 2.1, z]);
      batch.box('glass', [half * 2 - 1, 4.2, .16], [x, y + 2.1, z - half + .2]);
    }
    if (low && i % 2) return;
    const next = levels[i + 1];
    if (!next || lobby) return;
    // Bracing on every face between floors.
    for (const s of [-1, 1]) {
      const h = half - .3;
      batch.add('navy', beam([x + s * h, y, z - h], [x + s * h, next - .3, z + h], .24, .24));
      batch.add('navy', beam([x - h, y, z + s * h], [x + h, next - .3, z + s * h], .24, .24));
    }
  });
  // A light roof with an upturned edge, carried by the four corner columns.
  batch.add('ceramic', new THREE.CylinderGeometry(7.2, 5, .9, 4, 1).rotateY(Math.PI / 4), new THREE.Matrix4().makeTranslation(x, top + 1.1, z));
  batch.add('titanium', strut([x, top + 1.4, z], [x, top + 8, z], .22, .06, 5));
  batch.box('amber', [.5, .5, .5], [x, top + 4.6, z]);
  for (const s of [-1, 1]) batch.box('cyan', [.12, top - base - 6, .12], [x + s * (half + .05), (top + base) / 2, z - half - .05]);
}

/** Exhaust leaves the pad under its seaward edge, between two walls and up a curved deflector. */
function flameOutlet(batch: Batch, low: boolean) {
  const from = 49.6, to = 63.5, y = 6.95;
  batch.box('navy', [17, .14, to - from], [0, y + .1, (from + to) / 2]);
  for (const s of [-1, 1]) {
    batch.box('concrete', [1.5, 2.6, to - from + 1], [s * 9.2, y + .9, (from + to) / 2]);
    batch.box('amber', [.22, .12, to - from], [s * 9.2, y + 2.26, (from + to) / 2]);
  }
  const steps = low ? 4 : 8, rise = 4.6, run = 6;
  for (let i = 0; i < steps; i++) {
    const a = i / steps, b = (i + 1) / steps;
    batch.add('titanium', beam([0, y + .1 + rise * a ** 2.2, to - run + run * a], [0, y + .1 + rise * b ** 2.2, to - run + run * b], 17, .35));
  }
  for (const x of [-6, 0, 6]) batch.add('concrete', beam([x, y + rise - .4, to + .2], [x, y - .4, to + 3.4], 1.1, .9));
  batch.box('concrete', [18.6, .5, 1], [0, y + rise + .15, to + .1]);
}

function tankFarm(batch: Batch, low: boolean, colliders: SiteBox[]) {
  const { x, z } = FARM, y = 5.9, round = low ? 12 : 24;
  // Bunded yard.
  batch.box('concrete', [74, .5, 42], [x, y + .1, z]);
  for (const s of [-1, 1]) { batch.box('ceramic', [74.6, 1.5, .5], [x, y + .8, z + s * 21]); batch.box('ceramic', [.5, 1.5, 42], [x + s * 37, y + .8, z]); }
  // Hydrogen and methane spheres on raking legs.
  for (const [dx, dz, r] of [[-22, -6, 8.4], [0, -7, 8.4], [21, -8, 7]]) {
    const cx = x + dx, cz = z + dz, cy = y + r + 3.4;
    batch.add('ceramic', new THREE.SphereGeometry(r, low ? 14 : 28, low ? 9 : 16), new THREE.Matrix4().makeTranslation(cx, cy, cz));
    batch.add('titanium', hoop([cx, cy, cz], r + .1, r + .1, .26, round));
    const legs = low ? 6 : 8;
    for (let i = 0; i < legs; i++) {
      const a = i / legs * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      batch.add('titanium', strut([cx + c * (r + .9), y, cz + s * (r + .9)], [cx + c * r * .99, cy, cz + s * r * .99], .34, .28, 5));
    }
    batch.add('titanium', strut([cx, cy + r - .2, cz], [cx, cy + r + 2.2, cz], .3, .2, 5));
    batch.box('amber', [.4, .4, .4], [cx, cy + r + 2.4, cz]);
    colliders.push({ min: [cx - r, y, cz - r], max: [cx + r, cy + r, cz + r] });
  }
  // Liquid-oxygen vessels.
  for (let i = 0; i < 4; i++) {
    const cx = x - 21 + i * 10, cz = z + 12;
    batch.add('ceramic', drum([cx, y + 1.4, cz], 3.1, 3.1, 11, round));
    batch.add('ceramic', new THREE.SphereGeometry(3.1, round, low ? 4 : 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.Matrix4().makeScale(1, .5, 1).setPosition(cx, y + 12.4, cz));
    batch.add('navy', drum([cx, y, cz], 2.7, 2.7, 1.5, low ? 8 : 14));
    batch.add('cyan', drum([cx, y + 10.6, cz], 3.16, 3.16, .2, round, 1, true));
  }
  colliders.push({ min: [x - 24.5, y, z + 8.5], max: [x + 12.5, y + 14, z + 15.5] });
  // Transfer lines on low trestles, from the yard to the edge of the ring road.
  const end = 89;
  for (const [dz, r] of [[2.4, .42], [3.6, .3], [4.6, .3]]) {
    batch.add(r > .4 ? 'ceramic' : 'titanium', strut([x + 26, y + 2.4, z + dz], [end, y + 2.4, z + dz], r, r, low ? 5 : 8));
    batch.add(r > .4 ? 'ceramic' : 'titanium', strut([end + .1, y + 2.5, z + dz], [end - 2, y - .4, z + dz], r, r, low ? 5 : 8));
  }
  for (let px = end + 3; px < x + 26; px += low ? 14 : 7) batch.box('navy', [.4, 2.2, 3.6], [px, y + 1, z + 3.5]);
}
