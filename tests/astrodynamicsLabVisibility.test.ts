import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AstrodynamicsLab, type AstrodynamicsLabDeps } from '../src/app/astrodynamicsLab';
import type { AstrodynamicsPanelCallbacks } from '../src/ui/astrodynamicsPanel';

const state = vi.hoisted(() => ({
  panel: vi.fn(),
  overlay: vi.fn(),
  error: vi.fn(),
  run: vi.fn().mockResolvedValue({ ok: true, report: { playback: { durationS: 0, samples: [] } } }),
  callbacks: {} as AstrodynamicsPanelCallbacks,
}));

vi.mock('../src/ui/astrodynamicsPanel', () => ({
  AstrodynamicsPanel: class {
    constructor(callbacks: AstrodynamicsPanelCallbacks) {
      state.callbacks = callbacks;
    }
    setError = state.error;
    setRunning() {}
    setBenchmarkStatus() {}
    renderPlayback() {}
    renderReport() {}
    dispose() {}
    setHidden = state.panel;
  },
}));

vi.mock('../src/scene/orbitLabOverlay', () => ({
  OrbitLabOverlay: class {
    readonly group = {};
    setVisible = state.overlay;
    setReport() {}
    setPlaybackProgress() {}
    dispose() {}
  },
}));

vi.mock('../src/sim/astrodynamics/astroAsync', () => ({
  runExperimentAsync: state.run,
  runBenchmarkAsync: vi.fn(),
}));

describe('Astrodynamics Lab visibility', () => {
  const deps = {
    system: { scene: { add() {} } } as unknown as AstrodynamicsLabDeps['system'],
    getClockTimeMs: () => 0,
    focusBody() {},
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('hides the last trajectory while switching, on failure, and until a successful retry', async () => {
    const lab = new AstrodynamicsLab(deps);
    const check = (visible: boolean) => {
      lab.update('solarView', false, false);
      expect(state.overlay).toHaveBeenLastCalledWith(visible);
      expect(state.panel).toHaveBeenLastCalledWith(false);
    };
    try {
      await Promise.resolve();
      check(true);
      state.run.mockResolvedValueOnce({ ok: false, error: 'timeout', message: 'Timed out' });
      state.callbacks.onSelectExperiment('sso-j2');
      check(false);
      await Promise.resolve();
      expect(state.error).toHaveBeenCalledWith('Timed out');
      check(false);
      state.callbacks.onRefreshEpoch();
      check(false);
      await Promise.resolve();
      check(true);
    } finally {
      lab.dispose();
    }
  });

  it.each([
    ['solarView', false, false, false, true],
    ['focus', false, false, false, true],
    ['baseView', false, false, false, false],
    ['solarView', true, false, false, false],
    ['solarView', false, true, false, false],
    ['solarView', false, false, true, false],
    ['focus', false, false, true, false],
  ])(
    'shows the panel and the overlay together in %s (clean %s, photo %s, info %s)',
    async (mode, clean, photo, info, visible) => {
      const lab = new AstrodynamicsLab(deps);
      try {
        await Promise.resolve(); // Let the initial experiment finish.
        lab.update(mode, clean, photo, info);
        expect(state.panel).toHaveBeenLastCalledWith(!visible);
        expect(state.overlay).toHaveBeenLastCalledWith(visible);
        if (info) {
          lab.update(mode, clean, photo, false);
          expect(state.panel).toHaveBeenLastCalledWith(false);
          expect(state.overlay).toHaveBeenLastCalledWith(true);
        }
      } finally {
        lab.dispose();
      }
    },
  );
});
