import { flightNumber } from '../app/flightLink';
import type { Mission } from '../app/mission';
import type { Lang } from '../data/bodies';
import { flightProgress } from '../sim/travel';
import { numberFormat } from './i18n';
import './flightRoute.css';

type Flight = NonNullable<Mission['trip']>;

/** The marker follows the same eased route fraction as the ship, not wall time. */
export class FlightRoute {
  readonly root = document.createElement('div');
  private readonly service = document.createElement('strong');
  private readonly worlds = document.createElement('span');
  private readonly progress = document.createElement('span');
  private readonly rail = document.createElement('div');
  private flight?: Flight;
  private lang?: Lang;
  private percent = -1;

  constructor() {
    this.root.className = 'sl-flight-route';
    this.root.hidden = true;
    this.rail.className = 'sl-route-rail';
    this.rail.setAttribute('aria-hidden', 'true');
    this.root.append(this.service, this.worlds, this.progress, this.rail);
  }

  render(trip: Flight | null, lang: Lang) {
    if (!trip) {
      if (this.flight) {
        this.flight = undefined;
        this.root.hidden = true;
      }
      return;
    }
    if (trip !== this.flight || lang !== this.lang) {
      this.flight = trip;
      this.lang = lang;
      this.percent = -1;
      this.service.textContent = flightNumber(trip.from.base.id, trip.to.base.id);
      this.worlds.textContent = `${trip.from.body.body.name[lang]} → ${trip.to.body.body.name[lang]}`;
      this.root.hidden = false;
    }
    const fraction = flightProgress(trip.elapsed / trip.seconds);
    this.rail.style.setProperty('--route-progress', `${fraction * 100}%`);
    // Reserve 100% for the actual end, even as the eased ship slows down.
    const percent = Math.floor(fraction * 100);
    if (percent !== this.percent) {
      this.percent = percent;
      this.progress.textContent = `${numberFormat(lang).format(percent)}%`;
    }
  }
}
