// Origin-local, short-lived handoff between the share service worker and the app.
const DB = 'pulse-doc-converter-share-inbox-v1';
const STORE = 'incoming';
const TTL = 10 * 60_000;
export const MAX_SHARED_BYTES = 100 * 1024 * 1024;

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction(work) {
  const db = await openDB();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error('Local file handoff failed.'));
      tx.onabort = () => reject(tx.error || new Error('Local file handoff canceled.'));
      work(tx.objectStore(STORE), value => { result = value; });
    });
  } finally { db.close(); }
}

export function supportedShare(file) {
  return file && typeof file.name === 'string' && file.size > 0
    && (['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/bmp'].includes(file.type)
      || /\.(pdf|png|jpe?g|webp|bmp)$/i.test(file.name));
}

export function purgeExpired() {
  return transaction(store => {
    const cursor = store.openCursor();
    cursor.onsuccess = () => {
      const entry = cursor.result;
      if (!entry) return;
      if (Date.now() - entry.value.createdAt > TTL) entry.delete();
      entry.continue();
    };
  });
}

export async function putSharedFile(file) {
  if (!supportedShare(file) || file.size > MAX_SHARED_BYTES) throw new Error('Choose one supported file up to 100 MB.');
  await purgeExpired();
  const id = crypto.randomUUID();
  const payload = { id, file, name: file.name, type: file.type, createdAt: Date.now() };
  await transaction(store => store.put(payload));
  return id;
}

export function takeSharedFile(id) {
  return transaction((store, setResult) => {
    const request = store.get(id);
    request.onsuccess = () => {
      const item = request.result;
      if (!item) return;
      store.delete(id);
      if (Date.now() - item.createdAt <= TTL) {
        setResult(new File([item.file], item.name, { type: item.type || (/\.pdf$/i.test(item.name) ? 'application/pdf' : '') }));
      }
    };
  });
}
