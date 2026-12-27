import { gzipSync } from 'node:zlib';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { createHandTracker, resolveInitialDelegate, type HandTracker } from '../src/tracking/handTracker';
import { deferred, FakeVideo } from './helpers/media';

// These detector fixtures use synthetic bytes, independent of the installed model.
vi.mock('../src/net/assetQueue', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/net/assetQueue')>();
  const queue = new actual.AssetQueue();
  return { ...actual, loadAsset: queue.load.bind(queue) };
});

vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: vi.fn() },
  HandLandmarker: { createFromOptions: vi.fn() },
}));

const create = vi.mocked(HandLandmarker.createFromOptions);
const fileset = vi.mocked(FilesetResolver.forVisionTasks);
const owned: HandTracker[] = [];
let detector: { detectForVideo: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> };
beforeEach(() => {
  vi.clearAllMocks();
  detector = { detectForVideo: vi.fn(() => ({ landmarks: [], handedness: [] })), close: vi.fn() };
  create.mockResolvedValue(detector as unknown as HandLandmarker);
  fileset.mockResolvedValue({ wasmLoaderPath: 'local.js', wasmBinaryPath: 'local.wasm' });
  vi.stubGlobal('document', { hidden: false });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-length': '3' } })));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  for (const tracker of owned.splice(0)) tracker.dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
async function tracker(mobileLive?: () => boolean) {
  const task = await createHandTracker(config.tracking, vi.fn(), undefined, mobileLive);
  owned.push(task);
  return task;
}

describe('MediaPipe task and inference loop ownership', () => {
  it('creates the GPU task normally, converts frames, and closes the task once', async () => {
    const task = await tracker();
    const video = new FakeVideo();
    const frame = vi.fn();
    const fatal = vi.fn();
    expect(task.delegate).toBe('GPU');
    expect(create).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      baseOptions: expect.objectContaining({ delegate: 'GPU', modelAssetBuffer: new Uint8Array([1, 2, 3]) }),
      runningMode: 'VIDEO',
    }));
    task.run(video.element, frame, fatal);
    video.frame();
    expect(frame).toHaveBeenCalledWith({ t: expect.any(Number), hands: [] }, expect.any(Number));
    expect(fatal).not.toHaveBeenCalled();
    task.dispose();
    task.dispose();
    expect(detector.close).toHaveBeenCalledTimes(1);
    expect(video.frames.size).toBe(0);
    expect(() => task.run(video.element, frame, fatal)).toThrow('disposed');
  });

  it('rejects an HTTP 503 model load without allocating a task', async () => {
    vi.useFakeTimers(); // the download is tried three times first
    try {
      vi.mocked(fetch).mockImplementation(async () => new Response('Unavailable', { status: 503 }));
      const rejected = expect(createHandTracker(config.tracking, vi.fn())).rejects.toThrow('HTTP 503');
      await vi.runAllTimersAsync(); await rejected;
    } finally { vi.useRealTimers(); }
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('.task'))).toHaveLength(3);
    expect(create).not.toHaveBeenCalled();
  });

  it('passes cancellation to the model fetch and avoids initialization after an early abort', async () => {
    const abort = new AbortController();
    abort.abort();
    await expect(createHandTracker(config.tracking, vi.fn(), abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetch).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    const active = new AbortController();
    const task = await createHandTracker(config.tracking, vi.fn(), active.signal);
    owned.push(task);
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('hand_landmarker.v1.task'), { signal: expect.any(AbortSignal) });
  });

  it('hands MediaPipe an engine that has already arrived: packed on the way, unpacked here', async () => {
    const engine = new Uint8Array([0, 97, 115, 109, 7]), asked: string[] = [], made: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { made.push(blob as Blob); return `blob:${made.length}`; });
    const revoked = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.mocked(fetch).mockImplementation(async (url) => { asked.push(String(url)); return new Response(String(url).endsWith('.wasm.gzip') ? gzipSync(engine) : 'loader'); });
    await tracker();
    expect(asked).toContain('local.wasm.gzip'); expect(asked).toContain('local.js'); expect(asked).not.toContain('local.wasm');
    expect(made.map((b) => b.type).sort()).toEqual(['application/wasm', 'text/javascript']);
    expect(new Uint8Array(await made.find((b) => b.type === 'application/wasm')!.arrayBuffer())).toEqual(engine);
    expect(create.mock.calls[0][0]).toEqual({ wasmLoaderPath: expect.stringMatching(/^blob:/), wasmBinaryPath: expect.stringMatching(/^blob:/) });
    expect(revoked).toHaveBeenCalledTimes(2);
  });

  it('takes the plain engine where the browser cannot unpack', async () => {
    vi.stubGlobal('DecompressionStream', undefined);
    await tracker();
    expect(vi.mocked(fetch).mock.calls.map((c) => c[0])).toContain('local.wasm');
  });

  it('keeps no engine URLs if the model fails after the engine has downloaded', async () => {
    const model = deferred<Response>();
    const allocated = vi.spyOn(URL, 'createObjectURL');
    const progress = vi.fn();
    vi.mocked(fetch).mockImplementation(async url => String(url).endsWith('.task') ? model.promise : new Response('wasm'));
    const rejected = expect(createHandTracker(config.tracking, progress)).rejects.toThrow('HTTP 404');
    await vi.waitFor(() => expect(progress).toHaveBeenCalledWith(.5));
    model.resolve(new Response('', { status: 404 }));
    await rejected;
    expect(allocated).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('revokes the first URL if allocating the second fails', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:loader').mockImplementationOnce(() => { throw new Error('allocation failed'); });
    const revoked = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    await expect(createHandTracker(config.tracking, vi.fn())).rejects.toThrow('allocation failed');
    expect(revoked).toHaveBeenCalledExactlyOnceWith('blob:loader');
    expect(create).not.toHaveBeenCalled();
  });

  it('revokes URLs immediately and closes a task returned after initialization was cancelled', async () => {
    const revoked = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const pendingTask = deferred<HandLandmarker>();
    create.mockReturnValueOnce(pendingTask.promise);
    const abort = new AbortController();
    const pending = createHandTracker(config.tracking, vi.fn(), abort.signal);
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    abort.abort();
    expect(revoked).toHaveBeenCalledTimes(2);
    pendingTask.resolve(detector as unknown as HandLandmarker);
    await rejected;
    expect(revoked).toHaveBeenCalledTimes(2);
    expect(detector.close).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('retains CPU fallback for an ordinary GPU initialization failure', async () => {
    create.mockRejectedValueOnce(new Error('GPU unavailable'));
    const task = await tracker();
    expect(task.delegate).toBe('CPU');
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1][1]?.baseOptions?.delegate).toBe('CPU');
  });

  it('does not start a CPU task when cancellation accompanies GPU initialization failure', async () => {
    const pendingTask = deferred<HandLandmarker>();
    create.mockReturnValueOnce(pendingTask.promise);
    const abort = new AbortController();
    const pending = createHandTracker(config.tracking, vi.fn(), abort.signal);
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    abort.abort();
    pendingTask.reject(new Error('GPU stopped'));
    await rejected;
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('cancels the scheduled video callback and ignores an already-queued stale callback', async () => {
    const task = await tracker();
    const video = new FakeVideo();
    const frame = vi.fn();
    const stop = task.run(video.element, frame, vi.fn());
    const queued = [...video.frames.values()][0];
    stop();
    stop();
    queued();
    expect(video.cancelVideoFrameCallback).toHaveBeenCalledTimes(1);
    expect(video.frames.size).toBe(0);
    expect(detector.detectForVideo).not.toHaveBeenCalled();
    expect(frame).not.toHaveBeenCalled();
  });

  it('cancels requestAnimationFrame when video-frame callbacks are unavailable', async () => {
    const task = await tracker();
    const video = new FakeVideo();
    Reflect.deleteProperty(video, 'requestVideoFrameCallback');
    const request = vi.fn(() => 42);
    const cancel = vi.fn();
    vi.stubGlobal('requestAnimationFrame', request);
    vi.stubGlobal('cancelAnimationFrame', cancel);
    task.run(video.element, vi.fn(), vi.fn());
    task.dispose();
    expect(request).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledExactlyOnceWith(42);
  });

  it('stops the previous loop when run is called again on the same task', async () => {
    const task = await tracker();
    const video = new FakeVideo();
    const previous = vi.fn();
    const current = vi.fn();
    task.run(video.element, previous, vi.fn());
    task.run(video.element, current, vi.fn());
    expect(video.frames.size).toBe(1);
    video.frame();
    expect(previous).not.toHaveBeenCalled();
    expect(current).toHaveBeenCalledTimes(1);
  });

  it('does not reschedule if disposal occurs inside the frame-processing callback', async () => {
    const task = await tracker();
    const video = new FakeVideo();
    task.run(video.element, () => task.dispose(), vi.fn());
    video.frame();
    expect(video.frames.size).toBe(0);
    expect(video.requestVideoFrameCallback).toHaveBeenCalledTimes(1);
    expect(detector.close).toHaveBeenCalledTimes(1);
  });

  it('reports a callback scheduling failure as terminal', async () => {
    const task = await tracker();
    const video = new FakeVideo();
    const fatal = vi.fn();
    video.requestVideoFrameCallback.mockImplementationOnce(() => { throw new Error('Scheduling failed'); });
    task.run(video.element, vi.fn(), fatal);
    expect(fatal).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: 'Scheduling failed' }));
    expect(video.frames.size).toBe(0);
  });

  it('tolerates transient detection errors and ordinary frames with no hands', async () => {
    const task = await tracker();
    const video = new FakeVideo();
    const frame = vi.fn();
    const fatal = vi.fn();
    detector.detectForVideo.mockImplementationOnce(() => { throw new Error('One bad frame'); });
    task.run(video.element, frame, fatal);
    for (let i = 0; i < 40; i++) video.frame();
    expect(frame).toHaveBeenCalledTimes(39);
    expect(fatal).not.toHaveBeenCalled();
    expect(detector.close).not.toHaveBeenCalled();
  });

  it.each(['detector', 'processing'])('stops after consecutive terminal %s failures', async (where) => {
    const task = await tracker();
    const video = new FakeVideo();
    const frame = vi.fn();
    const fatal = vi.fn();
    const fail = () => { throw new Error('Terminal frame failure'); };
    if (where === 'detector') detector.detectForVideo.mockImplementation(fail);
    else frame.mockImplementation(fail);
    task.run(video.element, frame, fatal);
    for (let i = 0; i < 40; i++) video.frame();
    expect(fatal).toHaveBeenCalledTimes(1);
    expect(detector.detectForVideo).toHaveBeenCalledTimes(30);
    expect(video.frames.size).toBe(0);
    task.dispose();
    expect(detector.close).toHaveBeenCalledTimes(1);
  });
});

