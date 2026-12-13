// Share links: a snapshot of the seat layout plus the user's selection and preset, packed
// into the URL hash (never sent to any server: browsers don't send the #fragment).
//
// Privacy (docs/RULES.md rule 6): the payload holds only the seat layout (rows, seats, classes,
// prices, statuses, screen side), the venue name (user decision 2026-12-13), the format
// tags, the capture time and the user's selection/preset. Not page texts, canvas positions
// or read confidences, and nothing about the user.
//
// Pipeline: payload JSON → deflate-raw (CompressionStream) → base64url → "#<v><form>.<data>".
// Form "p" lists seats plainly; form "r" run-length encodes each row, used when the plain
// link would be longer than SHARE_URL_TARGET.

import { z } from 'zod';
import { seatId } from '../core/ids.ts';
import { type CanonicalLayout, CanonicalLayoutSchema, type CanonicalRow, type CanonicalSeat, type SeatStatus } from '../core/schema.ts';
import { FEATURE_KEYS, PRESETS, type PresetName, type Weights } from '../core/scoring.ts';

export const SHARE_VERSION = '1';
/** Longest URL we aim for (bytes); above it the run-length form is used. */
export const SHARE_URL_TARGET = 8000;
/** Refuse to inflate more than this (a hostile link could otherwise expand without end). */
export const MAX_INFLATED_BYTES = 2_000_000;

export interface ShareSelection {
  /** Seat ids the user picked in SeatView. */
  seatIds: string[];
  preset: PresetName | 'custom';
  /** Only for preset "custom". */
  weights?: Weights;
  groupSize: number;
}

export interface SharedView {
  layout: CanonicalLayout;
  selection: ShareSelection;
}

// ---- seat codes ---------------------------------------------------------------------------

const STATUS_CODE: Record<SeatStatus, string> = { available: 'a', selected: 'x', sold: 's', blocked: 'b', unknown: 'u' };
const CODE_STATUS = Object.fromEntries(Object.entries(STATUS_CODE).map(([k, v]) => [v, k])) as Record<string, SeatStatus>;
/** Lower case = plain, upper case = Bestseller. */
const seatCode = (s: Pick<CanonicalSeat, 'status' | 'bestseller'>): string => (s.bestseller ? STATUS_CODE[s.status].toUpperCase() : STATUS_CODE[s.status]);
const GAP_KINDS = ['none', 'cross-aisle', 'area-break'] as const;

// ---- payload --------------------------------------------------------------------------------

const PayloadSchema = z.object({
  /** capturedAt */
  t: z.iso.datetime(),
  /** formatTags */
  f: z.array(z.string().max(80)).max(20),
  /** venueName, as BookMyShow shows it */
  v: z.string().max(160).optional(),
  /** screenSide [value, source] */
  ss: z.tuple([z.enum(['top', 'bottom']), z.enum(['bms', 'user'])]),
  /** areas [name, price | null] */
  a: z.array(z.tuple([z.string().max(80), z.number().nonnegative().nullable()])).max(50),
  /** gridCols */
  c: z.number().int().positive().max(1000),
  /** rows, nearest the screen first: [label, area index (−1 = none), gap kind, empty rows, seats] */
  r: z
    .array(
      z.tuple([
        z.string().max(8),
        z.number().int().min(-1),
        z.number().int().min(0).max(2),
        z.number().min(0).max(1000),
        // plain: [[col, number, code], …]; rle: "<runs>|<numbers>"
        z.union([z.array(z.tuple([z.number().int().nonnegative(), z.string().max(8), z.string().length(1)])), z.string().max(20000)]),
      ]),
    )
    .min(1)
    .max(200),
  /** selection: seat indices in layout order */
  s: z.array(z.number().int().nonnegative()).max(10),
  /** preset name, or weights in FEATURE_KEYS order */
  p: z.union([z.string(), z.array(z.number().min(0).max(100)).length(FEATURE_KEYS.length)]),
  /** group size */
  k: z.number().int().min(1).max(10),
});
type Payload = z.infer<typeof PayloadSchema>;

