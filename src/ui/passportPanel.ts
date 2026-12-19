import { BASES } from '../data/bases';
import { BODIES, type Lang } from '../data/bodies';
import { LANDMARK_IDS, nextJezeroLandmark, type LandmarkId } from '../app/jezeroLandmarks';
import type { JezeroTripSummary } from '../app/jezeroTrip';
import type { LunarTripSummary } from '../app/lunarTrip';
import { MOON_OBSERVATION_NAME, type MoonObservationId } from '../app/moonObservations';
import type { Intent } from '../intents';
import type { Passport } from '../sim/passport';
import { numberFormat, t, tf } from './i18n';
import { dateLabel } from './timeFormat';
import { jezeroTripCopy, renderJezeroTrip } from './jezeroTripView';
import { renderLunarTrip } from './lunarTripView';
import './passportPanel.css';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

interface JezeroPassportProgress { visited: readonly LandmarkId[]; completedAt: number | null; canOpen: boolean; trips: readonly JezeroTripSummary[] }
export interface PassportMoonShortcut { tripId: string; observation: MoonObservationId }
const NO_TRIPS: readonly JezeroTripSummary[] = [];
const NO_LUNAR_TRIPS: readonly LunarTripSummary[] = [];

/** The passport (J): dated stamps for visited bases and the Jezero Field Guide shortcuts. */
export class PassportPanel {
  private readonly root = $('#passport-panel');
  private readonly button = $<HTMLButtonElement>('#passport');
  private readonly journeys = $('#passport-panel .passport-journeys');
  private keyboardFromSettings = false;
  private last = '';
  private archive: readonly JezeroTripSummary[] = NO_TRIPS;
  private lunarArchive: readonly LunarTripSummary[] = NO_LUNAR_TRIPS;
  private archiveLanguage?: Lang;
  private moonViewsAvailable = false;
  private revealJourney: { id: string; moonObservation?: MoonObservationId } | null = null;