describe('resolveInitialDelegate and ?handDelegate override', () => {
  const SAFARI_IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
  const CHROME_UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

  it('defaults Safari/iPad UA to CPU and Chrome/Android UA to GPU', () => {
    expect(resolveInitialDelegate(SAFARI_IPAD_UA, '')).toBe('CPU');
    expect(resolveInitialDelegate(CHROME_UA, '')).toBe('GPU');
  });

  it('honors case-insensitive ?handDelegate=gpu|cpu overrides and ignores invalid values', () => {
    expect(resolveInitialDelegate(SAFARI_IPAD_UA, '?handDelegate=gpu')).toBe('GPU');
    expect(resolveInitialDelegate(SAFARI_IPAD_UA, '?flags=planetarium&handDelegate=GPU')).toBe('GPU');
    expect(resolveInitialDelegate(CHROME_UA, '?handDelegate=cpu')).toBe('CPU');
    expect(resolveInitialDelegate(CHROME_UA, '?handDelegate=Cpu')).toBe('CPU');
    expect(resolveInitialDelegate(SAFARI_IPAD_UA, '?handDelegate=auto')).toBe('CPU');
    expect(resolveInitialDelegate(CHROME_UA, '?handDelegate=')).toBe('GPU');
  });

  it('creates CPU directly when ?handDelegate=cpu is set', async () => {
    vi.stubGlobal('location', { search: '?handDelegate=cpu' });
    const task = await tracker();
    expect(task.delegate).toBe('CPU');
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][1]?.baseOptions?.delegate).toBe('CPU');
  });

  it('tries GPU first on Safari UA when ?handDelegate=gpu is set and still falls back to CPU on failure', async () => {
    vi.stubGlobal('navigator', { userAgent: SAFARI_IPAD_UA });
    vi.stubGlobal('location', { search: '?handDelegate=gpu' });
    create.mockRejectedValueOnce(new Error('WebGL delegate failed'));
    const task = await tracker();
    expect(task.delegate).toBe('CPU');
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0][1]?.baseOptions?.delegate).toBe('GPU');
    expect(create.mock.calls[1][1]?.baseOptions?.delegate).toBe('CPU');
  });
});

