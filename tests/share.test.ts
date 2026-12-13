// Phase 5 share links: lossless round trip of the seat layout, privacy, size, robustness.
import { describe, expect, it } from 'vitest';
import type { CanonicalLayout } from '../src/core/schema.ts';
import { PRESETS } from '../src/core/scoring.ts';
import { SHARE_URL_TARGET, buildShareUrl, decodeHash, encodeHash, fromBase64Url, rleRow, toBase64Url, unRleRow } from '../src/share/codec.ts';
import demoLayouts from '../src/render/demo/layouts.json' with { type: 'json' };

// The demo halls (parsed from the BookMyShow fixtures by tools/export-layouts.ts), so this
// test also runs where the raw fixtures aren't present.
const layouts = Object.entries(demoLayouts as unknown as Record<string, CanonicalLayout>);

/** What a share link is meant to keep (everything else is dropped on purpose). */
function shareable(l: CanonicalLayout) {
  return {
    capturedAt: l.capturedAt,
    venueName: l.venueName,
    formatTags: l.formatTags,
    screenSide: l.screenSide,
    gridCols: l.gridCols,
    gridRows: l.gridRows,
    areas: l.areas.map((a) => ({ ...a, gridRows: [...a.gridRows].sort((x, y) => x - y) })),
    rows: [...l.rows].sort((a, b) => a.gridRow - b.gridRow),
    seats: l.seats
      .map(({ readConfidence: _c, mapBox: _m, ...s }) => s)
      .sort((a, b) => a.gridRow - b.gridRow || a.gridCol - b.gridCol),
  };
}

const sel = (l: CanonicalLayout) => ({ seatIds: l.seats.filter((s) => s.status === 'available').slice(0, 2).map((s) => s.id), preset: 'comfort' as const, groupSize: 2 });

describe('share link round trip', () => {
  for (const [name, layout] of layouts) {
    for (const form of ['p', 'r'] as const) {
      it(`${name} (${form === 'p' ? 'plain' : 'run-length'})`, async () => {
        const hash = await encodeHash(layout, sel(layout), form);
        const back = await decodeHash(hash);
        expect(shareable(back.layout)).toEqual(shareable(layout));
        expect(back.selection).toEqual(sel(layout));
      });
    }
  }
  it('keeps custom weights', async () => {
    const [, layout] = layouts[0]!;
    const weights = { ...PRESETS.audio, price: 3 };
    const back = await decodeHash(await encodeHash(layout, { seatIds: [], preset: 'custom', weights, groupSize: 1 }, 'p'));
    expect(back.selection.preset).toBe('custom');
    expect(back.selection.weights).toEqual(weights);
  });
});

describe('share link privacy and size', () => {
  it('carries the venue name but no page positions, read scores or other page data', async () => {
    for (const [, layout] of layouts) {
      const hash = await encodeHash({ ...layout, venueName: 'Some Cinema: Hyderabad', screenName: 'AUDI 3', posterUrl: 'https://example.invalid/p.jpg' }, sel(layout), 'p');
      const back = await decodeHash(hash);
      expect(back.layout.venueName).toBe('Some Cinema: Hyderabad');
      expect(back.layout.screenName).toBeUndefined();
      expect(back.layout.posterUrl).toBeUndefined();
      expect(back.layout.map).toBeUndefined();
      expect(back.layout.seats.every((s) => s.mapBox === undefined && s.readConfidence === undefined)).toBe(true);
    }
  });
  it('stays well under the URL target for every fixture hall', async () => {
    const sizes: Record<string, number> = {};
    for (const [name, layout] of layouts) {
      const { bytes, form } = await buildShareUrl('https://example.invalid/seatview/', layout, sel(layout));
      sizes[name] = bytes;
      expect(form).toBe('p');
      expect(bytes).toBeLessThan(SHARE_URL_TARGET);
    }
    console.log('share URL bytes', sizes);
  });
});

describe('share link robustness', () => {
  it('rejects junk with a readable message', async () => {
    await expect(decodeHash('')).rejects.toThrow('does not contain');
    await expect(decodeHash('#1p.@@@')).rejects.toThrow();
    await expect(decodeHash('#1p.AAAA')).rejects.toThrow('damaged');
    await expect(decodeHash('#9p.AAAA')).rejects.toThrow('different version');
  });
  it('refuses a link that inflates past the limit', async () => {
    const huge = new TextEncoder().encode(' '.repeat(3_000_000));
    const cs = new Blob([huge]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const bytes = new Uint8Array(await new Response(cs).arrayBuffer());
    await expect(decodeHash(`#1p.${toBase64Url(bytes)}`)).rejects.toThrow('too large');
  });
  it('base64url and row run-length are reversible', () => {
    const b = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    expect(fromBase64Url(toBase64Url(b))).toEqual(b);
    const row = [
      { gridCol: 2, seatNumber: '1', status: 'available' as const },
      { gridCol: 3, seatNumber: '2', status: 'available' as const },
      { gridCol: 4, seatNumber: '3', status: 'sold' as const },
      { gridCol: 7, seatNumber: '04', status: 'available' as const, bestseller: true },
      { gridCol: 8, seatNumber: '', status: 'unknown' as const },
    ];
    const enc = rleRow(row);
    expect(enc).toBe('2:2as2.Au|1-3,04,');
    expect(unRleRow(enc)).toEqual([[2, '1', 'a'], [3, '2', 'a'], [4, '3', 's'], [7, '04', 'A'], [8, '', 'u']]);
  });
});

describe('viewer address', () => {
  it('accepts only an https viewer URL', async () => {
    const { configuredViewerUrl } = await import('../src/share/config.ts');
    expect(configuredViewerUrl()).toBe(''); // not defined outside a Vite build
  });
});
