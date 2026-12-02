// What the service worker actually DOES with a request — run, not read.
//
// `installable.spec.ts` pins the shape of the file; this one loads it into a stand-in worker
// global and dispatches real fetch events at it. The difference matters for the rule that carries
// the risk: ECMS is authenticated and permission-scoped, so an API response in a shared browser
// profile is one user's data waiting for the next user, and a stale one is an RBAC decision the
// server has since revoked. "The source mentions `api/`" is not evidence that no API response is
// ever served from cache; watching the worker decline to intercept one is.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContext, runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(resolve(HERE, '../../../public/sw.js'), 'utf8');

const ORIGIN = 'https://ecms.example.com';

interface FetchEvent {
  request: { url: string; method: string; mode: string };
  respondWith: (response: unknown) => void;
}
type Listener = (event: FetchEvent) => void;

interface PushEvent {
  data: { json: () => unknown } | null;
  waitUntil: (promise: unknown) => void;
}

/** What the worker asked the browser to show for one push. */
interface Shown {
  title: string;
  options: { icon?: string; badge?: string; body?: string };
}

interface Harness {
  /** Dispatch a GET at the worker; null when it declined to intercept. */
  get: (url: string, mode?: string) => Promise<'network' | 'cache' | null>;
  /** URLs the worker put to the network itself. */
  fetched: string[];
  /** URLs it looked for in a cache. */
  matched: string[];
  /** URLs it stored into a cache. */
  stored: string[];
  /** Deliver a push message; resolves to the notification the worker showed for it. */
  push: (payload: unknown) => Promise<Shown | undefined>;
}

/** How the stand-in network answers one URL. Unlisted URLs get a 200 JavaScript response. */
interface Answer {
  ok: boolean;
  status: number;
  contentType: string;
}

/**
 * Load `sw.js` into a stand-in worker global.
 *
 * The caches are stubbed as always-empty, so a request answered from cache is distinguishable
 * from one answered from the network by which stub it reached — which is exactly the question.
 */
const load = (scope: string, answers: ReadonlyMap<string, Answer> = new Map()): Harness => {
  const listeners = new Map<string, Listener>();
  const pushListeners: ((event: PushEvent) => void)[] = [];
  const shown: Shown[] = [];
  const fetched: string[] = [];
  const matched: string[] = [];
  const stored: string[] = [];

  const emptyCache = {
    match: (request: { url: string } | string) => {
      matched.push(typeof request === 'string' ? request : request.url);
      return Promise.resolve(undefined);
    },
    put: (request: { url: string } | string) => {
      stored.push(typeof request === 'string' ? request : request.url);
      return Promise.resolve(undefined);
    },
    add: () => Promise.resolve(undefined),
  };

  const self = {
    registration: {
      scope: `${ORIGIN}${scope}`,
      showNotification: (title: string, options: Shown['options']) => {
        shown.push({ title, options });
        return Promise.resolve(undefined);
      },
    },
    location: { origin: ORIGIN },
    skipWaiting: () => Promise.resolve(undefined),
    clients: { claim: () => Promise.resolve(undefined) },
    addEventListener: (type: string, listener: Listener) => {
      if (type === 'push') pushListeners.push(listener as unknown as (event: PushEvent) => void);
      else listeners.set(type, listener);
    },
  };

  const sandbox = {
    self,
    URL,
    Promise,
    Request: class {
      url: string;
      constructor(url: string) {
        this.url = url;
      }
    },
    caches: {
      open: () => Promise.resolve(emptyCache),
      keys: () => Promise.resolve([]),
      delete: () => Promise.resolve(true),
      match: (request: { url: string } | string) => emptyCache.match(request),
    },
    fetch: (request: { url: string }) => {
      fetched.push(request.url);
      const answer = answers.get(request.url) ?? {
        ok: true,
        status: 200,
        contentType: 'text/javascript; charset=utf-8',
      };
      return Promise.resolve({
        ok: answer.ok,
        status: answer.status,
        headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? answer.contentType : null) },
        clone: () => ({}),
      });
    },
  };

  runInContext(SOURCE, createContext(sandbox));

  return {
    fetched,
    matched,
    stored,
    push: async (payload) => {
      const pending: unknown[] = [];
      for (const listener of pushListeners) {
        listener({ data: { json: () => payload }, waitUntil: (promise) => pending.push(promise) });
      }
      await Promise.all(pending);
      return shown.at(-1);
    },
    get: async (url, mode = 'no-cors') => {
      const listener = listeners.get('fetch');
      if (listener === undefined) throw new Error('the worker registered no fetch listener');
      const before = matched.length;
      let answer: unknown = null;
      listener({
        request: { url, method: 'GET', mode },
        respondWith: (response) => {
          answer = response;
        },
      });
      // Declining to intercept is a synchronous decision — no respondWith, no answer.
      if (answer === null) return null;
      // Both strategies open a cache synchronously and only then diverge, so the answer has to
      // settle before "did it consult the cache?" means anything.
      await answer;
      return matched.length > before ? 'cache' : 'network';
    },
  };
};

