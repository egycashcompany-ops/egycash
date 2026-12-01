// Is this page online? (offline-mode design §3.8)
//
// The machine is pinned as a table; the store, its inputs and the online manager it drives are
// driven through `startConnectivity` with a fake window, document, probe and online manager. A
// fresh copy of the module per test: its state is the page's, and a page has one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ConnectivityModule from './connectivity';
import type { Connectivity, ConnectivityEnv, ConnectivityInput } from './connectivity';

type Mod = typeof ConnectivityModule;

let mod: Mod;

beforeEach(async () => {
  vi.resetModules();
  mod = await import('./connectivity');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The browser, as far as connectivity listens to it. */
const fakeBrowser = (opts: { online?: boolean; answers?: boolean[] } = {}) => {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), {
    visibilityState: 'visible' as DocumentVisibilityState,
  });
  let browserOnline = opts.online ?? true;
  const answers = [...(opts.answers ?? [])];
  const probe = vi.fn(async (): Promise<boolean> => answers.shift() ?? false);
  const manager = { online: true };
  const onlineManager: ConnectivityEnv['onlineManager'] = {
    setEventListener: (setup) => {
      setup((online) => {
        manager.online = online;
      });
    },
  };
  const env: ConnectivityEnv = {
    window: win,
    document: doc,
    browserOnline: () => browserOnline,
    probe,
    onlineManager,
  };
  return {
    env,
    probe,
    manager,
    /** The browser's own event, as it fires it. */
    goOffline: () => {
      browserOnline = false;
      win.dispatchEvent(new Event('offline'));
    },
    goOnline: () => {
      browserOnline = true;
      win.dispatchEvent(new Event('online'));
    },
    /** `navigator.onLine` changing with no event (the page was asleep when it fired). */
    setBrowserOnline: (value: boolean) => {
      browserOnline = value;
    },
    answer: (...more: boolean[]) => answers.push(...more),
    show: () => {
      doc.visibilityState = 'visible';
      doc.dispatchEvent(new Event('visibilitychange'));
    },
    hide: () => {
      doc.visibilityState = 'hidden';
      doc.dispatchEvent(new Event('visibilitychange'));
    },
  };
};

/** Let the probe's promise settle. */
const flush = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};

describe('the machine', () => {
  const reached = (value: boolean): ConnectivityInput => ({ kind: 'reached', reached: value });
  const browser = (online: boolean): ConnectivityInput => ({ kind: 'browser', online });

  it.each<[Connectivity, ConnectivityInput, Connectivity]>([
    // The browser saying there is no network is believed from any state.
    ['online', browser(false), 'offline'],
    ['unreachable', browser(false), 'offline'],
    ['offline', browser(false), 'offline'],
    // The browser saying there is one ends `offline`, and says nothing about the api.
    ['offline', browser(true), 'online'],
    ['online', browser(true), 'online'],
    ['unreachable', browser(true), 'unreachable'],
    // The api answering is `online` from anywhere: navigator.onLine has false negatives.
    ['online', reached(true), 'online'],
    ['unreachable', reached(true), 'online'],
    ['offline', reached(true), 'online'],
    // No answer: `unreachable`, or still `offline` when the browser already said so.
    ['online', reached(false), 'unreachable'],
    ['unreachable', reached(false), 'unreachable'],
    ['offline', reached(false), 'offline'],
  ])('%s + %j → %s', (from, input, to) => {
    expect(mod.nextConnectivity(from, input)).toBe(to);
  });

  it('starts from the browser’s word: a page opened offline gets no offline event', () => {
    expect(mod.initialConnectivity(true)).toBe('online');
    expect(mod.initialConnectivity(false)).toBe('offline');
  });
});

