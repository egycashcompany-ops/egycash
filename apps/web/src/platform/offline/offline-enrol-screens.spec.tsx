// The offer of offline use and the Security page's section (offline-mode design §3.3, §3.5, §3.14),
// as markup (`renderToStaticMarkup`, no DOM):
//   · with the switch off (`me.offlineEnabled` false or absent) neither the card nor the section is
//     drawn, and the Security page is what it was; nor without a session (the open copy);
//   · the card's steps: the offer with [`method.passkey`] and `offer.notNow`; `offer.addPasskeyFirst`
//     with its link to the Security page and no button to turn it on; `offer.installFirst`;
//     `enabled` with its time;
//   · the section: `persist()`'s answer and `turnOff` while this phone holds the copy; `evicted`
//     when the list's current grant has no copy here, offering to turn it on again; the phones, this
//     one marked and every other with `security.revoke`, an unnamed one in the person's language;
//     turned on and then off in one visit, it says nothing is on and offers it again, and never
//     reads the copy it just wiped as `evicted`;
//   · every S3a.4 string in both languages, the Arabic formal (checked by the repository's script);
//   · the PIN (S3b): the card's and the section's `offerPin`, with [`method.pin`] opening the PIN's
//     form (the PIN twice, the current password, the TOTP code only for an account that has TOTP);
//     after a passkey that gave no PRF result, `method.noPrf`, `method.noPrfPin` and the form at
//     once; where the relying party is not the page's, the PIN, and where it cannot be had (asked
//     once more after a failure), nothing; two PINs that differ, a PIN easy to guess and the
//     step-up's refusals, each in its own words; the form measures the phone's cost as it is shown
//     and makes the PIN's key ahead once the two PINs agree; and every S3b string in both
//     languages.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type Locale, type MeDto, type OfflineGrantDto } from '@ecms/contracts';
import { ApiError } from '../../shared/lib/api-client';
import { errorMessage } from '../../shared/lib/errors';
import { localeSlice } from '../../store/localeSlice';
import { authSlice, type AuthStatus } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { translate } from '../localization/i18n';
import SecurityPage from '../account/SecurityPage';
import { PASSKEYS_QUERY_KEY } from '../account/PasskeysCard';
import { OfflineEnrolCard, OfflineEnrolCardView, type EnrolCardStep } from './OfflineEnrolCard';
import { type CopyHeader } from './copy-store';
import { UNNAMED_DEVICE_LABEL, type EnrolOffer, type EnrolOutcome } from './enrol';
import {
  OfflineSecuritySection,
  OfflineSecuritySectionView,
  sectionPhone,
  withoutThisPhone,
  type SectionPhone,
} from './OfflineSecuritySection';
import {
  NO_PIN,
  PinOfferView,
  PinSetupForm,
  PinSetupFormView,
  pinEnrolInput,
  pinFormReady,
  pinToPrepare,
  type PinOffer,
} from './PinSetupForm';
import {
  OFFLINE_GRANTS_QUERY_KEY,
  RELYING_PARTY_RETRY_MS,
  enrolNotice,
  readRelyingParty,
  shownEnabled,
  shownOffer,
  type RelyingPartyEnv,
} from './use-offline-phone';
import {
  FORM_PIN,
  FORM_PIN_ARABIC,
  SHORT_FORM_PIN,
  NEAR_FORM_PIN,
  OTHER_PIN,
} from './pin-fixtures';

const LOCALES: Locale[] = ['en', 'ar'];

const me = (offlineEnabled?: boolean): MeDto => ({
  id: 'u-1',
  email: 'me@ecms.local',
  username: null,
  mustChangePassword: false,
  name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
  locale: 'en',
  navLayout: 'rail',
  theme: 'system',
  branchId: null,
  branchIds: [],
  employeeId: 'e-1',
  permissions: {},
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
  external: null,
  ...(offlineEnabled === undefined ? {} : { offlineEnabled }),
});

const GRANTS: OfflineGrantDto[] = [
  {
    id: 'g-this',
    deviceLabel: 'iPhone',
    unlockMethod: 'passkey',
    createdAt: '2026-12-01T09:00:00.000Z',
    lastContactAt: '2026-12-02T08:00:00.000Z',
    expiresAt: '2026-12-05T08:00:00.000Z',
    current: true,
  },
  {
    id: 'g-other',
    deviceLabel: 'Android · SM-S918B',
    unlockMethod: 'passkey',
    createdAt: '2026-11-20T09:00:00.000Z',
    lastContactAt: '2026-11-30T08:00:00.000Z',
    expiresAt: '2026-12-03T08:00:00.000Z',
    current: false,
  },
];

const render = (
  node: JSX.Element,
  {
    account = me(true),
    status = 'signedIn',
    locale = 'en',
    seed = () => undefined,
  }: {
    account?: MeDto | null;
    status?: AuthStatus;
    locale?: Locale;
    seed?: (client: QueryClient) => void;
  } = {},
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: account, status },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  seed(client);
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={client}>
        <MemoryRouter>{node}</MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const securitySeed = (client: QueryClient): void => {
  client.setQueryData(PASSKEYS_QUERY_KEY, { items: [], enabled: true });
  client.setQueryData(['platform', 'auth', 'sessions'], []);
  client.setQueryData(OFFLINE_GRANTS_QUERY_KEY, GRANTS);
};

