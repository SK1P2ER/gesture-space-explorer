// Interactive telemetry & integrator comparison HUD for ?flags=astrodynamics.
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
} from '../sim/astrodynamics/ephemerisAdapter';
import { COMPACT_QUERY } from './layout';
import './astrodynamicsPanel.css';

const SVG_NS = 'http://www.w3.org/2000/svg';

const EXPERIMENTS: readonly { readonly id: ExperimentId; readonly label: string }[] = [
  { id: 'earth-mars-lambert', label: 'Earth → Mars' },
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

export class AstrodynamicsPanel {
  readonly root = document.createElement('aside');
  private readonly badge = document.createElement('span');
  private readonly collapseBtn = document.createElement('button');
  private readonly overlayBtn = document.createElement('button');
  private readonly benchBtn = document.createElement('button');
  private readonly subtitle = document.createElement('p');
  private readonly controls = document.createElement('div');
  private readonly focusBtn = document.createElement('button');
  private readonly legend = document.createElement('div');
  private readonly metrics = document.createElement('div');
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
    this.chartWrap.className = 'astro-chart-wrap';
    this.anomalies.className = 'astro-anomalies';
    this.footer.className = 'astro-footer';

    body.append(tabs, this.subtitle, this.controls, this.legend, this.metrics, this.chartWrap, this.anomalies, this.footer);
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

  /** Retire telemetry and Focus action from the prior run so failed or in-flight requests never look current. */
  private clearReport() {
    this.reportHostBodyId = null;
    this.focusBtn.remove();
    this.subtitle.replaceChildren();
    this.legend.replaceChildren();
    this.metrics.replaceChildren();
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

  renderReport(report: ExperimentReport) {
    if (this.disposed) return;
    this.activeId = report.id;
    this.reportHostBodyId = report.hostBodyId;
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

    if (this.activeId === 'earth-mars-lambert') {
      const label = document.createElement('label');
      label.className = 'astro-range-label';
      const readout = document.createElement('span');
      readout.textContent = `Time of flight: ${this.tofDays} days`;
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = '90';
      slider.max = '450';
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
    let observedMin = Infinity;
    let observedMax = -Infinity;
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

    // Horizontal gridlines (top, mid, bottom)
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
