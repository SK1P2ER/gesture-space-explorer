import type { PickerFrame } from './destinationPickerView';
import type { PickerTarget, Rect } from '../app/destinationPicker';
import './terminalGuide.css';

const copy = {
  en: ['Select a destination', 'Point and hold to scan', 'Hold a fist to lock', 'Thumbs up to launch', 'Wave to cancel', 'Relax your hand'],
  ja: ['行き先を選択', '指さしたままスキャン', '握ってロック', '親指を立てて出発', '手を振って戻る', '手をゆるめる'],
  my: ['ခရီးဆုံးရွေးပါ', 'လက်ညှိုးထိုးထားပါ', 'လက်သီးဆုပ်ပြီး ရွေးပါ', 'လက်မထောင်ပြီး ခရီးစပါ', 'လက်ဝှေ့ပြီး ပြန်သွားပါ', 'လက်ဖြန့်ပါ'],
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
    const confirm = f.screen === 'confirm';
    const show = !covered && !f.dock && (f.screen === 'select' || (confirm && f.handControl)) && card && targets.length > 0;
    const bottom = show ? Math.max(...targets.map(t => t.y + t.r)) + 60 : 0;
    const beside = show && targets.every(t => t.x + t.r < card.left);
    const left = beside ? Math.round(card.left / 2) : Math.round(innerWidth / 2);
    const end = beside ? Math.min(bottom + 82, innerHeight - 100) : card?.top ?? 0;
    if (!show || end - bottom < 42 || left < 135) {
      if (!this.root.hidden) this.root.hidden = true;
      return;
    }
    const index = targets.findIndex(t => t.baseId === f.selected);
    const step = !f.handControl ? 0 : confirm ? 3 : f.scanned ? 2 : 1;
    const prompt = f.handControl && f.waitingRelease ? 5 : step;
    const top = Math.round((end + bottom) / 2);
    const key = [index, targets.length, top, left, f.lang, prompt, step].join('/');
    if (this.root.hidden) this.root.hidden = false;
    if (step) this.root.style.setProperty('--scan', Math.round(100 * (step === 1 ? f.focusProgress : f.confirmProgress)) + '%');
    if (this.key === key) return;
    this.key = key;
    this.root.style.top = top + 'px';
    this.root.style.left = left + 'px';
    this.root.dataset.step = String(step);
    const position = document.createElement('span');
    const words = copy[f.lang];
    if (step) {
      position.textContent = '0' + step + ' / 03';
      const icon = document.createElement('b');
      icon.textContent = ['', '☝️', '✊', '👍', '', '✋'][prompt];
      this.root.replaceChildren(position, icon, words[prompt]);
      if (confirm && left >= 248) this.root.append(' · ✋ ' + words[4]);
    } else {
      targets.forEach((_, i) => {
        const dot = document.createElement('i');
        if (i === index) dot.className = 'current';
        position.append(dot);
      });
      this.root.replaceChildren(position, words[0]);
    }
  }
}
