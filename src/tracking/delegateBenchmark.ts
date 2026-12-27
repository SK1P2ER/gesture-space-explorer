import type { Config } from '../config';
import type { Delegate } from './handTracker';
import { LiveDelegateScore } from './liveDelegateScore';

type Assets = { loader: Blob; binary: Blob; model: ArrayBuffer; cfg: Config['tracking'] };
type Scores = Record<Delegate, number | null>;

// Same verified loader and model as the live detector. Avoid an extra
// getUserMedia request and never feed synthetic observations to the user.
async function measure(delegate: Delegate, assets: Assets, signal?: AbortSignal): Promise<number> {
  signal?.throwIfAborted();
  const canvas = new OffscreenCanvas(288, 384);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Benchmark canvas unavailable');
  const worker = new Worker(new URL('./hand.worker.ts', import.meta.url), { name: 'hand-benchmark' });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    return await new Promise<number>((resolve, reject) => {
      abort = () => reject(signal?.reason);
      signal?.addEventListener('abort', abort, { once: true });
      // These include initialization and inference. The existing session
      // startup and camera limits still apply across both trials.
      timer = setTimeout(() => reject(new Error('Benchmark timeout')), delegate === 'CPU' ? 3500 : 5000);
      worker.onerror = e => { e.preventDefault(); reject(new Error(e.message)); };
      let seq = 0;
      const samples: number[] = [];
      worker.onmessage = ({ data }) => {
        try {
          signal?.throwIfAborted();
          if (!seq) {
            if (!data.ready) throw new Error('Benchmark initialization failed');
          } else {
            if (!data.result || data.t !== seq || !Number.isFinite(data.ms) || data.ms < 0) {
              throw new Error('Invalid benchmark reply');
            }
            // Drop the first frame on both delegates, including shader setup.
            if (seq > 1) samples.push(data.ms);
            if (samples.length === 5) return resolve(samples.sort((a, b) => a - b)[2]);
          }
          ctx.fillStyle = '#555';
          ctx.fillRect(0, 0, 288, 384);
          const bitmap = canvas.transferToImageBitmap();
          try { worker.postMessage({ bitmap, t: ++seq }, [bitmap]); }
          catch (error) { bitmap.close(); throw error; }
        } catch (error) { reject(error); }
      };
      worker.postMessage({ ...assets, delegate, edge: 384 });
    });
  } finally {
    clearTimeout(timer);
    if (abort) signal?.removeEventListener('abort', abort);
    worker.onmessage = null;
    worker.terminate();
  }
}

/** Page-local selection for the explicit Redmi auto experiment only. A
 * deliberate still-hand pause never enters a delegate's measured score. */
export class DelegateBenchmark {
  readonly live = new LiveDelegateScore();
  private scores = new Map<number, Scores>();
  private failedLive = new Set<Delegate>();

  failed(delegate: Delegate) { this.failedLive.add(delegate); }

  async choose(assets: Assets, signal?: AbortSignal, cpuFirst = false): Promise<Delegate | null> {
    signal?.throwIfAborted();
    const count = assets.cfg.numHands;
    // The explicit Redmi single-hand profile met its scene budget on CPU
    // even when blank-frame probes favored GPU. Skip both synthetic workers
    // here and let real hand pressure inform the next deliberate restart.
    const direct = cpuFirst && count === 1;
    const cached = direct ? undefined : this.scores.get(count);
    const scores: Scores = cached ?? { CPU: null, GPU: null };
    if (!direct && !cached && !this.failedLive.size) {
      for (const delegate of ['CPU', 'GPU'] as const) {
        try { scores[delegate] = await measure(delegate, assets, signal); }
        catch { /* One trial may time out or be unsupported. */ }
        signal?.throwIfAborted();
      }
      if (scores.CPU !== null && scores.GPU !== null) this.scores.set(count, scores);
    }
    // Only live startup failures exclude a delegate for the rest of the
    // page. An incomplete trial is never cached. If neither completes,
    // retain the original GPU-first fallback.
    let winner: Delegate | null = direct || (scores.CPU !== null && (scores.GPU === null || scores.CPU <= scores.GPU)) ? 'CPU' : 'GPU';
    if (direct || (scores.CPU !== null && scores.GPU !== null)) winner = this.live.choose(count, winner);
    if (this.failedLive.has(winner)) winner = winner === 'GPU' ? 'CPU' : 'GPU';
    if (this.failedLive.has(winner)) winner = null;
    if (typeof document !== 'undefined') {
      const panel = document.getElementById('performance-dashboard');
      if (panel) Object.assign(panel.dataset, {
        benchmarkPolicy: direct ? 'cpu-first' : 'probe',
        benchmarkCpuMs: scores.CPU?.toFixed(2) ?? '',
        benchmarkGpuMs: scores.GPU?.toFixed(2) ?? '',
        benchmarkWinner: winner ?? 'main',
        benchmarkCached: String(!!cached),
      });
    }
    return winner;
  }
}
