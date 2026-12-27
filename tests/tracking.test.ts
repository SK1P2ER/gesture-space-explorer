import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startTracking, type TrackingDeps, type TrackingSession } from '../src/app/tracking';
import { createState } from '../src/app/state';
import { config } from '../src/config';
import { CountdownGesture } from '../src/gestures/countdown';
import { HANDS, place } from './helpers/hands';
import { GestureEngine } from '../src/gestures/engine';
import { ExtraGestures } from '../src/gestures/extras';
import { keyToIntent } from '../src/input/keyboard';
import { createIntentBus, type Intent } from '../src/intents';
import { cameraEvents, type CameraEvent } from '../src/performance/cameraEvents';
import { createHandTracker, type HandTracker } from '../src/tracking/handTracker';
import type { HandFrame } from '../src/tracking/types';
import { Recorder } from '../src/ui/recorder';
import { deferred, FakeStream, FakeVideo } from './helpers/media';

vi.mock('../src/tracking/handTracker', () => ({ createHandTracker: vi.fn() }));
const create = vi.mocked(createHandTracker);
const sessions: TrackingSession[] = [];
const FRAME: HandFrame = { t: 1000, hands: [] };
let stream: FakeStream;
let video: FakeVideo;
let getUserMedia: ReturnType<typeof vi.fn>;
let page: EventTarget & { hidden: boolean };
let deps: TrackingDeps;

function detector() {
  let frame: Parameters<HandTracker['run']>[1] = () => {};
  let fatal: Parameters<HandTracker['run']>[2] = () => {};
  const stop = vi.fn();
  const task = {
    delegate: 'GPU' as const,
    dispose: vi.fn(),
    run: vi.fn<HandTracker['run']>((_video, onFrame, onFatal) => {
      frame = onFrame;
      fatal = onFatal;
      return stop;
    }),
    stop,
    emit: (sample = FRAME) => frame(sample, 2),
    fail: () => fatal(new Error('Terminal detection error')),
  };
  return task;
}

