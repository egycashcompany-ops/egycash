// «ثبّت تطبيق ECMS» — the offer to install ECMS on a phone or tablet that has it
// open in a browser tab (`InstallAppPrompt.tsx` draws it; the manifest that makes ECMS installable
// is pinned in `installable.spec.ts`).
//
// WHO IS ASKED. A touch device (`(pointer: coarse)`, as offline eligibility reads it) where ECMS is
// not already the installed app (`(display-mode: standalone)`, or iOS's `navigator.standalone`):
//   · `prompt`: the browser said ECMS can be installed here by firing `beforeinstallprompt`
//     (Chrome, Edge and Samsung Internet on Android). It fires only while the app is NOT installed
//     on this phone, so the person who installed it and then opened a link in a tab is never asked.
//     The [تثبيت] button hands the browser's own install dialog the tap.
//   · `iosSteps`: an iPhone or iPad. No iOS browser has an install event or button, and none tells a
//     page whether the app is on the Home Screen, so the dialog shows the Share → «إضافة إلى الشاشة
//     الرئيسية» steps. An iPad in its desktop mode reports a Mac: it is told apart by its touch points.
//   · `none`: everything else — a desktop, the installed app itself, and an Android browser that
//     never fired the event (Firefox, an in-app browser, or a phone where the app is installed).
//
// «ليس الآن» hides it for thirty days on this phone, as the other offers do (passkeys, offline use);
// the × (or Escape) only for the rest of this tab's visit. A tap outside does nothing: the popup
// opens unasked, and on a phone the tap that closed it would also land on what lies under it. It is
// the phone's, not an account's: the sign-out does not forget it. Storage refused, it shows again,
// which is harmless.
//
// `beforeinstallprompt` may fire before React has drawn anything, so `startInstallOffer()` (from
// `main.tsx`) listens from the first moment and keeps the event. On a touch device outside the
// installed app its default (Chrome's own install strip) is always prevented, on every page: ECMS
// asks in its own words, inside AppShell only, and «ليس الآن» or the × would mean nothing if
// Chrome's strip came up in their place at the next reload. The sign-in page, the portals and the
// public application form are therefore asked nothing at all: their visitors are not offered the
// staff app. A desktop keeps the browser's own way. Everything the browser says comes in one
// environment argument, so the rules run in the node suite (`install-offer.spec.ts`).

/** Chromium's install event: not in the DOM's own types. */
export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

/** What the offer reads from the browser. `undefined` is a browser without it. */
export interface InstallEnvironment {
  matchMedia: ((query: string) => { readonly matches: boolean }) | undefined;
  /** iOS's `navigator.standalone`: true in a Home Screen app. */
  standalone: boolean | undefined;
  userAgent: string;
  maxTouchPoints: number;
}

export type InstallOffer = 'prompt' | 'iosSteps' | 'none';

const matches = (env: InstallEnvironment, query: string): boolean => {
  try {
    return env.matchMedia?.(query).matches === true;
  } catch {
    return false;
  }
};

/** A phone or tablet: the same test offline eligibility makes (`offline/eligibility.ts`). */
export const isTouchDevice = (env: InstallEnvironment): boolean =>
  matches(env, '(pointer: coarse)');

/** ECMS opened as the installed app, not in a browser tab. */
export const isInstalledApp = (env: InstallEnvironment): boolean =>
  matches(env, '(display-mode: standalone)') || env.standalone === true;

/** An iPhone, an iPod, or an iPad — including one whose Safari asks for the desktop site. */
export const isAppleMobile = (env: InstallEnvironment): boolean =>
  /iPhone|iPad|iPod/.test(env.userAgent) ||
  (/Macintosh/.test(env.userAgent) && env.maxTouchPoints > 1);

/** What this phone is offered, given whether the browser has handed over its install event. */
export const installOffer = (env: InstallEnvironment, canPrompt: boolean): InstallOffer => {
  if (!isTouchDevice(env) || isInstalledApp(env)) return 'none';
  if (canPrompt) return 'prompt';
  return isAppleMobile(env) ? 'iosSteps' : 'none';
};

/** The browser's own environment, read when called, never at import. */
export const browserInstallEnvironment = (): InstallEnvironment => {
  const nav =
    typeof navigator === 'undefined'
      ? undefined
      : (navigator as Navigator & { standalone?: boolean });
  return {
    matchMedia:
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? (query) => window.matchMedia(query)
        : undefined,
    standalone: nav?.standalone,
    userAgent: nav?.userAgent ?? '',
    maxTouchPoints: nav?.maxTouchPoints ?? 0,
  };
};

