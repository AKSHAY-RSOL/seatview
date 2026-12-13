// docs/RULES.md rule 5: no network requests from the extension. No network APIs or loaders in src/.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '..', 'src');
const FORBIDDEN = /\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket|sendBeacon|EventSource|importScripts|TextureLoader|FileLoader|ImageLoader|FontLoader|GLTFLoader|\.load\(\s*['"`]https?:/;
const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : /\.(ts|html)$/.test(f) ? [join(d, f)] : []));
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('no network code in src/', () => {
  for (const f of files(SRC)) {
    it(f.slice(SRC.length + 1), () => expect(strip(readFileSync(f, 'utf8'))).not.toMatch(FORBIDDEN));
  }
});
