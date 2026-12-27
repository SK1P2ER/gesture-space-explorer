/** The atlas is opaque. Its DOM, hand input and simulation still advance every frame. */
export function drawBehindAtlas(mobile: boolean, atBase: boolean, atlasVisible: boolean, capturing: boolean) {
  return !mobile || !atBase || !atlasVisible || capturing;
}

/** Accumulate only visual time while covered. Flush immediately for a capture or transition. */
export class AtlasViewClock {
  private pending = 0;
  advance(covered: boolean, dt: number) {
    this.pending += dt;
    if (covered && this.pending < 0.1) return null;
    const elapsed = this.pending;
    this.pending = 0;
    return elapsed;
  }
}
