// BookMyShow canvas parser against hand-labelled fixtures (fixtures/bms/truth).
import { describe, expect, it } from 'vitest';
import bankJson from '../src/adapters/bms/glyph-bank.json' with { type: 'json' };
import { type Truth, buildBank, expandRange, labelledSamples } from '../src/adapters/bms/bank-builder.ts';
import type { GlyphBank } from '../src/adapters/bms/glyphs.ts';
import type { BmsPageInput } from '../src/adapters/bms/input.ts';
import { type ParseResult, parseBms, segment } from '../src/adapters/bms/parse.ts';
import { aisleRuns } from '../src/core/layout.ts';
import type { CanonicalLayout } from '../src/core/schema.ts';
import { loadInput, loadTruths, venueOf } from './helpers/fixtures.ts';

const bank = bankJson as GlyphBank;
const truths = loadTruths();
const inputs = new Map<string, BmsPageInput>(truths.map((t) => [t.fixture, loadInput(t.fixture)]));
const input = (t: Truth): BmsPageInput => inputs.get(t.fixture)!;

const layoutOf = (r: ParseResult): CanonicalLayout => {
  if (!r.ok) throw new Error(`parse failed: ${r.reason}; ${r.warnings.join('; ')}`);
  return r.layout;
};

/** Rows as drawn (top to bottom) from a layout whose screen is at the bottom. */
const drawnRows = (l: CanonicalLayout) => [...l.rows].sort((a, b) => b.gridRow - a.gridRow);
const seatsOfRow = (l: CanonicalLayout, gridRow: number) => l.seats.filter((s) => s.gridRow === gridRow).sort((a, b) => a.gridCol - b.gridCol);

function expectedStatus(t: Truth['rows'][number], n: number): { status: string; bestseller: boolean } {
  if (expandRange(t.selected).includes(n)) return { status: 'selected', bestseller: false };
  if (expandRange(t.bestseller).includes(n)) return { status: 'available', bestseller: true };
  if (expandRange(t.available).includes(n)) return { status: 'available', bestseller: false };
  return { status: 'sold', bestseller: false };
}

describe.each(truths.map((t) => [t.fixture, t] as const))('%s', (_, truth) => {
  const result = parseBms(input(truth), bank);
  const layout = layoutOf(result);
  const rows = drawnRows(layout);

  it('finds the screen side from the drawing, and row 0 is nearest the screen', () => {
    expect(layout.screenSide).toEqual({ value: truth.screen, source: 'bms' });
    expect(rows[rows.length - 1]!.gridRow).toBe(0);
  });

  it('finds every seat, row by row', () => {
    expect(rows.map((r) => seatsOfRow(layout, r.gridRow).length)).toEqual(truth.rows.map((r) => expandRange(r.seats).length));
  });

  it('reads every seat number and status exactly', () => {
    const wrong: string[] = [];
    rows.forEach((r, i) => {
      const t = truth.rows[i]!;
      const nums = expandRange(t.seats);
      seatsOfRow(layout, r.gridRow).forEach((s, j) => {
        const n = nums[j]!;
        const want = String(n).padStart(truth.pad, '0');
        const st = expectedStatus(t, n);
        if (s.seatNumber !== want) wrong.push(`${t.label}${want}: number read as "${s.seatNumber}"`);
        if (s.status !== st.status || !!s.bestseller !== st.bestseller) wrong.push(`${t.label}${want}: ${s.status}${s.bestseller ? '+bestseller' : ''}, want ${st.status}${st.bestseller ? '+bestseller' : ''}`);
      });
    });
    expect(wrong).toEqual([]);
  });

  it('reads the row letters', () => {
    expect(rows.map((r) => r.label)).toEqual(truth.rows.map((r) => r.label));
  });

  it('reads area names and prices from the canvas headers', () => {
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
    const areas = layout.areas.map((a) => ({ name: a.name, price: a.price, rows: a.gridRows.length })).sort(byName);
    expect(areas).toEqual(truth.areas.map((a) => ({ name: a.name, price: a.price, rows: a.rows.length })).sort(byName));
  });

  it('marks cross-aisles and area breaks', () => {
    const cross = rows.filter((r) => r.gapInFront.kind === 'cross-aisle').map((r) => r.label);
    expect(cross).toEqual(truth.cross_aisle_after);
    const breaks = rows.filter((r) => r.gapInFront.kind === 'area-break').length;
    expect(breaks).toBe(truth.areas.length - 1);
  });

  it('is deterministic', () => {
    expect(parseBms(input(truth), bank)).toEqual(result);
  });
});

