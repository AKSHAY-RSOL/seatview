// Phase 0 probe: reads the seat map that BookMyShow has already rendered in this tab and
// builds a JSON snapshot of the raw evidence. Read-only: it never clicks, never changes
// BookMyShow's elements, never makes a network request, and never reads canvas pixels.

import {
  type Box,
  type Redactions,
  SIZE_TOLERANCE_PX,
  SCREEN_LABEL_RE,
  SENSITIVE_HINT_RE,
  bucketBySize,
  countBy,
  emptyRedactions,
  gridScore,
  gridStats,
  isLargeCanvas,
  isMetadataLike,
  isSeatSized,
  LEGEND_RE,
  overlapArea,
  pickSwatch,
  relativeSide,
  scrubAttribute,
  scrubText,
  sizeKey,
  stripUrlQuery,
  styleSignature,
  textHints,
} from './heuristics';
import {
  type BucketSummary,
  type ElementInfo,
  type ProbeSnapshot,
  type SeatCandidate,
  type SeatMapKind,
  type StyleInfo,
  type TextLabel,
  PROBE_SCHEMA,
} from './snapshot';
import { readCanvasStack } from './pixels';

// Output caps, so a pathological page can't produce a huge file.
const MAX_CANDIDATES = 5000;
const MAX_TEXT_LABELS = 4000;
const MAX_PAGE_TEXTS = 400;
const MAX_IMAGES = 8;
const MAX_LAYERS = 4;
const MAX_SVG_PAINTS = 6;
const MAX_OUTER_HTML_CHARS = 6_000_000;
const MAX_OWN_TEXT = 40;
const MAX_LABEL_TEXT = 80;
const MAX_SCREEN_LABEL_TEXT = 60;
const MAX_STYLE_ATTR = 300;
const BUCKETS_REPORTED = 6;
// Page-text filter: headings, or text at least this large/bold, or metadata-like.
const PAGE_TEXT_MIN_FONT_PX = 15;
const PAGE_TEXT_MIN_WEIGHT = 600;
// ...or medium text that is at least this large and this heavy (venue lines are often 14px/500).
const PAGE_TEXT_MEDIUM_FONT_PX = 14;
const PAGE_TEXT_MEDIUM_WEIGHT = 500;
// ...or any text in the block that holds the page's <h1> (title, venue, date line).
const TITLE_BLOCK_LEVELS = 2;
// Canvas context: ancestors recorded per canvas (library containers have telling classes).
const CANVAS_ANCESTORS = 5;
// Accessibility probe: roles that a screen-reader seat list would use.
const A11Y_ROLES = ['grid', 'gridcell', 'row', 'button', 'checkbox', 'option', 'listbox', 'list', 'listitem', 'img', 'application'];
const A11Y_SAMPLES = 25;
// Images smaller than this are icons, not posters.
const IMAGE_MIN_PX = 40;
// Grow the container up to this many levels to include the screen label, as long as the
// grown box stays within this multiple of the seats' bounding-box area.
const SCREEN_LABEL_MAX_LEVELS = 3;
const SCREEN_LABEL_MAX_AREA_RATIO = 3;

const SVG_NS = 'http://www.w3.org/2000/svg';
const HTML_NS = 'http://www.w3.org/1999/xhtml';
const REMOVED_TAGS = 'script,noscript,iframe,object,embed,link,meta,template,input,textarea,select';
const KEPT_ATTRS = new Set(['role', 'tabindex', 'disabled', 'title', 'alt', 'type', 'href', 'src', 'name', 'style']);

export interface CaptureOptions {
  /** Our own UI root; everything inside it is ignored. */
  excludeRoot?: Element | null;
  extensionVersion: string;
  now?: Date;
  /** Skip reading canvas pixels (live parsing reads them separately, without PNG encoding). */
  skipPixels?: boolean;
}

interface Sized {
  el: Element;
  box: Box;
}

const round1 = (v: number): number => Math.round(v * 10) / 10;

