import type { Lang } from '../data/bodies';
import { atlasCue } from './atlasSound';
import { unlockedAudio } from './photo';

export type MissionCue = 3 | 2 | 1 | 'liftoff' | null;

const liftoff = { en: 'Liftoff confirmed.', ja: '打ち上げ成功。', my: 'လွှတ်တင်ပြီးပါပြီ။' };

/** Driven by the displayed flight state. No timers, queued countdown or network voices. */
export class MissionAudio {
  private last: MissionCue = null;
  private stopTone?: () => void;
  private speech?: SpeechSynthesisUtterance;

  // If a launch gets interrupted while hidden, do not replay a stale count on return.
  private readonly onVisibility = () => {
    if (document.hidden) this.stop();
  };

  private stop() {
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.stopTone?.();
    this.stopTone = undefined;
    if (this.speech) {
      this.speech = undefined;
      try { speechSynthesis.cancel(); } catch { /* Optional browser capability. */ }
    }
  }

  update(cue: MissionCue, lang: Lang, enabled: boolean) {
    if (!enabled) cue = null;
    if (this.last === cue) return;
    this.last = cue;
    this.stop();
    if (cue === null || document.hidden || unlockedAudio()?.state !== 'running') return;
    document.addEventListener('visibilitychange', this.onVisibility);
    // The original gesture launch chord doubles as T-3. Never speak over short countdown ticks.
    this.stopTone = atlasCue(cue === 3 ? 'launch' : cue === 2 ? 'two' : cue === 1 ? 'one' : 'liftoff');
    if (cue !== 'liftoff') return;
    try {
      const synth = window.speechSynthesis;
      if (!synth || synth.speaking || synth.pending || synth.paused) return;
      const voice = synth.getVoices().find(v => v.localService && v.lang.toLowerCase().split(/[-_]/)[0] === lang);
      if (!voice) return;
      const line = new SpeechSynthesisUtterance(liftoff[lang]);
      line.lang = voice.lang;
      line.voice = voice;
      line.volume = 0.65;
      line.onend = line.onerror = () => { if (this.speech === line) this.speech = undefined; };
      this.speech = line;
      synth.speak(line);
    } catch { this.speech = undefined; } // Radio tones still work without speech.
  }
}
