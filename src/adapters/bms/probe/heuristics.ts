// Pure helpers for the Phase 0 probe. No DOM access here, so they can be unit-tested.
// The thresholds below are detection tuning for "what looks like a seat on screen",
// not theatre geometry, so they never feed into any score or 3D dimension.

export const SEAT_MIN_PX = 8;
export const SEAT_MAX_PX = 72;
export const SEAT_ASPECT_MIN = 0.5;
export const SEAT_ASPECT_MAX = 2;
/** Two boxes belong to the same size bucket if both sides differ by at most this. */
export const SIZE_TOLERANCE_PX = 1.5;
/** Fewest seat-like boxes that can count as a seat map. */
export const MIN_SEATS = 12;
export const MIN_GRID_ROWS = 2;
export const MIN_GRID_COLS = 3;
/** A "row" needs at least this many members to count towards row consistency. */
export const MIN_MEMBERS_PER_ROW = 3;
/** Opaque attribute values at least this long are redacted (tokens, encrypted payloads). */
export const OPAQUE_TOKEN_MIN_LEN = 40;
/** Canvases smaller than this are icons or charts, not a seat map. */
export const CANVAS_MIN_W = 200;
export const CANVAS_MIN_H = 150;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function isSeatSized(b: Box): boolean {
  if (b.w < SEAT_MIN_PX || b.h < SEAT_MIN_PX) return false;
  if (b.w > SEAT_MAX_PX || b.h > SEAT_MAX_PX) return false;
  const aspect = b.w / b.h;
  return aspect >= SEAT_ASPECT_MIN && aspect <= SEAT_ASPECT_MAX;
}

export function isLargeCanvas(b: Box): boolean {
  return b.w >= CANVAS_MIN_W && b.h >= CANVAS_MIN_H;
}

