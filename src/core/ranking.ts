// Monte Carlo robust ranking over the priors, and best blocks of k seats. Pure TS.
// Maths in docs/ALGORITHM.md §4.

import { type PreparedLayout, buildGeometry, prepare } from './geometry.ts';
import { DEFAULT_SAMPLES, DEFAULT_SEED, sampleParams } from './sampling.ts';
import type { CanonicalLayout } from './schema.ts';
import { NF, type Weights, PRESETS, seatFeatures, staticFeatures, weightedScore } from './scoring.ts';

/** A seat whose P(top 5) is below this is flagged "depends on unknown theatre geometry". */
export const ROBUST_P_TOP5 = 0.3;
export const TOP_A = 5;
export const TOP_B = 10;

export interface RankOptions {
  weights?: Weights;
  samples?: number;
  seed?: number;
  /** Group size for blocks (1 = no blocks). */
  groupSize?: number;
  /** Block score: the weakest seat, or the mean of the seats. */
  blockMode?: 'min' | 'mean';
  /** Only rank seats in these areas (all if empty/undefined). */
  areas?: string[];
}

export interface Band {
  p10: number;
  p50: number;
  p90: number;
}

export interface SeatStats {
  id: string;
  index: number;
  medianScore: number;
  q25: number;
  q75: number;
  pTop5: number;
  pTop10: number;
  thetaDeg: Band;
  distance: Band;
  upwardDeg: Band;
  /** P(top 5) ≥ ROBUST_P_TOP5. */
  robust: boolean;
}

export interface BlockStats {
  ids: string[];
  gridRow: number;
  medianScore: number;
  pTopBlock: number;
  /** Taking this block would leave a single free seat stranded in the row. */
  leavesOrphan: boolean;
}

export interface RankResult {
  samples: number;
  seed: number;
  /** Rankable seats (available/selected, in the chosen areas), best first. */
  seats: SeatStats[];
  /** Blocks of `groupSize` adjacent rankable seats, best first (empty if groupSize ≤ 1). */
  blocks: BlockStats[];
}

const RANKABLE = new Set(['available', 'selected']);

