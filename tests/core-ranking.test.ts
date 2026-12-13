import { describe, expect, it } from 'vitest';
import { prepare } from '../src/core/geometry.ts';
import { enumerateBlocks, quantile, rankSeats } from '../src/core/ranking.ts';
import { syntheticLayout } from './helpers/synthetic.ts';

describe('robust ranking on a 12 × 20 hall (golden)', () => {
  const layout = syntheticLayout({ rows: 12, cols: 20 });
  const res = rankSeats(layout, { samples: 256, seed: 1 });
  const seat = (id: string) => layout.seats.find((s) => s.id === id)!;

  it('is reproducible for a fixed seed', () => {
    expect(rankSeats(layout, { samples: 256, seed: 1 })).toEqual(res);
  });

  it('P(top 5) sums to 5 and P(top 10) to 10 over all seats', () => {
    expect(res.seats.reduce((a, s) => a + s.pTop5, 0)).toBeCloseTo(5, 9);
    expect(res.seats.reduce((a, s) => a + s.pTop10, 0)).toBeCloseTo(10, 9);
  });

  it('puts the winners on the centre line, away from the front rows', () => {
    // Hand prediction: immersion and distortion peak on the centre line (cols 9-10),
    // neck strain rules out the front rows, audio favours ~2/3 of the depth.
    for (const s of res.seats.slice(0, 5)) {
      expect(Math.abs(seat(s.id).gridCol - 9.5)).toBeLessThanOrEqual(2.5);
      expect(seat(s.id).gridRow).toBeGreaterThanOrEqual(3);
    }
  });

  it('flags robustness by P(top 5) ≥ 0.3 (near-identical centre seats share that probability)', () => {
    for (const s of res.seats) expect(s.robust).toBe(s.pTop5 >= 0.3);
  });

  it('reports bands with p10 ≤ p50 ≤ p90', () => {
    for (const s of res.seats) {
      for (const b of [s.thetaDeg, s.distance, s.upwardDeg]) {
        expect(b.p10).toBeLessThanOrEqual(b.p50);
        expect(b.p50).toBeLessThanOrEqual(b.p90);
      }
      expect(s.q25).toBeLessThanOrEqual(s.medianScore);
      expect(s.medianScore).toBeLessThanOrEqual(s.q75);
    }
  });

  it('ranks only bookable seats in the chosen areas', () => {
    const l = syntheticLayout({ rows: 4, cols: 6, reclinerRows: [3], status: (r, c) => (c === 0 ? 'sold' : c === 1 ? 'unknown' : c === 2 ? 'selected' : 'available') });
    const r = rankSeats(l, { samples: 32 });
    const statuses = new Set(r.seats.map((s) => l.seats.find((x) => x.id === s.id)!.status));
    expect(statuses).toEqual(new Set(['available', 'selected']));
    const recl = rankSeats(l, { samples: 32, areas: ['RECLINERS'] });
    expect(recl.seats.every((s) => l.seats.find((x) => x.id === s.id)!.areaName === 'RECLINERS')).toBe(true);
  });
});

describe('blocks of k seats', () => {
  // One row: F F S F F F A F F   (F free, S sold, A aisle column)
  const l = syntheticLayout({ rows: 2, cols: 8, aisleCols: [6], status: (r, c) => (r === 0 && c === 2 ? 'sold' : 'available') });
  const prep = prepare(l);
  const row0 = l.seats.map((s, i) => [s, i] as const).filter(([s]) => s.gridRow === 0 && s.status !== 'sold').map(([, i]) => i);

  it('never crosses a sold seat or an aisle, and flags stranded single seats', () => {
    const blocks = enumerateBlocks(prep, row0, 2).map((b) => ({ cols: b.seats.map((i) => l.seats[i]!.gridCol), orphan: b.orphan }));
    expect(blocks).toEqual([
      { cols: [0, 1], orphan: false },
      { cols: [3, 4], orphan: true }, // leaves col 5 alone
      { cols: [4, 5], orphan: true }, // leaves col 3 alone
      { cols: [7, 8], orphan: false },
    ]);
  });

  it('ranks blocks with P(best block) summing to 1', () => {
    const r = rankSeats(syntheticLayout({ rows: 8, cols: 12 }), { samples: 64, groupSize: 3 });
    expect(r.blocks.reduce((a, b) => a + b.pTopBlock, 0)).toBeCloseTo(1, 9);
    expect(r.blocks[0]!.ids).toHaveLength(3);
    const mean = rankSeats(syntheticLayout({ rows: 8, cols: 12 }), { samples: 64, groupSize: 3, blockMode: 'mean' });
    expect(mean.blocks[0]!.medianScore).toBeGreaterThanOrEqual(r.blocks[0]!.medianScore);
  });
});

describe('quantile', () => {
  it('interpolates linearly', () => {
    expect(quantile([0, 10], 0.5)).toBe(5);
    expect(quantile([1, 2, 3, 4, 5], 0.25)).toBe(2);
  });
});