/** The parts of a layout a share link carries. */
function toPayload(layout: CanonicalLayout, sel: ShareSelection, rle: boolean): Payload {
  const areaIdx = new Map(layout.areas.map((a, i) => [a.name, i]));
  const byRow = new Map<number, CanonicalSeat[]>();
  for (const s of layout.seats) byRow.set(s.gridRow, [...(byRow.get(s.gridRow) ?? []), s]);
  const rows = [...layout.rows].sort((a, b) => a.gridRow - b.gridRow);
  const rowSeats = rows.map((row) => (byRow.get(row.gridRow) ?? []).slice().sort((a, b) => a.gridCol - b.gridCol));
  // Selection by position in the order the seats are written (row by row, left to right).
  const indexOf = new Map(rowSeats.flat().map((s, i) => [s.id, i]));
  return {
    t: layout.capturedAt,
    f: layout.formatTags,
    ...(layout.venueName ? { v: layout.venueName } : {}),
    ss: [layout.screenSide.value, layout.screenSide.source === 'bms' ? 'bms' : 'user'],
    a: layout.areas.map((a) => [a.name, a.price ?? null]),
    c: layout.gridCols,
    r: rows.map((row, ri) => {
      const seats = rowSeats[ri]!;
      return [
        row.label,
        areaIdx.get(row.areaName) ?? -1,
        GAP_KINDS.indexOf(row.gapInFront.kind),
        row.gapInFront.emptyRows,
        rle ? rleRow(seats) : seats.map((s) => [s.gridCol, s.seatNumber, seatCode(s)] as [number, string, string]),
      ];
    }),
    s: sel.seatIds.flatMap((id) => (indexOf.has(id) ? [indexOf.get(id)!] : [])),
    p: sel.preset === 'custom' ? FEATURE_KEYS.map((k) => sel.weights?.[k] ?? PRESETS.balanced[k]) : sel.preset,
    k: sel.groupSize,
  };
}

/** Rebuild the layout. Seats come back in row order; ids are derived exactly as the parser
 *  derives them, so they match the original. */
function fromPayload(p: Payload): SharedView {
  const areas = p.a.map(([name, price]) => ({ name, ...(price !== null ? { price } : {}), gridRows: [] as number[] }));
  const rows: CanonicalRow[] = [];
  const seats: CanonicalSeat[] = [];
  const used = new Set<string>();
  p.r.forEach(([label, ai, gk, empty, spec], gridRow) => {
    const area = ai >= 0 ? areas[ai] : undefined;
    if (ai >= 0 && !area) throw new Error('Share link refers to a missing area.');
    area?.gridRows.push(gridRow);
    const areaName = area?.name ?? '';
    rows.push({ gridRow, label, areaName, gapInFront: { kind: GAP_KINDS[gk]!, emptyRows: empty } });
    const list = typeof spec === 'string' ? unRleRow(spec) : spec;
    for (const [gridCol, seatNumber, code] of list) {
      const status = CODE_STATUS[code.toLowerCase()];
      if (!status) throw new Error(`Unknown seat code "${code}".`);
      if (gridCol >= p.c) throw new Error('Seat outside the hall.');
      seats.push({
        id: seatId(label, seatNumber, gridRow, gridCol, used),
        rowLabel: label,
        seatNumber,
        gridCol,
        gridRow,
        status,
        ...(code !== code.toLowerCase() ? { bestseller: true } : {}),
        areaName,
        ...(area?.price !== undefined ? { price: area.price } : {}),
      });
    }
  });
  const layout = CanonicalLayoutSchema.parse({
    source: 'bms',
    capturedAt: p.t,
    formatTags: p.f,
    ...(p.v ? { venueName: p.v } : {}),
    screenSide: { value: p.ss[0], source: p.ss[1] },
    areas,
    rows,
    seats,
    gridCols: p.c,
    gridRows: rows.length,
  });
  const preset = typeof p.p === 'string' ? ((p.p in PRESETS ? p.p : 'balanced') as PresetName) : 'custom';
  return {
    layout,
    selection: {
      seatIds: p.s.flatMap((i) => (seats[i] ? [seats[i]!.id] : [])),
      preset,
      ...(Array.isArray(p.p) ? { weights: Object.fromEntries(FEATURE_KEYS.map((k, i) => [k, (p.p as number[])[i]!])) as Weights } : {}),
      groupSize: p.k,
    },
  };
}

// ---- run-length rows ----------------------------------------------------------------------

/** "<start>:<count><code>…|<numbers>"; empty lattice columns are ".", numbers are comma
 *  separated with runs of consecutive integers as "a-b" (e.g. "1-12,14"). */
export function rleRow(seats: Pick<CanonicalSeat, 'gridCol' | 'seatNumber' | 'status' | 'bestseller'>[]): string {
  if (!seats.length) return '0:|';
  const start = seats[0]!.gridCol;
  const codes: string[] = [];
  let col = start;
  for (const s of seats) {
    while (col < s.gridCol) {
      codes.push('.');
      col++;
    }
    codes.push(seatCode(s));
    col++;
  }
  let runs = '';
  for (let i = 0; i < codes.length; ) {
    let j = i;
    while (j < codes.length && codes[j] === codes[i]) j++;
    runs += `${j - i > 1 ? j - i : ''}${codes[i]}`;
    i = j;
  }
  return `${start}:${runs}|${rleNumbers(seats.map((s) => s.seatNumber))}`;
}

