// Reading the characters BookMyShow draws on the seat-map canvas (seat numbers, row
// letters, area headers) by template matching. Templates come from hand-labelled fixtures
// (tools/build-glyph-bank.ts), so their provenance is the BookMyShow page itself.

import { type Rect, type RGB, type RgbImage, components, pixel } from './raster.ts';

/** Normalised glyph raster: height is scaled to GLYPH_H, aspect ratio kept, centred in GLYPH_W. */
export const GLYPH_H = 14;
export const GLYPH_W = 12;
/** Ink threshold: at least this much colour difference, and this share of the region's max. */
const INK_MIN_DIFF = 6;
const INK_REL = 0.35;
/** Components shorter than this share of the tallest one are noise (dots, antialiasing). */
const MIN_REL_HEIGHT = 0.5;
/** Merge components whose x-ranges overlap by at least this share of the narrower one. */
const MERGE_OVERLAP = 0.5;
/** Share of the ink threshold treated as background when normalising a glyph. */
const BG_FLOOR = 0.5;
/** The sampling window is this much taller than the reference glyph height. */
const WINDOW_PAD = 1.15;
/** Sub-samples per output cell and axis. */
const SUBSAMPLES = 3;

export type GlyphKind = 'seat' | 'row' | 'header';

export interface Glyph {
  box: Rect;
  /** Zero-mean, unit-norm vector of GLYPH_H * GLYPH_W values. */
  vec: Float64Array;
}

export interface GlyphBank {
  glyphH: number;
  glyphW: number;
  /** Per kind, per character: one prototype vector (mean of the fixture samples). */
  kinds: Record<GlyphKind, Record<string, number[]>>;
}

export interface Reading {
  text: string;
  /** Lowest per-character match score (cosine, 0..1); 0 if nothing was read. */
  confidence: number;
  /** Per glyph: best and runner-up. */
  chars: { char: string; score: number; second: number }[];
}

/**
 * Find glyphs in `region`: pixels that differ from `bg`, grouped into characters, left to
 * right. Works for dark-on-light and light-on-dark text alike.
 */
export interface FindOptions {
  /** Split components wider than this × height (touching digits). */
  splitAspect?: number;
  /** Typical glyph height of this kind in this image; defaults to each glyph's own height. */
  refHeight?: number;
}

export function findGlyphs(img: RgbImage, region: Rect, bg: RGB, opts: FindOptions = {}): Glyph[] {
  const x0 = Math.max(0, Math.floor(region.x));
  const y0 = Math.max(0, Math.floor(region.y));
  const x1 = Math.min(img.width, Math.ceil(region.x + region.w));
  const y1 = Math.min(img.height, Math.ceil(region.y + region.h));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w <= 0 || h <= 0) return [];
  const diff = new Float64Array(w * h);
  const bgLum = luminance(bg);
  let max = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Luminance difference: text is neutral, while ring glows (e.g. Bestseller yellow)
      // differ mostly in hue, so they stay below the ink threshold.
      const d = Math.abs(luminance(pixel(img, x0 + x, y0 + y)) - bgLum);
      diff[y * w + x] = d;
      if (d > max) max = d;
    }
  }
  if (max < INK_MIN_DIFF) return [];
  const thr = Math.max(INK_MIN_DIFF, INK_REL * max);
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = diff[i]! > thr ? 1 : 0;
  let comps: Rect[] = components(mask, w, h);
  if (comps.length === 0) return [];
  const tallest = Math.max(...comps.map((c) => c.h));
  comps = mergeOverlapping(comps.filter((c) => c.h >= MIN_REL_HEIGHT * tallest)).sort((a, b) => a.x - b.x);
  if (opts.splitAspect) comps = comps.flatMap((c) => splitTouching(c, diff, w, thr, opts.splitAspect!));
  return comps.map((c) => ({
    box: { x: x0 + c.x, y: y0 + c.y, w: c.w, h: c.h },
    vec: normalise(diff, w, h, c, BG_FLOOR * thr, opts.refHeight ?? c.h),
  }));
}