export function captureSnapshot(doc: Document, opts: CaptureOptions): ProbeSnapshot {
  const win = doc.defaultView!;
  const sx = win.scrollX || 0;
  const sy = win.scrollY || 0;
  const red = emptyRedactions();
  const notes: string[] = [];
  const exclude = opts.excludeRoot ?? null;

  const pageBox = (r: DOMRect | { left: number; top: number; width: number; height: number }): Box => ({
    x: round1(r.left + sx),
    y: round1(r.top + sy),
    w: round1(r.width),
    h: round1(r.height),
  });
  const boxOf = (el: Element): Box => pageBox(el.getBoundingClientRect());
  const excluded = (n: Node): boolean => !!exclude && (n === exclude || exclude.contains(n));

  // ---- 1. one pass over every element ------------------------------------------------
  const all = Array.from(doc.body.querySelectorAll('*')).filter((el) => !excluded(el));
  const seatSized: Sized[] = [];
  // Seat-sized but visibility:hidden: often placeholder cells for aisles and gaps.
  const hiddenSized: Sized[] = [];
  const canvasEls: Sized[] = [];
  const iframeEls: Sized[] = [];
  let openShadowRoots = 0;
  const sensitiveCache = new Map<Element, boolean>();
  for (const el of all) {
    if ((el as HTMLElement).shadowRoot) openShadowRoots++;
    const tag = el.tagName.toUpperCase();
    const box = boxOf(el);
    if (box.w <= 0 || box.h <= 0) continue;
    if (tag === 'CANVAS') canvasEls.push({ el, box });
    else if (tag === 'IFRAME') iframeEls.push({ el, box });
    if (isSeatSized(box)) {
      if (isVisible(win, el)) seatSized.push({ el, box });
      else if (isHiddenButLaidOut(win, el)) hiddenSized.push({ el, box });
    }
  }

  // ---- 2. find the dominant same-size grid -------------------------------------------
  const buckets = bucketBySize(seatSized, (s) => s.box).map((b) => {
    const members = dedupeNested(b.items);
    const stats = gridStats(members.map((m) => m.box));
    const summary: BucketSummary = {
      sizeKey: sizeKey(b.w, b.h),
      count: stats.count,
      rows: stats.rows,
      cols: stats.cols,
      rowConsistency: round1(stats.rowConsistency * 100) / 100,
      score: round1(gridScore(stats)),
      tagCounts: Object.fromEntries(countBy(members, (m) => m.el.tagName.toLowerCase()).map((c) => [c.key, c.count])),
    };
    return { members, summary };
  });
  buckets.sort((a, b) => b.summary.score - a.summary.score || b.summary.count - a.summary.count);
  const main = buckets[0] && buckets[0].summary.score > 0 ? buckets[0] : null;

  // ---- 3. container: lowest common ancestor of the main grid --------------------------
  let container: Element | null = main ? lowestCommonAncestor(main.members.map((m) => m.el)) : null;

  const largeCanvases = canvasEls.filter((c) => isLargeCanvas(c.box));
  let kind: SeatMapKind;
  if (main) {
    const svgCount = main.members.filter((m) => m.el.namespaceURI === SVG_NS).length;
    kind = svgCount > main.members.length / 2 ? 'svg' : 'dom';
    if (largeCanvases.length) notes.push(`A large <canvas> is also present (${largeCanvases.length}); check whether it overlaps the seat grid.`);
  } else if (largeCanvases.length) {
    kind = 'canvas';
    notes.push('No DOM/SVG seat grid found, but a large <canvas> exists: the seat map is probably drawn on a canvas (see canvasStacks for its pixels).');
  } else {
    kind = 'not-found';
    notes.push('No seat-like grid and no large canvas found. Is the seat map open and visible?');
  }
  if (!main && iframeEls.some((f) => isLargeCanvas(f.box))) {
    notes.push('A large <iframe> is present: the seat map may be inside it (this probe does not read frames).');
  }

  // ---- 4. screen labels anywhere on the page ------------------------------------------
  const screenHits: { el: Element; text: string; box: Box; source: 'text' | 'img-alt' | 'img-src' }[] = [];
  forEachVisibleText(doc, win, excluded, pageBox, (raw, parent, box) => {
    if (raw.length <= MAX_SCREEN_LABEL_TEXT && SCREEN_LABEL_RE.test(raw)) screenHits.push({ el: parent, text: raw, box, source: 'text' });
  });
  for (const img of Array.from(doc.body.querySelectorAll('img'))) {
    if (excluded(img)) continue;
    const alt = img.getAttribute('alt') ?? '';
    const viaAlt = SCREEN_LABEL_RE.test(alt);
    if (!viaAlt && !/screen/i.test(img.getAttribute('src') ?? '')) continue;
    const box = boxOf(img);
    if (box.w > 0 && box.h > 0) screenHits.push({ el: img, text: alt, box, source: viaAlt ? 'img-alt' : 'img-src' });
  }

  // Grow the container a few levels to include the screen label, if that stays compact.
  if (container && main && screenHits.length && !screenHits.some((h) => container!.contains(h.el))) {
    const seatsArea = area(boundingBox(main.members.map((m) => m.box)));
    let c: Element = container;
    for (let i = 0; i < SCREEN_LABEL_MAX_LEVELS; i++) {
      const up = c.parentElement;
      if (!up || up === doc.body || area(boxOf(up)) > seatsArea * SCREEN_LABEL_MAX_AREA_RATIO) break;
      c = up;
      if (screenHits.some((h) => c.contains(h.el))) {
        notes.push(`Container grown ${i + 1} level(s) to include the screen label.`);
        container = c;
        break;
      }
    }
  }
  const screenLabels: ProbeSnapshot['screenLabels'] = screenHits
    .filter((h) => !isSensitive(h.el, sensitiveCache))
    .map((h) => ({ ...makeLabel(win, scrubText(h.text, red), h.box, h.el), source: h.source }));

  // ---- 5. text labels inside the container, and short page labels outside it ----------
  const textLabels: TextLabel[] = [];
  const pageTexts: TextLabel[] = [];
  let skippedSensitiveTexts = 0;
  forEachVisibleText(doc, win, excluded, pageBox, (raw, parent, box) => {
    const inside = !!container && container.contains(parent);
    if (!inside && isSensitive(parent, sensitiveCache)) {
      skippedSensitiveTexts++;
      return;
    }
    const label = makeLabel(win, scrubText(raw, red), box, parent);
    if (inside) {
      if (textLabels.length < MAX_TEXT_LABELS) textLabels.push(label);
    } else if (pageTexts.length < MAX_PAGE_TEXTS && qualifiesAsPageText(parent, label)) {
      pageTexts.push(label);
    }
  });

  const seatBoxes = main ? main.members.map((m) => m.box) : [];
  const seatsBox = seatBoxes.length ? boundingBox(seatBoxes) : null;
  // The screen label nearest to the seat grid (by distance between box centres).
  const nearestScreen = seatsBox
    ? [...screenLabels].sort((a, b) => centreDistance(a.box, seatsBox) - centreDistance(b.box, seatsBox))[0]
    : screenLabels[0];
  const screenLabelSide = nearestScreen ? relativeSide(nearestScreen.box, seatBoxes) : 'unknown';
  if (!nearestScreen) notes.push('No screen label found by text or image alt/src.');

  // ---- 6. candidates inside the container --------------------------------------------
  const mainSet = new Set(main?.members.map((m) => m.el));
  // Every seat-sized element in the container, except ones inside a main-group seat
  // (those are described as the seat's layers instead).
  const insideSeat = (e: Element): boolean => {
    for (let p = e.parentElement; p && p !== container; p = p.parentElement) if (mainSet.has(p)) return true;
    return false;
  };
  const hiddenSet = new Set(hiddenSized.map((h) => h.el));
  const inContainer = container
    ? dedupeNested(
        [...seatSized, ...hiddenSized]
          .filter((s) => container!.contains(s.el) && !insideSeat(s.el))
          .sort((a, b) => (a.el.compareDocumentPosition(b.el) & 4 /* FOLLOWING */ ? -1 : 1)),
      )
    : [];
  const candidatesTruncated = inContainer.length > MAX_CANDIDATES;
  const candidates: SeatCandidate[] = inContainer.slice(0, MAX_CANDIDATES).map((s, idx) => ({
    ...elementInfo(win, s.el, s.box, red),
    idx,
    path: pathFrom(container!, s.el),
    inMainGroup: mainSet.has(s.el),
    hidden: hiddenSet.has(s.el),
    layers: Array.from(s.el.querySelectorAll('*'))
      .slice(0, MAX_LAYERS)
      .map((d) => elementInfo(win, d, boxOf(d), red)),
    svgPaints: svgPaints(win, s.el),
    parent: s.el.parentElement
      ? {
          tag: s.el.parentElement.tagName.toLowerCase(),
          classes: classList(s.el.parentElement),
          attrs: pickAttrs(s.el.parentElement, red),
        }
      : null,
    childElementCount: s.el.childElementCount,
  }));
  if (container && main) {
    const outside = main.members.filter((m) => !container!.contains(m.el)).length;
    if (outside) notes.push(`${outside} main-group seats lie outside the container (unexpected).`);
  }

  const styleClusters = countBy(candidates, (c) => styleSignature(c.style, c.classes)).map((g) => ({
    signature: g.key,
    count: g.count,
    exampleIdx: g.first.idx,
  }));

  // ---- 7. sanitised container HTML ----------------------------------------------------
  let containerOut: ProbeSnapshot['container'] = null;
  if (container) {
    const { html, truncated } = sanitisedOuterHTML(container, inContainer.slice(0, MAX_CANDIDATES).map((s) => s.el), red);
    const cs = win.getComputedStyle(container);
    containerOut = {
      tag: container.tagName.toLowerCase(),
      ...(container.id ? { id: scrubAttribute('id', container.id, red) ?? '' } : {}),
      classes: classList(container),
      box: boxOf(container),
      pathFromBody: pathFrom(doc.body, container),
      transform: cs.transform || 'none',
      scroll: {
        scrollW: container.scrollWidth,
        scrollH: container.scrollHeight,
        clientW: container.clientWidth,
        clientH: container.clientHeight,
      },
      outerHTML: html,
      outerHTMLBytes: new TextEncoder().encode(html).length,
      truncated,
    };
  }

  // ---- 8. canvas stacks and their pixels (option B) ----------------------------------
  // Canvases with the same box are layers of one picture, composited in DOM order.
  const viewport: Box = { x: sx, y: sy, w: win.innerWidth, h: win.innerHeight };
  const stacks: { box: Box; members: number[] }[] = [];
  canvasEls.forEach((c, i) => {
    const s = stacks.find((k) => nearlySame(k.box, c.box));
    if (s) s.members.push(i);
    else stacks.push({ box: c.box, members: [i] });
  });
  const canvasStacks: ProbeSnapshot['canvasStacks'] = stacks.map((k) => {
    const onScreen = overlapArea(k.box, viewport) > 0;
    const read = onScreen && isLargeCanvas(k.box) && !opts.skipPixels;
    return {
      box: k.box,
      canvasIdx: k.members,
      onScreen,
      pixels: read
        ? readCanvasStack(doc, k.members.map((i) => canvasEls[i]!.el as HTMLCanvasElement), k.box.w, k.box.h)
        : null,
    };
  });

  // ---- 9. legend entries and their swatches -----------------------------------------
  const legend: ProbeSnapshot['legend'] = [];
  forEachVisibleText(doc, win, excluded, pageBox, (raw, parent, box) => {
    if (!LEGEND_RE.test(raw)) return;
    const scope = parent.parentElement?.parentElement ?? parent.parentElement ?? parent;
    const nearby = Array.from(scope.querySelectorAll('*')).filter((e) => e !== parent && !e.contains(parent));
    const i = pickSwatch(box, nearby.map(boxOf));
    const sw = i >= 0 ? nearby[i]! : null;
    legend.push({
      text: raw,
      box,
      swatch: sw ? { ...elementInfo(win, sw, boxOf(sw), red), svgPaints: svgPaints(win, sw) } : null,
    });
  });

  // ---- 10. images (poster candidates) outside the container --------------------------
  const images = Array.from(doc.body.querySelectorAll('img'))
    .filter((img) => !excluded(img) && !(container && container.contains(img)) && !isSensitive(img, sensitiveCache))
    .map((img) => ({ img, box: boxOf(img) }))
    .filter(({ box }) => box.w >= IMAGE_MIN_PX && box.h >= IMAGE_MIN_PX)
    .sort((a, b) => area(b.box) - area(a.box))
    .slice(0, MAX_IMAGES)
    .map(({ img, box }) => ({
      src: stripUrlQuery(img.currentSrc || img.getAttribute('src') || '', red),
      alt: scrubText(img.getAttribute('alt') ?? '', red),
      box,
      naturalW: img.naturalWidth,
      naturalH: img.naturalHeight,
    }));

  return {
    schema: PROBE_SCHEMA,
    capturedAt: (opts.now ?? new Date()).toISOString(),
    extensionVersion: opts.extensionVersion,
    page: {
      origin: win.location.origin,
      pathname: win.location.pathname,
      title: scrubText(doc.title, red),
      viewport: { w: win.innerWidth, h: win.innerHeight },
      scroll: { x: sx, y: sy },
      devicePixelRatio: win.devicePixelRatio || 1,
      elementCount: all.length,
    },
    detection: {
      seatMapKind: kind,
      mainGroup: main ? main.summary : null,
      buckets: buckets.slice(0, BUCKETS_REPORTED).map((b) => b.summary),
      screenLabelSide,
      notes,
    },
    container: kind === 'canvas' ? null : containerOut,
    candidates: kind === 'canvas' ? [] : candidates,
    candidatesTruncated,
    styleClusters: kind === 'canvas' ? [] : styleClusters,
    textLabels,
    screenLabels,
    pageTexts,
    images,
    canvases: canvasEls.map((c) => ({
      box: c.box,
      widthAttr: (c.el as HTMLCanvasElement).width,
      heightAttr: (c.el as HTMLCanvasElement).height,
      inContainer: !!container && container.contains(c.el),
      large: isLargeCanvas(c.box),
      self: shallowInfo(c.el, red),
      // Fallback content inside <canvas> is what screen readers get.
      fallbackChildren: c.el.childElementCount,
      fallbackText: scrubText((c.el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL_TEXT), red),
      ancestors: ancestorsOf(c.el, CANVAS_ANCESTORS).map((a) => shallowInfo(a, red)),
      siblingsAtSameBox: Array.from(c.el.parentElement?.children ?? []).filter((x) => x !== c.el && x.tagName === 'CANVAS').length,
    })),
    canvasStacks,
    legend,
    a11y: a11ySummary(all, red),
    largeIframes: iframeEls
      .filter((f) => isLargeCanvas(f.box))
      .map((f) => ({ origin: safeOrigin(f.el.getAttribute('src'), win.location.href), box: f.box })),
    openShadowRoots,
    privacy: {
      redactions: red,
      skippedSensitiveTexts,
      notice:
        'Only the seat-map container and short visible page labels are stored. Scripts, iframes, form fields, ' +
        'URL query strings, long opaque tokens, emails and phone numbers are removed. Cookies and storage are never read. ' +
        'Check the file for your name before sharing it.',
    },
  };
}

