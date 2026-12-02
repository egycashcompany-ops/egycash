// The copy's screens as markup (offline-mode design §3.4, §3.6, §3.9, §3.14): the unlock screen,
// the blocked route, the «last updated» line, the open copy's banner, and what `RequireAuth` draws
// for each status. This suite has no DOM: nothing here is tapped, and no effect runs; what a tap
// does is `copy.spec.ts`'s and `offline-lock.spec.ts`'s, and what each status maps to is
// `route-gate.spec.ts`'s. What is held here is what each screen SAYS, in both languages, and what
// it never says (no name on the unlock screen); and, read from the source, the few things a screen
// does that no markup shows: the tap asks for the passkey before anything else, a copy gone signs
// out, and the way home is the router's.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, afterAll, describe, expect, it } from 'vitest';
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
import { PrfError } from './prf';
import {
  UnlockScreenView,
  isAppleMobile,
  lastAuthenticatedAt,
  noticeOfError,
  noticeOfOutcome,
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

  it('offers no fingerprint to a copy of another method (the PIN is slice S3b’s)', () => {
    const html = screen({ unlockMethod: 'pin', timing: timing(60 * HOUR) });
    expect(html).not.toContain(translate('en', 'platform.offline.unlock.passkey'));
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
