import { afterEach, expect, it, vi } from 'vitest';
import { mountHandCounter } from '../src/performance/handCounter';

function mount() {
  vi.useFakeTimers();
  const events = new EventTarget();
  const doc = new EventTarget();
  const badge = { textContent: '', remove: vi.fn() };
  const panel = { append: vi.fn() };
  vi.stubGlobal('window', events);
  vi.stubGlobal('document', Object.assign(doc, {
    createElement: () => badge,
    getElementById: (id: string) => id === 'performance-dashboard' ? panel : null,
  }));
  const dispose = mountHandCounter();
  const emit = (detail: object | null) => events.dispatchEvent(new CustomEvent('hand-audit', { detail }));
  const sample = (labels: string[], model = 'lite') => {
    vi.advanceTimersByTime(1);
    emit({ consumedAt: performance.now(), consumed: labels.length, labels, model });
  };
  return { doc, badge, emit, sample, dispose };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('shows consumed count, actual model and physical sides for unmirrored camera input', () => {
  const { badge, sample } = mount();
  expect(badge.textContent).toBe('Hands —');
  sample([]);
  expect(badge.textContent).toBe('Lite · 0');
  sample(['Left']);
  expect(badge.textContent).toBe('Lite · 1  R');
  sample(['Right']);
  expect(badge.textContent).toBe('Lite · 1  L');
  sample(['Left', 'Right'], 'full');
  expect(badge.textContent).toBe('Full · 2  L R');
  sample(['Left', 'Left']);
  expect(badge.textContent).toBe('Lite · 2  R R');
});

it('does not let old draws, visibility changes or stopped workers leave stale identities', () => {
  const { badge, doc, emit, sample, dispose } = mount();
  sample(['Left']);
  const consumedAt = performance.now();
  vi.advanceTimersByTime(400);
  emit({ consumedAt, consumed: 1, labels: ['Left'], model: 'lite' });
  vi.advanceTimersByTime(101);
  expect(badge.textContent).toBe('Hands —');
  sample(['Right']);
  emit(null);
  expect(badge.textContent).toBe('Hands —');
  sample(['Left']);
  doc.dispatchEvent(new Event('visibilitychange'));
  expect(badge.textContent).toBe('Hands —');
  dispose?.();
  sample(['Right']);
  expect(badge.textContent).toBe('Hands —');
  expect(badge.remove).toHaveBeenCalledOnce();
});
