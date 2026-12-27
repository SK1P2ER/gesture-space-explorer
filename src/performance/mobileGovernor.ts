import type { QualitySetting } from '../quality';

/** Baseline switch for matched device trials. Never override an explicit user tier. */
export function useMobileGovernor(mobile: boolean, setting: QualitySetting, params: URLSearchParams) {
  return mobile && setting === 'auto' && params.get('mobilePerf') !== 'off';
}

/**
 * Mobile Auto only. Profiles scale the existing detail tier, never select assets.
 * Frame intervals come from every animation callback, including skipped draws.
 * Pacing gates presentation only. It must never gate input, simulation or capture.
 */
const steps = [
  { tier: 'economy', scale: 0.65, fps: 30 },
  { tier: 'economy', scale: 0.75, fps: 30 },
  { tier: 'balanced', scale: 0.85, fps: 60 },
  { tier: 'high', scale: 1, fps: 60 },
] as const;

const WINDOW_MS = 1000;
const AFTER_STEP_MS = 1500;
const RECOVERY_WINDOWS = 5;
const SLOW_WINDOWS = 2;
const STALL_MS = 250;

export class MobileGovernor {
  /** Raw animation interval for AutoTier. A 120 Hz screen need not sustain 120 renders. */
  readonly targetMs = 1000 / 60;
  private step = steps.length - 1;
  private elapsed = 0;
  private frames = 0;
  private slow = 0;
  private fast = 0;
  private settleMs = 0;
  private sinceUpgrade = Infinity;
  private recoveryDelay = 0;
  private nextDraw = -Infinity;
  private lastTick = -Infinity;

  private reserve = false;
  private redmiSolar = false;
  private inferenceLimited = false;
  private solarCpu = false;
  private inferenceStreak = 0;
  private releaseAt = -Infinity;
  private readonly handScale: TrackingResolution;

  constructor(private readonly balancePairs = false, private readonly solarAuto = false) {
    this.handScale = new TrackingResolution(balancePairs);
  }

  /** Keep a separate, reversible GPU budget for inference. Don't let the
   * cheaper frames train the ordinary governor or penalize camera-off use.
   * Leave some margin for missed presentation slots on a 60 Hz display. */
  get handLimited() { return this.reserve; }
  // Each decorative rock costs 20 triangles even when outside the view.
  get handBelts() {
    return this.redmiSolar ? { asteroids: 160, kuiper: 40 } : { asteroids: 500, kuiper: 120 };
  }
  get scale() { return this.reserve ? this.handScale.scale : steps[this.step].scale; }
  get targetFps() {
    if (this.inferenceLimited) {
      // The solar CPU worker can be slower than 15 Hz without saturating rendering.
      // Spend spare slots only after a healthy window, never while results are stale.
      if (this.solarCpu && this.step > 0 && this.handScale.solarRoom) return 36;
      // CPU inference can exceed 67 ms without saturating the GPU. Only
      // spend spare slots at the existing live resolution, never below tier 1.
      if (!this.step || !this.handScale.cpuRoom) return 30;
      return this.balancePairs ? 36 : 38;
    }
    return this.reserve && this.step > 0 ? 36 : steps[this.step].fps;
  }
  get tier() { return this.reserve ? 'economy' : steps[this.step].tier; }

  /** Leave GPU time for the detector when it misses the 15 Hz budget.
   * Use actual detection cost, not callback spacing (idle sampling can
   * intentionally be slower). Require sustained headroom before recovery. */
  noteInference(detectMs: number, resultMs = detectMs, cpuPair = false, cpu = false) {
    if (!this.redmiSolar) return;
    this.solarCpu = this.solarAuto && cpu;
    this.handScale.observe(resultMs, cpuPair);
    const valid = Number.isFinite(detectMs) && detectMs > 0;
    const change = this.inferenceLimited ? detectMs < 1000 / 20 : detectMs > 1000 / 15;
    this.inferenceStreak = valid && change ? this.inferenceStreak + 1 : 0;
    if (this.inferenceStreak >= (this.inferenceLimited ? 10 : 3)) {
      this.inferenceLimited = !this.inferenceLimited;
      this.inferenceStreak = 0;
    }
  }