/** Area of the intersection of two boxes. */
export function overlapArea(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Legend swatches are small squares to the left of the legend text. */
export const SWATCH_MIN_PX = 4;
export const SWATCH_MAX_PX = 32;
export const SWATCH_MAX_GAP_PX = 40;

/** Pick the swatch box nearest to the left of a legend text box, or -1. */
export function pickSwatch(text: Box, boxes: Box[]): number {
  let best = -1;
  let bestGap = Number.POSITIVE_INFINITY;
  boxes.forEach((b, i) => {
    if (b.w < SWATCH_MIN_PX || b.h < SWATCH_MIN_PX || b.w > SWATCH_MAX_PX || b.h > SWATCH_MAX_PX) return;
    const vOverlap = Math.min(b.y + b.h, text.y + text.h) - Math.max(b.y, text.y);
    if (vOverlap <= 0) return;
    const gap = text.x - (b.x + b.w);
    if (gap < -1 || gap > SWATCH_MAX_GAP_PX) return;
    if (gap < bestGap) {
      bestGap = gap;
      best = i;
    }
  });
  return best;
}

export const centreX = (b: Box): number => b.x + b.w / 2;
export const centreY = (b: Box): number => b.y + b.h / 2;

export function median(values: number[]): number {
  if (values.length === 0) return Number.NaN;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/**
 * 1D gap clustering: sort the values and start a new cluster whenever the gap to the
 * previous value exceeds `tol`. Returns the clusters (each a list of values), in order.
 */
export function cluster1d(values: number[], tol: number): number[][] {
  const s = [...values].sort((a, b) => a - b);
  const out: number[][] = [];
  for (const v of s) {
    const last = out[out.length - 1];
    if (last && v - last[last.length - 1]! <= tol) last.push(v);
    else out.push([v]);
  }
  return out;
}

export interface GridStats {
  count: number;
  rows: number;
  cols: number;
  /** Share of members that sit in a row with at least MIN_MEMBERS_PER_ROW members. */
  rowConsistency: number;
  medianW: number;
  medianH: number;
}

export function gridStats(boxes: Box[]): GridStats {
  const medianW = median(boxes.map((b) => b.w));
  const medianH = median(boxes.map((b) => b.h));
  const rowClusters = cluster1d(boxes.map(centreY), medianH * 0.5);
  const colClusters = cluster1d(boxes.map(centreX), medianW * 0.5);
  const inGoodRows = rowClusters
    .filter((r) => r.length >= MIN_MEMBERS_PER_ROW)
    .reduce((n, r) => n + r.length, 0);
  return {
    count: boxes.length,
    rows: rowClusters.length,
    cols: colClusters.length,
    rowConsistency: boxes.length ? inGoodRows / boxes.length : 0,
    medianW,
    medianH,
  };
}

/** Score a bucket of same-size boxes as a seat-map candidate. 0 means "not a grid". */
export function gridScore(s: GridStats): number {
  if (s.count < MIN_SEATS || s.rows < MIN_GRID_ROWS || s.cols < MIN_GRID_COLS) return 0;
  return s.count * s.rowConsistency;
}

/** Greedy bucketing by (w, h) within SIZE_TOLERANCE_PX. Keeps input order inside buckets. */
export function bucketBySize<T>(items: T[], boxOf: (t: T) => Box): { w: number; h: number; items: T[] }[] {
  const buckets: { w: number; h: number; items: T[] }[] = [];
  for (const it of items) {
    const b = boxOf(it);
    let bucket = buckets.find(
      (k) => Math.abs(k.w - b.w) <= SIZE_TOLERANCE_PX && Math.abs(k.h - b.h) <= SIZE_TOLERANCE_PX,
    );
    if (!bucket) {
      bucket = { w: b.w, h: b.h, items: [] };
      buckets.push(bucket);
    }
    bucket.items.push(it);
  }
  return buckets;
}

export const sizeKey = (w: number, h: number): string => `${Math.round(w)}x${Math.round(h)}`;

/** Where a label sits relative to the seats, in the 2D page. */
export function relativeSide(label: Box, seats: Box[]): 'above' | 'below' | 'unknown' {
  if (seats.length === 0) return 'unknown';
  const ys = seats.map(centreY);
  const top = Math.min(...seats.map((b) => b.y));
  const bottom = Math.max(...seats.map((b) => b.y + b.h));
  const ly = centreY(label);
  if (ly < top) return 'above';
  if (ly > bottom) return 'below';
  // Label inside the vertical span of the seats: decide by the median, but say so.
  return ly < median(ys) ? 'above' : 'below';
}

// ---- text classification -------------------------------------------------------------

export const SCREEN_LABEL_RE = /\b(screen|eyes this way)\b/i;
export const FORMAT_TAG_RE =
  /\b(IMAX|4DX|DOLBY(?:\s+ATMOS|\s+CINEMA)?|ATMOS|2D|3D|ICE|SCREENX|MX4D|P\s?\[?XL\]?|ONYX|LASER|RECLINERS?|INSIGNIA|LUXE|EPIQ|D-?BOX|PLAYHOUSE|DIRECTOR'?S\s+CUT)\b/i;
export const SHOW_TIME_RE = /\b(?:[01]?\d|2[0-3]):[0-5]\d\s?(?:AM|PM)?\b/i;
export const PRICE_RE = /(?:₹|Rs\.?|INR)\s?\d[\d,]*(?:\.\d+)?/i;
export const AUDI_RE = /\b(audi(?:torium)?|screen)\s*[-#:]?\s*\w+/i;
export const DATE_RE =
  /\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\b|\b\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i;

/** Legend entries: their swatch colours are BookMyShow's own status colours. */
export const LEGEND_RE = /^(available|sold|sold out|booked|unavailable|occupied|blocked|reserved|selected|your seats?|bestseller|best ?seller)$/i;

/** Ancestor class/id/aria hints that mark account or contact areas we never capture. */
export const SENSITIVE_HINT_RE =
  /profile|account|user|login|log-in|sign-?in|sign-?up|avatar|wallet|email|e-mail|phone|mobile|contact|booking-?id|order-?id|payment|otp/i;

export interface TextHints {
  screenLabel: boolean;
  formatTags: string[];
  showTime: boolean;
  price: boolean;
  audi: boolean;
  date: boolean;
  legend: boolean;
}

export function textHints(text: string): TextHints {
  const formatTags: string[] = [];
  const re = new RegExp(FORMAT_TAG_RE.source, 'gi');
  for (const m of text.matchAll(re)) formatTags.push(m[0].toUpperCase());
  return {
    screenLabel: SCREEN_LABEL_RE.test(text),
    formatTags,
    showTime: SHOW_TIME_RE.test(text),
    price: PRICE_RE.test(text),
    audi: AUDI_RE.test(text),
    date: DATE_RE.test(text),
    legend: LEGEND_RE.test(text.trim()),
  };
}

export function isMetadataLike(h: TextHints): boolean {
  return h.screenLabel || h.formatTags.length > 0 || h.showTime || h.price || h.audi || h.date || h.legend;
}

// ---- privacy scrubbing ---------------------------------------------------------------

export const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Indian mobile numbers (optionally +91 / 0 prefixed) and generic international numbers.
export const PHONE_RE = /(?:\+?91[\s-]?|\b0)?\b[6-9]\d{4}[\s-]?\d{5}\b|\+\d{1,3}[\s-]?\d[\d\s-]{7,}\d/g;

export interface Redactions {
  email: number;
  phone: number;
  token: number;
  urlQuery: number;
}

export const emptyRedactions = (): Redactions => ({ email: 0, phone: 0, token: 0, urlQuery: 0 });

/** Replace emails and phone numbers in human-readable text. */
export function scrubText(text: string, r: Redactions): string {
  return text
    .replace(EMAIL_RE, () => {
      r.email++;
      return '[redacted-email]';
    })
    .replace(PHONE_RE, () => {
      r.phone++;
      return '[redacted-phone]';
    });
}

/** Drop query string and fragment from absolute http(s) URLs; leave other values alone. */
export function stripUrlQuery(value: string, r: Redactions): string {
  const m = /^(https?:\/\/[^?#\s]*)[?#]/i.exec(value.trim());
  if (!m) return value;
  r.urlQuery++;
  return m[1]!;
}

const URL_LIKE_RE = /^(?:https?:\/\/|\/)/i;
const OPAQUE_RE = /^[A-Za-z0-9+/=_\-.:%~]+$/;

/** True for long values with no spaces that look like tokens or encoded payloads. */
export function isOpaqueToken(value: string): boolean {
  const v = value.trim();
  return v.length >= OPAQUE_TOKEN_MIN_LEN && !URL_LIKE_RE.test(v) && OPAQUE_RE.test(v);
}

/** Attributes whose values are geometry or styling, never tokens. */
const GEOMETRY_ATTRS = new Set(['class', 'style', 'd', 'points', 'viewbox', 'transform', 'path']);

/** Human-readable attributes that get phone scrubbing on top of email scrubbing. */
const READABLE_ATTRS = new Set(['title', 'alt', 'placeholder', 'aria-label', 'aria-description', 'aria-valuetext']);

/** Returns the scrubbed value, or null if the attribute must be removed entirely. */
export function scrubAttribute(name: string, value: string, r: Redactions): string | null {
  const n = name.toLowerCase();
  if (n === 'value' || n.startsWith('on')) return null; // form values, inline handlers
  if (GEOMETRY_ATTRS.has(n)) return value;
  let v = stripUrlQuery(value, r);
  if (n === 'srcset') v = v.split(',').map((part) => stripUrlQuery(part.trim(), r)).join(', ');
  if (isOpaqueToken(v)) {
    r.token++;
    return `[redacted-token len=${v.length}]`;
  }
  v = v.replace(EMAIL_RE, () => {
    r.email++;
    return '[redacted-email]';
  });
  if (READABLE_ATTRS.has(n)) v = scrubText(v, r);
  return v;
}

// ---- style clustering ----------------------------------------------------------------

export interface StyleLike {
  backgroundColor: string;
  color: string;
  opacity: string;
  borderColor: string;
  cursor: string;
  fill: string;
  backgroundImage: string;
}

/** Signature used to group seats that are styled the same (likely the same status). */
export function styleSignature(s: StyleLike, classes: string[]): string {
  const bgImg = s.backgroundImage === 'none' ? 'none' : 'url';
  return [
    `bg=${s.backgroundColor}`,
    `fg=${s.color}`,
    `op=${s.opacity}`,
    `bd=${s.borderColor}`,
    `cur=${s.cursor}`,
    `fill=${s.fill}`,
    `img=${bgImg}`,
    `cls=${[...classes].sort().join('.')}`,
  ].join(' | ');
}

export function countBy<T>(items: T[], keyOf: (t: T) => string): { key: string; count: number; first: T }[] {
  const m = new Map<string, { key: string; count: number; first: T }>();
  for (const it of items) {
    const k = keyOf(it);
    const e = m.get(k);
    if (e) e.count++;
    else m.set(k, { key: k, count: 1, first: it });
  }
  return [...m.values()].sort((a, b) => b.count - a.count);
}
