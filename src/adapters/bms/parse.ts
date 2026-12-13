// BookMyShow canvas seat map -> CanonicalLayout. Pure TS (no DOM): runs on fixture PNGs
// in tests and on live ImageData in the content script.
//
// Pipeline (docs/ALGORITHM.md, "Reading the BookMyShow seat map"):
//   1. composite the canvas layers on white;
//   2. seat boxes = seat-sized connected components of coloured, non-dark pixels;
//   3. status from each seat's fill and ring colour against the DOM legend swatches;
//   4. rows by y-clustering, columns on the seat lattice (empty columns = aisles);
//   5. glyphs: seat numbers inside seats, row letters in the left strip, area headers above
//      the horizontal rules, read by template matching (glyph bank from fixtures);
//   6. screen side from the light-blue screen drawing; gridRow 0 = nearest the screen.
//
// The thresholds below are image-processing tuning, measured on the fixtures
// (docs/PHASE0_FINDINGS.md). They never feed theatre geometry.

import { seatId } from '../../core/ids.ts';
import {
  type CanonicalLayout,
  type CanonicalRow,
  type CanonicalSeat,
  type RowGap,
  type SeatStatus,
  CanonicalLayoutSchema,
} from '../../core/schema.ts';
import { type Glyph, type GlyphBank, findGlyphs, findGlyphsConsistent, readGlyphs, scoreGlyph } from './glyphs.ts';
import type { BmsPageInput } from './input.ts';
import {
  type Rect,
  type RGB,
  type RgbImage,
  WHITE,
  colourDistance,
  components,
  compositeOnWhite,
  hueDistance,
  hueSat,
  median,
  modeColour,
  parseCssRgb,
  pixel,
} from './raster.ts';

// ---- seat detection ------------------------------------------------------------------
/** A pixel is seat "ink" if it differs from white by more than this (sum of channels)... */
const INK_MIN_FROM_WHITE = 30;
/** ...and is not dark text (dark = every channel below this). */
const DARK_MAX_CHANNEL = 140;
const SEAT_MIN_PX = 14;
const SEAT_MAX_PX = 72;
const SEAT_ASPECT_MIN = 0.75;
const SEAT_ASPECT_MAX = 1.33;
/** Relative to the median seat side: accept boxes in this range (Bestseller glow is larger). */
const SEAT_REL_MIN = 0.8;
const SEAT_REL_MAX = 1.45;

// ---- status ----------------------------------------------------------------------------
/** Interior region used for the fill colour and the seat number, as a share of the seat side. */
const INTERIOR_HALF = 0.3;
const NUMBER_HALF = 0.32;
/** Seat-number glyph components wider than this × their height are two touching digits. */
const DIGIT_SPLIT_ASPECT = 0.95;
const MODE_STEP = 8;
/** Max colour distance (sum of channels) between a seat fill and a legend swatch. */
const FILL_TOLERANCE = 30;
/** Selected fill is drawn slightly darker than its DOM swatch (30,168,60 vs 31,173,62). */
const SELECTED_TOLERANCE = 60;
/** Max hue difference between a seat ring and the legend's Available border. */
const RING_HUE_TOLERANCE = 25;
/** Bestseller rings are yellow/orange (#f8c838-ish in the Aparna fixture). The legend's
 *  Bestseller swatch is an SVG whose colour the DOM does not expose, so this hue range is
 *  measured from the fixture canvas. */
const BESTSELLER_HUE_MIN = 25;
const BESTSELLER_HUE_MAX = 65;
const RING_MIN_SATURATION = 0.15;

// ---- lattice ---------------------------------------------------------------------------
const ROW_TOLERANCE = 0.35; // × seat side, same-row y tolerance
const NEIGHBOUR_MAX = 1.6; // × seat side, max step between neighbours for pitch estimates
const LATTICE_RESIDUAL_MAX = 0.25; // × pitch, warn if seats are off the lattice
const CROSS_AISLE_MIN_EMPTY = 0.5; // empty rows

