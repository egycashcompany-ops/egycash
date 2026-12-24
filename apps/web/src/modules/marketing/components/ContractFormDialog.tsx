// A contract's form (marketing-module-design §5.5): draft a new one, or correct a draft — a dialog, never
// a route, after the module's own client form.
//
// THE END follows the term until somebody types another day in its box. THE TEXTS THAT MAY STATE AN AMOUNT
// (§8) are drawn for a reader who sees prices alone, and a line says so to anyone else. No paper and no
// price here: a contract's papers are filed on its page, and its first price table is made with it, empty.
//
// A save refused for a moved version overwrites nothing: the form reads the contract afresh, lays the
// reader's own changes over it (`carryEdits`) and says so.
import { useEffect, useState } from 'react';
import {
  MARKETING_CONTRACT_MAX_SERVICES,
  MARKETING_RENEWAL_MODES,
  type Locale,
  type MarketingContractDetailDto,
  type MarketingRenewalMode,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { errorMessage } from '../../../shared/lib/errors';
import { carryEdits } from '../../../shared/lib/form-edits';
import { formatNumber, localized } from '../../../shared/lib/format';
import { FormDialog } from '../../../shared/ui/FormDialog';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Field, Input, Select, Textarea } from '../../../shared/ui/form';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  useCreateContract,
  useRereadAgreement,
  useUpdateContract,
} from '../api/agreements-queries';
import { useWholeList } from '../api/lists-queries';
import { dayProblemOf } from '../lib/agreement-form';
import { formatDay } from '../lib/agreement-view';
import {
  LONG_TEXT_MAX,
  REFERENCE_MAX,
  RENEWAL_NOTE_MAX,
  TITLE_MAX,
  contractChanges,
  contractCreateBody,
  contractDates,
  contractFormFrom,
  contractNumberProblems,
  contractRequired,
  isFilled,
  workedOutEnd,
  type ContractForm,
} from '../lib/contract-form';
import { dayRefusal, isStale, retiredChoices } from '../lib/refusals';
import { ClientPicker } from './ClientPicker';
import { SignatoryBoxes, SignatoryFields } from './SignatoryFields';

const P = 'marketing.contracts';

