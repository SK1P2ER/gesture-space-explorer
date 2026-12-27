function untilAborted<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const quit = () => reject(signal.reason);
    if (signal.aborted) quit(); else signal.addEventListener('abort', quit, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', quit));
  });
}

interface Kept<T> { key: string; data: Promise<T>; views: number; done: boolean; controller: AbortController }
/** One load that several views wait for. It stops when the last of them leaves; a finished one is kept. */
export class SharedLoad<T> {
  private kept: Kept<T> | null = null;

  async get(key: string, load: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    if (this.kept?.key !== key) {
      const controller = new AbortController(), started: Kept<T> = { key, data: load(controller.signal), views: 0, done: false, controller };
      this.kept = started;
      started.data.then(() => { started.done = true; }, () => { if (this.kept === started) this.kept = null; });
    }
    const mine = this.kept;
    mine.views++;
    try { return await untilAborted(mine.data, signal); } finally {
      if (--mine.views === 0 && !mine.done) { if (this.kept === mine) this.kept = null; mine.controller.abort(signal?.reason); }
    }
  }
}

/** Ends the work, not only the wait, when it takes too long or its view is left. */
export async function within<T>(ms: number, signal: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  signal?.throwIfAborted();
  const own = new AbortController(), quit = () => own.abort(signal!.reason);
  signal?.addEventListener('abort', quit, { once: true });
  const timer = setTimeout(() => own.abort(new Error(`No answer within ${ms} ms`)), ms);
  try {
    return await untilAborted(work(own.signal), own.signal);
  } catch (error) {
    // A failed member of Promise.all must also stop its still-pending siblings.
    own.abort(error);
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', quit);
  }
}
