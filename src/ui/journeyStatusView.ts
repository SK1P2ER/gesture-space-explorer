import type { Lang } from '../data/bodies';
import { BODIES } from '../data/bodies';
import { BASES } from '../data/bases';
import { flightNumber } from '../app/flightLink';
import { dateLabel } from './timeFormat';
import { JOURNEY_ROUTE, type JourneyPhase, type JourneyRoute } from '../app/journeyStatus';
import { t, tf } from './i18n';
import type { JezeroTripSummary } from '../app/jezeroTrip';
import type { LunarTripSummary } from '../app/lunarTrip';
import { renderJezeroTrip } from './jezeroTripView';
import { renderLunarTrip } from './lunarTripView';
import './journeyStatus.css';
import './arrivalDeck.css';

interface ArrivalDetails {
  stampedAt?: number | undefined;
  passportOpen?: boolean;
  jezero?: JezeroTripSummary | null;
  moon?: LunarTripSummary | null;
  arrivalCovered?: boolean;
  canPlanMoonReturn?: boolean;
}

const baseName = (id: string, lang: Lang) => BASES.find((b) => b.id === id)!.name[lang];
const bodyName = (baseId: string, lang: Lang) => BODIES.find((b) => b.id === BASES.find((x) => x.id === baseId)!.body)!.name[lang];

/** The departure place as said in "Launching from …" (the base name without "Spaceport"). */
const DEPARTURE_PLACE: Record<Lang, string> = { en: 'Tanegashima', my: 'Tanegashima', ja: '種子島' };

/** "Tanegashima → Jezero Dome": the route, shown with the flight and preparation (not at departure or arrival). */
export function journeyRoute(lang: Lang, { from, to }: JourneyRoute = JOURNEY_ROUTE) {
  return tf('journey.route', lang, { from: from === 'cape' ? DEPARTURE_PLACE[lang] : baseName(from, lang), to: baseName(to, lang) });
}
const SHOWS_ROUTE: readonly JourneyPhase[] = ['transit', 'preparing', 'failed'];

/** Where the arrival card sits: in place of the base panel (desk), above the phone's bottom sheet, or on the right (landscape). */
export type JourneyLayout = 'desk' | 'phone' | 'land';
export const journeyLayout = (w: number, h: number): JourneyLayout => h <= 500 && w > h ? 'land' : w <= 640 ? 'phone' : 'desk';

/** The words for a phase (also the announcement). */
export function journeyText(phase: JourneyPhase, lang: Lang, { from, to }: JourneyRoute = JOURNEY_ROUTE) {
  switch (phase) {
    case 'departing': return tf('journey.departing', lang, { from: from === 'cape' ? DEPARTURE_PLACE[lang] : baseName(from, lang) });
    case 'transit': return tf('journey.transit', lang, { body: bodyName(to, lang) });
    case 'preparing': return `${tf('journey.preparing', lang, { name: baseName(to, lang) })}…`;
    case 'failed': return tf('journey.failed', lang, { name: baseName(to, lang) });
    case 'arrived': return tf('journey.arrived', lang, { name: baseName(to, lang) });
  }
}

/**
 * The journey status pill (departure, transit, preparing, a recoverable failure with Try again) and the arrival card
 * (heading, one primary action). One polite live region announces each phase once. During a mission launch the pill
 * moves into the open launch dialog (the top layer), above its dock and clear of Skip / Close.
 */
