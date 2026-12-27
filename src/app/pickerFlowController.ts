import { baseOn } from '../data/bases';
import type { Intent } from '../intents';
import type { LocalSpaceport } from '../scene/localSpaceport';
import type { DestinationPreviewCamera } from '../scene/destinationPreviewCamera';
import type { SolarSystem } from '../scene/solarSystem';
import type { DestinationPickerView, PickerFrame, PickerScreen } from '../ui/destinationPickerView';
import { t } from '../ui/i18n';
import type { SpaceportEntry } from '../ui/spaceportEntry';
import type { MissionCheckpoint } from './checkpoint';
import { DestinationFlow, type FlowMission, type FlowScreen } from './destinationFlow';
import {
  DestinationPicker,
  type PickerAction,
  type PickerInput,
  pickerDestinations,
  pickerIntents,
} from './destinationPicker';
import type { GuidedMission } from './guidedMission';
import type { LandmarkId } from './jezeroLandmarks';
import { MOON_RETURN_ROUTE, MOON_ROUTE, RETURN_ROUTE, type JourneyRoute } from './journeyStatus';
import type { Mission } from './mission';
import type { ModeMachine } from './modes';
import type { MoonObservationId } from './moonObservations';
import type { AppState } from './state';

export interface Picker {
  logic: DestinationPicker;
  view: DestinationPickerView;
}

/**
 * What the controller reads and calls in the host (main.ts). Objects that exist before the controller is made are
 * passed as they are; everything main.ts declares further down is a getter or a callback, read only when used, so
 * nothing here can meet a binding before its declaration.
 */
export interface PickerFlowHost {
  readonly mobileDevice?: boolean;
  /** ?flags=planetarium: the picker is a dock beside the globe, with inspect and the journey plan. */
  planetarium: boolean;
  /** The picker and the flow exist at all (the flags, or the Tanegashima ground link). */
  pickerEnabled: boolean;
  guided: GuidedMission | null;
  state: Pick<AppState, 'menuOpen' | 'passportOpen' | 'weightOpen' | 'lang'> & Partial<Pick<AppState, 'passport'>>;
  modes: Pick<ModeMachine, 'mode'>;
  mission: Pick<
    Mission,
    | 'base'
    | 'destination'
    | 'horizon'
    | 'landmark'
    | 'moonObservation'
    | 'guidedLunarDeparture'
    | 'exitHorizon'
    | 'openJezeroExplore'
    | 'openMoonExplore'
  >;
  spaceport: Pick<SpaceportEntry, 'active' | 'close'>;
  localSpaceport: Pick<LocalSpaceport, 'active' | 'requested' | 'status' | 'enter' | 'map'>;
  /** The saved-mission offer is unanswered. */
  checkpointPending(): boolean;
  buildActive(): boolean;
  cinematicActive(): boolean;
  previewCamera(): DestinationPreviewCamera | null;
  /** The page is in photo mode. */
  photoMode(): boolean;
  emit(intent: Intent): void;
  saveCheckpoint(): void;
  flash(text: string): void;
  canPlanJourney(route: JourneyRoute, fromExplore: boolean): boolean;
  /** The Jezero practice owns the screen and is ready to confirm. */
  practiceReady(): boolean;
  /** The picker view's module (loaded once, on first use). */
  loadView(): Promise<{ DestinationPickerView: typeof DestinationPickerView }>;
  system: Pick<SolarSystem, 'scene' | 'nodes' | 'requestTexture'>;
  viewport(): { width: number; height: number };
  /** DEV: the picker and the flow, once the picker is made (the browser tests read them). */
  dev?(exposed: { picker: Picker; flow: DestinationFlow | null }): void;
  /** Where the held Enter's keyup and blur arrive (`window`), and its visibilitychange (`document`). */
  window?: EventTarget;
  document?: EventTarget;
}

/** What the host passes for the picker view's frame; the controller adds the rest (its own state and the flow's). */
export interface PickerViewInput {
  active: boolean;
  camera: PickerFrame['camera'];
  studio: boolean;
  dock: boolean;
  portMode: PickerFrame['portMode'];
  handControl: boolean;
  marker: PickerFrame['marker'];
  reducedMotion: boolean;
  dt: number;
  flowScreen: FlowScreen;
  now: number;
}

