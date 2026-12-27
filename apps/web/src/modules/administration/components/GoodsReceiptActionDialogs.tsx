// A goods receipt's acts on its record that are dialogs (P5 plan §9.4): the posting of a draft (P5.W4b) and
// its cancel (P5.W3a), after the opening balance's (`OpeningBalanceActionDialogs.tsx`), and on what every
// document's acts share (`act-dialogs.ts`). Each is opened by a button the record drew from the server's
// `availableActions` and handed the LIVE record, so a press after a re-read carries the version it now has.
//
// THE POSTING PUTS STOCK IN, and no act takes it back. So its dialog says first what is added to the balance
// and taken off what is to come, and what puts a mistake right; then how much, line by line. What was refused
// adds nothing, nor does an item no store keeps: neither is listed, and where nothing is added that is what
// is said. Such a receipt is posted all the same, for it records a delivery. No cost is named (OD-37 A).
//   • THE PAGE'S TWO WARNINGS STAND HERE AGAIN, another draft of the order and the same note entered before:
//     this is the last screen before the goods count twice.
//   • A REASON NOBODY GAVE HOLDS NO PRESS: it is marked, and the server says which line lacks it.
//   • A PRESS NO ANSWER CAME TO is not sent again on the same reading, over a close too: it may have
//     landed. The confirm waits until the record is read again, and stays shut while that reading has
//     failed. Where the record then shows it posted, the dialog closes and says in whose name it stands.
//   • THE PRESS IS HELD WHENEVER THE RECORD NOW LISTS NO POSTING that this reader may make, whether its
//     version moved or not: its order may have ended meanwhile. One still listed says its own reason; one
//     listed no more, that the receipt moved on.
//
// THE CANCEL asks for no reason: a draft moved nothing, and the server takes none.
//
// Both acts are pressed on a draft, which has no number: a refusal told after its dialog closed names the
// receipt by its order. One order may have several drafts at one store, and the order's number is still what
// its reader knows it by.
//
// A WRITE MAY ANSWER 204 with no body, to a caller who may write receipts and not read them: the outcome is
// said and, under it, that the receipt is out of reach.
import { useEffect, useState } from 'react';
import {
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationGoodsReceiptLineDto,
  type AdministrationPurchaseOrderStatus,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useCancelGoodsReceipt, usePostGoodsReceipt } from '../api/goods-receipts-queries';
import { receiptLineMarks } from '../lib/goods-receipt-view';
import { quantitiesByUnit } from '../lib/opening-balance-view';
import { actOf } from '../lib/purchase-request-view';
import { isStaleRefusal, maybeStored, receiptRefusalAlert } from '../lib/refusals';
import { AdministrationDialogFrame, usePress } from './AdministrationDialogFrame';
import { isolatedLabel } from './DocumentAttachments';
import { Fact } from './DocumentFacts';
import { GoodsReceiptNotes } from './GoodsReceiptNotes';
import { StockMoves } from './StockMoves';
import {
  alertOf,
  awaitsReread,
  rereadFailed,
  useClosedWhenActGone,
  useClosedWhenLanded,
  useRefusedPress,
} from './act-dialogs';

const P = 'administration.goodsReceipts';
/** What every stock document says alike is said in the adjustment's words, and a posting in the opening's. */
const STOCK = 'administration.stockAdjustments';
const POSTING = 'administration.openingBalances.dialogs.post';
/** A sentence of a dialog, over what it is about. */
const SENTENCE = 'text-sm text-slate-600 dark:text-slate-300';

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

