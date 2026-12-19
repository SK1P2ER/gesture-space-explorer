import { type ExperimentReport, type ExperimentRequest, runAstrodynamicsExperiment } from './ephemerisAdapter';

interface WorkerResponse {
  readonly ok: boolean;
  readonly report?: ExperimentReport;
  readonly error?: string;
}

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<ExperimentRequest>) => void) | null;
  postMessage(data: WorkerResponse): void;
};

scope.onmessage = ({ data }) => {
  try {
    const report = runAstrodynamicsExperiment(data);
    scope.postMessage({ ok: true, report });
  } catch (error) {
    scope.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
