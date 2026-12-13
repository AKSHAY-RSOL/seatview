import { describe, expect, it } from 'vitest';
import { buildGeometry, prepare } from '../src/core/geometry.ts';
import { PRIORS, type Params, medianParams } from '../src/core/priors.ts';
import { latinHypercube, mulberry32, sampleParams } from '../src/core/sampling.ts';
import { immersionAngleDeg, sightlineClearance } from '../src/core/scoring.ts';
import { syntheticLayout } from './helpers/synthetic.ts';

const layout = syntheticLayout({ rows: 12, cols: 20, aisleCols: [3, 18], crossAisleRows: [6] });
const prep = prepare(layout);
const p: Params = medianParams([]);
const g = buildGeometry(prep, p);
const t2 = 2 * Math.tan(((p.backRowAngle / 2) * Math.PI) / 180);

describe('sampling', () => {
  it('mulberry32 is deterministic and in [0, 1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const xs = Array.from({ length: 1000 }, () => a());
    expect(xs).toEqual(Array.from({ length: 1000 }, () => b()));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
  });

  it('Latin hypercube uses every stratum exactly once per dimension', () => {
    const n = 64;
    const u = latinHypercube(n, 5, mulberry32(7));
    for (let j = 0; j < 5; j++) {
      const strata = u.map((row) => Math.floor(row[j]! * n)).sort((a, b) => a - b);
      expect(strata).toEqual(Array.from({ length: n }, (_, i) => i));
    }
  });

  it('samples stay inside every prior range and are reproducible', () => {
    const s = sampleParams(['4K ATMOS'], 128, 1);
    expect(sampleParams(['4K ATMOS'], 128, 1)).toEqual(s);
    for (const [k, pr] of Object.entries(PRIORS)) {
      for (const x of s) {
        expect(x[k as keyof typeof PRIORS]).toBeGreaterThanOrEqual(pr.min);
        expect(x[k as keyof typeof PRIORS]).toBeLessThanOrEqual(pr.max);
      }
    }
    // Unknown format: both flat and scope appear, about half each.
    const flat = s.filter((x) => x.aspect === 1.85).length;
    expect(flat).toBeGreaterThan(48);
    expect(flat).toBeLessThan(80);
    expect(new Set(sampleParams(['IMAX 2D'], 16, 1).map((x) => x.aspect))).toEqual(new Set([1.9]));
  });
});

describe('geometry for one sample', () => {
  it('solves screen width and first-row distance together (fixed point = closed form)', () => {
    const span = g.rowZ[11]! - g.rowZ[0]!;
    const closed = (t2 * span) / (1 - t2 * p.firstRowFactor);
    expect(g.screen.width).toBeCloseTo(closed, 8);
    expect(g.rowZ[0]).toBeCloseTo(p.firstRowFactor * g.screen.width, 8);
    expect(g.iterations).toBeLessThan(100);
  });

  it('gives the back row (on the centre line) exactly the sampled back-row angle', () => {
    expect(immersionAngleDeg(0, g.rowZ[11]!, g.screen.width)).toBeCloseTo(p.backRowAngle, 8);
  });

  it('spaces rows by the pitch, plus the crossing-aisle depth where there is one', () => {
    for (let r = 1; r < 12; r++) {
      const extra = r === 6 ? p.crossAisleDepth : 0;
      expect(g.rowZ[r]! - g.rowZ[r - 1]!).toBeCloseTo(p.rowPitchStandard + extra, 9);
    }
  });

  it('rakes the floor so every row clears the eye in front by c (or more)', () => {
    for (let r = 1; r < 12; r++) {
      expect(g.rowFloor[r]!).toBeGreaterThanOrEqual(g.rowFloor[r - 1]!);
      const clear = sightlineClearance(g.rowEye[r]!, g.rowZ[r]!, g.rowEye[r - 1]!, g.rowZ[r - 1]!, g.screen.bottom);
      expect(clear).toBeGreaterThanOrEqual(p.sightlineClearance - 1e-9);
      // Where the recursion is binding (not the flat-floor bound), clearance is exactly c.
      if (g.rowEye[r]! > g.rowFloor[r - 1]! + p.eyeHeight + 1e-9) expect(clear).toBeCloseTo(p.sightlineClearance, 9);
    }
  });

  it('places seats symmetrically, with aisles as wide as the aisle prior', () => {
    const row0 = layout.seats.map((s, i) => [s, i] as const).filter(([s]) => s.gridRow === 0);
    const xs = row0.map(([, i]) => g.eyeX[i]!);
    expect(xs[0]! + xs[xs.length - 1]!).toBeCloseTo(0, 9); // aisles at 3 and 18 are symmetric
    const left = row0.find(([s]) => s.gridCol === 2)![1];
    const right = row0.find(([s]) => s.gridCol === 4)![1];
    expect(g.eyeX[right]! - g.eyeX[left]!).toBeCloseTo(p.seatWidthStandard + p.aisleWidth, 9);
  });

  it('makes recliner rows deeper, wider and lower-eyed', () => {
    const rl = syntheticLayout({ rows: 4, cols: 10, reclinerRows: [3] });
    const rg = buildGeometry(prepare(rl), p);
    expect(rg.rowZ[3]! - rg.rowZ[2]!).toBeCloseTo(p.rowPitchRecliner + p.areaBreakDepth, 9);
    expect(rg.rowSeatWidth[3]).toBe(p.seatWidthRecliner);
    expect(rg.rowEye[3]! - rg.rowFloor[3]!).toBeCloseTo(p.eyeHeight - p.reclinerEyeDrop, 9);
  });

  it('uses the sampled aspect ratio for the screen height', () => {
    expect(g.screen.height).toBeCloseTo(g.screen.width / p.aspect, 9);
  });
});
