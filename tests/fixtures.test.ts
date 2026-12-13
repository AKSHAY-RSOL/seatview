// Every pixel fixture has a readable canvas image and a matching ground-truth file.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = join(import.meta.dirname, '..', 'fixtures', 'bms');
const truthFiles = readdirSync(join(DIR, 'truth')).filter((f) => f.endsWith('.truth.json'));

const expand = (r: string): number[] =>
  r
    .split(',')
    .filter(Boolean)
    .flatMap((p) => {
      const [a, b] = p.split('-').map(Number);
      return Array.from({ length: (b ?? a!) - a! + 1 }, (_, i) => a! + i);
    });

describe('bms fixtures', () => {
  it('has ground truth for the pixel fixtures', () => expect(truthFiles.length).toBeGreaterThanOrEqual(5));
  for (const f of truthFiles) {
    it(`${f} points at a probe v3 snapshot with an on-screen canvas image`, () => {
      const truth = JSON.parse(readFileSync(join(DIR, 'truth', f), 'utf8'));
      const snap = JSON.parse(readFileSync(join(DIR, truth.fixture), 'utf8'));
      expect(snap.schema).toBe('seatview-probe/3');
      expect(snap.detection.seatMapKind).toBe('canvas');
      const ok = snap.canvasStacks.filter((k: { pixels: { status: string } | null }) => k.pixels?.status === 'ok');
      expect(ok.length).toBeGreaterThan(0);
      expect(ok[0].pixels.pngDataUrl).toMatch(/^data:image\/png;base64,/);
      for (const row of truth.rows) {
        const seats = new Set(expand(row.seats));
        for (const n of [...expand(row.available), ...expand(row.selected), ...expand(row.bestseller ?? '')]) expect(seats.has(n)).toBe(true);
      }
    });
  }
});
