import { baseById } from '../data/bases';
import { BODIES, type Lang } from '../data/bodies';
import { routeKm } from '../sim/route';
import { travelSeconds } from '../sim/travel';
import { destinationById, journeyTime, roundKm, SPACEPORT } from '../travel/destinations';
import type { worlds } from './atlasWorlds';
import { numberFormat } from './i18n';

// NASA means (Mars median), at Earth sea-level pressure on giants.
// https://science.nasa.gov/solar-system/temperatures-across-our-solar-system/
// Moon in full sunlight and darkness: https://science.nasa.gov/moon/facts/
const temperatures: Record<string, number[]> = {
  mercury: [167],
  venus: [464],
  earth: [15],
  moon: [127, -173],
  mars: [-65],
  jupiter: [-110],
  saturn: [-140],
  uranus: [-195],
  neptune: [-200],
};

const copy = {
  en: {
    time: 'Flight (fiction)',
    sim: 'Sim flight',
    preview: 'Preview only',
    here: 'Here',
    distance: 'Distance now',
    temp: 'Temperature',
    moon: 'Day / night',
    gravity: 'Gravity',
    hours: ' hours',
    days: ' days',
    seconds: ' s',
  },
  ja: {
    time: '飛行時間（架空）',
    sim: 'ゲーム内飛行',
    preview: 'プレビューのみ',
    here: '現在地',
    distance: '現在の距離',
    temp: '温度',
    moon: '昼 / 夜',
    gravity: '重力',
    hours: '時間',
    days: '日',
    seconds: '秒',
  },
  my: {
    time: 'ခရီးချိန် (စိတ်ကူးယဉ်)',
    sim: 'ဂိမ်းထဲက ပျံသန်းချိန်',
    preview: 'ကြည့်ရန်သာ',
    here: 'လက်ရှိနေရာ',
    distance: 'လက်ရှိအကွာအဝေး',
    temp: 'အပူချိန်',
    moon: 'နေ့ / ည',
    gravity: 'ဆွဲငင်အား',
    hours: ' နာရီ',
    days: ' ရက်',
    seconds: ' စက္ကန့်',
  },
};

export function atlasMetrics(world: (typeof worlds)[number], originBase: string, lang: Lang): [string, string][] {
  const t = copy[lang];
  const { format } = numberFormat(lang);
  const body = BODIES.find((b) => b.id === world.id)!;
  // Jupiter and Saturn flights land on moons. Physical data describes the displayed planet.
  const target = world.base ? baseById(world.base).body : world.id;
  const here = originBase === world.base;
  const km = here ? 0 : roundKm(routeKm(baseById(originBase).body, target, Date.now()));
  const liner = originBase === SPACEPORT && world.base ? destinationById(world.base) : null;
  let flight: [string, string] = [t.sim, here ? t.here : t.preview];
  if (liner) {
    const { n, unit } = journeyTime(liner.hours);
    flight = [t.time, format(n) + t[unit]];
  } else if (world.base && !here) {
    // Only Earth departures have a timetable. Mission duration depends on live scene geometry.
    flight = [t.sim, `${format(travelSeconds(0))}–${format(travelSeconds(Infinity))}${t.seconds}`];
  }
  const temp = temperatures[world.id].map((n) => format(n)).join(' / ');
  return [
    flight,
    [t.distance, `${(km ? '≈ ' : '') + format(km)} km`],
    [world.id === 'moon' ? t.moon : t.temp, `≈ ${temp} °C`],
    [t.gravity, `${format(body.gravity)} m/s²`],
  ];
}
