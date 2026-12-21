// Opt-in 3D destination picker (?flags=picker3d): what it draws. Loaded only when the flag is on.
//
// Ownership: while the picker owns destination selection, its card is the one destination UI — the selected
// destination, its state, one Confirm, and "All destinations" (the text list, collapsed until asked for). The base
// sheet's travel list and Guided's own list/Confirm step aside for that time (main.ts / guidedMission.ts).
//
// Orbs: real spheres in the existing scene, drawn by the existing renderer. Each reuses its body's own sphere geometry
// and surface texture (shared, never copied or disposed here) on a cheap unlit material of its own, shaded in view
// space (a fixed key light and a rim) so it reads as a lit globe anywhere on screen. Until the body's texture has
// loaded (the app's usual loading path is asked for it) a body-coloured, banded globe stands in; after a failed load
// the app's own procedural texture is used. Off the view axis each sphere is squeezed by cos θ so it stays round.
import * as THREE from 'three';
import { flightNumber } from '../app/flightLink';
import { baseById } from '../data/bases';
import { BODIES, type Lang } from '../data/bodies';
import type { BodyNode } from '../planets/planet';
import { dockNarrow, ellipseCompensation, layoutPicker, orbDrawScale, orbLook, pickerDestinations, type PickerTarget, type Rect } from '../app/destinationPicker';
import { t as i18n } from './i18n';
import { BASE_LAYER } from '../scene/baseKit/baseLighting';
import { DOCK_WORDS, MAP_ALT, mapKind, myDigits, PORT_WORDS, THUMB_CAPTION, WORDS } from './destinationPickerCopy';
import { dockLayout, freeBands, phoneLayout, studioRegions } from './pickerLayout';
import './destinationPicker.css';
import './terminalCard.css';
import { BoardingPass } from './boardingPass';
import { boardingGestures } from './boardingChecks';
import { PlanetAtlas } from './planetAtlas';
import { TerminalGuide } from './terminalGuide';

export { mapKind };

/** Which card: Guided's destination step (option A, unchanged), or the free-mode flow's screen 2 or 3. */
export type PickerScreen = 'guided' | 'select' | 'confirm';

export interface PickerFrame {
  active: boolean;
  camera: THREE.PerspectiveCamera;
  lang: Lang;
  currentBase: string | null;
  passport?: Readonly<Record<string, number>>;
  selected: string | null;
  hover: string | null;
  focusProgress: number;
  /** The free terminal's pointing dwell has completed for this destination. */
  scanned?: boolean;
  confirmProgress: number;
  waitingRelease: boolean;
  mobileDevice?: boolean;
  confirmLabel: string;
  reducedMotion: boolean;
  /** The picker was opened from the Tanegashima ground view: the card offers Back. */
  fromGround: boolean;
  /** Screen 1's way in: shown when the flow can open here; with the journey shortcut or the saved destination. */
  entry: { canOpen: boolean; journey: string | null; saved: string | null };
  screen: PickerScreen;
  /** The confirmed destination (screen 3) and where the journey starts. */
  confirmed: string | null;
  /** Screen 2's Confirm was just refused by the mission. */
  refused: boolean;
  /** Bumped on every screen change of the flow (card entrance, focus). */
  generation: number;
  dt: number;
  /** SPIKE: the studio draws this frame (its own scene and camera; the studio layout). Free mode's screens only. */
  studio?: boolean;
  dock?: boolean;
  portMode?: 'worlds' | 'spaceport';
  inspecting?: boolean;
  journeyOpen?: boolean;
  handControl?: boolean;
  marker?: { x: number; y: number; z: number } | null;
}
export interface PickerActions {
  choose(baseId: string): void;
  confirm(screen: PickerScreen): void;
  inspect(): void;
  plan(): void;
  openPort(): void;
  openWorlds(): void;
  /** Screen 1 → 2 (from the base view or the ground view). */
  open(): void;
  /** Screen 1's shortcut → screen 3 (never launches). */
  showJourney(): void;
  back(): void;
  /** The app's usual texture path for a body (no-op once asked). */
  requestTexture(bodyId: string): void;
  /** The Details dialog opened (👆 / 👍 pause, holds cancelled) or closed (fresh input needed). */
  details(open: boolean): void;
}

interface Item {
  baseId: string; node: BodyNode;
  holder: THREE.Object3D; orb: THREE.Mesh; material: THREE.MeshBasicMaterial; fallback: { value: number };
  halo: THREE.Mesh; haloMaterial: THREE.MeshBasicMaterial; button: HTMLButtonElement; state: string; place: string; look: string;
  /** The drawn scale (1, or up to PICKER.selectedScale when selected): never an input of the hit target. */
  drawScale: number;
}
const SELECTED = new THREE.Color(0x8fe0cc), HOVER = new THREE.Color(0x9fc8ff), IDLE = new THREE.Color(0xc9d6e8), CONFIRMING = new THREE.Color(0xffc58f);
const v = new THREE.Vector3(), axis = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0), q = new THREE.Quaternion();
const DEPTH = 1; // camera-space distance of the orbs (they ignore depth: only on-screen size matters)
/** The page's HTML panels and controls the picker keeps clear of (the Japan marker, a scene label, is added apart). */
const OBSTACLES = 'header.hud, #mission-hud, #base-panel, #info, footer.hud > *, #timebar, #resume-mission, #mission-overlay .mission-card, #photo-toast, .spaceport-navigation, #clean-view';
/** What the layout watches for a change of size: the obstacles, each footer item, the scene marker and the camera preview.
 *  Never the picker's own card or way in: their size follows the layout, and watching them would feed it back. */
const WATCHED = `${OBSTACLES}, footer.hud > * > *, #japan-site-marker, #preview`;
/**
 * The layout follows the page by events: a ResizeObserver on the obstacles (WATCHED) and a change of the layout key
 * (viewport, screen, language...). This slow re-check is only the safety net for what a ResizeObserver cannot report:
 * an obstacle that moved without changing size (a class that repositions it) and one inserted after the last scan (a
 * toast, a mission card). Each tick only reads the obstacles' rects, no layout work and no DOM writes, and lays out
 * again only if they differ from those the last layout used.
 */
const RECHECK_MS = 1000;
/** A layout redone because the card's measured height changed (it may change its width, and so its height again):
 *  at most this many frames in a row, so two layouts that disagree can never alternate every frame. */
const HEIGHT_RELAYOUTS = 3;

