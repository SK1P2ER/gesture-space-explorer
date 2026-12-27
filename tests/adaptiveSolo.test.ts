import { afterEach, expect, it, vi } from 'vitest';
import { config } from '../src/config';

const create = vi.hoisted(() => vi.fn());
vi.mock('@mediapipe/tasks-vision', () => ({ HandLandmarker: { createFromOptions: create } }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  create.mockReset();
});

async function setup(memory = 4, adaptiveSolo = true, failInit = false) {
  const scope = { postMessage: vi.fn(), onmessage: null as unknown as (e: { data: unknown }) => Promise<void> };
  vi.stubGlobal('self', scope);
  vi.stubGlobal('navigator', { deviceMemory: memory });
  vi.stubGlobal('OffscreenCanvas', class {});
  const pose = (count = 1, score = 1) => ({
    landmarks: Array.from({ length: count }, () => []),
    handedness: count ? [[{ categoryName: 'Left', score }]] : [],
  });
  const full = { detectForVideo: vi.fn(() => pose()) };
  const solo = { detectForVideo: vi.fn(() => pose()), close: vi.fn() };
  create.mockResolvedValueOnce(full);
  if (failInit) create.mockRejectedValueOnce(new Error('optional allocation failed'));
  else create.mockResolvedValueOnce(solo);
  await import('../src/tracking/hand.worker');
  await scope.onmessage({ data: { delegate: 'CPU', cfg: config.tracking, adaptiveSolo,
    loader: new Blob(), binary: new Blob(), model: new ArrayBuffer(1) } });
  expect(scope.postMessage).toHaveBeenCalledWith({ ready: true });
  const frame = async (t: number) => {
    const bitmap = { close: vi.fn() };
    await scope.onmessage({ data: { t, bitmap } });
    expect(bitmap.close).toHaveBeenCalledOnce();
    return scope.postMessage.mock.calls.at(-1)![0].detectorHands;
  };
  const acquire = async () => {
    for (const t of [1, 50, 100, 150]) expect(await frame(t)).toBe(2);
  };
  return { full, solo, pose, frame, acquire };
}

it('uses one-hand inference only on a steady solo streak and rescans for a second hand', async () => {
  const { full, pose, frame, acquire } = await setup();
  expect(create.mock.calls.map(call => call[1].numHands)).toEqual([2, 1]);
  await acquire();
  expect(await frame(200)).toBe(1);
  expect(await frame(250)).toBe(1);
  full.detectForVideo.mockReturnValueOnce(pose(2));
  expect(await frame(300)).toBe(2);
  expect(await frame(350)).toBe(2);
  expect(create).toHaveBeenCalledTimes(2);
});

it('rescans by 200 ms and returns to full acquisition after uncertain tracking or a gap', async () => {
  const { solo, pose, frame, acquire } = await setup();
  await acquire();
  expect(await frame(350)).toBe(2);
  solo.detectForVideo.mockReturnValueOnce(pose(1, .5));
  expect(await frame(420)).toBe(1);
  for (const t of [500, 600, 700, 800, 1100, 1200]) expect(await frame(t)).toBe(2);
});

it.each([[2, true], [8, false]] as const)('keeps one full graph for memory %i and opt-in %s', async (ram, enabled) => {
  const { frame, acquire } = await setup(ram, enabled);
  await acquire();
  expect(await frame(200)).toBe(2);
  expect(create).toHaveBeenCalledOnce();
});

it.each([true, false])('falls back to the full graph after optional errors (init %s)', async failInit => {
  const { frame, acquire, solo } = await setup(4, true, failInit);
  await acquire();
  solo.detectForVideo.mockImplementationOnce(() => { throw new Error('detect failed'); });
  expect(await frame(200)).toBe(2);
  expect(await frame(250)).toBe(2);
  expect(solo.close).toHaveBeenCalledTimes(failInit ? 0 : 1);
  expect(create).toHaveBeenCalledTimes(2);
});
