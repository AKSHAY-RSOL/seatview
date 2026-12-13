// Builds the glyph bank from hand-labelled fixtures (fixtures/bms/truth). Pure TS; file
// access lives in tools/build-glyph-bank.ts and the tests.

import { type GlyphBank, type GlyphKind, buildTemplates, emptyBank } from './glyphs.ts';
import type { Segmentation } from './parse.ts';

export interface TruthRow {
  label: string;
  seats: string;
  available: string;
  selected: string;
  bestseller: string;
}

export interface Truth {
  fixture: string;
  pad: number;
  screen: 'top' | 'bottom';
  areas: { name: string; price?: number; rows: string[] }[];
  cross_aisle_after: string[];
  rows: TruthRow[];
}

/** "1-3,7,9-10" -> [1, 2, 3, 7, 9, 10] */
export function expandRange(r: string): number[] {
  return r
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .flatMap((p) => {
      const [a, b] = p.split('-').map(Number) as [number, number | undefined];
      return Array.from({ length: (b ?? a) - a + 1 }, (_, i) => a + i);
    });
}

export interface Sample {
  kind: GlyphKind;
  char: string;
  vec: ArrayLike<number>;
}

/** Pair every glyph the segmenter found with the character the truth says it is. */
export function labelledSamples(seg: Segmentation, truth: Truth): { samples: Sample[]; skipped: string[] } {
  const samples: Sample[] = [];
  const skipped: string[] = [];
  if (seg.rows.length !== truth.rows.length) throw new Error(`${truth.fixture}: ${seg.rows.length} rows found, truth has ${truth.rows.length}`);
  seg.rows.forEach((row, i) => {
    const t = truth.rows[i]!;
    const nums = expandRange(t.seats);
    if (nums.length !== row.seats.length) throw new Error(`${truth.fixture} row ${t.label}: ${row.seats.length} seats found, truth has ${nums.length}`);
    row.seats.forEach((s, j) => {
      const text = String(nums[j]).padStart(truth.pad, '0');
      if (s.numberGlyphs.length !== text.length) {
        skipped.push(`${t.label}${text}: ${s.numberGlyphs.length} glyphs`);
        return;
      }
      s.numberGlyphs.forEach((g, k) => samples.push({ kind: 'seat', char: text[k]!, vec: g.vec }));
    });
    if (row.labelGlyphs.length === t.label.length) row.labelGlyphs.forEach((g, k) => samples.push({ kind: 'row', char: t.label[k]!, vec: g.vec }));
    else skipped.push(`row label ${t.label}: ${row.labelGlyphs.length} glyphs`);
  });
  if (seg.headers.length === truth.areas.length) {
    seg.headers.forEach((h, i) => {
      const a = truth.areas[i]!;
      const text = `${a.price !== undefined ? `₹${a.price}` : ''}${a.name}`.replace(/\s+/g, '');
      const glyphs = h.words.flat();
      if (glyphs.length === text.length) glyphs.forEach((g, k) => samples.push({ kind: 'header', char: text[k]!, vec: g.vec }));
      else skipped.push(`header ${a.name}: ${glyphs.length} glyphs for ${text.length} chars`);
    });
  } else skipped.push(`${seg.headers.length} headers found, truth has ${truth.areas.length}`);
  return { samples, skipped };
}

export function buildBank(samples: Sample[]): GlyphBank {
  const bank = emptyBank();
  for (const kind of ['seat', 'row', 'header'] as const) bank.kinds[kind] = buildTemplates(samples.filter((s) => s.kind === kind));
  return bank;
}