  reserveForHands(active: boolean, headroom: boolean, now: number, redmiSolar = false) {
    if (active && !headroom) this.releaseAt = now + 2000;
    if (!active) this.releaseAt = -Infinity;
    const limited = active && now < this.releaseAt;
    const trim = limited && redmiSolar;
    if (limited === this.reserve && trim === this.redmiSolar) return false;
    this.handScale.reset();
    this.redmiSolar = trim;
    this.reserve = limited;
    this.resetTiming();
    return true;
  }
  get reducedEffects() { return this.tier !== 'high'; }

  /** A new tier or a photo starts at the full resolution of the active quality profile. */
  reset() {
    this.reserve = this.redmiSolar = false;
    this.handScale.reset();
    this.releaseAt = -Infinity;
    this.step = steps.length - 1;
    this.recoveryDelay = this.settleMs = 0;
    this.sinceUpgrade = Infinity;
    this.resetTiming();
  }

  /** Keep the current resolution across pauses. Never treat hidden time as load or recovery. */
  resetTiming() {
    this.handScale.resetWindow();
    this.elapsed = this.frames = this.slow = this.fast = 0;
    this.nextDraw = this.lastTick = -Infinity;
    this.inferenceLimited = false;
    this.inferenceStreak = 0;
  }

  /** Return true only when the render target needs resizing. */
  frame(dtMs: number): boolean {
    if (this.reserve) return this.redmiSolar && this.handScale.frame(dtMs);
    if (!(dtMs > 0) || dtMs > STALL_MS) {
      this.resetTiming();
      return false;
    }
    this.sinceUpgrade += dtMs;
    this.recoveryDelay = Math.max(0, this.recoveryDelay - dtMs);
    if (this.settleMs > 0) {
      this.settleMs -= dtMs;
      return false;
    }
    this.elapsed += dtMs;
    this.frames++;
    if (this.elapsed < WINDOW_MS) return false;

    const fps = 1000 * this.frames / this.elapsed;
    this.elapsed = this.frames = 0;
    // Separate boundaries avoid bouncing at the transition. A steady 30 Hz
    // display can regain the normal economy scale without needing 60 Hz.
    const slowBelow = this.step === 3 ? 50 : this.step === 2 ? 42 : 26;
    const fastAbove = this.step === 0 ? 29 : 56;
    this.slow = fps < slowBelow ? this.slow + 1 : 0;
    this.fast = fps >= fastAbove && !this.recoveryDelay ? this.fast + 1 : 0;
    if (this.step > 0 && this.slow >= SLOW_WINDOWS) {
      // A trial that immediately overloaded the device should not repeat every few seconds.
      if (this.sinceUpgrade < 7000) this.recoveryDelay = 20_000;
      this.step--;
    } else if (this.step < steps.length - 1 && this.fast >= RECOVERY_WINDOWS) {
      this.sinceUpgrade = 0;
      this.step++;
    } else return false;

    this.settleMs = AFTER_STEP_MS;
    this.resetTiming();
    return true;
  }

  /** Carry fractional vsync error (e.g. 90 Hz to 60 fps), discard missed slots after a stall. */
  shouldDraw(nowMs: number, force = false, freshHand = false): boolean {
    if (!Number.isFinite(nowMs)) return force;
    const period = 1000 / this.targetFps;
    // When inference is slow, a 25 ms tick alone must not override the
    // 30 Hz budget. Always submit fresh hands and keep scarce slots.
    const scarce = this.inferenceLimited ? period - 0.5 : 1000 / 45;
    const priority = this.redmiSolar && (freshHand || nowMs - this.lastTick >= scarce);
    // A late vsync is still a usable slot. Re-anchoring on every
    // 33–40 ms tick throws away the accumulated fraction and skips
    // the next slightly early tick even when the display averages 30 Hz.
    const restart = force || (priority && (!this.inferenceLimited || freshHand || nowMs < this.nextDraw))
      || nowMs < this.lastTick || nowMs - this.nextDraw >= period;
    this.lastTick = nowMs;
    if (!restart && !priority && nowMs + 0.5 < this.nextDraw) return false;
    // A fresh CPU pair can pull the next slot forward. Charge it to the
    // existing cadence so that a stream of early replies cannot add work
    // on top of the paired budget. Keep explicit renders and stalls separate.
    const pacedPair = this.balancePairs && this.inferenceLimited && this.handScale.cpuRoom
      && this.step > 0 && freshHand && !force && Math.abs(this.nextDraw - nowMs) < period;
    this.nextDraw = (restart && !pacedPair ? nowMs : this.nextDraw) + period;
    if (this.redmiSolar && !force) this.handScale.draws++;
    return true;
  }
}

