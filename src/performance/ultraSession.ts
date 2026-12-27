import type { WebGLRenderer } from 'three';
import { fitsUltraBudget, inspectUltraCaps, type UltraCaps } from './ultraBudget';
import { ULTRA_TIERS, UltraResolution, ultraRatio } from './ultraResolution';

const descending = [...ULTRA_TIERS].reverse();

export function allowedSizes(caps: UltraCaps | null, width: number, height: number,
  kind: 'photo' | 'live', mobile: boolean, deviceMemoryGiB?: number) {
  return descending.map(tier => {
    const ratio = ultraRatio(width, height, tier);
    return { tier, width: Math.floor(width * ratio), height: Math.floor(height * ratio) };
  }).filter(size => fitsUltraBudget(caps, size.width, size.height, { kind, mobile, deviceMemoryGiB }));
}

/** Only the currently visible scene learns a tier. A rejected buffer disables
 * this experiment for that context until restoration or a page reload. */
export class UltraSession {
  private cache = new WeakMap<WebGLRenderer, UltraCaps | null>();
  private current?: WebGLRenderer;
  private resolution = new UltraResolution();
  private width = 0;
  private height = 0;
  private enabled = false;
  readonly live: boolean;
  readonly photo: boolean;

  constructor(mode: string | null, private mobile: boolean, private ram?: number) {
    this.live = mobile && mode === 'live';
    this.photo = mode === 'photo' || mode === 'live';
  }

  private caps(renderer: WebGLRenderer) {
    if (!this.cache.has(renderer)) {
      this.cache.set(renderer, inspectUltraCaps(renderer.getContext()));
      renderer.domElement.addEventListener('webglcontextrestored', () => {
        this.cache.delete(renderer);
        if (renderer === this.current) this.stop();
      }, { once: true });
    }
    return this.cache.get(renderer) ?? null;
  }

  photoSizes(renderer: WebGLRenderer, width: number, height: number) {
    if (!this.photo) return [];
    const canvas = renderer.domElement;
    return allowedSizes(this.caps(renderer), width, height, 'photo', this.mobile, this.ram)
      .filter(s => s.width > canvas.width && s.height > canvas.height);
  }

  stop() {
    this.current = undefined;
    this.enabled = false;
  }

  tick(renderer: WebGLRenderer, width: number, height: number, dt: number, targetFps = 60, tracking = false) {
    if (!this.live) return false;
    if (renderer !== this.current || width !== this.width || height !== this.height) {
      this.current = renderer;
      this.width = width;
      this.height = height;
      const best = allowedSizes(this.caps(renderer), width, height, 'live', true, this.ram)[0];
      this.enabled = !!best;
      if (best) {
        this.resolution.setCeiling(best.tier);
        this.resolution.reset(tracking);
      }
      return true;
    }
    return this.enabled && this.resolution.frame(dt, targetFps, tracking);
  }

  ratio(renderer: WebGLRenderer, width: number, height: number) {
    if (!this.enabled || this.current !== renderer || width !== this.width || height !== this.height) return null;
    return this.resolution.ratio(width, height);
  }

  /** On tier transitions only. Avoid applying the old DPR to the new orientation. */
  apply(renderer: WebGLRenderer, width: number, height: number, fallback: number) {
    const ratio = this.ratio(renderer, width, height);
    if (ratio !== null) {
      try {
        renderer.setDrawingBufferSize(width, height, ratio);
        const gl = renderer.getContext();
        if (!gl.isContextLost() && gl.drawingBufferWidth === Math.floor(width * ratio) &&
            gl.drawingBufferHeight === Math.floor(height * ratio) &&
            gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) return ratio;
      } catch { /* Restore the baseline below. */ }
      this.cache.set(renderer, null);
      this.stop();
    }
    renderer.setDrawingBufferSize(width, height, fallback);
    return fallback;
  }
}