describe('with the switch off, nobody sees any of it', () => {
  it.each([false, undefined])('offlineEnabled %s: no card and no section', (offlineEnabled) => {
    expect(render(<OfflineEnrolCard />, { account: me(offlineEnabled) })).toBe('');
    expect(render(<OfflineSecuritySection />, { account: me(offlineEnabled) })).toBe('');
  });

  it('the Security page is what it was', () => {
    const page = render(<SecurityPage />, { account: me(false), seed: securitySeed });
    expect(page).not.toContain(translate('en', 'platform.offline.security.title'));
    expect(page).not.toContain('iPhone');
  });

  it('nor without a session: the open copy is no place to turn it on', () => {
    for (const status of ['offline', 'locked', 'signedOut'] as const) {
      expect(render(<OfflineEnrolCard />, { status })).toBe('');
      expect(render(<OfflineSecuritySection />, { status })).toBe('');
    }
  });
});

describe('with the switch on', () => {
  it('the card offers nothing where the browser cannot hold a copy', () => {
    // Node has no `matchMedia`, Web Locks or IndexedDB: eligibility answers `none`.
    expect(render(<OfflineEnrolCard />)).toBe('');
  });

  it('the Security page lists the phones, on any device', () => {
    const page = render(<SecurityPage />, { seed: securitySeed });
    expect(page).toContain(translate('en', 'platform.offline.security.title'));
    expect(page).toContain(translate('en', 'platform.offline.security.devices'));
    expect(page).toContain('iPhone');
    expect(page).toContain('Android · SM-S918B');
  });
});

describe('the card', () => {
  const card = (step: EnrolCardStep, locale: Locale = 'en'): string =>
    render(
      <OfflineEnrolCardView
        step={step}
        busy={false}
        notice={null}
        until="Fri 4 Dec, 10:00"
        onEnable={() => undefined}
        onNotNow={() => undefined}
      />,
      { locale },
    );

  it.each(LOCALES)('%s: the offer, with the fingerprint path and «not now»', (locale) => {
    const markup = card('offer', locale);
    for (const key of [
      'platform.offline.offer.title',
      'platform.offline.offer.body',
      'platform.offline.method.passkey',
      'platform.offline.offer.notNow',
    ]) {
      expect(markup).toContain(translate(locale, key));
    }
  });

  it('a person with no passkey is sent to the Security page first, with nothing to turn on here', () => {
    const markup = card('addPasskeyFirst');
    expect(markup).toContain(translate('en', 'platform.offline.offer.addPasskeyFirst'));
    expect(markup).toContain('href="/account/security"');
    expect(markup).not.toContain(translate('en', 'platform.offline.method.passkey'));
    expect(markup).toContain(translate('en', 'platform.offline.offer.notNow'));
  });

  it('a browser tab is asked to install first', () => {
    const markup = card('installFirst');
    expect(markup).toContain(translate('en', 'platform.offline.offer.installFirst'));
    expect(markup).not.toContain(translate('en', 'platform.offline.method.passkey'));
  });

  it('turned on: says until when', () => {
    const markup = card('enabled');
    expect(markup).toContain(
      translate('en', 'platform.offline.enabled', { until: 'Fri 4 Dec, 10:00' }),
    );
    expect(markup).not.toContain(translate('en', 'platform.offline.offer.notNow'));
  });
});

describe('the section', () => {
  const section = (
    phone: SectionPhone,
    change: Partial<Parameters<typeof OfflineSecuritySectionView>[0]> = {},
  ): string =>
    render(
      <OfflineSecuritySectionView
        phone={phone}
        offer="offer"
        persisted={null}
        enabledUntil={null}
        grants={GRANTS}
        busy={null}
        notice={null}
        locale="en"
        onEnable={() => undefined}
        onTurnOff={() => undefined}
        onRemove={() => undefined}
        {...change}
      />,
    );

  it('this phone holds the copy: whether the phone keeps it, and turning it off', () => {
    const kept = section('here', { persisted: true });
    expect(kept).toContain(translate('en', 'platform.offline.security.persisted'));
    expect(kept).toContain(translate('en', 'platform.offline.turnOff'));
    expect(kept).not.toContain(translate('en', 'platform.offline.method.passkey'));
    const mayGo = section('here', { persisted: false });
    expect(mayGo).toContain(translate('en', 'platform.offline.security.notPersisted'));
  });

  it('evicted: says so, and offers to turn it on again', () => {
    const markup = section('evicted');
    expect(markup).toContain(translate('en', 'platform.offline.evicted'));
    expect(markup).toContain(translate('en', 'platform.offline.method.passkey'));
    expect(markup).not.toContain(translate('en', 'platform.offline.turnOff'));
  });

  it('no copy here: the offer, or what to do first', () => {
    expect(section('none')).toContain(translate('en', 'platform.offline.method.passkey'));
    expect(section('none', { offer: 'addPasskeyFirst' })).toContain(
      translate('en', 'platform.offline.offer.addPasskeyFirst'),
    );
    expect(section('none', { offer: 'installFirst' })).toContain(
      translate('en', 'platform.offline.offer.installFirst'),
    );
    const nothing = section('none', { offer: 'none' });
    expect(nothing).not.toContain(translate('en', 'platform.offline.method.passkey'));
  });

  it('the phones: each dated, this one marked, every other removable', () => {
    const markup = section('here');
    for (const key of [
      'platform.offline.security.devices',
      'platform.offline.security.enabledAt',
      'platform.offline.security.lastContact',
      'platform.offline.security.until',
    ]) {
      expect(markup).toContain(translate('en', key));
    }
    expect(markup).toContain(translate('en', 'account.security.thisDevice'));
    expect(
      markup.match(new RegExp(translate('en', 'platform.offline.security.revoke'), 'g')),
    ).toHaveLength(1);
    // The removable one is the other phone.
    const other = markup.slice(markup.indexOf('data-offline-grant="g-other"'));
    expect(other).toContain(translate('en', 'platform.offline.security.revoke'));
  });

  it('no phones: no list', () => {
    expect(section('none', { grants: [] })).not.toContain(
      translate('en', 'platform.offline.security.devices'),
    );
  });

  it.each(LOCALES)(
    '%s: a phone whose kind the browser did not name is shown in the person’s language',
    (locale) => {
      const unnamed = [{ ...GRANTS[1]!, deviceLabel: UNNAMED_DEVICE_LABEL }];
      const markup = render(
        <OfflineSecuritySectionView
          phone="none"
          offer="none"
          persisted={null}
          enabledUntil={null}
          grants={unnamed}
          busy={null}
          notice={null}
          locale={locale}
          onEnable={() => undefined}
          onTurnOff={() => undefined}
          onRemove={() => undefined}
        />,
        { locale },
      );
      expect(markup).toContain(translate(locale, 'account.security.unknownDevice'));
      if (locale === 'ar') expect(markup).not.toContain(`>${UNNAMED_DEVICE_LABEL}<`);
    },
  );
});

