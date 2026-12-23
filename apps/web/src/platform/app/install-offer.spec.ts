// Who is offered the install of ECMS, and what «ليس الآن» and the × remember (`install-offer.ts`).
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  INSTALL_DECLINE_DAYS,
  INSTALL_OFFER_CLOSED_KEY,
  INSTALL_OFFER_KEY,
  canPromptInstall,
  closeInstallOffer,
  declineInstallOffer,
  installOffer,
  installOfferSuppressed,
  onAppInstalled,
  onBeforeInstallPrompt,
  promptInstall,
  subscribeInstallPrompt,
  type BeforeInstallPromptEvent,
  type InstallEnvironment,
} from './install-offer';

const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
/** iPadOS Safari asks for the desktop site by default: it says Macintosh. */
const IPAD_DESKTOP_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

const env = (
  userAgent: string,
  media: Record<string, boolean>,
  extra: Partial<InstallEnvironment> = {},
): InstallEnvironment => ({
  matchMedia: (query) => ({ matches: media[query] === true }),
  standalone: undefined,
  userAgent,
  maxTouchPoints: 0,
  ...extra,
});

const PHONE_TAB = { '(pointer: coarse)': true, '(display-mode: standalone)': false };
const INSTALLED_PHONE = { '(pointer: coarse)': true, '(display-mode: standalone)': true };
const DESKTOP = { '(pointer: coarse)': false, '(display-mode: standalone)': false };

describe('who is offered the install', () => {
  it('offers the browser’s install on an Android phone that fired the event', () => {
    expect(installOffer(env(ANDROID_UA, PHONE_TAB), true)).toBe('prompt');
  });

  it('says nothing on an Android phone whose browser never fired it', () => {
    // Firefox, an in-app browser, or a phone where ECMS is installed already: Chrome fires the
    // event only while the app is not installed, so nobody who installed it is asked again.
    expect(installOffer(env(ANDROID_UA, PHONE_TAB), false)).toBe('none');
  });

  it('shows the Home Screen steps on an iPhone in Safari', () => {
    expect(installOffer(env(IPHONE_UA, PHONE_TAB), false)).toBe('iosSteps');
  });

  it('tells an iPad that asks for the desktop site from a Mac by its touch points', () => {
    expect(installOffer(env(IPAD_DESKTOP_UA, PHONE_TAB, { maxTouchPoints: 5 }), false)).toBe(
      'iosSteps',
    );
    // A Mac has none, and no coarse pointer either.
    expect(installOffer(env(IPAD_DESKTOP_UA, DESKTOP), false)).toBe('none');
  });

  it('asks nothing inside the installed app', () => {
    expect(installOffer(env(ANDROID_UA, INSTALLED_PHONE), true)).toBe('none');
    expect(installOffer(env(IPHONE_UA, INSTALLED_PHONE), false)).toBe('none');
    // iOS's own word for a Home Screen app.
    expect(installOffer(env(IPHONE_UA, PHONE_TAB, { standalone: true }), false)).toBe('none');
  });

  it('never asks a desktop, even one whose browser can install', () => {
    expect(installOffer(env(DESKTOP_UA, DESKTOP), true)).toBe('none');
  });

  it('asks nothing of a browser that cannot answer a media query', () => {
    const blind: InstallEnvironment = { ...env(IPHONE_UA, {}), matchMedia: undefined };
    expect(installOffer(blind, false)).toBe('none');
    const throwing: InstallEnvironment = {
      ...env(IPHONE_UA, {}),
      matchMedia: () => {
        throw new Error('no');
      },
    };
    expect(installOffer(throwing, false)).toBe('none');
  });
});

/** A storage that keeps what it is given, as the browser's does. */
const memory = (): Pick<Storage, 'getItem' | 'setItem'> & { values: Map<string, string> } => {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
};
const refused = {
  getItem: (): string | null => {
    throw new Error('SecurityError');
  },
  setItem: (): void => {
    throw new Error('SecurityError');
  },
};
const DAY = 86_400_000;