describe('the store', () => {
  it('is online until told otherwise, and says so outside a browser', () => {
    expect(mod.connectivity.getSnapshot()).toBe('online');
    expect(mod.isOnline()).toBe(true);
    expect(mod.connectivity.getServerSnapshot()).toBe('online');
  });

  it('follows the request outcomes the api client reports, and tells its subscribers once each', () => {
    const heard: Connectivity[] = [];
    const unsubscribe = mod.connectivity.subscribe(() =>
      heard.push(mod.connectivity.getSnapshot()),
    );

    mod.reportRequestOutcome({ reached: false });
    expect(mod.connectivity.getSnapshot()).toBe('unreachable');
    expect(mod.isOnline()).toBe(false);
    mod.reportRequestOutcome({ reached: false }); // no change, no call
    // An error code is the server speaking: online.
    mod.reportRequestOutcome({ reached: true });
    expect(mod.isOnline()).toBe(true);
    expect(heard).toEqual(['unreachable', 'online']);

    unsubscribe();
    mod.reportRequestOutcome({ reached: false });
    expect(heard).toHaveLength(2);
  });
});

describe('startConnectivity', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('starts offline when the browser reports no network, and drives the online manager', () => {
    const browser = fakeBrowser({ online: false });
    mod.startConnectivity(browser.env);
    expect(mod.connectivity.getSnapshot()).toBe('offline');
    // Queries pause on their data from the first one: the page opened with no network.
    expect(browser.manager.online).toBe(false);
  });

  it('follows the window’s online and offline events', () => {
    const browser = fakeBrowser();
    mod.startConnectivity(browser.env);
    expect(browser.manager.online).toBe(true);

    browser.goOffline();
    expect(mod.connectivity.getSnapshot()).toBe('offline');
    expect(browser.manager.online).toBe(false);

    browser.goOnline();
    expect(mod.connectivity.getSnapshot()).toBe('online');
    expect(browser.manager.online).toBe(true);
  });

  it('a request that met no answer pauses the queries, and the api is probed at once', async () => {
    const browser = fakeBrowser({ answers: [true] });
    mod.startConnectivity(browser.env);

    mod.reportRequestOutcome({ reached: false });
    expect(mod.connectivity.getSnapshot()).toBe('unreachable');
    expect(browser.manager.online).toBe(false);
    expect(browser.probe).toHaveBeenCalledTimes(1);

    await flush();
    // The probe answered: a blip, over.
    expect(mod.connectivity.getSnapshot()).toBe('online');
    expect(browser.manager.online).toBe(true);
  });

  it('probes every 30 s while not online, and stops once online', async () => {
    const browser = fakeBrowser({ answers: [false, false, true] });
    mod.startConnectivity(browser.env);
    mod.reportRequestOutcome({ reached: false });
    await flush();
    expect(browser.probe).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(mod.PROBE_EVERY_MS - 1);
    expect(browser.probe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(browser.probe).toHaveBeenCalledTimes(2);
    expect(mod.connectivity.getSnapshot()).toBe('unreachable');

    await vi.advanceTimersByTimeAsync(mod.PROBE_EVERY_MS);
    expect(browser.probe).toHaveBeenCalledTimes(3);
    expect(mod.connectivity.getSnapshot()).toBe('online');

    await vi.advanceTimersByTimeAsync(mod.PROBE_EVERY_MS * 5);
    expect(browser.probe).toHaveBeenCalledTimes(3);
  });

  it('while offline, waits for the browser’s own event before asking, then asks every 30 s', async () => {
    const browser = fakeBrowser();
    mod.startConnectivity(browser.env);
    browser.goOffline();
    await flush();
    // No network, by the browser's word: nothing is asked at once.
    expect(browser.probe).not.toHaveBeenCalled();
    // …but navigator.onLine has false negatives, so the api is still asked on the tick.
    browser.answer(true);
    await vi.advanceTimersByTimeAsync(mod.PROBE_EVERY_MS);
    expect(browser.probe).toHaveBeenCalledTimes(1);
    expect(mod.connectivity.getSnapshot()).toBe('online');
  });

  it('never probes while online', async () => {
    const browser = fakeBrowser();
    mod.startConnectivity(browser.env);
    await vi.advanceTimersByTimeAsync(mod.PROBE_EVERY_MS * 4);
    browser.show();
    await flush();
    expect(browser.probe).not.toHaveBeenCalled();
  });

  it('a hidden page does not poll; coming back into view asks at once', async () => {
    const browser = fakeBrowser({ answers: [false] });
    mod.startConnectivity(browser.env);
    mod.reportRequestOutcome({ reached: false });
    await flush();
    expect(browser.probe).toHaveBeenCalledTimes(1);

    browser.hide();
    await vi.advanceTimersByTimeAsync(mod.PROBE_EVERY_MS * 3);
    expect(browser.probe).toHaveBeenCalledTimes(1);

    browser.answer(true);
    browser.show();
    await flush();
    expect(browser.probe).toHaveBeenCalledTimes(2);
    expect(mod.connectivity.getSnapshot()).toBe('online');
  });

  it('back in view, reads the browser again: an event missed while the page slept', () => {
    const browser = fakeBrowser();
    mod.startConnectivity(browser.env);
    browser.setBrowserOnline(false);
    browser.show();
    expect(mod.connectivity.getSnapshot()).toBe('offline');
    browser.setBrowserOnline(true);
    browser.show();
    expect(mod.connectivity.getSnapshot()).toBe('online');
  });

  it('the browser reporting a network does not override an api found silent', async () => {
    const browser = fakeBrowser({ answers: [false] });
    mod.startConnectivity(browser.env);
    mod.reportRequestOutcome({ reached: false });
    await flush();
    browser.answer(false);
    browser.show(); // navigator.onLine is true, the api still does not answer
    await flush();
    expect(mod.connectivity.getSnapshot()).toBe('unreachable');
  });

  it('one probe at a time', async () => {
    let release: (value: boolean) => void = () => undefined;
    const browser = fakeBrowser();
    browser.probe.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          release = resolve;
        }),
    );
    mod.startConnectivity(browser.env);
    mod.reportRequestOutcome({ reached: false });
    browser.show();
    browser.show();
    await vi.advanceTimersByTimeAsync(mod.PROBE_EVERY_MS);
    expect(browser.probe).toHaveBeenCalledTimes(1);
    release(true);
    await flush();
    expect(mod.connectivity.getSnapshot()).toBe('online');
  });

  it('a probe that throws is no answer', async () => {
    const browser = fakeBrowser();
    browser.probe.mockRejectedValueOnce(new Error('boom'));
    mod.startConnectivity(browser.env);
    mod.reportRequestOutcome({ reached: false });
    await flush();
    expect(mod.connectivity.getSnapshot()).toBe('unreachable');
  });

  it('starts once per page', () => {
    const first = fakeBrowser();
    const second = fakeBrowser({ online: false });
    const stop = mod.startConnectivity(first.env);
    expect(mod.startConnectivity(second.env)).toBe(stop);
    expect(mod.connectivity.getSnapshot()).toBe('online');
    stop();
    first.goOffline();
    expect(mod.connectivity.getSnapshot()).toBe('online');
  });
});

describe('the probe: GET /health/live', () => {
  it('asks the health path with no cookie and no cache, and reads a 200 as an answer', async () => {
    const fetch = vi.fn(
      async (_url: string, _init?: RequestInit) => new Response('{"status":"ok"}'),
    );
    vi.stubGlobal('fetch', fetch);
    expect(await mod.probeHealth('/ecms/health/live')).toBe(true);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe('/ecms/health/live');
    expect(init).toMatchObject({ cache: 'no-store', credentials: 'omit' });
  });

  it('reads a gateway’s error page and a dropped connection as no answer', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>Bad gateway</html>', { status: 502 }));
    expect(await mod.probeHealth('/health/live')).toBe(false);
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await mod.probeHealth('/health/live')).toBe(false);
  });

  it('gives up on a probe that does not answer in time', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
        }),
    );
    const answer = mod.probeHealth('/health/live', 1_000);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await answer).toBe(false);
  });
});
