import { describe, expect, it } from 'vitest';
import { alphaCoverage, histogram } from '../src/adapters/bms/probe/pixels';

const rgba = (...px: [number, number, number, number][]): Uint8ClampedArray => new Uint8ClampedArray(px.flat());

describe('pixel statistics', () => {
  it('measures alpha coverage', () => {
    expect(alphaCoverage(rgba([0, 0, 0, 0], [255, 255, 255, 255]))).toBe(0.5);
    expect(alphaCoverage(rgba([9, 9, 9, 0]))).toBe(0);
  });

  it('builds a quantised colour histogram, ignoring transparent pixels', () => {
    const h = histogram(rgba([30, 168, 60, 255], [31, 170, 61, 255], [230, 230, 230, 255], [0, 0, 0, 0]));
    expect(h).toEqual([
      { hex: '#18a838', share: 0.6667 },
      { hex: '#e8e8e8', share: 0.3333 },
    ]);
  });
});
