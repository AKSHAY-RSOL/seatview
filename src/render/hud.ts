// Overlay on the 3D view (DOM): seat card in seat view, back button, heat-map key and the
// "where do these numbers come from" popover. Wording lives in hud-text.ts.
import type { SeatStats } from '../core/ranking.ts';
import { TOKENS, tokenCss } from '../ui/tokens.ts';
import { classLine } from './classes.ts';
import { heatColour } from './heat.ts';
import { metricRows, provenanceInfo } from './hud-text.ts';

const CSS = `
${tokenCss('.sv-hud')}
.sv-hud { position:absolute; inset:0; pointer-events:none; font:13px/1.45 ${TOKENS.font}; color:var(--sv-text);
  -webkit-font-smoothing:antialiased; }
.sv-hud * { box-sizing:border-box; }
.sv-hud button { font:inherit; color:inherit; }
.sv-hud button:focus-visible { outline:2px solid var(--sv-focus); outline-offset:2px; }
.sv-panel { background:var(--sv-overlay); border:1px solid var(--sv-border); border-radius:8px;
  box-shadow:0 8px 24px rgba(0,0,0,.35); pointer-events:auto; }

.sv-card { position:absolute; left:8px; right:8px; bottom:8px; max-width:420px; padding:10px 12px; }
.sv-card-top { display:flex; align-items:center; gap:8px 10px; flex-wrap:wrap; }
.sv-seat { font-size:14px; font-weight:600; letter-spacing:.005em; }
.sv-class { display:flex; align-items:center; gap:6px; color:var(--sv-muted); font-size:12px; }
.sv-dot { width:8px; height:8px; border-radius:2px; flex:none; }
.sv-metrics { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:10px; margin-top:8px; padding-top:8px;
  border-top:1px solid var(--sv-border); font-variant-numeric:tabular-nums; }
.sv-metric { min-width:0; cursor:help; }
.sv-metric .k { display:block; color:var(--sv-faint); font-size:11px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sv-metric .v { font-size:15px; font-weight:600; }
.sv-metric .r { margin-left:5px; color:var(--sv-faint); font-size:11px; white-space:nowrap; }
.sv-note { margin-top:6px; color:var(--sv-faint); font-size:11px; line-height:1.4; }
.sv-wait { color:var(--sv-muted); margin-top:8px; }

.sv-btn { height:28px; padding:0 10px; display:inline-flex; align-items:center; gap:6px; border-radius:6px;
  border:1px solid var(--sv-border); background:var(--sv-overlay); cursor:pointer; pointer-events:auto; font-size:12px; font-weight:500; }
.sv-btn:hover { background:var(--sv-hover); border-color:var(--sv-border-strong); }
.sv-back { position:absolute; left:10px; top:10px; }
.sv-info-btn { position:absolute; right:10px; top:10px; width:28px; padding:0; justify-content:center; font-weight:600; font-style:italic;
  font-family:Georgia, serif; }
.sv-info-btn[aria-expanded="true"] { background:var(--sv-hover); border-color:var(--sv-border-strong); }

.sv-info { position:absolute; right:10px; top:44px; left:10px; margin-left:auto; max-width:380px; max-height:calc(100% - 54px);
  overflow:auto; padding:4px 14px 12px; scrollbar-width:thin; }
.sv-info h4 { margin:12px 0 4px; font-size:12px; font-weight:600; color:var(--sv-text); }
.sv-info ul { margin:0; padding-left:16px; }
.sv-info li { margin:3px 0; font-size:12px; color:var(--sv-muted); }

.sv-key { position:absolute; right:10px; bottom:10px; padding:7px 10px; font-size:11px; color:var(--sv-muted); width:160px; }
.sv-key-bar { height:6px; border-radius:3px; margin:5px 0 3px; }
.sv-key-ends { display:flex; justify-content:space-between; color:var(--sv-faint); }
.sv-tip { position:absolute; padding:6px 9px; border-radius:6px; background:var(--sv-overlay); border:1px solid var(--sv-border);
  box-shadow:0 4px 14px rgba(0,0,0,.35); font-size:12px; white-space:nowrap; transform:translate(12px, -50%); pointer-events:none; }
.sv-tip b { font-weight:600; }
.sv-tip span { color:var(--sv-muted); }
.sv-hidden { display:none !important; }
`;

export interface HudCallbacks {
  onBack(): void;
}

export interface SeatCardInfo {
  /** e.g. "Row J · Seat 11". */
  title: string;
  className?: string;
  price?: number;
  swatch?: string;
  stats: SeatStats | null;
  frontTaken: boolean;
}

export class Hud {
  readonly root: HTMLDivElement;
  private card: HTMLDivElement;
  private back: HTMLButtonElement;
  private infoBtn: HTMLButtonElement;
  private info: HTMLDivElement;
  private key: HTMLDivElement;
  private tip: HTMLDivElement;

