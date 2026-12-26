// A stock adjustment's acts, each a dialog on its record (P5 plan §9.4; P5.W1b): the submission, the
// return for amendment, the cancel and the decision. Written after the purchase order's
// (`PurchaseOrderActionDialogs.tsx`), and on what every document's acts share (`act-dialogs.ts`): each is
// opened by a button the record drew from the server's `availableActions` and handed the LIVE record, so a
// press after a re-read carries the version the adjustment now has.
//
// A REFUSAL NAMES EACH LINE BY ITS ITEM, one a line, since the record numbers none; and it is worded over
// the record as it was pressed, whose lines the server numbered. A submission is answered with all that the
// draft lacks at once, so nothing is checked before the press.
//
// THE LAST APPROVAL MOVES STOCK, and no act takes it back. So the decision says first what will move, and
// it alone of the four, once a press got no answer, is not sent again on the same reading: its confirm
// waits until the record is read again, over a close too; and while that reading has failed it stays shut,
// saying how to read it again. One that is refused because the store holds too little changed nothing, and
// tells the approver what is left to do: return the adjustment, or reject it.
//
// A PRESS THE SERVER DID NOT ANSWER may have landed. The record read again says so: the dialog closes, and
// says in whose name the act stands.
//
// A WRITE MAY ANSWER 204 with no body, to a caller who may act on adjustments and not read them: the
// outcome is said and, under it, that the adjustment is out of reach.
import { useEffect, useState } from 'react';
import {
  ADJ_APPROVAL_PENDING,
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationStockAdjustmentLineDto,
  type ApprovalDecision,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  useCancelStockAdjustment,
  useDecideStockAdjustment,
  useReturnStockAdjustment,
  useSubmitStockAdjustment,
} from '../api/stock-adjustments-queries';
import { returnedByReaderSince } from '../lib/purchase-order-view';
import {
  adjustmentNeedsAmendment,
  adjustmentRefusalAlert,
  adjustmentRefusalSentence,
  isStaleRefusal,
  maybeStored,
  shortLineWord,
} from '../lib/refusals';
import {
  decidedByReader,
  shortNow,
  stockAdjustmentCancelNeedsReason,
  submittedSince,
} from '../lib/stock-adjustment-view';
import { AdministrationDialogFrame, usePress } from './AdministrationDialogFrame';
import { DecideFields, ReasonField } from './DecideFields';
import { isolatedLabel } from './DocumentAttachments';
import { Fact } from './DocumentFacts';
import {
  alertOf,
  awaitsReread,
  rereadFailed,
  useChoiceOn,
  useClosedWhenActGone,
  useClosedWhenLanded,
  useRefusedPress,
} from './act-dialogs';

const P = 'administration.stockAdjustments';
/** What names no document is said in the purchase request's words. */
const REQUEST = 'administration.purchaseRequests';

type Translate = ReturnType<typeof useT>;

export interface StockAdjustmentActDialogProps {
  open: boolean;
  onClose: () => void;
  /** The record as it is now: re-read after a stale press, so the next one carries its version. */
  adjustment: AdministrationStockAdjustmentDetailDto;
  /** The record's last read failed: a moved version is not said to be on the page. */
  unread: boolean;
  /** The record is being read: what the page shows of a moved version is not known yet. */
  rereading: boolean;
}

/** A refused press: what refused it, and the record it was made on, whose lines the refusal numbers. */
interface RefusedPress {
  error: unknown;
  adjustment: Pick<
    AdministrationStockAdjustmentDetailDto,
    'lines' | 'returnedAt' | 'status' | 'submittedAt' | 'version'
  >;
}

/** Says a write's outcome and, on a 204 (`answered` undefined), that the adjustment is out of reach now. */
export const sayStockAdjustmentOutcome = (
  t: Translate,
  outcome: string,
  answered: unknown,
): void => {
  if (answered === undefined) toast.success(outcome, t(`${P}.outcomes.gone`));
  else toast.success(outcome);
};

/** Why a press was refused, in words: all that was named, each line by its item. */
const refusalWords = ({ error, adjustment }: RefusedPress, locale: Locale, t: Translate): string =>
  adjustmentRefusalAlert(error, locale, t, {
    itemName: (index) => {
      const line = adjustment.lines[index];
      return line === undefined ? undefined : isolatedLabel(localized(line.itemName, locale));
    },
    pending: ADJ_APPROVAL_PENDING[adjustment.status],
  });

