import { describe, expect, it } from 'vitest';
import {
  type Box,
  bucketBySize,
  cluster1d,
  emptyRedactions,
  gridScore,
  gridStats,
  isOpaqueToken,
  isSeatSized,
  pickSwatch,
  relativeSide,
  scrubAttribute,
  scrubText,
  stripUrlQuery,
  textHints,
} from '../src/adapters/bms/probe/heuristics';

const grid = (rows: number, cols: number, size = 20, pitch = 24, aisleAfter = -1): Box[] => {
  const out: Box[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const extra = aisleAfter >= 0 && c > aisleAfter ? pitch : 0;
      out.push({ x: c * pitch + extra, y: r * pitch, w: size, h: size });
    }
  return out;
};

describe('seat sizing', () => {
  it('accepts seat-like boxes and rejects banners and slivers', () => {
    expect(isSeatSized({ x: 0, y: 0, w: 22, h: 20 })).toBe(true);
    expect(isSeatSized({ x: 0, y: 0, w: 300, h: 20 })).toBe(false);
    expect(isSeatSized({ x: 0, y: 0, w: 4, h: 4 })).toBe(false);
    expect(isSeatSized({ x: 0, y: 0, w: 40, h: 12 })).toBe(false);
  });
});

describe('grid detection', () => {
  it('clusters 1D values by gap', () => {
    expect(cluster1d([0, 1, 10, 11, 30], 2)).toEqual([[0, 1], [10, 11], [30]]);
  });

  it('counts rows and columns of a grid with an aisle', () => {
    const s = gridStats(grid(5, 10, 20, 24, 4));
    expect(s).toMatchObject({ count: 50, rows: 5, cols: 10, rowConsistency: 1 });
    expect(gridScore(s)).toBe(50);
  });

  it('scores scattered icons as zero', () => {
    const icons: Box[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => ({ x: i * 97, y: i * 61, w: 20, h: 20 }));
    expect(gridScore(gridStats(icons))).toBeLessThan(1);
  });

  it('buckets by size with tolerance', () => {
    const items: Box[] = [
      { x: 0, y: 0, w: 20, h: 20 },
      { x: 0, y: 0, w: 21, h: 20.5 },
      { x: 0, y: 0, w: 30, h: 30 },
    ];
    const b = bucketBySize(items, (x) => x);
    expect(b.map((k) => k.items.length)).toEqual([2, 1]);
  });

  it('finds which side of the seats a label is on', () => {
    const seats = grid(3, 5);
    expect(relativeSide({ x: 0, y: -40, w: 100, h: 10 }, seats)).toBe('above');
    expect(relativeSide({ x: 0, y: 200, w: 100, h: 10 }, seats)).toBe('below');
    expect(relativeSide({ x: 0, y: 0, w: 1, h: 1 }, [])).toBe('unknown');
  });
});

describe('text hints', () => {
  it('spots format tags, show times, prices and the screen label', () => {
    const h = textHints('IMAX 2D | Dolby Atmos · 07:30 PM · ₹ 450');
    expect(h.formatTags).toEqual(['IMAX', '2D', 'DOLBY ATMOS']);
    expect(h.showTime).toBe(true);
    expect(h.price).toBe(true);
    expect(textHints('All eyes this way please!').screenLabel).toBe(true);
    expect(textHints('SCREEN').screenLabel).toBe(true);
  });
});

describe('privacy scrubbing', () => {
  it('redacts emails and Indian phone numbers', () => {
    const r = emptyRedactions();
    expect(scrubText('mail a.b@example.co.in or call +91 98765 43210', r)).toBe('mail [redacted-email] or call [redacted-phone]');
    expect(r).toMatchObject({ email: 1, phone: 1 });
  });

  it('leaves seat numbers and prices alone', () => {
    const r = emptyRedactions();
    expect(scrubText('K 12 · ₹ 450 · Row A 1 2 3', r)).toBe('K 12 · ₹ 450 · Row A 1 2 3');
    expect(r.phone).toBe(0);
  });

  it('strips URL queries and fragments', () => {
    const r = emptyRedactions();
    expect(stripUrlQuery('https://cdn.example.com/p/x.jpg?token=abc#f', r)).toBe('https://cdn.example.com/p/x.jpg');
    expect(stripUrlQuery('javascript:;', r)).toBe('javascript:;');
    expect(r.urlQuery).toBe(1);
  });

  it('redacts long opaque tokens but not geometry or classes', () => {
    const tok = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk';
    expect(isOpaqueToken(tok)).toBe(true);
    const r = emptyRedactions();
    expect(scrubAttribute('data-payload', tok, r)).toBe(`[redacted-token len=${tok.length}]`);
    expect(scrubAttribute('d', 'M0 0L10 10L20 20L30 30L40 40L50 50L60 60Z', r)).toContain('M0');
    expect(scrubAttribute('class', 'aVeryLongObfuscatedClassNameThatIsLongerThanFortyChars', r)).toContain('aVery');
    expect(scrubAttribute('value', 'secret', r)).toBeNull();
    expect(scrubAttribute('onclick', 'doThing()', r)).toBeNull();
  });
});

describe('legend swatches', () => {
  it('picks the small box just left of the text', () => {
    const text: Box = { x: 100, y: 0, w: 60, h: 16 };
    const boxes: Box[] = [
      { x: 80, y: 2, w: 12, h: 12 }, // swatch, gap 8
      { x: 40, y: 2, w: 12, h: 12 }, // further left
      { x: 170, y: 2, w: 12, h: 12 }, // to the right
      { x: 50, y: 0, w: 45, h: 16 }, // too big
    ];
    expect(pickSwatch(text, boxes)).toBe(0);
    expect(pickSwatch(text, [{ x: 80, y: 40, w: 12, h: 12 }])).toBe(-1);
  });
});
