// A tab that outlives a deploy reloads itself into the new build — once.
//
// «لما بسيب الموقع مدة طويلة وأرجع بلاقى… Failed to fetch dynamically imported module». The
// browser cannot be driven here (no DOM), so each piece is proved where it lives: the rule that
// recognises the error and the rule that permits a reload as plain functions, the error boundary
// through its own state transitions and render, and the wiring by reading the source it is in.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { authSlice } from '../../store/authSlice';
import { localeSlice } from '../../store/localeSlice';
import { translate } from '../localization/i18n';
import { reportRequestOutcome } from '../offline/connectivity';
import { ErrorBoundary } from './ErrorBoundary';
import { isStaleBuildError, mayReloadForNewBuild, STALE_BUILD_RELOAD_COOLDOWN_MS } from './stale-build';

const HERE = dirname(fileURLToPath(import.meta.url));

/** The exact error the owner saw, and its spelling in the other browsers. */
const CHROMIUM = new TypeError(
  'Failed to fetch dynamically imported module: https://ecms.egycash.com.eg/assets/routes-Mp_nHbTf.js',
);
const FIREFOX = new TypeError('error loading dynamically imported module: https://x/assets/a-1.js');
const SAFARI = new TypeError('Importing a module script failed.');

/** A sessionStorage stand-in. */
const memoryStorage = (): Pick<Storage, 'getItem' | 'setItem'> & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
};

describe('recognising an older build’s chunk', () => {
  it('knows the error in every browser’s wording', () => {
    for (const error of [CHROMIUM, FIREFOX, SAFARI]) expect(isStaleBuildError(error), error.message).toBe(true);
    expect(isStaleBuildError(new Error('Unable to preload CSS for /assets/index-1.css'))).toBe(true);
  });

  it('leaves every other error to the ordinary screen', () => {
    for (const error of [
      new TypeError("Cannot read properties of undefined (reading 'map')"),
      new Error('Request failed with status 500'),
      'a string',
      null,
      undefined,
    ]) {
      expect(isStaleBuildError(error)).toBe(false);
    }
  });
});

describe('reloading — once', () => {
  it('allows the first reload and records it', () => {
    const storage = memoryStorage();
    expect(mayReloadForNewBuild(storage, 1_000_000)).toBe(true);
    expect([...storage.data.values()]).toEqual(['1000000']);
  });

  it('refuses a second one inside the cooldown — a chunk missing from the CURRENT build cannot spin the page', () => {
    const storage = memoryStorage();
    expect(mayReloadForNewBuild(storage, 1_000_000)).toBe(true);
    expect(mayReloadForNewBuild(storage, 1_000_000 + 5_000)).toBe(false);
    expect(mayReloadForNewBuild(storage, 1_000_000 + STALE_BUILD_RELOAD_COOLDOWN_MS - 1)).toBe(false);
  });

  it('allows one again after the cooldown — the next deploy is a new stale tab', () => {
    const storage = memoryStorage();
    expect(mayReloadForNewBuild(storage, 1_000_000)).toBe(true);
    expect(mayReloadForNewBuild(storage, 1_000_000 + STALE_BUILD_RELOAD_COOLDOWN_MS)).toBe(true);
  });

  it('fails closed without storage: with no record of a reload, it never risks a loop', () => {
    expect(mayReloadForNewBuild(null, 1_000_000)).toBe(false);
    const throwing = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => undefined,
    };
    expect(mayReloadForNewBuild(throwing, 1_000_000)).toBe(false);
  });

  it('reads a garbled record as no record', () => {
    const storage = memoryStorage();
    storage.data.set('ecms.staleBuild.reloadedAt', 'not-a-number');
    expect(mayReloadForNewBuild(storage, 1_000_000)).toBe(true);
  });
});

