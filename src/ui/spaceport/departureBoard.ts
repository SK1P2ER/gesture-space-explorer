import { baseById } from '../../data/bases';
import { BODIES, type Lang } from '../../data/bodies';
import { copy, statusText } from './copy';
import { type FlightStatus, flightStatus, PORT, type PortFlight } from './departureStatus';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}

export function place(baseId: string, lang: Lang): { world: string; base: string } {
  const base = baseById(baseId);
  return { world: BODIES.find((b) => b.id === base.body)!.name[lang], base: base.name[lang] };
}

export function setStatus(node: HTMLElement, status: FlightStatus, lang: Lang) {
  const text = statusText(status, lang);
  if (node.dataset.status !== status) node.dataset.status = status;
  if (node.textContent !== text) node.textContent = text;
}

interface Row {
  flight: PortFlight;
  button: HTMLButtonElement;
  status: HTMLElement;
}

/** The flights that leave from the port, one button each. The button opens that flight's journey, never a launch. */
export class DepartureBoard {
  readonly root = el('section', 'th-panel th-board');
  private rows: Row[] = [];

  constructor(id: string, private readonly open: (number: string, button: HTMLButtonElement) => void) {
    this.root.id = id;
    this.root.hidden = true;
  }

  /** New flights or another language: the rows are made again (focus stays on the same flight). */
  build(flights: readonly PortFlight[], lang: Lang) {
    const focused = this.rows.find((r) => r.button === document.activeElement)?.flight.number;
    const title = el('h2', 'th-eyebrow', copy('boardTitle', lang));
    title.id = `${this.root.id}-title`;
    this.root.setAttribute('aria-labelledby', title.id);
    const list = el('ul');
    this.rows = flights
      .filter((f) => f.from === PORT)
      .map((flight) => {
        const button = el('button', 'th-flight');
        button.type = 'button';
        button.dataset.flight = flight.number;
        const { world, base } = place(flight.to, lang);
        const to = el('span', 'th-to');
        to.append(el('strong', '', world), ' ', el('span', '', base));
        const status = el('span', 'th-status');
        button.append(el('span', 'th-number', flight.number), ' ', to, ' ', status);
        button.addEventListener('click', () => this.open(flight.number, button));
        const item = el('li');
        item.append(button);
        list.append(item);
        return { flight, button, status };
      });
    this.root.replaceChildren(title, list, el('p', 'th-note', copy('simulated', lang)));
    this.rows.find((r) => r.flight.number === focused)?.button.focus({ preventScroll: true });
  }

  /** The button that is opening this flight now, if any: the journey shortcut disables it while the pass loads. */
  opening(number: string): boolean {
    return this.rows.some((r) => r.flight.number === number && r.button.disabled);
  }

  update(flights: readonly PortFlight[], confirmed: string | null, opening: string | null, lang: Lang) {
    for (const row of this.rows) {
      row.flight = flights.find((f) => f.number === row.flight.number) ?? row.flight;
      const status = flightStatus(row.flight, confirmed, opening === row.flight.number);
      setStatus(row.status, status, lang);
      row.button.setAttribute('aria-disabled', String(status === 'closed'));
    }
  }
}