export class JourneyStatusView {
  readonly pill = document.createElement('div');
  private readonly pillText = document.createElement('span');
  private readonly pillRoute = document.createElement('span');
  readonly retry = document.createElement('button');
  readonly card = document.createElement('section');
  readonly openBase = document.createElement('button');
  private readonly debrief = document.createElement('div');
  private readonly flight = document.createElement('strong');
  private readonly flightTitle = document.createElement('span');
  private readonly completedRoute = document.createElement('span');
  private readonly stamp = document.createElement('span');
  private stampedAt: number | undefined;
  private passportOpen = false;
  private passportFromCard = false;
  private readonly cardStatus = document.createElement('p');
  private readonly cardHeading = document.createElement('h2');
  private readonly cardPlanet = document.createElement('p');
  readonly explore = document.createElement('button');
  readonly planMoonReturn = document.createElement('button');
  readonly recap = document.createElement('div');
  readonly passport = document.createElement('button');
  readonly postcard = document.createElement('button');
  private readonly live = document.createElement('p');
  private shown: JourneyPhase | null = null;
  private lang: Lang | null = null;
  private route: JourneyRoute = JOURNEY_ROUTE;
  private summary: JezeroTripSummary | LunarTripSummary | null = null;
  private arrivalCovered = false;
  private moonReturnAvailable = false;
  private resize: ResizeObserver | null = null;
  /** performance.now() when the current phase was first shown (visual transitions only). */
  shownAt = 0;

  constructor(onExplore: () => void, onRetry: () => void, private readonly onPassport?: () => void, private readonly onPostcard?: () => void, onMoonReturn?: () => void, onBase?: () => void) {
    this.pill.id = 'journey-status'; this.pill.dataset.ui = 'journey-status'; this.pill.hidden = true; this.pill.tabIndex = -1;
    this.pillText.className = 'journey-text';
    this.pillRoute.className = 'journey-route'; this.pillRoute.dataset.ui = 'journey-route';
    this.retry.type = 'button'; this.retry.id = 'journey-retry'; this.retry.className = 'journey-retry'; this.retry.hidden = true;
    this.retry.addEventListener('click', () => { onRetry(); this.pill.focus(); });
    this.pill.append(this.pillRoute, this.pillText, this.retry);
    this.card.id = 'journey-arrival'; this.card.dataset.ui = 'journey-arrival'; this.card.hidden = true;
    this.cardHeading.id = 'journey-arrival-title';
    this.cardPlanet.className = 'journey-planet'; this.cardPlanet.id = 'journey-arrival-planet';
    // Leads with the place, then the world it is on: "Jezero Dome", "Mars".
    this.card.setAttribute('aria-labelledby', `${this.cardHeading.id} ${this.cardPlanet.id}`);
    this.cardStatus.className = 'journey-arrived';
    this.explore.type = 'button'; this.explore.id = 'journey-explore'; this.explore.className = 'journey-explore';
    this.explore.addEventListener('click', () => onExplore());
    this.planMoonReturn.id = 'journey-plan-moon-return';
    this.planMoonReturn.type = 'button';
    this.planMoonReturn.className = 'chip';
    this.planMoonReturn.addEventListener('click', () => onMoonReturn?.());
    this.recap.id = 'journey-recap';
    this.passport.type = 'button'; this.passport.id = 'journey-view-passport'; this.passport.className = 'chip';
    this.postcard.type = 'button'; this.postcard.id = 'journey-open-postcard'; this.postcard.className = 'chip';
    this.debrief.className = 'journey-debrief';
    this.stamp.className = 'sl-stamp-receipt';
    this.debrief.append(this.flight, this.completedRoute, this.stamp);
    this.passport.setAttribute('aria-controls', 'passport-panel');
    this.passport.addEventListener('click', () => {
      this.passportFromCard = true;
      this.onPassport?.();
    });
    this.postcard.addEventListener('click', () => this.onPostcard?.());
    this.openBase.type = 'button';
    this.openBase.id = 'journey-open-base';
    this.openBase.className = 'chip';
    this.openBase.setAttribute('aria-controls', 'base-panel');
    this.openBase.addEventListener('click', () => onBase?.());
    this.card.append(this.cardStatus, this.cardHeading, this.cardPlanet, this.explore, this.planMoonReturn, this.debrief, this.recap, this.passport, this.postcard, this.openBase);
    this.live.id = 'journey-live'; this.live.className = 'journey-sr'; this.live.setAttribute('role', 'status'); this.live.setAttribute('aria-live', 'polite');
    document.body.append(this.pill, this.card, this.live);
    if (typeof ResizeObserver !== 'undefined') {
      this.resize = new ResizeObserver(() => this.measure());
      this.resize.observe(this.pill); this.resize.observe(this.card);
    }
    addEventListener('resize', this.reflow);
  }