describe('the error boundary', () => {
  const render = (node: unknown, locale: 'ar' | 'en' = 'ar'): string => {
    const store = configureStore({
      // `auth` because the crash screen asks whether anybody is signed in before showing the version.
      reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
      preloadedState: {
        locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
        auth: { me: null, status: 'signedOut' as const },
      },
    });
    return renderToStaticMarkup(<Provider store={store}>{node as JSX.Element}</Provider>);
  };

  /** The boundary as React drives it: state from the error, then its render. */
  const afterError = (error: Error): ErrorBoundary => {
    const boundary = new ErrorBoundary({ children: null });
    boundary.state = ErrorBoundary.getDerivedStateFromError(error);
    return boundary;
  };

  it('says it is updating — not that something went wrong — for an older build’s chunk', () => {
    for (const locale of ['ar', 'en'] as const) {
      const html = render(afterError(CHROMIUM).render(), locale);
      expect(html).toContain(translate(locale, 'common.staleBuild.title'));
      expect(html).not.toContain(translate(locale, 'common.errorBoundary.title'));
      // And the raw browser message the owner was shown is not.
      expect(html).not.toContain('Failed to fetch dynamically imported module');
    }
  });

  it('keeps the ordinary error screen for every other crash', () => {
    const html = render(afterError(new TypeError("Cannot read properties of undefined (reading 'x')")).render());
    expect(html).toContain(translate('ar', 'common.errorBoundary.title'));
    expect(html).not.toContain(translate('ar', 'common.staleBuild.title'));
  });

  it('falls back to the ordinary screen when the reload is refused', () => {
    // `componentDidCatch` withdraws the updating notice when a reload already happened moments ago:
    // the CURRENT build is the broken one, and the person needs the button, not a spinner.
    const source = readFileSync(join(HERE, 'ErrorBoundary.tsx'), 'utf8');
    expect(source).toMatch(/isStaleBuildError\(error\) && !reloadIntoNewBuild\(\)\) this\.setState\(\{ staleBuild: false \}\)/);
  });
});

