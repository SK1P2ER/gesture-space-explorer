import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MissionCheckpoint } from '../src/app/checkpoint';
import { JOURNEY_ROUTE, MOON_RETURN_ROUTE } from '../src/app/journeyStatus';
import { PickerFlowController, type PickerFlowHost, type PickerViewInput } from '../src/app/pickerFlowController';
import type { Intent } from '../src/intents';
import type { PickerActions } from '../src/ui/destinationPickerView';

/** The picker view's stand-in: it keeps the actions the controller gives it. */
class FakeView {
  currentTargets = [];
  focusCardOnOpen = vi.fn();
  constructor(
    readonly scene: unknown,
    readonly nodes: unknown,
    readonly actions: PickerActions,
  ) {}
}

/** Node has no KeyboardEvent: the held Enter's release checks for one. */
class FakeKeyboardEvent extends Event {
  readonly key: string;
  constructor(type: string, init: { key: string }) {
    super(type);
    this.key = init.key;
  }
}

const node = (id: string) => ({ base: { id } });

/**
 * A host with a base view at `at`. The fake bus sends each intent through the controller's gate first, as main.ts's
 * beforeMission does; a chooseDestination that passes sets the mission's destination (the mission accepts it) unless
 * `refuse` is set.
 */
const setup = (at = 'cape', over: Partial<PickerFlowHost> = {}) => {
  const state = { menuOpen: false, passportOpen: false, weightOpen: false, lang: 'en' as const };
  const modes = { mode: 'baseView' };
  const mission = {
    base: node(at) as { base: { id: string } } | null,
    destination: null as { base: { id: string } } | null,
    horizon: null as unknown,
    landmark: null,
    moonObservation: null as 'earth' | 'pad' | null,
    guidedLunarDeparture: false,
    exitHorizon: vi.fn(),
    openJezeroExplore: vi.fn(() => true),
    openMoonExplore: vi.fn(() => true),
  };
  const localSpaceport = {
    active: false,
    requested: false,
    status: 'idle' as 'idle' | 'loading' | 'ready' | 'failed',
    enter: vi.fn(() => {
      localSpaceport.requested = true;
    }),
    map: vi.fn(() => {
      localSpaceport.requested = false;
    }),
  };
  const spaceport = { active: false, close: vi.fn() };
  const win = new EventTarget();
  const doc = new EventTarget();
  const gate: { intent: Intent; caught: boolean }[] = [];
  const bus = { refuse: false, throws: false };
  const saveCheckpoint = vi.fn();
  const dev = vi.fn();
  let ctl!: PickerFlowController;
  const emit = (intent: Intent) => {
    if (bus.throws) throw new Error('bus');
    const caught = ctl.intercept(intent);
    gate.push({ intent, caught });
    if (!caught && intent.type === 'chooseDestination' && !bus.refuse) mission.destination = node(intent.baseId);
  };
  const host = {
    planetarium: false,
    pickerEnabled: true,
    guided: null,
    state,
    modes,
    mission,
    spaceport,
    localSpaceport,
    checkpointPending: () => false,
    buildActive: () => false,
    cinematicActive: () => false,
    previewCamera: () => null,
    photoMode: () => false,
    emit,
    saveCheckpoint,
    flash: vi.fn(),
    canPlanJourney: () => true,
    practiceReady: () => true,
    loadView: async () => ({ DestinationPickerView: FakeView }),
    system: { scene: {}, nodes: [], requestTexture: vi.fn() },
    viewport: () => ({ width: 1280, height: 800 }),
    dev,
    window: win,
    document: doc,
    ...over,
  } as unknown as PickerFlowHost;
  ctl = new PickerFlowController(host);
  return { ctl, host, state, modes, mission, localSpaceport, spaceport, win, doc, gate, bus, saveCheckpoint, dev };
};
const button = () => ({ disabled: false, focus: vi.fn() }) as unknown as HTMLButtonElement;
const frame = (over: Partial<PickerViewInput> = {}): PickerViewInput => ({
  active: true,
  camera: {} as PickerViewInput['camera'],
  studio: false,
  dock: false,
  portMode: undefined,
  handControl: false,
  marker: null,
  reducedMotion: false,
  dt: 0.016,
  flowScreen: 'select',
  now: 0,
  ...over,
});

