import { type ExperimentReport, type ExperimentRequest, runAstrodynamicsExperiment } from './ephemerisAdapter';

export interface AsyncExperimentResult {
  readonly report: ExperimentReport;
  readonly backend: 'worker' | 'sync';
}

interface WorkerResponse {
  readonly ok: boolean;
  readonly report?: ExperimentReport;
  readonly error?: string;
}

/**
 * Execute an astrodynamics experiment off the main thread in a dedicated module Worker
 * (with timeout, AbortSignal cancellation, and automatic synchronous fallback when Worker is unavailable).
 */
export function runExperimentAsync(
  request: ExperimentRequest,
  signal?: AbortSignal,
): Promise<AsyncExperimentResult> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Astrodynamics experiment cancelled', 'AbortError'));
  }

  return new Promise((resolve, reject) => {
    let worker: Worker | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;

    const finish = (result?: AsyncExperimentResult, cancelled = false) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (worker) {
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        worker.terminate();
      }
      if (cancelled) {
        reject(new DOMException('Astrodynamics experiment cancelled', 'AbortError'));
        return;
      }
      if (result) {
        resolve(result);
        return;
      }
      try {
        resolve({ report: runAstrodynamicsExperiment(request), backend: 'sync' });
      } catch (error) {
        reject(error);
      }
    };

    const abort = () => finish(undefined, true);

    try {
      if (typeof Worker === 'undefined') {
        finish();
        return;
      }
      worker = new Worker(new URL('./astro.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (data?.ok && data.report) {
          finish({ report: data.report, backend: 'worker' });
        } else {
          finish();
        }
      };
      worker.onerror = (event) => {
        event.preventDefault();
        finish();
      };
      worker.onmessageerror = () => finish();
      signal?.addEventListener('abort', abort, { once: true });
      timer = setTimeout(() => finish(), 10_000);
      worker.postMessage(request);
    } catch {
      finish();
    }
  });
}
