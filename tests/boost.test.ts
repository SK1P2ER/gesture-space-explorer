import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BODIES, reachFactor, sceneDistance, type Body } from '../src/data/bodies';
import { BOOST, boostLevel, boostLimits, boostScale, moonOpacity } from '../src/data/boost';
import { heliocentric, length, longitude, moonAngle, moonDirection, sunCentered } from '../src/data/ephemeris';
import { SCALE } from '../src/data/scale';
import { keyToIntent } from '../src/input/keyboard';
import { config } from '../src/config';
import type { BodyNode } from '../src/planets/planet';
import { fadeBody } from '../src/scene/solarSystem';

type V = [number, number, number];
interface SceneEntry {
  id: string;
  parent: string | undefined;
  p: V;
  r: number;
}
const limits = boostLimits(BODIES);
const reach = (b: Body) => b.radius * reachFactor(b);
const sub = (a: V, b: V) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const toScene = ([x, y, z]: V): V => [x, z, -y];

const SUN_GLOW: SceneEntry = { id: 'sun-glow', parent: undefined, p: [0, 0, 0], r: SCALE.sunRadius * 1.6 };
const NON_MOONS = BODIES.filter((b) => b.kind === 'planet' || b.kind === 'dwarf').map((b) => ({
  body: b,
  reach: reach(b),
  limit: limits.get(b.id)!,
}));
const NON_MOON_INDEX = new Map(NON_MOONS.map((entry, idx) => [entry.body.id, idx]));
const MOONS = BODIES.filter((b) => b.kind === 'moon').map((m) => {
  const parentIndex = NON_MOON_INDEX.get(m.parent!)!;
  return { body: m, parentIndex, parent: NON_MOONS[parentIndex] };
});

/** Precompute the time-only ephemeris once per timestamp, then sweep boost levels cheaply. */
function positionsAt(ms: number) {
  const nonMoonPos: V[] = NON_MOONS.map(({ body: b }) => {
    if (b.kind === 'planet') {
      const lon = longitude(heliocentric(b.orbit!, ms));
      return [b.orbitRadius * Math.cos(lon), 0, -b.orbitRadius * Math.sin(lon)];
    }
    const h = sunCentered(b, ms);
    const len = length(h);
    const d = sceneDistance(len) / len;
    const [sx, sy, sz] = toScene(h);
    return [sx * d, sy * d, sz * d];
  });
  const moonDirs: V[] = MOONS.map(({ body: m, parent }) =>
    toScene(moonDirection(m.moon!, parent.body, moonAngle(m.moon!, ms), ms)),
  );
  return { nonMoonPos, moonDirs };
}

/** Every boosted body as drawn at this time and boost level: center and how far it reaches. */
function scene(positions: ReturnType<typeof positionsAt>, level: number): SceneEntry[] {
  const out: SceneEntry[] = [SUN_GLOW];
  for (let i = 0; i < NON_MOONS.length; i++) {
    const item = NON_MOONS[i];
    out.push({
      id: item.body.id,
      parent: item.body.parent,
      p: positions.nonMoonPos[i],
      r: item.reach * boostScale(item.limit, level),
    });
  }
  if (moonOpacity(level) > 0.01) {
    for (let i = 0; i < MOONS.length; i++) {
      const { body: m, parentIndex, parent } = MOONS[i];
      const grown = (boostScale(parent.limit, level) - 1) * parent.reach;
      const dist = m.orbitRadius + grown;
      const c = positions.nonMoonPos[parentIndex];
      const dir = positions.moonDirs[i];
      out.push({
        id: m.id,
        parent: m.parent,
        p: [c[0] + dir[0] * dist, c[1] + dir[1] * dist, c[2] + dir[2] * dist],
        r: m.radius,
      });
    }
  }
  return out;
}