/** A refused press: what refused it, and the record it was made on, whose lines the refusal numbers. */
interface RefusedPress {
  error: unknown;
  receipt: Pick<AdministrationGoodsReceiptDetailDto, 'lines' | 'version'>;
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

/** What the posting will ask of a draft's line, in amber: under it on the record, and in the posting's list. */
export const GoodsReceiptLineMarks = ({
  line,
  status,
}: {
  line: AdministrationGoodsReceiptLineDto;
  /** Its order's. */
  status: AdministrationPurchaseOrderStatus | null;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <>
      {receiptLineMarks(line, status).map(({ key, qty }) => (
        <span
          key={key}
          role="note"
          data-receipt-mark=""
          className="block text-xs text-amber-700 dark:text-amber-400"
        >
          {t(key, qty === undefined ? {} : { qty: formatNumber(qty, locale) })}
        </span>
      ))}
    </>
  );
};

/** The alert's words for a refused press, or nothing before one: a moved version's, else what `say` says. */
const actAlert = (
  failure: RefusedPress | null,
  unread: boolean,
  receipt: Pick<AdministrationGoodsReceiptDetailDto, 'version'>,
  t: Translate,
  say: (refused: RefusedPress) => string,
): string | null => {
  if (failure === null) return null;
  const stale = rereadFailed(unread, failure.receipt, receipt) ? 'staleUnread' : 'stale';
  return alertOf(failure.error, t(`${P}.refusals.${stale}`), () => say(failure));
};

// ── The posting ─────────────────────────────────────────────────────────────

/** What the posting says of itself first: what it adds, or that it adds nothing, and why. */
const postingBody = (accepted: number, added: number, lines: number): string => {
  if (lines === 0) return `${P}.noLines`;
  if (accepted === 0) return `${P}.dialogs.post.nothingAccepted`;
  return added === 0 ? `${P}.dialogs.post.nothingKept` : `${P}.dialogs.post.body`;
};

export const PostGoodsReceiptDialog = ({
  open,
  onClose,
  receipt,
  unread,
  rereading,
}: GoodsReceiptActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const posting = usePostGoodsReceipt();
  const [sending, press] = usePress();
  const title = t(`${P}.dialogs.post.title`);
  /** All that was named, each line by its item. */
  const say = ({ error, receipt: { lines } }: RefusedPress): string =>
    receiptRefusalAlert(error, locale, t, {
      itemName: (index) => {
        const line = lines[index];
        return line === undefined ? undefined : isolatedLabel(localized(line.itemName, locale));
      },
    });
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: nameOfGoodsReceipt(receipt) },
    say,
  );
  /**
   * A press no answer came to, until the record moves on. A close forgets a refusal; this one may have
   * moved the stock, so the next opening of the dialog waits for the same reading.
   */
  const [lost, setLost] = useState<RefusedPress | null>(null);
  /** The version the reader has been told of: the one they opened the dialog on, or last pressed on. */
  const [seen, setSeen] = useState(receipt.version);
  useEffect(() => {
    if (open) return;
    setSeen(receipt.version);
    // Told on this opening, or read while the dialog was closed: the next one is on another version.
    if (lost !== null && lost.receipt.version !== receipt.version) setLost(null);
  }, [open, receipt.version]);
  const pressed = failure ?? lost;
  /** A press the server never confirmed, on a receipt that stands posted: it landed, or another's did. */
  const mine = receipt.postedByUserId === readerId;
  const landed =
    pressed !== null &&
    receipt.status === 'posted' &&
    (mine || lost !== null || maybeStored(pressed.error));
  const required = useRequiredFields([], open);
  const listed = actOf(receipt, 'post');
  /** Why the record offers this reader no posting now: its own reason while listed, else that it moved on. */
  const heldWords = listed?.reason ? t(`${P}.reasons.${listed.reason}`) : t(`${P}.refusals.moved`);
  useClosedWhenActGone(open, landed ? null : pressed, receipt, 'post', heldWords, onClose);
  useClosedWhenLanded(
    open,
    landed,
    t(`${P}.outcomes.posted`),
    t(`${P}.dialogs.post.${mine ? 'landed' : 'overtaken'}`),
    onClose,
  );
  const waits =
    landed ||
    awaitsReread(failure?.error, failure?.receipt, receipt, rereading) ||
    awaitsReread(lost?.error, lost?.receipt, receipt, rereading, maybeStored);
  /** While a press is out the record may already show what it made. */
  const held = !sending && listed?.enabled !== true;
  const moved = !sending && seen !== receipt.version;
  const alert = held
    ? heldWords
    : moved
      ? t(`${P}.refusals.stale`)
      : actAlert(failure, unread, receipt, t, say);
  /** A moved version the page could not read again says so in its own words. */
  const saysUnread =
    isStaleRefusal(failure?.error) && rereadFailed(unread, failure?.receipt, receipt);
  const said = [
    ...(alert === null ? [] : [alert]),
    ...(unread && !saysUnread ? [t(`${P}.dialogs.post.unread`)] : []),
  ];

  const save = (): Promise<void> =>
    press(async () => {
      setFailure(null);
      setLost(null);
      setSeen(receipt.version);
      try {
        const answered = await posting.mutateAsync({
          id: receipt.id,
          body: { version: receipt.version },
        });
        sayGoodsReceiptOutcome(t, t(`${P}.outcomes.posted`), answered);
        onClose();
      } catch (error) {
        const refused = { error, receipt };
        // A press that never left says nothing of the one before it, which is still not known.
        setLost(maybeStored(error) ? refused : lost);
        setFailure(refused);
      }
    });

  const { lines, warehouse, purchaseOrderStatus } = receipt;
  const accepted = lines.filter(({ acceptedQty }) => acceptedQty > 0);
  // One whose item is on file no more is listed too: nothing says that no store keeps it, and its posting
  // is refused. Once somebody posted it under the open dialog, a line says what that posting did.
  const added = accepted
    .filter(({ stockTracked, movedStock }) => (movedStock ?? stockTracked) !== false)
    .map((line) => ({ ...line, qty: line.acceptedQty }));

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
      saveLabel={t(`${P}.acts.post`)}
      saveDisabled={unread || held}
    >
      <p className={SENTENCE}>{t(postingBody(accepted.length, added.length, lines.length))}</p>
      <GoodsReceiptNotes
        apart
        what={null}
        mayPost={null}
        otherDrafts={receipt.otherDrafts}
        sameNoteReceipts={receipt.sameNoteReceipts}
      />
      <dl className="grid gap-x-6 sm:grid-cols-2" data-receipt-post-sum="">
        <Fact
          label={t(`${STOCK}.fields.warehouse`)}
          value={localized(warehouse.name, locale)}
          auto
        />
        <Fact label={t(`${STOCK}.fields.warehouseCode`)} value={warehouse.code} mono />
        <Fact
          label={t('administration.purchaseOrders.sections.order')}
          value={receipt.purchaseOrderNumber}
          mono
        />
        {added.length > 0 && (
          <>
            <Fact label={t(`${POSTING}.items`)} value={formatNumber(added.length, locale)} />
            <Fact
              label={t(`${POSTING}.totals`)}
              value={quantitiesByUnit(added)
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
      {added.length > 0 && (
        <StockMoves
          of="receipt"
          lines={added}
          markOf={(line) => <GoodsReceiptLineMarks line={line} status={purchaseOrderStatus} />}
        />
      )}
      {added.length > 0 && added.length < accepted.length && (
        <p className={SENTENCE} data-receipt-not-kept="">
          {t(`${P}.dialogs.post.notKept`)}
        </p>
      )}
    </AdministrationDialogFrame>
  );
};

// ── The cancel ──────────────────────────────────────────────────────────────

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
  const alert = actAlert(failure, unread, receipt, t, say);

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
      <p className={SENTENCE}>{t(`${P}.dialogs.cancel.body`)}</p>
    </AdministrationDialogFrame>
  );
};
