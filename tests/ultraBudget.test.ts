import { describe, expect, it, vi } from 'vitest';
import { estimateUltraBytes, fitsUltraBudget, inspectUltraCaps } from '../src/performance/ultraBudget';

function fakeGL() {
  const values: unknown[] = [8192, 4096, new Int32Array([8192, 4000]), 8, null, 4];
  const gl = {
    MAX_TEXTURE_SIZE: 0, MAX_RENDERBUFFER_SIZE: 1, MAX_VIEWPORT_DIMS: 2,
    MAX_SAMPLES: 3, FRAMEBUFFER_BINDING: 4, SAMPLES: 5,
    FRAMEBUFFER: 6, FRAMEBUFFER_COMPLETE: 7,
    isContextLost: vi.fn(() => false),
    getParameter: (key: number) => values[key],
    getSupportedExtensions: () => ['WEBGL_compressed_texture_astc'],
    getContextAttributes: () => ({ antialias: true }),
    checkFramebufferStatus: () => 7,
    texStorage2D: vi.fn(),
  };
  return { gl, values, inspect: () => inspectUltraCaps(gl as unknown as WebGL2RenderingContext) };
}

describe('existing WebGL2 context inspection', () => {
  it('intersects texture, renderbuffer and both viewport limits without allocating', () => {
    const { gl, values, inspect } = fakeGL();
    expect(inspect()).toEqual({
      maxWidth: 4096, maxHeight: 4000, maxSamples: 8, canvasSamples: 4, astc: true, etc2: false,
    });
    values[0] = 2048;
    expect(inspect()).toMatchObject({ maxWidth: 2048, maxHeight: 2048 });
    expect(gl.texStorage2D).not.toHaveBeenCalled();
  });

  it('never uses a bound offscreen target to infer canvas samples', () => {
    const { gl, values, inspect } = fakeGL();
    values[4] = {};
    values[5] = 1;
    expect(inspect()?.canvasSamples).toBe(8);
    gl.getContextAttributes = () => ({ antialias: false });
    expect(inspect()?.canvasSamples).toBe(0);
  });

  it('rejects WebGL1, incomplete framebuffers and context loss during inspection', () => {
    expect(inspectUltraCaps({} as WebGLRenderingContext)).toBeNull();
    const { gl, inspect } = fakeGL();
    gl.isContextLost.mockReturnValueOnce(false).mockReturnValueOnce(true);
    expect(inspect()).toBeNull();
    gl.checkFramebufferStatus = () => 0;
    expect(inspect()).toBeNull();
    gl.checkFramebufferStatus = () => { throw new Error('lost'); };
    expect(inspect()).toBeNull();
  });

  it('rejects impossible or malformed driver limits', () => {
    for (const [key, value] of [[0, NaN], [1, -1], [2, [1024]], [3, 0], [5, 16]] as const) {
      const { values, inspect } = fakeGL();
      values[key] = value;
      expect(inspect()).toBeNull();
    }
  });
});

describe('Ultra memory policy', () => {
  const caps = fakeGL().inspect()!;
  const photo = { kind: 'photo', mobile: true } as const;
  const live = { kind: 'live', mobile: true } as const;

  it('allows UHD in both orientations on a capable canvas and accounts for snapshot overhead', () => {
    expect(fitsUltraBudget(caps, 3840, 2160, live)).toBe(true);
    expect(fitsUltraBudget(caps, 2160, 3840, photo)).toBe(true);
    expect(estimateUltraBytes(3840, 2160, photo)).toBeGreaterThan(estimateUltraBytes(3840, 2160, live));
    expect(fitsUltraBudget(caps, 3840, 2160, { ...photo, bloom: true })).toBe(false);
  });

  it('respects per-axis limits, canvas samples, and explicit byte limits', () => {
    expect(fitsUltraBudget(null, 640, 480, live)).toBe(false);
    expect(fitsUltraBudget(caps, 4001, 720, live)).toBe(true);
    expect(fitsUltraBudget(caps, 720, 4001, live)).toBe(false);
    for (const samples of [0, 2, 4.5, 9, NaN]) {
      expect(fitsUltraBudget(caps, 640, 480, { ...photo, samples })).toBe(false);
    }
    const budgetBytes = estimateUltraBytes(1280, 720, photo);
    expect(fitsUltraBudget(caps, 1280, 720, { ...photo, budgetBytes })).toBe(true);
    expect(fitsUltraBudget(caps, 1280, 720, { ...photo, budgetBytes: budgetBytes - 1 })).toBe(false);
  });

  it('reduces ceilings on limited RAM even with a generous caller override', () => {
    const options = { ...live, deviceMemoryGiB: 4, budgetBytes: 2 ** 30 };
    expect(fitsUltraBudget(caps, 3840, 2160, options)).toBe(false);
    expect(fitsUltraBudget(caps, 1920, 1080, options)).toBe(true);
  });

  it('fails closed on invalid input and overflow', () => {
    for (const n of [0, -1, Infinity, NaN, 0.5, Number.MAX_SAFE_INTEGER]) {
      expect(estimateUltraBytes(n, 720, live)).toBe(Infinity);
      expect(fitsUltraBudget(caps, 1280, n, live)).toBe(false);
    }
    expect(fitsUltraBudget(caps, 1280, 720, { ...photo, deviceMemoryGiB: NaN })).toBe(false);
  });
});
