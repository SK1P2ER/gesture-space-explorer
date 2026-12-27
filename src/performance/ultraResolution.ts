/** 16:9 vertical resolution names. Landscape and portrait share a pixel budget. */
export const ULTRA_TIERS = [720, 900, 1080, 1440, 1800, 2160] as const;
export type UltraTier = typeof ULTRA_TIERS[number];

function tierIndex(limit: number) {
  for (let i = ULTRA_TIERS.length - 1; i > 0; i--) {
    if (Number.isFinite(limit) && limit >= ULTRA_TIERS[i]) return i;
  }
  return 0;
}

/** A single CSS-to-device scalar. Keep the viewport's composition and limit
 * both texture dimensions and total work, including for 4:3 and ultrawide.
 * Zero means the viewport has no usable area. The caller must skip it. */
export function ultraRatio(width: number, height: number, tier = 2160): number {
  if (!(width > 0 && height > 0 && Number.isFinite(width * height))) return 0;
  const short = ULTRA_TIERS[tierIndex(tier)];
  const long = short * 16 / 9;
  return Math.min(long / Math.max(width, height), Math.sqrt((short * long) / (width * height)));
}

/** Opt-in live resolution. The GPU budget is a hard upper bound, never a
 * reason to jump directly to UHD. Feed raw animation intervals while rendering.
 * This class changes only the pixel ratio, never timing, assets or camera FOV. */
export class UltraResolution {
  private ceiling = ULTRA_TIERS.length - 1;
  private step = tierIndex(1080);
  private elapsed = 0;
  private samples = 0;
  private slow = 0;
  private fast = 0;
  private settle = 0;
  private blockUpgrade = 0;

  get tier(): UltraTier { return ULTRA_TIERS[this.step]; }
  ratio(width: number, height: number) { return ultraRatio(width, height, this.tier); }

  /** If even 720 cannot fit, the host must leave Ultra mode. */
  setCeiling(tier: number): boolean {
    const limit = tierIndex(tier);
    if (limit === this.ceiling) return false;
    this.ceiling = limit;
    this.resetTiming();
    if (this.step <= limit) return false;
    this.step = limit;
    this.settle = 1500;
    return true;
  }

  /** Discard stale measurements on orientation, visibility or stage changes. */
  resetTiming() {
    this.elapsed = this.samples = this.fast = this.slow = 0;
  }

  reset() {
    this.step = Math.min(tierIndex(1080), this.ceiling);
    this.settle = this.blockUpgrade = 0;
    this.resetTiming();
  }

  /** True only on an actual buffer-size step. Never catch up skipped windows. */
  frame(dtMs: number, targetFps = 60): boolean {
    if (!(dtMs > 0) || dtMs >= 1000) {
      this.resetTiming();
      return false;
    }
    this.blockUpgrade = Math.max(0, this.blockUpgrade - dtMs);
    if (this.settle > 0) {
      this.settle -= dtMs;
      return false;
    }

    this.elapsed += dtMs;
    this.samples++;
    if (this.elapsed < 1000) return false;
    // Presentation pacing limits the useful rate, never the wall clock.
    const fps = Math.min(targetFps, 1000 * this.samples / this.elapsed);
    this.elapsed = this.samples = 0;

    // A steady 30 Hz device can retain 1080p. Above 1080p favor responsiveness.
    this.slow = fps < (this.tier > 1080 ? 42 : 27) ? this.slow + 1 : 0;
    this.fast = !this.blockUpgrade && fps >= 56 ? this.fast + 1 : 0;
    if (this.step > 0 && this.slow >= 2) {
      this.step--;
      this.blockUpgrade = 15_000;
    } else if (this.step < this.ceiling && this.fast >= 5) {
      this.step++;
    } else return false;

    this.resetTiming();
    this.settle = 1500;
    return true;
  }
}
