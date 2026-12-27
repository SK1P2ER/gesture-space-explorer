import { noteSkeletonDraw } from '../tracking/handAudit';
import { AtlasLight } from './atlasLight';
import { redmiSkeletonTransition, mobileSkeletonTransition, skeletonTransition, steadySkeleton } from '../tracking/steadyHand';
import type { Config } from '../config';
import type { HandFrame } from '../tracking/types';
import type { Recorder } from './recorder';

// Same as HandLandmarker.HAND_CONNECTIONS, inlined so MediaPipe can be lazy-loaded.
const CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], // thumb
  [0, 5], [5, 6], [6, 7], [7, 8], // index
  [5, 9], [9, 10], [10, 11], [11, 12], // middle
  [9, 13], [13, 14], [14, 15], [15, 16], // ring
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20], // pinky + palm
];

// The camera preview (with hand skeleton) is always shown small in a corner:
// it tells users the camera is on and helps them keep their hand in frame.
// Debug mode adds stats, the recorder and live config tuning (lil-gui).
export class DebugOverlay {
  private root = document.querySelector<HTMLElement>('#preview')!;
  private canvas = document.querySelector<HTMLCanvasElement>('#preview canvas')!;
  private stats = document.querySelector<HTMLElement>('#debug-stats')!;
  private copyButton = document.querySelector<HTMLButtonElement>('#preview .debug-copy')!;
  private ctx = this.canvas.getContext('2d')!;

  private video = this.root.querySelector<HTMLVideoElement>('video')!;
  private light = new AtlasLight(this.video, document.querySelector<HTMLElement>('#status')!);
  private debug = false;
  /** The camera preview is up (tracking started); without it, ?debug shows the stats alone. */
  private cameraShown = false;
  private gui: { destroy(): void } | null = null;
  private resizedAt = -Infinity;
  private olderFrame: HandFrame | null = null;
  private rawFrame: HandFrame | null = null;
  private paintedAt = -Infinity;
  private lastFrame: HandFrame | null = null;
  private sampleSkeleton: ((now: number) => HandFrame) | null = null;
  private reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  private detectMs = 0;
  private paintId: number | null = null;
  private expiry: number | undefined;
  private previewSize?: { width: number; height: number };
  private detectTimes: number[] = [];
  private renderTimes: number[] = [];
  delegate = '—';
  /** Set by main each frame: what the gesture engine currently sees. */
  gestureInfo = '—';
  /** Set by main each frame: auto-quality's render resolution and the frame rate it holds. */
  resolutionInfo = '—';
  /** Set by main each frame: the Quality setting, and in Auto what it has learned. */
  tierInfo = '—';
  runtimeInfo = '';
  /** Recovered "can't happen" states, newest last; kept while debug is off so turning it on shows them. */
  readonly incidents: string[] = [];

  constructor(
    private readonly cfg: Config,
    private readonly recorder: Recorder,
    private readonly mobileLive: () => boolean = () => false,
    private readonly redmi = false,
  ) {
    if (redmi && typeof ResizeObserver !== 'undefined') {
      // Keep fractional CSS dimensions without flushing layout on every worker reply.
      new ResizeObserver(([entry]) => {
        this.previewSize = entry.contentRect;
      }).observe(this.canvas);
    }
    this.video.addEventListener('resize', () => {
      if (!this.cameraShown || !this.mobileLive() || !this.video.videoWidth || !this.video.videoHeight) return;
      this.resizedAt = performance.now();
      this.root.style.setProperty('--aspect', String(this.video.videoWidth / this.video.videoHeight));
      this.clearSkeleton();
    });
    this.copyButton.addEventListener('click', () => {
      void this.copyReport();
      this.copyButton.blur(); // keep Space / Enter for the scene
    });
  }

  /** The link and the debug lines as text, for pasting into a bug report. Nothing is sent anywhere. */
  reportText(): string {
    return [
      `Gesture Space Explorer v${__APP_VERSION__} · debug report · ${new Date().toISOString()}`,
      `link    ${location.href}`,
      `device  ${navigator.userAgent} · ${innerWidth}×${innerHeight} @ ${devicePixelRatio}x`,
      this.stats.textContent ?? '',
      this.runtimeInfo,
    ].join('\n');
  }

