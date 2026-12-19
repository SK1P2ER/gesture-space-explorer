// Off-main-thread Worker bridge for astrodynamics experiments and precision benchmarks.
// Uses type-only imports so heavy numerical solvers never run on or bundle into the UI thread;
// Worker failures and timeouts always resolve to structured error objects instead of falling back synchronously.

import type { AstroWorkerRequest, AstroWorkerResponse } from './astro.worker';
import type { PrecisionBenchmarkReport } from './benchmarks';
import type { ExperimentReport, ExperimentRequest } from './ephemerisAdapter';

export type WorkerErrorKind = 'timeout' | 'worker' | 'unavailable';

export type AsyncExperimentResult =
  | { readonly ok: true; readonly report: ExperimentReport }
  | { readonly ok: false; readonly error: WorkerErrorKind; readonly message: string };

export type AsyncBenchmarkResult =
  | { readonly ok: true; readonly benchmark: PrecisionBenchmarkReport; readonly markdown: string }
  | { readonly ok: false; readonly error: WorkerErrorKind; readonly message: string };

function runWorkerTask<T extends { readonly ok: boolean }>(
  payload: AstroWorkerRequest,
  timeoutMs: number,
  labels: { readonly cancel: string; readonly timeout: string; readonly failed: string },
  parseSuccess: (data: AstroWorkerResponse) => T | null,
  makeError: (error: WorkerErrorKind, message: string) => T,
  signal?: AbortSignal,
): Promise<T> {
  const cancelled = () => new DOMException(labels.cancel, 'AbortError');
  if (signal?.aborted) return Promise.reject(cancelled());
  if (typeof Worker === 'undefined') {
    return Promise.resolve(makeError('unavailable', 'Astrodynamics Worker is unavailable.'));
  }

  return new Promise((resolve, reject) => {
    let worker: Worker | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;

    const finish = (result?: T) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (worker) {
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        worker.terminate();
      }
      if (result) resolve(result);
      else reject(cancelled());
    };

    const abort = () => finish();
    const failed = (message = labels.failed) => finish(makeError('worker', message));

    try {
      worker = new Worker(new URL('./astro.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<AstroWorkerResponse>) => {
        const parsed = data ? parseSuccess(data) : null;
        if (parsed) finish(parsed);
        else failed(data && !data.ok ? data.error : undefined);
      };
      worker.onerror = (event) => {
        event.preventDefault();
        failed();
      };
      worker.onmessageerror = () => failed();
      signal?.addEventListener('abort', abort, { once: true });
      timer = setTimeout(() => finish(makeError('timeout', labels.timeout)), timeoutMs);
      worker.postMessage(payload);
    } catch {
      failed();
    }
  });
}

export function runExperimentAsync(
  request: ExperimentRequest,
  signal?: AbortSignal,
): Promise<AsyncExperimentResult> {
  return runWorkerTask<AsyncExperimentResult>(
    request,
    10_000,
    {
      cancel: 'Astrodynamics experiment cancelled',
      timeout: 'The astrodynamics experiment timed out.',
      failed: 'Astrodynamics Worker failed.',
    },
    (data) => (data.ok && 'report' in data ? { ok: true, report: data.report } : null),
    (error, message) => ({ ok: false, error, message }),
    signal,
  );
}

/**
 * Execute the numerical-calculus & physics precision benchmark suite strictly off the main thread,
 * returning structured results plus Markdown tables (or a structured Worker error on failure/timeout).
 */
export function runBenchmarkAsync(signal?: AbortSignal): Promise<AsyncBenchmarkResult> {
  return runWorkerTask<AsyncBenchmarkResult>(
    { kind: 'benchmark' },
    15_000,
    {
      cancel: 'Astrodynamics benchmark cancelled',
      timeout: 'The astrodynamics benchmark timed out.',
      failed: 'Astrodynamics benchmark Worker failed.',
    },
    (data) =>
      data.ok && 'benchmark' in data
        ? { ok: true, benchmark: data.benchmark, markdown: data.markdown }
        : null,
    (error, message) => ({ ok: false, error, message }),
    signal,
  );
}
