// docs/ASSUMPTIONS.md must list every prior with its current range.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRIORS } from '../src/core/priors.ts';

const doc = readFileSync(join(import.meta.dirname, '..', 'docs', 'ASSUMPTIONS.md'), 'utf8');

describe('ASSUMPTIONS.md', () => {
  it.each(Object.values(PRIORS).map((p) => [p.key, p] as const))('lists %s with its source', (key, p) => {
    const line = doc.split('\n').find((l) => l.startsWith(`| \`${key}\``));
    expect(line, 'run: node tools/write-assumptions.ts').toBeDefined();
    expect(line).toContain(`**${p.source}**`);
  });
});
