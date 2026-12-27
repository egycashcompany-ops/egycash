// عمليات التحويل — the ownership-transfer list.
//
// Laid out as gold's Transfers.jsx had it: «تحويل جديد» at the end of the same row as the search and
// the two filters, an unlabelled actions column, a pager only once there is a second page, and the
// revert asked in gold's own modal rather than the browser's.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  type GoldDocumentStatus,
  type GoldTransferDto,
  type Locale,
  type PageMeta,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { Button } from '../../../shared/ui/Button';
import { StatusBadge } from '../../../shared/ui/Badge';
import { ChevronStartIcon, EditIcon, EyeIcon, PlusIcon, UndoIcon } from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { readList, writeList } from '../../../shared/lib/list-param';
import { useGoldTransfer, useGoldTransfersList, useRevertGoldTransfer } from '../api/gold-queries';
import { GoldFigure } from '../components/GoldFigure';
import { BranchTag } from '../components/BranchTag';
import { TransferEditorDialog } from '../components/TransferEditorDialog';
import { docStatusLabel, docStatusTone, metalOptions } from '../components/gold-labels';
import { useGoldConfirm, type GoldConfirmOptions } from '../components/GoldConfirm';
import { fmtCount, fmtDate, fmtWeightValue } from '../lib/gold-format';
import { SignedCopyControl, useSignedCopies } from '../components/SignedPaper';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';

/** Remembered across visits: this screen's filters. `page` is derived, never kept. */
const REMEMBERED_FILTERS = [
  'metal',
  'q',
  'status',
] as const;

const PAGE_SIZE = 12;

type Translate = (key: string, params?: Record<string, string | number>) => string;

/**
 * Gold's revert question (Transfers.jsx:155): its own modal, the button reading «تراجع» and drawn
 * red — undoing an approved transfer hands the bars back to their previous owner. Kept apart so a
 * spec can pin it.
 */
export const transferRevertQuestion = (t: Translate): GoldConfirmOptions => ({
  message: t('gold.transfers.revertPrompt'),
  confirmLabel: t('gold.common.revert'),
  danger: true,
});

/**
 * The status filter's own words (Transfers.jsx:18): «مسودة / مؤكد / مُلغى» — the same words as
 * Receiving's and Delivery's filters, so the keys are shared. They are not the badge's
 * «معتمد / مُتراجَع عنه»: gold's filter and badge never agreed, and the owner asked for this screen
 * exactly as it was.
 */
export const transferStatusOptions = (
  t: Translate,
): { value: GoldDocumentStatus; label: string }[] => [
  { value: 'draft', label: t('gold.docStatus.draft') },
  { value: 'confirmed', label: t('gold.receiving.filterConfirmed') },
  { value: 'reverted', label: t('gold.receiving.filterReverted') },
];

/** Gold's DataTable drew its pager only when there was somewhere to page to (`pages > 1`). */
export const transfersHasPager = (meta: PageMeta | undefined): boolean =>
  meta !== undefined && meta.totalPages > 1;

const EditorLoader = ({
  target,
  onClose,
}: {
  target: string | null;
  onClose: () => void;
}): JSX.Element => {
  const { data, isFetching } = useGoldTransfer(target);
  return (
    <TransferEditorDialog
      existing={target === null ? null : (data ?? null)}
      loading={target !== null && isFetching}
      onClose={onClose}
    />
  );
};

