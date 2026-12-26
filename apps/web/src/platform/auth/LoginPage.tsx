// The first thing anyone sees. A branded split screen: an ECMS identity panel (brand gradient,
// wordmark, promise) beside a focused sign-in card built from the shared form primitives — so the
// login speaks the same design language as the rest of the shell, in light or dark, LTR or RTL.
//
// THE OFFLINE COPY (offline-mode design §3.4, §3.8; `platform/offline/sign-in-copy.ts`). With no
// copy on this phone the page is exactly what it was. With one:
//   · a FINGERPRINT copy makes the passkey button and the username autofill also ask for its PRF
//     result (the hook's `prf`, read after the page mounts). A sign-in with the copy's own passkey is
//     the ONE TOUCH: it yields the session and releases the copy key, before the session is shown;
//   · a sign-in of ANOTHER ACCOUNT than the copy's meets `switchAccount` before anything of the new
//     account is shown or offered (the passkey offer comes after it): confirmed, the previous copy
//     is wiped and its report sent at once, and only then is the new account signed in; cancelled,
//     the new session is logged out and the copy stays;
//   · NOT ONLINE, the page offers «فتح النسخة المحفوظة» (`openCopy`): the unlock screen.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { type LoginResponse, type MeDto } from '@ecms/contracts';
import { useAppDispatch, useAppSelector } from '../../store';
import { copyLocked, signedIn } from '../../store/authSlice';
import { queryClient } from '../../shared/lib/query-client';
import { useT } from '../localization/useT';
import { loginFailure } from './login-failure';
import { ThemeToggle } from '../layout/ThemeToggle';
import { LanguageToggle } from '../layout/LanguageToggle';
import { BrandMark, Button, Field, Form, Input, PasswordInput } from '../../shared/ui';
import { AlertIcon, LockIcon } from '../../shared/ui/icons';
import { useRequiredFields } from '../../shared/ui/required-fields';
import { useConnectivity } from '../offline/connectivity';
import { readHeader } from '../offline/copy-store';
import { copyAtSignIn, signInPrfOf } from '../offline/sign-in-copy';
import { confirmAccountSwitch } from '../offline/wipe';
import { useUnsentCount } from '../offline/send-queue/queue';
import { loginRequest, totpChallengeRequest, totpEnrollWithChallengeRequest } from './api';
import {
  PasskeyOffer,
  PasskeySignInButton,
  shouldOfferPasskey,
  usePasskeySignIn,
  type PasskeyPrf,
} from './PasskeySignIn';
import { useSignInAttempts, type SignInAttempt } from './sign-in-resend';
import { SlowSignInNotice } from './SlowSignInNotice';
import { cancelAccountSwitch } from './useSignOut';

interface Enrollment {
  secret: string;
  otpauthUrl: string;
}
type Step =
  | { kind: 'credentials' }
  | { kind: 'totp'; challengeToken: string; enroll: Enrollment | null }
  // After a password sign-in on a device that can hold a passkey: «sign in faster next time?».
  | { kind: 'passkeyOffer'; me: MeDto; proof: { password: string } }
  // Signed in as another account than the copy's on this phone (offline-mode design §3.8).
  | { kind: 'switchAccount'; me: MeDto };

/**
 * The account switch, put to the person (`switchAccount`): confirm wipes the previous copy, and
 * with it the forms still waiting in its send queue, whose count it says first
 * (`wipe.unsentWarning`, S4), read from the copy's plain header as the step is shown.
 */
