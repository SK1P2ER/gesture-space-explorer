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
    const start = audio.currentTime;
    notes[cue].forEach((frequency, i) => {
      const at = start + i * .075;
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(.034, at + .009);
      gain.gain.exponentialRampToValueAtTime(.0001, at + .135);
      tone.connect(gain).connect(audio.destination);
      tone.onended = () => { tone.disconnect(); gain.disconnect(); };
      tone.start(at);
      tone.stop(at + .14);
    });
  } catch {
    // A blocked or interrupted audio graph must not interrupt selection.
  }
}