  constructor(container: HTMLElement, cb: HudCallbacks) {
    const doc = container.ownerDocument;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
      const e = doc.createElement(tag);
      if (cls) e.className = cls;
      if (text) e.textContent = text;
      return e;
    };
    this.root = el('div', 'sv-hud');
    const style = el('style');
    style.textContent = CSS;

    this.card = el('div', 'sv-panel sv-card sv-hidden');
    this.card.setAttribute('role', 'status');

    this.back = el('button', 'sv-btn sv-back sv-hidden');
    this.back.type = 'button';
    this.back.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2.5 4 6l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    this.back.append('Overview');
    this.back.addEventListener('click', () => cb.onBack());

    this.infoBtn = el('button', 'sv-btn sv-info-btn', 'i');
    this.infoBtn.type = 'button';
    this.infoBtn.title = 'Where these numbers come from';
    this.infoBtn.setAttribute('aria-expanded', 'false');
    this.info = el('div', 'sv-panel sv-info sv-hidden');
    for (const sec of provenanceInfo()) {
      const ul = el('ul');
      for (const item of sec.items) ul.append(el('li', '', item));
      this.info.append(el('h4', '', sec.title), ul);
    }
    this.infoBtn.addEventListener('click', () => {
      const open = this.info.classList.toggle('sv-hidden') === false;
      this.infoBtn.setAttribute('aria-expanded', String(open));
    });

    this.key = el('div', 'sv-panel sv-key sv-hidden');
    const bar = el('div', 'sv-key-bar');
    const stops = [0, 0.25, 0.5, 0.75, 1].map((t) => `rgb(${heatColour(t).map((c) => Math.round(c * 255)).join(',')}) ${t * 100}%`);
    bar.style.background = `linear-gradient(90deg, ${stops.join(', ')})`;
    const ends = el('div', 'sv-key-ends');
    ends.append(el('span', '', '0%'), el('span', '', '100%'));
    this.key.append(el('div', '', 'Chance of ranking top 5'), bar, ends);

    this.tip = el('div', 'sv-tip sv-hidden');
    this.root.append(style, this.card, this.back, this.infoBtn, this.info, this.key, this.tip);
    container.append(this.root);
  }

  /** Show the seat-view card. `stats` null = ranking not ready or seat not rankable. */
  showSeat(info: SeatCardInfo): void {
    const doc = this.root.ownerDocument;
    const el = (tag: string, cls = '', text = '') => {
      const e = doc.createElement(tag);
      if (cls) e.className = cls;
      if (text) e.textContent = text;
      return e;
    };
    this.card.replaceChildren();
    const top = el('div', 'sv-card-top');
    top.append(el('span', 'sv-seat', info.title));
    if (info.className !== undefined) {
      const cls = el('span', 'sv-class');
      const dot = el('span', 'sv-dot');
      if (info.swatch) dot.style.background = info.swatch;
      cls.append(dot, classLine({ name: info.className, ...(info.price !== undefined ? { price: info.price } : {}) }));
      top.append(cls);
    }
    this.card.append(top);
    if (info.stats) {
      const grid = el('div', 'sv-metrics');
      for (const m of metricRows(info.stats)) {
        const cell = el('div', 'sv-metric');
        cell.title = `${m.title}. Estimated: middle value, then the 10–90% range over plausible hall sizes.`;
        cell.append(el('span', 'k', m.label), el('span', 'v', m.value), el('span', 'r', m.range));
        grid.append(cell);
      }
      this.card.append(grid);
      if (info.frontTaken) this.card.append(el('div', 'sv-note', 'The seat in front of you is taken; heads are shown in the rows ahead.'));
    } else {
      this.card.append(el('div', 'sv-wait', 'Working out the view from this seat…'));
    }
    this.card.classList.remove('sv-hidden');
    this.back.classList.remove('sv-hidden');
  }

  /** Small label next to the pointer: seat, then class/price or status. Keeps inside the view. */
  showTip(x: number, y: number, title: string, sub: string): void {
    const doc = this.root.ownerDocument;
    const b = doc.createElement('b');
    b.textContent = title;
    const s = doc.createElement('span');
    s.textContent = ` · ${sub}`;
    this.tip.replaceChildren(b, s);
    this.tip.classList.remove('sv-hidden');
    const w = this.tip.offsetWidth;
    const maxX = this.root.clientWidth - w - 16;
    this.tip.style.left = `${Math.max(4, Math.min(x, maxX))}px`;
    this.tip.style.top = `${y}px`;
  }

  hideTip(): void {
    this.tip.classList.add('sv-hidden');
  }

  hideSeat(): void {
    this.card.classList.add('sv-hidden');
    this.back.classList.add('sv-hidden');
  }

  showHeatKey(on: boolean): void {
    this.key.classList.toggle('sv-hidden', !on);
  }

  dispose(): void {
    this.root.remove();
  }
}