/**
 * Two digits drawn close together can touch (e.g. "09" on a low-contrast sold seat). Split a
 * component wider than `aspect` × its height at the column with the least ink in its middle third.
 */
function splitTouching(c: Rect, diff: Float64Array, stride: number, thr: number, aspect: number): Rect[] {
  if (c.w <= aspect * c.h) return [c];
  let bestX = -1;
  let bestInk = Infinity;
  for (let x = c.x + Math.floor(c.w / 3); x <= c.x + Math.ceil((2 * c.w) / 3); x++) {
    let ink = 0;
    for (let y = c.y; y < c.y + c.h; y++) if (diff[y * stride + x]! > thr) ink++;
    if (ink < bestInk) {
      bestInk = ink;
      bestX = x;
    }
  }
  if (bestX < 0) return [c];
  const left = { x: c.x, y: c.y, w: bestX - c.x, h: c.h };
  const right = { x: bestX + 1, y: c.y, w: c.x + c.w - bestX - 1, h: c.h };
  return [left, right].filter((r) => r.w > 0).map((r) => tighten(r, diff, stride, thr));
}

/** Shrink a box to the rows that contain ink. */
function tighten(r: Rect, diff: Float64Array, stride: number, thr: number): Rect {
  let y0 = r.y + r.h;
  let y1 = r.y - 1;
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      if (diff[y * stride + x]! > thr) {
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        break;
      }
    }
  }
  return y1 >= y0 ? { x: r.x, y: y0, w: r.w, h: y1 - y0 + 1 } : r;
}

function mergeOverlapping(cs: Rect[]): Rect[] {
  const out: Rect[] = [];
  for (const c of [...cs].sort((a, b) => a.x - b.x)) {
    const last = out[out.length - 1];
    if (last) {
      const overlap = Math.min(last.x + last.w, c.x + c.w) - Math.max(last.x, c.x);
      if (overlap >= MERGE_OVERLAP * Math.min(last.w, c.w)) {
        const x = Math.min(last.x, c.x);
        const y = Math.min(last.y, c.y);
        last.w = Math.max(last.x + last.w, c.x + c.w) - x;
        last.h = Math.max(last.y + last.h, c.y + c.h) - y;
        last.x = x;
        last.y = y;
        continue;
      }
    }
    out.push({ ...c });
  }
  return out;
}

/**
 * Sample the glyph into a GLYPH_H × GLYPH_W raster. The sampling window is centred on the
 * glyph and `refH` tall (the typical glyph height of this kind in this image, so ±1 px
 * bounding-box noise doesn't rescale the shape). Ink outside the glyph's own box is
 * ignored, so a neighbouring digit never leaks in. Zero-mean, unit-norm.
 */
function normalise(diff: Float64Array, stride: number, rows: number, c: Rect, floor: number, refH: number): Float64Array {
  let max = 0;
  for (let y = c.y; y < c.y + c.h; y++) for (let x = c.x; x < c.x + c.w; x++) max = Math.max(max, diff[y * stride + x]!);
  const scale = max - floor || 1;
  const inkAt = (x: number, y: number): number => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (xi < c.x || yi < c.y || xi >= c.x + c.w || yi >= c.y + c.h || yi >= rows) return 0;
    return Math.max(0, diff[yi * stride + xi]! - floor) / scale;
  };
  const wh = refH * WINDOW_PAD;
  const ww = (wh * GLYPH_W) / GLYPH_H;
  const wx = c.x + c.w / 2 - ww / 2;
  const wy = c.y + c.h / 2 - wh / 2;
  const v = new Float64Array(GLYPH_H * GLYPH_W);
  for (let oy = 0; oy < GLYPH_H; oy++) {
    for (let ox = 0; ox < GLYPH_W; ox++) {
      let sum = 0;
      for (let sy = 0; sy < SUBSAMPLES; sy++) {
        for (let sx = 0; sx < SUBSAMPLES; sx++) {
          sum += inkAt(wx + ((ox + (sx + 0.5) / SUBSAMPLES) * ww) / GLYPH_W, wy + ((oy + (sy + 0.5) / SUBSAMPLES) * wh) / GLYPH_H);
        }
      }
      v[oy * GLYPH_W + ox] = sum / (SUBSAMPLES * SUBSAMPLES);
    }
  }
  let mean = 0;
  for (const x of v) mean += x;
  mean /= v.length;
  let norm = 0;
  for (let k = 0; k < v.length; k++) {
    v[k]! -= mean;
    norm += v[k]! * v[k]!;
  }
  norm = Math.sqrt(norm) || 1;
  for (let k = 0; k < v.length; k++) v[k]! /= norm;
  return v;
}