// ---- DOM helpers ------------------------------------------------------------------------

function isVisible(win: Window, el: Element): boolean {
  const cs = win.getComputedStyle(el);
  return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.visibility !== 'collapse';
}

function isHiddenButLaidOut(win: Window, el: Element): boolean {
  const cs = win.getComputedStyle(el);
  return cs.display !== 'none' && cs.visibility === 'hidden';
}

const nearlySame = (a: Box, b: Box): boolean =>
  Math.abs(a.x - b.x) <= SIZE_TOLERANCE_PX &&
  Math.abs(a.y - b.y) <= SIZE_TOLERANCE_PX &&
  Math.abs(a.w - b.w) <= SIZE_TOLERANCE_PX &&
  Math.abs(a.h - b.h) <= SIZE_TOLERANCE_PX;

/** Drop elements nested inside another member with the same box; keep the outermost. */
function dedupeNested(items: Sized[]): Sized[] {
  const byEl = new Map(items.map((s) => [s.el, s]));
  return items.filter((s) => {
    for (let p = s.el.parentElement; p; p = p.parentElement) {
      const outer = byEl.get(p);
      if (outer && nearlySame(outer.box, s.box)) return false;
    }
    return true;
  });
}

function ancestorsOf(el: Element, n: number): Element[] {
  const out: Element[] = [];
  for (let p = el.parentElement; p && out.length < n; p = p.parentElement) out.push(p);
  return out;
}

