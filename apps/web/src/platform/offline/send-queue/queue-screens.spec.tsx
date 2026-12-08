// What the screens say of the send queue (offline-mode design §3.7, §3.8, §3.9, §3.14), as markup:
// every S4 string where it is drawn, in both languages.
//   · the banner: `queue.chip` on the open copy's strip, and with a session on a line of its own,
//     online too, or `queue.unlockToSend` when some forms need the unlock; `expiry.last` in the last
//     6 hours with forms waiting, `expiry.soon` otherwise;
//   · `PendingSendsSheet`: each item's state (`queue.waiting`, `queue.awaitingSignIn`,
//     `queue.refused` with the server's message, `queue.forbidden`), `queue.editResend` and
//     `queue.delete` on a refused one, and the unlock to send;
//   · the unlock screen: the count of queued forms, `expiry.endedQueue`, `expiry.last`;
//   · the sign-in-again sheet: `reconnect.queue`; and its switch, `wipe.unsentWarning`;
//   · a wipe: `wipe.discarded` after the server's, `wipe.unsentWarning` before a sign-out made
//     without the network and before the account switch, so the queue goes only after a warning;
//     and before a sign-out made online too (`signOutUnsent`, the owner's decision of 2026-12-06),
//     with the count the sign-out read, and never a word of a missing connection;
//   · My Attendance's table: the queued filings as rows of their own, with their state, never
//     «قُدّم»;
//   · the two toasts, where each is raised: `queue.saved` by the dialog once a filing is queued,
//     `queue.sent` by the app's runner once forms went;
//   · the PIN (S3b): a PIN copy's unlock to send in the sheet (its six digits in place of the
//     fingerprint, the wrong PIN, the wait, the last try with the forms it would delete), and the
//     5th wrong PIN keeping the session; and turning offline use off on the Security page, which
//     asks first while forms wait (`turnOffUnsent`, `wipe.unsentWarning`, the owner's decision of
//     2026-12-06), changes nothing on a cancel, and asks nothing when none wait.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Locale, type MeDto } from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { RegularizationsTable } from '../../../modules/hr/attendance/components/RegularizationsTable';
import { toast } from '../../../shared/ui/toast/toast-store';
import { store } from '../../../store';
import { authSlice, signedIn } from '../../../store/authSlice';
import { localeSlice, setLocale } from '../../../store/localeSlice';
import { SwitchAccountStep } from '../../auth/LoginPage';
import { translate } from '../../localization/i18n';
import { type CopyTiming } from '../clock';
import { type CopyHeader } from '../copy-store';
import { turnOffThisPhone, type TurnOffEnv } from '../enrol';
import { formatCopyTime } from '../LastUpdated';
import { OpenCopyBannerView, QueueStripView } from '../OfflineBanner';
import {
  TurnOffUnsentDialog,
  askToTurnOff,
  headerWithin,
  turnOffNotice,
  type TurnOffQuestion,
} from '../OfflineSecuritySection';
import { PIN_WAIT_MS, pinGate } from '../pin';
import { SignInAgainSheetView } from '../SignInAgainSheet';
import { SignOutOfflineDialog } from '../SignOutOfflineDialog';
import { UnlockScreenView, type UnlockFacts } from '../UnlockScreen';
import { WipeNoticeView } from '../WipeNotice';
import {
  PendingSendsSheetView,
  sheetUnlock,
  shownState,
  type PendingSendRow,
  type SheetPin,
} from './PendingSendsSheet';
import { announceQueueSent } from './runner';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const ZONE = 'Africa/Cairo';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = Date.parse('2026-12-15T08:00:00.000Z');
const LOCALES: Locale[] = ['ar', 'en'];

const ME: MeDto = {
  id: 'user-1',
  email: null,
  username: 'person',
  mustChangePassword: false,
  name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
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
};

const render = (node: JSX.Element, locale: Locale = 'en'): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
    },
  });
  store.dispatch(signedIn(ME));
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>{node}</MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

/** What a translated string becomes in markup. */
const inMarkup = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

const said = (locale: Locale, key: string, params?: Record<string, string | number>): string =>
  inMarkup(translate(locale, key, params));

const timing = (expiresIn: number): CopyTiming => ({
  lastContactServerAt: NOW - HOUR,
  lastContactDeviceAt: NOW - HOUR,
  expiresAt: NOW + expiresIn,
  highWaterDeviceAt: NOW - HOUR,
  expired: false,
});

