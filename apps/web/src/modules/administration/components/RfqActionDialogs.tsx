// An RFQ's acts, each a dialog on its record (P3 plan §9.4): the issue, the bidding's close and the
// cancel. Written after the purchase request's (`PurchaseRequestActionDialogs.tsx`): each is opened
// by a button the record drew from the server's `availableActions`, so nothing here asks who may
// act; each is handed the LIVE record, so a press after a re-read carries the version the RFQ now
// has; a refusal stays in the dialog, in the reader's words; and a dialog whose act is gone closes,
// saying so (`act-dialogs.ts`).
//
// A REFUSAL IS WORDED FROM THE RECORD IT WAS MADE ON, which the dialog keeps beside it. It names a
// line, a source or a supplier by its index in what the server judged, and the live record may have
// moved under the open dialog since: its index would then name another item, one with nothing wrong.
//
// THE ISSUE CHECKS NOTHING HERE: the server names everything the draft still lacks at once, and the
// dialog says it. It may refuse twice — first what is missing, then, once that is mended, an item or
// a supplier retired since — so the dialog stays open each time. A line is named by its item, and a
// bad source by its purchase request's number too: the record numbers no line.
//
// THE ISSUE AND THE CLOSE SAY WHAT THE POLICY ASKS (P3.W2; P3 plan §9.4), and the close how many
// quotations are valid: for information, so neither ever holds a confirm back. The record carries
// neither figure and the signal of a saved policy reaches only who may read it, so both are read again
// each time a dialog opens. A read that failed says that it did, over the figures it held too.
//
// EVERY WRITE MAY ANSWER 204 with no body, to a caller who may act on RFQs and not read them. The
// dialog then closes with the outcome said and, under it, that the RFQ is out of reach; nothing is
// read from the answer. The two are a toast's title and its description, never one title: the title
// is cut to one line.
import { useEffect, useState } from 'react';
import { type AdministrationRfqDetailDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatNumber, localized } from '../../../shared/lib/format';
import { Field, Textarea } from '../../../shared/ui/form';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  useCancelRfq,
  useCloseRfqBidding,
  useIssueRfq,
  useRfqComparison,
} from '../api/rfqs-queries';
import { REASON_MAX } from '../lib/purchase-request-form';
import { minimumsDiffer, rfqNeedsReason, smallestMinimum } from '../lib/rfq-view';
import { isStaleRefusal, rfqRefusalAlert } from '../lib/refusals';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { isolatedLabel } from './PurchaseRequestAttachments';
import {
  alertOf,
  awaitsReread,
  rereadFailed,
  sayGoneOrDone,
  useClosedWhenActGone,
  useRefusedPress,
} from './act-dialogs';

const P = 'administration.rfqs';

type Translate = ReturnType<typeof useT>;

interface RfqActDialogProps {
  open: boolean;
  onClose: () => void;
  /** The record as it is now — re-read after a stale press, so the next one carries its version. */
  rfq: AdministrationRfqDetailDto;
  /** The record's last read failed: a moved version is not said to be on the page. */
  unread: boolean;
  /** The record is being read: what the page shows of a moved version is not known yet. */
  rereading: boolean;
}

/** A refused press: what refused it, and the record it was made on. */
interface RefusedPress {
  error: unknown;
  rfq: Pick<AdministrationRfqDetailDto, 'invitedSuppliers' | 'lines' | 'version'>;
}

/**
 * The alert's sentence for a refused press, or nothing before one. `unread` says that the page still
 * shows what was refused, its re-read having failed (`rereadFailed`).
 */
