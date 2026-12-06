// The reconnect's screens as markup (offline-mode design §3.8, §3.14): the reason screen of a wipe,
// the sign-in-again sheet over an open copy, and the question a sign-out without a connection asks.
// This suite has no DOM: nothing is tapped and no effect runs; what each does is `reconnect.spec.ts`'s,
// `wipe.spec.ts`'s, `pin.spec.ts`'s and `sign-out-wiring.spec.ts`'s. The reason screen also says the
// PIN limit (S3b: `pin.wiped`, with the forms that went), whose wipe is the PIN's try, not the
// sequence's. What is held here is what each SAYS, in both
// languages (the design's own words), and when each is drawn at all: never on a phone holding no
// copy, whose sequence asks for neither; and, read as source, that the sheet's switch is the
// sequence's (`reconnect.ts` `switchAccount`, `keepCopy`).
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { type Locale, type MeDto } from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice, type AuthStatus } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { translate } from '../localization/i18n';
import { reconnect } from './reconnect';
import { SignInAgainSheet, SignInAgainSheetView, type SignInAgainStep } from './SignInAgainSheet';
import { WipeNotice, WipeNoticeView } from './WipeNotice';

const ME = {
  id: 'user-1',
  email: null,
  username: 'person',
  mustChangePassword: false,
  name: { firstName: { ar: 'سارة', en: 'Sara' }, lastName: { ar: 'أحمد', en: 'Ahmed' } },
  locale: 'ar',
  navLayout: 'launchpad',
  theme: 'system',
  branchId: null,
  branchIds: [],
  employeeId: 'emp-1',
  permissions: {},
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
  external: null,
  offlineEnabled: true,
} satisfies MeDto;

const render = (
  node: JSX.Element,
  { locale = 'en', status = 'signedOut' }: { locale?: Locale; status?: AuthStatus } = {},
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: status === 'signedIn' || status === 'offline' ? ME : null, status },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <MemoryRouter>{node}</MemoryRouter>
    </Provider>,
  );
};

const LOCALES: Locale[] = ['ar', 'en'];

/** A string as static markup writes it inside an element: quotes escaped. */
const inMarkup = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

const noop = (): void => undefined;

afterEach(() => {
  reconnect.notice.set(null);
  reconnect.sheet.set(false);
});

describe('the words (§3.14)', () => {
  it.each([
    [
      'platform.offline.wipe.closed',
      'أُغلق الدخول على هذا الهاتف، فحُذفت البيانات المحفوظة عليه.',
      'Access on this phone was closed, so its saved data was deleted.',
    ],
    [
      'platform.offline.wipe.accountStopped',
      'حسابك لم يعد نشطًا، لذلك حُذفت البيانات المحفوظة على هذا الهاتف.',
      'Your account is no longer active, so the data saved on this phone was deleted.',
    ],
    [
      'platform.offline.reconnect.signIn',
      'عاد الاتصال. أكّد دخولك لتحديث بياناتك وتجديد مدة الاستخدام دون اتصال.',
      'You are back online. Confirm it is you to refresh your data and renew offline use.',
    ],
    ['platform.offline.reconnect.passkey', 'تابع بالبصمة', 'Continue with fingerprint'],
    ['platform.offline.reconnect.password', 'الدخول بكلمة المرور', 'Sign in with password'],
    ['platform.offline.reconnect.later', 'لاحقًا', 'Later'],
    [
      'platform.offline.switchAccount',
      'على هذا الهاتف نسخة محفوظة لحساب آخر. الدخول بحساب آخر يحذفها.',
      'This phone holds a saved copy for another account. Signing in with another account deletes it.',
    ],
    [
      'platform.offline.signOutOffline',
      'لا يوجد اتصال. سيُحذف كل ما على هذا الهاتف الآن، ويُغلق الدخول على الخادم عند أول اتصال.',
      'No connection. Everything on this phone will be deleted now, and the server session is closed at the next connection.',
    ],
  ])('%s, in both languages', (key, ar, en) => {
    expect(translate('ar', key)).toBe(ar);
    expect(translate('en', key)).toBe(en);
  });
});

