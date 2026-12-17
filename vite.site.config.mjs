import { defineConfig } from 'vite';

export default defineConfig({
  root: 'website',
  base: '/pulse-doc-converter/',
  build: {
    outDir: '../site-dist',
    emptyOutDir: true
  }
});
