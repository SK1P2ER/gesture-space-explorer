import { Vector2, Vector4, type WebGLRenderer } from 'three';
import { snapshot } from '../ui/photo';

interface Size { width: number; height: number }

/**
 * Caller supplies budget-approved sizes, largest first. Redraw must render
 * directly to the canvas, synchronously, without ticking the simulation.
 * Null means the current frame is safe for ordinary capture. A lost context
 * or failed native restore throws so the caller won't save a blank frame.
 */
export function captureUltraPhoto(
  renderer: WebGLRenderer,
  sizes: readonly Size[],
  redraw: () => void,
  watermark: string | null,
): HTMLCanvasElement | null {
  const gl = renderer.getContext();
  const canvas = renderer.domElement;
  const nativeWidth = canvas.width;
  const nativeHeight = canvas.height;
  const logical = renderer.getSize(new Vector2());
  const ratio = renderer.getPixelRatio();
  const onCanvas = () => renderer.getRenderTarget() === null && gl.getParameter(gl.FRAMEBUFFER_BINDING) === null;
  function complete(width: number, height: number) {
    return !gl.isContextLost() && gl.getError() === gl.NO_ERROR && onCanvas() &&
      canvas.width === width && canvas.height === height &&
      gl.drawingBufferWidth === width && gl.drawingBufferHeight === height &&
      gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  }
  if (gl.isContextLost()) throw new Error('Photo context lost');
  if (!sizes.length || !nativeWidth || !nativeHeight || !onCanvas() ||
      Math.floor(logical.x * ratio) !== nativeWidth || Math.floor(logical.y * ratio) !== nativeHeight) return null;

  const viewport = renderer.getViewport(new Vector4());
  const scissor = renderer.getScissor(new Vector4());
  const scissorTest = renderer.getScissorTest();
  function restoreView() {
    renderer.setViewport(viewport);
    renderer.setScissor(scissor);
    renderer.setScissorTest(scissorTest);
  }

  function restoreNative() {
    renderer.setDrawingBufferSize(logical.x, logical.y, ratio);
    restoreView();
    if (gl.isContextLost()) throw new Error('Photo context lost during resize');
    try {
      redraw();
      if (!complete(nativeWidth, nativeHeight)) throw new Error('Photo restore failed');
    } finally {
      if (renderer.getRenderTarget() !== null) renderer.setRenderTarget(null);
      restoreView();
    }
  }

  let resized = false;
  try {
    for (const { width, height } of sizes) {
      // Allow one pixel of rounding on the short edge in either coordinate space.
      const matches = (w: number, h: number) => Math.abs(width * h - height * w) <= Math.max(w, h);
      if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
          width <= nativeWidth || height <= nativeHeight ||
          !(matches(logical.x, logical.y) || matches(nativeWidth, nativeHeight))) continue;
      if (gl.isContextLost()) break;
      resized = true;
      try {
        renderer.setDrawingBufferSize(width, height, 1); // No CSS resize.
        renderer.setScissorTest(false);
        if (!complete(width, height)) continue;
        redraw();
        if (!complete(width, height)) continue;
        const copy = snapshot(canvas, watermark);
        if (copy.width === width && copy.height === height) return copy;
      } catch {
        // A driver allocation, redraw or canvas copy may fail at this tier.
      } finally {
        if (renderer.getRenderTarget() !== null) renderer.setRenderTarget(null);
      }
    }
    return null;
  } finally {
    if (resized) restoreNative();
  }
}
