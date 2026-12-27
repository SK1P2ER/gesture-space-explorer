const fields = ['workerSamples', 'workerEdge', 'workerHands', 'copyP95Ms', 'roundTripP95Ms', 'inferenceP95Ms', 'overheadP95Ms'] as const;

function p95(values: number[]) {
  return values.sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1].toFixed(2);
}

/** Local debug counters only. No camera frames, hand coordinates or identities. */
export class WorkerTimings {
  private readonly samples: { copy: number; roundTrip: number; inference: number }[] = [];
  private nextUpdate = 0;

  constructor(private dataset: DOMStringMap | undefined, private readonly hands: number) {}

  static forDashboard(hands: number) {
    if (typeof location === 'undefined' || new URLSearchParams(location.search).get('debug') !== 'performance') return;
    return new WorkerTimings(undefined, hands);
  }

  record(copy: number, posted: number, end: number, inference: number, edge: number) {
    // Only subtract timestamps from the same clock. Inference is a duration
    // measured in the worker and is already included in the round trip.
    const roundTrip = end - posted;
    if (![copy, roundTrip, inference, edge].every(value => Number.isFinite(value) && value >= 0)) return;
    this.samples.push({ copy, roundTrip, inference });
    if (this.samples.length > 120) this.samples.shift();
    if (end < this.nextUpdate) return;
    this.nextUpdate = end + 500;
    // The dashboard is lazy-loaded and can mount after camera initialization.
    this.dataset ??= document.getElementById('performance-dashboard')?.dataset;
    if (!this.dataset) return;
    Object.assign(this.dataset, {
      workerSamples: String(this.samples.length),
      workerHands: String(this.hands),
      workerEdge: String(edge),
      copyP95Ms: p95(this.samples.map(s => s.copy)),
      roundTripP95Ms: p95(this.samples.map(s => s.roundTrip)),
      inferenceP95Ms: p95(this.samples.map(s => s.inference)),
      overheadP95Ms: p95(this.samples.map(s => Math.max(0, s.roundTrip - s.inference))),
    });
  }

  clear() {
    this.samples.length = 0;
    this.nextUpdate = 0;
    if (!this.dataset) return;
    for (const field of fields) delete this.dataset[field];
  }
}
