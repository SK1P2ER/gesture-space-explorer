interface BoardingSample {
  pose: string;
  hand: boolean;
  raw: boolean;
  strict: boolean;
  waiting: boolean;
  progress: number;
}

const enabled = typeof location !== 'undefined' && new URLSearchParams(location.search).get('boardingDebug') === '1';
let readout: HTMLSpanElement | undefined;

/** Live only. R = raw thumb, S = strict boarding thumb. No frames or landmarks. */
export function updateBoardingDebug(sample: BoardingSample | null): void {
  if (!enabled) return;
  if (!sample) {
    readout?.remove();
    readout = undefined;
    return;
  }
  if (!readout) {
    const mirror = document.querySelector('#preview .mirror');
    if (!mirror) return;
    readout = document.createElement('span');
    readout.id = 'boarding-debug';
    readout.setAttribute('aria-hidden', 'true');
    // Reuse the preview footprint, including its tuck/hide behavior. Undo the mirror for text.
    readout.style.cssText = `
      position:absolute; inset:auto 0 0; transform:scaleX(-1); pointer-events:none;
      user-select:none; white-space:pre; text-align:center; font:10px/11px monospace;
      color:#b5fcff; background:#001421ec;
    `;
    mirror.append(readout);
  }
  const state = sample.waiting ? 'WAIT' : `${Math.floor(sample.progress * 100)}%`;
  const flags = sample.hand ? `R${+sample.raw} S${+sample.strict}` : 'R- S-';
  const text = `${sample.hand ? sample.pose : 'no hand'}\n${flags} ${state}`;
  if (readout.textContent !== text) readout.textContent = text;
}
