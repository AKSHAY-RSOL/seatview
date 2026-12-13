// @vitest-environment jsdom
// jsdom has no layout engine, so the test assigns each element a fake client rect.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { captureSnapshot } from '../src/adapters/bms/probe/capture';

const rects = new WeakMap<Element, { x: number; y: number; w: number; h: number }>();
const NOW = new Date('2026-12-13T12:00:00.000Z');
const TOKEN = 'U2FsdGVkX19vZW5jcnlwdGVkUGF5bG9hZFRoYXRNdXN0TmV2ZXJCZVN0b3JlZA==';

function place<T extends Element>(el: T, x: number, y: number, w: number, h: number): T {
  rects.set(el, { x, y, w, h });
  return el;
}

function el(tag: string, attrs: Record<string, string> = {}, text?: string): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

const ROWS = ['E', 'D', 'C', 'B', 'A']; // drawn top to bottom, screen at the bottom
const COLS = 10;
const PITCH = 24;
const SIZE = 20;
const AISLE_AFTER = 4; // a one-seat gap after the 5th seat
const isSold = (r: number, c: number): boolean => (r + c) % 4 === 0;

function buildSeatPage(): void {
  document.title = 'Seat layout';
  const header = place(el('header'), 0, 0, 1000, 120);
  const title = place(el('div', { class: 'title-block' }), 10, 10, 400, 40);
  title.append(place(el('h1', {}, 'PVR Example Mall, Somewhere'), 10, 10, 400, 20));
  const sub = place(el('div'), 10, 30, 400, 20);
  sub.append(place(el('span', { style: 'font-size:13px;font-weight:400' }, 'ART Example Cinemas: Somewhere'), 10, 30, 200, 20));
  title.append(sub);
  header.append(title);
  header.append(place(el('span', { style: 'font-weight:700' }, 'IMAX 2D · Audi 3 · 07:30 PM'), 10, 50, 300, 20));
  const profile = place(el('div', { class: 'user-profile-menu' }), 800, 10, 180, 40);
  profile.append(place(el('span', { style: 'font-weight:700' }, 'Hi Akshay'), 800, 10, 100, 20));
  profile.append(place(el('span', { style: 'font-weight:700' }, 'someone@example.com'), 800, 30, 160, 20));
  header.append(profile);
  header.append(
    place(el('img', { src: 'https://assets.example.com/poster.jpg?sig=abc123', alt: 'Movie poster' }), 500, 0, 80, 120),
  );
  document.body.append(header);

  const outer = place(el('div', { class: 'layout-outer' }), 0, 150, 400, 220);
  const map = place(el('div', { class: 'seat-map', 'data-layout': TOKEN }), 0, 150, 400, 160);
  map.append(el('script', {}, 'var secret = 1;'));
  ROWS.forEach((row, r) => {
    const y = 150 + r * PITCH;
    const rowDiv = place(el('div', { class: 'row' }), 0, y, 400, SIZE);
    rowDiv.append(place(el('span', { class: 'row-label' }, row), 0, y, 12, SIZE));
    for (let c = 0; c < COLS; c++) {
      const x = 30 + c * PITCH + (c > AISLE_AFTER ? PITCH : 0);
      const sold = isSold(r, c);
      const a = place(
        el('a', {
          class: sold ? 'seat seat-sold' : 'seat seat-free',
          href: 'javascript:;',
          style: `background-color: ${sold ? 'rgb(200, 200, 200)' : 'rgb(255, 255, 255)'}`,
        }),
        x,
        y,
        SIZE,
        SIZE,
      );
      a.append(place(el('span', {}, String(c + 1)), x, y, SIZE, SIZE)); // nested same-box layer
      rowDiv.append(a);
    }
    map.append(rowDiv);
  });
  outer.append(map);
  outer.append(place(el('div', { class: 'screen' }, 'All eyes this way please!'), 50, 330, 300, 20));
  document.body.append(outer);

  const legend = place(el('div', { class: 'legend' }), 0, 860, 600, 20);
  for (const [i, [name, colour]] of ([['Available', 'rgb(255, 255, 255)'], ['Sold', 'rgb(230, 230, 230)']] as const).entries()) {
    const item = place(el('div'), i * 120, 860, 110, 20);
    item.append(place(el('span', { class: 'sw', style: `background-color: ${colour}` }), i * 120, 864, 12, 12));
    item.append(place(el('span', {}, name), i * 120 + 16, 860, 60, 20));
    legend.append(item);
  }
  document.body.append(legend);

  const footer = place(el('footer'), 0, 900, 1000, 60);
  footer.append(place(el('b', {}, 'Call us on 98765 43210'), 0, 900, 200, 20));
  document.body.append(footer);
}

let original: typeof Element.prototype.getBoundingClientRect;
beforeEach(() => {
  original = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const r = rects.get(this) ?? { x: 0, y: 0, w: 0, h: 0 };
    return { x: r.x, y: r.y, left: r.x, top: r.y, width: r.w, height: r.h, right: r.x + r.w, bottom: r.y + r.h, toJSON() {} } as DOMRect;
  };
});
afterEach(() => {
  Element.prototype.getBoundingClientRect = original;
  document.body.innerHTML = '';
});

