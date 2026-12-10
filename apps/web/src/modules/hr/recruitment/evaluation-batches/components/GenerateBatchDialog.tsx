// "Generate batch" (RW8) — the one bulk action that CREATES. It opens over a phase's waiting
// queue, offers exactly the applicants the server considers eligible, and hands the selection back
// as a draft batch. Eligibility is never re-derived here: the candidates endpoint is the authority.
//
// The same picker also ADDS to a draft batch (`addTo`): until a batch is issued its membership is
// open, so the batch page offers the same eligible list and sends the ticks to that draft instead.
import { useMemo, useState } from 'react';
import { type BatchCandidateDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { Button } from '../../../../../shared/ui/Button';
import { Dialog } from '../../../../../shared/ui/Dialog';
import { Field, Input } from '../../../../../shared/ui/form';
import { DataTable, type Column } from '../../../../../shared/ui/DataTable';
import { useTableSelection } from '../../../../../shared/ui/useTableSelection';
import { formatDate } from '../../../../../shared/lib/format';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import {
  useAddBatchItems,
  useBatchCandidates,
  useCreateEvaluationBatch,
} from '../api/evaluation-batch-queries';

/**
 * The calendar day a moment falls on, as the date box spells it (YYYY-MM-DD), in the officer's own
 * time zone — the same zone the «في الانتظار منذ» column is printed in. Comparing these strings is
 * what makes "from 15 to 15" show exactly the people of the 15th, whatever the hour.
 */
const localDay = (value: string): string => {
  const d = new Date(value);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const GenerateBatchDialog = ({
  phaseId,
  open,
  onClose,
  onCreated,
  addTo,
}: {
  phaseId: string;
  open: boolean;
  onClose: () => void;
  onCreated: (batchId: string) => void;
  /** A draft batch to add the ticked applicants to, instead of creating a new batch. */
  addTo?: { id: string; code: string; version: number };
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [title, setTitle] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [fromDay, setFromDay] = useState('');
  const [toDay, setToDay] = useState('');

  const { data, isLoading, isError, error, refetch } = useBatchCandidates(phaseId, open);
  const all = useMemo(() => data ?? [], [data]);
  // Only the people whose waiting day lies between the two days, both days included.
  const rows = useMemo(() => {
    if (fromDay === '' && toDay === '') return all;
    return all.filter((c) => {
      if (c.eligibleSince === null) return false;
      const day = localDay(c.eligibleSince);
      return (fromDay === '' || day >= fromDay) && (toDay === '' || day <= toDay);
    });
  }, [all, fromDay, toDay]);
  const rowIds = useMemo(() => rows.map((c) => c.applicantId), [rows]);
  // The selection follows the rows on screen: someone hidden by the dates is never sent.
  const selection = useTableSelection(rowIds);
  const create = useCreateEvaluationBatch();
  const add = useAddBatchItems(addTo?.id ?? '');
  const filtered = fromDay !== '' || toDay !== '';

  const columns: Column<BatchCandidateDto>[] = [
    {
      key: 'applicant',
      header: t('batches.columns.applicant'),
      render: (c) => <span>{c.applicantName}</span>,
    },
    {
      key: 'position',
      header: t('batches.columns.position'),
      render: (c) => c.placementLabel.position ?? '—',
    },
    {
      key: 'branch',
      header: t('batches.columns.branch'),
      render: (c) => c.placementLabel.branch ?? '—',
    },
    {
      key: 'since',
      header: t('batches.columns.waitingSince'),
      render: (c) => (c.eligibleSince === null ? '—' : formatDate(c.eligibleSince, locale)),
    },
  ];

  const reset = (): void => {
    selection.clear();
    setTitle('');
    setScheduledFor('');
    setFromDay('');
    setToDay('');
  };

  const submit = async (): Promise<void> => {
    if (addTo !== undefined) {
      try {
        const n = selection.count;
        await add.mutateAsync({ applicantIds: selection.ids, version: addTo.version });
        toast.success(t('batches.add.done', { n, code: addTo.code }));
        reset();
        onCreated(addTo.id);
      } catch {
        toast.error(t('batches.add.failed'));
      }
      return;
    }
    try {
      const batch = await create.mutateAsync({
        phaseId,
        applicantIds: selection.ids,
        ...(title.trim() === '' ? {} : { title: title.trim() }),
        ...(scheduledFor === '' ? {} : { scheduledFor: new Date(scheduledFor) }),
      });
      toast.success(t('batches.created', { code: batch.code }));
      reset();
      onCreated(batch.id);
    } catch {
      toast.error(t('batches.createFailed'));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={
        addTo === undefined
          ? t('batches.generate.title')
          : t('batches.add.title', { code: addTo.code })
      }
      description={t('batches.generate.subtitle')}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            loading={create.isPending || add.isPending}
            disabled={selection.count === 0}
            onClick={() => void submit()}
          >
            {addTo === undefined
              ? t('batches.generate.confirm', { n: selection.count })
              : t('batches.add.confirm', { n: selection.count })}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {addTo === undefined && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('batches.fields.title')}>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label={t('batches.fields.scheduledFor')}>
              <Input
                type="date"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
              />
            </Field>
          </div>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('batches.generate.fromDay')}>
            <Input
              type="date"
              value={fromDay}
              max={toDay === '' ? undefined : toDay}
              onChange={(e) => setFromDay(e.target.value)}
            />
          </Field>
          <Field label={t('batches.generate.toDay')}>
            <Input
              type="date"
              value={toDay}
              min={fromDay === '' ? undefined : fromDay}
              onChange={(e) => setToDay(e.target.value)}
            />
          </Field>
          {filtered && (
            <Button
              variant="secondary"
              onClick={() => {
                setFromDay('');
                setToDay('');
              }}
            >
              {t('batches.generate.clearDays')}
            </Button>
          )}
          {filtered && !isLoading && (
            <span className="pb-2 text-sm text-slate-500 dark:text-slate-400">
              {t('batches.generate.shown', { n: rows.length, total: all.length })}
            </span>
          )}
        </div>
        <DataTable
          selection={selection}
          columns={columns}
          rows={rows}
          rowKey={(c) => c.applicantId}
          loading={isLoading}
          error={isError ? error : undefined}
          onRetry={() => void refetch()}
          empty={filtered ? t('batches.generate.noneInDays') : t('batches.generate.noCandidates')}
        />
      </div>
    </Dialog>
  );
};
