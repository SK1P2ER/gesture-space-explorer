import { flights, flightHref } from './app/flightLink';
import './dashboard.css';

const query = new URLSearchParams(location.search).get('lang');
const lang = query === 'ja' || query === 'my' ? query : 'en';
const words = {
  en: {
    title: 'Departures', hint: 'Open a route to review your boarding pass, or copy its link to another device.',
    board: 'Board', copy: 'Copy link', copied: 'Copied', manual: 'Select and copy the flight link', credits: 'Credits',
    stations: { cape: ['Tanegashima', 'Earth'], jezero: ['Jezero', 'Mars'], tranquility: ['Tranquility', 'Moon'] },
  },
  ja: {
    title: '出発便', hint: '便を選んで搭乗券を確認できます。別の端末で開くにはリンクをコピーしてください。',
    board: '搭乗へ', copy: 'リンクをコピー', copied: 'コピー済み', manual: 'リンクを選択してコピー', credits: 'クレジット',
    stations: { cape: ['種子島', '地球'], jezero: ['ジェゼロ', '火星'], tranquility: ['静かの海', '月'] },
  },
  my: {
    title: 'ထွက်ခွာမည့် ခရီးစဉ်များ', hint: 'ခရီးသည်လက်မှတ်ကို ကြည့်ရန် ခရီးစဉ်ရွေးပါ။ အခြားစက်တွင် ဖွင့်ရန် လင့်ခ်ကို ကူးယူပါ။',
    board: 'စီးရန်', copy: 'လင့်ခ်ကူးရန်', copied: 'ကူးပြီးပါပြီ', manual: 'လင့်ခ်ကို ရွေးပြီး ကူးယူပါ', credits: 'ရင်းမြစ်များ',
    stations: { cape: ['Tanegashima', 'ကမ္ဘာ'], jezero: ['Jezero', 'အင်္ဂါ'], tranquility: ['Tranquility', 'လ'] },
  },
}[lang];

document.documentElement.lang = lang;
document.title = 'SPACE LINE · ' + words.title;
document.querySelector('h1')!.textContent = words.title;
document.querySelector('header p')!.textContent = words.hint;
document.querySelector('footer a')!.textContent = words.credits;
document.querySelector(`.languages [lang="${lang}"]`)!.setAttribute('aria-current', 'page');

const template = document.querySelector('template')!;
const board = document.querySelector('ul')!;
for (const { number, from, to } of flights) {
  const row = template.content.cloneNode(true) as DocumentFragment;
  row.querySelector('.number')!.textContent = number;
  row.querySelectorAll('.station').forEach((node, i) => {
    const id = i === 0 ? from : to;
    const [name, world] = words.stations[id as keyof typeof words.stations];
    node.querySelector('strong')!.textContent = name;
    node.querySelector('small')!.textContent = world;
    node.classList.add(id);
  });
  const link = row.querySelector('a')!;
  link.href = flightHref(number, lang);
  link.textContent = words.board + ' ↗';
  link.setAttribute('aria-label', words.board + ' ' + number);
  const manual = row.querySelector('input')!;
  manual.setAttribute('aria-label', words.manual);
  const copy = row.querySelector('button')!;
  copy.textContent = words.copy;
  copy.setAttribute('aria-live', 'polite');
  copy.setAttribute('aria-description', number);
  let timer: number | undefined;
  copy.addEventListener('click', async () => {
    window.clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(link.href);
      manual.hidden = true;
      copy.textContent = words.copied;
      timer = window.setTimeout(() => { copy.textContent = words.copy; }, 2200);
    } catch {
      copy.textContent = words.copy;
      manual.value = link.href;
      manual.hidden = false;
      manual.focus();
      manual.select();
    }
  });
  board.append(row);
}