export const GoldTransfersPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const search = sp.get('q') ?? '';
  const statuses = readList(sp, 'status');
  const metals = readList(sp, 'metal');
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const paramsKey = sp.toString();

  const patch = (updates: Record<string, string | null>, resetPage = true): void => {
    const next = new URLSearchParams(sp);
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') next.delete(key);
      else next.set(key, val);
    }
    if (resetPage && !('page' in updates)) next.delete('page');
    setSp(next);
  };

  const params = useMemo(
    () => ({
      page,
      pageSize: PAGE_SIZE,
      search: search === '' ? undefined : search,
      status: statuses.length === 0 ? undefined : statuses,
      metalType: metals.length === 0 ? undefined : metals,
    }),
    [paramsKey],
  );
  const { data, isLoading, isError, error, refetch } = useGoldTransfersList(params);
  const revert = useRevertGoldTransfer();
  const signedOf = useSignedCopies(
    'transfer',
    (data?.items ?? []).map((r) => r.id),
  );
  const { confirm, confirmElement } = useGoldConfirm();
  const [target, setTarget] = useState<string | null | undefined>(undefined);

  const onRevert = async (row: GoldTransferDto): Promise<void> => {
    if (!(await confirm(transferRevertQuestion(t)))) return;
    try {
      await revert.mutateAsync({ id: row.id, version: row.version });
      toast.success(t('gold.transfers.reverted'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('gold.receiving.revertFailed'));
    }
  };

  const columns: Column<GoldTransferDto>[] = [
    {
      key: 'transferDate',
      header: t('gold.common.date'),
      render: (r) => fmtDate(r.transferDate, locale),
    },
    {
      key: 'transferNumber',
      header: t('gold.transfers.number'),
      render: (r) => (
        <span className="font-medium text-slate-900 dark:text-slate-100">
          {r.transferNumber}
          <BranchTag name={r.branchName} />
        </span>
      ),
    },
    {
      key: 'status',
      header: t('gold.common.status'),
      render: (r) => (
        <StatusBadge tone={docStatusTone(r.status)} label={docStatusLabel(t, r.status)} />
      ),
    },
    {
      key: 'owners',
      header: t('gold.transfers.direction'),
      render: (r) => (
        <span className="flex items-center gap-1 text-sm">
          <span className="text-slate-600 dark:text-slate-300">{r.currentOwnerName ?? '—'}</span>
          <ChevronStartIcon className="h-3.5 w-3.5 text-brand-500" />
          <span className="text-slate-900 dark:text-slate-100">{r.newOwnerName ?? '—'}</span>
        </span>
      ),
    },
    { key: 'barsCount', header: t('gold.common.bars'), render: (r) => fmtCount(r.barsCount) },
    {
      key: 'totalWeight',
      header: t('gold.common.weight'),
      render: (r) => t('gold.common.grams', { value: fmtWeightValue(r.totalWeight) }),
    },
    {
      key: 'actions',
      // Blank, as gold's was: the buttons name themselves.
      header: '',
      align: 'end',
      render: (r) => (
        <div className="flex items-center justify-end gap-1">
          {r.status !== 'draft' && (
            <SignedCopyControl
              kind="transfer"
              refId={r.id}
              paper={signedOf(r.id)}
              title={`${t('gold.transfers.printTitle')} ${r.transferNumber ?? ''}`}
            />
          )}
          <Button
            variant="secondary"
            size="sm"
            leftIcon={
              r.status === 'draft' ? (
                <EditIcon className="h-3.5 w-3.5" />
              ) : (
                <EyeIcon className="h-3.5 w-3.5" />
              )
            }
            onClick={() => {
              setTarget(r.id);
            }}
          >
            {r.status === 'draft' ? t('gold.common.open') : t('gold.common.view')}
          </Button>
          {r.status === 'confirmed' && (
            <Can permission="goldTransfer.revert">
              <Button
                variant="ghost-warning"
                size="sm"
                // Gold's Undo2 — an arrow turning back, not the filter reset's circle — and, like
                // lucide's, not mirrored under RTL.
                leftIcon={<UndoIcon className="h-3.5 w-3.5" />}
                onClick={() => {
                  void onRevert(r);
                }}
              >
                {t('gold.common.revert')}
              </Button>
            </Can>
          )}
        </div>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title={t('gold.nav.transfers')}
        figures={
          data === undefined ? undefined : (
            <GoldFigure value={data.meta.totalItems} label={t('gold.figure.transfers')} />
          )
        }
        breadcrumbs={[
          { label: t('gold.module.title'), to: '/gold' },
          { label: t('gold.nav.transfers') },
        ]}
      />

      <div className="space-y-4">
        <FilterBar
          hasActiveFilters={search !== '' || statuses.length > 0 || metals.length > 0}
          onClear={() => {
            patch({ q: null, status: null, metal: null });
          }}
          // Gold's toolbar row ended in «تحويل جديد», beside the filters — not up by the title.
          trailing={
            <Can permission="goldTransfer.create">
              <Button
                size="sm"
                leftIcon={<PlusIcon className="h-4 w-4" />}
                onClick={() => {
                  setTarget(null);
                }}
              >
                {t('gold.transfers.new')}
              </Button>
            </Can>
          }
        >
          <SearchInput
            value={search}
            onChange={(value) => {
              patch({ q: value === '' ? null : value });
            }}
            placeholder={t('gold.transfers.searchPlaceholder')}
            className="min-w-[200px] flex-1"
          />
          <MultiSelect
            label={t('gold.common.allMetals')}
            options={metalOptions(t)}
            value={metals}
            onChange={(values) => {
              patch({ metal: writeList(values) });
            }}
          />
          <MultiSelect
            label={t('gold.common.allStatuses')}
            options={transferStatusOptions(t)}
            value={statuses}
            onChange={(values) => {
              patch({ status: writeList(values) });
            }}
          />
        </FilterBar>

        <DataTable
          columns={columns}
          rows={data?.items ?? []}
          rowKey={(r) => r.id}
          loading={isLoading}
          error={isError ? error : undefined}
          onRetry={() => void refetch()}
          empty={t('gold.transfers.empty')}
        />
        {data !== undefined && transfersHasPager(data.meta) && (
          <Pagination
            meta={data.meta}
            onPageChange={(p) => {
              patch({ page: String(p) }, false);
            }}
          />
        )}
      </div>

      {target !== undefined && (
        <EditorLoader
          target={target}
          onClose={() => {
            setTarget(undefined);
          }}
        />
      )}
      {confirmElement}
    </PageContainer>
  );
};
