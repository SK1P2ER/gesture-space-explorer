// Interactive telemetry, Porkchop launch-window heatmap, and integrator comparison HUD for ?flags=astrodynamics.
// Pure DOM APIs only — all HTML and inline SVG nodes are created via createElement / createElementNS + textContent.
// Coordinates with shared chrome contracts:
// - data-scene-shortcuts="off" (input/shortcutOwnership.ts) prevents Space/Enter/arrows from leaking to the scene.
// - Observes #preview (ui/chrome.ts) via ResizeObserver to keep --camera-height synced across tuck/rotation changes.
// - Retires prior report telemetry + Focus control whenever a new run starts or errors, avoiding stale readouts.

import type {
  AtmospherePreset,
  DriftSeries,
  ExperimentId,
  ExperimentReport,
  PlaybackSample,
} from '../sim/astrodynamics/ephemerisAdapter';
import type { PorkchopGrid } from '../sim/astrodynamics/missionPlanner';
import { COMPACT_QUERY } from './layout';
import './astrodynamicsPanel.css';

const SVG_NS = 'http://www.w3.org/2000/svg';

const EXPERIMENTS: readonly { readonly id: ExperimentId; readonly label: string }[] = [
  { id: 'earth-mars-lambert', label: 'Earth → Mars' },
  { id: 'nbody-mission', label: 'N-Body Mission' },
  { id: 'solar-nbody', label: 'Solar N-Body' },
  { id: 'sso-j2', label: 'SSO J₂' },
  { id: 'leo-drag', label: 'LEO Drag' },
  { id: 'rk4-vs-symplectic', label: 'RK4 / Y4 / Y6' },
  { id: 'egm2008-4x4', label: 'EGM2008 4×4' },
  { id: 'mercury-1pn', label: 'Mercury 1PN' },
];