describe('«ليس الآن» and the ×', () => {
  it('shows when nothing was said', () => {
    expect(installOfferSuppressed(0, memory(), memory())).toBe(false);
  });

  it('«ليس الآن» hides it on this phone for thirty days, then it shows once more', () => {
    const local = memory();
    declineInstallOffer(1_000, local);
    expect(local.values.get(INSTALL_OFFER_KEY)).toBe('1000');
    expect(INSTALL_DECLINE_DAYS).toBe(30);
    expect(installOfferSuppressed(1_000 + 29 * DAY, local, memory())).toBe(true);
    expect(installOfferSuppressed(1_000 + 30 * DAY, local, memory())).toBe(false);
  });

  it('the × hides it for the rest of this tab’s visit only', () => {
    const session = memory();
    closeInstallOffer(session);
    expect(session.values.get(INSTALL_OFFER_CLOSED_KEY)).toBe('1');
    expect(installOfferSuppressed(0, memory(), session)).toBe(true);
    // Another tab, or the next visit, has a session storage of its own.
    expect(installOfferSuppressed(0, memory(), memory())).toBe(false);
  });

  it('is not tied to an account: the key names none', () => {
    expect(INSTALL_OFFER_KEY).toBe('ecms.installOffer');
  });

  it('shows when the storage is refused or holds nonsense, which is harmless', () => {
    expect(installOfferSuppressed(0, refused, refused)).toBe(false);
    expect(installOfferSuppressed(0, null, null)).toBe(false);
    const garbled = memory();
    garbled.setItem(INSTALL_OFFER_KEY, 'soon');
    expect(installOfferSuppressed(0, garbled, memory())).toBe(false);
    expect(() => declineInstallOffer(0, refused)).not.toThrow();
    expect(() => closeInstallOffer(refused)).not.toThrow();
  });
});

/** An install event as Chrome hands it over, answering `outcome`. */
const installEvent = (
  outcome: 'accepted' | 'dismissed' | 'throws',
): BeforeInstallPromptEvent & { preventDefault: ReturnType<typeof vi.fn> } => {
  const event = {
    preventDefault: vi.fn(),
    prompt: vi.fn(async () => {
      if (outcome === 'throws') throw new Error('NotAllowedError');
    }),
    userChoice: Promise.resolve({
      outcome: outcome === 'throws' ? 'dismissed' : outcome,
      platform: 'web',
    }),
  };
  return event as unknown as BeforeInstallPromptEvent & {
    preventDefault: ReturnType<typeof vi.fn>;
  };
};

describe('the browser’s install event', () => {
  afterEach(() => {
    onAppInstalled();
  });

  it('is kept on a phone, with Chrome’s own strip held back, and tells who listens', () => {
    const told = vi.fn();
    const stop = subscribeInstallPrompt(told);
    const event = installEvent('accepted');
    onBeforeInstallPrompt(event, env(ANDROID_UA, PHONE_TAB));
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(canPromptInstall()).toBe(true);
    expect(told).toHaveBeenCalledOnce();
    stop();
  });

  it('is left to the browser on a desktop and in the installed app', () => {
    const desktop = installEvent('accepted');
    onBeforeInstallPrompt(desktop, env(DESKTOP_UA, DESKTOP));
    expect(desktop.preventDefault).not.toHaveBeenCalled();
    const installed = installEvent('accepted');
    onBeforeInstallPrompt(installed, env(ANDROID_UA, INSTALLED_PHONE));
    expect(installed.preventDefault).not.toHaveBeenCalled();
    expect(canPromptInstall()).toBe(false);
  });

  it('holds Chrome’s own strip back on a phone whatever «ليس الآن» says', () => {
    // The listener never reads «ليس الآن»: otherwise the × or «ليس الآن» would only swap our popup
    // for Chrome's strip at the next reload. Whether the popup is drawn is the component's call.
    const event = installEvent('accepted');
    onBeforeInstallPrompt(event, env(ANDROID_UA, PHONE_TAB));
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(canPromptInstall()).toBe(true);
  });

  it('opens the browser’s dialog once and says what it answered', async () => {
    onBeforeInstallPrompt(installEvent('dismissed'), env(ANDROID_UA, PHONE_TAB));
    await expect(promptInstall()).resolves.toBe('dismissed');
    // Spent: the event opens the dialog once only.
    expect(canPromptInstall()).toBe(false);
    await expect(promptInstall()).resolves.toBe('unavailable');
  });

  it('reads a browser that refuses the prompt as unavailable', async () => {
    onBeforeInstallPrompt(installEvent('throws'), env(ANDROID_UA, PHONE_TAB));
    await expect(promptInstall()).resolves.toBe('unavailable');
  });

  it('is dropped once the app is installed, from the button or the browser’s menu', () => {
    onBeforeInstallPrompt(installEvent('accepted'), env(ANDROID_UA, PHONE_TAB));
    onAppInstalled();
    expect(canPromptInstall()).toBe(false);
  });
});
