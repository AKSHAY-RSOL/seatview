// Grid -> 3D theatre for one parameter sample. Pure TS. Maths in docs/ALGORITHM.md §2.
//
// Coordinates: screen plane z = 0; x to the right as seen by the audience; y up, measured
// from the first-row floor; z grows towards the back. Units: metres.

import type { CanonicalLayout, SeatStatus } from './schema.ts';
import { aisleColumns } from './layout.ts';
import { type Params, RECLINER_AREA_RE } from './priors.ts';

/** Topology that doesn't change between samples, prepared once per layout. */
export interface PreparedLayout {
  seatIds: string[];
  seatRow: Int32Array;
  seatCol: Int32Array;
  status: SeatStatus[];
  areaName: string[];
  price: Float64Array; // NaN if unknown
  nRows: number;
  gridCols: number;
  rowRecliner: Uint8Array;
  /** Gap between row n and row n-1 (in front): 0 none, 1 cross-aisle, 2 area break. */
  rowGapKind: Uint8Array;
  rowGapEmpty: Float64Array;
  aisleCol: boolean[];
  /** For aisle columns: length of the aisle run they belong to; 0 otherwise. */
  aisleRunLen: Int32Array;
  /** Index of the seat directly in front (same column, row - 1), or -1. */
  frontSeat: Int32Array;
  /** Indices of seats in the 8 neighbouring lattice cells. */
  neighbours: number[][];
  /** True if the seat is next to an aisle column. */
  besideAisle: Uint8Array;
}

export function prepare(layout: CanonicalLayout): PreparedLayout {
  const n = layout.seats.length;
  const nRows = layout.gridRows;
  const byCell = new Map<number, number>();
  const key = (r: number, c: number): number => r * 10000 + c;
  layout.seats.forEach((s, i) => byCell.set(key(s.gridRow, s.gridCol), i));

  const rowRecliner = new Uint8Array(nRows);
  const rowGapKind = new Uint8Array(nRows);
  const rowGapEmpty = new Float64Array(nRows);
  for (const r of layout.rows) {
    rowRecliner[r.gridRow] = RECLINER_AREA_RE.test(r.areaName) ? 1 : 0;
  }
  // gapInFront of row r is the gap between row r and row r-1 (nearer the screen).
  for (const r of layout.rows) {
    if (r.gridRow === 0) continue;
    rowGapKind[r.gridRow] = r.gapInFront.kind === 'cross-aisle' ? 1 : r.gapInFront.kind === 'area-break' ? 2 : 0;
    rowGapEmpty[r.gridRow] = r.gapInFront.emptyRows;
  }

  const aisleCol = aisleColumns(layout);
  const aisleRunLen = new Int32Array(layout.gridCols);
  for (let c = 0; c < layout.gridCols; ) {
    if (!aisleCol[c]) {
      c++;
      continue;
    }
    let e = c;
    while (e + 1 < layout.gridCols && aisleCol[e + 1]) e++;
    for (let k = c; k <= e; k++) aisleRunLen[k] = e - c + 1;
    c = e + 1;
  }

  const seatRow = new Int32Array(n);
  const seatCol = new Int32Array(n);
  const price = new Float64Array(n);
  const frontSeat = new Int32Array(n);
  const besideAisle = new Uint8Array(n);
  const neighbours: number[][] = [];
  layout.seats.forEach((s, i) => {
    seatRow[i] = s.gridRow;
    seatCol[i] = s.gridCol;
    price[i] = s.price ?? Number.NaN;
    frontSeat[i] = byCell.get(key(s.gridRow - 1, s.gridCol)) ?? -1;
    besideAisle[i] = aisleCol[s.gridCol - 1] || aisleCol[s.gridCol + 1] ? 1 : 0;
    const nb: number[] = [];
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const j = byCell.get(key(s.gridRow + dr, s.gridCol + dc));
        if (j !== undefined) nb.push(j);
      }
    neighbours.push(nb);
  });

  return {
    seatIds: layout.seats.map((s) => s.id),
    seatRow,
    seatCol,
    status: layout.seats.map((s) => s.status),
    areaName: layout.seats.map((s) => s.areaName),
    price,
    nRows,
    gridCols: layout.gridCols,
    rowRecliner,
    rowGapKind,
    rowGapEmpty,
    aisleCol,
    aisleRunLen,
    frontSeat,
    neighbours,
    besideAisle,
  };
}

export interface Screen {
  /** Centre x (0 by construction: seat x is measured from the screen centre line). */
  cx: number;
  /** Bottom edge height above the first-row floor. */
  bottom: number;
  width: number;
  height: number;
}