export const ContractFormDialog = ({
  open,
  onClose,
  contract,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  /** null → a new contract. */
  contract: MarketingContractDetailDto | null;
  onCreated?: (contract: MarketingContractDetailDto) => void;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // The contract the form was read from: the one opened, or — after a refused save — as it now is.
  const [base, setBase] = useState(contract);
  const [form, setForm] = useState<ContractForm>(contractFormFrom(contract));
  const [failure, setFailure] = useState<unknown>(null);
  const [reread, setReread] = useState(false);
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (!open) return;
    setBase(contract);
    setForm(contractFormFrom(contract));
    setFailure(null);
    setReread(false);
    setTried(false);
  }, [open, contract]);
  const set = <K extends keyof ContractForm>(key: K, value: ContractForm[K]): void =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const services = useWholeList('services', open);
  const create = useCreateContract();
  const update = useUpdateContract();
  const rereadAgreement = useRereadAgreement();
  const seesPrices = base === null ? can('marketingPrice.view') : base.pricesShown;

  // What the contract already names stays choosable though it was retired since.
  const named = new Set(base?.services.map((service) => service.id));
  const offered = (services.data ?? []).filter((row) => row.isActive || named.has(row.id));

  const filled = contractRequired(form);
  const required = useRequiredFields(
    [
      { key: 'title', label: t(`${P}.fields.title`), ok: filled.title },
      { key: 'client', label: t(`${P}.fields.client`), ok: filled.client },
      { key: 'services', label: t(`${P}.fields.services`), ok: filled.services },
      { key: 'startsOn', label: t(`${P}.fields.startsOn`), ok: filled.startsOn },
      { key: 'renewalMode', label: t(`${P}.fields.renewalMode`), ok: filled.renewalMode },
      { key: 'ourSignatory', label: t(`${P}.signatories.ours`), ok: filled.ourSignatory },
      ...filled.clientSignatories.map((ok, i) => ({
        key: `signatory-${String(i)}`,
        label: t(`${P}.signatories.nameOf`, { n: formatNumber(i + 1, locale) }),
        ok,
      })),
    ],
    open,
  );
  const tooManyServices = form.serviceIds.length > MARKETING_CONTRACT_MAX_SERVICES;
  const numbers = contractNumberProblems(form);
  const dates = contractDates(form);
  const refusedDay = dayRefusal(failure);
  const retired = retiredChoices(failure);
  /** A day's own problem, once Save was pressed; or the server's. */
  const dayError = (field: string): string | undefined => {
    const key = dayProblemOf(field, tried ? dates : null) ?? dayProblemOf(field, refusedDay);
    return key === undefined ? undefined : t(key);
  };
  const numberError = (field: keyof typeof numbers): string | undefined =>
    numbers[field] ? t(`${P}.errors.${field}`) : undefined;
  const retiredError = (field: string): string | undefined =>
    retired.includes(field) ? t('marketing.errors.retired') : undefined;

  const save = async (): Promise<void> => {
    setTried(true);
    if (!isFilled(form) || dates !== null || Object.values(numbers).includes(true)) return;
    if (tooManyServices) return;
    setFailure(null);
    setReread(false);
    try {
      if (base === null) {
        const made = await create.mutateAsync(contractCreateBody(form, seesPrices));
        toast.success(t(`${P}.created`, { code: made.code }));
        onClose();
        onCreated?.(made);
        return;
      }
      await update.mutateAsync({
        id: base.id,
        body: { ...contractChanges(form, base), version: base.version },
      });
      toast.success(t(`${P}.updated`));
      onClose();
    } catch (error) {
      setFailure(error);
      if (base === null || !isStale(error)) return;
      const fresh = await rereadAgreement('contract', base.id).catch(() => null);
      if (fresh === null) return;
      setBase(fresh);
      setForm(carryEdits(contractFormFrom(base), form, contractFormFrom(fresh)));
      setReread(true);
    }
  };

  const termEnd = workedOutEnd(form);
  return (
    <FormDialog
      mark="marketing"
      open={open}
      onClose={onClose}
      size="lg"
      tall
      title={t(base === null ? `${P}.create` : `${P}.edit`)}
      {...(base === null ? {} : { description: `${base.title} — ${base.code}` })}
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
        {/* First, since the focus opens on it: the client's picker opens its list as it takes the focus. */}
        <Field
          label={t(`${P}.fields.title`)}
          required
          missing={required.isMissing('title')}
          className="sm:col-span-2"
        >
          <Input
            dir="auto"
            value={form.title}
            maxLength={TITLE_MAX}
            onChange={(e) => set('title', e.target.value)}
          />
        </Field>
        <Field
          label={t(`${P}.fields.client`)}
          required
          missing={required.isMissing('client')}
          error={retiredError('clientId')}
        >
          <ClientPicker picked={form.client} onPick={(client) => set('client', client)} />
        </Field>
        <Field label={t(`${P}.fields.clientReference`)} hint={t(`${P}.fields.clientReferenceHint`)}>
          <Input
            dir="auto"
            value={form.clientReference}
            maxLength={REFERENCE_MAX}
            onChange={(e) => set('clientReference', e.target.value)}
          />
        </Field>
        <Field
          label={t(`${P}.fields.services`)}
          required
          missing={required.isMissing('services')}
          className="sm:col-span-2"
          error={
            services.isError && services.data === undefined
              ? t(`${P}.errors.servicesFailed`)
              : tooManyServices
                ? t(`${P}.errors.tooManyServices`, {
                    max: formatNumber(MARKETING_CONTRACT_MAX_SERVICES, locale),
                  })
                : retiredError('serviceId')
          }
        >
          <MultiSelect
            clearable
            showSelectedValues
            summaryMax={MARKETING_CONTRACT_MAX_SERVICES}
            fullWidth
            panelWidth="w-full"
            className="w-full"
            label={t(`${P}.fields.services`)}
            placeholder={t('common.select')}
            options={offered.map((row) => ({ value: row.id, label: localized(row.name, locale) }))}
            value={form.serviceIds}
            onChange={(ids) => set('serviceIds', ids)}
          />
        </Field>

        <Field
          label={t(`${P}.fields.startsOn`)}
          required
          missing={required.isMissing('startsOn')}
          error={dayError('startsOn')}
        >
          <Input
            type="date"
            dir="ltr"
            value={form.startsOn}
            onChange={(e) => set('startsOn', e.target.value)}
          />
        </Field>
        <Field
          label={t(`${P}.fields.termMonths`)}
          error={numberError('termMonths') ?? dayError('termMonths')}
        >
          <Input
            rule="integer"
            dir="ltr"
            value={form.termMonths}
            onChange={(e) => set('termMonths', e.target.value)}
          />
        </Field>
        <Field
          label={t(`${P}.fields.endsOn`)}
          hint={
            form.endsOn === '' && termEnd !== null
              ? t(`${P}.fields.endsOnWorkedOut`, { date: formatDay(termEnd, locale) })
              : t(`${P}.fields.endsOnHint`)
          }
          error={dayError('endsOn')}
        >
          <Input
            type="date"
            dir="ltr"
            value={form.endsOn}
            onChange={(e) => set('endsOn', e.target.value)}
          />
        </Field>
        <Field
          label={t(`${P}.fields.renewalMode`)}
          required
          missing={required.isMissing('renewalMode')}
        >
          <Select
            value={form.renewalMode}
            onChange={(e) => set('renewalMode', e.target.value as MarketingRenewalMode | '')}
          >
            <option value="">{t('common.select')}</option>
            {MARKETING_RENEWAL_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {t(`marketing.agreements.renewal.${mode}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t(`${P}.fields.noticeDays`)} error={numberError('noticeDays')}>
          <Input
            rule="integer"
            dir="ltr"
            value={form.noticeDays}
            onChange={(e) => set('noticeDays', e.target.value)}
          />
        </Field>
        <Field
          label={t(`${P}.fields.increase`)}
          hint={t(`${P}.fields.increaseHint`)}
          error={numberError('increase')}
        >
          <Input
            rule="decimal"
            dir="ltr"
            value={form.increase}
            onChange={(e) => set('increase', e.target.value)}
          />
        </Field>
        <Field
          label={t(`${P}.fields.vat`)}
          hint={t(`${P}.fields.vatHint`)}
          error={numberError('vat')}
        >
          <Input
            rule="decimal"
            dir="ltr"
            value={form.vat}
            onChange={(e) => set('vat', e.target.value)}
          />
        </Field>

        {seesPrices ? (
          (
            [
              ['renewalNote', RENEWAL_NOTE_MAX],
              ['paymentTerms', LONG_TEXT_MAX],
              ['penalties', LONG_TEXT_MAX],
              ['notes', LONG_TEXT_MAX],
            ] as const
          ).map(([field, max]) => (
            <Field key={field} label={t(`${P}.fields.${field}`)} className="sm:col-span-2">
              <Textarea
                dir="auto"
                rows={2}
                value={form[field]}
                maxLength={max}
                onChange={(e) => set(field, e.target.value)}
              />
            </Field>
          ))
        ) : (
          <p className="text-sm text-slate-500 dark:text-slate-400 sm:col-span-2">
            {t('marketing.agreements.textsWithheld')}
          </p>
        )}
      </div>

      <fieldset className="border-t border-slate-200 pt-4 dark:border-slate-800">
        <h3 className="mb-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
          {t(`${P}.signatories.ours`)}
        </h3>
        <SignatoryBoxes
          row={form.ourSignatory}
          required={false}
          missing={required.isMissing('ourSignatory')}
          onChange={(row) => set('ourSignatory', row)}
        />
      </fieldset>
      <SignatoryFields
        rows={form.clientSignatories}
        onChange={(rows) => set('clientSignatories', rows)}
        nameMissing={(index) => required.isMissing(`signatory-${String(index)}`)}
      />
    </FormDialog>
  );
};
