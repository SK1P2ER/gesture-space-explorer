import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { type MapMission, miniMap, planetIndex } from '../src/app/miniMap';
import { BODIES } from '../src/data/bodies';

const index = (id: string) => BODIES.findIndex((b) => b.id === id);
/** Body i stands at (10 i, i, -10 i): the map keeps x and z. */
const system = { worldPosition: vi.fn((i: number, out: THREE.Vector3) => out.set(10 * i, i, -10 * i)) };
const at = (id: string) => ({ x: 10 * index(id), z: -10 * index(id) });
const node = (body: string) => ({ base: { body } });
const mission = (over: Partial<MapMission> = {}): MapMission => ({
  base: null,
  trip: null,
  rocket: { position: new THREE.Vector3(7, 8, 9) },
  ...over,
});
const mapped = BODIES.filter((b) => b.kind === 'planet' || b.kind === 'dwarf');
const entry = (view: ReturnType<typeof miniMap>, id: string) => view.bodies[mapped.findIndex((b) => b.id === id)];

describe('miniMap', () => {
  it('shows the planets and dwarf planets where they are now, out to the farthest orbit', () => {
    const view = miniMap(mission(), false, system);
    expect(view.bodies).toHaveLength(mapped.length);
    expect(entry(view, 'mars')).toMatchObject(at('mars'));
    expect(view.maxRadius).toBe(Math.max(...mapped.map((b) => b.orbitRadius)));
  });

  it('marks the worlds with bases (a moon base marks its planet)', () => {
    const view = miniMap(mission(), false, system);
    for (const id of ['earth', 'mars', 'jupiter', 'saturn']) expect(entry(view, id).base).toBe(true);
    for (const id of ['mercury', 'venus']) expect(entry(view, id).base).toBe(false);
    expect(planetIndex('moon')).toBe(index('earth'));
    expect(planetIndex('mars')).toBe(index('mars'));
  });

  it('marks the base you are at, but not during a trip', () => {
    const atMoon = miniMap(mission({ base: node('moon') }), false, system);
    expect(atMoon.bodies.filter((b) => b.here)).toEqual([entry(atMoon, 'earth')]);
    const trip = { from: node('earth'), to: node('mars') };
    const flying = miniMap(mission({ base: node('moon'), trip }), true, system);
    expect(flying.bodies.some((b) => b.here)).toBe(false);
    expect(miniMap(mission(), false, system).bodies.some((b) => b.here)).toBe(false);
  });

  it('shows the rocket only in the travel mode, and reads it only then', () => {
    expect(miniMap(mission(), true, system).rocket).toEqual({ x: 7, z: 9 });
    const rocket = vi.fn(() => ({ position: new THREE.Vector3() }));
    const watched = {
      ...mission(),
      get rocket() {
        return rocket();
      },
    };
    expect(miniMap(watched, false, system).rocket).toBeNull();
    expect(rocket).not.toHaveBeenCalled();
  });

  it("draws the trip's route between the two planets", () => {
    const trip = { from: node('moon'), to: node('europa') };
    expect(miniMap(mission({ trip }), true, system).route).toEqual([at('earth'), at('jupiter')]);
    expect(miniMap(mission(), false, system).route).toBeNull();
  });

  it('writes colours as #rrggbb, lower case, padded to six digits', () => {
    const view = miniMap(mission(), false, system);
    for (const b of view.bodies) expect(b.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(entry(view, 'earth').color).toBe('#3f7fd9');
    const earth = BODIES[index('earth')];
    const color = earth.color;
    try {
      earth.color = 0x0000ff;
      expect(entry(miniMap(mission(), false, system), 'earth').color).toBe('#0000ff');
    } finally {
      earth.color = color;
    }
  });
});
