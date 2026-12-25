import { BASES } from '../data/bases';
import type { PickerFrame } from './destinationPickerView';

type BoardingFrame = Pick<PickerFrame,
  'lang' | 'screen' | 'active' | 'currentBase' | 'confirmed' | 'selected' | 'entry' | 'refused' | 'waitingRelease'
>;

const copy = {
  en: { nav: 'Navigation', route: 'Route', lock: 'Locked', ready: 'Ready', hold: 'Check route', release: '✋ Show palm' },
  ja: { nav: '航法', route: '航路', lock: '目的地', ready: '出発準備完了', hold: '航路を確認', release: '✋ 手を開く' },
  my: { nav: 'လမ်းညွှန်', route: 'လမ်းကြောင်း', lock: 'ခရီးဆုံး', ready: 'အသင့်', hold: 'ခရီးစဉ်စစ်ပါ', release: '✋ လက်ဖြန့်ပါ' },
};

export const boardingGestures = {
  en: { mobileHint: '👍 Hold until launch · ✋ Wave to go back', release: '✋ Hold your open palm still', hint: '👍 Hold 0.8 s to launch · ✋ Wave to go back' },
  ja: { mobileHint: '👍 出発までキープ · ✋ 振って戻る', release: '✋ 手を開いて少し静止してください', hint: '👍 0.8秒キープで出発 · ✋ 振って戻る' },
  my: { mobileHint: '👍 ခရီးစသည်အထိ ထောင်ပါ · ✋ ဝှေ့ပြီး ပြန်ရွေးပါ', release: '✋ လက်ဖဝါးကို ခဏငြိမ်ငြိမ်ပြပါ', hint: '👍 ၀.၈ စက္ကန့် ထောင်ပါ · ✋ ဝှေ့ပြီး ပြန်ရွေးပါ' },
};

/** Display only. The mission remains the authority for launching. */
export function boardingChecks(f: BoardingFrame) {
  const text = copy[f.lang];
  const navigation = f.active && BASES.some(b => b.id === f.currentBase);
  // All distinct bases are reachable, including trips without a scheduled flight number.
  const route = navigation && f.currentBase !== f.confirmed && BASES.some(b => b.id === f.confirmed);
  // entry.journey comes from confirmedFor(mission), unlike a saved or previewed destination.
  const locked = route && f.screen === 'confirm' && !f.refused &&
    f.selected === f.confirmed && f.entry.journey === f.confirmed;
  const checks = [
    { label: text.nav, ok: navigation },
    { label: text.route, ok: route },
    { label: text.lock, ok: locked },
  ];
  return {
    ready: locked && !f.waitingRelease,
    checks,
    status: !locked ? text.hold : f.waitingRelease ? text.release : text.ready,
  };
}
