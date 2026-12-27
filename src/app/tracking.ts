import { loadCode } from '../net/loadCode';
import { config } from '../config';
import type { GestureEngine } from '../gestures/engine';
import type { ExtraGestures } from '../gestures/extras';
import type { Intent, IntentBus } from '../intents';
import { cameraEvents } from '../performance/cameraEvents';
import { cameraErrorCode, startCamera, type CameraHandle } from '../tracking/camera';
import type { HandTracker } from '../tracking/handTracker';
import type { HandFrame } from '../tracking/types';
import type { DebugOverlay } from '../ui/debugOverlay';
import type { GestureHud } from '../ui/gestureHud';
import type { StringKey } from '../ui/i18n';
import type { Recorder } from '../ui/recorder';
import type { AppState } from './state';

export interface TrackingDeps {
  state: AppState;
  bus: IntentBus;
  gestures: GestureEngine;
  extras: ExtraGestures;
  overlay: DebugOverlay;
  recorder: Recorder;
  gestureHud: GestureHud;
  /** More gestures layered on the same observation (the launch countdown). */
  more: (t: number) => Intent[];
  /** Which of the engine's intents to pass on (Build mode drops its pinch-zoom: the pinch grabs there). */
  keep?: (intent: Intent) => boolean;
  /** The app's mode, stored with each recorded frame (so landings can be replayed). */
  frameMode: () => string;
  /** On-screen confirmation for a discrete gesture event (after it's applied), if any. */
  gestureMessage: (intent: Intent) => string | null;
  /** Enable the mobile live experiment only while its rendering policy applies. */
  mobileLive?: () => boolean;
  auditIntent?: (t: number, gesture: string) => void;
  timing?: (t:number,detectMs:number,processingMs:number,hands:number,intents:number)=>void;
  /** The camera stopped: anything half-observed outside the engine (a count, a held 👍) must not carry into the next session. */
  stopped?: () => void;
}

const STARTUP_TIMEOUT_MS = 20_000;
// A trickle of bytes or repeated retries must not keep a live preview open indefinitely.
const PREVIEW_START_LIMIT_MS = 120_000;
const sessions = new WeakMap<HTMLVideoElement, TrackingSession>();
let nextSessionId = 0;
/** The newest session, for a diagnostics snapshot taken while the camera is already on. */
let latest: TrackingSession | null = null;
cameraEvents.provideSnapshot(() => latest?.snapshot() ?? null);

/** Owns one camera/detector lifetime, including resources that arrive after cancellation. */
export class TrackingSession {
  readonly id = ++nextSessionId;
  readonly ready: Promise<void>;
  private readonly controller = new AbortController();
  private startupTimer: ReturnType<typeof setTimeout> | undefined;
  private previewLimit: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;
  private camera: CameraHandle | null = null;
  private tracker: HandTracker | null = null;
  private stopLoop: (() => void) | null = null;
  private readonly onPageHide = () => this.dispose();
  /** A hidden page holds no camera. Coming back reopens nothing: only 🖐 Turn on hand control starts a new session. */
  private readonly onVisibilityChange = () => {
    if (!document.hidden) return;
    if (!this.stopped) cameraEvents.emit({ type: 'hidden-handled', sessionId: this.id });
    this.dispose();
  };

  constructor(private readonly video: HTMLVideoElement, private readonly deps: TrackingDeps) {
    sessions.get(video)?.dispose();
    sessions.set(video, this);
    latest = this;
    cameraEvents.emit({ type: 'session-created', sessionId: this.id });
    deps.state.status = { kind: 'loading', progress: 0 };
    // startCamera releases a late stream if the permission request outlives this session.
    this.waitForStart();
    if (deps.mobileLive?.()) void this.checkPermission();
    window.addEventListener('pagehide', this.onPageHide);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.onVisibilityChange(); // a page opened in the background fires nothing until it shows, and must not ask for the camera before then
    this.ready = this.initialize();
  }

  private permission?: PermissionStatus;
  // Allow two extra 20 s windows only while the browser reports a pending
  // prompt and there is no stream. Never auto-restart after timeout or OFF.
  private promptWindows = 2;

