import { baseById } from '../data/bases';
import { BODIES } from '../data/bodies';
import { routeKm } from '../sim/route';
import { roundKm } from '../travel/destinations';
import { boardingChecks } from './boardingChecks';
import type { PickerFrame } from './destinationPickerView';
import { numberFormat } from './i18n';
import './boardingPass.css';

const labels = {
  en: ['Gate', 'Distance', 'Gravity'],
  ja: ['搭乗口', '距離', '重力'],
  my: ['ဂိတ်', 'အကွာအဝေး', 'ဆွဲငင်အား'],
};

// Station codes for the fictional terminal. The gate follows the destination.
const gates = new Map([
  ['cape', 'A01'], ['tranquility', 'A02'], ['jezero', 'A03'], ['conamara', 'A04'], ['kraken', 'A05'],
]);

export class BoardingPass {
  readonly root = document.createElement('section');
  private key = '';

  constructor() {
    this.root.className = 'sl-flight-info';
    this.root.hidden = true;
  }

  update(f: PickerFrame, visible: boolean) {
    if (!visible) {
      this.key = '';
      if (!this.root.hidden) this.root.hidden = true;
      return;
    }
    const key = [f.generation, f.lang, f.currentBase, f.confirmed, f.selected, f.entry.journey, f.refused, f.waitingRelease].join('/');
    if (key === this.key) return;
    this.key = key;
    const origin = f.currentBase ? baseById(f.currentBase) : undefined;
    const destination = f.confirmed ? baseById(f.confirmed) : undefined;
    const body = BODIES.find(b => b.id === destination?.body);
    const { format } = numberFormat(f.lang);
    const values = [
      gates.get(f.confirmed ?? '') ?? '—',
      origin && body ? `≈ ${format(roundKm(routeKm(origin.body, body.id, Date.now())))} km` : '—',
      body ? `${format(body.gravity)} m/s²` : '—',
    ];
    const stats = document.createElement('div');
    stats.className = 'sl-ticket-stats';
    labels[f.lang].forEach((text, i) => {
      const cell = document.createElement('span');
      const label = document.createElement('small');
      const value = document.createElement('strong');
      label.textContent = text;
      value.textContent = values[i];
      cell.append(label, value);
      stats.append(cell);
    });
    const { ready, checks, status } = boardingChecks(f);
    const preflight = document.createElement('div');
    preflight.className = 'sl-preflight';
    preflight.dataset.ready = String(ready);
    for (const check of checks) {
      const item = document.createElement('span');
      item.dataset.ok = String(check.ok);
      item.textContent = check.label;
      preflight.append(item);
    }
    const result = document.createElement('strong');
    result.textContent = status;
    preflight.append(result);
    const shortRoute = document.createElement('strong');
    shortRoute.className = 'sl-short-route';
    const from = BODIES.find(b => b.id === origin?.body);
    shortRoute.textContent = from && body ? `${from.name[f.lang]} → ${body.name[f.lang]}` : '';
    this.root.replaceChildren(shortRoute, stats, preflight);
    this.root.hidden = false;
  }
}
