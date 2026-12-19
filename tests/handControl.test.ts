import { describe, expect, it } from 'vitest';
import { allowCameraAtBoot, HandControl } from '../src/app/handControl';
import { ACCEPTS } from '../src/app/modes';
import { STRING_KEYS, t, type StringKey } from '../src/ui/i18n';
import { cameraControlAction, canRestartTracking, canTurnOffCamera, type TrackingStatus } from '../src/ui/hud';

describe('🖐 Turn on hand control', () => {
  it.each(['err.disconnected', 'err.tracker', 'err.camera-timeout', 'err.tracking-stopped', 'err.denied', 'err.not-found', 'err.unknown'] as const)(
    'is offered after %s', (reason) => {
      expect(canRestartTracking({ kind: 'keyboard', reason })).toBe(true);
    });

  it.each<TrackingStatus>([
    { kind: 'loading', progress: 0.5 },
    { kind: 'tracking', delegate: 'GPU' },
    { kind: 'keyboard', reason: 'err.insecure' }, // a retry can't add HTTPS
    { kind: 'keyboard', reason: 'err.unsupported' }, // or a camera API
  ])('is not offered while $kind $reason', (status) => {
    expect(canRestartTracking(status)).toBe(false);
  });

  it('works in every mode and has its label in every language', () => {
    for (const accepts of Object.values(ACCEPTS)) expect(accepts.has('restartTracking')).toBe(true);
    expect(STRING_KEYS).toContain('handControlStart');
    for (const lang of ['en', 'my', 'ja'] as const) expect(t('handControlStart', lang)).not.toBe('');
  });
});

describe('Turn off camera', () => {
  it.each<TrackingStatus>([
    { kind: 'loading', progress: 0 },
    { kind: 'loading', progress: 1, waitingForCamera: true },
    { kind: 'tracking', delegate: 'GPU' },
  ])('is offered while $kind', (status) => {
    expect(canTurnOffCamera(status)).toBe(true);
    expect(canRestartTracking(status)).toBe(false); // never both at once
  });

  it.each(['handControlOff', 'handControlPaused', 'err.disconnected', 'err.denied', 'err.insecure'] as const)('is not offered in keyboard mode (%s)', (reason) => {
    expect(canTurnOffCamera({ kind: 'keyboard', reason })).toBe(false);
  });

  it('leaves a neutral status that offers 🖐 Turn on hand control', () => {
    expect(canRestartTracking({ kind: 'keyboard', reason: 'handControlOff' })).toBe(true);
    expect(t('handControlOff', 'en')).not.toMatch(/fail|error|denied|could not/i);
  });

  it('works in every mode and has its labels in every language', () => {
    for (const accepts of Object.values(ACCEPTS)) expect(accepts.has('stopTracking')).toBe(true);
    for (const key of ['cameraOff', 'handControlOff'] as const) {
      expect(STRING_KEYS).toContain(key);
      for (const lang of ['en', 'my', 'ja'] as const) expect(t(key, lang)).not.toBe('');
    }
  });

  it('maps Settings camera action cleanly across loading, tracking, restartable keyboard, and unavailable states', () => {
    expect(cameraControlAction({ kind: 'loading', progress: 0.2 })).toBe('off');
    expect(cameraControlAction({ kind: 'tracking', delegate: 'GPU' })).toBe('off');
    expect(cameraControlAction({ kind: 'keyboard', reason: 'handControlOff' })).toBe('on');
    expect(cameraControlAction({ kind: 'keyboard', reason: 'err.denied' })).toBe('on');
    expect(cameraControlAction({ kind: 'keyboard', reason: 'err.insecure' })).toBeNull();
    expect(cameraControlAction({ kind: 'keyboard', reason: 'err.unsupported' })).toBeNull();
  });
});

/** A session that only records how it was stopped (app/tracking.ts's TrackingSession stops through dispose alone). */
function fakeSessions(allowAutoStart = true) {
  const started: { id: number; disposed: StringKey[]; dispose(reason?: StringKey): void }[] = [];
  const start = () => {
    const session = { id: started.length + 1, disposed: [] as StringKey[], dispose(reason: StringKey = 'err.disconnected') { this.disposed.push(reason); } };
    started.push(session);
    return session;
  };
  return { started, control: new HandControl(start, allowAutoStart) };
}

describe('HandControl: who may turn the camera on', () => {
  it('only permits a known fresh navigation to start automatically', () => {
    expect(allowCameraAtBoot('navigate', false)).toBe(true);
    expect(allowCameraAtBoot('navigate', true)).toBe(false);
    for (const type of ['reload', 'back_forward', undefined] as const) {
      expect(allowCameraAtBoot(type, false)).toBe(false);
    }
  });

  it('returning to the explorer via the shell cannot bypass a reload pause', () => {
    const { control, started } = fakeSessions(false);
    expect(control.resume()).toBe(false);
    control.pause('handControlPaused');
    expect(control.resume()).toBe(false);
    expect(control.offByUser).toBe(false);
    expect(started).toHaveLength(0);
    control.turnOn();
    expect(started).toHaveLength(1);
  });

  it('hiding while the shell owns the screen blocks automatic resume and preserves explicit off', () => {
    const { control, started } = fakeSessions();
    control.resume();
    control.pause('handControlPaused');
    control.requireActivation();
    expect(control.resume()).toBe(false);
    expect(started).toHaveLength(1);
    control.turnOn();
    control.turnOff();
    control.requireActivation();
    expect(control.offByUser).toBe(true);
    expect(control.resume()).toBe(false);
  });

  it('stops the session through its own dispose, with the neutral reason', () => {
    const { started, control } = fakeSessions();
    control.resume();
    control.turnOff();
    expect(started).toHaveLength(1);
    expect(started[0].disposed).toEqual(['handControlOff']);
    expect(control.current).toBeNull();
    expect(control.offByUser).toBe(true);
  });

  it('after Turn off camera, nothing the app does by itself starts a session', () => {
    const { started, control } = fakeSessions();
    control.resume(); // boot
    control.turnOff();
    control.pause('handControlPaused'); // the AstroLife shell takes the screen…
    expect(control.resume()).toBe(false); // …and hands it back
    expect(control.resume()).toBe(false);
    expect(started).toHaveLength(1);
    expect(started[0].disposed).toEqual(['handControlOff']); // the shell's pause stopped nothing twice
    expect(control.offByUser).toBe(true);
  });

  it('only 🖐 Turn on hand control lifts it, and then the shell may pause and resume as before', () => {
    const { started, control } = fakeSessions();
    control.resume();
    control.turnOff();
    control.turnOn();
    expect(started).toHaveLength(2);
    expect(control.current).toBe(started[1]);
    expect(control.offByUser).toBe(false);
    control.pause('handControlPaused');
    expect(started[1].disposed).toEqual(['handControlPaused']);
    expect(control.resume()).toBe(true);
    expect(started).toHaveLength(3);
  });

  it('without Turn off camera the shell resumes hand control as it always did', () => {
    const { started, control } = fakeSessions();
    control.pause('handControlPaused'); // the shell opens first: nothing to stop
    expect(control.resume()).toBe(true);
    control.pause('handControlPaused');
    expect(control.resume()).toBe(true);
    expect(started.map((s) => s.disposed)).toEqual([['handControlPaused'], []]);
  });
});
