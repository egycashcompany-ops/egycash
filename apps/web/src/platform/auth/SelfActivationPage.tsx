// «تفعيل الحساب» — the way an employee who has never signed in gets a login, from the sign-in
// screen itself.
//
// Three fields, because the company accepts all three together as "this is me" (the owner's
// ruling of 29 November): the employee code on their card, the mobile the company holds for them,
// and their national ID. On success the server hands back the one-time setup token and this page
// steps aside — the browser goes to `/activate?token=…`, the SAME screen a setup link opens, so
// the first password is chosen under the same policy and the same requirements list as everybody
// else's. Nothing about choosing a password is reimplemented here.
//
// ONE MESSAGE FOR WHAT MUST NOT BE TOLD APART. An unknown code, a national ID that does not match
// and somebody who has left all read the same, so the screen cannot be used to ask whether a person
// works here. The rest have their own (`self-activation-failure.ts`): among them the mobile, when
// the code and the national ID matched and only the number did not. The owner asked for that by
// name, and the server spends an attempt budget to say it.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useT } from '../localization/useT';
import { Button } from '../../shared/ui';
import { Field, Form, Input } from '../../shared/ui/form';
import { useRequiredFields } from '../../shared/ui/required-fields';
import { selfActivationRequest } from './api';
import { selfActivationFailure } from './self-activation-failure';

/** Every national ID the registry holds has these many digits, and every mobile eleven. */
const NATIONAL_ID_DIGITS = 14;
/** One fewer than a mobile has: the server takes one typed without its leading zero. */
const SHORTEST_MOBILE = 10;

const digitsIn = (value: string): number => value.replace(/\D/gu, '').length;

export const SelfActivationPage = (): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const [employeeCode, setEmployeeCode] = useState('');
  const [phone, setPhone] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ReturnType<typeof selfActivationFailure> | null>(null);
  // The answer is drawn above the boxes and the button is below them: on a small phone with its
  // keyboard open, the press would look like nothing happened.
  const answer = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (failure !== null) answer.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failure]);

  // A digit short is caught here, where it costs nothing: sent, it uses up an attempt and comes back
  // as the one answer that may not say which box was wrong.
  const required = useRequiredFields([
    {
      key: 'employeeCode',
      label: t('platform.auth.selfActivation.employeeCode'),
      ok: digitsIn(employeeCode) > 0,
    },
    {
      key: 'phone',
      label: t('platform.auth.selfActivation.phone'),
      ok: digitsIn(phone) >= SHORTEST_MOBILE,
    },
    {
      key: 'nationalId',
      label: t('platform.auth.selfActivation.nationalId'),
      ok: digitsIn(nationalId) === NATIONAL_ID_DIGITS,
    },
  ]);
  /** What a box marked for its length says; an empty one says «حقل مطلوب» by itself. */
  const lengthNote = (key: 'phone' | 'nationalId', value: string): { error?: string } =>
    required.isMissing(key) && digitsIn(value) > 0
      ? {
          error: t(`platform.auth.selfActivation.${key}Length`, { count: digitsIn(value) }),
        }
      : {};

  const submit = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      const { token } = await selfActivationRequest({ employeeCode, phone, nationalId });
      // The existing setup screen takes it from here: same password policy, same requirements.
      navigate(`/activate?token=${encodeURIComponent(token)}`, { replace: true });
    } catch (caught: unknown) {
      setFailure(selfActivationFailure(caught, navigator.onLine));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-md px-4 py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
        {t('platform.auth.selfActivation.title')}
      </h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
        {t('platform.auth.selfActivation.intro')}
      </p>

      <Form onSubmit={required.guard(submit)} className="mt-6">
        {failure !== null && (
          <div
            ref={answer}
            role="alert"
            className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <p>{t(failure.key, failure.params)}</p>
            {failure.key === 'platform.auth.selfActivation.alreadyActive' && (
              <Link to="/login" className="mt-2 inline-flex font-semibold underline">
                {t('platform.auth.login.submit')}
              </Link>
            )}
          </div>
        )}
        <Field
          label={t('platform.auth.selfActivation.employeeCode')}
          htmlFor="sa-code"
          hint={t('platform.auth.selfActivation.employeeCodeHint')}
          missing={required.isMissing('employeeCode')}
        >
          <Input
            id="sa-code"
            required
            autoComplete="username"
            rule="digits"
            value={employeeCode}
            onChange={(e) => setEmployeeCode(e.target.value)}
          />
        </Field>
        <Field
          label={t('platform.auth.selfActivation.phone')}
          htmlFor="sa-phone"
          missing={required.isMissing('phone')}
          {...lengthNote('phone', phone)}
        >
          <Input
            id="sa-phone"
            required
            autoComplete="tel"
            rule="phone"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </Field>
        <Field
          label={t('platform.auth.selfActivation.nationalId')}
          htmlFor="sa-nid"
          hint={t('platform.auth.selfActivation.nationalIdHint')}
          missing={required.isMissing('nationalId')}
          {...lengthNote('nationalId', nationalId)}
        >
          <Input
            id="sa-nid"
            required
            rule="digits"
            value={nationalId}
            onChange={(e) => setNationalId(e.target.value)}
          />
        </Field>
        <Button type="submit" loading={busy} className="mt-2 w-full">
          {t('platform.auth.selfActivation.submit')}
        </Button>
      </Form>

      <p className="mt-6 text-center text-sm">
        <Link to="/login" className="font-medium text-brand-700 hover:underline dark:text-brand-300">
          {t('platform.auth.selfActivation.backToLogin')}
        </Link>
      </p>
    </div>
  );
};