describe('the API is never intercepted', () => {
  const sw = load('/');

  it.each([
    ['a navigation catalog read', `${ORIGIN}/api/v1/platform/me/applications`],
    ['an employee list', `${ORIGIN}/api/v1/hr/employees?page=1`],
    ['a payslip', `${ORIGIN}/api/v1/hr/payroll/payslips/abc`],
  ])('declines %s outright', async (_what, url) => {
    // Declining means the browser goes to the network with no worker in the path at all — the
    // only version of "never cached" that cannot rot.
    expect(await sw.get(url)).toBeNull();
  });

  it('declines the health probes too', async () => {
    expect(await sw.get(`${ORIGIN}/health/ready`)).toBeNull();
  });

  it('declines another origin entirely', async () => {
    expect(await sw.get('https://tile.openstreetmap.org/7/64/44.png')).toBeNull();
  });
});

describe('the shell and the build output', () => {
  const sw = load('/');

  it('answers a navigation from the network first', async () => {
    expect(await sw.get(`${ORIGIN}/employees`, 'navigate')).toBe('network');
    expect(sw.fetched).toContain(`${ORIGIN}/employees`);
  });

  it('answers a hashed asset from the cache first', async () => {
    expect(await sw.get(`${ORIGIN}/assets/index-CsOY0Zb2.js`)).toBe('cache');
  });

  it('declines anything else same-origin rather than guessing', async () => {
    // No rule covers it, so it is not the worker's to answer.
    expect(await sw.get(`${ORIGIN}/robots.txt`)).toBeNull();
  });

  it.each(['favicon.svg', 'icons/icon-192.png', 'icons/badge-96.png', 'apple-touch-icon.png'])(
    'never answers the logo file %s from a cache, so a new logo is never hidden behind an old one',
    async (file) => {
      expect(await sw.get(`${ORIGIN}/${file}`)).toBeNull();
    },
  );
});

// Android paints a notification's badge from its alpha alone, in the status bar's colour: the
// full-colour app icon there is a plain square. The badge is the mark, white on transparent.
describe('a push notification carries the logo', () => {
  const PAYLOAD = {
    title: 'طلب جديد',
    body: 'تمت إضافة طلب',
    url: '/approvals',
    notificationId: 'n1',
  };

  it('shows the app icon, and the mark alone as the status-bar badge', async () => {
    const notification = await load('/').push(PAYLOAD);
    expect(notification?.title).toBe('طلب جديد');
    expect(notification?.options.icon).toBe('/icons/icon-192.png');
    expect(notification?.options.badge).toBe('/icons/badge-96.png');
  });

  it('points at the prefixed copies under a subpath deployment', async () => {
    const notification = await load('/ecms/').push(PAYLOAD);
    expect(notification?.options.icon).toBe('/ecms/icons/icon-192.png');
    expect(notification?.options.badge).toBe('/ecms/icons/badge-96.png');
  });
});

