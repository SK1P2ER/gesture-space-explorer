import type { Lang } from '../data/bodies';
import type { CameraRig } from '../scene/cameraRig';
import './focus.css';

const labels = {
  en: { activity: 'Solar activity · Simulated', close: 'Sun close-up', back: 'Back to overview', track: 'Track flare' },
  ja: { activity: '太陽活動 · シミュレーション', close: '太陽を拡大', back: '全体表示に戻る', track: 'フレアを追跡' },
  my: { activity: 'နေ၏လှုပ်ရှားမှု · သရုပ်ပြ', close: 'နေကို အနီးကပ်ကြည့်ရန်', back: 'မြင်ကွင်းအပြည့်သို့ ပြန်ရန်', track: 'မီးလျှံနောက် လိုက်ရန်' },
};

/** An explicit view inside the Sun card. Focus index 0 still opens the system overview. */
export function createSunPanel(
  rig: Pick<CameraRig, 'focus'>,
  radius: number,
  overview: () => void,
  onTrack?: (active: boolean) => void,
) {
  const info = document.getElementById('info')!;
  const panel = document.createElement('section');
  panel.className = 'solar-activity';
  const title = document.createElement('strong');
  const stats = document.createElement('span');
  stats.textContent = 'G2 V  ·  5,772 K';
  const activity = document.createElement('meter');
  const actions = document.createElement('div');
  const focus = document.createElement('button');
  const track = document.createElement('button');
  for (const button of [focus, track]) {
    button.className = 'chip';
    button.type = 'button';
  }
  actions.append(focus);
  if (onTrack) actions.append(track);
  panel.append(title, stats, activity, actions);

  let close = false;
  let tracking = false;
  let language: Lang = 'en';
  function sync() {
    document.querySelector('header.hud')?.classList.toggle('solar-close', close);
    const words = labels[language];
    title.textContent = words.activity;
    activity.setAttribute('aria-label', words.activity);
    focus.textContent = close ? words.back : words.close;
    track.textContent = words.track;
    track.setAttribute('aria-pressed', String(tracking));
  }
  function reset(returnToOverview: boolean) {
    if (tracking) onTrack?.(false);
    tracking = close = false;
    if (returnToOverview) overview();
    sync();
  }
  function zoomIn() {
    if (!close) rig.focus(radius, radius * 0.72, false);
    close = true;
    sync();
  }
  focus.onclick = () => close ? reset(true) : zoomIn();
  track.onclick = () => {
    tracking = !tracking;
    onTrack?.(tracking);
    zoomIn();
  };
  sync();

  return {
    render(lang: Lang, selected: boolean, inSolarView: boolean, intensity?: number) {
      if (!selected || !inSolarView) {
        if (close) reset(inSolarView);
        if (panel.parentNode) panel.remove();
        return;
      }
      // HUD replaces its details on language, texture status and quality changes.
      if (!panel.isConnected) info.querySelector('.details')?.prepend(panel);
      if (language !== lang) {
        language = lang;
        sync();
      }
      const value = typeof intensity === 'number' && Number.isFinite(intensity)
        ? Math.round(Math.max(0, Math.min(1, intensity)) * 100) / 100 : null;
      if (activity.hidden !== (value === null)) activity.hidden = value === null;
      if (value !== null && value !== activity.value) activity.value = value;
    },
    dispose() {
      if (close) reset(false);
      panel.remove();
    },
  };
}
