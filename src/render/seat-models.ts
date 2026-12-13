// Seat meshes built from boxes (no external models). Local frame: origin on the floor at the
// seat's centre, x across the seat, y up, the seat faces −z (towards the screen).
// These dimensions only shape the 3D picture; they never feed scores.

import { BoxGeometry, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function box(w: number, h: number, d: number, x: number, y: number, z: number, tiltX = 0): BufferGeometry {
  const g = new BoxGeometry(w, h, d);
  if (tiltX) g.rotateX(tiltX);
  g.translate(x, y, z);
  return g;
}

/** Standard cinema seat for a centre-to-centre width `w`. */
export function standardSeat(w: number): BufferGeometry {
  const sw = w * 0.86;
  const parts = [
    box(sw, 0.1, 0.48, 0, 0.44, 0.02), // cushion
    box(sw, 0.62, 0.09, 0, 0.78, 0.27, -0.2), // back, tilted ~12°
    box(0.05, 0.22, 0.5, -w / 2 + 0.025, 0.55, 0.05), // armrests
    box(0.05, 0.22, 0.5, w / 2 - 0.025, 0.55, 0.05),
    box(sw * 0.8, 0.38, 0.3, 0, 0.19, 0.1), // base
  ];
  const g = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return g;
}

/** Recliner: wider, thicker, padded, with a footrest. */
export function reclinerSeat(w: number): BufferGeometry {
  const sw = w * 0.8;
  const parts = [
    box(sw, 0.16, 0.62, 0, 0.42, 0.0), // thick cushion
    box(sw, 0.78, 0.2, 0, 0.86, 0.36, -0.28), // deep back
    box(sw * 0.9, 0.16, 0.16, 0, 1.24, 0.47, -0.28), // headrest
    box(0.12, 0.34, 0.7, -w / 2 + 0.07, 0.5, 0.05), // padded armrests
    box(0.12, 0.34, 0.7, w / 2 - 0.07, 0.5, 0.05),
    box(sw * 0.9, 0.1, 0.32, 0, 0.3, -0.42, 0.35), // footrest
    box(sw, 0.34, 0.6, 0, 0.17, 0.05), // base
  ];
  const g = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return g;
}

/** Height of the top of the back (for placing labels). */
export const SEAT_BACK_TOP = { standard: 1.1, recliner: 1.32 };
/** Seat back position behind the seat centre (z). */
export const SEAT_BACK_Z = { standard: 0.3, recliner: 0.5 };
