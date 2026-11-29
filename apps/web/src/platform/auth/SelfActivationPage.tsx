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
// ONE MESSAGE FOR ALMOST EVERYTHING. An unknown code, a national ID that does not match and
// somebody who has left all read the same, so the screen cannot be used to ask whether a person
// works here. The single exception is the mobile: when the code and the national ID matched and
// only the number did not, the employee is told their registered number is different and sent to
// HR — the owner asked for that by name, and the server spends an attempt budget to say it.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ErrorCodes } from '@ecms/contracts';
import { useT } from '../localization/useT';
import { Button } from '../../shared/ui';
import { Field, Form, Input } from '../../shared/ui/form';
import { selfActivationRequest } from './api';
import { ApiError } from '../../shared/lib/api-client';

export const SelfActivationPage = (): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const [employeeCode, setEmployeeCode] = useState('');
  const [phone, setPhone] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { token } = await selfActivationRequest({ employeeCode, phone, nationalId });
      // The existing setup screen takes it from here: same password policy, same requirements.
      navigate(`/activate?token=${encodeURIComponent(token)}`, { replace: true });
    } catch (caught: unknown) {
      const mismatch =
        caught instanceof ApiError &&
        caught.code === ErrorCodes.AUTH_SELF_ACTIVATION_PHONE_MISMATCH;
      setError(
        t(
          mismatch
            ? 'platform.auth.selfActivation.phoneMismatch'
            : 'platform.auth.selfActivation.refused',
        ),
      );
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

      <Form onSubmit={() => void submit()} className="mt-6">
        {error !== null && (
          <p
            role="alert"
            className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200"
          >
            {error}
          </p>
        )}
        <Field label={t('platform.auth.selfActivation.employeeCode')} htmlFor="sa-code">
          <Input
            id="sa-code"
            required
            autoComplete="username"
            inputMode="text"
            value={employeeCode}
            onChange={(e) => setEmployeeCode(e.target.value)}
          />
        </Field>
        <Field label={t('platform.auth.selfActivation.phone')} htmlFor="sa-phone">
          <Input
            id="sa-phone"
            required
            autoComplete="tel"
            inputMode="tel"
            dir="ltr"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </Field>
        <Field label={t('platform.auth.selfActivation.nationalId')} htmlFor="sa-nid">
          <Input
            id="sa-nid"
            required
            inputMode="numeric"
            dir="ltr"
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
