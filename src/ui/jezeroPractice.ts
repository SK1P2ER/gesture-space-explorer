import type { Lang } from '../data/bodies';
import { HoldConfirm } from '../app/guidedSession';
import type { HandObs, Vec2 } from '../gestures/perception';
import { canRestartTracking, type TrackingStatus } from './hud';
import { t, type StringKey } from './i18n';
import './jezeroPractice.css';

type Phase = 'waiting' | 'ready' | 'pinching' | 'held' | 'over' | 'missed' | 'lost' | 'done';
const HOLD_MS = 230;
const RELEASE_MS = 100;
const DROPOUT_GRACE_MS = 160;
const HAND_GAP_MS = 250;
const readinessText = {
  connecting: { en: 'Waiting for the camera', my: 'ကင်မရာချိတ်ဆက်ရန် စောင့်နေသည်', ja: 'カメラ接続待ち' },
  initializing: { en: 'Camera connected · starting hand tracking', my: 'ကင်မရာချိတ်ပြီး · လက်ဟန်ဖမ်းစနစ် ဖွင့်နေသည်', ja: 'カメラ接続済み・ハンドトラッキングを起動中' },
  connected: { en: 'Camera connected', my: 'ကင်မရာချိတ်ပြီး', ja: 'カメラ接続済み' },
  detected: { en: 'Hand detected', my: 'လက်ကို မြင်ရပါပြီ', ja: '手を検出しました' },
};
// The stage has two equal slots, from 4%–48% and 52%–96%.
const home = (p: Vec2) => p.x >= .04 && p.x <= .48 && p.y >= .1 && p.y <= .9;
const target = (p: Vec2) => p.x >= .52 && p.x <= .96 && p.y >= .1 && p.y <= .9;

const button = (id: string) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.id = id;
  return b;
};

/** An inline exercise. A separate confirmation hands the selected destination to the journey flow. */
export class JezeroPractice {
  readonly root = document.createElement('section');
  private readonly toggle = button('practice-jezero-toggle');
  private readonly panel = document.createElement('div');
  private readonly stage = document.createElement('div');
  private readonly card = button('practice-jezero-card');
  private readonly drop = document.createElement('span');
  private readonly cursor = document.createElement('span');
  private readonly readiness = document.createElement('p');
  private readonly status = document.createElement('p');
  private readonly camera = button('practice-jezero-camera');
  private readonly confirm = button('practice-jezero-confirm');
  private readonly confirmHold = new HoldConfirm();
  private confirming = false;
  private lang: Lang = 'en';
  private tracking: TrackingStatus = { kind: 'loading', progress: 0, waitingForCamera: true };
  private lastHandSeen: number | null = null;
  private phase: Phase = 'waiting';
  private source: 'hand' | 'pointer' | null = null;
  private pointerId: number | null = null;
  private lastT: number | null = null;
  private pinchSince: number | null = null;
  private releaseSince: number | null = null;
  private missingSince: number | null = null;
  private freshPinch = false;
  private lastGrip: Vec2 | null = null;

