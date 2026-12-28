// A supplier return's two acts, each a dialog on its record (P5 plan §9.4; P5.W4a): the posting and the
// cancel. Written after the opening balance's posting (`OpeningBalanceActionDialogs.tsx`) and the goods
// receipt's cancel (`GoodsReceiptActionDialogs.tsx`), and on what every document's acts share
// (`act-dialogs.ts`): each is opened by a button the record drew from the server's `availableActions` and
// handed the LIVE record, so a press after a re-read carries the version it now has.
//
// THE POSTING TAKES STOCK OUT, and no act takes it back. So its dialog says first what leaves the balance
// and why, goods that go back or a receipt put right; then what becomes of the quantity on the order, in the
// record's own sentence; then how much, line by line. What never entered the balance takes nothing off it:
// such a line is not listed, and where no line did, that is what is said. A draft with no line says that it
// has none. No cost is named (OD-37 A).
//   • A PRESS NO ANSWER CAME TO is not sent again on the same reading, over a close too: it may have
//     landed. The confirm waits until the record is read again, and stays shut while that reading has
//     failed. Where the record then shows it posted, the dialog closes and says in whose name it stands.
//   • A VERSION THAT MOVES UNDER THE OPEN DIALOG is said, and the press is not held.
//   • THE PRESS IS HELD WHENEVER THE RECORD NOW LISTS NO POSTING that this reader may make, whether its
//     version moved or not. One still listed says its own reason; one listed no more, that it moved on.
//   • WHAT IS LEFT TO RETURN, OR ON HAND, may have changed since the draft was written: the server says the
//     figure, and it is told by the item. An item or a store retired since is not warned of here.
//
// Both acts are pressed on a draft, which has no number: a refusal told after its dialog closed names the
// return by its receipt.
//
// A WRITE MAY ANSWER 204 with no body, to a caller who may write returns and not read them: the outcome is
// said and, under it, that the return is out of reach.
import { useEffect, useState } from 'react';
import {
  type AdministrationSupplierReturnDetailDto,
  type AdministrationSupplierReturnLineDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useCancelSupplierReturn, usePostSupplierReturn } from '../api/supplier-returns-queries';
import { quantitiesByUnit } from '../lib/opening-balance-view';
import { actOf } from '../lib/purchase-request-view';
import { isStaleRefusal, maybeStored, returnRefusalAlert } from '../lib/refusals';
import { returnKindOf, returnLineMarks } from '../lib/supplier-return-view';
import { AdministrationDialogFrame, usePress } from './AdministrationDialogFrame';
import { isolatedLabel } from './DocumentAttachments';
import { Fact } from './DocumentFacts';
import { StockMoves } from './StockMoves';
import {
  alertOf,
  awaitsReread,
  rereadFailed,
  useClosedWhenActGone,
  useClosedWhenLanded,
  useRefusedPress,
} from './act-dialogs';

const P = 'administration.supplierReturns';
/** What every stock document says alike is said in the adjustment's words, and a posting in the opening's. */
const STOCK = 'administration.stockAdjustments';
const POSTING = 'administration.openingBalances.dialogs.post';
/** A sentence of a dialog, over what it is about. */
const SENTENCE = 'text-sm text-slate-600 dark:text-slate-300';

type Translate = ReturnType<typeof useT>;

export interface SupplierReturnActDialogProps {
  open: boolean;
  onClose: () => void;
  /** The record as it is now: re-read after a stale press, so the next one carries its version. */
  supplierReturn: AdministrationSupplierReturnDetailDto;
  /** The record's last read failed: a moved version is not said to be on the page. */
  unread: boolean;
  /** The record is being read: what the page shows of a moved version is not known yet. */
  rereading: boolean;
}

/** A refused press: what refused it, and the record it was made on, whose lines the refusal numbers. */
interface RefusedPress {
  error: unknown;
  supplierReturn: Pick<AdministrationSupplierReturnDetailDto, 'lines' | 'version'>;
}

/** Says a write's outcome and, on a 204 (`answered` undefined), that the return is out of reach now. */
export const saySupplierReturnOutcome = (
  t: Translate,
  outcome: string,
  answered: unknown,
): void => {
  if (answered === undefined) toast.success(outcome, t(`${P}.outcomes.gone`));
  else toast.success(outcome);
};

