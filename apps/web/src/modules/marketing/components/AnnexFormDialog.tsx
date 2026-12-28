// An annex's form (marketing-module-design §5.6, §7.1): make one of a contract, or correct a draft.
//
// Its kind, and whether it changes prices, are chosen as it is made and only said afterwards. A renewal
// opens filled in from the contract. An annex that changes prices starts with a copy of the contract's
// latest table on its first day, raised when a raise is typed; whoever has no key to write prices makes
// one that changes none.
import { useEffect, useState } from 'react';
import {
  MARKETING_ANNEX_KINDS,
  cairoYmd,
  type Locale,
  type MarketingAnnexDetailDto,
  type MarketingAnnexKind,
  type MarketingContractDetailDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { errorMessage } from '../../../shared/lib/errors';
import { carryEdits } from '../../../shared/lib/form-edits';
import { formatNumber } from '../../../shared/lib/format';
import { FormDialog } from '../../../shared/ui/FormDialog';
import { Checkbox, Field, Input, Select, Textarea } from '../../../shared/ui/form';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useCreateAnnex, useRereadAgreement, useUpdateAnnex } from '../api/agreements-queries';
import { dayProblemOf } from '../lib/agreement-form';
import {
  annexChanges,
  annexCreateBody,
  annexDates,
  annexFormFrom,
  increaseWrong,
  newAnnexForm,
  type AnnexForm,
} from '../lib/annex-form';
import { LONG_TEXT_MAX, TITLE_MAX } from '../lib/contract-form';
import { dayRefusal, isStale } from '../lib/refusals';

const P = 'marketing.annexes';

/** What the dialog is for: an annex to make of a contract, or one to correct. */
export type AnnexToWrite =
  { of: MarketingContractDetailDto; annex: null } | { of: null; annex: MarketingAnnexDetailDto };

