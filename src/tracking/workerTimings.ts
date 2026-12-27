import type { Delegate } from './handTracker';

const pairFields = ['pairSamples', 'pairEdge', 'pairExpired', 'pairCopyP95Ms', 'pairInferenceP50Ms',
  'pairInferenceP95Ms', 'pairOverheadP95Ms', 'pairTurnaroundP95Ms'] as const;
const fields = ['workerSamples', 'workerEdge', 'workerHands', 'workerDelegate',
  'copyP95Ms', 'roundTripP95Ms', 'inferenceP95Ms', 'overheadP95Ms', ...pairFields] as const;

function percentile(values: number[], fraction = 0.95) {
  return values.sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1].toFixed(2);
}

type Reply = { copy: number; roundTrip: number; inference: number; edge: number; paired: boolean; age: number };
const overhead = (s: Reply) => Math.max(0, s.roundTrip - s.inference);

/** Local debug counters only. No camera frames, hand coordinates or identities. */
export class WorkerTimings {
  private readonly samples: Reply[] = [];
  private nextUpdate = 0;

  constructor(private dataset: DOMStringMap | undefined, private readonly hands: number, private readonly delegate?: Delegate) {}

  static forDashboard(hands: number, delegate?: Delegate) {
    if (typeof location === 'undefined' || new URLSearchParams(location.search).get('debug') !== 'performance') return;
    return new WorkerTimings(undefined, hands, delegate);
  }

  record(copy: number, posted: number, end: number, inference: number, edge: number,
    paired = false, age = copy + (end - posted)) {
    // Only subtract timestamps from the same clock. Inference is a duration
    // measured in the worker and is already included in the round trip.
    const roundTrip = end - posted;
    if (![copy, roundTrip, inference, edge, age].every(value => Number.isFinite(value) && value >= 0)) return;
    this.samples.push({ copy, roundTrip, inference, edge, paired, age });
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
      copyP95Ms: percentile(this.samples.map(s => s.copy)),
      roundTripP95Ms: percentile(this.samples.map(s => s.roundTrip)),
      inferenceP95Ms: percentile(this.samples.map(s => s.inference)),
      overheadP95Ms: percentile(this.samples.map(overhead)),
    });
    if (this.delegate) this.dataset.workerDelegate = this.delegate;
    // Compare like-sized inputs only. Include expired raw pairs to avoid
    // dropping slow detections from the tail. Age ends before drawing.
    const pairs = this.samples.filter(s => s.paired && s.edge === edge);
    if (!pairs.length) {
      for (const field of pairFields) delete this.dataset[field];
      return;
    }
    Object.assign(this.dataset, {
      pairSamples: String(pairs.length),
      pairEdge: String(edge),
      pairExpired: String(pairs.filter(s => s.age > 250).length),
      pairCopyP95Ms: percentile(pairs.map(s => s.copy)),
      pairInferenceP50Ms: percentile(pairs.map(s => s.inference), 0.5),
      pairInferenceP95Ms: percentile(pairs.map(s => s.inference)),
      pairOverheadP95Ms: percentile(pairs.map(overhead)),
      pairTurnaroundP95Ms: percentile(pairs.map(s => s.age)),
    });
  }

  clear() {
    this.samples.length = 0;
    this.nextUpdate = 0;
    if (!this.dataset) return;
    for (const field of fields) delete this.dataset[field];
  }
}