function lowestCommonAncestor(els: Element[]): Element | null {
  const first = els[0];
  if (!first) return null;
  const chain: Element[] = [];
  for (let p: Element | null = first; p; p = p.parentElement) chain.push(p);
  const index = new Map(chain.map((e, i) => [e, i]));
  let best = 0;
  for (const el of els) {
    let p: Element | null = el;
    while (p && !index.has(p)) p = p.parentElement;
    if (!p) return null;
    best = Math.max(best, index.get(p)!);
  }
  return chain[best] ?? null;
}

function pathFrom(root: Element, el: Element): number[] {
  const path: number[] = [];
  for (let n: Element | null = el; n && n !== root; n = n.parentElement) {
    const parent: Element | null = n.parentElement;
    if (!parent) break;
    path.unshift(Array.prototype.indexOf.call(parent.children, n));
  }
  return path;
}

function depthBetween(inner: Element, outer: Element): number {
  let d = 0;
  for (let n: Element | null = inner; n && n !== outer; n = n.parentElement) d++;
  return d;
}

function classList(el: Element): string[] {
  const c = el.getAttribute('class');
  return c ? c.split(/\s+/).filter(Boolean) : [];
}

function pickAttrs(el: Element, red: Redactions): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of Array.from(el.attributes)) {
    const n = a.name.toLowerCase();
    if (!(n.startsWith('data-') || n.startsWith('aria-') || KEPT_ATTRS.has(n))) continue;
    let v = scrubAttribute(n, a.value, red);
    if (v === null) continue;
    if (n === 'style') v = scrubStyleUrls(v).slice(0, MAX_STYLE_ATTR);
    out[n] = v;
  }
  return out;
}

