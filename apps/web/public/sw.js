/*
 * The ECMS service worker.
 *
 * WHY IT EXISTS. Chrome will only offer "Install as app" — a real app window rather than a
 * shortcut — for a page that carries a web app manifest, and it only offers the install PROMPT
 * for one whose service worker has a fetch handler. This is that fetch handler. The manifest
 * beside it (`manifest.webmanifest`) is what makes the menu entry appear at all.
 *
 * WHAT IT DELIBERATELY DOES NOT DO. ECMS is an authenticated, permission-scoped system that is
 * useless without the server: every screen is server data, narrowed by who is asking. So this
 * worker caches NO response from the API. Not with a short TTL, not "just the GETs" — none. A
 * cached API response is one user's data sitting in a shared browser profile, and a stale one is
 * an RBAC decision the server has since changed. Requests it does not name below are never
 * answered from cache; they are not intercepted at all and go straight to the network.
 *
 * WHAT IT CACHES, AND WHY THAT IS SAFE.
 *   • The HTML shell — NETWORK FIRST. It holds no user data (it is the same bytes for everybody),
 *     and going to the network first means a deploy is live on the very next load, exactly as the
 *     `no-cache` header on it already guarantees. The copy in the cache answers only when the
 *     network does not, which is what lets the installed app open offline instead of erroring.
 *     A new shell replaces that copy only once the build files it names are cached as well
 *     (`keepShellIfStartable`), so a navigation never leaves behind a copy that cannot start.
 *     The one exception is a new worker's `install`, which still adds the network's shell
 *     unchecked (offline-mode design §3.6, left open).
 *   • The build's `/assets/` output — CACHE FIRST. Vite content-hashes those filenames, so a name
 *     that hits is the same bytes forever and a new build asks for new names.
 *
 * Everything is keyed off `registration.scope`, so a subpath deployment (VITE_BASE_PATH) works
 * with nothing to configure: the worker at /ecms/sw.js scopes, caches and matches under /ecms/.
 */

// v2: v1 could file the HTML shell under a missing chunk's name (see `cacheFirstAsset`); a new
// version name is what makes `activate` delete every cache v1 left behind, poisoned entries too.
const VERSION = 'ecms-v2';
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = `${VERSION}-assets`;

/** The deployment root: '/' normally, '/ecms/' under a BASE_PATH. */
const BASE = new URL(self.registration.scope).pathname;

/** The one navigation entry every route falls back to — this is an SPA. */
const SHELL_URL = BASE;

/** Paths the worker must never touch: the API and the platform health probes. */
const isReserved = (pathname) =>
  pathname.startsWith(`${BASE}api/`) || pathname.startsWith(`${BASE}health/`) || pathname.startsWith('/health/');

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      // `reload` so installing a new worker re-reads the shell from the network rather than
      // adopting whatever the HTTP cache happens to be holding.
      .then((cache) => cache.add(new Request(SHELL_URL, { cache: 'reload' })))
      // Taking over immediately is safe here precisely BECAUSE the shell is network-first and the
      // assets are content-hashed: there is no stale answer for the new worker to start serving.
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

const networkFirstShell = async (request) => {
  try {
    const response = await fetch(request);
    // Kept for offline only once the code it names is cached too (below). Whether it is kept or
    // not, the page is given this response: online, the network's shell is the one that runs. A
    // body that breaks off is thrown from there, and the cached shell answers instead.
    await keepShellIfStartable(request.url, response);
    return response;
  } catch (networkError) {
    const cached = await caches.match(SHELL_URL, { cacheName: SHELL_CACHE });
    if (cached !== undefined) return cached;
    throw networkError;
  }
};

/**
 * What may be filed under an asset's name: a successful answer that is not a web page.
 *
 * A server that does not have a chunk any more — a tab from before a deploy asking for one of the
 * old build's names — used to answer with the SPA shell: HTML, status 200. Cache-first and forever,
 * that HTML would have stood in for the script under that name for good. The server answers 404
 * now, and this refuses the HTML either way, so one misrouted response can never become permanent.
 */
