// Reads the pixels BookMyShow has already drawn on its seat-map canvas in this tab
// (option B, chosen by the user on 2026-12-13). Local only: the image goes into the
// downloaded snapshot and nowhere else. We copy the canvas onto our own detached canvas
// with drawImage; BookMyShow's canvas and drawing code are never modified or hooked.

export type PixelReadStatus = 'ok' | 'blank' | 'tainted' | 'unsupported' | 'error';

export interface LayerPixels {
  status: PixelReadStatus;
  /** Backing-store size in device pixels. */
  width: number;
  height: number;
  /** Share of pixels with alpha > 0. 0 for a blank (e.g. WebGL without preserved buffer). */
  coverage: number;
  /** Most common colours (alpha > 0), quantised to 4 bits per channel, as #rrggbb. */
  topColours: { hex: string; share: number }[];
  error?: string;
}

export interface CanvasPixels {
  /** Status of the composite of all stacked layers. */
  status: PixelReadStatus;
  width: number;
  height: number;
  /** Backing pixels per CSS pixel, x and y. Maps seat pixels back to page positions. */
  scaleX: number;
  scaleY: number;
  /** PNG data URL of the composite (layers drawn in DOM order). Empty unless status is ok. */
  pngDataUrl: string;
  layers: LayerPixels[];
  error?: string;
}

const TOP_COLOURS = 16;
/** Quantisation step for the colour histogram (keeps antialiasing noise down). */
const QUANT_SHIFT = 4;

/** Read one stack of canvases that share a box. `cssW`/`cssH` are the box size in CSS px. */
export function readCanvasStack(doc: Document, stack: HTMLCanvasElement[], cssW: number, cssH: number): CanvasPixels {
  const first = stack[0];
  const width = first?.width ?? 0;
  const height = first?.height ?? 0;
  const base: CanvasPixels = {
    status: 'unsupported',
    width,
    height,
    scaleX: cssW > 0 ? width / cssW : 0,
    scaleY: cssH > 0 ? height / cssH : 0,
    pngDataUrl: '',
    layers: [],
  };
  if (!first || width === 0 || height === 0) return base;

  const out = doc.createElement('canvas');
  out.width = width;
  out.height = height;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = out.getContext('2d', { willReadFrequently: true });
  } catch {
    ctx = null;
  }
  if (!ctx) return base; // no canvas support (e.g. jsdom)

  for (const layer of stack) base.layers.push(readLayer(doc, layer));
  try {
    for (const layer of stack) ctx.drawImage(layer, 0, 0, width, height);
    const data = ctx.getImageData(0, 0, width, height).data;
    const coverage = alphaCoverage(data);
    if (coverage === 0) return { ...base, status: 'blank' };
    return { ...base, status: 'ok', pngDataUrl: out.toDataURL('image/png') };
  } catch (err) {
    return { ...base, ...classifyError(err) };
  }
}

/**
 * Composite a stack of canvases (layers in DOM order) into one ImageData, for live parsing.
 * Same read-only drawImage copy as the probe; no PNG encoding.
 */
export function compositeStack(doc: Document, stack: HTMLCanvasElement[]): { status: PixelReadStatus; image: ImageData | null; error?: string } {
  const first = stack[0];
  if (!first || first.width === 0 || first.height === 0) return { status: 'unsupported', image: null };
  const out = doc.createElement('canvas');
  out.width = first.width;
  out.height = first.height;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { status: 'unsupported', image: null };
  try {
    for (const layer of stack) ctx.drawImage(layer, 0, 0, out.width, out.height);
    const image = ctx.getImageData(0, 0, out.width, out.height);
    return alphaCoverage(image.data) === 0 ? { status: 'blank', image: null } : { status: 'ok', image };
  } catch (err) {
    return { ...classifyError(err), image: null };
  }
}

function readLayer(doc: Document, layer: HTMLCanvasElement): LayerPixels {
  const w = layer.width;
  const h = layer.height;
  const res: LayerPixels = { status: 'unsupported', width: w, height: h, coverage: 0, topColours: [] };
  if (w === 0 || h === 0) return res;
  const c = doc.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return res;
  try {
    ctx.drawImage(layer, 0, 0);
    const data = ctx.getImageData(0, 0, w, h).data;
    const coverage = alphaCoverage(data);
    return {
      status: coverage === 0 ? 'blank' : 'ok',
      width: w,
      height: h,
      coverage,
      topColours: histogram(data),
    };
  } catch (err) {
    return { ...res, ...classifyError(err) };
  }
}

export function alphaCoverage(data: Uint8ClampedArray): number {
  let n = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) n++;
  return data.length ? n / (data.length / 4) : 0;
}

export function histogram(data: Uint8ClampedArray): { hex: string; share: number }[] {
  const counts = new Map<number, number>();
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! === 0) continue;
    const key = ((data[i]! >> QUANT_SHIFT) << 8) | ((data[i + 1]! >> QUANT_SHIFT) << 4) | (data[i + 2]! >> QUANT_SHIFT);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    total++;
  }
  const mid = 1 << (QUANT_SHIFT - 1); // report the centre of each quantisation bin
  const hex2 = (v: number): string => ((v << QUANT_SHIFT) + mid).toString(16).padStart(2, '0');
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOP_COLOURS)
    .map(([k, c]) => ({
      hex: `#${hex2((k >> 8) & 15)}${hex2((k >> 4) & 15)}${hex2(k & 15)}`,
      share: Math.round((c / total) * 10000) / 10000,
    }));
}

function classifyError(err: unknown): { status: PixelReadStatus; error: string } {
  const name = err instanceof Error ? err.name : '';
  const message = err instanceof Error ? err.message : String(err);
  return { status: name === 'SecurityError' ? 'tainted' : 'error', error: `${name}: ${message}`.slice(0, 200) };
}
