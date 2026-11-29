// The first thing anyone sees. A branded split screen: an ECMS identity panel (brand gradient,
// wordmark, promise) beside a focused sign-in card built from the shared form primitives — so the
// login speaks the same design language as the rest of the shell, in light or dark, LTR or RTL.
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { type LoginResponse, type MeDto } from '@ecms/contracts';
import { useAppDispatch } from '../../store';
import { signedIn } from '../../store/authSlice';
import { queryClient } from '../../shared/lib/query-client';
import { useT } from '../localization/useT';
import { loginFailure } from './login-failure';
import { ThemeToggle } from '../layout/ThemeToggle';
import { LanguageToggle } from '../layout/LanguageToggle';
import { BrandMark, Button, Field, Form, Input, PasswordInput } from '../../shared/ui';
import { AlertIcon } from '../../shared/ui/icons';
import { loginRequest, totpChallengeRequest, totpEnrollWithChallengeRequest } from './api';
import {
  PasskeyOffer,
  PasskeySignInButton,
  shouldOfferPasskey,
  usePasskeySignIn,
} from './PasskeySignIn';

interface Enrollment {
  secret: string;
  otpauthUrl: string;
}
type Step =
  | { kind: 'credentials' }
  | { kind: 'totp'; challengeToken: string; enroll: Enrollment | null }
  // After a password sign-in on a device that can hold a passkey: «sign in faster next time?».
  | { kind: 'passkeyOffer'; me: MeDto; proof: { password: string } };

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

  const finish = (me: MeDto): void => {
    // A new session starts from an empty cache. When somebody signs out and somebody else signs
    // in on the same tab, everything still cached was fetched with the PREVIOUS person's token —
    // their menu included, and `/` picks this person's first screen from that menu. Cleared here,
    // at the one place every session begins, it cannot matter how the last one ended.
    queryClient.clear();
    dispatch(signedIn(me));
    navigate('/');
  };

  // Fingerprint / face sign-in (ADR-035): the button below the form, and the passkey offered in
  // the identifier field's autofill. A passkey is the whole sign-in — no TOTP step follows.
  const passkey = usePasskeySignIn({
    autofill: true,
    onSignedIn: (response) => finish(response.me),
    onFailure: (failure) => setError(t(failure.key, failure.params)),
  });

  /** A password sign-in went through: offer a passkey on a device that can hold one, or go in. */
  const signedInWithPassword = async (
    response: Extract<LoginResponse, { totpRequired: false }>,
  ): Promise<void> => {
    if (await shouldOfferPasskey(response, passkey.support)) {
      setStep({
        kind: 'passkeyOffer',
        me: response.me,
        proof: { password },
      });
      return;
    }
    finish(response.me);
  };

  const submitCredentials = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const response = await loginRequest(identifier.trim(), password);
      if (!response.totpRequired) {
        await signedInWithPassword(response);
        return;
      }
      let enroll: Enrollment | null = null;
      if (response.enrollmentRequired) {
        enroll = await totpEnrollWithChallengeRequest(response.challengeToken);
      }
      setStep({ kind: 'totp', challengeToken: response.challengeToken, enroll });
    } catch (e) {
      // The server names each of these — an unregistered identifier, a wrong password, a locked
      // account, a suspended one, too many attempts — and the browser names a dead connection.
      // `loginFailure` is where each becomes its own sentence; one generic line for all of them
      // is what this replaces.
      const failure = loginFailure(e, navigator.onLine);
      setError(t(failure.key, failure.params));
    } finally {
      setBusy(false);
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
    step.kind === 'credentials'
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

            {onCredentials ? (
              <Form onSubmit={() => void submitCredentials()}>
                <Field label={t('platform.auth.login.identifier')} htmlFor="login-identifier">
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
                <Field label={t('platform.auth.login.password')} htmlFor="login-password">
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
                <PasskeySignInButton state={passkey} />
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
              <PasskeyOffer me={step.me} proof={step.proof} onDone={() => finish(step.me)} />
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
