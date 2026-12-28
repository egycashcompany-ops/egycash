// A purchase order's acts, each a dialog on its record (P4 plan §9.4): the decision, the return for
// amendment, the issue to the supplier and the cancel (P4.W1, P4.W3, P4.W4), what every one of them
// shares, and beside them the submission (`SubmitPurchaseOrderDialog.tsx`, P4.W2), the cancel of a part
// (`CancelRemainderDialog.tsx`, P4.W3) and the short-close (`ClosePurchaseOrderDialog.tsx`, P5.W5b).
// Written after the RFQ's and the purchase request's: opened by a button the record drew from the
// server's `availableActions`, so nothing here asks who may act; handed the LIVE record, so a press
// after a re-read carries the version the order now has; a refusal stays in the dialog, in the reader's
// words; and a dialog whose act is gone closes, saying so (`act-dialogs.ts`).
//
// A DECISION CHANGES NO QUANTITY: an approver who wants another order returns this one. What the panel
// says before the press, whose step it is and what a decision settles, is not said again here. It is made
// on the order as the page shows it: returned, changed and submitted again under an open dialog, the order
// is said to have moved, and the choice is made anew.
//
// THE ISSUE WARNS OF THE PAPER, AND NEVER WAITS FOR IT: an order not printed since its approval, or last
// printed before a part of it was cancelled, says so over a confirm that stays open (`issueWarning`).
//
// THE CANCEL SAYS WHAT THE ORDER HOLDS AS IT NOW STANDS. A draft holds nothing, and one that never took
// a number is cancelled with no reason. From its submission its quantities go back to their requests, and
// it asks why (`purchaseOrderCancelNeedsReason`). Once issued the supplier holds it: whoever cancels is
// told to print it afterwards and send them that copy, which says what was cancelled (§8.3), and says
// that nothing of it has arrived: the record knows only what a store has recorded. Once a receipt was
// posted the order is ended short instead, and a cancel overtaken by one sends the reader there (P5.W5b).
//
// A PRESS THE SERVER DID NOT ANSWER may have landed. The record read again says so: the dialog closes,
// and says in whose name the act stands.
//
// A WRITE MAY ANSWER 204 with no body, to a caller who may act on orders and not read them: the outcome
// is said and, under it, that the order is out of reach.
import { useEffect, useState } from 'react';
import {
  type AdministrationPurchaseOrderDetailDto,
  type ApprovalDecision,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatMoney, localized } from '../../../shared/lib/format';
import { Checkbox } from '../../../shared/ui/form';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  useCancelPurchaseOrder,
  useDecidePurchaseOrder,
  useIssuePurchaseOrder,
  useReturnPurchaseOrder,
} from '../api/purchase-orders-queries';
import {
  decidedByReader,
  endingActOf,
  issueWarning,
  purchaseOrderCancelNeedsReason,
  returnedByReaderSince,
  stillOrdered,
} from '../lib/purchase-order-view';
import { isStaleRefusal, maybeStored, orderRefusalAlert, orderRefusalWords } from '../lib/refusals';
import { closedRequestsToLose } from '../lib/remainder-form';
import { AdministrationDialogFrame, usePress } from './AdministrationDialogFrame';
import { DecideFields, ReasonField } from './DecideFields';
import { Fact } from './DocumentFacts';
import { isolatedLabel } from './PurchaseRequestAttachments';
import {
  alertOf,
  awaitsReread,
  rereadFailed,
  useChoiceOn,
  useClosedWhenActGone,
  useClosedWhenLanded,
  useRefusedPress,
} from './act-dialogs';

const P = 'administration.purchaseOrders';
/** What names no document is said in the purchase request's words. */
const REQUEST = 'administration.purchaseRequests';

type Translate = ReturnType<typeof useT>;

export interface PurchaseOrderActDialogProps {
  open: boolean;
  onClose: () => void;
  /** The record as it is now — re-read after a stale press, so the next one carries its version. */
  order: AdministrationPurchaseOrderDetailDto;
  /** The record's last read failed: a moved version is not said to be on the page. */
  unread: boolean;
  /** The record is being read: what the page shows of a moved version is not known yet. */
  rereading: boolean;
}

/** A refused press: what refused it, and the record it was made on, whose lines the refusal names. */
export interface RefusedPress {
  error: unknown;
  order: Pick<AdministrationPurchaseOrderDetailDto, 'lines' | 'returnedAt' | 'version'>;
}

/** Says an act's outcome — and, on a 204 (`answered` undefined), that the order is out of reach now. */
export const sayPurchaseOrderOutcome = (t: Translate, outcome: string, answered: unknown): void => {
  if (answered === undefined) toast.success(outcome, t(`${P}.outcomes.gone`));
  else toast.success(outcome);
};

