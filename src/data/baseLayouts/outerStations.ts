import type { BaseLayout } from '../baseLayout';

const drill = { id: 'ice-drill', kind: 'iceDrill', x: -0.85, z: 0.07 } as const;
const terminal = { id: 'shore-terminal', kind: 'shoreTerminal', x: -0.82, z: 0.22 } as const;

export const CONAMARA: BaseLayout = {
  modules: [
    drill,
    { id: 'habA', kind: 'habitat', x: -0.85, z: -0.48 },
    { id: 'habB', kind: 'habitat', x: -1.23, z: -0.48 },
    { id: 'garage', kind: 'garage', x: 0.74, z: 0.50 },
    { id: 'antenna', kind: 'antenna', x: 0.68, z: -0.64 },
  ],
  tunnels: [{ from: 'habB', to: 'habA' }, { from: 'habA', to: drill.id }],
  roverLoops: [[[0.52, 0.05], [1.00, 0.05], [1.12, 0.75], [0.52, 0.82]]],
  walks: [],
  guideRoutes: [[[-0.49, 0.17], [-0.52, 0.36], [-0.85, 0.36], [-0.85, 0.27]]],
  terrainRadius: 2.1,
  frame: 1.28,
};

export const KRAKEN: BaseLayout = {
  modules: [
    terminal,
    { id: 'habA', kind: 'habitat', x: -0.82, z: -0.37 },
    { id: 'habB', kind: 'habitat', x: -1.22, z: -0.34 },
    { id: 'garage', kind: 'garage', x: 0.68, z: 0.55 },
    { id: 'antenna', kind: 'antenna', x: 0.69, z: -0.47 },
  ],
  tunnels: [{ from: 'habB', to: 'habA' }, { from: 'habA', to: terminal.id }],
  roverLoops: [[[0.49, 0.16], [0.95, 0.16], [1.07, 0.78], [0.49, 0.82]]],
  walks: [],
  guideRoutes: [[[-0.50, 0.18], [-0.51, 0.46], [-0.82, 0.46], [-0.82, 0.42]]],
  terrainRadius: 2.05,
  frame: 1.24,
};

/** Keep the visitor on the landing side of the work area, looking toward its main structure. */
export const OUTER_STATION_POSES = {
  conamara: { centre: [drill.x, 0.20, drill.z], yaw: 1.05, pitch: -0.07, distance: 1.42, height: 0.32 },
  kraken: { centre: [terminal.x, 0.12, terminal.z], yaw: 1.20, pitch: -0.12, distance: 1.36, height: 0.29 },
} as const;

export const isOuterStation = (id: string | undefined): id is keyof typeof OUTER_STATION_POSES =>
  id === 'conamara' || id === 'kraken';
