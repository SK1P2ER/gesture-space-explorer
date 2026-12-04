import type { BaseLayout } from '../baseLayout';

const deck = { id: 'observation', kind: 'observationDeck', x: -0.9, z: -0.1 } as const;

/** A small lunar station with a telescope deck overlooking the landing area. */
export const TRANQUILITY: BaseLayout = {
  modules: [
    deck,
    { id: 'habA', kind: 'habitat', x: 0.75, z: -0.55 },
    { id: 'habB', kind: 'habitat', x: 1.1, z: -0.45 },
    { id: 'solar', kind: 'solarField', x: 1.03, z: 0.48, cols: 2, rows: 2 },
    { id: 'antenna', kind: 'antenna', x: 1.31, z: -0.79 },
  ],
  tunnels: [{ from: 'habA', to: 'habB' }],
  roverLoops: [],
  walks: [],
  guideRoutes: [[[-0.48, 0.17], [-0.58, 0.25], [-0.90, 0.25], [-0.90, 0.166]]],
  terrainRadius: 2.1,
  frame: 1.35,
};

/** From the southwest, with the telescope ahead and the pad beyond it. */
export const TRANQUILITY_OBSERVATION_POSE = {
  centre: [deck.x, 0.15, deck.z],
  yaw: 2.4,
  pitch: 0.02,
  distance: 0.92,
  height: 0.14,
} as const;