/** The alert's words for a refused press, or nothing before one. */
export const actAlert = (
  failure: RefusedPress | null,
  unread: boolean,
  order: Pick<AdministrationPurchaseOrderDetailDto, 'version'>,
  locale: Locale,
  t: Translate,
): string | null => {
  const stale = rereadFailed(unread, failure?.order, order) ? 'staleUnread' : 'stale';
  return alertOf(failure?.error ?? null, t(`${P}.refusals.${stale}`), (error) =>
    orderRefusalAlert(error, locale, t),
  );
};

/**
 * What the server said of a goods receipt that keeps an order from being ended, or null. A draft of one
 * takes the order's cancel and its short-close away and moves nothing of the order (P5 plan §7.10): on the
 * version they pressed on, that is why the act is gone.
 */
export const heldByReceipt = (
  failure: RefusedPress | null,
  order: Pick<AdministrationPurchaseOrderDetailDto, 'version'>,
  locale: Locale,
  t: Translate,
): string | null =>
  failure !== null &&
  failure.order.version === order.version &&
  orderRefusalWords(failure.error).length > 0
    ? orderRefusalAlert(failure.error, locale, t)
    : null;

// ── The decision ────────────────────────────────────────────────────────────

export const DecidePurchaseOrderDialog = ({
  open,
  onClose,
  order,
  unread,
  rereading,
}: PurchaseOrderActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const decide = useDecidePurchaseOrder();
  const [sending, press] = usePress();
  const {
    choice: decision,
    overtaken,
    choose,
  } = useChoiceOn<ApprovalDecision>(order.version, sending);
  const [comment, setComment] = useState('');
  const title = t(`${P}.dialogs.decide.title`);
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: order.number },
    ({ error }) => orderRefusalAlert(error, locale, t),
    () => setComment(comment),
  );
  const landed = failure !== null && decidedByReader(order, readerId);
  useEffect(() => {
    if (open) return;
    choose(null);
    // A moved version sends the reader to the page and back here: what they typed waits for them.
    if (landed || !(overtaken || isStaleRefusal(failure?.error))) setComment('');
  }, [open]);
  const rejecting = decision === 'rejected';
  const required = useRequiredFields(
    [
      { key: 'decision', label: t(`${REQUEST}.dialogs.decide.decision`), ok: decision !== null },
      ...(rejecting
        ? [{ key: 'comment', label: t(`${P}.fields.rejectionReason`), ok: comment.trim() !== '' }]
        : []),
    ],
    open,
  );
  useClosedWhenActGone(
    open,
    landed ? null : failure,
    order,
    'decide',
    t(`${P}.refusals.moved`),
    onClose,
  );
  useClosedWhenLanded(
    open,
    landed,
    t(`${REQUEST}.outcomes.decided`),
    t(`${P}.dialogs.decide.landed`),
    onClose,
  );
  const waits = landed || awaitsReread(failure?.error, failure?.order, order, rereading);
  const said = overtaken ? t(`${P}.refusals.stale`) : actAlert(failure, unread, order, locale, t);

  const save = (): Promise<void> =>
    press(async () => {
      if (decision === null) return;
      setFailure(null);
      try {
        const answered = await decide.mutateAsync({
          id: order.id,
          body: {
            version: order.version,
            decision,
            comment: comment.trim() === '' ? null : comment,
          },
        });
        sayPurchaseOrderOutcome(t, t(`${REQUEST}.outcomes.decided`), answered);
        choose(null);
        onClose();
      } catch (error) {
        setFailure({ error, order });
      }
    });
  const money = (amount: number): string => formatMoney(amount, order.currency, locale);

  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={title}
      required={required}
      onSave={save}
      busy={sending || waits}
      error={waits ? null : said}
      saveLabel={
        decision === null
          ? t(`${REQUEST}.dialogs.decide.confirm`)
          : t(rejecting ? 'common.reject' : 'common.approve')
      }
      saveVariant={rejecting ? 'danger' : 'primary'}
    >
      <dl className="grid gap-x-6 sm:grid-cols-2" data-order-decide-sum="">
        <Fact
          label={t(`${P}.fields.supplier`)}
          value={localized(order.supplier.name, locale)}
          auto
          wide
        />
        <Fact label={t(`${P}.totals.net`)} value={money(order.netTotal)} />
        <Fact label={t(`${P}.totals.final`)} value={money(order.finalTotal)} />
      </dl>
      <DecideFields
        decision={decision}
        onDecision={choose}
        comment={comment}
        onComment={setComment}
        required={required}
      >
        {rejecting && (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {t(`${P}.dialogs.decide.rejecting`)}
          </p>
        )}
      </DecideFields>
    </AdministrationDialogFrame>
  );
};

