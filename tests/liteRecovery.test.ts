import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { createHandTracker } from '../src/tracking/handTracker';
import { deferred, FakeVideo } from './helpers/media';

const mocks = vi.hoisted(() => ({ lite: vi.fn(), asset: vi.fn(), resolve: vi.fn() }));
vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: mocks.resolve }, HandLandmarker: {},
}));
vi.mock('../src/tracking/liteModel', async importActual => ({
  ...await importActual<typeof import('../src/tracking/liteModel')>(), loadLiteModel: mocks.lite,
}));
vi.mock('../src/net/assetQueue', () => ({ loadAsset: mocks.asset }));

const workers: Detector[] = [];
class Detector {
  model = '';
  delegate = '';
  t = -1;
  terminate = vi.fn();
  onmessage?: (event: { data: unknown }) => void;
  constructor() { workers.push(this); }
  postMessage(data: {modelKind?: string; delegate: string; t: number}) {
    if (!data.modelKind) { this.t = data.t; return; }
    this.model = data.modelKind;
    this.delegate = data.delegate;
    if (skipGpuReady && data.delegate === 'GPU') return;
    this.reply(rejectInit && this.model === 'lite' ? {error:'bad model'}
      : {ready:true, modelKind:this.model, delegate:this.delegate, warmed:true});
  }
  reply(data: unknown) { this.onmessage?.({data}); }
}

let rejectInit: boolean, skipGpuReady: boolean;
let session: AbortController;
const video = new FakeVideo();
const frame = vi.fn(), fatal = vi.fn();
const query = '?ultra4k=live&handProfile=redmi&handWorker=cpu&handModel=lite';
const simd = { wasmLoaderPath: 'loader.js', wasmBinaryPath: 'vision_wasm_internal.wasm' };