/** The journey shortcuts' options (planJourney). */
export interface PlanOptions {
  fromExplore?: boolean;
  fromPractice?: boolean;
  guidedMoon?: boolean;
}

/**
 * The 3D destination picker and free mode's screen flow (the owner's contract, 2026-11-14): 1 base overview → 2
 * destination selection → 3 journey confirmation → launch. Screen 2's choice is a preview (the mission and its
 * checkpoint do not change); Confirm sets the destination and screen 3 opens only once the mission has accepted it.
 * Guided keeps its own flow (option A).
 *
 * The controller owns the picker (made on first use), the flow and their state: inspecting and the journey plan
 * (planetarium), the dock's base, the port preview, the held Enter, the journey shortcut that opened the flow and
 * where Back returns to. main.ts keeps the frame loop's order and calls in at the same points as before.
 */
export class PickerFlowController {
  private _picker: Picker | null = null;
  private _flow: DestinationFlow | null;
  private loading: Promise<void> | null = null;
  private _wasOwning = false;
  /**
   * Opened from the Tanegashima ground view: that view is set aside (the existing Earth-map switch, the ground scene
   * kept loaded but not drawn: one renderer draws one scene) and Back restores it. Not a base entry, not a stamp, no
   * choice.
   */
  private _fromGround = false;
  /** Null denotes the wide Explore view; undefined means the picker was opened elsewhere. */
  private returnExploreLandmark: LandmarkId | null | undefined;
  private _inspecting = false;
  private _journeyOpen = false;
  private dockBase: string | null = null;
  private portPreview: string | null = null;
  private generation = 0;
  private refusedAt = -Number.POSITIVE_INFINITY;
  /** Set while the flow sends its own intents (Confirm, Launch): the flow's gate lets exactly those through. */
  private sending = false;
  /**
   * The Details dialog is open: 👆 selection and 👍 confirmation pause (only they: the mission, time and the rest go
   * on). Opening cancels a hold in progress; closing makes a 👍 still held owe a release (fresh input), like a screen
   * change.
   */
  private detailsOpen = false;
  private enterHeld = false;
  /** The journey shortcut that opened the flow: focus goes back to it when Back closes the flow. */
  private shortcutEntry: HTMLButtonElement | null = null;
  private pendingMoonGuide: boolean | undefined;
  private _moonExploreBeforePicker: { observation: MoonObservationId | null } | null = null;

  /** One-shot requests the host's frame loop carries out and clears. */
  openPortOverview = false;
  shortcutFocus: HTMLButtonElement | null = null;
  focusRestoredJezeroReturn = false;
  focusMoonDeck = false;

  constructor(private readonly h: PickerFlowHost) {
    this._flow = h.pickerEnabled ? new DestinationFlow() : null;
  }

  get picker() {
    return this._picker;
  }
  get flow() {
    return this._flow;
  }
  get inspecting() {
    return this._inspecting;
  }
  get journeyOpen() {
    return this._journeyOpen;
  }
  /** Opened from the Tanegashima ground view (Back restores it). */
  get fromGround() {
    return this._fromGround;
  }
  /** The picker owned the screen last frame (Guided's destination step reads it). */
  get wasOwning() {
    return this._wasOwning;
  }
  /** Opened from the Moon's Explore view: what Back reopens, and what the checkpoint keeps meanwhile. */
  get moonExploreBeforePicker() {
    return this._moonExploreBeforePicker;
  }

  inspect() {
    if (!this.h.planetarium || !this.owns() || this.guidedStep() || this.inputBlocked() || !this.selected()) return;
    this._inspecting = !this._inspecting;
    this._journeyOpen = false;
    this._picker?.logic.screenChanged(true);
  }

  togglePlan() {
    if (
      !this.h.planetarium ||
      !this.owns() ||
      this.inputBlocked() ||
      this._flow?.screen !== 'select' ||
      !this.selected()
    )
      return;
    this._journeyOpen = !this._journeyOpen;
    this._inspecting = false;
    this._picker?.logic.screenChanged(true);
  }

  /** The destination preview camera stopped framing: inspecting ends with it. */
  previewEnded() {
    this._inspecting = false;
  }

  inputBlocked() {
    const { state } = this.h;
    return (
      this.detailsOpen ||
      (this.h.planetarium && (state.menuOpen || state.passportOpen || state.weightOpen || this.h.photoMode()))
    );
  }

