import { defineConfig } from 'vite';
export default defineConfig({
  root: 'website',
  base: './',
  build: { outDir: '../android-web-dist', emptyOutDir: true }
});
