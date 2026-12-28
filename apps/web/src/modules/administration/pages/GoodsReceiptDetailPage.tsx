// One goods receipt's record (P5 plan §6.12, §9.4; P5.W3a): the order and the store it was written on, the
// supplier's papers, and what came of each line. Written after the opening balance's record.
//
// THE ACTS COME FROM THE RECORD (design §13.4 rule 1): a draft's edit, on a page of its own, and its posting
// and its cancel, each a dialog here (P5.W4b); its paper; of a posted receipt, the return of what may still go
// back, on the page a return is written on. That page asks its own key too, so whoever lacks it has no button.
// An act that is held says why in words under the buttons: a title is read with a mouse alone.
//
// A POSTED RECEIPT'S PAPER IS ONE OF RECORD, as an order's (P5 plan §8.1): the server counts its prints, the
// record says how many there are, and a dialog asks before another is counted. A draft's preview is not. THE
// COPY OF IT THAT WAS SIGNED has a card of its own after the supplier's papers, once the receipt is posted,
// for every reader, which draws the act on it (`StockDocumentSignedCopies.tsx`).
//
// WHAT A DRAFT IS WARNED OF stands above its cards, each only while it is true, and one with nothing to say
// draws nothing. WHOEVER APPROVED THE ORDER IS TOLD ONCE that they do not post its receipt: under the button
// it holds, or, where another reason stands there or no button does, in amber.
//
// WHAT IS STILL TO COME OF A LINE is shown on a draft alone, as it is now: other receipts of the order may
// have been posted since. What the posting will ask for is marked under it, and refuses nothing.
//
// WHAT WENT BACK of a posted receipt stands in two places (P5.W4a): beside each line, once something of one
// did, and as the returns themselves, each opened by whoever may open it.
//
// THE PRICES ARE THE ORDER'S (§9.3), and the server sends them of a posted receipt to whoever may see them:
// whoever may not has no column of them. No row adds the lines up: they are in different units.
//
// THE REGISTER'S KEY IS THE RECORD'S, so its crumb is always a link. The record is mounted afresh for each
// `:id`, so a dialog left open across Back or Forward never acts on another receipt.
//
// A RE-READ THAT FAILS LEAVES THE RECORD, and a line above it says so with a retry. The record holds account
// ids, whose names are the platform directory's. An account gone, or not yet read, is a dash.
import { Fragment, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ADMINISTRATION_DELIVERY_DOCUMENT_MAX_MB,
  ADMINISTRATION_DELIVERY_DOCUMENT_MIMES,
  POSTING_IS_POSTED,
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationGoodsReceiptLineDto,
  type AdministrationGoodsReceiptPaperDto,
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
import { EditIcon, PrinterIcon } from '../../../shared/ui/icons';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { formatDate, formatMoney, formatNumber, localized } from '../../../shared/lib/format';
import { fetchGoodsReceiptAttachment } from '../api/goods-receipts-api';
import {
  useAddGoodsReceiptAttachment,
  useGoodsReceipt,
  usePrintGoodsReceipt,
  useRemoveGoodsReceiptAttachment,
} from '../api/goods-receipts-queries';
import {
  DocumentAttachments,
  type DocumentAttachmentsProps,
} from '../components/DocumentAttachments';
import { Fact } from '../components/DocumentFacts';
import {
  CancelGoodsReceiptDialog,
  GoodsReceiptLineMarks,
  nameOfGoodsReceipt,
  PostGoodsReceiptDialog,
  sayGoodsReceiptOutcome,
} from '../components/GoodsReceiptActionDialogs';
import { GoodsReceiptNotes } from '../components/GoodsReceiptNotes';
import { GoodsReceiptReturns } from '../components/GoodsReceiptReturns';
import { printRecordAndSay } from '../components/paper-print';
import { PostingStatusBadge } from '../components/PostingStatusBadge';
import { PrintOrderDialog, usePrintsSoFar } from '../components/PrintOrderDialog';
import { RecordErrorState } from '../components/RecordErrorState';
import { GoodsReceiptSignedCopy } from '../components/StockDocumentSignedCopies';
import { StockUnitMark } from '../components/StockMoves';
import { printGoodsReceiptPaper } from '../lib/goods-receipt-print';
import {
  goodsReceiptActs,
  orderTakesNoMore,
  type GoodsReceiptAct,
} from '../lib/goods-receipt-view';
import { formatYmd, nameOf } from '../lib/purchase-request-view';
import { readRefused, receiptRefusalAlert } from '../lib/refusals';
import { stockAdjustmentUnnumberedKey } from '../lib/stock-adjustment-view';

const P = 'administration.goodsReceipts';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';
const ORDER = 'administration.purchaseOrders';

/** A second part of one card's facts, after a rule. */
const NEXT_FACTS =
  'mt-3 grid gap-x-6 border-t border-slate-100 pt-2 sm:grid-cols-2 dark:border-slate-800';

/** Which act's dialog is open; the edit and the return have pages of their own. */
type OpenAct = Exclude<GoodsReceiptAct['key'], 'edit' | 'return'> | null;

/** An account's name from the directory, or null: none given, not yet read, or gone. */
const usePersonName = (id: string | null): string | null => nameOf(useDirectoryProfile(id).data);

// ── The files ───────────────────────────────────────────────────────────────

/** What a file may be: a phone photo, or a scanned or saved PDF. */
const TAKES = {
  mimes: ADMINISTRATION_DELIVERY_DOCUMENT_MIMES,
  maxMb: ADMINISTRATION_DELIVERY_DOCUMENT_MAX_MB,
};

const GoodsReceiptAttachments = ({
  receipt,
  unread,
  rereading,
  onScanPending,
}: Pick<DocumentAttachmentsProps, 'onScanPending' | 'rereading' | 'unread'> & {
  receipt: AdministrationGoodsReceiptDetailDto;
}): JSX.Element => {
  const t = useT();
  const add = useAddGoodsReceiptAttachment();
  const remove = useRemoveGoodsReceiptAttachment();
  return (
    <DocumentAttachments
      of="receipt"
      record={receipt}
      name={nameOfGoodsReceipt(receipt)}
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
      add={add}
      remove={remove}
      load={(attachmentId) => fetchGoodsReceiptAttachment(receipt.id, attachmentId)}
      say={(outcome, answered) => sayGoodsReceiptOutcome(t, outcome, answered)}
      unread={unread}
      rereading={rereading}
      onScanPending={onScanPending}
      className="lg:col-span-3"
    />
  );
};

// ── The receipt itself ──────────────────────────────────────────────────────

/** What came, on which order, to which store and by which paper, who wrote it, and how it ended. */
const ReceiptCard = ({
  receipt,
}: {
  receipt: AdministrationGoodsReceiptDetailDto;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const writtenBy = usePersonName(receipt.createdByUserId);
  const postedBy = usePersonName(receipt.postedByUserId);
  const cancelledBy = usePersonName(receipt.cancelledByUserId);
  /** How it ended: its day, and who ended it. */
  const ends: { at: string | null; atLabel: string; by: string | null; byLabel: string }[] = [
    {
      at: receipt.postedAt,
      atLabel: t(`${STOCK}.fields.postedAt`),
      by: postedBy,
      byLabel: t('administration.openingBalances.fields.postedBy'),
    },
    {
      at: receipt.cancelledAt,
      atLabel: t(`${STOCK}.fields.cancelledAt`),
      by: cancelledBy,
      byLabel: t('administration.purchaseRequests.fields.cancelledBy'),
    },
  ];
  const ended = ends.flatMap(({ at, ...end }) => (at === null ? [] : [{ ...end, at }]));

  return (
    <Card className="lg:col-span-3">
      <CardHeader title={t(`${P}.sections.receipt`)} />
      <CardBody>
        <dl className="grid gap-x-6 sm:grid-cols-2">
          <Fact
            label={t(`${ORDER}.sections.order`)}
            value={receipt.purchaseOrderNumber}
            mono
            {...(can('administrationPurchaseOrder.view')
              ? { to: `/administration/purchase-orders/${receipt.purchaseOrderId}` }
              : {})}
          />
          <Fact
            label={t(`${ORDER}.columns.supplier`)}
            value={localized(receipt.supplier.name, locale)}
            auto
          />
          <Fact
            label={t(`${STOCK}.fields.warehouse`)}
            value={localized(receipt.warehouse.name, locale)}
            auto
          />
          <Fact label={t(`${STOCK}.fields.warehouseCode`)} value={receipt.warehouse.code} mono />
          <Fact label={t(`${STOCK}.fields.branch`)} value={localized(receipt.branchName, locale)} />
          <Fact label={t(`${P}.fields.deliveryNoteNo`)} value={receipt.deliveryNoteNo} auto />
          {/* The server says it of a draft alone. */}
          {receipt.status === 'draft' && (
            <Fact
              label={t(`${ORDER}.columns.delivery`)}
              value={
                receipt.expectedDeliveryAt === null
                  ? null
                  : formatYmd(receipt.expectedDeliveryAt, locale)
              }
            />
          )}
          <Fact label={t(`${P}.fields.writtenBy`)} value={writtenBy} auto />
          <Fact
            label={t(`${STOCK}.fields.createdAt`)}
            value={formatDate(receipt.createdAt, locale)}
          />
          <Fact label={t(`${STOCK}.fields.notes`)} value={receipt.notes} auto wide />
        </dl>
        {ended.length > 0 && (
          <dl className={NEXT_FACTS} data-receipt-stamps="">
            {ended.map(({ at, atLabel, by, byLabel }) => (
              <Fragment key={atLabel}>
                <Fact label={atLabel} value={formatDate(at, locale)} />
                <Fact label={byLabel} value={by} auto />
              </Fragment>
            ))}
            {/* The papers of record alone, so only a receipt that was posted has any. */}
            {receipt.printCount > 0 && (
              <>
                <Fact
                  label={t(`${ORDER}.fields.printCount`)}
                  value={formatNumber(receipt.printCount, locale)}
                />
                <Fact
                  label={t(`${ORDER}.fields.lastPrintedAt`)}
                  value={formatDate(receipt.lastPrintedAt, locale)}
                />
              </>
            )}
          </dl>
        )}
      </CardBody>
    </Card>
  );
};

/** What came of each line, what was taken in of it, why the rest was refused, and what went back since. */
const LinesCard = ({ receipt }: { receipt: AdministrationGoodsReceiptDetailDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { currency } = receipt;
  const figure = (qty: number): JSX.Element => (
    <span className="whitespace-nowrap tabular-nums">{formatNumber(qty, locale)}</span>
  );
  const columns: Column<AdministrationGoodsReceiptLineDto>[] = [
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
          <StockUnitMark of="receipt" line={line} />
        </>
      ),
    },
    {
      key: 'delivered',
      header: t(`${P}.lines.delivered`),
      align: 'end',
      render: (line) => figure(line.deliveredQty),
    },
    {
      key: 'accepted',
      header: t(`${P}.lines.accepted`),
      align: 'end',
      render: (line) => figure(line.acceptedQty),
    },
    {
      key: 'refused',
      header: t(`${P}.lines.refused`),
      align: 'end',
      render: (line) => figure(line.rejectedQty),
    },
    ...(receipt.lines.some(({ returnedQty }) => (returnedQty ?? 0) > 0)
      ? [
          {
            key: 'returned',
            header: t(`${P}.lines.returned`),
            align: 'end' as const,
            render: ({ returnedQty }: AdministrationGoodsReceiptLineDto) =>
              figure(returnedQty ?? 0),
          },
        ]
      : []),
    {
      key: 'reasonCode',
      header: t(`${P}.lines.reasonCode`),
      render: (line) => (
        <>
          {line.reasonCode === null ? '—' : t(`${P}.rejectionReasons.${line.reasonCode}`)}
          {line.reason !== null && (
            <span className="block text-xs text-slate-500 dark:text-slate-400">
              <span dir="auto">{line.reason}</span>
            </span>
          )}
        </>
      ),
    },
    ...(receipt.status === 'draft'
      ? [
          {
            key: 'toCome',
            header: t(`${P}.lines.toCome`),
            align: 'end' as const,
            render: (line: AdministrationGoodsReceiptLineDto) => (
              <>
                {line.toComeQty === null ? '—' : figure(line.toComeQty)}
                <GoodsReceiptLineMarks line={line} status={receipt.purchaseOrderStatus} />
              </>
            ),
          },
        ]
      : []),
    ...(currency === null
      ? []
      : (
          [
            ['unitPrice', `${ORDER}.lines.unitPrice`],
            ['lineValue', `${P}.lines.value`],
          ] as const
        ).map(([key, header]) => ({
          key,
          header: t(header),
          align: 'end' as const,
          render: ({ [key]: amount }: AdministrationGoodsReceiptLineDto) =>
            amount !== null && (
              <span className="whitespace-nowrap tabular-nums">
                {formatMoney(amount, currency, locale)}
              </span>
            ),
        }))),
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
          rows={receipt.lines}
          rowKey={(line) => line.lineId}
          empty={t(`${P}.noLines`)}
        />
      </CardBody>
    </Card>
  );
};

/** What went back of a posted receipt, once something did. */
const ReturnsCard = ({
  returns,
}: Pick<AdministrationGoodsReceiptDetailDto, 'returns'>): JSX.Element => {
  const t = useT();
  return (
    <Card className="lg:col-span-3">
      <CardHeader title={t(`${P}.returns.title`)} />
      <CardBody>
        <GoodsReceiptReturns returns={returns} />
      </CardBody>
    </Card>
  );
};

/** That its order has ended, and what the server warns of beside it. */
const DraftNotes = ({
  receipt: { purchaseOrderStatus, mayPost, otherDrafts, sameNoteReceipts },
  toldUnderPost,
}: {
  receipt: AdministrationGoodsReceiptDetailDto;
  /** Whether the held posting already says that this reader approved the order. */
  toldUnderPost: boolean;
}): JSX.Element => {
  const t = useT();
  return (
    <GoodsReceiptNotes
      className="mb-4"
      what={
        purchaseOrderStatus !== null && orderTakesNoMore(purchaseOrderStatus)
          ? {
              of: 'orderEnded',
              words: t(`${P}.notes.orderEnded`, {
                status: t(`${ORDER}.status.${purchaseOrderStatus}`),
              }),
            }
          : null
      }
      mayPost={toldUnderPost ? null : mayPost}
      otherDrafts={otherDrafts}
      sameNoteReceipts={sameNoteReceipts}
    />
  );
};

// ── The page ────────────────────────────────────────────────────────────────

/** One receipt's record, mounted for one id: no dialog of it outlives it. */
const GoodsReceiptRecord = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const can = useCan();
  const navigate = useNavigate();
  const {
    data: receipt,
    dataUpdatedAt,
    isPending,
    isFetching,
    isPaused,
    error,
    refetch,
  } = useGoodsReceipt(id);
  const [open, setOpen] = useState<OpenAct>(null);
  const prints = usePrintsSoFar<AdministrationGoodsReceiptPaperDto>(
    receipt,
    receipt !== undefined && POSTING_IS_POSTED[receipt.status],
    dataUpdatedAt,
  );
  const print = usePrintGoodsReceipt();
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
  // receipt is out of the reader's reach now, and takes the record away.
  if (receipt === undefined || readRefused(error)) {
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
  const title = receipt.number ?? t(stockAdjustmentUnnumberedKey(receipt.status));
  const acts = goodsReceiptActs(receipt).filter(
    ({ key }) => key !== 'return' || can('administrationSupplierReturn.view'),
  );
  /** Awaits nothing before the tab opens, so it runs within the click that asked for it. */
  const printNow = (): Promise<void> =>
    printRecordAndSay(
      printGoodsReceiptPaper,
      () => prints.counting(() => print.mutateAsync(receipt.id)),
      {
        counts: POSTING_IS_POSTED[receipt.status],
        number: receipt.number,
        maybeCounted: (number) => t(`${P}.paper.maybeCounted`, { number }),
        refusal: (refused) => receiptRefusalAlert(refused, locale, t),
      },
      t,
    );
  const reasonOf = (act: GoodsReceiptAct): string | undefined =>
    act.enabled || act.reason === null ? undefined : t(`${P}.reasons.${act.reason}`);
  /** Why acts are held, each reason once, to stand under the buttons. */
  const reasons = [...new Set(acts.flatMap((act) => reasonOf(act) ?? []))];
  const actButton = (act: GoodsReceiptAct): JSX.Element => {
    const why = reasonOf(act);
    const common = {
      size: 'sm' as const,
      variant: act.key === 'post' ? ('primary' as const) : ('secondary' as const),
      disabled: !act.enabled,
      'data-receipt-act': act.key,
      ...(why === undefined ? {} : { title: why }),
    };
    if (act.key === 'edit') {
      return (
        <Button
          key={act.key}
          {...common}
          leftIcon={<EditIcon className="h-4 w-4" />}
          onClick={() => navigate(`/administration/goods-receipts/${receipt.id}/edit`)}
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
          leftIcon={<PrinterIcon className="h-4 w-4" />}
          // One at a time, and never disabled meanwhile, as an order's: the focus comes back to it from the
          // dialog, which prints as it closes.
          aria-disabled={print.isPending}
          className="aria-disabled:cursor-not-allowed aria-disabled:opacity-70"
          onClick={() => {
            if (print.isPending) return;
            // A preview is never counted, so it asks nothing, as the first paper does.
            if (prints.count > 0 || prints.unsure) setOpen('print');
            else void printNow();
          }}
        >
          {t(`${P}.acts.print`)}
        </Button>
      );
    }
    if (act.key === 'return') {
      return (
        <Button
          key={act.key}
          {...common}
          onClick={() =>
            navigate(`/administration/supplier-returns/new?goodsReceiptId=${receipt.id}`)
          }
        >
          {t(`${P}.acts.return`)}
        </Button>
      );
    }
    const dialogKey = act.key;
    return (
      <Button key={act.key} {...common} onClick={() => setOpen(dialogKey)}>
        {t(`${P}.acts.${act.key}`)}
      </Button>
    );
  };

  return (
    <PageContainer>
      <PageHeader
        title={title}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.goodsReceipts'), to: '/administration/goods-receipts' },
          { label: title },
        ]}
        aside={<PostingStatusBadge status={receipt.status} />}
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
          data-receipt-unread=""
          className="mb-4 flex flex-col items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:flex-row sm:items-center sm:gap-x-3 dark:bg-red-950/40 dark:text-red-300"
        >
          <p className="min-w-0 sm:flex-1">{t(`${P}.unread`)}</p>
          <Button size="sm" variant="secondary" loading={isFetching} onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      )}

      {receipt.status === 'draft' && (
        <DraftNotes
          receipt={receipt}
          toldUnderPost={acts.some(
            ({ key, reason }) => key === 'post' && reason === 'separationOfDuties',
          )}
        />
      )}

      {/* One column of zero minimum below `lg`, so no card widens past a phone's screen. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <ReceiptCard receipt={receipt} />

        <GoodsReceiptAttachments
          receipt={receipt}
          unread={unread}
          rereading={rereading}
          onScanPending={() => void refetch()}
        />

        <GoodsReceiptSignedCopy
          receipt={receipt}
          unread={unread}
          rereading={rereading}
          onRefused={() => void refetch()}
        />

        <LinesCard receipt={receipt} />

        {receipt.returns.length > 0 && <ReturnsCard returns={receipt.returns} />}
      </div>

      <PostGoodsReceiptDialog
        open={open === 'post'}
        onClose={close('post')}
        receipt={receipt}
        unread={unread}
        rereading={rereading}
      />
      <PrintOrderDialog
        open={open === 'print'}
        onClose={close('print')}
        title={t(`${P}.acts.print`)}
        body={t(`${P}.dialogs.print.body`)}
        prints={prints}
        onPrint={() => void printNow()}
      />
      <CancelGoodsReceiptDialog
        open={open === 'cancel'}
        onClose={close('cancel')}
        receipt={receipt}
        unread={unread}
        rereading={rereading}
      />
    </PageContainer>
  );
};

export const GoodsReceiptDetailPage = (): JSX.Element => {
  const { id = '' } = useParams<{ id: string }>();
  return <GoodsReceiptRecord key={id} id={id} />;
};
