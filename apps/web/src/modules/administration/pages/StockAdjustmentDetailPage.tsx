// One stock adjustment's record (P5 plan §9.4; P5.W1b): which store it puts right, by which lines and for
// what reasons; the files that show it; its approval chain and the rounds before it; and how it stands.
// Written after the purchase order's record, on the purchase request's grid, whose files stand beside the
// chain as these do.
//
// THE ACTS COME FROM THE RECORD (design §13.4 rule 1): a draft's edit, on a page of its own (P5.W1c); the
// submission, the decision, the return and the cancel, each a dialog here (`stockAdjustmentActs`); and its
// paper, a form nobody counts, so nothing is asked before it (P5 plan §8.1). The decision and the return
// stand in the approval panel while it offers them, else in the header. AN ACT THAT IS HELD SAYS WHY IN
// WORDS under the buttons: a title is read with a mouse alone. The copy of the paper that was signed has a
// card of its own under the approvals, for every reader, which draws the act on it
// (`StockDocumentSignedCopies.tsx`): whoever decides sees there whether it is of what they decide on.
//
// THE RECORD IS OPENED UNDER `.view` OR `.approve`: whoever decides adjustments opens what they decide, so
// the register's crumb is a link for a `.view` holder alone. It is mounted afresh for each `:id`, so a
// dialog left open across Back or Forward never acts on another adjustment.
//
// WHAT A LINE TAKES OUT STANDS BESIDE WHAT THE STORE HOLDS, until the document ends: whoever approves sees
// which lines it cannot meet (`shortNow`). It is a mark; the last approval judges again.
//
// THE FILES SAY WHAT A WRITE-OFF STILL LACKS while they can change, before the submission is refused for it
// (`evidenceNeed`, OD-76 A).
//
// A RE-READ THAT FAILS LEAVES THE RECORD, and a line above it says so with a retry. The stamps hold account
// ids: the names are the platform directory's, and an account gone or not yet read is a dash.
import { Fragment, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ADMINISTRATION_EVIDENCE_MAX_MB,
  ADMINISTRATION_EVIDENCE_MIMES,
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationStockAdjustmentLineDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { useDirectoryProfile } from '../../../platform/directory';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { ApprovalChainPanel } from '../../../platform/approvals/ApprovalChainPanel';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { EditIcon, PrinterIcon } from '../../../shared/ui/icons';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { formatDate, formatNumber, localized } from '../../../shared/lib/format';
import { fetchStockAdjustmentAttachment, printStockAdjustment } from '../api/stock-adjustments-api';
import {
  useAddStockAdjustmentAttachment,
  useRemoveStockAdjustmentAttachment,
  useStockAdjustment,
} from '../api/stock-adjustments-queries';
import {
  DocumentAttachments,
  type DocumentAttachmentsProps,
} from '../components/DocumentAttachments';
import { Fact } from '../components/DocumentFacts';
import { EarlierRounds } from '../components/EarlierRounds';
import { printFormAndSay, usePaperPrint } from '../components/paper-print';
import { RecordErrorState } from '../components/RecordErrorState';
import {
  CancelStockAdjustmentDialog,
  DecideStockAdjustmentDialog,
  ReturnStockAdjustmentDialog,
  StockAdjustmentShortMark,
  SubmitStockAdjustmentDialog,
  sayStockAdjustmentOutcome,
} from '../components/StockAdjustmentActionDialogs';
import { StockAdjustmentStatusBadge } from '../components/StockAdjustmentStatusBadge';
import { StockAdjustmentSignedCopy } from '../components/StockDocumentSignedCopies';
import { StockUnitMark } from '../components/StockMoves';
import { formatYmd, nameOf } from '../lib/purchase-request-view';
import { adjustmentRefusalAlert, readRefused } from '../lib/refusals';
import { printStockAdjustmentPaper } from '../lib/stock-adjustment-print';
import {
  evidenceNeed,
  shortNow,
  showsAdjustmentSignedCopy,
  stockAdjustmentActs,
  stockAdjustmentUnnumberedKey,
  type StockAdjustmentAct,
} from '../lib/stock-adjustment-view';
import { stockReasonKey } from '../lib/stock-view';

const P = 'administration.stockAdjustments';

/** What stands under a cell's first line, one fact a line: a quantity stays whole, a reason may wrap. */
const UNDER = 'block text-xs text-slate-500 dark:text-slate-400';
/** A second part of one card's facts, after a rule. */
const NEXT_FACTS =
  'mt-3 grid gap-x-6 border-t border-slate-100 pt-2 sm:grid-cols-2 dark:border-slate-800';

/** Which act's dialog is open; the edit is a page of its own, and the print asks nothing. */
type OpenAct = Exclude<StockAdjustmentAct['key'], 'edit' | 'print'> | null;

/** What the page is there for, at each status that has one; every other act stands beside it. */
const PRIMARY: readonly OpenAct[] = ['submit', 'decide'];

/** An account's name from the directory, or null: none given, not yet read, or gone. */
const usePersonName = (id: string | null): string | null => nameOf(useDirectoryProfile(id).data);

// ── The files ───────────────────────────────────────────────────────────────

/** What a file may be: a phone photo, or a scanned or saved PDF (OD-76 formats (i)). */
const TAKES = { mimes: ADMINISTRATION_EVIDENCE_MIMES, maxMb: ADMINISTRATION_EVIDENCE_MAX_MB };

const StockAdjustmentAttachments = ({
  adjustment,
  unread,
  rereading,
  onScanPending,
  className,
}: Pick<DocumentAttachmentsProps, 'onScanPending' | 'rereading' | 'unread'> & {
  adjustment: AdministrationStockAdjustmentDetailDto;
  className: string;
}): JSX.Element => {
  const t = useT();
  const add = useAddStockAdjustmentAttachment();
  const remove = useRemoveStockAdjustmentAttachment();
  const need = evidenceNeed(adjustment);
  return (
    <DocumentAttachments
      of="adjustment"
      record={adjustment}
      takes={TAKES}
      words={{
        title: t(`${P}.attachments.title`),
        none: t(`${P}.attachments.none`),
        full: t(`${P}.attachments.full`),
        labelHint: t(`${P}.attachments.labelHint`),
        removeBody: t(`${P}.attachments.removeBody`),
        unconfirmed: t(`${P}.attachments.unconfirmed`),
        stale: t(`${P}.refusals.stale`),
        staleUnread: t(`${P}.refusals.staleUnread`),
        moved: t(`${P}.refusals.moved`),
      }}
      needs={need === null ? null : t(`${P}.attachments.${need}`)}
      add={add}
      remove={remove}
      load={(attachmentId) => fetchStockAdjustmentAttachment(adjustment.id, attachmentId)}
      say={(outcome, answered) => sayStockAdjustmentOutcome(t, outcome, answered)}
      unread={unread}
      rereading={rereading}
      onScanPending={onScanPending}
      className={className}
    />
  );
};

// ── The adjustment itself ───────────────────────────────────────────────────

/** Which store it puts right, who wrote it, and each step it has been through. */
const AdjustmentCard = ({
  adjustment,
  className,
}: {
  adjustment: AdministrationStockAdjustmentDetailDto;
  className: string;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { businessDate } = adjustment;
  // The record stamps ids alone: each name is the directory's, never the trail's, which may be gone.
  const writtenBy = usePersonName(adjustment.createdByUserId);
  const submittedBy = usePersonName(adjustment.submittedBy);
  const postedBy = usePersonName(adjustment.postedByUserId);
  const rejectedBy = usePersonName(adjustment.rejectedByUserId);
  const returnedBy = usePersonName(adjustment.returnedByUserId);
  const cancelledBy = usePersonName(adjustment.cancelledByUserId);
  const rejection = adjustment.approvalTrail?.steps.find(({ outcome }) => outcome === 'rejected');

  /** One step it went through: its day, who took it, and what they wrote where the step asks it. */
  const steps: {
    at: string | null;
    key: string;
    by: string | null;
    byKey: string;
    why?: [string, string | null];
  }[] = [
    { at: adjustment.submittedAt, key: 'submittedAt', by: submittedBy, byKey: 'submittedBy' },
    { at: adjustment.postedAt, key: 'postedAt', by: postedBy, byKey: 'decidedBy' },
    {
      at: adjustment.rejectedAt,
      key: 'rejectedAt',
      by: rejectedBy,
      byKey: 'decidedBy',
      why: ['rejectionReason', rejection?.comment ?? null],
    },
    {
      at: adjustment.returnedAt,
      key: 'returnedAt',
      by: returnedBy,
      byKey: 'returnedBy',
      why: ['returnReason', adjustment.returnReason],
    },
    {
      at: adjustment.cancelledAt,
      key: 'cancelledAt',
      by: cancelledBy,
      byKey: 'cancelledBy',
      // A draft that never took a number ends with no reason.
      ...(adjustment.cancelReason === null
        ? {}
        : { why: ['cancelReason', adjustment.cancelReason] }),
    },
  ];
  const taken = steps.flatMap(({ at, ...step }) => (at === null ? [] : [{ ...step, at }]));

  return (
    <Card className={className}>
      <CardHeader title={t(`${P}.sections.adjustment`)} />
      <CardBody>
        <dl className="grid gap-x-6 sm:grid-cols-2">
          <Fact
            label={t(`${P}.fields.warehouse`)}
            value={localized(adjustment.warehouse.name, locale)}
            auto
          />
          <Fact label={t(`${P}.fields.warehouseCode`)} value={adjustment.warehouse.code} mono />
          <Fact label={t(`${P}.fields.branch`)} value={localized(adjustment.branchName, locale)} />
          <Fact label={t(`${P}.fields.writtenBy`)} value={writtenBy} auto />
          <Fact
            label={t(`${P}.fields.businessDate`)}
            value={businessDate === null ? null : formatYmd(businessDate, locale)}
          />
          <Fact
            label={t(`${P}.fields.createdAt`)}
            value={formatDate(adjustment.createdAt, locale)}
          />
          <Fact label={t(`${P}.fields.notes`)} value={adjustment.notes} auto wide />
        </dl>
        {taken.length > 0 && (
          <dl className={NEXT_FACTS} data-adjustment-stamps="">
            {taken.map(({ key, at, by, byKey, why }) => (
              <Fragment key={key}>
                <Fact label={t(`${P}.fields.${key}`)} value={formatDate(at, locale)} />
                <Fact label={t(`${P}.fields.${byKey}`)} value={by} auto />
                {why !== undefined && (
                  <Fact label={t(`${P}.fields.${why[0]}`)} value={why[1]} auto wide />
                )}
              </Fragment>
            ))}
          </dl>
        )}
      </CardBody>
    </Card>
  );
};

/** Its lines: what each puts in or takes out and why, beside what the store holds of what is taken. */
const LinesCard = ({
  adjustment,
}: {
  adjustment: AdministrationStockAdjustmentDetailDto;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const short = shortNow(adjustment);
  /** What is there of what a line takes out: the mark in its place where that is too little. */
  const onHand = ({
    lineId,
    onHandQty,
    unitName,
  }: AdministrationStockAdjustmentLineDto): JSX.Element | null => {
    if (short.has(lineId)) return <StockAdjustmentShortMark there={short.get(lineId)} />;
    if (onHandQty === null) return null;
    return (
      <span className={`${UNDER} whitespace-nowrap`}>
        {t(`${P}.lines.onHandNow`, {
          qty: formatNumber(onHandQty, locale),
          unit: unitName === null ? '' : localized(unitName, locale),
        })}
      </span>
    );
  };
  const columns: Column<AdministrationStockAdjustmentLineDto>[] = [
    {
      key: 'itemCode',
      header: t(`${P}.lines.itemCode`),
      render: (line) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {line.itemCode}
        </span>
      ),
    },
    {
      key: 'item',
      header: t(`${P}.lines.item`),
      render: (line) => localized(line.itemName, locale),
    },
    {
      key: 'kind',
      header: t(`${P}.lines.kind`),
      render: (line) => t(`administration.stock.kind.${line.kind}`),
    },
    {
      key: 'unit',
      header: t(`${P}.lines.unit`),
      render: (line) => (
        <>
          {line.unitName === null ? '—' : localized(line.unitName, locale)}
          <StockUnitMark of="adjustment" line={line} />
        </>
      ),
    },
    {
      key: 'qty',
      header: t(`${P}.lines.qty`),
      align: 'end',
      render: (line) => (
        <>
          <span className="whitespace-nowrap tabular-nums">{formatNumber(line.qty, locale)}</span>
          {onHand(line)}
        </>
      ),
    },
    {
      key: 'reasonCode',
      header: t(`${P}.lines.reasonCode`),
      render: (line) => {
        const word = stockReasonKey(line.reasonCode, line.kind);
        return (
          <>
            {word === null ? '—' : t(word)}
            {line.reason !== null && (
              <span className={UNDER}>
                <span dir="auto">{line.reason}</span>
              </span>
            )}
          </>
        );
      },
    },
    {
      key: 'notes',
      header: t(`${P}.lines.notes`),
      render: (line) => (line.notes === null ? '—' : <span dir="auto">{line.notes}</span>),
    },
  ];
  return (
    <Card className="lg:col-span-3">
      <CardHeader title={t(`${P}.sections.lines`)} />
      <CardBody>
        <DataTable
          embedded
          minColumnWidth={6.5}
          columns={columns}
          rows={adjustment.lines}
          rowKey={(line) => line.lineId}
          empty={t(`${P}.noLines`)}
        />
      </CardBody>
    </Card>
  );
};

// ── The page ────────────────────────────────────────────────────────────────

/** One adjustment's record, mounted for one id: no dialog of it outlives it. */
const StockAdjustmentRecord = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const can = useCan();
  const navigate = useNavigate();
  const {
    data: adjustment,
    isPending,
    isFetching,
    isPaused,
    error,
    refetch,
  } = useStockAdjustment(id);
  const [open, setOpen] = useState<OpenAct>(null);
  const { printing, print } = usePaperPrint(() => void refetch());
  /** Closes the dialog of the act answered, and never another opened while its answer was out. */
  const close = (answered: OpenAct) => (): void =>
    setOpen((now) => (now === answered ? null : now));
  const returnedBy = usePersonName(adjustment?.returnedByUserId ?? null);

  if (isPending) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }
  // A re-read that fails keeps the record it holds, and a dialog open on it with what was typed. One
  // that is refused says the adjustment is out of the reader's reach now, and takes the record away.
  if (adjustment === undefined || readRefused(error)) {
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
  const title = adjustment.number ?? t(stockAdjustmentUnnumberedKey(adjustment.status));
  const acts = stockAdjustmentActs(adjustment);
  const reasonOf = (act: StockAdjustmentAct): string | undefined =>
    act.enabled || act.reason === null ? undefined : t(`${P}.reasons.${act.reason}`);
  /** Why the acts of a group are held, each reason once, to stand under their buttons. */
  const reasonsOf = (group: readonly StockAdjustmentAct[]): JSX.Element[] =>
    [...new Set(group.flatMap((act) => reasonOf(act) ?? []))].map((reason) => (
      <p key={reason} data-act-reason="" className="text-xs text-slate-500 dark:text-slate-400">
        {reason}
      </p>
    ));
  const actButton = (act: StockAdjustmentAct): JSX.Element => {
    const why = reasonOf(act);
    const common = {
      size: 'sm' as const,
      disabled: !act.enabled,
      'data-adjustment-act': act.key,
      ...(why === undefined ? {} : { title: why }),
    };
    if (act.key === 'edit') {
      return (
        <Button
          key={act.key}
          {...common}
          variant="secondary"
          leftIcon={<EditIcon className="h-4 w-4" />}
          onClick={() => navigate(`/administration/stock-adjustments/${adjustment.id}/edit`)}
        >
          {t(`${P}.acts.edit`)}
        </Button>
      );
    }
    if (act.key === 'print') {
      return (
        <Button
          key={act.key}
          {...common}
          variant="secondary"
          leftIcon={<PrinterIcon className="h-4 w-4" />}
          disabled={!act.enabled || printing}
          onClick={() =>
            void print(() =>
              printFormAndSay(
                (labels) =>
                  printStockAdjustmentPaper(() => printStockAdjustment(adjustment.id), labels),
                (refused) => adjustmentRefusalAlert(refused, locale, t),
                t,
              ),
            )
          }
        >
          {t(`${P}.acts.print`)}
        </Button>
      );
    }
    const dialogKey = act.key;
    return (
      <Button
        key={act.key}
        {...common}
        variant={PRIMARY.includes(dialogKey) ? 'primary' : 'secondary'}
        onClick={() => setOpen(dialogKey)}
      >
        {t(`${P}.acts.${act.key}`)}
      </Button>
    );
  };
  const headerReasons = reasonsOf(acts.header);
  /** Something stands in the third column. */
  const side =
    adjustment.approvalTrail !== null ||
    adjustment.approvalRounds.length > 0 ||
    showsAdjustmentSignedCopy(adjustment);
  const beside = side ? 'lg:col-span-2' : 'lg:col-span-3';

  return (
    <PageContainer>
      <PageHeader
        title={title}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          {
            label: t('administration.nav.stockAdjustments'),
            // Whoever decides adjustments and does not read them has no register to go back to.
            ...(can('administrationStockAdjustment.view')
              ? { to: '/administration/stock-adjustments' }
              : {}),
          },
          { label: title },
        ]}
        aside={<StockAdjustmentStatusBadge status={adjustment.status} />}
        {...(acts.header.length === 0
          ? {}
          : {
              actions: (
                <>
                  {acts.header.map(actButton)}
                  {headerReasons.length > 0 && (
                    <div className="basis-full sm:text-end">{headerReasons}</div>
                  )}
                </>
              ),
            })}
      />

      {unread && (
        <div
          role="alert"
          data-adjustment-unread=""
          className="mb-4 flex flex-col items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:flex-row sm:items-center sm:gap-x-3 dark:bg-red-950/40 dark:text-red-300"
        >
          <p className="min-w-0 sm:flex-1">{t(`${P}.unread`)}</p>
          <Button size="sm" variant="secondary" loading={isFetching} onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      )}

      {adjustment.status === 'draft' && adjustment.returnedAt !== null && (
        <div
          role="status"
          data-adjustment-returned=""
          className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <p className="font-medium">{t(`${P}.returnedNotice`)}</p>
          {adjustment.returnReason !== null && (
            <p className="mt-0.5">
              <span dir="auto">{adjustment.returnReason}</span>
            </p>
          )}
          {returnedBy !== null && (
            <p className="mt-0.5">
              {t(`${P}.fields.returnedBy`)}: <span dir="auto">{returnedBy}</span>
            </p>
          )}
        </div>
      )}

      {/* One column of zero minimum below `lg`, so no card widens past a phone's screen. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <AdjustmentCard adjustment={adjustment} className={beside} />

        {/* Out of sight while it holds nothing, and never taken away: the signed copy's dialogs belong to
            its card, and one open on an adjustment returned meanwhile has yet to say why it closes. */}
        <div className={side ? 'space-y-4 lg:row-span-2' : 'hidden'}>
          <ApprovalChainPanel
            trail={adjustment.approvalTrail}
            {...(acts.panel.length === 0
              ? {}
              : {
                  actions: (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-2">{acts.panel.map(actButton)}</div>
                      {reasonsOf(acts.panel)}
                    </div>
                  ),
                })}
          />
          <EarlierRounds rounds={adjustment.approvalRounds} />
          <StockAdjustmentSignedCopy
            adjustment={adjustment}
            unread={unread}
            rereading={rereading}
            onRefused={() => void refetch()}
          />
        </div>

        <StockAdjustmentAttachments
          className={beside}
          adjustment={adjustment}
          unread={unread}
          rereading={rereading}
          onScanPending={() => void refetch()}
        />

        <LinesCard adjustment={adjustment} />
      </div>

      <SubmitStockAdjustmentDialog
        open={open === 'submit'}
        onClose={close('submit')}
        adjustment={adjustment}
        unread={unread}
        rereading={rereading}
      />
      <DecideStockAdjustmentDialog
        open={open === 'decide'}
        onClose={close('decide')}
        adjustment={adjustment}
        unread={unread}
        rereading={rereading}
      />
      <ReturnStockAdjustmentDialog
        open={open === 'return'}
        onClose={close('return')}
        adjustment={adjustment}
        unread={unread}
        rereading={rereading}
      />
      <CancelStockAdjustmentDialog
        open={open === 'cancel'}
        onClose={close('cancel')}
        adjustment={adjustment}
        unread={unread}
        rereading={rereading}
      />
    </PageContainer>
  );
};

export const StockAdjustmentDetailPage = (): JSX.Element => {
  const { id = '' } = useParams<{ id: string }>();
  return <StockAdjustmentRecord key={id} id={id} />;
};