  details(open: boolean) {
    this.detailsOpen = open;
    if (open) this._picker?.logic.standDown();
    else this._picker?.logic.screenChanged(this.h.planetarium);
  }

  /** Makes the picker (its view's module loads once); a failed load may be tried again. */
  load() {
    this.loading ??= this.h
      .loadView()
      .then(({ DestinationPickerView }) => {
        const { system } = this.h;
        this._picker = {
          logic: new DestinationPicker(),
          view: new DestinationPickerView(system.scene, system.nodes, {
            choose: (baseId) => this.choose(baseId),
            confirm: (screen) => this.confirm(screen),
            inspect: () => this.inspect(),
            plan: () => this.togglePlan(),
            openPort: () => this.showPort(),
            openWorlds: () => this.showWorlds(),
            open: () => this.open(),
            showJourney: () => this.showJourney(),
            back: () => this.back(),
            requestTexture: (bodyId) => system.requestTexture(bodyId),
            details: (open) => this.details(open),
          }),
        };
        const { width, height } = this.h.viewport();
        this._picker.logic.setViewport(width, height);
        this.h.dev?.({ picker: this._picker, flow: this._flow });
      })
      .catch((error: unknown) => {
        this.loading = null;
        throw error;
      });
    return this.loading;
  }

  /** Guided's destination step is up (it owns the picker then). */
  guidedStep() {
    return !!this.h.guided?.session.active && this.h.guided.session.stage === 'destination';
  }

  /** The mission as the flow reads it (fresh each time). A Guided session blocks the free-mode flow (option A). */
  flowMission(): FlowMission {
    const { mission } = this.h;
    return {
      baseId: mission.base?.base.id ?? null,
      destinationId: mission.destination?.base.id ?? null,
      mode: this.h.modes.mode,
      blocked: this.h.checkpointPending() || !!this.h.guided?.session.active,
    };
  }

  flowOpen() {
    return !!this._flow && this._flow.screen !== 'closed';
  }

  /** After any flow action: a new screen restarts the 👆 focus and makes a held 👍 owe a release (no timer involved). */
  flowChanged() {
    if (this._flow?.screen === 'closed') {
      this.returnExploreLandmark = undefined;
      this.releaseEnter();
    }
    if (!this._flow || this._flow.generation === this.generation) return;
    this.generation = this._flow.generation;
    this._journeyOpen = false;
    this._picker?.logic.screenChanged(this.h.planetarium);
  }

  /**
   * The page's Enter that opened the flow (screen 1 → 2 or 3) is spent: while it is still held, its auto-repeat must
   * not be screen 3's Launch. Released by its keyup, or by losing focus (no keyup comes then: nothing is held
   * afterwards and the keyboard is not left blocked), or when the flow closes. The listeners live only while that
   * Enter is held: one set at most, removed with the release.
   */
  private readonly releaseEnter = (e?: Event) => {
    if (e instanceof KeyboardEvent && e.key !== 'Enter') return;
    if (!this.enterHeld) return;
    this.enterHeld = false;
    const win = this.h.window ?? window;
    win.removeEventListener('keyup', this.releaseEnter, true);
    win.removeEventListener('blur', this.releaseEnter);
    (this.h.document ?? document).removeEventListener('visibilitychange', this.releaseEnter);
  };

  private holdEnter() {
    if (this.enterHeld) return;
    this.enterHeld = true;
    const win = this.h.window ?? window;
    win.addEventListener('keyup', this.releaseEnter, true);
    win.addEventListener('blur', this.releaseEnter);
    (this.h.document ?? document).addEventListener('visibilitychange', this.releaseEnter);
  }

  /** The picker owns destination input now: flag on, a base view, nothing else in charge, no saved-mission offer pending. */
  owns() {
    const { mission } = this.h;
    if (
      !this._picker ||
      this.h.checkpointPending() ||
      this.h.spaceport.active ||
      this.h.localSpaceport.active ||
      mission.horizon ||
      this.h.buildActive() ||
      this.h.cinematicActive()
    )
      return false;
    if (this.h.modes.mode !== 'baseView' || !mission.base) return false;
    return this.h.guided?.session.active ? this.guidedStep() : this.flowOpen();
  }

