// The rendered pictures, kept in the browser (IndexedDB) between visits.
//
// WHY. Drawing the 3D objects needs three.js, a WebGL context and ~20 renders: half a second or
// more of a busy main thread on every visit. Once drawn they never change (until the models do,
// or the calendar's day turns), so a visit after the first reads ~20 small images instead.
//
// Bump ART_VERSION whenever a model in props.ts / terminal-model.ts changes, so old pictures
// are dropped rather than shown.
export const ART_VERSION = 'v9';

const DB = 'ecms-fp-art';
const STORE = 'art';

const open = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('idb'));
  });

/** The stored value for `key`, or null (also when the browser has no IndexedDB). */
export const readArt = async <T>(key: string): Promise<T | null> => {
  try {
    const db = await open();
    return await new Promise<T | null>((resolve) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(`${ART_VERSION}:${key}`);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
};

/** Store `value` under `key`, dropping every older entry of the same kind. Never throws. */
export const writeArt = async (key: string, kind: string, value: unknown): Promise<void> => {
  try {
    const db = await open();
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const keys = await new Promise<IDBValidKey[]>((resolve) => {
      const req = store.getAllKeys();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve([]);
    });
    for (const k of keys) if (String(k).includes(`:${kind}`)) store.delete(k);
    store.put(value, `${ART_VERSION}:${key}`);
  } catch {
    /* a cache that cannot be written is only slower */
  }
};

/** Let the browser paint between two renders, so the page never freezes while they are drawn. */
export const breathe = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** Encode a canvas small: WebP where the browser can (about a third of a PNG), else PNG. */
export const encode = (canvas: HTMLCanvasElement): string => {
  const webp = canvas.toDataURL('image/webp', 0.9);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png');
};
