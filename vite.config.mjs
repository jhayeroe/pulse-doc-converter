import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  root: 'renderer',
  base: './',
  build: {
    outDir: resolve(process.cwd(), 'renderer-dist'),
    emptyOutDir: true
  },
  server: { strictPort: true }
});
