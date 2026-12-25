import type { Mission } from '../app/mission';
import { atmosphereOf } from '../data/atmosphere';
import type { Lang } from '../data/bodies';
import './launchExperience.css';

const phases = {
  en: ['ASCENT', 'TRANSIT', 'APPROACH'],
  my: ['တက်နေသည်', 'ခရီးစဉ်', 'ချဉ်းကပ်နေသည်'],
  ja: ['上昇中', '航行中', '接近中'],
};

/** Follow the existing trip clock, including the authored launch's head start.
 * No timeline or camera control of our own. */
export class LaunchExperience {
  private readonly rim = document.createElement('div');
  private readonly strip = document.createElement('div');
  private start: number | null = null;

  constructor() {
    this.rim.className = 'sl-air-rim';
    this.rim.setAttribute('aria-hidden', 'true');
    this.strip.className = 'sl-flight-clock';
    this.rim.hidden = this.strip.hidden = true;
    document.body.append(this.rim);
    document.querySelector('#mission-hud')!.prepend(this.strip);
  }

  render(trip: Mission['trip'], lang: Lang, effects: boolean) {
    if (!trip) {
      if (this.start !== null) {
        this.start = null;
        this.rim.hidden = this.strip.hidden = true;
      }
      return 0;
    }
    this.start ??= trip.elapsed;
    const age = trip.elapsed - this.start;
    const body = trip.from.base.body;
    const air = atmosphereOf(body);
    const progress = trip.elapsed / trip.seconds;
    const phase = progress < 0.08 ? 0 : progress < 0.7 ? 1 : 2;
    const text = phases[lang][phase] + '  T+' + String(Math.floor(trip.elapsed)).padStart(2, '0') + 's';
    if (this.strip.textContent !== text) this.strip.textContent = text;
    if (this.strip.hidden) this.strip.hidden = false;
    // A short trailing limb also bridges the cut from the Earth pad sequence.
    const p = Math.min(1, age / (air === 'thin' ? 1.1 : 1.9));
    const show = effects && air !== 'none' && p < 1;
    if (show !== !this.rim.hidden) this.rim.hidden = !show;
    if (show) {
      if (this.rim.dataset.origin !== body) this.rim.dataset.origin = body;
      this.rim.style.opacity = String(Math.sin(Math.PI * Math.sqrt(p)) * 0.8);
      this.rim.style.transform = 'translateY(' + (p * 80) + '%)';
    }
    return age;
  }
}