/** The alert's words for a refused press, or nothing before one: a moved version's, else what `say` says. */
const actAlert = (
  failure: RefusedPress | null,
  unread: boolean,
  adjustment: Pick<AdministrationStockAdjustmentDetailDto, 'version'>,
  t: Translate,
  say: (refused: RefusedPress) => string,
): string | null => {
  if (failure === null) return null;
  const stale = rereadFailed(unread, failure.adjustment, adjustment) ? 'staleUnread' : 'stale';
  return alertOf(failure.error, t(`${P}.refusals.${stale}`), () => say(failure));
};

/** That the store cannot meet a line, with what there is for it: a mark, never a refusal. */
export const StockAdjustmentShortMark = ({
  there,
}: {
  there: number | undefined;
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (there === undefined) return null;
  return (
    <span
      className="block text-xs text-amber-700 dark:text-amber-400"
      role="note"
      data-adjustment-short=""
    >
      {adjustmentRefusalSentence(shortLineWord(there), locale, t)}
    </span>
  );
};

/**
 * That a line's item is no longer counted in the unit its quantity was written in, with the one it has now:
 * nothing is posted of it until it is written again.
 */
export const StockAdjustmentUnitMark = ({
  line,
}: {
  line: Pick<AdministrationStockAdjustmentLineDto, 'unitNow'>;
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (line.unitNow === null) return null;
  const { unitName } = line.unitNow;
  return (
    <span
      className="block text-xs text-amber-700 dark:text-amber-400"
      role="note"
      data-adjustment-unit=""
    >
      {unitName === null
        ? t(`${P}.refusals.unitChanged`)
        : t(`${P}.lines.unitNow`, { unit: isolatedLabel(localized(unitName, locale)) })}
    </span>
  );
};

// ── The submission ──────────────────────────────────────────────────────────

export const SubmitStockAdjustmentDialog = ({
  open,
  onClose,
  adjustment,
  unread,
  rereading,
}: StockAdjustmentActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const submit = useSubmitStockAdjustment();
  const title = t(`${P}.dialogs.submit.title`);
  const say = (refused: RefusedPress): string => refusalWords(refused, locale, t);
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: adjustment.number },
    say,
  );
  const required = useRequiredFields([], open);
  /** A press the server never confirmed, on an adjustment submitted since: it landed, or another's did. */
  const mine = adjustment.submittedBy === readerId;
  const landed =
    failure !== null &&
    submittedSince(adjustment, failure.adjustment) &&
    (mine || maybeStored(failure.error));
  useClosedWhenActGone(
    open,
    landed ? null : failure,
    adjustment,
    'submit',
    t(`${P}.refusals.moved`),
    onClose,
  );
  useClosedWhenLanded(
    open,
    landed,
    t(`${P}.outcomes.submitted`),
    t(`${P}.dialogs.submit.${mine ? 'landed' : 'overtaken'}`),
    onClose,
  );
  const waits = landed || awaitsReread(failure?.error, failure?.adjustment, adjustment, rereading);

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await submit.mutateAsync({
        id: adjustment.id,
        body: { version: adjustment.version },
      });
      sayStockAdjustmentOutcome(t, t(`${P}.outcomes.submitted`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, adjustment });
    }
  };

  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={title}
      required={required}
      onSave={save}
      busy={submit.isPending || waits}
      error={waits ? null : actAlert(failure, unread, adjustment, t, say)}
      saveLabel={t('administration.purchaseOrders.dialogs.submit.confirm')}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.dialogs.submit.body`)}</p>
      <dl className="grid gap-x-6 sm:grid-cols-2" data-adjustment-submit-sum="">
        <Fact
          label={t(`${P}.fields.warehouse`)}
          value={localized(adjustment.warehouse.name, locale)}
          auto
        />
        <Fact
          label={t(`${P}.columns.lines`)}
          value={formatNumber(adjustment.lines.length, locale)}
        />
      </dl>
    </AdministrationDialogFrame>
  );
};

// ── The return for amendment ────────────────────────────────────────────────

export const ReturnStockAdjustmentDialog = ({
  open,
  onClose,
  adjustment,
  unread,
  rereading,
}: StockAdjustmentActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const ret = useReturnStockAdjustment();
  const [reason, setReason] = useState('');
  const title = t(`${P}.dialogs.return.title`);
  const say = (refused: RefusedPress): string => refusalWords(refused, locale, t);
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: adjustment.number },
    say,
    () => setReason(reason),
  );
  const landed =
    failure !== null && returnedByReaderSince(adjustment, failure.adjustment, readerId);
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
    adjustment,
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
  const waits = landed || awaitsReread(failure?.error, failure?.adjustment, adjustment, rereading);

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await ret.mutateAsync({
        id: adjustment.id,
        body: { version: adjustment.version, reason: reason.trim() },
      });
      sayStockAdjustmentOutcome(t, t(`${P}.returnedNotice`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, adjustment });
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
      error={waits ? null : actAlert(failure, unread, adjustment, t, say)}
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

// ── The cancel ──────────────────────────────────────────────────────────────

export const CancelStockAdjustmentDialog = ({
  open,
  onClose,
  adjustment,
  unread,
  rereading,
}: StockAdjustmentActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const cancel = useCancelStockAdjustment();
  const [reason, setReason] = useState('');
  const title = t(`${P}.dialogs.cancel.title`);
  const say = (refused: RefusedPress): string => refusalWords(refused, locale, t);
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: adjustment.number },
    say,
    () => setReason(reason),
  );
  useEffect(() => {
    if (open) return;
    // A moved version sends the reader to the page and back here: what they typed waits for them.
    if (!isStaleRefusal(failure?.error)) setReason('');
  }, [open]);
  // By the live record: a draft submitted while this is open has taken a number, and is asked why.
  const needsReason = stockAdjustmentCancelNeedsReason(adjustment);
  const required = useRequiredFields(
    needsReason
      ? [{ key: 'reason', label: t(`${P}.fields.cancelReason`), ok: reason.trim() !== '' }]
      : [],
    open,
  );
  /** A press the server never confirmed, on an adjustment that stands cancelled: it landed, or another's did. */
  const mine = adjustment.cancelledByUserId === readerId;
  const landed =
    failure !== null && adjustment.status === 'cancelled' && (mine || maybeStored(failure.error));
  useClosedWhenActGone(
    open,
    landed ? null : failure,
    adjustment,
    'cancel',
    t(`${P}.refusals.moved`),
    onClose,
  );
  useClosedWhenLanded(
    open,
    landed,
    t(`${P}.outcomes.cancelled`),
    t(`${P}.dialogs.cancel.${mine ? 'landed' : 'overtaken'}`),
    onClose,
  );
  const waits = landed || awaitsReread(failure?.error, failure?.adjustment, adjustment, rereading);

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await cancel.mutateAsync({
        id: adjustment.id,
        body: { version: adjustment.version, ...(needsReason ? { reason: reason.trim() } : {}) },
      });
      sayStockAdjustmentOutcome(t, t(`${P}.outcomes.cancelled`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, adjustment });
    }
  };

  // The dismiss says «إغلاق», so «إلغاء» never stands beside «إلغاء التسوية».
  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={title}
      required={required}
      onSave={save}
      busy={cancel.isPending || waits}
      error={waits ? null : actAlert(failure, unread, adjustment, t, say)}
      saveLabel={t(`${P}.acts.cancel`)}
      saveVariant="danger"
      dismissLabel={t('common.close')}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.dialogs.cancel.body`)}</p>
      {needsReason && (
        <ReasonField
          label={t(`${P}.fields.cancelReason`)}
          value={reason}
          onChange={setReason}
          required
          missing={required.isMissing('reason')}
        />
      )}
    </AdministrationDialogFrame>
  );
};

