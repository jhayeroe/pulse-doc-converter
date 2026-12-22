import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const root = new URL('../site-dist/', import.meta.url);

test('Chrome PWA installation manifest has a stable identity, standalone display and required icons', async () => {
  const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', root), 'utf8'));
  assert.equal(manifest.id, './');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.display, 'standalone');
  for (const size of [192, 512]) {
    const icon = manifest.icons.find(item => item.sizes === `${size}x${size}` && item.purpose === 'any');
    assert.ok(icon, `Missing ${size}px icon`);
    const png = await readFile(new URL(icon.src, root));
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
  assert.ok(manifest.icons.some(icon => icon.purpose === 'maskable'));
  assert.equal(manifest.share_target.method, 'POST');
  assert.equal(manifest.share_target.enctype, 'multipart/form-data');
  assert.ok(manifest.share_target.params.files[0].accept.includes('application/pdf'));
  assert.ok(manifest.file_handlers[0].accept['application/pdf'].includes('.pdf'));
});

test('deployed HTML links its scoped manifest and service worker precaches the complete static app', async () => {
  const html = await readFile(new URL('index.html', root), 'utf8');
  assert.match(html, /href="\/pulse-doc-converter\/manifest\.webmanifest"/);
  assert.match(html, /id="installApp"/);
  assert.doesNotMatch(html, /id="androidAppLink"/);
  const worker = await readFile(new URL('sw.js', root), 'utf8');
  assert.doesNotMatch(worker, /__PRECACHE_FILES__|__CACHE_VERSION__/);
  const files = JSON.parse(worker.match(/const PRECACHE = (\[.*?\])\.map/)[1]);
  const assets = await readdir(new URL('assets/', root));
  for (const asset of assets) assert.ok(files.includes(join('assets', asset)), asset);
  for (const file of ['index.html','manifest.webmanifest','pwa-inbox.mjs','icon-192.png','icon-512.png','icon-maskable-512.png']) {
    assert.ok(files.includes(file), file);
    await readFile(new URL(file, root));
  }
});
