import type { PickerActions, PickerFrame } from './destinationPickerView';
import { WORDS } from './destinationPickerCopy';
import { baseById } from '../data/bases';
import { flightNumber } from '../app/flightLink';
import { worlds } from './atlasWorlds';
import { AtlasTargets } from './atlasTargets';
import { atlasOrbit } from './atlasOrbit';
import { AtlasRoute } from './atlasRoute';
import { atlasMetrics } from './atlasMetrics';
import { enableAudio, unlockedAudio } from './photo';
import { MissionAudio, type MissionCue } from './missionAudio';
import { atlasCue } from './atlasSound';
import './planetAtlas.css';
import './atlasGlobes.css';
import './atlasShell.css';
import './atlasBoarding.css';

const copy = {
  en: ['Choose a destination', 'Back', 'You are here', 'Preview only', 'Confirm destination', 'Diameter', 'Sun distance', 'Point to scan', 'Hold fist to lock', 'Launch', 'Current location', 'Choose another world', 'No flight available'],
  ja: ['行き先を選択', '戻る', '現在地', 'プレビュー', '行き先を確定', '直径', '太陽からの距離', '指さしでスキャン', '握って確定', '出発', '現在地', '他の星を選択', '運航便はありません'],
  my: ['ခရီးဆုံးရွေးပါ', 'ပြန်ရန်', 'လက်ရှိနေရာ', 'ကြည့်ရန်သာ', 'အတည်ပြုရန်', 'အချင်း', 'နေနှင့်အကွာ', 'ညွှန်ပြပါ', 'လက်သီးဆုပ်ပါ', 'ထွက်ရန်', 'လက်ရှိနေရာ', 'အခြားဂြိုဟ်ရွေးပါ', 'ခရီးစဉ် မရှိသေးပါ'],
};

function make<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement) {
  const el = document.createElement(tag);
  el.className = cls;
  parent.append(el);
  return el;
}

export class PlanetAtlas {
  readonly root = document.createElement('section');
  private title = make('h2', 'sl-atlas-title', this.root);
  private nav = make('div', 'sl-nav', this.root);
  private sound = make('button','sl-sound',this.nav);
  private back = make('button', 'sl-exit', this.nav);
  private route: AtlasRoute;
  private departure?: HTMLElement;
  private soundOn = true;
  private readonly radio = new MissionAudio();
  private lang: PickerFrame['lang'] = 'en';
  private soundRequest = 0;
  private entered = false;
  private scanned = false;
  private field = make('div', 'sl-atlas', this.root);
  private panel = make('div', 'sl-data', this.root);
  private tag = make('div', 'sl-tag', this.panel);
  private image = make('div', 'sl-preview', this.panel);
  private name = make('h3', 'sl-name', this.panel);
  private fact = make('p', 'sl-fact', this.panel);
  private stats = make('dl', 'sl-stats', this.panel);
  private port = make('div', 'sl-port', this.panel);
  private book = make('button', 'sl-book', this.panel);
  private steps = make('div', 'sl-steps', this.root);
  private buttons: HTMLButtonElement[] = [];
  private key = '';
  private base = '';
  private selection = '';
  private progress = -1;
  private scan = -1;
  private hover: HTMLButtonElement | undefined;
  preview: string | null = null;

