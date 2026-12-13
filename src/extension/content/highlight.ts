// Seat highlight on the BookMyShow page: our own outline boxes drawn over the canvas
// (pointer-events: none) and scrolled into view. Never clicks anything (docs/RULES.md rule 2).
//
// An outline is drawn only where it is certainly right: the seat must be inside the part
// of the canvas that is visible (BookMyShow can clip the map inside a narrower box), and
// the layout must be fresh (outlines hide while the map is moved, zoomed or resized, and
// come back after the next read).
import type { MapBox } from '../../core/schema.ts';

/** Outline sits this many CSS px outside the seat's drawn box. */
export const OUTLINE_PAD = 3;

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Located {
  boxes: MapBox[];
  /** Canvas box on screen now (viewport coordinates). */
  canvas: Rect;
  /** Canvas size (CSS px) when the layout was read: mapBox coordinates refer to it. */
  map: { cssW: number; cssH: number };
  /** Part of the viewport where the canvas can be seen (clipped by scrolling boxes). */
  clip: Rect;
}

/** Seat boxes in viewport coordinates, scaled if the canvas has been resized since. */
export function seatRects(l: Pick<Located, 'boxes' | 'canvas' | 'map'>, pad = OUTLINE_PAD): Rect[] {
  const sx = l.canvas.width / l.map.cssW;
  const sy = l.canvas.height / l.map.cssH;
  return l.boxes.map((b) => ({
    left: l.canvas.left + b.x * sx - pad,
    top: l.canvas.top + b.y * sy - pad,
    width: b.w * sx + 2 * pad,
    height: b.h * sy + 2 * pad,
  }));
}

/** A seat counts as visible if its centre is inside the clip rectangle. */
export function isVisibleIn(r: Rect, clip: Rect): boolean {
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  return cx >= clip.left && cx <= clip.left + clip.width && cy >= clip.top && cy <= clip.top + clip.height;
}

export function intersect(a: Rect, b: Rect): Rect {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.left + a.width, b.left + b.width);
  const bottom = Math.min(a.top + a.height, b.top + b.height);
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/** Visible part of `el`: its box clipped by every ancestor that hides overflow. */
export function visibleClip(el: Element): Rect {
  const r = el.getBoundingClientRect();
  let clip: Rect = { left: r.left, top: r.top, width: r.width, height: r.height };
  const win = el.ownerDocument.defaultView!;
  for (let p = el.parentElement; p && p !== el.ownerDocument.body && p !== el.ownerDocument.documentElement; p = p.parentElement) {
    const cs = win.getComputedStyle(p);
    if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
    const pr = p.getBoundingClientRect();
    clip = intersect(clip, { left: pr.left + p.clientLeft, top: pr.top + p.clientTop, width: p.clientWidth, height: p.clientHeight });
  }
  return clip;
}

/** Nearest ancestor of `el` the user could scroll to reveal more of it. */
export function scrollableAncestor(el: Element): HTMLElement | null {
  const win = el.ownerDocument.defaultView!;
  for (let p = el.parentElement; p && p !== el.ownerDocument.body && p !== el.ownerDocument.documentElement; p = p.parentElement) {
    const cs = win.getComputedStyle(p);
    const sx = /(auto|scroll)/.test(cs.overflowX) && p.scrollWidth > p.clientWidth;
    const sy = /(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight;
    if (sx || sy) return p;
  }
  return null;
}

export const HIGHLIGHT_CSS = `
.sv-outline { position:absolute; pointer-events:none; box-sizing:border-box; border:2px solid #2f6bff; border-radius:5px;
  box-shadow:0 0 0 3px rgba(47,107,255,.22); animation:sv-pulse 1.2s ease-out 2; }
@keyframes sv-pulse { 0% { box-shadow:0 0 0 0 rgba(47,107,255,.55); } 100% { box-shadow:0 0 0 10px rgba(47,107,255,0); } }
@media (prefers-reduced-motion: reduce) { .sv-outline { animation:none; } }
`;

/** Draws outlines into `layer` (an absolutely positioned element at the page origin). */
export class Highlighter {
  private ids: string[] = [];
  private stale = false;

  constructor(
    private readonly layer: HTMLElement,
    /** Where the chosen seats are now; null if no seat map is on screen. */
    private readonly locate: (ids: string[]) => (Located & { canvasEl: Element }) | null,
    /** Told how many of the chosen seats could be outlined. */
    private readonly onStatus: (shown: number, total: number) => void,
  ) {}

  get seatIds(): string[] {
    return this.ids;
  }

  /** Outline these seats and bring the first into view (scrolling BookMyShow's map box if
   *  it scrolls, then the page). */
  show(ids: string[]): void {
    this.ids = ids;
    this.stale = false;
    const found = ids.length ? this.locate(ids) : null;
    if (found) {
      const first = seatRects(found)[0];
      const scroller = first && !isVisibleIn(first, found.clip) ? scrollableAncestor(found.canvasEl) : null;
      if (scroller && first) {
        const sr = scroller.getBoundingClientRect();
        scroller.scrollBy({
          left: first.left + first.width / 2 - (sr.left + scroller.clientWidth / 2),
          top: first.top + first.height / 2 - (sr.top + scroller.clientHeight / 2),
          behavior: 'auto',
        });
      }
    }
    this.draw();
    this.layer.firstElementChild?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
  }

  /** The map is moving or being re-read: hide outlines until the next draw(). */
  hideUntilFresh(): void {
    if (!this.ids.length) return;
    this.stale = true;
    this.layer.replaceChildren();
  }

  /** Re-place after a scroll, resize or a new layout (seats may have moved or been sold). */
  draw(fresh = false): void {
    if (fresh) this.stale = false;
    const doc = this.layer.ownerDocument;
    const win = doc.defaultView!;
    const found = this.ids.length && !this.stale ? this.locate(this.ids) : null;
    const rects = found ? seatRects(found).filter((r) => isVisibleIn(r, found.clip)) : [];
    while (this.layer.children.length > rects.length) this.layer.lastElementChild!.remove();
    rects.forEach((r, i) => {
      let el = this.layer.children[i] as HTMLElement | undefined;
      if (!el) {
        el = doc.createElement('div');
        el.className = 'sv-outline';
        this.layer.append(el);
      }
      el.style.cssText = `left:${r.left + win.scrollX}px;top:${r.top + win.scrollY}px;width:${r.width}px;height:${r.height}px;`;
    });
    if (!this.stale) this.onStatus(rects.length, this.ids.length);
  }

  clear(): void {
    this.ids = [];
    this.stale = false;
    this.layer.replaceChildren();
  }
}
