// Fingerprint / face sign-in on the web side (ADR-035).
//
// No DOM in this suite. The prompts themselves are proven against the real library on the server
// (`passkey.service.spec`, and end to end in `tests/integration/auth-passkeys.spec`); in a browser
// they were checked once by hand with a virtual authenticator, which is not a committed test.
// What is asserted here is what does not need a device: which message each failure gets — and that
// a withdrawn prompt gets none — the «not now» memory, every new string in both languages, and the
// markup the screens render before the browser has answered (no button yet, the autofill hint on the
// identifier field, no extra password field on the Security page until «add» is pressed).
//
// The one touch (offline-mode design §3.4, slice S3a.4): `passkeyAssertion`'s answer, the one that
// is posted, carries no `prf`, and the body the server's verify receives holds no PRF result; with
// no salt (the gold portal) no extension is asked for; the callback is given the result only for
// the copy's bound credential; and the hook reads `prf` through a ref and re-arms the autofill when
// it arrives, unless its field is in use. The prompt runs through the real browser library, on
// Node's own globals with `navigator.credentials.get` replaced by the fake of `test-fakes.ts`.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  SESSION_METHODS,
  type Locale,
  type MeDto,
  type PasskeyAuthenticationOptionsDto,
  type PasskeyDto,
  type SessionDto,
} from '@ecms/contracts';
import { bufferToBase64URLString } from '@simplewebauthn/browser';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { digitsSlice } from '../../store/digitsSlice';
import { translate } from '../localization/i18n';
import { ApiError } from '../../shared/lib/api-client';
import { LOGIN_FAILURE_KEYS } from './login-failure';
import { PASSKEY_FAILURE_KEYS, passkeyFailure } from './passkey-failure';
import {
  passkeyAssertion,
  passkeyOfferSuppressed,
  rememberPasskeyOffer,
  verifyPasskeyAssertion,
  type PasskeyAssertion,
} from './passkeys';
import { boundPrfFirst, rearmsForPrf, refusesPasskeys, type PasskeyPrf } from './PasskeySignIn';
import { SlowSignInNotice } from './SlowSignInNotice';
import { passkeyUserHandle } from '../offline/prf';
import { fakeCredentialsGet, fakePasskeyCredential } from '../offline/test-fakes';
import { LoginPage } from './LoginPage';
import { PortalLoginPage } from '../../modules/gold/portal/PortalLoginPage';
import SecurityPage from '../account/SecurityPage';
import { PASSKEYS_QUERY_KEY } from '../account/PasskeysCard';

const LOCALES: Locale[] = ['en', 'ar'];

/** A DOM error as the browser library re-throws it: a name, and sometimes its own code. */
const deviceError = (name: string, code?: string): Error =>
  Object.assign(new Error(name), { name, ...(code === undefined ? {} : { code }) });

