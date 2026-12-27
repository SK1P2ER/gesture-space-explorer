import { expect, it, vi } from 'vitest';
import type { WebGLRenderer } from 'three';
import { UltraSession, allowedSizes } from '../src/performance/ultraSession';

function fakeRenderer() {
  let restore = () => {};
  const gl = {
    MAX_TEXTURE_SIZE: 0, MAX_RENDERBUFFER_SIZE: 1, MAX_VIEWPORT_DIMS: 2,
    MAX_SAMPLES: 3, FRAMEBUFFER_BINDING: 4, SAMPLES: 5,
    FRAMEBUFFER: 6, FRAMEBUFFER_COMPLETE: 7,
    isContextLost: () => false, getParameter: (key: number) => [4096,4096,[4096,4096],4,null,4][key],
    getSupportedExtensions: () => [], getContextAttributes: () => ({ antialias: true }),
    checkFramebufferStatus: () => 7, texStorage2D: vi.fn(),
    drawingBufferWidth: 1920, drawingBufferHeight: 1080,
  };
  const renderer = {
    getContext: vi.fn(() => gl), setDrawingBufferSize: vi.fn(),
    domElement: { width: 1280, height: 720, addEventListener: (_: string, cb: () => void) => { restore = cb; } },
  } as unknown as WebGLRenderer;
  return { renderer, gl, restore: () => restore() };
}

it('does not query a renderer on ordinary visits or invalid flags', () => {
  const { renderer } = fakeRenderer();
  for (const mode of [null, 'on', '4k']) {
    const s = new UltraSession(mode, true);
    expect(s.tick(renderer,1280,720,16)).toBe(false);
    expect(s.photoSizes(renderer,1280,720)).toEqual([]);
  }
  expect(renderer.getContext).not.toHaveBeenCalled();
});

it('keeps desktop and photo-only live rendering unchanged, exporting only larger buffers', () => {
  const { renderer } = fakeRenderer();
  for (const s of [new UltraSession('photo',true),new UltraSession('live',false)]) {
    expect(s.tick(renderer,1280,720,16)).toBe(false);
    expect(s.photoSizes(renderer,1280,720).map(t => t.width)).toEqual([3840,3200,2560,1920,1600]);
  }
});

it('adapts across distinct contexts, never reusing a stale ceiling or viewport', () => {
  const s = new UltraSession('live',true);
  const a = fakeRenderer(), b = fakeRenderer();
  s.tick(a.renderer,1280,720,16);
  expect(s.apply(a.renderer,1280,720,1)).toBe(1.5);
  for (let i=0;i<1500;i++) s.tick(a.renderer,1280,720,16);
  expect(s.ratio(a.renderer,1280,720)).toBe(3);
  expect(s.ratio(a.renderer,720,1280)).toBeNull();
  expect(a.renderer.getContext).toHaveBeenCalledTimes(2);
  s.tick(b.renderer,720,1280,16);
  expect(s.ratio(b.renderer,720,1280)).toBe(1.5);
  expect(s.ratio(a.renderer,1280,720)).toBeNull();
});

it('rejects silently clamped buffers until a fresh context is available', () => {
  const { renderer, gl, restore } = fakeRenderer();
  const s = new UltraSession('live',true);
  gl.drawingBufferHeight = 100;
  s.tick(renderer,1280,720,16);
  expect(s.apply(renderer,1280,720,0.9)).toBe(0.9);
  expect(renderer.setDrawingBufferSize).toHaveBeenLastCalledWith(1280,720,0.9);
  expect(s.photoSizes(renderer,1280,720)).toEqual([]);
  restore();
  gl.drawingBufferHeight = 1080;
  s.tick(renderer,1280,720,16);
  expect(s.apply(renderer,1280,720,1)).toBe(1.5);
});

it('respects reduced RAM hints, invalid sizes and tablet aspect', () => {
  const caps = { maxWidth:4096,maxHeight:4096,maxSamples:4,canvasSamples:4,astc:false,etc2:true };
  expect(allowedSizes(caps,1280,720,'live',true,2)[0].tier).toBe(1080);
  expect(allowedSizes(caps,0,720,'live',true)).toEqual([]);
  const best = allowedSizes(caps,1024,768,'photo',true)[0];
  expect(best.width/best.height).toBeCloseTo(4/3,3);
  expect(best.width*best.height).toBeLessThanOrEqual(3840*2160);
});

it('restores normal DPR while tracking without poisoning the context or photo capture', () => {
  const s = new UltraSession('live', true, 4);
  const { renderer } = fakeRenderer();
  s.tick(renderer,392,728,16);
  expect(s.ratio(renderer,392,728)).not.toBeNull();
  const sizes = s.photoSizes(renderer,392,728);
  expect(sizes.length).toBeGreaterThan(0);
  expect(s.tick(renderer,392,728,16,60,true)).toBe(true);
  expect(s.apply(renderer,392,728,0.65)).toBe(0.65);
  for (let i=0;i<300;i++) expect(s.tick(renderer,392,728,100,60,true)).toBe(false);
  expect(renderer.setDrawingBufferSize).toHaveBeenCalledTimes(1);
  expect(s.photoSizes(renderer,392,728)).toEqual(sizes);
  expect(s.tick(renderer,856,227,0,60,true)).toBe(true);
  expect(s.ratio(renderer,856,227)).toBeNull();
  for (let i=0;i<400;i++) s.tick(renderer,856,227,16,60,true);
  expect(s.ratio(renderer,856,227)).toBeCloseTo(1280 / 856);
  expect(renderer.getContext).toHaveBeenCalledTimes(1);
});