describe('the open copy’s banner', () => {
  const banner = (expiresIn: number, queued: number, locale: Locale) =>
    render(
      <OpenCopyBannerView
        facts={{ timing: timing(expiresIn), lastUpdatedAt: NOW - HOUR }}
        now={NOW}
        onLockNow={() => undefined}
        queued={queued}
        onQueue={() => undefined}
        timeZone={ZONE}
      />,
      locale,
    );

  it('says how many forms wait (`queue.chip`), and nothing of a queue that is empty', () => {
    for (const locale of LOCALES) {
      const html = banner(60 * HOUR, 2, locale);
      expect(html).toContain('data-queue-chip="true"');
      expect(html).toContain(said(locale, 'platform.offline.queue.chip', { count: 2 }));
      expect(banner(60 * HOUR, 0, locale)).not.toContain('data-queue-chip');
    }
  });

  it('in the last 6 hours, with forms waiting, warns `expiry.last`, which counts them', () => {
    for (const locale of LOCALES) {
      const until = formatCopyTime(NOW + 5 * HOUR, NOW, locale, ZONE);
      const html = banner(5 * HOUR, 3, locale);
      expect(html).toContain('data-expiry="red"');
      expect(html).toContain(said(locale, 'platform.offline.expiry.last', { until, count: 3 }));
      expect(html).not.toContain(said(locale, 'platform.offline.expiry.soon', { until }));
      // None waiting, or only amber: `expiry.soon`.
      expect(banner(5 * HOUR, 0, locale)).toContain(
        said(locale, 'platform.offline.expiry.soon', { until }),
      );
      const amberUntil = formatCopyTime(NOW + 20 * HOUR, NOW, locale, ZONE);
      expect(banner(20 * HOUR, 3, locale)).toContain(
        said(locale, 'platform.offline.expiry.soon', { until: amberUntil }),
      );
    }
  });
});

describe('the queue’s own line, with a session', () => {
  it('counts the forms waiting, or asks for the unlock when some need it, online too', () => {
    for (const locale of LOCALES) {
      const chip = render(<QueueStripView count={2} sealed={0} onOpen={() => undefined} />, locale);
      expect(chip).toContain('data-queue-strip="chip"');
      expect(chip).toContain(said(locale, 'platform.offline.queue.chip', { count: 2 }));
      const unlock = render(
        <QueueStripView count={2} sealed={2} onOpen={() => undefined} />,
        locale,
      );
      expect(unlock).toContain('data-queue-strip="unlockToSend"');
      expect(unlock).toContain(said(locale, 'platform.offline.queue.unlockToSend', { count: 2 }));
    }
    expect(render(<QueueStripView count={0} sealed={0} onOpen={() => undefined} />)).toBe('');
  });
});