function ownText(el: Element): string {
  let t = '';
  for (const c of Array.from(el.childNodes)) if (c.nodeType === 3) t += c.nodeValue ?? '';
  return t.replace(/\s+/g, ' ').trim().slice(0, MAX_OWN_TEXT);
}

function styleInfo(win: Window, el: Element): StyleInfo {
  const cs = win.getComputedStyle(el);
  const bgImage = cs.backgroundImage || 'none';
  return {
    backgroundColor: cs.backgroundColor,
    backgroundImage: bgImage === 'none' ? 'none' : scrubStyleUrls(bgImage).slice(0, MAX_STYLE_ATTR),
    color: cs.color,
    opacity: cs.opacity,
    borderColor: cs.borderTopColor || cs.borderColor,
    borderStyle: cs.borderTopStyle || cs.borderStyle,
    borderWidth: cs.borderTopWidth || cs.borderWidth,
    borderRadius: cs.borderTopLeftRadius || cs.borderRadius,
    boxShadow: cs.boxShadow,
    cursor: cs.cursor,
    pointerEvents: cs.pointerEvents,
    visibility: cs.visibility,
    filter: cs.filter,
    fill: cs.getPropertyValue('fill'),
    stroke: cs.getPropertyValue('stroke'),
  };
}

function elementInfo(win: Window, el: Element, box: Box, red: Redactions): ElementInfo {
  const ns = el.namespaceURI === SVG_NS ? 'svg' : el.namespaceURI === HTML_NS ? 'html' : 'other';
  const id = el.getAttribute('id');
  return {
    tag: el.tagName.toLowerCase(),
    ns,
    ...(id ? { id: scrubAttribute('id', id, red) ?? '' } : {}),
    classes: classList(el),
    attrs: pickAttrs(el, red),
    text: scrubText(ownText(el), red),
    box,
    style: styleInfo(win, el),
  };
}

