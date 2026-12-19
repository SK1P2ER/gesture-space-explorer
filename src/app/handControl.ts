import type { StringKey } from '../ui/i18n';

/** A fresh history document has lost the previous tab's in-memory camera choice.
 * Only a known first navigation may start automatically. Unknowns stay usable by button. */
export function allowCameraAtBoot(type: PerformanceNavigationTiming['type'] | undefined, discarded: boolean): boolean {
  return type === 'navigate' && !discarded;
}

/** What HandControl needs of a tracking session (app/tracking.ts): its one way to stop. */
export interface StoppableSession {
  dispose(reason?: StringKey): void;
}

/**
 * Who may turn the camera on. The user's own "Turn off camera" holds until they press 🖐 Turn on hand control:
 * nothing the app does by itself (the AstroLife shell handing back the screen) reopens it. Every stop goes through the
 * session's dispose, the same teardown as a hidden page (MediaStreamTrack.stop()).
 */
export class HandControl<S extends StoppableSession> {
  private session: S | null = null;
  private gate: 'auto' | 'return' | 'user';

  constructor(private readonly start: () => S, allowAutoStart = true) {
    this.gate = allowAutoStart ? 'auto' : 'return';
  }

  /** A hidden page or a cached history restore must not auto-resume via the shell. */
  requireActivation() {
    if (this.gate === 'auto') this.gate = 'return';
  }

  /** The newest session, if one was started and not stopped from here. */
  get current() {
    return this.session;
  }

  /** The user turned the camera off, and hasn't turned hand control on since. */
  get offByUser() {
    return this.gate === 'user';
  }

  /** 🖐 Turn on hand control: the user asked, so an earlier "Turn off camera" no longer holds. */
  turnOn() {
    this.gate = 'auto';
    this.session = this.start();
  }

  /** The app wants hand control (at boot, or the shell handing back the screen): not if the user turned the camera off. */
  resume(): boolean {
    if (this.gate !== 'auto') return false;
    this.session = this.start();
    return true;
  }

  /** The user's "Turn off camera". */
  turnOff() {
    this.gate = 'user';
    this.stop('handControlOff');
  }

  /** The app pauses it (the shell takes the screen); the user's choice, if any, stands. */
  pause(reason: StringKey) {
    this.stop(reason);
  }

  private stop(reason: StringKey) {
    const session = this.session;
    this.session = null;
    session?.dispose(reason);
  }
}