export const AnnexFormDialog = ({
  open,
  onClose,
  write,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  write: AnnexToWrite;
  onCreated?: (annex: MarketingAnnexDetailDto) => void;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const mayPrice = can('marketingPrice.view') && can('marketingPrice.edit');
  const opened = (kind: MarketingAnnexKind): AnnexForm =>
    write.annex === null
      ? newAnnexForm(write.of, kind, mayPrice, cairoYmd(new Date()))
      : annexFormFrom(write.annex);
  // The annex the form was read from: the one opened, or — after a refused save — as it now is.
  const [base, setBase] = useState(write.annex);
  const [form, setForm] = useState<AnnexForm>(() => opened('amendment'));
  const [failure, setFailure] = useState<unknown>(null);
  const [reread, setReread] = useState(false);
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (!open) return;
    setBase(write.annex);
    setForm(opened('amendment'));
    setFailure(null);
    setReread(false);
    setTried(false);
  }, [open, write.annex, write.of]);
  const set = <K extends keyof AnnexForm>(key: K, value: AnnexForm[K]): void =>
    setForm((prev) => ({ ...prev, [key]: value }));
  /** Another kind starts from its own days; whatever the reader typed over the last one's stays. */
  const chooseKind = (kind: MarketingAnnexKind): void =>
    setForm((prev) => ({ ...carryEdits(opened(prev.kind), prev, opened(kind)), kind }));

  const create = useCreateAnnex();
  const update = useUpdateAnnex();
  const rereadAgreement = useRereadAgreement();
  const seesPrices = base === null ? can('marketingPrice.view') : base.pricesShown;
  const contract = base?.contract ?? write.annex?.contract ?? write.of;

  const required = useRequiredFields(
    [
      { key: 'subject', label: t(`${P}.fields.subject`), ok: form.subject.trim() !== '' },
      {
        key: 'effectiveFrom',
        label: t(`${P}.fields.effectiveFrom`),
        ok: form.effectiveFrom !== '',
      },
    ],
    open,
  );
  const dates = contract === null ? null : annexDates(form, contract);
  const refusedDay = dayRefusal(failure);
  const dayError = (field: string): string | undefined => {
    const key = dayProblemOf(field, tried ? dates : null) ?? dayProblemOf(field, refusedDay);
    return key === undefined ? undefined : t(key);
  };
  const wrongIncrease = form.changesPrices && increaseWrong(form);

  const save = async (): Promise<void> => {
    setTried(true);
    if (dates !== null || wrongIncrease) return;
    setFailure(null);
    setReread(false);
    try {
      if (base === null) {
        if (write.of === null) return;
        const made = await create.mutateAsync({
          contractId: write.of.id,
          body: annexCreateBody(form, seesPrices),
        });
        toast.success(t(`${P}.created`, { no: formatNumber(made.no, locale) }));
        onClose();
        onCreated?.(made);
        return;
      }
      await update.mutateAsync({
        id: base.id,
        body: { ...annexChanges(form, base), version: base.version },
      });
      toast.success(t(`${P}.updated`));
      onClose();
    } catch (error) {
      setFailure(error);
      if (base === null || !isStale(error)) return;
      const fresh = await rereadAgreement('annex', base.id).catch(() => null);
      if (fresh === null) return;
      setBase(fresh);
      setForm(carryEdits(annexFormFrom(base), form, annexFormFrom(fresh)));
      setReread(true);
    }
  };

  return (
    <FormDialog
      mark="marketing"
      open={open}
      onClose={onClose}
      size="lg"
      title={t(base === null ? `${P}.create` : `${P}.edit`)}
      {...(contract === null ? {} : { description: `${contract.title} — ${contract.code}` })}
      required={required}
      onSave={save}
      busy={create.isPending || update.isPending}
      error={
        failure === null
          ? null
          : reread
            ? t('marketing.errors.stale')
            : errorMessage(failure, locale)
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label={t(`${P}.fields.kind`)}
          hint={t(`${P}.kindHints.${form.kind}`)}
          className="sm:col-span-2"
        >
          {base === null ? (
            <Select
              value={form.kind}
              onChange={(e) => chooseKind(e.target.value as MarketingAnnexKind)}
            >
              {/* A correction puts prices right, so it is for whoever may write them. */}
              {MARKETING_ANNEX_KINDS.filter((kind) => mayPrice || kind !== 'correction').map(
                (kind) => (
                  <option key={kind} value={kind}>
                    {t(`${P}.kinds.${kind}`)}
                  </option>
                ),
              )}
            </Select>
          ) : (
            <p className="py-2 text-sm text-slate-800 dark:text-slate-100">
              {t(`${P}.kinds.${base.kind}`)}
            </p>
          )}
        </Field>
        <Field
          label={t(`${P}.fields.subject`)}
          hint={t(`${P}.fields.subjectHint`)}
          required
          missing={required.isMissing('subject')}
          className="sm:col-span-2"
        >
          <Input
            dir="auto"
            value={form.subject}
            maxLength={TITLE_MAX}
            onChange={(e) => set('subject', e.target.value)}
          />
        </Field>
        <Field
          label={t(`${P}.fields.effectiveFrom`)}
          required
          missing={required.isMissing('effectiveFrom')}
          error={dayError('effectiveFrom')}
        >
          <Input
            type="date"
            dir="ltr"
            value={form.effectiveFrom}
            onChange={(e) => set('effectiveFrom', e.target.value)}
          />
        </Field>
        <Field
          label={t(`${P}.fields.newEndsOn`)}
          hint={t(`${P}.fields.newEndsOnHint`)}
          error={dayError('newEndsOn')}
        >
          <Input
            type="date"
            dir="ltr"
            value={form.newEndsOn}
            onChange={(e) => set('newEndsOn', e.target.value)}
          />
        </Field>
        {seesPrices ? (
          <Field label={t('marketing.contracts.fields.notes')} className="sm:col-span-2">
            <Textarea
              dir="auto"
              rows={2}
              value={form.notes}
              maxLength={LONG_TEXT_MAX}
              onChange={(e) => set('notes', e.target.value)}
            />
          </Field>
        ) : (
          <p className="text-sm text-slate-500 dark:text-slate-400 sm:col-span-2">
            {t('marketing.agreements.textsWithheld')}
          </p>
        )}
        {base === null && !mayPrice && form.kind === 'renewal' && (
          <p className="text-sm text-slate-500 dark:text-slate-400 sm:col-span-2">
            {t(`${P}.renewalKeepsPrices`)}
          </p>
        )}
        {base === null && mayPrice && (
          <div className="sm:col-span-2">
            <Checkbox
              label={t(`${P}.fields.changesPrices`)}
              checked={form.changesPrices}
              onChange={(e) => set('changesPrices', e.target.checked)}
            />
          </div>
        )}
        {base === null && form.changesPrices && (
          <Field
            label={t('marketing.prices.rebase.increase')}
            hint={t('marketing.prices.rebase.increaseHint')}
            error={wrongIncrease ? t('marketing.contracts.errors.increase') : undefined}
          >
            <Input
              rule="decimal"
              dir="ltr"
              value={form.increase}
              onChange={(e) => set('increase', e.target.value)}
            />
          </Field>
        )}
      </div>
    </FormDialog>
  );
};
