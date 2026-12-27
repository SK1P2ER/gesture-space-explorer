/** Three owns the GL resources. Keep the loaded camera and scene alive while it restores them. */
export class GroundContext {
  private state: 'ready' | 'lost' | 'disposed' = 'ready';

  constructor(private readonly canvas: HTMLCanvasElement, private readonly invalidate: () => void) {
    // Register after the WebGLRenderer so its replacement state is installed first.
    canvas.addEventListener('webglcontextlost', this.lost);
    canvas.addEventListener('webglcontextrestored', this.restored);
  }

  get ready() { return this.state === 'ready'; }

  private readonly lost = (event: Event) => {
    event.preventDefault();
    this.state = 'lost';
    this.canvas.dataset.groundContext = 'lost';
  };

  private readonly restored = () => {
    if (this.state !== 'lost') return;
    this.state = 'ready';
    this.invalidate();
    this.canvas.dataset.groundContext = 'restored';
  };

  dispose() {
    this.state = 'disposed';
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    this.canvas.removeEventListener('webglcontextrestored', this.restored);
  }
}
