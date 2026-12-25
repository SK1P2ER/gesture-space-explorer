import type { Lang } from '../../data/bodies';
import { type FlightStatus, JST_OFFSET_MS } from './departureStatus';
import { dateLabel } from '../timeFormat';

/** Every word the terminal HUD adds. World, base and Passport / Settings names come from the app's own tables. */
export const COPY = {
  region: { en: 'Spaceport terminal', ja: '宇宙港ターミナル', my: 'အာကာသဆိပ်ကမ်း Terminal' },
  nav: { en: 'Terminal menu', ja: 'ターミナルメニュー', my: 'Terminal မီနူး' },
  nextDeparture: { en: 'Next departure', ja: '次の出発便', my: 'နောက်ထွက်မည့် ခရီးစဉ်' },
  startJourney: { en: 'Start journey', ja: '旅を始める', my: 'ခရီး စတင်ရန်' },
  explore: { en: 'Explore', ja: '見て回る', my: 'လေ့လာရန်' },
  departures: { en: 'Departures', ja: '出発便', my: 'ခရီးစဉ်များ' },
  details: { en: 'Details', ja: '詳細', my: 'အသေးစိတ်' },
  boardTitle: { en: 'Departures from Tanegashima', ja: '種子島からの出発便', my: 'Tanegashima မှ ထွက်ခွာမည့် ခရီးစဉ်များ' },
  viewsTitle: { en: 'Viewpoints', ja: 'ビューポイント', my: 'ကြည့်ရှုမည့် နေရာများ' },
  simulated: {
    en: 'Simulated flights, not a real timetable.',
    ja: '便の情報はシミュレーションで、実際の運航予定ではありません。',
    // Word joiners (U+2060): a narrow line may break between the words, not inside them.
    my: 'သရုပ်ပြ ခရီးစဉ်\u2060များသာ\u2060ဖြစ်ပြီး တကယ့် ပျံသန်း\u2060ချိန်\u2060ဇယား မဟုတ်\u2060ပါ။',
  },
  'view.coast': { en: 'Coast', ja: '海岸', my: 'ကမ်းခြေ' },
  'view.terminal': { en: 'Terminal', ja: 'ターミナル', my: 'Terminal' },
  'view.deck': { en: 'Observation deck', ja: '展望デッキ', my: 'ရှုခင်းကြည့်စင်' },
  'view.vehicle': { en: 'Vehicle', ja: '機体', my: 'ယာဉ်' },
  'view.bridge': { en: 'Boarding bridge', ja: '搭乗ブリッジ', my: 'ယာဉ်ပေါ်တက် တံတား' },
  'status.ready': { en: 'Ready', ja: '準備完了', my: 'အသင့်ဖြစ်ပြီ' },
  'status.reviewed': { en: 'Reviewed', ja: '確認済み', my: 'စစ်ဆေးပြီး' },
  'status.boarding': { en: 'Boarding', ja: '搭乗案内中', my: 'စီးရန် ပြင်ဆင်နေသည်' },
  'status.closed': { en: 'Unavailable', ja: '現在利用不可', my: 'ယခု မရနိုင်ပါ' },
} as const satisfies Record<string, Record<Lang, string>>;

export type CopyKey = keyof typeof COPY;
export const copy = (key: CopyKey, lang: Lang): string => COPY[key][lang];
export const statusText = (status: FlightStatus, lang: Lang): string => COPY[`status.${status}`][lang];

const MY_DIGITS = '၀၁၂၃၄၅၆၇၈၉';

/** The app clock at the port: Japan Standard Time is UTC+9 all year, whatever the viewer's own time zone is. */
export function jstLabel(timeMs: number, lang: Lang): { time: string; date: string } {
  const minutes = Math.floor((timeMs + JST_OFFSET_MS) / 60_000);
  const ofDay = ((minutes % 1440) + 1440) % 1440;
  const two = (n: number) => String(n).padStart(2, '0');
  const clock = `${two(Math.floor(ofDay / 60))}:${two(ofDay % 60)}`;
  return {
    time: `${lang === 'my' ? clock.replace(/\d/g, (d) => MY_DIGITS[Number(d)]) : clock} JST`,
    // Shifted, then read as UTC. An infinite rate asks for the date alone.
    date: dateLabel(timeMs + JST_OFFSET_MS, Number.POSITIVE_INFINITY, lang, 'UTC'),
  };
}