  /** What the orbs and the card show as chosen: Guided's choice, screen 2's preview, or screen 3's confirmed destination. */
  selected() {
    return this.guidedStep()
      ? this.h.guided!.session.destination
      : this._flow?.screen === 'confirm'
        ? this._flow.confirmed
        : (this._flow?.preview ?? null);
  }

  /** Send the flow's own intent (it passes the flow's gate; everything else in front of the mission still applies). */
  private send(intents: Intent[]) {
    this.sending = true;
    try {
      for (const i of intents) this.h.emit(i);
    } finally {
      this.sending = false;
    }
  }

  /** A tap on a destination label, a list choice or a 👆 selection: Guided's own choice, or screen 2's preview. */
  choose(baseId: string) {
    if (!this.owns() || this.inputBlocked()) return;
    const flow = this._flow;
    const atlas = this._picker?.view.atlas;
    if (atlas && !atlas.root.hidden) {
      atlas.preview = baseId.startsWith('@atlas-') ? baseId : null;
      if (atlas.preview) return;
    }
    if (this.guidedStep()) this.h.guided!.chooseDestination(baseId);
    else if (baseId === '@journey') {
      if (!this._journeyOpen) this.togglePlan();
    } else if (baseId === '@inspect') {
      if (!this._inspecting) this.inspect();
    } else {
      if (baseId !== this.selected()) {
        this._inspecting = false;
        this._journeyOpen = false;
      }
      if (this.h.planetarium && flow!.screen === 'confirm' && baseId !== flow!.confirmed) flow!.back();
      flow!.choose(baseId);
      this.flowChanged();
    }
  }

  /** The card's one action: Guided's 👍 Confirm; screen 2's Confirm (the mission decides); screen 3's Launch. */
  confirm(displayedScreen?: PickerScreen) {
    if (!this.owns() || this.inputBlocked()) return;
    const flow = this._flow;
    const isGuided = this.guidedStep();
    // A second activation of Confirm must wait for the Launch button to render.
    if (displayedScreen && displayedScreen !== (isGuided ? 'guided' : flow!.screen)) return;
    if (isGuided) {
      this.h.guided!.requestConfirm();
      return;
    }
    if (flow!.screen === 'select') {
      if (this._picker?.view.atlas?.preview) return;
      if (this.h.planetarium && !this._journeyOpen) return;
      const id = flow!.confirmRequest();
      if (!id) return;
      this.send(pickerIntents({ select: id }));
      if (flow!.afterConfirm(this.flowMission()) === 'refused') this.refusedAt = performance.now();
      else {
        this.refusedAt = -Number.POSITIVE_INFINITY;
        const { mission } = this.h;
        if (mission.base?.base.id === 'cape') {
          if (id !== 'tranquility') mission.guidedLunarDeparture = false;
          else if (this.pendingMoonGuide !== undefined) mission.guidedLunarDeparture = this.pendingMoonGuide;
        }
      }
    } else if (flow!.screen === 'confirm') this.send(pickerIntents({ confirm: true }));
    this.flowChanged();
  }

  /** The modes' change listener: every route into countdown hands input to the mission at once. */
  launchStarted(to: string) {
    if (to !== 'launch' || !this._flow || !this.flowOpen()) return;
    this.shortcutEntry = null;
    this.pendingMoonGuide = undefined;
    this._moonExploreBeforePicker = null;
    this._flow.sync(this.flowMission());
    this.flowChanged();
  }

  /** Opening the picker must set aside a requested ground view even while its scene is loading. */
  private groundRequested() {
    return this.h.localSpaceport.requested && this.h.localSpaceport.status !== 'failed';
  }

  /** Screen 1's way in, outside the ground view (a base view, free mode). */
  canOpenHere() {
    const { mission } = this.h;
    if (
      !this.h.pickerEnabled ||
      !this._picker ||
      !this._flow ||
      this.h.checkpointPending() ||
      this.h.guided?.session.active ||
      this.h.spaceport.active ||
      this.groundRequested() ||
      mission.horizon ||
      this.h.buildActive() ||
      this.h.cinematicActive()
    )
      return false;
    return this.h.modes.mode === 'baseView' && !!mission.base;
  }