  /**
   * The edges of what is shown, for the toast and the mission overlay (CSS --journey-bottom: below it; --journey-above:
   * the distance from the viewport bottom to its top, for the phone's toast above a low card).
   */
  private readonly measure = () => {
    const el = !this.card.hidden ? this.card : !this.pill.hidden && this.pill.parentElement === document.body ? this.pill : null;
    const root = document.documentElement;
    if (!el) { root.style.removeProperty('--journey-bottom'); root.style.removeProperty('--journey-above'); return; }
    const r = el.getBoundingClientRect();
    root.style.setProperty('--journey-bottom', `${Math.ceil(r.bottom)}px`);
    root.style.setProperty('--journey-above', `${Math.ceil(innerHeight - r.top)}px`);
  };

  /** The arrival card's box while it shows (null otherwise): for the camera to keep the destination clear of it. */
  cardRect(): DOMRect | null {
    return this.card.hidden || !this.card.getClientRects().length ? null : this.card.getBoundingClientRect();
  }

  /**
   * @param host the open mission launch dialog, if any (the pill moves into it)
   * @param focusFree may the arrival take focus (no dialog, menu or panel open)?
   */
  render(phase: JourneyPhase | null, lang: Lang, host: HTMLElement | null, focusFree: boolean, now = performance.now(),
    activeRoute: JourneyRoute = JOURNEY_ROUTE, { jezero = null, moon = null, arrivalCovered = false, canPlanMoonReturn = false, stampedAt, passportOpen = false }: ArrivalDetails = {}) {
    const pillHost = host ?? document.body;
    if (this.pill.parentElement !== pillHost) {
      pillHost.append(this.pill);
      if (host) for (const k of ['left', 'top', 'maxWidth'] as const) this.pill.style[k] = ''; // the dialog's own placement
    }
    const summary = jezero ?? moon;
    const changed = phase !== this.shown || lang !== this.lang || activeRoute !== this.route || canPlanMoonReturn !== this.moonReturnAvailable || summary !== this.summary || arrivalCovered !== this.arrivalCovered;
    if (!changed && this.stampedAt === stampedAt && this.passportOpen === passportOpen) {
      if (now - this.placedAt > 200) this.place(now);
      return;
    }
    const phaseChanged = phase !== this.shown || activeRoute !== this.route;
    if (phaseChanged) this.passportFromCard = false;
    const opened = !this.passportOpen && passportOpen && this.passportFromCard;
    const restore = this.passportOpen && !passportOpen && this.passportFromCard;
    this.passportOpen = passportOpen;
    this.stampedAt = stampedAt;
    this.shown = phase; this.lang = lang; this.route = activeRoute; this.summary = summary; this.arrivalCovered = arrivalCovered;
    if (phaseChanged) this.shownAt = now;
    document.body.classList.toggle('journey-on', phase !== null);
    document.body.dataset.journey = phase ?? '';
    if (!phase) delete document.body.dataset.journey;
    const text = phase ? journeyText(phase, lang, activeRoute) : '';
    const arrived = phase === 'arrived';
    this.pill.hidden = !phase || arrived;
    this.pill.dataset.phase = phase ?? '';
    this.pill.lang = lang; this.card.lang = lang;
    this.pillText.textContent = text;
    const showRoute = !!phase && SHOWS_ROUTE.includes(phase);
    this.pillRoute.hidden = !showRoute;
    this.pillRoute.textContent = showRoute ? journeyRoute(lang, activeRoute) : '';
    this.retry.hidden = phase !== 'failed';
    this.retry.textContent = t('sp.retry', lang);
    const to = activeRoute.to;
    const guidedComplete = moon?.guided === true;
    this.cardStatus.textContent = `✓ ${t(guidedComplete ? 'journey.moonGuideDone' : 'journey.arrivalBadge', lang)}`;
    this.card.toggleAttribute('data-guided-moon', canPlanMoonReturn || guidedComplete);
    this.openBase.textContent = { en: 'Open base controls', my: 'စခန်း ခလုတ်များ ဖွင့်ရန်', ja: '基地メニューを開く' }[lang];
    this.cardHeading.textContent = baseName(to, lang);
    this.cardPlanet.textContent = bodyName(to, lang);
    if (arrived) {
      const title = { en: 'Mission debrief', ja: '飛行記録', my: 'ခရီးစဉ်မှတ်တမ်း' }[lang];
      this.flight.textContent = flightNumber(activeRoute.from, to);
      this.flightTitle.textContent = ` · ${title}`;
      this.flight.append(this.flightTitle);
      this.completedRoute.textContent = journeyRoute(lang, activeRoute);
      this.stamp.hidden = stampedAt === undefined;
      this.stamp.textContent = stampedAt === undefined ? '' :
        `✓ ${{ en: 'Passport stamp', ja: '訪問スタンプ', my: 'ပတ်စ်ပို့တံဆိပ်' }[lang]} · ${dateLabel(stampedAt, Infinity, lang)}`;
      this.debrief.title = journeyRoute(lang, activeRoute);
      this.card.toggleAttribute('data-outbound', activeRoute.from === 'cape');
    }
    this.explore.textContent = tf('journey.explore', lang, { name: to === 'cape' ? DEPARTURE_PLACE[lang] : baseName(to, lang) });
    if (jezero) renderJezeroTrip(this.recap, jezero, lang);
    else if (moon) renderLunarTrip(this.recap, moon, lang);
    this.moonReturnAvailable = canPlanMoonReturn;
    this.planMoonReturn.hidden = !canPlanMoonReturn;
    this.planMoonReturn.textContent = t('journey.moonSkipDeck', lang);
    if (canPlanMoonReturn) this.explore.textContent = t('journey.exploreMoon', lang);
    this.recap.hidden = !summary;
    this.passport.hidden = (!summary && stampedAt === undefined) || !this.onPassport;
    this.postcard.hidden = !jezero || !this.onPostcard;
    this.passport.textContent = t('journey.viewPassport', lang);
    this.passport.title = t('journey.viewPassport', lang);
    this.passport.setAttribute('aria-label', this.passport.title);
    this.postcard.textContent = t('postcard.action', lang);
    const wasHidden = this.card.hidden;
    this.card.hidden = !arrived || arrivalCovered;
    // Keep the card's slot while Passport is open so the underlying base panel stays folded.
    this.card.inert = passportOpen;
    if (opened && !summary) requestAnimationFrame(() => {
      if (!this.passportFromCard || !this.passportOpen) return;
      const panel = document.querySelector('#passport-panel:not([hidden])');
      panel?.querySelector<HTMLElement>('.close')?.focus({ preventScroll: true });
      panel?.querySelector(`.stamp[data-base="${to}"]`)?.scrollIntoView({ block: 'nearest' });
    });
    if (restore) {
      this.passportFromCard = false;
      if (!this.card.hidden && focusFree) this.passport.focus({ preventScroll: true });
    }
    if (phaseChanged) this.live.textContent = text; // once per phase change; a language change re-labels silently
    // Try again hides itself and leaves focus on the status; a new failure puts it back on Try again.
    if (phaseChanged && phase === 'failed' && focusFree && (document.activeElement === this.pill || document.activeElement === document.body)) this.retry.focus();
    // Refolding the base sheet restores the card without taking keyboard focus from the handle.
    if (!this.card.hidden && wasHidden && focusFree && (phaseChanged || !document.activeElement?.closest('#base-panel'))) {
      const action = guidedComplete && !this.passport.hidden ? this.passport : this.explore;
      action.focus({ preventScroll: true });
    }
    if (!arrived && document.activeElement === this.explore) (document.activeElement as HTMLElement).blur();
    this.place(now);
    if (wasHidden && !this.card.hidden) this.card.scrollTop = 0;
  }

