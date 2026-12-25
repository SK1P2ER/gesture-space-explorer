import './atlasRoute.css';

const ns = 'http://www.w3.org/2000/svg';

function center(button: HTMLButtonElement) {
  const rect = (button.querySelector('.sl-globe') ?? button).getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, radius: rect.width / 2 };
}

export class AtlasRoute {
  private readonly svg = document.createElementNS(ns, 'svg');
  private readonly line = document.createElementNS(ns, 'path');
  private readonly beacon = document.createElementNS(ns, 'circle');
  private readonly observer = new ResizeObserver(() => this.draw());
  private endpoints?: [HTMLButtonElement, HTMLButtonElement];

  constructor(private readonly field: HTMLElement) {
    this.svg.classList.add('sl-route');
    this.svg.setAttribute('aria-hidden', 'true');
    this.beacon.setAttribute('r', '2.5');
    this.svg.append(this.line, this.beacon);
    this.field.prepend(this.svg);
    this.hide();
  }

  update(origin: HTMLButtonElement, destination: HTMLButtonElement | null) {
    if (!destination || destination === origin) return this.hide();
    // Hover/scan changes never move the endpoints. Resizes redraw via the observer.
    if (this.endpoints?.[0] === origin && this.endpoints[1] === destination) return;
    this.endpoints = [origin, destination];
    this.observer.observe(this.field);
    this.draw();
    this.svg.style.display = '';
  }

  hide() {
    this.observer.disconnect();
    this.endpoints = undefined;
    this.svg.style.display = 'none';
  }

  private draw() {
    if (!this.endpoints) return;
    const [origin, destination] = this.endpoints;
    const field = this.field.getBoundingClientRect();
    const a = center(origin);
    const b = center(destination);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const obstacles = [...this.field.querySelectorAll<HTMLButtonElement>('.sl-world')]
      .filter(button => button !== origin && button !== destination).map(center);

    // Prefer an upward bow, trying the opposite side if a planet blocks the arc.
    const clearance = (bend: number) => {
      let gap = Infinity;
      for (let i = 1; i < 24; i++) {
        const t = i / 24;
        const offset = 2 * t * (1 - t) * bend;
        const x = a.x + dx * t - dy * offset;
        const y = a.y + dy * t + dx * offset;
        gap = Math.min(gap, x - field.left, field.right - x, y - field.top, field.bottom - y);
        for (const world of obstacles) {
          gap = Math.min(gap, Math.hypot(x - world.x, y - world.y) - world.radius);
        }
      }
      return gap;
    };
    let bend = 0;
    let best = -Infinity;
    for (const candidate of [.26, -.26, .46, -.46, .12, -.12]) {
      const value = dx > 0 ? -candidate : candidate;
      const gap = clearance(value);
      if (gap > best) {
        best = gap;
        bend = value;
      }
      if (best >= 12) break;
    }
    const x = a.x - field.left;
    const y = a.y - field.top;
    const path = `M${x} ${y} q${dx / 2 - dy * bend} ${dy / 2 + dx * bend} ${dx} ${dy}`;
    this.line.setAttribute('d', path);
    this.beacon.style.offsetPath = `path("${path}")`;
  }
}