// «لما بسيب الموقع مدة طويلة وأرجع… Failed to fetch dynamically imported module». A tab opened
// before a deploy asks for a chunk the OLD build named. The server used to answer that with the HTML
// shell and a 200, and a cache-first worker files whatever answers an asset's name — forever.
describe('a chunk the server no longer has is never cached as one', () => {
  const OLD_CHUNK = `${ORIGIN}/assets/routes-Mp_nHbTf.js`;

  it('does not file the HTML shell under a script’s name', async () => {
    const sw = load(
      '/',
      new Map([[OLD_CHUNK, { ok: true, status: 200, contentType: 'text/html; charset=UTF-8' }]]),
    );
    expect(await sw.get(OLD_CHUNK)).toBe('cache');
    expect(sw.fetched).toContain(OLD_CHUNK);
    expect(sw.stored).not.toContain(OLD_CHUNK);
  });

  it('does not cache the 404 the server answers now either', async () => {
    const sw = load(
      '/',
      new Map([[OLD_CHUNK, { ok: false, status: 404, contentType: 'application/json' }]]),
    );
    await sw.get(OLD_CHUNK);
    expect(sw.stored).not.toContain(OLD_CHUNK);
  });

  it('still caches a real script, which is the point of caching the build output', async () => {
    const sw = load('/');
    const current = `${ORIGIN}/assets/routes-CsOY0Zb2.js`;
    await sw.get(current);
    expect(sw.stored).toContain(current);
  });
});

// A subpath deployment is the case a hard-coded '/api/' would silently break: under /ecms/ the
// API lives at /ecms/api/, and a worker still guarding '/api/' would start caching it.
describe('under a subpath deployment it scopes itself', () => {
  const sw = load('/ecms/');

  it('still declines the API, at its prefixed path', async () => {
    expect(await sw.get(`${ORIGIN}/ecms/api/v1/platform/me/applications`)).toBeNull();
  });

  it('still serves the prefixed shell and assets', async () => {
    expect(await sw.get(`${ORIGIN}/ecms/employees`, 'navigate')).toBe('network');
    expect(await sw.get(`${ORIGIN}/ecms/assets/index-CsOY0Zb2.js`)).toBe('cache');
  });

  it('and claims nothing at the origin root, which is somebody else’s app', async () => {
    expect(await sw.get(`${ORIGIN}/assets/index-CsOY0Zb2.js`)).toBeNull();
  });
});

// ── The shell kept for offline (offline-mode design §3.6, S3a.3) ────────────────────────────────
//
// Offline, the cached shell IS the app, and it starts only if its entry script is cached too: no
// page runs to fetch what the shell names. So the worker replaces its cached shell only once every
// build file the new one names is in the asset cache, while the page, online, is still given what
// the network answered. The stand-in above answers every lookup with a miss, which cannot tell
// "the previous shell stayed" from "nothing was ever there", so these run against caches that hold
// what they are given, and responses that, like real ones, can be read only once.

// The caches phones already hold: the shell rule changed, the worker's VERSION did not (§3.6).
const SHELL_CACHE = 'ecms-v2-shell';
const ASSET_CACHE = 'ecms-v2-assets';

/**
 * A response whose body, like a real one's, can be read once: a clone is the only second read.
 * `breaksOff`: its headers arrived and its body never does (the connection dropped meanwhile).
 */
class StandInResponse {
  readonly status: number;
  readonly type: string;
  readonly headers: { get: (name: string) => string | null };
  readonly #body: string;
  readonly #contentType: string;
  readonly #breaksOff: boolean;
  #used = false;