// ---- labels, headers, screen ---------------------------------------------------------
const LABEL_BAND = 0.45; // × row pitch, half-height of a row-label band
const RULE_MIN_FRAC = 0.3; // × image width, min length of an area header rule
const RULE_MIN_V = 180;
const RULE_MAX_V = 245;
const RULE_MAX_SAT = 0.08;
const HEADER_BAND_ROWS = 2.2; // × row pitch above a rule
const WORD_GAP = 0.45; // × median glyph height
const SCREEN_BLUE_MIN_B = 200;
const SCREEN_BLUE_MIN_B_MINUS_R = 25;
const SCREEN_MIN_PX = 1500;
/** Row-letter scores for letters with no template (lets the order constraint skip them). */
const UNSEEN_LETTER_SCORE = 0.55;
const MIN_LETTER_SCORE = 0.6;
/** Seat digits: lowest correct held-out score in the fixtures was 0.63. */
const SEAT_MIN_SCORE = 0.55;
/** Area headers: held-out misreads scored up to 0.76, correct reads at least 0.81 (with
 *  one ambiguous "0" at 0.63 / 0.62). Below this, or with too small a margin, a character
 *  is left unread ("?") and a price containing "?" is dropped. */
const HEADER_MIN_SCORE = 0.8;
const HEADER_MIN_MARGIN = 0.05;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export interface SegSeat {
  /** Seat box in backing px (centred on the detected component, median seat size). */
  box: Rect;
  cx: number;
  cy: number;
  status: SeatStatus;
  bestseller: boolean;
  fill: RGB | null;
  numberGlyphs: Glyph[];
}

export interface SegRow {
  cy: number;
  seats: SegSeat[];
  labelGlyphs: Glyph[];
}

export interface SegHeader {
  ruleY: number;
  ruleX0: number;
  ruleX1: number;
  words: Glyph[][];
}

export interface Segmentation {
  width: number;
  height: number;
  seatSize: number;
  colPitch: number;
  rowPitch: number;
  /** Top to bottom as drawn. */
  rows: SegRow[];
  /** Top to bottom as drawn. */
  headers: SegHeader[];
  screen: { side: 'top' | 'bottom' | null; box: Rect } | null;
  warnings: string[];
}

interface StatusColours {
  availableFill: RGB | null;
  availableRing: RGB | null;
  soldFill: RGB | null;
  selectedFill: RGB | null;
  bestsellerInLegend: boolean;
}

function legendColours(input: BmsPageInput, warnings: string[]): StatusColours {
  const find = (re: RegExp) => input.legend.find((l) => re.test(l.text.trim()));
  const avail = find(/^available$/i);
  const sold = find(/^(sold|booked|unavailable|occupied)$/i);
  const selected = find(/^selected$/i);
  const c: StatusColours = {
    availableFill: parseCssRgb(avail?.background),
    availableRing: avail?.borderStyle && avail.borderStyle !== 'none' ? parseCssRgb(avail.border) : null,
    soldFill: parseCssRgb(sold?.background),
    selectedFill: parseCssRgb(selected?.background),
    bestsellerInLegend: !!find(/^best ?seller$/i),
  };
  if (!c.availableFill || !c.availableRing) warnings.push('Legend "Available" swatch not found: available seats will be "unknown".');
  if (!c.soldFill) warnings.push('Legend "Sold" swatch not found: sold seats will be "unknown".');
  return c;
}

