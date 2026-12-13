import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import type { Truth } from '../../src/adapters/bms/bank-builder.ts';
import { type BmsPageInput, type ProbeSnapshotLike, inputFromSnapshot } from '../../src/adapters/bms/input.ts';
import type { Raster } from '../../src/adapters/bms/raster.ts';

export const FIXTURE_DIR = join(import.meta.dirname, '..', '..', 'fixtures', 'bms');

export function decodePngDataUrl(dataUrl: string): Raster {
  const png = PNG.sync.read(Buffer.from(dataUrl.split(',', 2)[1]!, 'base64'));
  return { width: png.width, height: png.height, data: new Uint8Array(png.data.buffer, png.data.byteOffset, png.data.length) };
}

export function loadSnapshot(file: string): ProbeSnapshotLike {
  return JSON.parse(readFileSync(join(FIXTURE_DIR, file), 'utf8')) as ProbeSnapshotLike;
}

export function loadInput(file: string): BmsPageInput {
  return inputFromSnapshot(loadSnapshot(file), decodePngDataUrl);
}

export function loadTruths(): Truth[] {
  return readdirSync(join(FIXTURE_DIR, 'truth'))
    .filter((f) => f.endsWith('.truth.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(FIXTURE_DIR, 'truth', f), 'utf8')) as Truth);
}

/** Venue = first word of the fixture name (art, prasads, aparna). */
export const venueOf = (t: Truth): string => t.fixture.split('-')[0]!;
