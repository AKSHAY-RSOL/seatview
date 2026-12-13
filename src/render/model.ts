// Layout + one geometry sample -> plain data the 3D scene is built from. Pure TS (no
// three.js, no DOM) so it can be unit-tested.

import { buildGeometry, prepare } from '../core/geometry.ts';
import { type Params, RECLINER_AREA_RE, RENDER_ASSUMPTIONS, medianParams } from '../core/priors.ts';
import type { CanonicalLayout, SeatStatus } from '../core/schema.ts';
import { type SeatClass, seatClasses } from './classes.ts';

export interface RenderSeat {
  id: string;
  index: number;
  status: SeatStatus;
  bestseller: boolean;
  recliner: boolean;
  /** Seat centre on the floor of its row. */
  x: number;
  floorY: number;
  z: number;
  eyeY: number;
  width: number;
  gridRow: number;
  label: string;
  /** Row letter as read ("" if unread). */
  rowLabel: string;
  /** Index into RenderModel.classes. */
  classIndex: number;
}

export interface RiserSegment {
  x0: number;
  x1: number;
}

export interface RenderRow {
  gridRow: number;
  z: number;
  floorY: number;
  pitch: number;
  /** Floor pieces between aisles: aisles show as gaps. */
  segments: RiserSegment[];
}

/** Where a row's letter goes: just outside its outermost seats, on both sides. */
export interface RowEnd {
  gridRow: number;
  /** Row letter as read from BookMyShow; "?" if it could not be read. */
  label: string;
  /** Outer edges of the row's leftmost and rightmost seats. */
  xLeft: number;
  xRight: number;
  z: number;
  floorY: number;
  recliner: boolean;
}

export interface RenderModel {
  seats: RenderSeat[];
  rows: RenderRow[];
  rowEnds: RowEnd[];
  /** Seat classes in tier order (cheapest first), with their colours. */
  classes: SeatClass[];
  screen: { width: number; height: number; bottom: number; curved: boolean; curveRadius: number };
  roomDepth: number;
  halfWidth: number;
  params: Params;
}

const CURVED_RE = /\bCURVED?\b/i;

export function buildRenderModel(layout: CanonicalLayout, params: Params = medianParams(layout.formatTags)): RenderModel {
  const prep = prepare(layout);
  const g = buildGeometry(prep, params);
  const classes = seatClasses(layout);
  const classIdx = new Map(classes.map((c, i) => [c.name, i]));
  const seats: RenderSeat[] = layout.seats.map((s, i) => ({
    id: s.id,
    index: i,
    status: s.status,
    bestseller: !!s.bestseller,
    recliner: prep.rowRecliner[s.gridRow] === 1,
    x: g.eyeX[i]!,
    floorY: g.rowFloor[s.gridRow]!,
    z: g.eyeZ[i]!,
    eyeY: g.eyeY[i]!,
    width: g.rowSeatWidth[s.gridRow]!,
    gridRow: s.gridRow,
    label: s.seatNumber || '?',
    rowLabel: s.rowLabel,
    classIndex: classIdx.get(s.areaName) ?? 0,
  }));

  // Floors span the whole hall width (all lattice columns), minus the aisles.
  const allCols = layout.seats.map((s) => s.gridCol);
  const lo = Math.min(...allCols);
  const hi = Math.max(...allCols);
  const rows: RenderRow[] = [];
  for (let r = 0; r < layout.gridRows; r++) {
    const segments: RiserSegment[] = [];
    {
      let start: number | null = null;
      for (let c = lo; c <= hi + 1; c++) {
        const inside = c <= hi && !prep.aisleCol[c];
        if (inside && start === null) start = c;
        if (!inside && start !== null) {
          const xs = g.rowColumnX[r]!;
          const ws = g.rowColumnW[r]!;
          segments.push({ x0: xs[start]! - ws[start]! / 2, x1: xs[c - 1]! + ws[c - 1]! / 2 });
          start = null;
        }
      }
    }
    rows.push({ gridRow: r, z: g.rowZ[r]!, floorY: g.rowFloor[r]!, pitch: g.rowPitch[r]!, segments });
  }

  const rowEnds: RowEnd[] = [];
  for (let r = 0; r < layout.gridRows; r++) {
    const inRow = seats.filter((s) => s.gridRow === r);
    if (inRow.length === 0) continue;
    const left = inRow.reduce((a, b) => (b.x < a.x ? b : a));
    const right = inRow.reduce((a, b) => (b.x > a.x ? b : a));
    const label = layout.rows.find((row) => row.gridRow === r)?.label || layout.seats[left.index]!.rowLabel;
    rowEnds.push({
      gridRow: r,
      label: label || '?',
      xLeft: left.x - left.width / 2,
      xRight: right.x + right.width / 2,
      z: g.rowZ[r]!,
      floorY: g.rowFloor[r]!,
      recliner: prep.rowRecliner[r] === 1,
    });
  }

  const halfWidth = Math.max(g.screen.width / 2, ...seats.map((s) => Math.abs(s.x) + s.width));
  const curved = CURVED_RE.test(layout.formatTags.join(' '));
  const R = RENDER_ASSUMPTIONS.screenCurveRadius;
  return {
    seats,
    rows,
    rowEnds,
    classes,
    screen: {
      width: g.screen.width,
      height: g.screen.height,
      bottom: g.screen.bottom,
      curved,
      curveRadius: ((R.min + R.max) / 2) * g.screen.width,
    },
    roomDepth: g.roomDepth,
    halfWidth,
    params,
  };
}

export const isRecliner = (areaName: string): boolean => RECLINER_AREA_RE.test(areaName);
