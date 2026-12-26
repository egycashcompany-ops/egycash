// The sign-in page with the offline copy (offline-mode design §3.4, §3.8, slice S3a.4).
//
// No DOM in this suite: what the page decides is `platform/offline/sign-in-copy.ts`'s, run on a
// real database in `sign-in-copy.spec.ts`. Here: the markup the page draws (nothing new without a
// copy, before anything is read; the switch put to the person in words that exist in both
// languages) and, read as source, the order the page acts in: the copy is asked about before the
// session is shown and before a passkey is offered, a switch is confirmed (and the previous copy
// wiped) before the new account comes in, a cancel logs the new session out, and
// «فتح النسخة المحفوظة» is the unlock screen.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type Locale } from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { digitsSlice } from '../../store/digitsSlice';
import { translate } from '../localization/i18n';
import { LoginPage, SwitchAccountStep } from './LoginPage';

const LOCALES: Locale[] = ['en', 'ar'];

const render = (node: JSX.Element, locale: Locale = 'en'): string => {
  const store = configureStore({
    reducer: {
      locale: localeSlice.reducer,
      auth: authSlice.reducer,
      ui: uiSlice.reducer,
      digits: digitsSlice.reducer,
    },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: null, status: 'signedOut' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>{node}</MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

describe('the sign-in page draws nothing new before a copy is found', () => {
  it('no «open the saved copy», no switch', () => {
    const markup = render(<LoginPage />);
    expect(markup).not.toContain('data-open-copy');
    expect(markup).not.toContain(translate('en', 'platform.offline.openCopy'));
    expect(markup).not.toContain('data-switch-account');
  });
});

describe('the account switch, put to the person', () => {
  it.each(LOCALES)('%s: says what signing in deletes, with confirm and cancel', (locale) => {
    const markup = render(
      <SwitchAccountStep busy={false} onConfirm={() => undefined} onCancel={() => undefined} />,
      locale,
    );
    for (const key of ['platform.offline.switchAccount', 'common.confirm', 'common.cancel']) {
      expect(translate(locale, key)).not.toBe(key);
      expect(markup).toContain(translate(locale, key));
    }
    expect(markup).toContain('role="alert"');
  });

  it('`openCopy` exists in both languages', () => {
    for (const locale of LOCALES) {
      expect(translate(locale, 'platform.offline.openCopy')).not.toBe('platform.offline.openCopy');
    }
  });
});

describe('the order the page acts in, read as source', () => {
  const source = readFileSync(new URL('./LoginPage.tsx', import.meta.url), 'utf8');
  /** The body of `const <name> = async (...)` up to the next blank line that closes it. */
  const body = (name: string): string => {
    const start = source.indexOf(`const ${name} = `);
    expect(start, name).toBeGreaterThan(-1);
    const end = source.indexOf('\n  };\n', start);
    return source.slice(start, end);
  };

  it('every sign-in goes through `finish`, which asks about the copy before the session is shown', () => {
    const finish = body('finish');
    expect(finish).toMatch(/await copyAtSignIn\(me, prfFirst\)/);
    expect(finish.indexOf('copyAtSignIn')).toBeLessThan(finish.indexOf('enter(me)'));
    // Another account's copy: the switch, and nothing else.
    expect(finish).toMatch(
      /if \(found\.kind === 'other'\) \{\s*setStep\(\{ kind: 'switchAccount', me \}\);\s*return;\s*\}/,
    );
    // The only place a session is shown.
    expect(source.match(/dispatch\(signedIn\(/g)).toHaveLength(1);
    expect(body('enter')).toContain('dispatch(signedIn(me))');
    // The passkey hands its PRF result to it; the password goes through it too.
    expect(source).toContain(
      'onSignedIn: (response, prfFirst) => void finish(response.me, prfFirst)',
    );
    expect(source).toMatch(/await finish\(\s*response\.me,\s*null,\s*async \(\) => \{/);
  });

  it('a password sign-in’s passkey offer comes only after the copy let the account in', () => {
    const finish = body('finish');
    expect(finish.indexOf('copyAtSignIn')).toBeLessThan(finish.indexOf('await offer()'));
    expect(finish.indexOf("kind: 'switchAccount'")).toBeLessThan(finish.indexOf('await offer()'));
    // The offer is `finish`'s to show, never shown before it.
    const password = body('signedInWithPassword');
    const finishing = password.search(/await finish\(\s*response\.me,\s*null,\s*async \(\) => \{/);
    expect(finishing).toBeGreaterThan(-1);
    expect(finishing).toBeLessThan(password.indexOf('shouldOfferPasskey'));
    expect(password.indexOf("kind: 'passkeyOffer'")).toBeGreaterThan(
      password.indexOf('await finish('),
    );
    // Its «done» comes in: the copy was asked about already.
    expect(source).toContain('onDone={() => enter(step.me)}');
  });

  it('a page left, or a sign-in withdrawn, between the answer and the app takes nobody in', () => {
    const finish = body('finish');
    // Asked after each wait: the copy's read, then the offer's request.
    const [afterCopy, afterOffer] = [...finish.matchAll(/if \(overtaken\(\)\) return;/g)].map(
      (match) => match.index,
    );
    expect(afterCopy).toBeGreaterThan(finish.indexOf('await copyAtSignIn'));
    expect(afterCopy).toBeLessThan(finish.indexOf("kind: 'switchAccount'"));
    expect(afterOffer).toBeGreaterThan(finish.indexOf('await offer()'));
    expect(afterOffer).toBeLessThan(finish.indexOf('enter(me)'));
    expect(finish).toContain('!here.current || signal?.aborted === true');
    const password = body('signedInWithPassword');
    expect(password).toContain('attempt?.signal,');
    expect(password.indexOf('attempt?.signal.aborted === true')).toBeLessThan(
      password.indexOf("kind: 'passkeyOffer'"),
    );
  });

  it('the passkey asks for the copy’s PRF result only through `prf`', () => {
    expect(source).toMatch(/usePasskeySignIn\(\{\s*autofill: true,\s*prf,/);
    expect(source).toContain('await signInPrfOf(header)');
  });

  it('a confirmed switch wipes the previous copy before the new account comes in', () => {
    const confirm = body('switchAccount');
    expect(confirm).toContain('await confirmAccountSwitch()');
    expect(confirm.indexOf('confirmAccountSwitch')).toBeLessThan(confirm.indexOf('enter(me)'));
  });

  it('a cancelled switch logs the new session out and shows no account', () => {
    const cancel = body('keepCopy');
    expect(cancel).toContain('await cancelAccountSwitch(me.id)');
    expect(cancel).not.toContain('enter(');
    expect(cancel).toContain("setStep({ kind: 'credentials' })");
  });

  it('«open the saved copy» is offered only with a copy, not online, and opens the unlock screen', () => {
    expect(source).toMatch(/\{copyHere && connectivity !== 'online' && \(/);
    const open = source.slice(source.indexOf('const openSavedCopy = '));
    expect(open).toMatch(
      /if \(status !== 'offline'\) dispatch\(copyLocked\(\)\);\s*navigate\('\/'\);/,
    );
  });
});
