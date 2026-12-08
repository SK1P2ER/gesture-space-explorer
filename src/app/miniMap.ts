import * as THREE from 'three';
import { BASES } from '../data/bases';
import { BODIES } from '../data/bodies';
import type { MapView } from '../ui/missionHud';

// The mission HUD's map: the planets where they are now, the bases' worlds marked, the rocket and its route.
const MAP_BODIES = BODIES.map((b, i) => ({ b, i })).filter(({ b }) => b.kind === 'planet' || b.kind === 'dwarf');
const MAP_RADIUS = Math.max(...MAP_BODIES.map(({ b }) => b.orbitRadius));
/** A body's planet (a moon's parent), as an index into BODIES. */
export const planetIndex = (bodyId: string) => {
  const b = BODIES.find((x) => x.id === bodyId)!;
  return BODIES.findIndex((x) => x.id === (b.parent ?? b.id));
};
const BASE_PLANETS = new Set(BASES.map((x) => planetIndex(x.body)));
const mapPos = new THREE.Vector3();
const flat = (v: THREE.Vector3) => ({ x: v.x, z: v.z });

/** The parts of the mission (app/mission.ts) the map reads. */
export interface MapMission {
  base: { base: { body: string } } | null;
  trip: { from: { base: { body: string } }; to: { base: { body: string } } } | null;
  rocket: { position: THREE.Vector3 };
}

/** Where the scene puts body `index` now (scene/solarSystem.ts), written into `out`. */
export interface MapSystem {
  worldPosition(index: number, out: THREE.Vector3): THREE.Vector3;
}

/**
 * The map for this frame. `here` marks the base's planet only while no trip is under way; the rocket shows only in
 * the travel mode; the route joins the trip's two planets.
 */
export function miniMap(mission: MapMission, travel: boolean, system: MapSystem): MapView {
  const here = mission.base ? planetIndex(mission.base.base.body) : -1;
  const trip = mission.trip;
  return {
    bodies: MAP_BODIES.map(({ b, i }) => ({
      ...flat(system.worldPosition(i, mapPos)),
      color: `#${b.color.toString(16).padStart(6, '0')}`,
      base: BASE_PLANETS.has(i),
      here: i === here && !trip,
    })),
    rocket: travel ? flat(mission.rocket.position) : null,
    route: trip
      ? [
          flat(system.worldPosition(planetIndex(trip.from.base.body), mapPos)),
          flat(system.worldPosition(planetIndex(trip.to.base.body), mapPos)),
        ]
      : null,
    maxRadius: MAP_RADIUS,
  };
}
