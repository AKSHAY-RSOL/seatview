// Share viewer as a static site (GitHub Pages target). Build: npm run build:viewer
// The output in dist-viewer/ is plain files with relative paths; it is not deployed here.
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/viewer',
  base: './',
  build: { outDir: '../../dist-viewer', emptyOutDir: true, sourcemap: false },
  worker: { format: 'es' },
});
