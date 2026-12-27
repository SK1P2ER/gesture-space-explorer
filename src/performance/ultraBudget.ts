/** Limits from the application's existing renderer. No auxiliary canvas,
 * trial allocation, extension activation or renderer fingerprint required. */
export interface UltraCaps {
  maxWidth: number;
  maxHeight: number;
  maxSamples: number;
  canvasSamples: number;
  astc: boolean;
  etc2: boolean;
}

const positiveInt = (n: number) => Number.isSafeInteger(n) && n > 0;

export function inspectUltraCaps(gl: WebGLRenderingContext | WebGL2RenderingContext): UltraCaps | null {
  try {
    if (!('MAX_SAMPLES' in gl) || typeof gl.texStorage2D !== 'function' || gl.isContextLost()) return null;
    const attrs = gl.getContextAttributes();
    if (!attrs || typeof attrs.antialias !== 'boolean' ||
        gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return null;

    const texture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const buffer = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
    const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    const maxSamples = gl.getParameter(gl.MAX_SAMPLES);
    if (viewport?.length !== 2 ||
        ![texture, buffer, viewport[0], viewport[1], maxSamples].every(positiveInt)) return null;

    // SAMPLES describes the currently bound framebuffer. Never rebind it.
    const samples = gl.getParameter(gl.FRAMEBUFFER_BINDING) === null
      ? gl.getParameter(gl.SAMPLES) : null;
    const canvasSamples = attrs.antialias ? (samples ?? Math.max(4, maxSamples)) : 0;
    if (attrs.antialias && (!positiveInt(canvasSamples) || canvasSamples > maxSamples)) return null;

    const extensions = gl.getSupportedExtensions() ?? [];
    if (gl.isContextLost()) return null;
    return {
      maxWidth: Math.min(texture, buffer, viewport[0]),
      maxHeight: Math.min(texture, buffer, viewport[1]),
      maxSamples, canvasSamples,
      astc: extensions.includes('WEBGL_compressed_texture_astc'),
      etc2: extensions.includes('WEBGL_compressed_texture_etc'),
    };
  } catch {
    return null;
  }
}

export interface UltraBudgetOptions {
  kind: 'photo' | 'live';
  mobile: boolean;
  samples?: number;
  bloom?: boolean;
  /** Overrides can tighten the policy, never raise it. */
  budgetBytes?: number;
  deviceMemoryGiB?: number;
}

/** Estimated additional storage, not a report of available VRAM. Scene assets
 * and current buffers remain resident. Reserve 20% for transient allocations. */
export function estimateUltraBytes(width: number, height: number, options: UltraBudgetOptions): number {
  const samples = options.samples ?? 4;
  if (!positiveInt(width) || !positiveInt(height) || !Number.isSafeInteger(samples) || samples < 0 ||
      (options.kind !== 'photo' && options.kind !== 'live')) return Infinity;

  // RGBA8 + depth/stencil per sample, plus resolve and display surfaces.
  const canvas = 8 * Math.max(1, samples) + 8;
  // Snapshot, readback, encoded output and one byte/pixel of encoder scratch.
  const capture = options.kind === 'photo' ? 13 : 0;
  // Optional two RGBA16F + depth buffers with MSAA + resolve, and mip chain.
  const effects = options.bloom ? 24 * (1 + Math.max(4, samples)) + 16 : 0;
  const bytes = Math.ceil(width * height * (canvas + capture + effects) * 1.2);
  return positiveInt(bytes) ? bytes : Infinity;
}

export function fitsUltraBudget(
  caps: UltraCaps | null, width: number, height: number, options: UltraBudgetOptions,
): boolean {
  if (!caps || ![caps.maxWidth, caps.maxHeight, caps.maxSamples].every(positiveInt) ||
      width > caps.maxWidth || height > caps.maxHeight ||
      !Number.isSafeInteger(caps.canvasSamples) || caps.canvasSamples < 0 ||
      typeof options.mobile !== 'boolean') return false;
  const samples = options.samples ?? caps.canvasSamples;
  if (samples < caps.canvasSamples || samples > caps.maxSamples) return false;

  const ram = options.deviceMemoryGiB;
  if (ram !== undefined && (!Number.isFinite(ram) || ram <= 0)) return false;
  // Coarse RAM hints can only lower the ceiling. Safari may omit the hint.
  const factor = ram === undefined ? 1 : Math.min(1, ram / 8);
  const limit = (options.kind === 'photo' ? 512 : 384) * 1024 ** 2 * (options.mobile ? 1 : 2) * factor;
  const budget = options.budgetBytes ?? limit;
  return Number.isFinite(budget) &&
    estimateUltraBytes(width, height, { ...options, samples }) <= Math.min(limit, budget);
}
