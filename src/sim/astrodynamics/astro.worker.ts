import { formatBenchmarkMarkdown, type PrecisionBenchmarkReport, runPrecisionBenchmarkSuite } from './benchmarks';
import { type ExperimentReport, type ExperimentRequest, runAstrodynamicsExperiment } from './ephemerisAdapter';

// Experiments are posted as plain ExperimentRequest payloads (preserving top-level `id`
// for Worker message inspection in smoke tests); benchmarks use a tagged `{ kind: 'benchmark' }`.
export type AstroWorkerRequest = ExperimentRequest | { readonly kind: 'benchmark' };

export type AstroWorkerResponse =
  | { readonly ok: true; readonly report: ExperimentReport }
  | { readonly ok: true; readonly benchmark: PrecisionBenchmarkReport; readonly markdown: string }
  | { readonly ok: false; readonly error?: string };

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<AstroWorkerRequest>) => void) | null;
  postMessage(data: AstroWorkerResponse): void;
};

scope.onmessage = ({ data }) => {
  try {
    if ('kind' in data) {
      if (data.kind === 'benchmark') {
        const benchmark = runPrecisionBenchmarkSuite();
        scope.postMessage({ ok: true, benchmark, markdown: formatBenchmarkMarkdown(benchmark) });
      }
      return;
    }
    const report = runAstrodynamicsExperiment(data);
    scope.postMessage({ ok: true, report });
  } catch (error) {
    scope.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
