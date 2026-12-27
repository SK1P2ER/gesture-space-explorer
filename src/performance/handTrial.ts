export interface HandTrial {
  startMs: number;
  endMs: number;
  expected: 'left' | 'right' | 'both' | 'none';
  /** One discrete command. Omit for a neutral window. */
  expectedGesture?: string;
}

export interface HandTrialFrame {
  t: number;
  /** One entry per hand, including unknowns. Use the same perspective as expected. */
  labels: readonly string[];
}

export interface HandTrialAction {
  t: number;
  gesture: string;
}

const expectedLabels = { none: [], left: ['left'], right: ['right'], both: ['left', 'right'] } as const;

/**
 * Score an externally labelled [startMs, endMs) window. Frames use capture time,
 * actions use commit time on the same monotonic clock. Polling the same capture
 * repeatedly must not inflate the denominator. Only aggregate metrics leave here.
 */
export function scoreHandTrial(
  trial: HandTrial,
  frames: readonly HandTrialFrame[],
  actions: readonly HandTrialAction[] = [],
) {
  const { startMs, endMs, expected, expectedGesture } = trial;
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    throw new RangeError('Expected a finite positive trial interval');
  }
  const inside = ({ t }: { t: number }) => t >= startMs && t < endMs;
  const target = expectedLabels[expected];
  const sorted = frames.filter(inside).sort((a, b) => a.t - b.t);
  let samples = 0, countCorrect = 0, identityCorrect = 0, missing = 0, extra = 0;
  let previous = startMs, maxGapMs = 0, dropouts = 0, dropoutMs = 0, maxDropoutMs = 0;
  let firstCorrectMs: number | null = null;
  let dropoutStart: number | null = null;
  const closeDropout = (t: number) => {
    if (dropoutStart === null) return;
    const duration = t - dropoutStart;
    dropoutMs += duration;
    maxDropoutMs = Math.max(maxDropoutMs, duration);
    dropoutStart = null;
  };
  for (const { t, labels } of sorted) {
    if (samples && t === previous) continue;
    samples++;
    maxGapMs = Math.max(maxGapMs, t - previous);
    previous = t;
    // A dropout is a contiguous run of undercounts, including initial misses.
    // Missing telemetry alone is unknown and is exposed separately as maxGapMs.
    if (labels.length < target.length) {
      missing++;
      if (dropoutStart === null) {
        dropoutStart = t;
        dropouts++;
      }
      continue;
    }
    closeDropout(t);
    if (labels.length > target.length) {
      extra++;
      continue;
    }
    countCorrect++;
    const observed = labels.map(label => label.toLowerCase());
    if (target.every(label => observed.includes(label))) {
      identityCorrect++;
      firstCorrectMs ??= t - startMs;
    }
  }
  closeDropout(endMs);
  maxGapMs = Math.max(maxGapMs, endMs - previous);
  const events = actions.filter(inside);
  const matchedGestures = expectedGesture && events.some(a => a.gesture === expectedGesture) ? 1 : 0;
  return {
    startMs, endMs, expected, samples, countCorrect, identityCorrect, missing, extra,
    countAccuracy: samples ? countCorrect / samples : null,
    identityAccuracy: samples ? identityCorrect / samples : null,
    firstCorrectMs, dropouts, dropoutMs, maxDropoutMs, maxGapMs,
    matchedGestures, falseGestures: events.length - matchedGestures,
    missedGestures: expectedGesture && !matchedGestures ? 1 : 0,
  };
}
