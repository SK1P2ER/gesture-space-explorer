/** What StampToast needs of the page: the HUD's one-line message, and whether the 3D picker owns the screen now. */
export interface StampToastDeps {
  /** Show a short on-screen message (the gesture HUD's flash). */
  flash(text: string): void;
  /** Take the message down at once. */
  hideFlash(): void;
  /** The picker owns the screen: a stamp waits until it closes. Read when a stamp arrives (a getter: no TDZ at boot). */
  owning(): boolean;
  /** How long a shown stamp can still be taken back if the picker opens over it. */
  retainMs?: number;
}

/**
 * Passport stamp notifications while the 3D destination picker may cover the screen. A stamp that arrives while the
 * picker owns the screen waits; one already showing when the picker opens is taken down and waits too (for retainMs
 * after it was shown). Both show once the picker has closed and nothing else covers the screen. Any other message
 * ends the retention: it has replaced the stamp on the HUD.
 */
export class StampToast {
  private pending: string | null = null;
  private active: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly d: StampToastDeps) {}

  /** A new passport stamp: shown now, or held while the picker owns the screen. */
  show(text: string) {
    if (this.d.owning()) {
      this.pending = text;
      return;
    }
    this.active = text;
    this.d.flash(text);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.active === text) this.active = null;
    }, this.d.retainMs ?? 1250);
  }

  /** Any other message: it takes the HUD, so a stamp shown before it is no longer taken back. */
  plainFlash(text: string) {
    this.active = null;
    clearTimeout(this.timer);
    this.d.flash(text);
  }

  /**
   * Once a frame, after the picker's flow has settled. Picker open: a stamp still showing is taken down and held.
   * Closed: a held stamp shows, unless something else covers the screen (`blocked`, read only when one is held).
   */
  frame(owning: boolean, blocked: () => boolean) {
    if (owning) {
      if (this.active !== null) {
        this.pending = this.active;
        this.active = null;
        clearTimeout(this.timer);
        this.d.hideFlash();
      }
    } else if (this.pending !== null && !blocked()) {
      const deferred = this.pending;
      this.pending = null;
      this.show(deferred);
    }
  }
}