describe('the pending-sends sheet', () => {
  const row = (change: Partial<PendingSendRow>): PendingSendRow => ({
    id: '6f1c2a4e-8b3d-4c5e-9f60-718293a4b5c6',
    title: translate('en', 'attendance.reg.title'),
    createdAtDevice: NOW - HOUR,
    state: 'waiting',
    message: null,
    editPath: '/attendance/me?resend=6f1c2a4e-8b3d-4c5e-9f60-718293a4b5c6',
    ...change,
  });
  const sheet = (
    rows: PendingSendRow[],
    locale: Locale = 'en',
    { sealed = 0, canUnlock = false } = {},
  ) =>
    render(
      <PendingSendsSheetView
        rows={rows}
        count={rows.length + sealed}
        sealed={sealed}
        canUnlock={canUnlock}
        busy={false}
        failure={null}
        onUnlock={() => undefined}
        onEditResend={() => undefined}
        onDelete={() => undefined}
        onClose={() => undefined}
      />,
      locale,
    );

  it('says each item’s state, a refusal with the server’s own message', () => {
    for (const locale of LOCALES) {
      const html = sheet(
        [
          row({ state: 'waiting' }),
          row({ id: 'b', state: 'awaitingSignIn' }),
          row({
            id: 'c',
            state: 'refused',
            message: 'a regularization for this day is already pending',
          }),
          row({ id: 'd', state: 'forbidden' }),
        ],
        locale,
      );
      expect(html).toContain(said(locale, 'platform.offline.queue.chip', { count: 4 }));
      expect(html).toContain(said(locale, 'platform.offline.queue.waiting'));
      expect(html).toContain(said(locale, 'platform.offline.queue.awaitingSignIn'));
      expect(html).toContain(
        said(locale, 'platform.offline.queue.refused', {
          message: 'a regularization for this day is already pending',
        }),
      );
      expect(html).toContain(said(locale, 'platform.offline.queue.forbidden'));
    }
  });

  it('offers `queue.editResend` and `queue.delete` on a refused item, the delete on a forbidden one', () => {
    const refused = sheet([row({ state: 'refused', message: 'no' })]);
    expect(refused).toContain(said('en', 'platform.offline.queue.editResend'));
    expect(refused).toContain(said('en', 'platform.offline.queue.delete'));
    const forbidden = sheet([row({ state: 'forbidden' })]);
    expect(forbidden).not.toContain(said('en', 'platform.offline.queue.editResend'));
    expect(forbidden).toContain(said('en', 'platform.offline.queue.delete'));
    const waiting = sheet([row({ state: 'waiting' })]);
    expect(waiting).not.toContain(said('en', 'platform.offline.queue.editResend'));
    expect(waiting).not.toContain(said('en', 'platform.offline.queue.delete'));
  });

  it('offers the unlock to send for the forms it cannot read yet', () => {
    for (const locale of LOCALES) {
      const html = sheet([], locale, { sealed: 2, canUnlock: true });
      expect(html).toContain('data-unlock-to-send="true"');
      expect(html).toContain(said(locale, 'platform.offline.queue.unlockToSend', { count: 2 }));
      expect(html).toContain(said(locale, 'platform.offline.unlock.passkey'));
    }
    expect(sheet([], 'en', { sealed: 2, canUnlock: false })).not.toContain(
      said('en', 'platform.offline.unlock.passkey'),
    );
  });

  it('reads a form still to be sent as waiting for the sign-in on a page online with no session', () => {
    expect(shownState('waiting', { online: true, signedIn: false })).toBe('awaitingSignIn');
    expect(shownState('waiting', { online: false, signedIn: false })).toBe('waiting');
    expect(shownState('waiting', { online: true, signedIn: true })).toBe('waiting');
    expect(shownState('awaitingSignIn', { online: true, signedIn: true })).toBe('waiting');
    expect(shownState('refused', { online: true, signedIn: false })).toBe('refused');
  });
});

