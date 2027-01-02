// A stock issue's two acts that are dialogs on its record (P6 plan §6.6, §9.4): the posting (P6.W5a) and the
// cancel (P6.W3a). Written after the stock return's (`StockReturnActionDialogs.tsx`) and the goods receipt's
// (`GoodsReceiptActionDialogs.tsx`), and on what every document's acts share (`act-dialogs.ts`): each is opened
// by a button the record drew from the server's `availableActions` and handed the LIVE record, so a press
// after a re-read carries the version it now has.
//
// THE POSTING TAKES STOCK OFF, and no act puts it back: what comes back is another document's. So its dialog
// says that first, then from which store, on which request and to whom, and how much, line by line. No cost is
// named (OD-37 A).
//   • WHEN IT IS SENT, SENT AGAIN, WAITED FOR AND HELD is every posting's rule (`use-posting.ts`). One held and
//     still listed says its own reason; one listed no more, that the issue moved on.
//   • WHAT IT WOULD BE REFUSED FOR is marked under each line, as on the record, and holds no press: the server
//     has the last figures, and says them by the item. Another draft of the request is told of, for it may
//     give out the same goods.
//   • THE RECIPIENT is read again in the employees' records: where they stand there no more, the server finds
//     nothing, and the dialog says of whom.
//
// THE CANCEL asks for no reason: a draft moved nothing, and the server takes none. It stays open to a draft
// whose request takes no issue any more: it is what such a draft is left with.
//
// Both are pressed on a draft, which has no number: a refusal told after its dialog closed names the issue by
// its request. One request may have several drafts, and the request's number is still what its reader knows it
// by.
//
// A WRITE MAY ANSWER 204 with no body, to a caller who may write issues and not read them: the outcome is said
// and, under it, that the issue is out of reach.
import { ErrorCodes, type AdministrationStockIssueDetailDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useCancelStockIssue, usePostStockIssue } from '../api/stock-issues-queries';
import { type ReceiptLineMark } from '../lib/goods-receipt-view';
import { quantitiesByUnit } from '../lib/opening-balance-view';
import { actOf } from '../lib/purchase-request-view';
import { maybeStored } from '../lib/refusals';
import { issueRefusalAlert } from '../lib/stock-issue-refusals';
import { overLeftMark, shortMarks } from '../lib/stock-issue-view';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { isolatedLabel } from './DocumentAttachments';
import { Fact } from './DocumentFacts';
import { StockIssueNotes } from './StockIssueNotes';
import { StockMoves } from './StockMoves';
import {
  alertOf,
  awaitsReread,
  rereadFailed,
  useClosedWhenActGone,
  useClosedWhenLanded,
  useRefusedPress,
} from './act-dialogs';
import { usePosting } from './use-posting';

const P = 'administration.stockIssues';
/** What every stock document says alike is said in the adjustment's words, and a posting in the opening's. */
const STOCK = 'administration.stockAdjustments';
const POSTING = 'administration.openingBalances.dialogs.post';
/** A sentence of a dialog, over what it is about. */
const SENTENCE = 'text-sm text-slate-600 dark:text-slate-300';

type Translate = ReturnType<typeof useT>;

export interface StockIssueActDialogProps {
  open: boolean;
  onClose: () => void;
  /** The record as it is now: re-read after a stale press, so the next one carries its version. */
  issue: AdministrationStockIssueDetailDto;
  /** The record's last read failed: a moved version is not said to be on the page. */
  unread: boolean;
  /** The record is being read: what the page shows of a moved version is not known yet. */
  rereading: boolean;
}

/** A refused press: what refused it, and the record it was made on, whose lines the refusal numbers. */
interface RefusedPress {
  error: unknown;
  issue: Pick<AdministrationStockIssueDetailDto, 'lines' | 'version'>;
}

/** Says a write's outcome and, on a 204 (`answered` undefined), that the issue is out of reach now. */
export const sayStockIssueOutcome = (t: Translate, outcome: string, answered: unknown): void => {
  if (answered === undefined) toast.success(outcome, t(`${P}.outcomes.gone`));
  else toast.success(outcome);
};

/** What names the issue once its dialog or its form is gone: its number, or its request's. */
export const nameOfStockIssue = ({
  number,
  materialRequestNumber,
}: Pick<AdministrationStockIssueDetailDto, 'materialRequestNumber' | 'number'>): string =>
  number ?? isolatedLabel(materialRequestNumber);

