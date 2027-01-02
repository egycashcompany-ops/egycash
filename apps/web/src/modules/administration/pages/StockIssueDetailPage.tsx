// One stock issue's record (P6 plan §6.6, §9.4; P6.W3a to P6.W5a): the request and the store it was
// written on, who takes the goods, and what is given of each line. Written after the goods receipt's record.
//
// THE ACTS COME FROM THE RECORD (design §13.4 rule 1): a draft's edit, which opens the editor, and its posting
// and its cancel, two dialogs here; and a posted one's return, which opens the form of a new stock return. That
// form opens for whoever reads returns too, and so is the button drawn. An act that is held says why in words
// under the buttons: a title is read with a mouse alone.
//
// TWO DEPARTMENTS MAY STAND ON IT: the one that asked, whose consumption this is (OD-41 A), and the
// recipient's own, as HR had it. Each is named as such.
//
// WHAT A DRAFT IS WARNED OF stands above its cards, each only while it is true, and one with nothing to say
// draws nothing.
//
// WHAT IS LEFT OF A LINE, AND WHAT THE STORE HOLDS OF IT, are shown on a draft alone, as they are now: others
// may have taken of either since. What the posting would refuse is marked under the figure that says it, and
// refuses nothing here. The server tells what the store holds to whoever may edit the draft; whoever may not
// has no column of it.
//
// WHAT CAME BACK of a posted issue stands beside each line, and its returns in a card of their own after the
// lines, once something of it did.
//
// THE REGISTER'S KEY IS THE RECORD'S, so its crumb is always a link. The record is mounted afresh for each
// `:id`, so a dialog left open across Back or Forward never acts on another issue.
//
// A RE-READ THAT FAILS LEAVES THE RECORD, and a line above it says so with a retry. The record holds account
// ids, whose names are the platform directory's. An account gone, or not yet read, is a dash.
import { Fragment, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  type AdministrationStockIssueDetailDto,
  type AdministrationStockIssueLineDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { useDirectoryProfile } from '../../../platform/directory';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { EditIcon } from '../../../shared/ui/icons';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { formatDate, formatNumber, localized } from '../../../shared/lib/format';
import { useStockIssue } from '../api/stock-issues-queries';
import { Fact } from '../components/DocumentFacts';
import { IssueReturns } from '../components/IssueReturns';
import { PostingStatusBadge } from '../components/PostingStatusBadge';
import { RecordErrorState } from '../components/RecordErrorState';
import {
  CancelStockIssueDialog,
  PostStockIssueDialog,
  StockIssueLineMark,
} from '../components/StockIssueActionDialogs';
import { StockIssueNotes } from '../components/StockIssueNotes';
import { StockUnitMark } from '../components/StockMoves';
import { nameOf } from '../lib/purchase-request-view';
import { readRefused } from '../lib/refusals';
import { stockAdjustmentUnnumberedKey } from '../lib/stock-adjustment-view';
import {
  overLeftMark,
  shortMarks,
  stockIssueActs,
  type StockIssueAct,
} from '../lib/stock-issue-view';

const P = 'administration.stockIssues';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';
/** What any request is called by: a purchase request's own words, which name neither kind. */
const REQUEST = 'administration.purchaseRequests';

/** A second part of one card's facts, after a rule. */
const NEXT_FACTS =
  'mt-3 grid gap-x-6 border-t border-slate-100 pt-2 sm:grid-cols-2 dark:border-slate-800';

/** An account's name from the directory, or null: none given, not yet read, or gone. */
const usePersonName = (id: string | null): string | null => nameOf(useDirectoryProfile(id).data);

// ── The issue itself ────────────────────────────────────────────────────────

/** On which request, from which store and to whom, who wrote it, and how it ended. */
const IssueCard = ({ issue }: { issue: AdministrationStockIssueDetailDto }): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { recipient } = issue;
  const writtenBy = usePersonName(issue.createdByUserId);
  const postedBy = usePersonName(issue.postedByUserId);
  const cancelledBy = usePersonName(issue.cancelledByUserId);
  /** How it ended: its day, and who ended it. */
  const ends: { at: string | null; atLabel: string; by: string | null; byLabel: string }[] = [
    {
      at: issue.postedAt,
      atLabel: t(`${STOCK}.fields.postedAt`),
      by: postedBy,
      byLabel: t('administration.openingBalances.fields.postedBy'),
    },
    {
      at: issue.cancelledAt,
      atLabel: t(`${STOCK}.fields.cancelledAt`),
      by: cancelledBy,
      byLabel: t(`${REQUEST}.fields.cancelledBy`),
    },
  ];
  const ended = ends.flatMap(({ at, ...end }) => (at === null ? [] : [{ ...end, at }]));

  return (
    <Card className="lg:col-span-3">
      <CardHeader title={t(`${P}.sections.issue`)} />
      <CardBody>
        <dl className="grid gap-x-6 sm:grid-cols-2">
          <Fact
            label={t(`${P}.fields.request`)}
            value={issue.materialRequestNumber}
            mono
            {...(can('administrationMaterialRequest.view')
              ? { to: `/administration/material-requests/${issue.materialRequestId}` }
              : {})}
          />
          <Fact
            label={t(`${P}.fields.department`)}
            value={issue.departmentName === null ? null : localized(issue.departmentName, locale)}
          />
          <Fact
            label={t(`${STOCK}.fields.warehouse`)}
            value={localized(issue.warehouse.name, locale)}
            auto
          />
          <Fact label={t(`${STOCK}.fields.warehouseCode`)} value={issue.warehouse.code} mono />
          <Fact label={t(`${STOCK}.fields.branch`)} value={localized(issue.branchName, locale)} />
          <Fact label={t(`${P}.fields.recipient`)} value={issue.recipientName} auto />
          <Fact label={t(`${REQUEST}.fields.employeeCode`)} value={recipient.employeeCode} mono />
          <Fact
            label={t(`${REQUEST}.fields.jobTitle`)}
            value={recipient.jobTitle === null ? null : localized(recipient.jobTitle, locale)}
          />
          <Fact
            label={t(`${P}.fields.recipientDepartment`)}
            value={
              recipient.departmentName === null ? null : localized(recipient.departmentName, locale)
            }
          />
          <Fact label={t('administration.goodsReceipts.fields.writtenBy')} value={writtenBy} auto />
          <Fact
            label={t(`${STOCK}.fields.createdAt`)}
            value={formatDate(issue.createdAt, locale)}
          />
          <Fact label={t(`${STOCK}.fields.notes`)} value={issue.notes} auto wide />
        </dl>
        {ended.length > 0 && (
          <dl className={NEXT_FACTS} data-issue-stamps="">
            {ended.map(({ at, atLabel, by, byLabel }) => (
              <Fragment key={atLabel}>
                <Fact label={atLabel} value={formatDate(at, locale)} />
                <Fact label={byLabel} value={by} auto />
              </Fragment>
            ))}
          </dl>
        )}
      </CardBody>
    </Card>
  );
};