describe('the pending-sends sheet of a PIN copy (S3b)', () => {
  const pinOf = (failedPinAttempts: number, pinRetryNotBefore: number | null, wrong = false) =>
    ({
      value: '',
      gate: pinGate({ failedPinAttempts, pinRetryNotBefore }, NOW),
      wrong,
      onChange: () => undefined,
      onSubmit: () => undefined,
    }) satisfies SheetPin;
  const sheet = (
    pin: SheetPin | null,
    locale: Locale = 'en',
    { sealed = 2, canUnlock = true } = {},
  ) =>
    render(
      <PendingSendsSheetView
        rows={[]}
        count={sealed + 1}
        sealed={sealed}
        canUnlock={canUnlock}
        busy={false}
        failure={null}
        onUnlock={() => undefined}
        onEditResend={() => undefined}
        onDelete={() => undefined}
        onClose={() => undefined}
        pin={pin}
      />,
      locale,
    );
  const padOf = (html: string): string =>
    /<input[^>]*data-pin-pad="true"[^>]*>/.exec(html)?.[0] ?? '';

  it('unlocks to send with the six digits, in place of the fingerprint, in either language', () => {
    for (const locale of LOCALES) {
      const html = sheet(pinOf(0, null), locale);
      expect(html).toContain(said(locale, 'platform.offline.queue.unlockToSend', { count: 2 }));
      expect(html).toContain('data-pin-pad="true"');
      expect(html).toContain(said(locale, 'platform.offline.unlock.pin'));
      expect(html).toContain(said(locale, 'platform.offline.unlock.pinAction'));
      expect(html).not.toContain(said(locale, 'platform.offline.unlock.passkey'));
    }
    // Not offered without a session or another account's copy, as the fingerprint is not.
    expect(sheet(pinOf(0, null), 'en', { canUnlock: false })).not.toContain('data-pin-pad');
    // A fingerprint copy's sheet is as it was.
    const passkey = sheet(null);
    expect(passkey).toContain(said('en', 'platform.offline.unlock.passkey'));
    expect(passkey).not.toContain('data-pin-pad');
  });

  it('says a wrong PIN, the wait (the field disabled), and the last try with the forms it would delete', () => {
    for (const locale of LOCALES) {
      const wrong = sheet(pinOf(1, null, true), locale);
      expect(wrong).toContain(said(locale, 'platform.offline.unlock.wrongPin', { left: 4 }));
      expect(padOf(wrong)).not.toContain('disabled=""');
      const waiting = sheet(pinOf(3, NOW + PIN_WAIT_MS, true), locale);
      expect(waiting).toContain(said(locale, 'platform.offline.unlock.wrongPin', { left: 2 }));
      expect(waiting).toContain(said(locale, 'platform.offline.pin.wait'));
      expect(padOf(waiting)).toContain('disabled=""');
      // The count is every form the copy holds: the sheet's own.
      const last = sheet(pinOf(4, null), locale);
      expect(last).toContain('data-pin-notice="lastTry"');
      expect(last).toContain(said(locale, 'platform.offline.unlock.lastTry', { count: 3 }));
      // Five already counted (a 5th cut short): the next try deletes them whatever the code.
      const spent = sheet(pinOf(5, null), locale);
      expect(spent).toContain('data-pin-notice="spent"');
      expect(spent).toContain(said(locale, 'platform.offline.unlock.spent', { count: 3 }));
      expect(spent).not.toContain('data-pin-notice="lastTry"');
    }
  });

  it('offers the copy’s own unlock: this account’s, by its method', () => {
    const passkey = {
      userId: 'user-1',
      unlockMethod: 'passkey',
      boundCredentialId: 'c',
    } as CopyHeader;
    const pin = {
      userId: 'user-1',
      unlockMethod: 'pin',
      pinSalt: new Uint8Array(32),
      pbkdf2Iterations: 600_000,
    } as CopyHeader;
    expect(sheetUnlock(passkey, 'user-1')).toBe('passkey');
    expect(sheetUnlock(pin, 'user-1')).toBe('pin');
    expect(sheetUnlock(pin, 'user-2')).toBeNull();
    expect(sheetUnlock(pin, null)).toBeNull();
    expect(sheetUnlock(null, 'user-1')).toBeNull();
    // A header missing what its method needs offers nothing.
    const noSalt = { userId: 'user-1', unlockMethod: 'pin', pbkdf2Iterations: 600_000 };
    expect(sheetUnlock(noSalt as CopyHeader, 'user-1')).toBeNull();
    const noCredential = { userId: 'user-1', unlockMethod: 'passkey' };
    expect(sheetUnlock(noCredential as CopyHeader, 'user-1')).toBeNull();
  });

  it('a right PIN holds the key and sends; the 5th wrong one keeps the session and closes the sheet', () => {
    const source = readFileSync(
      fileURLToPath(new URL('./PendingSendsSheet.tsx', import.meta.url)),
      'utf8',
    ).replace(/^\s*\/\/.*$/gm, '');
    expect(source).toContain('void unlockKeyWithPin(typed)');
    expect(source).toContain("if (answer.kind === 'held') await runSendQueue();");
    expect(source).toMatch(/if \(answer\.kind === 'wiped'\) \{\s*onClose\(\);\s*return;\s*\}/);
    // Nothing here signs out or changes the status: the session stays.
    expect(source).not.toContain('signedOut(');
    expect(source).not.toContain('dispatch(');
  });

  it('after a PIN try that failed (a device failure, or a send after the right PIN), the tries are read again', () => {
    const source = readFileSync(
      fileURLToPath(new URL('./PendingSendsSheet.tsx', import.meta.url)),
      'utf8',
    ).replace(/^\s*\/\/.*$/gm, '');
    const onPinUnlock = /const onPinUnlock = [\s\S]*?\n {2}\};/.exec(source)?.[0] ?? '';
    expect(onPinUnlock).toMatch(
      /setFailure\(t\('platform\.auth\.passkey\.deviceFailed'\)\);\s*void readHeader\(\)\.then\(\s*\(found\) => \{\s*if \(mounted\.current\) setHeader\(found\);/,
    );
  });
});

describe('the unlock screen', () => {
  const facts = (expiresIn: number, queueCount: number, expired = false): UnlockFacts => ({
    unlockMethod: 'passkey',
    timing: { ...timing(expiresIn), expired },
    queueCount,
  });
  const screen = (given: UnlockFacts, locale: Locale = 'en') =>
    render(
      <UnlockScreenView
        facts={given}
        now={NOW}
        notice={null}
        busy={false}
        iosHint={false}
        onUnlock={() => undefined}
        timeZone={ZONE}
      />,
      locale,
    );

  it('counts the queued forms from the plain header', () => {
    for (const locale of LOCALES) {
      expect(screen(facts(60 * HOUR, 2), locale)).toContain(
        said(locale, 'platform.offline.queue.chip', { count: 2 }),
      );
    }
    expect(screen(facts(60 * HOUR, 0))).not.toContain('data-unlock-queued');
  });

  it('after the 72 hours, says the forms are kept and go after the sign-in (`expiry.endedQueue`)', () => {
    for (const locale of LOCALES) {
      const html = screen(facts(-MINUTE, 1), locale);
      expect(html).toContain(said(locale, 'platform.offline.expiry.ended'));
      expect(html).toContain(said(locale, 'platform.offline.expiry.endedQueue'));
    }
    expect(screen(facts(-MINUTE, 0))).not.toContain('data-ended-queue');
  });

  it('in the last 6 hours, with forms waiting, warns `expiry.last`', () => {
    const until = formatCopyTime(NOW + 5 * HOUR, NOW, 'en', ZONE);
    expect(screen(facts(5 * HOUR, 2))).toContain(
      said('en', 'platform.offline.expiry.last', { until, count: 2 }),
    );
  });
});

describe('the sign-in-again sheet', () => {
  const view = (step: 'signIn' | 'switch', queued: number, locale: Locale = 'en') =>
    render(
      <SignInAgainSheetView
        step={step}
        passkey
        busy={false}
        failure={null}
        onPasskey={() => undefined}
        onPassword={() => undefined}
        onLater={() => undefined}
        onSwitch={() => undefined}
        onKeep={() => undefined}
        queued={queued}
      />,
      locale,
    );

  it('says the forms waiting go once the person confirms it is them (`reconnect.queue`)', () => {
    for (const locale of LOCALES) {
      const html = view('signIn', 2, locale);
      expect(html).toContain(said(locale, 'platform.offline.reconnect.signIn'));
      expect(html).toContain(said(locale, 'platform.offline.reconnect.queue', { count: 2 }));
    }
    expect(view('signIn', 0)).not.toContain('data-sign-in-queued');
  });

  it('warns, at the switch, that they go with the copy', () => {
    expect(view('switch', 1)).toContain(
      said('en', 'platform.offline.wipe.unsentWarning', { count: 1 }),
    );
  });
});

describe('a wipe discards the queue only after warning', () => {
  it('a sign-out made without the network says it first (`wipe.unsentWarning`)', () => {
    for (const locale of LOCALES) {
      const html = render(
        <SignOutOfflineDialog onConfirm={() => undefined} onCancel={() => undefined} unsent={2} />,
        locale,
      );
      expect(html).toContain(said(locale, 'platform.offline.signOutOffline'));
      expect(html).toContain(said(locale, 'platform.offline.wipe.unsentWarning', { count: 2 }));
    }
    expect(
      render(
        <SignOutOfflineDialog onConfirm={() => undefined} onCancel={() => undefined} unsent={0} />,
      ),
    ).not.toContain('data-unsent-warning');
  });

  it('a sign-out made online says it first too, with the count it read (`signOutUnsent`)', () => {
    for (const locale of LOCALES) {
      const html = render(
        <SignOutOfflineDialog
          variant="unsent"
          unsent={4}
          onConfirm={() => undefined}
          onCancel={() => undefined}
        />,
        locale,
      );
      expect(html).toContain('data-sign-out-question="unsent"');
      expect(html).toContain(said(locale, 'platform.offline.signOutUnsent'));
      expect(html).toContain('data-unsent-warning="4"');
      expect(html).toContain(said(locale, 'platform.offline.wipe.unsentWarning', { count: 4 }));
      // Its title and buttons are the sign-out's, and the cancel.
      expect(html).toContain(said(locale, 'platform.shell.signOut'));
      expect(html).toContain(said(locale, 'common.cancel'));
      // Never the question of a sign-out without the network: the page is online.
      expect(html).not.toContain(said(locale, 'platform.offline.signOutOffline'));
    }
  });

  it('the question made without the network stays its own', () => {
    for (const locale of LOCALES) {
      const html = render(
        <SignOutOfflineDialog onConfirm={() => undefined} onCancel={() => undefined} unsent={1} />,
        locale,
      );
      expect(html).toContain('data-sign-out-question="offline"');
      expect(html).not.toContain(said(locale, 'platform.offline.signOutUnsent'));
    }
  });

  it('so does the account switch at the sign-in page', () => {
    for (const locale of LOCALES) {
      const html = render(
        <SwitchAccountStep
          busy={false}
          onConfirm={() => undefined}
          onCancel={() => undefined}
          unsent={3}
        />,
        locale,
      );
      expect(html).toContain(said(locale, 'platform.offline.switchAccount'));
      expect(html).toContain(said(locale, 'platform.offline.wipe.unsentWarning', { count: 3 }));
    }
  });

  it('a wipe the server answered says, after, how many went (`wipe.discarded`), never what', () => {
    for (const locale of LOCALES) {
      const html = render(
        <WipeNoticeView reason="closed" discarded={2} onDone={() => undefined} />,
        locale,
      );
      expect(html).toContain(said(locale, 'platform.offline.wipe.closed'));
      expect(html).toContain(said(locale, 'platform.offline.wipe.discarded', { count: 2 }));
    }
    expect(
      render(<WipeNoticeView reason="accountStopped" onDone={() => undefined} />),
    ).not.toContain('data-wipe-discarded');
  });
});

describe('turning offline use off on the Security page warns first while forms wait (2026-12-06)', () => {
  const header = (queueCount: number): CopyHeader =>
    ({ grantId: 'g-1', userId: 'user-1', queueCount }) as CopyHeader;
  /** The turn-off, on fakes, with the section's own question; what it asked and did. */
  const turnOff = (headers: (CopyHeader | null)[], answers: boolean[] = []) => {
    const asked: TurnOffQuestion[] = [];
    const did: string[] = [];
    const reads = [...headers];
    const env: Partial<TurnOffEnv> = {
      readHeader: () =>
        Promise.resolve(reads.length > 1 ? (reads.shift() ?? null) : (reads[0] ?? null)),
      confirmUnsent: askToTurnOff((question) => {
        if (question === null) return;
        asked.push(question);
        const answer = answers.shift() ?? false;
        queueMicrotask(() => question.answer(answer));
      }),
      sendQueue: () => {
        did.push('send');
        return Promise.resolve();
      },
      revoke: (grantId) => {
        did.push(`revoke ${grantId}`);
        return Promise.resolve();
      },
      wipe: () => {
        did.push('wipe');
        return Promise.resolve({ wiped: true } as never);
      },
    };
    return { outcome: turnOffThisPhone(env), asked, did };
  };

  it('asks, in either language, with the forms’ count: the copy goes, and they with it', () => {
    for (const locale of LOCALES) {
      const html = render(
        <TurnOffUnsentDialog unsent={2} onConfirm={() => undefined} onCancel={() => undefined} />,
        locale,
      );
      expect(html).toContain('data-turn-off-question="unsent"');
      expect(html).toContain(said(locale, 'platform.offline.turnOffUnsent'));
      expect(html).toContain('data-unsent-warning="2"');
      expect(html).toContain(said(locale, 'platform.offline.wipe.unsentWarning', { count: 2 }));
      // Its title and its button are the turn-off's, beside the cancel.
      expect(html).toContain(said(locale, 'platform.offline.turnOff'));
      expect(html).toContain(said(locale, 'common.cancel'));
      expect(html).toContain('data-turn-off-unsent="confirm"');
      // Never the sign-out's words.
      expect(html).not.toContain(said(locale, 'platform.offline.signOutUnsent'));
    }
  });

  it('a cancel changes nothing: nothing sent, revoked or wiped', async () => {
    const run = turnOff([header(2)], [false]);
    expect(await run.outcome).toEqual({ kind: 'cancelled' });
    expect(run.asked.map((question) => question.unsent)).toEqual([2]);
    expect(run.did).toEqual([]);
  });

  it('confirmed, it goes on as before: the queue sent, the grant revoked, the copy wiped', async () => {
    const run = turnOff([header(3), header(3)], [true]);
    expect(await run.outcome).toEqual({ kind: 'off' });
    expect(run.asked.map((question) => question.unsent)).toEqual([3]);
    expect(run.did).toEqual(['send', 'revoke g-1', 'wipe']);
  });

  it('with none waiting it asks nothing, as today', async () => {
    const run = turnOff([header(0)]);
    expect(await run.outcome).toEqual({ kind: 'off' });
    expect(run.asked).toEqual([]);
    expect(run.did).toEqual(['send', 'revoke g-1', 'wipe']);
  });

  it('is answered once: a second answer changes nothing', async () => {
    let open: TurnOffQuestion | null = null;
    const ask = askToTurnOff((question) => {
      if (question !== null) open = question;
    });
    const answered = ask(1);
    const question = open as TurnOffQuestion | null;
    question?.answer(false);
    question?.answer(true);
    expect(await answered).toBe(false);
  });

  it('a header not read in time turns nothing off, and says the device could not', async () => {
    const never = (): Promise<CopyHeader | null> => new Promise(() => undefined);
    await expect(headerWithin(never, 5)).rejects.toThrow();
    const asked: TurnOffQuestion[] = [];
    const did: string[] = [];
    const outcome = await turnOffThisPhone({
      readHeader: () => headerWithin(never, 5),
      confirmUnsent: askToTurnOff((question) => {
        if (question !== null) asked.push(question);
      }),
      sendQueue: () => {
        did.push('send');
        return Promise.resolve();
      },
      revoke: () => {
        did.push('revoke');
        return Promise.resolve();
      },
      wipe: () => {
        did.push('wipe');
        return Promise.resolve({ wiped: true } as never);
      },
    });
    expect(outcome.kind).toBe('failed');
    expect(asked).toEqual([]);
    expect(did).toEqual([]);
    for (const locale of LOCALES) {
      expect(turnOffNotice(outcome, (key) => translate(locale, key), locale)).toBe(
        translate(locale, 'platform.auth.passkey.deviceFailed'),
      );
    }
    // A header read in time is the header.
    await expect(headerWithin(() => Promise.resolve(header(1)), 50)).resolves.toEqual(header(1));
  });

  it('a refused revoke is said in the app’s own words; a turn-off that went or was kept says nothing', () => {
    const refused = new ApiError('FORBIDDEN', 'x', 403);
    expect(turnOffNotice({ kind: 'failed', error: refused }, (key) => key, 'en')).toBe(
      errorMessage(refused, 'en'),
    );
    expect(turnOffNotice({ kind: 'off' }, (key) => key, 'en')).toBeNull();
    expect(turnOffNotice({ kind: 'cancelled' }, (key) => key, 'en')).toBeNull();
  });

  it('the section asks through its dialog, reads the header in time, and leaves everything on a cancel', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../OfflineSecuritySection.tsx', import.meta.url)),
      'utf8',
    ).replace(/^\s*\/\/.*$/gm, '');
    expect(source).toContain(
      'void turnOffThisPhone({ readHeader: () => headerWithin(), confirmUnsent }).then((outcome) => {',
    );
    expect(source).toMatch(
      /\.then\(\(outcome\) => \{\s*setBusy\(null\);\s*if \(outcome\.kind === 'cancelled'\) return;/,
    );
    expect(source).toMatch(/<TurnOffUnsentDialog\s+unsent=\{question\.unsent\}/);
    // Answered by a button, never by a stray click.
    expect(source).toMatch(/<Dialog\s+open\s+dismissOnOutsideClick=\{false\}/);
  });
});

describe('My Attendance’s table', () => {
  const queued = {
    id: '6f1c2a4e-8b3d-4c5e-9f60-718293a4b5c6',
    workDate: '2026-12-14',
    state: 'waiting' as const,
    createdAtDevice: NOW - HOUR,
    proposedInAt: '2026-12-14T07:00:00.000Z',
    proposedOutAt: '2026-12-14T15:00:00.000Z',
    reason: 'MARKER forgot the reader',
    message: null,
  };

  it('draws the queued filings after the rows, with their queue state, never «submitted»', () => {
    for (const locale of LOCALES) {
      const html = render(<RegularizationsTable rows={[]} queued={[queued]} />, locale);
      expect(html).toContain('data-queued-regularizations="true"');
      expect(html).toContain('data-queued-state="waiting"');
      expect(html).toContain(said(locale, 'platform.offline.queue.waiting'));
      expect(html).toContain('MARKER forgot the reader');
    }
    const refused = render(
      <RegularizationsTable
        rows={[]}
        queued={[{ ...queued, state: 'refused', message: 'already pending' }]}
      />,
    );
    expect(refused).toContain(
      said('en', 'platform.offline.queue.refused', { message: 'already pending' }),
    );
  });

  it('draws none where no queue is passed: HR’s queue and the employee tab', () => {
    expect(render(<RegularizationsTable rows={[]} />)).not.toContain('data-queued');
  });
});

describe('the words are the reviewed ones (§3.14)', () => {
  it.each([
    ['platform.offline.queue.waiting', 'بانتظار الإرسال', 'Waiting to send'],
    ['platform.offline.queue.chip', 'بانتظار الإرسال ({{count}})', 'Waiting to send ({{count}})'],
    [
      'platform.offline.queue.awaitingSignIn',
      'بانتظار تأكيد الدخول',
      'Waiting for you to confirm it is you',
    ],
    ['platform.offline.queue.refused', 'لم يقبله النظام: {{message}}', 'Not accepted: {{message}}'],
    ['platform.offline.queue.editResend', 'تعديل وإعادة الإرسال', 'Edit and send again'],
    ['platform.offline.queue.delete', 'حذف', 'Delete'],
    [
      'platform.offline.wipe.discarded',
      'حُذفت معها طلبات لم تُرسل ({{count}}).',
      'Unsent requests were deleted with it ({{count}}).',
    ],
    [
      'platform.offline.wipe.unsentWarning',
      'ستُحذف معها طلبات لم تُرسل ({{count}}).',
      'Unsent requests will be deleted with it ({{count}}).',
    ],
    [
      'platform.offline.signOutUnsent',
      'تسجيل الخروج يحذف النسخة المحفوظة على هذا الهاتف.',
      'Signing out deletes the saved copy on this phone.',
    ],
    [
      'platform.offline.expiry.endedQueue',
      'ما ملأته محفوظ وسيُرسل بعد الدخول.',
      'What you filled in is kept and will be sent after you sign in.',
    ],
  ])('%s', (key, ar, en) => {
    expect(translate('ar', key)).toBe(ar);
    expect(translate('en', key)).toBe(en);
  });
});

// The two toasts are drawn by the toast region, not by a screen of their own: each is pinned where
// it is raised, in both languages.
describe('the toasts of a filing that waits, and of the forms sent', () => {
  it('`queue.saved`: the dialog says it, and only, when the filing was queued', () => {
    const dialog = readFileSync(
      fileURLToPath(
        new URL(
          '../../../modules/hr/attendance/components/RegularizationDialog.tsx',
          import.meta.url,
        ),
      ),
      'utf8',
    );
    expect(dialog).toMatch(
      /if \(outcome === 'queued'\) toast\.info\(t\('platform\.offline\.queue\.saved'\)\);/,
    );
    expect(translate('ar', 'platform.offline.queue.saved')).toBe(
      'حُفظ الطلب على هذا الهاتف، وسيُرسل عند عودة الاتصال، وقد يُطلب منك تأكيد دخولك أولًا. لم يصل إلى مديرك بعد.',
    );
    expect(translate('en', 'platform.offline.queue.saved')).toBe(
      'Saved on this phone. It will be sent when the connection returns; you may be asked to confirm it is you first. Your manager has not received it yet.',
    );
  });

  it('`queue.sent`: the app’s runner says how many went, in the page’s language', () => {
    const success = vi.spyOn(toast, 'success').mockReturnValue('toast-1');
    const before = store.getState().locale.locale;
    try {
      for (const locale of LOCALES) {
        store.dispatch(setLocale(locale));
        announceQueueSent(2);
        expect(success).toHaveBeenLastCalledWith(
          translate(locale, 'platform.offline.queue.sent', { count: 2 }),
        );
      }
    } finally {
      success.mockRestore();
      store.dispatch(setLocale(before));
    }
    expect(translate('ar', 'platform.offline.queue.sent', { count: 2 })).toBe(
      'تم إرسال الطلبات المنتظرة (2).',
    );
    expect(translate('en', 'platform.offline.queue.sent', { count: 2 })).toBe(
      'The waiting requests were sent (2).',
    );
  });
});
