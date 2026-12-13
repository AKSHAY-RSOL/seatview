import { describe, expect, it } from 'vitest';
import { buildGeometry, prepare } from '../src/core/geometry.ts';
import { medianParams, STANDARDS } from '../src/core/priors.ts';
import {
  IMMERSION_TARGET_DEG,
  NF,
  PRESETS,
  fAudio,
  fDistortion,
  fImmersion,
  fNeck,
  fSightline,
  immersionAngleDeg,
  offAxisDeg,
  rlpDistance,
  seatFeatures,
  sightlineClearance,
  staticFeatures,
  upwardAngleDeg,
  weightedScore,
} from '../src/core/scoring.ts';
import { syntheticLayout } from './helpers/synthetic.ts';

describe('feature functions (hand-computed)', () => {
  it('immersion angle: a screen 2·z·tan 20° wide fills 40° on axis', () => {
    expect(immersionAngleDeg(0, 10, 2 * 10 * Math.tan((20 * Math.PI) / 180))).toBeCloseTo(40, 9);
    expect(fImmersion(40)).toBe(1);
    expect(fImmersion(48)).toBeCloseTo(Math.exp(-1), 9);
  });

  it('immersion angle shrinks off axis', () => {
    expect(immersionAngleDeg(3, 10, 8)).toBeLessThan(immersionAngleDeg(0, 10, 8));
  });

  it('off-axis angle and its 35°→45° ramp', () => {
    expect(offAxisDeg(0, 0, 10)).toBe(0);
    expect(offAxisDeg(10, 0, 10)).toBeCloseTo(45, 9);
    expect(fDistortion(35)).toBe(1);
    expect(fDistortion(40)).toBeCloseTo(0.5, 9);
    expect(fDistortion(45)).toBe(0);
  });

  it('neck: 45° up to a screen top 1 m above the eye at 1 m', () => {
    expect(upwardAngleDeg(0, 1, 1)).toBeCloseTo(45, 9);
    expect(fNeck(35)).toBe(1);
    expect(fNeck(40)).toBeCloseTo(0.5, 9);
    expect(fNeck(45)).toBe(0);
  });

  it('sightline clearance over the eye in front', () => {
    // eye (z 10, y 2), screen bottom 1: at z 9 the line is at 1 + 1·0.9 = 1.9; front eye 1.5.
    expect(sightlineClearance(2, 10, 1.5, 9, 1)).toBeCloseTo(0.4, 9);
    expect(fSightline(STANDARDS.sightlineMinM.value)).toBe(1);
    expect(fSightline(STANDARDS.sightlineMinM.value / 2)).toBeCloseTo(0.5, 9);
    expect(fSightline(-0.1)).toBe(0);
  });

  it('audio is best at the reference listening position', () => {
    expect(rlpDistance(0, 20, 30)).toBe(0);
    expect(fAudio(0)).toBe(1);
    expect(fAudio(0.25)).toBeCloseTo(Math.exp(-1), 9);
  });
});

describe('features on a synthetic hall', () => {
  const layout = syntheticLayout({ rows: 12, cols: 20 });
  const prep = prepare(layout);
  const g = buildGeometry(prep, medianParams([]));
  const st = staticFeatures(prep);
  const at = (row: number, col: number): number => layout.seats.findIndex((s) => s.gridRow === row && s.gridCol === col);
  const score = (i: number, w = PRESETS.balanced): number => {
    const f = new Float64Array(NF);
    seatFeatures(g, prep, st, i, f);
    return weightedScore(f, w);
  };

  it('a centre seat beats a side seat in the same row, wherever the screen does not overfill the view', () => {
    // Where the centre seat sees more than the 40° immersion target, the bell curve can
    // favour a side seat (less overwhelming); that is intended, so those rows are skipped.
    let checked = 0;
    for (let row = 0; row < 12; row++) {
      const c = at(row, 10);
      if (immersionAngleDeg(g.eyeX[c]!, g.eyeZ[c]!, g.screen.width) > IMMERSION_TARGET_DEG) continue;
      for (const preset of Object.values(PRESETS)) expect(score(c, preset)).toBeGreaterThan(score(at(row, 0), preset));
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(3);
  });

  it('the seat nearest the RLP has the best audio', () => {
    const f = new Float64Array(NF);
    const audio = layout.seats.map((_, i) => {
      seatFeatures(g, prep, st, i, f);
      return f[4]!;
    });
    const zr = STANDARDS.rlpDepthFraction.value * g.roomDepth;
    const dist = layout.seats.map((_, i) => Math.hypot(g.eyeX[i]!, g.eyeZ[i]! - zr));
    const nearest = dist.indexOf(Math.min(...dist));
    expect(audio[nearest]).toBeCloseTo(Math.max(...audio), 12); // symmetric twins tie
  });

  it('sightline only counts when the seat in front is taken', () => {
    const sold = syntheticLayout({ rows: 3, cols: 5, status: (r) => (r === 0 ? 'sold' : 'available') });
    const sp = prepare(sold);
    const sg = buildGeometry(sp, { ...medianParams([]), sightlineClearance: 0.05 });
    const f = new Float64Array(NF);
    const behindSold = sold.seats.findIndex((s) => s.gridRow === 1 && s.gridCol === 2);
    const behindFree = sold.seats.findIndex((s) => s.gridRow === 2 && s.gridCol === 2);
    seatFeatures(sg, sp, staticFeatures(sp), behindSold, f);
    const front = sold.seats.findIndex((s) => s.gridRow === 0 && s.gridCol === 2);
    const clear = sightlineClearance(sg.eyeY[behindSold]!, sg.eyeZ[behindSold]!, sg.eyeY[front]!, sg.eyeZ[front]!, sg.screen.bottom);
    expect(f[3]).toBeCloseTo(Math.min(1, clear / STANDARDS.sightlineMinM.value), 9);
    expect(f[3]).toBeLessThan(1);
    seatFeatures(sg, sp, staticFeatures(sp), behindFree, f);
    expect(f[3]).toBe(1);
  });
});
