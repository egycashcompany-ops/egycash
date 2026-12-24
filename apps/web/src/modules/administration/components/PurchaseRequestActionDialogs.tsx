// A purchase request's acts, each a dialog on its record (P2 plan §9.2 rule 1, §9.5): the
// submission, the decision with OD-17's cuts, the return for amendment, and the cancel — which is
// also the requester's own withdrawal. Each is opened by a button the record drew from the
// server's `availableActions`, so nothing here asks who may act: the server said so, and decides
// again on the press. Each is handed the LIVE record, so a press after a re-read carries the
// version the request now has.
//
// A REFUSAL stays in the dialog, in the reader's words: the code's sentence, or each detail's own
// (`lib/refusals.ts`) — the chain's three problems with their remedies, a line's problem with its
// line's number, a withdrawal after the first decision. A refusal that says the request has moved
// on — a newer version, or a status that no longer takes the act — re-reads the record (the write
// hooks), and the dialog stays open with what was typed, its next press against the request as it
// now shows. Refused for a moved version it says nothing, and its confirm waits, until that re-read
// answers; one that failed is said as such, never that the page shows the request as it now is. The
// reader is sent to the page and back, so the reason or the comment typed is still there when the
// dialog opens again; a decision and its cuts are chosen anew, on the request as it then stands.
// Once that re-read shows the act no longer listed enabled — a race lost to a cancel or to the
// settling decision — there is nothing left to press: the dialog closes and says so, as a 204 closes
// its dialog with the outcome said, over the record that now shows where the request stands, rather
// than holding a confirm the frame disables for one state only (`nothingLeft`). What each press sends
// is built in `lib/purchase-request-form.ts`, where a spec holds it to the contracts.
//
// A DECISION OR A RETURN MAY ANSWER 204 with no body: the caller may act on the request but not
// read it (design §22, P2.4 built). The dialog then closes with the outcome said and, under it, that
// the request is out of reach — a toast's title and its description, never one title: the title is
// cut to one line. Nothing is read from the answer, and the record's own re-read shows the rest.
//
// WHAT EVERY ACT'S DIALOG SHARES — a refusal said in the dialog, the wait for the re-read, and the
// dialog closed once its act is gone — is `components/act-dialogs.ts`, for the RFQ's dialogs too
// (P3.W1).
import { Fragment, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  PO_COUNTS_AS_ORDERED,
  type AdministrationPurchaseRequestDetailDto,
  type ApprovalDecision,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { formatNumber, localized } from '../../../shared/lib/format';
import { Field, Input, Textarea } from '../../../shared/ui/form';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  useCancelPurchaseRequest,
  useDecidePurchaseRequest,
  useReturnPurchaseRequest,
  useSubmitPurchaseRequest,
} from '../api/purchase-requests-queries';
import {
  REASON_MAX,
  cancelBody,
  cutProblem,
  cutsLeaveNothing,
  decisionBody,
  leftAfterCut,
  returnBody,
  submitBody,
} from '../lib/purchase-request-form';
import { cancelGoneFor, cancelNeedsReason, remainingQty } from '../lib/purchase-request-view';
import {
  isStaleRefusal,
  orderedNumbers,
  orderedSentence,
  requestRefusalAlert,
  requestRefusalAt,
  requestRefusalSentences,
  requestRefusalWords,
  type RefusalSentence,
} from '../lib/refusals';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { isolatedLabel } from './PurchaseRequestAttachments';
import { alertOf, awaitsReread, rereadFailed, useClosedWhenActGone } from './act-dialogs';

const P = 'administration.purchaseRequests';

type Translate = ReturnType<typeof useT>;

interface ActDialogProps {
  open: boolean;
  onClose: () => void;
  /** The record as it is now — re-read after a stale press, so the next one carries its version. */
  request: AdministrationPurchaseRequestDetailDto;
  /** The record's last read failed: a moved version is not said to be on the page. */
  unread: boolean;
  /** The record is being read: what the page shows of a moved version is not known yet. */
  rereading: boolean;
}

