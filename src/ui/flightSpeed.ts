import type { Mission } from '../app/mission';
import type { Lang } from '../data/bodies';
import { numberFormat } from './i18n';

const speedLabel = { en: 'Sim speed', ja: '模擬速度', my: 'သရုပ်ပြနှုန်း' };

/** Rate at which Mission.readout's remaining distance falls per animation
 * second. Differentiate flightProgress, so skips never create a speed spike. */
export function flightSpeed(trip: Pick<NonNullable<Mission['trip']>, 'elapsed' | 'seconds' | 'km'>, lang: Lang) {
  const x = trip.seconds > 0 ? Math.min(1, Math.max(0, trip.elapsed / trip.seconds)) : 0;
  const rate = trip.seconds > 0 ? 30 * (x * (1 - x)) ** 2 * trip.km / trip.seconds : 0;
  const speed = numberFormat(lang, { notation: 'compact', maximumSignificantDigits: 3 }).format(rate);
  return { label: speedLabel[lang], value: `${speed} km/s` };
}
