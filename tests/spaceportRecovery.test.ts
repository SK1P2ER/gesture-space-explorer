import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LocalSpaceport } from '../src/scene/localSpaceport';
import type { DesignModule } from '../src/scene/portDesign';
import { deferred } from './helpers/media';

const { scenes, loadScene } = vi.hoisted(() => ({ scenes: vi.fn(), loadScene: vi.fn() }));
vi.mock('../src/net/loadCode', () => ({
  loadCode: async () => ({
    LocalSpaceportScene: class {
      constructor(_host: unknown, _low: boolean, _steer: unknown, design: DesignModule | null) { scenes(design); }
      renderer = { domElement: { setAttribute: vi.fn() } };
      load = loadScene;
      dispose = vi.fn();
    },
  }),
}));

let port: LocalSpaceport;
beforeEach(() => {
  vi.stubGlobal('document', { createElement: () => ({ remove: vi.fn() }), body: { append: vi.fn() } });
  port = new LocalSpaceport(vi.fn());
});
afterEach(() => {
  port.dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  scenes.mockClear();
  loadScene.mockReset();
});

it('Use less data ends a pending city, ignores late progress and survives the picker and Earth map', async () => {
  const old = deferred<DesignModule>();
  const load = vi.fn((_signal: AbortSignal, _progress?: () => void) => old.promise);
  port.loadDesign = load;
  port.enter();
  const [signal, file] = load.mock.calls[0];
  file?.();
  expect(port.filesReady).toBe(1);
  port.selectSimple(true);
  expect(signal.aborted).toBe(true);
  file?.();
  old.reject(new Error('late rejection'));
  await vi.waitFor(() => expect(port.active).toBe(true));
  expect(port.filesReady).toBe(0);
  expect(scenes.mock.calls).toEqual([[null]]);
  port.map(); port.enter();
  expect(port.simple).toBe(true);
  expect(load).toHaveBeenCalledTimes(1);
  port.leave();
  expect(port.active).toBe(false);
  expect(port.simple).toBe(true);
  port.enter();
  expect(port.active).toBe(true);
  expect(scenes).toHaveBeenCalledTimes(1);
  expect(load).toHaveBeenCalledTimes(1);
});

it('only Retry city clears the choice, even across scene disposal and an inbound flight', async () => {
  const city = { wholePort: true } as DesignModule;
  const load = vi.fn().mockResolvedValue(city);
  port.loadDesign = load;
  port.selectSimple(true);
  await vi.waitFor(() => expect(port.active).toBe(true));
  port.sync(false, false, false, true);
  expect(port.status).toBe('idle');
  port.sync(false, false, true, true);
  await vi.waitFor(() => expect(port.status).toBe('ready'));
  expect(load).not.toHaveBeenCalled();
  expect(scenes.mock.calls).toEqual([[null], [null]]);
  port.enter();
  port.selectSimple(false);
  await vi.waitFor(() => expect(port.active).toBe(true));
  expect(load).toHaveBeenCalledTimes(1);
  expect(scenes).toHaveBeenLastCalledWith(city);
});

it('Enter after failed loading retries the selected smaller port', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  loadScene.mockRejectedValueOnce(new Error('offline'));
  const load = vi.fn().mockResolvedValue({ wholePort: true });
  port.loadDesign = load;
  port.selectSimple(true);
  await vi.waitFor(() => expect(port.status).toBe('failed'));
  port.enter();
  await vi.waitFor(() => expect(port.active).toBe(true));
  expect(load).not.toHaveBeenCalled();
  expect(scenes.mock.calls).toEqual([[null], [null]]);
});

it('leaving a pending smaller port cancels it without resetting Use less data', async () => {
  const load = vi.fn().mockResolvedValue({ wholePort: true });
  port.loadDesign = load;
  port.selectSimple(true);
  port.leave();
  expect(port.status).toBe('idle');
  port.enter();
  await vi.waitFor(() => expect(port.active).toBe(true));
  expect(load).not.toHaveBeenCalled();
  expect(scenes.mock.calls).toEqual([[null]]);
});

it('Earth map reuses a ready fallback, but automatic fallback expires on scene disposal', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const city = { wholePort: true } as DesignModule;
  const load = vi.fn().mockRejectedValueOnce(new Error('lost city')).mockResolvedValueOnce(city);
  port.loadDesign = load;
  port.enter();
  await vi.waitFor(() => expect(port.active).toBe(true));
  port.leave();
  port.enter();
  expect(port.active).toBe(true);
  expect(load).toHaveBeenCalledTimes(1);
  expect(scenes.mock.calls).toEqual([[null]]);
  port.sync(false, false, false, true);
  port.enter();
  await vi.waitFor(() => expect(port.active).toBe(true));
  expect(scenes.mock.calls).toEqual([[null], [city]]);
});

it('after an automatic fallback, explicit retry requests the full design again', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const city = { wholePort: true } as DesignModule;
  const load = vi.fn().mockRejectedValueOnce(new Error('lost city')).mockResolvedValueOnce(city);
  port.loadDesign = load;
  port.enter();
  await vi.waitFor(() => expect(port.active).toBe(true));
  expect(port.simple).toBe(true);
  port.selectSimple(false);
  await vi.waitFor(() => expect(port.active).toBe(true));
  expect(port.simple).toBe(false);
  expect(scenes.mock.calls).toEqual([[null], [city]]);
});