describe('turning it on, then off, in the same visit', () => {
  const header = (grantId: string): CopyHeader => ({ grantId }) as CopyHeader;

  it('`enabled` is said only while the copy that tap made is still on the phone', () => {
    const made = header('g-this');
    expect(shownEnabled(made, { state: 'present', header: made })).toBe(made);
    // Turned off (the header read again finds none), or wiped and made again elsewhere: not on.
    expect(shownEnabled(made, { state: 'none' })).toBeNull();
    expect(shownEnabled(made, { state: 'unknown' })).toBeNull();
    expect(shownEnabled(made, { state: 'present', header: header('g-new') })).toBeNull();
    expect(shownEnabled(null, { state: 'present', header: made })).toBeNull();
  });

  it('turned off, this phone’s grant leaves the list at once: never read as `evicted`', () => {
    const after = withoutThisPhone(GRANTS);
    expect(after?.map((grant) => grant.id)).toEqual(['g-other']);
    expect(sectionPhone({ state: 'none' }, 'u-1', after)).toBe('none');
    expect(withoutThisPhone(undefined)).toBeUndefined();
  });

  it('the section, its copy gone and nothing turned on: the offer again, never «on»', () => {
    const markup = render(
      <OfflineSecuritySectionView
        phone={sectionPhone({ state: 'none' }, 'u-1', withoutThisPhone(GRANTS))}
        offer="offer"
        persisted={null}
        enabledUntil={null}
        grants={withoutThisPhone(GRANTS)}
        busy={null}
        notice={null}
        locale="en"
        onEnable={() => undefined}
        onTurnOff={() => undefined}
        onRemove={() => undefined}
      />,
    );
    expect(markup).toContain(translate('en', 'platform.offline.method.passkey'));
    expect(markup).not.toContain(translate('en', 'platform.offline.evicted'));
    expect(markup).not.toContain('role="status"');
  });
});

describe('this phone, from the copy and the list', () => {
  it('evicted only when the list’s current grant has no copy here', () => {
    expect(sectionPhone({ state: 'none' }, 'u-1', GRANTS)).toBe('evicted');
    expect(sectionPhone({ state: 'none' }, 'u-1', GRANTS.slice(1))).toBe('none');
    expect(sectionPhone({ state: 'none' }, 'u-1', undefined)).toBe('none');
    expect(sectionPhone({ state: 'present', userId: 'u-1' }, 'u-1', GRANTS)).toBe('here');
    // Another account's copy is never shown as this account's.
    expect(sectionPhone({ state: 'present', userId: 'u-2' }, 'u-1', GRANTS)).toBe('none');
    expect(sectionPhone({ state: 'unknown' }, 'u-1', GRANTS)).toBe('unknown');
  });
});

describe('every S3a.4 string, in both languages', () => {
  const keys = [
    'offer.title',
    'offer.body',
    'offer.installFirst',
    'offer.notNow',
    'offer.addPasskeyFirst',
    'method.passkey',
    'enabled',
    'turnOff',
    'openCopy',
    'security.title',
    'security.devices',
    'security.enabledAt',
    'security.lastContact',
    'security.until',
    'security.revoke',
    'security.persisted',
    'security.notPersisted',
    'evicted',
    'wipe.closed',
    'wipe.accountStopped',
    'reconnect.signIn',
    'reconnect.passkey',
    'reconnect.password',
    'reconnect.later',
    'switchAccount',
    'signOutOffline',
  ].map((key) => `platform.offline.${key}`);

  it.each(LOCALES)('%s', (locale) => {
    expect(keys.filter((key) => translate(locale, key) === key)).toEqual([]);
  });

  it('the two languages say different things (no key left in English)', () => {
    expect(keys.filter((key) => translate('ar', key) === translate('en', key))).toEqual([]);
  });
});

// ── The PIN (S3b) ───────────────────────────────────────────────────────────────────────────────

/** A string as static markup writes it inside an element: quotes escaped. */
const inMarkup = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

/** A file's source without its comments, so a word in a comment never passes for code. */
const sourceOf = (file: string): string =>
  readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

const pinOffer = (change: Partial<PinOffer> = {}): PinOffer => ({ ...NO_PIN, ...change });