/** A refused press: what refused it, and the record it was made on. */
interface RefusedPress {
  error: unknown;
  request: Pick<AdministrationPurchaseRequestDetailDto, 'version'>;
}

/**
 * What a press refused for a moved version says: whether the page shows the request as it now is, or,
 * its re-read having failed (`rereadFailed`), still as it was.
 */
const staleWords = (unread: boolean, t: Translate): string =>
  t(`${P}.refusals.${unread ? 'staleUnread' : 'stale'}`);

/** The alert's sentence for a refused press, or nothing before one. */
const requestAlert = (
  failure: RefusedPress | null,
  unread: boolean,
  locale: Locale,
  t: Translate,
  shown?: (place: { line: number } | { cut: number }) => boolean,
): string | null =>
  alertOf(failure?.error ?? null, staleWords(unread, t), (error) =>
    requestRefusalAlert(error, locale, t, shown),
  );

/**
 * The cancel's refusal as the alert draws it (P3 plan §9.4): each sentence in its own words, and an
 * RFQ it names by the number it carries, whole and left to right — a link to the RFQ for a reader
 * who may open one, in the alert's own red. The orders it names (P4.W1) are drawn the same way and
 * link nowhere: the refusal says their numbers alone, and names some the reader may not open. The
 * sentence is cut at each number; one that does not hold it stays as it is written.
 */
export const RefusalSentences = ({
  sentences,
}: {
  sentences: readonly RefusalSentence[];
}): JSX.Element => {
  const can = useCan();
  const mayOpen = can('administrationRfq.view');
  return (
    <>
      {sentences.map(({ text, rfq, orders = [] }, index) => {
        let rest = text;
        const parts: JSX.Element[] = [];
        for (const named of rfq === undefined ? orders : [rfq.number]) {
          const at = rest.indexOf(named);
          if (at === -1) continue;
          const number = (
            <span dir="ltr" className="whitespace-nowrap font-mono">
              {named}
            </span>
          );
          parts.push(
            <Fragment key={named}>
              {rest.slice(0, at)}
              {rfq !== undefined && mayOpen ? (
                <Link to={`/administration/rfqs/${rfq.id}`} className="font-medium underline">
                  {number}
                </Link>
              ) : (
                number
              )}
            </Fragment>,
          );
          rest = rest.slice(at + named.length);
        }
        return (
          <Fragment key={text}>
            {index > 0 && ' '}
            {parts}
            {rest}
          </Fragment>
        );
      })}
    </>
  );
};

/**
 * Says a decision's or a return's outcome — and, on a 204 (`answered` undefined), that the request is
 * out of the reader's reach now; nothing is read from the answer.
 */
export const sayRequestOutcome = (t: Translate, outcome: string, answered: unknown): void => {
  if (answered === undefined) toast.success(outcome, t(`${P}.outcomes.gone`));
  else toast.success(outcome);
};

// ── The submission (design §5.4 row 2) ─────────────────────────────────────

export const SubmitPurchaseRequestDialog = ({
  open,
  onClose,
  request,
  unread,
  rereading,
}: ActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const submit = useSubmitPurchaseRequest();
  const [failure, setFailure] = useState<RefusedPress | null>(null);
  useEffect(() => {
    if (open) setFailure(null);
  }, [open]);
  const required = useRequiredFields([], open);
  useClosedWhenActGone(open, failure, request, 'submit', t(`${P}.refusals.moved`), onClose);
  const waits = awaitsReread(failure?.error, failure?.request, request, rereading);

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      await submit.mutateAsync({ id: request.id, body: submitBody(request) });
      toast.success(t(`${P}.outcomes.submitted`));
      onClose();
    } catch (error) {
      setFailure({ error, request });
    }
  };

  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={t(`${P}.dialogs.submit.title`)}
      required={required}
      onSave={save}
      busy={submit.isPending || waits}
      error={
        waits
          ? null
          : requestAlert(failure, rereadFailed(unread, failure?.request, request), locale, t)
      }
      saveLabel={t(`${P}.dialogs.submit.confirm`)}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {t(`${P}.dialogs.submit.body`, { count: formatNumber(request.lines.length, locale) })}
      </p>
    </AdministrationDialogFrame>
  );
};