/** What names the return once its dialog is gone: its number, or its receipt's. */
export const nameOfSupplierReturn = ({
  number,
  goodsReceiptNumber,
}: Pick<AdministrationSupplierReturnDetailDto, 'goodsReceiptNumber' | 'number'>): string =>
  number ?? isolatedLabel(goodsReceiptNumber);

/** What a draft's line would be refused for, in amber: under it on the record, and in the posting's list. */
export const SupplierReturnLineMarks = ({
  line,
}: {
  line: AdministrationSupplierReturnLineDto;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <>
      {returnLineMarks(line).map(({ key, qty }) => (
        <span
          key={key}
          role="note"
          data-return-mark=""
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
  supplierReturn: Pick<AdministrationSupplierReturnDetailDto, 'version'>,
  t: Translate,
  say: (refused: RefusedPress) => string,
): string | null => {
  if (failure === null) return null;
  const stale = rereadFailed(unread, failure.supplierReturn, supplierReturn)
    ? 'staleUnread'
    : 'stale';
  return alertOf(failure.error, t(`${P}.refusals.${stale}`), () => say(failure));
};

// ── The posting ─────────────────────────────────────────────────────────────

export const PostSupplierReturnDialog = ({
  open,
  onClose,
  supplierReturn,
  effect,
  unread,
  rereading,
}: SupplierReturnActDialogProps & {
  /** What becomes of the quantity on the order, as the record says it; null where that is not known. */
  effect: string | null;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const posting = usePostSupplierReturn();
  const [sending, press] = usePress();
  const title = t(`${P}.dialogs.post.title`);
  /** All that was named, each line by its item. */
  const say = ({ error, supplierReturn: { lines } }: RefusedPress): string =>
    returnRefusalAlert(error, locale, t, {
      itemName: (index) => {
        const line = lines[index];
        return line === undefined ? undefined : isolatedLabel(localized(line.itemName, locale));
      },
    });
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: nameOfSupplierReturn(supplierReturn) },
    say,
  );
  /**
   * A press no answer came to, until the record moves on. A close forgets a refusal; this one may have
   * moved the stock, so the next opening of the dialog waits for the same reading.
   */
  const [lost, setLost] = useState<RefusedPress | null>(null);
  /** The version the reader has been told of: the one they opened the dialog on, or last pressed on. */
  const [seen, setSeen] = useState(supplierReturn.version);
  useEffect(() => {
    if (open) return;
    setSeen(supplierReturn.version);
    // Told on this opening, or read while the dialog was closed: the next one is on another version.
    if (lost !== null && lost.supplierReturn.version !== supplierReturn.version) setLost(null);
  }, [open, supplierReturn.version]);
  const pressed = failure ?? lost;
  /** A press the server never confirmed, on a return that stands posted: it landed, or another's did. */
  const mine = supplierReturn.postedByUserId === readerId;
  const landed =
    pressed !== null &&
    supplierReturn.status === 'posted' &&
    (mine || lost !== null || maybeStored(pressed.error));
  const required = useRequiredFields([], open);
  const listed = actOf(supplierReturn, 'post');
  /** Why the record offers this reader no posting now: its own reason while listed, else that it moved on. */
  const heldWords = listed?.reason ? t(`${P}.reasons.${listed.reason}`) : t(`${P}.refusals.moved`);
  useClosedWhenActGone(open, landed ? null : pressed, supplierReturn, 'post', heldWords, onClose);
  useClosedWhenLanded(
    open,
    landed,
    t(`${P}.outcomes.posted`),
    t(`${P}.dialogs.post.${mine ? 'landed' : 'overtaken'}`),
    onClose,
  );
  const waits =
    landed ||
    awaitsReread(failure?.error, failure?.supplierReturn, supplierReturn, rereading) ||
    awaitsReread(lost?.error, lost?.supplierReturn, supplierReturn, rereading, maybeStored);
  /** While a press is out the record may already show what it made. */
  const held = !sending && listed?.enabled !== true;
  const moved = !sending && seen !== supplierReturn.version;
  const alert = held
    ? heldWords
    : moved
      ? t(`${P}.refusals.stale`)
      : actAlert(failure, unread, supplierReturn, t, say);
  /** A moved version the page could not read again says so in its own words. */
  const saysUnread =
    isStaleRefusal(failure?.error) && rereadFailed(unread, failure?.supplierReturn, supplierReturn);
  const said = [
    ...(alert === null ? [] : [alert]),
    ...(unread && !saysUnread ? [t(`${P}.dialogs.post.unread`)] : []),
  ];

  const save = (): Promise<void> =>
    press(async () => {
      setFailure(null);
      setLost(null);
      setSeen(supplierReturn.version);
      try {
        const answered = await posting.mutateAsync({
          id: supplierReturn.id,
          body: { version: supplierReturn.version },
        });
        saySupplierReturnOutcome(t, t(`${P}.outcomes.posted`), answered);
        onClose();
      } catch (error) {
        const refused = { error, supplierReturn };
        // A press that never left says nothing of the one before it, which is still not known.
        setLost(maybeStored(error) ? refused : lost);
        setFailure(refused);
      }
    });

  const { lines, warehouse } = supplierReturn;
  const moving = lines.filter(({ movedStock }) => movedStock);
  const body =
    moving.length === 0
      ? 'nothingMoves'
      : returnKindOf(lines) === 'correction'
        ? 'bodyCorrection'
        : 'body';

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
      <p className={SENTENCE}>
        {t(lines.length === 0 ? `${P}.noLines` : `${P}.dialogs.post.${body}`)}
      </p>
      {effect !== null && (
        <p className={SENTENCE} data-return-post-effect="">
          {effect}
        </p>
      )}
      <dl className="grid gap-x-6 sm:grid-cols-2" data-return-post-sum="">
        <Fact
          label={t(`${STOCK}.fields.warehouse`)}
          value={localized(warehouse.name, locale)}
          auto
        />
        <Fact label={t(`${STOCK}.fields.warehouseCode`)} value={warehouse.code} mono />
        <Fact label={t(`${P}.fields.receipt`)} value={supplierReturn.goodsReceiptNumber} mono />
        {moving.length > 0 && (
          <>
            <Fact label={t(`${POSTING}.items`)} value={formatNumber(moving.length, locale)} />
            <Fact
              label={t(`${POSTING}.totals`)}
              value={quantitiesByUnit(moving)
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
      {moving.length > 0 && (
        <StockMoves
          of="return"
          // The server says of no line that its item's unit changed: the posting refuses it by its item.
          lines={moving.map((line) => ({ ...line, unitNow: null }))}
          markOf={(line) => <SupplierReturnLineMarks line={line} />}
        />
      )}
      {moving.length > 0 && moving.length < lines.length && (
        <p className={SENTENCE} data-return-not-kept="">
          {t(`${P}.dialogs.post.notKept`)}
        </p>
      )}
    </AdministrationDialogFrame>
  );
};

// ── The cancel ──────────────────────────────────────────────────────────────

/** The cancel of a draft. It asks for no reason: a draft moved nothing, and the server takes none. */
export const CancelSupplierReturnDialog = ({
  open,
  onClose,
  supplierReturn,
  unread,
  rereading,
}: SupplierReturnActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const cancel = useCancelSupplierReturn();
  const title = t(`${P}.acts.cancel`);
  const say = ({ error }: RefusedPress): string => errorMessage(error, locale);
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: nameOfSupplierReturn(supplierReturn) },
    say,
  );
  const required = useRequiredFields([], open);
  /** A press the server never confirmed, on a return that stands cancelled: it landed, or another's did. */
  const mine = supplierReturn.cancelledByUserId === readerId;
  const landed =
    failure !== null &&
    supplierReturn.status === 'cancelled' &&
    (mine || maybeStored(failure.error));
  const listed = actOf(supplierReturn, 'cancel');
  useClosedWhenActGone(
    open,
    landed ? null : failure,
    supplierReturn,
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
  const waits =
    landed || awaitsReread(failure?.error, failure?.supplierReturn, supplierReturn, rereading);

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await cancel.mutateAsync({
        id: supplierReturn.id,
        body: { version: supplierReturn.version },
      });
      saySupplierReturnOutcome(t, t(`${P}.outcomes.cancelled`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, supplierReturn });
    }
  };

  // The dismiss says «إغلاق», so «إلغاء» never stands beside «إلغاء مرتجع المشتريات».
  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={title}
      required={required}
      onSave={save}
      busy={cancel.isPending || waits}
      error={waits ? null : actAlert(failure, unread, supplierReturn, t, say)}
      saveLabel={title}
      saveVariant="danger"
      dismissLabel={t('common.close')}
    >
      <p className={SENTENCE}>{t(`${P}.dialogs.cancel.body`)}</p>
    </AdministrationDialogFrame>
  );
};
