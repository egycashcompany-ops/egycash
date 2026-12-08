// The copy's screens as markup (offline-mode design §3.4, §3.6, §3.9, §3.14): the unlock screen,
// the blocked route, the «last updated» line, the open copy's banner, and what `RequireAuth` draws
// for each status. This suite has no DOM: nothing here is tapped, and no effect runs; what a tap
// does is `copy.spec.ts`'s, `pin.spec.ts`'s and `offline-lock.spec.ts`'s, and what each status maps
// to is `route-gate.spec.ts`'s. What is held here is what each screen SAYS, in both languages, and
// what it never says (no name on the unlock screen); and, read from the source, the few things a
// screen does that no markup shows: the tap asks for the passkey before anything else, a copy gone
// signs out, and the way home is the router's. And the PIN (S3b): a PIN copy's field, never a
// password field, folding Arabic digits; the wrong PIN with the tries left, the wait with the field
// disabled, the last try with the forms it would delete; the clock rules still first.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type ReactElement } from 'react';
import { afterEach, beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type Locale, type MeDto } from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import {
  authSlice,
  copyLocked,
  copyUnlocked,
  signedOut,
  type AuthStatus,
} from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { store as appStore } from '../../store';
import { registerOffline } from '../../modules/hr/offline';
import { translate } from '../localization/i18n';
import { RequireAuth } from '../router/RequireAuth';
import { resetOfflineRegistry } from './allow-list';
import { type CopyTiming } from './clock';
import { CopyStoreError } from './copy-store';
import {
  LastUpdated,
  LastUpdatedView,
  STALE_AFTER_MS,
  formatCopyTime,
  oldestUpdateOf,
} from './LastUpdated';
import { OfflineBanner, OpenCopyBannerView } from './OfflineBanner';
import { OfflineRouteBlockedView } from './OfflineRouteBlocked';
import { forgetOpenCopy, openCopyFacts, showOpenCopy, type OpenCopyFacts } from './open-copy';
import { PIN_WAIT_MS, PinError, pinGate } from './pin';
import { PinPad, afterPinTry, pinTryLines } from './PinPad';
import { PrfError } from './prf';
import {
  UnlockScreenView,
  gateOf,
  isAppleMobile,
  lastAuthenticatedAt,
  noticeOfError,
  noticeOfOutcome,
  noticeOfPinError,
  type UnlockFacts,
  type UnlockNotice,
} from './UnlockScreen';

const ZONE = 'Africa/Cairo';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** 10:00 in Cairo (UTC+2 in December). */
const NOW = Date.parse('2026-12-15T08:00:00.000Z');

const ME: MeDto = {
  id: 'user-1',
  email: 'person@example.com',
  username: 'person',
  mustChangePassword: false,
  name: { firstName: { ar: 'سارة', en: 'Sara' }, lastName: { ar: 'أحمد', en: 'Ahmed' } },
  locale: 'ar',
  navLayout: 'launchpad',
  theme: 'system',
  branchId: 'branch-1',
  branchIds: [],
  employeeId: 'emp-1',
  permissions: {},
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
  external: null,
  offlineEnabled: true,
};

/** A copy last renewed `ago` before NOW: its 72 hours run from then. */
const timing = (expiresIn: number): CopyTiming => ({
  lastContactServerAt: NOW - HOUR,
  lastContactDeviceAt: NOW - HOUR,
  expiresAt: NOW + expiresIn,
  highWaterDeviceAt: NOW - HOUR,
  expired: false,
});

