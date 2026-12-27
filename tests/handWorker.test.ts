import { afterEach, expect, it, vi } from 'vitest';

const detect = vi.hoisted(() => vi.fn());
vi.mock('@mediapipe/tasks-vision', () => ({
  HandLandmarker: { createFromOptions: async () => ({ detectForVideo: detect }) },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  detect.mockReset();
});

async function start(delegate: 'GPU' | 'CPU', modelKind = 'full') {
  const bitmap = { close: vi.fn() };
  const scope = { postMessage: vi.fn(), onmessage: async (_event: unknown) => {} };
  vi.stubGlobal('self', scope);
  vi.stubGlobal('OffscreenCanvas', class {
    getContext() { return { fillRect: vi.fn() }; }
    transferToImageBitmap() { return bitmap; }
  });
  await import('../src/tracking/hand.worker');
  await scope.onmessage({ data: { cfg: {}, delegate, modelKind, loader: new Blob(), binary: new Blob(), model: new ArrayBuffer(1) } });
  return { bitmap, reply: scope.postMessage };
}

it('warms GPU once before ready and never emits a synthetic hand', async () => {
  detect.mockReturnValue({ landmarks: [[]], handedness: [[]] });
  const { bitmap, reply } = await start('GPU');
  expect(detect).toHaveBeenCalledTimes(1);
  expect(detect).toHaveBeenCalledWith(bitmap, 0);
  expect(bitmap.close).toHaveBeenCalledOnce();
  expect(bitmap.close.mock.invocationCallOrder[0]).toBeLessThan(reply.mock.invocationCallOrder[0]);
  expect(reply.mock.calls).toEqual([[{ ready: true }]]);
});

it('acknowledges the Lite GPU model only after its warm-up', async () => {
  const { bitmap, reply } = await start('GPU', 'lite');
  expect(detect).toHaveBeenCalledWith(bitmap, 0);
  expect(bitmap.close.mock.invocationCallOrder[0]).toBeLessThan(reply.mock.invocationCallOrder[0]);
  expect(reply.mock.calls).toEqual([[{ ready: true, modelKind: 'lite', delegate: 'GPU', warmed: true }]]);
});

it('releases the synthetic bitmap and reports startup failure if GPU inference throws', async () => {
  detect.mockImplementation(() => { throw new Error('GPU unavailable'); });
  const { bitmap, reply } = await start('GPU');
  expect(bitmap.close).toHaveBeenCalledOnce();
  expect(reply.mock.calls).toEqual([[{ error: 'Error: GPU unavailable' }]]);
});

it('reports CPU readiness without synthetic inference', async () => {
  const { reply } = await start('CPU');
  expect(detect).not.toHaveBeenCalled();
  expect(reply.mock.calls).toEqual([[{ ready: true }]]);
});
