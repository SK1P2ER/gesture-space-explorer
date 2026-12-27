import type { FrameSnapshot } from './frameMetrics';
import './dashboard.css';

export interface PerformanceReading extends FrameSnapshot {
  calls: number | null;
  triangles: number | null;
  quality: string;
  /** Actual render scale relative to the selected profile. */
  scale: number;
  handHz: number | null;
  counters?: {
    sceneGpuP95Ms?: number | null; renderSubmitP95Ms?: number | null;
    sceneTriangles?: number | null; sceneCalls?: number | null;
    sampleMs: number; presentations: number; handCallbacks: number; handsSeen: number;
    handP95Ms: number | null; detectP95Ms: number | null; submitP95Ms: number | null;
  };
  stage: string;
  paused: boolean;
}

function value(n: number | null, digits = 0): string {
  return n === null || !Number.isFinite(n) ? '—' : n.toFixed(digits);
}

const rows: [string, (r: PerformanceReading) => string][] = [
  ['Stage', r => r.stage],
  ['Quality', r => r.quality],
  ['Scale', r => value(100 * r.scale) + '%'],
  ['FPS', r => value(r.fps, 1)],
  ['Median ms', r => value(r.medianMs, 1)],
  ['P95 ms', r => value(r.p95Ms, 1)],
  ['Intervals', r => value(r.samples)],
  ['Draw calls', r => value(r.calls)],
  ['Triangles', r => value(r.triangles)],
  ['Hand Hz', r => value(r.handHz, 1)],
];

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

/** Developer-only. The comparison lives in this instance and never leaves the page. */
export class PerformanceDashboard {
  private readonly root = element('aside');
  private readonly toggle = element('button', '— FPS');
  private readonly panel = element('div');
  private readonly save = element('button', 'Set baseline');
  private readonly clear = element('button', 'Clear');
  private readonly cells = rows.map(() => ({ live: element('td', '—'), saved: element('td', '—') }));
  private current?: PerformanceReading;

  constructor() {
    this.root.id = 'performance-dashboard';
    this.root.lang = 'en';
    this.root.setAttribute('aria-label', 'SPACE LINE performance');
    this.panel.id = 'performance-details';
    this.panel.hidden = true;
    this.toggle.setAttribute('aria-controls', this.panel.id);
    this.toggle.setAttribute('aria-expanded', 'false');
    this.toggle.title = 'Show performance details';
    this.toggle.onclick = () => this.expand(!!this.panel.hidden);
    this.root.onkeydown = event => {
      event.stopPropagation();
      if (event.key === 'Escape') {
        this.expand(false);
        this.toggle.focus();
      }
    };

    const table = element('table');
    const head = element('tr');
    head.append(element('th', 'Metric'), element('th', 'Live'), element('th', 'Baseline'));
    table.append(head);
    rows.forEach(([label], index) => {
      const row = element('tr');
      const name = element('th', label);
      name.scope = 'row';
      row.append(name, this.cells[index].live, this.cells[index].saved);
      table.append(row);
    });

    const toolbar = element('div');
    for (const button of [this.toggle, this.save, this.clear]) button.type = 'button';
    this.save.disabled = this.clear.disabled = true;
    this.save.onclick = () => {
      if (!this.current || this.save.disabled) return;
      this.paint('saved', this.current);
      this.clear.disabled = false;
      this.save.textContent = 'Replace baseline';
    };
    this.clear.onclick = () => {
      this.paint('saved');
      this.clear.disabled = true;
      this.save.textContent = 'Set baseline';
    };
    toolbar.append(this.save, this.clear);
    this.panel.append(table, toolbar);
    this.root.append(this.toggle, this.panel);
    document.body.append(this.root);
  }

  update(reading: PerformanceReading) {
    this.current = reading;
    if (reading.counters) {
      for (const [key, value] of Object.entries(reading.counters)) {
        if (value === null) delete this.root.dataset[key];
        else this.root.dataset[key] = String(value);
      }
    }
    const title = reading.paused ? 'Paused' : value(reading.fps, 1) + ' FPS';
    if (this.toggle.textContent !== title) this.toggle.textContent = title;
    if (!this.panel.hidden) this.refresh();
  }

  private expand(open: boolean) {
    this.panel.hidden = !open;
    this.toggle.setAttribute('aria-expanded', String(open));
    this.toggle.title = open ? 'Hide performance details' : 'Show performance details';
    if (open) this.refresh();
  }

  private refresh() {
    const live = this.current?.paused ? undefined : this.current;
    this.save.disabled = !live || live.samples < 1 || !Number.isFinite(live.fps);
    this.paint('live', live);
  }

  private paint(column: 'live' | 'saved', reading?: PerformanceReading) {
    rows.forEach(([, format], i) => {
      const cell = this.cells[i][column];
      const text = reading ? format(reading) : '—';
      if (cell.textContent !== text) cell.textContent = text;
    });
  }

  dispose() {
    this.root.remove();
    this.current = undefined;
  }
}
