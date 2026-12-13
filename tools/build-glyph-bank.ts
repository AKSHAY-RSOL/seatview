// Rebuild src/adapters/bms/glyph-bank.json from the hand-labelled fixtures.
//   node tools/build-glyph-bank.ts
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildBank, labelledSamples } from '../src/adapters/bms/bank-builder.ts';
import { segment } from '../src/adapters/bms/parse.ts';
import { loadInput, loadTruths } from '../tests/helpers/fixtures.ts';

const all = [];
for (const truth of loadTruths()) {
  const { samples, skipped } = labelledSamples(segment(loadInput(truth.fixture)), truth);
  console.log(`${truth.fixture}: ${samples.length} glyph samples${skipped.length ? `, skipped ${skipped.length}: ${skipped.slice(0, 5).join('; ')}` : ''}`);
  all.push(...samples);
}
const bank = buildBank(all);
const out = join(import.meta.dirname, '..', 'src', 'adapters', 'bms', 'glyph-bank.json');
writeFileSync(out, JSON.stringify(bank) + '\n');
for (const [kind, t] of Object.entries(bank.kinds)) console.log(`${kind}: ${Object.keys(t).join('')}`);
console.log(`wrote ${out}`);