function svgPaints(win: Window, el: Element): string[] {
  const shapes = el.namespaceURI === SVG_NS ? [el, ...Array.from(el.querySelectorAll('*'))] : Array.from(el.querySelectorAll('svg *'));
  const paints = new Set<string>();
  for (const s of shapes) {
    if (paints.size >= MAX_SVG_PAINTS) break;
    const cs = win.getComputedStyle(s);
    const fill = cs.getPropertyValue('fill');
    const stroke = cs.getPropertyValue('stroke');
    if (fill) paints.add(`fill:${fill}`);
    if (stroke && stroke !== 'none') paints.add(`stroke:${stroke}`);
  }
  return [...paints];
}

/** Visit every visible, short, non-empty text node outside our own UI. */
function forEachVisibleText(
  doc: Document,
  win: Window,
  excluded: (n: Node) => boolean,
  pageBox: (r: DOMRect) => Box,
  visit: (text: string, parent: Element, box: Box) => void,
): void {
  const walker = doc.createTreeWalker(doc.body, 4 /* NodeFilter.SHOW_TEXT */);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const raw = (n.nodeValue ?? '').replace(/\s+/g, ' ').trim();
    if (!raw || raw.length > MAX_LABEL_TEXT) continue;
    const parent = n.parentElement;
    if (!parent || excluded(parent)) continue;
    const ptag = parent.tagName.toUpperCase();
    if (ptag === 'SCRIPT' || ptag === 'STYLE' || ptag === 'NOSCRIPT') continue;
    if (!isVisible(win, parent)) continue;
    const box = textBox(doc, n, parent, pageBox);
    if (box.w > 0 && box.h > 0) visit(raw, parent, box);
  }
}