  constructor(
    body: string,
    init: { status?: number; type?: string; contentType: string; breaksOff?: boolean },
  ) {
    this.#body = body;
    this.#contentType = init.contentType;
    this.#breaksOff = init.breaksOff ?? false;
    this.status = init.status ?? 200;
    this.type = init.type ?? 'basic';
    this.headers = {
      get: (name) => (name.toLowerCase() === 'content-type' ? this.#contentType : null),
    };
  }

  get ok(): boolean {
    return this.status >= 200 && this.status < 300;
  }

  clone(): StandInResponse {
    if (this.#used) throw new TypeError('Response body is already used');
    return new StandInResponse(this.#body, {
      status: this.status,
      type: this.type,
      contentType: this.#contentType,
      breaksOff: this.#breaksOff,
    });
  }

  text(): Promise<string> {
    if (this.#used) return Promise.reject(new TypeError('Response body is already used'));
    this.#used = true;
    if (this.#breaksOff) return Promise.reject(new TypeError('network error'));
    return Promise.resolve(this.#body);
  }
}

/** How the stand-in network answers one URL, each time it is asked. */
type Reply = () => StandInResponse | 'unreachable';

const page = (html: string, status = 200): StandInResponse =>
  new StandInResponse(html, { status, contentType: 'text/html; charset=UTF-8' });
const script = (): StandInResponse =>
  new StandInResponse('export {};', { contentType: 'text/javascript; charset=UTF-8' });
const stylesheet = (): StandInResponse =>
  new StandInResponse('body{}', { contentType: 'text/css; charset=UTF-8' });

interface ShellHarness {
  /** Navigate to `url`; resolves to the response the page was given. */
  navigate: (url: string) => Promise<StandInResponse>;
  /** The body filed under `url` in the named cache, or undefined when nothing is. */
  cached: (cacheName: string, url: string) => Promise<string | undefined>;
  /** URLs the worker fetched itself. */
  fetched: string[];
  /** `<cache> <url>` for every response the worker filed, in order. */
  filed: string[];
}

/**
 * Load `sw.js` against caches that keep what is put in them. `network` is read at each fetch, so a
 * test can change an answer between two navigations; a URL it does not list is unreachable.
 */
const loadWithCaches = (
  scope: string,
  network: ReadonlyMap<string, Reply>,
  held: Readonly<Record<string, readonly (readonly [string, () => StandInResponse])[]>> = {},
): ShellHarness => {
  const listeners = new Map<string, Listener>();
  const fetched: string[] = [];
  const filed: string[] = [];
  const stores = new Map<string, Map<string, StandInResponse>>();

  // The Cache API keys by absolute URL, so the worker's '/' and an absolute shell URL are one key.
  const keyOf = (request: { url: string } | string): string =>
    new URL(typeof request === 'string' ? request : request.url, ORIGIN).href;
  const storeOf = (name: string): Map<string, StandInResponse> => {
    const store = stores.get(name) ?? new Map<string, StandInResponse>();
    stores.set(name, store);
    return store;
  };
  const cacheOf = (name: string) => {
    const store = storeOf(name);
    return {
      match: (request: { url: string } | string) =>
        Promise.resolve(store.get(keyOf(request))?.clone()),
      // Like the real one, `put` reads the body it files: a response read already cannot be.
      put: async (request: { url: string } | string, response: StandInResponse) => {
        const copy = response.clone();
        await response.text();
        store.set(keyOf(request), copy);
        filed.push(`${name} ${keyOf(request)}`);
      },
      add: () => Promise.resolve(undefined),
    };
  };
  for (const [name, entries] of Object.entries(held)) {
    for (const [url, response] of entries) storeOf(name).set(keyOf(url), response());
  }

  const self = {
    registration: { scope: `${ORIGIN}${scope}`, showNotification: () => Promise.resolve() },
    location: { origin: ORIGIN },
    skipWaiting: () => Promise.resolve(undefined),
    clients: { claim: () => Promise.resolve(undefined) },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
  };

  const sandbox = {
    self,
    URL,
    Promise,
    Request: class {
      url: string;
      constructor(url: string) {
        this.url = url;
      }
    },
    caches: {
      open: (name: string) => Promise.resolve(cacheOf(name)),
      keys: () => Promise.resolve([...stores.keys()]),
      delete: (name: string) => Promise.resolve(stores.delete(name)),
      match: (request: { url: string } | string, options: { cacheName: string }) =>
        cacheOf(options.cacheName).match(request),
    },
    fetch: (request: { url: string } | string) => {
      const url = keyOf(request);
      fetched.push(url);
      const reply = network.get(url)?.() ?? 'unreachable';
      return reply === 'unreachable'
        ? Promise.reject(new TypeError('Failed to fetch'))
        : Promise.resolve(reply);
    },
  };

  runInContext(SOURCE, createContext(sandbox));

  return {
    fetched,
    filed,
    cached: async (cacheName, url) => {
      const response = stores.get(cacheName)?.get(keyOf(url));
      return response === undefined ? undefined : response.clone().text();
    },
    navigate: async (url) => {
      const listener = listeners.get('fetch');
      if (listener === undefined) throw new Error('the worker registered no fetch listener');
      let answer: unknown = null;
      listener({
        request: { url, method: 'GET', mode: 'navigate' },
        respondWith: (response) => {
          answer = response;
        },
      });
      if (answer === null) throw new Error('the worker did not answer the navigation');
      return (await answer) as StandInResponse;
    },
  };
};

const OLD = 'Bq1nQe7a';
const NEW = 'C5xDC7Op';

/** The build files of one build, as the worker files them: the entry, a preload, a stylesheet. */
const filesOf = (base: string, build: string) => ({
  entry: `${ORIGIN}${base}assets/index-${build}.js`,
  preload: `${ORIGIN}${base}assets/vendor-${build}.js`,
  stylesheet: `${ORIGIN}${base}assets/index-${build}.css`,
});

/** A shell as the build writes it: the app's head, `extra`, then the files it loads to start. */
const shellOf = (base: string, build: string, extra = ''): string => `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <!--
      Installable-app metadata. Each href below opens on Vite's base-url token.
    -->
    <link rel="manifest" href="${base}manifest.webmanifest" />
    <link rel="icon" type="image/png" sizes="192x192" href="${base}icons/icon-192.png" />
    <link rel="icon" type="image/svg+xml" href="${base}favicon.svg" />
    <link rel="apple-touch-icon" href="${base}apple-touch-icon.png" />
    <meta name="description" content="إيجي كاش للحلول النقدية — EGYCASH" />${extra}
    <script type="module" crossorigin src="${base}assets/index-${build}.js"></script>
    <link rel="modulepreload" crossorigin href="${base}assets/vendor-${build}.js">
    <link rel="stylesheet" crossorigin href="${base}assets/index-${build}.css">
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

/** The network after a deploy of `build`: `navigation` answers its shell, and its files exist. */
const deployed = (base: string, build: string, navigation: string, extra = '') => {
  const files = filesOf(base, build);
  return new Map<string, Reply>([
    [navigation, () => page(shellOf(base, build, extra))],
    [files.entry, script],
    [files.preload, script],
    [files.stylesheet, stylesheet],
  ]);
};

/** A phone that opened the app before the deploy: the old shell, and the old build's files. */
const before = (base: string) => {
  const files = filesOf(base, OLD);
  return {
    [SHELL_CACHE]: [[`${ORIGIN}${base}`, () => page(shellOf(base, OLD))]] as const,
    [ASSET_CACHE]: [
      [files.entry, script],
      [files.preload, script],
      [files.stylesheet, stylesheet],
    ] as const,
  };
};

describe('a new shell is kept for offline only once its code is cached', () => {
  const NAVIGATION = `${ORIGIN}/employees`;
  const SHELL = `${ORIGIN}/`;
  const files = filesOf('/', NEW);

  it('after a deploy, fetches every file the new shell names, then replaces the cached shell', async () => {
    const sw = loadWithCaches('/', deployed('/', NEW, NAVIGATION), before('/'));
    const given = await sw.navigate(NAVIGATION);

    expect(await given.text()).toBe(shellOf('/', NEW));
    // The files it loads to start, and nothing else it names: no icon, no manifest.
    expect([...sw.fetched].sort()).toEqual(
      [NAVIGATION, files.entry, files.preload, files.stylesheet].sort(),
    );
    for (const file of Object.values(files)) {
      expect(await sw.cached(ASSET_CACHE, file), file).toBeDefined();
    }
    expect(await sw.cached(SHELL_CACHE, SHELL)).toBe(shellOf('/', NEW));
    // Filed last, under the shell's own URL: at no moment was it cached without its files.
    expect(sw.filed.at(-1)).toBe(`${SHELL_CACHE} ${SHELL}`);
    expect(sw.filed.filter((entry) => entry.startsWith(SHELL_CACHE))).toHaveLength(1);
  });

  it('replaces it without fetching anything when every file it names is cached already', async () => {
    const cached = before('/');
    const sw = loadWithCaches('/', deployed('/', NEW, NAVIGATION), {
      ...cached,
      [ASSET_CACHE]: [
        ...cached[ASSET_CACHE],
        [files.entry, script],
        [files.preload, script],
        [files.stylesheet, stylesheet],
      ],
    });
    const given = await sw.navigate(NAVIGATION);

    expect(await given.text()).toBe(shellOf('/', NEW));
    expect(sw.fetched).toEqual([NAVIGATION]);
    expect(await sw.cached(SHELL_CACHE, SHELL)).toBe(shellOf('/', NEW));
  });

  it.each<[string, Reply]>([
    ['the connection drops before it arrives', () => 'unreachable'],
    [
      'the server no longer has it (404)',
      () => new StandInResponse('{}', { status: 404, contentType: 'application/json' }),
    ],
    ['the server fails (503)', () => page('<h1>Service Unavailable</h1>', 503)],
    ['the HTML shell answers in its place', () => page(shellOf('/', NEW))],
    [
      'it is redirected to another origin',
      () => new StandInResponse('export {};', { type: 'cors', contentType: 'text/javascript' }),
    ],
  ])(
    'keeps the previous shell when one file cannot be cached (%s), and the page still gets the new one',
    async (_why, reply) => {
      const network = deployed('/', NEW, NAVIGATION);
      network.set(files.entry, reply);
      const sw = loadWithCaches('/', network, before('/'));
      const given = await sw.navigate(NAVIGATION);

      // Online, the network's shell is the one that runs, whatever was kept.
      expect(given.status).toBe(200);
      expect(await given.text()).toBe(shellOf('/', NEW));
      expect(await sw.cached(SHELL_CACHE, SHELL)).toBe(shellOf('/', OLD));
      expect(await sw.cached(ASSET_CACHE, files.entry)).toBeUndefined();
      expect(sw.filed.filter((entry) => entry.startsWith(SHELL_CACHE))).toEqual([]);
    },
  );

  it('and the next online open, with the file back, fetches only that file and replaces the shell', async () => {
    const network = deployed('/', NEW, NAVIGATION);
    network.set(files.entry, () => 'unreachable');
    const sw = loadWithCaches('/', network, before('/'));
    await sw.navigate(NAVIGATION);
    expect(await sw.cached(SHELL_CACHE, SHELL)).toBe(shellOf('/', OLD));

    network.set(files.entry, script);
    sw.fetched.length = 0;
    await sw.navigate(NAVIGATION);

    expect([...sw.fetched].sort()).toEqual([NAVIGATION, files.entry].sort());
    expect(await sw.cached(SHELL_CACHE, SHELL)).toBe(shellOf('/', NEW));
  });

  it('offline, answers the navigation with the cached shell, as before', async () => {
    const sw = loadWithCaches('/', new Map(), before('/'));
    const given = await sw.navigate(NAVIGATION);

    expect(await given.text()).toBe(shellOf('/', OLD));
    expect(sw.fetched).toEqual([NAVIGATION]);
    expect(sw.filed).toEqual([]);
  });

  it('a shell whose body breaks off after its headers: the cached shell answers, as before', async () => {
    const network = deployed('/', NEW, NAVIGATION);
    network.set(
      NAVIGATION,
      () =>
        new StandInResponse(shellOf('/', NEW), {
          contentType: 'text/html; charset=UTF-8',
          breaksOff: true,
        }),
    );
    const sw = loadWithCaches('/', network, before('/'));
    const given = await sw.navigate(NAVIGATION);

    // Never the broken answer: the page starts from the shell whose code is cached.
    expect(await given.text()).toBe(shellOf('/', OLD));
    expect(await sw.cached(SHELL_CACHE, SHELL)).toBe(shellOf('/', OLD));
    expect(sw.fetched).toEqual([NAVIGATION]);
    expect(sw.filed).toEqual([]);

    // With no shell cached, the navigation fails, as any network failure does.
    const bare = loadWithCaches('/', network);
    await expect(bare.navigate(NAVIGATION)).rejects.toThrow('network error');
  });

  it('offline with no shell cached, the navigation fails, as before', async () => {
    const sw = loadWithCaches('/', new Map());
    await expect(sw.navigate(NAVIGATION)).rejects.toThrow('Failed to fetch');
  });

  it('ignores another origin the shell names: never fetched, never cached, no reason to keep the old one', async () => {
    const elsewhere = [
      'https://fonts.googleapis.com/css2?family=Cairo',
      'https://cdn.example.net/analytics.js',
      'https://cdn.example.net/assets/index-C5xDC7Op.js',
    ];
    const extra = `
    <link rel="stylesheet" href="${elsewhere[0]}" />
    <script src="${elsewhere[1]}" async></script>
    <link rel="modulepreload" href="//cdn.example.net/assets/index-C5xDC7Op.js">`;
    const sw = loadWithCaches('/', deployed('/', NEW, NAVIGATION, extra), before('/'));
    await sw.navigate(NAVIGATION);

    for (const url of elsewhere) {
      expect(sw.fetched, url).not.toContain(url);
      expect(await sw.cached(ASSET_CACHE, url), url).toBeUndefined();
    }
    expect(await sw.cached(SHELL_CACHE, SHELL)).toBe(shellOf('/', NEW, extra));
  });

  it('fetches only what the page loads to start: never a commented-out tag, an icon, or the API', async () => {
    const extra = `
    <!-- <script type="module" crossorigin src="/assets/index-Gone0000.js"></script> -->
    <link rel="icon" href="/assets/mark-D4n1ElSg.svg" />
    <link rel="preload" as="fetch" href="/api/v1/platform/me/applications" />
    <script src="/api/v1/platform/config.js"></script>
    <script>window.started = Date.now();</script>`;
    const sw = loadWithCaches('/', deployed('/', NEW, NAVIGATION, extra), before('/'));
    await sw.navigate(NAVIGATION);

    expect([...sw.fetched].sort()).toEqual(
      [NAVIGATION, files.entry, files.preload, files.stylesheet].sort(),
    );
    expect(sw.filed.filter((entry) => entry.includes('/api/'))).toEqual([]);
    expect(await sw.cached(SHELL_CACHE, SHELL)).toBe(shellOf('/', NEW, extra));
  });

  it.each<[string, StandInResponse]>([
    ['an error page', page(shellOf('/', NEW), 503)],
    ['a redirect', new StandInResponse('', { status: 0, type: 'opaqueredirect', contentType: '' })],
    [
      'another origin’s answer',
      new StandInResponse(shellOf('/', NEW), { type: 'cors', contentType: 'text/html' }),
    ],
    ['a page that names no script to start', page('<!doctype html><p>صيانة مجدولة</p>')],
  ])('never keeps %s as the shell, and still gives it to the page', async (_what, response) => {
    const network = new Map<string, Reply>([[NAVIGATION, () => response.clone()]]);
    const sw = loadWithCaches('/', network, before('/'));
    const given = await sw.navigate(NAVIGATION);

    expect(given.status).toBe(response.status);
    expect(sw.fetched).toEqual([NAVIGATION]);
    expect(await sw.cached(SHELL_CACHE, SHELL)).toBe(shellOf('/', OLD));
  });

  it('under a subpath deployment, fetches the prefixed files and keeps the shell under the prefix', async () => {
    const navigation = `${ORIGIN}/ecms/employees`;
    const prefixed = filesOf('/ecms/', NEW);
    // A file at the origin root belongs to somebody else's app, not this deployment's build.
    const extra = `
    <link rel="modulepreload" href="/assets/vendor-Root0000.js">`;
    const sw = loadWithCaches(
      '/ecms/',
      deployed('/ecms/', NEW, navigation, extra),
      before('/ecms/'),
    );
    await sw.navigate(navigation);

    expect([...sw.fetched].sort()).toEqual(
      [navigation, prefixed.entry, prefixed.preload, prefixed.stylesheet].sort(),
    );
    expect(await sw.cached(SHELL_CACHE, `${ORIGIN}/ecms/`)).toBe(shellOf('/ecms/', NEW, extra));
    expect(await sw.cached(SHELL_CACHE, SHELL)).toBeUndefined();
  });
});
