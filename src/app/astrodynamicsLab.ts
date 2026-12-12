// Controller for the opt-in ?flags=astrodynamics numerical mechanics verification lab.
// Dynamically imported from src/main.ts only when the flag is set, keeping the default startup bundle untouched.
//
// Ownership boundaries with other subsystems:
// - Physics math stays in pure float64 SI inside src/sim/astrodynamics/ (via astro.worker.ts),
//   mirroring the simulation/scene boundary documented in docs/physics-bridge.md.
// - UI chrome priority yields to clean view, photo mode, ground/base views, and the #info planet sheet
//   owned by ui/hud.ts so interactive HUD controls are never obscured.

import * as THREE from 'three';
import { OrbitLabOverlay } from '../scene/orbitLabOverlay';
import type { SolarSystem } from '../scene/solarSystem';
import { runBenchmarkAsync, runExperimentAsync } from '../sim/astrodynamics/astroAsync';
import type {
  AtmospherePreset,
  ExperimentId,
  ExperimentReport,
  PlaybackSample,
} from '../sim/astrodynamics/ephemerisAdapter';
import { AstrodynamicsPanel } from '../ui/astrodynamicsPanel';

const PLAYBACK_CYCLE_S = 12;

export interface AstrodynamicsLabDeps {
  readonly system: SolarSystem;
  readonly getClockTimeMs: () => number;
  readonly focusBody: (bodyId: string) => void;
}

function samplePlaybackAt(samples: readonly PlaybackSample[], tNorm: number): PlaybackSample | null {
  const n = samples.length;
  if (n === 0) return null;
  if (n === 1) return samples[0];
  const clamped = Math.min(1, Math.max(0, tNorm));
  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].tNorm <= clamped) lo = mid;
    else hi = mid;
  }
  const s0 = samples[lo];
  const s1 = samples[hi];
  const alpha = s1.tNorm > s0.tNorm ? (clamped - s0.tNorm) / (s1.tNorm - s0.tNorm) : 0;
  return {
    tNorm: clamped,
    elapsedS: s0.elapsedS + (s1.elapsedS - s0.elapsedS) * alpha,
    positionM: [
      s0.positionM[0] + (s1.positionM[0] - s0.positionM[0]) * alpha,
      s0.positionM[1] + (s1.positionM[1] - s0.positionM[1]) * alpha,
      s0.positionM[2] + (s1.positionM[2] - s0.positionM[2]) * alpha,
    ],
    speedKms: s0.speedKms + (s1.speedKms - s0.speedKms) * alpha,
    radialValue: s0.radialValue + (s1.radialValue - s0.radialValue) * alpha,
    radialUnit: s0.radialUnit,
    semiMajorAxisValue: s0.semiMajorAxisValue + (s1.semiMajorAxisValue - s0.semiMajorAxisValue) * alpha,
    semiMajorAxisUnit: s0.semiMajorAxisUnit,
    eccentricity: s0.eccentricity + (s1.eccentricity - s0.eccentricity) * alpha,
    inclinationDeg: s0.inclinationDeg + (s1.inclinationDeg - s0.inclinationDeg) * alpha,
  };
}

export class AstrodynamicsLab {
  private readonly overlay = new OrbitLabOverlay();
  private readonly panel: AstrodynamicsPanel;
  private readonly hostPos = new THREE.Vector3();

  private activeId: ExperimentId = 'earth-mars-lambert';
  private tofDays = 200;
  private atmosphere: AtmospherePreset = 'layered';
  private customEpochMs: number | null = null;
  private porkchopWindowStartMs: number | undefined;
  private activeReport: ExperimentReport | null = null;
  private playbackPlaying = true;
  private playbackProgress = 0;
  private overlayEnabled = true;
  // Tracks whether the overlay holds a report for the current selection so update() never
  // re-exposes a stale 3D trajectory while a run is in flight or after a Worker timeout/error.
  private hasReport = false;
  private inFlight: AbortController | null = null;
  private benchInFlight: AbortController | null = null;
  private benchResetTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(private readonly deps: AstrodynamicsLabDeps) {
    deps.system.scene.add(this.overlay.group);
    this.panel = new AstrodynamicsPanel({
      onSelectExperiment: (id) => {
        this.activeId = id;
        this.porkchopWindowStartMs = undefined;
        this.customEpochMs = null;
        this.runActive();
      },
      onTofChange: (days) => {
        this.tofDays = days;
        this.runActive();
      },
      onAtmosphereChange: (atmosphere) => {
        this.atmosphere = atmosphere;
        this.runActive();
      },
      onRefreshEpoch: () => {
        this.customEpochMs = null;
        this.porkchopWindowStartMs = undefined;
        this.runActive();
      },
      onFocusHost: (bodyId) => {
        this.deps.focusBody(bodyId);
      },
      onToggleOverlay: (visible) => {
        this.overlayEnabled = visible;
      },
      onCopyBenchmark: () => {
        this.runBenchmarkAndCopy();
      },
      onSelectPorkchopCell: (departureMs, tofDays, windowStartMs) => {
        this.activeId = 'nbody-mission';
        this.customEpochMs = departureMs;
        this.tofDays = tofDays;
        this.porkchopWindowStartMs = windowStartMs;
        this.runActive();
      },
      onTogglePlayback: () => {
        this.playbackPlaying = !this.playbackPlaying;
        this.syncPlaybackUI();
      },
      onScrubPlayback: (tNorm) => {
        this.playbackPlaying = false;
        this.playbackProgress = Math.min(1, Math.max(0, tNorm));
        this.syncPlaybackUI();
      },
    });
    this.runActive();
  }