const isCacheableAsset = (response) =>
  response.ok && !(response.headers.get('content-type') ?? '').includes('text/html');

const cacheFirstAsset = async (request) => {
  const cache = await caches.open(ASSET_CACHE);
  const hit = await cache.match(request);
  if (hit !== undefined) return hit;
  const response = await fetch(request);
  if (isCacheableAsset(response)) await cache.put(request, response.clone());
  return response;
};

/*
 * ── The shell kept for offline ──────────────────────────────────────────────────────────────
 *
 * Offline, the cached shell is the whole app, and it starts only if its entry script can be had
 * too, which with no network means from ASSET_CACHE. A deploy's new shell cached on its own, with
 * the connection dropping before its entry chunk arrived, would open offline as a blank page
 * naming files the phone never got, and nothing would run to repair it, since the page is the
 * part that cannot start. So a new shell replaces the cached one only once every build file it
 * names is in ASSET_CACHE, fetched here when it is not there yet. Until then the previous shell,
 * whose files ARE there, stays. None of this decides what the navigation is given.
 */

/** A `<script>` or `<link>` start tag; a quoted value may hold a `>`. */
const LOADING_TAG = /<(script|link)(?=[\s/>])((?:[^"'>]|"[^"]*"|'[^']*')*)>/gi;
const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

const attributesOf = (tag) => {
  const attributes = new Map();
  for (const [, name, double, single, bare] of tag.matchAll(ATTRIBUTE)) {
    const key = name.toLowerCase();
    if (!attributes.has(key)) attributes.set(key, double ?? single ?? bare ?? '');
  }
  return attributes;
};

/** The URL a tag makes the page load to start: a script's source, a stylesheet or preload. */
const loadedBy = (element, attributes) => {
  if (element === 'script') return attributes.get('src');
  const rel = (attributes.get('rel') ?? '').toLowerCase().split(/\s+/);
  return rel.includes('stylesheet') || rel.includes('modulepreload')
    ? attributes.get('href')
    : undefined;
};

/** `named` as an absolute URL when it is this deployment's build output, else null. */
const asBuildFile = (named, documentUrl) => {
  try {
    const url = new URL(named, documentUrl);
    url.hash = '';
    const ours = url.origin === self.location.origin && url.pathname.startsWith(`${BASE}assets/`);
    return ours ? url.href : null;
  } catch {
    return null;
  }
};

/**
 * The build files a shell names (its entry script, stylesheets and module preloads) as URLs
 * under this deployment's `assets/`. Whatever else it names is not the build's to cache: another
 * origin (a font service, a CDN), or a path of this origin outside `assets/` (an icon, the
 * manifest, the API). A tag inside a comment loads nothing, so it names nothing.
 *
 * null when the document names no script there at all. That is not a shell that can start (an
 * error or maintenance page served with a 200), and it is also what a change in how the build
 * writes its tags would look like from here: either way the previous shell is the one to keep.
 */
const buildFilesNamedBy = (html, documentUrl) => {
  const files = new Set();
  let entry = false;
  for (const [, element, tag] of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(LOADING_TAG)) {
    const kind = element.toLowerCase();
    const named = loadedBy(kind, attributesOf(tag));
    const file = named === undefined || named === '' ? null : asBuildFile(named, documentUrl);
    if (file === null) continue;
    files.add(file);
    if (kind === 'script') entry = true;
  }
  return entry ? [...files] : null;
};

/** Whether `url` is in the asset cache once this settles: found there, or fetched and filed. */
const holdBuildFile = async (cache, url) => {
  try {
    if ((await cache.match(url)) !== undefined) return true;
    const response = await fetch(url);
    // The same rule as `cacheFirstAsset`, and this origin's own answer only: a redirect to
    // another origin is not the file the shell named.
    if (response.type !== 'basic' || !isCacheableAsset(response)) return false;
    await cache.put(url, response);
    return true;
  } catch {
    return false;
  }
};

/**
 * Files `response` as the cached shell, but only once every build file it names is in
 * ASSET_CACHE; short of that, the shell already cached stays. Never reads `response` itself,
 * which the navigation is still to be given. Throws only when the shell's own body fails to
 * arrive: that is the network failing, and the navigation then gets the cached shell, as it did
 * when `cache.put` read the body. Anything else that fails here keeps the cached shell and throws
 * nothing.
 */
const keepShellIfStartable = async (documentUrl, response) => {
  // An error is not a shell, and neither is anything but this origin's own answer.
  if (!response.ok || response.type !== 'basic') return;
  const shell = response.clone();
  // Outside the guard below: a body that breaks off after the headers must reach the caller.
  const html = await response.clone().text();
  try {
    const files = buildFilesNamedBy(html, documentUrl);
    if (files === null) return;
    const assets = await caches.open(ASSET_CACHE);
    // Every file is tried, so one that fails leaves the others cached for the next open.
    const held = await Promise.all(files.map((url) => holdBuildFile(assets, url)));
    if (held.includes(false)) return;
    const cache = await caches.open(SHELL_CACHE);
    // Stored under the shell's own URL, not the deep link's: every route renders from this one
    // document, so one entry answers /employees and /payroll/runs alike.
    await cache.put(SHELL_URL, shell);
  } catch {
    // Whatever failed, the shell already cached is one whose code is cached: it stays.
  }
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isReserved(url.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstShell(request));
    return;
  }

  if (url.pathname.startsWith(`${BASE}assets/`)) {
    event.respondWith(cacheFirstAsset(request));
  }
});

/*
 * ── Web Push ────────────────────────────────────────────────────────────────────────────────
 *
 * The other half of the push channel: the server encrypts a payload to this browser's own keys,
 * the push service wakes this worker, and these two handlers turn it into something on the
 * person's screen and a tab on the right page when they touch it.
 *
 * The payload arrives DECRYPTED — the push service could not read it and neither could anyone in
 * between, which is why it carries the real title and body rather than a "you have a notification"
 * stub. What it must not carry is anything the person would not want on a lock screen; that is a
 * decision for whoever writes the notification template, not for this file.
 */

/** Never show nothing. A push that arrives unreadable still has to become a visible notification:
 *  browsers revoke the permission of a site that receives a push and shows no notification. */
const FALLBACK = { title: 'ECMS', body: 'لديك إشعار جديد', url: BASE };

const readPayload = (event) => {
  try {
    const data = event.data?.json();
    if (data === null || typeof data !== 'object') return FALLBACK;
    return {
      title: typeof data.title === 'string' && data.title !== '' ? data.title : FALLBACK.title,
      body: typeof data.body === 'string' && data.body !== '' ? data.body : FALLBACK.body,
      url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : BASE,
      notificationId: typeof data.notificationId === 'string' ? data.notificationId : null,
      priority: typeof data.priority === 'string' ? data.priority : 'normal',
    };
  } catch {
    return FALLBACK;
  }
};

self.addEventListener('push', (event) => {
  const payload = readPayload(event);
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: `${BASE}icons/icon-192.png`,
      // Android paints only the badge's alpha, in the status bar's own colour: the full-colour icon
      // would show as a plain square. The badge is the mark alone, white on transparent.
      badge: `${BASE}icons/badge-96.png`,
      lang: 'ar',
      dir: 'rtl',
      // Tagged by notification id so the same one arriving twice — a retry, two devices of one
      // browser profile — replaces itself instead of stacking.
      tag: payload.notificationId ?? undefined,
      // Only a critical notification earns the right to interrupt: everything else appears
      // quietly and waits to be noticed.
      requireInteraction: payload.priority === 'critical',
      data: { url: payload.url, notificationId: payload.notificationId },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url ?? BASE, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      // Reuse a tab that already has ECMS open rather than opening a third one — a person who
      // taps four notifications should not end up with four windows of the same app.
      for (const client of clients) {
        if (client.url.startsWith(self.location.origin + BASE)) {
          return client.focus().then((focused) => focused.navigate?.(target) ?? focused);
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