/** What the posting would refuse a draft's line for, in amber under the figure that says it. */
export const StockIssueLineMark = ({
  mark,
}: {
  mark: ReceiptLineMark | null | undefined;
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (mark == null) return null;
  const { key, qty } = mark;
  return (
    <span
      role="note"
      data-issue-mark=""
      className="block text-xs text-amber-700 dark:text-amber-400"
    >
      {t(key, qty === undefined ? {} : { qty: formatNumber(qty, locale) })}
    </span>
  );
};

// ── The posting ─────────────────────────────────────────────────────────────

export const PostStockIssueDialog = ({
  open,
  onClose,
  issue,
  unread,
  rereading,
}: StockIssueActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const posting = usePostStockIssue();
  /** All that was named, each line by its item. */
  const say = ({ error, issue: { lines } }: RefusedPress): string =>
    error instanceof ApiError && error.code === ErrorCodes.NOT_FOUND
      ? t(`${P}.dialogs.post.notFound`)
      : issueRefusalAlert(error, locale, t, {
          itemName: (index) => {
            const line = lines[index];
            return line === undefined ? undefined : isolatedLabel(localized(line.itemName, locale));
          },
        });
  const frame = usePosting<RefusedPress>({ open, onClose, unread, rereading }, issue, {
    words: P,
    name: nameOfStockIssue(issue),
    saysReason: true,
    refused: (error) => ({ error, issue }),
    madeOn: (refused) => refused.issue,
    say,
    send: posting.mutateAsync,
    sayOutcome: (outcome, answered) => sayStockIssueOutcome(t, outcome, answered),
  });

  const { lines, recipient, warehouse } = issue;
  const short = shortMarks(lines);
  return (
    <AdministrationDialogFrame {...frame}>
      <p className={SENTENCE}>
        {t(lines.length === 0 ? `${P}.noLines` : `${P}.dialogs.post.body`)}
      </p>
      {/* That the request takes no issue is what holds the press, and is said under it once. */}
      <StockIssueNotes apart issuable={null} otherDrafts={issue.otherDrafts} />
      <dl className="grid gap-x-6 sm:grid-cols-2" data-issue-post-sum="">
        <Fact
          label={t(`${STOCK}.fields.warehouse`)}
          value={localized(warehouse.name, locale)}
          auto
        />
        <Fact label={t(`${STOCK}.fields.warehouseCode`)} value={warehouse.code} mono />
        <Fact label={t(`${P}.fields.request`)} value={issue.materialRequestNumber} mono wide />
        <Fact label={t(`${P}.fields.recipient`)} value={issue.recipientName} auto />
        <Fact
          label={t('administration.purchaseRequests.fields.employeeCode')}
          value={recipient.employeeCode}
          mono
        />
        {lines.length > 0 && (
          <>
            <Fact label={t(`${POSTING}.items`)} value={formatNumber(lines.length, locale)} />
            <Fact
              label={t(`${POSTING}.totals`)}
              value={quantitiesByUnit(lines)
                .map(({ qty, unitName }) =>
                  isolatedLabel(
                    unitName === null
                      ? formatNumber(qty, locale)
                      : `${formatNumber(qty, locale)} ${localized(unitName, locale)}`,
                  ),
                )
                .join(' · ')}
              wide
            />
          </>
        )}
      </dl>
      {lines.length > 0 && (
        <StockMoves
          of="issue"
          lines={lines}
          markOf={(line) => (
            <>
              <StockIssueLineMark mark={overLeftMark(line, issue.issuable)} />
              <StockIssueLineMark mark={short.get(line.lineId)} />
            </>
          )}
        />
      )}
    </AdministrationDialogFrame>
  );
};

// ── The cancel ──────────────────────────────────────────────────────────────

export const CancelStockIssueDialog = ({
  open,
  onClose,
  issue,
  unread,
  rereading,
}: StockIssueActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const cancel = useCancelStockIssue();
  const title = t(`${P}.acts.cancel`);
  const say = ({ error }: RefusedPress): string => errorMessage(error, locale);
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: nameOfStockIssue(issue) },
    say,
  );
  const required = useRequiredFields([], open);
  /** A press the server never confirmed, on an issue that stands cancelled: it landed, or another's did. */
  const mine = issue.cancelledByUserId === readerId;
  const landed =
    failure !== null && issue.status === 'cancelled' && (mine || maybeStored(failure.error));
  const listed = actOf(issue, 'cancel');
  useClosedWhenActGone(
    open,
    landed ? null : failure,
    issue,
    'cancel',
    listed?.reason ? t(`${P}.reasons.${listed.reason}`) : t(`${P}.refusals.moved`),
    onClose,
  );
  useClosedWhenLanded(
    open,
    landed,
    t(`${P}.outcomes.cancelled`),
    t(`${P}.dialogs.cancel.${mine ? 'landed' : 'overtaken'}`),
    onClose,
  );
  const waits = landed || awaitsReread(failure?.error, failure?.issue, issue, rereading);
  const stale =
    failure !== null && rereadFailed(unread, failure.issue, issue) ? 'staleUnread' : 'stale';
  const alert =
    failure === null
      ? null
      : alertOf(failure.error, t(`${P}.refusals.${stale}`), () => say(failure));

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await cancel.mutateAsync({
        id: issue.id,
        body: { version: issue.version },
      });
      sayStockIssueOutcome(t, t(`${P}.outcomes.cancelled`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, issue });
    }
  };

  // The dismiss says «إغلاق», so «إلغاء» never stands beside «إلغاء إذن الصرف».
  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={title}
      required={required}
      onSave={save}
      busy={cancel.isPending || waits}
      error={waits ? null : alert}
      saveLabel={title}
      saveVariant="danger"
      dismissLabel={t('common.close')}
    >
      <p className={SENTENCE}>{t(`${P}.dialogs.cancel.body`)}</p>
    </AdministrationDialogFrame>
  );
};
