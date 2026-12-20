import { BASES } from '../data/bases';
import type { PickerFrame } from './destinationPickerView';

type BoardingFrame = Pick<PickerFrame,
  'lang' | 'screen' | 'active' | 'currentBase' | 'confirmed' | 'selected' | 'entry' | 'refused' | 'waitingRelease'
>;

const copy = {
  en: { nav: 'Navigation', route: 'Route', lock: 'Locked', ready: 'Ready', hold: 'Check route', release: 'Release thumb' },
  ja: { nav: '航法', route: '航路', lock: '目的地', ready: '出発準備完了', hold: '航路を確認', release: '親指を戻す' },
  my: { nav: 'လမ်းညွှန်', route: 'လမ်းကြောင်း', lock: 'ခရီးဆုံး', ready: 'အသင့်', hold: 'ခရီးစဉ်စစ်ပါ', release: 'လက်မပြန်ချပါ' },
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