  /** Screen 1 → 2: from the base view, or from the ground view (set aside; Back restores it). Guided: the ground view only. */
  switcherAvailable() {
    return (
      this.h.planetarium && this.h.mission.base?.base.id === 'cape' && (this.canOpenHere() || this.canOpenFromGround())
    );
  }

  /** The dock's Tanegashima switch: from the worlds to the spaceport overview (or back to the ground view). */
  showPort() {
    if (!this.switcherAvailable() || !this.flowOpen() || this.inputBlocked()) return;
    this.portPreview = this.selected();
    this._inspecting = false;
    if (this._flow!.close() === 'ground') {
      this._fromGround = false;
      this.h.localSpaceport.enter();
    }
    this.openPortOverview = true;
    this.refusedAt = -Number.POSITIVE_INFINITY;
    this.flowChanged();
  }

  /** The switch back to the worlds, with the destination that was previewed. */
  showWorlds() {
    if (!this.switcherAvailable() || this.flowOpen() || this.inputBlocked()) return;
    this.h.spaceport.close(); // cancel a preview whose module is still loading
    this.open();
    if (this.portPreview && this.flowOpen()) this._flow!.choose(this.portPreview);
    this.portPreview = null;
  }

  /** Screen 1 → 2. */
  open() {
    const flow = this._flow;
    if (!flow || this.h.guided?.session.active) {
      this.openFromGround();
      return;
    }
    if (this.canOpenFromGround()) {
      if (flow.open(this.flowMission(), true)) {
        this._fromGround = true;
        this.h.localSpaceport.map();
      }
    } else if (this.canOpenHere()) flow.open(this.flowMission());
    this.refusedAt = -Number.POSITIVE_INFINITY;
    this.flowChanged();
  }

  /** A journey shortcut (a button on the base sheet, in Explore or in the practice): straight to its route's screen. */
  async planJourney(
    route: JourneyRoute,
    entry: HTMLButtonElement,
    { fromExplore = false, fromPractice = false, guidedMoon }: PlanOptions = {},
  ) {
    const { mission } = this.h;
    if (!this.h.canPlanJourney(route, fromExplore) || entry.disabled) return;
    entry.disabled = true;
    try {
      await this.load();
      if (!this.h.canPlanJourney(route, fromExplore) || (fromPractice && !this.h.practiceReady())) return;
      this._flow ??= new DestinationFlow();
      const flow = this._flow;
      const fromGround = this.groundRequested() && mission.base?.base.id === 'cape';
      const current = this.flowMission();
      const opened =
        flow.confirmedFor(current) === route.to
          ? flow.showJourney(current, fromGround)
          : flow.open(current, fromGround);
      if (!opened) return;
      if (fromExplore) {
        if (route === RETURN_ROUTE) this.returnExploreLandmark = mission.landmark;
        if (route === MOON_RETURN_ROUTE) this._moonExploreBeforePicker = { observation: mission.moonObservation };
        mission.exitHorizon();
        this._picker?.view.focusCardOnOpen();
      }
      this.shortcutEntry = entry;
      this.pendingMoonGuide = route === MOON_ROUTE ? guidedMoon : undefined;
      if (flow.screen === 'confirm' && this.pendingMoonGuide !== undefined)
        mission.guidedLunarDeparture = this.pendingMoonGuide;
      if (fromGround) {
        this._fromGround = true;
        this.h.localSpaceport.map();
      }
      if (flow.screen === 'select') flow.choose(route.to);
      this.refusedAt = -Number.POSITIVE_INFINITY;
      this.flowChanged();
      if (fromPractice && flow.screen === 'select') {
        this.confirm();
        this._picker?.logic.screenChanged(true);
      }
      this._picker?.view.focusCardOnOpen();
      this.h.saveCheckpoint();
    } catch (error) {
      console.error('[destination picker]', error);
      this.h.flash(t('journey.planFailed', this.h.state.lang));
    } finally {
      entry.disabled = false;
    }
  }

  /** Screen 1's shortcut → screen 3, for a destination confirmed in this session. It never launches. */
  showJourney() {
    const flow = this._flow;
    if (!flow || this.h.guided?.session.active) return;
    if (this.canOpenFromGround()) {
      if (flow.showJourney(this.flowMission(), true)) {
        this._fromGround = true;
        this.h.localSpaceport.map();
      }
    } else if (this.canOpenHere()) flow.showJourney(this.flowMission());
    this.flowChanged();
  }

