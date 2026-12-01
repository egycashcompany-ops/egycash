// A tab that outlives a deploy.
//
// «لما بسيب الموقع مدة طويلة وأرجع بلاقى… Failed to fetch dynamically imported module». Every
// deploy renames the build's chunks — Vite puts a hash of each file's contents in its name — and
// the new container carries only the new names. A tab opened before the deploy is still running
// the OLD `index-*.js`, which knows only the OLD names, so the first screen it has not opened yet
// asks for a file that no longer exists anywhere and the screen dies. Coming back after a long
// absence is the usual way to meet it, because an absence is when deploys happen.
//
// Nothing in that tab can be repaired in place: the code it is running is the old build's. The
// cure is the one a person would reach for — load the page again, which brings the new shell and
// with it the new names — so this does it for them.
//
// ONCE. A chunk that is missing from the CURRENT build too (a broken deploy, a server that is
// down) fails again after the reload, and reloading on every failure would spin forever. So one
// automatic reload per tab within the cooldown, recorded where the reload cannot erase it; after
// that the ordinary error screen, whose button leaves the next attempt to the person.
//
// NEVER WITHOUT THE API'S WORD (offline-mode design §3.8). A screen never opened on this phone has
// no chunk in the cache, so without a network its import fails exactly as an older build's does. A
// reload then fetched nothing new: it loaded the cached shell, whose session bootstrap could not
// reach the server, and landed on `/login`. So no reload while not online, and none while online
// either until the api has answered a probe: a network can be gone with the browser still saying
// it is there (mobile data out of balance, a wifi with no uplink), and a failed import is itself a
// request that went unanswered but not one the connectivity store hears. A deploy that really
// renamed the chunks has a server up, which answers at once. Without an answer the page stays as
// it is, the error boundary says the screen is not saved on this phone
// (`platform.offline.pageNotSaved`), and the one automatic reload is kept for a time it can help.
import { askApi, isOnline } from '../offline/connectivity';

/** What each browser says when a lazily-loaded chunk cannot be fetched or evaluated. */
const STALE_CHUNK_MESSAGES = [
  'Failed to fetch dynamically imported module', // Chromium
  'error loading dynamically imported module', // Firefox
  'Importing a module script failed', // Safari
  'Unable to preload CSS', // Vite's preload helper, for a stylesheet chunk
] as const;

/** True for the error a lazily-loaded chunk of an older build raises. */
export const isStaleBuildError = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return STALE_CHUNK_MESSAGES.some((known) => message.includes(known));
};

/** Within this long of an automatic reload, another is refused. */
export const STALE_BUILD_RELOAD_COOLDOWN_MS = 60_000;

/** sessionStorage: per tab, and it survives the reload it is recording. */
const RELOADED_AT = 'ecms.staleBuild.reloadedAt';

/** Whether the cooldown would allow a reload now, recording nothing. Fails closed, likewise. */
const cooldownOver = (storage: Pick<Storage, 'getItem'> | null, now: number): boolean => {
  if (storage === null) return false;
  try {
    const last = Number(storage.getItem(RELOADED_AT));
    return !(Number.isFinite(last) && last > 0 && now - last < STALE_BUILD_RELOAD_COOLDOWN_MS);
  } catch {
    return false;
  }
};

/**
 * Whether this failure may reload the page — and, when it may, the record that it did.
 *
 * Fails closed. Without storage there is no way to know a reload already happened, so none is
 * attempted: an error screen with a button is a nuisance, a page that reloads forever is broken.
 */
export const mayReloadForNewBuild = (
  storage: Pick<Storage, 'getItem' | 'setItem'> | null,
  now: number,
): boolean => {
  if (storage === null || !cooldownOver(storage, now)) return false;
  try {
    storage.setItem(RELOADED_AT, String(now));
    return true;
  } catch {
    return false;
  }
};

/** A reload is under way, or the api is being asked whether one can help. */
let reloading = false;

const calledOff = new Set<() => void>();

/**
 * Told when a reload `reloadIntoNewBuild` promised is called off: the api did not answer (the
 * connectivity store is then not online), or the cooldown refused it. The error boundary listens,
 * to replace its updating notice. Returns the unsubscribe.
 */
export const onReloadCalledOff = (listener: () => void): (() => void) => {
  calledOff.add(listener);
  return () => {
    calledOff.delete(listener);
  };
};

const sessionStore = (): Storage | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

/**
 * Reload into the current build when that is allowed and can help. True while a reload is under
 * way or the api is being asked first; false when refused at once.
 *
 * Asked twice for one failure — by the `vite:preloadError` listener and by the error boundary
 * the same failure then reaches — so it is idempotent within a page: one reload, and the second
 * caller learns that one is already happening.
 *
 * Refused at once while not online, or within the cooldown. Otherwise the api is asked
 * (`askApi`), and the page reloads only on its answer. Silent, the reload is called off
 * (`onReloadCalledOff`). The cooldown is spent only by a reload actually made, so a refusal keeps
 * the one automatic reload for a time it can help.
 */
export const reloadIntoNewBuild = (): boolean => {
  if (reloading) return true;
  if (!isOnline()) return false;
  if (!cooldownOver(sessionStore(), Date.now())) return false;
  reloading = true;
  void askApi().then((answered) => {
    if (answered && mayReloadForNewBuild(sessionStore(), Date.now())) {
      window.location.reload();
      return;
    }
    reloading = false;
    for (const listener of [...calledOff]) listener();
  });
  return true;
};

/**
 * For a screen never saved on this phone, once connectivity reads `online` again: load the page,
 * which is the only way to bring it (React keeps a failed import for the life of the page), but
 * only once the api has answered. The browser's `online` alone comes as soon as an interface is up,
 * a captive portal or a wifi with no uplink included, and a load then ends on `/login`. Silent, the
 * store is not online again, and its next answer brings the screen back here.
 *
 * `stillWanted` is asked once the api has answered: false when the person has meanwhile left the
 * screen. Resolves to whether the page is reloading.
 */
export const loadOnceTheApiAnswers = async (
  stillWanted: () => boolean = () => true,
): Promise<boolean> => {
  if (!(await askApi()) || !stillWanted()) return false;
  window.location.reload();
  return true;
};
