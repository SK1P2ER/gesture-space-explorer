import type { Hand, HandFrame } from './types';

/** One local capture, all times on the same performance.now() clock. A null
 * draw means no matching preview pass, whereas zero means a canvas clear. */
interface FrameCosts {
  prepMs: number;
  copyMs: number;
  inferenceMs: number | null;
  dispatchMs: number | null;
  edge: number;
  replaced: boolean;
}

export interface HandAuditSample extends Partial<FrameCosts> {
  heldFrom?: number;
  t: number;
  raw: number | null;
  rawAt: number | null;
  consumed: number;
  consumedAt: number;
  /** End of synchronous preview and gesture processing. Excludes sensor, display and intentional holds. */
  processedAt?: number;
  drawn: number | null;
  drawnAt: number | null;
  labels: Hand['handedness'][];
  model: 'full' | 'lite';
  reason: 'ok' | 'expired' | 'malformed' | 'copy-timeout';
}

let active: HandAudit | undefined;

/** Called only on a successful canvas pass, before any residual animation. */
export function noteSkeletonDraw(t: number, count: number, heldFrom?: number) {
  active?.draw(t, count, heldFrom);
}

function publish(sample: HandAuditSample | null) {
  const dataset = document.getElementById('performance-dashboard')?.dataset;
  if (dataset) {
    if (sample) dataset.handAudit = JSON.stringify(sample);
    else delete dataset.handAudit;
  }
  window.dispatchEvent(new CustomEvent('hand-audit', { detail: sample }));
}

/** The preview is synchronous within onFrame. Join by capture timestamp
 * rather than the order in which a device observer happens to poll. */
export class HandAudit {
  private pending?: HandAuditSample;
  private constructor(private readonly model: HandAuditSample['model']) {}

  static start(lite: boolean) {
    if (typeof location === 'undefined' || typeof window === 'undefined') return;
    const params = new URLSearchParams(location.search);
    if (params.get('debug') !== 'performance' || params.get('handAudit') !== '1') return;
    active = new HandAudit(lite ? 'lite' : 'full');
    return active;
  }

  begin(frame: HandFrame, raw: number | null, rawAt: number | null, reason: HandAuditSample['reason'], costs?: FrameCosts) {
    this.pending = {
      ...costs, t: frame.t, raw, rawAt, reason, model: this.model,
      consumed: frame.hands.length, consumedAt: performance.now(),
      labels: frame.hands.map(hand => hand.handedness),
      drawn: null, drawnAt: null,
    };
  }

  draw(t: number, count: number, heldFrom?: number) {
    if (!this.pending || this.pending.t !== t || this.pending.drawnAt !== null) return;
    if (heldFrom !== undefined) this.pending.heldFrom = heldFrom;
    this.pending.drawn = count;
    this.pending.drawnAt = performance.now();
  }

  finish() {
    const sample = this.pending;
    this.pending = undefined;
    if (active === this && sample) {
      sample.processedAt = performance.now();
      publish(sample);
    }
  }

  clear() {
    this.pending = undefined;
    if (active !== this) return;
    active = undefined;
    publish(null);
  }
}