// Offline-mode design §3.8. Without a network, a screen never opened on this phone fails to import
// exactly as an older build's chunk does — and the reload that cures a stale tab loaded the cached
// shell instead, whose bootstrap could not reach the server, and landed on /login.
describe('no reload while not online', () => {
  afterEach(() => {
    reportRequestOutcome({ reached: true });
    vi.unstubAllGlobals();
  });

  it('leaves the page where it is, and the one automatic reload unspent, until the api answers', async () => {
    vi.resetModules();
    const storage = memoryStorage();
    const reload = vi.fn();
    vi.stubGlobal('window', { sessionStorage: storage, location: { reload } });
    const connectivity = await import('../offline/connectivity');
    const staleBuild = await import('./stale-build');

    connectivity.reportRequestOutcome({ reached: false });
    expect(staleBuild.reloadIntoNewBuild()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(storage.data.size, 'the cooldown is not spent on a refusal').toBe(0);

    // Back online: the same failure is a stale tab again, and reloads once the api has answered.
    vi.stubGlobal('fetch', async () => new Response('{"status":"ok"}'));
    connectivity.reportRequestOutcome({ reached: true });
    expect(staleBuild.reloadIntoNewBuild()).toBe(true);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(staleBuild.reloadIntoNewBuild(), 'one reload per failure').toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(storage.data.size, 'the reload made is the one recorded').toBe(1);
  });

  it('online by every word but the api’s, asks it first, and makes no reload when it is silent', async () => {
    // Mobile data out of balance: the network stays «connected», `navigator.onLine` stays true and
    // nothing has failed yet, so the store still reads `online` when a new screen's import fails.
    vi.resetModules();
    const storage = memoryStorage();
    const reload = vi.fn();
    vi.stubGlobal('window', { sessionStorage: storage, location: { reload } });
    const fetch = vi.fn(async (_url: string): Promise<Response> => {
      throw new TypeError('Failed to fetch');
    });
    vi.stubGlobal('fetch', fetch);
    const connectivity = await import('../offline/connectivity');
    const staleBuild = await import('./stale-build');
    const calledOff = vi.fn(() => connectivity.connectivity.getSnapshot());
    staleBuild.onReloadCalledOff(calledOff);

    expect(connectivity.isOnline()).toBe(true);
    // Under way, as far as its callers know: the boundary shows the updating notice meanwhile.
    expect(staleBuild.reloadIntoNewBuild()).toBe(true);
    await vi.waitFor(() => expect(calledOff).toHaveBeenCalledTimes(1));
    // The api's own liveness path was asked, once.
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]?.[0]).toMatch(/\/health\/live$/);
    expect(reload).not.toHaveBeenCalled();
    expect(storage.data.size, 'the cooldown is not spent on a refusal').toBe(0);
    // The listener is told once the store has heard the silence: not online.
    expect(calledOff).toHaveReturnedWith('unreachable');
    // And the next failure is refused at once.
    expect(staleBuild.reloadIntoNewBuild()).toBe(false);
  });

  it('a boundary showing the updating notice says «not saved» once the reload is called off', async () => {
    vi.resetModules();
    vi.stubGlobal('window', { sessionStorage: memoryStorage(), location: { reload: vi.fn() } });
    vi.stubGlobal('fetch', async () => new Response('<html>Bad gateway</html>', { status: 502 }));
    const { ErrorBoundary: Boundary } = await import('./ErrorBoundary');
    const staleBuild = await import('./stale-build');

    const boundary = new Boundary({ children: null });
    boundary.state = Boundary.getDerivedStateFromError(CHROMIUM);
    expect(boundary.state).toMatchObject({ staleBuild: true, notSaved: false });
    // As React drives it, mounted: its setState merges.
    boundary.setState = ((partial: object) => {
      boundary.state = { ...boundary.state, ...partial };
    }) as typeof boundary.setState;
    boundary.componentDidMount();

    expect(staleBuild.reloadIntoNewBuild()).toBe(true);
    await vi.waitFor(() => expect(boundary.state.staleBuild).toBe(false));
    expect(boundary.state.notSaved).toBe(true);
    boundary.componentWillUnmount();
  });

  it('a screen not saved here loads only once the api answers, never on the browser’s word alone', async () => {
    vi.resetModules();
    const reload = vi.fn();
    vi.stubGlobal('window', { sessionStorage: memoryStorage(), location: { reload } });
    const connectivity = await import('../offline/connectivity');
    const staleBuild = await import('./stale-build');

    // Airplane mode off onto a wifi with no uplink: the browser says online, the api says nothing.
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await staleBuild.loadOnceTheApiAnswers()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(connectivity.isOnline()).toBe(false);

    // A captive portal answers every URL with its own page: still no answer.
    vi.stubGlobal('fetch', async () => new Response('<html>Sign in</html>'));
    expect(await staleBuild.loadOnceTheApiAnswers()).toBe(false);
    expect(reload).not.toHaveBeenCalled();

    // The person left the screen while the api was asked: nothing to load.
    vi.stubGlobal('fetch', async () => new Response('{"status":"ok"}'));
    expect(await staleBuild.loadOnceTheApiAnswers(() => false)).toBe(false);
    expect(reload).not.toHaveBeenCalled();

    expect(await staleBuild.loadOnceTheApiAnswers()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(connectivity.isOnline()).toBe(true);
  });

  const render = (node: unknown, locale: 'ar' | 'en' = 'ar'): string => {
    const store = configureStore({
      reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
      preloadedState: {
        locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
        auth: { me: null, status: 'signedIn' as const },
      },
    });
    return renderToStaticMarkup(<Provider store={store}>{node as JSX.Element}</Provider>);
  };

  it('says the screen is not saved on this phone — not that it is updating, not that it crashed', () => {
    reportRequestOutcome({ reached: false });
    for (const locale of ['ar', 'en'] as const) {
      const boundary = new ErrorBoundary({ children: null });
      boundary.state = ErrorBoundary.getDerivedStateFromError(CHROMIUM);
      expect(boundary.state).toMatchObject({ staleBuild: false, notSaved: true });
      const html = render(boundary.render(), locale);
      expect(html).toContain(translate(locale, 'platform.offline.pageNotSaved'));
      expect(html).toContain('data-page-not-saved="true"');
      // The way out is in place, to the welcome page — never a reload.
      expect(html).toContain(translate(locale, 'common.backHome'));
      expect(html).not.toContain(translate(locale, 'common.staleBuild.title'));
      expect(html).not.toContain(translate(locale, 'common.errorBoundary.title'));
      expect(html).not.toContain(translate(locale, 'common.errorBoundary.reload'));
      expect(html).not.toContain('Failed to fetch dynamically imported module');
    }
  });

  it('keeps the ordinary error screen for any other crash while offline', () => {
    reportRequestOutcome({ reached: false });
    const boundary = new ErrorBoundary({ children: null });
    boundary.state = ErrorBoundary.getDerivedStateFromError(new TypeError('x is undefined'));
    expect(boundary.state).toMatchObject({ staleBuild: false, notSaved: false });
    expect(render(boundary.render())).toContain(translate('ar', 'common.errorBoundary.title'));
  });

  it('leaves a boundary with a fallback of its own to say it', () => {
    reportRequestOutcome({ reached: false });
    const boundary = new ErrorBoundary({ children: null, fallback: <p>map failed</p> });
    boundary.state = ErrorBoundary.getDerivedStateFromError(CHROMIUM);
    expect(render(boundary.render())).toBe('<p>map failed</p>');
  });

  it('loads the screen once the connection is back and the api answers, and leaves on the phone’s back gesture', () => {
    const source = readFileSync(join(HERE, 'ErrorBoundary.tsx'), 'utf8');
    expect(source).toMatch(
      /if \(!online\) return undefined;\s*let left = false;\s*void loadOnceTheApiAnswers\(\(\) => !left\);/,
    );
    // Never a load on connectivity alone.
    expect(source).not.toMatch(/if \(online\) window\.location\.reload\(\)/);
    // The boundary hears a reload called off, and lets go of it.
    expect(source).toMatch(/this\.stopListening = onReloadCalledOff\(this\.reloadCalledOff\);/);
    expect(source).toMatch(/window\.addEventListener\('popstate', onReset\)/);
    // Home in place, never by a load.
    expect(source).toMatch(
      /window\.history\.pushState\(null, '', import\.meta\.env\.BASE_URL\);\s*onReset\(\);/,
    );
  });

  it('its «back home» button goes home in place, and nothing else: no load, which offline ends on /login', () => {
    const source = readFileSync(join(HERE, 'ErrorBoundary.tsx'), 'utf8').replace(/\/\/[^\n]*/g, '');
    expect(source).toMatch(/onClick=\{home\}[^>]*>\s*\{t\('common\.backHome'\)\}/);
    const home = /const home = \(\): void => \{([\s\S]*?)\};/.exec(source)?.[1];
    // Exactly these two calls: a history entry, and the boundary reset.
    expect(home?.trim()).toMatch(
      /^window\.history\.pushState\(null, '', import\.meta\.env\.BASE_URL\);\s*onReset\(\);$/,
    );
  });
});

describe('the wiring', () => {
  it('reloads on Vite’s failed-import event, which covers every lazy screen and on-demand library', () => {
    const main = readFileSync(join(HERE, '..', '..', 'main.tsx'), 'utf8').replace(/\/\/[^\n]*/g, '');
    expect(main).toMatch(/addEventListener\('vite:preloadError', \(\) => \{\s*reloadIntoNewBuild\(\);\s*\}\)/);
  });
});
