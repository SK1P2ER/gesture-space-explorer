import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { RecoveryAA } from '../src/scene/recoveryAA';

function setup() {
  const gl = { drawingBufferWidth: 1378, drawingBufferHeight: 2560 };
  const copy = vi.fn<(tex: THREE.FramebufferTexture) => void>();
  const draw = vi.fn();
  const target = vi.fn<() => object | null>(() => null);
  const renderer = { getContext: () => gl, getRenderTarget: target, copyFramebufferToTexture: copy, render: draw };
  const aa = new RecoveryAA();
  return { aa, copy, draw, target, gl, render: () => aa.render(renderer as unknown as THREE.WebGLRenderer) };
}

it('reuses one filtered image, swaps dimensions on rotation and releases it on camera start', () => {
  const { aa, copy, draw, gl, render } = setup();
  render();
  render();
  expect(draw).toHaveBeenCalledTimes(2);
  const image = copy.mock.calls[0][0];
  expect(image).toBe(copy.mock.calls[1][0]);
  expect(image.minFilter).toBe(THREE.LinearFilter);
  expect(image.magFilter).toBe(THREE.LinearFilter);
  const dispose = vi.spyOn(image, 'dispose');
  gl.drawingBufferWidth = 2560;
  gl.drawingBufferHeight = 1378;
  render();
  expect(dispose).toHaveBeenCalledOnce();
  const rotated = copy.mock.calls[2][0];
  const uniforms = draw.mock.calls[2][0].material.uniforms;
  expect(uniforms.tDiffuse.value).toBe(rotated);
  expect(uniforms.resolution.value.toArray()).toEqual([1 / 2560, 1 / 1378]);
  const release = vi.spyOn(rotated, 'dispose');
  aa.release();
  aa.release();
  expect(release).toHaveBeenCalledOnce();
  expect(uniforms.tDiffuse.value).toBeNull();
  render();
  expect(copy.mock.calls[3][0]).not.toBe(rotated);
});

it('never filters an offscreen target, a lost buffer or a 4K render', () => {
  const { copy, draw, target, gl, render } = setup();
  target.mockReturnValueOnce({});
  render();
  gl.drawingBufferWidth = 0;
  render();
  gl.drawingBufferWidth = 3840;
  gl.drawingBufferHeight = 2160;
  render();
  expect(copy).not.toHaveBeenCalled();
  expect(draw).not.toHaveBeenCalled();
});