export function segment(input: BmsPageInput): Segmentation {
  const warnings: string[] = [];
  const img = compositeOnWhite(input.canvas.image);
  const colours = legendColours(input, warnings);
  const { width, height } = img;

  // 2. seat components
  const mask = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < mask.length; i++, p += 3) {
    const r = img.rgb[p]!;
    const g = img.rgb[p + 1]!;
    const b = img.rgb[p + 2]!;
    const fromWhite = 765 - r - g - b;
    const dark = r < DARK_MAX_CHANNEL && g < DARK_MAX_CHANNEL && b < DARK_MAX_CHANNEL;
    mask[i] = fromWhite > INK_MIN_FROM_WHITE && !dark ? 1 : 0;
  }
  const cands = components(mask, width, height).filter((c) => {
    const a = c.w / c.h;
    return c.w >= SEAT_MIN_PX && c.h >= SEAT_MIN_PX && c.w <= SEAT_MAX_PX && c.h <= SEAT_MAX_PX && a >= SEAT_ASPECT_MIN && a <= SEAT_ASPECT_MAX;
  });
  const seatSize = median(cands.map((c) => Math.min(c.w, c.h)));
  const seatComps = cands.filter(
    (c) => Math.min(c.w, c.h) >= SEAT_REL_MIN * seatSize && Math.max(c.w, c.h) <= SEAT_REL_MAX * seatSize,
  );
  if (seatComps.length === 0) {
    return { width, height, seatSize: 0, colPitch: 0, rowPitch: 0, rows: [], headers: [], screen: null, warnings: [...warnings, 'No seats found in the canvas.'] };
  }

  // 3. status and seat numbers
  const seats: SegSeat[] = seatComps.map((c) => {
    const cx = c.x + c.w / 2;
    const cy = c.y + c.h / 2;
    const box = { x: cx - seatSize / 2, y: cy - seatSize / 2, w: seatSize, h: seatSize };
    const interior = centred(cx, cy, seatSize * INTERIOR_HALF);
    const fill = modeColour(img, interior, MODE_STEP);
    const { status, bestseller } = classify(img, c, cx, cy, seatSize, fill, colours);
    return { box, cx, cy, status, bestseller, fill, numberGlyphs: [] as Glyph[] };
  });
  const numberRegions = seats.map((s) => ({ region: centred(s.cx, s.cy, seatSize * NUMBER_HALF), bg: s.fill ?? WHITE }));
  findGlyphsConsistent(img, numberRegions, { splitAspect: DIGIT_SPLIT_ASPECT }).forEach((g, i) => {
    if (seats[i]!.fill) seats[i]!.numberGlyphs = g;
  });

  // 4. rows and pitches
  const rowsRaw: SegSeat[][] = [];
  for (const s of [...seats].sort((a, b) => a.cy - b.cy)) {
    const last = rowsRaw[rowsRaw.length - 1];
    if (last && s.cy - last[last.length - 1]!.cy <= ROW_TOLERANCE * seatSize) last.push(s);
    else rowsRaw.push([s]);
  }
  rowsRaw.forEach((r) => r.sort((a, b) => a.cx - b.cx));
  const colSteps = rowsRaw.flatMap((r) => r.slice(1).map((s, i) => s.cx - r[i]!.cx)).filter((d) => d < NEIGHBOUR_MAX * seatSize);
  const colPitch = median(colSteps);
  const rowYs = rowsRaw.map((r) => median(r.map((s) => s.cy)));
  const rowSteps = rowYs.slice(1).map((y, i) => y - rowYs[i]!).filter((d) => d < NEIGHBOUR_MAX * seatSize);
  const rowPitch = rowSteps.length ? median(rowSteps) : colPitch;
  if (!Number.isFinite(colPitch)) warnings.push('Could not estimate the seat pitch.');

  // 5a. row-letter strip: everything left of the first seat column
  const minSeatX = Math.min(...seats.map((s) => s.box.x));
  const stripW = Math.max(0, minSeatX - colPitch);
  const labelRegions = rowYs.map((cy) => {
    const region: Rect = { x: 0, y: cy - LABEL_BAND * rowPitch, w: stripW, h: 2 * LABEL_BAND * rowPitch };
    return { region, bg: modeColour(img, region, MODE_STEP) ?? WHITE };
  });
  const labelGlyphs = stripW > 0 ? findGlyphsConsistent(img, labelRegions) : labelRegions.map(() => []);
  const rows: SegRow[] = rowsRaw.map((r, i) => ({ cy: rowYs[i]!, seats: r, labelGlyphs: labelGlyphs[i]! }));

  // 5b. area headers above horizontal rules
  const headers = findHeaders(img, rows, rowPitch, seatSize);

  // 6. screen
  const screen = findScreen(img, rows, seatSize);
  if (!screen) warnings.push('Screen drawing not found.');

  return { width, height, seatSize, colPitch, rowPitch, rows, headers, screen, warnings };
}

const centred = (cx: number, cy: number, half: number): Rect => ({
  x: Math.round(cx - half),
  y: Math.round(cy - half),
  w: Math.round(2 * half),
  h: Math.round(2 * half),
});