  constructor(actions: PickerActions) {
    this.root.className = 'sl-selector';
    this.root.hidden = true;
    this.field.append(atlasOrbit());
    this.route = new AtlasRoute(this.field);
    this.sound.type = 'button';
    this.sound.dataset.enableAudio = '';
    this.sound.setAttribute('aria-pressed', 'false');
    this.sound.onclick = async () => {
      const request = ++this.soundRequest;
      this.soundOn = this.sound.getAttribute('aria-pressed') !== 'true';
      if (!this.soundOn) {
        this.missionAudio(null, this.lang);
        this.syncSound();
        return;
      }
      const ready = await enableAudio();
      if (request !== this.soundRequest || this.root.hidden) return;
      this.syncSound();
      if (ready) atlasCue('scan');
    };
    this.back.onclick = () => actions.back();
    this.image.setAttribute('aria-hidden', 'true');
    make('span', 'sl-globe', this.image);
    this.name.setAttribute('aria-live','polite');
    this.book.onclick = () => {
      if (!this.selection || this.preview) return;
      actions.choose(this.selection);
      actions.confirm('select');
    };
    this.buttons = worlds.map(w => {
      const b = make('button','sl-world',this.field);
      b.dataset.world = w.id;
      if (w.base) b.dataset.base = w.base;
      make('span','sl-globe',b);
      make('span','sl-world-name',b);
      make('span','sl-home',b);
      b.onclick = () => actions.choose(this.id(w));
      return b;
    });
    this.root.addEventListener('keydown', e => {
      if (!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      const i = worlds.findIndex(w => this.id(w) === this.selection);
      const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
      const next = this.buttons[(i + delta + worlds.length) % worlds.length];
      next.click();
      next.focus({preventScroll:true});
    });
  }

  private id(w: typeof worlds[number]) {
    return w.base && w.base !== this.base ? w.base : '@atlas-' + w.id;
  }

  private readonly hitBoxes = new AtlasTargets(() =>
    this.buttons.map((b,i) => {
      const r = b.firstElementChild!.getBoundingClientRect();
      return {baseId:this.id(worlds[i]), x:r.x+r.width/2, y:r.y+r.height/2, r:Math.max(17,r.width/2)};
    }),
  );

  get targets() {
    return this.hitBoxes.read(this.field.getBoundingClientRect(), innerWidth, innerHeight, this.base);
  }

  private syncSound() {
    const enabled = String(this.soundOn && unlockedAudio()?.state === 'running');
    if (this.sound.getAttribute('aria-pressed') !== enabled) this.sound.setAttribute('aria-pressed', enabled);
  }

  // Snapshot only the map, never its controls. The boarding pass owns focus
  // and gesture input immediately, even while this layer fades underneath it.
  depart(base: string) {
    const parent = this.root.parentElement;
    if (this.root.hidden || !parent || this.selection !== base ||
        !matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
    const path = this.field.querySelector<SVGPathElement>('.sl-route path');
    const bounds = this.field.getBoundingClientRect();
    if (!path || !bounds.width || !bounds.height) return;

    this.departure?.remove();
    const layer = document.createElement('div');
    layer.className = 'sl-departure';
    layer.inert = true;
    layer.setAttribute('aria-hidden', 'true');
    Object.assign(layer.style, {
      left: `${bounds.left}px`, top: `${bounds.top}px`,
      width: `${bounds.width}px`, height: `${bounds.height}px`,
    });
    const trace = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const arc = path.cloneNode(false) as SVGPathElement;
    arc.setAttribute('pathLength', '1');
    trace.append(arc);
    layer.append(trace);
    for (const button of this.buttons) {
      const rect = button.firstElementChild!.getBoundingClientRect();
      const world = make('span', 'sl-preview', layer);
      world.dataset.world = button.dataset.world;
      world.classList.toggle('is-bound', button.dataset.base === base);
      world.style.left = `${rect.left - bounds.left}px`;
      world.style.top = `${rect.top - bounds.top}px`;
      make('span', 'sl-globe', world).style.width = `${rect.width}px`;
    }
    parent.append(layer);
    this.departure = layer;
    const fade = layer.animate([{ opacity: 1, offset: .58 }, { opacity: 0 }], 780);
    fade.onfinish = fade.oncancel = () => {
      layer.remove();
      if (this.departure === layer) this.departure = undefined;
    };
  }

  hide() {
    if (this.root.hidden) return;
    this.soundRequest++;
    this.hitBoxes.clear();
    this.route.hide();
    this.scanned = false;
    this.root.hidden = true;
    this.preview = null;
    this.key = '';
    document.body.classList.remove('atlas-open');
  }

  gestureCue(cue: 'lock' | 'back' | 'launch') {
    if (cue === 'launch') this.missionAudio(3, this.lang);
    else if (this.entered && this.soundOn) atlasCue(cue);
  }

  missionAudio(cue: MissionCue, lang: PickerFrame['lang']) {
    this.radio.update(cue, lang, this.entered && this.soundOn);
  }

  update(f: PickerFrame) {
    this.syncSound();
    const entering = this.root.hidden;
    if (entering) {
      this.departure?.remove();
      this.departure = undefined;
      this.entered = true;
      this.root.hidden = false;
      document.body.classList.add('atlas-open');
    }
    this.base = f.currentBase!;
    const lang = f.lang;
    this.lang = lang;
    const words = copy[lang];
    const selected = this.preview ?? f.selected ?? (this.base === 'jezero' ? 'cape' : 'jezero');
    const idx = worlds.findIndex(w => this.id(w) === selected);
    const w = worlds[idx] ?? worlds[0];
    this.selection = this.id(w);
    const current = w.base === this.base;
    const next = this.buttons[worlds.findIndex(x => this.id(x) === f.hover)];
    if (next !== this.hover) {
      this.scan = -1;
      this.hover?.classList.remove('is-hover');
      this.hover = next;
      next?.classList.add('is-hover');
    }
    if (next && this.scan !== f.focusProgress) {
      this.scan = f.focusProgress;
      next.style.setProperty('--scan', String(this.scan));
    }
    if (this.progress !== f.confirmProgress) {
      this.progress = f.confirmProgress;
      this.book.style.setProperty('--lock', this.progress * 100 + '%');
    }
    const key = [selected,lang,this.base,f.scanned,f.handControl,f.refused].join('/');
    if (this.key === key) return;
    this.key = key;
    if (this.soundOn && !entering && f.scanned && !this.scanned) atlasCue('scan');
    this.scanned = !!f.scanned;
    this.sound.title = {en:'Gesture sounds', my:'လက်ဟန် အသံ', ja:'ジェスチャー音'}[lang];
    this.sound.setAttribute('aria-label',this.sound.title);
    const origin = this.buttons[worlds.findIndex(world => world.base === this.base)];
    if (origin) this.route.update(origin, !current && w.base ? this.buttons[idx] : null);
    else this.route.hide();
    this.title.textContent = words[0];
    this.back.textContent = '←  ' + words[1];
    this.buttons.forEach((b,i) => {
      const planet = worlds[i];
      const visited = planet.base && f.passport?.[planet.base] !== undefined;
      b.children[1].textContent = (visited ? '✓ ' : '') + planet.name[lang];
      b.children[2].toggleAttribute('hidden',planet.base !== this.base);
      b.setAttribute('aria-label',planet.name[lang] + (planet.base === this.base ? ' · ' + words[2] : ''));
      b.setAttribute('aria-pressed',String(i === idx));
      b.classList.toggle('is-scanned', i === idx && !!f.scanned);
    });
    this.image.dataset.world = w.id;
    this.name.textContent = w.name[lang];
    this.fact.textContent = w.description[lang];
    this.tag.textContent = 'SYS  /  ' + String(idx + 1).padStart(2,'0') + '    •    ' + w.id.toUpperCase();
    this.panel.scrollTop = 0;
    this.stats.replaceChildren();
    const rows = atlasMetrics(w,this.base,lang);
    rows.push([words[5],w.diameter+' km'],[words[6],w.au+' AU']);
    for (const [label,value] of rows) {
      make('dt','',this.stats).textContent = label;
      make('dd','',this.stats).textContent = value;
    }
    const flight = w.base && flightNumber(this.base,w.base);
    this.port.textContent = f.refused ? WORDS[lang].refused : w.base ? (flight ? flight+'  /  ' : '') + baseById(w.base).name[lang] : words[3];
    this.book.disabled = current || !w.base;
    this.book.textContent = current ? words[10] : !w.base ? words[12] : '✊  ' + words[4];
    this.steps.replaceChildren();
    for (const [i,icon] of ['☝','✊','✋ → 👍'].entries()) {
      const step = make('span', 'sl-step', this.steps);
      step.classList.toggle('active', i === (f.scanned && !this.book.disabled ? 1 : 0));
      make('b','',step).textContent = '0'+(i+1);
      step.append(icon + '  ' + words[7+i]);
    }
    if (entering) this.buttons[idx]?.focus({preventScroll:true});
  }
}