// ── «ليس الآن» and the × ────────────────────────────────────────────────────────────────────────

/** On this phone, for every account on it. */
export const INSTALL_OFFER_KEY = 'ecms.installOffer';
/** The × for this tab's visit: a reload in the same tab does not ask again. */
export const INSTALL_OFFER_CLOSED_KEY = 'ecms.installOffer.closed';
/** «ليس الآن» hides the offer for thirty days; after that it shows once more. */
export const INSTALL_DECLINE_DAYS = 30;
const DAY_MS = 86_400_000;

type OfferStorage = Pick<Storage, 'getItem' | 'setItem'>;

const storageOf = (which: 'localStorage' | 'sessionStorage'): OfferStorage | null => {
  try {
    return typeof window === 'undefined' ? null : window[which];
  } catch {
    return null;
  }
};

/** Whether «ليس الآن» or the × still hides the offer. Storage refused: it shows. */
export const installOfferSuppressed = (
  now: number = Date.now(),
  local: OfferStorage | null = storageOf('localStorage'),
  session: OfferStorage | null = storageOf('sessionStorage'),
): boolean => {
  try {
    if (session !== null && session.getItem(INSTALL_OFFER_CLOSED_KEY) !== null) return true;
  } catch {
    // Session storage refused: only «ليس الآن» is left to say.
  }
  try {
    const stored = local?.getItem(INSTALL_OFFER_KEY) ?? null;
    if (stored === null) return false;
    const declinedAt = Number(stored);
    return Number.isFinite(declinedAt) && now - declinedAt < INSTALL_DECLINE_DAYS * DAY_MS;
  } catch {
    return false;
  }
};

/** «ليس الآن»: remembered for thirty days, on this phone. */
export const declineInstallOffer = (
  now: number = Date.now(),
  local: OfferStorage | null = storageOf('localStorage'),
): void => {
  try {
    local?.setItem(INSTALL_OFFER_KEY, String(now));
  } catch {
    // Storage refused: the offer shows again next time, which is harmless.
  }
};

/** The ×: closed for the rest of this tab's visit. */
export const closeInstallOffer = (
  session: OfferStorage | null = storageOf('sessionStorage'),
): void => {
  try {
    session?.setItem(INSTALL_OFFER_CLOSED_KEY, '1');
  } catch {
    // Storage refused: closed until the page reloads, which is harmless.
  }
};

// ── The browser's install event, kept from the first moment ─────────────────────────────────────

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = (): void => {
  for (const listener of listeners) listener();
};

/** For `useSyncExternalStore`: told when the event arrives or is spent. */
export const subscribeInstallPrompt = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Whether the browser's install dialog can be opened from here. */
export const canPromptInstall = (): boolean => deferred !== null;

/** What the browser's dialog answered; `unavailable` when there is no event to open it with. */
export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

/**
 * [تثبيت]: opens the browser's own install dialog from the tap. The event opens it once only, so it
 * is spent either way; a browser that refuses (no tap behind the call, an event already used)
 * reads as `unavailable`.
 */
export const promptInstall = async (): Promise<InstallOutcome> => {
  const event = deferred;
  if (event === null) return 'unavailable';
  deferred = null;
  notify();
  try {
    await event.prompt();
    const { outcome } = await event.userChoice;
    return outcome;
  } catch {
    return 'unavailable';
  }
};

/**
 * The listener `startInstallOffer` adds, exported so the spec can hand it an event. Kept whatever
 * «ليس الآن» says: whether the popup is drawn is `InstallAppPrompt`'s to decide.
 */
export const onBeforeInstallPrompt = (
  event: Event,
  env: InstallEnvironment = browserInstallEnvironment(),
): void => {
  // A desktop (or the installed app): the browser keeps its own install button.
  if (installOffer(env, true) !== 'prompt') return;
  event.preventDefault();
  deferred = event as BeforeInstallPromptEvent;
  notify();
};

/** Installed (from our button or the browser's menu): nothing is left to offer. */
export const onAppInstalled = (): void => {
  deferred = null;
  notify();
};

let started = false;

/** From `main.tsx`, before the first render: `beforeinstallprompt` does not wait for React. */
export const startInstallOffer = (): void => {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener('beforeinstallprompt', (event) => onBeforeInstallPrompt(event));
  window.addEventListener('appinstalled', onAppInstalled);
};
