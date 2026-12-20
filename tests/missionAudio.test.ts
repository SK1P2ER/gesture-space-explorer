import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MissionAudio } from '../src/ui/missionAudio';

const { tone, stop, audio } = vi.hoisted(() => ({
  tone: vi.fn(), stop: vi.fn(), audio: vi.fn(),
}));
vi.mock('../src/ui/atlasSound', () => ({ atlasCue: tone }));
vi.mock('../src/ui/photo', () => ({ unlockedAudio: audio }));
const synth = { speak: vi.fn(), cancel: vi.fn(), getVoices: vi.fn(), speaking: false };
let radio: MissionAudio;
beforeEach(() => {
  vi.resetAllMocks();
  tone.mockReturnValue(stop);
  audio.mockReturnValue({ state: 'running' });
  synth.speaking = false;
  synth.getVoices.mockReturnValue([]);
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal('window', { speechSynthesis: synth });
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  radio = new MissionAudio();
});
afterEach(() => vi.unstubAllGlobals());

test('mute, locked audio and hidden tabs suppress all mission cues', () => {
  radio.update(3, 'ja', false);
  audio.mockReturnValueOnce({ state: 'suspended' });
  radio.update(2, 'ja', true);
  Object.assign(document, { hidden: true });
  radio.update('liftoff', 'ja', true);
  expect(tone).not.toHaveBeenCalled();
  expect(synth.getVoices).not.toHaveBeenCalled();
});

test('gesture and repeated frames play a single chord, ticks and radio chirp, reset on abort', () => {
  for (const cue of [3,3,2,2,1,'liftoff','liftoff',null,3] as const) radio.update(cue, 'en', true);
  expect(tone.mock.calls.flat()).toEqual(['launch','two','one','liftoff','launch']);
  expect(stop).toHaveBeenCalledTimes(4);
});

test('use only a matching local voice and stop immediately on hide without replay', () => {
  const voice = { lang: 'ja-JP', localService: true };
  synth.getVoices.mockReturnValue([{ lang: 'ja', localService: false }, voice]);
  radio.update('liftoff', 'ja', true);
  expect(synth.speak).toHaveBeenCalledWith(expect.objectContaining({ text: '打ち上げ成功。', voice }));
  Object.assign(document, { hidden: true });
  document.dispatchEvent(new Event('visibilitychange'));
  Object.assign(document, { hidden: false });
  radio.update('liftoff', 'ja', true);
  radio.update(null, 'ja', true);
  expect(stop).toHaveBeenCalledTimes(1);
  expect(synth.speak).toHaveBeenCalledTimes(1);
  expect(synth.cancel).toHaveBeenCalledTimes(1);
});

test('cloud-only, unmatched or busy speech leaves radio feedback and other speech intact', () => {
  synth.getVoices.mockReturnValue([{ lang: 'my', localService: false }, { lang: 'en', localService: true }]);
  radio.update('liftoff', 'my', true);
  radio.update(null, 'my', true);
  synth.speaking = true;
  radio.update('liftoff', 'en', true);
  radio.update(null, 'en', true);
  expect(tone).toHaveBeenCalledTimes(2);
  expect(synth.speak).not.toHaveBeenCalled();
  expect(synth.cancel).not.toHaveBeenCalled();
});