function textBox(doc: Document, n: Node, parent: Element, pageBox: (r: DOMRect) => Box): Box {
  const range = doc.createRange();
  range.selectNodeContents(n);
  const r = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : null;
  if (r && r.width > 0 && r.height > 0) return pageBox(r);
  return pageBox(parent.getBoundingClientRect());
}

function makeLabel(win: Window, text: string, box: Box, parent: Element): TextLabel {
  const cs = win.getComputedStyle(parent);
  return {
    text,
    box,
    parentTag: parent.tagName.toLowerCase(),
    parentClasses: classList(parent),
    fontSize: cs.fontSize,
    fontWeight: cs.fontWeight,
    color: cs.color,
    hints: textHints(text),
  };
}

function qualifiesAsPageText(parent: Element, label: TextLabel): boolean {
  if (isMetadataLike(label.hints)) return true;
  if (parent.closest('h1,h2,h3,h4,h5,h6')) return true;
  let block: Element | null = parent;
  for (let i = 0; i < TITLE_BLOCK_LEVELS && block; i++) block = block.parentElement;
  if (block && block.querySelector('h1')) return true;
  const fontPx = parseFloat(label.fontSize);
  const weight = parseInt(label.fontWeight, 10);
  if (fontPx >= PAGE_TEXT_MEDIUM_FONT_PX && weight >= PAGE_TEXT_MEDIUM_WEIGHT) return true;
  return fontPx >= PAGE_TEXT_MIN_FONT_PX || weight >= PAGE_TEXT_MIN_WEIGHT;
}

/** Describe an element without its content: tag, id, classes and data/aria/role attributes. */
function shallowInfo(el: Element, red: Redactions): { tag: string; id?: string; classes: string[]; attrs: Record<string, string> } {
  const id = el.getAttribute('id');
  return {
    tag: el.tagName.toLowerCase(),
    ...(id ? { id: scrubAttribute('id', id, red) ?? '' } : {}),
    classes: classList(el),
    attrs: pickAttrs(el, red),
  };
}

