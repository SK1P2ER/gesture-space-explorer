import type { JourneyRoute } from '../../app/journeyStatus';
import type { Lang } from '../../data/bodies';
import type { Insets } from '../../scene/cameraRig';
import { VIEWPOINTS, type ViewpointId } from '../../scene/spaceport/types';
import { dt } from '../designStrings';
import { t } from '../i18n';
import { COMPACT_QUERY } from '../layout';
import { copy, jstLabel } from './copy';
import { DepartureBoard, el, place, setStatus } from './departureBoard';
import { flightStatus, PORT, portDepartures, type PortFlight, sameFlights } from './departureStatus';
import './spaceport.css';

/** The flight the card offers: the app's main journey. */
const NEXT = 'SL-226';
/** While simulated time runs fast the clock is rewritten at most this often. */
const CLOCK_MS = 250;

export interface TerminalHudActions {
  /** The one primary button: SL-226. The button is passed for the journey shortcut's Back focus. */
  startJourney(button: HTMLButtonElement): void;
  openFlight(number: string, button: HTMLButtonElement): void;
  goTo(view: ViewpointId): void;
  openPassport(button: HTMLButtonElement): void;
  openSettings(button: HTMLButtonElement): void;
}

export interface TerminalHudState {
  /** The terminal owns the ground view's chrome: the old panels are put away and the HUD shows. */
  visible: boolean;
  /** A drawer or panel of the app is open over the terminal: the dock steps aside, the old panels stay away. */
  covered?: 'settings' | 'passport' | 'other' | null;
  lang: Lang;
  /** The app clock, ms since the epoch. */
  timeMs: number;
  view: ViewpointId | null;
  /** Base id of the destination confirmed in this session. */
  confirmed: string | null;
  flights: readonly PortFlight[];
}

type Disclosure = 'explore' | 'departures' | 'details' | 'time';
type NavId = 'explore' | 'departures' | 'passport' | 'details' | 'settings';

const ICONS: Record<NavId, string> = {
  explore: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  departures: '<path d="M4 6h16M4 12h10M4 18h7"/><path d="m16 14 4 4-4 4" transform="translate(0 -2)"/>',
  passport: '<rect x="5" y="3" width="14" height="18" rx="2"/><circle cx="12" cy="10" r="3.2"/><path d="M9 17h6"/>',
  details: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.6v.2"/>',
  settings: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>',
};

/**
 * The terminal HUD of the Tanegashima 2126 ground view (?flags=spaceport2126): the place and its clock inside the
 * SPACE LINE header, the next departure with the one primary button, and a slim menu. It shows app state and reports
 * taps; it owns no flight, clock or camera. While it is visible, body classes put the older panels away (spaceport.css);
 * Details and the clock bring each of them back.
 */
export class TerminalHud {
  private readonly place = el('div', 'th-place');
  private readonly placeName = el('strong');
  private readonly clock = el('button', 'th-clock');
  private readonly clockTime = el('span', 'th-time');
  private readonly clockDate = el('span', 'th-date');
  private readonly dock = el('section', 'th-dock');
  private readonly card = el('section', 'th-panel th-next');
  private readonly eyebrow = el('h2', 'th-eyebrow');
  private readonly status = el('span', 'th-status');
  private readonly route = el('p', 'th-route');
  private readonly start = el('button', 'th-start');
  private readonly note = el('p', 'th-note');
  private readonly nav = el('nav', 'th-nav');
  private readonly navButtons = {} as Record<NavId, { button: HTMLButtonElement; label: HTMLElement }>;
  private readonly views = el('section', 'th-panel th-views');
  private readonly viewsTitle = el('h2', 'th-eyebrow');
  private readonly chips = {} as Record<ViewpointId, HTMLButtonElement>;
  private readonly board: DepartureBoard;
  private readonly compact = matchMedia(COMPACT_QUERY);
  private readonly observer: ResizeObserver;
  private measuring = 0;

  private open: Disclosure | null = null;
  private visible = false;
  private covered: NonNullable<TerminalHudState['covered']> | null = null;
  private lang: Lang | null = null;
  private flights: readonly PortFlight[] = [];
  private confirmed: string | null = null;
  private opening: string | null = null;
  private view: ViewpointId | null | undefined;
  private minute = Number.NaN;
  private clockAt = Number.NEGATIVE_INFINITY;
  /** The control that opened Settings or the Passport, and whether closing it from inside should give focus back. */
  private opener: HTMLButtonElement | null = null;
  private returnFocus = false;
  private wantFocus = false;
  private focusPassport = false;
  private measured: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

