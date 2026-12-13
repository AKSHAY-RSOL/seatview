// src/core must stay pure: no DOM, no chrome, no imports from extension/render code.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const CORE = join(import.meta.dirname, '..', 'src', 'core');
const FORBIDDEN_GLOBALS = /\b(document|window|chrome|navigator|localStorage|sessionStorage|HTMLElement|Element|self\.postMessage|fetch|XMLHttpRequest|WebSocket)\b/;
const FORBIDDEN_IMPORTS = /from\s+['"](?:\.\.\/)+(?:extension|render|adapters|viewer)\b|from\s+['"](?:three|troika-three-text)['"]/;

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? tsFiles(p) : p.endsWith('.ts') ? [p] : [];
  });
}

const stripComments = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1').replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""');

describe('core purity', () => {
  const files = tsFiles(CORE);
  it('has files to check', () => expect(files.length).toBeGreaterThan(0));
  for (const f of files) {
    it(`${f.slice(CORE.length + 1)} uses no DOM/chrome/network globals`, () => {
      const src = readFileSync(f, 'utf8');
      expect(stripComments(src)).not.toMatch(FORBIDDEN_GLOBALS);
      expect(src).not.toMatch(FORBIDDEN_IMPORTS);
    });
  }
});
