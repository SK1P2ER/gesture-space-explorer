import type { LunarTripSummary } from '../app/lunarTrip';
import type { Lang } from '../data/bodies';
import { t } from './i18n';

const places = {
  en: ['Tanegashima', 'Tranquility'],
  my: ['Tanegashima', 'Tranquility'],
  ja: ['種子島', '静かの基地'],
} as const;

export function lunarTripCopy(trip: LunarTripSummary, lang: Lang) {
  const [home, moon] = places[lang];
  return {
    route: [home, moon, home].join(' → '),
    progress: t(trip.observed ? 'journey.moonObserved' : 'journey.moonNotObserved', lang),
  };
}

export function renderLunarTrip(root: HTMLElement, trip: LunarTripSummary, lang: Lang) {
  const copy = lunarTripCopy(trip, lang);
  const route = document.createElement('p');
  route.className = 'lunar-trip-route';
  route.textContent = copy.route;
  const progress = document.createElement('p');
  progress.className = 'lunar-trip-progress';
  progress.textContent = copy.progress;
  root.dataset.roundTrip = 'true';
  root.dataset.observed = String(trip.observed);
  root.replaceChildren(route, progress);
}
