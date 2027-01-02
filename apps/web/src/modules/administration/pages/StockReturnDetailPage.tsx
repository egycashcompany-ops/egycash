// One stock return's record (P6 plan §6.6, §9.4; P6.W4a, P6.W4b): the issue and the store it was written on, who
// brought the goods, what shows their state, and what came back of each line. Written after the supplier
// return's record and the stock issue's.
//
// THE ACTS COME FROM THE RECORD (design §13.4 rule 1): a draft's edit, which opens the editor, and its posting
// and its cancel, each a dialog here. An act that is held says why in words under the buttons: a title is read
// with a mouse alone.
//
// TWO DEPARTMENTS MAY STAND ON IT: the one that had asked for the goods, and the one of whoever brought them
// back, as HR had it. Each is named as such.
//
// DAMAGED GOODS STAND ON THE BALANCE (OD-43 A): once a return that brought some is posted, a note above its
// cards says so, and leads whoever may write an adjustment to one. It stays for as long as the return is read,
// for nothing ties the write-off to it. The dialog of the posting says the same before it.
//
// WHAT MAY STILL COME BACK OF A LINE is shown on a draft alone, as it is now: others may have returned some of
// it since. What the posting would refuse is marked under the figure that says it, and refuses nothing here.
//
// THE REGISTER'S KEY IS THE RECORD'S, so its crumb is always a link. The record is mounted afresh for each
// `:id`, so a dialog left open across Back or Forward never acts on another return.
//
// A RE-READ THAT FAILS LEAVES THE RECORD, and a line above it says so with a retry. The record holds account
// ids, whose names are the platform directory's. An account gone, or not yet read, is a dash.
import { Fragment, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ADMINISTRATION_EVIDENCE_MAX_MB,
  ADMINISTRATION_EVIDENCE_MIMES,
  type AdministrationStockReturnDetailDto,
  type AdministrationStockReturnLineDto,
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
import { fetchStockReturnAttachment } from '../api/stock-returns-api';
import {
  useAddStockReturnAttachment,
  useRemoveStockReturnAttachment,
  useStockReturn,
} from '../api/stock-returns-queries';
import {
  DocumentAttachments,
  type DocumentAttachmentsProps,
} from '../components/DocumentAttachments';
import { Fact } from '../components/DocumentFacts';
import { PostingStatusBadge } from '../components/PostingStatusBadge';
import { RecordErrorState } from '../components/RecordErrorState';
import { StockUnitMark } from '../components/StockMoves';
import {
  CancelStockReturnDialog,
  nameOfStockReturn,
  PostStockReturnDialog,
  sayStockReturnOutcome,
  StockReturnLineMarks,
} from '../components/StockReturnActionDialogs';
import { nameOf } from '../lib/purchase-request-view';
import { readRefused } from '../lib/refusals';
import { stockAdjustmentUnnumberedKey } from '../lib/stock-adjustment-view';
import { stockReturnActs, type StockReturnAct } from '../lib/stock-return-view';
import { stockReasonKey } from '../lib/stock-view';

const P = 'administration.stockReturns';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';
/** What a return to a supplier says of a line is said of a return to the store in the same words. */
const BACK = 'administration.supplierReturns';
/** What any request is called by: a purchase request's own words, which name neither kind. */
const REQUEST = 'administration.purchaseRequests';

/** A second part of one card's facts, after a rule. */
const NEXT_FACTS =
  'mt-3 grid gap-x-6 border-t border-slate-100 pt-2 sm:grid-cols-2 dark:border-slate-800';

/** An account's name from the directory, or null: none given, not yet read, or gone. */
const usePersonName = (id: string | null): string | null => nameOf(useDirectoryProfile(id).data);

// ── The files ───────────────────────────────────────────────────────────────

/** What a file may be: the evidence's own list, a photo of the damage among it. */
const TAKES = { mimes: ADMINISTRATION_EVIDENCE_MIMES, maxMb: ADMINISTRATION_EVIDENCE_MAX_MB };

const StockReturnAttachments = ({
  stockReturn,
  unread,
  rereading,
  onScanPending,
}: Pick<DocumentAttachmentsProps, 'onScanPending' | 'rereading' | 'unread'> & {
  stockReturn: AdministrationStockReturnDetailDto;
}): JSX.Element => {
  const t = useT();
  const add = useAddStockReturnAttachment();
  const remove = useRemoveStockReturnAttachment();
  return (
    <DocumentAttachments
      of="stock-return"
      record={stockReturn}
      name={nameOfStockReturn(stockReturn)}
      takes={TAKES}
      words={{
        title: t(`${STOCK}.attachments.title`),
        none: t(`${P}.attachments.none`),
        full: t(`${P}.attachments.full`),
        labelHint: t(`${P}.attachments.labelHint`),
        removeBody: t(`${P}.attachments.removeBody`),
        unconfirmed: t(`${STOCK}.attachments.unconfirmed`),
        stale: t(`${P}.refusals.stale`),
        staleUnread: t(`${P}.refusals.staleUnread`),
        moved: t(`${P}.refusals.moved`),
      }}
      add={add}
      remove={remove}
      load={(attachmentId) => fetchStockReturnAttachment(stockReturn.id, attachmentId)}
      say={(outcome, answered) => sayStockReturnOutcome(t, outcome, answered)}
      unread={unread}
      rereading={rereading}
      onScanPending={onScanPending}
      className="lg:col-span-3"
    />
  );
};

// ── The return itself ───────────────────────────────────────────────────────

/** Of which issue, to which store and by whom, who wrote it, and how it ended. */
const ReturnCard = ({
  stockReturn,
}: {
  stockReturn: AdministrationStockReturnDetailDto;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { returnedBy } = stockReturn;
  const writtenBy = usePersonName(stockReturn.createdByUserId);
  const postedBy = usePersonName(stockReturn.postedByUserId);
  const cancelledBy = usePersonName(stockReturn.cancelledByUserId);
  /** How it ended: its day, and who ended it. */
  const ends: { at: string | null; atLabel: string; by: string | null; byLabel: string }[] = [
    {
      at: stockReturn.postedAt,
      atLabel: t(`${STOCK}.fields.postedAt`),
      by: postedBy,
      byLabel: t('administration.openingBalances.fields.postedBy'),
    },
    {
      at: stockReturn.cancelledAt,
      atLabel: t(`${STOCK}.fields.cancelledAt`),
      by: cancelledBy,
      byLabel: t(`${REQUEST}.fields.cancelledBy`),
    },
  ];
  const ended = ends.flatMap(({ at, ...end }) => (at === null ? [] : [{ ...end, at }]));

  return (
    <Card className="lg:col-span-3">
      <CardHeader title={t(`${P}.sections.return`)} />
      <CardBody>
        <dl className="grid gap-x-6 sm:grid-cols-2">
          <Fact
            label={t(`${P}.fields.issue`)}
            value={stockReturn.stockIssueNumber}
            mono
            {...(can('administrationStockIssue.view')
              ? { to: `/administration/stock-issues/${stockReturn.stockIssueId}` }
              : {})}
          />
          <Fact
            label={t('administration.stockIssues.fields.department')}
            value={
              stockReturn.departmentName === null
                ? null
                : localized(stockReturn.departmentName, locale)
            }
          />
          <Fact
            label={t(`${STOCK}.fields.warehouse`)}
            value={localized(stockReturn.warehouse.name, locale)}
            auto
          />
          <Fact
            label={t(`${STOCK}.fields.warehouseCode`)}
            value={stockReturn.warehouse.code}
            mono
          />
          <Fact
            label={t(`${STOCK}.fields.branch`)}
            value={localized(stockReturn.branchName, locale)}
          />
          <Fact label={t(`${P}.fields.returnedBy`)} value={stockReturn.returnedByName} auto />
          <Fact label={t(`${REQUEST}.fields.employeeCode`)} value={returnedBy.employeeCode} mono />
          <Fact
            label={t(`${REQUEST}.fields.jobTitle`)}
            value={returnedBy.jobTitle === null ? null : localized(returnedBy.jobTitle, locale)}
          />
          <Fact
            label={t(`${P}.fields.returnedByDepartment`)}
            value={
              returnedBy.departmentName === null
                ? null
                : localized(returnedBy.departmentName, locale)
            }
          />
          <Fact label={t('administration.goodsReceipts.fields.writtenBy')} value={writtenBy} auto />
          <Fact
            label={t(`${STOCK}.fields.createdAt`)}
            value={formatDate(stockReturn.createdAt, locale)}
          />
          <Fact label={t(`${STOCK}.fields.notes`)} value={stockReturn.notes} auto wide />
        </dl>
        {ended.length > 0 && (
          <dl className={NEXT_FACTS} data-stock-return-stamps="">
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

/** What came back of each line of the issue, how and why; of a draft, how much of it may still come back. */
const LinesCard = ({
  stockReturn: { status, lines },
}: {
  stockReturn: AdministrationStockReturnDetailDto;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const figure = (qty: number): JSX.Element => (
    <span className="whitespace-nowrap tabular-nums">{formatNumber(qty, locale)}</span>
  );
  const columns: Column<AdministrationStockReturnLineDto>[] = [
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
          <StockUnitMark of="stock-return" line={line} />
        </>
      ),
    },
    {
      key: 'qty',
      header: t(`${BACK}.lines.qty`),
      align: 'end',
      render: (line) => figure(line.qty),
    },
    {
      key: 'condition',
      header: t(`${P}.lines.condition`),
      render: (line) => t(`${P}.conditions.${line.condition}`),
    },
    {
      key: 'reasonCode',
      header: t(`${BACK}.lines.reasonCode`),
      render: (line) => {
        const word = stockReasonKey(line.reasonCode, 'issueReturn');
        return (
          <>
            {word === null ? '—' : t(word)}
            {line.reason !== null && (
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                <span dir="auto">{line.reason}</span>
              </span>
            )}
          </>
        );
      },
    },
    ...(status === 'draft'
      ? [
          {
            key: 'returnable',
            header: t(`${BACK}.lines.returnable`),
            align: 'end' as const,
            render: (line: AdministrationStockReturnLineDto) => (
              <>
                {line.returnableQty === null ? '—' : figure(line.returnableQty)}
                <StockReturnLineMarks line={line} />
              </>
            ),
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
          rows={lines}
          rowKey={(line) => line.lineId}
          empty={t(`${P}.noLines`)}
        />
      </CardBody>
    </Card>
  );
};

/** That what came back damaged stands on the balance, and where it is written off. */
const DamagedNote = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  // The editor's page asks for both keys.
  const mayWriteOff =
    can('administrationStockAdjustment.view') && can('administrationStockAdjustment.create');
  return (
    <p
      role="note"
      data-stock-return-note="damaged"
      className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
    >
      {t(`${P}.damagedOnHand`)}
      {mayWriteOff && (
        <>
          {' '}
          <Link to="/administration/stock-adjustments/new" className="font-medium underline">
            {t(`${STOCK}.create`)}
          </Link>
        </>
      )}
    </p>
  );
};

// ── The page ────────────────────────────────────────────────────────────────

/** The acts that are dialogs here: the edit has a page of its own. */
type OpenAct = Exclude<StockReturnAct['key'], 'edit'>;

/** One return's record, mounted for one id: no dialog of it outlives it. */
const StockReturnRecord = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const { data: stockReturn, isPending, isFetching, isPaused, error, refetch } = useStockReturn(id);
  const navigate = useNavigate();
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
  // return is out of the reader's reach now, and takes the record away.
  if (stockReturn === undefined || readRefused(error)) {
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
  const title = stockReturn.number ?? t(stockAdjustmentUnnumberedKey(stockReturn.status));
  const acts = stockReturnActs(stockReturn);
  const reasonOf = (act: StockReturnAct): string | undefined =>
    act.enabled || act.reason === null ? undefined : t(`${P}.reasons.${act.reason}`);
  /** Why acts are held, each reason once, to stand under the buttons. */
  const reasons = [...new Set(acts.flatMap((act) => reasonOf(act) ?? []))];
  const actButton = (act: StockReturnAct): JSX.Element => {
    const why = reasonOf(act);
    const { key } = act;
    return (
      <Button
        key={key}
        size="sm"
        variant={key === 'post' ? 'primary' : 'secondary'}
        disabled={!act.enabled}
        data-stock-return-act={key}
        {...(why === undefined ? {} : { title: why })}
        {...(key === 'edit' ? { leftIcon: <EditIcon className="h-4 w-4" /> } : {})}
        onClick={() =>
          key === 'edit'
            ? navigate(`/administration/stock-returns/${stockReturn.id}/edit`)
            : setOpen(key)
        }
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
          { label: t('administration.nav.stockReturns'), to: '/administration/stock-returns' },
          { label: title },
        ]}
        aside={<PostingStatusBadge status={stockReturn.status} />}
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
          data-stock-return-unread=""
          className="mb-4 flex flex-col items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:flex-row sm:items-center sm:gap-x-3 dark:bg-red-950/40 dark:text-red-300"
        >
          <p className="min-w-0 sm:flex-1">{t(`${P}.unread`)}</p>
          <Button size="sm" variant="secondary" loading={isFetching} onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      )}

      {stockReturn.status === 'posted' && stockReturn.hasDamaged && <DamagedNote />}

      {/* One column of zero minimum below `lg`, so no card widens past a phone's screen. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <ReturnCard stockReturn={stockReturn} />

        <StockReturnAttachments
          stockReturn={stockReturn}
          unread={unread}
          rereading={rereading}
          onScanPending={() => void refetch()}
        />

        <LinesCard stockReturn={stockReturn} />
      </div>

      <PostStockReturnDialog
        open={open === 'post'}
        onClose={close('post')}
        stockReturn={stockReturn}
        unread={unread}
        rereading={rereading}
      />
      <CancelStockReturnDialog
        open={open === 'cancel'}
        onClose={close('cancel')}
        stockReturn={stockReturn}
        unread={unread}
        rereading={rereading}
      />
    </PageContainer>
  );
};

export const StockReturnDetailPage = (): JSX.Element => {
  const { id = '' } = useParams<{ id: string }>();
  return <StockReturnRecord key={id} id={id} />;
};