/** One small step (+16% pixels) inside the Redmi tracking reserve. Count
 * actual draw decisions, excluding forced frames. Raw rAF rate can be twice
 * the presentation rate. Never treat gaps between held poses as GPU cost. */
class TrackingResolution {
  draws = 0;
  scale: number = steps[0].scale;
  private ms = 0;
  private samples = 0;
  private total = 0;
  private late = 0;
  private healthy = 0;
  private cooldown = 0;
  private ticks = 0;
  private pairs = 0;
  private silence = 0;
  cpuRoom = false;
  solarRoom = false;
  private strained = 0;

  constructor(private readonly balancePairs: boolean) {}

  resetWindow() {
    this.solarRoom = this.cpuRoom = false;
    this.ticks = this.pairs = this.silence = this.strained = 0;
    this.ms = this.draws = this.samples = this.total = this.late = this.healthy = 0;
  }

  reset() {
    this.resetWindow();
    this.scale = steps[0].scale;
    this.cooldown = 0;
  }

  observe(resultMs: number, cpuPair: boolean) {
    if (!(resultMs > 0) || !Number.isFinite(resultMs)) resultMs = STALL_MS;
    this.silence = 0;
    // Two near-deadline results signal sustained pressure even with
    // spare display callbacks. A lone outlier still has the 190 ms guard.
    this.strained = this.balancePairs && cpuPair && resultMs > 175 ? this.strained + 1 : 0;
    if (cpuPair && resultMs <= 190 && this.strained < 2) this.pairs++;
    else {
      this.pairs = 0;
      this.cpuRoom = false;
    }
    this.samples++;
    this.total += resultMs;
    if (resultMs > 120) {
      this.late++;
      this.solarRoom = false;
    }
  }

  frame(dtMs: number) {
    if (!(dtMs > 0) || dtMs > STALL_MS) {
      this.resetWindow();
      return this.shed();
    }
    this.cooldown = Math.max(0, this.cooldown - dtMs);
    if (this.late >= 2 && this.shed()) {
      this.resetWindow();
      return true;
    }
    this.ticks++;
    this.silence += dtMs;
    if (this.silence > 250) {
      this.solarRoom = this.cpuRoom = false;
      this.pairs = this.strained = 0;
    }
    this.ms += dtMs;
    if (this.ms < WINDOW_MS) return false;
    const fps = this.draws * 1000 / this.ms;
    // A full second of spare callback capacity, actual presentations and
    // fresh pairs. Hysteresis keeps a small dip from toggling the cadence.
    const tickHz = this.ticks * 1000 / this.ms;
    this.cpuRoom = tickHz >= (this.cpuRoom ? 36 : 42) && fps >= 29
      && this.pairs >= 4 && this.silence <= 250;
    this.ticks = this.pairs = 0;
    const mean = this.samples ? this.total / this.samples : Infinity;
    const good = fps >= 29 && this.samples >= 5 && mean <= 92 && this.late === 0;
    this.solarRoom = good && tickHz >= 48 && this.silence <= 250;
    const pressure = fps < 28 || this.samples < 4 || mean > 105;
    this.ms = this.draws = this.samples = this.total = this.late = 0;
    this.healthy = good && !this.cooldown ? this.healthy + 1 : 0;
    if (pressure) return this.shed();
    if (this.healthy < RECOVERY_WINDOWS || this.scale > steps[0].scale) return false;
    this.scale = 0.70;
    return true;
  }

  private shed() {
    if (this.scale === steps[0].scale) return false;
    this.scale = steps[0].scale;
    this.cooldown = 20_000;
    return true;
  }
}
