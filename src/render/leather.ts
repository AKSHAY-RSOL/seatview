// Procedural leather normal map (no external assets). Pure TS: returns RGBA bytes.

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Tileable value noise on a `period`-cell grid. */
function valueNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const w = (a: number): number => ((a % period) + period) % period;
  const c00 = hash(w(x0), w(y0), seed);
  const c10 = hash(w(x0 + 1), w(y0), seed);
  const c01 = hash(w(x0), w(y0 + 1), seed);
  const c11 = hash(w(x0 + 1), w(y0 + 1), seed);
  return c00 * (1 - sx) * (1 - sy) + c10 * sx * (1 - sy) + c01 * (1 - sx) * sy + c11 * sx * sy;
}

/** Leather-like height: pebbled cells (inverted ridged noise) plus fine grain. */
export function leatherHeight(u: number, v: number): number {
  const pebble = 1 - Math.abs(2 * valueNoise(u, v, 24, 1) - 1);
  const grain = valueNoise(u, v, 96, 2);
  const broad = valueNoise(u, v, 6, 3);
  return 0.6 * pebble + 0.25 * grain + 0.15 * broad;
}

/** Tangent-space normal map (RGBA, size × size), tileable. */
export function leatherNormalMap(size = 256, strength = 2.5): Uint8Array {
  const h = new Float64Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = leatherHeight(x / size, y / size);
  const out = new Uint8Array(size * size * 4);
  const at = (x: number, y: number): number => h[((y + size) % size) * size + ((x + size) % size)]!;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      out[i] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      out[i + 3] = 255;
    }
  }
  return out;
}
