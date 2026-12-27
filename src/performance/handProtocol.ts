import { scoreHandTrial } from './handTrial';

const stages = ['none', 'left', 'right', 'both', 'none', 'both'] as const;
const cues = { none: 'Hands down', left: 'Left palm', right: 'Right palm', both: 'Both palms' };
const span = 6000;

/** Local QA only. A timed protocol gives an expected label independent of detector output. */
export function mountHandTrials() {
  const button = document.createElement('button');
  button.id = 'hand-trial';
  button.textContent = 'Start 36s hand check';
  button.style.cssText = 'position:fixed;top:26%;left:50%;transform:translateX(-50%);z-index:1000;background:#042332;color:#aaffff;border:1px solid #65ffee;border-radius:10px;min-height:44px;padding:8px;font-size:16px;white-space:nowrap';
  document.body.append(button);
  let start = 0;
  let timer = 0;
  let last = -Infinity;
  const frames: { t: number; labels: string[] }[] = [];
  const actions: { t: number; gesture: string }[] = [];
  function stop(completed: boolean) {
    window.clearInterval(timer);
    timer = 0;
    if (completed) {
      const result = stages.map((expected, index) => {
        const cue = start + index * span;
        return scoreHandTrial({ expected, startMs: cue + 1600, endMs: cue + span - 300 }, frames, actions);
      });
      button.dataset.results = JSON.stringify(result);
    }
    button.textContent = completed ? 'Check complete ×' : 'Retry hand check';
    frames.length = actions.length = 0;
  }
  window.addEventListener('hand-audit', event => {
    const d = (event as CustomEvent).detail;
    if (!d) {
      last = -Infinity;
      if (timer) stop(false);
      return;
    }
    last = performance.now();
    if (timer && d.reason === 'ok' && d.t >= start && frames.length < 5000) {
      frames.push({ t: d.t, labels: d.labels.map((side: string) => side === 'Left' ? 'Right' : 'Left') });
    }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && timer) stop(false); });
  button.onclick = () => {
    if (button.dataset.results) { button.remove(); return; }
    if (timer) { stop(false); return; }
    if (performance.now() - last > 1000) { button.textContent = 'Enable camera first'; return; }
    start = performance.now();
    const update = () => {
      const dt = performance.now() - start;
      const stage = stages[Math.floor(dt / span)];
      if (!stage) return stop(true);
      button.textContent = cues[stage] + ' · ' + Math.ceil((span - dt % span) / 1000) + 's';
    };
    timer = window.setInterval(update, 100);
    update();
  };
  return (t: number, gesture: string) => {
    if (timer && actions.length < 5000 && !['rotate', 'steer', 'zoom', 'timeDial'].includes(gesture)) actions.push({ t, gesture });
  };
}
