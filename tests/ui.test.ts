// Side panel pieces that don't need WebGL: settings, list text, seat classes, messages,
// highlight geometry.
import { describe, expect, it } from 'vitest';
import { PRESETS } from '../src/core/scoring.ts';
import { intersect, isVisibleIn, seatRects } from '../src/extension/content/highlight.ts';
import { ticketCountFromText } from '../src/adapters/bms/tickets.ts';
import { isOpenPanel, isToContent, isToPanel } from '../src/extension/messages.ts';
import { CLASS_PALETTE, classLabel, classLine, className, formatPrice, seatClasses } from '../src/render/classes.ts';
import { blockLabel, freeText, percent, seatLabel } from '../src/ui/format.ts';
import { DEFAULT_SETTINGS, PRESET_LABELS, PRESET_NAMES, SettingsSchema, sanitizeSettings } from '../src/ui/settings.ts';
import type { CanonicalLayout } from '../src/core/schema.ts';
import { syntheticLayout } from './helpers/synthetic.ts';

describe('settings', () => {
  it('offers every preset, with a label', () => {
    expect(PRESET_NAMES.sort()).toEqual(Object.keys(PRESETS).sort());
    for (const p of PRESET_NAMES) expect(PRESET_LABELS[p]).toBeTruthy();
    expect(SettingsSchema.shape.preset.options).toEqual(expect.arrayContaining([...PRESET_NAMES, 'custom']));
  });
  it('falls back field by field and keeps named presets consistent', () => {
    expect(sanitizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    const s = sanitizeSettings({ preset: 'audio', weights: { immersion: 99 }, groupSize: 4, heat: 'yes', blockMode: 'mean' });
    expect(s.preset).toBe('audio');
    expect(s.weights).toEqual(PRESETS.audio);
    expect(s.groupSize).toBe(4);
    expect(s.heat).toBe(false);
    expect(s.blockMode).toBe('mean');
    expect(sanitizeSettings({ groupSize: 11 }).groupSize).toBe(1);
    const custom = { ...PRESETS.balanced, price: 6 };
    expect(sanitizeSettings({ preset: 'custom', weights: custom }).weights).toEqual(custom);
  });
});

describe('list text', () => {
  it('labels seats and blocks, unread parts as "?"', () => {
    expect(seatLabel({ rowLabel: 'J', seatNumber: '11' })).toBe('J 11');
    expect(seatLabel({ rowLabel: '', seatNumber: '' })).toBe('? ?');
    expect(blockLabel([{ rowLabel: 'J', seatNumber: '10' }, { rowLabel: 'J', seatNumber: '11' }, { rowLabel: 'J', seatNumber: '12' }])).toBe('J 10–12');
    expect(percent(0.891)).toBe('89%');
    expect(formatPrice(295)).toBe('₹295');
    expect(formatPrice(1250)).toBe('₹1,250');
    expect(className('EXECUTIVE')).toBe('Executive');
    expect(className('4K RECLINER')).toBe('4K Recliner');
    expect(className('')).toBe('Unnamed area');
  });
  it('counts free seats', () => {
    const l = syntheticLayout({ rows: 2, cols: 3, aisleCols: [], status: (r, c) => (r === 0 && c === 0 ? 'sold' : 'available') });
    expect(freeText(l)).toBe('5 of 6 seats free');
  });
});

describe('seat classes', () => {
  it('orders classes by price, cheapest first, each with its own colour', async () => {
    const demo = (await import('../src/render/demo/layouts.json', { with: { type: 'json' } })).default as unknown as Record<string, CanonicalLayout>;
    const classes = seatClasses(demo['art-vanasthalipuram-dune-4k-atmos']!);
    expect(classes.map((c) => [c.name, c.price])).toEqual([['GOLD', 295], ['RECLINERS', 350]]);
    expect(classes[0]!.colour).toBe(CLASS_PALETTE[0]);
    expect(classes[1]!.colour).toBe(CLASS_PALETTE[1]);
  });
  it('never shows a half-read class name', () => {
    expect(classLabel({ name: 'LOUNGERS', price: 295 })).toBe('Loungers');
    expect(classLabel({ name: '?L?TINU?', price: 350 })).toBe('₹350 class');
    expect(classLabel({ name: '' })).toBe('Unlabelled seats');
    expect(classLine({ name: 'GOLD', price: 295 })).toBe('Gold · ₹295');
    expect(classLine({ name: '?L?TINU?', price: 350 })).toBe('₹350 class');
    expect(classLine({ name: '' })).toBe('Unlabelled seats · price not read');
  });
  it('puts classes with unknown prices after priced ones, front to back', () => {
    const layout = {
      areas: [
        { name: 'BACK', gridRows: [3, 4] },
        { name: 'FRONT', gridRows: [0, 1] },
        { name: 'MID', price: 200, gridRows: [2] },
      ],
      seats: [],
    };
    expect(seatClasses(layout).map((c) => c.name)).toEqual(['MID', 'FRONT', 'BACK']);
  });
});

describe('messages', () => {
  it('accepts only well-formed requests to the content script', () => {
    expect(isToContent({ type: 'highlight', seatIds: ['J-11'] })).toBe(true);
    expect(isToContent({ type: 'highlight', seatIds: [1] })).toBe(false);
    expect(isToContent({ type: 'screen-side', side: 'top' })).toBe(true);
    expect(isToContent({ type: 'screen-side', side: 'left' })).toBe(false);
    expect(isToContent({ type: 'click-seat', seatIds: ['J-11'] })).toBe(false); // there is no such message
    expect(isToContent(null)).toBe(false);
    expect(isToPanel({ type: 'seat-map', present: true })).toBe(true);
    expect(isOpenPanel({ type: 'open-panel' })).toBe(true);
  });
});

describe('highlight', () => {
  it('places outlines around the drawn seat, scaled if the canvas was resized', () => {
    const l = { boxes: [{ x: 100, y: 50, w: 20, h: 18 }], canvas: { left: 300, top: 120, width: 1208, height: 737 }, map: { cssW: 1208, cssH: 737 } };
    expect(seatRects(l, 3)[0]).toEqual({ left: 397, top: 167, width: 26, height: 24 });
    const half = seatRects({ ...l, canvas: { left: 300, top: 120, width: 604, height: 368.5 } }, 0)[0]!;
    expect(half).toEqual({ left: 350, top: 145, width: 10, height: 9 });
  });
  it('outlines only seats inside the visible part of the map', () => {
    const clip = intersect({ left: 300, top: 120, width: 1208, height: 737 }, { left: 0, top: 0, width: 420, height: 900 });
    expect(clip).toEqual({ left: 300, top: 120, width: 120, height: 737 });
    expect(isVisibleIn({ left: 397, top: 167, width: 26, height: 24 }, clip)).toBe(true);
    expect(isVisibleIn({ left: 600, top: 167, width: 26, height: 24 }, clip)).toBe(false);
  });
});

describe('ticket count', () => {
  it('reads "2 Tickets" and nothing else', () => {
    expect(ticketCountFromText('2 Tickets')).toBe(2);
    expect(ticketCountFromText(' 1 Ticket ')).toBe(1);
    expect(ticketCountFromText('10 Tickets')).toBe(10);
    expect(ticketCountFromText('12 Tickets')).toBeNull();
    expect(ticketCountFromText('Pay ₹ 590')).toBeNull();
    expect(ticketCountFromText('2 Tickets left')).toBeNull();
  });
});

describe('read quality and report links', async () => {
  const { readQuality } = await import('../src/ui/format.ts');
  const { reportCinemaUrl } = await import('../src/ui/links.ts');
  it('flags unread class names, row letters and many unread seat numbers', () => {
    const l = syntheticLayout({ rows: 3, cols: 10, aisleCols: [] });
    expect(readQuality(l).ok).toBe(true);
    const bad = { ...l, areas: l.areas.map((a) => ({ ...a, name: '?L?TINU?' })), rows: l.rows.map((r, i) => (i === 0 ? { ...r, label: '' } : r)) };
    expect(readQuality(bad).parts).toEqual(['class name', 'row letter']);
  });
  it('prefills the cinema in the report link', () => {
    const u = new URL(reportCinemaUrl('PVR Forum: Bengaluru'));
    expect(u.searchParams.get('template')).toBe('cinema-not-supported.yml');
    expect(u.searchParams.get('cinema')).toBe('PVR Forum: Bengaluru');
  });
});