beforeEach(() => {
  vi.useFakeTimers();
  rejectInit = skipGpuReady = false;
  session = new AbortController();
  workers.length = 0;
  mocks.lite.mockResolvedValue({data:new ArrayBuffer(1)});
  mocks.asset.mockResolvedValue({data:new ArrayBuffer(2)});
  mocks.resolve.mockResolvedValue(simd);
  vi.stubGlobal('Worker', Detector);
  vi.stubGlobal('createImageBitmap', async () => ({ close: vi.fn() }));
  vi.stubGlobal('OffscreenCanvas', class {});
  vi.stubGlobal('navigator', { userAgent: 'Android' });
  vi.stubGlobal('location', { search: query });
  vi.stubGlobal('document', { hidden:false });
});
afterEach(() => {
  session.abort();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function start() {
  const tracker = await createHandTracker(config.tracking, vi.fn(), session.signal, () => true);
  return tracker.run(video.element, frame, fatal);
}

it.each(['scalar', 'non-redmi-gpu', 'full'])('skips Lite for %s', async mode => {
  if (mode === 'scalar') mocks.resolve.mockResolvedValue({...simd, wasmBinaryPath:'vision_wasm_nosimd_internal.wasm'});
  else vi.stubGlobal('location', { search: mode === 'non-redmi-gpu' ? query.replace('cpu','gpu').replace('redmi','other') : query.replace('lite','full') });
  await start();
  expect(mocks.lite).not.toHaveBeenCalled();
  expect(workers[0].model).toBe('full');
});

it.each(['init','load'])('recovers from a Lite %s failure before starting tracking', async step => {
  if (step === 'init') rejectInit = true;
  else mocks.lite.mockRejectedValueOnce(new Error('failed integrity check'));
  await start();
  expect(mocks.lite).toHaveBeenCalledOnce();
  expect(workers.at(-1)?.model).toBe('full');
  if (rejectInit) expect(workers[0].terminate).toHaveBeenCalledOnce();
});

it('allows empty scenes, drops malformed results, then switches once on persistent faults', async () => {
  await start();
  const lite = workers[0];
  expect(lite.model).toBe('lite');
  expect(mocks.asset).toHaveBeenCalledTimes(2); // engine only
  async function send(bad: boolean) {
    await vi.advanceTimersByTimeAsync(120);
    video.frame();
    await vi.advanceTimersByTimeAsync(0);
    lite.reply({ t:lite.t, ms:10, result: { landmarks:bad ? [[]] : [], handedness:[] } });
  }
  for (const bad of [true,true,false,false,false,true,true]) await send(bad);
  expect(workers).toHaveLength(1);
  expect(frame).toHaveBeenCalledTimes(7);
  await send(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(lite.terminate).toHaveBeenCalledOnce();
  expect(workers.map(w => w.model)).toEqual(['lite','full']);
  expect(frame).toHaveBeenLastCalledWith({ t:expect.any(Number), hands:[] }, 0);
  workers[1].reply({error:'inference failed'});
  expect(fatal).toHaveBeenCalledOnce();
  expect(workers).toHaveLength(2);
});

it('camera OFF cancels a pending recovery without resurrecting the detector', async () => {
  const stop = await start();
  const download = deferred<{data:ArrayBuffer}>();
  mocks.asset.mockReturnValueOnce(download.promise);
  workers[0].reply({error:'detect failed'});
  stop();
  expect(mocks.asset.mock.calls.at(-1)?.[1].signal.aborted).toBe(true);
  download.resolve({data:new ArrayBuffer(1)});
  await vi.advanceTimersByTimeAsync(0);
  expect(fatal).not.toHaveBeenCalled();
  expect(workers).toHaveLength(1);
  expect(video.frames.size).toBe(0);
});

it('passes a complete paired reply through both gesture consumers', async () => {
  await start();
  video.frame();
  await vi.advanceTimersByTimeAsync(0);
  const points = Array.from({length:21}, () => ({x:.4, y:.5, z:0}));
  workers[0].reply({ t: workers[0].t, ms:55, result:{
    landmarks:[points,points],
    handedness:['Left','Right'].map(categoryName => [{categoryName,score:.95}]),
  }});
  expect(frame.mock.calls[0][0].hands.map((hand: {handedness: string}) => hand.handedness)).toEqual(['Left','Right']);
  expect(frame.mock.calls[0][1]).toBe(55);
  expect(workers).toHaveLength(1);
});

it('limits runtime recovery to 20 seconds before reporting failure to the camera owner', async () => {
  await start();
  mocks.asset.mockImplementationOnce((_path, {signal}) => new Promise((_resolve,reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), {once:true});
  }));
  workers[0].reply({error:'detect failed'});
  await vi.advanceTimersByTimeAsync(19_999);
  expect(fatal).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(fatal).toHaveBeenCalledOnce();
  expect(workers).toHaveLength(1);
});

it('warms only explicitly requested Lite GPU and recovers to CPU without another model download', async () => {
  vi.stubGlobal('location', { search: query.replace('cpu', 'gpu') });
  const tracker = await createHandTracker(config.tracking, vi.fn(), session.signal, () => true);
  tracker.run(video.element, frame, fatal);
  expect(tracker.delegate).toBe('GPU');
  workers[0].reply({error:'context lost'});
  await vi.advanceTimersByTimeAsync(0);
  expect(workers[0].terminate).toHaveBeenCalledOnce();
  expect(tracker.delegate).toBe('CPU');
  expect(workers.map(w => [w.model, w.delegate])).toEqual([['lite','GPU'], ['lite','CPU']]);
  expect(mocks.lite).toHaveBeenCalledOnce();
  expect(mocks.asset).toHaveBeenCalledTimes(2);
  workers[1].reply({error:'malformed'});
  await vi.advanceTimersByTimeAsync(0);
  expect(workers[2]).toMatchObject({model:'full',delegate:'CPU'});
  expect(fatal).not.toHaveBeenCalled();
  session.abort();
  expect(workers.every(w => w.terminate.mock.calls.length === 1)).toBe(true);
});

it('bounds a stalled GPU startup and falls back to CPU Lite', async () => {
  vi.stubGlobal('location', { search: query.replace('cpu', 'gpu') });
  skipGpuReady = true;
  const pending = start();
  await vi.advanceTimersByTimeAsync(7999);
  expect(workers).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  await pending;
  expect(workers[0].terminate).toHaveBeenCalledOnce();
  expect(workers[1]).toMatchObject({model:'lite',delegate:'CPU'});
});

it('uses Full CPU when the GPU experiment cannot verify Lite', async () => {
  vi.stubGlobal('location', { search: query.replace('cpu', 'gpu') });
  mocks.lite.mockRejectedValueOnce(new Error('damaged'));
  await start();
  expect(workers[0]).toMatchObject({model:'full',delegate:'CPU'});
});
