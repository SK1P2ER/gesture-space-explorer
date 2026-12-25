import { afterEach, describe, expect, it, vi } from 'vitest';
import { deliveryFor, photoFileName, watermarkText } from '../src/ui/photo';

describe('photo', () => {
  it('names files after the subject and the local capture time', () => {
    expect(photoFileName('saturn', new Date(2026, 9, 23, 14, 5, 9))).toBe('gesture-space-explorer_saturn_2026-10-23_14-05-09.png');
  });

  it('watermarks with the app name and the planet', () => {
    expect(watermarkText('土星')).toBe('Gesture Space Explorer · 土星');
  });

  it('offers the share sheet only on phones that can share files', () => {
    expect(deliveryFor({ mobile: true, canShareFiles: true })).toBe('share-button');
    expect(deliveryFor({ mobile: true, canShareFiles: false })).toBe('download');
    expect(deliveryFor({ mobile: false, canShareFiles: true })).toBe('download');
  });
});

describe('optional shutter audio', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  async function setup(context: unknown) {
    vi.resetModules();
    const photo = await import('../src/ui/photo');
    const listeners = new Map<string, () => void | Promise<void>>();
    vi.stubGlobal('AudioContext', context);
    vi.stubGlobal('addEventListener', (name: string, fn: () => void) => listeners.set(name, fn));
    vi.stubGlobal('removeEventListener', (name: string, fn: () => void) => {
      if (listeners.get(name) === fn) listeners.delete(name);
    });
    photo.unlockAudioOnFirstInput();
    return { listeners, play: photo.playShutter, enable: photo.enableAudio, current: photo.unlockedAudio };
  }

  it('stays silent without Web Audio, including on repeated taps', async () => {
    const { listeners, play } = await setup(undefined);
    await listeners.get('pointerdown')?.();
    expect(listeners.size).toBe(0);
    expect(play).not.toThrow();
  });

  it('removes both input listeners even if the browser refuses audio creation', async () => {
    const { listeners, play } = await setup(class {
      constructor() { throw new Error('audio unavailable'); }
    });
    await listeners.get('keydown')!();
    expect(listeners.size).toBe(0);
    expect(play).not.toThrow();
  });

  it('handles a rejected resume without an unhandled promise rejection', async () => {
    const resume = vi.fn(async () => { throw new Error('audio blocked'); });
    const { listeners, play } = await setup(class { resume = resume; });
    await listeners.get('pointerdown')!();
    expect(resume).toHaveBeenCalledOnce();
    expect(listeners.size).toBe(0);
    expect(play).not.toThrow();
  });

  it('retries a rejected resume and replaces a closed context on explicit enable', async () => {
    let attempts = 0;
    const { listeners, enable, current } = await setup(class {
      state = 'suspended';
      async resume() {
        if (++attempts === 1) throw new Error('first activation blocked');
        this.state = 'running';
      }
    });
    await listeners.get('pointerdown')!();
    const first = current()!;
    expect(first.state).toBe('suspended');
    expect(await enable()).toBe(true);
    expect(current()).toBe(first);
    expect(await enable()).toBe(true);
    expect(attempts).toBe(2);
    Object.assign(first, { state: 'closed' });
    expect(await enable()).toBe(true);
    expect(current()).not.toBe(first);
    expect(attempts).toBe(3);
  });

  it('still schedules both shutter clicks when audio runs', async () => {
    const start = vi.fn();
    const node = { connect: () => node, start, frequency: { value: 0 }, gain: { value: 0 } };
    const { listeners, play } = await setup(class {
      state = 'suspended';
      sampleRate = 1000;
      currentTime = 0;
      async resume() { this.state = 'running'; }
      createBuffer() { return { getChannelData: () => new Float32Array(40) }; }
      createBufferSource() { return node; }
      createBiquadFilter() { return node; }
      createGain() { return node; }
    });
    await listeners.get('keydown')!();
    play();
    expect(start.mock.calls).toEqual([[0], [0.07]]);
  });
});
