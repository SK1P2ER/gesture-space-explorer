// Immersive mode: after a few seconds without input (touch, mouse, keys or a
// hand gesture), the UI fades out so the sky has the whole screen; any input
// brings it back. Pure: the caller reports input and asks each frame.

export const IDLE_MS = 3000;

export interface IdleContext {
  /** Something must stay on screen: a mission HUD (Launch, Travel, Docking), an open panel or menu. */
  pinned: boolean;
}

export class IdleTracker {
  private lastInput: number;

  constructor(now: number, private readonly idleMs = IDLE_MS) {
    this.lastInput = now;
  }

  /** Any input at all. */
  input(now: number) {
    this.lastInput = now;
  }

  /** Whether the UI should be faded now. While pinned, the idle clock keeps restarting. */
  immersive(now: number, ctx: IdleContext): boolean {
    if (ctx.pinned) {
      this.lastInput = now;
      return false;
    }
    return now - this.lastInput >= this.idleMs;
  }
}

/** Native touch clicks may be hit-tested after pointerup. Hold the HUD layout
 * until click, with a short grace period for releases that produce no click.
 * This never activates a control or changes camera ownership. */
export class CameraStopPress {
  private pointer: number | null = null;
  private until = 0;

  begin(id: number) {
    this.pointer = id;
    this.until = Infinity;
  }

  release(id: number, now: number) {
    if (this.pointer === id) this.until = now + 500;
  }

  clear(id?: number) {
    if (id === undefined || this.pointer === id) this.pointer = null;
  }

  holding(now: number) {
    return this.pointer !== null && now < this.until;
  }
}