// ── The decision (design §5.4 rows 3 and 4; OD-17 (ii)) ────────────────────

export const DecidePurchaseRequestDialog = ({
  open,
  onClose,
  request,
  unread,
  rereading,
}: ActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const decide = useDecidePurchaseRequest();
  const [decision, setDecision] = useState<ApprovalDecision | null>(null);
  const [comment, setComment] = useState('');
  /** What each line is lowered by, as typed, by line id. */
  const [cuts, setCuts] = useState<Record<string, string>>({});
  /** The lines the refused press cut, in the order sent: a cut's refusal names its index there. */
  const [sentCuts, setSentCuts] = useState<string[]>([]);
  const [failure, setFailure] = useState<RefusedPress | null>(null);
  useEffect(() => {
    if (!open) return;
    setDecision(null);
    // A moved version sends the reader to the page and back here: what they typed waits for them.
    if (!isStaleRefusal(failure?.error)) setComment('');
    setCuts({});
    setSentCuts([]);
    setFailure(null);
  }, [open]);

  const rejecting = decision === 'rejected';
  const approving = decision === 'approved';
  const required = useRequiredFields(
    [
      { key: 'decision', label: t(`${P}.dialogs.decide.decision`), ok: decision !== null },
      ...(rejecting
        ? [{ key: 'comment', label: t(`${P}.fields.rejectionReason`), ok: comment.trim() !== '' }]
        : []),
    ],
    open,
  );
  useClosedWhenActGone(open, failure, request, 'decide', t(`${P}.refusals.moved`), onClose);
  const waits = awaitsReread(failure?.error, failure?.request, request, rereading);
  const nothingLeft = approving && cutsLeaveNothing(request.lines, cuts);
  const words = requestRefusalWords(failure?.error);
  const serverCutWord = (lineId: string): string | undefined => {
    const index = sentCuts.indexOf(lineId);
    const key = index === -1 ? undefined : requestRefusalAt(words, { cut: index });
    return key === undefined ? undefined : t(key);
  };

  const save = async (): Promise<void> => {
    if (decision === null) return;
    // Null while a cut is out of its line's bounds: the box beside it already says so.
    const body = decisionBody(decision, comment, request, cuts);
    if (body === null) return;
    setFailure(null);
    setSentCuts((body.cuts ?? []).map((cut) => cut.lineId));
    try {
      const answered = await decide.mutateAsync({ id: request.id, body });
      sayRequestOutcome(t, t(`${P}.outcomes.decided`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, request });
    }
  };

  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      size="lg"
      title={t(`${P}.dialogs.decide.title`)}
      required={required}
      onSave={save}
      busy={decide.isPending || waits}
      error={
        waits
          ? null
          : requestAlert(
              failure,
              rereadFailed(unread, failure?.request, request),
              locale,
              t,
              (place) => 'cut' in place && approving,
            )
      }
      saveLabel={
        decision === null
          ? t(`${P}.dialogs.decide.confirm`)
          : t(rejecting ? 'common.reject' : 'common.approve')
      }
      saveVariant={rejecting ? 'danger' : 'primary'}
      saveDisabled={nothingLeft}
    >
      <Field
        label={t(`${P}.dialogs.decide.decision`)}
        required
        missing={required.isMissing('decision')}
      >
        {/* A choice of one of two, as IT's segmented choice writes it. */}
        <div
          role="radiogroup"
          aria-label={t(`${P}.dialogs.decide.decision`)}
          className="inline-flex overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700"
        >
          {(['approved', 'rejected'] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              role="radio"
              aria-checked={decision === choice}
              data-decision={choice}
              onClick={() => setDecision(choice)}
              className={`px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
                decision === choice
                  ? 'bg-brand-600 text-white dark:bg-brand-500'
                  : 'bg-white text-slate-700 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {t(choice === 'approved' ? 'common.approve' : 'common.reject')}
            </button>
          ))}
        </div>
      </Field>

      {approving && request.lines.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            {t(`${P}.dialogs.decide.cutsTitle`)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t(`${P}.dialogs.decide.cutsHint`)}
          </p>
          <ol className="space-y-3">
            {request.lines.map((line) => {
              const typed = cuts[line.lineId] ?? '';
              const problem = cutProblem(line, typed);
              const unit = line.unitName === null ? '' : localized(line.unitName, locale);
              return (
                <li
                  key={line.lineId}
                  data-cut-line={line.lineId}
                  className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800 sm:flex-row sm:items-start"
                >
                  <div className="min-w-0 flex-1 text-sm">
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
                      {t(`${P}.dialogs.decide.remaining`, {
                        qty: formatNumber(remainingQty(line), locale),
                        unit,
                      })}
                    </p>
                  </div>
                  <Field
                    label={t(`${P}.dialogs.decide.reduceBy`)}
                    className="sm:w-32"
                    hint={t(`${P}.dialogs.decide.leaves`, {
                      qty: formatNumber(leftAfterCut(line, typed), locale),
                    })}
                    error={
                      problem === 'tooLarge'
                        ? t(`${P}.refusals.cutTooLarge`)
                        : serverCutWord(line.lineId)
                    }
                  >
                    <Input
                      rule="integer"
                      dir="ltr"
                      // Every line's box shares the label «Reduce by»: the item names which one.
                      aria-label={`${t(`${P}.dialogs.decide.reduceBy`)} — ${localized(line.itemName, locale)}`}
                      value={typed}
                      placeholder="0"
                      onChange={(e) =>
                        setCuts((prev) => ({ ...prev, [line.lineId]: e.target.value }))
                      }
                    />
                  </Field>
                </li>
              );
            })}
          </ol>
          {nothingLeft && (
            <p
              role="status"
              className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
            >
              {t(`${P}.refusals.nothingLeft`)}
            </p>
          )}
        </div>
      )}

      <Field
        label={t(rejecting ? `${P}.fields.rejectionReason` : `${P}.dialogs.decide.comment`)}
        required={rejecting}
        missing={required.isMissing('comment')}
      >
        <Textarea
          dir="auto"
          rows={3}
          maxLength={REASON_MAX}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </Field>
    </AdministrationDialogFrame>
  );
};

// ── The return for amendment (design §5.4 row 5; OD-72 B) ──────────────────

export const ReturnPurchaseRequestDialog = ({
  open,
  onClose,
  request,
  unread,
  rereading,
}: ActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const ret = useReturnPurchaseRequest();
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<RefusedPress | null>(null);
  useEffect(() => {
    if (!open) return;
    // A moved version sends the reader to the page and back here: what they typed waits for them.
    if (!isStaleRefusal(failure?.error)) setReason('');
    setFailure(null);
  }, [open]);
  const required = useRequiredFields(
    [{ key: 'reason', label: t(`${P}.fields.returnReason`), ok: reason.trim() !== '' }],
    open,
  );
  useClosedWhenActGone(open, failure, request, 'return', t(`${P}.refusals.moved`), onClose);
  const waits = awaitsReread(failure?.error, failure?.request, request, rereading);

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await ret.mutateAsync({
        id: request.id,
        body: returnBody(request, reason),
      });
      sayRequestOutcome(t, t(`${P}.outcomes.returned`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, request });
    }
  };

  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={t(`${P}.dialogs.return.title`)}
      required={required}
      onSave={save}
      busy={ret.isPending || waits}
      error={
        waits
          ? null
          : requestAlert(failure, rereadFailed(unread, failure?.request, request), locale, t)
      }
      saveLabel={t(`${P}.dialogs.return.confirm`)}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.dialogs.return.body`)}</p>
      <Field label={t(`${P}.fields.returnReason`)} required missing={required.isMissing('reason')}>
        <Textarea
          dir="auto"
          rows={3}
          maxLength={REASON_MAX}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
    </AdministrationDialogFrame>
  );
};