  /**
   * The flow's gate in front of the mission while screen 2 or 3 is up: ← → move the preview, Escape is Back, a choice
   * from elsewhere is a preview, and only screen 3 may start a launch. The flow's own Confirm / Launch pass.
   */
  intercept(intent: Intent): boolean {
    const flow = this._flow;
    const { planetarium, mission, state } = this.h;
    if (!flow || this.sending || this.h.guided?.session.active) return false;
    if (flow.screen === 'closed') return this.h.pickerEnabled && this.entryIntercept(intent);
    if (planetarium && this.owns()) {
      if (this.inputBlocked()) {
        switch (intent.type) {
          case 'rotate':
          case 'zoom':
          case 'next':
          case 'prev':
          case 'select':
          case 'chooseDestination':
          case 'launch':
          case 'countdown':
            return true;
        }
      }
      const preview = this.h.previewCamera();
      if (intent.type === 'rotate' && preview?.rotate(intent.dx, intent.dy)) return true;
      if (intent.type === 'zoom' && preview?.zoom(intent.factor)) return true;
    }
    switch (intent.type) {
      case 'next':
      case 'prev':
        if (flow.screen === 'select' || planetarium) {
          if (flow.screen === 'confirm') flow.back();
          this._inspecting = false;
          this._journeyOpen = false;
          flow.step(
            pickerDestinations(mission.base?.base.id ?? null).map((d) => d.baseId),
            intent.type === 'next' ? 1 : -1,
          );
          this.flowChanged();
        }
        return true;
      case 'chooseDestination':
        if (planetarium) this.choose(intent.baseId);
        else flow.choose(intent.baseId);
        return true;
      case 'launch':
      case 'countdown':
        return flow.screen !== 'confirm';
      case 'select': {
        // Enter: Launch's action, on screen 3 only, and never the Enter that opened the flow (still held: its repeat).
        // A pointed-at world with a base: a preview on screen 2.
        if (!intent.bodyId) return flow.screen !== 'confirm' || this.enterHeld;
        const base = baseOn(intent.bodyId);
        if (base && base.id !== mission.base?.base.id) {
          if (planetarium) this.choose(base.id);
          else if (flow.screen === 'select') flow.choose(base.id);
        }
        return true;
      }
      case 'dismiss':
        if (state.menuOpen || state.passportOpen || state.weightOpen) return false;
        this.back();
        return true;
    }
    return false;
  }

  /**
   * Screen 1 (free mode, flag on): one launch flow. Every way to set a destination or start a launch in a base view —
   * the base sheet's Travel destinations and its Launch, ← → and Enter, the finger countdown, a 👆 dwell on a planet
   * with a base — opens the flow instead: screen 2 with that destination as a preview, or screen 3 for a launch
   * request when a confirmation of this session still holds. Nothing launches and the mission does not change here.
   */
  private entryIntercept(intent: Intent): boolean {
    const flow = this._flow;
    const { mission } = this.h;
    if (!flow || this.h.modes.mode !== 'baseView' || !mission.base || this.h.checkpointPending()) return false;
    // Where the flow cannot open (the horizon view, the cinematic, the spaceport preview: all still the base view), a
    // launch or destination request does not reach the mission either: leave that view first. (Build is a mode of its
    // own whose ← → and Enter are the palette's; it accepts no launch or destination intent.)
    const canOpen = this.canOpenHere() || this.canOpenFromGround();
    let preview: string | null = null;
    let step: 1 | -1 | 0 = 0;
    let launch = false;
    switch (intent.type) {
      case 'chooseDestination':
        if (intent.baseId === mission.base.base.id) return false;
        preview = intent.baseId;
        break;
      case 'next':
      case 'prev':
        step = intent.type === 'next' ? 1 : -1;
        break;
      case 'launch':
        launch = true;
        break;
      case 'countdown':
        if (intent.n !== 3) return true; // its 2 and 1 count nothing without the 3
        launch = true;
        break;
      case 'select': {
        if (!intent.bodyId) {
          // Enter (spent here until released)
          launch = true;
          if (canOpen) this.holdEnter();
          break;
        }
        const base = baseOn(intent.bodyId);
        if (!base || base.id === mission.base.base.id) return false; // the mission's own message for a world without a base
        preview = base.id;
        break;
      }
      default:
        return false;
    }
    if (!canOpen) return true;
    if (launch && flow.confirmedFor(this.flowMission())) this.showJourney();
    else {
      this.open();
      if (preview) flow.choose(preview);
      else if (step)
        flow.step(
          pickerDestinations(mission.base.base.id).map((d) => d.baseId),
          step,
        );
    }
    return true;
  }