  private syncPlaybackUI() {
    this.overlay.setPlaybackProgress(this.playbackProgress);
    const sample = this.activeReport
      ? samplePlaybackAt(this.activeReport.playback.samples, this.playbackProgress)
      : null;
    this.panel.renderPlayback(sample, this.playbackPlaying);
  }

  private runBenchmarkAndCopy() {
    if (this.disposed) return;
    this.benchInFlight?.abort();
    if (this.benchResetTimer !== null) {
      clearTimeout(this.benchResetTimer);
      this.benchResetTimer = null;
    }
    const controller = new AbortController();
    this.benchInFlight = controller;
    this.panel.setBenchmarkStatus('Benchmarking…', true);

    void runBenchmarkAsync(controller.signal).then(
      async (result) => {
        if (this.disposed || controller.signal.aborted) return;
        if (!result.ok) {
          this.panel.setBenchmarkStatus(result.error === 'timeout' ? 'Bench Timeout' : 'Bench Failed', false);
          this.benchResetTimer = setTimeout(() => this.panel.setBenchmarkStatus('Copy Bench MD', false), 2500);
          return;
        }
        let label = 'Bench Ready';
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(result.markdown);
            label = 'Copied MD!';
          }
        } catch {
          label = 'Copy Blocked';
        }
        if (this.disposed) return;
        this.panel.setBenchmarkStatus(label, false);
        this.benchResetTimer = setTimeout(() => this.panel.setBenchmarkStatus('Copy Bench MD', false), 2500);
      },
      () => {
        if (this.disposed || controller.signal.aborted) return;
        this.panel.setBenchmarkStatus('Bench Failed', false);
        this.benchResetTimer = setTimeout(() => this.panel.setBenchmarkStatus('Copy Bench MD', false), 2500);
      },
    );
  }

  private runActive() {
    if (this.disposed) return;
    this.inFlight?.abort();
    const controller = new AbortController();
    this.inFlight = controller;
    // A new selection or retry retires the previous trajectory immediately, even if this run fails.
    this.activeReport = null;
    this.hasReport = false;
    this.overlay.setVisible(false);
    this.panel.setRunning();

    void runExperimentAsync(
      {
        id: this.activeId,
        epochMs: this.customEpochMs ?? this.deps.getClockTimeMs(),
        tofDays: this.tofDays,
        atmosphere: this.atmosphere,
        porkchopWindowStartMs: this.porkchopWindowStartMs,
      },
      controller.signal,
    ).then(
      (result) => {
        if (this.disposed || controller.signal.aborted) return;
        if (!result.ok) {
          this.panel.setError(result.message);
          return;
        }
        this.activeReport = result.report;
        this.playbackProgress = 0;
        this.overlay.setReport(result.report);
        this.panel.renderReport(result.report);
        this.syncPlaybackUI();
        // Visibility itself is revealed on the next update() so late Worker replies respect active HUD/view gates.
        this.hasReport = true;
      },
      (error: unknown) => {
        if (this.disposed || controller.signal.aborted) return;
        const message = error instanceof Error ? error.message : String(error);
        this.panel.setError(message);
      },
    );
  }

  /**
   * Sync 3D trajectory overlay, advance animated spacecraft playback, and yield when clean view,
   * photo mode, ground/base view, or the #info planet sheet is active.
   */
  update(mode: string, cleanView: boolean, photoMode: boolean, planetInfoOpen = false, dt = 0) {
    if (this.disposed) return;
    const spaceMode = mode === 'solarView' || mode === 'focus';
    const hideAll = cleanView || photoMode || planetInfoOpen || !spaceMode;
    this.panel.setHidden(hideAll);
    const showOverlay = this.hasReport && this.overlayEnabled && !hideAll;
    this.overlay.setVisible(showOverlay);

    if (this.activeReport && this.playbackPlaying && !hideAll && dt > 0) {
      this.playbackProgress = (this.playbackProgress + dt / PLAYBACK_CYCLE_S) % 1;
      this.syncPlaybackUI();
    }

    if (!showOverlay || this.overlay.activeFrame !== 'planet') return;

    const index = this.deps.system.nodes.findIndex((n) => n.body.id === this.overlay.activeHostBodyId);
    if (index < 0) return;
    const node = this.deps.system.nodes[index];
    this.deps.system.worldPosition(index, this.hostPos);
    const visualRadius = node.body.radius * node.tilt.scale.x;
    this.overlay.syncHost(this.hostPos, node.axis, visualRadius);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.inFlight?.abort();
    this.inFlight = null;
    this.benchInFlight?.abort();
    this.benchInFlight = null;
    if (this.benchResetTimer !== null) {
      clearTimeout(this.benchResetTimer);
      this.benchResetTimer = null;
    }
    this.panel.dispose();
    this.overlay.dispose();
  }
}