describe('the reason screen of a wipe', () => {
  it.each(LOCALES)('says why, and offers one way on (%s)', (locale) => {
    for (const [reason, key] of [
      ['closed', 'platform.offline.wipe.closed'],
      ['accountStopped', 'platform.offline.wipe.accountStopped'],
    ] as const) {
      const html = render(<WipeNoticeView reason={reason} onDone={noop} />, { locale });
      expect(html).toContain(`data-wipe-notice="${reason}"`);
      expect(html).toContain(inMarkup(translate(locale, key)));
      expect(html).toContain(inMarkup(translate(locale, 'common.continue')));
      expect(html).toContain('role="alertdialog"');
      // It names no one.
      expect(html).not.toContain(ME.name.firstName[locale]);
    }
  });

  it('is drawn only while the sequence holds a notice', () => {
    expect(render(<WipeNotice />)).toBe('');
    reconnect.notice.set({ reason: 'accountStopped' });
    expect(render(<WipeNotice />)).toContain('data-wipe-notice="accountStopped"');
  });

  it.each(LOCALES)(
    'says the PIN limit, and how many forms went with the copy (S3b, %s)',
    (locale) => {
      const html = render(<WipeNoticeView reason="pinLimit" discarded={2} onDone={noop} />, {
        locale,
      });
      expect(html).toContain('data-wipe-notice="pinLimit"');
      expect(html).toContain(inMarkup(translate(locale, 'platform.offline.pin.wiped')));
      expect(html).toContain(
        inMarkup(translate(locale, 'platform.offline.wipe.discarded', { count: 2 })),
      );
      expect(html).toContain(inMarkup(translate(locale, 'common.continue')));
      expect(html).not.toContain(inMarkup(translate(locale, 'platform.offline.wipe.closed')));
      expect(html).not.toContain(ME.name.firstName[locale]);
      // None went: only the reason.
      expect(render(<WipeNoticeView reason="pinLimit" onDone={noop} />, { locale })).not.toContain(
        'data-wipe-discarded',
      );
    },
  );

  it('draws the PIN limit’s notice over a page signed out by it, and over one whose session stays', () => {
    reconnect.notice.set({ reason: 'pinLimit' });
    // The unlock screen's 5th wrong PIN signs the page out; the sheet's keeps the session.
    for (const status of ['signedOut', 'signedIn'] as const) {
      expect(render(<WipeNotice />, { status })).toContain('data-wipe-notice="pinLimit"');
    }
  });

  it('`pin.wiped`, in both languages', () => {
    // Five tries that did not open the copy: true of five wrong PINs, and of a try after a 5th cut
    // short, which wipes whatever its PIN.
    expect(translate('ar', 'platform.offline.pin.wiped')).toBe(
      'أُدخل الرمز خمس مرات دون فتح النسخة المحفوظة، فحُذفت من هذا الهاتف.',
    );
    expect(translate('en', 'platform.offline.pin.wiped')).toBe(
      'The code was entered five times without opening the saved copy, so it was deleted from this phone.',
    );
  });
});

describe('the sign-in-again sheet', () => {
  const sheet = (step: SignInAgainStep, passkey: boolean, locale: Locale = 'en'): string =>
    render(
      <SignInAgainSheetView
        step={step}
        passkey={passkey}
        busy={false}
        failure={null}
        onPasskey={noop}
        onPassword={noop}
        onLater={noop}
        onSwitch={noop}
        onKeep={noop}
      />,
      { locale, status: 'offline' },
    );

  it.each(LOCALES)('asks to sign in again: the passkey, the password, later (%s)', (locale) => {
    const html = sheet('signIn', true, locale);
    for (const key of [
      'platform.offline.reconnect.signIn',
      'platform.offline.reconnect.passkey',
      'platform.offline.reconnect.password',
      'platform.offline.reconnect.later',
    ]) {
      expect(html).toContain(inMarkup(translate(locale, key)));
    }
  });

  it('offers no passkey where the browser or the server cannot', () => {
    const html = sheet('signIn', false);
    expect(html).not.toContain(translate('en', 'platform.offline.reconnect.passkey'));
    expect(html).toContain(translate('en', 'platform.offline.reconnect.password'));
  });

  it.each(LOCALES)('puts the account switch after another account’s sign-in (%s)', (locale) => {
    const html = sheet('switch', true, locale);
    expect(html).toContain(inMarkup(translate(locale, 'platform.offline.switchAccount')));
    expect(html).toContain(inMarkup(translate(locale, 'common.confirm')));
    expect(html).toContain(inMarkup(translate(locale, 'common.cancel')));
    expect(html).not.toContain(inMarkup(translate(locale, 'platform.offline.reconnect.later')));
  });

  it('is drawn only while asked for, and only over an open copy', () => {
    expect(render(<SignInAgainSheet />, { status: 'offline' })).toBe('');
    reconnect.sheet.set(true);
    expect(render(<SignInAgainSheet />, { status: 'offline' })).toContain(
      'data-sign-in-again="signIn"',
    );
    for (const status of ['signedIn', 'signedOut', 'locked', 'unknown'] as const) {
      expect(render(<SignInAgainSheet />, { status })).toBe('');
    }
  });
});

describe('the sheet’s switch is the sequence’s, read as source', () => {
  // What the switch does, and in which order, is `reconnect.spec.ts`'s (the copy wiped before the
  // new account is signed in). Here: the sheet takes it from there, and signs no one in itself.
  const source = readFileSync(new URL('./SignInAgainSheet.tsx', import.meta.url), 'utf8').replace(
    /^\s*\/\/.*$/gm,
    '',
  );

  it('confirm is `reconnect.switchAccount`, cancel `reconnect.keepCopy`, each with the other account', () => {
    expect(source).toContain('void reconnect.switchAccount(other).then(');
    expect(source).toContain('void reconnect.keepCopy(other).then(');
    expect(source).toMatch(/onSwitch=\{switchAccount\}/);
    expect(source).toMatch(/onKeep=\{keepCopy\}/);
  });

  it('the sheet signs no one in and wipes nothing by itself', () => {
    for (const own of [
      'signedIn(',
      'confirmAccountSwitch',
      'wipeDeviceCopy',
      'cancelAccountSwitch',
    ]) {
      expect(source).not.toContain(own);
    }
    // Another account's sign-in is put to the switch by the sequence's own answer.
    expect(source).toMatch(
      /reconnect\.afterSignIn\(response\.me\)\.then\(\(outcome\) => \{\s*if \(outcome === 'otherAccount'\) setOther\(response\.me\);/,
    );
  });
});