  /** In the Tanegashima ground view, where the picker could take over (the same conditions, but on the ground). */
  canOpenFromGround() {
    const { mission } = this.h;
    if (
      !this._picker ||
      this.h.checkpointPending() ||
      this.h.spaceport.active ||
      !this.groundRequested() ||
      mission.horizon ||
      this.h.buildActive() ||
      this.h.cinematicActive()
    )
      return false;
    if (this.h.modes.mode !== 'baseView' || mission.base?.base.id !== 'cape') return false;
    return this.h.guided?.session.active ? this.guidedStep() : true;
  }

  /** Set the ground view aside (the Earth-map switch the view controls already use) and choose from the orbs. */
  private openFromGround() {
    if (!this.canOpenFromGround()) return;
    this._fromGround = true;
    this.h.localSpaceport.map();
  }

  /**
   * Back. Free mode: 3 → 2 (the confirmation stays), 2 → 1 (the preview is discarded; the mission is unchanged), or 2
   * → the ground view it was opened from. Guided from the ground view: back to it. Nothing launches, the base is the
   * same.
   */
  back() {
    const flow = this._flow;
    const { mission } = this.h;
    if (flow && this.flowOpen() && !this.h.guided?.session.active) {
      if (this.h.planetarium && this._inspecting) {
        this.inspect();
        return;
      }
      if (this.h.planetarium && this._journeyOpen) {
        this.togglePlan();
        return;
      }
      const back = flow.back();
      if (back === 'ground') {
        this._fromGround = false;
        this.h.localSpaceport.enter();
      }
      if (!this.flowOpen()) {
        if (this.returnExploreLandmark !== undefined) {
          this.focusRestoredJezeroReturn = mission.openJezeroExplore(this.returnExploreLandmark);
        } else if (this._moonExploreBeforePicker) {
          this.focusMoonDeck = mission.openMoonExplore(this._moonExploreBeforePicker.observation);
          this._moonExploreBeforePicker = null;
        } else this.shortcutFocus = this.shortcutEntry;
        this.shortcutEntry = null;
        this.pendingMoonGuide = undefined;
        this.h.saveCheckpoint();
      }
      this.refusedAt = -Number.POSITIVE_INFINITY;
      this.flowChanged();
      return;
    }
    if (!this._fromGround) return;
    this._fromGround = false;
    this.h.localSpaceport.enter();
  }

  /** One detection while the picker owns input: 👆 focus and selection, 👍 confirmation (Guided confirms itself). */
  observe(input: PickerInput): PickerAction {
    const picker = this._picker!;
    const action = picker.logic.observe(input, picker.view.currentTargets, this.h.viewport(), {
      active: true,
      selected: picker.view.atlas?.preview ?? this.selected(),
      boarding: picker.view.usesAtlas && !this.h.planetarium && !this.guidedStep() && this._flow?.screen === 'confirm',
      mobile: this.h.mobileDevice === true,
      receivedAt: this.h.mobileDevice ? performance.now() : undefined,
      atlas: picker.view.atlas?.root.hidden === false,
      terminal: this.guidedStep() || this.h.planetarium ? undefined : this._flow?.screen === 'confirm' ? 'confirm' : 'select',
      confirmByGesture:
        !picker.view.atlas?.preview && !this.guidedStep() && (!this.h.planetarium || this._journeyOpen || this._flow?.screen === 'confirm'),
    });
    const atlas = picker.view.atlas;
    if (atlas && !this.h.planetarium && !this.guidedStep()) {
      if (action.cancel) atlas.gestureCue('back');
      if (action.confirm) atlas.gestureCue(atlas.root.hidden ? 'launch' : 'lock');
    }
    return action;
  }

