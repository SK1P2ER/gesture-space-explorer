import type { HandAuditSample } from '../tracking/handAudit';
import './handCounter.css';

const STALE_MS = 500;

/**
 * Debug only. Show the frame consumed by the gesture engine, including
 * duplicate labels. The front-camera bitmap is unmirrored (only the CSS
 * preview is mirrored), so invert MediaPipe's selfie labels for the wearer.
 */
export function mountHandCounter() {
  const panel = document.getElementById('performance-dashboard');
  if (!panel || document.getElementById('hand-counter')) return;
  const badge = document.createElement('div');
  badge.id = 'hand-counter';
  badge.title = 'Hands used by gestures · physical side on front camera';
  const paint = (text: string) => {
    if (badge.textContent !== text) badge.textContent = text;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = -Infinity;
  function clear() {
    clearTimeout(timer);
    last = -Infinity;
    paint('Hands —');
  }
  function update(event: Event) {
    const sample = (event as CustomEvent<HandAuditSample | null>).detail;
    if (!sample || document.hidden) return clear();
    // Deferred draws do not refresh the age of an old detector reply.
    if (sample.consumedAt <= last) return;
    const remaining = STALE_MS - (performance.now() - sample.consumedAt);
    if (remaining <= 0) return clear();
    last = sample.consumedAt;
    const labels = sample.labels.slice(0, sample.consumed).map(side => side === 'Left' ? 'R' : 'L').sort().join(' ');
    const model = sample.model === 'lite' ? 'Lite' : 'Full';
    paint(`${model} · ${sample.consumed}${labels ? `  ${labels}` : ''}`);
    clearTimeout(timer);
    timer = setTimeout(clear, remaining);
  }
  clear();
  panel.append(badge);
  window.addEventListener('hand-audit', update);
  document.addEventListener('visibilitychange', clear);
  window.addEventListener('pagehide', clear);
  return () => {
    clearTimeout(timer);
    window.removeEventListener('hand-audit', update);
    document.removeEventListener('visibilitychange', clear);
    window.removeEventListener('pagehide', clear);
    badge.remove();
  };
}
