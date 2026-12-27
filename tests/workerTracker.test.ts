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
const capture = vi.fn(async () => bitmap);
const init = () => createWorkerTracker(config.tracking, {loader:new Blob(), binary:new Blob()},
  new ArrayBuffer(1), (result,t) => ({ t, hands: result.landmarks?.map(() => ({handedness: 'Left',score:1,landmarks:[]})) ?? [] }), clock.signal);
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

it('times out startup to let the existing tracker initialize', async () => {
  const pending=expect(init()).rejects.toThrow('startup timeout');
  await vi.advanceTimersByTimeAsync(6001);
  await pending;
  expect(worker.terminate).toHaveBeenCalledOnce();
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
