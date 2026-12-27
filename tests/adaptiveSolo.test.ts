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
  const pose = (count = 1, score = 1, x = .5) => ({
    landmarks: Array.from({ length: count }, () => Array.from({ length: 21 }, () => ({ x, y: .5, z: 0 }))),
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


it('extends only a steady solo streak, retaining both time and capture limits', async () => {
  const { full, pose, frame } = await setup();
  for (const t of [1, 180, 360, 540, 740]) expect(await frame(t)).toBe(2);
  for (const t of [820, 850, 880]) expect(await frame(t)).toBe(1);
  expect(await frame(940)).toBe(2);
  for (const t of [960, 980, 1000]) expect(await frame(t)).toBe(1);
  full.detectForVideo.mockReturnValueOnce(pose(2));
  expect(await frame(1020)).toBe(2);
  expect(await frame(1040)).toBe(2);
});

it.each([[1, .56], [.78, .5]])('forces a full scan after movement or confidence loss (%s, %s)', async (score, x) => {
  const { solo, frame, pose } = await setup();
  for (const t of [1, 180, 360, 540, 740]) expect(await frame(t)).toBe(2);
  solo.detectForVideo.mockReturnValueOnce(pose(1, score, x));
  expect(await frame(840)).toBe(1);
  expect(await frame(875)).toBe(2);
  expect(await frame(1075)).toBe(2);
});

it('does not carry relaxed discovery over a capture interruption', async () => {
  const { frame } = await setup();
  for (const t of [1, 180, 360, 540, 740]) expect(await frame(t)).toBe(2);
  expect(await frame(840)).toBe(1);
  for (const t of [1200, 1250, 1300, 1350]) expect(await frame(t)).toBe(2);
  expect(await frame(1550)).toBe(2);
});

it('reserves time for a full scan when another solo interval would overrun discovery', async () => {
  const { frame, full, pose } = await setup();
  for (const t of [1, 180, 360, 540, 740]) expect(await frame(t)).toBe(2);
  expect(await frame(890)).toBe(1);
  full.detectForVideo.mockReturnValueOnce(pose(2));
  expect(await frame(970)).toBe(2);
  expect(await frame(1120)).toBe(2);
});

it('scans a second hand on the next frame if another cheap reply would miss 200 ms', async () => {
  const { frame, full, pose } = await setup();
  for (const t of [1, 180, 360, 540, 740]) expect(await frame(t)).toBe(2);
  expect(await frame(820)).toBe(1);
  full.detectForVideo.mockReturnValueOnce(pose(2));
  // Previous interval 70 ms, age 150 ms. Phase 13 would run solo here.
  expect(await frame(890)).toBe(2);
  expect(await frame(970)).toBe(2);
});

it('protects short pair occlusions then releases the full graph after one second', async () => {
  const { frame, full, pose } = await setup();
  full.detectForVideo.mockReturnValueOnce(pose(2));
  expect(await frame(10)).toBe(2);
  for (const t of [140, 270, 400, 530, 660, 790, 920]) expect(await frame(t)).toBe(2);
  full.detectForVideo.mockReturnValueOnce(pose(2));
  expect(await frame(990)).toBe(2);
  for (const t of [1120, 1250, 1380, 1510, 1640, 1770, 1900]) expect(await frame(t)).toBe(2);
  expect(await frame(1990)).toBe(1);
});