  private async checkPermission() {
    try {
      const permission = await navigator.permissions.query({ name: 'camera' as PermissionName });
      if (this.current() && !this.camera) this.permission = permission;
    } catch {
      // No camera permission query support. Retain the normal startup limit.
    }
  }

  /** With the camera on, each download progress event renews the startup timer. */
  private waitForStart() {
    clearTimeout(this.startupTimer);
    this.startupTimer = setTimeout(() => {
      if (!this.current()) return;
      // A stream awaiting video.play() is already live even before startCamera resolves.
      if (!this.camera && !this.video.srcObject && this.permission?.state === 'prompt' && this.promptWindows > 0) {
        this.promptWindows--;
        this.waitForStart();
        return;
      }
      this.dispose(this.camera ? 'err.tracker' : 'err.camera-timeout');
    }, STARTUP_TIMEOUT_MS);
  }

  get cancelled() {
    return this.stopped;
  }

  private current() {
    return !this.stopped && sessions.get(this.video) === this;
  }

  /** For the debug diagnostics: this session and the tracks it holds now. */
  snapshot() {
    return { sessionId: this.id, stopped: this.stopped, status: this.deps.state.status.kind, tracks: this.camera ? this.camera.stream.getTracks() : [] };
  }

  dispose(reason: StringKey = 'err.disconnected') {
    if (this.stopped) return;
    this.permission = undefined;
    this.stopped = true; // invalidate callbacks before releasing anything
    clearTimeout(this.startupTimer);
    clearTimeout(this.previewLimit);
    window.removeEventListener('pagehide', this.onPageHide);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    for (const release of [
      () => this.stopLoop?.(),
      () => this.controller.abort(),
      () => this.camera?.dispose(),
      () => this.tracker?.dispose(),
    ]) {
      try { release(); } catch (e) { console.error('[tracking] cleanup', e); }
    }
    this.stopLoop = this.camera = this.tracker = null;
    const current = sessions.get(this.video) === this;
    if (current) {
      sessions.delete(this.video);
      this.deps.gestures.reset();
      this.deps.extras.reset();
      this.deps.overlay.hide();
      try { this.deps.stopped?.(); } catch (e) { console.error('[tracking] cleanup', e); }
      this.deps.state.status = { kind: 'keyboard', reason };
    }
    cameraEvents.emit({ type: 'session-disposed', sessionId: this.id, reason, current });
  }

  private async initialize() {
    const { video, deps, controller } = this;
    if (!this.current()) return; // stopped in the constructor: the page is hidden
    // Start both loads together; handle detector rejection immediately even while camera permission is pending.
    const trackerPromise = loadCode(() => import('../tracking/handTracker')).then(async ({ createHandTracker }) => {
      if (!this.current()) return null;
      const tracker = await createHandTracker(config.tracking, (p) => {
        if (!this.current() || deps.state.status.kind !== 'loading') return;
        deps.state.status = { kind: 'loading', progress: p };
        if (this.camera) this.waitForStart();
      }, controller.signal, deps.mobileLive);
      if (!this.current()) {
        tracker.dispose();
        return null;
      }
      this.tracker = tracker;
      if (!this.camera) deps.state.status = { kind: 'loading', progress: 1, waitingForCamera: true };
      return tracker;
    }).catch((e) => {
      if (this.current()) {
        console.error('[tracker]', e);
        this.dispose('err.tracker');
      }
      return null;
    });

    try {
      const camera = await startCamera(video, config.camera, () => this.dispose('err.disconnected'), controller.signal, this.id, deps.mobileLive?.());
      if (!this.current()) {
        camera.dispose();
        return;
      }
      this.permission = undefined;
      this.camera = camera;
      if (!this.tracker) {
        this.waitForStart();
        this.previewLimit = setTimeout(() => this.dispose('err.tracker'), PREVIEW_START_LIMIT_MS);
      }
    } catch (e) {
      if (this.current()) this.dispose(`err.${cameraErrorCode(e)}`);
      return;
    }

    const tracker = await trackerPromise;
    if (!this.current()) return;
    if (!this.camera.isLive()) {
      this.dispose('err.disconnected');
      return;
    }
    if (!tracker) return;
    try {
      const aspect = video.videoWidth / video.videoHeight || 4 / 3;
      deps.overlay.delegate = tracker.delegate;
      deps.overlay.show(aspect);
      const stop = tracker.run(video, (frame, ms) => {
        if (this.current() && deps.state.status.kind === 'tracking' && deps.state.status.delegate !== tracker.delegate) {
          deps.overlay.delegate = tracker.delegate;
          deps.state.status = { kind: 'tracking', delegate: tracker.delegate };
        }
        const currentAspect = deps.mobileLive?.() && video.videoWidth && video.videoHeight
          ? video.videoWidth / video.videoHeight : aspect;
        this.onFrame(frame, ms, currentAspect);
      }, (e) => {
        if (!this.current()) return;
        console.error('[tracker] detection keeps failing; switching to keyboard mode', e);
        this.dispose('err.tracking-stopped');
      });
      // A tracker can fail synchronously inside run(), before it returns its stop handle.
      if (!this.current()) { stop(); return; }
      this.stopLoop = stop;
      clearTimeout(this.startupTimer);
      clearTimeout(this.previewLimit);
      deps.state.status = { kind: 'tracking', delegate: tracker.delegate };
      cameraEvents.emit({ type: 'tracking-started', sessionId: this.id });
    } catch (e) {
      if (this.current()) {
        console.error('[tracker]', e);
        this.dispose('err.tracker');
      }
    }
  }