/** Screen 2 with `id` previewed, confirmed: screen 3 (the mission accepted it). */
const toConfirm = (s: ReturnType<typeof setup>, id = 'jezero') => {
  s.ctl.open();
  s.ctl.choose(id);
  s.ctl.confirm();
};

beforeEach(() => {
  vi.stubGlobal('KeyboardEvent', FakeKeyboardEvent);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PickerFlowController', () => {
  it('makes the picker once and hands it to the DEV hook with the flow', async () => {
    const s = setup();
    const first = s.ctl.load();
    expect(s.ctl.load()).toBe(first);
    await first;
    expect(s.ctl.picker?.view).toBeInstanceOf(FakeView);
    expect(s.dev).toHaveBeenCalledWith({ picker: s.ctl.picker, flow: s.ctl.flow });
    expect(s.ctl.flow?.screen).toBe('closed');
  });

  it("opens the flow on the countdown's 3 only, and swallows its 2 and 1 while the flow owns the screen", async () => {
    const s = setup();
    await s.ctl.load();
    expect(s.ctl.intercept({ type: 'countdown', n: 2 })).toBe(true); // nothing without the 3
    expect(s.ctl.intercept({ type: 'countdown', n: 1 })).toBe(true);
    expect(s.ctl.flow!.screen).toBe('closed');
    expect(s.ctl.intercept({ type: 'countdown', n: 3 })).toBe(true);
    expect(s.ctl.flow!.screen).toBe('select');
    expect(s.ctl.owns()).toBe(true);
    expect(s.ctl.intercept({ type: 'countdown', n: 2 })).toBe(true);
    expect(s.ctl.intercept({ type: 'countdown', n: 1 })).toBe(true);
    expect(s.ctl.flow!.screen).toBe('select');
    s.ctl.choose('jezero');
    s.ctl.confirm();
    expect(s.ctl.flow!.screen).toBe('confirm');
    expect(s.ctl.intercept({ type: 'countdown', n: 3 })).toBe(false); // screen 3: the mission's launch
  });

  it('keeps the Enter that opened screen 3 from launching until it is released', async () => {
    const s = setup();
    await s.ctl.load();
    toConfirm(s);
    s.ctl.back();
    s.ctl.back();
    expect(s.ctl.flow!.screen).toBe('closed');
    const add = vi.spyOn(s.win, 'addEventListener');
    const remove = vi.spyOn(s.win, 'removeEventListener');
    // Enter on screen 1 with a confirmation of this session: screen 3, and that Enter is held.
    expect(s.ctl.intercept({ type: 'select' })).toBe(true);
    expect(s.ctl.flow!.screen).toBe('confirm');
    expect(s.ctl.intercept({ type: 'select' })).toBe(true); // its auto-repeat: not Launch
    s.win.dispatchEvent(new FakeKeyboardEvent('keyup', { key: 'a' }));
    expect(s.ctl.intercept({ type: 'select' })).toBe(true);
    s.win.dispatchEvent(new FakeKeyboardEvent('keyup', { key: 'Enter' }));
    expect(s.ctl.intercept({ type: 'select' })).toBe(false); // a new Enter: Launch
    expect(add.mock.calls.map((c) => c[0])).toEqual(['keyup', 'blur']);
    expect(add.mock.calls[0][2]).toBe(true); // keyup in the capture phase
    expect(remove.mock.calls.map((c) => c[0])).toEqual(['keyup', 'blur']);
  });

  it('releases the held Enter on blur, on visibilitychange and when the flow closes', async () => {
    for (const release of ['blur', 'visibilitychange', 'close'] as const) {
      const s = setup();
      await s.ctl.load();
      toConfirm(s);
      s.ctl.back();
      s.ctl.back();
      const addDoc = vi.spyOn(s.doc, 'addEventListener');
      const removeDoc = vi.spyOn(s.doc, 'removeEventListener');
      s.ctl.intercept({ type: 'select' });
      expect(addDoc).toHaveBeenCalledTimes(1);
      if (release === 'blur') s.win.dispatchEvent(new Event('blur'));
      else if (release === 'visibilitychange') s.doc.dispatchEvent(new Event('visibilitychange'));
      else {
        s.ctl.back();
        s.ctl.back();
        expect(s.ctl.flow!.screen).toBe('closed');
        s.ctl.showJourney();
      }
      expect(removeDoc).toHaveBeenCalledTimes(1);
      expect(s.ctl.flow!.screen).toBe('confirm');
      expect(s.ctl.intercept({ type: 'select' })).toBe(false);
    }
  });

  it('holds no Enter where the flow cannot open', async () => {
    const s = setup();
    await s.ctl.load();
    s.mission.horizon = {};
    const add = vi.spyOn(s.win, 'addEventListener');
    expect(s.ctl.intercept({ type: 'select' })).toBe(true); // swallowed: leave the horizon view first
    expect(add).not.toHaveBeenCalled();
    expect(s.ctl.flow!.screen).toBe('closed');
  });

  it('returns to the ground view it was opened from', async () => {
    const s = setup('cape');
    await s.ctl.load();
    s.localSpaceport.requested = true;
    s.localSpaceport.status = 'loading';
    s.ctl.open();
    expect(s.ctl.flow!.screen).toBe('select');
    expect(s.ctl.fromGround).toBe(true);
    expect(s.localSpaceport.map).toHaveBeenCalledTimes(1);
    s.ctl.back();
    expect(s.ctl.flow!.screen).toBe('closed');
    expect(s.ctl.fromGround).toBe(false);
    expect(s.localSpaceport.enter).toHaveBeenCalledTimes(1);
    expect(s.ctl.shortcutFocus).toBeNull();
    expect(s.saveCheckpoint).toHaveBeenCalledTimes(1);
  });

  it('gives focus back to the journey shortcut that opened the flow', async () => {
    const s = setup(JOURNEY_ROUTE.from);
    const entry = button();
    await s.ctl.planJourney(JOURNEY_ROUTE, entry);
    expect(entry.disabled).toBe(false);
    expect(s.ctl.flow!.screen).toBe('select');
    expect(s.ctl.selected()).toBe(JOURNEY_ROUTE.to);
    expect(s.ctl.picker!.view.focusCardOnOpen).toHaveBeenCalled();
    expect(s.saveCheckpoint).toHaveBeenCalledTimes(1);
    s.ctl.back();
    expect(s.ctl.flow!.screen).toBe('closed');
    expect(s.ctl.shortcutFocus).toBe(entry);
    expect(s.localSpaceport.enter).not.toHaveBeenCalled();
  });

  it('does not plan a journey the host refuses, and says so when planning fails', async () => {
    const refused = setup(JOURNEY_ROUTE.from, { canPlanJourney: () => false });
    const entry = button();
    await refused.ctl.planJourney(JOURNEY_ROUTE, entry);
    expect(refused.ctl.flow!.screen).toBe('closed');
    const failing = setup(JOURNEY_ROUTE.from, { loadView: () => Promise.reject(new Error('offline')) });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await failing.ctl.planJourney(JOURNEY_ROUTE, entry);
    expect(failing.host.flash).toHaveBeenCalledTimes(1);
    expect(entry.disabled).toBe(false);
  });

  it("shows a refused Confirm for five seconds, until the flow's next action", async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const s = setup();
    await s.ctl.load();
    s.bus.refuse = true;
    s.ctl.open();
    s.ctl.choose('jezero');
    s.ctl.confirm();
    expect(s.ctl.flow!.screen).toBe('select');
    expect(s.ctl.viewState(frame({ now: 5999 })).refused).toBe(true);
    expect(s.ctl.viewState(frame({ now: 6000 })).refused).toBe(false);
    now.mockReturnValue(2000);
    s.bus.refuse = false;
    s.ctl.confirm();
    expect(s.ctl.flow!.screen).toBe('confirm');
    expect(s.ctl.viewState(frame({ now: 2001 })).refused).toBe(false);
    s.bus.refuse = true;
    s.mission.destination = null; // the mission dropped it
    s.ctl.back();
    s.ctl.confirm(); // refused again
    expect(s.ctl.viewState(frame({ now: 2001 })).refused).toBe(true);
    s.ctl.back(); // Back clears it
    expect(s.ctl.viewState(frame({ now: 2001 })).refused).toBe(false);
  });

  it("lets the flow's own intents through its gate, and only while it sends them", async () => {
    const s = setup();
    await s.ctl.load();
    s.ctl.open();
    s.ctl.choose('jezero');
    // From elsewhere, a destination choice is only a preview.
    expect(s.ctl.intercept({ type: 'chooseDestination', baseId: 'jezero' })).toBe(true);
    s.ctl.confirm();
    expect(s.gate).toEqual([{ intent: { type: 'chooseDestination', baseId: 'jezero' }, caught: false }]);
    expect(s.ctl.flow!.screen).toBe('confirm');
    s.ctl.confirm(); // Launch
    expect(s.gate.at(-1)).toEqual({ intent: { type: 'launch' }, caught: false });
    expect(s.ctl.intercept({ type: 'chooseDestination', baseId: 'tranquility' })).toBe(true); // the gate again
    // A failing send still closes the gate behind it.
    s.ctl.back();
    s.bus.throws = true;
    expect(() => s.ctl.confirm()).toThrow('bus');
    expect(s.ctl.intercept({ type: 'chooseDestination', baseId: 'tranquility' })).toBe(true);
  });

  it("keeps the Moon's Explore view in the checkpoint while the picker is open from it", async () => {
    const s = setup(MOON_RETURN_ROUTE.from);
    s.mission.horizon = {};
    s.mission.moonObservation = 'pad';
    const snapshot = (): MissionCheckpoint => ({ phase: 'base', baseId: 'tranquility' }) as MissionCheckpoint;
    const before = snapshot();
    s.ctl.patchCheckpoint(before);
    expect(before.lunarExplore).toBeUndefined();
    await s.ctl.planJourney(MOON_RETURN_ROUTE, button(), { fromExplore: true });
    expect(s.mission.exitHorizon).toHaveBeenCalledTimes(1);
    expect(s.ctl.moonExploreBeforePicker).toEqual({ observation: 'pad' });
    const open = snapshot();
    s.ctl.patchCheckpoint(open);
    expect(open).toMatchObject({ lunarExplore: true, moonObservation: 'pad' });
    const elsewhere = { phase: 'travel', baseId: 'tranquility' } as MissionCheckpoint;
    s.ctl.patchCheckpoint(elsewhere);
    expect(elsewhere.lunarExplore).toBeUndefined();
    // Back reopens Explore with that observation and focuses its deck.
    s.ctl.back();
    expect(s.mission.openMoonExplore).toHaveBeenCalledWith('pad');
    expect(s.ctl.focusMoonDeck).toBe(true);
    expect(s.ctl.moonExploreBeforePicker).toBeNull();
    const closed = snapshot();
    s.ctl.patchCheckpoint(closed);
    expect(closed.lunarExplore).toBeUndefined();
  });

  it('keeps no observation it does not have, and forgets the Explore view at launch', async () => {
    const s = setup(MOON_RETURN_ROUTE.from);
    s.mission.horizon = {};
    await s.ctl.planJourney(MOON_RETURN_ROUTE, button(), { fromExplore: true });
    const snap = { phase: 'base', baseId: 'tranquility' } as MissionCheckpoint;
    s.ctl.patchCheckpoint(snap);
    expect(snap.lunarExplore).toBe(true);
    expect('moonObservation' in snap).toBe(false);
    s.ctl.launchStarted('launch');
    expect(s.ctl.moonExploreBeforePicker).toBeNull();
  });

  it("stays out of Guided's way (option A)", async () => {
    const guided = { session: { active: true, stage: 'exploring', destination: null } };
    const s = setup('cape', { guided } as unknown as Partial<PickerFlowHost>);
    await s.ctl.load();
    expect(s.ctl.intercept({ type: 'countdown', n: 3 })).toBe(false);
    s.ctl.open();
    expect(s.ctl.flow!.screen).toBe('closed');
    expect(s.ctl.owns()).toBe(false);
  });

  it('opens the dock on arrival at a globe and remembers ownership for the next frame (planetarium)', async () => {
    const s = setup('jezero', { planetarium: true });
    await s.ctl.load();
    s.ctl.frameStart();
    expect(s.ctl.flow!.screen).toBe('select');
    const owning = s.ctl.owns();
    expect(owning).toBe(true);
    expect(s.ctl.wasOwning).toBe(false);
    s.ctl.settle(owning);
    expect(s.ctl.wasOwning).toBe(true);
    s.ctl.back();
    s.ctl.frameStart(); // the same base: not opened again
    expect(s.ctl.flow!.screen).toBe('closed');
  });
});
