import type { Lang } from '../data/bodies';
import { mapPoint } from '../sim/route';
import { numberFormat, t } from './i18n';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

export interface MissionReadout {
  /** The base you're at, or flying to. */
  base: string;
  /** 0 … 1. */
  fuel: number;
  /** Distance still to go, km (null at a base). */
  km: number | null;
  /** Seconds until arrival (null at a base). */
  eta: number | null;
  speed?: { label: string; value: string };
}

export interface MapView {
  /** Bodies on the map: scene x, z; the ones with bases are marked. */
  bodies: { x: number; z: number; color: string; base: boolean; here: boolean }[];
  /** The rocket while it's flying. */
  rocket: { x: number; z: number } | null;
  /** The trip's two ends. */
  route: [{ x: number; z: number }, { x: number; z: number }] | null;
  /** Scene distance of the outermost planet, for the log scale. */
  maxRadius: number;
}

/** "1.52 AU" from far away, "384,400 km" near. */
export function distanceLabel(km: number, lang: Lang): string {
  const au = km / 149_597_870.7;
  if (au >= 0.1) return `${numberFormat(lang, { maximumFractionDigits: 2 }).format(au)} AU`;
  return `${numberFormat(lang, { maximumFractionDigits: 0 }).format(km)} km`;
}

/** Bases, rockets and landings: fuel, distance, ETA, where you are, and a map of the system. */
export class MissionHud {
  private readonly root = $('#mission-hud');
  private readonly canvas = $<HTMLCanvasElement>('#mission-hud canvas');
  private last = '';
  private lastMapAt = -Infinity;
  private lastMapState = '';

  render(r: MissionReadout | null, map: MapView | null, lang: Lang, now = performance.now()) {
    this.root.hidden = r === null;
    if (!r) { this.lastMapAt = -Infinity; return; }
    // Numeric readouts remain live. The tiny decorative map needs only 15 Hz;
    // clearing its canvas and reading clientWidth at display rate wastes work
    // and can force layout after the other panels have updated.
    const fmt = numberFormat(lang, { maximumFractionDigits: 0 });
    const key = JSON.stringify([r.base, Math.round(r.fuel * 100), r.km === null ? null : distanceLabel(r.km, lang), r.eta === null ? null : Math.ceil(r.eta), r.speed?.value, lang]);
    if (key !== this.last) {
      this.last = key;
      const rows: [string, string][] = [
        [t('currentBase', lang), r.base],
        [t('fuel', lang), `${fmt.format(Math.round(r.fuel * 100))}%`],
      ];
      if (r.km !== null) rows.push([t('distance', lang), distanceLabel(r.km, lang)]);
      if (r.eta !== null) rows.push([t('eta', lang), `${fmt.format(Math.ceil(r.eta))} s`]);
      if (r.speed) rows.push([r.speed.label, r.speed.value]);
      const dl = this.root.querySelector('dl')!;
      // Speed changes every frame. Keep the same nodes as the numbers tick.
      if (dl.childElementCount !== rows.length * 2) {
        dl.replaceChildren(...rows.flatMap(() => [document.createElement('dt'), document.createElement('dd')]));
      }
      rows.forEach(([label, value], index) => {
        const dt = dl.children[index * 2];
        const dd = dl.children[index * 2 + 1];
        if (dt.textContent !== label) dt.textContent = label;
        if (dd.textContent !== value) dd.textContent = value;
      });
      const bar = this.root.querySelector<HTMLElement>('.fuel .fill')!;
      bar.style.width = `${Math.round(r.fuel * 100)}%`;
      bar.classList.toggle('low', r.fuel < 0.25);
      this.canvas.setAttribute('aria-label', t('miniMap', lang));
    }
    if (map) {
      const mapState = `${r.base}|${map.rocket !== null}|${map.route !== null}`;
      if (mapState !== this.lastMapState || now - this.lastMapAt >= 1000 / 15 - 0.5) {
        this.lastMapAt = now;
        this.lastMapState = mapState;
        this.draw(map);
      }
    }
  }

  private draw(m: MapView) {
    const c = this.canvas;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const size = c.clientWidth || 140;
    if (c.width !== Math.round(size * dpr)) c.width = c.height = Math.round(size * dpr);
    const g = c.getContext('2d');
    if (!g) return;
    const half = c.width / 2;
    const R = half * 0.9;
    const at = (p: { x: number; z: number }) => {
      const [x, z] = mapPoint(p.x, p.z, m.maxRadius);
      return [half + x * R, half + z * R] as const;
    };
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = '#ffcc33';
    g.beginPath();
    g.arc(half, half, 3 * dpr, 0, Math.PI * 2);
    g.fill();
    if (m.route) {
      const [a, b] = m.route.map(at);
      g.strokeStyle = '#ffffff55';
      g.setLineDash([3 * dpr, 3 * dpr]);
      g.lineWidth = dpr;
      g.beginPath();
      g.moveTo(...a);
      g.lineTo(...b);
      g.stroke();
      g.setLineDash([]);
    }
    for (const b of m.bodies) {
      const [x, y] = at(b);
      g.fillStyle = b.color;
      g.beginPath();
      g.arc(x, y, (b.base ? 2.6 : 1.8) * dpr, 0, Math.PI * 2);
      g.fill();
      if (b.here) {
        g.strokeStyle = '#ffd34d';
        g.lineWidth = 1.5 * dpr;
        g.beginPath();
        g.arc(x, y, 5 * dpr, 0, Math.PI * 2);
        g.stroke();
      }
    }
    if (m.rocket) {
      const [x, y] = at(m.rocket);
      g.fillStyle = '#ff5a3c';
      g.beginPath();
      g.moveTo(x, y - 4 * dpr);
      g.lineTo(x + 3 * dpr, y + 3 * dpr);
      g.lineTo(x - 3 * dpr, y + 3 * dpr);
      g.closePath();
      g.fill();
    }
  }
}
