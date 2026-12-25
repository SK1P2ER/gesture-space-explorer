import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { skyOver } from '../src/app/baseSky';
import { nightness } from '../src/sim/localSky';
import { landingBases } from './helpers/landingBase';

const T = Date.parse('2026-12-24T06:00:00Z');
let fixture: ReturnType<typeof landingBases> | null = null;
afterEach(() => {
  fixture?.dispose();
  fixture = null;
});

describe('skyOver: the base frame follows the drawn globe', () => {
  // Fast time caps the globe's shown spin (governSpin), so the drawn base can face the Sun
  // while the real rotation puts it in night. Lighting must follow what is drawn.
  it('derives the local Sun elevation and night from the drawn base frame', () => {
    fixture = landingBases();
    const { jezero } = fixture;
    for (const spin of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
      jezero.body.mesh.rotation.y = spin;
      const { local } = skyOver(jezero, T);
      const drawn = THREE.MathUtils.radToDeg(Math.asin(local.sun.y));
      expect(local.sunElevation).toBeCloseTo(drawn, 6);
      expect(local.night).toBeCloseTo(nightness(drawn), 6);
    }
  });

  it('keeps the panel figures on the real rotation, whatever the drawn spin', () => {
    fixture = landingBases();
    const { jezero } = fixture;
    jezero.body.mesh.rotation.y = 0;
    const a = skyOver(jezero, T);
    jezero.body.mesh.rotation.y = Math.PI;
    const b = skyOver(jezero, T);
    expect(b.day).toEqual(a.day);
    expect(b.up).toEqual(a.up);
  });
});