  /** 📋 Copy report: to the clipboard (local only); where that's refused, the text is selected to copy by hand. */
  private async copyReport() {
    const text = this.reportText();
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.cssText = 'position:fixed;inset:auto 0 0 0;height:40vh;z-index:100;font:11px monospace';
      document.body.append(area);
      area.select();
      try { copied = document.execCommand('copy'); } catch { /* left selected for a manual copy */ }
      if (copied) area.remove();
      else area.addEventListener('blur', () => area.remove(), { once: true });
    }
    this.copyButton.textContent = copied ? '✓ Copied' : 'Select and copy the text below';
    setTimeout(() => (this.copyButton.textContent = '📋 Copy report'), 2000);
  }

  get enabled() {
    return this.debug;
  }

  setDebug(on: boolean) {
    this.debug = on;
    this.root.classList.toggle('debug', on);
    this.syncVisibility();
    if (on && !this.gui) {
      // Loaded on demand so lil-gui stays out of the main bundle.
      void import('lil-gui').then(({ default: GUI }) => {
        if (!this.debug || this.gui) return;
        const gui = new GUI({ title: 'Config (live)', closeFolders: true });
        gui.close();
        addFolder(gui, 'gestures', this.cfg.gestures);
        addFolder(gui, 'smoothing', this.cfg.smoothing);
        addFolder(gui, 'render', this.cfg.render);
        addFolder(gui, 'keyboard', this.cfg.keyboard);
        this.gui = gui;
      });
    } else if (!on && this.gui) {
      this.gui.destroy();
      this.gui = null;
    }
  }

  /** Something the app recovered from (it is also logged to the console by whoever reports it). */
  report(message: string) {
    this.incidents.push(`${new Date().toISOString().slice(11, 19)} ${message}`);
    if (this.incidents.length > MAX_INCIDENTS) this.incidents.shift();
  }

  /** @param aspect camera width / height — the preview matches it exactly. */
  show(aspect: number) {
    this.root.style.setProperty('--aspect', String(aspect));
    this.cameraShown = true;
    this.syncVisibility();
  }

  /** The camera is off: no empty preview to suggest otherwise, and no hand left over from its last frame. */
  hide() {
    this.cameraShown = false;
    this.light.reset();
    this.resizedAt = -Infinity;
    this.clearSkeleton();
    this.syncVisibility();
  }

  private stopPainting() {
    if (this.paintId !== null) cancelAnimationFrame(this.paintId);
    this.paintId = null;
    if (this.expiry !== undefined) window.clearTimeout(this.expiry);
    this.expiry = undefined;
  }

  private clearSkeleton() {
    this.stopPainting();
    this.paintedAt = -Infinity;
    this.olderFrame = null;
    this.rawFrame = null;
    this.lastFrame = null;
    this.sampleSkeleton = null;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** Shown with the camera, or in debug mode without it (the stats and the Copy report button only). */
  private syncVisibility() {
    this.root.hidden = !this.cameraShown && !this.debug;
    this.root.classList.toggle('stats-only', this.debug && !this.cameraShown);
    // The Copy report button, and the Diagnostics button beside it when the page opened with ?debug.
    for (const button of this.root.querySelectorAll<HTMLElement>('.debug-copy, .debug-action')) button.hidden = !this.debug;
  }

  onFrame(frame: HandFrame, detectMs: number) {
    if (this.cameraShown) this.light.update(frame.t, frame.hands.length > 0);
    const now = performance.now();
    const mobile = this.cameraShown && this.mobileLive();
    // Drop a late worker result referencing pre-rotation video dimensions.
    if (mobile && frame.t < this.resizedAt) return;
    this.stopPainting();
    this.detectMs = detectMs;
    pushTime(this.detectTimes, frame.t);
    // A single missed reply may keep only the last visible pixels. Do not
    // retain a gesture, extend a loss, or extrapolate across reacquisition.
    const prior = this.rawFrame;
    if (mobile && this.redmi && !document.hidden && !this.reducedMotion.matches &&
        !frame.hands.length && detectMs > 0 && prior?.hands.length &&
        prior.t === this.paintedAt && prior.t < frame.t && frame.t <= now &&
        prior.hands.every(h => h.score >= .65)) {
      const grace = Math.min(115, prior.t + 350 - now);
      if (grace > 0) {
        this.rawFrame = null;
        this.olderFrame = null;
        this.lastFrame = null;
        this.sampleSkeleton = null;
        this.paintedAt = -Infinity;
        this.expiry = window.setTimeout(() => this.clearSkeleton(), grace);
        noteSkeletonDraw(frame.t, prior.hands.length, prior.t);
        return;
      }
    }
    if (this.animateSkeleton()) {
      const { target, sample } = mobile && this.redmi
        ? redmiSkeletonTransition(frame, this.rawFrame, now, this.olderFrame, this.lastFrame)
        : mobile ? mobileSkeletonTransition(frame, this.rawFrame, now, this.olderFrame)
        : skeletonTransition(frame, this.lastFrame, now);
      this.lastFrame = target;
      this.sampleSkeleton = sample;
    } else {
      this.sampleSkeleton = null;
      this.lastFrame = steadySkeleton(frame, this.lastFrame);
    }
    this.olderFrame = mobile && !this.reducedMotion.matches && frame.hands.length > 0 ? this.rawFrame : null;
    this.rawFrame = mobile ? frame : null;
    // First stroke stays on the detection tick. Never wait for a 3D presentation.
    this.draw(this.sampleSkeleton?.(now) ?? this.lastFrame);
    if (this.redmi && mobile && frame.hands.length) {
      // Clear stale poses even when the 3D loop has paused entirely.
      this.expiry = window.setTimeout(() => this.clearSkeleton(), Math.max(0, frame.t + 500 - now));
      if (this.sampleSkeleton) this.paintId = requestAnimationFrame(this.paintPreview);
    }
  }

  private animateSkeleton() {
    return this.cameraShown && !this.reducedMotion.matches &&
      (this.mobileLive() || document.body.classList.contains('atlas-open'));
  }

  private readonly paintPreview = () => {
    this.paintId = null;
    this.advanceSkeleton(performance.now());
    // Only residual motion needs a tick. Resting poses consume no animation frames.
    if (this.sampleSkeleton) this.paintId = requestAnimationFrame(this.paintPreview);
  };

  private advanceSkeleton(now: number) {
    if (this.rawFrame && now - this.rawFrame.t > 500) this.clearSkeleton();
    if (this.sampleSkeleton && this.lastFrame) {
      const frame = this.animateSkeleton() ? this.sampleSkeleton(now) : this.lastFrame;
      this.draw(frame);
      if (frame === this.lastFrame) this.sampleSkeleton = null;
    }
  }

  /** Call once per rendered frame. */
  onRender(now: number) {
    pushTime(this.renderTimes, now);
    if (!this.redmi || !this.rawFrame) this.advanceSkeleton(now);
    if (!this.debug) return;
    const hands = this.lastFrame?.hands ?? [];
    this.stats.textContent = [
      `render  ${fps(this.renderTimes)} fps`,
      `detect  ${fps(this.detectTimes)} fps · ${this.detectMs.toFixed(1)} ms · ${this.delegate}`,
      `hands   ${hands.length ? hands.map((h) => `${h.handedness[0]} ${h.score.toFixed(2)}`).join(', ') : '—'}`,
      `gesture ${this.gestureInfo}`,
      `res     ${this.resolutionInfo}`,
      `quality ${this.tierInfo}`,
      this.recorder.recording ? `● REC   ${this.recorder.frameCount} frames (R to stop)` : `R  record landmarks`,
      ...this.incidents.map((incident) => `⚠ ${incident}`),
    ].join('\n');
  }

  private draw(frame: HandFrame) {
    const { canvas, ctx } = this;
    const size = this.redmi && this.rawFrame ? this.previewSize : undefined;
    const w = Math.round((size?.width ?? canvas.clientWidth) * devicePixelRatio);
    const h = Math.round((size?.height ?? canvas.clientHeight) * devicePixelRatio);
    if (!w || !h) return;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    ctx.clearRect(0, 0, w, h);
    for (const hand of frame.hands) {
      const pts = hand.landmarks.map(([x, y]) => [x * w, y * h] as const);
      ctx.lineWidth = 2 * devicePixelRatio;
      ctx.strokeStyle = hand.handedness === 'Left' ? '#4fd1c5' : '#f6ad55';
      ctx.beginPath();
      for (const [start, end] of CONNECTIONS) {
        ctx.moveTo(...pts[start]);
        ctx.lineTo(...pts[end]);
      }
      ctx.stroke();
      ctx.fillStyle = '#fff';
      const radius = 2.5 * devicePixelRatio;
      ctx.beginPath();
      for (const [x, y] of pts) {
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    this.paintedAt = frame.t;
    noteSkeletonDraw(frame.t, frame.hands.length);
  }
}

function addFolder(gui: import('lil-gui').default, name: string, obj: Record<string, number>) {
  const folder = gui.addFolder(name);
  for (const key of Object.keys(obj)) folder.add(obj, key);
}

function pushTime(times: number[], t: number) {
  times.push(t);
  while (times.length && t - times[0] > 1000) times.shift();
}

const MAX_INCIDENTS = 5;

const fps = (times: number[]) => String(Math.max(0, times.length - 1)).padStart(3);
