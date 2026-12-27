import type { HandTracker } from './handTracker';

// One-way failover. Keep ownership of the existing camera in TrackingSession.
// Clear held gestures before each switch. The explicit GPU experiment nests
// this wrapper to recover first onto Lite CPU, then Full CPU if needed.
export function withFullRecovery(lite: HandTracker, startFull: (signal: AbortSignal) => Promise<HandTracker>,
  signal?: AbortSignal): HandTracker {
  let active = lite;
  let disposed = false;
  let stopRun = () => {};
  function dispose() {
    if (disposed) return;
    disposed = true;
    signal?.removeEventListener('abort', dispose);
    stopRun();
    active.dispose();
  }
  signal?.addEventListener('abort', dispose, { once: true });
  if (signal?.aborted) dispose();
  return {
    get delegate() { return active.delegate; },
    dispose,
    run(video, onFrame, onFatal) {
      if (disposed) throw new Error('Disposed tracker');
      stopRun();
      const recovery = new AbortController();
      let stopped = false;
      let switching = false;
      let stopDetector = () => {};
      const stop = () => {
        if (stopped) return;
        stopped = true;
        recovery.abort();
        stopDetector();
      };
      stopRun = stop;
      const recover = async () => {
        if (stopped || switching) return;
        switching = true;
        lite.dispose();
        const deadline = setTimeout(() => recovery.abort(), 20_000);
        try {
          onFrame({t: performance.now(), hands: []}, 0);
          if (stopped) return;
          const full = await startFull(recovery.signal);
          if (recovery.signal.aborted) {
            full.dispose();
            recovery.signal.throwIfAborted();
          }
          active = full;
          stopDetector = full.run(video, onFrame, onFatal);
          if (stopped) stopDetector();
        } catch (error) {
          if (!stopped) onFatal(error);
        } finally {
          clearTimeout(deadline);
        }
      };
      stopDetector = active.run(video, onFrame, active === lite ? recover : onFatal);
      if (stopped) stopDetector();
      return stop;
    },
  };
}
