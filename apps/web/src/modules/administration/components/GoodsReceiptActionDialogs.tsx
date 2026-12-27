// A goods receipt's one act on its record that is a dialog (P5 plan §9.4; P5.W3a): the cancel of a draft,
// after the opening balance's (`OpeningBalanceActionDialogs.tsx`), and on what every document's acts share
// (`act-dialogs.ts`). It is opened by a button the record drew from the server's `availableActions` and
// handed the LIVE record, so a press after a re-read carries the version it now has. It asks for no reason:
// a draft moved nothing, and the server takes none.
//
// A draft has no number: a refusal told after the dialog closed names the receipt by its order. One order
// may have several drafts at one store, and the order's number is still what its reader knows it by.
//
// A WRITE MAY ANSWER 204 with no body, to a caller who may write receipts and not read them: the outcome is
// said and, under it, that the receipt is out of reach.
import { type AdministrationGoodsReceiptDetailDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { errorMessage } from '../../../shared/lib/errors';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useCancelGoodsReceipt } from '../api/goods-receipts-queries';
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

const P = 'administration.goodsReceipts';

type Translate = ReturnType<typeof useT>;

export interface GoodsReceiptActDialogProps {
  open: boolean;
  onClose: () => void;
  /** The record as it is now: re-read after a stale press, so the next one carries its version. */
  receipt: AdministrationGoodsReceiptDetailDto;
  /** The record's last read failed: a moved version is not said to be on the page. */
  unread: boolean;
  /** The record is being read: what the page shows of a moved version is not known yet. */
  rereading: boolean;
}

/** A refused press: what refused it, and the version it was made on. */
interface RefusedPress {
  error: unknown;
  receipt: Pick<AdministrationGoodsReceiptDetailDto, 'version'>;
}

/** Says a write's outcome and, on a 204 (`answered` undefined), that the receipt is out of reach now. */
export const sayGoodsReceiptOutcome = (t: Translate, outcome: string, answered: unknown): void => {
  if (answered === undefined) toast.success(outcome, t(`${P}.outcomes.gone`));
  else toast.success(outcome);
};

/** What names the receipt once its dialog or its form is gone: its number, or its order's. */
export const nameOfGoodsReceipt = ({
  number,
  purchaseOrderNumber,
}: Pick<AdministrationGoodsReceiptDetailDto, 'number' | 'purchaseOrderNumber'>): string =>
  number ?? isolatedLabel(purchaseOrderNumber);

export const CancelGoodsReceiptDialog = ({
  open,
  onClose,
  receipt,
  unread,
  rereading,
}: GoodsReceiptActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const cancel = useCancelGoodsReceipt();
  const title = t(`${P}.acts.cancel`);
  const say = ({ error }: RefusedPress): string => errorMessage(error, locale);
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: nameOfGoodsReceipt(receipt) },
    say,
  );
  const required = useRequiredFields([], open);
  /** A press the server never confirmed, on a receipt that stands cancelled: it landed, or another's did. */
  const mine = receipt.cancelledByUserId === readerId;
  const landed =
    failure !== null && receipt.status === 'cancelled' && (mine || maybeStored(failure.error));
  useClosedWhenActGone(
    open,
    landed ? null : failure,
    receipt,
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
  const waits = landed || awaitsReread(failure?.error, failure?.receipt, receipt, rereading);
  const stale = rereadFailed(unread, failure?.receipt, receipt) ? 'staleUnread' : 'stale';
  const alert =
    failure === null
      ? null
      : alertOf(failure.error, t(`${P}.refusals.${stale}`), () => say(failure));

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await cancel.mutateAsync({
        id: receipt.id,
        body: { version: receipt.version },
      });
      sayGoodsReceiptOutcome(t, t(`${P}.outcomes.cancelled`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, receipt });
    }
  };

  // The dismiss says «إغلاق», so «إلغاء» never stands beside «إلغاء إذن الاستلام».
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
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.dialogs.cancel.body`)}</p>
    </AdministrationDialogFrame>
  );
};