  constructor(private readonly actions: TerminalHudActions) {
    this.placeName.className = 'th-name';
    this.clock.type = 'button';
    this.clock.setAttribute('aria-controls', 'timebar');
    this.clock.append(this.clockTime, ' ', this.clockDate);
    this.clock.addEventListener('click', (e) => this.toggle('time', e));
    this.place.append(this.placeName, this.clock);
    this.place.hidden = true;

    const head = el('div', 'th-head');
    head.append(this.eyebrow, this.status);
    this.eyebrow.id = 'terminal-next-title';
    this.card.setAttribute('aria-labelledby', this.eyebrow.id);
    this.start.type = 'button';
    this.start.id = 'terminal-start';
    this.start.addEventListener('click', () => this.actions.startJourney(this.start));
    this.card.append(head, this.route, this.start, this.note);

    this.views.id = 'terminal-views';
    this.viewsTitle.id = 'terminal-views-title';
    this.views.setAttribute('aria-labelledby', this.viewsTitle.id);
    const row = el('div', 'th-chips');
    for (const id of VIEWPOINTS) {
      const chip = (this.chips[id] = el('button', 'th-chip'));
      chip.type = 'button';
      chip.dataset.view = id;
      chip.addEventListener('click', (e) => {
        this.actions.goTo(id);
        releasePointerFocus(chip, e);
      });
      row.append(chip);
    }
    this.views.append(this.viewsTitle, row);
    this.views.hidden = true;
    this.board = new DepartureBoard('terminal-departures', (number, button) => this.actions.openFlight(number, button));

    const run: Record<NavId, (button: HTMLButtonElement, e: MouseEvent) => void> = {
      explore: (_, e) => this.toggle('explore', e),
      departures: (_, e) => this.toggle('departures', e),
      details: (_, e) => this.toggle('details', e),
      passport: (button, e) => {
        this.openPanel(button, () => this.actions.openPassport(button));
        // The Passport takes keyboard focus only from Settings; its close button is where a keyboard visitor goes on.
        if (e.detail === 0) this.focusPassport = true;
      },
      settings: (button) => this.openPanel(button, () => this.actions.openSettings(button)),
    };
    for (const id of ['explore', 'departures', 'passport', 'details', 'settings'] as const) {
      const button = el('button', 'th-tab');
      button.type = 'button';
      button.id = `terminal-${id === 'departures' || id === 'explore' ? `${id}-toggle` : id}`;
      button.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[id]}</svg>`;
      const label = el('span');
      button.append(label);
      button.addEventListener('click', (e) => run[id](button, e));
      this.navButtons[id] = { button, label };
      this.nav.append(button);
    }
    this.navButtons.explore.button.setAttribute('aria-controls', this.views.id);
    this.navButtons.departures.button.setAttribute('aria-controls', this.board.root.id);
    this.navButtons.details.button.setAttribute('aria-controls', 'base-panel');
    this.navButtons.settings.button.setAttribute('aria-controls', 'footer-menu');
    this.navButtons.passport.button.setAttribute('aria-controls', 'passport-panel');

    this.dock.id = 'terminal-dock';
    this.dock.hidden = true;
    this.dock.append(this.card, this.nav, this.views, this.board.root);
    // After the brand, before the hand status: the header stays one box with one measured height.
    document.querySelector('header.hud.top h1')?.after(this.place);
    document.body.append(this.dock);
    this.syncDisclosure();

    this.observer = new ResizeObserver(() => this.scheduleMeasure());
    this.observer.observe(this.dock);
    const header = document.querySelector('header.hud.top');
    if (header) this.observer.observe(header);
    addEventListener('resize', this.scheduleMeasure);
    // On document, so a widget inside Details can take its own Escape first and the scene's (on window) comes after.
    document.addEventListener('keydown', this.onKey);
    document.addEventListener('keydown', this.onClosing, true);
    document.addEventListener('pointerdown', this.onClosing, true);
  }

  render(state: TerminalHudState) {
    const covered = state.visible ? (state.covered ?? null) : null;
    if (state.visible !== this.visible || covered !== this.covered) {
      const uncovered = this.covered !== null && covered === null && state.visible;
      this.visible = state.visible;
      this.covered = covered;
      this.place.hidden = !state.visible;
      this.dock.hidden = !state.visible || covered !== null;
      document.body.classList.toggle('terminal-hud', state.visible);
      this.syncPanels();
      if (uncovered) this.giveFocusBack();
      if (covered === 'passport' && this.focusPassport) {
        // After this frame, when the panel is on screen.
        requestAnimationFrame(() => document.querySelector<HTMLElement>('#passport-panel:not([hidden]) .close')?.focus({ preventScroll: true }));
      }
      this.focusPassport = false;
    }
    if (!state.visible) return;
    if (this.wantFocus && !this.dock.hidden) this.focus();

    const words = state.lang !== this.lang;
    if (words) this.setLanguage(state.lang);
    const flightsChanged = !sameFlights(state.flights, this.flights);
    if (words || flightsChanged) {
      const sameRows = this.flights.length === state.flights.length && this.flights.every((f, i) => f.number === state.flights[i].number);
      this.flights = state.flights;
      if (words || !sameRows) this.board.build(this.flights, state.lang);
    }
    // The journey shortcut disables the button it was given while the boarding pass loads: that is "Boarding".
    const opening = this.start.disabled ? NEXT : (this.flights.find((f) => this.board.opening(f.number))?.number ?? null);
    if (words || flightsChanged || opening !== this.opening || state.confirmed !== this.confirmed) {
      this.opening = opening;
      this.confirmed = state.confirmed;
      this.syncFlights(state.lang);
    }
    if (state.view !== this.view) {
      this.view = state.view;
      for (const id of VIEWPOINTS) this.chips[id].setAttribute('aria-pressed', String(id === state.view));
    }
    this.renderClock(state.timeMs, state.lang, words);
  }

  /**
   * What the camera should keep clear, as shares of the view. Null while Details is open: the base panel is measured by
   * the app's own chrome then. Measured when a box changes size, with the disclosures closed, so opening one does not
   * move the camera.
   */
  get insets(): Readonly<Insets> | null {
    return this.visible && this.open !== 'details' ? this.measured : null;
  }

  /** Close whatever is open (a flight has begun, or the visitor left the port). */
  collapse() {
    if (!this.open) return;
    this.open = null;
    this.syncDisclosure();
  }

  /** The app's flights that leave from this port, for render(); `available` is asked for each flight's own route. */
  departures(available: (route: JourneyRoute) => boolean): readonly PortFlight[] {
    return portDepartures(available);
  }

  /** Focus the primary button (once it shows), for a flow that ends at the port and used to focus the base panel. */
  focus() {
    this.wantFocus = !!this.dock.hidden;
    if (this.wantFocus) return;
    this.start.focus({ preventScroll: true });
  }

  dispose() {
    this.observer.disconnect();
    cancelAnimationFrame(this.measuring);
    removeEventListener('resize', this.scheduleMeasure);
    document.removeEventListener('keydown', this.onKey);
    document.removeEventListener('keydown', this.onClosing, true);
    document.removeEventListener('pointerdown', this.onClosing, true);
    this.place.remove();
    this.dock.remove();
    document.body.classList.remove('terminal-hud', 'terminal-details', 'terminal-time');
    document.documentElement.style.removeProperty('--terminal-dock-h');
  }

  private setLanguage(lang: Lang) {
    this.lang = lang;
    this.dock.setAttribute('aria-label', copy('region', lang));
    this.nav.setAttribute('aria-label', copy('nav', lang));
    this.placeName.textContent = place(PORT, lang).base;
    this.eyebrow.textContent = copy('nextDeparture', lang);
    this.start.textContent = copy('startJourney', lang);
    this.note.textContent = copy('simulated', lang);
    this.viewsTitle.textContent = copy('viewsTitle', lang);
    for (const id of VIEWPOINTS) this.chips[id].textContent = copy(`view.${id}`, lang);
    this.navButtons.explore.label.textContent = copy('explore', lang);
    this.navButtons.departures.label.textContent = copy('departures', lang);
    this.navButtons.details.label.textContent = copy('details', lang);
    this.navButtons.passport.label.textContent = t('passport', lang);
    this.navButtons.settings.label.textContent = dt('settings', lang);
  }

  private syncFlights(lang: Lang) {
    this.board.update(this.flights, this.confirmed, this.opening, lang);
    const next = this.flights.find((f) => f.number === NEXT);
    this.card.hidden = !next;
    if (!next) return;
    const status = flightStatus(next, this.confirmed, this.opening === NEXT);
    setStatus(this.status, status, lang);
    this.start.setAttribute('aria-disabled', String(status === 'closed'));
    const from = place(next.from, lang);
    const to = place(next.to, lang);
    const line = `${from.world} → ${to.world}`;
    if (this.route.dataset.line === line + to.base) return;
    this.route.dataset.line = line + to.base;
    this.route.replaceChildren(el('span', 'th-number', next.number), ' ', el('strong', '', line), ' ', el('span', 'th-base', to.base));
  }

  private renderClock(timeMs: number, lang: Lang, force: boolean) {
    const minute = Math.floor(timeMs / 60_000);
    if (!force && minute === this.minute) return;
    const now = performance.now();
    if (!force && now - this.clockAt < CLOCK_MS) return;
    this.minute = minute;
    this.clockAt = now;
    const { time, date } = jstLabel(timeMs, lang);
    if (this.clockTime.textContent !== time) this.clockTime.textContent = time;
    if (this.clockDate.textContent !== date) this.clockDate.textContent = date;
    this.clock.setAttribute('aria-label', `${time}, ${date}. ${t('showTimeControls', lang)}`);
  }

  private toggle(id: Disclosure, e: MouseEvent) {
    this.open = this.open === id ? null : id;
    this.syncDisclosure();
    releasePointerFocus(e.currentTarget as HTMLButtonElement, e);
  }

  private trigger(id: Disclosure) {
    return id === 'time' ? this.clock : this.navButtons[id].button;
  }

  private syncDisclosure() {
    for (const id of ['explore', 'departures', 'details', 'time'] as const) this.trigger(id).setAttribute('aria-expanded', String(this.open === id));
    this.views.hidden = this.open !== 'explore';
    this.board.root.hidden = this.open !== 'departures';
    if (this.open) this.dock.dataset.open = this.open;
    else delete this.dock.dataset.open;
    this.syncPanels();
  }

  private syncPanels() {
    document.body.classList.toggle('terminal-details', this.visible && this.open === 'details');
    document.body.classList.toggle('terminal-time', this.visible && this.open === 'time');
    this.navButtons.settings.button.setAttribute('aria-expanded', String(this.covered === 'settings'));
    this.navButtons.passport.button.setAttribute('aria-expanded', String(this.covered === 'passport'));
  }

  private openPanel(button: HTMLButtonElement, open: () => void) {
    this.opener = button;
    this.returnFocus = false;
    open();
  }

  /** Settings and the Passport return focus to the old Settings button, which is put away here. */
  private giveFocusBack() {
    const { opener, returnFocus } = this;
    this.opener = null;
    this.returnFocus = false;
    const active = document.activeElement;
    // The panel may still be closing in this frame, with the focus inside it.
    if (opener && returnFocus && (!active || active === document.body || active.closest('#passport-panel, #footer-menu'))) opener.focus({ preventScroll: true });
  }

  /** Was the panel over the terminal dismissed by keyboard or its own close button? Then focus returns; a tap elsewhere keeps the scene's keys. */
  private readonly onClosing = (e: Event) => {
    if (!this.covered) return;
    this.returnFocus = e instanceof KeyboardEvent
      ? e.key === 'Escape' || ((e.key === 'Enter' || e.key === ' ') && inCloseButton(e.target))
      : false;
  };

  private readonly onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !this.open || !this.visible || this.covered || e.defaultPrevented || e.isComposing) return;
    if (document.body.classList.contains('clean-view') || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    const button = this.trigger(this.open);
    this.collapse();
    button.focus({ preventScroll: true });
  };

  private readonly scheduleMeasure = () => {
    if (this.measuring) return;
    this.measuring = requestAnimationFrame(() => {
      this.measuring = 0;
      this.measure();
    });
  };

  private measure() {
    if (this.dock.hidden) return;
    const box = this.dock.getBoundingClientRect();
    document.documentElement.style.setProperty('--terminal-dock-h', `${Math.ceil(box.height)}px`);
    if (this.open) return;
    const none = { top: 0, right: 0, bottom: 0, left: 0 };
    if (!this.compact.matches || !box.height) {
      this.measured = none; // corner boxes: the middle of a wide view is free
      return;
    }
    const header = document.querySelector('header.hud.top')?.getBoundingClientRect();
    // Upright, the boxes take the top and the bottom. On its side, one column at the left.
    this.measured =
      innerHeight > innerWidth
        ? { ...none, top: header ? Math.min(0.25, header.bottom / innerHeight) : 0, bottom: Math.min(0.4, (innerHeight - box.top) / innerHeight) }
        : { ...none, left: Math.min(0.55, box.right / innerWidth) };
  }
}

const inCloseButton = (target: EventTarget | null) => target instanceof Element && !!target.closest('#settings-close, #passport-panel .close');

/** After a tap the scene keeps its keyboard shortcuts, as with the app's other buttons; keyboard users keep their place. */
function releasePointerFocus(button: HTMLButtonElement, e: MouseEvent) {
  if (e.detail > 0) button.blur();
}
