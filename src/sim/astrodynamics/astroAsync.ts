import type { ExperimentReport, ExperimentRequest } from './ephemerisAdapter';

export type AsyncExperimentResult =
  | { readonly ok: true; readonly report: ExperimentReport }
  | { readonly ok: false; readonly error: 'timeout' | 'worker' | 'unavailable'; readonly message: string };

type WorkerResponse =
  | { readonly ok: true; readonly report: ExperimentReport }
  | { readonly ok: false; readonly error?: string };

export function runExperimentAsync(
  request: ExperimentRequest,
  signal?: AbortSignal,
): Promise<AsyncExperimentResult> {
  const cancelled = () => new DOMException('Astrodynamics experiment cancelled', 'AbortError');
  if (signal?.aborted) return Promise.reject(cancelled());
  if (typeof Worker === 'undefined') {
    return Promise.resolve({ ok: false, error: 'unavailable', message: 'Astrodynamics Worker is unavailable.' });
  }

  return new Promise((resolve, reject) => {
    let worker: Worker | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;

    const finish = (result?: AsyncExperimentResult) => {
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
    const failed = (message = 'Astrodynamics Worker failed.') =>
      finish({ ok: false, error: 'worker', message });

    try {
      worker = new Worker(new URL('./astro.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (data?.ok && data.report) finish({ ok: true, report: data.report });
        else failed(data?.ok === false ? data.error : undefined);
      };
      worker.onerror = (event) => {
        event.preventDefault();
        failed();
      };
      worker.onmessageerror = () => failed();
      signal?.addEventListener('abort', abort, { once: true });
      timer = setTimeout(() => finish({
        ok: false, error: 'timeout', message: 'The astrodynamics experiment timed out.',
      }), 10_000);
      worker.postMessage(request);
    } catch {
      failed();
    }
  });
}