  constructor(emit: (intent: Intent) => void, private readonly openJezeroLandmark?: (id: LandmarkId) => void,
    private readonly openPostcard?: (trip: JezeroTripSummary) => void, private readonly openMoonObservation?: (shortcut: PassportMoonShortcut) => void) {
    this.button.addEventListener('click', (event) => {
      // Keyboard and assistive activation keep their place. Pointer users retain scene shortcuts.
      if (this.root.hidden) this.keyboardFromSettings = event.detail === 0;
      emit({ type: 'togglePassport' });
    });
    const close = () => {
      // Only explicit dismissal returns focus. A landmark or observation opens its own view.
      const restore = this.keyboardFromSettings && this.root.contains(document.activeElement);
      emit({ type: 'togglePassport', open: false });
      if (restore) $('#menu').focus({ preventScroll: true });
    };
    $('#passport-panel .close').addEventListener('click', close);
    this.root.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      close();
    });
  }

  showJourney(id: string) { this.revealJourney = { id }; }

  showMoonShortcut({ tripId, observation }: PassportMoonShortcut) {
    this.revealJourney = { id: tripId, moonObservation: observation };
  }

  render(open: boolean, passport: Passport, lang: Lang, levels: Record<string, number> = {}, jezero?: JezeroPassportProgress,
    lunarTrips: readonly LunarTripSummary[] = NO_LUNAR_TRIPS, canOpenMoon = false) {
    const count = Object.keys(passport).length;
    if (open) {
      this.renderJourneys(jezero?.trips ?? NO_TRIPS, lunarTrips, lang);
      if (canOpenMoon !== this.moonViewsAvailable) {
        this.moonViewsAvailable = canOpenMoon;
        for (const button of this.journeys.querySelectorAll<HTMLButtonElement>('.passport-moon-view')) button.disabled = !canOpenMoon;
      }
    }
    const key = JSON.stringify([open, passport, lang, levels, jezero?.visited, jezero?.completedAt, jezero?.canOpen]);
    if (key === this.last) {
      if (open) this.focusJourney();
      return;
    }
    this.last = key;
    this.button.textContent = `🛂 ${t('passport', lang)} ${count}/${BASES.length}`;
    this.button.setAttribute('aria-expanded', String(open));
    const opening = open && this.root.hidden;
    this.root.hidden = !open;
    if (this.keyboardFromSettings && opening) $('#passport-panel .close').focus();
    if (!open) {
      this.keyboardFromSettings = false;
      return;
    }
    const active = document.activeElement;
    const landmarkFocus = active instanceof HTMLButtonElement && this.root.contains(active) && active.id.startsWith('passport-jezero-') ? active.id : null;
    $('#passport-title').textContent = `🛂 ${t('passport', lang)}`;
    // Earned stamps first, newest first (the one just earned leads, marked Latest); then the bases still to visit, in
    // their usual order. Each stamp reads "Base · World" on one line, so "Jezero Dome · Mars" is found at a glance.
    const earned = BASES.filter((b) => passport[b.id] !== undefined).sort((a, b) => passport[b.id]! - passport[a.id]!);
    const latest = earned[0]?.id ?? null;
    const ordered = [...earned, ...BASES.filter((b) => passport[b.id] === undefined)];
    $('#passport-panel .stamps').replaceChildren(...ordered.map((b) => {
      const li = document.createElement('li');
      const ms = passport[b.id];
      li.className = ms === undefined ? 'stamp empty' : 'stamp';
      li.dataset.base = b.id;
      const name = document.createElement('strong');
      name.className = 'stamp-name';
      const world = document.createElement('span');
      world.className = 'stamp-world';
      world.textContent = ` · ${BODIES.find((x) => x.id === b.body)!.name[lang]}`;
      name.append(b.name[lang], world);
      const when = document.createElement('span');
      when.className = 'when';
      when.textContent = ms === undefined ? t('notYet', lang) : `✅ ${dateLabel(ms, Infinity, lang)}${levels[b.id] ? ` · 🏅 ${tf('baseLevel', lang, { n: String(levels[b.id]) })}` : ''}`;
      li.append(name, when);
      if (b.id === 'jezero' && ms !== undefined && jezero) {
        li.append(this.buildJezeroProgress(lang, jezero));
      }
      if (b.id === latest) {
        li.classList.add('latest');
        const badge = document.createElement('span');
        badge.className = 'stamp-latest';
        badge.textContent = t('latestStamp', lang);
        li.prepend(badge);
      }
      return li;
    }));
    $('#passport-panel .hint').textContent = tf('passportCount', lang, { n: String(count), total: String(BASES.length) });
    if (landmarkFocus) {
      const button = document.getElementById(landmarkFocus) as HTMLButtonElement | null;
      (button && !button.disabled ? button : this.root.querySelector<HTMLButtonElement>('.close'))?.focus({ preventScroll: true });
    }
    this.focusJourney();
  }

  private renderJourneys(trips: readonly JezeroTripSummary[], lunarTrips: readonly LunarTripSummary[], lang: Lang) {
    if (trips === this.archive && lunarTrips === this.lunarArchive && lang === this.archiveLanguage) return;
    this.archive = trips;
    this.lunarArchive = lunarTrips;
    this.archiveLanguage = lang;
    const expanded = new Set([...this.journeys.querySelectorAll<HTMLDetailsElement>('details[open]')]
      .map((trip) => `${trip.dataset.tripKind}:${trip.dataset.tripId}`));
    const jezero = this.buildJourneyGroup(trips, 'jezero', 'passport-previous-journeys-title', t('journey.previousTrips', lang), expanded,
      (trip, open, latest) => this.buildTrip(trip, lang, open, latest));
    const moon = this.buildJourneyGroup(lunarTrips, 'moon', 'passport-previous-moon-journeys-title', t('journey.moonPreviousTrips', lang), expanded,
      (trip, open, latest) => this.buildLunarTrip(trip, lang, open, latest));
    this.journeys.hidden = !trips.length && !lunarTrips.length;
    const moonFirst = (lunarTrips[0]?.arrivedAt ?? 0) > (trips[0]?.arrivedAt ?? 0);
    this.journeys.replaceChildren(...(moonFirst ? [moon, jezero] : [jezero, moon]));
  }

  private buildJourneyGroup<T extends { id: string }>(trips: readonly T[], kind: 'jezero' | 'moon', headingId: string,
    headingText: string, expanded: ReadonlySet<string>, buildTrip: (trip: T, open: boolean, latest: boolean) => HTMLDetailsElement) {
    const group = document.createDocumentFragment();
    const [latest, ...previous] = trips;
    if (!latest) return group;
    const build = (trip: T, isLatest: boolean) => {
      const details = buildTrip(trip, expanded.has(`${kind}:${trip.id}`), isLatest);
      details.dataset.tripKind = kind;
      return details;
    };
    group.append(build(latest, true));
    if (!previous.length) return group;
    const heading = document.createElement('h3');
    heading.id = headingId;
    heading.textContent = headingText;
    const list = document.createElement('ol');
    list.setAttribute('aria-labelledby', heading.id);
    for (const trip of previous) {
      const item = document.createElement('li');
      item.append(build(trip, false));
      list.append(item);
    }
    group.append(heading, list);
    return group;
  }

  private buildTrip(trip: JezeroTripSummary, lang: Lang, open: boolean, latest: boolean) {
    const details = document.createElement('details');
    if (latest) details.id = 'passport-latest-jezero-trip';
    details.dataset.tripId = trip.id;
    details.open = open;
    const toggle = document.createElement('summary');
    const date = document.createElement('time');
    date.dateTime = new Date(trip.arrivedAt).toISOString();
    date.textContent = dateLabel(trip.arrivedAt, 0, lang);
    const copy = jezeroTripCopy(trip, lang);
    if (latest) toggle.append(t('journey.latestTrip', lang), date);
    else {
      const overview = document.createElement('span');
      overview.className = 'previous-trip-overview';
      const route = document.createElement('strong');
      route.textContent = copy.route;
      const progress = document.createElement('span');
      progress.textContent = copy.progress;
      overview.append(route, progress);
      toggle.append(date, overview);
    }
    details.append(toggle);
    if (latest) {
      const body = document.createElement('div');
      body.id = 'passport-latest-trip-recap';
      renderJezeroTrip(body, trip, lang, true);
      details.append(body);
    } else if (copy.landmarks) {
      const landmarks = document.createElement('p');
      landmarks.className = 'jezero-trip-landmarks';
      landmarks.textContent = copy.landmarks;
      details.append(landmarks);
    }
    if (this.openPostcard) {
      const postcard = document.createElement('button');
      postcard.type = 'button';
      postcard.className = 'passport-trip-postcard';
      if (latest) postcard.id = 'passport-open-postcard';
      postcard.textContent = t('postcard.action', lang);
      postcard.addEventListener('click', () => this.openPostcard?.(trip));
      details.append(postcard);
    }
    return details;
  }

  private buildLunarTrip(trip: LunarTripSummary, lang: Lang, open: boolean, latest: boolean) {
    const details = document.createElement('details');
    if (latest) details.id = 'passport-latest-moon-trip';
    details.dataset.tripId = trip.id;
    details.open = open;
    const toggle = document.createElement('summary');
    const date = document.createElement('time');
    date.dateTime = new Date(trip.arrivedAt).toISOString();
    date.textContent = dateLabel(trip.arrivedAt, 0, lang);
    if (latest) toggle.append(t('journey.moonLatestTrip', lang));
    toggle.append(date);
    const body = document.createElement('div');
    if (latest) body.id = 'passport-latest-moon-trip-recap';
    renderLunarTrip(body, trip, lang);
    if (trip.observations?.length) {
      const label = document.createElement('p');
      label.className = 'lunar-trip-views-label';
      label.textContent = t('moon.visitedViews', lang);
      const list = document.createElement('ul');
      list.className = 'lunar-trip-views';
      list.setAttribute('aria-label', label.textContent);
      for (const id of trip.observations) {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'passport-moon-view';
        button.dataset.observation = id;
        button.textContent = t(MOON_OBSERVATION_NAME[id], lang);
        button.disabled = !this.moonViewsAvailable;
        button.addEventListener('click', () => this.openMoonObservation?.({ tripId: trip.id, observation: id }));
        item.append(button);
        list.append(item);
      }
      body.append(label, list);
    }
    details.append(toggle, body);
    return details;
  }

  private focusJourney() {
    if (!this.revealJourney) return;
    const { id, moonObservation } = this.revealJourney;
    this.revealJourney = null;
    const kind = moonObservation ? '[data-trip-kind="moon"]' : '';
    const details = this.journeys.querySelector<HTMLDetailsElement>(`details${kind}[data-trip-id="${CSS.escape(id)}"]`);
    if (!details) return;
    details.open = true;
    const shortcut = moonObservation ? details.querySelector<HTMLButtonElement>(`button[data-observation="${moonObservation}"]:enabled`) : null;
    (shortcut ?? details.querySelector('summary'))?.focus();
  }

  private buildJezeroProgress(lang: Lang, { visited, completedAt, canOpen }: JezeroPassportProgress) {
    const fieldGuide = document.createElement('div');
    fieldGuide.className = 'passport-field-guide';
    const seen = new Set(visited);
    const count = LANDMARK_IDS.filter((id) => seen.has(id)).length;
    const numbers = numberFormat(lang);
    const progress = document.createElement('p');
    progress.id = 'passport-jezero-progress';
    progress.dataset.visitedCount = String(count);
    progress.textContent = tf('passport.landmarks', lang, { n: numbers.format(count), total: numbers.format(LANDMARK_IDS.length) });
    const buttons = document.createElement('div');
    buttons.className = 'passport-landmarks';
    buttons.setAttribute('role', 'group');
    buttons.setAttribute('aria-labelledby', progress.id);

    const suggested = nextJezeroLandmark(visited);
    for (const id of LANDMARK_IDS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.id = `passport-jezero-${id}`;
      button.dataset.visited = String(seen.has(id));
      button.disabled = !canOpen || !this.openJezeroLandmark;
      if (suggested === id) button.dataset.suggested = 'true';
      const name = document.createElement('span');
      name.className = 'passport-landmark-name';
      const landmarkName = t(`landmark.${id}`, lang);
      const action = tf('passport.viewLandmark', lang, { name: landmarkName });
      name.textContent = suggested === id && !button.disabled ? action : landmarkName;
      const visitStatus = document.createElement('span');
      visitStatus.className = 'passport-landmark-status';
      visitStatus.id = `${button.id}-status`;
      visitStatus.textContent = t(seen.has(id) ? 'passport.landmarkVisited' : 'passport.landmarkUnseen', lang);
      button.setAttribute('aria-label', action);
      button.setAttribute('aria-describedby', visitStatus.id);
      button.append(name, visitStatus);
      button.addEventListener('click', () => this.openJezeroLandmark?.(id));
      buttons.append(button);
    }
    fieldGuide.append(progress);
    if (!suggested) {
      const milestone = document.createElement('p');
      milestone.id = 'passport-jezero-milestone';
      milestone.textContent = t('landmark.complete', lang);
      if (completedAt) {
        const time = document.createElement('time');
        time.dateTime = new Date(completedAt).toISOString();
        time.textContent = dateLabel(completedAt, Infinity, lang);
        milestone.append(' · ', time);
      }
      fieldGuide.append(milestone);
    }
    fieldGuide.append(buttons);
    return fieldGuide;
  }
}
