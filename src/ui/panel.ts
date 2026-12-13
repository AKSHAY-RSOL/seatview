// The SeatView side panel: header, 3D view, controls and ranked lists. Independent of the
// chrome.* APIs: the extension (src/extension/sidepanel) and the demo page feed it layouts
// and receive highlight requests through PanelHost.

import type { RankOptions, RankResult } from '../core/ranking.ts';
import type { CanonicalLayout } from '../core/schema.ts';
import { FEATURE_KEYS, PRESETS } from '../core/scoring.ts';
import type { RankResponse } from '../extension/worker/protocol.ts';
import { type SeatClass, classLabel, classLine, formatPrice, nameReadable, seatClasses } from '../render/classes.ts';
import { confidenceChip } from '../render/hud-text.ts';
import { SeatViewRenderer } from '../render/renderer.ts';
import { buildShareUrl } from '../share/codec.ts';
import { PRIVACY_URL, REPO_URL, REPORT_BUG_URL, reportCinemaUrl } from './links.ts';
import { blockLabel, clockText, dateTimeText, freeText, percent, readQuality, seatLabel } from './format.ts';
import { PANEL_CSS } from './panel-css.ts';
import { DEFAULT_SETTINGS, MAX_GROUP, PRESET_LABELS, PRESET_NAMES, type Settings, type SettingsStore, WEIGHT_LABELS, WEIGHT_MAX, sanitizeSettings } from './settings.ts';

export const TOP_SEATS_SHOWN = 10;
export const TOP_BLOCKS_SHOWN = 3;
/** Wait this long after a control changes before re-ranking (sliders fire continuously). */
const RERANK_DEBOUNCE_MS = 150;
/** How long the Share button shows "Link copied". */
const SHARE_FEEDBACK_MS = 2500;

export interface PanelHost {
  store: SettingsStore;
  /** Outline these seats on the BookMyShow page (never click them). */
  highlight(seatIds: string[]): void;
  answerScreenSide(side: 'top' | 'bottom'): void;
  /** Optional debug action: save what the page shows as a fixture. */
  saveSnapshot?: () => void;
  /** "live" (following a BookMyShow tab) or "snapshot" (a shared link). Default live. */
  mode?: 'live' | 'snapshot';
  /** Viewer page address; when set, a "Share" button makes links to it. */
  shareBase?: string;
  /** Header title when the layout has no venue name. */
  title?: string;
}

export type PanelState =
  | { kind: 'not-bms' }
  | { kind: 'connecting' }
  | { kind: 'reload' }
  | { kind: 'waiting' }
  | { kind: 'screen-side' }
  | { kind: 'no-seats' }
  | { kind: 'error'; message: string }
  | { kind: 'message'; title: string; text: string }
  | { kind: 'ready' };

