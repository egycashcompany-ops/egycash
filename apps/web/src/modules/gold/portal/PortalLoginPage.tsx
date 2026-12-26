// The customer's own sign-in.
//
// It is the SAME login: `loginRequest` against `POST /auth/login`, the same argon2id check, the
// same lockout, the same TOTP step (rendered because an administrator can force enrollment on any
// account), the same in-memory access token and the same refresh cookie. Only two things differ,
// and both are navigation rather than authentication: the branding says whose portal this is, and
// a successful sign-in lands on `/portal` instead of the staff home.
//
// The LAYOUT is the platform login's — a picture panel beside the form, the panel hidden on small
// screens so the form stays front and centre. What changes is the dress: the panel is black with a
// gold wash because that is what this vault looks like, and the picture in it is swappable
// (`PortalLoginArt`). Two logins, one skeleton.
//
// Customers may sign in with a fingerprint or face too (ADR-035, «الموظفين وعملاء بوابة الذهب»): the
// same button and offer as the staff sign-in, from `platform/auth/PasskeySignIn`.
//
// What this screen deliberately does NOT have, however common it is on a screen shaped like this:
// social sign-in and a "create an account" link. A portal account is issued by EGYCASH staff
// against a specific customer record — there is no self sign-up to link to, and no Google identity
// that could be mapped to a vault customer. A button that cannot work is worse than no button.
import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { type LoginResponse, type MeDto } from '@ecms/contracts';
import { useAppDispatch, useAppSelector } from '../../../store';
import { signedIn } from '../../../store/authSlice';
import { useT } from '../../../platform/localization/useT';
import { useDocumentTitle } from '../../../shared/lib/useDocumentTitle';
import { ThemeToggle } from '../../../platform/layout/ThemeToggle';
import { LanguageToggle } from '../../../platform/layout/LanguageToggle';
import { loginRequest, totpChallengeRequest } from '../../../platform/auth/api';
import {
  PasskeyOffer,
  PasskeySignInButton,
  shouldOfferPasskey,
  usePasskeySignIn,
} from '../../../platform/auth/PasskeySignIn';
import { loginFailure } from '../../../platform/auth/login-failure';
import { useSignInAttempts, type SignInAttempt } from '../../../platform/auth/sign-in-resend';
import { SlowSignInNotice } from '../../../platform/auth/SlowSignInNotice';
import { Button, Field, Form, Input, PasswordInput } from '../../../shared/ui';
import { AlertIcon } from '../../../shared/ui/icons';
import { EgycashLogo } from '../../../shared/ui/EgycashLogo';
import { ApiError } from '../../../shared/lib/api-client';
import { PortalLoginArt } from './PortalLoginArt';

type Step =
  | { kind: 'credentials' }
  | { kind: 'totp'; challengeToken: string }
  | { kind: 'passkeyOffer'; me: MeDto; proof: { password: string } };

/**
 * EGYCASH, as this screen says it: the company's own logo. On the picture panel, which is
 * near-black in both themes, the reversed logo at the panel's start edge, in line with the headline
 * below it; above the form on a small screen, a smaller one that follows the theme.
 */
const EgycashLockup = ({ onDark = false }: { onDark?: boolean }): JSX.Element =>
  onDark ? (
    <EgycashLogo tone="white" className="h-14 self-start" />
  ) : (
    <EgycashLogo className="h-9" />
  );

