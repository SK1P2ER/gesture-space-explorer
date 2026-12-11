const HEARTBEAT_MS = 30_000;
const TIMEOUT_MS = 5_000;

export function startKioskPresence(): void {
  let interval: ReturnType<typeof setInterval> | undefined;
  let active: AbortController | undefined;

  function stop(): void {
    clearInterval(interval);
    interval = undefined;
    active?.abort();
    active = undefined;
  }

  async function send(): Promise<void> {
    if (document.visibilityState !== 'visible' || active) return;
    const controller = new AbortController();
    active = controller;
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const result = await fetch('/api/presence', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal,
      });
      if (active === controller && [401, 403, 404].includes(result.status)) {
        stop();
        document.removeEventListener('visibilitychange', sync);
        window.removeEventListener('pagehide', stop);
        window.removeEventListener('pageshow', sync);
      }
    } catch {
      // An unavailable dashboard has no effect on the Explorer.
    } finally {
      clearTimeout(timeout);
      if (active === controller) active = undefined;
    }
  }

  function sync(): void {
    if (document.visibilityState !== 'visible') {
      stop();
    } else if (interval === undefined) {
      interval = setInterval(() => void send(), HEARTBEAT_MS);
      void send();
    }
  }

  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pagehide', stop);
  window.addEventListener('pageshow', sync);
  sync();
}
