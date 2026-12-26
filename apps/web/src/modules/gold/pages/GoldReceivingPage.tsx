// عمليات الدخول — the receipt list, and the way into the editor.
//
// The list is a queue: drafts to finish, approved receipts to read, reverted ones to fix and
// re-approve. `revert` appears only on an approved receipt, and it warns first — undoing an entry
// removes the bars it created, which the server refuses outright if any of them has since moved.
//
// Laid out as gold's Receiving.jsx had it: «دخول جديد» at the end of the same row as the search and
// the two filters, an unlabelled actions column, and a pager only once there is a second page.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  type GoldDocumentStatus,
  type GoldReceivingReceiptDto,
  type PageMeta,
  type Locale,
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
import { EditIcon, EyeIcon, PlusIcon, ResetIcon } from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { readList, writeList } from '../../../shared/lib/list-param';
import {
  useGoldReceiving,
  useGoldReceivingList,
  useRevertGoldReceiving,
} from '../api/gold-queries';
import { GoldFigure } from '../components/GoldFigure';
import { BranchTag } from '../components/BranchTag';
import { ReceivingEditorDialog } from '../components/ReceivingEditorDialog';
import { docStatusLabel, docStatusTone } from '../components/gold-labels';
import { useGoldConfirm, type GoldConfirmOptions } from '../components/GoldConfirm';
import { useGoldCompanyOptions } from '../components/useGoldCompanyOptions';
import { fmtCount, fmtDate, fmtWeightValue } from '../lib/gold-format';
import { SignedCopyControl, useSignedCopies } from '../components/SignedPaper';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { OwnerName } from '../components/OwnerMark';

/** Remembered across visits: this screen's filters. `page` is derived, never kept. */
const REMEMBERED_FILTERS = [
  'company',
  'q',
  'status',
] as const;

const PAGE_SIZE = 12;

type Translate = (key: string, params?: Record<string, string | number>) => string;

/**
 * Gold's revert question (Receiving.jsx:333): its own modal, the button reading «تراجع» and drawn
 * red — undoing an approved entry deletes the bars it created. Kept apart so a spec can pin it.
 */
export const receivingRevertQuestion = (t: Translate): GoldConfirmOptions => ({
  message: t('gold.receiving.revertPrompt'),
  confirmLabel: t('gold.common.revert'),
  danger: true,
});

/**
 * The status filter's own words (Receiving.jsx:19): «مسودة / مؤكد / مُلغى». They are not the
 * badge's «معتمد / مُتراجَع عنه» — gold's filter and badge never agreed, and the owner asked for
 * this screen exactly as it was, so the filter keeps its words and the badge keeps its own.
 */
export const receivingStatusOptions = (
  t: Translate,
): { value: GoldDocumentStatus; label: string }[] => [
  { value: 'draft', label: t('gold.docStatus.draft') },
  { value: 'confirmed', label: t('gold.receiving.filterConfirmed') },
  { value: 'reverted', label: t('gold.receiving.filterReverted') },
];

/** Gold's DataTable drew its pager only when there was somewhere to page to (`pages > 1`). */
export const receivingHasPager = (meta: PageMeta | undefined): boolean =>
  meta !== undefined && meta.totalPages > 1;

/** `undefined` = closed, `null` = a new receipt, a string = that receipt. */
type EditorTarget = string | null | undefined;

const EditorLoader = ({
  target,
  onClose,
}: {
  target: string | null;
  onClose: () => void;
}): JSX.Element => {
  const { data, isFetching } = useGoldReceiving(target);
  return (
    <ReceivingEditorDialog
      existing={target === null ? null : (data ?? null)}
      loading={target !== null && isFetching}
      onClose={onClose}
    />
  );
};

