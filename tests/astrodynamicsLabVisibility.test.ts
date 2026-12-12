import { describe, expect, it, vi } from 'vitest';
import { AstrodynamicsLab, type AstrodynamicsLabDeps } from '../src/app/astrodynamicsLab';

const state = vi.hoisted(() => ({
  panel: vi.fn(),
  overlay: vi.fn(),
}));

vi.mock('../src/ui/astrodynamicsPanel', () => ({
  AstrodynamicsPanel: class {
    setRunning() {}
    dispose() {}
    setHidden = state.panel;
  },
}));

vi.mock('../src/scene/orbitLabOverlay', () => ({
  OrbitLabOverlay: class {
    readonly group = {};
    setVisible = state.overlay;
    dispose() {}
  },
}));

vi.mock('../src/sim/astrodynamics/astroAsync', () => ({
  runExperimentAsync: () => new Promise(() => {}),
}));

describe('Astrodynamics Lab visibility', () => {
  it.each([
    ['solarView', false, false, true],
    ['focus', false, false, true],
    ['baseView', false, false, false],
    ['solarView', true, false, false],
    ['solarView', false, true, false],
  ])('shows the panel and the overlay together in %s (clean %s, photo %s)', (mode, clean, photo, visible) => {
    const deps = {
      system: { scene: { add() {} } } as unknown as AstrodynamicsLabDeps['system'],
      getClockTimeMs: () => 0,
      focusBody() {},
    };
    const lab = new AstrodynamicsLab(deps);
    try {
      lab.update(mode, clean, photo);
      expect(state.panel).toHaveBeenLastCalledWith(!visible);
      expect(state.overlay).toHaveBeenLastCalledWith(visible);
    } finally {
      lab.dispose();
    }
  });
});
