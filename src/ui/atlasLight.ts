import './atlasLight.css';

const hints = {
  en: 'Light your hand',
  ja: '手元を明るく',
  my: 'လက်ကို အလင်းပေးပါ',
};

// A tiny local sample is enough to distinguish a dark scene from a brief
// dropout. Never export a camera frame or leave one on the scratch canvas.
function brightness(ctx: CanvasRenderingContext2D, video: HTMLVideoElement) {
  const { width, height } = ctx.canvas;
  try {
    ctx.drawImage(video, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);
    let total = 0;
    for (let i = 0; i < data.length; i += 4) {
      total += 0.21 * data[i] + 0.72 * data[i + 1] + 0.07 * data[i + 2];
    }
    return total / (width * height);
  } finally {
    ctx.clearRect(0, 0, width, height);
  }
}

export class AtlasLight {
  private ctx: CanvasRenderingContext2D | null = null;
  private nextSample = 0;
  private darkSamples = 0;
  private hint = document.createElement('span');

  constructor(private video: HTMLVideoElement, private status: HTMLElement) {
    this.hint.className = 'sl-light-hint';
    this.hint.setAttribute('role', 'status');
  }

  reset() {
    this.darkSamples = 0;
    this.nextSample = 0;
    if (this.hint.isConnected) this.hint.remove();
  }

  update(t: number, hasHand: boolean) {
    if (!document.body.classList.contains('atlas-open') || this.video.readyState < 2) {
      this.reset();
      return;
    }
    if (hasHand) {
      this.reset();
      this.nextSample = t + 500;
      return;
    }
    if (t < this.nextSample) return;
    this.nextSample = t + 500;
    try {
      if (!this.ctx) {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 12;
        this.ctx = canvas.getContext('2d', { willReadFrequently: true });
      }
      if (!this.ctx || brightness(this.ctx, this.video) >= 55) {
        this.darkSamples = 0;
        this.hint.remove();
        return;
      }
    } catch {
      // A denied readback must never interrupt the gesture pipeline.
      this.darkSamples = 0;
      this.hint.remove();
      return;
    }
    if (++this.darkSamples < 3) return;
    const lang = document.documentElement.lang;
    const message = hints[lang === 'ja' || lang === 'my' ? lang : 'en'];
    if (!this.hint.isConnected) this.status.after(this.hint);
    if (this.hint.textContent !== message) this.hint.textContent = message;
  }
}
