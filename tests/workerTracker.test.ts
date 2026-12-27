import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { createWorkerTracker, useHandWorker } from '../src/tracking/workerTracker';
import { FakeVideo } from './helpers/media';

class FakeWorker {
  onmessage?: (e: {data: unknown}) => void;
  terminate = vi.fn();
  postMessage = vi.fn();
  reply(data: unknown) { this.onmessage?.({data}); }
}
let worker: FakeWorker;
let clock: AbortController;
const bitmap = { close: vi.fn() };
const capture = vi.fn(async (_source: HTMLVideoElement, _resize?: ImageBitmapOptions) => bitmap);
const init = (delegate?: 'CPU' | 'GPU') => createWorkerTracker(config.tracking, {loader:new Blob(), binary:new Blob()},
  new ArrayBuffer(1), (result,t) => ({ t, hands: result.landmarks?.map(() => ({handedness: 'Left',score:1,landmarks:[]})) ?? [] }), clock.signal, delegate);
beforeEach(() => {
  vi.useFakeTimers();
  clock = new AbortController();
  vi.stubGlobal('Worker', class extends FakeWorker { constructor() { super(); worker = this; } });
  vi.stubGlobal('OffscreenCanvas', class {});
  vi.stubGlobal('createImageBitmap', capture);
  vi.stubGlobal('document', {hidden:false});
});
afterEach(() => {
  clock.abort();
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

async function start() {
  const pending = init();
  worker.reply({ready:true});
  const task = await pending;
  const camera = new FakeVideo();
  const frame = vi.fn(), fatal = vi.fn();
  task.run(camera.element, frame, fatal);
  return { camera, frame, fatal, task };
}

it('leaves explicit delegates, desktop, Safari and disabled workers alone', () => {
  expect(useHandWorker('Android','?handWorker=cpu')).toBe(true);
  expect(useHandWorker('Android','?handWorker=gpu')).toBe(true);
  for (const query of ['','?handDelegate=gpu&handWorker=cpu','?handDelegate=cpu&handWorker=gpu','?handWorker=off']) {
    expect(useHandWorker('Android',query)).toBe(false);
  }
  expect(useHandWorker('iPhone Safari','?handWorker=cpu')).toBe(false);
  expect(useHandWorker('Windows','?handWorker=cpu')).toBe(false);
  vi.stubGlobal('OffscreenCanvas',undefined);
  expect(useHandWorker('Android','?handWorker=gpu')).toBe(false);
});

it('bounds the queue and detector surface, ignores duplicate replies and releases on abort', async () => {
  const { camera, frame, task } = await start();
  camera.videoWidth = 1920;
  camera.videoHeight = 1080;
  camera.frame();
  camera.frame();
  await Promise.resolve();
  camera.frame();
  expect(capture).toHaveBeenCalledTimes(1);
  expect(capture).toHaveBeenCalledWith(camera, {resizeWidth:640,resizeHeight:360});
  const reply = {t:worker.postMessage.mock.calls[1][0].t,result:{},ms:10};
  worker.reply(reply);
  worker.reply(reply);
  expect(frame).toHaveBeenCalledTimes(1);
  camera.frame();
  await Promise.resolve();
  expect(capture).toHaveBeenCalledTimes(2);
  clock.abort();
  task.dispose();
  worker.reply({ ...reply, t:worker.postMessage.mock.calls[2][0].t });
  expect(frame).toHaveBeenCalledTimes(1);
  expect(worker.terminate).toHaveBeenCalledTimes(1);
  expect(camera.frames.size).toBe(0);
});

it('closes a bitmap obtained after camera shutdown without sending it', async () => {
  const {camera,task}=await start();
  camera.frame();
  task.dispose();
  await Promise.resolve();
  expect(bitmap.close).toHaveBeenCalledOnce();
  expect(worker.postMessage).toHaveBeenCalledTimes(1);
});

it('fails closed on a stalled worker and cancels further video callbacks', async () => {
  const {camera,fatal}=await start();
  camera.frame();
  await vi.advanceTimersByTimeAsync(3100);
  expect(fatal).toHaveBeenCalledOnce();
  expect(camera.frames.size).toBe(0);
});

it('rejects cancelled initialization and terminates before any video is sent', async () => {
  const pending=init();
  clock.abort();
  await expect(pending).rejects.toMatchObject({name:'AbortError'});
  expect(worker.terminate).toHaveBeenCalledOnce();
});

it.each([['CPU', 6000], ['GPU', 15000]] as const)('bounds %s initialization at %i ms and ignores delayed readiness', async (delegate, limit) => {
  const pending = expect(init(delegate)).rejects.toThrow('startup timeout');
  await vi.advanceTimersByTimeAsync(limit - 1);
  expect(worker.terminate).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await pending;
  worker.reply({ready:true});
  clock.abort();
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(worker.postMessage).toHaveBeenCalledTimes(1);
  expect(capture).not.toHaveBeenCalled();
});

it('allows a four-second GPU warm-up but keeps the first live frame watchdog at three seconds', async () => {
  const pending = init('GPU');
  await vi.advanceTimersByTimeAsync(4000);
  expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({delegate:'GPU'}));
  expect(capture).not.toHaveBeenCalled();
  worker.reply({ready:true});
  const task = await pending;
  const camera = new FakeVideo();
  const frame = vi.fn(), fatal = vi.fn();
  task.run(camera.element, frame, fatal);
  camera.frame();
  await vi.advanceTimersByTimeAsync(2999);
  expect(capture).toHaveBeenCalledOnce();
  expect(fatal).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(fatal).toHaveBeenCalledWith(expect.objectContaining({message:'Hand worker stalled'}));
  expect(camera.frames.size).toBe(0);
  expect(frame).not.toHaveBeenCalled();
});

it('cancels a GPU warm-up even if ready arrives immediately after abort', async () => {
  const pending = init('GPU');
  await vi.advanceTimersByTimeAsync(4000);
  clock.abort();
  worker.reply({ready:true});
  await expect(pending).rejects.toMatchObject({name:'AbortError'});
  expect(vi.getTimerCount()).toBe(0);
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(worker.postMessage).toHaveBeenCalledTimes(1);
  expect(capture).not.toHaveBeenCalled();
});

it('drops a late hand result instead of replaying an obsolete gesture', async () => {
  const { camera, frame } = await start();
  camera.frame();
  await vi.advanceTimersByTimeAsync(300);
  const t = worker.postMessage.mock.calls[1][0].t;
  worker.reply({t, ms: 275, result: { landmarks: [[]] }});
  expect(frame).toHaveBeenCalledWith({t, hands: []}, 275);
  camera.frame();
  await Promise.resolve();
  expect(worker.postMessage).toHaveBeenCalledTimes(3);
});

it('adapts worker input to measured round trips while keeping the full portrait image', async () => {
  const { camera } = await start();
  camera.videoWidth = 480;
  camera.videoHeight = 640;
  for (let i = 0; i < 7; i++) {
    camera.frame();
    await vi.advanceTimersByTimeAsync(90);
    const t = worker.postMessage.mock.calls[i+1][0].t;
    worker.reply({t, ms: 20, result: {}});
  }
  expect(capture).toHaveBeenNthCalledWith(1, camera, undefined);
  expect(capture).toHaveBeenNthCalledWith(4, camera, { resizeWidth: 360, resizeHeight: 480 });
  expect(capture).toHaveBeenNthCalledWith(7, camera, { resizeWidth: 288, resizeHeight: 384 });
});

it('Redmi samples only the latest live frame on reply and never queues a bitmap', async () => {
  const pending = createWorkerTracker(config.tracking, {loader:new Blob(), binary:new Blob()},
    new ArrayBuffer(1), (_,t) => ({ t, hands: [] }), clock.signal, 'GPU', undefined, true);
  worker.reply({ready:true});
  const task = await pending;
  const camera = new FakeVideo();
  const stop = task.run(camera.element, vi.fn(), vi.fn());
  camera.frame();
  await Promise.resolve();
  camera.frame();
  camera.frame();
  expect(capture).toHaveBeenCalledTimes(1);
  expect(capture).toHaveBeenCalledWith(camera, {resizeWidth:384,resizeHeight:288});
  const reply = (index: number) => worker.reply({t:worker.postMessage.mock.calls[index][0].t, result:{},ms:10});
  reply(1);
  await Promise.resolve();
  expect(capture).toHaveBeenCalledTimes(2);
  camera.frame();
  await vi.advanceTimersByTimeAsync(51);
  reply(2);
  expect(capture).toHaveBeenCalledTimes(2);
  camera.frame();
  await Promise.resolve();
  camera.frame();
  stop();
  reply(3);
  expect(capture).toHaveBeenCalledTimes(3);
  expect(camera.frames.size).toBe(0);
});

it('uses the same 384 px edge for Redmi warmup and portrait capture', async () => {
  const pending = createWorkerTracker({ ...config.tracking, numHands: 1 }, {loader:new Blob(), binary:new Blob()},
    new ArrayBuffer(1), (_,t) => ({ t, hands: [] }), clock.signal, 'GPU', undefined, true);
  expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({edge:384}));
  worker.reply({ready:true});
  const task = await pending;
  const camera = new FakeVideo();
  camera.videoWidth = 480;
  camera.videoHeight = 640;
  const stop = task.run(camera.element, vi.fn(), vi.fn());
  camera.frame();
  await Promise.resolve();
  expect(capture).toHaveBeenCalledWith(camera, {resizeWidth:288,resizeHeight:384});
  stop();
  task.dispose();
});