  /**
   * Each frame before the mission moves: open the dock when arriving at a globe (closing it gives the base controls
   * their space back), and end the destination preview with inspecting when the picker no longer owns the screen or a
   * cinematic runs.
   */
  frameStart() {
    const { planetarium, mission } = this.h;
    if (planetarium && this.canOpenHere() && this.dockBase !== mission.base!.base.id) {
      this.dockBase = mission.base!.base.id;
      this.portPreview = null;
      if (!this.flowOpen()) this.open();
    } else if (planetarium && !mission.base) {
      this.dockBase = null;
      this.portPreview = null;
    }
    const preview = this.h.previewCamera();
    if (preview?.active && (!this.owns() || this.h.cinematicActive())) {
      preview.reset();
      this._inspecting = false;
    }
  }

  /** The flow follows the mission: a broken confirmation is dropped for good, and screens it can no longer show close. */
  sync() {
    if (this._flow) {
      this._flow.sync(this.flowMission());
      this.flowChanged();
    }
  }

  /** The free-mode screen shown this frame ('closed' while Guided's step or nothing owns the screen). */
  screenFor(owning: boolean): FlowScreen {
    return owning && !this.guidedStep() && this._flow ? this._flow.screen : 'closed';
  }

  /** After the frame's ownership is known: remember it for the next frame, and drop a ground view left another way. */
  settle(owning: boolean) {
    this._wasOwning = owning;
    // Left the picker some other way than Back (a confirmed launch, another mode): there is no ground view to return to.
    if (this._fromGround && !owning) this._fromGround = false;
  }

  /** The picker view's frame: the host's part, with the picker's, the flow's and Guided's. Only with a picker. */
  viewState(f: PickerViewInput): PickerFrame {
    const picker = this._picker!;
    const flow = this._flow;
    const { guided, mission, state } = this.h;
    return {
      active: f.active,
      camera: f.camera,
      studio: f.studio,
      dock: f.dock,
      portMode: f.portMode,
      inspecting: this._inspecting,
      journeyOpen: this._journeyOpen,
      handControl: f.handControl,
      mobileDevice: this.h.mobileDevice,
      lang: state.lang,
      marker: f.marker,
      currentBase: mission.base?.base.id ?? null,
      passport: state.passport,
      selected: this.selected(),
      hover: picker.logic.hover,
      scanned: picker.logic.scanned,
      focusProgress: picker.logic.focusProgress,
      confirmProgress: this.guidedStep() ? guided!.holdProgress : picker.logic.confirmProgress,
      waitingRelease: this.guidedStep() ? guided!.holdWaitingRelease :
        picker.view.usesAtlas && !this.h.planetarium && flow?.screen === 'confirm'
          ? !!f.handControl && picker.logic.boarding.waiting : picker.logic.waitingRelease,
      // Guided's own button words (guidedMission.ts), or Launch's (screen 3; screen 2's Confirm words are the view's).
      confirmLabel: this.guidedStep()
        ? { en: '👍 Confirm', ja: '👍 確認', my: '👍 အတည်ပြုရန်' }[state.lang]
        : `🚀 ${t('launch', state.lang)}`,
      reducedMotion: f.reducedMotion,
      fromGround: this._fromGround,
      dt: f.dt,
      screen: this.guidedStep() ? 'guided' : f.flowScreen === 'confirm' ? 'confirm' : 'select',
      confirmed: flow?.confirmed ?? null,
      refused: f.now - this.refusedAt < 5000,
      generation: flow?.generation ?? 0,
      // Screen 1's way in: free mode in a base view or the ground view; Guided in the ground view only (as before).
      entry: (() => {
        const m = this.flowMission();
        const free = !!flow && !guided?.session.active;
        const canOpen = guided?.session.active
          ? this.canOpenFromGround()
          : this.canOpenFromGround() || this.canOpenHere();
        return { canOpen, journey: free ? flow!.confirmedFor(m) : null, saved: free ? flow!.savedFor(m) : null };
      })(),
    };
  }

  /** While the picker is open from the Moon's Explore view, the checkpoint keeps that view and its observation. */
  patchCheckpoint(snapshot: MissionCheckpoint) {
    const before = this._moonExploreBeforePicker;
    if (this.flowOpen() && before && snapshot.phase === 'base' && snapshot.baseId === 'tranquility') {
      snapshot.lunarExplore = true;
      if (before.observation) snapshot.moonObservation = before.observation;
    }
  }
}