function classify(
  img: RgbImage,
  comp: Rect,
  cx: number,
  cy: number,
  size: number,
  fill: RGB | null,
  c: StatusColours,
): { status: SeatStatus; bestseller: boolean } {
  if (!fill) return { status: 'unknown', bestseller: false };
  if (c.soldFill && colourDistance(fill, c.soldFill) <= FILL_TOLERANCE) return { status: 'sold', bestseller: false };
  if (c.selectedFill && colourDistance(fill, c.selectedFill) <= SELECTED_TOLERANCE) return { status: 'selected', bestseller: false };
  if (!c.availableFill || colourDistance(fill, c.availableFill) > FILL_TOLERANCE) return { status: 'unknown', bestseller: false };
  // White inside: decide by the ring colour (mean of coloured pixels outside the interior).
  const ring = ringColour(img, comp, cx, cy, size * INTERIOR_HALF);
  if (!ring) return { status: 'unknown', bestseller: false };
  const { hue, sat } = hueSat(ring);
  if (sat < RING_MIN_SATURATION) return { status: 'unknown', bestseller: false };
  if (c.availableRing && hueDistance(hue, hueSat(c.availableRing).hue) <= RING_HUE_TOLERANCE) return { status: 'available', bestseller: false };
  if (c.bestsellerInLegend && hue >= BESTSELLER_HUE_MIN && hue <= BESTSELLER_HUE_MAX) return { status: 'available', bestseller: true };
  return { status: 'unknown', bestseller: false };
}

function ringColour(img: RgbImage, comp: Rect, cx: number, cy: number, innerHalf: number): RGB | null {
  let n = 0;
  const sum: [number, number, number] = [0, 0, 0];
  for (let y = comp.y; y < comp.y + comp.h; y++) {
    for (let x = comp.x; x < comp.x + comp.w; x++) {
      if (Math.abs(x + 0.5 - cx) < innerHalf && Math.abs(y + 0.5 - cy) < innerHalf) continue;
      const p = pixel(img, x, y);
      if (765 - p[0] - p[1] - p[2] <= INK_MIN_FROM_WHITE) continue;
      sum[0] += p[0];
      sum[1] += p[1];
      sum[2] += p[2];
      n++;
    }
  }
  return n ? [sum[0] / n, sum[1] / n, sum[2] / n] : null;
}

function findHeaders(img: RgbImage, rows: SegRow[], rowPitch: number, seatSize: number): SegHeader[] {
  const ruleRows: { y: number; x0: number; x1: number }[] = [];
  for (let y = 0; y < img.height; y++) {
    let best = { len: 0, x0: 0 };
    let run = 0;
    for (let x = 0; x <= img.width; x++) {
      let ok = false;
      if (x < img.width) {
        const p = pixel(img, x, y);
        const v = Math.max(...p);
        ok = v >= RULE_MIN_V && v <= RULE_MAX_V && hueSat(p).sat <= RULE_MAX_SAT;
      }
      if (ok) run++;
      else {
        if (run > best.len) best = { len: run, x0: x - run };
        run = 0;
      }
    }
    if (best.len >= RULE_MIN_FRAC * img.width) ruleRows.push({ y, x0: best.x0, x1: best.x0 + best.len });
  }
  // Group consecutive rule rows (a rule is ~2 px thick); ignore rules crossing seat rows.
  const rules: { y: number; x0: number; x1: number }[] = [];
  for (const r of ruleRows) {
    const last = rules[rules.length - 1];
    if (last && r.y - last.y <= 2) continue;
    if (rows.some((row) => Math.abs(row.cy - r.y) < seatSize / 2)) continue;
    rules.push(r);
  }
  const regions = rules.map((rule) => {
    const rowsAbove = rows.filter((r) => r.cy < rule.y);
    const floor = rowsAbove.length ? rowsAbove[rowsAbove.length - 1]!.cy + seatSize / 2 + 2 : 0;
    const top = Math.max(floor, rule.y - HEADER_BAND_ROWS * rowPitch);
    return { region: { x: rule.x0, y: top, w: rule.x1 - rule.x0, h: Math.max(0, rule.y - 2 - top) }, bg: WHITE };
  });
  const glyphs = findGlyphsConsistent(img, regions);
  return rules.map((rule, i) => ({ ruleY: rule.y, ruleX0: rule.x0, ruleX1: rule.x1, words: splitWords(glyphs[i]!) }));
}

