// Who signs the purchasing papers (P3 plan §4.1, §8.3, §9.4): a title and a name for each of the three
// roles, in the order they sign. They are platform settings saved under the policy's own key, so this
// card has its own Save beside the bands' and no version.
//
// A NAME MAY BE BLANK: the paper then prints a line for the pen, and it is how a name is taken off. A
// title may not. Only what changed is sent, so a page opened before someone else's save does not
// write the old values back; what they saved shows in every box the reader has not typed in, and in the
// one being typed in once it is left, if nothing was typed in it after all.
//
// A SAVE CUT SHORT HAS STORED SOME OF THEM: the six are saved one by one, whatever the refusal says.
// So the policy is read again after any failure, and what was stored stops counting as a change. The
// alert is said first and never waits for that read: with no connection both fail, and a second Save
// completes the first either way. Until a read tells what was stored, the alert stays and a value
// typed back is still to save, for the one before it may be in force.
import { useEffect, useRef, useState } from 'react';
import {
  ADMINISTRATION_SIGNATORY_ROLES,
  type AdministrationSignatoryDto,
  type AdministrationSignatoryRole,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Field, Form, FormActions, Input } from '../../../shared/ui/form';
import { MissingFieldsBanner, useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { useRereadProcurementPolicy, useSaveSignatories } from '../api/procurement-policy-queries';
import {
  SIGNATORY_TEXT_MAX,
  holdSignatories,
  landedSignatories,
  leftSignatories,
  pressedSignatories,
  readSignatories,
  signatoryChanges,
  withSignatoryText,
  type HeldSignatories,
  type SignatoryForm,
} from '../lib/procurement-policy-form';

const P = 'administration.procurementPolicy';

export const SignatoriesCard = ({
  signatories,
  readAt,
}: {
  signatories: readonly AdministrationSignatoryDto[];
  /** When they were read: the same values read again after a save are what is in force. */
  readAt: number;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [state, setHeld] = useState<HeldSignatories>(() => holdSignatories(signatories, readAt));
  const [failure, setFailure] = useState<unknown>(null);
  const alertRef = useRef<HTMLParagraphElement | null>(null);
  const update = useSaveSignatories();
  const reread = useRereadProcurementPolicy();

  // What was just read under the boxes is taken while rendering and stored, as the bands' card does.
  const held = readSignatories(state, signatories, readAt, update.isPending);
  if (held !== state) setHeld(held);
  const { form } = held;
  const changed = signatoryChanges(held).length > 0;
  // As in the bands' card, a failure is said while something of it is left to save, and no more once
  // a read finds its save stored after all.
  if (failure !== null && (!changed || held.found > state.found)) setFailure(null);

  useEffect(() => {
    if (failure !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failure]);

  useEffect(() => {
    if (held.found > 0) toast.success(t(`${P}.signatories.saved`));
  }, [held.found]);

  const required = useRequiredFields(
    ADMINISTRATION_SIGNATORY_ROLES.map((role) => ({
      key: role,
      label: t(`${P}.signatories.titleOf`, { role: t(`${P}.signatories.roles.${role}`) }),
      ok: form[`${role}Title`].trim() !== '',
    })),
    held.round,
  );

  const save = async (): Promise<void> => {
    const pressed = pressedSignatories(held);
    setHeld(pressed);
    setFailure(null);
    try {
      await update.mutateAsync({ signatories: signatoryChanges(pressed) });
      setHeld((current) => landedSignatories(current, pressed));
      toast.success(t(`${P}.signatories.saved`));
    } catch (error) {
      setFailure(error);
      await reread().catch(() => null);
    }
  };

  const box = (name: keyof SignatoryForm): JSX.Element => (
    <Input
      id={`signatory-${name}`}
      dir="rtl"
      maxLength={SIGNATORY_TEXT_MAX}
      value={form[name]}
      onChange={(e) => {
        const typed = e.target.value;
        setHeld((current) => withSignatoryText(current, name, typed));
      }}
      // `onChange` says nothing of a text put back over itself, which more may follow.
      onInput={() => setHeld((current) => withSignatoryText(current, name, current.form[name]))}
      onBlur={() => setHeld(leftSignatories)}
    />
  );

  const block = (role: AdministrationSignatoryRole): JSX.Element => (
    <section
      key={role}
      data-signatory={role}
      aria-labelledby={`signatory-${role}`}
      className="space-y-3"
    >
      <div className="space-y-1">
        <h4
          id={`signatory-${role}`}
          className="border-b border-slate-200 pb-1 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
        >
          {t(`${P}.signatories.roles.${role}`)}
        </h4>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t(`${P}.signatories.signs.${role}`)}
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label={t(`${P}.signatories.fields.title`)}
          required
          missing={required.isMissing(role)}
          htmlFor={`signatory-${role}Title`}
        >
          {box(`${role}Title`)}
        </Field>
        <Field label={t(`${P}.signatories.fields.name`)} htmlFor={`signatory-${role}Name`}>
          {box(`${role}Name`)}
        </Field>
      </div>
    </section>
  );

  return (
    <Card>
      <CardHeader title={t(`${P}.signatories.title`)} description={t(`${P}.signatories.hint`)} />
      <CardBody>
        <Form onSubmit={required.guard(save)}>
          <MissingFieldsBanner missing={required.missing} attempt={required.attempt} />
          {failure !== null && (
            <p
              ref={alertRef}
              role="alert"
              data-administration-refusal=""
              className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
            >
              {errorMessage(failure, locale)}
            </p>
          )}
          {ADMINISTRATION_SIGNATORY_ROLES.map(block)}
          <FormActions>
            <Button type="submit" loading={update.isPending} disabled={!changed}>
              {t('common.save')}
            </Button>
          </FormActions>
        </Form>
      </CardBody>
    </Card>
  );
};