/** Linear-interpolated quantile of a sorted array. */
export function quantile(sorted: ArrayLike<number>, q: number): number {
  if (sorted.length === 0) return Number.NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

const band = (sorted: Float64Array): Band => ({ p10: quantile(sorted, 0.1), p50: quantile(sorted, 0.5), p90: quantile(sorted, 0.9) });

/** Runs of rankable seats in consecutive lattice columns, per row; windows of k inside. */
export function enumerateBlocks(prep: PreparedLayout, candidates: number[], k: number): { seats: number[]; row: number; orphan: boolean }[] {
  if (k <= 1) return [];
  const byRow = new Map<number, number[]>();
  for (const i of candidates) {
    const r = prep.seatRow[i]!;
    let list = byRow.get(r);
    if (!list) byRow.set(r, (list = []));
    list.push(i);
  }
  const blocks: { seats: number[]; row: number; orphan: boolean }[] = [];
  for (const [row, list] of [...byRow.entries()].sort((a, b) => a[0] - b[0])) {
    list.sort((a, b) => prep.seatCol[a]! - prep.seatCol[b]!);
    let start = 0;
    for (let j = 1; j <= list.length; j++) {
      const broken = j === list.length || prep.seatCol[list[j]!]! !== prep.seatCol[list[j - 1]!]! + 1;
      if (!broken) continue;
      const run = list.slice(start, j);
      for (let w = 0; w + k <= run.length; w++) {
        const left = w;
        const right = run.length - (w + k);
        blocks.push({ seats: run.slice(w, w + k), row, orphan: left === 1 || right === 1 });
      }
      start = j;
    }
  }
  return blocks;
}

export function rankSeats(layout: CanonicalLayout, opts: RankOptions = {}): RankResult {
  const weights = opts.weights ?? PRESETS.balanced;
  const N = opts.samples ?? DEFAULT_SAMPLES;
  const seed = opts.seed ?? DEFAULT_SEED;
  const k = opts.groupSize ?? 1;
  const blockMode = opts.blockMode ?? 'min';
  const prep = prepare(layout);
  const st = staticFeatures(prep);
  const areaOk = (a: string): boolean => !opts.areas || opts.areas.length === 0 || opts.areas.includes(a);
  const cand = prep.seatIds.map((_, i) => i).filter((i) => RANKABLE.has(prep.status[i]!) && areaOk(prep.areaName[i]!));
  const S = cand.length;
  const params = sampleParams(layout.formatTags, N, seed);

  // scores[c * N + s]: candidate c in sample s. Same layout for theta/distance/upward.
  const scores = new Float64Array(S * N);
  const theta = new Float64Array(S * N);
  const dist = new Float64Array(S * N);
  const up = new Float64Array(S * N);
  const top5 = new Uint32Array(S);
  const top10 = new Uint32Array(S);
  const feats = new Float64Array(NF);
  const order = new Int32Array(S);
  const sampleScores = new Float64Array(S);

  const blocks = enumerateBlocks(prep, cand, k);
  const candPos = new Map(cand.map((i, c) => [i, c]));
  const blockSeats = blocks.map((b) => b.seats.map((i) => candPos.get(i)!));
  const blockScores = new Float64Array(blocks.length * N);
  const blockWins = new Uint32Array(blocks.length);

  for (let s = 0; s < N; s++) {
    const g = buildGeometry(prep, params[s]!);
    for (let c = 0; c < S; c++) {
      const m = seatFeatures(g, prep, st, cand[c]!, feats);
      const v = weightedScore(feats, weights);
      sampleScores[c] = v;
      scores[c * N + s] = v;
      theta[c * N + s] = m.thetaDeg;
      dist[c * N + s] = m.distance;
      up[c * N + s] = m.upwardDeg;
      order[c] = c;
    }
    // Ties broken by candidate index, so results are deterministic.
    order.sort((a, b) => sampleScores[b]! - sampleScores[a]! || a - b);
    for (let r = 0; r < Math.min(TOP_B, S); r++) {
      const c = order[r]!;
      if (r < TOP_A) top5[c]!++;
      top10[c]!++;
    }
    let best = -1;
    let bestScore = -Infinity;
    for (let b = 0; b < blocks.length; b++) {
      const seats = blockSeats[b]!;
      let v = blockMode === 'min' ? Infinity : 0;
      for (const c of seats) v = blockMode === 'min' ? Math.min(v, sampleScores[c]!) : v + sampleScores[c]! / seats.length;
      blockScores[b * N + s] = v;
      if (v > bestScore) {
        bestScore = v;
        best = b;
      }
    }
    if (best >= 0) blockWins[best]!++;
  }

  const seats: SeatStats[] = cand.map((i, c) => {
    const sc = scores.slice(c * N, c * N + N).sort();
    const pTop5 = top5[c]! / N;
    return {
      id: prep.seatIds[i]!,
      index: i,
      medianScore: quantile(sc, 0.5),
      q25: quantile(sc, 0.25),
      q75: quantile(sc, 0.75),
      pTop5,
      pTop10: top10[c]! / N,
      thetaDeg: band(theta.slice(c * N, c * N + N).sort()),
      distance: band(dist.slice(c * N, c * N + N).sort()),
      upwardDeg: band(up.slice(c * N, c * N + N).sort()),
      robust: pTop5 >= ROBUST_P_TOP5,
    };
  });
  seats.sort((a, b) => b.pTop5 - a.pTop5 || b.pTop10 - a.pTop10 || b.medianScore - a.medianScore || a.index - b.index);

  const blockStats: BlockStats[] = blocks.map((b, j) => ({
    ids: b.seats.map((i) => prep.seatIds[i]!),
    gridRow: b.row,
    medianScore: quantile(blockScores.slice(j * N, j * N + N).sort(), 0.5),
    pTopBlock: blockWins[j]! / N,
    leavesOrphan: b.orphan,
  }));
  blockStats.sort((a, b) => b.pTopBlock - a.pTopBlock || b.medianScore - a.medianScore || a.gridRow - b.gridRow);

  return { samples: N, seed, seats, blocks: blockStats };
}
