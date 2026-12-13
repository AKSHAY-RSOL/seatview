// Glyph atlas for seat labels, drawn at runtime with the system font onto a canvas
// (no font asset, no network; decision 2026-12-13). Layout maths is pure; drawing takes
// any 2D context so tests can pass a fake one.

export const ATLAS_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ?';
export const ATLAS_COLS = 8;
export const ATLAS_CELL = 64;
export const ATLAS_ROWS = Math.ceil(ATLAS_CHARS.length / ATLAS_COLS);
const FONT = `600 ${Math.round(ATLAS_CELL * 0.78)}px system-ui, "Segoe UI", Ubuntu, Roboto, sans-serif`;

export interface GlyphInfo {
  col: number;
  row: number;
  /** Advance width as a share of the cell height. */
  advance: number;
}

export interface Atlas {
  glyphs: Map<string, GlyphInfo>;
  width: number;
  height: number;
}

export interface Ctx2DLike {
  font: string;
  fillStyle: string | CanvasGradient | CanvasPattern;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
}

/** Draw every atlas character centred in its cell (white on transparent). */
export function drawAtlas(ctx: Ctx2DLike): Atlas {
  const width = ATLAS_COLS * ATLAS_CELL;
  const height = ATLAS_ROWS * ATLAS_CELL;
  ctx.clearRect(0, 0, width, height);
  ctx.font = FONT;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const glyphs = new Map<string, GlyphInfo>();
  [...ATLAS_CHARS].forEach((ch, i) => {
    const col = i % ATLAS_COLS;
    const row = Math.floor(i / ATLAS_COLS);
    ctx.fillText(ch, col * ATLAS_CELL + ATLAS_CELL / 2, row * ATLAS_CELL + ATLAS_CELL / 2 + ATLAS_CELL * 0.04);
    glyphs.set(ch, { col, row, advance: Math.min(1, ctx.measureText(ch).width / ATLAS_CELL) });
  });
  return { glyphs, width, height };
}

export interface PlacedGlyph {
  col: number;
  row: number;
  /** Centre offset along the text direction, in units of glyph height. */
  dx: number;
  /** Advance width, in units of glyph height. */
  advance: number;
}

/** Lay out a label centred on 0 with the measured advances. Unknown characters become "?". */
export function layoutLabel(text: string, atlas: Pick<Atlas, 'glyphs'>, tracking = 0.04): PlacedGlyph[] {
  const gs = [...text.toUpperCase()].map((ch) => atlas.glyphs.get(ch) ?? atlas.glyphs.get('?')!);
  const total = gs.reduce((a, g) => a + g.advance, 0) + tracking * Math.max(0, gs.length - 1);
  let x = -total / 2;
  return gs.map((g) => {
    const placed = { col: g.col, row: g.row, dx: x + g.advance / 2, advance: g.advance };
    x += g.advance + tracking;
    return placed;
  });
}