describe('mobile live detector input', () => {
  it('uses fresh frame timestamps when the playback clock is rounded, and ignores repeats', async () => {
    const task = await tracker(() => true);
    const video = new FakeVideo();
    const frame = vi.fn();
    task.run(video.element, frame, vi.fn());
    function submit(mediaTime: number, currentTime: number) {
      video.currentTime = currentTime;
      const [next] = video.frames.values();
      video.frames.clear();
      (next as VideoFrameRequestCallback)(performance.now(), { mediaTime } as VideoFrameCallbackMetadata);
    }
    submit(1, 1);
    submit(1, 1.01);
    expect(frame).toHaveBeenCalledTimes(1);
    submit(1.03, 1.01);
    expect(frame).toHaveBeenCalledTimes(2);
    expect(detector.detectForVideo).toHaveBeenCalledWith(video.element, expect.any(Number));
    expect(video.frames.size).toBe(1);
  });

  it('falls back to the playback clock for older callbacks and pauses while hidden', async () => {
    const task = await tracker(() => true);
    const video = new FakeVideo();
    const frame = vi.fn();
    task.run(video.element, frame, vi.fn());
    const tick = () => {
      const [next] = video.frames.values();
      video.frames.clear();
      next();
    };
    tick();
    tick();
    expect(frame).toHaveBeenCalledTimes(1);
    vi.stubGlobal('document', { hidden: true });
    video.frame();
    expect(frame).toHaveBeenCalledTimes(1);
    vi.stubGlobal('document', { hidden: false });
    video.frame();
    expect(frame).toHaveBeenCalledTimes(2);
  });

  it('downscales oversized frames only when opted in, preserving orientation and wiping even on failure', async () => {
    let live = false;
    const task = await tracker(() => live);
    const video = new FakeVideo();
    const frame = vi.fn();
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    const ctx = { canvas, drawImage: vi.fn(), clearRect: vi.fn() };
    const createElement = vi.fn(() => canvas);
    vi.stubGlobal('document', { hidden: false, createElement });
    video.videoWidth = 1920;
    video.videoHeight = 1080;
    const stop = task.run(video.element, frame, vi.fn());
    video.frame();
    expect(detector.detectForVideo).toHaveBeenLastCalledWith(video.element, expect.any(Number));
    expect(createElement).not.toHaveBeenCalled();
    live = true;
    video.frame();
    expect(ctx.drawImage).toHaveBeenLastCalledWith(video.element, 0, 0, 640, 360);
    expect(detector.detectForVideo).toHaveBeenLastCalledWith(canvas, expect.any(Number));
    expect(ctx.clearRect).toHaveBeenLastCalledWith(0, 0, 640, 360);
    video.videoWidth = 1080;
    video.videoHeight = 1920;
    detector.detectForVideo.mockImplementationOnce(() => { throw new Error('bad frame'); });
    video.frame();
    expect(ctx.drawImage).toHaveBeenLastCalledWith(video.element, 0, 0, 360, 640);
    expect(ctx.clearRect).toHaveBeenLastCalledWith(0, 0, 360, 640);
    expect(createElement).toHaveBeenCalledTimes(1);
    expect(frame).toHaveBeenCalledTimes(2);
    stop();
    expect(canvas.width).toBe(0);
    expect(video.frames.size).toBe(0);
  });

  it('falls back once to the video if the browser refuses scratch surfaces', async () => {
    const task = await tracker(() => true);
    const video = new FakeVideo();
    const frame = vi.fn();
    const createElement = vi.fn(() => ({ getContext: () => null }));
    vi.stubGlobal('document', { hidden: false, createElement });
    video.videoWidth = 1280;
    video.videoHeight = 720;
    task.run(video.element, frame, vi.fn());
    video.frame();
    video.frame();
    expect(createElement).toHaveBeenCalledTimes(1);
    expect(frame).toHaveBeenCalledTimes(2);
    expect(detector.detectForVideo).toHaveBeenLastCalledWith(video.element, expect.any(Number));
  });
});

