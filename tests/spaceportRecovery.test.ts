import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LocalSpaceport } from '../src/scene/localSpaceport';
import type { DesignModule } from '../src/scene/portDesign';
import { deferred } from './helpers/media';

const scenes = vi.hoisted(() => vi.fn());
vi.mock('../src/net/loadCode', () => ({
  loadCode: async () => ({
    LocalSpaceportScene: class {
      constructor(_host: unknown, _low: boolean, _steer: unknown, design: DesignModule | null) { scenes(design); }
      renderer = { domElement: { setAttribute: vi.fn() } };
      load = vi.fn().mockResolvedValue(undefined);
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
});

it('the smaller port ends a pending city, ignores late progress and survives the picker only', async () => {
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
  expect(port.simple).toBe(false);
  expect(port.status).toBe('idle');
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