/** Rec. 601 luma. */
export const luminance = (c: RGB): number => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];

export function dot(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}

/** Scores of one glyph against every template of a kind, best first. */
export function scoreGlyph(g: Glyph, templates: Record<string, number[]>): { char: string; score: number }[] {
  return Object.entries(templates)
    .map(([char, t]) => ({ char, score: dot(g.vec, t) }))
    .sort((a, b) => b.score - a.score);
}

/** Character used for a glyph that didn't match any template well enough. */
export const UNREAD = '?';

/**
 * Read a run of glyphs as text (no spacing). A glyph whose best score is below `minScore`,
 * or not at least `minMargin` ahead of the runner-up, becomes UNREAD: better a visible gap
 * than a wrong character.
 */
export function readGlyphs(glyphs: Glyph[], templates: Record<string, number[]>, opts: { minScore?: number; minMargin?: number } = {}): Reading {
  const minScore = opts.minScore ?? 0;
  const minMargin = opts.minMargin ?? 0;
  const chars = glyphs.map((g) => {
    const s = scoreGlyph(g, templates);
    const score = Math.max(0, s[0]?.score ?? 0);
    const second = Math.max(0, s[1]?.score ?? 0);
    const ok = s[0] && score >= minScore && score - second >= minMargin;
    return { char: ok ? s[0]!.char : UNREAD, score, second };
  });
  return {
    text: chars.map((c) => c.char).join(''),
    confidence: chars.length ? Math.min(...chars.map((c) => (c.char === UNREAD ? 0 : c.score))) : 0,
    chars,
  };
}

/** Mean prototype per character from labelled samples, rounded for storage. */
export function buildTemplates(samples: { char: string; vec: ArrayLike<number> }[]): Record<string, number[]> {
  const sums = new Map<string, { n: number; v: Float64Array }>();
  for (const s of samples) {
    let e = sums.get(s.char);
    if (!e) sums.set(s.char, (e = { n: 0, v: new Float64Array(s.vec.length) }));
    e.n++;
    for (let i = 0; i < s.vec.length; i++) e.v[i]! += s.vec[i]!;
  }
  const out: Record<string, number[]> = {};
  for (const [char, { v }] of [...sums.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const norm = Math.sqrt(dot(v, v)) || 1;
    out[char] = Array.from(v, (x) => Math.round((x / norm) * 1e4) / 1e4);
  }
  return out;
}

/**
 * Find glyphs in several regions with one reference height (median glyph height across all
 * regions), so every glyph of a kind is sampled at the same scale.
 */
export function findGlyphsConsistent(img: RgbImage, regions: { region: Rect; bg: RGB }[], opts: Omit<FindOptions, 'refHeight'> = {}): Glyph[][] {
  const first = regions.map((r) => findGlyphs(img, r.region, r.bg, opts));
  const heights = first.flat().map((g) => g.box.h).sort((a, b) => a - b);
  if (heights.length === 0) return first;
  const refHeight = heights[heights.length >> 1]!;
  return regions.map((r) => findGlyphs(img, r.region, r.bg, { ...opts, refHeight }));
}

export const emptyBank = (): GlyphBank => ({ glyphH: GLYPH_H, glyphW: GLYPH_W, kinds: { seat: {}, row: {}, header: {} } });