export const GoldReceivingPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const search = sp.get('q') ?? '';
  const companies = readList(sp, 'company');
  const statuses = readList(sp, 'status');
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
      companyId: companies.length === 0 ? undefined : companies,
      status: statuses.length === 0 ? undefined : statuses,
    }),
    [paramsKey],
  );
  const { data, isLoading, isError, error, refetch } = useGoldReceivingList(params);
  const owners = useGoldCompanyOptions();
  const signedOf = useSignedCopies(
    'receiving',
    (data?.items ?? []).map((r) => r.id),
  );
  const revert = useRevertGoldReceiving();
  const { confirm, confirmElement } = useGoldConfirm();
  const [target, setTarget] = useState<EditorTarget>(undefined);

  const onRevert = async (row: GoldReceivingReceiptDto): Promise<void> => {
    if (!(await confirm(receivingRevertQuestion(t)))) return;
    try {
      await revert.mutateAsync({ id: row.id, version: row.version });
      toast.success(t('gold.common.reverted'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('gold.receiving.revertFailed'));
    }
  };

  const columns: Column<GoldReceivingReceiptDto>[] = [
    {
      key: 'receiptDate',
      header: t('gold.common.date'),
      render: (r) => fmtDate(r.receiptDate, locale),
    },
    {
      key: 'receiptNumber',
      header: t('gold.receiving.number'),
      render: (r) => (
        <span className="font-medium text-slate-900 dark:text-slate-100">
          {r.receiptNumber}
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
      key: 'company',
      header: t('gold.receiving.colCompany'),
      render: (r) => <OwnerName companyId={r.companyId} name={r.companyName} />,
    },
    { key: 'barsCount', header: t('gold.common.bars'), render: (r) => fmtCount(r.barsCount) },
    {
      key: 'totalWeight',
      header: t('gold.common.weight'),
      render: (r) => t('gold.common.grams', { value: fmtWeightValue(r.totalWeight) }),
    },
    {
      key: 'printCount',
      header: t('gold.receiving.colPrinted'),
      render: (r) => t('gold.common.printedTimes', { count: r.printCount }),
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
              kind="receiving"
              refId={r.id}
              paper={signedOf(r.id)}
              title={`${t('gold.receiving.printTitle')} ${r.receiptNumber ?? ''}`}
            />
          )}
          <Button
            variant="secondary"
            size="sm"
            leftIcon={
              r.status === 'confirmed' ? (
                <EyeIcon className="h-3.5 w-3.5" />
              ) : (
                <EditIcon className="h-3.5 w-3.5" />
              )
            }
            onClick={() => {
              setTarget(r.id);
            }}
          >
            {r.status === 'confirmed' ? t('gold.common.view') : t('gold.common.open')}
          </Button>
          {r.status === 'confirmed' && (
            <Can permission="goldReceiving.revert">
              <Button
                variant="ghost-warning"
                size="sm"
                leftIcon={<ResetIcon className="h-3.5 w-3.5" />}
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
        title={t('gold.nav.receiving')}
        figures={
          data === undefined ? undefined : (
            <GoldFigure value={data.meta.totalItems} label={t('gold.figure.receipts')} />
          )
        }
        breadcrumbs={[
          { label: t('gold.module.title'), to: '/gold' },
          { label: t('gold.nav.receiving') },
        ]}
      />

      <div className="space-y-4">
        <FilterBar
          hasActiveFilters={search !== '' || companies.length > 0 || statuses.length > 0}
          onClear={() => {
            patch({ q: null, company: null, status: null });
          }}
          // Gold's toolbar row ended in «دخول جديد», beside the filters — not up by the title.
          trailing={
            <Can permission="goldReceiving.create">
              <Button
                size="sm"
                leftIcon={<PlusIcon className="h-4 w-4" />}
                onClick={() => {
                  setTarget(null);
                }}
              >
                {t('gold.receiving.new')}
              </Button>
            </Can>
          }
        >
          <SearchInput
            value={search}
            onChange={(value) => {
              patch({ q: value === '' ? null : value });
            }}
            placeholder={t('gold.receiving.searchPlaceholder')}
            className="min-w-[200px] flex-1"
          />
          <MultiSelect
            label={t('gold.common.allOwners')}
            options={owners}
            value={companies}
            onChange={(values) => {
              patch({ company: writeList(values) });
            }}
          />
          <MultiSelect
            label={t('gold.common.allStatuses')}
            options={receivingStatusOptions(t)}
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
          empty={t('gold.receiving.empty')}
        />
        {data !== undefined && receivingHasPager(data.meta) && (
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