function rleNumbers(nums: string[]): string {
  const out: string[] = [];
  for (let i = 0; i < nums.length; ) {
    const n = nums[i]!;
    if (/^\d+$/.test(n)) {
      const step = i + 1 < nums.length && /^\d+$/.test(nums[i + 1]!) ? Number(nums[i + 1]) - Number(n) : 0;
      let j = i + 1;
      if (step === 1 || step === -1) while (j < nums.length && /^\d+$/.test(nums[j]!) && Number(nums[j]) - Number(nums[j - 1]) === step && String(Number(nums[j])) === nums[j]) j++;
      if (j - i >= 3 && String(Number(n)) === n) {
        out.push(`${n}-${nums[j - 1]}`);
        i = j;
        continue;
      }
    }
    out.push(n);
    i++;
  }
  return out.join(',');
}

export function unRleRow(spec: string): [number, string, string][] {
  const m = /^(\d+):([0-9a-zA-Z.]*)\|(.*)$/s.exec(spec);
  if (!m) throw new Error('Bad row in share link.');
  const start = Number(m[1]);
  const cols: [number, string][] = [];
  let col = start;
  for (const [, count, code] of m[2]!.matchAll(/(\d*)([a-zA-Z.])/g)) {
    const n = count ? Number(count) : 1;
    if (n > 1000) throw new Error('Bad row in share link.');
    for (let k = 0; k < n; k++, col++) if (code !== '.') cols.push([col, code!]);
  }
  const nums: string[] = [];
  if (m[3]) {
    for (const tok of m[3].split(',')) {
      const r = /^(\d+)-(\d+)$/.exec(tok);
      if (!r) {
        nums.push(tok);
        continue;
      }
      const a = Number(r[1]);
      const b = Number(r[2]);
      if (Math.abs(b - a) > 1000) throw new Error('Bad row in share link.');
      for (let v = a; a <= b ? v <= b : v >= b; v += a <= b ? 1 : -1) nums.push(String(v));
    }
  }
  if (nums.length !== cols.length) throw new Error('Bad row in share link.');
  return cols.map(([c, code], i) => [c, nums[i]!, code]);
}

// ---- bytes ----------------------------------------------------------------------------------

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream, limit = Number.POSITIVE_INFINITY): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(stream).getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      throw new Error('Share link is too large.');
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('Share link is damaged.');
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

// ---- public API -----------------------------------------------------------------------------

/** The hash part ("#1p.…") for this layout and selection, in the given form. */
export async function encodeHash(layout: CanonicalLayout, sel: ShareSelection, form: 'p' | 'r'): Promise<string> {
  const json = JSON.stringify(toPayload(layout, sel, form === 'r'));
  const deflated = await pipe(new TextEncoder().encode(json), new CompressionStream('deflate-raw'));
  return `#${SHARE_VERSION}${form}.${toBase64Url(deflated)}`;
}

/** Full share URL: plain form unless it would exceed SHARE_URL_TARGET, then run-length. */
export async function buildShareUrl(base: string, layout: CanonicalLayout, sel: ShareSelection): Promise<{ url: string; form: 'p' | 'r'; bytes: number }> {
  const clean = base.split('#')[0]!;
  let form: 'p' | 'r' = 'p';
  let url = clean + (await encodeHash(layout, sel, 'p'));
  if (url.length > SHARE_URL_TARGET) {
    form = 'r';
    url = clean + (await encodeHash(layout, sel, 'r'));
  }
  return { url, form, bytes: url.length };
}

/** Decode a hash ("#1p.…" or without "#"). Throws a readable error for anything invalid. */
export async function decodeHash(hash: string): Promise<SharedView> {
  const m = /^#?(\d+)([pr])\.([A-Za-z0-9_-]+)$/.exec(hash.trim());
  if (!m) throw new Error('This link does not contain a SeatView snapshot.');
  if (m[1] !== SHARE_VERSION) throw new Error('This link was made by a different version of SeatView.');
  let payload: unknown;
  try {
    const bytes = await pipe(fromBase64Url(m[3]!), new DecompressionStream('deflate-raw'), MAX_INFLATED_BYTES);
    payload = JSON.parse(new TextDecoder().decode(bytes));
  } catch (err) {
    throw new Error(err instanceof Error && err.message.startsWith('Share link') ? err.message : 'Share link is damaged.');
  }
  const parsed = PayloadSchema.safeParse(payload);
  if (!parsed.success) throw new Error('Share link is damaged.');
  const isRle = parsed.data.r.every((r) => typeof r[4] === 'string');
  const isPlain = parsed.data.r.every((r) => Array.isArray(r[4]));
  if ((m[2] === 'r' && !isRle) || (m[2] === 'p' && !isPlain)) throw new Error('Share link is damaged.');
  return fromPayload(parsed.data);
}