// ── The return for amendment ────────────────────────────────────────────────

export const ReturnPurchaseOrderDialog = ({
  open,
  onClose,
  order,
  unread,
  rereading,
}: PurchaseOrderActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const ret = useReturnPurchaseOrder();
  const [reason, setReason] = useState('');
  const title = t(`${P}.dialogs.return.title`);
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: order.number },
    ({ error }) => orderRefusalAlert(error, locale, t),
    () => setReason(reason),
  );
  const landed = failure !== null && returnedByReaderSince(order, failure.order, readerId);
  useEffect(() => {
    if (open) return;
    // A moved version sends the reader to the page and back here: what they typed waits for them.
    if (landed || !isStaleRefusal(failure?.error)) setReason('');
  }, [open]);
  const required = useRequiredFields(
    [{ key: 'reason', label: t(`${P}.fields.returnReason`), ok: reason.trim() !== '' }],
    open,
  );
  useClosedWhenActGone(
    open,
    landed ? null : failure,
    order,
    'return',
    t(`${P}.refusals.moved`),
    onClose,
  );
  useClosedWhenLanded(
    open,
    landed,
    t(`${P}.returnedNotice`),
    t(`${P}.dialogs.return.landed`),
    onClose,
  );
  const waits = landed || awaitsReread(failure?.error, failure?.order, order, rereading);

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await ret.mutateAsync({
        id: order.id,
        body: { version: order.version, reason: reason.trim() },
      });
      sayPurchaseOrderOutcome(t, t(`${P}.returnedNotice`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, order });
    }
  };

  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={title}
      required={required}
      onSave={save}
      busy={ret.isPending || waits}
      error={waits ? null : actAlert(failure, unread, order, locale, t)}
      saveLabel={t(`${REQUEST}.dialogs.return.confirm`)}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.dialogs.return.body`)}</p>
      <ReasonField
        label={t(`${P}.fields.returnReason`)}
        value={reason}
        onChange={setReason}
        required
        missing={required.isMissing('reason')}
      />
    </AdministrationDialogFrame>
  );
};

// ── The issue to the supplier (P4.W4) ───────────────────────────────────────

export const IssuePurchaseOrderDialog = ({
  open,
  onClose,
  order,
  unread,
  rereading,
}: PurchaseOrderActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const issue = useIssuePurchaseOrder();
  const title = t(`${P}.dialogs.issue.title`);
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: order.number },
    ({ error }) => orderRefusalAlert(error, locale, t),
  );
  const required = useRequiredFields([], open);
  /**
   * A press the server never confirmed, on an order that was issued: it landed, or another's did. By
   * the day of the issue, which stays, and not by the status: the order may be cancelled since.
   */
  const mine = order.issuedByUserId === readerId;
  const landed =
    failure !== null && order.issuedAt !== null && (mine || maybeStored(failure.error));
  useClosedWhenActGone(
    open,
    landed ? null : failure,
    order,
    'issue',
    t(`${P}.refusals.moved`),
    onClose,
  );
  useClosedWhenLanded(
    open,
    landed,
    t(`${P}.outcomes.issued`),
    t(`${P}.dialogs.issue.${mine ? 'landed' : 'overtaken'}`),
    onClose,
  );
  const waits = landed || awaitsReread(failure?.error, failure?.order, order, rereading);
  const warning = issueWarning(order);

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await issue.mutateAsync({ id: order.id, body: { version: order.version } });
      sayPurchaseOrderOutcome(t, t(`${P}.outcomes.issued`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, order });
    }
  };

  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={title}
      required={required}
      onSave={save}
      busy={issue.isPending || waits}
      error={waits ? null : actAlert(failure, unread, order, locale, t)}
      saveLabel={t('administration.rfqs.dialogs.issue.confirm')}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.dialogs.issue.body`)}</p>
      {warning !== null && (
        <p
          role="status"
          data-order-issue-warning={warning}
          className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          {t(`${P}.dialogs.issue.${warning}`)}
        </p>
      )}
    </AdministrationDialogFrame>
  );
};

// ── The cancel ──────────────────────────────────────────────────────────────

/**
 * That the supplier holds the order, on each act that cuts one that was issued: they are owed the paper
 * printed after it, which says what was cancelled. The words name the act, so each dialog hands its own.
 */
export const IssuedNotice = ({ words }: { words: string }): JSX.Element => (
  <p
    role="status"
    data-order-issued=""
    className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
  >
    {words}
  </p>
);

/**
 * That some of the order's requests have closed already, on the acts that cut an order goods came on: what
 * is cancelled of their part goes back to a request nobody can order from (P5 plan §9.4). Its words hold
 * for one request and for several. Nothing where none has, or none of theirs is still to come.
 */