function splitWords(glyphs: Glyph[]): Glyph[][] {
  if (glyphs.length === 0) return [];
  const gap = WORD_GAP * median(glyphs.map((g) => g.box.h));
  const words: Glyph[][] = [[glyphs[0]!]];
  for (let i = 1; i < glyphs.length; i++) {
    const prev = glyphs[i - 1]!;
    const g = glyphs[i]!;
    if (g.box.x - (prev.box.x + prev.box.w) > gap) words.push([g]);
    else words[words.length - 1]!.push(g);
  }
  return words;
}

function findScreen(img: RgbImage, rows: SegRow[], seatSize: number): Segmentation['screen'] {
  let n = 0;
  let sy = 0;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const [r, , b] = pixel(img, x, y);
      if (b < SCREEN_BLUE_MIN_B || b - r < SCREEN_BLUE_MIN_B_MINUS_R) continue;
      n++;
      sy += y;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (n < SCREEN_MIN_PX) return null;
  const cy = sy / n;
  const top = rows[0]!.cy - seatSize / 2;
  const bottom = rows[rows.length - 1]!.cy + seatSize / 2;
  const side = cy > bottom ? 'bottom' : cy < top ? 'top' : null;
  return { side, box: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
}

// ---- reading labels ------------------------------------------------------------------------

/**
 * Row letters drawn top to bottom must be strictly alphabetical in one direction (letters
 * may be skipped). Dynamic programming picks the best monotone assignment; letters with
 * no template are allowed (score UNSEEN_LETTER_SCORE) but come out as "" (unread).
 */
export function decodeRowLetters(rowGlyphs: Glyph[][], templates: Record<string, number[]>): { label: string; confidence: number }[] {
  const single = rowGlyphs.map((g) => g.length === 1);
  const idx = rowGlyphs.map((_, i) => i).filter((i) => single[i]);
  const scores = idx.map((i) => {
    const s = new Map(scoreGlyph(rowGlyphs[i]![0]!, templates).map((x) => [x.char, x.score]));
    return [...ALPHABET].map((ch) => s.get(ch) ?? UNSEEN_LETTER_SCORE);
  });
  const best = (dir: 1 | -1): { total: number; pick: number[] } => {
    const n = scores.length;
    const L = ALPHABET.length;
    const dp: number[][] = Array.from({ length: n }, () => new Array<number>(L).fill(-Infinity));
    const from: number[][] = Array.from({ length: n }, () => new Array<number>(L).fill(-1));
    for (let l = 0; l < L; l++) dp[0]![l] = scores[0]![l]!;
    for (let i = 1; i < n; i++) {
      for (let l = 0; l < L; l++) {
        for (let k = 0; k < L; k++) {
          if (dir === 1 ? k >= l : k <= l) continue;
          const v = dp[i - 1]![k]! + scores[i]![l]!;
          if (v > dp[i]![l]!) {
            dp[i]![l] = v;
            from[i]![l] = k;
          }
        }
      }
    }
    if (n === 0) return { total: 0, pick: [] };
    let l = dp[n - 1]!.indexOf(Math.max(...dp[n - 1]!));
    const total = dp[n - 1]![l]!;
    const pick = new Array<number>(n);
    for (let i = n - 1; i >= 0; i--) {
      pick[i] = l;
      l = from[i]![l]!;
    }
    return { total, pick };
  };
  const up = best(1);
  const down = best(-1);
  const pick = (up.total >= down.total ? up : down).pick;
  const out = rowGlyphs.map((g) => {
    if (g.length === 0) return { label: '', confidence: 0 };
    const r = readGlyphs(g, templates); // multi-letter labels: read without the constraint
    return { label: r.confidence >= MIN_LETTER_SCORE ? r.text : '', confidence: r.confidence };
  });
  idx.forEach((rowI, j) => {
    const ch = ALPHABET[pick[j]!]!;
    const score = templates[ch] ? scores[j]![pick[j]!]! : 0;
    out[rowI] = score >= MIN_LETTER_SCORE ? { label: ch, confidence: score } : { label: '', confidence: score };
  });
  return out;
}

function readHeader(h: SegHeader, templates: Record<string, number[]>): { name: string; price?: number; confidence: number } {
  const words = h.words.map((w) => readGlyphs(w, templates, { minScore: HEADER_MIN_SCORE, minMargin: HEADER_MIN_MARGIN }));
  const confidence = words.length ? Math.min(...words.map((w) => w.confidence)) : 0;
  const texts = words.map((w) => w.text);
  const priceWord = /^₹(\d+)$/.exec(texts[0] ?? '');
  // "₹3?0": a price word with an unread digit is dropped rather than guessed.
  const name = (priceWord || /^₹/.test(texts[0] ?? '') ? texts.slice(1) : texts).join(' ');
  return priceWord ? { name, price: Number(priceWord[1]), confidence } : { name, confidence };
}

// ---- page metadata ---------------------------------------------------------------------------

export function pageMeta(texts: BmsPageInput['pageTexts']): { venueName?: string; formatTags: string[] } {
  const titleIdx = texts.findIndex((t) => t.tag === 'h1');
  const title = titleIdx >= 0 ? texts[titleIdx]!.text : '';
  const dateIdx = texts.findIndex((t) => /^\|.*\|\s*\d{1,2}:\d{2}\s?[AP]M$/i.test(t.text));
  const showTime = dateIdx >= 0 ? /(\d{1,2}:\d{2}\s?[AP]M)$/i.exec(texts[dateIdx]!.text)![1] : undefined;
  const venue = titleIdx >= 0 ? texts[titleIdx + 1] : undefined;
  const formatTags: string[] = [];
  if (showTime) {
    const chip = texts.findIndex((t, i) => i > dateIdx && t.text === showTime);
    const next = chip >= 0 ? texts[chip + 1] : undefined;
    if (next && !/\d{1,2}:\d{2}/.test(next.text) && /^[A-Z0-9][A-Z0-9 .+-]*$/.test(next.text)) formatTags.push(next.text);
  }
  for (const m of title.matchAll(/\(([^)]+)\)/g)) formatTags.push(m[1]!);
  return {
    ...(venue && venue !== texts[dateIdx] && !venue.text.startsWith('|') ? { venueName: venue.text } : {}),
    formatTags,
  };
}

