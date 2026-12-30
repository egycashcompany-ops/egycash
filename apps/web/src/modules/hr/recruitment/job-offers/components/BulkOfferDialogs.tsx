// «قبول المحدد» and «رفض المحدد» on «عروض العمل» — one answer for everybody ticked. Accepting stays
// closed until every candidate has a branch and a department (and a job): what their record lacks is
// picked once for everyone, or person by person. The branch also decides the first three digits of the
// employee code.
import { useState } from 'react';
import { type JobOfferDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { Button } from '../../../../../shared/ui/Button';
import { Dialog } from '../../../../../shared/ui/Dialog';
import { SearchableSelect, type SearchableOption } from '../../../../../shared/ui/SearchableSelect';
import { Field, Textarea } from '../../../../../shared/ui/form';
import { localized } from '../../../../../shared/lib/format';
import {
  useBranchOptions,
  useDepartmentReferenceOptions,
  useJobTitleReferenceOptions,
} from '../../../../organization/shared/references';
import { useBulkRespondJobOffers } from '../api/job-offer-queries';
import { offerPlacement } from './OfferPlacement';
import { missingOf, placementOf, suitsDepartment, type Picks } from './bulk-placement';

interface BulkDialogProps {
  offers: JobOfferDto[];
  onClose: () => void;
  onDone: () => void;
}

/** One list of the dialog; `person` tells the same list of two candidates apart to a screen reader. */
const UnitSelect = ({
  label,
  person,
  value,
  onChange,
  options,
  loading,
  disabled = false,
}: {
  label: string;
  person?: string;
  value: string | undefined;
  onChange: (id: string) => void;
  options: SearchableOption[];
  loading: boolean;
  disabled?: boolean;
}): JSX.Element => {
  const t = useT();
  return (
    <Field label={label} required={person !== undefined}>
      <SearchableSelect
        value={value ?? ''}
        onChange={onChange}
        options={options}
        placeholder={t('offers.form.selectRef')}
        loading={loading}
        disabled={disabled}
        ariaLabel={person === undefined ? label : `${label} — ${person}`}
      />
    </Field>
  );
};

export const BulkAcceptOffersDialog = ({ offers, onClose, onDone }: BulkDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const respond = useBulkRespondJobOffers(onDone);
  const branches = useBranchOptions();
  const departments = useDepartmentReferenceOptions();
  const jobTitles = useJobTitleReferenceOptions();
  const [picks, setPicks] = useState<Record<string, Picks>>({});
  const [everyone, setEveryone] = useState<Picks>({});

  const units = departments.data ?? [];
  const people = offers.map((offer) => {
    const known = offerPlacement(offer);
    const picked = picks[offer.id] ?? {};
    return { offer, picked, asks: missingOf(known), placed: placementOf(known, picked, units) };
  });
  const asked = people.filter((p) => p.asks.job || p.asks.branch || p.asks.department);
  const left = people.filter(({ placed }) => Object.values(placed).includes(null)).length;
  const ready = departments.data !== undefined && left === 0;

  const pick = (id: string, change: Picks): void =>
    setPicks((current) => ({ ...current, [id]: { ...current[id], ...change } }));
  const pickBranchForAll = (branchId: string): void => {
    setEveryone({ branchId });
    for (const p of asked) if (p.asks.branch) pick(p.offer.id, { branchId, departmentId: '' });
  };
  const pickDepartmentForAll = (departmentId: string): void => {
    setEveryone((current) => ({ ...current, departmentId }));
    for (const p of asked) {
      if (suitsDepartment(p.asks, p.placed.branchId, departmentId, units)) pick(p.offer.id, { departmentId });
    }
  };

  const options = (list: readonly { id: string; name: { ar: string; en: string } }[]): SearchableOption[] =>
    list.map((u) => ({ value: u.id, label: localized(u.name, locale) }));
  const branchOptions = options(branches.data ?? []);
  const departmentsIn = (branchId: string | null | undefined): SearchableOption[] =>
    options(units.filter((d) => d.parentId === branchId));

  const submit = (): void => {
    if (!ready) return;
    respond.mutate({
      action: 'accept',
      ids: offers.map((o) => o.id),
      placements: asked.map(({ offer, placed }) => ({
        id: offer.id,
        branchId: placed.branchId ?? undefined,
        departmentId: placed.departmentId ?? undefined,
        jobTitleId: placed.jobTitleId ?? undefined,
      })),
    });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      tall={asked.length > 0}
      dismissOnOutsideClick={false}
      title={t('offers.actions.acceptSelected')}
      description={t('offers.accept.all', { n: offers.length })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
          <Button loading={respond.isPending} disabled={!ready} onClick={submit} data-bulk-accept="true">
            {t('offers.actions.accept')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {left === 0 ? t('offers.accept.allComplete') : t('offers.accept.allMissing', { n: left })}
        </p>
        {asked.length > 1 && (
          <fieldset className="rounded-lg border border-brand-200 p-3 dark:border-brand-900/60">
            <legend className="px-1 text-sm font-medium">{t('offers.accept.forEveryone')}</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <UnitSelect
                label={t('offers.form.branch')}
                value={everyone.branchId}
                onChange={pickBranchForAll}
                options={branchOptions}
                loading={branches.isLoading}
              />
              <UnitSelect
                label={t('offers.form.department')}
                value={everyone.departmentId}
                onChange={pickDepartmentForAll}
                options={departmentsIn(everyone.branchId)}
                loading={departments.isLoading}
                disabled={(everyone.branchId ?? '') === ''}
              />
            </div>
          </fieldset>
        )}
        {asked.map(({ offer, picked, asks, placed }) => (
          <div key={offer.id} className="border-t border-slate-200 pt-3 dark:border-slate-700">
            <p className="mb-2 text-sm font-medium">{offer.applicantName}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {asks.branch && (
                <UnitSelect
                  label={t('offers.form.branch')}
                  person={offer.applicantName}
                  value={picked.branchId}
                  onChange={(branchId) => pick(offer.id, { branchId, departmentId: '' })}
                  options={branchOptions}
                  loading={branches.isLoading}
                />
              )}
              {asks.department && (
                <UnitSelect
                  label={t('offers.form.department')}
                  person={offer.applicantName}
                  value={picked.departmentId}
                  onChange={(departmentId) => pick(offer.id, { departmentId })}
                  options={departmentsIn(placed.branchId)}
                  loading={departments.isLoading}
                  disabled={placed.branchId === null}
                />
              )}
              {asks.job && (
                <UnitSelect
                  label={t('offers.form.jobTitle')}
                  person={offer.applicantName}
                  value={picked.jobTitleId}
                  onChange={(jobTitleId) => pick(offer.id, { jobTitleId })}
                  options={options(jobTitles.data ?? [])}
                  loading={jobTitles.isLoading}
                />
              )}
            </div>
          </div>
        ))}
      </div>
    </Dialog>
  );
};

export const BulkRejectOffersDialog = ({ offers, onClose, onDone }: BulkDialogProps): JSX.Element => {
  const t = useT();
  const respond = useBulkRespondJobOffers(onDone);
  const [reason, setReason] = useState('');
  return (
    <Dialog
      open
      onClose={onClose}
      dismissOnOutsideClick={false}
      title={t('offers.actions.rejectSelected')}
      description={t('offers.reject.all', { n: offers.length })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
          <Button
            variant="danger"
            loading={respond.isPending}
            disabled={reason.trim() === ''}
            onClick={() => respond.mutate({ action: 'reject', ids: offers.map((o) => o.id), reason: reason.trim() })}
          >
            {t('offers.actions.reject')}
          </Button>
        </>
      }
    >
      <Field label={t('offers.reject.reason')} required>
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={2000} />
      </Field>
    </Dialog>
  );
};
