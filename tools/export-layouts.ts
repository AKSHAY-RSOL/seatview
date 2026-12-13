// Parse every fixture into a CanonicalLayout JSON for the render demo.
//   node tools/export-layouts.ts
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import bank from '../src/adapters/bms/glyph-bank.json' with { type: 'json' };
import type { GlyphBank } from '../src/adapters/bms/glyphs.ts';
import { parseBms } from '../src/adapters/bms/parse.ts';
import { loadInput, loadTruths } from '../tests/helpers/fixtures.ts';

const out: Record<string, unknown> = {};
for (const t of loadTruths()) {
  const r = parseBms(loadInput(t.fixture), bank as GlyphBank);
  if (r.ok) out[t.fixture.replace(/\.json$/, '')] = r.layout;
}
const path = join(import.meta.dirname, '..', 'src', 'render', 'demo', 'layouts.json');
writeFileSync(path, JSON.stringify(out));
console.log(`wrote ${Object.keys(out).length} layouts to ${path}`);
