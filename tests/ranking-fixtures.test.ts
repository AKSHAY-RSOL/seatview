// Rank every real fixture: finite numbers, sensible bands, and only bookable seats.
import { describe, expect, it } from 'vitest';
import bankJson from '../src/adapters/bms/glyph-bank.json' with { type: 'json' };
import type { GlyphBank } from '../src/adapters/bms/glyphs.ts';
import { parseBms } from '../src/adapters/bms/parse.ts';
import { rankSeats } from '../src/core/ranking.ts';
import { loadInput, loadTruths } from './helpers/fixtures.ts';

describe.each(loadTruths().map((t) => [t.fixture] as const))('%s', (fixture) => {
  const r = parseBms(loadInput(fixture), bankJson as GlyphBank);
  if (!r.ok) throw new Error(r.reason);
  const layout = r.layout;
  const res = rankSeats(layout, { samples: 128, groupSize: 2 });
  it('ranks every bookable seat with finite scores and ordered bands', () => {
    const bookable = layout.seats.filter((s) => s.status === 'available' || s.status === 'selected').length;
    expect(res.seats).toHaveLength(bookable);
    for (const s of res.seats) {
      for (const v of [s.medianScore, s.thetaDeg.p50, s.distance.p50, s.upwardDeg.p50]) expect(Number.isFinite(v)).toBe(true);
      expect(s.thetaDeg.p10).toBeLessThanOrEqual(s.thetaDeg.p90);
    }
  });
});