export interface AstrodynamicsPanelCallbacks {
  readonly onSelectExperiment: (id: ExperimentId) => void;
  readonly onTofChange: (tofDays: number) => void;
  readonly onAtmosphereChange: (atmosphere: AtmospherePreset) => void;
  readonly onRefreshEpoch: () => void;
  readonly onFocusHost: (bodyId: string) => void;
  readonly onToggleOverlay: (visible: boolean) => void;
  readonly onCopyBenchmark: () => void;
  readonly onSelectPorkchopCell: (departureMs: number, tofDays: number, windowStartMs: number) => void;
  readonly onTogglePlayback: () => void;
  readonly onScrubPlayback: (tNorm: number) => void;
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function formatUtcShort(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatElapsed(seconds: number): string {
  if (seconds >= 172_800) return `T+${(seconds / 86_400).toFixed(1)}d`;
  if (seconds >= 7200) return `T+${(seconds / 3600).toFixed(2)}h`;
  return `T+${(seconds / 60).toFixed(1)}m`;
}

function porkchopColor(c3: number): string {
  if (!Number.isFinite(c3)) return '#181c2c';
  if (c3 <= 12) return '#16c79a';
  if (c3 <= 18) return '#2dd4bf';
  if (c3 <= 26) return '#38bdf8';
  if (c3 <= 40) return '#f59e0b';
  if (c3 <= 70) return '#ef4444';
  if (c3 <= 140) return '#991b1b';
  return '#3b1d2e';
}

export class AstrodynamicsPanel {
  readonly root = document.createElement('aside');
  private readonly badge = document.createElement('span');
  private readonly collapseBtn = document.createElement('button');
  private readonly overlayBtn = document.createElement('button');
  private readonly benchBtn = document.createElement('button');
  private readonly playBtn = document.createElement('button');
  private readonly playbackSlider = document.createElement('input');
  private readonly playbackReadout = document.createElement('div');
  private readonly playbackWrap = document.createElement('div');
  private readonly subtitle = document.createElement('p');
  private readonly controls = document.createElement('div');
  private readonly focusBtn = document.createElement('button');
  private readonly legend = document.createElement('div');
  private readonly metrics = document.createElement('div');
  private readonly porkchopWrap = document.createElement('div');
  private readonly chartWrap = document.createElement('div');
  private readonly anomalies = document.createElement('div');
  private readonly footer = document.createElement('div');
  private readonly tabButtons = new Map<ExperimentId, HTMLButtonElement>();
  private readonly events = new AbortController();

  private activeId: ExperimentId = 'earth-mars-lambert';
  private tofDays = 200;
  private atmosphere: AtmospherePreset = 'layered';
  private overlayVisible = true;
  private reportHostBodyId: string | null = null;
  private latestPorkchop: PorkchopGrid | null = null;
  private disposed = false;

  constructor(private readonly callbacks: AstrodynamicsPanelCallbacks) {
    this.root.id = 'astro-lab-panel';
    // Keep scene keyboard shortcuts from intercepting clicks/ranges inside the panel.
    this.root.dataset.sceneShortcuts = 'off';
    this.root.setAttribute('aria-label', 'Astrodynamics verification lab');

    const header = document.createElement('div');
    header.className = 'astro-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'astro-title-wrap';
    const title = document.createElement('h2');
    title.className = 'astro-title';
    title.textContent = 'Astrodynamics Lab';
    this.badge.className = 'astro-badge';
    this.badge.textContent = 'Ready';
    titleWrap.append(title, this.badge);

    const headerActions = document.createElement('div');
    headerActions.style.display = 'flex';
    headerActions.style.gap = '6px';

    this.overlayBtn.type = 'button';
    this.overlayBtn.className = 'astro-btn';
    this.overlayBtn.setAttribute('aria-pressed', 'true');
    this.overlayBtn.textContent = '3D On';

    this.collapseBtn.type = 'button';
    this.collapseBtn.className = 'astro-btn';
    this.collapseBtn.setAttribute('aria-controls', 'astro-lab-body');

    headerActions.append(this.overlayBtn, this.collapseBtn);
    header.append(titleWrap, headerActions);

    const body = document.createElement('div');
    body.id = 'astro-lab-body';
    body.className = 'astro-body';

    const tabs = document.createElement('div');
    tabs.className = 'astro-tabs';
    const listenerOpts = { signal: this.events.signal };
    for (const exp of EXPERIMENTS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'astro-btn';
      btn.textContent = exp.label;
      btn.setAttribute('aria-pressed', String(exp.id === this.activeId));
      btn.addEventListener('click', () => {
        this.activeId = exp.id;
        this.syncTabState();
        this.rebuildControls();
        this.callbacks.onSelectExperiment(exp.id);
      }, listenerOpts);
      this.tabButtons.set(exp.id, btn);
      tabs.append(btn);
    }

    this.subtitle.className = 'astro-subtitle';
    this.controls.className = 'astro-controls';
    this.focusBtn.type = 'button';
    this.focusBtn.className = 'astro-btn';
    this.focusBtn.addEventListener(
      'click',
      () => {
        if (this.reportHostBodyId) this.callbacks.onFocusHost(this.reportHostBodyId);
      },
      listenerOpts,
    );
    this.legend.className = 'astro-legend';
    this.metrics.className = 'astro-metrics';

    // Animated spacecraft playback bar
    this.playbackWrap.className = 'astro-playback';
    this.playbackWrap.hidden = true;
    const playbackRow = document.createElement('div');
    playbackRow.className = 'astro-playback-row';
    this.playBtn.type = 'button';
    this.playBtn.className = 'astro-btn';
    this.playBtn.textContent = 'Pause';
    this.playBtn.addEventListener('click', () => this.callbacks.onTogglePlayback(), listenerOpts);

    this.playbackSlider.type = 'range';
    this.playbackSlider.min = '0';
    this.playbackSlider.max = '1000';
    this.playbackSlider.step = '1';
    this.playbackSlider.value = '0';
    this.playbackSlider.setAttribute('aria-label', 'Trajectory playback progress');
    this.playbackSlider.addEventListener('input', () => {
      this.callbacks.onScrubPlayback(Number(this.playbackSlider.value) / 1000);
    }, listenerOpts);

    this.playbackReadout.className = 'astro-playback-readout';
    playbackRow.append(this.playBtn, this.playbackSlider);
    this.playbackWrap.append(playbackRow, this.playbackReadout);

    this.porkchopWrap.className = 'astro-porkchop-wrap';
    this.porkchopWrap.hidden = true;
    this.chartWrap.className = 'astro-chart-wrap';
    this.anomalies.className = 'astro-anomalies';
    this.footer.className = 'astro-footer';

    body.append(
      tabs,
      this.subtitle,
      this.controls,
      this.legend,
      this.playbackWrap,
      this.metrics,
      this.porkchopWrap,
      this.chartWrap,
      this.anomalies,
      this.footer,
    );
    this.root.append(header, body);
    document.body.append(this.root);

    const preview = document.querySelector<HTMLElement>('#preview');
    if (preview && typeof ResizeObserver !== 'undefined') {
      // #preview resizes on rotation, camera aspect changes, and tuck/expand toggles.
      // Only write --camera-height while visible so CSS keeps its 128px fallback before the first frame.
      const syncCameraHeight = () => {
        const height = preview.offsetHeight;
        if (height > 0) {
          this.root.style.setProperty('--camera-height', `${height}px`);
        } else {
          this.root.style.removeProperty('--camera-height');
        }
      };
      syncCameraHeight();
      const observer = new ResizeObserver(syncCameraHeight);
      observer.observe(preview, { box: 'border-box' });
      this.events.signal.addEventListener('abort', () => observer.disconnect(), { once: true });
    }

    this.overlayBtn.addEventListener('click', () => {
      this.overlayVisible = !this.overlayVisible;
      this.overlayBtn.setAttribute('aria-pressed', String(this.overlayVisible));
      this.overlayBtn.textContent = this.overlayVisible ? '3D On' : '3D Off';
      this.callbacks.onToggleOverlay(this.overlayVisible);
    }, listenerOpts);

    const setCollapsed = (collapsed: boolean) => {
      this.root.classList.toggle('collapsed', collapsed);
      this.collapseBtn.setAttribute('aria-expanded', String(!collapsed));
      this.collapseBtn.textContent = collapsed ? 'Open' : 'Hide';
    };
    const compact = window.matchMedia(COMPACT_QUERY);
    setCollapsed(compact.matches);
    compact.addEventListener('change', () => setCollapsed(compact.matches), listenerOpts);
    this.collapseBtn.addEventListener('click', () => {
      setCollapsed(!this.root.classList.contains('collapsed'));
    }, listenerOpts);

    this.benchBtn.type = 'button';
    this.benchBtn.className = 'astro-btn';
    this.benchBtn.textContent = 'Copy Bench MD';
    this.benchBtn.addEventListener('click', () => this.callbacks.onCopyBenchmark(), listenerOpts);

    this.rebuildControls();
  }

  setBenchmarkStatus(label: string, busy = false) {
    if (this.disposed) return;
    this.benchBtn.textContent = label;
    this.benchBtn.disabled = busy;
  }

  setHidden(hidden: boolean) {
    if (this.disposed) return;
    this.root.hidden = hidden;
  }

  /** Retire telemetry, Porkchop heatmap, playback bar, and Focus action from the prior run. */
  private clearReport() {
    this.reportHostBodyId = null;
    this.latestPorkchop = null;
    this.focusBtn.remove();
    this.subtitle.replaceChildren();
    this.legend.replaceChildren();
    this.renderPlayback(null, false);
    this.metrics.replaceChildren();
    this.porkchopWrap.replaceChildren();
    this.porkchopWrap.hidden = true;
    this.renderDriftChart([]);
    this.anomalies.replaceChildren();
    this.footer.replaceChildren();
  }

  setRunning() {
    if (this.disposed) return;
    this.badge.dataset.state = 'running';
    this.badge.textContent = 'Integrating…';
    this.clearReport();
  }

  setError(message: string) {
    if (this.disposed) return;
    this.badge.dataset.state = 'error';
    this.badge.textContent = 'Error';
    this.clearReport();
    const card = document.createElement('div');
    card.className = 'astro-anomaly';
    card.dataset.severity = 'alert';
    card.textContent = message;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'astro-btn';
    retry.textContent = 'Retry';
    retry.addEventListener('click', () => this.callbacks.onRefreshEpoch(), { once: true, signal: this.events.signal });
    this.anomalies.append(card, retry);
  }

  renderPlayback(sample: PlaybackSample | null, playing: boolean) {
    if (this.disposed) return;
    if (!sample) {
      this.playbackWrap.hidden = true;
      return;
    }
    this.playbackWrap.hidden = false;
    this.playBtn.textContent = playing ? 'Pause' : 'Play';
    this.playbackSlider.value = String(Math.round(sample.tNorm * 1000));
    const rText =
      sample.radialUnit === 'AU'
        ? `r=${sample.radialValue.toFixed(3)} AU`
        : `alt=${sample.radialValue.toFixed(1)} km`;
    const aText =
      sample.semiMajorAxisUnit === 'AU'
        ? `a=${sample.semiMajorAxisValue.toFixed(3)} AU`
        : `a=${sample.semiMajorAxisValue.toFixed(1)} km`;
    this.playbackReadout.textContent =
      `${formatElapsed(sample.elapsedS)} · v=${sample.speedKms.toFixed(2)} km/s · ${rText} · ${aText} · e=${sample.eccentricity.toFixed(4)} · i=${sample.inclinationDeg.toFixed(2)}°`;
  }

  renderReport(report: ExperimentReport) {
    if (this.disposed) return;
    this.activeId = report.id;
    this.reportHostBodyId = report.hostBodyId;
    this.latestPorkchop = report.porkchop ?? null;
    if (report.selectedTofDays !== undefined) {
      this.tofDays = Math.round(report.selectedTofDays);
    }
    this.syncTabState();
    this.rebuildControls();
    this.focusBtn.textContent = report.hostBodyId === 'sun' ? 'Focus Sun' : 'Focus Earth';
    this.controls.append(this.focusBtn);

    this.badge.dataset.state = 'worker';
    this.badge.textContent = 'Worker f64';
    this.subtitle.textContent = report.subtitle;

    // Track legend
    this.legend.replaceChildren();
    for (const track of report.tracks) {
      const item = document.createElement('span');
      item.className = 'astro-legend-item';
      const swatch = document.createElement('span');
      swatch.className = 'astro-swatch';
      swatch.style.backgroundColor = track.cssColor;
      const text = document.createElement('span');
      text.textContent = track.label;
      item.append(swatch, text);
      this.legend.append(item);
    }

    // Metrics grid
    this.metrics.replaceChildren();
    for (const metric of report.metrics) {
      const card = document.createElement('div');
      card.className = 'astro-metric';
      const label = document.createElement('div');
      label.className = 'astro-metric-label';
      label.textContent = metric.label;
      const value = document.createElement('div');
      value.className = 'astro-metric-value';
      value.textContent = metric.value;
      card.append(label, value);
      if (metric.detail) {
        const detail = document.createElement('div');
        detail.className = 'astro-metric-detail';
        detail.textContent = metric.detail;
        card.append(detail);
      }
      this.metrics.append(card);
    }

    // Optional interactive Porkchop launch-window SVG heatmap
    this.renderPorkchopPlot(report.porkchop, report.selectedDepartureMs, report.selectedTofDays);

    // Log10 energy drift SVG plot
    this.renderDriftChart(report.driftSeries);

    // Physics-driven anomaly cards
    this.anomalies.replaceChildren();
    for (const anomaly of report.anomalies) {
      const card = document.createElement('div');
      card.className = 'astro-anomaly';
      card.dataset.severity = anomaly.severity;
      const code = document.createElement('span');
      code.className = 'astro-anomaly-code';
      code.textContent = `[${anomaly.code}]`;
      const msg = document.createElement('span');
      msg.textContent = anomaly.message;
      card.append(code, msg);
      this.anomalies.append(card);
    }

    // Solver footer
    this.footer.replaceChildren();
    const left = document.createElement('span');
    left.textContent = `${report.integratorLabel} · ${report.steps} steps`;
    const right = document.createElement('span');
    right.textContent = `${report.evaluations} evals · ${report.computeMs.toFixed(1)} ms`;
    this.footer.append(left, right);
  }

  private syncTabState() {
    for (const [id, btn] of this.tabButtons) {
      btn.setAttribute('aria-pressed', String(id === this.activeId));
    }
  }

  private rebuildControls() {
    this.controls.replaceChildren();
    const listenerOpts = { signal: this.events.signal };

    if (this.activeId === 'earth-mars-lambert' || this.activeId === 'nbody-mission') {
      const label = document.createElement('label');
      label.className = 'astro-range-label';
      const readout = document.createElement('span');
      readout.textContent = `Time of flight: ${this.tofDays} days`;
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = this.activeId === 'nbody-mission' ? '120' : '90';
      slider.max = this.activeId === 'nbody-mission' ? '360' : '450';
      slider.step = '5';
      slider.value = String(this.tofDays);
      slider.addEventListener('input', () => {
        this.tofDays = Number(slider.value);
        readout.textContent = `Time of flight: ${this.tofDays} days`;
      }, listenerOpts);
      slider.addEventListener('change', () => {
        this.tofDays = Number(slider.value);
        this.callbacks.onTofChange(this.tofDays);
      }, listenerOpts);
      label.append(readout, slider);

      const syncDateBtn = document.createElement('button');
      syncDateBtn.type = 'button';
      syncDateBtn.className = 'astro-btn';
      syncDateBtn.textContent = 'Sim Date';
      syncDateBtn.addEventListener('click', () => this.callbacks.onRefreshEpoch(), listenerOpts);

      this.controls.append(label, syncDateBtn);

      if (this.activeId === 'nbody-mission' && this.latestPorkchop) {
        const grid = this.latestPorkchop;
        const bestBtn = document.createElement('button');
        bestBtn.type = 'button';
        bestBtn.className = 'astro-btn';
        bestBtn.textContent = 'Best Window';
        bestBtn.addEventListener('click', () => {
          this.callbacks.onSelectPorkchopCell(
            grid.bestTotal.departureMs,
            Math.round(grid.bestTotal.tofDays),
            grid.windowStartMs,
          );
        }, listenerOpts);
        this.controls.append(bestBtn);
      }
    } else if (this.activeId === 'leo-drag') {
      const options: readonly [AtmospherePreset, string][] = [
        ['layered', 'US Std Layered'],
        ['harris-priester', 'Harris–Priester'],
      ];
      for (const [preset, text] of options) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'astro-btn';
        btn.textContent = text;
        btn.setAttribute('aria-pressed', String(this.atmosphere === preset));
        btn.addEventListener('click', () => {
          this.atmosphere = preset;
          this.rebuildControls();
          this.callbacks.onAtmosphereChange(preset);
        }, listenerOpts);
        this.controls.append(btn);
      }
    }
    this.controls.append(this.benchBtn);
  }

  private renderPorkchopPlot(grid?: PorkchopGrid, selectedDepMs?: number, selectedTofDays?: number) {
    this.porkchopWrap.replaceChildren();
    if (!grid) {
      this.porkchopWrap.hidden = true;
      return;
    }
    this.porkchopWrap.hidden = false;

    const header = document.createElement('div');
    header.className = 'astro-chart-title';
    const left = document.createElement('span');
    left.textContent = 'Porkchop C₃ Window (Click Cell)';
    const right = document.createElement('span');
    right.textContent = `Best ${grid.bestTotal.totalDeltaVKms.toFixed(2)} km/s`;
    header.append(left, right);

    const status = document.createElement('div');
    status.className = 'astro-porkchop-status';
    const defaultStatus = `Optimum: ${formatUtcShort(grid.bestTotal.departureMs)} · ${Math.round(grid.bestTotal.tofDays)}d · C₃=${grid.bestTotal.c3Km2S2.toFixed(1)} · Δv=${grid.bestTotal.totalDeltaVKms.toFixed(2)} km/s`;
    status.textContent = defaultStatus;

    const width = 320;
    const height = 146;
    const padL = 34;
    const padR = 6;
    const padT = 8;
    const padB = 20;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const cellW = plotW / grid.cols;
    const cellH = plotH / grid.rows;

    const svg = svgEl('svg', {
      viewBox: `0 0 ${width} ${height}`,
      class: 'astro-porkchop-svg',
      role: 'img',
      'aria-label': 'Interactive Earth to Mars Porkchop launch window C3 heatmap',
    });

    // Determine closest cell to current selection
    let selCol = -1;
    let selRow = -1;
    if (selectedDepMs !== undefined && selectedTofDays !== undefined) {
      let bestDist = Number.POSITIVE_INFINITY;
      for (let col = 0; col < grid.cols; col++) {
        const dCol = Math.abs(grid.departureMsList[col] - selectedDepMs) / 86_400_000;
        if (dCol < bestDist) {
          bestDist = dCol;
          selCol = col;
        }
      }
      bestDist = Number.POSITIVE_INFINITY;
      for (let row = 0; row < grid.rows; row++) {
        const dRow = Math.abs(grid.tofDaysList[row] - selectedTofDays);
        if (dRow < bestDist) {
          bestDist = dRow;
          selRow = row;
        }
      }
    }

    const listenerOpts = { signal: this.events.signal };
    for (let row = 0; row < grid.rows; row++) {
      // Invert Y so longer TOF sits at top
      const y = padT + (grid.rows - 1 - row) * cellH;
      const tof = grid.tofDaysList[row];
      for (let col = 0; col < grid.cols; col++) {
        const idx = row * grid.cols + col;
        const c3 = grid.c3Km2S2[idx];
        const tot = grid.totalDeltaVKms[idx];
        const depMs = grid.departureMsList[col];
        const x = padL + col * cellW;

        const rect = svgEl('rect', {
          x: x.toFixed(1),
          y: y.toFixed(1),
          width: Math.max(1, cellW - 0.6).toFixed(1),
          height: Math.max(1, cellH - 0.6).toFixed(1),
          fill: porkchopColor(c3),
          class: 'astro-porkchop-cell',
        });

        rect.addEventListener('mouseenter', () => {
          status.textContent = Number.isFinite(c3)
            ? `${formatUtcShort(depMs)} · ${Math.round(tof)}d · C₃=${c3.toFixed(1)} · Δv=${tot.toFixed(2)} km/s`
            : `${formatUtcShort(depMs)} · ${Math.round(tof)}d · singular 180° geometry`;
        }, listenerOpts);
        rect.addEventListener('mouseleave', () => {
          status.textContent = defaultStatus;
        }, listenerOpts);
        rect.addEventListener('click', () => {
          if (!Number.isFinite(c3)) return;
          this.callbacks.onSelectPorkchopCell(depMs, Math.round(tof), grid.windowStartMs);
        }, listenerOpts);
        svg.append(rect);
      }
    }

    // Highlight best total-delta-v cell with cyan-white ring
    const bx = padL + (grid.bestTotal.col + 0.5) * cellW;
    const by = padT + (grid.rows - 1 - grid.bestTotal.row + 0.5) * cellH;
    svg.append(
      svgEl('circle', {
        cx: bx.toFixed(1),
        cy: by.toFixed(1),
        r: 3.6,
        fill: 'none',
        stroke: '#ffffff',
        'stroke-width': 1.5,
      }),
    );

    // Highlight active selected cell with crisp white outline
    if (selCol >= 0 && selRow >= 0) {
      svg.append(
        svgEl('rect', {
          x: (padL + selCol * cellW).toFixed(1),
          y: (padT + (grid.rows - 1 - selRow) * cellH).toFixed(1),
          width: Math.max(1, cellW - 0.6).toFixed(1),
          height: Math.max(1, cellH - 0.6).toFixed(1),
          fill: 'none',
          stroke: '#ffffff',
          'stroke-width': 1.6,
        }),
      );
    }

    // Y-axis TOF labels (top & bottom)
    for (const [labelText, yPos] of [
      [`${Math.round(grid.tofMaxDays)}d`, padT + 7],
      [`${Math.round(grid.tofMinDays)}d`, padT + plotH],
    ] as const) {
      const txt = svgEl('text', {
        x: padL - 4,
        y: yPos.toFixed(1),
        'text-anchor': 'end',
        fill: '#8fa6cc',
        'font-size': 9,
        'font-family': 'ui-monospace, monospace',
      });
      txt.textContent = labelText;
      svg.append(txt);
    }

    // X-axis departure date labels (start & end)
    for (const [labelText, xPos, anchor] of [
      [formatUtcShort(grid.departureMsList[0]), padL, 'start'],
      [formatUtcShort(grid.departureMsList[grid.cols - 1]), width - padR, 'end'],
    ] as const) {
      const txt = svgEl('text', {
        x: xPos.toFixed(1),
        y: (height - 4).toFixed(1),
        'text-anchor': anchor,
        fill: '#8fa6cc',
        'font-size': 9,
        'font-family': 'ui-monospace, monospace',
      });
      txt.textContent = labelText;
      svg.append(txt);
    }

    this.porkchopWrap.append(header, svg, status);
  }

  private renderDriftChart(seriesList: readonly DriftSeries[]) {
    this.chartWrap.replaceChildren();
    if (seriesList.length === 0) {
      this.chartWrap.hidden = true;
      return;
    }
    this.chartWrap.hidden = false;

    const header = document.createElement('div');
    header.className = 'astro-chart-title';
    const left = document.createElement('span');
    left.textContent = 'Log₁₀ Energy Drift |ΔE / E₀|';
    const right = document.createElement('span');
    right.textContent = seriesList.map((s) => s.label).join(' vs ');
    header.append(left, right);

    let minLog = -15;
    let maxLog = -3;
    let observedMin = Number.POSITIVE_INFINITY;
    let observedMax = Number.NEGATIVE_INFINITY;
    for (const s of seriesList) {
      for (const [, v] of s.points) {
        const lv = Math.log10(Math.max(v, 1e-16));
        if (lv < observedMin) observedMin = lv;
        if (lv > observedMax) observedMax = lv;
      }
    }
    if (Number.isFinite(observedMin) && Number.isFinite(observedMax)) {
      minLog = Math.max(-16, Math.floor(observedMin) - 1);
      maxLog = Math.min(0, Math.ceil(observedMax) + 1);
      if (maxLog - minLog < 3) {
        maxLog = Math.min(0, minLog + 3);
      }
    }

    const width = 320;
    const height = 92;
    const padL = 36;
    const padR = 8;
    const padT = 8;
    const padB = 14;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const svg = svgEl('svg', {
      viewBox: `0 0 ${width} ${height}`,
      class: 'astro-chart-svg',
      role: 'img',
      'aria-label': 'Log10 relative mechanical energy drift over trajectory',
    });

    const ticks = [maxLog, Math.round((maxLog + minLog) / 2), minLog];
    for (const tick of ticks) {
      const normY = (tick - minLog) / (maxLog - minLog);
      const y = padT + (1 - normY) * plotH;
      svg.append(
        svgEl('line', {
          x1: padL,
          y1: y.toFixed(1),
          x2: width - padR,
          y2: y.toFixed(1),
          stroke: 'rgba(132, 184, 255, 0.18)',
          'stroke-width': 1,
        }),
      );
      const label = svgEl('text', {
        x: padL - 4,
        y: (y + 3).toFixed(1),
        'text-anchor': 'end',
        fill: '#8fa6cc',
        'font-size': 9,
        'font-family': 'ui-monospace, monospace',
      });
      label.textContent = `1e${tick}`;
      svg.append(label);
    }

    for (const series of seriesList) {
      if (series.points.length < 2) continue;
      const coords = series.points.map(([tNorm, drift]) => {
        const x = padL + Math.min(1, Math.max(0, tNorm)) * plotW;
        const lv = Math.min(maxLog, Math.max(minLog, Math.log10(Math.max(drift, 1e-16))));
        const y = padT + (1 - (lv - minLog) / (maxLog - minLog)) * plotH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      });
      svg.append(
        svgEl('polyline', {
          fill: 'none',
          stroke: series.color,
          'stroke-width': 1.8,
          'stroke-linejoin': 'round',
          'stroke-linecap': 'round',
          points: coords.join(' '),
        }),
      );
    }

    this.chartWrap.append(header, svg);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.events.abort();
    this.root.remove();
  }
}