// ---- assembling the layout ---------------------------------------------------------------

export type ParseResult =
  | { ok: true; layout: CanonicalLayout; segmentation: Segmentation; warnings: string[] }
  | { ok: false; reason: 'no-seats' | 'screen-side-unknown'; segmentation: Segmentation; warnings: string[] };

export interface ParseOptions {
  /** The user's answer to "Which side is the screen on?" when the drawing wasn't found. */
  screenSide?: 'top' | 'bottom';
}

export function parseBms(input: BmsPageInput, bank: GlyphBank, opts: ParseOptions = {}): ParseResult {
  const seg = segment(input);
  const warnings = [...seg.warnings];
  if (seg.rows.length === 0) return { ok: false, reason: 'no-seats', segmentation: seg, warnings };

  const detected = seg.screen?.side ?? null;
  const side = detected ?? opts.screenSide ?? null;
  if (!side) return { ok: false, reason: 'screen-side-unknown', segmentation: seg, warnings };
  const screenSide = detected
    ? { value: detected, source: 'bms' as const }
    : { value: side, source: 'user' as const };

  const scale = input.canvas.scale;
  const n = seg.rows.length;
  const gridRowOf = (drawIdx: number): number => (side === 'bottom' ? n - 1 - drawIdx : drawIdx);

  // Areas: rows below a header rule (in drawing order) belong to it.
  const headers = seg.headers.map((h) => ({ ...h, ...readHeader(h, bank.kinds.header) }));
  const areaOf = (cy: number): (typeof headers)[number] | undefined => [...headers].reverse().find((h) => h.ruleY < cy);

  const labels = decodeRowLetters(seg.rows.map((r) => r.labelGlyphs), bank.kinds.row);
  const minCx = Math.min(...seg.rows.flatMap((r) => r.seats.map((s) => s.cx)));

  const seats: CanonicalSeat[] = [];
  const rows: CanonicalRow[] = [];
  const usedIds = new Set<string>();
  let offLattice = 0;
  seg.rows.forEach((row, drawIdx) => {
    const gridRow = gridRowOf(drawIdx);
    const label = labels[drawIdx]!;
    const area = areaOf(row.cy);
    const areaName = area?.name ?? '';
    const cols = new Set<number>();
    for (const s of row.seats) {
      const exact = (s.cx - minCx) / seg.colPitch;
      const gridCol = Math.round(exact);
      if (Math.abs(exact - gridCol) > LATTICE_RESIDUAL_MAX) offLattice++;
      if (cols.has(gridCol)) warnings.push(`Two seats share column ${gridCol} in drawn row ${drawIdx}.`);
      cols.add(gridCol);
      const num = readGlyphs(s.numberGlyphs, bank.kinds.seat, { minScore: SEAT_MIN_SCORE });
      const seatNumber = num.text;
      const id = seatId(label.label, seatNumber, gridRow, gridCol, usedIds);
      seats.push({
        id,
        rowLabel: label.label,
        seatNumber,
        readConfidence: round3(Math.min(label.confidence, num.confidence)),
        gridCol,
        gridRow,
        status: s.status,
        ...(s.bestseller ? { bestseller: true } : {}),
        areaName,
        ...(area?.price !== undefined ? { price: area.price } : {}),
        mapBox: {
          x: round2(s.box.x / scale),
          y: round2(s.box.y / scale),
          w: round2(s.box.w / scale),
          h: round2(s.box.h / scale),
        },
      });
    }
    // Gap to the row in front (nearer the screen).
    const frontIdx = side === 'bottom' ? drawIdx + 1 : drawIdx - 1;
    const front = seg.rows[frontIdx];
    let gapInFront: RowGap = { kind: 'none', emptyRows: 0 };
    if (front) {
      const dy = Math.abs(front.cy - row.cy);
      const empty = dy / seg.rowPitch - 1;
      const lo = Math.min(row.cy, front.cy);
      const hi = Math.max(row.cy, front.cy);
      const ruleBetween = seg.headers.some((h) => h.ruleY > lo && h.ruleY < hi);
      if (ruleBetween) gapInFront = { kind: 'area-break', emptyRows: round2(Math.max(0, empty)) };
      else if (empty >= CROSS_AISLE_MIN_EMPTY) gapInFront = { kind: 'cross-aisle', emptyRows: Math.round(empty) };
    }
    rows.push({ gridRow, label: label.label, areaName, gapInFront });
  });
  if (offLattice) warnings.push(`${offLattice} seat(s) sit off the column lattice (staggered rows?).`);

  rows.sort((a, b) => a.gridRow - b.gridRow);
  seats.sort((a, b) => a.gridRow - b.gridRow || a.gridCol - b.gridCol);

  const areaNames = [...new Set(rows.map((r) => r.areaName))];
  const areas = areaNames.map((name) => {
    const h = headers.find((x) => x.name === name);
    return {
      name,
      ...(h?.price !== undefined ? { price: h.price } : {}),
      gridRows: rows.filter((r) => r.areaName === name).map((r) => r.gridRow),
    };
  });

  const meta = pageMeta(input.pageTexts);
  const layout: CanonicalLayout = CanonicalLayoutSchema.parse({
    source: 'bms',
    capturedAt: input.capturedAt,
    ...(meta.venueName ? { venueName: meta.venueName } : {}),
    formatTags: meta.formatTags,
    screenSide,
    areas,
    rows,
    seats,
    gridCols: Math.max(...seats.map((s) => s.gridCol)) + 1,
    gridRows: n,
    map: { cssW: input.canvas.cssW, cssH: input.canvas.cssH, scale },
  });
  return { ok: true, layout, segmentation: seg, warnings };
}

const round2 = (v: number): number => Math.round(v * 100) / 100;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;
