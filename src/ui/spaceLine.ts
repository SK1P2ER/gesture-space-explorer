import type { Lang } from '../data/bodies';
import { missionHand } from './missionHand';

const copy = {
  en: {
    idle: ['Explore the solar system', 'Select a planet or turn on hand control.'],
    hand: ['Move your open palm', 'Rotate the view. Point and hold to select.'],
    phases: ['Launch', 'Transit', 'Landing'],
  },
  ja: {
    idle: ['太陽系を探索', '惑星を選ぶか、ハンド操作をオンにしましょう。'],
    hand: ['手のひらを動かして回転', '指さしたままにすると選択できます。'],
    phases: ['打ち上げ', '航行', '着陸'],
  },
  my: {
    idle: ['နေအဖွဲ့အစည်းကို လေ့လာပါ', 'ဂြိုဟ်ကို ရွေးပါ သို့မဟုတ် လက်ဟန်ထိန်းချုပ်မှု ဖွင့်ပါ။'],
    hand: ['လက်ဖဝါးရွှေ့ပြီး လှည့်ပါ', 'ရွေးရန် လက်ညှိုးထိုးပြီး ငြိမ်ထားပါ။'],
    phases: ['လွှတ်တင်', 'ခရီးစဉ်', 'ဆင်းသက်'],
  },
};

// Reuse the HUD language and tracking state. No second tracker or flight clock.
export function updateSpaceLine(lang: Lang, tracking: boolean) {
  const guide = document.querySelector('.sl-guide');
  if (!guide) return;
  if (!guide.querySelector('svg')) guide.prepend(missionHand());
  const text = copy[lang];
  const [title, hint] = tracking ? text.hand : text.idle;
  guide.querySelector('strong')!.textContent = title;
  guide.querySelector('p')!.textContent = hint;
  document.querySelectorAll('.sl-phases span').forEach((node, i) => {
    node.textContent = text.phases[i];
  });
}
