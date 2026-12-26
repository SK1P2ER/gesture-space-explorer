export class AssetError extends Error {
  constructor(readonly url: string, readonly status: number, readonly retryAfterMs = 0) { super(`HTTP ${status} for ${url}`); }
}
export interface Asset { data: ArrayBuffer; type: string }
export interface AssetOptions {
  /** Aborted when the view that needs the file is left: an open request ends, a waiting one never starts. */
  signal?: AbortSignal;
  /** Higher goes first: 2 the rocket and the hand model, 1 the port on the screen, 0 (the default) the planets behind it. */
  priority?: number;
  onProgress?: (fraction: number) => void;
}
interface QueueOptions {
  limit?: number; attempts?: number; baseMs?: number; stallMs?: number;
  random?: () => number; fetch?: (url: string, init?: RequestInit) => Promise<Response>;
}

const MAX_WAIT_MS = 10_000;
/** A broken connection has no status. Of the answers, only these can be different the next time. */
const transient = (error: unknown) => !(error instanceof AssetError) || error.status === 408 || error.status === 429 || error.status >= 500;

/**
 * Downloads the app's large files a few at a time. On some networks the connection to the host is reset while many
 * files share it, and all of them break at once. Each file is then tried again on its own, later each time and never
 * at the same moment as the others, so that a weak connection is not flooded with everything it has just dropped.
 */
export class AssetQueue {
  private open = 0;
  private readonly waiting: { priority: number; go: () => void }[] = [];
  private readonly o: Required<QueueOptions>;
  constructor(options: QueueOptions = {}) {
    this.o = { limit: 3, attempts: 3, baseMs: 500, stallMs: 20_000, random: Math.random, fetch: (url, init) => fetch(url, init), ...options };
  }

  async load(url: string, options: AssetOptions = {}): Promise<Asset> {
    for (let attempt = 1; ; attempt++) {
      await this.enter(options);
      let failure: unknown;
      try { return await this.request(url, options); } catch (error) { failure = error; } finally { this.leave(); }
      options.signal?.throwIfAborted();
      if (attempt >= this.o.attempts || !transient(failure)) throw failure;
      const backoff = this.o.baseMs * 2 ** (attempt - 1) * (.5 + this.o.random() / 2);
      await pause(Math.min(MAX_WAIT_MS, Math.max(backoff, failure instanceof AssetError ? failure.retryAfterMs : 0)), options.signal);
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

  private async request(url: string, { signal, onProgress }: AssetOptions): Promise<Asset> {
    const own = new AbortController(), quit = () => own.abort(signal!.reason);
    signal?.addEventListener('abort', quit, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => own.abort(new Error(`No data for ${this.o.stallMs} ms: ${url}`)), this.o.stallMs); };
    try {
      alive();
      const answer = await this.o.fetch(url, { signal: own.signal });
      if (!answer.ok) {
        void answer.body?.cancel().catch(() => {});
        throw new AssetError(url, answer.status, (Number(answer.headers.get('retry-after')) || 0) * 1000);
      }
      const total = Number(answer.headers.get('content-length')) || 0, parts: Uint8Array[] = [];
      let size = 0;
      const reader = answer.body?.getReader();
      while (reader) {
        alive();
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value); size += value.length;
        if (total) onProgress?.(Math.min(1, size / total));
      }
      onProgress?.(1);
      const data = new Uint8Array(size);
      let at = 0;
      for (const part of parts) { data.set(part, at); at += part.length; }
      return { data: data.buffer, type: answer.headers.get('content-type') ?? '' };
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', quit); }
  }
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const quit = () => { clearTimeout(timer); reject(signal!.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', quit); resolve(); }, ms);
    signal?.addEventListener('abort', quit, { once: true });
  });
}

const queue = new AssetQueue();
/** Every large file goes through one queue, so the cap holds for the whole page. */
export const loadAsset = (url: string, options?: AssetOptions) => queue.load(url, options);

/** Brings the Draco decoder's files into the browser's cache, where DRACOLoader (which tries only once) then finds them. */
export const fetchDecoder = (path: string, signal?: AbortSignal) =>
  Promise.all(['draco_wasm_wrapper.js', 'draco_decoder.wasm'].map((name) => loadAsset(path + name, { signal, priority: 1 })));