const render = (
  node: JSX.Element,
  {
    locale = 'en',
    status = 'signedOut',
    path = '/',
    client = new QueryClient(),
  }: { locale?: Locale; status?: AuthStatus; path?: string; client?: QueryClient } = {},
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: {
        me: status === 'signedIn' || status === 'offline' ? ME : null,
        status,
      },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="*" element={node} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const LOCALES: Locale[] = ['ar', 'en'];

/** A screen's source without its comments, so a word in a comment never passes for code. */
const sourceOf = (file: string): string =>
  readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

/** A string as static markup writes it inside an element: quotes escaped. */
const inMarkup = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

describe('the time of the copy', () => {
  it('is the time alone today, and the day before it on another day', () => {
    const today = formatCopyTime(NOW - 2 * HOUR, NOW, 'en', ZONE);
    expect(today).toMatch(/^0?8:00$/);
    const yesterday = formatCopyTime(NOW - 20 * HOUR, NOW, 'en', ZONE);
    expect(yesterday).toContain('Mon');
    expect(yesterday).toContain('14 Dec');
    expect(yesterday).toMatch(/14:00/);
    expect(formatCopyTime(NOW + 50 * HOUR, NOW, 'en', ZONE)).toContain('17 Dec');
  });

  it('speaks Arabic in Arabic', () => {
    expect(formatCopyTime(NOW - 20 * HOUR, NOW, 'ar', ZONE)).toMatch(/[؀-ۿ]/);
  });
});

describe('«آخر تحديث الساعة …»', () => {
  it('says when, and nothing more, within 24 hours', () => {
    for (const locale of LOCALES) {
      const html = render(<LastUpdatedView at={NOW - HOUR} now={NOW} timeZone={ZONE} />, {
        locale,
      });
      expect(html).toContain('data-last-updated="current"');
      const time = formatCopyTime(NOW - HOUR, NOW, locale, ZONE);
      expect(html).toContain(translate(locale, 'platform.offline.lastUpdated', { time }));
      expect(html).not.toContain(translate(locale, 'platform.offline.stale'));
    }
  });

  it('turns amber and adds `stale` past 24 hours', () => {
    for (const locale of LOCALES) {
      const html = render(
        <LastUpdatedView at={NOW - STALE_AFTER_MS - MINUTE} now={NOW} timeZone={ZONE} />,
        { locale },
      );
      expect(html).toContain('data-last-updated="stale"');
      expect(html).toContain('amber');
      expect(html).toContain(translate(locale, 'platform.offline.stale'));
    }
  });

  it('says `stale` as a sentence of its own, never run on from the time', () => {
    for (const locale of LOCALES) {
      const html = render(
        <LastUpdatedView at={NOW - STALE_AFTER_MS - MINUTE} now={NOW} timeZone={ZONE} />,
        { locale },
      );
      const time = formatCopyTime(NOW - STALE_AFTER_MS - MINUTE, NOW, locale, ZONE);
      const line = translate(locale, 'platform.offline.lastUpdated', { time });
      expect(html).toContain(`<p>${line}</p>`);
      expect(html).toMatch(
        new RegExp(
          `<p[^>]*>${translate(locale, 'platform.offline.stale').replace('.', '\\.')}</p>`,
        ),
      );
    }
  });

  it('carries a page’s note under it', () => {
    const note = translate('ar', 'platform.offline.attendanceNote');
    expect(render(<LastUpdatedView at={NOW} now={NOW} note={note} />, { locale: 'ar' })).toContain(
      note,
    );
  });

  it('dates a page by the oldest of the keys it draws', () => {
    const client = new QueryClient();
    client.setQueryData(['a'], 1, { updatedAt: NOW - 3 * HOUR });
    client.setQueryData(['b'], 2, { updatedAt: NOW - HOUR });
    expect(oldestUpdateOf(client, [['a'], ['b']])).toBe(NOW - 3 * HOUR);
    expect(oldestUpdateOf(client, [['b'], ['missing']])).toBe(NOW - HOUR);
    expect(oldestUpdateOf(client, [['missing']])).toBeNull();
  });

  it('draws nothing for keys that hold no data', () => {
    expect(render(<LastUpdated queryKeys={[['missing']]} />)).toBe('');
    const client = new QueryClient();
    client.setQueryData(['a'], 1, { updatedAt: Date.now() - HOUR });
    expect(render(<LastUpdated queryKeys={[['a']]} />, { client })).toContain('data-last-updated');
  });
});

describe('the open copy’s banner', () => {
  const facts = (expiresIn: number, lastUpdatedAt: number | null = NOW - HOUR): OpenCopyFacts => ({
    timing: timing(expiresIn),
    lastUpdatedAt,
  });
  const banner = (copy: OpenCopyFacts, locale: Locale = 'en'): string =>
    render(
      <OpenCopyBannerView facts={copy} now={NOW} onLockNow={() => undefined} timeZone={ZONE} />,
      { locale },
    );

  it('says the last update, until when, and offers «قفل الآن», in either language', () => {
    for (const locale of LOCALES) {
      const html = banner(facts(60 * HOUR), locale);
      const at = formatCopyTime(NOW - HOUR, NOW, locale, ZONE);
      const until = formatCopyTime(NOW + 60 * HOUR, NOW, locale, ZONE);
      expect(html).toContain(translate(locale, 'platform.offline.banner', { at }));
      expect(html).toContain(translate(locale, 'platform.offline.unlock.until', { until }));
      expect(html).toContain(translate(locale, 'platform.offline.lockNow'));
      expect(html).toContain('data-lock-now="true"');
      expect(html).toContain('data-expiry-tone="plain"');
      expect(html).not.toContain('data-expiry=');
      expect(html).toContain('role="status"');
    }
  });

  it('warns in amber in the last 24 hours, and in red in the last 6', () => {
    const amber = banner(facts(20 * HOUR));
    expect(amber).toContain('data-expiry="amber"');
    const until = formatCopyTime(NOW + 20 * HOUR, NOW, 'en', ZONE);
    expect(amber).toContain(translate('en', 'platform.offline.expiry.soon', { until }));
    expect(amber).toContain(translate('en', 'platform.offline.unlock.until', { until }));
    const red = banner(facts(5 * HOUR));
    expect(red).toContain('data-expiry="red"');
    expect(red).toContain('bg-red-600');
  });

  it('says only that it is offline when nothing dated was hydrated', () => {
    const html = banner(facts(60 * HOUR, null));
    expect(html).toContain(translate('en', 'platform.offline.bannerPlain'));
    expect(html).not.toContain('last updated');
  });

  describe('as the shells mount it', () => {
    afterEach(() => {
      forgetOpenCopy();
      appStore.dispatch(signedOut());
    });

    it('is the copy’s strip only while the status is `offline`', () => {
      showOpenCopy(facts(60 * HOUR));
      // Not open: the facts are kept by nothing that is shown.
      expect(openCopyFacts()).toBeNull();
      expect(render(<OfflineBanner />)).toBe('');
      appStore.dispatch(copyLocked());
      appStore.dispatch(copyUnlocked(ME));
      expect(openCopyFacts()).not.toBeNull();
      const html = render(<OfflineBanner />);
      expect(html).toContain('data-offline-banner="copy"');
      expect(html).toContain(translate('en', 'platform.offline.lockNow'));
    });

    it('locks the copy from its button, and from the blocked route’s', () => {
      for (const file of ['./OfflineBanner.tsx', './OfflineRouteBlocked.tsx']) {
        const source = readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
        expect(source, file).toContain('onLockNow={() => void lockNow().catch(() => undefined)}');
      }
    });

    it('goes when the key is dropped, and when the status leaves `offline`', () => {
      appStore.dispatch(copyLocked());
      appStore.dispatch(copyUnlocked(ME));
      showOpenCopy(facts(60 * HOUR));
      forgetOpenCopy();
      expect(render(<OfflineBanner />)).toBe('');
      showOpenCopy(facts(60 * HOUR));
      appStore.dispatch(copyLocked());
      expect(render(<OfflineBanner />)).toBe('');
    });
  });
});

describe('the unlock screen', () => {
  const passkey = (expiresIn = 60 * HOUR, over: Partial<CopyTiming> = {}): UnlockFacts => ({
    unlockMethod: 'passkey',
    timing: { ...timing(expiresIn), ...over },
  });
  const screen = (
    facts: UnlockFacts | null,
    {
      notice = null,
      iosHint = false,
      locale = 'en',
    }: { notice?: UnlockNotice | null; iosHint?: boolean; locale?: Locale } = {},
  ): string =>
    render(
      <UnlockScreenView
        facts={facts}
        now={NOW}
        notice={notice}
        busy={false}
        iosHint={iosHint}
        onUnlock={() => undefined}
        timeZone={ZONE}
      />,
      { locale, status: 'locked' },
    );

  it('names the copy, its last update, until when, and offers the passkey, in either language', () => {
    for (const locale of LOCALES) {
      const html = screen(passkey(), { locale });
      expect(html).toContain('data-unlock-screen="true"');
      expect(html).toContain(translate(locale, 'platform.offline.unlock.title'));
      const until = formatCopyTime(NOW + 60 * HOUR, NOW, locale, ZONE);
      expect(html).toContain(translate(locale, 'platform.offline.unlock.until', { until }));
      const time = formatCopyTime(lastAuthenticatedAt(NOW + 60 * HOUR), NOW, locale, ZONE);
      expect(html).toContain(translate(locale, 'platform.offline.lastUpdated', { time }));
      expect(html).toContain(translate(locale, 'platform.offline.unlock.passkey'));
    }
  });

  it('dates the copy by its last authenticated contact: 72 hours before its expiry', () => {
    expect(lastAuthenticatedAt(NOW + 72 * HOUR)).toBe(NOW);
  });

  it('names no one: nothing of the account is on it', () => {
    const html = screen(passkey());
    for (const word of ['Sara', 'Ahmed', 'سارة', 'person@example.com', 'user-1']) {
      expect(html).not.toContain(word);
    }
  });

  it('says only its title while the header is read', () => {
    const html = screen(null);
    expect(html).toContain(translate('en', 'platform.offline.unlock.title'));
    expect(html).not.toContain(translate('en', 'platform.offline.unlock.passkey'));
  });

  it('explains the iPhone’s «Sign in» prompt where there is one', () => {
    const hint = inMarkup(translate('en', 'platform.offline.unlock.iosHint'));
    expect(screen(passkey(), { iosHint: true })).toContain(hint);
    expect(screen(passkey())).not.toContain(hint);
  });

  it('warns near the end, amber then red', () => {
    expect(screen(passkey(20 * HOUR))).toContain('data-expiry="amber"');
    expect(screen(passkey(5 * HOUR))).toContain('data-expiry="red"');
    expect(screen(passkey())).not.toContain('data-expiry=');
  });

  it('offers no unlock once the 72 hours are over: `expiry.ended`', () => {
    for (const html of [screen(passkey(-MINUTE)), screen(passkey(60 * HOUR, { expired: true }))]) {
      expect(html).toContain('data-unlock-notice="expired"');
      expect(html).toContain(translate('en', 'platform.offline.expiry.ended'));
      expect(html).not.toContain(translate('en', 'platform.offline.unlock.passkey'));
    }
  });

  it('offers no unlock on a suspect clock: `clock`, and nothing deleted', () => {
    const html = screen(passkey(60 * HOUR, { highWaterDeviceAt: NOW + 10 * MINUTE }));
    expect(html).toContain('data-unlock-notice="clock"');
    expect(html).toContain(inMarkup(translate('en', 'platform.offline.clock')));
    expect(html).not.toContain(translate('en', 'platform.offline.unlock.passkey'));
  });

  it('offers a PIN copy its six digits and [unlock.pinAction], never the fingerprint (S3b)', () => {
    for (const locale of LOCALES) {
      // iOS too: no prompt opens, so there is nothing to explain.
      const html = screen(
        { unlockMethod: 'pin', timing: timing(60 * HOUR) },
        {
          locale,
          iosHint: true,
        },
      );
      expect(html).toContain('data-pin-unlock="ready"');
      expect(html).toContain('data-pin-pad="true"');
      expect(html).toContain(translate(locale, 'platform.offline.unlock.pin'));
      expect(html).toContain(translate(locale, 'platform.offline.unlock.pinAction'));
      expect(html).not.toContain(translate(locale, 'platform.offline.unlock.passkey'));
      expect(html).not.toContain(inMarkup(translate(locale, 'platform.offline.unlock.iosHint')));
      // Nothing to say before the first try.
      expect(html).not.toContain('data-pin-notice');
    }
    // And a fingerprint copy is offered no PIN.
    expect(screen(passkey())).not.toContain('data-pin-pad');
  });

  it.each<[UnlockNotice, string]>([
    ['notSaved', 'platform.offline.notSaved'],
    ['afterUpdate', 'platform.offline.afterUpdate'],
    ['noPrf', 'platform.offline.method.noPrf'],
    ['failed', 'platform.auth.passkey.deviceFailed'],
  ])('says `%s` after an unlock that answered it, and offers it again', (notice, key) => {
    const html = screen(passkey(), { notice, locale: 'ar' });
    expect(html).toContain(`data-unlock-notice="${notice}"`);
    expect(html).toContain(translate('ar', key));
    expect(html).toContain(translate('ar', 'platform.offline.unlock.passkey'));
  });

  it('reads each answer of an unlock', () => {
    expect(noticeOfOutcome('opened')).toBeNull();
    expect(noticeOfOutcome('clock')).toBe('clock');
    expect(noticeOfOutcome('expired')).toBe('expired');
    expect(noticeOfOutcome('wipe')).toBe('expired');
    expect(noticeOfOutcome('notSaved')).toBe('notSaved');
    expect(noticeOfOutcome('afterUpdate')).toBe('afterUpdate');
    expect(noticeOfOutcome('noCopy')).toBe('signOut');
    for (const race of ['noKey', 'notLocked', 'locked'] as const) {
      expect(noticeOfOutcome(race)).toBeNull();
    }
  });

  it('reads each refusal: a dismissed prompt says nothing, a copy gone signs out', () => {
    expect(noticeOfError(new PrfError('cancelled'))).toBeNull();
    expect(noticeOfError(new PrfError('noPrf'))).toBe('noPrf');
    for (const failure of ['credential', 'userHandle', 'failed', 'notPasskey'] as const) {
      expect(noticeOfError(new PrfError(failure))).toBe('failed');
    }
    expect(noticeOfError(new CopyStoreError('noCopy'))).toBe('signOut');
    expect(noticeOfError(new Error('unwrap'))).toBe('failed');
  });

  it('asks for the passkey inside the tap, before anything else runs', () => {
    const source = sourceOf('./UnlockScreen.tsx');
    // Not async, and its first act after the guard is the unlock, which calls `get()` at once
    // (`copy.spec.ts`): no await, no state, nothing read between the tap and the prompt.
    const tap = /const onUnlock = \(\): void => \{([\s\S]*?)\n {2}\};/.exec(source)?.[1] ?? '';
    expect(tap.trim()).toMatch(
      /^if \(header === null \|\| busy\) return;\s*const unlocking = unlockCopy\(header, credentialsGet\);/,
    );
    expect(tap).not.toContain('await');
    expect(source).toMatch(/onUnlock=\{onUnlock\}/);
    // The browser's own `get()`, called as it is given.
    expect(source).toMatch(
      /const credentialsGet = \(options: CredentialRequestOptions\): Promise<Credential \| null> =>\s*navigator\.credentials\.get\(options\);/,
    );
  });

  it('signs out when the copy has gone (wiped from another tab): the sign-in page is the screen', () => {
    const source = sourceOf('./UnlockScreen.tsx');
    // The header is read as the screen mounts, and again in view; none on the phone signs out.
    const read = /const read = \(\): void => \{([\s\S]*?)\n {4}\};/.exec(source)?.[1] ?? '';
    expect(read).toMatch(/readHeader\(\)\.then\(/);
    expect(read).toMatch(
      /if \(found === null\) dispatch\(signedOut\(\)\);\s*else setHeader\(found\);/,
    );
    expect(source).toMatch(/useEffect\(\(\) => \{[\s\S]*?\n {4}read\(\);/);
    // And after a tap that finds it gone.
    expect(source).toMatch(/if \(said === 'signOut'\) \{\s*dispatch\(signedOut\(\)\);/);
  });

  it('knows an iPhone and an iPad by their browser', () => {
    expect(
      isAppleMobile({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }),
    ).toBe(true);
    expect(
      isAppleMobile({
        userAgent: 'Mozilla/5.0 (Macintosh)',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      }),
    ).toBe(true);
    expect(
      isAppleMobile({
        userAgent: 'Mozilla/5.0 (Macintosh)',
        platform: 'MacIntel',
        maxTouchPoints: 0,
      }),
    ).toBe(false);
    expect(isAppleMobile({ userAgent: 'Mozilla/5.0 (Linux; Android 15)' })).toBe(false);
  });
});

describe('the unlock screen of a PIN copy (S3b)', () => {
  const pinCopy = (
    failedPinAttempts = 0,
    pinRetryNotBefore: number | null = null,
    over: Partial<UnlockFacts> = {},
  ): UnlockFacts => ({
    unlockMethod: 'pin',
    timing: timing(60 * HOUR),
    failedPinAttempts,
    pinRetryNotBefore,
    ...over,
  });
  const screen = (
    facts: UnlockFacts,
    { wrongPin = false, locale = 'en' }: { wrongPin?: boolean; locale?: Locale } = {},
  ): string =>
    render(
      <UnlockScreenView
        facts={facts}
        now={NOW}
        notice={null}
        busy={false}
        iosHint={false}
        onUnlock={() => undefined}
        timeZone={ZONE}
        pin=""
        wrongPin={wrongPin}
        onPinChange={() => undefined}
        onPinUnlock={() => undefined}
      />,
      { locale, status: 'locked' },
    );
  /** The field's own tag. */
  const padOf = (html: string): string =>
    /<input[^>]*data-pin-pad="true"[^>]*>/.exec(html)?.[0] ?? '';
  /** The action's own tag. */
  const actionOf = (html: string, locale: Locale = 'en'): string => {
    const at = html.indexOf(translate(locale, 'platform.offline.unlock.pinAction'));
    return html.slice(html.lastIndexOf('<button', at), at);
  };

  it('a wrong PIN says so, with the tries left, in either language', () => {
    for (const locale of LOCALES) {
      const html = screen(pinCopy(1), { wrongPin: true, locale });
      expect(html).toContain('data-pin-notice="wrongPin"');
      expect(html).toContain(translate(locale, 'platform.offline.unlock.wrongPin', { left: 4 }));
      expect(html).not.toContain('data-pin-notice="wait"');
      expect(html).not.toContain('data-pin-notice="lastTry"');
      // The field stays open for the next try.
      expect(padOf(html)).not.toContain('disabled=""');
    }
    expect(screen(pinCopy(2), { wrongPin: true })).toContain(
      translate('en', 'platform.offline.unlock.wrongPin', { left: 3 }),
    );
  });

  it('the 3rd wrong PIN starts the 30-second wait: said, and the field and its action disabled', () => {
    for (const locale of LOCALES) {
      const html = screen(pinCopy(3, NOW + PIN_WAIT_MS), { wrongPin: true, locale });
      expect(html).toContain('data-pin-unlock="wait"');
      expect(html).toContain(translate(locale, 'platform.offline.unlock.wrongPin', { left: 2 }));
      expect(html).toContain('data-pin-notice="wait"');
      expect(html).toContain(translate(locale, 'platform.offline.pin.wait'));
      expect(padOf(html)).toContain('disabled=""');
      expect(actionOf(html, locale)).toContain('disabled=""');
    }
    // Opened while it runs, the screen says the wait alone.
    const opened = screen(pinCopy(3, NOW + 10_000));
    expect(opened).toContain(translate('en', 'platform.offline.pin.wait'));
    expect(opened).not.toContain('data-pin-notice="wrongPin"');
  });

  it('once the wait has ended the field is open again', () => {
    const html = screen(pinCopy(3, NOW - 1));
    expect(html).toContain('data-pin-unlock="ready"');
    expect(html).not.toContain(translate('en', 'platform.offline.pin.wait'));
    expect(padOf(html)).not.toContain('disabled=""');
    // A wait set before the phone's clock went back is a pause, not a lock.
    expect(screen(pinCopy(3, NOW + PIN_WAIT_MS + 60_000))).toContain('data-pin-unlock="ready"');
  });

  it('with one try left, warns that the next wrong PIN deletes the copy and its forms (their count)', () => {
    for (const locale of LOCALES) {
      // On a screen opened after four wrong PINs, before any try.
      const opened = screen(pinCopy(4, null, { queueCount: 3 }), { locale });
      expect(opened).toContain('data-pin-notice="lastTry"');
      expect(opened).toContain(
        inMarkup(translate(locale, 'platform.offline.unlock.lastTry', { count: 3 })),
      );
      expect(opened).not.toContain('data-pin-notice="wrongPin"');
      // And after the 4th, with the try left.
      const after = screen(pinCopy(4, null, { queueCount: 3 }), { wrongPin: true, locale });
      expect(after).toContain(translate(locale, 'platform.offline.unlock.wrongPin', { left: 1 }));
      expect(after).toContain(
        inMarkup(translate(locale, 'platform.offline.unlock.lastTry', { count: 3 })),
      );
    }
    // No forms waiting: it still says the copy goes, with none counted.
    expect(screen(pinCopy(4))).toContain(
      inMarkup(translate('en', 'platform.offline.unlock.lastTry', { count: 0 })),
    );
    expect(screen(pinCopy(3))).not.toContain('data-pin-notice="lastTry"');
  });

  it('with five tries already counted (a 5th cut short, even a right one), says the next try deletes the copy whatever the code', () => {
    for (const locale of LOCALES) {
      for (const failed of [5, 7]) {
        const html = screen(pinCopy(failed, null, { queueCount: 3 }), { locale });
        expect(html).toContain('data-pin-unlock="spent"');
        expect(html).toContain('data-pin-notice="spent"');
        expect(html).toContain(
          inMarkup(translate(locale, 'platform.offline.unlock.spent', { count: 3 })),
        );
        // Never «a wrong code now deletes…»: the right one would too.
        expect(html).not.toContain('data-pin-notice="lastTry"');
        expect(html).not.toContain(
          inMarkup(translate(locale, 'platform.offline.unlock.lastTry', { count: 3 })),
        );
        // Not «tries left» either, even after a wrong try was answered.
        const after = screen(pinCopy(failed, null, { queueCount: 3 }), { wrongPin: true, locale });
        expect(after).not.toContain('data-pin-notice="wrongPin"');
        expect(after).toContain('data-pin-notice="spent"');
        // The try that wipes is still offered: the field is open.
        expect(padOf(html)).not.toContain('disabled=""');
      }
    }
    // A wait still stored with it changes nothing: the count is spent.
    expect(screen(pinCopy(5, NOW + 10_000))).toContain('data-pin-unlock="spent"');
  });

  it('the clock rules come first: an expired copy or a suspect clock offers no PIN', () => {
    const expired = screen(pinCopy(4, null, { timing: timing(-MINUTE) }));
    expect(expired).toContain('data-unlock-notice="expired"');
    expect(expired).not.toContain('data-pin-pad');
    expect(expired).not.toContain('data-pin-notice');
    const clock = screen(
      pinCopy(0, null, { timing: { ...timing(60 * HOUR), highWaterDeviceAt: NOW + 10 * MINUTE } }),
    );
    expect(clock).toContain('data-unlock-notice="clock"');
    expect(clock).not.toContain('data-pin-pad');
    expect(clock).not.toContain(translate('en', 'platform.offline.unlock.pinAction'));
  });

  it('names no one', () => {
    const html = screen(pinCopy(4, null, { queueCount: 2 }), { wrongPin: true });
    for (const word of ['Sara', 'Ahmed', 'سارة', 'person@example.com', 'user-1']) {
      expect(html).not.toContain(word);
    }
  });

  it('reads where the tries stand from the header, as `pin.ts` does', () => {
    expect(gateOf(pinCopy(2), NOW)).toEqual(
      pinGate({ failedPinAttempts: 2, pinRetryNotBefore: null }, NOW),
    );
    // A header with no counter yet: no try made.
    expect(gateOf({ unlockMethod: 'pin', timing: timing(HOUR) }, NOW)).toEqual({
      kind: 'ready',
      left: 5,
      lastTry: false,
    });
  });

  it('says what each try came to, and keeps the header as the try left it', () => {
    const header = { failedPinAttempts: 2, pinRetryNotBefore: null };
    expect(
      afterPinTry(header, { kind: 'wrong', left: 2, waitUntil: NOW + PIN_WAIT_MS, lastTry: false }),
    ).toEqual({
      failedPinAttempts: 3,
      pinRetryNotBefore: NOW + PIN_WAIT_MS,
    });
    expect(afterPinTry(header, { kind: 'wrong', left: 1, waitUntil: null, lastTry: true })).toEqual(
      {
        failedPinAttempts: 4,
        pinRetryNotBefore: null,
      },
    );
    expect(afterPinTry(header, { kind: 'wait', until: NOW + 5_000, left: 2 })).toEqual({
      failedPinAttempts: 3,
      pinRetryNotBefore: NOW + 5_000,
    });
    expect(afterPinTry({ failedPinAttempts: 3, pinRetryNotBefore: NOW }, { kind: 'held' })).toEqual(
      {
        failedPinAttempts: 0,
        pinRetryNotBefore: null,
      },
    );
    expect(afterPinTry(header, { kind: 'wiped', discarded: 1 })).toBe(header);
  });

  it('a refused try: nothing for a PIN that is not six digits, a copy gone signs out', () => {
    expect(noticeOfPinError(new PinError('shape'))).toBeNull();
    expect(noticeOfPinError(new PinError('method'))).toBe('failed');
    expect(noticeOfPinError(new CopyStoreError('noCopy'))).toBe('signOut');
    expect(noticeOfPinError(new Error('storage'))).toBe('failed');
  });

  it('the lines of a try, from where the tries stand', () => {
    const ready = pinGate({ failedPinAttempts: 1, pinRetryNotBefore: null }, NOW);
    expect(pinTryLines(ready, false, 0)).toEqual([]);
    expect(pinTryLines(ready, true, 0).map((line) => line.kind)).toEqual(['wrongPin']);
    const waiting = pinGate({ failedPinAttempts: 3, pinRetryNotBefore: NOW + 1_000 }, NOW);
    expect(pinTryLines(waiting, true, 2).map((line) => line.kind)).toEqual(['wrongPin', 'wait']);
    const last = pinGate({ failedPinAttempts: 4, pinRetryNotBefore: null }, NOW);
    expect(pinTryLines(last, true, 2)).toEqual([
      { kind: 'wrongPin', key: 'platform.offline.unlock.wrongPin', params: { left: 1 } },
      { kind: 'lastTry', key: 'platform.offline.unlock.lastTry', params: { count: 2 } },
    ]);
    // Spent: its own line alone, after a wrong try too.
    const spent = pinGate({ failedPinAttempts: 5, pinRetryNotBefore: null }, NOW);
    for (const wrong of [false, true]) {
      expect(pinTryLines(spent, wrong, 2)).toEqual([
        { kind: 'spent', key: 'platform.offline.unlock.spent', params: { count: 2 } },
      ]);
    }
  });

  it('tries the PIN through `pin.ts`, signs out after the 5th wipes, and opens the field again when the wait ends', () => {
    const source = sourceOf('./UnlockScreen.tsx');
    expect(source).toContain('void unlockCopyWithPin(typed).then(settlePin,');
    expect(source).toMatch(/if \(answer\.kind === 'wiped'\) \{\s*dispatch\(signedOut\(\)\);/);
    // The fingerprint's tap is left as it was: the PIN's is its own.
    expect(source).toMatch(/onPinUnlock=\{onPinUnlock\}/);
    // A timer to the wait's end reads the clock again.
    expect(source).toMatch(
      /setTimeout\(\(\) => \{\s*if \(mounted\.current\) setNow\(Date\.now\(\)\);\s*\}, left \+ 50\)/,
    );
    // The screen keeps no PIN: the field is emptied at every try.
    expect(source).toMatch(
      /const onPinUnlock = \(typed: string\): void => \{[\s\S]*?setPin\(''\);/,
    );
  });

  it('after a right PIN the tries start again on the screen, whatever the open answered; after a failure they are read again', () => {
    const source = sourceOf('./UnlockScreen.tsx');
    const settlePin = /const settlePin = [\s\S]*?\n {2}\};/.exec(source)?.[0] ?? '';
    expect(settlePin).toMatch(
      /if \('outcome' in answer\) \{[\s\S]*?afterPinTry\(kept, \{ kind: 'held' \}\)[\s\S]*?settle\(noticeOfOutcome/,
    );
    const onPinUnlock = /const onPinUnlock = [\s\S]*?\n {2}\};/.exec(source)?.[0] ?? '';
    expect(onPinUnlock).toMatch(/if \(said === 'failed'\) readAgain\(\);/);
    expect(source).toMatch(
      /const readAgain = \(\): void => \{\s*void readHeader\(\)\.then\(\s*\(found\) => \{\s*if \(mounted\.current && found !== null\) setHeader\(found\);/,
    );
  });
});

describe('the PIN’s field (S3b)', () => {
  const pad = (
    over: Partial<Parameters<typeof PinPad>[0]> = {},
  ): ReactElement<Record<string, unknown>> =>
    PinPad({ id: 'p', value: '', onChange: () => undefined, ...over }) as ReactElement<
      Record<string, unknown>
    >;

  it('is a digits field, never a password field: no manager saves the PIN or offers it', () => {
    const html = render(<PinPad id="p" value="12" onChange={() => undefined} />);
    const tag = /<input[^>]*>/.exec(html)?.[0] ?? '';
    expect(tag).toContain('type="text"');
    expect(tag).toContain('inputMode="numeric"');
    expect(tag).toContain('dir="ltr"');
    expect(tag).toContain('maxLength="6"');
    expect(tag).toContain('autoComplete="off"');
    expect(tag).toContain('autoCorrect="off"');
    expect(tag).toContain('spellcheck="false"');
    // Drawn as dots.
    expect(tag).toContain('[-webkit-text-security:disc]');
    expect(tag).not.toContain('type="password"');
    expect(sourceOf('./PinPad.tsx')).not.toMatch(/type=["{']*password/);
  });

  it('is disabled while a try is under way, or the wait runs', () => {
    expect(render(<PinPad id="p" value="" onChange={() => undefined} busy />)).toContain(
      'disabled=""',
    );
    expect(render(<PinPad id="p" value="" onChange={() => undefined} disabled />)).toContain(
      'disabled=""',
    );
    expect(render(<PinPad id="p" value="" onChange={() => undefined} />)).not.toContain(
      'disabled=""',
    );
  });

  it('folds Arabic digits as they are typed, drops anything else, and submits at the sixth', () => {
    const onChange = vi.fn();
    const onComplete = vi.fn();
    const type = (before: string, typed: string): void => {
      const change = pad({ value: before, onChange, onComplete }).props.onChange as (event: {
        currentTarget: { value: string };
      }) => void;
      change({ currentTarget: { value: typed } });
    };
    type('', '١٢');
    expect(onChange).toHaveBeenLastCalledWith('12');
    type('12', '12٣-');
    expect(onChange).toHaveBeenLastCalledWith('123');
    expect(onComplete).not.toHaveBeenCalled();
    type('12345', '12345۶');
    expect(onChange).toHaveBeenLastCalledWith('123456');
    expect(onComplete).toHaveBeenCalledWith('123456');
    // Edited once complete, it does not submit again by itself.
    type('123456', '123457');
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});

describe('a route that does not open from the copy', () => {
  it('needs a connection, and offers the way home and the lock, in either language', () => {
    for (const locale of LOCALES) {
      const html = render(
        <OfflineRouteBlockedView onHome={() => undefined} onLockNow={() => undefined} />,
        { locale },
      );
      expect(html).toContain('data-offline-route-blocked="true"');
      expect(html).toContain(translate(locale, 'platform.offline.pageNeedsConnection'));
      expect(html).toContain(translate(locale, 'common.backHome'));
      expect(html).toContain(translate(locale, 'platform.offline.lockNow'));
    }
  });

  it('goes home through the router, never a load, which offline would end on the unlock screen', () => {
    const source = sourceOf('./OfflineRouteBlocked.tsx');
    expect(source).toContain('const navigate = useNavigate();');
    expect(source).toContain("onHome={() => navigate('/')}");
    for (const load of [
      'window.location',
      'location.assign',
      'location.href',
      'reload(',
      'href=',
    ]) {
      expect(source, load).not.toContain(load);
    }
  });
});

describe('RequireAuth draws the gate’s answer', () => {
  beforeAll(() => {
    resetOfflineRegistry();
    registerOffline();
  });
  afterAll(() => {
    resetOfflineRegistry();
  });

  const guarded = (status: AuthStatus, path: string): string =>
    render(
      <RequireAuth>
        <p data-route="drawn">route</p>
      </RequireAuth>,
      { status, path },
    );

  it.each(['/', '/attendance/me', '/payroll', '/system/settings'])(
    '`locked` draws the unlock screen on %s, and never the route',
    (path) => {
      const html = guarded('locked', path);
      expect(html).toContain('data-unlock-screen="true"');
      expect(html).not.toContain('data-route');
    },
  );

  it.each(['/', '/attendance', '/attendance/me', '/leave', '/employees/me'])(
    '`offline` draws %s, which opens from the copy',
    (path) => {
      const html = guarded('offline', path);
      expect(html).toContain('data-route="drawn"');
      expect(html).not.toContain('data-offline-route-blocked');
    },
  );

  it.each(['/attendance/daily', '/payroll', '/leave/approvals', '/employees/e-1'])(
    '`offline` blocks %s, never a spinner',
    (path) => {
      const html = guarded('offline', path);
      expect(html).toContain('data-offline-route-blocked="true"');
      expect(html).not.toContain('data-route');
    },
  );

  it('`signedIn` draws the route, as before', () => {
    expect(guarded('signedIn', '/payroll')).toContain('data-route="drawn"');
  });

  it('`unknown` and `signedOut` draw nothing of it, as before', () => {
    expect(guarded('unknown', '/payroll')).toBe('');
    expect(guarded('signedOut', '/payroll')).not.toContain('data-route');
  });
});
