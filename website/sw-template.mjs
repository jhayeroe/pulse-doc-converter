import { putSharedFile, supportedShare, MAX_SHARED_BYTES } from './pwa-inbox.mjs';

const CACHE_PREFIX = 'pulse-doc-converter-pwa-';
const CACHE = CACHE_PREFIX + '__CACHE_VERSION__';
const SCOPE = new URL(self.registration.scope);
const INDEX = new URL('index.html', SCOPE).href;
const SHARE = new URL('share-pdf', SCOPE);
const PRECACHE = __PRECACHE_FILES__.map(path => new URL(path, SCOPE).href);
const STATIC = new Set(PRECACHE);

self.addEventListener('install', event => {
  // Complete the offline shell before marking this version ready.
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(PRECACHE.map(url => new Request(url, { cache: 'reload' })));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(CACHE_PREFIX) && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

async function receiveShare(request) {
  const target = new URL(SCOPE.href);
  try {
    const form = await request.formData();
    const files = form.getAll('document').filter(item => typeof item !== 'string');
    const supported = files.filter(supportedShare);
    if (!supported.length) target.searchParams.set('shareError', 'unsupported');
    else if (files.length !== 1) target.searchParams.set('shareError', 'multiple');
    else if (supported[0].size > MAX_SHARED_BYTES) target.searchParams.set('shareError', 'too-large');
    else {
      const token = await putSharedFile(supported[0]);
      target.searchParams.set('shared', token);
    }
  } catch {
    target.searchParams.set('shareError', 'unavailable');
  }
  // POST never goes to the network. Only a random handoff token enters the URL.
  return Response.redirect(target.href, 303);
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;
  if (request.method === 'POST' && url.pathname === SHARE.pathname) {
    event.respondWith(receiveShare(request));
    return;
  }
  if (request.method !== 'GET') return;
  if (request.mode === 'navigate' && (url.pathname === SCOPE.pathname || url.pathname === new URL(INDEX).pathname)) {
    // Keep the HTML and its hashed assets from the same version. Updates activate
    // after old clients close, avoiding interruptions during a PDF signing session.
    event.respondWith((async () => (await (await caches.open(CACHE)).match(INDEX)) || fetch(request))());
    return;
  }
  if (STATIC.has(url.href)) {
    event.respondWith((async () => (await (await caches.open(CACHE)).match(url.href)) || fetch(request))());
  }
});