it.each([true, false])('paces a held hand only on Redmi (%s) and immediately samples again after finger movement', async redmi => {
  let tip = 0.5;
  const pending = createWorkerTracker(config.tracking, {loader:new Blob(), binary:new Blob()},
    new ArrayBuffer(1), (_,t) => ({ t, hands: [{ handedness: 'Left', score: 1,
      landmarks: Array.from({length:21}, (_,i) => [i === 8 ? tip : 0.5, 0.5, 0]) }] }),
    clock.signal, 'GPU', undefined, redmi);
  worker.reply({ready:true});
  const task = await pending;
  const camera = new FakeVideo();
  task.run(camera.element, vi.fn(), vi.fn());
  const reply = () => worker.reply({t:worker.postMessage.mock.calls.at(-1)![0].t, result:{}, ms:90});
  for (let i = 0; i < 9; i++) {
    camera.frame();
    await vi.advanceTimersByTimeAsync(90);
    reply();
    await vi.advanceTimersByTimeAsync(10);
  }
  expect(capture).toHaveBeenCalledTimes(9);
  camera.frame();
  expect(capture).toHaveBeenCalledTimes(redmi ? 9 : 10);
  await vi.advanceTimersByTimeAsync(30);
  camera.frame();
  await vi.advanceTimersByTimeAsync(90);
  expect(capture).toHaveBeenCalledTimes(10);
  camera.frame();
  tip = 0.57;
  reply();
  expect(capture).toHaveBeenCalledTimes(redmi ? 11 : 10);
  task.dispose();
});

