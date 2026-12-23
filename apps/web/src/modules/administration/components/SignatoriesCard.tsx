// Who signs the purchasing papers (P3 plan §4.1, §8.3, §9.4): a title and a name for each of the three
// roles, in the order they sign. They are platform settings saved under the policy's own key, so this
// card has its own Save beside the bands' and no version.
//
// A NAME MAY BE BLANK: the paper then prints a line for the pen, and it is how a name is taken off. A
// title may not. Only what changed is sent, so a page opened before someone else's save does not
// write the old values back; what they saved shows in every box the reader has not typed in.
//
// A SAVE CUT SHORT HAS STORED SOME OF THEM: the six are saved one by one, whatever the refusal says.
// So the policy is read again after any failure, and what was stored stops counting as a change. The
// alert is said first and never waits for that read: with no connection both fail, and a second Save
// completes the first either way.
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
  pressedSignatories,
  readSignatories,
  signatoryChanges,
  type HeldSignatories,
  type SignatoryForm,
} from '../lib/procurement-policy-form';

const P = 'administration.procurementPolicy';

export const SignatoriesCard = ({
  signatories,
}: {
  signatories: readonly AdministrationSignatoryDto[];
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [state, setHeld] = useState<HeldSignatories>(() => holdSignatories(signatories));
  const [failure, setFailure] = useState<unknown>(null);
  const alertRef = useRef<HTMLParagraphElement | null>(null);
  const update = useSaveSignatories();
  const reread = useRereadProcurementPolicy();

  // What was just read under the boxes is taken while rendering and stored, as the bands' card does.
  // While a save is out it waits for the answer, which says first whether what was sent is stored.
  const held = update.isPending ? state : readSignatories(state, signatories);
  if (held !== state) setHeld(held);
  const { form } = held;
  const changed = signatoryChanges(held).length > 0;

  useEffect(() => {
    if (failure !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failure]);

  const required = useRequiredFields(
    ADMINISTRATION_SIGNATORY_ROLES.map((role) => ({
      key: role,
      label: t(`${P}.signatories.titleOf`, { role: t(`${P}.signatories.roles.${role}`) }),
      ok: form[`${role}Title`].trim() !== '',
    })),
    held.round,
  );

  // As in the bands' card, a refusal is said no more once an edit leaves nothing to save, or starts
  // from nothing to save: what a save cut short had stored all of, once it was read again.
  const type = (name: keyof SignatoryForm, typed: string): void => {
    const write = (current: HeldSignatories): HeldSignatories => ({
      ...current,
      form: { ...current.form, [name]: typed },
    });
    setHeld(write);
    if (!changed || signatoryChanges(write(held)).length === 0) setFailure(null);
  };

  const save = async (): Promise<void> => {
    const pressed = pressedSignatories(held);
    setHeld(pressed);
    setFailure(null);
    try {
      await update.mutateAsync({ signatories: signatoryChanges(pressed) });
      setHeld(landedSignatories);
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
      onChange={(e) => type(name, e.target.value)}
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
