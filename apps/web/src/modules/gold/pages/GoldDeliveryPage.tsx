// عمليات الخروج — the delivery-order list.
//
// Laid out as gold's Delivery.jsx had it: «خروج جديد» at the end of the same row as the search and
// the three filters, an unlabelled actions column, a pager only once there is a second page, and
// the revert asked in gold's own modal rather than the browser's.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  type GoldDeliveryReceiptDto,
  type GoldDocumentStatus,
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
import { useGoldDelivery, useGoldDeliveryList, useRevertGoldDelivery } from '../api/gold-queries';
import { GoldFigure } from '../components/GoldFigure';
import { BranchTag } from '../components/BranchTag';
import { DeliveryEditorDialog } from '../components/DeliveryEditorDialog';
import { docStatusLabel, docStatusTone, metalOptions } from '../components/gold-labels';
import { useGoldConfirm, type GoldConfirmOptions } from '../components/GoldConfirm';
import { useGoldCompanyOptions } from '../components/useGoldCompanyOptions';
import { fmtCount, fmtDate, fmtWeightValue } from '../lib/gold-format';
import { SignedCopyControl, useSignedCopies } from '../components/SignedPaper';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { OwnerName } from '../components/OwnerMark';

/** Remembered across visits: this screen's filters. `page` is derived, never kept. */
const REMEMBERED_FILTERS = [
  'company',
  'metal',
  'q',
  'status',
] as const;

const PAGE_SIZE = 12;

type Translate = (key: string, params?: Record<string, string | number>) => string;

/**
 * Gold's revert question (Delivery.jsx:132): its own modal, the button reading «تراجع» and drawn
 * red — undoing an approved order puts its bars back in their drawers. Kept apart so a spec can
 * pin it.
 */
export const deliveryRevertQuestion = (t: Translate): GoldConfirmOptions => ({
  message: t('gold.delivery.revertPrompt'),
  confirmLabel: t('gold.common.revert'),
  danger: true,
});

/**
 * The status filter's own words (Delivery.jsx:18): «مسودة / مؤكد / مُلغى» — the same words as
 * Receiving's filter, so the keys are shared. They are not the badge's «معتمد / مُتراجَع عنه»: gold's
 * filter and badge never agreed, and the owner asked for this screen exactly as it was.
 */
export const deliveryStatusOptions = (
  t: Translate,
): { value: GoldDocumentStatus; label: string }[] => [
  { value: 'draft', label: t('gold.docStatus.draft') },
  { value: 'confirmed', label: t('gold.receiving.filterConfirmed') },
  { value: 'reverted', label: t('gold.receiving.filterReverted') },
];

/** Gold's DataTable drew its pager only when there was somewhere to page to (`pages > 1`). */
export const deliveryHasPager = (meta: PageMeta | undefined): boolean =>
  meta !== undefined && meta.totalPages > 1;

const EditorLoader = ({
  target,
  onClose,
}: {
  target: string | null;
  onClose: () => void;
}): JSX.Element => {
  const { data, isFetching } = useGoldDelivery(target);
  return (
    <DeliveryEditorDialog
      existing={target === null ? null : (data ?? null)}
      loading={target !== null && isFetching}
      onClose={onClose}
    />
  );
};

export const GoldDeliveryPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const search = sp.get('q') ?? '';
  const companies = readList(sp, 'company');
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
      companyId: companies.length === 0 ? undefined : companies,
      status: statuses.length === 0 ? undefined : statuses,
      metalType: metals.length === 0 ? undefined : metals,
    }),
    [paramsKey],
  );
  const { data, isLoading, isError, error, refetch } = useGoldDeliveryList(params);
  const owners = useGoldCompanyOptions();
  const signedOf = useSignedCopies(
    'delivery',
    (data?.items ?? []).map((r) => r.id),
  );
  const revert = useRevertGoldDelivery();
  const { confirm, confirmElement } = useGoldConfirm();
  const [target, setTarget] = useState<string | null | undefined>(undefined);

  const onRevert = async (row: GoldDeliveryReceiptDto): Promise<void> => {
    if (!(await confirm(deliveryRevertQuestion(t)))) return;
    try {
      await revert.mutateAsync({ id: row.id, version: row.version });
      toast.success(t('gold.common.reverted'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('gold.receiving.revertFailed'));
    }
  };

  const columns: Column<GoldDeliveryReceiptDto>[] = [
    {
      key: 'receiptDate',
      header: t('gold.common.date'),
      render: (r) => fmtDate(r.receiptDate, locale),
    },
    {
      key: 'receiptNumber',
      // «رقم الأمر» on the list; the editor's field keeps the longer «رقم أمر الخروج», as gold's did.
      header: t('gold.delivery.colNumber'),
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
      header: t('gold.delivery.owner'),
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
      // «طُبع», the same short head as Receiving's list — not the button's «طباعة / عرض».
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
              kind="delivery"
              refId={r.id}
              paper={signedOf(r.id)}
              title={`${t('gold.delivery.printTitle')} ${r.receiptNumber ?? ''}`}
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
            <Can permission="goldDelivery.revert">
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
        title={t('gold.nav.delivery')}
        figures={
          data === undefined ? undefined : (
            <GoldFigure value={data.meta.totalItems} label={t('gold.figure.deliveries')} />
          )
        }
        breadcrumbs={[
          { label: t('gold.module.title'), to: '/gold' },
          { label: t('gold.nav.delivery') },
        ]}
      />

      <div className="space-y-4">
        <FilterBar
          hasActiveFilters={
            search !== '' || companies.length > 0 || statuses.length > 0 || metals.length > 0
          }
          onClear={() => {
            patch({ q: null, company: null, status: null, metal: null });
          }}
          // Gold's toolbar row ended in «خروج جديد», beside the filters — not up by the title.
          trailing={
            <Can permission="goldDelivery.create">
              <Button
                size="sm"
                leftIcon={<PlusIcon className="h-4 w-4" />}
                onClick={() => {
                  setTarget(null);
                }}
              >
                {t('gold.delivery.new')}
              </Button>
            </Can>
          }
        >
          <SearchInput
            value={search}
            onChange={(value) => {
              patch({ q: value === '' ? null : value });
            }}
            placeholder={t('gold.delivery.searchPlaceholder')}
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
            label={t('gold.common.allMetals')}
            options={metalOptions(t)}
            value={metals}
            onChange={(values) => {
              patch({ metal: writeList(values) });
            }}
          />
          <MultiSelect
            label={t('gold.common.allStatuses')}
            options={deliveryStatusOptions(t)}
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
          empty={t('gold.delivery.empty')}
        />
        {data !== undefined && deliveryHasPager(data.meta) && (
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