describe('the card offers the PIN where the fingerprint path is unavailable', () => {
  const card = (pin: PinOffer, locale: Locale = 'en', notice: string | null = null): string =>
    render(
      <OfflineEnrolCardView
        step="offerPin"
        busy={false}
        notice={notice}
        until={null}
        onEnable={() => undefined}
        onNotNow={() => undefined}
        pin={pin}
      />,
      { locale },
    );

  it.each(LOCALES)(
    '%s: the offer, with [method.pin] and «not now», and no fingerprint',
    (locale) => {
      const markup = card(pinOffer(), locale);
      for (const key of [
        'platform.offline.offer.title',
        'platform.offline.offer.body',
        'platform.offline.method.pin',
        'platform.offline.offer.notNow',
      ]) {
        expect(markup).toContain(translate(locale, key));
      }
      expect(markup).toContain('data-pin-offer="offer"');
      expect(markup).toContain(`${translate(locale, 'platform.offline.method.pin')}</button>`);
      expect(markup).not.toContain(translate(locale, 'platform.offline.method.passkey'));
      // The form opens from the button, not before.
      expect(markup).not.toContain('data-pin-setup');
    },
  );

  it.each(LOCALES)('%s: [method.pin] opens the PIN’s form', (locale) => {
    const markup = card(pinOffer({ open: true }), locale);
    expect(markup).toContain('data-pin-setup="true"');
    for (const key of [
      'platform.offline.pin.choose',
      'platform.offline.pin.confirm',
      'platform.offline.pin.stepUp',
      'platform.auth.gate.current',
      'platform.offline.pin.submit',
      'common.cancel',
    ]) {
      expect(markup).toContain(translate(locale, key));
    }
    // Two PIN fields, and the password the step-up asks for.
    expect(markup.match(/data-pin-pad="true"/g)).toHaveLength(2);
    expect(markup).toContain('autoComplete="current-password"');
    expect(markup.match(/type="password"/g)).toHaveLength(1);
    expect(markup).not.toContain(`${translate(locale, 'platform.offline.method.pin')}</button>`);
  });

  it('asks for the TOTP code only of an account that has TOTP', () => {
    const without = card(pinOffer({ open: true, totpEnabled: false }));
    expect(without).not.toContain('data-pin-totp');
    expect(without).not.toContain(translate('en', 'platform.auth.login.totpCode'));
    for (const locale of LOCALES) {
      const withCode = card(pinOffer({ open: true, totpEnabled: true }), locale);
      expect(withCode).toContain('data-pin-totp="true"');
      expect(withCode).toContain(translate(locale, 'platform.auth.login.totpCode'));
      expect(withCode).toContain('autoComplete="one-time-code"');
    }
  });

  it.each(LOCALES)(
    '%s: after a passkey that gave no PRF result, says so, offers the PIN instead, and shows the form',
    (locale) => {
      const markup = card(pinOffer({ fallback: true }), locale);
      expect(markup).toContain('data-pin-offer="fallback"');
      expect(markup).toContain(translate(locale, 'platform.offline.method.noPrf'));
      expect(markup).toContain(translate(locale, 'platform.offline.method.noPrfPin'));
      expect(markup).toContain('data-pin-setup="true"');
      // Shown at once: nothing to open (`method.noPrfPin` names the method, no button does), and
      // nothing to close back to.
      expect(markup).not.toContain(`${translate(locale, 'platform.offline.method.pin')}</button>`);
      expect(markup).not.toContain(translate(locale, 'common.cancel'));
    },
  );

  it('says why the last try did not turn it on above the form: a PIN easy to guess', () => {
    for (const locale of LOCALES) {
      const weak = enrolNotice(
        { kind: 'weakPin', weakness: 'run' },
        (key) => translate(locale, key),
        locale,
      );
      expect(weak).toBe(translate(locale, 'platform.offline.pin.weak'));
      const markup = card(pinOffer({ open: true }), locale, weak);
      expect(markup).toContain(translate(locale, 'platform.offline.pin.weak'));
      expect(markup).toContain('role="alert"');
    }
  });

  it('a fingerprint card offers no PIN', () => {
    const markup = render(
      <OfflineEnrolCardView
        step="offer"
        busy={false}
        notice={null}
        until={null}
        onEnable={() => undefined}
        onNotNow={() => undefined}
        pin={pinOffer({ open: true })}
      />,
    );
    expect(markup).not.toContain('data-pin-offer');
    expect(markup).not.toContain(translate('en', 'platform.offline.method.pin'));
  });
});

