// Per-seat features and the weighted score. Pure TS. Maths in docs/ALGORITHM.md §3.
// Limits come from priors.ts STANDARDS; the constants below are tuning choices (how a
// feature turns into 0..1), not standards, and are named as such.

import type { Geometry, PreparedLayout } from './geometry.ts';
import { STANDARDS } from './priors.ts';

const DEG = Math.PI / 180;

/** Tuning: immersion peaks at this horizontal angle. 40° is widely quoted as "THX ideal",
 *  but only by secondary sources (THX itself states 36° from the back row). */
export const IMMERSION_TARGET_DEG = 40;
/** Tuning: width of the immersion bell curve. */
export const IMMERSION_SIGMA_DEG = 8;
/** Tuning: audio falls to 1/e at this distance from the RLP, as a share of room depth. */
export const AUDIO_SIGMA = 0.25;

export const FEATURE_KEYS = ['immersion', 'distortion', 'neck', 'sightline', 'audio', 'aisle', 'privacy', 'price'] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];
export type Weights = Record<FeatureKey, number>;
export const NF = FEATURE_KEYS.length;
const F = Object.fromEntries(FEATURE_KEYS.map((k, i) => [k, i])) as Record<FeatureKey, number>;

/** Presets are tuning choices. */
export const PRESETS: Record<'balanced' | 'immersion' | 'audio' | 'comfort' | 'budget', Weights> = {
  balanced: { immersion: 3, distortion: 2, neck: 2, sightline: 1, audio: 2, aisle: 0, privacy: 1, price: 0 },
  immersion: { immersion: 6, distortion: 2, neck: 1, sightline: 1, audio: 1, aisle: 0, privacy: 0, price: 0 },
  audio: { immersion: 1, distortion: 1, neck: 1, sightline: 1, audio: 6, aisle: 0, privacy: 0, price: 0 },
  comfort: { immersion: 1, distortion: 2, neck: 4, sightline: 2, audio: 1, aisle: 1, privacy: 2, price: 0 },
  budget: { immersion: 2, distortion: 2, neck: 2, sightline: 1, audio: 1, aisle: 0, privacy: 0, price: 5 },
};
export type PresetName = keyof typeof PRESETS;

// ---- feature functions (exported for hand-computed tests) -------------------------------

/** Horizontal angle (deg) the screen fills, for a viewer at lateral offset dx, depth z. */
export function immersionAngleDeg(dx: number, z: number, screenWidth: number): number {
  const a = screenWidth / 2;
  return (Math.atan((dx + a) / z) - Math.atan((dx - a) / z)) / DEG;
}

export function fImmersion(thetaDeg: number): number {
  const u = (thetaDeg - IMMERSION_TARGET_DEG) / IMMERSION_SIGMA_DEG;
  return Math.exp(-u * u);
}

/** Angle (deg) between the line to the screen centre and the screen normal (UNIC §4.2). */
export function offAxisDeg(dx: number, dy: number, z: number): number {
  return Math.atan(Math.hypot(dx, dy) / z) / DEG;
}

/** 1 up to `good`, falling linearly to 0 at `limit`. */
export const ramp = (v: number, good: number, limit: number): number => (v <= good ? 1 : v >= limit ? 0 : (limit - v) / (limit - good));

export const fDistortion = (psiDeg: number): number => ramp(psiDeg, STANDARDS.offAxisGoodDeg.value, STANDARDS.offAxisLimitDeg.value);

/** Upward angle (deg) from the eye to the top of the screen. */
export const upwardAngleDeg = (eyeY: number, screenTop: number, z: number): number => Math.atan((screenTop - eyeY) / z) / DEG;

export const fNeck = (alphaDeg: number): number => ramp(alphaDeg, STANDARDS.neckComfortDeg.value, STANDARDS.neckLimitDeg.value);

/**
 * Clearance (m) of the sightline from this eye to the screen bottom, measured above the eye
 * of the person in front (positive = passes above their eye).
 */
