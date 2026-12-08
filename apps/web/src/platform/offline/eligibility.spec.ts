// Who is offered offline use, and where (offline-mode design §3.2, §6): each of the three
// conditions alone, `installFirst`, and nothing offered, from an injected environment built of the
// in-memory fakes.
import { describe, expect, it } from 'vitest';
import { browserOfflineEnvironment, offlineOffer, type OfflineEnvironment } from './eligibility';
import { FakeLocks, fakeMatchMedia } from './test-fakes';

const INSTALLED_PHONE = { '(display-mode: standalone)': true, '(pointer: coarse)': true };
const PHONE_TAB = { '(display-mode: standalone)': false, '(pointer: coarse)': true };
const INSTALLED_DESKTOP = { '(display-mode: standalone)': true, '(pointer: coarse)': false };
const DESKTOP_TAB = {};

const environment = (
  media: Record<string, boolean>,
  overrides: Partial<OfflineEnvironment> = {},
): OfflineEnvironment => ({
  matchMedia: fakeMatchMedia(media).matchMedia,
  standalone: undefined,
  locks: new FakeLocks(),
  idbAvailable: () => true,
  subtle: crypto.subtle,
  ...overrides,
});

const ENABLED = { offlineEnabled: true };

/** A `SubtleCrypto` missing one call. */
const subtleWithout = (call: keyof SubtleCrypto): SubtleCrypto =>
  new Proxy(crypto.subtle, {
    get: (target, property) => {
      if (property === call) return undefined;
      const value: unknown = Reflect.get(target, property);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });

describe('offlineOffer', () => {
  it('offers when all three hold', () => {
    expect(offlineOffer(ENABLED, environment(INSTALLED_PHONE))).toBe('offer');
  });

  it("reads iOS's navigator.standalone as installed", () => {
    expect(offlineOffer(ENABLED, environment(PHONE_TAB, { standalone: true }))).toBe('offer');
    expect(offlineOffer(ENABLED, environment(PHONE_TAB, { standalone: false }))).toBe(
      'installFirst',
    );
  });

  describe('the first condition: me.offlineEnabled', () => {
    it.each([
      ['false', { offlineEnabled: false }],
      ['absent', {}],
    ])('%s offers nothing, installed or not', (_name, me) => {
      expect(offlineOffer(me, environment(INSTALLED_PHONE))).toBe('none');
      expect(offlineOffer(me, environment(PHONE_TAB))).toBe('none');
    });

    it('no me offers nothing', () => {
      expect(offlineOffer(null, environment(INSTALLED_PHONE))).toBe('none');
      expect(offlineOffer(undefined, environment(INSTALLED_PHONE))).toBe('none');
    });
  });

  describe('the second condition: the installed app on a touch device', () => {
    it('a phone where the app is not installed: installFirst', () => {
      expect(offlineOffer(ENABLED, environment(PHONE_TAB))).toBe('installFirst');
    });

    it('not a touch device, installed or not: nothing', () => {
      expect(offlineOffer(ENABLED, environment(INSTALLED_DESKTOP))).toBe('none');
      expect(offlineOffer(ENABLED, environment(DESKTOP_TAB))).toBe('none');
      expect(offlineOffer(ENABLED, environment(DESKTOP_TAB, { standalone: true }))).toBe('none');
    });

    it('a browser without matchMedia, or whose matchMedia throws: nothing', () => {
      expect(offlineOffer(ENABLED, environment(INSTALLED_PHONE, { matchMedia: undefined }))).toBe(
        'none',
      );
      const throwing = () => {
        throw new Error('matchMedia failed');
      };
      expect(offlineOffer(ENABLED, environment(INSTALLED_PHONE, { matchMedia: throwing }))).toBe(
        'none',
      );
    });

    it('asks the two media queries', () => {
      const media = fakeMatchMedia(INSTALLED_PHONE);
      offlineOffer(ENABLED, environment(INSTALLED_PHONE, { matchMedia: media.matchMedia }));
      expect(media.queries().sort()).toEqual(['(display-mode: standalone)', '(pointer: coarse)']);
    });
  });

  describe('the third condition: Web Locks, IndexedDB and WebCrypto', () => {
    it.each<[string, Partial<OfflineEnvironment>]>([
      ['no Web Locks', { locks: undefined }],
      ['no IndexedDB', { idbAvailable: () => false }],
      ['no crypto.subtle', { subtle: undefined }],
      ['no ECDH or HKDF derivation', { subtle: subtleWithout('deriveBits') }],
      ['no key wrapping', { subtle: subtleWithout('unwrapKey') }],
      ['no AES-GCM', { subtle: subtleWithout('decrypt') }],
    ])('%s: nothing, not even installFirst', (_name, missing) => {
      expect(offlineOffer(ENABLED, environment(INSTALLED_PHONE, missing))).toBe('none');
      expect(offlineOffer(ENABLED, environment(PHONE_TAB, missing))).toBe('none');
    });
  });

  describe('each condition holding alone offers nothing', () => {
    const noCapabilities: Partial<OfflineEnvironment> = {
      locks: undefined,
      idbAvailable: () => false,
      subtle: undefined,
    };

    it('the first alone', () => {
      expect(offlineOffer(ENABLED, environment(DESKTOP_TAB, noCapabilities))).toBe('none');
    });

    it('the second alone', () => {
      expect(offlineOffer({}, environment(INSTALLED_PHONE, noCapabilities))).toBe('none');
    });

    it('the third alone', () => {
      expect(offlineOffer({}, environment(DESKTOP_TAB))).toBe('none');
    });
  });
});

describe('browserOfflineEnvironment', () => {
  it('reads the globals when called; in the node suite there is no window, so nothing is offered', () => {
    const env = browserOfflineEnvironment();
    expect(env.matchMedia).toBeUndefined();
    expect(env.subtle).toBe(crypto.subtle);
    expect(offlineOffer(ENABLED, env)).toBe('none');
  });
});