it('reuses bitmap dimensions, recalculates for rotation and never upscales tiny video', async () => {
  const pending = createWorkerTracker(config.tracking, {loader:new Blob(), binary:new Blob()},
    new ArrayBuffer(1), (_,t) => ({t, hands:[]}), clock.signal, 'CPU', undefined, true);
  worker.reply({ready:true});
  const task = await pending;
  const camera = new FakeVideo();
  task.run(camera.element, vi.fn(), vi.fn());
  for (const [w,h] of [[0,0], [640,480], [640,480], [480,640], [240,320]]) {
    camera.videoWidth = w;
    camera.videoHeight = h;
    camera.frame();
    await vi.advanceTimersByTimeAsync(30);
    if (w) worker.reply({ t:worker.postMessage.mock.calls.at(-1)![0].t, result:{}, ms:30 });
  }
  expect(capture).toHaveBeenCalledTimes(4);
  const requests = capture.mock.calls.map(args => args[1]);
  expect(requests[0]).toBe(requests[1]);
  expect(requests[0]).toEqual({resizeWidth:384,resizeHeight:288});
  expect(requests[2]).toEqual({resizeWidth:288,resizeHeight:384});
  expect(requests[3]).toBeUndefined();
  task.dispose();
});

it('releases an expired Redmi bitmap before transfer, clears a held hand and resumes on a new frame', async () => {
  const pending = createWorkerTracker(config.tracking, {loader:new Blob(), binary:new Blob()},
    new ArrayBuffer(1), (_,t) => ({t, hands:[]}), clock.signal, 'CPU', undefined, true);
  worker.reply({ready:true});
  const task = await pending;
  const camera = new FakeVideo(), frame = vi.fn(), fatal = vi.fn();
  task.run(camera.element, frame, fatal);
  capture.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve(bitmap), 260)));
  camera.frame();
  await vi.advanceTimersByTimeAsync(260);
  expect(bitmap.close).toHaveBeenCalledOnce();
  expect(frame).toHaveBeenCalledWith({t:expect.any(Number),hands:[]}, 0);
  expect(worker.postMessage).toHaveBeenCalledTimes(1);
  camera.frame();
  await Promise.resolve();
  expect(worker.postMessage).toHaveBeenCalledWith({bitmap, t:expect.any(Number)}, [bitmap]);
  expect(fatal).not.toHaveBeenCalled();
  task.dispose();
});