// ── The decision ────────────────────────────────────────────────────────────

/** What the last approval will move, a line at a time, marked where the store holds too little for it. */
const WhatWillMove = ({
  adjustment,
}: {
  adjustment: Pick<AdministrationStockAdjustmentDetailDto, 'lines'>;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const short = shortNow(adjustment);
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {t(`${P}.dialogs.decide.approving`)}
      </p>
      <ol className="space-y-3" data-adjustment-moves="">
        {adjustment.lines.map((line) => (
          <li
            key={line.lineId}
            className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800"
          >
            <p className="text-slate-800 dark:text-slate-100">
              {localized(line.itemName, locale)}{' '}
              <span
                className="whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
                dir="ltr"
              >
                {line.itemCode}
              </span>
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t(`administration.stock.kind.${line.kind}`)}
              {' · '}
              <span className="whitespace-nowrap tabular-nums">
                {formatNumber(line.qty, locale)}
                {line.unitName !== null && ` ${localized(line.unitName, locale)}`}
              </span>
            </p>
            <StockAdjustmentUnitMark line={line} />
            <StockAdjustmentShortMark there={short.get(line.lineId)} />
          </li>
        ))}
      </ol>
    </div>
  );
};

export const DecideStockAdjustmentDialog = ({
  open,
  onClose,
  adjustment,
  unread,
  rereading,
}: StockAdjustmentActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const decide = useDecideStockAdjustment();
  const [sending, press] = usePress();
  const {
    choice: decision,
    overtaken,
    choose,
  } = useChoiceOn<ApprovalDecision>(adjustment.version, sending);
  const [comment, setComment] = useState('');
  const title = t(`${P}.dialogs.decide.title`);
  const say = (refused: RefusedPress): string => {
    const words = refusalWords(refused, locale, t);
    return adjustmentNeedsAmendment(refused.error)
      ? `${words}\n${t(`${P}.dialogs.decide.amend`)}`
      : words;
  };
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: adjustment.number },
    say,
    () => setComment(comment),
  );
  /**
   * A press no answer came to, until the record moves on. A close forgets a refusal; this one may have
   * moved the stock, so the next opening waits for the same reading.
   */
  const [lost, setLost] = useState<RefusedPress | null>(null);
  const pressed = failure ?? lost;
  const landed = pressed !== null && decidedByReader(adjustment, readerId);
  /** An approval that settled the chain posted it; any other decision left the stock as it was. */
  const outcomeOf = (status: AdministrationStockAdjustmentDetailDto['status'] | undefined) =>
    t(status === 'posted' ? `${P}.outcomes.posted` : `${REQUEST}.outcomes.decided`);
  useEffect(() => {
    if (open) return;
    choose(null);
    // A moved version sends the reader to the page and back here: what they typed waits for them.
    if (landed || !(overtaken || isStaleRefusal(failure?.error))) setComment('');
  }, [open]);
  useEffect(() => {
    // Told on this opening, or read while the dialog was closed: the next one is on another version.
    if (!open && lost !== null && lost.adjustment.version !== adjustment.version) setLost(null);
  }, [open, adjustment.version]);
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
    landed ? null : pressed,
    adjustment,
    'decide',
    t(`${P}.refusals.moved`),
    onClose,
  );
  useClosedWhenLanded(
    open,
    landed,
    outcomeOf(adjustment.status),
    t(`${P}.dialogs.decide.landed`),
    onClose,
  );
  const waits =
    landed ||
    awaitsReread(failure?.error, failure?.adjustment, adjustment, rereading) ||
    awaitsReread(lost?.error, lost?.adjustment, adjustment, rereading, maybeStored);
  const alert = overtaken
    ? t(`${P}.refusals.stale`)
    : actAlert(failure, unread, adjustment, t, say);
  /** A moved version the page could not read again says so in its own words. */
  const saysUnread =
    isStaleRefusal(failure?.error) && rereadFailed(unread, failure?.adjustment, adjustment);
  const said = [
    ...(alert === null ? [] : [alert]),
    ...(unread && !saysUnread ? [t(`${P}.dialogs.decide.unread`)] : []),
  ];

  const save = (): Promise<void> =>
    press(async () => {
      if (decision === null) return;
      setFailure(null);
      setLost(null);
      try {
        const answered = await decide.mutateAsync({
          id: adjustment.id,
          body: {
            version: adjustment.version,
            decision,
            comment: comment.trim() === '' ? null : comment,
          },
        });
        sayStockAdjustmentOutcome(t, outcomeOf(answered?.status), answered);
        choose(null);
        onClose();
      } catch (error) {
        const refused = { error, adjustment };
        // A press that never left says nothing of the one before it, which is still not known.
        setLost(maybeStored(error) ? refused : lost);
        setFailure(refused);
      }
    });

  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      size="lg"
      title={title}
      required={required}
      onSave={save}
      busy={sending || waits}
      error={waits || said.length === 0 ? null : said.join('\n')}
      saveLabel={
        decision === null
          ? t(`${REQUEST}.dialogs.decide.confirm`)
          : t(rejecting ? 'common.reject' : 'common.approve')
      }
      saveVariant={rejecting ? 'danger' : 'primary'}
      saveDisabled={unread}
    >
      <dl className="grid gap-x-6 sm:grid-cols-2" data-adjustment-decide-sum="">
        <Fact
          label={t(`${P}.fields.warehouse`)}
          value={localized(adjustment.warehouse.name, locale)}
          auto
          wide
        />
      </dl>
      <DecideFields
        decision={decision}
        onDecision={choose}
        comment={comment}
        onComment={setComment}
        required={required}
      >
        {decision === 'approved' && <WhatWillMove adjustment={adjustment} />}
        {rejecting && (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {t(`${P}.dialogs.decide.rejecting`)}
          </p>
        )}
      </DecideFields>
    </AdministrationDialogFrame>
  );
};
