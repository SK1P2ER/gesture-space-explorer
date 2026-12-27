import { expect, it } from 'vitest';
import * as THREE from 'three';
import { createRingProfile } from '../src/saturn/profile';

it('creates a reproducible linear radial texture that filters at grazing angles', () => {
  const a = createRingProfile(), b = createRingProfile();
  expect(a.image.width).toBe(4096);
  expect(a.image.height).toBe(1);
  expect(a.image.data).toEqual(b.image.data);
  expect(a.colorSpace).toBe(THREE.NoColorSpace);
  expect(a.wrapS).toBe(THREE.ClampToEdgeWrapping);
  expect(a.minFilter).toBe(THREE.LinearMipmapLinearFilter);
  expect(a.generateMipmaps).toBe(true);
  a.dispose();
  b.dispose();
});

it('separates icy and golden regions with transparent Cassini and Encke gaps', () => {
  const map = createRingProfile();
  const bytes = map.image.data;
  if (!bytes) throw new Error('Missing ring profile');
  const channel = (u: number, c = 3) => Number(bytes[Math.floor(u * map.image.width) * 4 + c]);
  for (const u of [0, .67, .695, .72, .912, .9999]) expect(channel(u)).toBe(0);
  for (const u of [.292, .423, .635, .985]) {
    expect(channel(u)).toBeGreaterThan(230);
    expect(channel(u, 0)).toBeGreaterThan(channel(u, 2));
  }
  expect(channel(.55, 2)).toBeGreaterThan(channel(.55, 0));
  expect(channel(.12)).toBeLessThan(channel(.39));
  map.dispose();
});