it('charges the auto benchmark against the shared startup budget and disposes the worker', async () => {
  const pending = createWorkerTracker(config.tracking, {loader:new Blob(), binary:new Blob()},
    new ArrayBuffer(1), (_, t) => ({ t, hands: [] }), clock.signal, 'GPU', undefined, true, performance.now() + 8500);
  const failed = expect(pending).rejects.toThrow('startup timeout');
  await vi.advanceTimersByTimeAsync(8499);
  expect(worker.terminate).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await failed;
  expect(worker.terminate).toHaveBeenCalledOnce();
});

it.each([
  ['CPU', true, 4], ['CPU', false, 0], ['GPU', true, 12], ['GPU', false, 0],
] as const)('applies early pair downshift only on Auto CPU (%s, auto %s)', async (delegate, auto, after) => {
  const pending = createWorkerTracker({ ...config.tracking, numHands: 2 }, { loader: new Blob(), binary: new Blob() },
    new ArrayBuffer(1), (result, t) => ({ t, hands: result.landmarks.map(() => ({ handedness: 'Left', score: 1, landmarks: [] })) }),
    clock.signal, delegate, undefined, true, undefined, auto);
  worker.reply({ready:true});
  const task = await pending;
  const camera = new FakeVideo(), frame = vi.fn(), fatal = vi.fn();
  camera.videoWidth = 480;
  camera.videoHeight = 640;
  task.run(camera.element, frame, fatal);
  for (let i = 0; i < 14; i++) {
    camera.frame();
    await vi.advanceTimersByTimeAsync(150);
    const t = worker.postMessage.mock.calls.at(-1)![0].t;
    worker.reply({t, ms:145, result:{ landmarks: i === 12 ? [[]] : [[], []] }});
  }
  const full = { resizeWidth: 288, resizeHeight: 384 };
  expect(capture).toHaveBeenNthCalledWith(after || 12, camera, full);
  expect(capture).toHaveBeenNthCalledWith(5, camera, after === 4 ? { resizeWidth: 240, resizeHeight: 320 } : full);
  expect(capture).toHaveBeenNthCalledWith(13, camera, auto ? { resizeWidth: 240, resizeHeight: 320 } : full);
  expect(capture).toHaveBeenNthCalledWith(14, camera, full);
  expect(frame.mock.calls[13][0].hands).toHaveLength(2);
  expect(fatal).not.toHaveBeenCalled();
  task.dispose();
});

async function startRedmiPair() {
  const pending = createWorkerTracker({ ...config.tracking, numHands: 2 }, { loader:new Blob(), binary:new Blob() },
    new ArrayBuffer(1), (_,t) => ({t, hands: (['Left', 'Right'] as const).map(handedness => ({ handedness, score: 1, landmarks: [] }))}),
    clock.signal, 'CPU', undefined, true);
  worker.reply({ready:true});
  const task = await pending;
  const camera = new FakeVideo(), frame = vi.fn(), fatal = vi.fn();
  task.run(camera.element, frame, fatal);
  return {camera, frame, fatal, task};
}