it.each(['Android', 'Windows'])('adapts live detector inputs only on Android (%s)', async ua => {
  vi.stubGlobal('navigator', { userAgent: ua });
  const task = await tracker(() => true);
  const video = new FakeVideo();
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  const ctx = { canvas, drawImage: vi.fn(), clearRect: vi.fn() };
  vi.stubGlobal('document', { hidden: false, createElement: () => canvas });
  let now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  detector.detectForVideo.mockImplementation(() => {
    now += 90;
    return { landmarks: [], handedness: [] };
  });
  task.run(video.element, vi.fn(), vi.fn());
  for (let i = 0; i < 7; i++) video.frame();
  expect(detector.detectForVideo).toHaveBeenCalledTimes(7);
  if (ua === 'Android') {
    expect(ctx.drawImage).toHaveBeenNthCalledWith(1, video, 0, 0, 480, 360);
    expect(ctx.drawImage).toHaveBeenLastCalledWith(video, 0, 0, 384, 288);
    expect(ctx.clearRect).toHaveBeenLastCalledWith(0, 0, 384, 288);
  } else {
    expect(ctx.drawImage).not.toHaveBeenCalled();
  }
});

describe('Redmi startup policy', () => {
  it.each([
    ['auto', 'redmi', '&handCount=1', 'CPU', 1],
    ['gpu', 'redmi', '&handCount=1', 'GPU', 1],
    ['cpu', 'redmi', '&handCount=1', 'CPU', 1],
    ['auto', 'other', '&handCount=1', 'GPU', config.tracking.numHands],
    ['auto', 'redmi', '&handCount=2', 'CPU', 2],
    ['auto', 'redmi', '', 'CPU', 2],
    ['auto', 'redmi', '&handCount=1&handCount=2', 'CPU', 2],
    ['gpu', 'redmi', '&handCount=2', 'GPU', 2],
    ['cpu', 'redmi', '&handCount=2', 'CPU', 2],
  ] as const)('selects %s on %s%s without synthetic worker creation', async (mode, profile, query, expected, count) => {
    const posted = vi.fn();
    vi.stubGlobal('navigator', { userAgent: 'Android Chrome' });
    vi.stubGlobal('location', { search: `?ultra4k=live${query}&handProfile=${profile}&handWorker=${mode}` });
    vi.stubGlobal('document', { hidden: false, getElementById: () => null });
    vi.stubGlobal('createImageBitmap', vi.fn());
    const canvas = vi.fn();
    vi.stubGlobal('OffscreenCanvas', canvas);
    vi.stubGlobal('Worker', class {
      onmessage?: (event: { data: { ready: boolean } }) => void;
      postMessage(message: unknown) {
        posted(message);
        this.onmessage?.({ data: { ready: true } });
      }
      terminate() {}
    });

    const task = await tracker(() => true);
    expect(task.delegate).toBe(expected);
    expect(canvas).not.toHaveBeenCalled();
    expect(posted).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      delegate: expected, cfg: expect.objectContaining({ numHands: count }),
    }));
    expect(create).not.toHaveBeenCalled();
  });
});
