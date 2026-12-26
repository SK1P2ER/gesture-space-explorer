import { FrameMetrics } from './frameMetrics';
import type { PerformanceReading } from './dashboard';

type Counters = { autoReset: boolean; reset(): void; render: { calls: number; triangles: number } };

/** Only created by ?debug=performance. Counts submissions, not GPU completions. */
export class PresentationMonitor {
  private readonly frames = new FrameMetrics();
  private readonly hands = new FrameMetrics();
  private lastHand = -Infinity;
  private next = -Infinity;
  private stage = '';
  private active: Counters | null = null;
  private previousAuto = true;

  constructor(private readonly panel: { update(reading: PerformanceReading): void }) {}

  hand(now: number) {
    this.hands.record(now);
    this.lastHand = now;
  }

  stopHand() {
    this.hands.reset();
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
    if (drawn) this.frames.record(now);
    if (now < this.next || (info && !drawn)) return;
    this.next = now + 500;
    this.panel.update({
      ...this.frames.snapshot(), stage, quality, scale, paused: !info,
      calls: info?.render.calls ?? null, triangles: info?.render.triangles ?? null,
      handHz: now - this.lastHand < 1000 ? this.hands.snapshot().fps : null,
    });
  }
}
