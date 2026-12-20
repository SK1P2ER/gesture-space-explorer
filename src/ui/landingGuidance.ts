import { Vector3, type Object3D, type Camera } from 'three';
import type { Mission } from '../app/mission';
import type { Lang } from '../data/bodies';
import { landingTelemetry } from '../sim/landingTelemetry';
import './landingGuidance.css';

const label = {
  en: { aligned: 'On target', correct: 'Steer', touchdown: 'Touchdown', missed: 'Retrying' },
  my: { aligned: 'တည့်နေသည်', correct: 'ရွှေ့ရန်', touchdown: 'ဆင်းသက်ပြီး', missed: 'ပြန်စမ်းမည်' },
  ja: { aligned: '位置良好', correct: '修正方向', touchdown: '着陸成功', missed: '再試行' },
};

// The pad radius occupies 30% of the dial width. Keep large offsets on
// the rim without changing direction. Positive docking z is screen-down.
export function padIndicator(x: number, z: number) {
  const scale = 30 / Math.max(1, Math.hypot(x, z) / 1.5);
  const direction = Math.round(Math.atan2(-z, -x) * 4 / Math.PI);
  return { left: 50 + x * scale, top: 50 + z * scale, correction: ['→','↘','↓','↙','←','↖','↑','↗'][(direction + 8) % 8] };
}

export class LandingGuidance {
  readonly root = document.createElement('div');
  private readonly marker = document.createElement('span');
  private readonly caption = document.createElement('div');

  private readonly wave = document.createElement('div');
  private readonly point = new Vector3();

  constructor() {
    this.wave.className = 'sl-pad-wave';
    this.wave.hidden = true;
    this.wave.setAttribute('aria-hidden', 'true');
    document.body.append(this.wave);
    this.root.className = 'sl-guidance';
    this.root.hidden = true;
    const dial = document.createElement('div');
    dial.className = 'sl-pad-dial';
    dial.setAttribute('aria-hidden', 'true');
    dial.append(this.marker);
    this.root.append(dial, this.caption);
  }

  // Project only during the existing settling interval. The local spaceport
  // has its own vehicle and camera, separate from the solar-system scene.
  touchdown(vehicle: Object3D | null, camera: Camera) {
    if (!vehicle) {
      if (!this.wave.hidden) this.wave.hidden = true;
      return;
    }
    const p = vehicle.getWorldPosition(this.point).project(camera);
    this.wave.hidden = Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) > 1;
    this.wave.style.left = (1 + p.x) * 50 + '%';
    this.wave.style.top = (1 - p.y) * 50 + '%';
  }

  render(dock: Mission['dock'], lang: Lang, auto: boolean) {
    if (!dock) {
      if (!this.root.hidden) this.root.hidden = true;
      return;
    }
    if (this.root.hidden) this.root.hidden = false;
    const { alignment } = landingTelemetry(dock.state, dock.params);
    const point = padIndicator(dock.state.x, dock.state.z);
    this.marker.style.left = point.left + '%';
    this.marker.style.top = point.top + '%';
    if (this.root.dataset.signal !== alignment) this.root.dataset.signal = alignment;
    const message = alignment === 'correct'
      ? (auto ? 'AUTO' : label[lang].correct) + ' ' + point.correction
      : label[lang][alignment];
    if (this.caption.textContent !== message) this.caption.textContent = message;
  }
}