export function sightlineClearance(eyeY: number, z: number, frontEyeY: number, frontZ: number, screenBottom: number): number {
  const lineAtFront = screenBottom + ((eyeY - screenBottom) * frontZ) / z;
  return lineAtFront - frontEyeY;
}

export const fSightline = (clearance: number): number => Math.min(1, Math.max(0, clearance / STANDARDS.sightlineMinM.value));

/** Distance from the reference listening position, as a share of room depth. */
export function rlpDistance(x: number, z: number, roomDepth: number): number {
  const zr = STANDARDS.rlpDepthFraction.value * roomDepth;
  return Math.hypot(x, z - zr) / roomDepth;
}

export function fAudio(d: number): number {
  const u = d / AUDIO_SIGMA;
  return Math.exp(-u * u);
}

// ---- per-layout static features --------------------------------------------------------

const FREE = new Set(['available', 'selected']);

/** Geometry-independent features: aisle, privacy, price (computed once per layout). */
export function staticFeatures(prep: PreparedLayout): { aisle: Float64Array; privacy: Float64Array; price: Float64Array } {
  const n = prep.seatIds.length;
  const aisle = new Float64Array(n);
  const privacy = new Float64Array(n);
  const price = new Float64Array(n);
  const prices = [...prep.price].filter((v) => Number.isFinite(v));
  const lo = prices.length ? Math.min(...prices) : 0;
  const hi = prices.length ? Math.max(...prices) : 0;
  for (let i = 0; i < n; i++) {
    aisle[i] = prep.besideAisle[i]!;
    const nb = prep.neighbours[i]!;
    privacy[i] = nb.length ? nb.filter((j) => FREE.has(prep.status[j]!)).length / nb.length : 1;
    price[i] = hi > lo && Number.isFinite(prep.price[i]!) ? 1 - (prep.price[i]! - lo) / (hi - lo) : 1;
  }
  return { aisle, privacy, price };
}

/** Per-seat metrics shown in the HUD. */
export interface SeatMetrics {
  thetaDeg: number;
  distance: number;
  upwardDeg: number;
}

/**
 * Fill `out` (NF values) with the features of seat i, and return its HUD metrics.
 * The sightline feature applies only when the seat in front is taken (sold/blocked/unknown):
 * an empty seat in front blocks nothing.
 */
export function seatFeatures(
  g: Geometry,
  prep: PreparedLayout,
  st: ReturnType<typeof staticFeatures>,
  i: number,
  out: Float64Array,
): SeatMetrics {
  const x = g.eyeX[i]! - g.screen.cx;
  const y = g.eyeY[i]!;
  const z = g.eyeZ[i]!;
  const W = g.screen.width;
  const top = g.screen.bottom + g.screen.height;
  const cy = g.screen.bottom + g.screen.height / 2;
  const theta = immersionAngleDeg(x, z, W);
  const up = upwardAngleDeg(y, top, z);
  out[F.immersion] = fImmersion(theta);
  out[F.distortion] = fDistortion(offAxisDeg(x, cy - y, z));
  out[F.neck] = fNeck(up);
  const front = prep.frontSeat[i]!;
  out[F.sightline] =
    front >= 0 && !FREE.has(prep.status[front]!)
      ? fSightline(sightlineClearance(y, z, g.eyeY[front]!, g.eyeZ[front]!, g.screen.bottom))
      : 1;
  out[F.audio] = fAudio(rlpDistance(x, z, g.roomDepth));
  out[F.aisle] = st.aisle[i]!;
  out[F.privacy] = st.privacy[i]!;
  out[F.price] = st.price[i]!;
  return { thetaDeg: theta, distance: Math.hypot(x, cy - y, z), upwardDeg: up };
}

/** Weighted mean of the features (0..1). */
export function weightedScore(features: Float64Array, w: Weights): number {
  let s = 0;
  let tw = 0;
  for (let k = 0; k < NF; k++) {
    const wk = w[FEATURE_KEYS[k]!];
    s += wk * features[k]!;
    tw += wk;
  }
  return tw > 0 ? s / tw : 0;
}