export const ClosedRequestsNotice = ({
  order,
}: {
  order: Pick<AdministrationPurchaseOrderDetailDto, 'closedRequests' | 'lines'>;
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const numbers = closedRequestsToLose(order);
  if (numbers.length === 0) return null;
  return (
    <p
      role="status"
      data-order-closed-requests=""
      className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
    >
      {t(`${P}.closedRequests`, {
        numbers: numbers.map(isolatedLabel).join(locale === 'ar' ? '، ' : ', '),
      })}
    </p>
  );
};

/**
 * That nothing of what is cancelled has arrived, which whoever cancels an issued order says: the record
 * knows only what a store has recorded, so goods at the door are not on it (P5 plan §9.4). The confirm
 * waits for it.
 */
export const NotArrived = ({
  ticked,
  onTick,
}: {
  ticked: boolean;
  onTick: (ticked: boolean) => void;
}): JSX.Element => {
  const t = useT();
  return (
    <Checkbox
      label={t(`${P}.dialogs.cancel.notArrived`)}
      // A long sentence wraps beside its tick, which keeps its size.
      className="[&_input]:shrink-0"
      checked={ticked}
      onChange={(e) => onTick(e.target.checked)}
    />
  );
};

export const CancelPurchaseOrderDialog = ({
  open,
  onClose,
  order,
  unread,
  rereading,
}: PurchaseOrderActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const cancel = useCancelPurchaseOrder();
  const [reason, setReason] = useState('');
  const [ticked, setTicked] = useState(false);
  const title = t(`${P}.dialogs.cancel.title`);
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: order.number },
    ({ error }) => orderRefusalAlert(error, locale, t),
    () => setReason(reason),
  );
  useEffect(() => {
    if (open) return;
    // A moved version sends the reader to the page and back here: what they typed waits for them.
    if (!isStaleRefusal(failure?.error)) setReason('');
    setTicked(false);
  }, [open]);
  // All by the live record: a draft submitted while this is open has taken a number and holds its
  // quantities, so from the re-read on this says so and asks a reason; issued, it asks the tick too.
  const needsReason = purchaseOrderCancelNeedsReason(order);
  const issued = order.status === 'issued';
  const required = useRequiredFields(
    needsReason
      ? [{ key: 'reason', label: t(`${P}.fields.cancelReason`), ok: reason.trim() !== '' }]
      : [],
    open,
  );
  /** A press the server never confirmed, on an order that stands cancelled: it landed, or another's did. */
  const mine = order.cancelledByUserId === readerId;
  const landed =
    failure !== null && order.status === 'cancelled' && (mine || maybeStored(failure.error));
  // A receipt posted since moves the order, so the press is refused as one on a version that moved: the
  // record then lists the short-close, and the reader is sent to it.
  const gone = endingActOf(order) === 'close' ? 'receiptPosted' : 'moved';
  useClosedWhenActGone(
    open,
    landed ? null : failure,
    order,
    'cancel',
    heldByReceipt(failure, order, locale, t) ?? t(`${P}.refusals.${gone}`),
    onClose,
  );
  useClosedWhenLanded(
    open,
    landed,
    t(`${P}.outcomes.cancelled`),
    t(`${P}.dialogs.cancel.${mine ? 'landed' : 'overtaken'}`),
    onClose,
  );
  const waits = landed || awaitsReread(failure?.error, failure?.order, order, rereading);

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await cancel.mutateAsync({
        id: order.id,
        body: { version: order.version, ...(needsReason ? { reason: reason.trim() } : {}) },
      });
      sayPurchaseOrderOutcome(t, t(`${P}.outcomes.cancelled`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, order });
    }
  };

  // The dismiss says «إغلاق», so «إلغاء» never stands beside «إلغاء أمر الشراء».
  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={title}
      required={required}
      onSave={save}
      busy={cancel.isPending || waits}
      error={waits ? null : actAlert(failure, unread, order, locale, t)}
      saveLabel={t(`${P}.acts.cancel`)}
      saveVariant="danger"
      saveDisabled={issued && !ticked}
      dismissLabel={t('common.close')}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {t(`${P}.dialogs.cancel.body`)}
        {stillOrdered(order) && <> {t(`${P}.dialogs.cancel.goesBack`)}</>}
      </p>
      {issued && <IssuedNotice words={t(`${P}.dialogs.cancel.issued`)} />}
      {needsReason && (
        <ReasonField
          label={t(`${P}.fields.cancelReason`)}
          value={reason}
          onChange={setReason}
          required
          missing={required.isMissing('reason')}
        />
      )}
      {issued && <NotArrived ticked={ticked} onTick={setTicked} />}
    </AdministrationDialogFrame>
  );
};