/** What is given of each line, what is left of it and in the store while it is a draft, and what came back. */
const LinesCard = ({ issue }: { issue: AdministrationStockIssueDetailDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const short = shortMarks(issue.lines);
  const figure = (qty: number): JSX.Element => (
    <span className="whitespace-nowrap tabular-nums">{formatNumber(qty, locale)}</span>
  );
  const columns: Column<AdministrationStockIssueLineDto>[] = [
    {
      key: 'itemCode',
      header: t(`${STOCK}.lines.itemCode`),
      render: (line) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {line.itemCode}
        </span>
      ),
    },
    {
      key: 'item',
      header: t(`${STOCK}.lines.item`),
      render: (line) => localized(line.itemName, locale),
    },
    {
      key: 'unit',
      header: t(`${STOCK}.lines.unit`),
      render: (line) => (
        <>
          {line.unitName === null ? '—' : localized(line.unitName, locale)}
          <StockUnitMark of="issue" line={line} />
        </>
      ),
    },
    {
      key: 'qty',
      header: t(`${STOCK}.lines.qty`),
      align: 'end',
      render: (line) => figure(line.qty),
    },
    ...(issue.lines.some(({ leftQty }) => leftQty !== null)
      ? [
          {
            key: 'left',
            header: t('administration.materialRequests.lines.left'),
            align: 'end' as const,
            render: (line: AdministrationStockIssueLineDto) => (
              <>
                {line.leftQty === null ? '—' : figure(line.leftQty)}
                <StockIssueLineMark mark={overLeftMark(line, issue.issuable)} />
              </>
            ),
          },
        ]
      : []),
    ...(issue.lines.some(({ onHandQty }) => onHandQty !== null)
      ? [
          {
            key: 'onHand',
            header: t('administration.stock.columns.onHand'),
            align: 'end' as const,
            render: (line: AdministrationStockIssueLineDto) => (
              <>
                {line.onHandQty === null ? '—' : figure(line.onHandQty)}
                <StockIssueLineMark mark={short.get(line.lineId)} />
              </>
            ),
          },
        ]
      : []),
    ...(issue.lines.some(({ returnedQty }) => (returnedQty ?? 0) > 0)
      ? [
          {
            key: 'returned',
            header: t('administration.goodsReceipts.lines.returned'),
            align: 'end' as const,
            render: ({ returnedQty }: AdministrationStockIssueLineDto) => figure(returnedQty ?? 0),
          },
        ]
      : []),
    {
      key: 'notes',
      header: t(`${STOCK}.lines.notes`),
      render: (line) => (line.notes === null ? '—' : <span dir="auto">{line.notes}</span>),
    },
  ];
  return (
    <Card className="lg:col-span-3">
      <CardHeader title={t(`${STOCK}.sections.lines`)} />
      <CardBody>
        <DataTable
          embedded
          minColumnWidth={6.5}
          columns={columns}
          rows={issue.lines}
          rowKey={(line) => line.lineId}
          empty={t(`${P}.noLines`)}
        />
      </CardBody>
    </Card>
  );
};

