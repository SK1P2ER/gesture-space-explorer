import type { AstroWorkerResponse } from './astro.worker';
import { formatBenchmarkMarkdown, type PrecisionBenchmarkReport, runPrecisionBenchmarkSuite } from './benchmarks';
import { type ExperimentReport, type ExperimentRequest, runAstrodynamicsExperiment } from './ephemerisAdapter';

export interface AsyncExperimentResult {
  readonly report: ExperimentReport;
  readonly backend: 'worker' | 'sync';
}

export interface AsyncBenchmarkResult {
  readonly benchmark: PrecisionBenchmarkReport;
  readonly markdown: string;
  readonly backend: 'worker' | 'sync';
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
      worker.onmessage = ({ data }: MessageEvent<AstroWorkerResponse>) => {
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
      worker.postMessage({ kind: 'experiment', request });
    } catch {
      finish();
    }
  });
}

/**
 * Execute the full numerical-calculus & physics precision benchmark suite off the main thread,
 * returning structured results plus publication-ready Markdown tables.
 */
export function runBenchmarkAsync(signal?: AbortSignal): Promise<AsyncBenchmarkResult> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Astrodynamics benchmark cancelled', 'AbortError'));
  }

  return new Promise((resolve, reject) => {
    let worker: Worker | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;

    const finish = (result?: AsyncBenchmarkResult, cancelled = false) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (worker) {
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        worker.terminate();
      }
      if (cancelled) {
        reject(new DOMException('Astrodynamics benchmark cancelled', 'AbortError'));
        return;
      }
      if (result) {
        resolve(result);
        return;
      }
      try {
        const benchmark = runPrecisionBenchmarkSuite();
        resolve({ benchmark, markdown: formatBenchmarkMarkdown(benchmark), backend: 'sync' });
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
      worker.onmessage = ({ data }: MessageEvent<AstroWorkerResponse>) => {
        if (data?.ok && data.benchmark && data.markdown) {
          finish({ benchmark: data.benchmark, markdown: data.markdown, backend: 'worker' });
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
      timer = setTimeout(() => finish(), 15_000);
      worker.postMessage({ kind: 'benchmark' });
    } catch {
      finish();
    }
  });
}