describe('what each failure says', () => {
  it('says nothing when the page itself withdrew the prompt', () => {
    expect(passkeyFailure(deviceError('AbortError'), true)).toBeNull();
    expect(passkeyFailure(deviceError('Error', 'ERROR_CEREMONY_ABORTED'), true)).toBeNull();
  });

  it('names each server refusal', () => {
    const server = (code: string) => new ApiError(code, 'refused', 401);
    expect(passkeyFailure(server('AUTH_PASSKEY_INVALID'), true)?.key).toBe(
      'platform.auth.passkey.invalid',
    );
    expect(passkeyFailure(server('AUTH_PASSKEYS_DISABLED'), true)?.key).toBe(
      'platform.auth.passkey.disabled',
    );
    expect(passkeyFailure(server('AUTH_PASSKEY_NOT_ALLOWED'), true)?.key).toBe(
      'platform.auth.passkey.notAllowed',
    );
    expect(passkeyFailure(server('AUTH_PASSKEY_LIMIT'), true)?.key).toBe(
      'platform.auth.passkey.limit',
    );
  });

  it('keeps naming the account states the password sign-in already names', () => {
    const locked = new ApiError('AUTH_ACCOUNT_LOCKED', 'locked', 401);
    expect(passkeyFailure(locked, true)?.key).toBe('platform.auth.login.locked');
  });

  it('tells a closed or empty prompt apart from a device that failed', () => {
    expect(passkeyFailure(deviceError('NotAllowedError'), true)?.key).toBe(
      'platform.auth.passkey.cancelled',
    );
    expect(passkeyFailure(deviceError('SecurityError'), true)?.key).toBe(
      'platform.auth.passkey.deviceFailed',
    );
    expect(
      passkeyFailure(
        deviceError('InvalidStateError', 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED'),
        true,
      )?.key,
    ).toBe('platform.auth.passkey.alreadyAdded');
  });

  it('speaks of adding the device, not of signing in, when that is what was cancelled', () => {
    expect(passkeyFailure(deviceError('NotAllowedError'), true, 'add')?.key).toBe(
      'platform.auth.passkey.addCancelled',
    );
    expect(passkeyFailure(deviceError('SecurityError'), true, 'add')?.key).toBe(
      'platform.auth.passkey.deviceFailed',
    );
  });

  it('says the challenge expired rather than that the passkey was refused', () => {
    expect(passkeyFailure(new ApiError('AUTH_PASSKEY_EXPIRED', 'x', 401), true)?.key).toBe(
      'platform.auth.passkey.expired',
    );
  });

  it('names a server refusal after a passkey was picked — locked, rate-limited, offline', () => {
    expect(passkeyFailure(new ApiError('RATE_LIMITED', 'x', 429), true)?.key).toBe(
      'platform.auth.login.tooMany',
    );
    expect(passkeyFailure(new TypeError('Failed to fetch'), false)?.key).toBe(
      'platform.auth.login.offline',
    );
  });
});

describe('«not now» is remembered on this browser', () => {
  const store = new Map<string, string>();
  const withStorage = (): void => {
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
      },
    };
  };
  afterEach(() => {
    store.clear();
    delete (globalThis as { window?: unknown }).window;
  });

  it('asks until answered, then holds «not now» for thirty days', () => {
    withStorage();
    expect(passkeyOfferSuppressed('u-1')).toBe(false);
    rememberPasskeyOffer('u-1', 'declined');
    expect(passkeyOfferSuppressed('u-1')).toBe(true);
    expect(passkeyOfferSuppressed('u-2'), 'per account').toBe(false);
    expect(passkeyOfferSuppressed('u-1', Date.now() + 31 * 86_400_000)).toBe(false);
  });

  it('never asks again once a passkey was added', () => {
    withStorage();
    rememberPasskeyOffer('u-1', 'added');
    expect(passkeyOfferSuppressed('u-1', Date.now() + 365 * 86_400_000)).toBe(true);
  });

  it('asks again rather than failing when storage is unavailable', () => {
    expect(passkeyOfferSuppressed('u-1')).toBe(false);
    expect(() => rememberPasskeyOffer('u-1', 'declined')).not.toThrow();
  });
});

describe('every new string exists in both languages', () => {
  const keys = [
    ...PASSKEY_FAILURE_KEYS,
    ...LOGIN_FAILURE_KEYS,
    'platform.auth.passkey.signIn',
    'platform.auth.passkey.or',
    'platform.auth.passkey.offer.title',
    'platform.auth.passkey.offer.body',
    'platform.auth.passkey.offer.enable',
    'platform.auth.passkey.offer.later',
    'platform.auth.passkey.offer.totpHint',
    'platform.auth.passkey.offer.done',
    'account.security.passkeysOff',
    'account.security.passkeysOffRemove',
    'account.security.passkeyRemoveBodyOff',
    // Built by interpolation on the session list.
    ...SESSION_METHODS.map((method) => `account.security.signedInWith.${method}`),
  ];
  it.each(LOCALES)('%s', (locale) => {
    const missing = keys.filter((key) => translate(locale, key) === key);
    expect(missing).toEqual([]);
  });
});