it('starts the latest pair copy before UI work and closes it if the UI turns tracking off', async () => {
  const {camera, frame, task} = await startRedmiPair();
  camera.frame();
  await vi.advanceTimersByTimeAsync(75);
  camera.frame();
  camera.frame();
  frame.mockImplementation(() => task.dispose());
  worker.reply({t:worker.postMessage.mock.calls.at(-1)![0].t, result:{}, ms:75});
  await Promise.resolve();
  expect(capture.mock.invocationCallOrder[1]).toBeLessThan(frame.mock.invocationCallOrder[0]);
  expect(bitmap.close).toHaveBeenCalledOnce();
  expect(worker.postMessage).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});

it('replaces a delayed pair copy with the freshest camera sample only once to prevent starvation', async () => {
  const {camera, fatal} = await startRedmiPair();
  const slow = () => new Promise<typeof bitmap>(resolve => setTimeout(() => resolve(bitmap), 110));
  capture.mockImplementationOnce(slow).mockImplementationOnce(slow);
  camera.frame();
  for (let i = 0; i < 2; i++) {
    await vi.advanceTimersByTimeAsync(95);
    camera.frame();
    camera.frame();
    await vi.advanceTimersByTimeAsync(15);
  }
  expect(bitmap.close).toHaveBeenCalledOnce();
  expect(capture).toHaveBeenCalledTimes(2);
  expect(worker.postMessage).toHaveBeenCalledTimes(2);
  expect(worker.postMessage.mock.calls[1][0].t).toBe(110);
  expect(fatal).not.toHaveBeenCalled();
});

it('releases stale gestures and immediately samples fresh video after an expired pair copy', async () => {
  const {camera, frame} = await startRedmiPair();
  capture.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve(bitmap), 270)));
  camera.frame();
  await vi.advanceTimersByTimeAsync(255);
  camera.frame();
  await vi.advanceTimersByTimeAsync(15);
  expect(frame).toHaveBeenCalledWith({t:expect.any(Number), hands:[]}, 0);
  expect(bitmap.close).toHaveBeenCalledOnce();
  expect(worker.postMessage.mock.calls[1][0].t).toBe(270);
});

async function startLite(numHands = 2) {
  const pending = createWorkerTracker({ ...config.tracking, numHands }, { loader:new Blob(), binary:new Blob() },
    new ArrayBuffer(1), (r,t) => ({t, hands: r.landmarks.map(() => ({handedness: 'Left', score: 1, landmarks: []}))}),
    clock.signal, 'CPU', undefined, true, undefined, true, true);
  worker.reply({ready:true});
  const task = await pending;
  const camera = new FakeVideo(), frame = vi.fn(), fatal = vi.fn();
  task.run(camera.element, frame, fatal);
  const reply = (hands = 0, ms = 20) => {
    const result = {
      landmarks: Array.from({length:hands}, () => Array(21).fill({ x: 0, y: 0, z: 0 })),
      handedness: Array.from({length:hands}, () => [{categoryName:'Left', score:.9}]),
    };
    worker.reply({ t:worker.postMessage.mock.calls.at(-1)![0].t, ms, result });
  };
  return {camera, frame, fatal, task, reply};
}

it.each([0, 1])('Lite reacts to sustained pressure with %i hands and recovers with hysteresis', async count => {
  const {camera, reply}=await startLite();
  for (let i=0; i<31; i++) {
    camera.frame();
    await vi.advanceTimersByTimeAsync(i<6 ? 175 : 80);
    expect(capture.mock.calls.at(-1)?.[1]?.resizeWidth).toBe(i < 6 || i >= 30 ? 384 : 320);
    reply(count);
  }
});

it('Lite expiry downshifts search without ever delivering stale hands, then probes high detail', async () => {
  const {camera, reply, frame}=await startLite();
  for (let i=0; i<20; i++) {
    camera.frame();
    await vi.advanceTimersByTimeAsync(270);
    expect(capture.mock.calls.at(-1)?.[1]?.resizeWidth).toBe(i < 3 || i >= 18 ? 384 : 320);
    reply(1);
    expect(frame.mock.calls.at(-1)?.[0].hands).toEqual([]);
  }
});

