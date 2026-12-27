/**
 * A camera can ignore the ideal 640x480 constraints. Keep the full field of
 * view, but avoid feeding a 1080p/4K surface into each synchronous detection.
 * The scratch canvas is never attached to the DOM or shared with photo code.
 */
export class MobileDetectorInput {
  private context?: CanvasRenderingContext2D;
  private unavailable = false;

  detect<T>(video: HTMLVideoElement, run: (source: HTMLVideoElement | HTMLCanvasElement) => T): T {
    const { videoWidth: w, videoHeight: h } = video;
    const longest = Math.max(w, h);
    if (this.unavailable || !w || !h || longest <= 640) return run(video);
    const width = Math.max(1, Math.round(640 * w / longest));
    const height = Math.max(1, Math.round(640 * h / longest));
    let ctx: CanvasRenderingContext2D;
    try {
      const surface = this.context ?? document.createElement('canvas').getContext('2d');
      if (!surface) throw new Error('No detector canvas');
      ctx = this.context = surface;
      if (ctx.canvas.width !== width) ctx.canvas.width = width;
      if (ctx.canvas.height !== height) ctx.canvas.height = height;
      ctx.drawImage(video, 0, 0, width, height);
    } catch {
      // A browser declining the optimization must not disconnect the camera.
      this.unavailable = true;
      this.dispose();
      return run(video);
    }
    try {
      return run(ctx.canvas);
    } finally {
      ctx.clearRect(0, 0, width, height);
    }
  }

  dispose() {
    if (this.context) {
      this.context.canvas.width = 0;
      this.context = undefined;
    }
  }
}