describe('aisles', () => {
  // Aisle widths in lattice columns, counted by eye on the fixture images.
  const expected: Record<string, number[]> = { art: [2, 2], prasads: [2], aparna: [1] };
  it.each(truths.map((t) => [t.fixture, t] as const))('%s', (_, truth) => {
    const l = layoutOf(parseBms(input(truth), bank));
    expect(aisleRuns(l).map(([a, b]) => b - a + 1)).toEqual(expected[venueOf(truth)]);
  });
});

describe('glyph bank generalises to an unseen venue', () => {
  const venues = [...new Set(truths.map(venueOf))];
  const segs = new Map(truths.map((t) => [t.fixture, segment(input(t))]));
  it.each(venues)('held out: %s', (venue) => {
    const train = truths.filter((t) => venueOf(t) !== venue).flatMap((t) => labelledSamples(segs.get(t.fixture)!, t).samples);
    const heldBank = buildBank(train);
    let digits = 0;
    let labelsRight = 0;
    const labelsWrong: string[] = [];
    for (const truth of truths.filter((t) => venueOf(t) === venue)) {
      const l = layoutOf(parseBms(input(truth), heldBank));
      const rows = drawnRows(l);
      rows.forEach((r, i) => {
        const t = truth.rows[i]!;
        const nums = expandRange(t.seats);
        seatsOfRow(l, r.gridRow).forEach((s, j) => {
          expect(s.seatNumber).toBe(String(nums[j]).padStart(truth.pad, '0'));
          digits++;
        });
        // Row letters: either right, or left empty (never a wrong letter).
        if (r.label === t.label) labelsRight++;
        else if (r.label !== '') labelsWrong.push(`${t.label} read as ${r.label}`);
      });
    }
    // Area headers: a price is right or absent; every character read is right ("?" = unread).
    for (const truth of truths.filter((t) => venueOf(t) === venue)) {
      const l = layoutOf(parseBms(input(truth), heldBank));
      for (const a of l.areas) {
        const want = truth.areas.find((t) => t.name.length === a.name.length && [...a.name].every((ch, k) => ch === '?' || ch === t.name[k]));
        expect(want, `area "${a.name}" matches no true area`).toBeDefined();
        if (a.price !== undefined) expect(a.price).toBe(want!.price);
      }
    }
    expect(digits).toBeGreaterThan(0);
    expect(labelsWrong).toEqual([]);
    expect(labelsRight).toBeGreaterThan(0);
  });
});

describe('failure modes', () => {
  const truth = truths.find((t) => venueOf(t) === 'art')!;

  it('asks for the screen side when the screen drawing is missing', () => {
    const base = input(truth);
    const data = new Uint8ClampedArray(base.canvas.image.data);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 2]! >= 200 && data[i + 2]! - data[i]! >= 25) data[i] = data[i + 1] = data[i + 2] = 255; // erase blue
    }
    const noScreen: BmsPageInput = { ...base, canvas: { ...base.canvas, image: { ...base.canvas.image, data } } };
    const r = parseBms(noScreen, bank);
    expect(r).toMatchObject({ ok: false, reason: 'screen-side-unknown' });
    const answered = layoutOf(parseBms(noScreen, bank, { screenSide: 'bottom' }));
    expect(answered.screenSide).toEqual({ value: 'bottom', source: 'user' });
  });

  it('reports unknown status instead of guessing when the legend is missing', () => {
    const l = layoutOf(parseBms({ ...input(truth), legend: [] }, bank));
    expect(new Set(l.seats.map((s) => s.status))).toEqual(new Set(['unknown']));
  });
});