// ── The cancel and the requester's withdrawal (design §5.4 rows 6–8; P2 plan §7.4) ──

export const CancelPurchaseRequestDialog = ({
  open,
  onClose,
  request,
  unread,
  rereading,
  act,
}: ActDialogProps & {
  /** The act the record's button named: a `.cancel` holder's cancel, or the requester's own. */
  act: 'cancel' | 'withdraw';
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const cancel = useCancelPurchaseRequest();
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<RefusedPress | null>(null);
  useEffect(() => {
    if (!open) return;
    // A moved version sends the reader to the page and back here: what they typed waits for them.
    if (!isStaleRefusal(failure?.error)) setReason('');
    setFailure(null);
  }, [open]);
  // A draft that never took a number ends with no reason; every other request asks one.
  const needsReason = cancelNeedsReason(request);
  const required = useRequiredFields(
    needsReason
      ? [{ key: 'reason', label: t(`${P}.fields.cancelReason`), ok: reason.trim() !== '' }]
      : [],
    open,
  );
  // Which orders hold it: those the refusal named, or else those of the re-read record that count.
  const goneFor = (): string => {
    if (cancelGoneFor(request, act) === 'moved') return t(`${P}.refusals.moved`);
    const refused = orderedNumbers(failure?.error);
    const listed = request.orders.flatMap(({ number, status }) =>
      number !== null && PO_COUNTS_AS_ORDERED[status] ? [number] : [],
    );
    // A toast's words are plain text, so each number is isolated in them.
    const numbers = (refused.length > 0 ? refused : listed).map(isolatedLabel);
    return orderedSentence(numbers, locale, t).text;
  };
  const gone = goneFor();
  useClosedWhenActGone(open, failure, request, act, gone, onClose);
  const waits = awaitsReread(failure?.error, failure?.request, request, rereading);
  // The sentences, so the alert can draw the RFQs they name.
  const refusal = waits
    ? null
    : alertOf<RefusalSentence[]>(
        failure?.error ?? null,
        [{ text: staleWords(rereadFailed(unread, failure?.request, request), t) }],
        (error) => requestRefusalSentences(error, locale, t),
      );

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      await cancel.mutateAsync({ id: request.id, body: cancelBody(request, reason) });
      toast.success(t(act === 'cancel' ? `${P}.outcomes.cancelled` : `${P}.outcomes.withdrawn`));
      onClose();
    } catch (error) {
      setFailure({ error, request });
    }
  };

  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={t(act === 'cancel' ? `${P}.dialogs.cancel.title` : `${P}.dialogs.withdraw.title`)}
      required={required}
      onSave={save}
      busy={cancel.isPending || waits}
      error={refusal === null ? null : refusal.map((sentence) => sentence.text).join(' ')}
      errorContent={refusal === null ? undefined : <RefusalSentences sentences={refusal} />}
      saveLabel={t(`${P}.acts.${act}`)}
      saveVariant="danger"
      dismissLabel={t('common.close')}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.dialogs.cancel.body`)}</p>
      {needsReason && (
        <Field
          label={t(`${P}.fields.cancelReason`)}
          required
          missing={required.isMissing('reason')}
        >
          <Textarea
            dir="auto"
            rows={3}
            maxLength={REASON_MAX}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      )}
    </AdministrationDialogFrame>
  );
};