describe('the PIN’s form', () => {
  const form = (
    change: Partial<Parameters<typeof PinSetupFormView>[0]> = {},
    locale: Locale = 'en',
  ) =>
    render(
      <PinSetupFormView
        username="person@example.com"
        totpEnabled={false}
        pin=""
        again=""
        password=""
        code=""
        problem={null}
        busy={false}
        onPin={() => undefined}
        onAgain={() => undefined}
        onPassword={() => undefined}
        onCode={() => undefined}
        onSubmit={() => undefined}
        {...change}
      />,
      { locale },
    );
  /** The submit button's opening tag. */
  const submitOf = (html: string, locale: Locale = 'en'): string => {
    const at = html.indexOf(translate(locale, 'platform.offline.pin.submit'));
    return html.slice(html.lastIndexOf('<button', at), at);
  };

  it.each(LOCALES)('%s: two PINs that differ: `pin.mismatch`', (locale) => {
    const markup = form({ problem: 'mismatch' }, locale);
    expect(markup).toContain('data-pin-problem="mismatch"');
    expect(markup).toContain(translate(locale, 'platform.offline.pin.mismatch'));
    expect(form({}, locale)).not.toContain('data-pin-problem');
  });

  it.each(LOCALES)(
    '%s: while the copy is made, `pin.settingUp`, and nothing can be typed',
    (locale) => {
      const markup = form(
        {
          busy: true,
          pin: FORM_PIN,
          again: FORM_PIN,
          password: 'secret',
          totpEnabled: true,
          code: '1',
        },
        locale,
      );
      expect(markup).toContain('data-pin-setting-up="true"');
      expect(markup).toContain(translate(locale, 'platform.offline.pin.settingUp'));
      // The account's name for the password managers is never typed, and stays as it is.
      for (const tag of markup.match(/<input[^>]*>/g) ?? []) {
        if (tag.includes('data-pin-username')) expect(tag).toMatch(/readonly=""[\s\S]*hidden=""/);
        else expect(tag).toContain('disabled=""');
      }
      expect(form({}, locale)).not.toContain('data-pin-setting-up');
    },
  );

  it('is sent only with both PINs six digits, the password, and the code where asked', () => {
    const full = {
      pin: FORM_PIN,
      again: FORM_PIN,
      password: 'secret',
      code: '',
      totpEnabled: false,
    };
    expect(pinFormReady(full)).toBe(true);
    // Typed in Arabic digits: the same six.
    expect(pinFormReady({ ...full, pin: FORM_PIN_ARABIC, again: FORM_PIN_ARABIC })).toBe(true);
    // Two that differ are sent to the form's own check (`pin.mismatch`), not refused here.
    expect(pinFormReady({ ...full, again: '111111' })).toBe(true);
    expect(pinFormReady({ ...full, pin: SHORT_FORM_PIN })).toBe(false);
    expect(pinFormReady({ ...full, again: '' })).toBe(false);
    expect(pinFormReady({ ...full, password: '' })).toBe(false);
    expect(pinFormReady({ ...full, totpEnabled: true })).toBe(false);
    expect(pinFormReady({ ...full, totpEnabled: true, code: '123456' })).toBe(true);
    expect(submitOf(form())).toContain('disabled=""');
    expect(submitOf(form({ pin: FORM_PIN, again: FORM_PIN, password: 'secret' }))).not.toContain(
      'disabled=""',
    );
  });

  it('checks the PINs before anything is sent, and measures the phone’s cost as it is shown', () => {
    const source = sourceOf('./PinSetupForm.tsx');
    // Started on mount, once per page (`pin.ts` memoises it); the enrolment awaits it.
    expect(source).toMatch(/useEffect\(\(\) => \{[\s\S]*?void pinIterations\(\);/);
    // Two that differ are refused here, typed again, and nothing is sent.
    expect(source).toMatch(
      /if \(chosen !== normalizePin\(again\)\) \{\s*setProblem\('mismatch'\);\s*setPin\(''\);\s*setAgain\(''\);\s*return;\s*\}/,
    );
    // A PIN refused as easy to guess is typed again, twice.
    expect(source).toMatch(/outcome\?\.kind === 'weakPin'\) \{\s*setPin\(''\);\s*setAgain\(''\);/);
    // The weak-PIN check reads the person's own summary.
    expect(source).toContain('useMyEmployeeSummary()');
    expect(source).toContain('employeeCode: summary.data?.code ?? null');
    expect(source).toContain('birthDate: summary.data?.birthDate ?? null');
  });

  it('sends the PIN folded, the password as typed, the code only where TOTP is on, and the facts', () => {
    const facts = { employeeCode: '01-00001', birthDate: '1990-04-12' };
    const fields = {
      pin: FORM_PIN_ARABIC,
      password: ' secret ',
      code: '123456',
      totpEnabled: true,
    };
    expect(pinEnrolInput(fields, facts)).toEqual({
      pin: FORM_PIN,
      password: ' secret ',
      totpCode: '123456',
      facts,
    });
    const noTotp = pinEnrolInput({ ...fields, totpEnabled: false }, facts);
    expect(noTotp).toEqual({ pin: FORM_PIN, password: ' secret ', facts });
    expect('totpCode' in noTotp).toBe(false);
    // Nothing made ahead: no key is handed on.
    expect('prepared' in noTotp).toBe(false);
    // The form sends what the helper makes, from its own fields, the summary's facts and the key
    // it made ahead.
    expect(sourceOf('./PinSetupForm.tsx')).toMatch(
      /void onSubmit\(\s*pinEnrolInput\(\{ pin: chosen, password, code, totpEnabled \}, facts, madeAhead\.current\),\s*\)/,
    );
  });

  it('hands on the key made ahead only when it was made for the PIN sent', () => {
    const facts = { employeeCode: null, birthDate: null };
    const fields = { pin: FORM_PIN_ARABIC, password: 'secret', code: '', totpEnabled: false };
    const key = new Promise<never>(() => undefined);
    expect(pinEnrolInput(fields, facts, { pin: FORM_PIN, key }).prepared).toBe(key);
    // Made for a PIN since changed: not handed on, and the enrolment makes its own.
    const other = pinEnrolInput(fields, facts, { pin: OTHER_PIN, key });
    expect('prepared' in other).toBe(false);
    expect(pinEnrolInput(fields, facts, null)).toEqual({
      pin: FORM_PIN,
      password: 'secret',
      facts,
    });
  });

  it('makes the PIN’s key ahead once the two PINs agree and are not easy to guess (the code then goes out at once)', () => {
    const facts = { employeeCode: '9900024315', birthDate: '1990-07-25' };
    expect(pinToPrepare({ pin: FORM_PIN, again: FORM_PIN }, facts)).toBe(FORM_PIN);
    // Typed in Arabic digits: the six it opens with.
    expect(pinToPrepare({ pin: FORM_PIN_ARABIC, again: FORM_PIN }, facts)).toBe(FORM_PIN);
    // Not yet six, or not the same: nothing yet.
    expect(pinToPrepare({ pin: SHORT_FORM_PIN, again: SHORT_FORM_PIN }, facts)).toBeNull();
    expect(pinToPrepare({ pin: FORM_PIN, again: '' }, facts)).toBeNull();
    expect(pinToPrepare({ pin: FORM_PIN, again: NEAR_FORM_PIN }, facts)).toBeNull();
    // A PIN the enrolment refuses as easy to guess: nothing is made for it.
    for (const weak of ['111111', '890123', '024315', '250790']) {
      expect(pinToPrepare({ pin: weak, again: weak }, facts), weak).toBeNull();
    }
    const source = sourceOf('./PinSetupForm.tsx');
    // Once per PIN agreed on, kept in a ref the enrolment reads at submit.
    expect(source).toContain('const ahead = pinToPrepare({ pin, again }, facts);');
    expect(source).toMatch(
      /if \(ahead === null \|\| madeAhead\.current\?\.pin === ahead\) return;\s*const key = preparePinKey\(ahead\);/,
    );
    expect(source).toMatch(/madeAhead\.current = \{ pin: ahead, key \};\s*\}, \[ahead\]\);/);
    // Dropped with the form, and never used for a second copy.
    expect(source).toMatch(/mounted\.current = false;\s*madeAhead\.current = null;/);
    expect(source).toContain("if (outcome?.kind === 'enabled') madeAhead.current = null;");
  });

  it('names the account to the password managers before the password, so the PIN is never taken for a username', () => {
    const markup = form({ username: 'person@example.com' });
    const named = /<input[^>]*autoComplete="username"[^>]*>/.exec(markup)?.[0] ?? '';
    expect(named).toContain('value="person@example.com"');
    expect(named).toContain('type="text"');
    expect(named).toContain('readonly=""');
    expect(named).toContain('hidden=""');
    expect(named).toContain('tabindex="-1"');
    expect(named).not.toContain('disabled');
    // It is the one text field right before the password: no PIN field stands between them.
    const at = markup.indexOf(named);
    const password = markup.indexOf('autoComplete="current-password"');
    expect(at).toBeGreaterThan(markup.lastIndexOf('data-pin-pad="true"'));
    expect(at).toBeLessThan(password);
    // Between them, only the password field's own tag opens.
    expect(markup.slice(at + named.length, password).match(/<input/g)).toHaveLength(1);
    // Only that one field names the account.
    expect(markup.match(/autoComplete="username"/g)).toHaveLength(1);
  });

  it('the card and the section name the account by its email, else its username', () => {
    for (const file of ['./OfflineEnrolCard.tsx', './OfflineSecuritySection.tsx']) {
      expect(sourceOf(file), file).toContain("username: me.email ?? me.username ?? '',");
    }
  });

  it('draws with its own state, empty', () => {
    const markup = render(
      <PinSetupForm
        username="person@example.com"
        totpEnabled={false}
        busy={false}
        onSubmit={() => Promise.resolve(null)}
      />,
    );
    expect(markup).toContain('data-pin-setup="true"');
    expect(markup).not.toContain('data-pin-problem');
  });
});