describe('captureSnapshot on a DOM seat map', () => {
  it('finds the grid, the container and the screen side', () => {
    buildSeatPage();
    const s = captureSnapshot(document, { extensionVersion: 'test', now: NOW });
    expect(s.detection.seatMapKind).toBe('dom');
    expect(s.detection.mainGroup).toMatchObject({ count: 50, rows: 5, cols: 10, tagCounts: { a: 50 } });
    // Grown from .seat-map to .layout-outer to include the screen label.
    expect(s.container?.classes).toEqual(['layout-outer']);
    expect(s.detection.screenLabelSide).toBe('below');
    // All seat-sized elements in the container are kept: 50 seats plus 5 row labels.
    const seats = s.candidates.filter((c) => c.inMainGroup);
    expect(seats).toHaveLength(50);
    expect(seats.every((c) => c.tag === 'a')).toBe(true);
    expect(s.candidates.filter((c) => !c.inMainGroup).map((c) => c.text)).toEqual(ROWS);
    expect(seats[0]!.layers[0]).toMatchObject({ tag: 'span', text: '1' });
    expect(s.textLabels.map((t) => t.text)).toEqual(expect.arrayContaining(['E', 'A', 'All eyes this way please!']));
  });

  it('groups candidates by style so status classes stand out', () => {
    buildSeatPage();
    const s = captureSnapshot(document, { extensionVersion: 'test', now: NOW });
    let sold = 0;
    ROWS.forEach((_, r) => {
      for (let c = 0; c < COLS; c++) if (isSold(r, c)) sold++;
    });
    const counts = s.styleClusters.map((c) => c.count).sort((a, b) => a - b);
    expect(counts).toEqual([ROWS.length, sold, 50 - sold]); // row labels, sold, free
  });

  it('keeps page metadata but drops personal data, scripts and tokens', () => {
    buildSeatPage();
    const s = captureSnapshot(document, { extensionVersion: 'test', now: NOW });
    const json = JSON.stringify(s);
    expect(json).not.toContain('someone@example.com');
    expect(json).not.toContain('Akshay');
    expect(json).not.toContain('98765');
    expect(json).not.toContain(TOKEN);
    expect(json).not.toContain('secret');
    expect(json).not.toContain('sig=abc123');
    expect(s.container!.outerHTML).not.toContain('<script');
    expect(s.container!.outerHTML).toContain('data-sv-idx="0"');
    expect(s.pageTexts.map((t) => t.text)).toEqual(expect.arrayContaining(['PVR Example Mall, Somewhere', 'ART Example Cinemas: Somewhere', 'IMAX 2D · Audi 3 · 07:30 PM']));
    expect(s.pageTexts.find((t) => t.text.startsWith('IMAX'))!.hints.formatTags).toEqual(['IMAX', '2D']);
    expect(s.images[0]!.src).toBe('https://assets.example.com/poster.jpg');
    expect(s.privacy.skippedSensitiveTexts).toBe(2);
    expect(s.privacy.redactions.token).toBeGreaterThan(0);
    expect(s.legend.map((l) => [l.text, l.swatch?.style.backgroundColor])).toEqual([
      ['Available', 'rgb(255, 255, 255)'],
      ['Sold', 'rgb(230, 230, 230)'],
    ]);
  });

  it('ignores its own UI and is deterministic', () => {
    buildSeatPage();
    const host = place(el('div', { id: 'seatview-probe-host' }), 900, 900, 100, 40);
    host.append(place(el('button', {}, 'Capture snapshot'), 900, 900, 30, 30));
    document.body.append(host);
    const a = captureSnapshot(document, { excludeRoot: host, extensionVersion: 'test', now: NOW });
    const b = captureSnapshot(document, { excludeRoot: host, extensionVersion: 'test', now: NOW });
    expect(JSON.stringify(a)).not.toContain('Capture snapshot');
    expect(a).toEqual(b);
  });
});

describe('captureSnapshot on a canvas seat map', () => {
  it('reports canvas and stores no candidates or pixels', () => {
    document.body.append(place(el('h1', {}, 'Some Cinema'), 0, 0, 300, 30));
    const stage = place(el('div', { class: 'konvajs-content', role: 'presentation' }), 0, 100, 800, 600);
    stage.append(place(el('canvas', { width: '800', height: '600' }), 0, 100, 800, 600));
    stage.append(place(el('canvas', { width: '800', height: '600' }), 0, 100, 800, 600));
    document.body.append(stage);
    const s = captureSnapshot(document, { extensionVersion: 'test', now: NOW });
    expect(s.detection.seatMapKind).toBe('canvas');
    expect(s.candidates).toEqual([]);
    expect(s.container).toBeNull();
    expect(s.canvases).toHaveLength(2);
    expect(s.canvases[0]).toMatchObject({ large: true, widthAttr: 800, heightAttr: 600, siblingsAtSameBox: 1, fallbackChildren: 0 });
    expect(s.canvases[0]!.ancestors[0]).toMatchObject({ tag: 'div', classes: ['konvajs-content'], attrs: { role: 'presentation' } });
    expect(s.a11y.roleCounts).toEqual({});
    // Both layers form one stack; jsdom has no 2D context, so pixels report 'unsupported'.
    expect(s.canvasStacks).toHaveLength(1);
    expect(s.canvasStacks[0]).toMatchObject({ canvasIdx: [0, 1], onScreen: true, pixels: { status: 'unsupported', width: 800, height: 600, scaleX: 1 } });
  });
});
