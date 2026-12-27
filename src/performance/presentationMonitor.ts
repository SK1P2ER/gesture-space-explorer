import { GpuTimer } from '../ui/frameStats';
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
  private readonly gpuMs: number[] = [];
  private readonly renderMs: number[] = [];
  private gl?: WebGL2RenderingContext;
  private timer: GpuTimer | null = null;
  private startMs = 0;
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
    this.resetRender();
    this.stopHand();
    this.next = -Infinity;
  }

  private resetRender() {
    this.timer?.dispose();
    this.gl = undefined;
    this.timer = null;
    this.renderMs.length = this.gpuMs.length = 0;
  }

  begin(info: Counters, gl?: WebGL2RenderingContext) {
    if (gl !== this.gl) {
      this.resetRender();
      this.gl = gl;
      if (gl) this.timer = GpuTimer.create(gl);
    }
    // Only sample the scene, never nest the frame-stats timer.
    if (this.timer && this.presentations % 6 === 0) {
      for (const ms of this.timer.poll()) sample(this.gpuMs, ms);
      this.timer.begin();
    }
    this.startMs = performance.now();
    this.active = info;
    this.previousAuto = info.autoReset;
    info.autoReset = false;
    info.reset(); // accumulate all passes, including shadows and postprocessing
  }

  end(now: number, stage: string, quality: string, scale: number) {
    const info = this.active;
    this.active = null;
    if (info) this.timer?.end();
    if (!info && this.gl) this.resetRender();
    if (info) info.autoReset = this.previousAuto;
    if (stage !== this.stage) {
      this.stage = stage;
      this.frames.reset();
      this.next = -Infinity;
    }
    const drawn = !!info?.render.calls;
    if (drawn) {
      if (this.gl) sample(this.renderMs, now - this.startMs);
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
        sceneGpuP95Ms: p95(this.gpuMs), renderSubmitP95Ms: p95(this.renderMs),
        sceneTriangles: info?.render.triangles ?? null, sceneCalls: info?.render.calls ?? null,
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