it('Lite replaces a superseded copy once and audits the actual submitted copy during eager resampling', async () => {
  vi.stubGlobal('location', {search:'?debug=performance&handAudit=1'});
  vi.stubGlobal('document', {hidden:false, getElementById: () => null});
  const host = new EventTarget(), emit = vi.fn();
  host.addEventListener('hand-audit', e => emit((e as CustomEvent).detail));
  vi.stubGlobal('window', host);
  const {camera, reply, frame,task} = await startLite();
  const sized = { ...bitmap, width:384, height:288 };
  const slow = () => new Promise<typeof bitmap>(resolve => setTimeout(() => resolve(sized), 55));
  capture.mockImplementationOnce(slow).mockImplementationOnce(slow);
  camera.frame();
  for(let i=0;i<2;i++){
    await vi.advanceTimersByTimeAsync(40);
    camera.frame();
    await vi.advanceTimersByTimeAsync(15);
  }
  expect(bitmap.close).toHaveBeenCalledOnce();
  expect(worker.postMessage).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(20);
  camera.frame();
  await vi.advanceTimersByTimeAsync(10);
  reply(1,20);
  expect(emit).toHaveBeenCalledWith(expect.objectContaining({
    prepMs:15, copyMs:55, inferenceMs:20, dispatchMs:10, edge:384, replaced:true,
  }));
  expect(capture.mock.invocationCallOrder[2]).toBeLessThan(frame.mock.invocationCallOrder[0]);
  task.dispose();
  await Promise.resolve();
  expect(bitmap.close).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});

it('Lite CPU solo reduces input only after sustained pressure and recovers after sustained headroom', async () => {
  const { camera, reply } = await startLite(1);
  camera.videoWidth = 360;
  camera.videoHeight = 480;
  const costs = [180, 72, 110, 111, 112, 113, 85, ...Array(24).fill(65), 65];
  for (const [i, ms] of costs.entries()) {
    camera.frame();
    await vi.advanceTimersByTimeAsync(ms);
    const limited = i >= 6 && i < costs.length - 1;
    expect(capture.mock.calls.at(-1)?.[1]).toEqual(limited ?
      { resizeWidth: 240, resizeHeight: 320 } : { resizeWidth: 288, resizeHeight: 384 });
    reply(1, ms);
  }
});

it('solo Lite steps down to 256 only on tracked pressure and restores detail for search', async () => {
  const { camera, reply, frame } = await startLite(1);
  const sample = async (width: number, count = 1, ms = 135) => {
    camera.frame();
    await vi.advanceTimersByTimeAsync(ms);
    expect(capture.mock.calls.at(-1)?.[1]).toEqual({ resizeWidth: width, resizeHeight: width * .75 });
    reply(count, ms);
  };
  for (let i = 0; i < 4; i++) await sample(384, 0);
  for (let i = 0; i < 5; i++) await sample(320, 0);
  for (let i = 0; i < 4; i++) await sample(320);
  await sample(256, 1, 78);
  await sample(256, 1, 270);
  expect(frame.mock.calls.at(-1)?.[0].hands).toEqual([]);
  await sample(320, 0);
  await sample(320);
});

it('pressure-limited solo Lite waits for fresh video rather than reusing a 20 ms old frame', async () => {
  const { camera, reply } = await startLite(1);
  for (let i = 0; i < 8; i++) {
    camera.frame();
    await vi.advanceTimersByTimeAsync(135);
    reply(1, 135);
  }
  const tick = () => {
    const callbacks = [...camera.frames.values()];
    camera.frames.clear();
    const mediaTime = performance.now() / 1000;
    for (const cb of callbacks) (cb as VideoFrameRequestCallback)(performance.now(), { mediaTime } as VideoFrameCallbackMetadata);
  };
  tick();
  for (let i = 0; i < 3; i++) {
    await vi.advanceTimersByTimeAsync(33);
    tick();
  }
  await vi.advanceTimersByTimeAsync(20);
  reply(1, 119);
  expect(capture).toHaveBeenCalledTimes(9);
  await vi.advanceTimersByTimeAsync(13);
  tick();
  expect(capture).toHaveBeenCalledTimes(10);
});

