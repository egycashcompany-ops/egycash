// Public-holidays administration (frozen design §5, §11): the shared work calendar's catalog. A
// holiday switched off stays here, and is an ordinary day for attendance, leave and the calendars.
import { useState } from 'react';
import { type HolidayDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { PageContainer, PageHeader } from '../../../../platform/layout/PageContainer';
import { Badge, Button, DataTable, Dialog, type Column } from '../../../../shared/ui';
import { Field, Input } from '../../../../shared/ui/form';
import { ChevronEndIcon, ChevronStartIcon, PlusIcon } from '../../../../shared/ui/icons';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { formatDate, toReaderNumeral } from '../../../../shared/lib/format';
import {
  useCreateHoliday,
  useDeleteHoliday,
  useHolidays,
  useUpdateHoliday,
} from '../api/leave-queries';

/** The editor, for a new holiday (`null`) or an existing one. A refusal is said by the toast. */
const HolidayDialog = ({
  holiday,
  onSaved,
  onClose,
}: {
  holiday: HolidayDto | null;
  /** The date it was saved on, which may be in another year than the one listed. */
  onSaved: (date: string) => void;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const create = useCreateHoliday();
  const update = useUpdateHoliday();
  const [date, setDate] = useState(holiday?.date ?? '');
  const [nameAr, setNameAr] = useState(holiday?.name.ar ?? '');
  const [nameEn, setNameEn] = useState(holiday?.name.en ?? '');
  const complete = date !== '' && nameAr.trim() !== '' && nameEn.trim() !== '';

  const submit = (): void => {
    if (!complete) return;
    const body = { date: new Date(date), name: { ar: nameAr.trim(), en: nameEn.trim() } };
    const done = (message: string) => ({
      onSuccess: () => {
        toast.success(t(message));
        onSaved(date);
        onClose();
      },
    });
    if (holiday === null) create.mutate(body, done('leave.holidays.added'));
    else {
      update.mutate(
        { id: holiday.id, body: { ...body, version: holiday.version } },
        done('leave.holidays.saved'),
      );
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t(holiday === null ? 'leave.holidays.add' : 'leave.holidays.edit')}
      dismissOnOutsideClick={false}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            onClick={submit}
            disabled={!complete}
            loading={create.isPending || update.isPending}
          >
            {t('common.save')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <Field label={t('leave.holidays.date')} required>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label={t('leave.holidays.nameAr')} required>
          <Input value={nameAr} onChange={(e) => setNameAr(e.target.value)} />
        </Field>
        <Field label={t('leave.holidays.nameEn')} required>
          <Input value={nameEn} onChange={(e) => setNameEn(e.target.value)} dir="ltr" />
        </Field>
      </div>
    </Dialog>
  );
};

export const HolidaysPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const year = new Date().getUTCFullYear();
  const [rangeYear, setRangeYear] = useState(year);
  const from = `${String(rangeYear)}-01-01`;
  const to = `${String(rangeYear)}-12-31`;
  const { data, isLoading, isError, error, refetch } = useHolidays(from, to);
  const update = useUpdateHoliday();
  const remove = useDeleteHoliday();
  // `undefined` is closed, `null` a new holiday.
  const [editing, setEditing] = useState<HolidayDto | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<HolidayDto | null>(null);

  const toggleActive = (h: HolidayDto): void => {
    update.mutate(
      { id: h.id, body: { active: !h.active, version: h.version } },
      {
        onSuccess: () =>
          toast.success(t(h.active ? 'leave.holidays.disabled' : 'leave.holidays.enabled')),
      },
    );
  };

  const confirmDelete = (): void => {
    if (deleting === null) return;
    remove.mutate(deleting.id, {
      onSuccess: () => {
        toast.success(t('leave.holidays.deleted'));
        setDeleting(null);
      },
    });
  };

  const columns: Column<HolidayDto>[] = [
    { key: 'date', header: t('leave.holidays.date'), render: (h) => formatDate(h.date, locale) },
    { key: 'name', header: t('leave.holidays.name'), render: (h) => `${h.name.ar} / ${h.name.en}` },
    {
      key: 'active',
      header: t('common.status'),
      render: (h) => (
        <Badge tone={h.active ? 'success' : 'neutral'}>
          {t(h.active ? 'leave.holidays.active' : 'leave.holidays.inactive')}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'end',
      render: (h) => (
        <div className="flex items-center justify-end gap-2">
          <Button size="sm" variant="secondary" onClick={() => setEditing(h)}>
            {t('common.edit')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={update.isPending}
            onClick={() => toggleActive(h)}
          >
            {t(h.active ? 'leave.holidays.disable' : 'leave.holidays.enable')}
          </Button>
          <Button size="sm" variant="danger" onClick={() => setDeleting(h)}>
            {t('common.delete')}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title={t('leave.holidays.title')}
        breadcrumbs={[{ label: t('leave.module.title'), to: '/leave' }, { label: t('leave.holidays.title') }]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              size="icon"
              variant="secondary"
              title={t('leave.holidays.previousYear')}
              aria-label={t('leave.holidays.previousYear')}
              onClick={() => setRangeYear(rangeYear - 1)}
            >
              <ChevronStartIcon />
            </Button>
            <span className="text-sm font-medium" dir="ltr">{toReaderNumeral(rangeYear, locale)}</span>
            <Button
              size="icon"
              variant="secondary"
              title={t('leave.holidays.nextYear')}
              aria-label={t('leave.holidays.nextYear')}
              onClick={() => setRangeYear(rangeYear + 1)}
            >
              <ChevronEndIcon />
            </Button>
            <Button size="sm" leftIcon={<PlusIcon className="h-4 w-4" />} onClick={() => setEditing(null)}>
              {t('leave.holidays.add')}
            </Button>
          </div>
        }
      />
      <DataTable
        columns={columns}
        rows={data ?? []}
        rowKey={(h) => h.id}
        loading={isLoading}
        error={isError ? error : undefined}
        onRetry={() => void refetch()}
      />
      {editing !== undefined && (
        <HolidayDialog
          holiday={editing}
          onSaved={(date) => setRangeYear(Number(date.slice(0, 4)))}
          onClose={() => setEditing(undefined)}
        />
      )}
      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={t('leave.holidays.deleteTitle')}
        size="sm"
        dismissOnOutsideClick={!remove.isPending}
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              disabled={remove.isPending}
              onClick={() => setDeleting(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button variant="danger" loading={remove.isPending} onClick={confirmDelete}>
              {t('common.delete')}
            </Button>
          </div>
        }
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {deleting !== null &&
            t(deleting.active ? 'leave.holidays.deleteBody' : 'leave.holidays.deleteInactiveBody', {
              name: deleting.name[locale],
            })}
        </p>
      </Dialog>
    </PageContainer>
  );
};
