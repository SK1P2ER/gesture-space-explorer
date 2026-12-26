import { afterEach, expect, it, vi } from 'vitest';
import { PerformanceDashboard, type PerformanceReading } from '../src/performance/dashboard';

interface MockNode {
  children: MockNode[];
  disabled: boolean;
  hidden: boolean;
  textContent: string;
  setAttribute(): void;
  focus(): void;
  remove(): void;
  append(...nodes: MockNode[]): void;
  onclick(): void;
}

function mockNode(): MockNode {
  const children: MockNode[] = [];
  return {
    children, disabled: false, hidden: false, textContent: '',
    setAttribute: vi.fn(), focus: vi.fn(), remove: vi.fn(),
    append: (...nodes: typeof children) => { children.push(...nodes); },
    onclick: () => {},
  };
}

const sample: PerformanceReading = {
  fps: 59.95, medianMs: 16.6, p95Ms: 18.4, samples: 120,
  calls: 0, triangles: 123456, quality: 'high', scale: 0.85, stage: 'port', paused: false, handHz: null,
};

function mount() {
  const body = mockNode();
  vi.stubGlobal('document', { body, createElement: mockNode });
  const dashboard = new PerformanceDashboard();
  const root = body.children[0];
  const [toggle, panel] = root.children;
  const [table, actions] = panel.children;
  const [save, clear] = actions.children;
  const row = (name: string) => table.children.find(r => r.children[0].textContent === name)!.children.map(c => c.textContent);
  return { dashboard, root, panel, toggle, save, clear, row };
}

afterEach(() => { vi.unstubAllGlobals(); });

it('starts collapsed and distinguishes missing metrics from true zero values', () => {
  const { dashboard, panel, toggle, row, save } = mount();
  expect(panel.hidden).toBe(true);
  toggle.onclick();
  expect(save.disabled).toBe(true);
  dashboard.update(sample);
  expect(row('Hand Hz')).toEqual(['Hand Hz', '—', '—']);
  expect(row('Draw calls')).toEqual(['Draw calls', '0', '—']);
  expect(row('Scale')).toEqual(['Scale', '85%', '—']);
  expect(row('P95 ms')).toEqual(['P95 ms', '18.4', '—']);
  expect(save.disabled).toBe(false);
});

it('keeps the captured sample across stage changes and pauses until cleared', () => {
  const { dashboard, root, toggle, save, clear, row } = mount();
  dashboard.update(sample);
  toggle.onclick();
  save.onclick();
  toggle.onclick();
  dashboard.update({ ...sample, stage: 'flight', fps: 30 });
  toggle.onclick();
  expect(row('Stage')).toEqual(['Stage', 'flight', 'port']);
  expect(row('FPS')).toEqual(['FPS', '30.0', '60.0']);
  dashboard.update({ ...sample, paused: true });
  expect(toggle.textContent).toBe('Paused');
  expect(save.disabled).toBe(true);
  expect(row('Stage')).toEqual(['Stage', '—', 'port']);
  clear.onclick();
  expect(row('Stage')).toEqual(['Stage', '—', '—']);
  dashboard.dispose();
  expect(root.remove).toHaveBeenCalledOnce();
});
