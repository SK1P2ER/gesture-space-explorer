import { Vector2, Vector4, type WebGLRenderer } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { captureUltraPhoto } from '../src/performance/ultraCapture';
import { snapshot } from '../src/ui/photo';

vi.mock('../src/ui/photo', () => ({ snapshot: vi.fn() }));

const tiers = [{ width: 3840, height: 2160 }, { width: 2560, height: 1440 }];

function fixture(x = 800, y = 450) {
  const size = new Vector2(x, y);
  let ratio = 1.25;
  const canvas = { width: Math.floor(x * ratio), height: Math.floor(y * ratio) };
  const viewport = new Vector4(1, 2, 300, 400);
  const scissor = new Vector4(3, 4, 5, 6);
  let enabled = true;
  let target: object | null = null;
  const gl = {
    drawingBufferWidth: canvas.width, drawingBufferHeight: canvas.height,
    FRAMEBUFFER_COMPLETE: 1, NO_ERROR: 0,
    getParameter: () => target,
    isContextLost: vi.fn(() => false),
    checkFramebufferStatus: vi.fn(() => 1),
    getError: vi.fn(() => 0),
  };
  const resize = vi.fn((w: number, h: number, dpr: number) => {
    ratio = dpr;
    size.set(w, h);
    viewport.set(0, 0, w, h);
    gl.drawingBufferWidth = canvas.width = Math.floor(w * dpr);
    gl.drawingBufferHeight = canvas.height = Math.floor(h * dpr);
  });
  const bind = (value: object | null) => { target = value; };
  const renderer = {
    domElement: canvas, getContext: () => gl,
    getSize: () => size.clone(), getPixelRatio: () => ratio,
    getViewport: () => viewport.clone(), setViewport: (v: Vector4) => viewport.copy(v),
    getScissor: () => scissor.clone(), setScissor: (v: Vector4) => scissor.copy(v),
    getScissorTest: () => enabled, setScissorTest: (value: boolean) => { enabled = value; },
    getRenderTarget: () => target, setRenderTarget: bind, setDrawingBufferSize: resize,
  } as unknown as WebGLRenderer;
  const state = () => [size.toArray(), ratio, { ...canvas }, viewport.toArray(), scissor.toArray(), enabled, target];
  const original = state();
  const redraw = vi.fn(() => {});
  return { gl, bind, canvas, redraw, resize, state, original,
    capture: (sizes = tiers) => captureUltraPhoto(renderer, sizes, redraw, 'Moon') };
}

beforeEach(() => {
  vi.mocked(snapshot).mockReset().mockImplementation(({ width, height }) => ({ width, height }) as HTMLCanvasElement);
});

describe('Ultra scene photo', () => {
  it('renders full size before copying and restores fractional DPR and view state', () => {
    const f = fixture();
    f.redraw.mockImplementationOnce(() => { expect(f.canvas).toEqual(tiers[0]); });
    expect(f.capture()).toEqual(tiers[0]);
    expect(snapshot).toHaveBeenCalledWith(f.canvas, 'Moon');
    expect(f.redraw).toHaveBeenCalledTimes(2);
    expect(f.state()).toEqual(f.original);
  });

  it('allows portrait rounding but skips stretching and smaller sizes', () => {
    const f = fixture(390, 844);
    expect(f.capture([...tiers, { width: 390, height: 844 }])).toBeNull();
    expect(f.resize).not.toHaveBeenCalled();
    expect(f.capture([{ width: 1774, height: 3840 }])).toEqual({ width: 1774, height: 3840 });
    expect(f.state()).toEqual(f.original);
  });

  it.each(['incomplete', 'clamped', 'lost target', 'GL error', 'throw', 'copy failure'])('falls through on %s', fault => {
    const f = fixture();
    if (fault === 'incomplete') f.gl.checkFramebufferStatus.mockReturnValueOnce(0);
    if (fault === 'clamped') f.redraw.mockImplementationOnce(() => { f.gl.drawingBufferWidth--; });
    if (fault === 'lost target') f.redraw.mockImplementationOnce(() => f.bind({}));
    if (fault === 'GL error') f.gl.getError.mockReturnValueOnce(1285);
    if (fault === 'throw') f.redraw.mockImplementationOnce(() => { throw Error('allocation failed'); });
    if (fault === 'copy failure') vi.mocked(snapshot).mockImplementationOnce(() => { throw Error('no context'); });
    expect(f.capture()).toEqual(tiers[1]);
    expect(f.state()).toEqual(f.original);
  });

  it('redraws native before allowing ordinary fallback', () => {
    const f = fixture();
    f.gl.checkFramebufferStatus.mockReturnValueOnce(0).mockReturnValueOnce(0);
    expect(f.capture()).toBeNull();
    expect(f.redraw).toHaveBeenCalledTimes(1);
    expect(snapshot).not.toHaveBeenCalled();
    expect(f.state()).toEqual(f.original);
  });

  it('leaves an offscreen renderer alone', () => {
    const f = fixture();
    f.bind({});
    expect(f.capture()).toBeNull();
    expect(f.resize).not.toHaveBeenCalled();
  });

  it('prevents a blank native fallback on context loss', () => {
    const f = fixture();
    f.redraw.mockImplementationOnce(() => { f.gl.isContextLost.mockReturnValue(true); });
    expect(() => f.capture()).toThrow(/context lost/);
    expect(f.state()).toEqual(f.original);
    expect(snapshot).not.toHaveBeenCalled();
  });

  it('propagates native redraw failure and restores state', () => {
    const f = fixture();
    f.redraw.mockImplementation(() => { f.bind({}); throw Error('draw failed'); });
    expect(() => f.capture()).toThrow('draw failed');
    expect(f.state()).toEqual(f.original);
  });
});