beforeEach(() => {
  vi.clearAllMocks();
  create.mockReset();
  stream = new FakeStream();
  video = new FakeVideo();
  getUserMedia = vi.fn().mockResolvedValue(stream.media);
  const windowTarget = Object.assign(new EventTarget(), { isSecureContext: true });
  vi.stubGlobal('window', windowTarget);
  vi.stubGlobal('navigator', { userAgent: 'Node test', maxTouchPoints: 0, mediaDevices: { getUserMedia } });
  page = Object.assign(new EventTarget(), { hidden: false, querySelector: () => video.element });
  vi.stubGlobal('document', page);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  deps = {
    state: createState(), bus: createIntentBus(),
    gestures: new GestureEngine(config.gestures, config.smoothing, () => null),
    extras: new ExtraGestures(config.gestures, config.smoothing),
    overlay: { delegate: '', show: vi.fn(), hide: vi.fn(), onFrame: vi.fn(), enabled: false } as unknown as TrackingDeps['overlay'],
    recorder: new Recorder(),
    gestureHud: { flash: vi.fn() } as unknown as TrackingDeps['gestureHud'],
    more: () => [], frameMode: () => 'focus', gestureMessage: () => null,
  };
});
afterEach(() => {
  for (const session of sessions.splice(0)) session.dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function start() {
  const session = startTracking(deps);
  sessions.push(session);
  return session;
}
async function pendingStartup() {
  const pending = deferred<HandTracker>();
  create.mockReturnValueOnce(pending.promise);
  const session = start();
  await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(video.play).toHaveBeenCalledTimes(1));
  return { pending, session };
}
function expectCameraReleased() {
  for (const track of stream.tracks) {
    expect(track.readyState).toBe('ended');
    expect(track.stop).toHaveBeenCalledTimes(1);
  }
  expect(video.srcObject).toBeNull();
}

describe('launch countdown and navigation share one observation', () => {
  // A recorded V with the ring tip extended is both a lenient V and count 3.
  // Replay both swipes through tracking, including the layered countdown and bus.
  async function replay(mode: string, direction: number, three: boolean | number[], duration = 600) {
    const task = detector();
    create.mockResolvedValueOnce(task);
    const countdown = new CountdownGesture();
    deps.frameMode = () => mode;
    deps.more = t => mode === 'baseView' ? countdown.update(t, deps.gestures.lastObs?.fingers ?? null) : [];
    const intents: Intent[] = [];
    deps.bus.on(i => intents.push(i));
    await start().ready;
    for (let t = 0; t <= duration; t += 50) {
      const hand = place(HANDS.v, { dx: direction * (Math.min(t, 250) / 250 - 0.5) * 0.36 });
      if (Array.isArray(three) ? three.includes(t) : three) {
        const [wx, wy] = hand.landmarks[0];
        const [px, py, z] = hand.landmarks[14];
        hand.landmarks[16] = [wx + 1.3 * (px - wx), wy + 1.3 * (py - wy), z];
      }
      task.emit({ t, hands: [hand] });
    }
    return intents;
  }

  it.each([-1, 0, 1])('only starts a countdown when holding three fingers (direction %i)', async direction => {
    expect(await replay('baseView', direction, true)).toEqual([{ type: 'countdown', n: 3 }]);
  });

  it.each([[-1, 'prev'], [1, 'next']] as const)('keeps ordinary two-finger base swipes (%i)', async (direction, type) => {
    expect(await replay('baseView', direction, false)).toEqual([{ type }]);
  });

  it.each([1, 2, 3])('does not rearm a held V when %i frames read as three', async (frames) => {
    const noise = [1000, 1050, 1100].slice(0, frames);
    expect(await replay('baseView', 0, noise, 2000)).toEqual([{ type: 'next' }]);
  });

  it('preserves a swipe across a single three-finger frame', async () => {
    expect(await replay('baseView', -1, [100])).toEqual([{ type: 'prev' }]);
  });

  it('keeps a stable palm when one frame misses the little finger', () => {
    for (let t = 0; t < 1200; t += 50) {
      const hand = place(HANDS.palm);
      if (t === 600) {
        const [wx, wy] = hand.landmarks[0];
        const [px, py, z] = hand.landmarks[18];
        hand.landmarks[20] = [wx + 0.8 * (px - wx), wy + 0.8 * (py - wy), z];
      }
      deps.gestures.update({ t, aspect: 4 / 3, hands: [hand], reserveCountdown: true });
      expect(deps.gestures.ui.pose).toBe('palm');
    }
  });

  it('keeps the relaxed V outside the launch context', async () => {
    expect(await replay('focus', 1, true)).toEqual([{ type: 'next' }]);
  });
});

describe('tracking session lifecycle and cancellation', () => {
  describe('mobile permission grace', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      deps.mobileLive = () => true;
      Object.assign(navigator, { permissions: { query: async () => ({ state: 'prompt' }) } });
      create.mockResolvedValueOnce(detector());
    });
    afterEach(() => { vi.useRealTimers(); });

    it('starts after a slow Allow without another request', async () => {
      const pending = deferred<MediaStream>();
      getUserMedia.mockReturnValueOnce(pending.promise);
      const session = start();
      await vi.advanceTimersByTimeAsync(45_000);
      expect(deps.state.status.kind).toBe('loading');
      pending.resolve(stream.media);
      await session.ready;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(deps.state.status.kind).toBe('tracking');
      expect(getUserMedia).toHaveBeenCalledTimes(1);
    });

    it.each(['timeout', 'off', 'hidden'])('discards a late Allow after %s during grace', async (action) => {
      const pending = deferred<MediaStream>();
      getUserMedia.mockReturnValueOnce(pending.promise);
      const session = start();
      await vi.advanceTimersByTimeAsync(59_999);
      expect(session.cancelled).toBe(false);
      if (action === 'off') session.dispose('handControlOff');
      if (action === 'hidden') {
        page.hidden = true;
        page.dispatchEvent(new Event('visibilitychange'));
      }
      await vi.advanceTimersByTimeAsync(1);
      const reason = action === 'timeout' ? 'err.camera-timeout' : action === 'off' ? 'handControlOff' : 'err.disconnected';
      expect(deps.state.status).toEqual({ kind: 'keyboard', reason });
      pending.resolve(stream.media);
      await session.ready;
      expect(stream.tracks[0].stop).toHaveBeenCalledTimes(1);
      expect(video.srcObject).toBeNull();
      expect(getUserMedia).toHaveBeenCalledTimes(1);
    });

    it('never extends a stalled live video even if the browser still reports prompt', async () => {
      video.play.mockReturnValueOnce(new Promise(() => {}));
      start();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.camera-timeout' });
      expectCameraReleased();
    });
  });

  it('recovers from an unanswered camera request and discards a late stream after retry', async () => {
    const pending = deferred<MediaStream>();
    getUserMedia.mockReturnValueOnce(pending.promise);
    const oldTracker = detector();
    create.mockResolvedValueOnce(oldTracker);

    vi.useFakeTimers();
    try {
      const original = start();
      await vi.advanceTimersByTimeAsync(0);
      expect(deps.state.status).toEqual({ kind: 'loading', progress: 1, waitingForCamera: true });
      await vi.advanceTimersByTimeAsync(20_000);
      expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.camera-timeout' });
      expect(original.cancelled).toBe(true);
      expect(oldTracker.dispose).toHaveBeenCalledTimes(1);

      const retryTracker = detector();
      create.mockResolvedValueOnce(retryTracker);
      const retry = start();
      await retry.ready;
      const late = new FakeStream();
      pending.resolve(late.media);
      await original.ready;

      for (const track of late.tracks) expect(track.stop).toHaveBeenCalledTimes(1);
      expect(video.srcObject).toBe(stream.media);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(deps.state.status).toEqual({ kind: 'tracking', delegate: 'GPU' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for a slow download as long as it moves, then gives up 20 s after it stops', async () => {
    let progress!: (fraction: number) => void;
    create.mockImplementationOnce((_, onProgress) => { progress = onProgress; return new Promise(() => {}); });
    vi.useFakeTimers();
    try {
      start();
      for (let i = 1; i <= 4; i++) { await vi.advanceTimersByTimeAsync(15_000); progress(i / 5); }
      expect(deps.state.status).toEqual({ kind: 'loading', progress: .8 });
      await vi.advanceTimersByTimeAsync(19_999); expect(deps.state.status.kind).toBe('loading');
      await vi.advanceTimersByTimeAsync(1);
      expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.tracker' });
      expectCameraReleased();
    } finally {
      vi.useRealTimers();
    }
  });

  it('releases a preview after two minutes even if tracker retries keep reporting progress', async () => {
    const pending = deferred<HandTracker>();
    create.mockReturnValueOnce(pending.promise);
    vi.useFakeTimers();
    try {
      const session = start();
      await vi.advanceTimersByTimeAsync(0);
      const [, progress, signal] = create.mock.calls[0];
      for (let i = 1; i <= 7; i++) { await vi.advanceTimersByTimeAsync(15_000); progress(i / 10); }
      await vi.advanceTimersByTimeAsync(14_999);
      expect(deps.state.status.kind).toBe('loading');
      await vi.advanceTimersByTimeAsync(1);
      expectCameraReleased();
      expect(signal?.aborted).toBe(true);
      expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.tracker' });
      const late = detector();
      pending.resolve(late);
      await session.ready;
      expect(late.dispose).toHaveBeenCalledTimes(1);
      expect(late.run).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('clears the preview deadline when tracking starts', async () => {
    const pending = deferred<HandTracker>();
    create.mockReturnValueOnce(pending.promise);
    vi.useFakeTimers();
    try {
      const session = start();
      await vi.advanceTimersByTimeAsync(1000);
      pending.resolve(detector());
      await session.ready;
      await vi.advanceTimersByTimeAsync(120_000);
      expect(deps.state.status.kind).toBe('tracking');
      expect(stream.tracks[0].stop).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('does not wait longer for the camera because the download moves', async () => {
    let progress!: (fraction: number) => void;
    getUserMedia.mockReturnValueOnce(new Promise(() => {}));
    create.mockImplementationOnce((_, onProgress) => { progress = onProgress; return new Promise(() => {}); });
    vi.useFakeTimers();
    try {
      start();
      await vi.advanceTimersByTimeAsync(15_000); progress(.5);
      await vi.advanceTimersByTimeAsync(5000);
      expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.camera-timeout' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('releases a running preview when the detector never finishes starting', async () => {
    const pending = deferred<HandTracker>();
    create.mockReturnValueOnce(pending.promise);
    vi.useFakeTimers();
    try {
      const session = start();
      await vi.advanceTimersByTimeAsync(0);
      expect(video.srcObject).toBe(stream.media);
      await vi.advanceTimersByTimeAsync(20_000);
      expectCameraReleased();
      expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.tracker' });
      const late = detector();
      pending.resolve(late);
      await session.ready;
      expect(late.run).not.toHaveBeenCalled();
      expect(late.dispose).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
  it('releases the camera on model rejection, preserves keyboard fallback, and leaves intent dispatch usable', async () => {
    const { pending, session } = await pendingStartup();
    const update = vi.spyOn(deps.gestures, 'update');
    pending.reject(new Error('Model HTTP 503'));
    await expect(session.ready).resolves.toBeUndefined();
    expect(session.cancelled).toBe(true);
    expectCameraReleased();
    expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.tracker' });
    expect(update).not.toHaveBeenCalled();
    const listener = vi.fn();
    deps.bus.on(listener);
    deps.bus.emit(keyToIntent('ArrowRight', config.keyboard)!);
    expect(listener).toHaveBeenCalledWith({ type: 'next' });
  });

  it('cancels immediately on disconnect during model startup and disposes late success', async () => {
    const { pending, session } = await pendingStartup();
    const task = detector();
    stream.tracks[0].end();
    expect(session.cancelled).toBe(true);
    expectCameraReleased();
    expect(create.mock.calls[0][2]?.aborted).toBe(true);
    pending.resolve(task);
    await session.ready;
    expect(task.dispose).toHaveBeenCalledTimes(1);
    expect(task.run).not.toHaveBeenCalled();
    expect(deps.overlay.show).not.toHaveBeenCalled();
    expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.disconnected' });
    create.mock.calls[0][1](0.9); // stale model progress must not overwrite fallback
    expect(deps.state.status.kind).toBe('keyboard');
  });

  it('handles late initialization rejection without replacing the disconnect reason', async () => {
    const { pending, session } = await pendingStartup();
    stream.tracks[0].end();
    pending.reject(new Error('Late model rejection'));
    await expect(session.ready).resolves.toBeUndefined();
    expectCameraReleased();
    expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.disconnected' });
  });

  it('checks ended tracks before activation even if stop() emitted no ended event', async () => {
    const { pending, session } = await pendingStartup();
    const task = detector();
    stream.tracks[0].stop();
    pending.resolve(task);
    await session.ready;
    expect(video.srcObject).toBeNull();
    expect(task.dispose).toHaveBeenCalledTimes(1);
    expect(task.run).not.toHaveBeenCalled();
    expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.disconnected' });
  });

  it('starts normal GPU tracking and processes gestures through the existing bus', async () => {
    const task = detector();
    create.mockResolvedValueOnce(task);
    const session = start();
    await session.ready;
    expect(session.cancelled).toBe(false);
    expect(deps.state.status).toEqual({ kind: 'tracking', delegate: 'GPU' });
    expect(video.srcObject).toBe(stream.media);
    expect(deps.overlay.show).toHaveBeenCalledWith(4 / 3);
    const listener = vi.fn();
    deps.bus.on(listener);
    vi.spyOn(deps.gestures, 'update').mockReturnValueOnce([{ type: 'togglePause' }]);
    task.emit();
    expect(listener).toHaveBeenCalledWith({ type: 'togglePause' });
    expect(deps.overlay.onFrame).toHaveBeenCalledWith(FRAME, 2);
    expect(task.dispose).not.toHaveBeenCalled();
  });

  it('disposes the loop, camera, detector and page listener exactly once', async () => {
    const task = detector();
    create.mockResolvedValueOnce(task);
    const reset = vi.spyOn(deps.gestures, 'reset');
    const remove = vi.spyOn(window, 'removeEventListener');
    const session = start();
    await session.ready;
    session.dispose();
    session.dispose();
    window.dispatchEvent(new Event('pagehide'));
    expectCameraReleased();
    expect(task.stop).toHaveBeenCalledTimes(1);
    expect(task.dispose).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith('pagehide', expect.any(Function));
    const update = vi.spyOn(deps.gestures, 'update');
    task.emit();
    task.fail();
    expect(update).not.toHaveBeenCalled();
    expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.disconnected' });
  });

  it('releases all resources and falls back once on terminal runtime failure', async () => {
    const task = detector();
    create.mockResolvedValueOnce(task);
    const session = start();
    await session.ready;
    task.fail();
    task.fail();
    expectCameraReleased();
    expect(task.stop).toHaveBeenCalledTimes(1);
    expect(task.dispose).toHaveBeenCalledTimes(1);
    expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.tracking-stopped' });
  });

  it('stops emitting intents and confirmations if an intent listener cancels the session', async () => {
    const task = detector();
    create.mockResolvedValueOnce(task);
    const session = start();
    await session.ready;
    vi.spyOn(deps.gestures, 'update').mockReturnValueOnce([{ type: 'togglePause' }, { type: 'next' }]);
    deps.gestureMessage = () => 'Must not appear after cancellation';
    const listener = vi.fn(() => session.dispose());
    deps.bus.on(listener);
    task.emit();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(deps.gestureHud.flash).not.toHaveBeenCalled();
    expectCameraReleased();
    expect(task.dispose).toHaveBeenCalledTimes(1);
  });

  it('handles a synchronous runtime failure before run returns its stop callback', async () => {
    const task = detector();
    task.run.mockImplementationOnce((_video, _frame, fatal) => {
      fatal(new Error('Synchronous detector failure'));
      return task.stop;
    });
    create.mockResolvedValueOnce(task);
    await start().ready;
    expectCameraReleased();
    expect(task.stop).toHaveBeenCalledTimes(1);
    expect(task.dispose).toHaveBeenCalledTimes(1);
    expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.tracking-stopped' });
  });

  it('cleans up if starting the inference loop throws', async () => {
    const task = detector();
    task.run.mockImplementationOnce(() => { throw new Error('Loop setup failed'); });
    create.mockResolvedValueOnce(task);
    await expect(start().ready).resolves.toBeUndefined();
    expectCameraReleased();
    expect(task.dispose).toHaveBeenCalledTimes(1);
    expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.tracker' });
  });

  it('disposes a pending session on pagehide and closes a late detector', async () => {
    const { pending, session } = await pendingStartup();
    window.dispatchEvent(new Event('pagehide'));
    expect(session.cancelled).toBe(true);
    expectCameraReleased();
    const task = detector();
    pending.resolve(task);
    await session.ready;
    expect(task.dispose).toHaveBeenCalledTimes(1);
    expect(task.run).not.toHaveBeenCalled();
  });

  it('releases an active session on pagehide', async () => {
    const task = detector();
    create.mockResolvedValueOnce(task);
    const session = start();
    await session.ready;
    window.dispatchEvent(new Event('pagehide'));
    expectCameraReleased();
    expect(task.stop).toHaveBeenCalledTimes(1);
    expect(task.dispose).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])('ends camera tracks on pagehide persisted=%s without reacquiring on pageshow', async (persisted) => {
    class PageTransitionEvent extends Event {
      constructor(type: string, readonly persisted: boolean) { super(type); }
    }
    const task = detector(); create.mockResolvedValueOnce(task);
    const session = start(); await session.ready;
    window.dispatchEvent(new PageTransitionEvent('pagehide', persisted));
    expectCameraReleased(); expect(task.stop).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new PageTransitionEvent('pageshow', persisted));
    expect(getUserMedia).toHaveBeenCalledTimes(1); expect(deps.state.status.kind).toBe('keyboard');
  });

  it('a new session after pagehide (🖐 Turn on hand control) reacquires the camera and tracks again', async () => {
    create.mockResolvedValueOnce(detector());
    await start().ready;
    window.dispatchEvent(new Event('pagehide'));
    expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.disconnected' });
    const previousStream = stream;
    stream = new FakeStream();
    getUserMedia.mockResolvedValueOnce(stream.media);
    create.mockResolvedValueOnce(detector());
    await start().ready;
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(previousStream.tracks[0].readyState).toBe('ended');
    expect(stream.tracks[0].readyState).toBe('live');
    expect(video.srcObject).toBe(stream.media);
    expect(deps.state.status).toEqual({ kind: 'tracking', delegate: 'GPU' });
  });

  it('a replacement session owns the preview and ignores all old frame/fatal callbacks', async () => {
    const previousTask = detector();
    create.mockResolvedValueOnce(previousTask);
    const previous = start();
    await previous.ready;
    const previousStream = stream;
    stream = new FakeStream();
    getUserMedia.mockResolvedValueOnce(stream.media);
    const task = detector();
    create.mockResolvedValueOnce(task);
    const current = start();
    await current.ready;
    expect(current.id).not.toBe(previous.id);
    expect(previous.cancelled).toBe(true);
    expect(previousStream.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(previousTask.dispose).toHaveBeenCalledTimes(1);
    const update = vi.spyOn(deps.gestures, 'update');
    previousTask.emit();
    previousTask.fail();
    previous.dispose();
    previousStream.tracks[0].end();
    expect(update).not.toHaveBeenCalled();
    expect(video.srcObject).toBe(stream.media);
    expect(stream.tracks[0].readyState).toBe('live');
    expect(task.dispose).not.toHaveBeenCalled();
    expect(deps.state.status).toEqual({ kind: 'tracking', delegate: 'GPU' });
  });

  it.each(['success', 'rejection'])('rapid start/stop/start ignores late old detector %s and camera permission', async (outcome) => {
    const cameraPermission = deferred<MediaStream>();
    getUserMedia.mockReturnValueOnce(cameraPermission.promise);
    const pending = deferred<HandTracker>();
    create.mockReturnValueOnce(pending.promise);
    const previous = start();
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    previous.dispose();
    const previousStream = stream;
    stream = new FakeStream();
    getUserMedia.mockResolvedValueOnce(stream.media);
    const task = detector();
    create.mockResolvedValueOnce(task);
    const current = start();
    await current.ready;
    const late = detector();
    if (outcome === 'success') pending.resolve(late);
    else pending.reject(new Error('Old task failed late'));
    cameraPermission.resolve(previousStream.media);
    await previous.ready;
    await vi.dynamicImportSettled();
    expect(previousStream.tracks[0].readyState).toBe('ended');
    expect(late.run).not.toHaveBeenCalled();
    expect(late.dispose).toHaveBeenCalledTimes(outcome === 'success' ? 1 : 0);
    expect(video.srcObject).toBe(stream.media);
    expect(stream.tracks[0].stop).not.toHaveBeenCalled();
    expect(task.dispose).not.toHaveBeenCalled();
    expect(deps.state.status).toEqual({ kind: 'tracking', delegate: 'GPU' });
    create.mock.calls[0][1](0.5);
    expect(deps.state.status.kind).toBe('tracking');
  });

  it('does not create a detector for a session stopped before its lazy module is ready', async () => {
    const previousStream = stream;
    getUserMedia.mockResolvedValueOnce(previousStream.media);
    const previous = start();
    previous.dispose();
    await previous.ready;
    await vi.dynamicImportSettled();
    expect(create).not.toHaveBeenCalled();
    stream = new FakeStream();
    getUserMedia.mockResolvedValueOnce(stream.media);
    const task = detector();
    create.mockResolvedValueOnce(task);
    const current = start();
    await Promise.all([previous.ready, current.ready]);
    expect(create).toHaveBeenCalledTimes(1);
    expect(previousStream.tracks[0].readyState).toBe('ended');
    expect(video.srcObject).toBe(stream.media);
    expect(deps.state.status).toEqual({ kind: 'tracking', delegate: 'GPU' });
    expect(task.dispose).not.toHaveBeenCalled();
  });

  it('model rejection cancels and releases a camera whose play promise is still pending', async () => {
    const playing = deferred<void>();
    video.play.mockReturnValueOnce(playing.promise);
    const { pending, session } = await pendingStartup();
    pending.reject(new Error('Model failed during playback startup'));
    await vi.waitFor(() => expect(session.cancelled).toBe(true));
    expectCameraReleased();
    playing.reject(new Error('Playback rejected after cancellation'));
    await expect(session.ready).resolves.toBeUndefined();
    expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.tracker' });
  });

  it('camera denial closes an already-created detector and preserves the camera error', async () => {
    const task = detector();
    const permission = deferred<MediaStream>();
    getUserMedia.mockReturnValueOnce(permission.promise);
    create.mockResolvedValueOnce(task);
    const session = start();
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    await vi.dynamicImportSettled();
    permission.reject(new DOMException('Denied', 'NotAllowedError'));
    await session.ready;
    expect(task.dispose).toHaveBeenCalledTimes(1);
    expect(task.run).not.toHaveBeenCalled();
    expect(video.srcObject).toBeNull();
    expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.denied' });
  });

  it('a no-event stopped camera is detected before processing another frame', async () => {
    const task = detector();
    create.mockResolvedValueOnce(task);
    const session = start();
    await session.ready;
    stream.tracks[0].stop();
    const update = vi.spyOn(deps.gestures, 'update');
    task.emit();
    expect(update).not.toHaveBeenCalled();
    expect(video.srcObject).toBeNull();
    expect(task.dispose).toHaveBeenCalledTimes(1);
    expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.disconnected' });
  });
});

// Fake camera, fake detector, fake page: these prove the session's own bookkeeping. tests/browser/camera-lifecycle.test.mjs
// repeats the visible behaviour in a really hidden Chromium tab. Neither is an iPhone.
describe('the camera and a hidden page', () => {
  const setHidden = (hidden: boolean) => {
    page.hidden = hidden;
    page.dispatchEvent(new Event('visibilitychange'));
  };
  const nextCamera = () => {
    const previous = stream;
    stream = new FakeStream();
    getUserMedia.mockResolvedValueOnce(stream.media);
    return previous;
  };

  it('releases the camera, detector and loop when the page is hidden, and coming back does not reopen them', async () => {
    const task = detector();
    create.mockResolvedValueOnce(task);
    await start().ready;
    expect(stream.tracks[0].readyState).toBe('live');
    setHidden(true);
    expectCameraReleased();
    expect(task.stop).toHaveBeenCalledTimes(1);
    expect(task.dispose).toHaveBeenCalledTimes(1);
    expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.disconnected' });
    const update = vi.spyOn(deps.gestures, 'update');
    task.emit(); // a frame the stopped loop still had queued
    expect(update).not.toHaveBeenCalled();
    setHidden(false);
    window.dispatchEvent(new Event('pageshow'));
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
    expect(deps.state.status.kind).toBe('keyboard');
  });

  it('takes the preview and its last hand away with the camera', async () => {
    create.mockResolvedValueOnce(detector());
    await start().ready;
    expect(deps.overlay.hide).not.toHaveBeenCalled();
    setHidden(true);
    expect(deps.overlay.hide).toHaveBeenCalledTimes(1);
  });

  it('a repeated hidden event, or a second time hidden, releases nothing twice', async () => {
    const task = detector();
    create.mockResolvedValueOnce(task);
    await start().ready;
    setHidden(true);
    setHidden(true);
    setHidden(false);
    setHidden(true);
    expectCameraReleased();
    expect(task.dispose).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('an event while the page is visible changes nothing: only the real state counts', async () => {
    const task = detector();
    create.mockResolvedValueOnce(task);
    await start().ready;
    setHidden(false);
    expect(stream.tracks[0].readyState).toBe('live');
    expect(task.dispose).not.toHaveBeenCalled();
    expect(deps.state.status.kind).toBe('tracking');
  });

  it('a camera that answers after the page was hidden is released at once, and cannot revive the session', async () => {
    const permission = deferred<MediaStream>();
    getUserMedia.mockReturnValueOnce(permission.promise);
    create.mockResolvedValueOnce(detector());
    const session = start();
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));
    setHidden(true);
    expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.disconnected' });
    permission.resolve(stream.media);
    await session.ready;
    expect(stream.tracks[0].readyState).toBe('ended');
    expect(video.srcObject).toBeNull();
    expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.disconnected' });
  });

  it('hidden while the camera is still answering, back, then answered: still off', async () => {
    const permission = deferred<MediaStream>();
    getUserMedia.mockReturnValueOnce(permission.promise);
    create.mockResolvedValueOnce(detector());
    const session = start();
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));
    setHidden(true);
    setHidden(false);
    permission.resolve(stream.media);
    await session.ready;
    expect(stream.tracks[0].readyState).toBe('ended');
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(deps.state.status.kind).toBe('keyboard');
  });

  it('a detector that finishes loading after the page was hidden is closed', async () => {
    const { pending, session } = await pendingStartup();
    setHidden(true);
    expectCameraReleased();
    const task = detector();
    pending.resolve(task);
    await session.ready;
    await vi.waitFor(() => expect(task.dispose).toHaveBeenCalledTimes(1));
    expect(task.run).not.toHaveBeenCalled();
  });

  it('a session started on a hidden page never asks for the camera or the detector', async () => {
    page.hidden = true;
    await start().ready;
    await vi.dynamicImportSettled();
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(deps.state.status).toEqual({ kind: 'keyboard', reason: 'err.disconnected' });
  });

  it('turning it back on takes a new session, and only one camera stays live', async () => {
    create.mockResolvedValueOnce(detector());
    await start().ready;
    setHidden(true);
    setHidden(false);
    const previous = nextCamera();
    create.mockResolvedValueOnce(detector());
    await start().ready;
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(previous.tracks[0].readyState).toBe('ended');
    expect(stream.tracks[0].readyState).toBe('live');
    expect(video.srcObject).toBe(stream.media);
    expect(deps.state.status).toEqual({ kind: 'tracking', delegate: 'GPU' });
    setHidden(true);
    expect(stream.tracks[0].readyState).toBe('ended');
  });

  it('an old session whose camera answers late cannot hide the new preview, stop the new camera or change its status', async () => {
    const permission = deferred<MediaStream>();
    getUserMedia.mockReturnValueOnce(permission.promise);
    const oldTask = detector();
    create.mockResolvedValueOnce(oldTask);
    const old = start();
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1)); // the lazy detector module has loaded: the next session's import can't overlap it
    setHidden(true); // stops the old session while its camera is still answering
    await vi.waitFor(() => expect(oldTask.dispose).toHaveBeenCalledTimes(1));
    setHidden(false);
    const oldStream = nextCamera();
    const task = detector();
    create.mockResolvedValueOnce(task);
    const current = start();
    await current.ready;
    const hidesBefore = vi.mocked(deps.overlay.hide).mock.calls.length;
    permission.resolve(oldStream.media);
    await old.ready;
    old.dispose();
    expect(old.cancelled).toBe(true);
    expect(oldStream.tracks[0].readyState).toBe('ended');
    expect(deps.overlay.hide).toHaveBeenCalledTimes(hidesBefore);
    expect(stream.tracks[0].readyState).toBe('live');
    expect(stream.tracks[0].stop).not.toHaveBeenCalled();
    expect(video.srcObject).toBe(stream.media);
    expect(task.dispose).not.toHaveBeenCalled();
    expect(deps.state.status).toEqual({ kind: 'tracking', delegate: 'GPU' });
  });

  it('tells the app once per stop, so a half-held gesture cannot carry into the next session', async () => {
    deps.stopped = vi.fn();
    create.mockResolvedValueOnce(detector());
    const first = start();
    await first.ready;
    expect(deps.stopped).not.toHaveBeenCalled();
    setHidden(true);
    setHidden(true);
    first.dispose();
    expect(deps.stopped).toHaveBeenCalledTimes(1);
    setHidden(false);
    nextCamera();
    create.mockResolvedValueOnce(detector());
    await start().ready;
    expect(deps.stopped).toHaveBeenCalledTimes(1); // starting again is not a stop
  });

  it('five hide, show and restart rounds leave one listener of each kind, one live camera and nothing else open', async () => {
    const counts = { visibilitychange: 0, pagehide: 0 };
    const count = (target: EventTarget, type: keyof typeof counts) => {
      const add = target.addEventListener.bind(target);
      const remove = target.removeEventListener.bind(target);
      target.addEventListener = (t: string, listener: EventListener) => { if (t === type) counts[type]++; add(t, listener); };
      target.removeEventListener = (t: string, listener: EventListener) => { if (t === type) counts[type]--; remove(t, listener); };
    };
    count(page, 'visibilitychange');
    count(window, 'pagehide');
    const streams: FakeStream[] = [];
    const tasks: ReturnType<typeof detector>[] = [];
    for (let round = 0; round < 6; round++) {
      if (round) { setHidden(true); setHidden(false); nextCamera(); }
      streams.push(stream);
      tasks.push(detector());
      create.mockResolvedValueOnce(tasks[round]);
      await start().ready;
      expect(counts).toEqual({ visibilitychange: 1, pagehide: 1 });
    }
    expect(getUserMedia).toHaveBeenCalledTimes(6);
    expect(streams.map((s) => s.tracks[0].readyState)).toEqual(['ended', 'ended', 'ended', 'ended', 'ended', 'live']);
    for (const s of streams.slice(0, 5)) expect(s.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(tasks.map((t) => [t.stop.mock.calls.length, t.dispose.mock.calls.length])).toEqual([[1, 1], [1, 1], [1, 1], [1, 1], [1, 1], [0, 0]]);
    setHidden(true);
    expect(counts).toEqual({ visibilitychange: 0, pagehide: 0 });
    expect(streams[5].tracks[0].readyState).toBe('ended');
  });
});

// What the debug diagnostics see: camera.ts and tracking.ts report their lifecycle to an optional sink.
// Fake camera and fake page: the order and the correlation of events, not a phone.
describe('camera lifecycle events for diagnostics', () => {
  let events: CameraEvent[];
  const sink = (e: CameraEvent) => { events.push(e); };
  const types = () => events.map((e) => e.type);
  const setHidden = (hidden: boolean) => { page.hidden = hidden; page.dispatchEvent(new Event('visibilitychange')); };
  beforeEach(() => { events = []; cameraEvents.attach(sink); });
  afterEach(() => { cameraEvents.detach(sink); cameraEvents.reset(); });

  it('a session reports its request, the tracks it got, that tracking started, and on hiding the stop and its confirmed state', async () => {
    create.mockResolvedValueOnce(detector());
    const session = start();
    await session.ready;
    expect(types()).toEqual(['session-created', 'gum-requested', 'gum-resolved', 'tracking-started']);
    const [created, requested, resolved] = events as [Extract<CameraEvent, { type: 'session-created' }>, Extract<CameraEvent, { type: 'gum-requested' }>, Extract<CameraEvent, { type: 'gum-resolved' }>];
    expect(requested.sessionId).toBe(created.sessionId);
    expect(resolved.requestId).toBe(requested.requestId);
    expect(resolved.tracks).toEqual([{ trackId: `${requested.requestId}.1`, kind: 'video', readyState: 'live' }]);
    events = [];
    setHidden(true);
    expect(types()).toEqual(['hidden-handled', 'track-stop-requested', 'session-disposed']);
    expect(events[1]).toEqual({ type: 'track-stop-requested', trackId: `${requested.requestId}.1`, readyStateAfter: 'ended' });
    expect(events[2]).toMatchObject({ sessionId: created.sessionId, reason: 'err.disconnected', current: true });
  });

  it('hidden while the camera is still answering: the late answer is reported and released at once', async () => {
    const permission = deferred<MediaStream>();
    getUserMedia.mockReturnValueOnce(permission.promise);
    create.mockResolvedValueOnce(detector());
    const session = start();
    await vi.waitFor(() => expect(types()).toContain('gum-requested'));
    setHidden(true);
    permission.resolve(stream.media);
    await session.ready;
    expect(types()).toEqual(['session-created', 'gum-requested', 'hidden-handled', 'session-disposed', 'gum-resolved', 'track-stop-requested']);
    expect(events.at(-1)).toMatchObject({ readyStateAfter: 'ended' });
    expect(cameraEvents.pendingRequests()).toEqual([]);
  });

  it('a refused camera is reported with its code, and nothing stays pending', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
    create.mockResolvedValueOnce(detector());
    await start().ready;
    expect(events.find((e) => e.type === 'gum-rejected')).toMatchObject({ code: 'denied' });
    expect(cameraEvents.pendingRequests()).toEqual([]);
  });

  it('a session started on a hidden page asks for nothing: no request event at all', async () => {
    page.hidden = true;
    await start().ready;
    expect(types()).not.toContain('gum-requested');
    expect(types()).toContain('hidden-handled');
  });

  it('a snapshot names the live session and its tracks, for diagnostics started later', async () => {
    create.mockResolvedValueOnce(detector());
    const session = start();
    await session.ready;
    const snap = cameraEvents.snapshot()!;
    expect(snap).toMatchObject({ sessionId: session.id, stopped: false, status: 'tracking', pendingRequestIds: [] });
    expect(snap.tracks).toEqual([stream.tracks[0]]);
  });

  it('with no sink attached nothing is reported, and the camera works as before', async () => {
    cameraEvents.detach(sink);
    create.mockResolvedValueOnce(detector());
    await start().ready;
    expect(events).toEqual([]);
    expect(deps.state.status).toEqual({ kind: 'tracking', delegate: 'GPU' });
  });
});

it('updates live gesture coordinates after the camera rotates', async () => {
  deps.mobileLive = () => true;
  const task = detector();
  create.mockResolvedValueOnce(task);
  const observe = vi.spyOn(deps.gestures, 'update');
  await start().ready;
  task.emit();
  expect(observe).toHaveBeenLastCalledWith(expect.objectContaining({ aspect: 4 / 3 }));
  video.videoWidth = 480;
  video.videoHeight = 640;
  task.emit({ ...FRAME, t: 1100 });
  expect(observe).toHaveBeenLastCalledWith(expect.objectContaining({ aspect: 3 / 4 }));
});