it.each([[42, 36, false], [42, 12, true], [68, 40, true]] as const)(
  'solo Lite reuses the newest frame at %i ms cadence and %i ms age only when fresh (%s)',
  async (period, age, reuse) => {
    const { camera, reply, frame, task } = await startLite(1);
    const tick = (mediaTime: number) => {
      const callbacks = [...camera.frames.values()];
      camera.frames.clear();
      for (const cb of callbacks) (cb as VideoFrameRequestCallback)(performance.now(), { mediaTime } as VideoFrameCallbackMetadata);
    };
    tick(0);
    await vi.advanceTimersByTimeAsync(period);
    tick(period / 1000);
    await vi.advanceTimersByTimeAsync(age);
    reply(1, period + age);
    expect(frame).toHaveBeenCalledOnce();
    expect(capture).toHaveBeenCalledTimes(reuse ? 2 : 1);
    await vi.advanceTimersByTimeAsync(period - age);
    tick(2 * period / 1000);
    await Promise.resolve();
    expect(capture).toHaveBeenCalledTimes(2);
    expect(worker.postMessage.mock.calls[2][0].t).toBe(reuse ? period + age : 2 * period);
    task.dispose();
  },
);

it('solo Lite expires late results and recovers on a fresh camera tick', async () => {
  const { camera, reply, frame } = await startLite(1);
  camera.frame();
  await vi.advanceTimersByTimeAsync(260);
  reply(1, 260);
  expect(frame.mock.calls[0][0].hands).toEqual([]);
  camera.frame();
  await vi.advanceTimersByTimeAsync(65);
  reply(1, 65);
  expect(frame.mock.calls[1][0].hands).toHaveLength(1);
});

it.each([
  { modelKind: 'full', delegate: 'GPU', warmed: true },
  { modelKind: 'lite', delegate: 'CPU', warmed: true },
  { modelKind: 'lite', delegate: 'GPU', warmed: false },
  {},
])('rejects unverified Lite GPU readiness %o', async identity => {
  const pending = createWorkerTracker(config.tracking, {loader: new Blob(), binary: new Blob()},
    new ArrayBuffer(1), (_, t) => ({t, hands: []}), clock.signal, 'GPU', undefined, true, undefined, false, true);
  worker.reply({ready: true, ...identity});
  await expect(pending).rejects.toThrow('Unverified Lite GPU warm-up');
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(capture).not.toHaveBeenCalled();
});

it.each([0, 24, -3, Number.NaN])('solo Lite discounts compositor delay (%i ms) when reusing a busy tick', async delay => {
  const { camera, reply, frame } = await startLite(1);
  const tick = (mediaTime: number) => {
    const callbacks = [...camera.frames.values()];
    camera.frames.clear();
    const now = performance.now();
    for (const cb of callbacks) (cb as VideoFrameRequestCallback)(now, {
      mediaTime, presentationTime: now - delay,
    } as VideoFrameCallbackMetadata);
  };
  tick(0);
  await vi.advanceTimersByTimeAsync(33);
  tick(.033);
  await vi.advanceTimersByTimeAsync(8);
  reply(1);
  expect(frame).toHaveBeenCalledOnce();
  expect(capture).toHaveBeenCalledTimes(delay === 24 ? 1 : 2);
  await vi.advanceTimersByTimeAsync(25);
  tick(.066);
  expect(capture).toHaveBeenCalledTimes(2);
});

it('solo Lite refreshes a superseded slow 320px copy only once and cancels cleanly', async () => {
  const { camera, reply, task } = await startLite(1);
  for (let i = 0; i < 4; i++) {
    camera.frame();
    await vi.advanceTimersByTimeAsync(135);
    reply(1);
  }
  const slow = () => new Promise<typeof bitmap>(resolve => setTimeout(() => resolve(bitmap), 36));
  capture.mockImplementationOnce(slow).mockImplementationOnce(slow);
  camera.frame();
  await vi.advanceTimersByTimeAsync(33);
  camera.frame();
  await vi.advanceTimersByTimeAsync(3);
  expect(bitmap.close).toHaveBeenCalledOnce();
  expect(capture).toHaveBeenCalledTimes(6);
  await vi.advanceTimersByTimeAsync(30);
  camera.frame();
  await vi.advanceTimersByTimeAsync(6);
  expect(capture).toHaveBeenCalledTimes(6);
  expect(worker.postMessage.mock.calls.at(-1)?.[0].t).toBe(576);
  task.dispose();
  expect(camera.frames.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});