/** The posted returns of it, once something came back. */
const ReturnsCard = ({
  returns,
}: Pick<AdministrationStockIssueDetailDto, 'returns'>): JSX.Element => {
  const t = useT();
  return (
    <Card className="lg:col-span-3">
      <CardHeader title={t(`${P}.returns.title`)} />
      <CardBody>
        <IssueReturns returns={returns} />
      </CardBody>
    </Card>
  );
};

// ── The page ────────────────────────────────────────────────────────────────

/** The acts that are dialogs here: the edit and the return have pages of their own. */
type OpenAct = Exclude<StockIssueAct['key'], 'edit' | 'return'>;

/** One issue's record, mounted for one id: no dialog of it outlives it. */
const StockIssueRecord = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const { data: issue, isPending, isFetching, isPaused, error, refetch } = useStockIssue(id);
  const navigate = useNavigate();
  const can = useCan();
  const [open, setOpen] = useState<OpenAct | null>(null);
  /** Closes the dialog of the act answered, and never another opened while its answer was out. */
  const close = (answered: OpenAct) => (): void =>
    setOpen((now) => (now === answered ? null : now));

  if (isPending) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }
  // A re-read that fails keeps the record it holds, and a dialog open on it. One that is refused says the
  // issue is out of the reader's reach now, and takes the record away.
  if (issue === undefined || readRefused(error)) {
    return (
      <PageContainer>
        <RecordErrorState error={error} onRetry={() => void refetch()} />
      </PageContainer>
    );
  }

  /** The last read of the record held came to nothing: what stands here may be out of date. */
  const unread = error !== null;
  // Lost with the connection, an act's re-read waits for it to come back: it has read nothing yet.
  const rereading = isFetching || isPaused;
  const title = issue.number ?? t(stockAdjustmentUnnumberedKey(issue.status));
  const acts = stockIssueActs(issue).filter(
    ({ key }) => key !== 'return' || can('administrationStockReturn.view'),
  );
  const reasonOf = (act: StockIssueAct): string | undefined =>
    act.enabled || act.reason === null ? undefined : t(`${P}.reasons.${act.reason}`);
  /** Why acts are held, each reason once, to stand under the buttons. */
  const reasons = [...new Set(acts.flatMap((act) => reasonOf(act) ?? []))];
  const actButton = (act: StockIssueAct): JSX.Element => {
    const why = reasonOf(act);
    const { key } = act;
    return (
      <Button
        key={key}
        size="sm"
        variant={key === 'post' ? 'primary' : 'secondary'}
        disabled={!act.enabled}
        data-issue-act={key}
        {...(why === undefined ? {} : { title: why })}
        {...(key === 'edit' ? { leftIcon: <EditIcon className="h-4 w-4" /> } : {})}
        onClick={() => {
          if (key === 'edit') navigate(`/administration/stock-issues/${issue.id}/edit`);
          else if (key === 'return') {
            navigate(`/administration/stock-returns/new?stockIssueId=${issue.id}`);
          } else setOpen(key);
        }}
      >
        {t(`${P}.acts.${key}`)}
      </Button>
    );
  };

  return (
    <PageContainer>
      <PageHeader
        title={title}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.stockIssues'), to: '/administration/stock-issues' },
          { label: title },
        ]}
        aside={<PostingStatusBadge status={issue.status} />}
        {...(acts.length === 0
          ? {}
          : {
              actions: (
                <>
                  {acts.map(actButton)}
                  {reasons.length > 0 && (
                    <div className="basis-full sm:text-end">
                      {reasons.map((reason) => (
                        <p
                          key={reason}
                          data-act-reason=""
                          className="text-xs text-slate-500 dark:text-slate-400"
                        >
                          {reason}
                        </p>
                      ))}
                    </div>
                  )}
                </>
              ),
            })}
      />

      {unread && (
        <div
          role="alert"
          data-issue-unread=""
          className="mb-4 flex flex-col items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:flex-row sm:items-center sm:gap-x-3 dark:bg-red-950/40 dark:text-red-300"
        >
          <p className="min-w-0 sm:flex-1">{t(`${P}.unread`)}</p>
          <Button size="sm" variant="secondary" loading={isFetching} onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      )}

      {issue.status === 'draft' && (
        <StockIssueNotes
          className="mb-4"
          issuable={issue.issuable}
          otherDrafts={issue.otherDrafts}
        />
      )}

      {/* One column of zero minimum below `lg`, so no card widens past a phone's screen. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <IssueCard issue={issue} />

        <LinesCard issue={issue} />

        {issue.returns.length > 0 && <ReturnsCard returns={issue.returns} />}
      </div>

      <PostStockIssueDialog
        open={open === 'post'}
        onClose={close('post')}
        issue={issue}
        unread={unread}
        rereading={rereading}
      />
      <CancelStockIssueDialog
        open={open === 'cancel'}
        onClose={close('cancel')}
        issue={issue}
        unread={unread}
        rereading={rereading}
      />
    </PageContainer>
  );
};

export const StockIssueDetailPage = (): JSX.Element => {
  const { id = '' } = useParams<{ id: string }>();
  return <StockIssueRecord key={id} id={id} />;
};
