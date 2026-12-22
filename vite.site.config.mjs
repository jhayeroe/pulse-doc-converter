import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

async function collectFiles(root, prefix = '') {
  const output = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = prefix + entry.name;
    if (entry.isDirectory()) output.push(...await collectFiles(join(root, entry.name), path + '/'));
    else if (entry.isFile() && path !== 'sw.js') output.push(path);
  }
  return output.sort();
}

export default defineConfig({
  root: 'website',
  base: '/pulse-doc-converter/',
  build: {
    outDir: '../site-dist',
    emptyOutDir: true
  },
  plugins: [{
    name: 'pulse-pwa-offline-shell',
    apply: 'build',
    async writeBundle(options) {
      const outDir = resolve(options.dir);
      const files = await collectFiles(outDir);
      const template = await readFile(new URL('./website/sw-template.mjs', import.meta.url), 'utf8');
      const hash = createHash('sha256').update(template);
      for (const file of files) {
        hash.update(file);
        hash.update(await readFile(join(outDir, file)));
      }
      const version = hash.digest('hex').slice(0, 16);
      await writeFile(join(outDir, 'sw.js'), template
        .replace('__CACHE_VERSION__', version)
        .replace('__PRECACHE_FILES__', JSON.stringify(files)));
    }
  }]
});