  // The browser bars can switch the action row from below the heading to
  // above it without rotating. Preserve a reader's scroll on other resizes.
  private actionsFirst = innerWidth > innerHeight && innerHeight <= 270;

  // Reposition immediately on rotation. The old portrait top may be outside the
  // new viewport, especially while the renderer is suspended or resizing.
  private readonly reflow = () => {
    const rotated = !this.card.hidden && document.body.dataset.journeyLayout !== journeyLayout(innerWidth, innerHeight);
    const actionsFirst = innerWidth > innerHeight && innerHeight <= 270;
    this.place(performance.now());
    if (rotated || actionsFirst !== this.actionsFirst) this.card.scrollTop = 0;
    this.actionsFirst = actionsFirst;
  };

  private placedAt = 0;
  /**
   * Keeps what is shown (outside the launch dialog) clear of the HUD, re-checked every 200 ms (panels open, fold, wrap).
   * The arrival card leaves the destination in view: on phones it sits low, just above the bottom sheet, footer and
   * camera preview; on short landscape screens it takes the right-hand column (the world stays on the left); on
   * desktops it replaces the base panel on the right. The status pill (and any layout without room) sits
   * centred below the header and any top card it would cross, left of a side base panel.
   * body[data-journey-layout] says which layout the card uses.
   */
  private place(now: number) {
    this.placedAt = now;
    const el = !this.card.hidden ? this.card : !this.pill.hidden && this.pill.parentElement === document.body ? this.pill : null;
    if (el === this.card) document.body.dataset.journeyLayout = journeyLayout(innerWidth, innerHeight);
    else delete document.body.dataset.journeyLayout;
    if (!el) { this.measure(); return; }
    const visible = (q: string) => [...document.querySelectorAll<HTMLElement>(q)].filter((e) => !e.hidden && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden').map((e) => e.getBoundingClientRect());
    const gap = 10, W = innerWidth, H = innerHeight;
    const above = visible('header.hud.top, #mission-hud, #clean-view, #timebar, .spaceport-navigation, .sl-phases').filter((r) => r.top < H / 2).sort((a, b) => a.top - b.top);
    /** Puts the element's centre between left and left + width; its box. */
    const across = (left: number, width: number) => {
      el.style.left = `${left + width / 2}px`; el.style.maxWidth = `${width}px`;
      if (el === this.card) el.style.width = `${width}px`;
      return el.getBoundingClientRect();
    };
    const below = (x0: number, x1: number, height = 0) => {
      let top = 12;
      for (const r of above) if (r.left < x1 && x0 < r.right && (!height || top + height + gap > r.top)) top = Math.max(top, r.bottom + gap);
      return top;
    };
    const done = (top: number) => { el.style.top = `${Math.round(top)}px`; this.measure(); };
    const inset = (side: 'sal' | 'sar' | 'sat' | 'sab') => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(`--${side}`)) || 0;
    if (el === this.pill && this.shown === 'failed' && journeyLayout(W, H) === 'phone') {
      const left = 16 + inset('sal'), width = W - left - 16 - inset('sar');
      const box = across(left, width);
      const bottom = Math.min(H - 12, ...visible('#base-panel, footer.hud, #preview').map(r => r.top - gap));
      // A tall base sheet can use all the space below the HUD. In that case the recovery action may cover the HUD,
      // but still fits above the sheet whenever there is room and can receive taps in the fallback position.
      const safeTop = 12 + inset('sat');
      return done(Math.max(safeTop, Math.min(below(box.left, box.right), bottom - box.height)));
    }
    if (el === this.card) {
      const layout = journeyLayout(W, H);
      // A return recap can be much taller than a first arrival. Keep the sheet handle and
      // footer accessible, scrolling the recap inside the remaining space if necessary.
      const localSheet = layout !== 'desk' && visible('body.local-spaceport-view #base-panel[data-collapsed="true"]')[0];
      const sheet = localSheet || (layout === 'land' && W <= 740 && document.body.classList.contains('sl-arrival')
        && visible('#base-panel[data-collapsed="true"]')[0]);
      if (sheet) {
        const left = 16 + inset('sal');
        const right = layout === 'land' ? sheet.left - gap : W - 16 - inset('sar');
        const top = Math.max(12 + inset('sat'), below(left, right));
        let bottom = layout === 'land' ? H - 12 - inset('sab') : sheet.top - gap;
        // Only the footer's buttons count: its box also holds the body's name, which is invisible on the ground.
        for (const r of visible('footer.hud .footer-links, #preview')) {
          if (r.left < right && left < r.right && r.top > top) bottom = Math.min(bottom, r.top - gap);
        }
        el.style.maxHeight = `${Math.max(56, bottom - top)}px`;
        const box = across(left, right - left);
        return done(layout === 'land' ? top : Math.max(top, bottom - box.height));
      }
      el.style.maxHeight = '';
      if (layout === 'desk' && H > 500) {
        const right = W - 24 - inset('sar');
        const width = Math.min(380, W / 2 - 24);
        const left = right - width;
        const top = Math.max(12 + inset('sat'), below(left, right));
        let bottom = H - 12 - inset('sab');
        for (const r of visible('footer.hud .footer-links, #preview, #timebar')) {
          if (r.left < right && left < r.right && r.top > top) bottom = Math.min(bottom, r.top - gap);
        }
        el.style.maxHeight = Math.max(100, bottom - top) + 'px';
        across(left, width);
        return done(top);
      }
      if (layout === 'land') {
        const right = W - 16 - inset('sar'), width = Math.min(380, W / 2 - 24), left = right - width;
        const box = across(left, width), top = below(left, right);
        // Above a folded panel in the same column; beside an open one (the fallback below).
        const blocked = visible('#base-panel').some((r) => r.left < right && left < r.right && r.top < top + box.height + 6 && top < r.bottom);
        if (!blocked && top + box.height <= H - 8) return done(top);
      } else if (layout === 'phone') {
        const left = 16 + inset('sal'), width = W - left - 16 - inset('sar');
        const box = across(left, width);
        let bottom = H - 12;
        for (const r of visible('#base-panel, footer.hud, #preview')) if (r.top > H / 2) bottom = Math.min(bottom, r.top - gap);
        const top = bottom - box.height;
        if (top >= below(left, left + width)) return done(top);
      }
    }
    const start = 16 + inset('sal');
    let right = W - 16 - inset('sar');
    for (const r of visible('#base-panel')) if (r.width < W * 0.9 && r.left > W / 2) right = Math.min(right, r.left - gap);
    /** Centred in [left, right], below every top card it would cross. */
    const fit = (left: number) => {
      const width = Math.min(el === this.card ? 420 : 460, right - left);
      const box = across(left, right - left), center = left + (right - left) / 2;
      el.style.maxWidth = `${width}px`; if (el === this.card) el.style.width = `${width}px`;
      const w = Math.min(box.width, width), h = el.getBoundingClientRect().height, top = below(center - w / 2, center + w / 2, h);
      return { top, bottom: top + h };
    };
    let best = fit(start);
    // Short screens (landscape phones): beside the left-hand mission HUD rather than under it, when that sits higher.
    const hud = visible('#mission-hud')[0];
    if (hud && (best.bottom > H * 0.75 || (el === this.pill && best.top >= hud.bottom))) {
      const beside = fit(hud.right + gap);
      if (right - hud.right - gap >= 260 && beside.bottom < best.bottom) best = beside; else best = fit(start);
    }
    // Never below the screen: a card taller than its room covers the HUD instead (and scrolls when the screen is lower still).
    const height = el.getBoundingClientRect().height;
    done(el === this.card ? Math.max(12 + inset('sat'), Math.min(best.top, H - 12 - inset('sab') - height)) : best.top);
  }

  dispose() {
    this.resize?.disconnect();
    removeEventListener('resize', this.reflow);
    this.pill.remove(); this.card.remove(); this.live.remove();
    document.body.classList.remove('journey-on');
    document.documentElement.style.removeProperty('--journey-bottom');
    document.documentElement.style.removeProperty('--journey-above');
    delete document.body.dataset.journeyLayout;
  }
}
