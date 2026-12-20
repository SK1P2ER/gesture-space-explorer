import type { PickerFrame } from './destinationPickerView';
import type { PickerTarget, Rect } from '../app/destinationPicker';
import './terminalGuide.css';

const copy = {
  en: ['Select a destination', 'Point to choose', 'Hold thumbs up to confirm', 'Release your thumb'],
  ja: ['行き先を選択', '指さしで選択', '親指を立ててキープ', '親指を戻す'],
  my: ['ခရီးဆုံးရွေးပါ', 'လက်ညှိုးနဲ့ ရွေးပါ', 'လက်မထောင်ပြီး အတည်ပြုပါ', 'လက်မပြန်ချပါ'],
};

/** Supplemental guidance occupies only unused space between the planet labels and ticket. */
export class TerminalGuide {
  readonly root = document.createElement('div');
  private key = '';
  constructor() {
    this.root.className = 'terminal-guide';
    this.root.setAttribute('aria-hidden', 'true');
  }
  update(f: PickerFrame, targets: readonly PickerTarget[], card: Rect | null, covered: boolean) {
    const show = !covered && !f.dock && f.screen === 'select' && card && targets.length > 0;
    const bottom = show ? Math.max(...targets.map(t => t.y + t.r)) + 60 : 0;
    const beside = show && targets.every(t => t.x + t.r < card.left);
    const left = beside ? Math.round(card.left / 2) : Math.round(innerWidth / 2);
    const end = beside ? Math.min(bottom + 82, innerHeight - 100) : card?.top ?? 0;
    if (!show || end - bottom < 38 || left < 135) {
      if (!this.root.hidden) this.root.hidden = true;
      return;
    }
    const index = targets.findIndex(t => t.baseId === f.selected);
    const prompt = !f.handControl ? 0 : f.waitingRelease ? 3 : index < 0 || (f.hover && f.hover !== f.selected) ? 1 : 2;
    const top = Math.round((end + bottom) / 2);
    const key = [index, targets.length, top, left, f.lang, prompt].join('/');
    if (this.root.hidden) this.root.hidden = false;
    if (this.key === key) return;
    this.key = key;
    this.root.style.top = top + 'px';
    this.root.style.left = left + 'px';
    const position = document.createElement('span');
    targets.forEach((_, i) => {
      const dot = document.createElement('i');
      if (i === index) dot.className = 'current';
      position.append(dot);
    });
    this.root.replaceChildren(position, copy[f.lang][prompt]);
  }
}