const ICONS = {
  seats: '<svg width="36" height="36" viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M7 7h22" stroke-linecap="round"/><rect x="6" y="14" width="6" height="5" rx="1.5"/><rect x="15" y="14" width="6" height="5" rx="1.5"/><rect x="24" y="14" width="6" height="5" rx="1.5"/><rect x="6" y="23" width="6" height="5" rx="1.5"/><rect x="15" y="23" width="6" height="5" rx="1.5"/><rect x="24" y="23" width="6" height="5" rx="1.5"/></svg>',
  screen: '<svg width="36" height="36" viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M6 9c8-2.5 16-2.5 24 0" stroke-linecap="round"/><path d="M18 14v14M13 23l5 5 5-5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  reload: '<svg width="36" height="36" viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M27 18a9 9 0 1 1-2.6-6.4M27 9v5h-5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

export class PanelApp {
  readonly renderer: SeatViewRenderer;
  private readonly doc: Document;
  private readonly root: HTMLDivElement;
  private readonly els: Record<'venue' | 'meta' | 'stage' | 'body' | 'state' | 'presets' | 'group' | 'groupOut' | 'groupDec' | 'groupInc' | 'chips' | 'heat' | 'fromPage' | 'blockSeg' | 'weights' | 'results' | 'foot' | 'note' | 'stats' | 'groupHint' | 'share' | 'banner' | 'readNote', HTMLElement>;
  private settings: Settings = DEFAULT_SETTINGS;
  private layout: CanonicalLayout | null = null;
  private classes: SeatClass[] = [];
  /** Classes the user switched off (per show, not saved). */
  private hiddenClasses = new Set<string>();
  private rank: RankResult | null = null;
  private ranking = false;
  private active: string[] = [];
  private worker: Worker;
  private reqId = 0;
  private rerankTimer = 0;
  private state: PanelState = { kind: 'connecting' };
  /** Ticket count read from the BookMyShow page, if any. */
  private pageTickets: number | null = null;
  private warnings: string[] = [];
  private lastRankMs: number | null = null;

  constructor(
    mount: HTMLElement,
    private readonly host: PanelHost,
  ) {
    this.doc = mount.ownerDocument;
    const style = this.doc.createElement('style');
    style.textContent = PANEL_CSS;
    this.root = this.doc.createElement('div');
    this.root.className = 'svp';
    this.root.innerHTML = `
      <header class="svp-head" data-el="head">
        <div class="svp-head-text">
          <div class="svp-venue" data-el="venue">SeatView 3D</div>
          <div class="svp-meta" data-el="meta"></div>
        </div>
        <button type="button" class="svp-btn svp-share" data-el="share" hidden title="Copy a link to this hall and your chosen seats">Share</button>
      </header>
      <div class="svp-banner" data-el="banner" role="note" hidden></div>
      <div class="svp-stage" data-el="stage"></div>
      <div class="svp-body" data-el="body">
        <section class="svp-section">
          <div class="svp-field">
            <div class="svp-label" id="svp-prio">Prioritise</div>
            <div class="svp-seg" role="group" aria-labelledby="svp-prio" data-el="presets"></div>
          </div>
          <div class="svp-field svp-row" data-el="group">
            <div>
              <div class="svp-label">Seats together</div>
              <div class="svp-hint" data-el="groupHint"></div>
            </div>
            <div class="svp-stepper">
              <button type="button" aria-label="Fewer seats" data-el="groupDec">−</button>
              <output data-el="groupOut" aria-live="polite">1</output>
              <button type="button" aria-label="More seats" data-el="groupInc">+</button>
            </div>
          </div>
          <div class="svp-field">
            <div class="svp-label" id="svp-cls">Classes</div>
            <div class="svp-chips" role="group" aria-labelledby="svp-cls" data-el="chips"></div>
          </div>
          <div class="svp-field">
            <label class="svp-switch" title="Colour seats by how often they come out on top"><input type="checkbox" role="switch" data-el="heat" /> Suggested seats</label>
          </div>
        </section>
        <div class="svp-note" data-el="note" role="status" hidden></div>
        <div class="svp-note svp-note-quiet" data-el="readNote" hidden></div>
        <details class="svp-nerd" data-el="nerd">
          <summary>Stats for nerds</summary>
          <div class="svp-nerd-body">
            <section class="svp-results" data-el="results" aria-live="polite"></section>
            <div class="svp-field svp-row">
              <label class="svp-switch" title="Use the number of tickets you chose on BookMyShow"><input type="checkbox" role="switch" data-el="fromPage" /> Match BookMyShow tickets</label>
            </div>
            <div class="svp-field svp-row">
              <span class="svp-label">Rate a group by</span>
              <div class="svp-seg small" role="group" data-el="blockSeg">
                <button type="button" data-mode="min" title="The group is as good as its weakest seat">Weakest seat</button>
                <button type="button" data-mode="mean" title="Average over the group's seats">Average</button>
              </div>
            </div>
            <div class="svp-field">
              <div class="svp-label">Weights</div>
              <div class="svp-weights" data-el="weights"></div>
            </div>
            <div class="svp-field">
              <div class="svp-label">This hall</div>
              <dl class="svp-stats" data-el="stats"></dl>
            </div>
            <div class="svp-field" data-el="foot"></div>
          </div>
        </details>
      </div>
      <div class="svp-state" data-el="state" hidden></div>`;
    const q = (name: string) => this.root.querySelector<HTMLElement>(`[data-el="${name}"]`)!;
    this.els = Object.fromEntries(
      ['venue', 'meta', 'stage', 'body', 'state', 'presets', 'group', 'groupOut', 'groupDec', 'groupInc', 'chips', 'heat', 'fromPage', 'blockSeg', 'weights', 'results', 'foot', 'note', 'stats', 'groupHint', 'share', 'banner', 'readNote'].map((n) => [n, q(n)]),
    ) as PanelApp['els'];
    mount.replaceChildren(style, this.root);

    this.renderer = new SeatViewRenderer({
      container: this.els.stage,
      onSeatPick: (id) => this.select([id], false),
      onExitPov: () => this.markActive([]),
    });
    this.worker = new Worker(new URL('../extension/worker/ranking.worker.ts', import.meta.url), { type: 'module' });
    this.worker.addEventListener('message', (e: MessageEvent<RankResponse>) => this.onRanked(e.data));
    this.buildControls();
    this.buildFooter();
    if (host.shareBase) this.els.share.addEventListener('click', () => void this.share());
    this.setState({ kind: 'connecting' });
  }

  /** Load saved settings. Call once after construction. */
  async init(): Promise<void> {
    try {
      this.settings = sanitizeSettings(await this.host.store.load());
    } catch {
      this.settings = sanitizeSettings(null);
    }
    this.syncControls();
    this.renderer.setHeatmap(this.settings.heat);
  }

  setState(state: PanelState): void {
    this.state = state;
    const ready = state.kind === 'ready';
    this.els.stage.hidden = !ready;
    this.els.body.hidden = !ready;
    this.els.state.hidden = ready;
    if (!ready) this.renderState(state);
    if (!ready && state.kind !== 'screen-side') this.setHeader(null);
  }

  /** Seats together actually used: BookMyShow's ticket count when known and wanted. */
  get groupSize(): number {
    return this.settings.groupFromPage && this.pageTickets ? this.pageTickets : this.settings.groupSize;
  }

  /** A new or changed layout from the page, with what else the page shows. */
  setLayout(layout: CanonicalLayout, extra: { tickets?: number | null; warnings?: string[] } = {}): void {
    const ticketsChanged = (extra.tickets ?? null) !== this.pageTickets;
    this.pageTickets = extra.tickets ?? null;
    this.warnings = extra.warnings ?? [];
    if (ticketsChanged) this.syncControls();
    const newShow = !this.layout || this.layout.venueName !== layout.venueName || this.layout.seats.length !== layout.seats.length || this.layout.gridRows !== layout.gridRows;
    this.layout = layout;
    this.classes = seatClasses(layout);
    if (newShow) this.hiddenClasses.clear();
    for (const name of [...this.hiddenClasses]) if (!this.classes.some((c) => c.name === name)) this.hiddenClasses.delete(name);
    this.setHeader(layout);
    this.renderChips();
    this.renderer.setLayout(layout, null);
    if (this.state.kind !== 'ready') this.setState({ kind: 'ready' });
    // Seats the user had picked that are no longer bookable drop out of the selection.
    this.active = this.active.filter((id) => layout.seats.some((s) => s.id === id && (s.status === 'available' || s.status === 'selected')));
    this.renderStats();
    this.renderReadNotice();
    this.requestRank(0);
  }

  /** A notice under the header (e.g. "captured at …, may have changed"); null hides it. */
  setBanner(text: string | null): void {
    this.els.banner.hidden = !text;
    this.els.banner.textContent = text ?? '';
  }

  /** Apply settings from outside (a shared link's preset and group size). Not saved. */
  applySettings(patch: Partial<Settings>): void {
    this.settings = { ...this.settings, ...patch };
    this.syncControls();
    this.renderer.setHeatmap(this.settings.heat);
    this.requestRank(0);
  }

  /** Copy a share link for the current hall, selection and preset. */
  private async share(): Promise<void> {
    if (!this.layout || !this.host.shareBase) return;
    const btn = this.els.share as HTMLButtonElement;
    const s = this.settings;
    try {
      const { url } = await buildShareUrl(this.host.shareBase, this.layout, {
        seatIds: this.active,
        preset: s.preset,
        ...(s.preset === 'custom' ? { weights: s.weights } : {}),
        groupSize: this.groupSize,
      });
      try {
        await navigator.clipboard.writeText(url);
        btn.textContent = 'Link copied';
      } catch {
        this.showLink(url);
        btn.textContent = 'Copy below';
      }
    } catch (err) {
      btn.textContent = 'Share failed';
      console.warn('[SeatView] share failed', err);
    }
    window.setTimeout(() => (btn.textContent = 'Share'), SHARE_FEEDBACK_MS);
  }

  /** Clipboard refused: show the link in a field the user can copy from. */
  private showLink(url: string): void {
    const n = this.els.note;
    n.hidden = false;
    n.className = 'svp-note svp-note-link';
    n.replaceChildren();
    const input = this.doc.createElement('input');
    input.readOnly = true;
    input.value = url;
    input.setAttribute('aria-label', 'Share link');
    n.append('Copy this link:', input);
    input.focus();
    input.select();
  }

  /** How many of the seats asked to be outlined on BookMyShow could be shown there. */
  setHighlightStatus(shown: number, total: number): void {
    const n = this.els.note;
    n.className = 'svp-note';
    if (total === 0 || shown === total) {
      n.hidden = true;
      return;
    }
    n.hidden = false;
    n.textContent =
      shown === 0
        ? "That seat isn't in the part of BookMyShow's map you can see right now, so it isn't outlined there. Scroll or drag the map to it."
        : `Only ${shown} of ${total} seats are in the visible part of BookMyShow's map; the rest aren't outlined.`;
  }

  dispose(): void {
    this.worker.terminate();
    this.renderer.dispose();
    window.clearTimeout(this.rerankTimer);
  }

  // ---- ranking -------------------------------------------------------------------------

  private rankOptions(): RankOptions {
    const areas = this.hiddenClasses.size ? this.classes.filter((c) => !this.hiddenClasses.has(c.name)).map((c) => c.name) : undefined;
    return {
      weights: this.settings.weights,
      groupSize: this.groupSize,
      blockMode: this.settings.blockMode,
      ...(areas ? { areas } : {}),
    };
  }

  private requestRank(delay = RERANK_DEBOUNCE_MS): void {
    window.clearTimeout(this.rerankTimer);
    this.rerankTimer = window.setTimeout(() => {
      if (!this.layout) return;
      this.ranking = true;
      this.renderBusy();
      this.worker.postMessage({ id: ++this.reqId, layout: this.layout, options: this.rankOptions() });
    }, delay);
  }

  private onRanked(res: RankResponse): void {
    if (res.id !== this.reqId) return; // a newer request is on its way
    this.ranking = false;
    if (!res.ok) {
      this.rank = null;
      this.renderResults(res.error);
      return;
    }
    this.rank = res.result;
    this.renderer.setRanking(res.result);
    this.lastRankMs = res.elapsedMs;
    this.renderResults();
    this.renderStats();
    this.root.dataset.rankMs = String(Math.round(res.elapsedMs));
    this.root.dispatchEvent(new CustomEvent('svp-ranked', { bubbles: true, detail: res }));
  }

  // ---- selection -----------------------------------------------------------------------

  /** Show a seat (or the middle of a block) in 3D and outline it on BookMyShow. */
  select(ids: string[], fly = true): void {
    if (!ids.length) return;
    this.markActive(ids);
    if (fly) this.renderer.enterPov(ids[Math.floor((ids.length - 1) / 2)]!);
    this.host.highlight(ids);
  }

  private markActive(ids: string[]): void {
    this.active = ids;
    const key = ids.join(',');
    for (const b of this.els.results.querySelectorAll<HTMLElement>('.svp-item')) b.setAttribute('aria-current', String(b.dataset.ids === key));
  }

  // ---- controls ------------------------------------------------------------------------

  private update(patch: Partial<Settings>, rerank = true): void {
    this.settings = { ...this.settings, ...patch };
    this.syncControls();
    void this.host.store.save(this.settings).catch(() => {});
    if (rerank) this.requestRank();
  }

  private buildControls(): void {
    const { presets, groupDec, groupInc, heat, blockSeg, weights, fromPage } = this.els;
    fromPage.addEventListener('change', () => this.update({ groupFromPage: (fromPage as HTMLInputElement).checked }));
    for (const name of PRESET_NAMES) {
      const b = this.doc.createElement('button');
      b.type = 'button';
      b.dataset.preset = name;
      b.textContent = PRESET_LABELS[name];
      b.addEventListener('click', () => this.update({ preset: name, weights: { ...PRESETS[name] } }));
      presets.append(b);
    }
    // Using the stepper means "my own number", so it switches off matching BookMyShow.
    groupDec.addEventListener('click', () => this.update({ groupFromPage: false, groupSize: Math.max(1, this.groupSize - 1) }));
    groupInc.addEventListener('click', () => this.update({ groupFromPage: false, groupSize: Math.min(MAX_GROUP, this.groupSize + 1) }));
    heat.addEventListener('change', () => {
      this.update({ heat: (heat as HTMLInputElement).checked }, false);
      this.renderer.setHeatmap(this.settings.heat);
    });
    for (const b of blockSeg.querySelectorAll<HTMLButtonElement>('button')) {
      b.addEventListener('click', () => this.update({ blockMode: b.dataset.mode as Settings['blockMode'] }));
    }
    for (const k of FEATURE_KEYS) {
      const id = `svp-w-${k}`;
      const label = this.doc.createElement('label');
      label.htmlFor = id;
      label.textContent = WEIGHT_LABELS[k].label;
      label.title = WEIGHT_LABELS[k].hint;
      const input = this.doc.createElement('input');
      input.type = 'range';
      input.id = id;
      input.min = '0';
      input.max = String(WEIGHT_MAX);
      input.step = '1';
      input.dataset.key = k;
      const out = this.doc.createElement('output');
      out.htmlFor.add(id);
      input.addEventListener('input', () => this.update({ preset: 'custom', weights: { ...this.settings.weights, [k]: Number(input.value) } }));
      weights.append(label, input, out);
    }
  }

  private syncControls(): void {
    const s = this.settings;
    for (const b of this.els.presets.querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-pressed', String(b.dataset.preset === s.preset));
    const k = this.groupSize;
    this.els.groupOut.textContent = String(k);
    (this.els.groupDec as HTMLButtonElement).disabled = k <= 1;
    (this.els.groupInc as HTMLButtonElement).disabled = k >= MAX_GROUP;
    (this.els.heat as HTMLInputElement).checked = s.heat;
    const fp = this.els.fromPage as HTMLInputElement;
    fp.checked = s.groupFromPage;
    this.renderGroupHint();
    fp.parentElement!.title = this.pageTickets
      ? `BookMyShow shows ${this.pageTickets} ticket${this.pageTickets > 1 ? 's' : ''}`
      : "SeatView couldn't find the ticket count on this BookMyShow page";
    for (const b of this.els.blockSeg.querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-pressed', String(b.dataset.mode === s.blockMode));
    for (const input of this.els.weights.querySelectorAll<HTMLInputElement>('input')) {
      const v = s.weights[input.dataset.key as keyof Settings['weights']];
      input.value = String(v);
      (input.nextElementSibling as HTMLOutputElement).textContent = String(v);
    }
  }

  private renderChips(): void {
    const chips = this.els.chips;
    chips.replaceChildren();
    for (const c of this.classes) {
      const b = this.doc.createElement('button');
      b.type = 'button';
      b.className = 'svp-chip';
      b.setAttribute('aria-pressed', String(!this.hiddenClasses.has(c.name)));
      b.title = this.classes.length > 1 ? 'Include or leave out this class' : 'The only class in this hall';
      const sw = this.doc.createElement('span');
      sw.className = 'sw';
      sw.style.background = c.colour.swatch;
      const pr = this.doc.createElement('span');
      pr.className = 'pr';
      if (!nameReadable(c.name)) b.title = `Class name not fully read from BookMyShow${c.name ? ` (read as "${c.name}")` : ''}`;
      if (nameReadable(c.name) || c.price === undefined) pr.textContent = c.price !== undefined ? formatPrice(c.price) : 'price not read';
      b.append(sw, classLabel(c));
      if (pr.textContent) b.append(pr);
      b.addEventListener('click', () => {
        if (this.hiddenClasses.has(c.name)) this.hiddenClasses.delete(c.name);
        else if (this.hiddenClasses.size < this.classes.length - 1) this.hiddenClasses.add(c.name); // keep at least one
        this.renderChips();
        this.requestRank();
      });
      chips.append(b);
    }
  }

  // ---- rendering -----------------------------------------------------------------------

  private setHeader(layout: CanonicalLayout | null): void {
    const { venue, meta } = this.els;
    venue.textContent = layout?.venueName ?? this.host.title ?? 'SeatView 3D';
    meta.replaceChildren();
    this.els.share.hidden = !layout || !this.host.shareBase;
    if (!layout) return;
    const live = this.doc.createElement('span');
    if (this.host.mode === 'snapshot') {
      live.className = 'svp-snap';
      live.textContent = `Snapshot · ${dateTimeText(layout.capturedAt)}`;
      live.title = 'A saved copy of the seat map; it does not update';
    } else {
      live.className = 'svp-live';
      live.textContent = `Live · ${clockText(layout.capturedAt)}`;
      live.title = 'Updates as seats change on BookMyShow';
    }
    meta.append(live);
    for (const tag of layout.formatTags) {
      const t = this.doc.createElement('span');
      t.className = 'svp-fmt';
      t.textContent = tag;
      meta.append(t);
    }
    const free = this.doc.createElement('span');
    free.textContent = freeText(layout);
    meta.append(free);
  }

  private renderBusy(): void {
    const busy = this.els.results.querySelector('.svp-busy');
    if (busy) busy.textContent = this.ranking ? 'Updating…' : '';
    else if (!this.rank) this.renderResults();
  }

  private classOf(areaName: string): SeatClass | undefined {
    return this.classes.find((c) => c.name === areaName);
  }

  private renderResults(error?: string): void {
    const R = this.els.results;
    R.replaceChildren();
    const layout = this.layout;
    const heading = (title: string, hint: string, busy = false) => {
      const h = this.doc.createElement('div');
      h.className = 'svp-h';
      const h2 = this.doc.createElement('h2');
      h2.textContent = title;
      const right = this.doc.createElement('span');
      right.className = busy ? 'svp-busy' : 'hint';
      right.textContent = busy ? (this.ranking ? 'Updating…' : '') : hint;
      if (!busy) right.title = hint;
      h.append(h2, right);
      return h;
    };
    if (error) {
      R.append(heading('Best seats', '', true), this.emptyLine(`Couldn't rank this hall: ${error}`));
      return;
    }
    if (!layout || !this.rank) {
      R.append(heading('Best seats', '', true), this.emptyLine('Ranking seats…'));
      return;
    }
    const rank = this.rank;
    const k = this.groupSize;
    const fromPage = this.settings.groupFromPage && this.pageTickets === k;

    const seatsSection = (title: string, busy: boolean) => {
      R.append(heading(title, '', busy));
      const head2 = this.doc.createElement('div');
      head2.className = 'svp-h svp-cols';
      head2.innerHTML = '<span class="hint">Seat</span><span class="hint" title="Share of plausible hall sizes in which the seat ranks in the top 5">Top-5 odds</span>';
      if (rank.seats.length) R.append(head2);
      const list = this.doc.createElement('ol');
      list.className = 'svp-list';
      rank.seats.slice(0, TOP_SEATS_SHOWN).forEach((st, i) => {
        const seat = layout.seats[st.index]!;
        list.append(this.item(i + 1, [seat.id], seatLabel(seat), seat.areaName, seat.price, st.pTop5, null, confidenceChip(st).title));
      });
      if (!rank.seats.length) R.append(this.emptyLine('No free seats in the chosen classes.'));
      else R.append(list);
    };

    if (k > 1) {
      // Booking for a group: the groups come first.
      R.append(heading(`Best ${k} seats together`, fromPage ? `${k} tickets on BookMyShow` : '', false));
      const blocks = rank.blocks.slice(0, TOP_BLOCKS_SHOWN);
      if (!blocks.length) R.append(this.emptyLine(`No ${k} free seats side by side in the chosen classes.`));
      else {
        const head2 = this.doc.createElement('div');
        head2.className = 'svp-h svp-cols';
        head2.innerHTML = '<span class="hint">Seats</span><span class="hint" title="Share of plausible hall sizes in which this group is the best">Best-group odds</span>';
        R.append(head2);
      }
      const bl = this.doc.createElement('ol');
      bl.className = 'svp-list';
      blocks.forEach((b, i) => {
        const seats = b.ids.map((id) => layout.seats.find((s) => s.id === id)!).filter(Boolean);
        const first = seats[0]!;
        const odds = `Best group in ${percent(b.pTopBlock)} of plausible hall sizes`;
        bl.append(this.item(i + 1, b.ids, blockLabel(seats), first.areaName, first.price, b.pTopBlock, null, odds, b.leavesOrphan));
      });
      R.append(bl);
      seatsSection('Best single seats', false);
    } else {
      seatsSection('Best seats', true);
    }
    this.markActive(this.active);
  }

  private emptyLine(text: string): HTMLElement {
    const p = this.doc.createElement('div');
    p.className = 'svp-empty-list';
    p.textContent = text;
    return p;
  }

  private item(
    n: number,
    ids: string[],
    label: string,
    areaName: string,
    price: number | undefined,
    p: number,
    tag: { text: string; cls: string; title: string } | null,
    oddsTitle: string,
    orphan = false,
  ): HTMLElement {
    const li = this.doc.createElement('li');
    const b = this.doc.createElement('button');
    b.type = 'button';
    b.className = 'svp-item';
    b.dataset.ids = ids.join(',');
    const rank = this.doc.createElement('span');
    rank.className = 'svp-rank';
    rank.textContent = String(n);
    const main = this.doc.createElement('span');
    const seat = this.doc.createElement('div');
    seat.className = 'svp-seat';
    seat.textContent = label;
    const sub = this.doc.createElement('div');
    sub.className = 'svp-sub';
    const cls = this.classOf(areaName);
    const sw = this.doc.createElement('span');
    sw.className = 'sw';
    if (cls) sw.style.background = cls.colour.swatch;
    const pr = price ?? cls?.price;
    sub.append(sw, `${classLine({ name: areaName, ...(pr !== undefined ? { price: pr } : {}) })}${pr !== undefined && ids.length > 1 ? ' each' : ''}`);
    if (orphan) {
      const o = this.doc.createElement('span');
      o.className = 'orphan';
      o.textContent = '· leaves 1 seat alone';
      o.title = 'Booking this group would leave a single free seat stranded in the row';
      sub.append(o);
    }
    main.append(seat, sub);
    const odds = this.doc.createElement('span');
    odds.className = `svp-odds${tag?.cls === 'good' ? ' good' : ''}`;
    odds.title = oddsTitle;
    const top = this.doc.createElement('span');
    top.className = 'top';
    if (tag) {
      const t = this.doc.createElement('span');
      t.className = `svp-tag ${tag.cls}`;
      t.textContent = tag.text;
      top.append(t);
    }
    const pct = this.doc.createElement('span');
    pct.className = 'pct';
    pct.textContent = percent(p);
    top.append(pct);
    const bar = this.doc.createElement('span');
    bar.className = 'bar';
    const fill = this.doc.createElement('i');
    fill.style.width = `${Math.round(Math.min(1, Math.max(0, p)) * 100)}%`;
    bar.append(fill);
    odds.append(top, bar);
    b.append(rank, main, odds);
    b.addEventListener('click', () => this.select(ids));
    li.append(b);
    return li;
  }

  private buildFooter(): void {
    const f = this.els.foot;
    f.className = 'svp-field svp-foot';
    f.textContent = "BookMyShow's seat map isn't drawn to scale, so SeatView tries 512 plausible hall sizes. Odds are the share of those in which a seat comes out on top. ";
    if (this.host.saveSnapshot) {
      const b = this.doc.createElement('button');
      b.type = 'button';
      b.className = 'svp-link';
      b.textContent = 'Save debug snapshot';
      b.title = 'Download what this page shows about the seat map, for testing SeatView';
      b.addEventListener('click', () => this.host.saveSnapshot?.());
      f.append(b, ' · ');
    }
    f.append(this.link('Report a problem', REPORT_BUG_URL), ' · ', this.link('Privacy', PRIVACY_URL), ' · ', this.link('Source', REPO_URL));
  }

  /** Opens in a new tab (the user's own navigation; no request from SeatView). */
  private link(text: string, href: string): HTMLAnchorElement {
    const a = this.doc.createElement('a');
    a.className = 'svp-link';
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = text;
    return a;
  }

  /** "Help add this cinema" actions for when a seat map couldn't be (fully) read. */
  private reportActions(): HTMLElement {
    const actions = this.doc.createElement('div');
    actions.className = 'svp-actions';
    if (this.host.saveSnapshot) {
      const b = this.doc.createElement('button');
      b.type = 'button';
      b.className = 'svp-btn';
      b.textContent = 'Save snapshot';
      b.title = 'Download what this page shows about the seat map, to attach to the report';
      b.addEventListener('click', () => this.host.saveSnapshot?.());
      actions.append(b);
    }
    const a = this.link('Report this cinema', reportCinemaUrl(this.layout?.venueName));
    a.className = 'svp-btn primary';
    actions.append(a);
    return actions;
  }

  /** Main-view notice when some labels at this cinema couldn't be read (never guessed). */
  private renderReadNotice(): void {
    const n = this.els.readNote;
    const l = this.layout;
    const q = l ? readQuality(l) : null;
    if (!q || q.ok) {
      n.hidden = true;
      return;
    }
    n.hidden = false;
    n.replaceChildren(`SeatView couldn't read every ${q.parts.join(' and ')} at this cinema yet, so ${q.parts.length > 1 ? 'they show' : 'it shows'} as "?". `);
    n.append(this.link('Help add this cinema', reportCinemaUrl(l?.venueName)));
  }

  /** Under "Seats together": where the number comes from, and a way back to BookMyShow's. */
  private renderGroupHint(): void {
    const h = this.els.groupHint;
    h.replaceChildren();
    const t = this.pageTickets;
    if (this.settings.groupFromPage && t) {
      h.textContent = `Your ${t} ticket${t > 1 ? 's' : ''} on BookMyShow`;
      return;
    }
    if (!t) {
      h.textContent = 'Set here';
      return;
    }
    const b = this.doc.createElement('button');
    b.type = 'button';
    b.className = 'svp-link';
    b.textContent = `Use BookMyShow's ${t}`;
    b.addEventListener('click', () => this.update({ groupFromPage: true }));
    h.append('Set by you · ', b);
  }

  /** "This hall" facts for the nerd section: what was read and how the ranking ran. */
  private renderStats(): void {
    const dl = this.els.stats;
    dl.replaceChildren();
    const l = this.layout;
    if (!l) return;
    const confs = l.seats.flatMap((s) => (s.readConfidence !== undefined ? [s.readConfidence] : []));
    const rows: [string, string][] = [
      ['Seats read', `${l.seats.length} in ${l.gridRows} rows`],
      ['Free', freeText(l)],
      ['Classes as read', this.classes.map((c) => `${c.name || '(none)'}${c.price !== undefined ? ` ${formatPrice(c.price)}` : ''}`).join(', ') || '—'],
      ['Screen side', `${l.screenSide.value} of the map (${l.screenSide.source === 'bms' ? 'drawn on BookMyShow' : 'your answer'})`],
      ['Lowest read confidence', confs.length ? Math.min(...confs).toFixed(2) : 'not in this snapshot'],
      ['Tickets on BookMyShow', this.pageTickets ? String(this.pageTickets) : 'not found'],
      ['Ranking', this.rank ? `${this.rank.samples} hall sizes, seed ${this.rank.seed}${this.lastRankMs !== null ? `, ${Math.round(this.lastRankMs)} ms` : ''}` : '…'],
      ['Read', clockText(l.capturedAt)],
      ...this.warnings.map((w, i): [string, string] => [i === 0 ? 'Parser notes' : '', w]),
    ];
    for (const [k, v] of rows) {
      const dt = this.doc.createElement('dt');
      dt.textContent = k;
      const dd = this.doc.createElement('dd');
      dd.textContent = v;
      dl.append(dt, dd);
    }
  }


  private renderState(state: PanelState): void {
    const S = this.els.state;
    S.replaceChildren();
    const icon = (svg: string) => {
      const d = this.doc.createElement('div');
      d.innerHTML = svg;
      return d.firstElementChild!;
    };
    const text = (tag: 'h2' | 'p', t: string) => {
      const e = this.doc.createElement(tag);
      e.textContent = t;
      return e;
    };
    switch (state.kind) {
      case 'connecting': {
        const sp = this.doc.createElement('div');
        sp.className = 'svp-spinner';
        S.append(sp, text('p', 'Reading the seat map…'));
        break;
      }
      case 'not-bms':
        S.append(icon(ICONS.seats), text('h2', 'Open a show on BookMyShow'), text('p', 'Pick a showtime and go to seat selection. SeatView will show the hall in 3D here.'));
        break;
      case 'waiting':
        S.append(icon(ICONS.seats), text('h2', 'Waiting for the seat map'), text('p', 'Choose a showtime and the number of tickets. The seat map appears here once BookMyShow shows it.'));
        break;
      case 'reload':
        S.append(icon(ICONS.reload), text('h2', 'Reload the BookMyShow tab'), text('p', 'SeatView was installed or updated after this tab was opened. Reload it to connect.'));
        break;
      case 'no-seats':
        S.append(
          icon(ICONS.seats),
          text('h2', "This cinema's map isn't supported yet"),
          text('p', "The seat map is on screen, but SeatView couldn't find seats in it. Scroll the whole map into view; if that doesn't help, save a snapshot and report the cinema so support can be added."),
          this.reportActions(),
        );
        break;
      case 'error':
        S.append(icon(ICONS.reload), text('h2', 'Something went wrong'), text('p', state.message), this.reportActions());
        break;
      case 'message':
        S.append(icon(ICONS.seats), text('h2', state.title), text('p', state.text));
        break;
      case 'screen-side': {
        S.append(icon(ICONS.screen), text('h2', 'Which side is the screen on?'), text('p', "SeatView couldn't find the screen marker on BookMyShow's map. Look at the map: is the screen drawn at the top or the bottom?"));
        const actions = this.doc.createElement('div');
        actions.className = 'svp-actions';
        for (const side of ['top', 'bottom'] as const) {
          const b = this.doc.createElement('button');
          b.type = 'button';
          b.className = 'svp-btn';
          b.textContent = side === 'top' ? 'Top of the map' : 'Bottom of the map';
          b.addEventListener('click', () => {
            this.setState({ kind: 'connecting' });
            this.host.answerScreenSide(side);
          });
          actions.append(b);
        }
        S.append(actions);
        break;
      }
      case 'ready':
        break;
    }
  }
}
