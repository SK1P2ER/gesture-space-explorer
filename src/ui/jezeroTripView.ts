import type { JezeroTripSummary } from '../app/jezeroTrip';
import { LANDMARK_IDS } from '../app/jezeroLandmarks';
import type { Lang } from '../data/bodies';
import { numberFormat, t, tf } from './i18n';

const places = {
  en: ['Tanegashima', 'Jezero'], my: ['Tanegashima', 'Jezero'], ja: ['種子島', 'ジェゼロ'],
} as const;

export function jezeroTripCopy(trip: JezeroTripSummary, lang: Lang) {
  const [home, jezero] = places[lang];
  const format = numberFormat(lang);
  const landmarks = trip.landmarks.map((id) => t(`landmark.${id}`, lang));
  return {
    route: (trip.outbound ? [home, jezero, home] : [jezero, home]).join(' → '),
    progress: tf('journey.tripLandmarks', lang, { n: format.format(trip.landmarks.length), total: format.format(LANDMARK_IDS.length) }),
    landmarks: lang === 'my' ? landmarks.join('၊ ') : new Intl.ListFormat(lang).format(landmarks),
  };
}

export function renderJezeroTrip(root: HTMLElement, trip: JezeroTripSummary, lang: Lang, showLandmarks = false) {
  const copy = jezeroTripCopy(trip, lang);
  const route = document.createElement('p');
  route.className = 'jezero-trip-route';
  route.textContent = copy.route;
  const progress = document.createElement('p');
  progress.className = 'jezero-trip-progress';
  progress.textContent = copy.progress;
  root.dataset.roundTrip = String(trip.outbound);
  root.dataset.visitedCount = String(trip.landmarks.length);
  root.replaceChildren(route, progress);
  if (showLandmarks && trip.landmarks.length) {
    const list = document.createElement('p');
    list.className = 'jezero-trip-landmarks';
    list.textContent = copy.landmarks;
    root.append(list);
  }
}
