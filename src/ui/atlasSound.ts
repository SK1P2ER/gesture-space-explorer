import { unlockedAudio } from './photo';

const notes = {
  scan: [660],
  lock: [554, 830],
  launch: [440, 660, 880],
  back: [660, 440],
};

// Reuse the app's user-unlocked context. Sound is optional on gesture-only kiosks.
export function atlasCue(cue: keyof typeof notes) {
  const audio = unlockedAudio();
  if (!audio || audio.state !== 'running') return;
  try {
    // Leave a render quantum of headroom and sustain the attack long enough
    // to hear on small speakers before fading out.
    const start = audio.currentTime + .015;
    notes[cue].forEach((frequency, i) => {
      const at = start + i * .12;
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(.12, at + .012);
      gain.gain.setValueAtTime(.12, at + .065);
      gain.gain.exponentialRampToValueAtTime(.0001, at + .21);
      tone.connect(gain).connect(audio.destination);
      tone.onended = () => { tone.disconnect(); gain.disconnect(); };
      tone.start(at);
      tone.stop(at + .22);
    });
  } catch {
    // A blocked or interrupted audio graph must not interrupt selection.
  }
}
