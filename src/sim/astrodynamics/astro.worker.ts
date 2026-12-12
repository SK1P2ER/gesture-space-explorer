import { formatBenchmarkMarkdown, type PrecisionBenchmarkReport, runPrecisionBenchmarkSuite } from './benchmarks';
import { type ExperimentReport, type ExperimentRequest, runAstrodynamicsExperiment } from './ephemerisAdapter';

export type AstroWorkerRequest =
  | { readonly kind: 'experiment'; readonly request: ExperimentRequest }
  | { readonly kind: 'benchmark' };

export interface AstroWorkerResponse {
  readonly ok: boolean;
  readonly report?: ExperimentReport;
  readonly benchmark?: PrecisionBenchmarkReport;
  readonly markdown?: string;
  readonly error?: string;
}

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<AstroWorkerRequest>) => void) | null;
  postMessage(data: AstroWorkerResponse): void;
};

scope.onmessage = ({ data }) => {
  try {
    if (data.kind === 'benchmark') {
      const benchmark = runPrecisionBenchmarkSuite();
      scope.postMessage({ ok: true, benchmark, markdown: formatBenchmarkMarkdown(benchmark) });
      return;
    }
    const report = runAstrodynamicsExperiment(data.request);
    scope.postMessage({ ok: true, report });
  } catch (error) {
    scope.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
