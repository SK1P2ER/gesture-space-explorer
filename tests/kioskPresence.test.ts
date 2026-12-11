import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startKioskPresence } from '../src/app/kioskPresence';

describe('kiosk presence client', () => {
  class MockDocument extends EventTarget {
    visibilityState = 'visible';

    changeVisibility(state: string): void {
      this.visibilityState = state;
      this.dispatchEvent(new Event('visibilitychange'));
    }
  }

  const fetchPresence = vi.fn<typeof fetch>();
  let document: MockDocument;

  beforeEach(() => {
    vi.useFakeTimers();
    document = new MockDocument();
    vi.stubGlobal('document', document);
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('fetch', fetchPresence);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    fetchPresence.mockReset();
  });

  it('sends an empty heartbeat only while visible and cancels it immediately on hide', async () => {
    document.visibilityState = 'hidden';
    fetchPresence.mockImplementation(() => new Promise(() => {}));
    startKioskPresence();
    expect(fetchPresence).not.toHaveBeenCalled();

    document.changeVisibility('visible');
    const [path, options] = fetchPresence.mock.calls[0];
    expect(path).toBe('/api/presence');
    expect(options?.method).toBe('POST');
    expect(options?.body).toBeUndefined();

    document.changeVisibility('hidden');
    expect(options?.signal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchPresence).toHaveBeenCalledTimes(1);
  });

  it('backs off until the next interval after an error and stops on revoked enrollment', async () => {
    fetchPresence.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new Response(null, { status: 401 }));
    startKioskPresence();
    await vi.advanceTimersByTimeAsync(29_999);
    expect(fetchPresence).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchPresence).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60_000);
    document.changeVisibility('hidden');
    document.changeVisibility('visible');
    expect(fetchPresence).toHaveBeenCalledTimes(2);
  });

  it('aborts a hanging request at five seconds without retrying immediately', async () => {
    fetchPresence.mockImplementation((_path, options) => new Promise((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new Error('abort')), { once: true });
    }));
    startKioskPresence();
    const signal = fetchPresence.mock.calls[0][1]?.signal;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(signal?.aborted).toBe(true);
    expect(fetchPresence).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(fetchPresence).toHaveBeenCalledTimes(2);
  });
});
