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

async function start(delegate: 'GPU' | 'CPU', modelKind = 'full', numHands = 2, edge = 640, context = vi.fn()) {
  const bitmap = { close: vi.fn() };
  const scope = { postMessage: vi.fn(), onmessage: async (_event: unknown) => {} };
  vi.stubGlobal('self', scope);
  vi.stubGlobal('OffscreenCanvas', class {
    getContext(type: string, options?: unknown) { context(type, options); return { fillRect: vi.fn() }; }
    transferToImageBitmap() { return bitmap; }
  });
  await import('../src/tracking/hand.worker');
  await scope.onmessage({ data: { cfg: { numHands }, edge, delegate, modelKind, loader: new Blob(), binary: new Blob(), model: new ArrayBuffer(1) } });
  return { bitmap, reply: scope.postMessage, send: scope.onmessage };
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

it('only primes the Redmi single-hand Lite CPU upload surface without depth and MSAA', async () => {
  const context = vi.fn();
  const { reply } = await start('CPU', 'lite', 1, 384, context);
  expect(context).toHaveBeenCalledWith('webgl2', { antialias: false, depth: false, stencil: false, desynchronized: true });
  expect(reply.mock.calls).toEqual([[{ ready: true }]]);
  expect(detect).not.toHaveBeenCalled();
});

it.each([
  ['full', 1, 384],
  ['lite', 2, 384],
  ['lite', 1, 640],
] as const)('does not override context negotiation for %s/%i/%i', async (kind, hands, edge) => {
  const context = vi.fn();
  await start('CPU', kind, hands, edge, context);
  expect(context).not.toHaveBeenCalled();
});

it('retains normal MediaPipe initialization when upload context options throw', async () => {
  const context = vi.fn(() => { throw new Error('unsupported context options'); });
  const { reply } = await start('CPU', 'lite', 1, 384, context);
  expect(context).toHaveBeenCalledOnce();
  expect(reply.mock.calls).toEqual([[{ ready: true }]]);
});

it('submits each solo capture once and propagates a loss without replaying the last hand', async () => {
  const { send, reply } = await start('CPU', 'lite', 1, 384);
  const frames = [
    { landmarks: [[{ x: .4, y: .6 }]], handedness: [[{ categoryName: 'Right', score: .92 }]] },
    { landmarks: [], handedness: [] },
  ];
  for (const [i, result] of frames.entries()) {
    const bitmap = { close: vi.fn() };
    const t = 100 + 75 * i;
    detect.mockReturnValueOnce(result);
    await send({ data: { bitmap, t } });
    expect(detect).toHaveBeenNthCalledWith(i + 1, bitmap, t);
    expect(bitmap.close).toHaveBeenCalledOnce();
    expect(reply).toHaveBeenLastCalledWith({ modelKind: 'lite', detectorHands: 1, t, ms: expect.any(Number), result });
  }
  expect(detect).toHaveBeenCalledTimes(2);
});