/** Elements exposing accessibility roles or labels: would a screen reader see the seats? */
function a11ySummary(all: Element[], red: Redactions): ProbeSnapshot['a11y'] {
  const roleCounts: Record<string, number> = {};
  const samples: ProbeSnapshot['a11y']['samples'] = [];
  let labelled = 0;
  for (const el of all) {
    const role = el.getAttribute('role');
    if (role && A11Y_ROLES.includes(role)) roleCounts[role] = (roleCounts[role] ?? 0) + 1;
    const label = el.getAttribute('aria-label');
    if (label) labelled++;
    if ((role || label) && samples.length < A11Y_SAMPLES) {
      samples.push({ tag: el.tagName.toLowerCase(), role: role ?? '', ariaLabel: scrubText(label ?? '', red).slice(0, MAX_LABEL_TEXT) });
    }
  }
  return { roleCounts, ariaLabelled: labelled, samples, liveRegions: all.filter((e) => e.hasAttribute('aria-live')).length };
}

/** True if the element or an ancestor looks like an account/contact/payment area. */
function isSensitive(el: Element, cache: Map<Element, boolean>): boolean {
  const seen: Element[] = [];
  let result = false;
  for (let p: Element | null = el; p; p = p.parentElement) {
    const cached = cache.get(p);
    if (cached !== undefined) {
      result = cached;
      break;
    }
    seen.push(p);
    const hint = [p.getAttribute('class'), p.getAttribute('id'), p.getAttribute('aria-label'), p.getAttribute('data-testid'), p.getAttribute('href')]
      .filter(Boolean)
      .join(' ');
    if (hint && SENSITIVE_HINT_RE.test(hint)) {
      result = true;
      break;
    }
  }
  for (const s of seen) cache.set(s, result);
  return result;
}

function scrubStyleUrls(style: string): string {
  return style.replace(/url\((['"]?)(https?:\/\/[^?#'")]*)[?#][^'")]*\1\)/gi, 'url($1$2$1)');
}

function sanitisedOuterHTML(container: Element, candidateEls: Element[], red: Redactions): { html: string; truncated: boolean } {
  const clone = container.cloneNode(true) as Element;
  const orig = [container, ...Array.from(container.querySelectorAll('*'))];
  const copy = [clone, ...Array.from(clone.querySelectorAll('*'))];
  const pos = new Map(orig.map((e, i) => [e, i]));
  candidateEls.forEach((el, idx) => {
    const i = pos.get(el);
    if (i !== undefined) copy[i]?.setAttribute('data-sv-idx', String(idx));
  });
  for (const el of Array.from(clone.querySelectorAll(REMOVED_TAGS))) el.remove();
  const doc = clone.ownerDocument;
  const comments = doc.createTreeWalker(clone, 128 /* SHOW_COMMENT */);
  const dead: Node[] = [];
  for (let n = comments.nextNode(); n; n = comments.nextNode()) dead.push(n);
  dead.forEach((n) => n.parentNode?.removeChild(n));
  for (const el of [clone, ...Array.from(clone.querySelectorAll('*'))]) {
    for (const a of Array.from(el.attributes)) {
      if (a.name === 'data-sv-idx') continue;
      const v = scrubAttribute(a.name, a.value, red);
      if (v === null) el.removeAttribute(a.name);
      else if (a.name === 'style') el.setAttribute(a.name, scrubStyleUrls(v));
      else if (v !== a.value) el.setAttribute(a.name, v);
    }
  }
  const texts = doc.createTreeWalker(clone, 4 /* SHOW_TEXT */);
  for (let n = texts.nextNode(); n; n = texts.nextNode()) {
    const v = n.nodeValue ?? '';
    const s = scrubText(v, red);
    if (s !== v) n.nodeValue = s;
  }
  const html = clone.outerHTML;
  return html.length > MAX_OUTER_HTML_CHARS
    ? { html: html.slice(0, MAX_OUTER_HTML_CHARS), truncated: true }
    : { html, truncated: false };
}

function boundingBox(boxes: Box[]): Box {
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const area = (b: Box): number => b.w * b.h;

const centreDistance = (a: Box, b: Box): number =>
  Math.hypot(a.x + a.w / 2 - (b.x + b.w / 2), a.y + a.h / 2 - (b.y + b.h / 2));

function safeOrigin(src: string | null, base: string): string {
  if (!src) return '';
  try {
    return new URL(src, base).origin;
  } catch {
    return '';
  }
}
