// Draws the extension icons (public/icons/icon-<size>.png) in code: a dark tile, an amber
// screen arc and three rows of seats with one amber "best seat". No external assets.
//   node tools/make-icons.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';

type RGBA = [number, number, number, number];
const BG: RGBA = [21, 23, 27, 255];
const SEAT: RGBA = [176, 180, 188, 255];
const ACCENT: RGBA = [229, 180, 84, 255];
const SS = 4; // supersamples per axis

/** Signed distance to a rounded rectangle (design units, 128 grid). */
function roundRect(x: number, y: number, cx: number, cy: number, hw: number, hh: number, r: number): number {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function shade(x: number, y: number): RGBA | null {
  if (roundRect(x, y, 64, 64, 60, 60, 26) > 0) return null;
  // Screen: an arc band near the top.
  const R = 150;
  const d = Math.hypot(x - 64, y - (30 + R));
  if (Math.abs(d - R) < 4 && Math.abs(x - 64) < 36) return ACCENT;
  // Seats: 3 rows × 4.
  const cols = [34, 54.67, 75.33, 96];
  const rows = [58, 78, 98];
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < cols.length; c++) {
      if (roundRect(x, y, cols[c]!, rows[r]!, 7.5, 6.5, 2.5) <= 0) return r === 1 && c === 2 ? ACCENT : SEAT;
    }
  }
  return BG;
}

const out = join(import.meta.dirname, '..', 'public', 'icons');
mkdirSync(out, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const png = new PNG({ width: size, height: size });
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const acc = [0, 0, 0, 0];
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = shade(((px + (sx + 0.5) / SS) / size) * 128, ((py + (sy + 0.5) / SS) / size) * 128);
          if (!c) continue;
          for (let k = 0; k < 3; k++) acc[k]! += c[k]! * c[3];
          acc[3]! += c[3];
        }
      }
      const i = (py * size + px) * 4;
      const a = acc[3]! / (SS * SS);
      png.data[i] = acc[3] ? Math.round(acc[0]! / acc[3]!) : 0;
      png.data[i + 1] = acc[3] ? Math.round(acc[1]! / acc[3]!) : 0;
      png.data[i + 2] = acc[3] ? Math.round(acc[2]! / acc[3]!) : 0;
      png.data[i + 3] = Math.round(a);
    }
  }
  writeFileSync(join(out, `icon-${size}.png`), PNG.sync.write(png));
}
console.log('icons written to', out);
