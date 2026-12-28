// Add or edit a row of one of the three short lists (design §5.3): a service, a pricing area, a paper
// kind — one form, since they differ in a service's line and in the larger area an area is inside. Both
// decide what a price reads, so each is chosen as its row is added and only shown afterwards.
//
// Nothing is deleted: a row is retired with the «نشط» box and keeps its name. A save refused for a
// moved version reads the row afresh and lays the reader's own changes over it (`carryEdits`).
import { useEffect, useState } from 'react';
import { MARKETING_SERVICE_LINES, type Locale, type MarketingServiceLine } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { errorMessage } from '../../../shared/lib/errors';
import { localized } from '../../../shared/lib/format';
import { carryEdits } from '../../../shared/lib/form-edits';
import { FormDialog } from '../../../shared/ui/FormDialog';
import { Checkbox, Field, Input, Select } from '../../../shared/ui/form';
import { SearchableSelect } from '../../../shared/ui/SearchableSelect';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { type MarketingRow } from '../api/lists-api';
import { useCreateRow, useRereadRow, useUpdateRow, useWholeList } from '../api/lists-queries';
import { type MarketingList } from '../api/marketing-keys';
import {
  NAME_MAX,
  listRowChanges,
  listRowCreateBody,
  listRowFormFrom,
  listRowRequired,
  sortOrderOf,
  type ListRowForm,
} from '../lib/list-form';
import { isStale, nameTaken, retiredChoices } from '../lib/refusals';

export const ListRowDialog = ({
  list,
  open,
  onClose,
  row,
}: {
  list: MarketingList;
  open: boolean;
  onClose: () => void;
  /** null → a new row. */
  row: MarketingRow | null;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // The row the form was read from: the one opened, or — after a refused save — as it now is.
  const [base, setBase] = useState(row);
  const [form, setForm] = useState<ListRowForm>(listRowFormFrom(row));
  const [failure, setFailure] = useState<unknown>(null);
  const [reread, setReread] = useState(false);
  useEffect(() => {
    if (!open) return;
    setBase(row);
    setForm(listRowFormFrom(row));
    setFailure(null);
    setReread(false);
  }, [open, row]);
  const set = <K extends keyof ListRowForm>(key: K, value: ListRowForm[K]): void =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const create = useCreateRow(list);
  const update = useUpdateRow(list);
  const rereadRow = useRereadRow(list);
  const areas = useWholeList('areas', open && list === 'areas' && row === null);
  const areasFailed = areas.isError && areas.data === undefined;
  const filled = listRowRequired(form, list);
  const sortOrderWrong = Number.isNaN(sortOrderOf(form.sortOrder));
  const required = useRequiredFields(
    [
      { key: 'nameAr', label: t('marketing.fields.nameAr'), ok: filled.nameAr },
      { key: 'nameEn', label: t('marketing.fields.nameEn'), ok: filled.nameEn },
      ...(list === 'services'
        ? [{ key: 'line', label: t('marketing.setup.fields.line'), ok: filled.line }]
        : []),
    ],
    open,
  );

  const save = async (): Promise<void> => {
    if (sortOrderWrong) return;
    setFailure(null);
    setReread(false);
    try {
      if (base === null) await create.mutateAsync(listRowCreateBody(form));
      else {
        await update.mutateAsync({
          id: base.id,
          body: { ...listRowChanges(form, base), version: base.version },
        });
      }
      toast.success(t(`marketing.setup.${list}.${base === null ? 'created' : 'updated'}`));
      onClose();
    } catch (error) {
      setFailure(error);
      if (base === null || !isStale(error)) return;
      const fresh = await rereadRow(base.id).catch(() => null);
      if (fresh === null) return;
      setBase(fresh);
      setForm(carryEdits(listRowFormFrom(base), form, listRowFormFrom(fresh)));
      setReread(true);
    }
  };

  return (
    <FormDialog
      mark="marketing"
      open={open}
      onClose={onClose}
      title={t(`marketing.setup.${list}.${base === null ? 'add' : 'edit'}`)}
      description={t('marketing.setup.retireHint')}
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
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t('marketing.fields.nameAr')}
          required
          missing={required.isMissing('nameAr')}
          error={nameTaken(failure) ? t('marketing.errors.nameTaken') : undefined}
        >
          <Input
            dir="rtl"
            value={form.nameAr}
            maxLength={NAME_MAX}
            onChange={(e) => set('nameAr', e.target.value)}
          />
        </Field>
        <Field label={t('marketing.fields.nameEn')} required missing={required.isMissing('nameEn')}>
          <Input
            dir="ltr"
            value={form.nameEn}
            maxLength={NAME_MAX}
            onChange={(e) => set('nameEn', e.target.value)}
          />
        </Field>
        {list === 'services' &&
          (base === null ? (
            <Field
              label={t('marketing.setup.fields.line')}
              hint={t('marketing.setup.fields.lineHint')}
              required
              missing={required.isMissing('line')}
            >
              <Select
                value={form.line}
                onChange={(e) => set('line', e.target.value as MarketingServiceLine | '')}
              >
                <option value="">{t('common.select')}</option>
                {MARKETING_SERVICE_LINES.map((line) => (
                  <option key={line} value={line}>
                    {t(`marketing.lines.${line}`)}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field
              label={t('marketing.setup.fields.line')}
              hint={t('marketing.setup.fields.lineFixed')}
            >
              <p className="py-2 text-sm text-slate-800 dark:text-slate-100">
                {base.line === undefined ? '—' : t(`marketing.lines.${base.line}`)}
              </p>
            </Field>
          ))}
        {list === 'areas' &&
          (base === null ? (
            <Field
              label={t('marketing.setup.fields.insideArea')}
              hint={t('marketing.setup.fields.insideAreaHint')}
              error={
                retiredChoices(failure).includes('insideAreaId')
                  ? t('marketing.errors.retired')
                  : undefined
              }
            >
              <SearchableSelect
                ariaLabel={t('marketing.setup.fields.insideArea')}
                // A list that did not load says so, never that the area is inside none.
                placeholder={t(
                  areasFailed ? 'common.error.title' : 'marketing.setup.fields.insideNone',
                )}
                loading={areas.isLoading}
                error={areasFailed}
                options={(areas.data ?? [])
                  .filter((area) => area.isActive)
                  .map((area) => ({ value: area.id, label: localized(area.name, locale) }))}
                value={form.insideAreaId}
                onChange={(id) => set('insideAreaId', id)}
              />
            </Field>
          ) : (
            <Field
              label={t('marketing.setup.fields.insideArea')}
              hint={t('marketing.setup.fields.insideAreaFixed')}
            >
              <p className="py-2 text-sm text-slate-800 dark:text-slate-100">
                {base.insideAreaName == null ? '—' : localized(base.insideAreaName, locale)}
              </p>
            </Field>
          ))}
        <Field
          label={t('marketing.setup.fields.sortOrder')}
          hint={t('marketing.setup.fields.sortOrderHint')}
          error={sortOrderWrong ? t('marketing.setup.errors.sortOrder') : undefined}
        >
          <Input
            rule="integer"
            dir="ltr"
            value={form.sortOrder}
            onChange={(e) => set('sortOrder', e.target.value)}
          />
        </Field>
      </div>
      {base !== null && (
        <Checkbox
          label={t('marketing.setup.fields.isActive')}
          checked={form.isActive}
          onChange={(e) => set('isActive', e.target.checked)}
        />
      )}
    </FormDialog>
  );
};