  private onFrame(frame: HandFrame, detectMs: number, aspect: number) {
    const started=performance.now();
    if (!this.current()) return;
    if (!this.camera?.isLive()) { this.dispose('err.disconnected'); return; }
    const { bus, gestures, extras, overlay, recorder, gestureHud, gestureMessage, more, frameMode, keep } = this.deps;
    overlay.onFrame(frame, detectMs);
    const mode = frameMode();
    recorder.push(frame, mode);
    const intents = gestures.update({
      t: frame.t, aspect, hands: frame.hands, reserveCountdown: mode === 'baseView' || mode === 'launch',
    }).filter((i) => keep?.(i) ?? true);
    intents.push(...extras.update({ t: frame.t, aspect, hands: frame.hands }, gestures));
    intents.push(...more(frame.t));
    for (const intent of intents) {
      if (!this.current()) return;
      this.deps.auditIntent?.(performance.now(), intent.type);
      bus.emit(intent);
      if (!this.current()) return;
      const message = gestureMessage(intent);
      if (message) gestureHud.flash(message);
    }
    if (!this.current()) return;
    const { pose, action, progress } = gestures.ui;
    overlay.gestureInfo = pose ? `${pose} → ${action ?? '—'}${progress ? ` ${Math.round(progress * 100)}%` : ''}` : '—';
    if (overlay.enabled) logGestureFrame(gestures, extras, intents);
    this.deps.timing?.(frame.t,detectMs,performance.now()-started,frame.hands.length,intents.length);
  }
}

/** Starts immediately and returns a handle so even pending startup can be disposed. */
export function startTracking(deps: TrackingDeps): TrackingSession {
  return new TrackingSession(document.querySelector<HTMLVideoElement>('#preview video')!, deps);
}

/** Debug mode (?debug=1 or D): one console line per tracked frame. */
function logGestureFrame(engine: GestureEngine, extras: ExtraGestures, intents: Intent[]) {
  const o = engine.lastObs;
  if (!o) {
    console.log('[gesture] no hand in control');
    return;
  }
  const f = o.fingers;
  const bit = (b: boolean) => (b ? '1' : '0');
  console.log(
    `[gesture] raw=${o.pose.padEnd(5)} stable=${(engine.ui.pose ?? '—').padEnd(5)} ` +
      `fingers T${bit(f.thumb)} I${bit(f.index)} M${bit(f.middle)} R${bit(f.ring)} P${bit(f.pinky)} ` +
      `ratios=${o.ratios.map((r) => r.toFixed(2)).join('/')} (ext>${config.gestures.extendedRatio}) ` +
      `pinch=${o.pinchRatio.toFixed(2)} action=${engine.ui.action ?? '—'} ` +
      `progress=${Math.round(engine.ui.progress * 100)}% extra=${extras.ui.action ?? '—'}${extras.ui.dialActive ? '(live)' : ''} ` +
      (intents.length ? ` → ${intents.map((i) => i.type).join(',')}` : ''),
  );
}
