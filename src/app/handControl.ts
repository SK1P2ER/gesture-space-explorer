import type { StringKey } from '../ui/i18n';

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
  private userOff = false;

  constructor(private readonly start: () => S) {}

  /** The newest session, if one was started and not stopped from here. */
  get current() {
    return this.session;
  }

  /** The user turned the camera off, and hasn't turned hand control on since. */
  get offByUser() {
    return this.userOff;
  }

  /** 🖐 Turn on hand control: the user asked, so an earlier "Turn off camera" no longer holds. */
  turnOn() {
    this.userOff = false;
    this.session = this.start();
  }

  /** The app wants hand control (at boot, or the shell handing back the screen): not if the user turned the camera off. */
  resume(): boolean {
    if (this.userOff) return false;
    this.session = this.start();
    return true;
  }

  /** The user's "Turn off camera". */
  turnOff() {
    this.userOff = true;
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