describe('overview boost', () => {
  it('never lets two bodies (rings, moons, the Sun’s glow included) touch, 1800–2200, at any zoom', () => {
    let closest = { gap: Infinity, what: '' };
    for (let t = Date.UTC(1800, 0, 1); t < Date.UTC(2200, 0, 1); t += 30.44 * 86_400_000) {
      const positions = positionsAt(t);
      for (let level = 0; level <= 1.0001; level += 0.1) {
        const bodies = scene(positions, level);
        for (let i = 0; i < bodies.length; i++) {
          const a = bodies[i];
          for (let j = i + 1; j < bodies.length; j++) {
            const b = bodies[j];
            if (a.parent === b.id || b.parent === a.id) continue; // a moon and its own planet: checked below
            const gap = sub(a.p, b.p) - a.r - b.r;
            if (gap < closest.gap) {
              closest = { gap, what: `${a.id}–${b.id} ${new Date(t).toISOString().slice(0, 7)} level ${level.toFixed(1)}` };
            }
          }
        }
      }
    }
    expect(closest.gap, closest.what).toBeGreaterThan(0);
  });

  it('keeps moons clear of their grown planet (they move out by as much as it grows)', () => {
    for (const m of BODIES.filter((b) => b.kind === 'moon')) {
      const parent = BODIES.find((b) => b.id === m.parent)!;
      for (let level = 0; level <= 0.5; level += 0.05) {
        const s = boostScale(limits.get(parent.id)!, level);
        expect(m.orbitRadius + (s - 1) * reach(parent) - m.radius - reach(parent) * s, m.id).toBeGreaterThan(0);
      }
    }
  });

  it('changes smoothly with distance: true size up close, full boost in the overview, no jumps', () => {
    expect(boostLevel(10)).toBe(0);
    expect(boostLevel(BOOST.near)).toBe(0);
    expect(boostLevel(BOOST.far)).toBe(1);
    expect(boostLevel(260)).toBe(1);
    let worst = 0;
    for (let d = 0; d < 300; d += 0.1) worst = Math.max(worst, Math.abs(boostLevel(d + 0.1) - boostLevel(d)));
    expect(worst).toBeLessThan(0.0015); // ≤ 0.15% of the full boost per 0.1 unit of zoom
    expect(moonOpacity(0)).toBe(1);
    expect(moonOpacity(0.5)).toBe(0);
    expect(moonOpacity(0.25)).toBeGreaterThan(0.3);
  });

  it('grows the small inner planets most; Saturn’s rings and the crowded outer planets less', () => {
    expect(limits.get('earth')).toBeGreaterThan(1.7);
    expect(limits.get('jupiter')).toBeGreaterThan(1.6);
    expect(limits.get('neptune')).toBeGreaterThan(1.15);
    expect(limits.get('sun')).toBe(1);
    expect(limits.get('io')).toBe(1);
  });

  it('T toggles true scale', () => {
    expect(keyToIntent('t', config.keyboard)).toEqual({ type: 'toggleTrueScale' });
    expect(keyToIntent('T', config.keyboard)).toEqual({ type: 'toggleTrueScale' });
  });

  it('fadeBody restores opaque moon materials even when first called with opacity < 1', () => {
    const anchor = new THREE.Group();
    const tilt = new THREE.Group();
    const opaqueMat = new THREE.MeshStandardMaterial({ transparent: false });
    const transparentMat = new THREE.MeshStandardMaterial({ transparent: true });
    tilt.add(new THREE.Mesh(new THREE.BufferGeometry(), opaqueMat));
    tilt.add(new THREE.Mesh(new THREE.BufferGeometry(), transparentMat));
    anchor.add(tilt);
    const node = { anchor, tilt } as unknown as BodyNode;

    // First frame starts in the overview with moons partially faded (opacity < 1).
    fadeBody(node, 0.5);
    expect(opaqueMat.transparent).toBe(true);
    expect(transparentMat.transparent).toBe(true);

    // Arriving at the moon returns opacity to 1: the moon surface must become opaque again,
    // while materials that started transparent stay transparent.
    fadeBody(node, 1);
    expect(opaqueMat.transparent).toBe(false);
    expect(opaqueMat.opacity).toBe(1);
    expect(transparentMat.transparent).toBe(true);
  });
});
