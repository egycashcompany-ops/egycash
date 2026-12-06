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
//   · every S3a.4 string in both languages, the Arabic formal (checked by the repository's script).
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type Locale, type MeDto, type OfflineGrantDto } from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice, type AuthStatus } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { translate } from '../localization/i18n';
import SecurityPage from '../account/SecurityPage';
import { PASSKEYS_QUERY_KEY } from '../account/PasskeysCard';
import { OfflineEnrolCard, OfflineEnrolCardView, type EnrolCardStep } from './OfflineEnrolCard';
import { type CopyHeader } from './copy-store';
import { UNNAMED_DEVICE_LABEL } from './enrol';
import {
  OfflineSecuritySection,
  OfflineSecuritySectionView,
  sectionPhone,
  withoutThisPhone,
  type SectionPhone,
} from './OfflineSecuritySection';
import { OFFLINE_GRANTS_QUERY_KEY, shownEnabled } from './use-offline-phone';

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