export interface Geometry {
  eyeX: Float64Array;
  eyeY: Float64Array;
  eyeZ: Float64Array;
  /** Per row: eye distance from the screen, eye elevation, floor elevation, seat width. */
  rowZ: Float64Array;
  rowEye: Float64Array;
  rowFloor: Float64Array;
  rowSeatWidth: Float64Array;
  rowPitch: Float64Array;
  /** Per row, per lattice column: centre x and width (aisle columns share the aisle width). */
  rowColumnX: Float64Array[];
  rowColumnW: Float64Array[];
  screen: Screen;
  roomDepth: number;
  /** Fixed-point iterations used to solve W and the first-row distance together. */
  iterations: number;
}

export const FIXED_POINT_TOL = 1e-12;
export const FIXED_POINT_MAX_ITER = 100;

export function buildGeometry(prep: PreparedLayout, p: Params): Geometry {
  const R = prep.nRows;
  const rowPitch = new Float64Array(R);
  const rowSeatWidth = new Float64Array(R);
  const eyeH = new Float64Array(R);
  for (let r = 0; r < R; r++) {
    const rec = prep.rowRecliner[r] === 1;
    rowPitch[r] = rec ? p.rowPitchRecliner : p.rowPitchStandard;
    rowSeatWidth[r] = rec ? p.seatWidthRecliner : p.seatWidthStandard;
    eyeH[r] = p.eyeHeight - (rec ? p.reclinerEyeDrop : 0);
  }

  // Depth of every row relative to the first: S_n = Σ_{k=1..n} (pitch_k + gap_k).
  const rel = new Float64Array(R);
  for (let r = 1; r < R; r++) {
    const gap = prep.rowGapKind[r] === 1 ? p.crossAisleDepth * Math.max(1, prep.rowGapEmpty[r]!) : prep.rowGapKind[r] === 2 ? p.areaBreakDepth : 0;
    rel[r] = rel[r - 1]! + rowPitch[r]! + gap;
  }
  const span = rel[R - 1]!;

  // Fixed point: W = 2·D_back·tan(θ_back/2), D_back = z_0 + span, z_0 = f·W.
  const t2 = 2 * Math.tan(((p.backRowAngle / 2) * Math.PI) / 180);
  let W = t2 * span;
  let iterations = 0;
  for (; iterations < FIXED_POINT_MAX_ITER; iterations++) {
    const next = t2 * (p.firstRowFactor * W + span);
    const done = Math.abs(next - W) < FIXED_POINT_TOL;
    W = next;
    if (done) break;
  }
  const z0 = p.firstRowFactor * W;
  const rowZ = new Float64Array(R);
  for (let r = 0; r < R; r++) rowZ[r] = z0 + rel[r]!;

  // Rake: eye elevations from the sightline recursion (aiming point = screen bottom).
  const hb = p.screenBottom;
  const c = p.sightlineClearance;
  const rowEye = new Float64Array(R);
  const rowFloor = new Float64Array(R);
  rowEye[0] = eyeH[0]!;
  rowFloor[0] = 0;
  for (let r = 1; r < R; r++) {
    const needed = hb + (rowZ[r]! / rowZ[r - 1]!) * (rowEye[r - 1]! + c - hb);
    rowEye[r] = Math.max(rowFloor[r - 1]! + eyeH[r]!, needed);
    rowFloor[r] = rowEye[r]! - eyeH[r]!;
  }

  // Lateral positions: walk the lattice; aisle columns share the aisle width of their run.
  const n = prep.seatIds.length;
  const eyeX = new Float64Array(n);
  const eyeY = new Float64Array(n);
  const eyeZ = new Float64Array(n);
  const C = prep.gridCols;
  const centres = new Float64Array(C);
  const rowCentres: Float64Array[] = [];
  const rowColumnW: Float64Array[] = [];
  for (let r = 0; r < R; r++) {
    let acc = 0;
    const widths = new Float64Array(C);
    for (let col = 0; col < C; col++) {
      const w = prep.aisleCol[col] ? p.aisleWidth / prep.aisleRunLen[col]! : rowSeatWidth[r]!;
      widths[col] = w;
      centres[col] = acc + w / 2;
      acc += w;
    }
    rowColumnW.push(widths);
    const mid = acc / 2 + p.screenOffset * p.seatWidthStandard;
    const out = new Float64Array(C);
    for (let col = 0; col < C; col++) out[col] = centres[col]! - mid;
    rowCentres.push(out);
  }
  for (let i = 0; i < n; i++) {
    const r = prep.seatRow[i]!;
    eyeX[i] = rowCentres[r]![prep.seatCol[i]!]!;
    eyeY[i] = rowEye[r]!;
    eyeZ[i] = rowZ[r]!;
  }

  return {
    eyeX,
    eyeY,
    eyeZ,
    rowZ,
    rowEye,
    rowFloor,
    rowSeatWidth,
    rowPitch,
    rowColumnX: rowCentres,
    rowColumnW,
    screen: { cx: 0, bottom: hb, width: W, height: W / p.aspect },
    roomDepth: rowZ[R - 1]! + rowPitch[R - 1]! / 2,
    iterations,
  };
}
