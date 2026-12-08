// The offline screens' code, fetched while online (offline-mode design §3.6, §6): every registered
// route's `load()` runs and the document's script and `modulepreload` URLs are fetched (with what
// the page already loaded, kept to the build's assets); `header.chunksBuild` is set only when every
// fetch answered.
//
// IndexedDB is `fake-indexeddb`, a fresh factory per test.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kekFromPrf, type Bytes } from './copy-crypto';
import { deleteCopyDatabase, readHeader, type CopyHeader } from './copy-store';
import { makeCopy } from './copy';
import {
  currentBuild,
  needsWarm,
  pageAssetUrls,
  warmChunks,
  type PageDocument,
  type WarmEnv,
} from './warm-chunks';

const ORIGIN = 'https://ecms.example.com';
const BUILD = '/assets/index-NEW.js';

const random32 = (): Bytes => crypto.getRandomValues(new Uint8Array(32));

const enrol = async (): Promise<CopyHeader> => {
  const prfSalt = random32();
  return makeCopy({
    grant: {
      grantId: '65f0c0ffee0000000000abcd',
      checkSecret: 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I',
      serverTime: '2026-12-15T10:00:00.000Z',
      expiresAt: '2026-12-18T10:00:00.000Z',
    },
    userId: 'user-1',
    rpId: 'ecms.example.com',
    boundCredentialId: 'Ym91bmQ',
    prfSalt,
    kek: await kekFromPrf(random32(), prfSalt),
    idleMinutes: 30,
  });
};

/** A warm whose every route and URL is a spy, recording the order things happened in. */
const warmWith = (change: Partial<WarmEnv> = {}) => {
  const order: string[] = [];
  const routes = ['/', '/attendance', '/leave'].map((path) => ({
    path,
    load: vi.fn(async () => {
      order.push(`load ${path}`);
    }),
  }));
  const urls = [`${ORIGIN}/assets/index-NEW.js`, `${ORIGIN}/assets/vendor-NEW.js`];
  const fetch = vi.fn(async (url: string) => {
    order.push(`fetch ${url}`);
    return { ok: true };
  });
  const env: Partial<WarmEnv> = {
    build: BUILD,
    routes: () => routes,
    urls: () => {
      order.push('urls');
      return urls;
    },
    fetch,
    ...change,
  };
  return { env, routes, urls, fetch, order };
};

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('warmChunks', () => {
  it("loads every registered route, then fetches the page's URLs, and records the build", async () => {
    await enrol();
    const warm = warmWith();
    expect(await warmChunks(warm.env)).toBe('warmed');
    for (const route of warm.routes) expect(route.load).toHaveBeenCalledTimes(1);
    expect(warm.fetch.mock.calls.map(([url]) => url)).toEqual(warm.urls);
    // The URLs are read once the routes have loaded: the chunks they fetched are among them.
    expect(warm.order.indexOf('urls')).toBeGreaterThan(
      Math.max(...warm.routes.map((route) => warm.order.indexOf(`load ${route.path}`))),
    );
    expect((await readHeader())?.chunksBuild).toBe(BUILD);
  });

  it('records nothing when a fetch is refused (a 404) or gets no answer', async () => {
    await enrol();
    for (const fetch of [
      async (url: string) => ({ ok: !url.includes('vendor') }),
      async (url: string) => {
        if (url.includes('vendor')) throw new TypeError('Failed to fetch');
        return { ok: true };
      },
    ]) {
      expect(await warmChunks(warmWith({ fetch }).env)).toBe('failed');
      expect((await readHeader())?.chunksBuild).toBeNull();
    }
  });

  it('records nothing when a route does not load', async () => {
    await enrol();
    const warm = warmWith();
    const [first] = warm.routes;
    first?.load.mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'));
    expect(await warmChunks(warm.env)).toBe('failed');
    expect((await readHeader())?.chunksBuild).toBeNull();
  });

  it('asks for nothing without a copy, or without a build to record', async () => {
    const warm = warmWith();
    expect(await warmChunks(warm.env)).toBe('noCopy');
    await enrol();
    expect(await warmChunks(warmWith({ build: '' }).env)).toBe('noBuild');
    for (const route of warm.routes) expect(route.load).not.toHaveBeenCalled();
    expect(warm.fetch).not.toHaveBeenCalled();
  });

  it('records nothing in a copy wiped while it warmed, and makes none', async () => {
    await enrol();
    const warm = warmWith({
      fetch: async () => {
        await deleteCopyDatabase();
        return { ok: true };
      },
    });
    expect(await warmChunks(warm.env)).toBe('noCopy');
    expect(await readHeader()).toBeNull();
  });
});

describe('what the warm fetches', () => {
  it("is the document's scripts and module preloads, and what it loaded, of the build's own assets", () => {
    expect(
      pageAssetUrls({
        origin: ORIGIN,
        base: '/',
        scripts: [`${ORIGIN}/assets/index-NEW.js`],
        preloads: [`${ORIGIN}/assets/vendor-NEW.js`, '/assets/react-NEW.js'],
        loaded: [
          `${ORIGIN}/assets/attendance-NEW.js`,
          `${ORIGIN}/assets/index-NEW.js#again`,
          `${ORIGIN}/api/v1/auth/me`,
          `${ORIGIN}/health/live`,
          'https://fonts.example.net/assets/font.woff2',
          `${ORIGIN}/sw.js`,
          'not a url ::',
        ],
      }),
    ).toEqual([
      `${ORIGIN}/assets/index-NEW.js`,
      `${ORIGIN}/assets/vendor-NEW.js`,
      `${ORIGIN}/assets/react-NEW.js`,
      `${ORIGIN}/assets/attendance-NEW.js`,
    ]);
  });

  it('follows a deployment under a base path', () => {
    expect(
      pageAssetUrls({
        origin: ORIGIN,
        base: '/ecms/',
        scripts: [`${ORIGIN}/ecms/assets/index-NEW.js`, `${ORIGIN}/assets/elsewhere.js`],
        preloads: [],
        loaded: [],
      }),
    ).toEqual([`${ORIGIN}/ecms/assets/index-NEW.js`]);
  });
});

describe('the build', () => {
  const page = (...srcs: string[]): PageDocument => ({
    querySelectorAll: () =>
      srcs.map((src) => ({
        getAttribute: (name: string) => (name === 'src' ? src : null),
      })) as unknown as ArrayLike<Element>,
  });

  it("is the path of the document's entry script, which Vite names from its contents", () => {
    expect(currentBuild(page(`${ORIGIN}/assets/index-NEW.js`, '/assets/x.js'), ORIGIN)).toBe(BUILD);
    expect(currentBuild(page('/ecms/assets/index-NEW.js'), ORIGIN)).toBe(
      '/ecms/assets/index-NEW.js',
    );
    expect(currentBuild(page(), ORIGIN)).toBe('');
  });

  it('is due for a warm when the copy recorded another one', async () => {
    const header = await enrol();
    expect(needsWarm(null, BUILD)).toBe(false);
    expect(needsWarm(header, '')).toBe(false);
    expect(needsWarm(header, BUILD)).toBe(true);
    expect(needsWarm({ ...header, chunksBuild: '/assets/index-OLD.js' }, BUILD)).toBe(true);
    expect(needsWarm({ ...header, chunksBuild: BUILD }, BUILD)).toBe(false);
  });
});
