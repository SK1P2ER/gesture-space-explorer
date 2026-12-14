// Controller for the opt-in ?flags=astrodynamics numerical mechanics verification lab.
// Dynamically imported from src/main.ts only when the flag is set, keeping the default bundle untouched.

import * as THREE from 'three';
import { OrbitLabOverlay } from '../scene/orbitLabOverlay';
import type { SolarSystem } from '../scene/solarSystem';
import { runExperimentAsync } from '../sim/astrodynamics/astroAsync';
import type { AtmospherePreset, ExperimentId } from '../sim/astrodynamics/ephemerisAdapter';
import { AstrodynamicsPanel } from '../ui/astrodynamicsPanel';

export interface AstrodynamicsLabDeps {
  readonly system: SolarSystem;
  readonly getClockTimeMs: () => number;
  readonly focusBody: (bodyId: string) => void;
}

export class AstrodynamicsLab {
  private readonly overlay = new OrbitLabOverlay();
  private readonly panel: AstrodynamicsPanel;
  private readonly hostPos = new THREE.Vector3();

  private activeId: ExperimentId = 'earth-mars-lambert';
  private tofDays = 200;
  private atmosphere: AtmospherePreset = 'layered';
  private overlayEnabled = true;
  private hasReport = false;
  private inFlight: AbortController | null = null;
  private disposed = false;

  constructor(private readonly deps: AstrodynamicsLabDeps) {
    deps.system.scene.add(this.overlay.group);
    this.panel = new AstrodynamicsPanel({
      onSelectExperiment: (id) => {
        this.activeId = id;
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
        this.runActive();
      },
      onFocusHost: (bodyId) => {
        this.deps.focusBody(bodyId);
      },
      onToggleOverlay: (visible) => {
        this.overlayEnabled = visible;
      },
    });
    this.runActive();
  }

  private runActive() {
    if (this.disposed) return;
    this.inFlight?.abort();
    const controller = new AbortController();
    this.inFlight = controller;
    // A new selection invalidates the old trajectory, even if the next run fails.
    this.hasReport = false;
    this.overlay.setVisible(false);
    this.panel.setRunning();

    void runExperimentAsync(
      {
        id: this.activeId,
        epochMs: this.deps.getClockTimeMs(),
        tofDays: this.tofDays,
        atmosphere: this.atmosphere,
      },
      controller.signal,
    ).then(
      (result) => {
        if (this.disposed || controller.signal.aborted) return;
        if (!result.ok) {
          this.panel.setError(result.message);
          return;
        }
        this.overlay.setReport(result.report);
        this.panel.renderReport(result.report);
        this.hasReport = true;
      },
      (error: unknown) => {
        if (this.disposed || controller.signal.aborted) return;
        const message = error instanceof Error ? error.message : String(error);
        this.panel.setError(message);
      },
    );
  }

  /** Sync 3D trajectory overlay with host planet transform and hide during surface / clean views. */
  update(mode: string, cleanView: boolean, photoMode: boolean, planetInfoOpen = false) {
    if (this.disposed) return;
    const spaceMode = mode === 'solarView' || mode === 'focus';
    const hideAll = cleanView || photoMode || planetInfoOpen || !spaceMode;
    this.panel.setHidden(hideAll);
    const showOverlay = this.hasReport && this.overlayEnabled && !hideAll;
    this.overlay.setVisible(showOverlay);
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
    this.panel.dispose();
    this.overlay.dispose();
  }
}