describe('the section offers the PIN too', () => {
  const section = (phone: SectionPhone, pin: PinOffer, offer: EnrolOffer = 'offerPin'): string =>
    render(
      <OfflineSecuritySectionView
        phone={phone}
        offer={offer}
        persisted={null}
        enabledUntil={null}
        grants={GRANTS}
        busy={null}
        notice={null}
        locale="en"
        onEnable={() => undefined}
        onTurnOff={() => undefined}
        onRemove={() => undefined}
        pin={pin}
      />,
    );

  it('no copy here: the offer with [method.pin], then the form', () => {
    const offered = section('none', pinOffer());
    expect(offered).toContain(translate('en', 'platform.offline.offer.body'));
    expect(offered).toContain(translate('en', 'platform.offline.method.pin'));
    expect(offered).not.toContain(translate('en', 'platform.offline.method.passkey'));
    expect(section('none', pinOffer({ open: true }))).toContain('data-pin-setup="true"');
  });

  it('evicted: says so, and offers the PIN to turn it on again', () => {
    const markup = section('evicted', pinOffer());
    expect(markup).toContain(translate('en', 'platform.offline.evicted'));
    expect(markup).toContain(translate('en', 'platform.offline.method.pin'));
    expect(markup).not.toContain(translate('en', 'platform.offline.turnOff'));
  });

  it('after a passkey that gave no PRF result: the PIN instead, the form at once', () => {
    const markup = section('none', pinOffer({ fallback: true }));
    expect(markup).toContain(translate('en', 'platform.offline.method.noPrf'));
    expect(markup).toContain(translate('en', 'platform.offline.method.noPrfPin'));
    expect(markup).toContain('data-pin-setup="true"');
  });

  it('this phone holding the copy is offered neither', () => {
    const markup = section('here', pinOffer({ open: true }));
    expect(markup).not.toContain('data-pin-offer');
    expect(markup).toContain(translate('en', 'platform.offline.turnOff'));
  });

  it('turning it on again after an eviction revokes that grant first, by either method', () => {
    const source = sourceOf('./OfflineSecuritySection.tsx');
    expect(source).toMatch(
      /const revokeFirst = \(\): \{ revokeFirst\?: string \| undefined \} =>\s*phone === 'evicted' \? \{ revokeFirst: current\?\.id \} : \{\};/,
    );
    expect(source).toContain('phoneState.enable(revokeFirst());');
    expect(source).toContain('return phoneState.enablePin(input, revokeFirst());');
  });

  it('a PIN view standing alone offers its button', () => {
    const markup = render(<PinOfferView pin={pinOffer()} busy={false} size="sm" />);
    expect(markup).toContain(translate('en', 'platform.offline.method.pin'));
  });
});

