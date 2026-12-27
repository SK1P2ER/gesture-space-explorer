import { updateSpaceLine } from './spaceLine';
import { baseOn } from '../data/bases';
import { BODIES, moonsOf, type Body, type Lang } from '../data/bodies';
import { length, LIGHT_SECONDS_PER_AU, lightSeconds, nextPerihelion, sunCentered } from '../data/ephemeris';
import { weightOn } from '../data/weight';
import type { Intent } from '../intents';
import type { Quality, QualitySetting } from '../quality';
import type { TextureStatus } from '../scene/solarSystem';
import { t, tf, type StringKey } from './i18n';
import { kindLabel } from './kind';
import { lightTimeLabel, monthLabel } from './timeFormat';
import { kgLabel } from './weightPanel';

export type TrackingStatus =
  | { kind: 'loading'; progress: number; waitingForCamera?: true }
  | { kind: 'tracking'; delegate: string }
  | { kind: 'keyboard'; reason: StringKey };

/** Whether trying again could help: not without HTTPS or a camera API, which a retry can't change. */
export function canRestartTracking(status: TrackingStatus): boolean {
  return status.kind === 'keyboard' && status.reason !== 'err.insecure' && status.reason !== 'err.unsupported';
}

/** Turn off camera is offered whenever the camera is on or on its way (asking, loading the detector). */
export function canTurnOffCamera(status: TrackingStatus): boolean {
  return status.kind === 'loading' || status.kind === 'tracking';
}

/** Which camera action Settings should offer (available even when Guided hides the header camera buttons). */
export function cameraControlAction(status: TrackingStatus): 'off' | 'on' | null {
  if (canTurnOffCamera(status)) return 'off';
  if (canRestartTracking(status)) return 'on';
  return null;
}

export interface HudState {
  lang: Lang;
  focused: Body;
  selected: Body | null;
  status: TrackingStatus;
  textures: TextureStatus;
  /** The tier in effect… */
  quality: Quality;
  /** …and what the Quality button is set to (Auto shows the tier it picked). */
  qualitySetting: QualitySetting;
  watermark: boolean;
  trueScale: boolean;
  /** Kg on Earth, if the user entered it. */
  weightKg: number | null;
  /** The shown date, for the light travel time. */
  timeMs: number;
}

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

export class Hud {
  private status = $('#status');
  private missionCamera = document.createElement('button');
  private handControl = $<HTMLButtonElement>('#hand-control');
  private cameraOff = $<HTMLButtonElement>('#camera-off');
  /** The button's text, and so its accessible name; narrow screens hide it visually and show only the icon. */
  private cameraOffLabel = withClass(el('span'), 'label');
  /** Mirrors camera off / on inside Settings so Guided mission visitors can also stop or restart the camera. */
  private settingsCamera = document.querySelector<HTMLButtonElement>('#settings-camera');
  private settingsCameraAction: 'off' | 'on' | null = null;
  private loading = $('#loading');
  private focus = $('#focus');
  private help = $('#help');
  private info = $('#info');
  private creditsLink = $<HTMLAnchorElement>('#credits-link');
  private qualityButton = $<HTMLButtonElement>('#quality');
  private photoButton = $<HTMLButtonElement>('#photo');
  private watermarkButton = $<HTMLButtonElement>('#watermark');
  private trueScaleButton = $<HTMLButtonElement>('#true-scale');
  private lightCell: HTMLElement | null = null;
  /** Whose card is shown: a different body's card opens expanded (on phones it can be collapsed). */
  private cardFor: string | null = null;
  /** The orbit the light time is measured on: the body's own, or its planet's for a moon. */
  private lightOrbit: Body['orbit'] = undefined;
  private last = '';

