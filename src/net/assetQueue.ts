export class AssetError extends Error {
  constructor(readonly url: string, readonly status: number, readonly retryAfterMs = 0) { super(`HTTP ${status} for ${url}`); }
}
export interface Asset { data: ArrayBuffer; type: string }
interface Started { parts: Uint8Array[]; size: number; total: number; tag: string; type: string }
export interface AssetOptions {
  /** Aborted when the view that needs the file is left: an open request ends, a waiting one never starts. */
  signal?: AbortSignal;
  /** Higher goes first: 2 the rocket and the hand model, 1 the port on the screen, 0 (the default) the planets behind it. */
  priority?: number;
  /** Called for every part that arrives; 0 while the size is unknown. */
  onProgress?: (fraction: number) => void;
}
interface QueueOptions {
  limit?: number; attempts?: number; baseMs?: number; stallMs?: number;
  /** A try that adds this much to a file that can be resumed is not counted. The file's size bounds how often that happens. */
  stepBytes?: number;
  random?: () => number; fetch?: (url: string, init?: RequestInit) => Promise<Response>;
}

const MAX_WAIT_MS = 10_000;
/** Doubles with every try; half of it is chance, so that files lost together do not come back together. */
export const backoff = (attempt: number, baseMs = 500, random = Math.random) => baseMs * 2 ** (attempt - 1) * (.5 + random() / 2);
/** A broken connection has no status. Of the answers, only these can be different the next time. */
const transient = (error: unknown) => !(error instanceof AssetError) || error.status === 408 || error.status === 429 || error.status >= 500;

/**
 * Downloads the app's large files a few at a time. On some networks the connection to the host is reset while many
 * files share it, and all of them break at once. Each file is then tried again on its own, from where it stopped, later each
 * time and not at the same moment as the others, so that a weak connection is not flooded with everything it has just dropped.
 */
export class AssetQueue {
  private open = 0;
  private readonly waiting: { priority: number; go: () => void }[] = [];
  private readonly o: Required<QueueOptions>;
  constructor(options: QueueOptions = {}) {
    this.o = { limit: 3, attempts: 3, baseMs: 500, stallMs: 20_000, stepBytes: 1_000_000, random: Math.random, fetch: (url, init) => fetch(url, init), ...options };
  }

  async load(url: string, options: AssetOptions = {}): Promise<Asset> {
    const file: Started = { parts: [], size: 0, total: 0, tag: '', type: '' };
    let kept = 0;
    for (let attempt = 1; ; attempt++) {
      await this.enter(options);
      let failure: unknown;
      try { return await this.request(url, options, file); } catch (error) { failure = error; } finally { this.leave(); }
      options.signal?.throwIfAborted();
      if (!transient(failure)) throw failure;
      if (file.tag && file.size >= kept + this.o.stepBytes) { kept = file.size; attempt = 0; }
      else if (attempt >= this.o.attempts) throw failure;
      const wait = backoff(Math.max(1, attempt), this.o.baseMs, this.o.random);
      await pause(Math.min(MAX_WAIT_MS, Math.max(wait, failure instanceof AssetError ? failure.retryAfterMs : 0)), options.signal);
    }
  }

  private enter({ signal, priority = 0 }: AssetOptions): Promise<void> {
    signal?.throwIfAborted();
    if (this.open < this.o.limit) { this.open++; return Promise.resolve(); }
    return new Promise((resolve, reject) => {
      const turn = { priority, go: () => { signal?.removeEventListener('abort', quit); resolve(); } };
      const quit = () => { this.waiting.splice(this.waiting.indexOf(turn), 1); reject(signal!.reason); };
      signal?.addEventListener('abort', quit, { once: true });
      const at = this.waiting.findIndex((other) => other.priority < priority);
      this.waiting.splice(at < 0 ? this.waiting.length : at, 0, turn);
    });
  }
  /** Hands the place to the next file, or frees it. */
  private leave() { const next = this.waiting.shift(); if (next) next.go(); else this.open--; }

  /** One try. What arrives is kept in `file`, so that the next try can go on from there. */
  private async request(url: string, { signal, onProgress }: AssetOptions, file: Started): Promise<Asset> {
    const own = new AbortController(), quit = () => own.abort(signal!.reason);
    signal?.addEventListener('abort', quit, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => own.abort(new Error(`No data for ${this.o.stallMs} ms: ${url}`)), this.o.stallMs); };
    try {
      alive();
      // The server goes on only if the file is still the same one; otherwise it sends all of it.
      const from = file.tag ? file.size : 0;
      const answer = await this.o.fetch(url, { signal: own.signal, ...(from && { headers: { Range: `bytes=${from}-`, 'If-Range': file.tag } }) });
      const header = (name: string) => answer.headers.get(name) ?? '', plain = !header('content-encoding');
      const resumed = answer.status === 206 && plain && from > 0 && header('content-range').startsWith(`bytes ${from}-`);
      // An answer such as 503 says nothing about the file: what came before it still counts.
      if (!resumed && (answer.ok || answer.status === 416)) { file.parts = []; file.size = 0; file.tag = ''; }
      if (!answer.ok || (answer.status === 206 && !resumed)) {
        void answer.body?.cancel().catch(() => {});
        if (from && (answer.ok || answer.status === 416)) throw new Error(`The rest of ${url} did not come`);
        throw new AssetError(url, answer.status, (Number(header('retry-after')) || 0) * 1000);
      }
      if (!resumed) {
        // A compressed answer has a weak tag; the plain bytes that a range is made of carry the same one, strong.
        file.tag = header('etag').replace(/^W\//, ''); file.type = header('content-type');
        file.total = plain ? Number(header('content-length')) || 0 : 0;
      }
      const reader = answer.body?.getReader();
      while (reader) {
        alive();
        const { done, value } = await reader.read();
        if (done) break;
        file.parts.push(value); file.size += value.length;
        onProgress?.(file.total ? Math.min(1, file.size / file.total) : 0);
      }
      if (file.size < file.total) throw new Error(`${url} ended after ${file.size} of ${file.total} bytes`);
      onProgress?.(1);
      const data = new Uint8Array(file.size);
      let at = 0;
      for (const part of file.parts) { data.set(part, at); at += part.length; }
      return { data: data.buffer, type: file.type };
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', quit); }
  }
}

export function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const quit = () => { clearTimeout(timer); reject(signal!.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', quit); resolve(); }, ms);
    signal?.addEventListener('abort', quit, { once: true });
  });
}

const queue = new AssetQueue();
/** Every large file goes through one queue, so the cap holds for the whole page. */
export const loadAsset = (url: string, options?: AssetOptions) => queue.load(url, options);
