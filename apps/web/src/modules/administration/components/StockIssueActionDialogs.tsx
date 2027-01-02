// A stock issue's acts on its record that are dialogs (P6 plan §6.6, §9.4): the cancel of a draft (P6.W3a),
// after the goods receipt's (`GoodsReceiptActionDialogs.tsx`), and on what every document's acts share
// (`act-dialogs.ts`). Each is opened by a button the record drew from the server's `availableActions` and
// handed the LIVE record, so a press after a re-read carries the version it now has.
//
// THE CANCEL asks for no reason: a draft moved nothing, and the server takes none. It stays open to a draft
// whose request takes no issue any more: it is what such a draft is left with.
//
// It is pressed on a draft, which has no number: a refusal told after its dialog closed names the issue by its
// request. One request may have several drafts, and the request's number is still what its reader knows it by.
//
// A WRITE MAY ANSWER 204 with no body, to a caller who may write issues and not read them: the outcome is said
// and, under it, that the issue is out of reach.
import { type AdministrationStockIssueDetailDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useCancelStockIssue } from '../api/stock-issues-queries';
import { type ReceiptLineMark } from '../lib/goods-receipt-view';
import { maybeStored } from '../lib/refusals';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { isolatedLabel } from './DocumentAttachments';
import {
  alertOf,
  awaitsReread,
  rereadFailed,
  useClosedWhenActGone,
  useClosedWhenLanded,
  useRefusedPress,
} from './act-dialogs';

const P = 'administration.stockIssues';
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

/** A refused press: what refused it, and the record it was made on. */
interface RefusedPress {
  error: unknown;
  issue: Pick<AdministrationStockIssueDetailDto, 'version'>;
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
  useClosedWhenActGone(
    open,
    landed ? null : failure,
    issue,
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