  constructor(private readonly emit: (intent: Intent) => void) {
    // Mission chrome hides the header and Settings. Keep one independent, reachable action.
    const camera = this.missionCamera;
    camera.id = 'mission-camera';
    camera.type = 'button';
    camera.hidden = true;
    document.body.append(camera);
    let pressedAction: string | undefined;
    camera.addEventListener('pointerdown', () => { pressedAction = camera.dataset.action; });
    camera.addEventListener('pointercancel', () => { pressedAction = undefined; });
    camera.addEventListener('click', (event) => {
      // A camera transition during a press must never turn an intended OFF into ON.
      if (event.detail > 0 && pressedAction !== camera.dataset.action) return;
      pressedAction = undefined;
      if (!document.body.classList.contains('mission-active')) return;
      if (this.settingsCameraAction === 'off') this.emit({ type: 'stopTracking' });
      else if (this.settingsCameraAction === 'on') this.emit({ type: 'restartTracking' });
      camera.blur();
    });
    this.cameraOff.replaceChildren(cameraOffIcon(), this.cameraOffLabel);
    // A press that began before a control could be seen (it woke the page, however long it was held) must not turn the camera on, or off, when it lifts.
    const unseen = (control: HTMLElement) => Boolean(control.hidden) || getComputedStyle(control).visibility !== 'visible';
    const unseenPress = { on: false, off: false };
    addEventListener('pointerdown', () => {
      unseenPress.on = unseen(this.handControl);
      unseenPress.off = unseen(this.cameraOff);
    }, { capture: true, passive: true });
    this.handControl.addEventListener('click', (e) => {
      if (unseenPress.on && e.detail > 0) return; // detail 0: the keyboard, which is always deliberate
      this.emit({ type: 'restartTracking' });
      this.handControl.blur(); // keep Space / Enter for the scene
    });
    this.cameraOff.addEventListener('click', (e) => {
      if (unseenPress.off && e.detail > 0) return;
      this.emit({ type: 'stopTracking' });
      this.cameraOff.blur();
    });
    this.settingsCamera?.addEventListener('click', () => {
      if (this.settingsCameraAction === 'off') this.emit({ type: 'stopTracking' });
      else if (this.settingsCameraAction === 'on') this.emit({ type: 'restartTracking' });
    });
  }

  render(s: HudState) {
    // Cheap change detection: the HUD is re-rendered every frame by main.
    const visit = s.selected?.comet ? nextPerihelion(s.selected.comet, s.timeMs) : 0;
    const key = JSON.stringify([s.lang, s.focused.id, s.selected?.id, s.status, s.textures, s.quality, s.qualitySetting, s.watermark, s.trueScale, s.weightKg, visit]);
    if (key !== this.last) {
      this.last = key;
      this.rebuild(s);
    }
    // The light time follows the date, so it's updated in place rather than re-announced with the card.
    if (this.lightCell && s.selected && (this.lightOrbit || s.selected.comet)) {
      const seconds = this.lightOrbit ? lightSeconds(this.lightOrbit, s.timeMs) : length(sunCentered(s.selected, s.timeMs)) * LIGHT_SECONDS_PER_AU;
      const text = lightTimeLabel(seconds, s.lang);
      if (this.lightCell.textContent !== text) this.lightCell.textContent = text;
    }
  }

