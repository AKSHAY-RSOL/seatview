// Live BookMyShow layout: reads the on-screen seat-map canvas in this tab and re-parses
// whenever it changes. Read-only: never clicks, never touches BookMyShow's drawing code.
//
// A canvas redraw produces no DOM mutation, so change detection is:
//   - a MutationObserver on the page (layers added/removed, legend or show changes),
//   - pointer/keyboard input on the page (seat clicks redraw the map),
//   - a slow poll while someone is watching (seats sold by other people),
// each followed by a cheap pixel hash; the parser runs only when the hash changes.

import bankJson from './glyph-bank.json' with { type: 'json' };
import type { GlyphBank } from './glyphs.ts';
import type { BmsPageInput } from './input.ts';
import { type ParseOptions, type ParseResult, parseBms } from './parse.ts';
import { captureSnapshot } from './probe/capture.ts';
import { isLargeCanvas, overlapArea } from './probe/heuristics.ts';
import { compositeStack } from './probe/pixels.ts';
import { rasterHash } from './raster.ts';

export const LIVE_POLL_MS = 2000;
export const LIVE_DEBOUNCE_MS = 250;
/** Konva redraws shortly after input; wait this long before re-reading. */
export const LIVE_INPUT_DELAY_MS = 300;

const bank = bankJson as GlyphBank;

export interface LiveWatcherDeps {
  /** Read the current page input; null if there is no readable seat map right now. */
  read: () => BmsPageInput | null;
  parse: (input: BmsPageInput) => ParseResult;
  onResult: (result: ParseResult) => void;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

/** Hash-gated refresh logic, separate from the DOM so it can be unit-tested. */
export function createLiveWatcher(deps: LiveWatcherDeps) {
  let lastKey: string | null = null;
  let pending: unknown = null;
  const refreshNow = (): void => {
    pending = null;
    const input = deps.read();
    if (!input) return;
    const key = `${rasterHash(input.canvas.image)}|${input.legend.map((l) => l.text).join(',')}|${input.pageTexts.length}`;
    if (key === lastKey) return;
    lastKey = key;
    deps.onResult(deps.parse(input));
  };
  return {
    refreshNow,
    /** Debounced refresh. */
    schedule(ms = LIVE_DEBOUNCE_MS): void {
      if (pending !== null) deps.clearTimeout(pending);
      pending = deps.setTimeout(refreshNow, ms);
    },
    /** Forget the last hash, so the next refresh always re-parses (e.g. new parse options). */
    invalidate(): void {
      lastKey = null;
    },
    cancel(): void {
      if (pending !== null) deps.clearTimeout(pending);
      pending = null;
    },
  };
}

/** Find the on-screen seat-map canvas stack: the largest group of same-box canvases. */
export function findSeatMapCanvases(doc: Document): { canvases: HTMLCanvasElement[]; box: DOMRect } | null {
  const win = doc.defaultView!;
  const viewport = { x: 0, y: 0, w: win.innerWidth, h: win.innerHeight };
  const stacks: { canvases: HTMLCanvasElement[]; box: DOMRect }[] = [];
  for (const c of Array.from(doc.querySelectorAll('canvas'))) {
    const r = c.getBoundingClientRect();
    const b = { x: r.left, y: r.top, w: r.width, h: r.height };
    if (!isLargeCanvas(b) || overlapArea(b, viewport) === 0) continue;
    const same = stacks.find((s) => Math.abs(s.box.left - r.left) < 2 && Math.abs(s.box.top - r.top) < 2 && Math.abs(s.box.width - r.width) < 2 && Math.abs(s.box.height - r.height) < 2);
    if (same) same.canvases.push(c);
    else stacks.push({ canvases: [c], box: r });
  }
  return stacks.sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height)[0] ?? null;
}

/** Build parser input from the live page. Null if there is no readable seat map. */
export function readLiveInput(doc: Document, excludeRoot: Element | null): BmsPageInput | null {
  const stack = findSeatMapCanvases(doc);
  if (!stack) return null;
  const pixels = compositeStack(doc, stack.canvases);
  if (pixels.status !== 'ok' || !pixels.image) return null;
  const snap = captureSnapshot(doc, { excludeRoot, extensionVersion: 'live', skipPixels: true });
  return {
    capturedAt: new Date().toISOString(),
    canvas: {
      cssW: stack.box.width,
      cssH: stack.box.height,
      scale: pixels.image.width / stack.box.width,
      image: pixels.image,
    },
    legend: snap.legend.map((l) => ({
      text: l.text,
      ...(l.swatch
        ? { background: l.swatch.style.backgroundColor, border: l.swatch.style.borderColor, borderStyle: l.swatch.style.borderStyle }
        : {}),
    })),
    pageTexts: snap.pageTexts.map((t) => ({ text: t.text, tag: t.parentTag })),
  };
}

export interface LiveOptions {
  onResult: (result: ParseResult) => void;
  /** Our own UI root, ignored when reading the page. */
  excludeRoot?: Element | null;
  parseOptions?: ParseOptions;
  pollMs?: number;
}

/** Start watching. Returns controls; call stop() when nobody is looking. */
export function watchLiveLayout(doc: Document, opts: LiveOptions) {
  const win = doc.defaultView!;
  let parseOptions = opts.parseOptions ?? {};
  const watcher = createLiveWatcher({
    read: () => readLiveInput(doc, opts.excludeRoot ?? null),
    parse: (input) => parseBms(input, bank, parseOptions),
    onResult: opts.onResult,
    setTimeout: (fn, ms) => win.setTimeout(fn, ms),
    clearTimeout: (h) => win.clearTimeout(h as number),
  });
  const observer = new win.MutationObserver(() => watcher.schedule());
  observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
  const onInput = (): void => watcher.schedule(LIVE_INPUT_DELAY_MS);
  doc.addEventListener('pointerup', onInput, true);
  doc.addEventListener('keyup', onInput, true);
  const poll = win.setInterval(() => watcher.schedule(0), opts.pollMs ?? LIVE_POLL_MS);
  watcher.refreshNow();
  return {
    /** Re-read now (e.g. the side panel just opened). */
    refresh: () => watcher.refreshNow(),
    /** Re-parse after `ms` even if the pixels look unchanged (the map may have moved or
     *  been resized on screen, which changes where seats are drawn). */
    forceRefresh(ms = LIVE_INPUT_DELAY_MS): void {
      watcher.invalidate();
      watcher.schedule(ms);
    },
    /** The user answered "Which side is the screen on?". */
    setParseOptions(next: ParseOptions): void {
      parseOptions = next;
      watcher.invalidate();
      watcher.refreshNow();
    },
    stop(): void {
      observer.disconnect();
      doc.removeEventListener('pointerup', onInput, true);
      doc.removeEventListener('keyup', onInput, true);
      win.clearInterval(poll);
      watcher.cancel();
    },
  };
}