export const SwitchAccountStep = ({
  busy,
  onConfirm,
  onCancel,
  unsent,
}: {
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** How many unsent forms the previous copy holds; read from its header when not given. */
  unsent?: number | undefined;
}): JSX.Element => {
  const t = useT();
  const read = useUnsentCount(null, unsent === undefined);
  const waiting = unsent ?? read;
  return (
    <div className="space-y-5" data-switch-account="true">
      <div
        role="alert"
        className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100"
      >
        <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
        <span className="space-y-1">
          <span className="block">{t('platform.offline.switchAccount')}</span>
          {waiting > 0 && (
            <span className="block font-semibold" data-unsent-warning={waiting}>
              {t('platform.offline.wipe.unsentWarning', { count: waiting })}
            </span>
          )}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <Button type="button" variant="danger" className="w-full justify-center" loading={busy} onClick={onConfirm}>
          {t('common.confirm')}
        </Button>
        <Button type="button" variant="secondary" className="w-full justify-center" disabled={busy} onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
};

export const LoginPage = (): JSX.Element => {
  const t = useT();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>({ kind: 'credentials' });
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Why the person is looking at this screen. `?reason=idle` is set by `IdleSessionGuard` when
  // the inactivity window ran out; without it, being returned to a bare sign-in form reads as
  // «something went wrong» to somebody who only stepped away.
  const [searchParams] = useSearchParams();
  const idleNotice = searchParams.get('reason') === 'idle';
  const [busy, setBusy] = useState(false);
  const status = useAppSelector((state) => state.auth.status);
  const connectivity = useConnectivity();
  // The offline copy on this phone, read after the page mounts and again as the network comes and
  // goes (a check may have wiped it): whether there is one, and a fingerprint copy's `prf`.
  const [copyHere, setCopyHere] = useState(false);
  const [prf, setPrf] = useState<PasskeyPrf | null>(null);
  // Whether the page is still on screen, for what a sign-in still does after its answer.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  useEffect(() => {
    let live = true;
    void (async () => {
      const header = await readHeader().catch(() => null);
      const next = await signInPrfOf(header).catch(() => null);
      if (!live) return;
      setCopyHere(header !== null);
      // The same copy keeps the same input, so the autofill is not armed again for nothing.
      setPrf((held) =>
        held !== null &&
        next !== null &&
        held.credentialId === next.credentialId &&
        held.salt.join('.') === next.salt.join('.')
          ? held
          : next,
      );
    })();
    return () => {
      live = false;
    };
  }, [connectivity, status]);

  /**
   * A sign-in went through. With a copy of ANOTHER account on this phone, the switch is put to the
   * person first, and nothing of `me` is shown, nor offered (the passkey offer), until they confirm
   * it. With this account's, the one touch's PRF result (`prfFirst`, the bound passkey's only)
   * releases the copy key first. `offer` is a password sign-in's passkey offer: asked only once the
   * copy here lets the account in, it answers whether it took the page over. The copy and the offer
   * are asked about on the network the sign-in came over: the person may have left the page by then,
   * or signed in the other way (`signal`), and is not taken from where they are.
   */
  const finish = async (
    me: MeDto,
    prfFirst: ArrayBuffer | null = null,
    offer: () => Promise<boolean> = async () => false,
    signal?: AbortSignal,
  ): Promise<void> => {
    const overtaken = (): boolean => !here.current || signal?.aborted === true;
    const found = await copyAtSignIn(me, prfFirst);
    if (overtaken()) return;
    if (found.kind === 'other') {
      setStep({ kind: 'switchAccount', me });
      return;
    }
    if (await offer()) return;
    if (overtaken()) return;
    enter(me);
  };

  /**
   * Into the app as `me`: every sign-in comes in here, once the copy on this phone allows it (the
   * passkey offer's «done» too: `finish` asked about the copy before the offer was shown).
   */
  const enter = (me: MeDto): void => {
    // A new session starts from an empty cache. When somebody signs out and somebody else signs
    // in on the same tab, everything still cached was fetched with the PREVIOUS person's token —
    // their menu included, and `/` picks this person's first screen from that menu. Cleared here,
    // at the one place every session begins, it cannot matter how the last one ended.
    queryClient.clear();
    dispatch(signedIn(me));
    navigate('/');
  };

  /** The switch confirmed: the previous copy goes (its report sent at once), then `me` comes in. */
  const switchAccount = async (me: MeDto): Promise<void> => {
    setBusy(true);
    try {
      await confirmAccountSwitch();
    } finally {
      setBusy(false);
    }
    enter(me);
  };

  /** The switch cancelled: the new session is logged out, and the copy stays as it was. */
  const keepCopy = async (me: MeDto): Promise<void> => {
    setBusy(true);
    try {
      await cancelAccountSwitch(me.id);
    } finally {
      setBusy(false);
    }
    setPassword('');
    setCode('');
    setStep({ kind: 'credentials' });
  };

  /** Not online, the saved copy (§3.1): the unlock screen, which every protected route draws. */
  const openSavedCopy = (): void => {
    if (status !== 'offline') dispatch(copyLocked());
    navigate('/');
  };

  // Fingerprint / face sign-in (ADR-035): the button below the form, and the passkey offered in
  // the identifier field's autofill. A passkey is the whole sign-in — no TOTP step follows. With a
  // fingerprint copy on this phone it also asks for the copy's PRF result (the one touch, §3.4).
  const passwordAttempts = useSignInAttempts();
  const passkey = usePasskeySignIn({
    autofill: true,
    prf,
    onStart: () => {
      passwordAttempts.withdraw();
      setBusy(false);
      setError(null);
    },
    onSignedIn: (response, prfFirst) => void finish(response.me, prfFirst),
    onFailure: (failure) => setError(t(failure.key, failure.params)),
  });

  /**
   * A password sign-in went through: the copy on this phone first (`finish`), then a passkey offered
   * on a device that can hold one, or in. After a switch the offer waits for the next sign-in.
   */
  const signedInWithPassword = async (
    response: Extract<LoginResponse, { totpRequired: false }>,
    attempt?: SignInAttempt,
  ): Promise<void> => {
    await finish(
      response.me,
      null,
      async () => {
        const asked = shouldOfferPasskey(response, passkey.support);
        if (!(await (attempt?.waitOn(asked) ?? asked))) return false;
        if (!here.current || attempt?.signal.aborted === true) return false;
        setStep({
          kind: 'passkeyOffer',
          me: response.me,
          proof: { password },
        });
        return true;
      },
      attempt?.signal,
    );
  };

  // Pressed with a box empty, the form says which one. The server would refuse it as a request it
  // could not read, and the person was told of «an unexpected error» with a reference number.
  const required = useRequiredFields([
    {
      key: 'identifier',
      label: t('platform.auth.login.identifier'),
      ok: identifier.trim() !== '',
    },
    { key: 'password', label: t('platform.auth.login.password'), ok: password !== '' },
  ]);

  const submitCredentials = async (): Promise<void> => {
    // One sign-in at a time: a fingerprint still being tried is given up for the password.
    passkey.withdraw();
    const attempt = passwordAttempts.begin();
    const { signal, waitOn } = attempt;
    setBusy(true);
    setError(null);
    try {
      const response = await waitOn(loginRequest(identifier.trim(), password, signal));
      if (!response.totpRequired) {
        await signedInWithPassword(response, attempt);
        return;
      }
      let enroll: Enrollment | null = null;
      if (response.enrollmentRequired) {
        enroll = await totpEnrollWithChallengeRequest(response.challengeToken);
      }
      setStep({ kind: 'totp', challengeToken: response.challengeToken, enroll });
    } catch (e) {
      // Withdrawn: the page was left, or the person signed in with a passkey instead.
      if (signal.aborted) return;
      // The server names each of these — an unregistered identifier, a wrong password, a locked
      // account, a suspended one, too many attempts — and the browser names a dead connection.
      // `loginFailure` is where each becomes its own sentence; one generic line for all of them
      // is what this replaces.
      const failure = loginFailure(e, navigator.onLine);
      setError(t(failure.key, failure.params));
    } finally {
      // Withdrawn, the page is already free, or busy with what took its place.
      if (!signal.aborted) setBusy(false);
    }
  };

  const submitTotp = async (): Promise<void> => {
    if (step.kind !== 'totp') return;
    setBusy(true);
    setError(null);
    try {
      const response = await totpChallengeRequest(step.challengeToken, code);
      if (!response.totpRequired) await signedInWithPassword(response);
    } catch (e) {
      // A wrong six-digit code is the common case here and now says so, instead of reading as
      // though the password that already passed had been rejected.
      const failure = loginFailure(e, navigator.onLine);
      setError(t(failure.key, failure.params));
    } finally {
      setBusy(false);
    }
  };

  const onCredentials = step.kind === 'credentials';
  const title =
    step.kind === 'credentials' || step.kind === 'switchAccount'
      ? t('platform.auth.login.welcome')
      : step.kind === 'totp'
        ? t('platform.auth.login.totpSubmit')
        : t('platform.auth.passkey.offer.title');

  return (
    <div className="relative flex min-h-screen bg-white dark:bg-slate-950">
      {/* Brand panel — the ECMS personality. Hidden on small screens to keep the form front and centre. */}
      <aside className="relative hidden w-[46%] max-w-2xl overflow-hidden bg-gradient-to-br from-brand-600 via-brand-700 to-brand-900 lg:flex lg:flex-col">
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.14)_1px,transparent_0)] [background-size:22px_22px]"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -start-24 -top-24 h-96 w-96 rounded-full bg-white/10 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-28 -end-16 h-96 w-96 rounded-full bg-brand-400/25 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative flex flex-1 flex-col justify-between p-12 text-white xl:p-16">
          <div className="flex items-center gap-3">
            <BrandMark variant="onBrand" size="md" />
            <span className="text-lg font-semibold tracking-tight">ECMS</span>
          </div>

          <div className="max-w-md space-y-5">
            <h2 className="text-4xl font-semibold leading-[1.15] tracking-tight">
              {t('platform.auth.brand.tagline')}
            </h2>
            <p className="text-lg leading-relaxed text-brand-100/90">
              {t('platform.auth.brand.subtitle')}
            </p>
          </div>

          <p className="text-sm font-medium tracking-wide text-brand-200/80">
            {t('platform.auth.brand.footer')}
          </p>
        </div>
      </aside>

      {/* Form panel */}
      <main className="relative flex flex-1 flex-col">
        <div className="absolute end-3 top-3 flex items-center gap-0.5">
          <ThemeToggle />
          <LanguageToggle />
        </div>

        <div className="flex flex-1 items-center justify-center px-6 py-16">
          <div className="w-full max-w-sm">
            {/* On small screens the brand panel is hidden, so surface the mark here. */}
            <div className="mb-10 flex items-center gap-2.5 lg:hidden">
              <BrandMark size="sm" />
              <span className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-50">ECMS</span>
            </div>

            <header className="mb-8">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
                {title}
              </h1>
              {onCredentials && (
                <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                  {t('platform.auth.login.subtitle')}
                </p>
              )}
            </header>

            {error === null && idleNotice && (
              <div
                role="status"
                className="mb-5 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
              >
                <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{t('auth.idle.signedOutNotice')}</span>
              </div>
            )}

            {error !== null && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <SlowSignInNotice slow={passwordAttempts.slow || passkey.slow} className="mb-5" />

            {onCredentials ? (
              <Form onSubmit={required.guard(submitCredentials)}>
                <Field
                  label={t('platform.auth.login.identifier')}
                  htmlFor="login-identifier"
                  missing={required.isMissing('identifier')}
                >
                  <Input
                    id="login-identifier"
                    required
                    // «webauthn» lets the browser offer a saved passkey right in this field.
                    autoComplete="username webauthn"
                    dir="ltr"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={t('platform.auth.login.identifierHint')}
                  />
                </Field>
                <Field
                  label={t('platform.auth.login.password')}
                  htmlFor="login-password"
                  missing={required.isMissing('password')}
                >
                  {/* Sign-in only reveals; it never lists requirements. The rules govern
                      CHOOSING a password, and printing them beside an existing one would tell an
                      attacker the shape of what they are guessing. */}
                  <PasswordInput
                    id="login-password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </Field>
                <Button type="submit" loading={busy} className="mt-2 w-full">
                  {t('platform.auth.login.submit')}
                </Button>
                <PasskeySignInButton state={passkey} disabled={busy} />
                {/* Not online, with a copy on this phone: its unlock screen (offline-mode design
                    §3.1). Online, the sign-in above is the way in, and its passkey the one touch. */}
                {copyHere && connectivity !== 'online' && (
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full justify-center"
                    leftIcon={<LockIcon className="h-5 w-5" />}
                    onClick={openSavedCopy}
                    data-open-copy="true"
                  >
                    {t('platform.offline.openCopy')}
                  </Button>
                )}
                {/* «تفعيل الحساب» — under the fingerprint/face option, for the employee who has
                    no login yet. Not a sign-in: it is how one comes to exist. */}
                <p className="pt-1 text-center text-sm">
                  <Link
                    to="/activate/self"
                    className="font-medium text-brand-700 hover:underline dark:text-brand-300"
                  >
                    {t('platform.auth.selfActivation.title')}
                  </Link>
                </p>
              </Form>
            ) : step.kind === 'passkeyOffer' ? (
              <PasskeyOffer me={step.me} proof={step.proof} onDone={() => enter(step.me)} />
            ) : step.kind === 'switchAccount' ? (
              <SwitchAccountStep
                busy={busy}
                onConfirm={() => void switchAccount(step.me)}
                onCancel={() => void keepCopy(step.me)}
              />
            ) : (
              <Form onSubmit={() => void submitTotp()}>
                {step.kind === 'totp' && step.enroll !== null && (
                  <div className="space-y-3">
                    <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                      {t('platform.auth.login.enrollHint')}
                    </p>
                    <div className="flex justify-center">
                      {/* White backing so the code stays scannable in dark mode. */}
                      <div className="rounded-xl bg-white p-3 shadow-card ring-1 ring-slate-200">
                        <QRCodeSVG
                          value={step.enroll.otpauthUrl}
                          size={168}
                          marginSize={0}
                          aria-label={t('platform.auth.login.enrollQrAlt')}
                        />
                      </div>
                    </div>
                    <details className="text-xs text-slate-500 dark:text-slate-400">
                      <summary className="cursor-pointer select-none">
                        {t('platform.auth.login.enrollManual')}
                      </summary>
                      <code
                        className="mt-2 block break-all rounded-lg bg-slate-50 p-2 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        dir="ltr"
                      >
                        {step.enroll.secret}
                      </code>
                    </details>
                  </div>
                )}
                <Field label={t('platform.auth.login.totpCode')} htmlFor="login-totp">
                  <Input
                    id="login-totp"
                    required
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    dir="ltr"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </Field>
                <Button type="submit" loading={busy} className="mt-2 w-full">
                  {t('platform.auth.login.totpSubmit')}
                </Button>
              </Form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