  private rebuild(s: HudState) {

    document.documentElement.lang = s.lang;
    updateSpaceLine(s.lang, s.status.kind === 'tracking');

    this.status.dataset.kind = s.status.kind;
    this.status.textContent =
      s.status.kind === 'loading'
        ? (s.status.waitingForCamera ? t('waitingForCamera', s.lang) : `${t('loading', s.lang)} ${Math.round(s.status.progress * 100)}%`)
        : s.status.kind === 'tracking'
          ? `✋ ${t('tracking', s.lang)} (${s.status.delegate})`
          : `⌨ ${t('keyboardOnly', s.lang)}${s.status.reason === 'err.denied' ? '' : ` — ${t(s.status.reason, s.lang)}`}`;
    this.status.title = s.status.kind === 'keyboard' ? t(s.status.reason, s.lang) : '';
    // After any stop (a failure, a disconnect, a hidden page, back/forward navigation): start again without a reload.
    this.handControl.hidden = !canRestartTracking(s.status);
    const retry = s.status.kind === 'keyboard' && s.status.reason === 'err.camera-timeout';
    const startLabel = retry ? 'cameraRetry' : 'handControlStart';
    this.handControl.classList.toggle('camera-retry', retry);
    this.handControl.textContent = `🖐 ${t(startLabel, s.lang)}`;
    // While the camera is on or starting: stops it for real (the camera light goes out), not just the preview.
    this.cameraOff.hidden = !canTurnOffCamera(s.status);
    this.cameraOffLabel.textContent = t('cameraOff', s.lang);
    this.settingsCameraAction = cameraControlAction(s.status);
    const camera = this.missionCamera;
    camera.hidden = !this.settingsCameraAction;
    const action = this.settingsCameraAction ?? '';
    if (camera.dataset.action !== action) {
      camera.dataset.action = action;
      camera.replaceChildren(action === 'off' ? cameraOffIcon() : '🖐');
    }
    camera.title = t(action === 'off' ? 'cameraOff' : startLabel, s.lang);
    camera.setAttribute('aria-label', camera.title);
    if (this.settingsCamera) {
      this.settingsCamera.hidden = this.settingsCameraAction === null;
      if (this.settingsCameraAction === 'off') {
        this.settingsCamera.replaceChildren(cameraOffIcon(), document.createTextNode(t('cameraOff', s.lang)));
      } else if (this.settingsCameraAction === 'on') {
        this.settingsCamera.textContent = `🖐 ${t(startLabel, s.lang)}`;
      }
    }

    // Never blocks anything: bodies show their base color until their images arrive.
    const { loaded, total, hd } = s.textures;
    this.loading.hidden = loaded === total && !hd;
    this.loading.textContent =
      loaded < total ? `${t('loadingTextures', s.lang)} ${loaded}/${total}` : t('loadingHd', s.lang);

    this.focus.textContent = s.focused.name[s.lang];
    this.help.textContent = t('help', s.lang);
    this.creditsLink.textContent = t('credits', s.lang);
    const tier = t(s.quality === 'ultra' ? 'qualityUltra' : s.quality === 'high' ? 'qualityHigh' : 'qualityLow', s.lang);
    this.qualityButton.textContent = `${t('quality', s.lang)}: ${s.qualitySetting === 'auto' ? `${t('qualityAuto', s.lang)} (${tier})` : tier}`;
    this.qualityButton.setAttribute('aria-pressed', String(s.quality !== 'low'));
    this.photoButton.textContent = `📷 ${t('photo', s.lang)}`;
    this.watermarkButton.textContent = `${t('watermark', s.lang)}: ${t(s.watermark ? 'on' : 'off', s.lang)}`;
    this.watermarkButton.setAttribute('aria-pressed', String(s.watermark));
    this.trueScaleButton.textContent = `${t('trueScale', s.lang)}: ${t(s.trueScale ? 'on' : 'off', s.lang)}`;
    this.trueScaleButton.setAttribute('aria-pressed', String(s.trueScale));

    this.lightCell = null;
    if (!s.selected) {
      this.info.hidden = true;
      this.cardFor = null;
      return;
    }
    if (s.selected.id !== this.cardFor) this.info.classList.remove('collapsed');
    this.cardFor = s.selected.id;
    const b = s.selected;
    const parent = b.parent ? BODIES.find((p) => p.id === b.parent)! : null;
    this.info.hidden = false;
    const facts = el(
      'dl',
      ...row(t('diameter', s.lang), `${b.facts.diameterKm.toLocaleString('en-US')} km`),
      ...row(t('day', s.lang), b.facts.day[s.lang]),
      ...(parent
        ? row(tf('orbitsIn', s.lang, { parent: parent.name[s.lang] }), b.facts.year[s.lang])
        : [...row(t('year', s.lang), b.facts.year[s.lang]), ...row(t('moons', s.lang), b.facts.moons)]),
    );
    this.lightOrbit = b.orbit ?? parent?.orbit;
    if (this.lightOrbit || b.comet) {
      this.lightCell = el('dd');
      this.lightCell.setAttribute('aria-live', 'off'); // changes with the date; not worth announcing
      facts.append(el('dt', t('lightFromSun', s.lang)), this.lightCell);
    }
    facts.append(...row(`⚖️ ${t('yourWeight', s.lang)}`, s.weightKg === null ? this.enterWeightButton(s.lang) : kgLabel(weightOn(s.weightKg, b.gravity), s.lang)));
    if (b.comet) {
      // A month before perihelion, at a day per second: the tail grows and swings round the Sun in about a minute.
      const perihelion = nextPerihelion(b.comet, s.timeMs);
      const button = el('button', tf('nextVisit', s.lang, { date: monthLabel(perihelion, s.lang) })) as HTMLButtonElement;
      button.type = 'button';
      button.className = 'chip visit';
      button.addEventListener('click', () => this.emit({ type: 'timeJump', ms: perihelion - 30 * 86_400_000, rate: 86_400 }));
      facts.append(el('dt', ''), el('dd', button));
    }
    // Handle (phones), title, moon buttons (right under the title, so they stay when the sheet is collapsed), details.
    const kind = kindLabel(b, s.lang);
    const head = el('header', el('h2', b.name[s.lang]), ...(kind ? [withClass(el('p', kind), 'kind')] : []), this.closeButton(s.lang));
    const base = baseOn(b.id);
    if (base) {
      const visit = el('button', `🏠 ${tf('visitBase', s.lang, { name: base.name[s.lang] })}`) as HTMLButtonElement;
      visit.type = 'button';
      visit.className = 'chip visit-base';
      visit.addEventListener('click', () => this.emit({ type: 'enterBase', baseId: base.id }));
      facts.append(el('dt', ''), el('dd', visit));
    }
    const moons = moonsOf(b.id);
    const moonRow = moons.length ? [withClass(el('div', withClass(el('span', t('visitMoons', s.lang)), 'label'), ...moons.map((m) => this.visitButton(m, s.lang))), 'moons')] : [];
    this.info.replaceChildren(this.sheetHandle(s.lang), withClass(head, 'card-head'), ...moonRow, withClass(el('div', el('p', b.blurb[s.lang]), facts), 'details'));
  }