// ── Markup ───────────────────────────────────────────────────────────────

const me = (): MeDto => ({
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
  employeeId: null,
  permissions: {},
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
  external: null,
});

const render = (node: JSX.Element, seed: (qc: QueryClient) => void = () => undefined): string => {
  const store = configureStore({
    reducer: {
      locale: localeSlice.reducer,
      auth: authSlice.reducer,
      ui: uiSlice.reducer,
      digits: digitsSlice.reducer,
    },
    preloadedState: {
      locale: { locale: 'en' as const, dir: 'ltr' as const },
      auth: { me: me(), status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  seed(qc);
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>{node}</MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

describe('the sign-in screens before the browser has answered', () => {
  it.each([
    ['staff', <LoginPage key="staff" />],
    ['gold portal', <PortalLoginPage key="portal" />],
  ])('%s: no button yet, and the identifier field invites a saved passkey', (_name, node) => {
    const markup = render(node);
    expect(markup).not.toContain(translate('en', 'platform.auth.passkey.signIn'));
    expect(markup).toContain('autoComplete="username webauthn"');
  });
});

describe('whether there is a fingerprint button', () => {
  it('only the server’s refusal says no: anything else is asked again', () => {
    expect(refusesPasskeys(new ApiError('AUTH_PASSKEYS_DISABLED', 'off', 403))).toBe(true);
    for (const saysNothing of [
      new TypeError('Failed to fetch'),
      new SyntaxError('Unexpected token <'),
      new ApiError('RATE_LIMITED', 'wait', 429),
      new ApiError('INTERNAL', 'down', 503),
    ]) {
      expect(refusesPasskeys(saysNothing), String(saysNothing)).toBe(false);
    }
  });
});

describe('a sign-in taking long says so', () => {
  it('in words, over the form, only while it does', () => {
    const markup = render(<SlowSignInNotice slow />);
    expect(markup).toContain('role="status"');
    expect(markup).toContain(translate('en', 'platform.auth.login.slow'));
    expect(translate('ar', 'platform.auth.login.slow')).not.toBe('platform.auth.login.slow');
    expect(render(<SlowSignInNotice slow={false} />)).toBe('');
  });

  it.each([
    ['the staff sign-in', './LoginPage.tsx'],
    ['the gold portal’s', '../../modules/gold/portal/PortalLoginPage.tsx'],
    ['the sheet over an open copy', '../offline/SignInAgainSheet.tsx'],
  ])('on %s, where a new passkey attempt also takes the last failure away', (_name, file) => {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    expect(source).toContain('<SlowSignInNotice slow=');
    expect(source).toMatch(/onStart: \(\) => (\{[^}]*setError\(null\);\s*\}|setFailure\(null\))/);
  });
});

describe('the attempts of a sign-in screen, read as source', () => {
  const HOOK = readFileSync(new URL('./PasskeySignIn.tsx', import.meta.url), 'utf8');

  it.each([
    ['the staff sign-in', './LoginPage.tsx'],
    ['the gold portal’s', '../../modules/gold/portal/PortalLoginPage.tsx'],
  ])('%s: a password takes the fingerprint’s place, and the other way round', (_name, file) => {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    const submit = source.slice(source.indexOf('passkey.withdraw();'));
    expect(submit).toMatch(
      /^passkey\.withdraw\(\);\s*const attempt = passwordAttempts\.begin\(\);\s*const \{ signal, waitOn \} = attempt;/,
    );
    expect(submit).toContain('waitOn(loginRequest(identifier.trim(), password, signal))');
    expect(submit).toContain('if (signal.aborted) return;');
    // The answer in hand, the passkey offer is still to be asked about: the attempt goes with it.
    expect(submit).toContain('await signedInWithPassword(response, attempt);');
    expect(submit).toContain('if (!signal.aborted) setBusy(false);');
    expect(source).toMatch(
      /onStart: \(\) => \{\s*passwordAttempts\.withdraw\(\);\s*setBusy\(false\);/,
    );
    expect(source).toContain('<PasskeySignInButton state={passkey} disabled={busy} />');
  });

  it('no prompt opens for a tap withdrawn while its challenge was on the way', () => {
    const tap = HOOK.slice(HOOK.indexOf('const signIn = (): void => {'));
    const asked = tap.indexOf('passkeyAuthenticationOptionsRequest(signal)');
    const checked = tap.indexOf('if (signal.aborted) return;');
    expect(asked).toBeGreaterThan(-1);
    expect(checked).toBeGreaterThan(asked);
    expect(tap.indexOf('await passkeyAssertion(')).toBeGreaterThan(checked);
  });

  it('a page opened with no network asks again whether there is a button, when it is back', () => {
    const start = HOOK.slice(HOOK.indexOf('const start = async'));
    const unanswered = start.indexOf("asked === 'noAnswer') return;");
    expect(unanswered).toBeGreaterThan(-1);
    expect(unanswered).toBeLessThan(start.indexOf('settled = true;'));
    expect(HOOK).toMatch(
      /connectivity\.subscribe\(\(\) => \{\s*if \(isOnline\(\)\) keepFresh\(\);/,
    );
    expect(HOOK).toMatch(/if \(!settled\) \{\s*void start\(\);/);
  });

  it('a tap is kept trying, and told of, at its challenge and at its answer', () => {
    expect(HOOK).toMatch(
      /await waitOn\(\s*resendUnanswered\(\(\) => passkeyAuthenticationOptionsRequest\(signal\), signal\),?\s*\)/,
    );
    // The button's and the username field's.
    expect(
      HOOK.match(/await waitOn\(verifyPasskeyAssertion\(answer\.response, signal\)\)/g),
    ).toHaveLength(2);
  });

  it('leaving the screen withdraws what it still tries', () => {
    const attempts = readFileSync(new URL('./sign-in-resend.ts', import.meta.url), 'utf8');
    expect(attempts).toContain('useEffect(() => () => attempts.withdraw(), [attempts]);');
  });

  it('an attempt lets go of the button only while it is the one under way', () => {
    const letGo = HOOK.slice(HOOK.indexOf('const letGo = useRef('));
    expect(letGo).toMatch(
      /^const letGo = useRef\(\(signal: AbortSignal\): void => \{\s*if \(signal\.aborted\) return;/,
    );
    expect(HOOK.match(/letGo\.current\(signal\);/g)).toHaveLength(2);
    // Nowhere else, but where the attempt is withdrawn for a password.
    expect(HOOK.match(/setBusy\(false\)/g)).toHaveLength(2 + 1);
  });
});

describe('the Security page', () => {
  const passkeys: PasskeyDto[] = [
    {
      id: 'p-1',
      name: 'iPhone',
      createdAt: '2026-10-01T09:00:00.000Z',
      lastUsedAt: null,
      backedUp: true,
    },
  ];
  const sessions: SessionDto[] = [
    {
      id: 's-1',
      userAgent: 'Safari',
      ip: '10.0.0.1',
      createdAt: '2026-10-01T09:00:00.000Z',
      lastUsedAt: '2026-10-01T09:00:00.000Z',
      current: true,
      method: 'passkey',
    },
  ];
  const markup = render(<SecurityPage />, (qc) => {
    qc.setQueryData(PASSKEYS_QUERY_KEY, { items: passkeys, enabled: true });
    qc.setQueryData(['platform', 'auth', 'sessions'], sessions);
  });

  it('lists the devices that sign in with a fingerprint or face, each renamable and removable', () => {
    expect(markup).toContain(translate('en', 'account.security.passkeys'));
    expect(markup).toContain('iPhone');
    expect(markup).toContain(translate('en', 'account.security.passkeySynced'));
    expect(markup).toContain(translate('en', 'account.security.passkeyNeverUsed'));
    expect(markup).toContain(`aria-label="${translate('en', 'account.security.passkeyRename')}"`);
    expect(markup).toContain(`aria-label="${translate('en', 'account.security.passkeyRemove')}"`);
    expect(markup).not.toContain(translate('en', 'account.security.passkeysOff'));
  });

  it('with no device yet, says so', () => {
    const empty = render(<SecurityPage />, (qc) => {
      qc.setQueryData(PASSKEYS_QUERY_KEY, { items: [], enabled: true });
      qc.setQueryData(['platform', 'auth', 'sessions'], sessions);
    });
    expect(empty).toContain(translate('en', 'account.security.passkeysEmpty'));
  });

  it('says how each session signed in', () => {
    expect(markup).toContain(translate('en', 'account.security.signedInWith.passkey'));
  });

  it('adds no password field until «add this device» is pressed', () => {
    const fields = [...markup.matchAll(/<input\b[^>]*>/g)].filter((m) =>
      m[0].includes('type="password"'),
    );
    expect(fields).toHaveLength(3);
  });
});

describe('the Security page with passkeys switched off', () => {
  const passkey: PasskeyDto = {
    id: 'p-1',
    name: 'iPhone',
    createdAt: '2026-10-01T09:00:00.000Z',
    lastUsedAt: null,
    backedUp: false,
  };
  const renderOff = (items: PasskeyDto[]): string =>
    render(<SecurityPage />, (qc) => {
      qc.setQueryData(PASSKEYS_QUERY_KEY, { items, enabled: false });
      qc.setQueryData(['platform', 'auth', 'sessions'], []);
    });

  it('still lists the devices, each with «حذف», and nothing that needs the switch', () => {
    const markup = renderOff([passkey]);
    expect(markup).toContain('iPhone');
    expect(markup).toContain(translate('en', 'account.security.passkeysOff'));
    expect(markup).toContain(translate('en', 'account.security.passkeysOffRemove'));
    expect(markup).toContain(`aria-label="${translate('en', 'account.security.passkeyRemove')}"`);
    expect(markup).not.toContain(
      `aria-label="${translate('en', 'account.security.passkeyRename')}"`,
    );
    expect(markup).not.toContain(translate('en', 'account.security.passkeyAdd'));
  });

  it('with no device, says only that it is off', () => {
    const markup = renderOff([]);
    expect(markup).toContain(translate('en', 'account.security.passkeysOff'));
    expect(markup).not.toContain(translate('en', 'account.security.passkeysOffRemove'));
    expect(markup).not.toContain(translate('en', 'account.security.passkeysEmpty'));
  });
});

// ── The one touch: the PRF result stays on the phone (offline-mode design §3.4) ──────────────────

describe('the one touch: the PRF result never leaves the phone', () => {
  const OPTIONS: PasskeyAuthenticationOptionsDto = {
    challenge: 'Y2hhbGxlbmdlLWNoYWxsZW5nZQ',
    rpId: 'ecms.example.com',
    timeout: 60_000,
    userVerification: 'required',
    allowCredentials: [],
    origin: 'https://ecms.example.com',
  };
  const BOUND = 'Ym91bmQtY3JlZGVudGlhbA';
  const OTHER = 'b3RoZXItY3JlZGVudGlhbA';
  const USER = 'u-1';

  /** The bytes of a 32-byte PRF result, each `fill`. */
  const result = (fill: number): ArrayBuffer => new Uint8Array(32).fill(fill).buffer;
  const handleOf = async (userId: string): Promise<ArrayBuffer> =>
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ecms-passkey-user:${userId}`));

  /** The browser, as the library reads it: WebAuthn present, `get` the fake's. */
  const withBrowser = (): ReturnType<typeof fakeCredentialsGet> => {
    const credentials = fakeCredentialsGet();
    vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {
      return undefined;
    });
    vi.stubGlobal('navigator', { credentials: { get: credentials.get }, onLine: true });
    return credentials;
  };

  const prfOf = async (salt: Uint8Array<ArrayBuffer>): Promise<PasskeyPrf> => ({
    salt,
    credentialId: BOUND,
    userHandle: await passkeyUserHandle(USER),
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('with a salt: the request asks for prf.eval.first, and the answer posted carries no prf', async () => {
    const credentials = withBrowser();
    const salt = crypto.getRandomValues(new Uint8Array(32));
    const source = result(7);
    credentials.answer(
      fakePasskeyCredential({ id: BOUND, userHandle: await handleOf(USER), prfFirst: source }),
    );

    const answer = await passkeyAssertion(OPTIONS, false, salt);

    const asked = credentials.calls[0]?.publicKey as PublicKeyCredentialRequestOptions;
    expect(asked.extensions?.prf?.eval?.first).toBe(salt);
    expect(asked.userVerification).toBe('required');
    expect(answer.response.clientExtensionResults).not.toHaveProperty('prf');
    expect(JSON.stringify(answer.response)).not.toContain('prf');
    // Taken out as a copy, and the browser's own bytes zeroed.
    expect(new Uint8Array(answer.prfFirst ?? new ArrayBuffer(0))).toEqual(
      new Uint8Array(32).fill(7),
    );
    expect(new Uint8Array(source).every((byte) => byte === 0)).toBe(true);
  });

  it('without a salt (the gold portal, a phone with no copy) no extension is asked for', async () => {
    const credentials = withBrowser();
    credentials.answer(
      fakePasskeyCredential({ id: BOUND, userHandle: await handleOf(USER), prfFirst: null }),
    );

    const answer = await passkeyAssertion(OPTIONS);

    const asked = credentials.calls[0]?.publicKey as PublicKeyCredentialRequestOptions;
    expect(asked).not.toHaveProperty('extensions');
    expect(answer.prfFirst).toBeNull();
    expect(answer.response.clientExtensionResults).toEqual({});
  });

  it("the server's verify receives the answer with no PRF result in its body", async () => {
    const credentials = withBrowser();
    const salt = crypto.getRandomValues(new Uint8Array(32));
    credentials.answer(
      fakePasskeyCredential({ id: BOUND, userHandle: await handleOf(USER), prfFirst: result(9) }),
    );
    const bodies: string[] = [];
    vi.stubGlobal('fetch', async (_url: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ''));
      // Refused, so this spec opens no session: only the body sent is looked at.
      return new Response(
        JSON.stringify({ success: false, error: { code: 'AUTH_PASSKEY_INVALID', message: 'x' } }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const answer = await passkeyAssertion(OPTIONS, false, salt);
    await expect(verifyPasskeyAssertion(answer.response)).rejects.toBeInstanceOf(ApiError);

    expect(bodies).toHaveLength(1);
    const body = bodies[0] ?? '';
    expect(body).toContain(BOUND);
    expect(body).not.toContain('prf');
    expect(body).not.toContain('results');
    // Nor the result's bytes, in any spelling the body could carry them in.
    expect(body).not.toContain(bufferToBase64URLString(result(9)));
  });

  it('the callback is given the result only for the bound credential with its account’s handle', async () => {
    const salt = crypto.getRandomValues(new Uint8Array(32));
    const prf = await prfOf(salt);
    const handle = bufferToBase64URLString(await handleOf(USER));
    const answerOf = (id: string, userHandle: string | undefined, bytes: ArrayBuffer | null) =>
      ({
        response: {
          id,
          rawId: id,
          type: 'public-key',
          clientExtensionResults: {},
          response: { clientDataJSON: '', authenticatorData: '', signature: '', userHandle },
        },
        prfFirst: bytes,
      }) as PasskeyAssertion;

    const kept = result(1);
    expect(boundPrfFirst(answerOf(BOUND, handle, kept), prf)).toBe(kept);

    // A colleague's passkey on a shared phone: signed in as today, its result zeroed and dropped.
    const colleague = result(2);
    expect(boundPrfFirst(answerOf(OTHER, handle, colleague), prf)).toBeNull();
    expect(new Uint8Array(colleague).every((byte) => byte === 0)).toBe(true);

    const otherAccount = result(3);
    const otherHandle = bufferToBase64URLString(await handleOf('u-2'));
    expect(boundPrfFirst(answerOf(BOUND, otherHandle, otherAccount), prf)).toBeNull();
    expect(new Uint8Array(otherAccount).every((byte) => byte === 0)).toBe(true);

    // No copy on the phone: nothing is kept, whatever answered.
    const none = result(4);
    expect(boundPrfFirst(answerOf(BOUND, handle, none), null)).toBeNull();
    expect(new Uint8Array(none).every((byte) => byte === 0)).toBe(true);

    expect(boundPrfFirst(answerOf(BOUND, handle, null), prf)).toBeNull();
  });

  it('the autofill armed before the salt arrived is armed again, unless its field is in use', () => {
    const salt = crypto.getRandomValues(new Uint8Array(32));
    const same = Uint8Array.from(salt);
    const fresh = crypto.getRandomValues(new Uint8Array(32));
    // Armed without the salt, the field free: armed again.
    expect(rearmsForPrf({ armed: true, armedSalt: undefined, salt, fieldInUse: false })).toBe(true);
    // The person is using the suggestion: left as it is (the freshness check arms it later).
    expect(rearmsForPrf({ armed: true, armedSalt: undefined, salt, fieldInUse: true })).toBe(false);
    // Not armed yet: its first arm reads the salt itself.
    expect(rearmsForPrf({ armed: false, armedSalt: undefined, salt, fieldInUse: false })).toBe(
      false,
    );
    // Already armed with these bytes, even from another object: no change.
    expect(rearmsForPrf({ armed: true, armedSalt: salt, salt: same, fieldInUse: false })).toBe(
      false,
    );
    // Another copy's salt: armed again.
    expect(rearmsForPrf({ armed: true, armedSalt: salt, salt: fresh, fieldInUse: false })).toBe(
      true,
    );
    // The copy gone: nothing to ask for, nothing re-armed.
    expect(rearmsForPrf({ armed: true, armedSalt: salt, salt: undefined, fieldInUse: false })).toBe(
      false,
    );
  });

  describe('the hook, read as source', () => {
    const source = readFileSync(new URL('./PasskeySignIn.tsx', import.meta.url), 'utf8');
    const portal = readFileSync(
      new URL('../../modules/gold/portal/PortalLoginPage.tsx', import.meta.url),
      'utf8',
    );

    it('reads `prf` through a ref, at the tap and at each arm', () => {
      expect(source).toMatch(
        /const prfInput = useRef<PasskeyPrf \| null>\(prf\);\s*prfInput\.current = prf;/,
      );
      // The button and the autofill each read it when they ask, never a value captured at mount.
      expect(source.match(/const asked = prfInput\.current;/g)).toHaveLength(2);
      expect(source).toContain('passkeyAssertion(options, true, asked?.salt)');
      expect(source).toContain('passkeyAssertion(entry.options, false, asked?.salt)');
    });

    it('re-arms the autofill when `prf` arrives, through `rearmsForPrf`', () => {
      expect(source).toMatch(
        /useEffect\(\(\) => \{\s*if \(prfKey !== null\) mount\.current\.prfArrived\(\);\s*\}, \[prfKey\]\);/,
      );
      expect(source).toMatch(
        /prfArrived: \(\) => \{[\s\S]*?rearmsForPrf\([\s\S]*?if \(rearm\) void armAutofill\(\);/,
      );
    });

    it('posts the answer with `prf` stripped, and hands the callback only the bound result', () => {
      expect(source.match(/verifyPasskeyAssertion\(answer\.response, signal\)/g)).toHaveLength(2);
      expect(source).not.toMatch(/verifyPasskeyAssertion\(answer\)/);
      expect(source.match(/const prfFirst = boundPrfFirst\(answer, asked\);/g)).toHaveLength(2);
    });

    it('the gold portal passes no `prf`', () => {
      expect(portal).toContain('usePasskeySignIn({');
      expect(portal).not.toMatch(/\bprf\b/);
    });
  });
});
