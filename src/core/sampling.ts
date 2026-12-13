// Seeded random numbers and Latin hypercube sampling over the priors. Pure TS.

import { type Params, PRIOR_KEYS, PRIORS, aspectOptions } from './priors.ts';

/** mulberry32: small, fast, seedable PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Latin hypercube: n points in [0,1)^d. Each dimension is cut into n equal strata and every
 * stratum is used exactly once (random order per dimension, random position inside).
 * Returns u[i][j] for sample i, dimension j.
 */
export function latinHypercube(n: number, d: number, rand: () => number): number[][] {
  const u = Array.from({ length: n }, () => new Array<number>(d).fill(0));
  for (let j = 0; j < d; j++) {
    const perm = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const k = Math.floor(rand() * (i + 1));
      [perm[i], perm[k]] = [perm[k]!, perm[i]!];
    }
    for (let i = 0; i < n; i++) u[i]![j] = (perm[i]! + rand()) / n;
  }
  return u;
}

export const DEFAULT_SAMPLES = 512;
export const DEFAULT_SEED = 20261213;

/**
 * Draw parameter samples: every prior uniform on [min, max] (we have no information that
 * favours any value inside a range), aspect ratio from the format tags' discrete options.
 */
export function sampleParams(formatTags: string[], n = DEFAULT_SAMPLES, seed = DEFAULT_SEED): Params[] {
  const aspects = aspectOptions(formatTags);
  const d = PRIOR_KEYS.length + 1;
  const u = latinHypercube(n, d, mulberry32(seed));
  return u.map((row) => {
    const p = {} as Record<(typeof PRIOR_KEYS)[number], number>;
    PRIOR_KEYS.forEach((k, j) => {
      p[k] = PRIORS[k].min + row[j]! * (PRIORS[k].max - PRIORS[k].min);
    });
    // Aspect: walk the cumulative weights with the last LHS coordinate.
    let acc = 0;
    let aspect = aspects[aspects.length - 1]!.value;
    for (const a of aspects) {
      acc += a.weight;
      if (row[d - 1]! < acc) {
        aspect = a.value;
        break;
      }
    }
    return { ...p, aspect };
  });
}
