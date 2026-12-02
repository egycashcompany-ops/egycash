// The offline screens' code, fetched while online (offline-mode design §3.6).
//
// A screen never opened on this phone has no chunk in the service worker's cache, so offline it
// cannot load (`pageNotSaved`). So after enrolment, and at every online load whose build differs
// from the one the header records (`start.ts`, once the service worker controls the page, so what
// is fetched goes through its `cacheFirstAsset` into its asset cache):
//   · every registered offline route's `load()` runs: the very `import()` App.tsx lazy-loads for
//     it, so the chunk fetched is the one the route will ask for (`allow-list.ts`);
//   · the document's own script and `modulepreload` URLs are fetched, and so is every asset of the
//     build this page has already loaded (`performance`): a chunk imported before the worker took
//     control (the first open after install) went past it, and a `load()` already settled does
//     not fetch it again.
// Only the build's own assets are fetched: same origin, under the deployment's `assets/`, which is
// all the worker caches. `header.chunksBuild` is set to the build only once every load settled and
// every fetch answered; otherwise it stays, and the next online load tries again. A build is
// known by its entry script's name, which Vite hashes from its contents.
//
// A drop before the warm finishes leaves the new build's offline routes uncached; such a route
// shows `pageNotSaved`, never a reload (§3.8).
import { offlineRoutes, type OfflineRoute } from './allow-list';
import { readHeader, updateHeader, type CopyHeader } from './copy-store';

export type WarmOutcome =
  /** Every route loaded and every URL answered: `header.chunksBuild` is the build. */
  | 'warmed'
  /** A load or a fetch failed: nothing recorded. */
  | 'failed'
  /** This phone holds no copy. */
  | 'noCopy'
  /** The page names no build: nothing to record it under. */
  | 'noBuild';

/** What the warm fetches and records. The browser's own by default; the specs pass their own. */
export interface WarmEnv {
  /** The running build (`currentBuild`). */
  build: string;
  routes: () => readonly OfflineRoute[];
  /** The URLs to fetch, read after the routes have loaded (`pageAssetUrls`). */
  urls: () => string[];
  fetch: (url: string) => Promise<{ ok: boolean }>;
}

/** The parts of the document the warm reads. */
export interface PageDocument {
  querySelectorAll: (selectors: string) => ArrayLike<Element>;
}

const ENTRY_SCRIPT = 'script[type="module"][src]';
const MODULE_PRELOAD = 'link[rel="modulepreload"][href]';

/** The running build: the path of the document's entry script; '' where it has none. */
export const currentBuild = (doc: PageDocument, origin: string): string => {
  const entry = Array.from(doc.querySelectorAll(ENTRY_SCRIPT))[0];
  const src = entry?.getAttribute('src');
  if (src === null || src === undefined || src === '') return '';
  try {
    return new URL(src, origin).pathname;
  } catch {
    return '';
  }
};

/**
 * The URLs the warm fetches: the document's scripts and module preloads, and what the page has
 * already loaded, kept to the build's assets (same origin, under `<base>assets/`), each once.
 */
export const pageAssetUrls = (page: {
  origin: string;
  /** The deployment's base path, with its trailing slash (`import.meta.env.BASE_URL`). */
  base: string;
  scripts: readonly string[];
  preloads: readonly string[];
  loaded: readonly string[];
}): string[] => {
  const assets = `${page.base.endsWith('/') ? page.base : `${page.base}/`}assets/`;
  const urls = new Set<string>();
  for (const candidate of [...page.scripts, ...page.preloads, ...page.loaded]) {
    try {
      const url = new URL(candidate, page.origin);
      if (url.origin === page.origin && url.pathname.startsWith(assets)) {
        url.hash = '';
        urls.add(url.href);
      }
    } catch {
      // Not a URL: nothing to fetch.
    }
  }
  return [...urls];
};

/** The browser's: what this document names and what it has loaded. */
const documentAssetUrls = (): string[] => {
  const scripts = Array.from(document.querySelectorAll<HTMLScriptElement>(ENTRY_SCRIPT)).map(
    (script) => script.src,
  );
  const preloads = Array.from(document.querySelectorAll<HTMLLinkElement>(MODULE_PRELOAD)).map(
    (link) => link.href,
  );
  const loaded =
    typeof performance === 'undefined'
      ? []
      : performance.getEntriesByType('resource').map((entry) => entry.name);
  return pageAssetUrls({
    origin: window.location.origin,
    base: import.meta.env.BASE_URL,
    scripts,
    preloads,
    loaded,
  });
};

/** Whether the copy's recorded build is not this one: the warm is due. */
export const needsWarm = (header: CopyHeader | null, build: string): boolean =>
  header !== null && build !== '' && header.chunksBuild !== build;

const warmEnv = (given: Partial<WarmEnv>): WarmEnv => ({
  build: given.build ?? currentBuild(document, window.location.origin),
  routes: given.routes ?? offlineRoutes,
  urls: given.urls ?? documentAssetUrls,
  fetch: given.fetch ?? ((url) => fetch(url, { credentials: 'same-origin' })),
});

/**
 * Warm the offline routes' code (see the top of this file), and record the build once every load
 * settled and every fetch answered.
 */
export const warmChunks = async (given: Partial<WarmEnv> = {}): Promise<WarmOutcome> => {
  const env = warmEnv(given);
  if (env.build === '') return 'noBuild';
  if ((await readHeader()) === null) return 'noCopy';
  const loads = await Promise.allSettled(
    env.routes().map((route) => Promise.resolve().then(() => route.load())),
  );
  const fetches = await Promise.allSettled(
    env.urls().map((url) => Promise.resolve().then(() => env.fetch(url))),
  );
  const answered =
    loads.every((load) => load.status === 'fulfilled') &&
    fetches.every((answer) => answer.status === 'fulfilled' && answer.value.ok);
  if (!answered) return 'failed';
  const header = await updateHeader(() => ({ chunksBuild: env.build }));
  return header === null ? 'noCopy' : 'warmed';
};
