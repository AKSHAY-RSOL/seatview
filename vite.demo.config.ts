// Render demo build (not part of the extension):  npx vite build --config vite.demo.config.ts
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/render/demo',
  base: './',
  build: { outDir: '../../../dist-demo', emptyOutDir: true },
  worker: { format: 'es' },
});
