/// <reference types="vitest/config" />
import { existsSync } from 'node:fs';
import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';
import { crx } from '@crxjs/vite-plugin';
import manifest from './manifest.config.ts';

const FIXTURE_TESTS = ['tests/fixtures.test.ts', 'tests/bms-parse.test.ts', 'tests/ranking-fixtures.test.ts'];

export default defineConfig({
  plugins: [
    crx({
      manifest,
      // Build the content script as one self-contained IIFE: no loader, no
      // web_accessible_resources the page could probe, no dev-server socket.
      contentScripts: { standaloneFiles: ['src/extension/content/index.ts'] },
      liveReload: false,
    }),
  ],
  // The share viewer is bundled too, so links work without a hosted copy (see src/share/config.ts).
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false, rollupOptions: { input: { viewer: 'src/viewer/index.html' } } },
  define: { __SEATVIEW_VIEWER_URL__: JSON.stringify(process.env.SEATVIEW_VIEWER_URL ?? '') },
  test: {
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
    // The raw BookMyShow captures stay on the developer's machine (not in the repo); the
    // tests that need them run only where fixtures/bms/truth exists.
    exclude: [...configDefaults.exclude, ...(existsSync('fixtures/bms/truth') ? [] : FIXTURE_TESTS)],
  },
});
