// One purchase order's record (P4 plan §9.4): what is ordered, of whom and for how much, for whose
// needs and to which warehouses; the award it was written from; its approval chain and the rounds
// before it; and how it stands. Written after the module's RFQ record, with the approval panel and the
// earlier rounds where the purchase request's record puts them: in the grid's third column.
//
// THE ACTS COME FROM THE RECORD (design §13.4 rule 1): a draft's edit, on a page of its own; the print;
// and the submission, the decision, the return, the issue, the two cancels and the short-close, each a
// dialog here (`purchaseOrderActs`). The decision and the return stand in the approval panel while it
// offers them, else in the header. One held back says why in words under the buttons it stands among,
// since a title is read with a mouse alone. The copy the supplier signed has a card of its own under the
// approvals, for every reader, which draws the act on it (`SignedCopyCard.tsx`).
//
// THE PRINT OF AN APPROVED ORDER IS COUNTED, and a preview is not (P4 plan §8.3). The tab opens in the
// click, before anything is asked, so a browser that blocks it leaves nothing counted. From the second
// paper on, a dialog says first how many there were. One that failed, and may have been counted all the
// same, says so and sends the reader to the count, which stands last among the order's steps.
//
// THE RECORD IS OPENED UNDER `.view` OR `.approve`: whoever decides orders opens what they decide, so
// the register's crumb is a link for a `.view` holder alone. It is mounted afresh for each `:id`, so a
// dialog left open across Back or Forward never acts on another order.
//
// THE TOTALS STAY AS APPROVED when a part of the order is cancelled (P4 plan §6.2): what was cancelled
// and what the order then comes to stand under them. Each line says beside its quantity what came of it,
// what was cancelled and what is still to come, and opened, what each request behind it still holds.
//
// WHAT HAS ARRIVED IS SAID OF AN ORDER THAT WAS SENT (P5 plan §9.4; P5.W5a): its supply, whether it is late,
// how it closed, and in a card of their own the goods receipts written on it, whichever store they are of.
//
// WHOEVER EDITS A DRAFT SEES WHICH LINES WERE TAKEN SINCE by another order, or by their request: what
// may still be ordered is read beside the record (`takenSince`). It is a mark; the submission judges
// again. Whoever cannot edit it is answered nothing, so sees no mark.
//
// THE MARK BESIDE THE AWARD says that the orders on this quotation carry more tax, a larger addition
// or less of the discount than the supplier quoted. The server says so, naming none of them.
//
// A RE-READ THAT FAILS LEAVES THE RECORD, and a line above it says so with a retry; where only what is
// left to order could not be read, or only the receipts, the card of each says that, with its own retry.
// The stamps hold account ids: the names are the platform directory's, and an account gone or not yet read
// is a dash. Whoever ended the order short is the one the server names.
import { Fragment, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  PO_PRINTS_RECORD,
  type AdministrationPurchaseOrderAwardFactsDto,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationPurchaseOrderLineDto,
  type AdministrationPurchaseOrderPaperDto,
  type AdministrationPurchaseOrderSiblingDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { useDirectoryProfile } from '../../../platform/directory';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { ApprovalChainPanel } from '../../../platform/approvals/ApprovalChainPanel';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { EditIcon, PrinterIcon } from '../../../shared/ui/icons';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { formatDate, formatMoney, formatNumber, localized } from '../../../shared/lib/format';
import { useOrderGoodsReceipts } from '../api/goods-receipts-queries';
import {
  usePrintPurchaseOrder,
  usePurchaseOrder,
  usePurchaseOrderAward,
} from '../api/purchase-orders-queries';
import { CancelPurchaseOrderRemainderDialog } from '../components/CancelRemainderDialog';
import { ClosePurchaseOrderDialog } from '../components/ClosePurchaseOrderDialog';
import { Fact } from '../components/DocumentFacts';
import { EarlierRounds } from '../components/EarlierRounds';
import { OrderReceipts } from '../components/OrderReceipts';
import { PrintOrderDialog, usePrintsSoFar } from '../components/PrintOrderDialog';
import {
  CancelPurchaseOrderDialog,
  DecidePurchaseOrderDialog,
  IssuePurchaseOrderDialog,
  ReturnPurchaseOrderDialog,
} from '../components/PurchaseOrderActionDialogs';
import { PurchaseOrderStatusBadge } from '../components/PurchaseOrderStatusBadge';
import { RecordErrorState } from '../components/RecordErrorState';
import { adjustmentWords } from '../components/RfqComparison';
import { PurchaseOrderSignedCopy } from '../components/SignedCopyCard';
import { SubmitPurchaseOrderDialog } from '../components/SubmitPurchaseOrderDialog';
import { printPurchaseOrderPaper } from '../lib/purchase-order-print';
import {
  heldBySource,
  purchaseOrderActs,
  purchaseOrderIsLate,
  purchaseOrderReasonKey,
  purchaseOrderSupplyKey,
  purchaseOrderUnnumberedKey,
  remainingTotal,
  showsSignedCopy,
  showsSupply,
  stillOrdered,
  takenSince,
  type PurchaseOrderAct,
  type TakenSince,
} from '../lib/purchase-order-view';
import { actOf, formatYmd, nameOf } from '../lib/purchase-request-view';
import { draftMoved, maybeStored, orderRefusalAlert, readRefused } from '../lib/refusals';
import { orderLineLeft } from '../lib/remainder-form';

const P = 'administration.purchaseOrders';
const G = 'administration.goodsReceipts';
const R = 'administration.rfqs';

const LINK = 'text-brand-700 hover:underline dark:text-brand-300';
/** What stands under a cell's first line, one fact a line: a quantity stays whole, a name may wrap. */
const UNDER = 'block text-xs text-slate-500 dark:text-slate-400';
const UNDER_QTY = `${UNDER} whitespace-nowrap`;
const TAKEN = 'block text-xs text-amber-700 dark:text-amber-400';
/** A second and a third part of one card's facts, after a rule. */
const NEXT_FACTS =
  'mt-3 grid gap-x-6 border-t border-slate-100 pt-2 sm:grid-cols-2 dark:border-slate-800';

type Translate = ReturnType<typeof useT>;

/**
 * Prints the order's paper, and says why when none was printed: the browser blocked the tab, the server
 * refused it, or it failed on the way. One that may have been counted says so in place of its failure:
 * the server had answered its number, or never answered for an order whose prints are counted (`status`).
 * It names the order, whose page the reader may have left meanwhile.
 * The toast's title is cut to one line, so the reason is its description.
 */
export const printOrderAndSay = async (
  load: () => Promise<AdministrationPurchaseOrderPaperDto>,
  { number, status }: Pick<AdministrationPurchaseOrderDetailDto, 'number' | 'status'>,
  locale: Locale,
  t: Translate,
): Promise<void> => {
  /** What the server answered, kept for a tab that could not be written after it. */
  const server: { paper?: AdministrationPurchaseOrderPaperDto } = {};
  try {
    const printed = await printPurchaseOrderPaper(async () => (server.paper = await load()), {
      waiting: t('common.loading'),
      print: t('common.print'),
      close: t('common.close'),
    });
    if (printed === null) toast.error(t(`${R}.paper.failed`), t(`${R}.paper.popupBlocked`));
  } catch (error) {
    const counted =
      server.paper === undefined
        ? maybeStored(error) && PO_PRINTS_RECORD[status]
        : server.paper.printNumber !== null;
    toast.error(
      t(`${R}.paper.failed`),
      counted
        ? t(`${P}.paper.maybeCounted`, { number: number ?? '' })
        : orderRefusalAlert(error, locale, t),
    );
  }
};

/** Which act's dialog is open; the edit is a page of its own. */
type OpenAct = Exclude<PurchaseOrderAct['key'], 'edit'> | null;

/** What the page is there for, at each status that has one; every other act stands beside it. */
const PRIMARY: readonly OpenAct[] = ['submit', 'decide', 'issue'];

/** An account's name from the directory, or null: none given, not yet read, or gone. */
const usePersonName = (id: string | null | undefined): string | null =>
  nameOf(useDirectoryProfile(id ?? null).data);

// ── A line's requests ───────────────────────────────────────────────────────

/** What is left of something a draft asks more of, in words: a mark, never a refusal. */
const Taken = ({
  left,
  of,
}: {
  left: number | undefined;
  of: 'Offer' | 'Source';
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (left === undefined) return null;
  return (
    <span className={TAKEN} role="note" data-order-taken={of}>
      {left === 0
        ? t(`${P}.lines.taken${of}None`)
        : t(`${P}.lines.taken${of}`, { qty: formatNumber(left, locale) })}
    </span>
  );
};

/** The requests a line buys for, each opened by whoever may read one; and, opened, how much for each. */
const LineSources = ({
  line,
  live,
  taken,
}: {
  line: AdministrationPurchaseOrderLineDto;
  /** The order still holds its quantities, so each request has something of it. */
  live: boolean;
  taken: TakenSince['sources'];
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [open, setOpen] = useState(false);
  // The request's record opens under either key, as its route does.
  const mayOpen =
    can('administrationPurchaseRequest.view') || can('administrationPurchaseRequest.approve');
  const held = heldBySource(line);
  const words = t(`${P}.lines.shares`);
  return (
    <>
      <ul className="space-y-1">
        {line.sources.map((source, i) => {
          const number =
            source.purchaseRequestNumber === null ? null : (
              <span dir="ltr" className="whitespace-nowrap font-mono text-xs">
                {source.purchaseRequestNumber}
              </span>
            );
          return (
            <li key={source.prLineId} data-order-source={source.prLineId}>
              {number === null ? (
                '—'
              ) : mayOpen ? (
                <Link
                  to={`/administration/purchase-requests/${source.purchaseRequestId}`}
                  className={LINK}
                >
                  {number}
                </Link>
              ) : (
                number
              )}
              {open && (
                <>
                  {/* The dash goes with its figure: in a narrow column the two drop a line together. */}{' '}
                  <span className="whitespace-nowrap tabular-nums">
                    — {formatNumber(source.qty, locale)}
                  </span>
                  {live && (
                    <span className={UNDER_QTY}>
                      {t(`${P}.lines.held`, { qty: formatNumber(held[i] ?? 0, locale) })}
                    </span>
                  )}
                </>
              )}
              <Taken left={taken.get(source.prLineId)} of="Source" />
            </li>
          );
        })}
      </ul>
      {line.sources.length > 0 && (
        <Button
          size="sm"
          variant="ghost"
          // The button's height is one line's, and the column is narrow.
          className="whitespace-nowrap"
          aria-expanded={open}
          aria-label={`${words} — ${localized(line.itemName, locale)}`}
          onClick={() => setOpen(!open)}
        >
          {words}
        </Button>
      )}
    </>
  );
};

// ── The award beside the order ──────────────────────────────────────────────

/** `label: value` on one line, a value of somebody's own words in its own direction. */
const Said = ({
  label,
  value,
  auto = false,
}: {
  label: string;
  value: string;
  auto?: boolean;
}): JSX.Element => (
  <p className="text-slate-600 dark:text-slate-300">
    <span className="text-slate-500 dark:text-slate-400">{label}:</span>{' '}
    <span {...(auto ? { dir: 'auto' } : { className: 'whitespace-nowrap tabular-nums' })}>
      {value}
    </span>
  </p>
);

/** Another order of the award, whoever its supplier: one this reader may open, so its number is a link. */
const Sibling = ({
  order,
  currency,
}: {
  order: AdministrationPurchaseOrderSiblingDto;
  currency: string;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const money = (amount: number): string => formatMoney(amount, currency, locale);
  const adjustment = adjustmentWords({ adjustment: order.adjustment, currency }, locale, t);
  return (
    <li className="grid gap-x-6 gap-y-1 py-2 text-sm sm:grid-cols-2" data-order-sibling={order.id}>
      <div className="min-w-0 space-y-0.5">
        <p className="flex flex-wrap items-center gap-1.5">
          <Link to={`/administration/purchase-orders/${order.id}`} className={LINK}>
            <span dir="ltr" className="whitespace-nowrap font-mono text-xs">
              {order.number}
            </span>
          </Link>
          <PurchaseOrderStatusBadge status={order.status} />
        </p>
        <p className="text-slate-800 dark:text-slate-100">
          <span dir="auto">{localized(order.supplier.name, locale)}</span>{' '}
          <span
            dir="ltr"
            className="whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
          >
            {order.supplier.code}
          </span>
        </p>
      </div>
      <div className="min-w-0 space-y-0.5">
        <Said label={t(`${P}.totals.net`)} value={money(order.netTotal)} />
        {adjustment !== null && <Said label={t(`${P}.totals.adjustment`)} value={adjustment} />}
        <Said label={t(`${P}.totals.tax`)} value={money(order.tax)} />
        <Said label={t(`${P}.totals.final`)} value={money(order.finalTotal)} />
        {order.rejectionReason !== null && (
          <Said label={t(`${P}.fields.rejectionReason`)} value={order.rejectionReason} auto />
        )}
      </div>
    </li>
  );
};

/** What the supplier quoted and why the award chose as it did, beside what the order carries. */
const AwardCard = ({
  order,
  award,
  className,
}: {
  order: AdministrationPurchaseOrderDetailDto;
  award: AdministrationPurchaseOrderAwardFactsDto;
  className: string;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { currency } = order;
  const money = (amount: number): string => formatMoney(amount, currency, locale);
  const above = (['tax', 'adjustment'] as const).filter((key) => order.aboveQuotation[key]);
  return (
    <Card className={className}>
      <CardHeader title={t(`${R}.sections.award`)} description={t(`${P}.award.asQuoted`)} />
      <CardBody className="space-y-3">
        <dl className="grid gap-x-6 sm:grid-cols-2">
          <Fact label={t(`${R}.quotations.fields.reference`)} value={award.supplierQuoteRef} mono />
          <Fact
            label={t(`${R}.quotations.fields.validUntil`)}
            value={formatYmd(award.validUntil, locale)}
            {...(award.expired ? { note: t(`${R}.comparison.marks.expired`) } : {})}
          />
          <Fact label={t(`${R}.comparison.totals.lines`)} value={money(award.linesTotal)} />
          <Fact
            label={t(`${R}.comparison.totals.adjustment`)}
            value={adjustmentWords({ adjustment: award.adjustment, currency }, locale, t)}
          />
          <Fact label={t(`${R}.comparison.totals.tax`)} value={money(award.tax)} />
          <Fact label={t(`${R}.comparison.totals.total`)} value={money(award.total)} />
          {order.expiredOfferNote !== null && (
            <Fact label={t(`${P}.award.expiredNote`)} value={order.expiredOfferNote} auto wide />
          )}
          {award.shortfallReason !== null && (
            <Fact
              label={t(`${R}.comparison.shortfallReason`)}
              value={award.shortfallReason}
              auto
              wide
            />
          )}
        </dl>
        {above.map((key) => (
          <p
            key={key}
            role="note"
            data-order-above={key}
            className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            {t(key === 'tax' ? `${P}.award.aboveTax` : `${P}.award.aboveAdjustment`)}
          </p>
        ))}
        {award.justifications.length > 0 && (
          <ul className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
            {award.justifications.map((chosen, i) => (
              <li
                // An item may be won on two lines, and the award's list keeps its order.
                key={i}
                className="grid gap-x-6 gap-y-1 py-2 text-sm sm:grid-cols-2"
              >
                <p className="text-slate-800 dark:text-slate-100">
                  {localized(chosen.itemName, locale)}{' '}
                  <span
                    dir="ltr"
                    className="whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
                  >
                    {chosen.itemCode}
                  </span>
                </p>
                <Said
                  label={t(`${R}.comparison.justification`)}
                  value={chosen.justification}
                  auto
                />
              </li>
            ))}
          </ul>
        )}
        {order.otherOrders.length > 0 && (
          <section>
            <h4 className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t(`${P}.award.others`)}
            </h4>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {order.otherOrders.map((other) => (
                <Sibling key={other.id} order={other} currency={currency} />
              ))}
            </ul>
          </section>
        )}
      </CardBody>
    </Card>
  );
};

// ── The order itself ────────────────────────────────────────────────────────

/** What is ordered of whom, what it comes to, each step it has been through, and its prints. */
const OrderCard = ({
  order,
  className,
}: {
  order: AdministrationPurchaseOrderDetailDto;
  className: string;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { currency } = order;
  const money = (amount: number): string => formatMoney(amount, currency, locale);
  const day = (ymd: string | null): string | null => (ymd === null ? null : formatYmd(ymd, locale));
  // The record stamps ids alone: each name is the directory's, never the trail's, which may be gone.
  const buyer = usePersonName(order.createdByUserId);
  const awardedBy = usePersonName(order.award?.awardedByUserId);
  const submittedBy = usePersonName(order.submittedBy);
  const approvedBy = usePersonName(order.approvedByUserId);
  const rejectedBy = usePersonName(order.rejectedByUserId);
  const returnedBy = usePersonName(order.returnedByUserId);
  const issuedBy = usePersonName(order.issuedByUserId);
  const cancelledBy = usePersonName(order.cancelledByUserId);
  const remainderCancelledBy = usePersonName(order.remainderCancelledByUserId);
  const rejection = order.approvalTrail?.steps.find(({ outcome }) => outcome === 'rejected');
  const supplyKey = purchaseOrderSupplyKey(order);

  /**
   * One step it went through: its day, who took it, and what they wrote where the step asks it. A cancel
   * of part of the order comes before one of the whole, which ends it. A goods receipt that closed the
   * order is no act of anybody on it, so that step names nobody, and says so beside its day.
   */
  const steps: {
    at: string | null;
    key: string;
    by?: string | null;
    byKey?: string;
    why?: [string, string | null];
    note?: string;
  }[] = [
    { at: order.submittedAt, key: 'submittedAt', by: submittedBy, byKey: 'submittedBy' },
    { at: order.approvedAt, key: 'approvedAt', by: approvedBy, byKey: 'decidedBy' },
    {
      at: order.rejectedAt,
      key: 'rejectedAt',
      by: rejectedBy,
      byKey: 'decidedBy',
      why: ['rejectionReason', rejection?.comment ?? null],
    },
    {
      at: order.returnedAt,
      key: 'returnedAt',
      by: returnedBy,
      byKey: 'returnedBy',
      why: ['returnReason', order.returnReason],
    },
    { at: order.issuedAt, key: 'issuedAt', by: issuedBy, byKey: 'issuedBy' },
    {
      at: order.remainderCancelledAt,
      key: 'remainderCancelledAt',
      by: remainderCancelledBy,
      byKey: 'remainderCancelledBy',
      why: ['remainderCancelReason', order.remainderCancelReason],
    },
    {
      at: order.cancelledAt,
      key: 'cancelledAt',
      by: cancelledBy,
      byKey: 'cancelledBy',
      // A draft that never took a number ends with no reason.
      ...(order.cancelReason === null ? {} : { why: ['cancelReason', order.cancelReason] }),
    },
    {
      at: order.closedAt,
      key: 'closedAt',
      // Whoever ends an order short says why; a receipt that closes one gives no reason.
      ...(order.closeReason === null
        ? { note: t(`${P}.closedByReceipt`) }
        : {
            by: order.closedByName === null ? null : localized(order.closedByName, locale),
            byKey: 'closedBy',
            why: ['closeReason', order.closeReason],
          }),
    },
  ];
  const taken = steps.flatMap(({ at, ...step }) => (at === null ? [] : [{ ...step, at }]));

  return (
    <Card className={className}>
      <CardHeader title={t(`${P}.sections.order`)} />
      <CardBody>
        <dl className="grid gap-x-6 sm:grid-cols-2">
          <Fact
            label={t(`${P}.fields.supplier`)}
            value={localized(order.supplier.name, locale)}
            auto
          />
          <Fact label={t(`${P}.fields.supplierCode`)} value={order.supplier.code} mono />
          <Fact
            label={t(`${P}.fields.rfq`)}
            value={order.rfqNumber}
            mono
            {...(order.rfqId !== null && can('administrationRfq.view')
              ? { to: `/administration/rfqs/${order.rfqId}` }
              : {})}
          />
          <Fact label={t(`${P}.fields.branch`)} value={localized(order.branchName, locale)} />
          <Fact label={t(`${P}.fields.buyer`)} value={buyer} auto />
          <Fact label={t(`${P}.fields.awardedBy`)} value={awardedBy} auto />
          <Fact label={t(`${P}.fields.businessDate`)} value={day(order.businessDate)} />
          <Fact label={t(`${P}.fields.createdAt`)} value={formatDate(order.createdAt, locale)} />
          <Fact
            label={t(`${P}.fields.delivery`)}
            value={day(order.expectedDeliveryAt)}
            {...(purchaseOrderIsLate(order, new Date()) ? { note: t(`${G}.receivable.late`) } : {})}
          />
          {supplyKey !== null && <Fact label={t(`${P}.fields.supply`)} value={t(supplyKey)} />}
          <Fact label={t(`${P}.fields.deliveryTerms`)} value={order.deliveryTerms} auto wide />
          <Fact label={t(`${P}.fields.paymentTerms`)} value={order.paymentTerms} auto wide />
          <Fact label={t(`${P}.fields.notes`)} value={order.notes} auto wide />
        </dl>

        {/* In the order they add up. */}
        <dl className={NEXT_FACTS} data-order-totals="">
          <Fact label={t(`${P}.totals.net`)} value={money(order.netTotal)} />
          <Fact label={t(`${P}.totals.adjustment`)} value={adjustmentWords(order, locale, t)} />
          <Fact label={t(`${P}.totals.tax`)} value={money(order.tax)} />
          <Fact label={t(`${P}.totals.final`)} value={money(order.finalTotal)} />
          {order.adjustmentNote !== null && (
            <Fact label={t(`${P}.totals.adjustmentNote`)} value={order.adjustmentNote} auto wide />
          )}
          {/* Of an order that ended whole, a part's value would read as all that was cancelled. */}
          {order.cancelledTotal > 0 && stillOrdered(order) && (
            <>
              <Fact label={t(`${P}.totals.cancelled`)} value={money(order.cancelledTotal)} />
              <Fact label={t(`${P}.totals.remaining`)} value={money(remainingTotal(order))} />
            </>
          )}
        </dl>

        {taken.length > 0 && (
          <dl className={NEXT_FACTS} data-order-stamps="">
            {taken.map(({ at, key, by = null, byKey, why, note }) => (
              <Fragment key={key}>
                <Fact
                  label={t(`${P}.fields.${key}`)}
                  value={formatDate(at, locale)}
                  {...(note === undefined ? {} : { note })}
                />
                {byKey !== undefined && <Fact label={t(`${P}.fields.${byKey}`)} value={by} auto />}
                {why !== undefined && (
                  <Fact label={t(`${P}.fields.${why[0]}`)} value={why[1]} auto wide />
                )}
              </Fragment>
            ))}
            {/* The papers of record alone, so only an order that was approved has any. */}
            {order.printCount > 0 && (
              <>
                <Fact
                  label={t(`${P}.fields.printCount`)}
                  value={formatNumber(order.printCount, locale)}
                />
                <Fact
                  label={t(`${P}.fields.lastPrintedAt`)}
                  value={formatDate(order.lastPrintedAt, locale)}
                />
              </>
            )}
          </dl>
        )}
      </CardBody>
    </Card>
  );
};

/**
 * What is ordered, a line a row, with what came of it, what was cancelled and what others took of its
 * offer.
 */
const LinesCard = ({
  order,
  taken,
  behind,
}: {
  order: AdministrationPurchaseOrderDetailDto;
  taken: TakenSince;
  /**
   * The read of what is left to order, when its last answer never came: no line is marked where it never
   * did, and where one did before, the marks are that one's.
   */
  behind: Pick<ReturnType<typeof usePurchaseOrderAward>, 'data' | 'isFetching' | 'refetch'> | null;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const live = stillOrdered(order);
  /** Something of it may still come: a closed order holds its quantities, and nothing more of them comes. */
  const awaits = live && order.status !== 'closed';
  const quantity = (qty: number): string => formatNumber(qty, locale);
  const money = (amount: number): JSX.Element => (
    <span className="whitespace-nowrap tabular-nums">
      {formatMoney(amount, order.currency, locale)}
    </span>
  );
  const columns: Column<AdministrationPurchaseOrderLineDto>[] = [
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
      // Marked as the request's own record marks it (OD-14 C), from the kind the line copied.
      render: (line) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <span>{localized(line.itemName, locale)}</span>
          {!line.stockTracked && (
            <Badge size="sm">{t('administration.items.picker.nonStock')}</Badge>
          )}
        </span>
      ),
    },
    {
      key: 'unit',
      header: t(`${P}.lines.unit`),
      render: (line) => (line.unitName === null ? '—' : localized(line.unitName, locale)),
    },
    {
      key: 'qty',
      header: t(`${P}.lines.qty`),
      align: 'end',
      render: (line) => (
        <>
          <span className="whitespace-nowrap tabular-nums">{quantity(line.qty)}</span>
          {line.receivedQty > 0 && (
            <span className={UNDER_QTY}>
              {t(`${P}.lines.received`, { qty: quantity(line.receivedQty) })}
            </span>
          )}
          {line.cancelledQty > 0 && (
            <span className={UNDER_QTY}>
              {t(`${P}.lines.cancelled`, { qty: quantity(line.cancelledQty) })}
            </span>
          )}
          {(line.receivedQty > 0 || line.cancelledQty > 0) && awaits && (
            <span className={UNDER_QTY}>
              {t(`${G}.lines.toComeIs`, { qty: quantity(orderLineLeft(line)) })}
            </span>
          )}
          {line.quotationLineId !== null && (
            <Taken left={taken.offers.get(line.quotationLineId)} of="Offer" />
          )}
        </>
      ),
    },
    {
      key: 'unitPrice',
      header: t(`${P}.lines.unitPrice`),
      align: 'end',
      render: (line) => money(line.unitPrice),
    },
    {
      key: 'lineTotal',
      header: t(`${P}.lines.lineTotal`),
      align: 'end',
      render: (line) => money(line.lineTotal),
    },
    {
      key: 'warehouse',
      header: t(`${P}.lines.warehouse`),
      // A draft may not have said where a line is delivered.
      render: ({ deliveryWarehouse }) =>
        deliveryWarehouse === null ? (
          '—'
        ) : (
          <>
            <span className="block">{localized(deliveryWarehouse.name, locale)}</span>
            <span className={UNDER}>
              <span dir="ltr" className="whitespace-nowrap font-mono">
                {deliveryWarehouse.code}
              </span>
              {deliveryWarehouse.branchName !== null && (
                <> — {localized(deliveryWarehouse.branchName, locale)}</>
              )}
            </span>
          </>
        ),
    },
    {
      key: 'sources',
      header: t(`${P}.lines.sources`),
      render: (line) => <LineSources line={line} live={live} taken={taken.sources} />,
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
          // Nine columns, most of them narrow: the comparison's floor, so they fit a desktop's page.
          minColumnWidth={6.5}
          columns={columns}
          rows={order.lines}
          rowKey={(line) => line.lineId}
        />
        {/* As the requests' figures say theirs were not read (`PurchaseRequestSummary`). */}
        {behind !== null && (
          <div className="mt-3 flex flex-wrap items-center gap-3" data-order-left-unread="">
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {t(behind.data === undefined ? `${P}.lines.takenUnread` : `${P}.lines.takenBehind`)}
            </p>
            <Button
              size="sm"
              variant="secondary"
              loading={behind.isFetching}
              onClick={() => void behind.refetch()}
            >
              {t('common.retry')}
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
};

// ── The page ────────────────────────────────────────────────────────────────

/** Nothing taken: the answer for whoever may not edit the draft, and for an order past one. */
const NOTHING_TAKEN: TakenSince = { offers: new Map(), sources: new Map() };

/** One order's record, mounted for one id: no dialog of it outlives it. */
const PurchaseOrderRecord = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const navigate = useNavigate();
  const {
    data: order,
    dataUpdatedAt,
    isPending,
    isFetching,
    error,
    refetch,
  } = usePurchaseOrder(id);
  // The API finds a draft's award for whoever may edit it, and for no other status.
  const asks =
    order !== undefined &&
    order.status === 'draft' &&
    order.rfqId !== null &&
    actOf(order, 'edit')?.enabled === true;
  const left = usePurchaseOrderAward(order?.rfqId ?? '', id, asks);
  // Refused, the draft is out of the reader's reach now, or is one no more: the record is asked.
  useEffect(() => {
    if (asks && draftMoved(left.error)) void refetch();
  }, [left.error]);
  const asksReceipts = order !== undefined && showsSupply(order);
  const receipts = useOrderGoodsReceipts(id, asksReceipts);
  // Refused, the order is out of the reader's reach now: the record is asked, and says so.
  useEffect(() => {
    if (asksReceipts && readRefused(receipts.error)) void refetch();
  }, [receipts.error]);
  const print = usePrintPurchaseOrder();
  const [open, setOpen] = useState<OpenAct>(null);
  const prints = usePrintsSoFar(order, dataUpdatedAt);
  /** Closes the dialog of the act answered, and never another opened while its answer was out. */
  const close = (answered: OpenAct) => (): void =>
    setOpen((now) => (now === answered ? null : now));
  const returnedBy = usePersonName(order?.returnedByUserId);

  if (isPending) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }
  // A re-read that fails keeps the record it holds, and a dialog open on it with what was typed. One
  // that is refused says the order is out of the reader's reach now, and takes the record away.
  if (order === undefined || readRefused(error)) {
    return (
      <PageContainer>
        <RecordErrorState error={error} onRetry={() => void refetch()} />
      </PageContainer>
    );
  }

  /** The last read of the record held came to nothing: what stands here may be out of date. */
  const unread = error !== null;
  /** So did the award's: the lines say so themselves, and the page's own retry asks for it too. */
  const behind = asks && left.error !== null && !draftMoved(left.error) ? left : null;
  /** And the receipts', which their own card says: never the lines, and never the alert above the page. */
  const receiptsBehind =
    asksReceipts && receipts.error !== null && !readRefused(receipts.error) ? receipts : null;
  const offered = asks ? left.data?.offers.flatMap(({ lines }) => lines) : undefined;
  const taken = offered === undefined ? NOTHING_TAKEN : takenSince(order.lines, offered);
  const title = order.number ?? t(purchaseOrderUnnumberedKey(order.status));
  const acts = purchaseOrderActs(order);
  /** Awaits nothing before the tab opens, so it runs within the click that asked for it. */
  const printNow = (): Promise<void> =>
    printOrderAndSay(() => prints.counting(() => print.mutateAsync(order.id)), order, locale, t);
  const reasonOf = (act: PurchaseOrderAct): string | undefined =>
    act.enabled || act.reason === null ? undefined : t(purchaseOrderReasonKey(order, act.reason));
  const ofChain = ({ key }: PurchaseOrderAct): boolean => key === 'decide' || key === 'return';
  /** Why some acts are held, each reason once. */
  const reasonsOf = (held: PurchaseOrderAct[]): string[] => [
    ...new Set(held.flatMap((act) => reasonOf(act) ?? [])),
  ];
  const chainReasons = reasonsOf([...acts.panel, ...acts.header].filter(ofChain));
  /** The chain's own, where its two acts stand in the header: the other acts there do not say them again. */
  const chainAbove = acts.panel.length === 0 ? chainReasons : [];
  const headerReasons = reasonsOf(acts.header.filter((act) => !ofChain(act))).filter(
    (reason) => !chainAbove.includes(reason),
  );
  const reasonLines = (reasons: string[], mark: 'data-act-reason' | 'data-chain-reason') =>
    reasons.map((reason) => (
      <p key={reason} {...{ [mark]: '' }} className="text-xs text-slate-500 dark:text-slate-400">
        {reason}
      </p>
    ));
  const actButton = (act: PurchaseOrderAct): JSX.Element => {
    const why = reasonOf(act);
    const common = {
      size: 'sm' as const,
      disabled: !act.enabled,
      'data-order-act': act.key,
      ...(why === undefined ? {} : { title: why }),
    };
    if (act.key === 'edit') {
      return (
        <Button
          key={act.key}
          {...common}
          variant="secondary"
          leftIcon={<EditIcon className="h-4 w-4" />}
          onClick={() => navigate(`/administration/purchase-orders/${order.id}/edit`)}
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
          // One at a time: the next waits for the one being made. It is not disabled meanwhile, since the
          // focus comes back to it from the dialog, which prints as it closes.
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
  /** Something stands in the third column. */
  const side =
    order.approvalTrail !== null || order.approvalRounds.length > 0 || showsSignedCopy(order);
  const beside = side ? 'lg:col-span-2' : 'lg:col-span-3';

  return (
    <PageContainer>
      <PageHeader
        title={title}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          {
            label: t('administration.nav.purchaseOrders'),
            // Whoever decides orders and does not read them has no register to go back to.
            ...(can('administrationPurchaseOrder.view')
              ? { to: '/administration/purchase-orders' }
              : {}),
          },
          { label: title },
        ]}
        aside={<PurchaseOrderStatusBadge status={order.status} />}
        {...(acts.header.length === 0
          ? {}
          : {
              actions: (
                <>
                  {acts.header.map(actButton)}
                  {chainAbove.length + headerReasons.length > 0 && (
                    <div className="basis-full sm:text-end">
                      {reasonLines(chainAbove, 'data-chain-reason')}
                      {reasonLines(headerReasons, 'data-act-reason')}
                    </div>
                  )}
                </>
              ),
            })}
      />

      {unread && (
        <div
          role="alert"
          data-order-unread=""
          className="mb-4 flex flex-col items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:flex-row sm:items-center sm:gap-x-3 dark:bg-red-950/40 dark:text-red-300"
        >
          <p className="min-w-0 sm:flex-1">{t(`${P}.unread`)}</p>
          <Button
            size="sm"
            variant="secondary"
            loading={
              isFetching || behind?.isFetching === true || receiptsBehind?.isFetching === true
            }
            onClick={() => {
              void refetch();
              if (behind !== null) void behind.refetch();
              if (receiptsBehind !== null) void receiptsBehind.refetch();
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      )}

      {order.status === 'draft' && order.returnedAt !== null && (
        <div
          role="status"
          data-order-returned=""
          className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <p className="font-medium">{t(`${P}.returnedNotice`)}</p>
          {order.returnReason !== null && (
            <p className="mt-0.5">
              <span dir="auto">{order.returnReason}</span>
            </p>
          )}
          {returnedBy !== null && (
            <p className="mt-0.5">
              {t(`${P}.fields.returnedBy`)}: <span dir="auto">{returnedBy}</span>
            </p>
          )}
          <p className="mt-0.5">{t(`${P}.returnedQuantities`)}</p>
        </div>
      )}

      {/* One column of zero minimum below `lg`, so no card widens past a phone's screen. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <OrderCard order={order} className={beside} />

        {/* Out of sight while it holds nothing, and never taken away: the signed copy's dialogs belong to
            its card, and one open on an order cancelled meanwhile has yet to say why it closes. */}
        <div className={side ? 'space-y-4 lg:row-span-2' : 'hidden'}>
          <ApprovalChainPanel
            trail={order.approvalTrail}
            {...(acts.panel.length === 0
              ? {}
              : {
                  actions: (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-2">{acts.panel.map(actButton)}</div>
                      {reasonLines(chainReasons, 'data-chain-reason')}
                    </div>
                  ),
                })}
          />
          <EarlierRounds rounds={order.approvalRounds} />
          <PurchaseOrderSignedCopy
            order={order}
            unread={unread}
            rereading={isFetching}
            onRefused={() => void refetch()}
          />
        </div>

        {order.award !== null && <AwardCard order={order} award={order.award} className={beside} />}

        <LinesCard order={order} taken={taken} behind={behind} />

        {asksReceipts && <OrderReceipts read={receipts} className="lg:col-span-3" />}
      </div>

      <SubmitPurchaseOrderDialog
        open={open === 'submit'}
        onClose={close('submit')}
        order={order}
        unread={unread}
        rereading={isFetching}
      />
      <DecidePurchaseOrderDialog
        open={open === 'decide'}
        onClose={close('decide')}
        order={order}
        unread={unread}
        rereading={isFetching}
      />
      <ReturnPurchaseOrderDialog
        open={open === 'return'}
        onClose={close('return')}
        order={order}
        unread={unread}
        rereading={isFetching}
      />
      <PrintOrderDialog
        open={open === 'print'}
        onClose={close('print')}
        prints={prints}
        onPrint={() => void printNow()}
      />
      <IssuePurchaseOrderDialog
        open={open === 'issue'}
        onClose={close('issue')}
        order={order}
        unread={unread}
        rereading={isFetching}
      />
      <CancelPurchaseOrderDialog
        open={open === 'cancel'}
        onClose={close('cancel')}
        order={order}
        unread={unread}
        rereading={isFetching}
      />
      <ClosePurchaseOrderDialog
        open={open === 'close'}
        onClose={close('close')}
        order={order}
        unread={unread}
        rereading={isFetching}
      />
      <CancelPurchaseOrderRemainderDialog
        open={open === 'cancelRemainder'}
        onClose={close('cancelRemainder')}
        order={order}
        unread={unread}
        rereading={isFetching}
      />
    </PageContainer>
  );
};

export const PurchaseOrderDetailPage = (): JSX.Element => {
  const { id = '' } = useParams<{ id: string }>();
  return <PurchaseOrderRecord key={id} id={id} />;
};