  /** The bottom sheet's grip (phones only, see ui/sheet.ts): tap to collapse or expand. */
  private sheetHandle(lang: Lang) {
    const handle = el('button') as HTMLButtonElement;
    handle.type = 'button';
    handle.className = 'sheet-handle';
    handle.setAttribute('aria-label', t('sheet.toggle', lang));
    handle.setAttribute('aria-expanded', String(!this.info.classList.contains('collapsed')));
    return handle;
  }

  private closeButton(lang: Lang) {
    const close = el('button', '×') as HTMLButtonElement;
    close.type = 'button';
    close.className = 'close';
    close.setAttribute('aria-label', t('close', lang));
    close.addEventListener('click', () => this.emit({ type: 'dismiss', what: 'info' }));
    return close;
  }

  /** A moon's name as a button: flies there and shows its card. */
  private visitButton(moon: Body, lang: Lang) {
    const button = el('button', moon.name[lang]) as HTMLButtonElement;
    button.type = 'button';
    button.className = 'chip';
    button.addEventListener('click', () => this.emit({ type: 'select', bodyId: moon.id }));
    return button;
  }

  private enterWeightButton(lang: Lang) {
    const button = el('button', t('enterWeight', lang)) as HTMLButtonElement;
    button.type = 'button';
    button.className = 'chip';
    button.addEventListener('click', () => this.emit({ type: 'toggleWeightPanel', open: true }));
    return button;
  }
}

/** A camera with a slash through it (📷 already means Photo). Decorative: the label names the button. */
function cameraOffIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '16', height: '16', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false', class: 'icon' })) svg.setAttribute(k, v);
  for (const d of ['M9.5 5h5l1.5 2h3a2 2 0 0 1 2 2v7.5M17 19H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h2', 'M14.1 14.1a3 3 0 0 1-4.2-4.2', 'M3 3l18 18']) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function el(tag: string, ...children: (string | Node)[]) {
  const node = document.createElement(tag);
  node.append(...children);
  return node;
}

const row = (label: string, value: string | Node) => [el('dt', label), el('dd', value)];

function withClass<T extends HTMLElement>(node: T, className: string): T {
  node.className = className;
  return node;
}