/** The orb's own material: the shared map, lit in view space, banded when it stands in for a texture still loading. */
function orbMaterial(fallback: { value: number }) {
  const m = new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false, transparent: true });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uOrbFallback = fallback;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOrbN;\nvarying vec3 vOrbP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOrbN = normalize(normalMatrix * normal);\nvOrbP = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOrbN;\nvarying vec3 vOrbP;\nuniform float uOrbFallback;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        if (uOrbFallback > 0.5) {
          vec3 p = normalize(vOrbP);
          diffuseColor.rgb *= 0.82 + 0.18 * sin(p.y * 13.0 + 1.6 * sin(atan(p.z, p.x) * 3.0));
        }
        vec3 n = normalize(vOrbN);
        // Enough fill that a dark world (Mars) still stands out from black space; the key light keeps it a globe.
        float lit = 0.3 + 0.85 * max(dot(n, normalize(vec3(-0.55, 0.6, 0.6))), 0.0);
        float rim = pow(1.0 - max(n.z, 0.0), 3.0) * 0.22;
        diffuseColor.rgb = diffuseColor.rgb * lit + vec3(rim);`);
  };
  m.customProgramCacheKey = () => 'destination-picker-orb';
  return m;
}

export class DestinationPickerView {
  readonly root = document.createElement('section');
  private readonly card = document.createElement('div');
  private readonly inspect = document.createElement('button');
  private readonly marker = document.createElement('button');
  private readonly dockSurface = document.createElement('div');
  private markerHit: PickerTarget | null = null;
  private readonly plan = document.createElement('button');
  private readonly sheetToggle = document.createElement('button');
  private sheetExpanded = false;
  private sheetDestination: string | null = null;
  private readonly cardName = document.createElement('p');
  private readonly cardState = document.createElement('p');
  private readonly confirm = document.createElement('button');
  private readonly toggle = document.createElement('button');
  private readonly back = document.createElement('button');
  private readonly list = document.createElement('ul');
  private readonly hint = document.createElement('p');
  private readonly guide = new TerminalGuide();
  private readonly top = document.createElement('div');
  private readonly step = document.createElement('span');
  private readonly selLabel = document.createElement('p');
  /** Screen 3's state: the one live status, announced once when the screen opens. */
  private readonly pass = document.createElement('div');
  private readonly boarding = new BoardingPass();
  private readonly passTitle = document.createElement('span');
  private readonly passFlight = document.createElement('strong');
  private readonly chip = document.createElement('span');
  /** Screen 3's greeting: plain text, read in order, never announced. */
  private readonly led = document.createElement('p');
  private readonly route = document.createElement('p');
  private readonly routeLegs = [this.createRouteLeg(), this.createRouteLeg()];
  private readonly row = document.createElement('div');
  /** Screen 2's compact destination info: the body's surface map, base · body, two facts. */
  private readonly info = document.createElement('div');
  private readonly origin = document.createElement('span');
  private readonly service = document.createElement('strong');
  private readonly originWorld = document.createElement('span');
  private readonly thumb = document.createElement('div');
  private readonly thumbCaption = document.createElement('span');
  private readonly infoName = document.createElement('h2');
  private readonly facts = document.createElement('ul');
  private readonly detailsBtn = document.createElement('button');
  /** "What you'll see": a modal sheet over the card (the card keeps its size: nothing in the stage moves). */
  private readonly sheet = document.createElement('div');
  private readonly sheetTitle = document.createElement('h3');
  private readonly sheetClose = document.createElement('button');
  private readonly sheetSee = document.createElement('p');
  private readonly sheetPaused = document.createElement('p');
  /** Details' image, caption and facts: shown there in a short landscape card, which leaves them out (CSS). */
  private readonly sheetInfo = document.createElement('div');
  private readonly sheetThumb = document.createElement('div');
  private readonly sheetCaption = document.createElement('p');
  private readonly sheetFacts = document.createElement('ul');
  private infoKey = '';
  private sheetKey = '';
  /** Screen 1's way in (the base view or the ground view): an optional saved/journey line and the Choose button. */
  private readonly portNavigation = document.createElement('nav');
  private readonly portWorlds = document.createElement('button');
  private readonly portBase = document.createElement('button');
  private readonly entryBox = document.createElement('div');
  private readonly entrySaved = document.createElement('p');
  private readonly entryJourney = document.createElement('button');
  /** Opens the flow (screen 2); in the ground view the ground view is set aside, then restored by Back. */
  readonly entry = document.createElement('button');
  private lastGeneration = -1;
  /** SPIKE (studio): the title row; whether the studio layout is in use; Mission Ready (no planet is a control). */
  private readonly studioTitle = document.createElement('h2');
  private studioOn = false;
  private hitOff = false;
  private lastScreen: PickerScreen | null = null;
  private prevScreen: PickerScreen | null = null;
  private readonly group = new THREE.Group();
  private readonly ring = new THREE.RingGeometry(1.04, 1.14, 48); // within the 1.15 r the layout leaves for it
  private readonly items = new Map<string, Item>();
  private targets: PickerTarget[] = [];
  private cardRect: Rect | null = null;
  private placedCard: Rect | null = null;
  private bandsCache: Rect[] = [];
  /** When the layout was last made or re-checked against the page (the safety net's clock). */
  private measuredAt = -Infinity;
  private layoutKey = '';
  /** Set when a watched obstacle changed size: the next frame lays out again (many changes, one layout). */
  private layoutDirty = true;
  private entryDirty = true;
  /** The obstacles' rects the last layout used (the safety net compares the page with it). */
  private obstacleSig = '';
  private readonly watched = new Set<Element>();
  private readonly resizeObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => { this.layoutDirty = this.entryDirty = true; }) : null;
  private layouts = 0;
  /** The way in's height where it was last placed. */
  private entryHeight = 0;
  /** A web font swapped in: the text of the page (the obstacles', the card's, the way in's) may have a new size. */
  private readonly fontsLoaded = () => { this.layoutDirty = this.entryDirty = true; };
  /** Frames in a row whose layout was redone for the card's measured height (see HEIGHT_RELAYOUTS). */
  private heightRelayouts = 0;
  /** Whether the current layout was planned from the card's measured heights (the studio's and the flow's cards). */
  private plannedFromHeights = false;
  private measuredViewport = '';
  private listKey = '';
  /** Each screen's card heights as last measured (whole: border included), full and compact. */
  private readonly cardHeights: Record<PickerScreen, { full: number; compact: number }> = {
    guided: { full: 168, compact: 112 }, select: { full: 250, compact: 190 }, confirm: { full: 300, compact: 220 },
  };
  private requested = new Set<string>();
  /** Decorative animation state only; the camera and mission keep their existing lifecycle. */
  private readonly chargeVisibility = () => {
    this.root.dataset.pageHidden = String(document.hidden);
  };
  /** Where focus goes once the ground view ↔ picker swap has happened. */
  readonly atlas: PlanetAtlas;
  get usesAtlas() { return !this.classic && !this.studioOn; }
  private readonly classic = new URLSearchParams(location.search).get('selector') === 'classic';
  private pendingFocus: 'card' | 'entry' | null = null;
  private readonly coarse = typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)') : null;

  constructor(private readonly scene: THREE.Scene, private readonly nodes: BodyNode[], private readonly actions: PickerActions) {
    this.root.id = 'destination-picker';
    this.atlas = new PlanetAtlas({...actions, back: () => {
      this.pendingFocus = 'entry';
      actions.back();
    }});
    this.root.append(this.atlas.root);
    this.root.setAttribute('aria-label', 'Destinations');
    this.root.hidden = true;
    this.card.className = 'picker-card';
    this.card.addEventListener('animationend', () => delete this.card.dataset.enter);
    this.cardName.className = 'picker-name';
    this.cardState.className = 'picker-state';
    this.cardState.setAttribute('role', 'status');
    this.cardState.setAttribute('aria-live', 'polite');
    document.addEventListener('visibilitychange', this.chargeVisibility);
    this.chargeVisibility();
    document.fonts?.addEventListener('loadingdone', this.fontsLoaded);
    for (const [b, cls] of [[this.confirm, 'picker-confirm'], [this.toggle, 'picker-all'], [this.back, 'picker-back']] as const) { b.type = 'button'; b.className = cls; }
    this.list.id = 'picker-list';
    this.list.className = 'picker-list';
    this.list.hidden = true;
    this.toggle.setAttribute('aria-controls', this.list.id);
    this.toggle.setAttribute('aria-expanded', 'false');
    this.confirm.addEventListener('click', () => {
      if (this.lastScreen) actions.confirm(this.lastScreen);
    });
    this.back.addEventListener('click', () => { this.closeList(false); this.pendingFocus = 'entry'; actions.back(); });
    this.toggle.addEventListener('click', () => (this.list.hidden ? this.openList() : this.closeList(true)));
    // Escape inside the list closes it and returns focus to its button (an element listener, not a page shortcut).
    this.list.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.closeList(true); } });
    // A held Enter / Space activates one button, once: its auto-repeat must not press the next screen's button that
    // focus moved to (Confirm → Back, Choose → the card). Element listeners on the picker's own elements only.
    const noRepeat = (e: KeyboardEvent) => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); } };
    this.root.addEventListener('keydown', noRepeat, true);
    this.root.addEventListener('keydown', (e) => {
      if (this.root.dataset.dock !== 'true' || e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
      e.preventDefault();
      if (!e.repeat) this.back.click();
    });
    this.entryBox.addEventListener('keydown', noRepeat, true);
    this.hint.className = 'picker-hint';
    // Back always in the same slot (top-left), with the step beside it.
    this.top.className = 'picker-top';
    this.step.className = 'picker-step';
    this.top.append(this.back, this.step);
    this.selLabel.className = 'picker-sel-label';
    this.pass.className = 'picker-pass';
    this.passFlight.className = 'picker-flight';
    this.pass.append(this.passTitle, this.passFlight, this.chip);
    this.chip.className = 'picker-confirmed';
    this.chip.setAttribute('role', 'status');
    this.led.className = 'picker-led';
    this.route.className = 'picker-route';
    this.route.append(this.routeLegs[0].row, '\n', this.routeLegs[1].row);
    this.row.className = 'picker-row';
    // Screen 2's info: the image is the body's own texture map (an existing asset), said so in words.
    this.info.className = 'picker-info';
    this.thumb.className = 'picker-thumb';
    this.thumb.setAttribute('role', 'img');
    this.thumbCaption.setAttribute('aria-hidden', 'true');
    // Caption is beside the miniature globe, not painted over it.
    this.infoName.className = 'picker-info-name';
    this.facts.className = 'picker-facts';
    this.origin.className = 'terminal-origin';
    this.origin.append(this.service, this.originWorld);
    this.info.append(this.thumb, this.origin, this.infoName, this.facts, this.thumbCaption);
    this.thumbCaption.className = 'picker-image-description';
    this.detailsBtn.type = 'button';
    this.detailsBtn.className = 'picker-details';
    this.detailsBtn.setAttribute('aria-haspopup', 'dialog');
    this.detailsBtn.setAttribute('aria-controls', 'picker-sheet');
    this.detailsBtn.setAttribute('aria-expanded', 'false');
    this.detailsBtn.addEventListener('click', () => this.openDetails());
    this.sheet.id = 'picker-sheet';
    this.sheet.className = 'picker-sheet';
    this.sheet.hidden = true;
    this.sheet.setAttribute('role', 'dialog');
    this.sheet.setAttribute('aria-modal', 'true');
    this.sheet.setAttribute('aria-labelledby', 'picker-sheet-title');
    this.sheetTitle.id = 'picker-sheet-title';
    this.sheetClose.type = 'button';
    this.sheetClose.className = 'picker-sheet-close';
    this.sheetClose.addEventListener('click', () => this.closeDetails(true));
    this.sheetSee.className = 'picker-see';
    this.sheetPaused.className = 'picker-paused';
    const head = document.createElement('div');
    head.className = 'picker-sheet-head';
    head.append(this.sheetTitle, this.sheetClose);
    this.sheetInfo.className = 'picker-sheet-info';
    // Classes of their own: the card's selectors (.picker-thumb, .picker-facts) keep meaning the card's rows only.
    this.sheetThumb.className = 'picker-sheet-thumb';
    this.sheetThumb.setAttribute('role', 'img');
    this.sheetCaption.className = 'picker-sheet-caption';
    this.sheetFacts.className = 'picker-sheet-facts';
    this.sheetInfo.append(this.sheetThumb, this.sheetFacts, this.sheetCaption);
    this.sheet.append(head, this.sheetInfo, this.sheetSee, this.sheetPaused);
    // Escape closes it (focus back on Details); Tab stays on its one control. Element listeners only.
    this.sheet.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.closeDetails(true); }
      else if (e.key === 'Tab') { e.preventDefault(); this.sheetClose.focus(); }
    });
    this.inspect.type = this.marker.type = 'button';
    this.inspect.className = 'picker-inspect';
    this.marker.className = 'picker-marker';
    this.inspect.hidden = this.marker.hidden = this.dockSurface.hidden = true;
    this.dockSurface.className = 'picker-dock-surface';
    this.dockSurface.setAttribute('aria-hidden', 'true');
    this.inspect.addEventListener('click', actions.inspect);
    this.plan.type = this.sheetToggle.type = 'button';
    this.plan.className = 'picker-plan';
    this.sheetToggle.className = 'picker-sheet-toggle';
    this.plan.hidden = this.sheetToggle.hidden = true;
    this.plan.addEventListener('click', actions.plan);
    let drag: { id: number; startY: number; direction: number } | null = null;
    let ignoreDragClick = false;
    this.sheetToggle.addEventListener('click', () => {
      if (!ignoreDragClick) this.sheetExpanded = !this.sheetExpanded;
      ignoreDragClick = false;
    });
    this.sheetToggle.addEventListener('keydown', () => { ignoreDragClick = false; });
    this.card.addEventListener('pointerdown', (e) => {
      ignoreDragClick = false;
      if (!dockNarrow(innerWidth, innerHeight) || this.sheetToggle.hidden || !e.isPrimary || e.button !== 0 ||
          !(e.target instanceof HTMLElement) || !e.target.closest('.picker-sheet-toggle, .picker-info-name')) return;
      drag = { id: e.pointerId, startY: e.clientY, direction: 0 };
      e.target.setPointerCapture(e.pointerId);
    });
    this.card.addEventListener('pointermove', (e) => {
      if (drag?.id !== e.pointerId) return;
      const dy = e.clientY - drag.startY;
      if (Math.abs(dy) >= 24) drag.direction = Math.sign(dy);
    });
    this.card.addEventListener('pointerup', (e) => {
      if (drag?.id !== e.pointerId) return;
      const dy = e.clientY - drag.startY;
      const direction = Math.abs(dy) >= 24 ? Math.sign(dy) : drag.direction;
      drag = null;
      if (!direction) return;
      ignoreDragClick = true;
      this.sheetExpanded = direction < 0;
    });
    this.card.addEventListener('lostpointercapture', (e) => {
      if (drag?.id === e.pointerId) drag = null;
    });
    this.marker.addEventListener('click', () => { actions.inspect(); this.inspect.focus({ preventScroll: true }); });
    this.root.append(this.dockSurface, this.marker);
    this.row.append(this.detailsBtn, this.toggle);
    this.card.append(this.sheetToggle, this.top, this.pass, this.led, this.selLabel, this.cardName, this.info, this.route, this.cardState, this.inspect, this.plan, this.boarding.root, this.confirm, this.row, this.list, this.hint, this.sheet);
    this.root.append(this.card, this.guide.root);
    this.studioTitle.className = 'picker-studio-title';
    this.studioTitle.hidden = true;
    this.root.insertBefore(this.studioTitle, this.card);
    this.portNavigation.id = 'tanegashima-views';
    this.portNavigation.hidden = true;
    this.portWorlds.type = this.portBase.type = 'button';
    this.portWorlds.setAttribute('aria-controls', this.root.id);
    this.portBase.setAttribute('aria-controls', 'base-panel');
    this.portWorlds.addEventListener('click', actions.openWorlds);
    this.portBase.addEventListener('click', actions.openPort);
    this.portNavigation.append(this.portWorlds, this.portBase);
    document.querySelector('header.hud.top')?.insertBefore(this.portNavigation, document.querySelector('#status'));
    this.entryBox.id = 'picker-entry';
    this.entryBox.hidden = true;
    this.entrySaved.className = 'picker-saved';
    this.entryJourney.type = 'button';
    this.entryJourney.className = 'picker-journey';
    this.entryJourney.addEventListener('click', () => { this.pendingFocus = 'card'; actions.showJourney(); });
    this.entry.type = 'button';
    this.entry.id = 'picker-open';
    this.entry.addEventListener('click', () => { this.pendingFocus = 'card'; actions.open(); });
    this.entryBox.append(this.entrySaved, this.entryJourney, this.entry);
    document.body.append(this.root, this.entryBox);
    this.group.name = 'destination-picker';
    this.group.visible = false;
    scene.add(this.group);
  }

  /** The orbs' group in the shared scene (for the base pass's root list). */
  get object3d(): THREE.Object3D { return this.group; }
  /** The on-screen targets the input logic picks from (CSS px); none while the text list is open. */
  get currentTargets(): readonly PickerTarget[] {
    if (!this.atlas.root.hidden) return this.atlas.targets;
    if (this.root.hidden || !this.list.hidden || this.hitOff || this.measuredViewport !== `${innerWidth}x${innerHeight}`) return [];
    const targets = this.markerHit ? [...this.targets, this.markerHit] : [...this.targets];
    if (!this.plan.hidden && this.plan.dataset.open === 'false') {
      const rect = this.plan.getBoundingClientRect();
      const card = this.card.getBoundingClientRect();
      if (rect.height > 0 && rect.top >= card.top && rect.bottom <= card.bottom) {
        targets.push({ baseId: '@journey', x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2, r: 26 });
      }
    }
    return targets;
  }
  get listOpen() { return !this.list.hidden; }
  /** Counts every completed layout (the card and orbs, or the way in): a test waits for it to pass a change of the page. */
  get layoutGeneration() { return this.layouts; }
  get detailsOpen() { return !this.sheet.hidden; }

  /**
   * Details: a modal dialog over the card. Everything else of the picker is inert meanwhile (the scene shortcuts stand
   * aside for an open modal dialog too); the app pauses 👆 / 👍 (actions.details). The choice is never touched.
   */
  private openDetails() {
    if (!this.sheet.hidden || this.detailsBtn.hidden) return;
    this.sheet.hidden = false;
    this.detailsBtn.setAttribute('aria-expanded', 'true');
    for (const e of this.background()) e.inert = true;
    this.actions.details(true);
    this.sheetClose.focus({ preventScroll: true });
  }
  private closeDetails(returnFocus: boolean) {
    if (this.sheet.hidden) return;
    this.sheet.hidden = true;
    this.detailsBtn.setAttribute('aria-expanded', 'false');
    for (const e of this.background()) e.inert = false;
    this.actions.details(false);
    if (returnFocus) this.detailsBtn.focus({ preventScroll: true });
  }
  /** What the open dialog makes inert: the card's other rows and the planets' labels. */
  private background(): HTMLElement[] {
    return [...[...this.card.children].filter((e) => e !== this.sheet) as HTMLElement[], ...[...this.items.values()].map((it) => it.button)];
  }

  private openList() {
    this.list.hidden = false;
    this.toggle.setAttribute('aria-expanded', 'true');
    this.card.dataset.expanded = 'true';
    const target = this.list.querySelector<HTMLButtonElement>('button[aria-pressed="true"]') ?? this.list.querySelector('button');
    target?.focus();
  }
  private closeList(returnFocus: boolean) {
    if (this.list.hidden) return;
    this.list.hidden = true;
    this.toggle.setAttribute('aria-expanded', 'false');
    delete this.card.dataset.expanded;
    if (returnFocus) this.toggle.focus();
  }

  private item(baseId: string): Item {
    let item = this.items.get(baseId);
    if (item) return item;
    const body = baseById(baseId).body;
    const node = this.nodes.find((n) => n.body.id === body)!;
    const fallback = { value: 1 };
    const material = orbMaterial(fallback);
    // The body's own sphere geometry (shared with the planets; never disposed here).
    const orb = new THREE.Mesh(node.mesh.geometry, material);
    orb.rotation.set(0.35, Math.random() * Math.PI * 2, 0); // a little axial tilt, a different face each
    const holder = new THREE.Object3D();
    holder.add(orb);
    const haloMaterial = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    const halo = new THREE.Mesh(this.ring, haloMaterial);
    orb.renderOrder = 1000; halo.renderOrder = 1001;
    orb.frustumCulled = halo.frustumCulled = false;
    // Also in the base pass (drawn after the planets), so a base model never paints over an orb.
    orb.layers.enable(BASE_LAYER); halo.layers.enable(BASE_LAYER);
    this.group.add(holder, halo);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'picker-target';
    button.dataset.base = baseId;
    button.addEventListener('click', () => this.actions.choose(baseId));
    this.root.insertBefore(button, this.card);
    item = { baseId, node, holder, orb, material, fallback, halo, haloMaterial, button, state: '', place: '', look: '', drawScale: 1 };
    this.items.set(baseId, item);
    return item;
  }

  /**
   * Free rectangles between the HUD and the panels, from the page itself (no overlap by construction): every vertical
   * gap, across the full width and beside any tall column on the left or right.
   */
  /** The page's own HTML panels and controls on screen (what the picker never covers). */
  private obstacles(scene = true, footerItems = false): DOMRect[] {
    // The footer is a full-width row. Only the visible place name and Settings occupy space.
    // The Japan marker is anchored to the 3D scene: left out where a place must not depend on the scene.
    // footerItems: each footer row as its own items, so the empty end of a row stays free (the dock's side card).
    const shown = (e: Element) => !(e as HTMLElement).hidden && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
    return [...document.querySelectorAll<HTMLElement>(`${OBSTACLES}${scene ? ', #japan-site-marker' : ''}`)]
      .filter(shown)
      .flatMap((e) => footerItems && e.parentElement?.matches('footer.hud') && e.children.length
        ? [...e.children].filter(shown).map((c) => c.getBoundingClientRect())
        : [e.getBoundingClientRect()])
      .filter((r) => r.width > 0 && r.height > 0);
  }

  private bands(scene = true): Rect[] {
    return freeBands(this.obstacles(scene), { width: innerWidth, height: innerHeight });
  }

  /** Watches every obstacle now in the page (a hidden one too: it reports when it gets a box); forgets removed ones. */
  private watchObstacles() {
    const ro = this.resizeObserver;
    if (!ro) return;
    for (const e of this.watched) if (!e.isConnected) { ro.unobserve(e); this.watched.delete(e); }
    // Observing an element again would report it again: only new ones.
    for (const e of document.querySelectorAll(WATCHED)) if (!this.watched.has(e)) { this.watched.add(e); ro.observe(e); }
  }

  /** Where the obstacles are, as the layouts read them (each footer item, and the camera preview). */
  private obstacleSignature() {
    const preview = document.querySelector<HTMLElement>('#preview');
    const p = preview && !preview.hidden && getComputedStyle(preview).visibility !== 'hidden' ? preview.getBoundingClientRect() : null;
    return [...this.obstacles(false, true), ...(p && p.width > 0 ? [p] : [])]
      .map((r) => `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}`).join(' ');
  }

  /** A layout was made from the page as it is now. */
  private laidOut(now: number) {
    this.layouts++;
    this.measuredAt = now;
    this.watchObstacles();
    this.obstacleSig = this.obstacleSignature();
  }

  /** The safety net (RECHECK_MS): a layout again only if the obstacles are no longer where the last one found them.
   *  Whether it checked now. */
  private recheck(now: number) {
    if (now - this.measuredAt <= RECHECK_MS) return false;
    this.measuredAt = now;
    this.watchObstacles();
    if (this.obstacleSignature() !== this.obstacleSig) this.layoutDirty = this.entryDirty = true;
    return true;
  }

  update(f: PickerFrame, now: number) {
    this.portNavigation.hidden = !f.portMode;
    if (f.portMode) {
      const words = PORT_WORDS[f.lang];
      this.portNavigation.setAttribute('aria-label', words.group);
      this.setText(this.portWorlds, words.worlds);
      this.setText(this.portBase, words.spaceport);
      this.portWorlds.setAttribute('aria-pressed', String(f.portMode === 'worlds'));
      this.portBase.setAttribute('aria-pressed', String(f.portMode === 'spaceport'));
    }
    this.updateEntry(f, now);
    const show = f.active && f.currentBase !== null;
    // While the picker owns the screen the planet labels step aside (removing the class restores whatever they were).
    if (document.body.classList.contains('picker-active') !== show) document.body.classList.toggle('picker-active', show);
    const useAtlas = show && !this.classic && f.screen === 'select' && !f.dock && !f.studio;
    const boarding = show && !this.classic && f.screen === 'confirm' && !f.dock && !f.studio;
    if (boarding && !this.atlas.root.hidden && f.confirmed && !f.reducedMotion) this.atlas.depart(f.confirmed);
    if (!useAtlas) this.atlas.hide();
    if (this.card.dataset.boarding !== String(boarding)) this.card.dataset.boarding = String(boarding);
    this.boarding.update(f, boarding);
    if (!show) {
      if (!this.root.hidden) { this.closeList(false); this.closeDetails(false); this.root.hidden = true; }
      this.group.visible = false;
      return;
    }
    if (this.root.dataset.dock !== String(!!f.dock)) this.root.dataset.dock = String(!!f.dock);
    if (useAtlas) {
      if (this.atlas.root.hidden) {
        this.screenChange(f);
        this.pendingFocus = null;
        this.root.hidden = false;
        this.layoutDirty = true;
        this.group.visible = false;
      }
      this.atlas.update(f);
      return;
    }
    const w = WORDS[f.lang];
    const dockWords = DOCK_WORDS[f.lang];
    const all = pickerDestinations(f.currentBase).map((d) => d.baseId);
    for (const id of all) {
      const body = baseById(id).body;
      if (!this.requested.has(body)) { this.requested.add(body); this.actions.requestTexture(body); }
    }
    // Screen 3 shows the confirmed destination only; the other screens every destination.
    // SPIKE (studio): every destination keeps its slot on Mission Ready too (the others are a backdrop, not controls).
    const studio = !!f.studio && f.screen !== 'guided';
    this.studioOn = studio;
    this.hitOff = studio && f.screen === 'confirm';
    const ids = studio || f.dock ? all : f.screen === 'confirm' && f.confirmed ? [f.confirmed] : all;
    const changed = f.generation !== this.lastGeneration || f.screen !== this.lastScreen;
    if (changed) this.screenChange(f);
    const key = `${ids.join()}|${f.lang}|${innerWidth}x${innerHeight}|${f.fromGround}|${f.screen}|${studio}|${!!f.dock}`;
    // Laid out again on a change of the key, or of the page around the picker (a watched obstacle resized, the safety
    // net found one moved, the picker shown again): never on a timer.
    if (this.root.hidden) this.layoutDirty = true;
    this.recheck(now);
    if (key !== this.layoutKey || this.layoutDirty) {
      this.heightRelayouts = 0;
      this.layout(f, key, ids, all, studio, now);
    }
    if (this.studioTitle.hidden === studio) this.studioTitle.hidden = !studio;
    if (studio) this.setText(this.studioTitle, f.screen === 'confirm' ? w.studioReady : w.studioTitle);
    else if (this.root.dataset.studio) delete this.root.dataset.studio;
    if (this.root.hidden) this.root.hidden = false;
    const listOpen = !this.list.hidden;
    this.showTargets(f, listOpen);

    // The card. Guided (option A): the choice, its state, Guided's Confirm, All destinations (Back only from the ground
    // view). Screen 2: Back, the preview, ✊ Confirm destination, All destinations. Screen 3: Back (change), the
    // confirmed state, the greeting, From/To, 🚀 Launch.
    const s = f.screen, confirmScreen = s === 'confirm';
    const label = (id: string) => { const b = baseById(id); return `${b.name[f.lang]} · ${BODIES.find((x) => x.id === b.body)!.name[f.lang]}`; };
    const sel = f.selected ? baseById(f.selected) : null;
    const name = sel ? label(sel.id) : w.none;
    const showGestureStatus = sel && (!f.dock || f.handControl);
    const freeSelect = s === 'select' && !f.dock;
    const boardingHand = boarding && (f.handControl || f.waitingRelease || f.confirmProgress > 0);
    const releaseHint = boardingHand ? boardingGestures[f.lang].release :
      freeSelect ? w.fistRelease : confirmScreen ? w.release3 : w.release;
    const holdHint = freeSelect ? w.fistHold : w.holding;
    const gestureStatus = f.waitingRelease ? releaseHint : f.confirmProgress > 0 ? holdHint : '';
    const stateText = s === 'select' && f.refused ? w.refused : showGestureStatus ? gestureStatus : '';
    if (this.sheetDestination !== f.selected) {
      this.sheetDestination = f.selected;
      this.sheetExpanded = false;
    }
    const planning = !!f.dock && !!f.journeyOpen;
    const collapsed = !!f.dock && !!sel && !confirmScreen && !planning && !this.sheetExpanded;
    this.card.dataset.browsing = String(!!f.dock && !sel);
    this.card.dataset.sheetCollapsed = String(collapsed);
    this.card.dataset.planning = String(planning);
    this.sheetToggle.hidden = !f.dock || !sel || confirmScreen || planning;
    this.sheetToggle.setAttribute('aria-expanded', String(!collapsed));
    this.setText(this.sheetToggle, collapsed ? dockWords.expand : dockWords.collapse);
    this.plan.hidden = !f.dock || !sel || confirmScreen || !!f.inspecting;
    this.plan.dataset.open = String(planning);
    this.plan.setAttribute('aria-expanded', String(planning));
    this.setText(this.plan, planning ? dockWords.explore : dockWords.plan);
    this.inspect.hidden = !f.dock || !sel || confirmScreen || planning;
    this.setText(this.inspect, f.inspecting ? dockWords.orbit : dockWords.inspect);
    const keyboard = !f.handControl && this.coarse && !this.coarse.matches;
    const tap = { en: 'Tap to choose', ja: 'タップして選択', my: 'ဂြိုဟ်ကို နှိပ်ရွေးပါ' };
    const selectionHint = freeSelect ? w.scanHint : w.gesture;
    const hint = boardingHand ? boardingGestures[f.lang][f.mobileDevice ? 'mobileHint' : 'hint'] :
      confirmScreen ? (keyboard ? w.keyboard3 : f.handControl ? w.departHint : '')
      : keyboard ? w.keyboard : f.handControl ? selectionHint : tap[f.lang];
    this.setText(this.cardName, confirmScreen ? '' : name);
    // Screen 2 shows the info block instead (reserved before a choice too, so choosing never resizes the card).
    this.cardName.hidden = confirmScreen || s === 'select';
    this.renderInfo(s === 'select', f);
    if (s === 'select' && !f.dock) {
      const origin = f.currentBase ? baseById(f.currentBase) : null;
      this.setText(this.service, origin && sel ? flightNumber(origin.id, sel.id) : '');
      this.setText(this.originWorld, origin ? BODIES.find(b => b.id === origin.body)!.name[f.lang] : w.from);
    }
    this.setText(this.cardState, stateText);
    this.card.style.setProperty('--hold', String(Math.round((sel ? f.confirmProgress : 0) * 100)));
    // The ring and the fill use the same sampled progress. Neither runs its own clock.
    this.confirm.toggleAttribute('data-hand-launch', boardingHand);
    const charge = sel && !f.waitingRelease && this.sheet.hidden ? Math.min(1, Math.max(0, f.confirmProgress)) : 0;
    this.card.style.setProperty('--charge', String(charge));
    this.card.dataset.charging = String(charge > 0);
    this.card.dataset.motion = f.reducedMotion ? 'reduced' : 'full';
    this.confirm.hidden = !!f.dock && (!sel || (!confirmScreen && !planning));
    this.setText(this.confirm, s === 'select' ? (f.dock ? dockWords.confirm : w.confirmDest) : f.confirmLabel);
    if (this.confirm.disabled !== !sel) this.confirm.disabled = !sel;
    const allText = `${w.all} (${f.lang === 'my' ? myDigits(String(all.length)) : all.length}) ${listOpen ? '▴' : '▾'}`;
    this.setText(this.toggle, allText);
    this.row.hidden = confirmScreen && !f.dock;
    const backText = confirmScreen ? w.change : f.fromGround || f.currentBase === 'cape' ? w.back : w.backBase;
    const closeDockToSpaceport = f.dock && f.currentBase === 'cape' && !f.fromGround && !confirmScreen;
    this.setText(this.back, f.dock && f.inspecting ? dockWords.orbit : closeDockToSpaceport ? dockWords.close : backText);
    this.back.hidden = (s === 'guided' && !f.fromGround) || planning || !!(f.dock && f.inspecting);
    const stepText = f.dock ? '' : s === 'guided' ? '' : w.step.replace('{n}', f.lang === 'my' ? myDigits(confirmScreen ? '3' : '2') : confirmScreen ? '3' : '2');
    this.setText(this.step, stepText);
    this.top.hidden = this.back.hidden && !stepText;
    this.selLabel.hidden = true; // screen 2's info block names the choice
    this.setText(this.selLabel, w.selectedLabel);
    this.pass.hidden = this.route.hidden = !confirmScreen;
    this.led.hidden = !confirmScreen || !!f.dock || boarding;
    if (confirmScreen) {
      const flight = f.currentBase && f.confirmed ? flightNumber(f.currentBase, f.confirmed) : '';
      this.setText(this.passTitle, f.lang === 'my' ? 'ခရီးသည်လက်မှတ်' : f.lang === 'ja' ? '搭乗券' : 'BOARDING PASS');
      this.setText(this.passFlight, flight);
      // Short landscape and slim dock reserve the entire header for the gesture hint.
      if (this.confirm.dataset.flight !== flight) this.confirm.dataset.flight = flight;
      this.setText(this.led, w.led);
      this.renderRouteLeg(this.routeLegs[0], w.from, f.currentBase, f.lang);
      this.renderRouteLeg(this.routeLegs[1], w.to, f.confirmed, f.lang);
      // The live status speaks once: its words are set when screen 3 opens (screenChange) and only then.
      if (!this.chip.textContent) this.chip.textContent = w.confirmed;
    }
    this.setPhrases(this.hint, f.dock
      ? (confirmScreen ? (f.handControl ? w.hint3 : '')
        : planning ? (f.handControl ? w.gesture : '')
        : f.handControl ? dockWords.hand : sel ? dockWords.manual : dockWords.chooseHelp)
      : hint);
    this.card.dataset.screen = s;
    this.renderList(all, f);
    this.placeCard(listOpen);
    // The card now holds this frame's content, in its place. A layout planned from another height (a new screen or
    // language, the first show: the heights were last measured on other content) is made again now, in the same frame,
    // from the height just measured, so the first frame painted is already the right one.
    if (!this.cardHeightChanged(f.screen)) this.heightRelayouts = 0;
    else if (this.heightRelayouts < HEIGHT_RELAYOUTS) {
      this.heightRelayouts++;
      this.layout(f, key, ids, all, studio, now);
      // The orbs again, for the new targets (their animation already advanced this frame).
      this.showTargets({ ...f, dt: 0 }, listOpen);
      this.placeCard(listOpen);
    }
    this.guide.update(f, this.targets, this.placedCard, listOpen || !this.sheet.hidden || studio);
    // Move focus only after the new screen's card controls are visible.
    if (this.pendingFocus === 'card') { this.pendingFocus = null; this.focusTarget(f.screen, f.selected).focus({ preventScroll: true }); }
    this.plan.dataset.hover = String(f.hover === '@journey');
    this.plan.style.setProperty('--p', String(Math.round(f.focusProgress * 100)));
    this.updateMarker(f, !planning && !confirmScreen && !listOpen && this.sheet.hidden && sel ? sel.name[f.lang] : null);
  }

  /** The card's and the orbs' places, from the page as it is now and the card's measured heights. */
  private layout(f: PickerFrame, key: string, ids: string[], all: string[], studio: boolean, now: number) {
    this.layoutKey = key;
    this.layoutDirty = false;
    this.measuredViewport = `${innerWidth}x${innerHeight}`;
    this.bandsCache = this.bands();
    // The card's measured heights, full and compact (name beside Confirm, no hint). The full card if the orbs still
    // fit beside or above it; otherwise the compact one, so the 3D choices keep their room.
    // Its natural height (scrollHeight), not the height a short slot clamped it to, plus its border (the slot's
    // height is the card's whole height): measured for the screen whose content it shows now.
    const heights = this.cardHeights[f.screen];
    if (this.list.hidden && this.sheet.hidden && this.card.offsetHeight > 0 && this.card.dataset.screen === f.screen) {
      heights[this.card.dataset.compact ? 'compact' : 'full'] = this.card.scrollHeight + (this.card.offsetHeight - this.card.clientHeight);
    }
    // The flow's screens: a wider card (one line for the greeting and the route where there is room) in one stable
    // place, the bottom of the free area. Guided keeps its own card.
    const phonePortrait = innerWidth <= 640 && innerHeight >= innerWidth;
    const shortLandscape = innerWidth > innerHeight && innerHeight <= 500;
    const phone = !f.dock && !studio && f.screen !== 'guided' && (phonePortrait || shortLandscape);
    const mobile = phone ? this.layoutPhone(ids, phonePortrait, f.screen === 'confirm') : null;
    if (mobile) {
      this.card.dataset.phone = phonePortrait ? 'portrait' : 'landscape';
      delete this.card.dataset.compact;
      this.targets = mobile.targets;
      this.cardRect = mobile.card;
    } else {
      delete this.card.dataset.phone;
      if (f.dock) this.layoutDock(all);
      else if (studio) this.layoutStudio(all, heights.full);
      else {
        const flowCard = f.screen !== 'guided';
        const size = (h: number) => ({ width: flowCard ? Math.min(440, innerWidth - 24) : 320, minWidth: 220, height: h, preferBottom: flowCard });
        const full = layoutPicker(ids, this.bandsCache, size(heights.full));
        const compact = layoutPicker(ids, this.bandsCache, size(heights.compact));
        // Orbs and a whole card first; then orbs with a scrolling card; then the card alone.
        const whole = (l: typeof full, h: number) => !!l && l.targets.length > 0 && l.card.bottom - l.card.top >= h - 0.5;
        const layout = whole(full, heights.full) ? full : whole(compact, heights.compact) ? compact
          : full?.targets.length ? full : compact?.targets.length ? compact : full ?? compact;
        if (layout === compact && compact !== full) this.card.dataset.compact = 'true'; else delete this.card.dataset.compact;
        this.targets = layout?.targets ?? [];
        this.cardRect = layout?.card ?? null;
      }
    }
    this.plannedFromHeights = !this.card.dataset.phone && !f.dock;
    this.laidOut(now);
  }

  /** Whether the card, showing this screen's content, now measures another height than the layout planned it at. */
  private cardHeightChanged(screen: PickerScreen) {
    if (!this.plannedFromHeights || !this.list.hidden || !this.sheet.hidden || this.card.dataset.screen !== screen) return false;
    const h = this.card.offsetHeight;
    if (!h) return false;
    const planned = this.cardHeights[screen][this.card.dataset.compact ? 'compact' : 'full'];
    return Math.abs(this.card.scrollHeight + (h - this.card.clientHeight) - planned) > 1;
  }

  /** The orbs and their labels for the layout's targets (none while the text list is open). */
  private showTargets(f: PickerFrame, listOpen: boolean) {
    // The text list open: it is the selection interface for now; the orbs and their labels step back.
    this.group.visible = !listOpen && this.targets.length > 0;
    const shown = new Set(listOpen ? [] : this.targets.map((t) => t.baseId));
    for (const item of this.items.values()) {
      const on = shown.has(item.baseId);
      item.holder.visible = on;
      if (!on) item.halo.visible = false;
      const labelled = on && !(this.hitOff && item.baseId !== f.selected);
      if (item.button.hidden === labelled) item.button.hidden = !labelled;
      if (item.button.disabled !== (on && this.hitOff)) item.button.disabled = on && this.hitOff;
    }
    if (this.group.visible) this.placeOrbs(f);
  }

  private layoutDock(ids: string[]) {
    const viewport = { width: innerWidth, height: innerHeight };
    const obstacles = this.obstacles(false);
    const footerItems = dockNarrow(viewport.width, viewport.height) ? obstacles : this.obstacles(false, true);
    const previewEl = document.querySelector<HTMLElement>('#preview');
    const preview = previewEl && !previewEl.hidden && getComputedStyle(previewEl).visibility !== 'hidden'
      ? previewEl.getBoundingClientRect()
      : null;
    const { targets, cardRect, row, slim } = dockLayout({ ids, obstacles, footerItems, preview, viewport });
    this.targets = targets;
    this.dockSurface.style.transform = `translate(${row.left}px, ${row.top}px)`;
    this.dockSurface.style.width = `${row.right - row.left}px`;
    this.dockSurface.style.height = `${row.bottom - row.top}px`;
    this.cardRect = cardRect;
    this.bandsCache = [this.cardRect];
    delete this.card.dataset.compact;
    if (slim) this.card.dataset.slim = 'true';
    else delete this.card.dataset.slim;
  }

  private updateMarker(f: PickerFrame, label: string | null) {
    this.dockSurface.hidden = !f.dock;
    const point = f.marker;
    const x = point ? (point.x + 1) * innerWidth / 2 : 0;
    const y = point ? (1 - point.y) * innerHeight / 2 : 0;
    const card = this.placedCard ?? this.cardRect;
    const overlapsCard = card && x > card.left - 55 && x < card.right + 55 && y > card.top - 24 && y < card.bottom + 24;
    const show = !!(f.dock && label && point && Math.abs(point.z) < 1 && x > 56 && x < innerWidth - 56 &&
      y > 72 && y < innerHeight - 95 && !overlapsCard && !this.targets.some((t) => Math.hypot(x - t.x, y - t.y) < 84));
    this.marker.hidden = !show;
    this.markerHit = show ? { baseId: '@inspect', x, y, r: 24 } : null;
    if (show) {
      this.marker.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -50%)`;
      this.marker.dataset.state = f.hover === '@inspect' ? 'hover' : '';
      this.setText(this.marker, label!);
    }
  }

  private layoutPhone(ids: string[], portrait: boolean, confirmation: boolean) {
    return phoneLayout({
      ids,
      bands: this.bandsCache,
      obstacles: portrait ? [] : this.obstacles(),
      viewport: { width: innerWidth, height: innerHeight },
      portrait,
      confirmation,
    });
  }

  /** SPIKE: the studio's fixed regions inside the page's free area (below the status header, above the footer). */
  private layoutStudio(ids: string[], cardHeight: number) {
    const L = studioRegions({
      ids,
      obstacles: this.obstacles(false),
      cardHeight,
      viewport: { width: innerWidth, height: innerHeight },
    });
    delete this.card.dataset.compact;
    this.targets = L.targets;
    this.cardRect = L.cardRect;
    this.bandsCache = [L.cell];
    this.root.dataset.studio = L.arrangement;
    this.studioTitle.style.transform = `translate(${Math.round(L.header.left)}px, ${Math.round(L.header.top)}px)`;
    this.studioTitle.style.width = `${Math.round(L.header.right - L.header.left)}px`;
  }

  private setText(e: HTMLElement, text: string) { if (e.textContent !== text) e.textContent = text; }

  /** The same text as setText, each " · "-separated phrase in its own span, so CSS can wrap a hint between phrases only
   *  (Burmese would otherwise break inside a word). */
  private setPhrases(e: HTMLElement, text: string) {
    if (e.textContent === text) return;
    const parts = text ? text.split(' · ') : [];
    e.replaceChildren(...parts.flatMap((part, i) => {
      const span = document.createElement('span');
      span.className = 'picker-phrase';
      span.textContent = part;
      return i ? [' · ', span] : [span];
    }));
  }

  private createRouteLeg() {
    const row = document.createElement('span');
    const label = document.createElement('span');
    const base = document.createElement('span');
    const planet = document.createElement('span');
    row.className = 'picker-route-leg';
    label.className = 'picker-route-label';
    base.className = 'picker-route-base';
    planet.className = 'picker-route-planet';
    row.append(label, base, planet);
    return { row, label, base, planet };
  }

  private renderRouteLeg(leg: (typeof this.routeLegs)[number], label: string, id: string | null, lang: Lang) {
    if (!id) {
      leg.row.hidden = true;
      return;
    }
    leg.row.hidden = false;
    const base = baseById(id);
    const planet = BODIES.find((body) => body.id === base.body)!;
    const boarding = this.card.dataset.boarding === 'true';
    if (boarding && leg.row.dataset.body !== planet.id) {
      leg.row.dataset.body = planet.id;
      leg.row.style.setProperty('--leg-map', 'url("' + import.meta.env.BASE_URL + 'textures/1k/' + planet.textures.map + '")');
      leg.row.style.setProperty('--leg-color', '#' + planet.color.toString(16).padStart(6, '0'));
    }
    this.setText(leg.label, boarding ? `${label}: ${planet.name[lang]}` : `${label}: `);
    this.setText(leg.base, base.name[lang]);
    this.setText(leg.planet, boarding ? '' : ` · ${planet.name[lang]}`);
  }

  /** Screen 2's compact info: the surface map (or a generated colour), base · body, gravity and day; and the sheet. */
  private renderInfo(on: boolean, f: PickerFrame) {
    this.info.hidden = !on;
    const id = on ? f.selected : null;
    this.detailsBtn.hidden = !id;
    if (!id && !this.sheet.hidden) this.closeDetails(false);
    const w = WORDS[f.lang];
    this.setText(this.detailsBtn, `${w.details} ${this.sheet.hidden ? '▾' : '▴'}`);
    if (!on) return;
    const base = id ? baseById(id) : null;
    const body = base ? BODIES.find((b) => b.id === base.body)! : null;
    const node = body ? this.nodes.find((x) => x.body.id === body.id) : undefined;
    const generated = node?.surface.baseState === 'fallback';
    const kind = mapKind(body?.textures.map, generated);
    const key = `${id}|${f.lang}|${kind}|${!!f.dock}`;
    if (key !== this.infoKey) {
      this.infoKey = key;
      if (base && body) {
        // The 1k colour map the app already ships (the same file the planet uses), or the body's colour if it failed.
        this.thumb.style.backgroundImage = generated ? 'none' : `url("${import.meta.env.BASE_URL}textures/1k/${body.textures.map}")`;
        this.thumb.style.backgroundColor = `#${body.color.toString(16).padStart(6, '0')}`;
        delete this.thumb.dataset.empty;
        this.thumbCaption.textContent = generated ? w.mapGenerated : THUMB_CAPTION[f.lang];
        this.thumb.setAttribute('aria-label', MAP_ALT[f.lang](body.name[f.lang], kind));
        this.thumb.setAttribute('role', 'img');
        const baseSpan = document.createElement('span'); baseSpan.className = 'picker-base-name'; baseSpan.textContent = base.name[f.lang];
        const bodySpan = document.createElement('span'); bodySpan.className = 'picker-planet-name'; bodySpan.textContent = body.name[f.lang];
        this.infoName.replaceChildren(baseSpan, document.createTextNode(' · '), bodySpan);
        const g = f.lang === 'my' ? myDigits(String(body.gravity)) : String(body.gravity);
        const fact = (label: string, value: string) => {
          const item = document.createElement('li');
          const measurement = document.createElement('span');
          measurement.textContent = value;
          item.append(label + ' ', measurement);
          return item;
        };
        this.facts.replaceChildren(
          fact(i18n('gravityHere', f.lang), `${g} m/s²`),
          fact(i18n('day', f.lang), body.facts.day[f.lang]),
        );
        this.sheetTitle.textContent = this.infoName.textContent;
        const label = document.createElement('b'); label.textContent = w.see;
        this.sheetSee.replaceChildren(label, document.createTextNode(base.blurb[f.lang]));
        // Details' own copy of the image, its caption and the facts (shown there where a short card leaves them out).
        this.sheetThumb.style.backgroundImage = this.thumb.style.backgroundImage;
        this.sheetThumb.style.backgroundColor = this.thumb.style.backgroundColor;
        this.sheetThumb.setAttribute('aria-label', MAP_ALT[f.lang](body.name[f.lang], kind));
        this.sheetCaption.textContent = this.thumbCaption.textContent;
        this.sheetFacts.replaceChildren(...[...this.facts.children].map((e) => e.cloneNode(true)));
      } else {
        // Nothing chosen yet: the same rows, empty (a dashed place for the image).
        this.thumb.style.backgroundImage = 'none';
        this.thumb.style.backgroundColor = '';
        this.thumb.dataset.empty = '';
        this.thumbCaption.textContent = '';
        this.thumb.removeAttribute('aria-label');
        this.thumb.removeAttribute('role');
        this.infoName.textContent = f.dock ? DOCK_WORDS[f.lang].browse : w.none;
        this.facts.replaceChildren();
      }
    }
    const sheetKey = `${f.lang}`;
    if (sheetKey !== this.sheetKey) { this.sheetKey = sheetKey; this.sheetClose.textContent = w.close; this.sheetPaused.textContent = w.paused; }
  }

  /** The control focus goes to on a new screen: never the one whose activation would repeat the step just taken. */
  focusCardOnOpen() { this.pendingFocus = 'card'; }

  private focusTarget(screen: PickerScreen, selected: string | null): HTMLElement {
    // Screen 3: Back ("Change destination"), not Launch: a second Enter must not launch.
    if (screen === 'confirm') return this.back;
    // Returning from Change destination (screen 3 -> 2): return keyboard focus to the selected planet.
    if (screen === 'select' && this.prevScreen === 'confirm' && selected) {
      const planetBtn = this.items.get(selected)?.button;
      if (planetBtn && !planetBtn.hidden && !planetBtn.disabled) return planetBtn;
    }
    return this.toggle;
  }

  /** A new screen: the list closes, the card makes a short entrance (none under reduced motion), focus moves in. */
  private screenChange(f: PickerFrame) {
    const first = this.lastScreen === null;
    this.prevScreen = this.lastScreen;
    this.lastGeneration = f.generation;
    this.lastScreen = f.screen;
    this.closeList(false);
    this.closeDetails(false);
    // The confirmation status is spoken once per arrival on screen 3: cleared when leaving, set again on the next.
    this.chip.textContent = '';
    // Visual only: input never waits for it (the card's content is already the new screen's).
    delete this.card.dataset.enter;
    if (!f.reducedMotion && !first) {
      void this.card.offsetWidth; // restart the entrance
      this.card.dataset.enter = '';
    }
    const inside = this.root.contains(document.activeElement) || this.entryBox.contains(document.activeElement);
    if (!first && inside) this.pendingFocus = 'card';
  }

  private renderList(ids: string[], f: PickerFrame) {
    const key = `${ids.join()}|${f.lang}|${f.selected}`;
    if (key === this.listKey) return;
    this.listKey = key;
    const focused = this.list.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.base : null;
    this.list.replaceChildren(...ids.map((id) => {
      const base = baseById(id), body = BODIES.find((b) => b.id === base.body)!;
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.base = id;
      b.textContent = `${f.selected === id ? '✓ ' : ''}${base.name[f.lang]} · ${body.name[f.lang]}`;
      b.setAttribute('aria-pressed', String(f.selected === id));
      // Choosing from the list closes it and returns focus to its button.
      b.addEventListener('click', () => { this.actions.choose(id); this.closeList(true); });
      li.append(b);
      return li;
    }));
    if (focused) this.list.querySelector<HTMLButtonElement>(`button[data-base="${focused}"]`)?.focus();
  }

  private placeCard(listOpen: boolean) {
    const r = this.cardRect;
    if (!r) { this.card.style.transform = 'translate(-50%, 0) translate(50vw, 40vh)'; return; }
    // Anchored at its slot's bottom: taller than planned (a list opened, more lines in a language), the card grows upward
    // inside the band that holds it and then scrolls; it never reaches into what lies below the band.
    const band = this.bandsCache.find((b) => r.left >= b.left - 1 && r.right <= b.right + 1 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1) ?? r;
    // The confirm route may shrink and scroll inside its slot (min-height: 0), which hides its overflow from the card's
    // scrollHeight; count it, so the card grows upward to show the whole route before the route has to scroll.
    const routeHidden = this.route.isConnected ? Math.max(0, this.route.scrollHeight - this.route.clientHeight) : 0;
    const h = this.card.scrollHeight + routeHidden + (this.card.offsetHeight - this.card.clientHeight);
    const top = !this.card.dataset.phone && (this.root.dataset.dock === 'true' || listOpen || h > r.bottom - r.top) ? Math.max(band.top, r.bottom - h) : r.top;
    this.placedCard = { ...r, top };
    const maxH = `${Math.round(r.bottom - top)}px`;
    const available = this.card.dataset.phone ? r.bottom - r.top : r.bottom - band.top;
    this.card.toggleAttribute('data-ticket-mini', this.card.dataset.boarding === 'true' && available < 225);
    const narrowDockPass = this.root.dataset.dock === 'true' && this.card.dataset.screen === 'confirm' && dockNarrow(innerWidth, innerHeight);
    const height = this.card.dataset.phone || narrowDockPass ? maxH : '';
    const place = `${Math.round(r.left)},${Math.round(top)},${Math.round(r.right - r.left)},${maxH},${height}`;
    if (this.card.dataset.place === place) return;
    this.card.dataset.place = place;
    this.card.style.transform = `translate(${Math.round(r.left)}px, ${Math.round(top)}px)`;
    this.card.style.width = `${Math.round(r.right - r.left)}px`;
    this.card.style.maxHeight = maxH;
    this.card.style.height = height;
  }

  private placeOrbs(f: PickerFrame) {
    const camera = f.camera;
    const carousel = !f.dock && !this.studioOn && f.screen === 'select';
    const peak = orbDrawScale(true, 1, 0, true);
    camera.updateMatrixWorld();
    const pxToWorld = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / innerHeight; // at distance 1
    for (const t of this.targets) {
      const it = this.item(t.baseId);
      // The camera-space point DEPTH in front of the camera under the target's screen point (view offsets included).
      v.set((t.x / innerWidth) * 2 - 1, -(t.y / innerHeight) * 2 + 1, 0.5).unproject(camera).applyMatrix4(camera.matrixWorldInverse);
      v.multiplyScalar(DEPTH / -v.z);
      const c = ellipseCompensation(v.x, v.y, v.z);
      const rw = t.r * pxToWorld * DEPTH;
      it.holder.position.copy(v).applyMatrix4(camera.matrixWorld);
      q.setFromUnitVectors(X, axis.set(...c.axis));
      it.holder.quaternion.copy(camera.quaternion).multiply(q);
      const selected = f.selected === t.baseId, hovered = f.hover === t.baseId;
      const confirming = selected && f.confirmProgress > 0 && !f.waitingRelease;
      const dim = this.hitOff && !selected; // SPIKE: Mission Ready's other planets, a backdrop only
      // The emphasis is drawn only: t (the hit target) is the layout's and never scaled.
      it.drawScale = orbDrawScale(selected, it.drawScale, carousel ? f.dt * .4 : f.dt, f.reducedMotion);
      // Only shrink neighbours. The selected globe remains inside the layout's
      // original envelope, so even edge targets retain their full touch area.
      const emphasis = THREE.MathUtils.smoothstep(it.drawScale, 1, peak);
      const ds = carousel && f.selected ? THREE.MathUtils.lerp(peak / 1.6, peak, emphasis) : it.drawScale;
      it.holder.scale.set(rw * c.scale * ds, rw * ds, rw * ds);
      if (!f.reducedMotion) it.orb.rotation.y += f.dt * 0.25;
      // The body's own texture once the app has it (or its procedural fallback after a failed load); a banded,
      // body-coloured globe while it loads. Tinted like the planet itself (some maps are grayscale).
      const src = it.node.mesh.material as THREE.MeshStandardMaterial;
      const look = orbLook(it.node.surface.baseState);
      const map = look === 'texture' ? src.map : null;
      const sig = `${look}|${map?.uuid ?? ''}|${dim}`;
      if (sig !== it.look) {
        it.look = sig;
        it.material.map = map;
        it.material.color.set(map ? it.node.body.textures.tint ?? 0xffffff : it.node.body.color);
        if (dim) it.material.color.multiplyScalar(0.2);
        it.fallback.value = map ? 0 : 1;
        it.material.needsUpdate = true;
      }
      it.halo.position.copy(it.holder.position);
      it.halo.quaternion.copy(camera.quaternion);
      // Every orb has a faint ring, so its edge reads on any background. Pointing: blue; selected: teal, just outside
      // the enlarged planet; confirming (👍 held): warm orange.
      it.halo.visible = !dim;
      it.haloMaterial.color.copy(confirming ? CONFIRMING : selected ? SELECTED : hovered ? HOVER : IDLE);
      if (carousel && selected && !confirming) it.haloMaterial.color.setHex(0x68eef5);
      it.haloMaterial.opacity = selected ? 1 : hovered ? 0.55 : 0.35;
      it.halo.scale.setScalar(rw * (carousel ? ds * .97 : selected ? ds : .97));
      // SPIKE (studio): the label clears the enlarged planet and its ring (drawn up to 1.14 r × 1.12).
      const labelY = Math.round(f.dock ? t.y + 22 : this.studioOn ? t.y + t.r * 1.28 + 4 : t.y + t.r + 4);
      const place = `${Math.round(t.x)},${labelY},${Math.round(t.r * 3)},${!!f.dock},${carousel}`;
      if (place !== it.place) {
        it.place = place;
        it.button.style.setProperty('--sl-orb-offset', `${t.y - labelY - 1}px`);
        it.button.style.setProperty('--sl-orb-size', `${carousel ? t.r * peak * 2.16 : 0}px`);
        const glow = t.baseId === 'jezero' ? '#ff874a99' : t.baseId === 'kraken' ? '#ffbe5599'
          : t.baseId === 'tranquility' ? '#d7e6ff99' : '#68eef599';
        it.button.style.setProperty('--sl-orb-glow', carousel ? glow : 'transparent');
        it.button.style.setProperty('--orb-ring', `${Math.round(t.r * 2 + 10)}px`);
        it.button.style.transform = `translate(-50%, 0) translate(${Math.round(t.x)}px, ${labelY}px)`;
        it.button.style.maxWidth = f.dock ? `${Math.floor((this.targets[1].x - this.targets[0].x) - 4)}px` : `${Math.round(t.r * 3)}px`;
      }
      const body = BODIES.find((b) => b.id === baseById(t.baseId).body)!;
      const state = selected ? (confirming ? 'confirming' : 'selected') : hovered ? 'hover' : 'idle';
      const progress = selected ? f.confirmProgress : hovered ? f.focusProgress : 0;
      const label = `${selected ? '✓ ' : ''}${body.name[f.lang]}`;
      const w = WORDS[f.lang];
      const sig2 = `${state}|${label}|${Math.round(progress * 20)}|${f.lang}|${look}`;
      if (sig2 !== it.state) {
        it.state = sig2;
        it.button.dataset.state = state;
        it.button.dataset.look = look;
        it.button.textContent = label;
        it.button.setAttribute('aria-pressed', String(selected));
        it.button.setAttribute('aria-label', `${baseById(t.baseId).name[f.lang]} · ${body.name[f.lang]}${selected ? ` · ${w.selected}` : ''}${look === 'fallback' ? ` · ${w.loading}` : ''}`);
        it.button.style.setProperty('--p', String(Math.round(progress * 100)));
      }
    }
  }

  private updateEntry(f: PickerFrame, now: number) {
    const show = f.entry.canOpen && !f.active && (!f.portMode || !!(f.entry.journey || f.entry.saved));
    // Shown again: the page may have changed meanwhile.
    if (show && this.entryBox.hidden) this.entryDirty = true;
    this.entryBox.hidden = !show;
    this.entry.hidden = !!f.portMode;
    if (this.pendingFocus === 'entry' && (f.portMode === 'spaceport' || show)) {
      this.pendingFocus = null;
      (f.portMode === 'spaceport' ? this.portBase : this.entry).focus({ preventScroll: true });
    }
    if (!show) return;
    const w = WORDS[f.lang];
    const label = (id: string) => { const b = baseById(id); return `${b.name[f.lang]} · ${BODIES.find((x) => x.id === b.body)!.name[f.lang]}`; };
    this.setText(this.entry, w.open);
    // A destination confirmed in this session: a shortcut to screen 3 (it never launches). One only restored from a
    // saved mission (or set another way): shown as saved, to be confirmed again.
    this.entryJourney.hidden = !f.entry.journey;
    if (f.entry.journey) this.setText(this.entryJourney, `${w.view} ${label(f.entry.journey)}`);
    this.entrySaved.hidden = !f.entry.saved;
    if (f.entry.saved) {
      const text = `${w.saved} ${label(f.entry.saved)}`;
      if (this.entrySaved.dataset.text !== text + w.savedNote) {
        this.entrySaved.dataset.text = text + w.savedNote;
        const strong = document.createElement('strong'); strong.textContent = text;
        const note = document.createElement('span'); note.textContent = w.savedNote;
        this.entrySaved.replaceChildren(strong, note);
      }
    }
    const sig = `${f.lang}|${f.entry.journey}|${f.entry.saved}`;
    // Placed again when its words change, or the page around it (a watched obstacle resized, the safety net): never on
    // a timer.
    // Its own height is checked with the safety net too (not every frame: a read would force a layout of the page).
    if (this.recheck(now) && this.entryBox.offsetHeight !== this.entryHeight) this.entryDirty = true;
    if (!this.entryDirty && this.entryBox.dataset.sig === sig) return;
    this.entryDirty = false;
    this.entryBox.dataset.sig = sig;
    // Its height at its new width: a second pass in the same frame places it at the height it wraps to there.
    for (let pass = 0; pass < 2; pass++) {
      // A place in the HTML layout only, never derived from the 3D scene: the lowest free area of the page that holds
      // the whole group (then the leftmost), at its bottom-left, so it sits just above the HTML panel under it (the base
      // sheet, the footer) and never over the header or the mission card. Scene labels such as the vehicle marker move
      // with the camera; the way in stays where the page's own controls are and does not chase them.
      // At least 200 px wide (the group wraps to fit).
      const m = 12, bh = this.entryBox.offsetHeight || 48, need = Math.min(this.entryBox.scrollWidth || 240, 200);
      // The footer spans the screen, but the gap beside Settings is usable on short phones.
      const shortBase = innerWidth >= 641 && innerHeight <= 320 && document.body.dataset.mode === 'baseView';
      const obstacles = this.obstacles(false, shortBase);
      const preview = shortBase ? document.querySelector<HTMLElement>('#preview:not([hidden])') : null;
      if (preview?.getClientRects().length) obstacles.push(preview.getBoundingClientRect());
      const band = freeBands(obstacles, { width: innerWidth, height: innerHeight })
        .filter((b) => b.bottom - b.top >= bh && b.right - b.left >= need)
        .sort((a, b) => b.bottom - a.bottom || a.left - b.left)[0];
      const x = band ? band.left : m, y = band ? band.bottom - bh : innerHeight - m - bh;
      const maxW = band ? Math.min(360, band.right - band.left) : 360;
      const place = `${Math.round(x)},${Math.round(y)},${Math.round(maxW)}`;
      if (place === this.entryBox.dataset.place) break;
      this.entryBox.dataset.place = place;
      this.entryBox.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      this.entryBox.style.maxWidth = `${Math.round(maxW)}px`;
      if ((this.entryBox.offsetHeight || 48) === bh) break;
    }
    this.entryHeight = this.entryBox.offsetHeight;
    this.laidOut(now);
  }

  /** The way in's box while it is shown (what scene labels must keep clear of); null otherwise. */
  entryZone(): Rect | null {
    if (this.entryBox.hidden || !this.entryBox.isConnected) return null;
    const r = this.entryBox.getBoundingClientRect();
    return r.width > 0 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
  }

  dispose() {
    this.atlas.hide();
    document.removeEventListener('visibilitychange', this.chargeVisibility);
    document.fonts?.removeEventListener('loadingdone', this.fontsLoaded);
    this.resizeObserver?.disconnect();
    this.watched.clear();
    this.scene.remove(this.group);
    // Only what the picker made: its materials and its ring. The spheres' geometry and every texture belong to the planets.
    for (const it of this.items.values()) { it.material.dispose(); it.haloMaterial.dispose(); }
    this.ring.dispose();
    this.items.clear();
    this.root.remove();
    this.entryBox.remove();
    this.portNavigation.remove();
    document.body.classList.remove('picker-active');
  }
}