export const rfqAlert = (
  failure: RefusedPress | null,
  unread: boolean,
  locale: Locale,
  t: Translate,
): string | null => {
  if (failure === null) return null;
  const { error: refused, rfq } = failure;
  return alertOf(refused, t(`${P}.refusals.${unread ? 'staleUnread' : 'stale'}`), (error) =>
    rfqRefusalAlert(error, locale, t, {
      supplierName: (index) => {
        const supplier = rfq.invitedSuppliers[index];
        return supplier === undefined ? undefined : localized(supplier.name, locale);
      },
      itemName: (index) => {
        const line = rfq.lines[index];
        return line === undefined ? undefined : isolatedLabel(localized(line.itemName, locale));
      },
      requestNumber: (index, source) => {
        const number = rfq.lines[index]?.sources[source]?.purchaseRequestNumber ?? null;
        return number === null ? undefined : isolatedLabel(number);
      },
    }),
  );
};

/** Says an act's outcome — and, on a 204 (`answered` undefined), that the RFQ is out of reach now. */
export const sayRfqOutcome = (t: Translate, outcome: string, answered: unknown): void => {
  if (answered === undefined) toast.success(outcome, t(`${P}.outcomes.gone`));
  else toast.success(outcome);
};

// ── What the policy asks (P3 plan §9.4; P3.W2) ──────────────────────────────

/** Which sentence says that the figures could not be read, and that the act is still possible. */
const UNREAD = {
  issue: `${P}.dialogs.issue.minimumUnread`,
  closeBidding: `${P}.dialogs.closeBidding.countsUnread`,
} as const;

/**
 * The policy's smallest minimum, whose bands may ask others, and before a close how many quotations are
 * valid and how many were recorded where that differs. Drawn with the dialog's body, which exists only
 * while it is open, so each opening reads them again. It offers no retry: that would take the dialog's
 * opening focus, and opening it again reads again.
 */
const PolicyFigures = ({
  rfqId,
  act,
}: {
  rfqId: string;
  act: keyof typeof UNREAD;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data, error, isFetching } = useRfqComparison(rfqId, true, { refetchOnMount: 'always' });
  const said = (): string => {
    if (error !== null && !isFetching) return t(UNREAD[act]);
    if (data === undefined) return t('common.loading');
    const { quotationBands: bands, validQuotations: valid, quotations } = data;
    // The RFQ ended meanwhile, so nothing is asked of it: the press says so.
    if (bands === null || valid === null) return '';
    const minimum = t(
      minimumsDiffer(bands) ? `${P}.dialogs.minimumVaries` : `${P}.dialogs.minimum`,
      {
        count: formatNumber(smallestMinimum(bands), locale),
      },
    );
    if (act === 'issue') return minimum;
    return [
      minimum,
      t(`${P}.dialogs.closeBidding.valid`, { count: formatNumber(valid, locale) }),
      ...(quotations.length === valid
        ? []
        : [
            t(`${P}.dialogs.closeBidding.recorded`, {
              count: formatNumber(quotations.length, locale),
            }),
          ]),
    ].join(' ');
  };
  return (
    <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
      {said()}
    </p>
  );
};

/** What names the RFQ in a toast: its number, or a draft's subject; null for a draft with neither. */
export const rfqNamed = ({
  number,
  subject,
}: Pick<AdministrationRfqDetailDto, 'number' | 'subject'>): string | null =>
  number ?? (subject === null ? null : isolatedLabel(subject));

// ── The issue (P3 plan §4.2, §9.4) ──────────────────────────────────────────

export const IssueRfqDialog = ({
  open,
  onClose,
  rfq,
  unread,
  rereading,
}: RfqActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const issue = useIssueRfq();
  const title = t(`${P}.dialogs.issue.title`);
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: rfqNamed(rfq) },
    (refused) => rfqAlert(refused, false, locale, t),
  );
  const required = useRequiredFields([], open);
  useClosedWhenActGone(
    open,
    failure,
    rfq,
    'issue',
    t(`${P}.refusals.moved`),
    onClose,
    sayGoneOrDone,
  );
  const waits = awaitsReread(failure?.error, failure?.rfq, rfq, rereading);

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await issue.mutateAsync({ id: rfq.id, body: { version: rfq.version } });
      sayRfqOutcome(t, t(`${P}.outcomes.issued`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, rfq });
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
      error={waits ? null : rfqAlert(failure, rereadFailed(unread, failure?.rfq, rfq), locale, t)}
      saveLabel={t(`${P}.dialogs.issue.confirm`)}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {t(`${P}.dialogs.issue.body`, {
          count: formatNumber(rfq.invitedSuppliers.length, locale),
        })}
      </p>
      <PolicyFigures rfqId={rfq.id} act="issue" />
    </AdministrationDialogFrame>
  );
};