describe('what is offered, as the screens show it', () => {
  it('the fingerprint path while its relying party answers on this page; the PIN where it is not this page’s address', () => {
    const here = { rpId: 'ecms.example', matches: true };
    expect(shownOffer('offer', here, false)).toBe('offer');
    // Still being read: nothing yet.
    expect(shownOffer('offer', null, false)).toBe('none');
    // Not this page's address: the PIN.
    expect(shownOffer('offer', { rpId: 'other.example', matches: false }, false)).toBe('offerPin');
    // Not to be had, even asked twice: nothing, as before S3b. A failed request says nothing of
    // the phone, so it never puts the PIN in the fingerprint's place for the copy's life.
    expect(shownOffer('offer', 'unknown', false)).toBe('none');
    // After a passkey that gave no PRF result.
    expect(shownOffer('offer', here, true)).toBe('offerPin');
    expect(shownOffer('offer', 'unknown', true)).toBe('offerPin');
    // Whatever enrolment offered otherwise is shown as it is.
    for (const offer of ['none', 'installFirst', 'addPasskeyFirst', 'offerPin'] as const) {
      expect(shownOffer(offer, here, true)).toBe(offer);
      expect(shownOffer(offer, null, false)).toBe(offer);
      expect(shownOffer(offer, 'unknown', false)).toBe(offer);
    }
  });

  describe('the relying party, read before any tap', () => {
    const OPTIONS = { rpId: 'ecms.example', origin: 'https://ecms.example' } as Awaited<
      ReturnType<RelyingPartyEnv['ask']>
    >;
    const world = (answers: ('ok' | 'fail')[], wanted: boolean[] = []) => {
      const asked: number[] = [];
      const waited: number[] = [];
      let wants = 0;
      const env: RelyingPartyEnv = {
        ask: () => {
          asked.push(asked.length + 1);
          return answers[asked.length - 1] === 'ok'
            ? Promise.resolve(OPTIONS)
            : Promise.reject(new TypeError('Failed to fetch'));
        },
        matches: (options) => options.origin === 'https://ecms.example',
        wait: (ms) => {
          waited.push(ms);
          return Promise.resolve();
        },
        wanted: () => wanted[wants++] ?? true,
      };
      return { env, asked, waited };
    };

    it('answers with its id, and whether it is this page’s address', async () => {
      const { env, asked, waited } = world(['ok']);
      expect(await readRelyingParty(env)).toEqual({ rpId: 'ecms.example', matches: true });
      expect(asked).toEqual([1]);
      expect(waited).toEqual([]);
      const elsewhere = world(['ok']);
      elsewhere.env.matches = () => false;
      expect(await readRelyingParty(elsewhere.env)).toEqual({
        rpId: 'ecms.example',
        matches: false,
      });
    });

    it('a failed request (a blip, a deploy’s 5xx, a 429) is asked once more after a short wait', async () => {
      const { env, asked, waited } = world(['fail', 'ok']);
      expect(await readRelyingParty(env)).toEqual({ rpId: 'ecms.example', matches: true });
      expect(asked).toEqual([1, 2]);
      expect(waited).toEqual([RELYING_PARTY_RETRY_MS]);
    });

    it('failed twice, it is `unknown`, and is asked no more on this page', async () => {
      const { env, asked, waited } = world(['fail', 'fail', 'ok']);
      expect(await readRelyingParty(env)).toBe('unknown');
      expect(asked).toEqual([1, 2]);
      expect(waited).toEqual([RELYING_PARTY_RETRY_MS]);
    });

    it('no longer wanted (the screen gone), it is not asked again', async () => {
      // Before the wait, and after it.
      for (const wanted of [[false], [true, false]]) {
        const { env, asked } = world(['fail', 'ok'], wanted);
        expect(await readRelyingParty(env)).toBe('unknown');
        expect(asked).toEqual([1]);
      }
    });
  });

  it('asks the passkeys nothing where only installing is offered', () => {
    const source = sourceOf('./use-offline-phone.ts');
    expect(source).toContain("const asks = eligibility === 'offer' && copy.state === 'none';");
    // The relying party is read through `readRelyingParty` (asked again once), its answer kept
    // while the screen is there.
    expect(source).toMatch(
      /void readRelyingParty\(\{\s*ask: passkeyAuthenticationOptionsRequest,\s*matches: pageMatchesRelyingParty,/,
    );
    expect(source).toMatch(
      /wanted: \(\) => live,\s*\}\)\.then\(\(read\) => \{\s*if \(live\) setRelyingParty\(read\);/,
    );
    expect(source).not.toContain("setRelyingParty('unavailable')");
  });
});

describe('why turning it on with a PIN did not, in the app’s words', () => {
  const failed = (error: unknown): EnrolOutcome => ({ kind: 'failed', error });
  const said = (outcome: EnrolOutcome, locale: Locale, method: 'passkey' | 'pin' = 'pin') =>
    enrolNotice(outcome, (key, params) => translate(locale, key, params), locale, method);

  it.each(LOCALES)('%s: the step-up’s refusals, as the sign-in words them', (locale) => {
    for (const [code, status, key] of [
      ['AUTH_INVALID_CREDENTIALS', 401, 'platform.auth.login.wrongPassword'],
      ['AUTH_TOTP_INVALID', 401, 'platform.auth.login.badCode'],
      ['AUTH_TOTP_REQUIRED', 401, 'platform.auth.login.badCode'],
      ['AUTH_ACCOUNT_LOCKED', 401, 'platform.auth.login.locked'],
      ['AUTH_ACCOUNT_NOT_ACTIVE', 401, 'platform.auth.login.notActive'],
      ['RATE_LIMITED', 429, 'platform.auth.login.tooMany'],
      ['INTERNAL', 500, 'platform.auth.login.serverError'],
    ] as const) {
      expect(said(failed(new ApiError(code, 'x', status)), locale), code).toBe(
        translate(locale, key),
      );
    }
  });

  it.each(LOCALES)('%s: anything else as before', (locale) => {
    const off = new ApiError('AUTH_OFFLINE_DISABLED', 'x', 403);
    expect(said(failed(off), locale)).toBe(errorMessage(off, locale));
    const network = new TypeError('Failed to fetch');
    expect(said(failed(network), locale)).toBe(errorMessage(network, locale));
    expect(said(failed(new Error('storage')), locale)).toBe(
      translate(locale, 'platform.auth.passkey.deviceFailed'),
    );
    // A PIN that is not six digits (the form never sends one): chosen again.
    expect(said(failed(new RangeError('A PIN is six digits')), locale)).toBe(
      translate(locale, 'platform.offline.pin.choose'),
    );
    expect(said({ kind: 'weakPin', weakness: 'birthDate' }, locale)).toBe(
      translate(locale, 'platform.offline.pin.weak'),
    );
  });

  it('the fingerprint path’s words are unchanged', () => {
    const limited = new ApiError('RATE_LIMITED', 'x', 429);
    expect(said(failed(limited), 'en', 'passkey')).toBe(errorMessage(limited, 'en'));
    const down = new ApiError('INTERNAL', 'x', 500);
    expect(said(failed(down), 'en', 'passkey')).toBe(errorMessage(down, 'en'));
    expect(said({ kind: 'noPrf' }, 'en', 'passkey')).toBe(
      translate('en', 'platform.offline.method.noPrf'),
    );
  });
});

describe('every S3b string, in both languages (§3.14 and the slice’s own)', () => {
  it.each([
    ['platform.offline.method.pin', 'رمز من 6 أرقام', 'A 6-digit code'],
    [
      'platform.offline.method.noPrfPin',
      'يمكنك استخدام رمز من 6 أرقام بدلًا من ذلك.',
      'You can use a 6-digit code instead.',
    ],
    [
      'platform.offline.pin.weak',
      'هذا الرمز سهل التخمين. اختر رمزًا آخر.',
      'This code is easy to guess. Choose another.',
    ],
    [
      'platform.offline.pin.wait',
      'محاولات كثيرة. انتظر 30 ثانية ثم حاول مرة أخرى.',
      'Too many tries. Wait 30 seconds and try again.',
    ],
    [
      'platform.offline.unlock.wrongPin',
      'الرمز غير صحيح. المحاولات المتبقية: {{left}}.',
      'Wrong code. Tries left: {{left}}.',
    ],
    [
      'platform.offline.unlock.lastTry',
      'محاولة أخيرة: الرمز الخاطئ الآن يحذف النسخة المحفوظة والطلبات غير المرسلة ({{count}}).',
      'Last try: a wrong code now deletes the saved copy and the unsent requests ({{count}}).',
    ],
    [
      'platform.offline.unlock.spent',
      'أُدخل الرمز خمس مرات دون فتح النسخة المحفوظة. المحاولة التالية تحذفها مع الطلبات غير المرسلة ({{count}})، حتى بالرمز الصحيح.',
      'The code was entered five times without opening the saved copy. The next try deletes it and the unsent requests ({{count}}), even with the right code.',
    ],
    ['platform.offline.unlock.pin', 'أدخل الرمز المكوّن من 6 أرقام', 'Enter your 6-digit code'],
    ['platform.offline.unlock.pinAction', 'افتح بالرمز', 'Unlock with the code'],
    ['platform.offline.pin.choose', 'اختر رمزًا من 6 أرقام', 'Choose a 6-digit code'],
    ['platform.offline.pin.confirm', 'أعد إدخال الرمز', 'Enter the code again'],
    [
      'platform.offline.pin.mismatch',
      'الرمزان غير متطابقين. أدخلهما مرة أخرى.',
      'The two codes do not match. Enter them again.',
    ],
    [
      'platform.offline.pin.stepUp',
      'أكّد هويتك أولًا بكلمة المرور الحالية.',
      'Confirm it is you first with your current password.',
    ],
    ['platform.offline.pin.submit', 'التفعيل بهذا الرمز', 'Turn on with this code'],
    [
      'platform.offline.pin.settingUp',
      'جارٍ إعداد النسخة المحفوظة، وقد يستغرق ذلك بضع ثوانٍ.',
      'Setting up the saved copy. This can take a few seconds.',
    ],
    [
      'platform.offline.pin.wiped',
      'أُدخل الرمز خمس مرات دون فتح النسخة المحفوظة، فحُذفت من هذا الهاتف.',
      'The code was entered five times without opening the saved copy, so it was deleted from this phone.',
    ],
    [
      'platform.offline.turnOffUnsent',
      'إيقاف الاستخدام دون اتصال يحذف النسخة المحفوظة على هذا الهاتف.',
      'Turning off offline use deletes the saved copy on this phone.',
    ],
  ])('%s', (key, ar, en) => {
    expect(translate('ar', key)).toBe(ar);
    expect(translate('en', key)).toBe(en);
    expect(inMarkup(ar)).not.toBe('');
  });
});