  constructor(onCamera: () => void, private readonly onConfirm: () => Promise<void>) {
    this.root.id = 'jezero-practice';
    this.root.hidden = true;
    this.panel.id = 'practice-jezero-panel';
    this.panel.hidden = true;
    this.toggle.setAttribute('aria-expanded', 'false');
    this.toggle.setAttribute('aria-controls', this.panel.id);
    this.stage.className = 'practice-stage';
    this.drop.className = 'practice-target';
    this.cursor.className = 'practice-cursor';
    this.cursor.setAttribute('aria-hidden', 'true');
    this.cursor.hidden = true;
    this.readiness.id = 'practice-jezero-readiness';
    this.readiness.setAttribute('role', 'status');
    this.status.id = 'practice-jezero-status';
    this.status.setAttribute('role', 'status');
    this.card.setAttribute('aria-describedby', this.status.id);
    this.confirm.disabled = true;
    const thumb = document.createElement('span');
    thumb.className = 'practice-mars';
    thumb.style.backgroundImage = `url("${import.meta.env.BASE_URL}textures/1k/mars.jpg")`;
    thumb.setAttribute('aria-hidden', 'true');
    this.card.append(thumb, 'Jezero');
    this.stage.append(this.drop, this.card, this.cursor);
    this.panel.append(this.readiness, this.stage, this.status, this.confirm, this.camera);
    this.root.append(this.toggle, this.panel);

    this.toggle.addEventListener('click', () => {
      if (this.open) this.close();
      else {
        this.panel.hidden = false;
        this.toggle.setAttribute('aria-expanded', 'true');
        this.renderPhase('waiting');
        this.stage.scrollIntoView({ block: 'nearest' });
      }
    });
    this.root.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !this.open) return;
      event.preventDefault();
      this.close();
      this.toggle.focus();
    });
    this.camera.addEventListener('click', onCamera);
    this.confirm.addEventListener('click', () => void this.requestConfirm());
    this.card.addEventListener('click', (event) => {
      // Keyboard and assistive activation use the same separate Confirm control.
      if (event.detail === 0 && this.phase !== 'done') this.complete();
    });
    this.card.addEventListener('pointerdown', (ev) => {
      if (!ev.isPrimary || ev.button !== 0 || this.phase === 'done' || this.source) return;
      this.source = 'pointer';
      this.pointerId = ev.pointerId;
      this.card.setPointerCapture(ev.pointerId);
      this.move(this.pointerPoint(ev));
    });
    this.card.addEventListener('pointermove', (ev) => {
      if (this.pointerId === ev.pointerId) this.move(this.pointerPoint(ev));
    });
    this.card.addEventListener('pointerup', (ev) => {
      if (this.pointerId === ev.pointerId) this.dropAt(this.pointerPoint(ev));
    });
    const cancel = (ev: PointerEvent) => {
      if (this.pointerId === ev.pointerId) this.reset('missed');
    };
    this.card.addEventListener('pointercancel', cancel);
    this.card.addEventListener('lostpointercapture', cancel);
  }

  get open() { return !this.panel.hidden; }
  get visible() { return this.open && this.stage.getClientRects().length > 0; }
  get readyToConfirm() { return this.open && this.phase === 'done'; }

  render(available: boolean, lang: Lang, tracking: TrackingStatus) {
    this.root.hidden = !available;
    if (!available) this.close();
    if (this.lang === lang && this.tracking === tracking && this.toggle.textContent) return;
    this.lang = lang;
    this.tracking = tracking;
    if (tracking.kind !== 'tracking') this.lastHandSeen = null;
    this.toggle.textContent = t('practice.toggle', lang);
    this.drop.textContent = t('practice.target', lang);
    this.card.setAttribute('aria-label', t('practice.card', lang));
    this.confirm.textContent = t('practice.confirm', lang);
    this.camera.textContent = t('practice.camera', lang);
    this.camera.hidden = !canRestartTracking(tracking);
    this.renderReadiness();
    this.renderPhase(this.phase);
  }

  close() {
    if (!this.open) return;
    this.panel.hidden = true;
    this.toggle.setAttribute('aria-expanded', 'false');
    this.lastHandSeen = null;
    this.renderReadiness();
    this.reset('waiting');
  }

  handLost() {
    this.confirmHold.interrupt();
    this.confirm.style.removeProperty('--practice-confirm-progress');
    this.freshPinch = false;
    this.lastT = this.pinchSince = this.missingSince = null;
    this.cursor.hidden = true;
    if (this.source === 'hand') this.reset('lost');
    if (this.phase === 'pinching' || this.phase === 'ready') this.renderPhase('waiting');
  }

  observe(t: number, hand: HandObs | null) {
    if (hand && this.tracking.kind === 'tracking') {
      const appeared = this.lastHandSeen === null;
      this.lastHandSeen = t;
      if (appeared) this.renderReadiness();
    } else if (this.lastHandSeen !== null && (t < this.lastHandSeen || t - this.lastHandSeen > HAND_GAP_MS)) {
      this.lastHandSeen = null;
      this.renderReadiness();
    }
    if (this.phase === 'done') {
      const thumb = !!hand?.thumbsUp;
      const accepted = this.confirmHold.update(t, thumb, !!hand && !thumb);
      this.confirm.style.setProperty('--practice-confirm-progress', `${this.confirmHold.waitingRelease ? 0 : this.confirmHold.progress * 100}%`);
      this.renderPhase('done', thumb && this.confirmHold.waitingRelease && !accepted);
      if (accepted) void this.requestConfirm();
      return;
    }
    if (this.source === 'pointer') return;
    if (this.lastT !== null && (t <= this.lastT || t - this.lastT > HAND_GAP_MS)) this.handLost();
    this.lastT = t;
    if (!hand) {
      this.cursor.hidden = true;
      this.releaseSince = null;
      this.missingSince ??= t;
      if (this.source !== 'hand' || t - this.missingSince >= DROPOUT_GRACE_MS) this.handLost();
      return;
    }
    const point = hand.pinchPoint;
    const pinching = hand.pose === 'pinch';
    if (this.missingSince !== null && (!pinching || t - this.missingSince >= DROPOUT_GRACE_MS)) {
      this.handLost();
      return;
    }
    this.missingSince = null;
    this.place('cursor', point);
    this.cursor.hidden = false;
    if (this.source === 'hand') {
      if (pinching) {
        this.releaseSince = null;
        this.move(point);
      } else {
        this.releaseSince ??= t;
        // Opening the fingers moves the midpoint. Drop at the last position observed while pinching.
        if (t - this.releaseSince >= RELEASE_MS && this.lastGrip) {
          this.dropAt(this.lastGrip);
          this.freshPinch = true;
        }
      }
      return;
    }
    if (!pinching) {
      this.freshPinch = true;
      this.pinchSince = null;
      if (this.phase !== 'missed' && this.phase !== 'lost') this.renderPhase('ready');
      return;
    }
    if (!this.freshPinch || (!home(point) && this.pinchSince === null)) {
      this.freshPinch = false;
      return;
    }
    if (!home(point)) {
      this.freshPinch = false;
      this.pinchSince = null;
      this.renderPhase('ready');
      return;
    }
    this.pinchSince ??= t;
    if (t - this.pinchSince < HOLD_MS) { this.renderPhase('pinching'); return; }
    this.freshPinch = false;
    this.source = 'hand';
    this.move(point);
  }

  private move(point: Vec2) {
    this.lastGrip = point;
    this.place('card', point);
    this.renderPhase(target(point) ? 'over' : 'held');
  }

  private place(item: 'cursor' | 'card', { x, y }: Vec2) {
    this.stage.style.setProperty(`--${item}-x`, `${Math.max(0, Math.min(1, x)) * 100}%`);
    this.stage.style.setProperty(`--${item}-y`, `${Math.max(0, Math.min(1, y)) * 100}%`);
  }

  private pointerPoint(ev: PointerEvent): Vec2 {
    const box = this.stage.getBoundingClientRect();
    return { x: (ev.clientX - box.left) / box.width, y: (ev.clientY - box.top) / box.height };
  }

  private dropAt(point: Vec2) {
    if (target(point)) this.complete();
    else this.reset('missed');
  }

  private complete() {
    this.reset('done');
    this.confirmHold.requireObservedRelease();
    this.confirm.scrollIntoView({ block: 'nearest' });
  }

  private async requestConfirm() {
    if (!this.readyToConfirm || this.confirming) return;
    this.confirming = true;
    this.confirm.disabled = true;
    try { await this.onConfirm(); }
    finally {
      this.confirming = false;
      this.confirmHold.requireObservedRelease();
      this.renderPhase(this.phase);
    }
  }

  private reset(phase: Phase) {
    const id = this.pointerId;
    this.pointerId = null;
    if (id !== null && this.card.hasPointerCapture(id)) this.card.releasePointerCapture(id);
    this.source = null;
    this.freshPinch = false;
    this.pinchSince = this.releaseSince = this.missingSince = this.lastT = null;
    this.lastGrip = null;
    this.cursor.hidden = true;
    this.confirmHold.reset();
    this.confirm.style.removeProperty('--practice-confirm-progress');
    this.renderPhase(phase);
  }

  private renderPhase(phase: Phase, releaseThumb = false) {
    if (this.stage.dataset.phase !== phase) this.stage.dataset.phase = phase;
    this.phase = phase;
    this.confirm.disabled = phase !== 'done' || this.confirming;
    let key: StringKey = `practice.${phase}`;
    if ((phase === 'waiting' || phase === 'lost') && this.tracking.kind !== 'tracking') key = 'practice.fallback';
    if (phase === 'over' && this.source === 'pointer') key = 'practice.lift';
    if (phase === 'done' && this.tracking.kind === 'tracking') key = releaseThumb ? 'practice.lowerThumb' : 'practice.doneHand';
    const text = t(key, this.lang);
    if (this.status.textContent !== text) this.status.textContent = text;
  }

  private renderReadiness() {
    const camera = this.tracking;
    let state = 'fallback';
    let text: string;
    if (camera.kind === 'keyboard') text = t(camera.reason, this.lang);
    else {
      const readiness = camera.kind === 'loading'
        ? (!camera.waitingForCamera && camera.progress > 0 ? 'initializing' : 'connecting')
        : (this.lastHandSeen === null ? 'connected' : 'detected');
      state = readiness;
      text = readinessText[readiness][this.lang];
    }
    if (this.readiness.dataset.state !== state) this.readiness.dataset.state = state;
    if (this.readiness.textContent !== text) this.readiness.textContent = text;
  }
}
