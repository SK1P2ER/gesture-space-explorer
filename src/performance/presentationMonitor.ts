import { FrameMetrics } from './frameMetrics';
import type { PerformanceReading } from './dashboard';

type Counters = { autoReset: boolean; reset(): void; render: { calls: number; triangles: number } };

/** Only created by ?debug=performance. Counts submissions, not GPU completions. */
export class PresentationMonitor {
  private readonly frames = new FrameMetrics();
  private readonly hands = new FrameMetrics();
  // Debug only. Counters span resolution changes. Latencies never cross a pause.
  private presentations = 0;
  private handCallbacks = 0;
  private handsSeen = 0;
  private readonly detect: number[] = [];
  private readonly submit: number[] = [];
  private pendingStart: number | null = null;
  private lastHand = -Infinity;
  private next = -Infinity;
  private stage = '';
  private active: Counters | null = null;
  private previousAuto = true;

  constructor(private readonly panel: { update(reading: PerformanceReading): void }) {}

  hand(now: number, start?: number, detectMs?: number, count = 0) {
    this.handCallbacks++;
    if (count > 0) this.handsSeen++;
    this.pendingStart = start ?? null;
    if (detectMs !== undefined) sample(this.detect, detectMs);
    this.hands.record(now);
    this.lastHand = now;
  }

  stopHand() {
    this.hands.reset();
    this.pendingStart = null;
    this.detect.length = this.submit.length = 0;
    this.lastHand = -Infinity;
  }

  reset() {
    this.frames.reset();
    this.stopHand();
    this.next = -Infinity;
  }

  begin(info: Counters) {
    this.active = info;
    this.previousAuto = info.autoReset;
    info.autoReset = false;
    info.reset(); // accumulate all passes, including shadows and postprocessing
  }

  end(now: number, stage: string, quality: string, scale: number) {
    const info = this.active;
    this.active = null;
    if (info) info.autoReset = this.previousAuto;
    if (stage !== this.stage) {
      this.stage = stage;
      this.frames.reset();
      this.next = -Infinity;
    }
    const drawn = !!info?.render.calls;
    if (drawn) {
      this.presentations++;
      this.frames.record(now);
      if (this.pendingStart !== null) sample(this.submit, now - this.pendingStart);
    }
    this.pendingStart = null;
    if (now < this.next || (info && !drawn)) return;
    this.next = now + 500;
    const hand = now - this.lastHand < 1000 ? this.hands.snapshot() : null;
    this.panel.update({
      ...this.frames.snapshot(), stage, quality, scale, paused: !info,
      calls: info?.render.calls ?? null, triangles: info?.render.triangles ?? null,
      handHz: hand?.fps ?? null,
      counters: {
        sampleMs: now, presentations: this.presentations, handCallbacks: this.handCallbacks,
        handsSeen: this.handsSeen, handP95Ms: hand?.p95Ms ?? null,
        detectP95Ms: hand ? p95(this.detect) : null, submitP95Ms: hand ? p95(this.submit) : null,
      },
    });
  }
}

function sample(buffer: number[], value: number) {
  if (!Number.isFinite(value) || value < 0) return;
  if (buffer.length === 120) buffer.shift();
  buffer.push(value);
}

function p95(buffer: number[]) {
  return buffer.length ? [...buffer].sort((a, b) => a - b)[Math.ceil(buffer.length * 0.95) - 1] : null;
}