// ── The bidding's close (P3 plan §4.2, §9.4) ────────────────────────────────

export const CloseRfqBiddingDialog = ({
  open,
  onClose,
  rfq,
  unread,
  rereading,
}: RfqActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const closeBidding = useCloseRfqBidding();
  const title = t(`${P}.dialogs.closeBidding.title`);
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: rfq.number },
    (refused) => rfqAlert(refused, false, locale, t),
  );
  const required = useRequiredFields([], open);
  useClosedWhenActGone(
    open,
    failure,
    rfq,
    'closeBidding',
    t(`${P}.refusals.moved`),
    onClose,
    sayGoneOrDone,
  );
  const waits = awaitsReread(failure?.error, failure?.rfq, rfq, rereading);

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await closeBidding.mutateAsync({
        id: rfq.id,
        body: { version: rfq.version },
      });
      sayRfqOutcome(t, t(`${P}.outcomes.biddingClosed`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, rfq });
    }
  };

  // The dismiss keeps «إلغاء»: «إغلاق» would stand beside «إغلاق باب تقديم العروض».
  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={title}
      required={required}
      onSave={save}
      busy={closeBidding.isPending || waits}
      error={waits ? null : rfqAlert(failure, rereadFailed(unread, failure?.rfq, rfq), locale, t)}
      saveLabel={t(`${P}.acts.closeBidding`)}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {t(`${P}.dialogs.closeBidding.body`)}
      </p>
      <PolicyFigures rfqId={rfq.id} act="closeBidding" />
    </AdministrationDialogFrame>
  );
};

// ── The cancel (P3 plan §4.2, §7.1) ─────────────────────────────────────────

export const CancelRfqDialog = ({
  open,
  onClose,
  rfq,
  unread,
  rereading,
}: RfqActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const cancel = useCancelRfq();
  const [reason, setReason] = useState('');
  const title = t(`${P}.dialogs.cancel.title`);
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: rfqNamed(rfq) },
    (refused) => rfqAlert(refused, false, locale, t),
    () => setReason(reason),
  );
  useEffect(() => {
    if (open) return;
    // A moved version sends the reader to the page and back here: what they typed waits for them.
    if (!isStaleRefusal(failure?.error)) setReason('');
  }, [open]);
  // By the live record's status: a draft issued by somebody else while this is open asks a reason
  // from the re-read on.
  const needsReason = rfqNeedsReason(rfq.status);
  const required = useRequiredFields(
    needsReason
      ? [{ key: 'reason', label: t(`${P}.fields.cancelReason`), ok: reason.trim() !== '' }]
      : [],
    open,
  );
  useClosedWhenActGone(
    open,
    failure,
    rfq,
    'cancel',
    t(`${P}.refusals.moved`),
    onClose,
    sayGoneOrDone,
  );
  const waits = awaitsReread(failure?.error, failure?.rfq, rfq, rereading);

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await cancel.mutateAsync({
        id: rfq.id,
        body: { version: rfq.version, ...(needsReason ? { reason: reason.trim() } : {}) },
      });
      sayRfqOutcome(t, t(`${P}.outcomes.cancelled`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, rfq });
    }
  };

  // The dismiss says «إغلاق», so «إلغاء» never stands beside «إلغاء طلب العروض».
  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={title}
      required={required}
      onSave={save}
      busy={cancel.isPending || waits}
      error={waits ? null : rfqAlert(failure, rereadFailed(unread, failure?.rfq, rfq), locale, t)}
      saveLabel={t(`${P}.acts.cancel`)}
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