export const PortalLoginPage = (): JSX.Element => {
  const t = useT();
  useDocumentTitle('EGYCASH');
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const status = useAppSelector((state) => state.auth.status);
  const external = useAppSelector((state) => state.auth.me?.external ?? null);
  // `?reason=idle` is set by the portal's `IdleSessionGuard` when it closed the session.
  const [searchParams] = useSearchParams();
  const idleNotice = searchParams.get('reason') === 'idle';

  const [step, setStep] = useState<Step>({ kind: 'credentials' });
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const finish = (me: MeDto): void => {
    dispatch(signedIn(me));
    navigate('/portal', { replace: true });
  };

  // Before the early return below: a hook may not be skipped on some renders.
  const passwordAttempts = useSignInAttempts();
  const passkey = usePasskeySignIn({
    autofill: true,
    onStart: () => {
      passwordAttempts.withdraw();
      setBusy(false);
      setError(null);
    },
    onSignedIn: (response) => finish(response.me),
    onFailure: (failure) => setError(t(failure.key, failure.params)),
  });

  // Already signed in as a customer — go straight in. An EMPLOYEE who lands here is left on the
  // form rather than bounced, because their session is not a portal session.
  if (status === 'signedIn' && external !== null && external.moduleId === 'gold') {
    return <Navigate to="/portal" replace />;
  }

  /** A password sign-in went through: offer a passkey on a device that can hold one, or go in. */
  const signedInWithPassword = async (
    response: Extract<LoginResponse, { totpRequired: false }>,
    { signal, waitOn }: SignInAttempt,
  ): Promise<void> => {
    const offer = await waitOn(shouldOfferPasskey(response, passkey.support));
    // Left meanwhile, or signed in with a passkey: the person is not taken from where they are.
    if (signal.aborted) return;
    if (offer) {
      setStep({
        kind: 'passkeyOffer',
        me: response.me,
        proof: { password },
      });
      return;
    }
    finish(response.me);
  };

  const submit = async (): Promise<void> => {
    // One sign-in at a time: a fingerprint still being tried is given up for the password.
    passkey.withdraw();
    const attempt = passwordAttempts.begin();
    const { signal, waitOn } = attempt;
    setBusy(true);
    setError(null);
    try {
      if (step.kind === 'credentials') {
        const response = await waitOn(loginRequest(identifier.trim(), password, signal));
        if (!response.totpRequired) {
          await signedInWithPassword(response, attempt);
          return;
        }
        setStep({ kind: 'totp', challengeToken: response.challengeToken });
        return;
      }
      if (step.kind !== 'totp') return;
      const response = await totpChallengeRequest(step.challengeToken, code);
      if (!response.totpRequired) await signedInWithPassword(response, attempt);
    } catch (e) {
      // Withdrawn: the page was left, or the person signed in with a passkey instead.
      if (signal.aborted) return;
      if (e instanceof ApiError && e.status < 500 && e.status !== 429) {
        setError(
          e.code === 'AUTH_ACCOUNT_NOT_ACTIVATED'
            ? t('gold.portal.login.notActivated')
            : t('gold.portal.login.failed'),
        );
        return;
      }
      // Nobody refused the name or the password: the connection dropped, or the system is down.
      const failure = loginFailure(e, navigator.onLine);
      setError(t(failure.key, failure.params));
    } finally {
      // Withdrawn, the page is already free, or busy with what took its place.
      if (!signal.aborted) setBusy(false);
    }
  };

  const onCredentials = step.kind === 'credentials';

  return (
    <div className="relative flex min-h-screen bg-white dark:bg-slate-950">
      {/*
        The picture panel. Black in BOTH themes, deliberately: it is a picture surface rather than
        a reading surface, and the artwork it holds is lit for black. The form beside it still
        follows the theme, so the toggle in the corner keeps meaning what it says.
      */}
      <aside className="relative hidden w-[46%] max-w-2xl overflow-hidden bg-[#0b0b0d] lg:flex lg:flex-col">
        <div
          className="pointer-events-none absolute -start-32 top-1/4 h-[28rem] w-[28rem] rounded-full bg-amber-500/20 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-32 -end-24 h-96 w-96 rounded-full bg-amber-600/10 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative flex flex-1 flex-col justify-between p-12 xl:p-16">
          <EgycashLockup onDark />

          <div className="my-8 flex min-h-0 flex-1 items-center justify-center">
            <div className="h-full max-h-[26rem] w-full max-w-md">
              <PortalLoginArt alt={t('gold.portal.login.artAlt')} />
            </div>
          </div>

          <div className="max-w-md space-y-4">
            <h2 className="text-3xl font-semibold leading-[1.2] tracking-tight text-white xl:text-4xl">
              {t('gold.portal.login.tagline')}
            </h2>
            <p className="text-base leading-relaxed text-slate-400">
              {t('gold.portal.login.taglineBody')}
            </p>
          </div>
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
            {/* On small screens the picture panel is hidden, so the mark is surfaced here. */}
            <div className="mb-10 lg:hidden">
              <EgycashLockup />
            </div>

            <header className="mb-8">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
                {onCredentials ? (
                  <>
                    {t('gold.portal.login.welcome')}{' '}
                    <span className="text-amber-600 dark:text-amber-400">
                      {t('gold.portal.login.welcomeAccent')}
                    </span>
                  </>
                ) : step.kind === 'passkeyOffer' ? (
                  t('platform.auth.passkey.offer.title')
                ) : (
                  t('gold.portal.login.totp')
                )}
              </h1>
              {step.kind !== 'passkeyOffer' && (
                <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                  {onCredentials
                    ? t('gold.portal.login.subtitle')
                    : t('gold.portal.login.totpHint')}
                </p>
              )}
            </header>

            {error === null && idleNotice && (
              <div
                role="status"
                className="mb-5 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
              >
                <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{t('auth.idle.signedOutNotice')}</span>
              </div>
            )}

            {error !== null && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <SlowSignInNotice slow={passwordAttempts.slow || passkey.slow} className="mb-5" />

            {step.kind === 'passkeyOffer' ? (
              <PasskeyOffer me={step.me} proof={step.proof} onDone={() => finish(step.me)} />
            ) : (
              <Form
                onSubmit={() => {
                  void submit();
                }}
              >
                {onCredentials ? (
                  <>
                    <Field label={t('gold.portal.login.username')} required>
                      <Input
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        autoComplete="username webauthn"
                        placeholder={t('gold.portal.login.usernamePlaceholder')}
                      />
                    </Field>
                    <Field label={t('gold.portal.login.password')} required>
                      <PasswordInput
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete="current-password"
                        placeholder={t('gold.portal.login.passwordPlaceholder')}
                      />
                    </Field>
                  </>
                ) : (
                  <Field label={t('gold.portal.login.totp')} required>
                    <Input
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                    />
                  </Field>
                )}

                <Button
                  type="submit"
                  disabled={busy}
                  className="w-full justify-center border-0 bg-gradient-to-r from-amber-400 to-amber-600 font-semibold text-black shadow-[0_8px_24px_-10px_rgba(217,119,6,0.9)] hover:from-amber-300 hover:to-amber-500 focus-visible:outline-amber-500 disabled:opacity-60"
                >
                  {busy ? t('gold.portal.login.busy') : t('gold.portal.login.submit')}
                </Button>
                {onCredentials && <PasskeySignInButton state={passkey} disabled={busy} />}
              </Form>
            )}

            <p className="mt-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {t('gold.portal.login.help')}
            </p>
          </div>
        </div>
      </main>
    </div>
  );
};
