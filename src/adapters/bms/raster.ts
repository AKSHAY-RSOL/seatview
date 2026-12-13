// Raster helpers for reading BookMyShow's seat-map canvas image. Pure TS: no DOM, so the
// same code runs on fixture PNGs in Node and on live ImageData in the browser.

export interface Raster {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel, row-major (ImageData layout). */
  data: Uint8ClampedArray | Uint8Array;
}

export type RGB = readonly [number, number, number];

/** RGB image composited onto white (canvas layers are partly transparent). */
export interface RgbImage {
  width: number;
  height: number;
  /** 3 bytes per pixel. */
  rgb: Uint8Array;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const WHITE: RGB = [255, 255, 255];

export function compositeOnWhite(r: Raster): RgbImage {
  const n = r.width * r.height;
  const rgb = new Uint8Array(n * 3);
  const d = r.data;
  for (let i = 0; i < n; i++) {
    const a = d[i * 4 + 3]!;
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.round((d[i * 4 + c]! * a + 255 * (255 - a)) / 255);
  }
  return { width: r.width, height: r.height, rgb };
}

export function pixel(img: RgbImage, x: number, y: number): RGB {
  const i = (y * img.width + x) * 3;
  return [img.rgb[i]!, img.rgb[i + 1]!, img.rgb[i + 2]!];
}

/** Sum of absolute channel differences (0..765). */
export const colourDistance = (a: RGB, b: RGB): number =>
  Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);

/** Parse "rgb(r, g, b)" or "rgba(r, g, b, a)". Returns null for anything else. */
export function parseCssRgb(css: string | undefined): RGB | null {
  const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(css ?? '');
  if (!m) return null;
  if (m[4] !== undefined && Number(m[4]) === 0) return null; // fully transparent
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Hue in degrees (0..360) and saturation (0..1) of an RGB colour. */
export function hueSat(c: RGB): { hue: number; sat: number } {
  const [r, g, b] = c.map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return { hue: 0, sat: 0 };
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { hue: (h * 60 + 360) % 360, sat: max === 0 ? 0 : d / max };
}

export const hueDistance = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

export interface Component extends Rect {
  area: number;
}

/**
 * 4-connected components of a binary mask (two-pass union-find).
 * `mask[i]` is non-zero for foreground. Returns one bounding box per component.
 */
export function components(mask: Uint8Array, width: number, height: number): Component[] {
  const labels = new Int32Array(width * height);
  const parent: number[] = [0];
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]!]!;
      a = parent[a]!;
    }
    return a;
  };
  let next = 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!mask[i]) continue;
      const up = y > 0 ? labels[i - width]! : 0;
      const left = x > 0 ? labels[i - 1]! : 0;
      if (!up && !left) {
        parent.push(next);
        labels[i] = next++;
      } else if (up && left) {
        const a = find(up);
        const b = find(left);
        labels[i] = Math.min(a, b);
        if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
      } else {
        labels[i] = up || left;
      }
    }
  }
  const boxes = new Map<number, { x0: number; y0: number; x1: number; y1: number; area: number }>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const l = labels[y * width + x]!;
      if (!l) continue;
      const r = find(l);
      const b = boxes.get(r);
      if (!b) boxes.set(r, { x0: x, y0: y, x1: x, y1: y, area: 1 });
      else {
        if (x < b.x0) b.x0 = x;
        if (x > b.x1) b.x1 = x;
        if (y > b.y1) b.y1 = y;
        b.area++;
      }
    }
  }
  return [...boxes.values()]
    .map((b) => ({ x: b.x0, y: b.y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1, area: b.area }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
}

export function median(values: number[]): number {
  if (values.length === 0) return Number.NaN;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Most common colour in a rectangle, quantised to `step` per channel (bin centre). */
export function modeColour(img: RgbImage, r: Rect, step: number, accept: (c: RGB) => boolean = () => true): RGB | null {
  const counts = new Map<number, { n: number; sum: [number, number, number] }>();
  const x0 = Math.max(0, Math.floor(r.x));
  const y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(img.width, Math.ceil(r.x + r.w));
  const y1 = Math.min(img.height, Math.ceil(r.y + r.h));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const c = pixel(img, x, y);
      if (!accept(c)) continue;
      const key = (Math.floor(c[0] / step) << 16) | (Math.floor(c[1] / step) << 8) | Math.floor(c[2] / step);
      const e = counts.get(key);
      if (e) {
        e.n++;
        e.sum[0] += c[0];
        e.sum[1] += c[1];
        e.sum[2] += c[2];
      } else counts.set(key, { n: 1, sum: [c[0], c[1], c[2]] });
    }
  }
  let best: { n: number; sum: [number, number, number] } | null = null;
  for (const e of counts.values()) if (!best || e.n > best.n) best = e;
  return best ? [Math.round(best.sum[0] / best.n), Math.round(best.sum[1] / best.n), Math.round(best.sum[2] / best.n)] : null;
}

/** FNV-1a hash over every `stride`-th byte: a cheap "did the canvas change" check. */
export function rasterHash(r: Raster, stride = 7): number {
  let h = 0x811c9dc5;
  const d = r.data;
  for (let i = 0; i < d.length; i += stride) {
    h ^= d[i]!;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
