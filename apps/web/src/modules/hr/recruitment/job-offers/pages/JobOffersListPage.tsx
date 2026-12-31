// Job Offer list: free-text search + status + active-only filters, a sortable DataTable, pagination,
// and a create entry point — all permission-gated. Filters/sort/pagination are synchronized with the
// URL query string (deep-linkable, back/forward aware).
//
// ONE TABLE. «هنشيل الجزء اللي فوق دا خالص و هنخلي الجزء اللي تحت هو البيدج … اي حد يخلص كشف الطبي
// يظهر فيه الحاله ك جاهزون لعرض العمل». Whoever has cleared their checks is moved to this stage by
// the server and listed here as «جاهز لعرض العمل» (`waiting`: no offer written yet), with
// «عرض» on their row; the offer written, the row carries on as «مسودة», «مُرسَل», ….
//
// «قبول» and «رفض» are on every row still under way, so the candidate's answer is recorded from here
// without opening the offer: what is written on it — or on the candidate — goes to the next stage.
import { useMemo, useState, type MouseEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { joinNameList, splitNameList, type JobOfferDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { useCan } from '../../../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../../../platform/layout/PageContainer';
import { readList, writeList } from '../../../../../shared/lib/list-param';
import { useHealedGroupKeys } from '../../../../../shared/lib/useHealedGroupKeys';
import { groupChoicesOf } from '../../../employee-management/employees/lib/placement-filters';
import { DataTable, type Column } from '../../../../../shared/ui/DataTable';
import { BulkActionBar } from '../../../../../shared/ui/BulkActionBar';
import { useTableSelection } from '../../../../../shared/ui/useTableSelection';
import { Dialog } from '../../../../../shared/ui/Dialog';
import { Field, Input } from '../../../../../shared/ui/form';
import { Pagination } from '../../../../../shared/ui/Pagination';
import { Button } from '../../../../../shared/ui/Button';
import { formatDate, formatMoney } from '../../../../../shared/lib/format';
import { AcceptOfferDialog, AcceptUnwrittenOfferDialog, RejectOfferDialog } from '../components/OfferDialogs';
import { BulkAcceptOffersDialog, BulkRejectOffersDialog } from '../components/BulkOfferDialogs';
import { OfferStatusBadge } from '../components/OfferStatusBadge';
import { NO_MATCH, OfferFilters, departmentIdsOf, type OfferFiltersState } from '../components/OfferFilters';
import { useOfferPlacementNames } from '../components/OfferPlacement';
import { useDepartmentReferenceOptions } from '../../../../organization/shared/references';
import { useJobOffers, useBulkJobOffers } from '../api/job-offer-queries';
import { type JobOfferListParams } from '../api/job-offer-api';
import { useRememberedFilters } from '../../../../../shared/lib/useRememberedFilters';

/** Remembered across visits: this screen's filters and view preferences. `page` is derived, never kept. */
const REMEMBERED_FILTERS = [
  'active',
  'branch',
  'department',
  'job',
  'q',
  'status',
  'size',
  'sort',
] as const;

const DEFAULT_PAGE_SIZE = 25;

/** The offer form for somebody already at this stage — their choice fixed (`from=queue`). */
export const writeOfferPath = (applicantId: string): string => `/job-offers/new?applicantId=${applicantId}&from=queue`;

/** Pure: the candidate can still answer — the rows «قبول» and «رفض» are on. */
const isUnderWay = (o: JobOfferDto): boolean =>
  o.status === 'waiting' || o.status === 'draft' || o.status === 'sent';

export const JobOffersListPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const navigate = useNavigate();
  const can = useCan();
  const canCreate = can('jobOffer.create');
  const canRespond = can('jobOffer.respond');
  const canEdit = can('jobOffer.edit');
  const [answering, setAnswering] = useState<{ kind: 'accept' | 'reject'; offer: JobOfferDto } | null>(null);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const filters: OfferFiltersState = {
    search: sp.get('q') ?? '',
    status: readList(sp, 'status') as OfferFiltersState['status'],
    active: sp.get('active') === 'true',
    branch: readList(sp, 'branch'),
    // Group keys can be a unit's own name, which may hold a comma: a name list, commas escaped.
    department: splitNameList(sp.get('department') ?? ''),
    job: readList(sp, 'job'),
  };
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  const [sortByRaw, sortDirRaw] = (sp.get('sort') ?? 'createdAt:desc').split(':');
  const sort = { by: sortByRaw ?? 'createdAt', dir: sortDirRaw === 'asc' ? 'asc' : 'desc' } as {
    by: string;
    dir: 'asc' | 'desc';
  };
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

  const { data: departments = [] } = useDepartmentReferenceOptions();
  // A department remembered from before it was linked to the company list, re-keyed.
  useHealedGroupKeys(
    [sp, setSp],
    [{ param: 'department', choices: groupChoicesOf(departments), read: splitNameList, write: joinNameList }],
  );
  const departmentIds = departmentIdsOf(filters.department, departments, filters.branch);
  const placementNames = useOfferPlacementNames();

  const changeFilters = (nf: OfferFiltersState): void =>
    patch({
      q: nf.search || null,
      status: writeList(nf.status),
      active: nf.active ? 'true' : null,
      branch: writeList(nf.branch),
      department: nf.department.length === 0 ? null : joinNameList(nf.department),
      job: writeList(nf.job),
    });
  const changeSort = (by: string): void => {
    const dir = sort.by === by && sort.dir === 'asc' ? 'desc' : 'asc';
    patch({ sort: `${by}:${dir}` }, false);
  };

  const params = useMemo<JobOfferListParams>(
    () => ({
      page,
      pageSize,
      sortBy: sort.by,
      sortDir: sort.dir,
      search: filters.search,
      status: filters.status,
      active: filters.active ? true : undefined,
      branchId: filters.branch,
      // A company department stands for its branch copies; until they are known, one that
      // matches nothing — never an unfiltered page.
      departmentId:
        filters.department.length === 0
          ? undefined
          : departmentIds.length > 0
            ? departmentIds
            : [NO_MATCH],
      jobTitleId: filters.job,
    }),
    [paramsKey, departmentIds.join(',')],
  );

  const { data, isLoading, isError, error, refetch } = useJobOffers(params);
  const rows = data?.items ?? [];

  // Bulk send/withdraw (RW17). Each action is offered only for the rows that can take it: a
  // draft can be sent, a draft or sent offer can be withdrawn.
  const rowIds = useMemo(() => rows.map((o) => o.id), [rows]);
  const selection = useTableSelection(rowIds);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [reason, setReason] = useState('');
  const bulk = useBulkJobOffers(() => {
    selection.clear();
    setWithdrawOpen(false);
    setReason('');
  });
  const picked = rows.filter((o) => selection.selectedIds.has(o.id));
  const sendable = picked.filter((o) => o.status === 'draft').map((o) => o.id);
  const withdrawable = picked
    .filter((o) => o.status === 'draft' || o.status === 'sent')
    .map((o) => o.id);
  // The candidates' answers, for everybody ticked. Accepting an offer nobody wrote takes the key to write.
  const [answeringAll, setAnsweringAll] = useState<'accept' | 'reject' | null>(null);
  const answerable = rows.filter(isUnderWay);
  const rejectable = picked.filter(isUnderWay);
  const acceptable = rejectable.filter((o) => o.status !== 'waiting' || canCreate);
  const answered = (): void => {
    selection.clear();
    setAnsweringAll(null);
  };
  const selectAll = canRespond && answerable.some((o) => !selection.selectedIds.has(o.id)) && (
    <Button
      size="sm"
      variant="secondary"
      onClick={() => selection.toggleMany(answerable.map((o) => o.id), true)}
      data-select-all-offers="true"
    >
      {t('offers.actions.selectAll')}
    </Button>
  );

  const columns: Column<JobOfferDto>[] = [
    {
      key: 'code',
      header: t('offers.columns.code'),
      render: (o) =>
        o.code === null ? <span className="text-slate-400">—</span> : <span className="font-mono text-xs" dir="ltr">{o.code}</span>,
    },
    {
      key: 'applicant',
      header: t('offers.columns.applicant'),
      render: (o) => <span>{o.applicantName}</span>,
    },
    // «هنحط الاداره و الوظيفه و الفرع في الجزء اللي تحت … جمب المتقدم». The filters above stay; the
    // row now says which branch, department and job it is for.
    { key: 'branch', header: t('recruitment.filters.branch'), render: (o) => placementNames.branch(o) },
    { key: 'department', header: t('offers.filters.department'), render: (o) => placementNames.department(o) },
    { key: 'job', header: t('offers.filters.job'), render: (o) => placementNames.job(o) },
    { key: 'status', header: t('offers.columns.status'), sortable: true, render: (o) => <OfferStatusBadge status={o.status} /> },
    { key: 'createdAt', header: t('offers.columns.created'), sortable: true, render: (o) => formatDate(o.createdAt, locale) },
    // «الراتب … لازقه في تاريخ الانشاء»: money reads from its end, as it does in every HR table, and
    // an end-aligned figure beside a start-aligned date met it across one gutter. Last of the data,
    // beside the row's action, it has room on both sides.
    {
      key: 'salary',
      header: t('offers.columns.salary'),
      align: 'end',
      render: (o) =>
        o.terms?.salary == null
          ? '—'
          : formatMoney(o.terms.salary.amount, o.terms.salary.currency, locale),
    },
    {
      key: 'write',
      header: '',
      // At its row's far end, as recruitment's other row actions sit, so it never meets the salary.
      align: 'end',
      // «جاهز لعرض العمل»: nobody has written the offer yet — the form opens for this person, as
      // the queue above the table used to open it.
      render: (o) => {
        if (!isUnderWay(o)) return null;
        const answer = (kind: 'accept' | 'reject') => (e: MouseEvent): void => {
          e.stopPropagation();
          setAnswering({ kind, offer: o });
        };
        return (
          <div className="flex items-center justify-end gap-2">
            {o.status === 'waiting' && canCreate && (
              <Button
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  navigate(writeOfferPath(o.applicantId));
                }}
                data-write-offer={o.applicantId}
              >
                {t('offers.awaiting.write')}
              </Button>
            )}
            {/* Accepting an offer nobody wrote writes it, which takes the key to write one too. */}
            {canRespond && (o.status !== 'waiting' || canCreate) && (
              <Button size="sm" variant="secondary" onClick={answer('accept')} data-accept-offer={o.id}>
                {t('offers.actions.accept')}
              </Button>
            )}
            {canRespond && (
              <Button size="sm" variant="danger" onClick={answer('reject')} data-reject-offer={o.id}>
                {t('offers.actions.reject')}
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  // «ميكنش … السطر تكملتو تحت»: every cell and header on one line. Ten columns are more than a
  // narrow laptop holds on one line, so there the table scrolls sideways instead of wrapping.
  const oneLineColumns = columns.map((c) => ({
    ...c,
    className: c.className ?? 'whitespace-nowrap',
    headerClassName: c.headerClassName ?? 'whitespace-nowrap',
  }));

  return (
    <PageContainer>
      <PageHeader
        title={t('recruitment.nav.offers')}
        breadcrumbs={[{ label: t('recruitment.title'), to: '/' }, { label: t('recruitment.nav.offers') }]}
      />

      <div className="space-y-4">
        <OfferFilters value={filters} onChange={changeFilters} />
        {selection.count === 0 && selectAll}
        {(canEdit || canRespond) && (
          <BulkActionBar count={selection.count} onClear={selection.clear}>
            {selectAll}
            {canRespond && (
              <>
                <Button size="sm" disabled={acceptable.length === 0} onClick={() => setAnsweringAll('accept')}>
                  {t('offers.actions.acceptSelected')}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={rejectable.length === 0}
                  onClick={() => setAnsweringAll('reject')}
                >
                  {t('offers.actions.rejectSelected')}
                </Button>
              </>
            )}
            {canEdit && (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={bulk.isPending}
                  disabled={sendable.length === 0}
                  onClick={() => void bulk.mutateAsync({ action: 'send', ids: sendable })}
                >
                  {t('offers.actions.sendSelected')}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={withdrawable.length === 0}
                  onClick={() => setWithdrawOpen(true)}
                >
                  {t('offers.actions.withdrawSelected')}
                </Button>
              </>
            )}
          </BulkActionBar>
        )}
        <DataTable
          selection={selection}
          columns={oneLineColumns}
          rows={rows}
          rowKey={(o) => o.id}
          loading={isLoading}
          error={isError ? error : undefined}
          onRetry={() => void refetch()}
          sort={sort}
          onSortChange={changeSort}
          onRowClick={(o) => navigate(o.id)}
        />
        {data !== undefined && data.meta.totalItems > 0 && (
          <Pagination
            meta={data.meta}
            onPageChange={(p) => patch({ page: String(p) }, false)}
            onPageSizeChange={(size) => patch({ size: String(size), page: null }, false)}
          />
        )}
      </div>

      {answering?.kind === 'accept' &&
        (answering.offer.terms === null ? (
          <AcceptUnwrittenOfferDialog offer={answering.offer} onClose={() => setAnswering(null)} />
        ) : (
          <AcceptOfferDialog
            offerId={answering.offer.id}
            version={answering.offer.version}
            onClose={() => setAnswering(null)}
          />
        ))}
      {answering?.kind === 'reject' && (
        <RejectOfferDialog
          offerId={answering.offer.id}
          version={answering.offer.version}
          onClose={() => setAnswering(null)}
        />
      )}

      {answeringAll === 'accept' && (
        <BulkAcceptOffersDialog offers={acceptable} onClose={() => setAnsweringAll(null)} onDone={answered} />
      )}
      {answeringAll === 'reject' && (
        <BulkRejectOffersDialog offers={rejectable} onClose={() => setAnsweringAll(null)} onDone={answered} />
      )}

      <Dialog
        open={withdrawOpen}
        onClose={() => setWithdrawOpen(false)}
        title={t('offers.actions.withdrawSelected')}
        description={t('bulk.reason.required')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setWithdrawOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={bulk.isPending}
              disabled={reason.trim() === ''}
              onClick={() =>
                void bulk.mutateAsync({ action: 'withdraw', ids: withdrawable, reason: reason.trim() })
              }
            >
              {t('offers.actions.withdrawSelected')}
            </Button>
          </>
        }
      >
        <Field label={t('bulk.reason.title')}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </Dialog>
    </PageContainer>
  );
};
