// A stock return's two acts, each a dialog on its record (P6 plan §7.7, §9.4; P6.W4a): the posting and the
// cancel. Written after the supplier return's (`SupplierReturnActionDialogs.tsx`), and on what every
// document's acts share (`act-dialogs.ts`): each is opened by a button the record drew from the server's
// `availableActions` and handed the LIVE record, so a press after a re-read carries the version it now has.
//
// THE POSTING PUTS STOCK IN, and no act takes it back. So its dialog says first that the quantities go on the
// balance, what came back damaged among them (OD-43 A), then how much, line by line, each in its condition. A
// draft with no line says that it has none. No cost is named (OD-37 A).
//   • WHEN IT IS SENT, SENT AGAIN, WAITED FOR AND HELD is every posting's rule (`use-posting.ts`). One held and
//     still listed says its own reason; one listed no more, that the return moved on.
//   • WHAT MAY STILL COME BACK may have changed since the draft was written: the server says the figure, and it
//     is told by the item. A store retired since is not warned of here.
//   • WHOEVER BROUGHT THE GOODS is read again in the employees' records: where they stand there no more, the
//     server finds nothing, and the dialog says of whom.
//
// Both acts are pressed on a draft, which has no number: a refusal told after its dialog closed names the
// return by its issue.
//
// A WRITE MAY ANSWER 204 with no body, to a caller who may write returns and not read them: the outcome is
// said and, under it, that the return is out of reach.
import {
  ErrorCodes,
  type AdministrationStockReturnDetailDto,
  type AdministrationStockReturnLineDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useCancelStockReturn, usePostStockReturn } from '../api/stock-returns-queries';
import { quantitiesByUnit } from '../lib/opening-balance-view';
import { actOf } from '../lib/purchase-request-view';
import { maybeStored } from '../lib/refusals';
import { stockReturnRefusalAlert } from '../lib/stock-return-refusals';
import { stockReturnLineMarks } from '../lib/stock-return-view';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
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
import { usePosting } from './use-posting';

const P = 'administration.stockReturns';
/** What every stock document says alike is said in the adjustment's words, and a posting in the opening's. */
const STOCK = 'administration.stockAdjustments';
const POSTING = 'administration.openingBalances.dialogs.post';
/** A sentence of a dialog, over what it is about. */
const SENTENCE = 'text-sm text-slate-600 dark:text-slate-300';

type Translate = ReturnType<typeof useT>;

export interface StockReturnActDialogProps {
  open: boolean;
  onClose: () => void;
  /** The record as it is now: re-read after a stale press, so the next one carries its version. */
  stockReturn: AdministrationStockReturnDetailDto;
  /** The record's last read failed: a moved version is not said to be on the page. */
  unread: boolean;
  /** The record is being read: what the page shows of a moved version is not known yet. */
  rereading: boolean;
}

/** A refused press: what refused it, and the record it was made on, whose lines the refusal numbers. */
interface RefusedPress {
  error: unknown;
  stockReturn: Pick<AdministrationStockReturnDetailDto, 'lines' | 'version'>;
}

/** Says a write's outcome and, on a 204 (`answered` undefined), that the return is out of reach now. */
export const sayStockReturnOutcome = (t: Translate, outcome: string, answered: unknown): void => {
  if (answered === undefined) toast.success(outcome, t(`${P}.outcomes.gone`));
  else toast.success(outcome);
};

/** What names the return once its dialog is gone: its number, or its issue's. */
export const nameOfStockReturn = ({
  number,
  stockIssueNumber,
}: Pick<AdministrationStockReturnDetailDto, 'number' | 'stockIssueNumber'>): string =>
  number ?? isolatedLabel(stockIssueNumber);

/** What a draft's line would be refused for, in amber: under it on the record, and in the posting's list. */
export const StockReturnLineMarks = ({
  line,
}: {
  line: AdministrationStockReturnLineDto;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <>
      {stockReturnLineMarks(line).map(({ key, qty }) => (
        <span
          key={key}
          role="note"
          data-stock-return-mark=""
          className="block text-xs text-amber-700 dark:text-amber-400"
        >
          {t(key, qty === undefined ? {} : { qty: formatNumber(qty, locale) })}
        </span>
      ))}
    </>
  );
};

// ── The posting ─────────────────────────────────────────────────────────────

export const PostStockReturnDialog = ({
  open,
  onClose,
  stockReturn,
  unread,
  rereading,
}: StockReturnActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const posting = usePostStockReturn();
  /** All that was named, each line by its item. */
  const say = ({ error, stockReturn: { lines } }: RefusedPress): string =>
    error instanceof ApiError && error.code === ErrorCodes.NOT_FOUND
      ? t(`${P}.dialogs.post.notFound`)
      : stockReturnRefusalAlert(error, locale, t, {
          itemName: (index) => {
            const line = lines[index];
            return line === undefined ? undefined : isolatedLabel(localized(line.itemName, locale));
          },
        });
  const frame = usePosting<RefusedPress>({ open, onClose, unread, rereading }, stockReturn, {
    words: P,
    name: nameOfStockReturn(stockReturn),
    saysReason: true,
    refused: (error) => ({ error, stockReturn }),
    madeOn: (refused) => refused.stockReturn,
    say,
    send: posting.mutateAsync,
    sayOutcome: (outcome, answered) => sayStockReturnOutcome(t, outcome, answered),
  });

  const { lines, warehouse } = stockReturn;
  return (
    <AdministrationDialogFrame {...frame}>
      <p className={SENTENCE}>
        {t(lines.length === 0 ? `${P}.noLines` : `${P}.dialogs.post.body`)}
      </p>
      {stockReturn.hasDamaged && (
        <p className={SENTENCE} data-stock-return-damaged="">
          {t(`${P}.dialogs.post.damaged`)}
        </p>
      )}
      <dl className="grid gap-x-6 sm:grid-cols-2" data-stock-return-post-sum="">
        <Fact
          label={t(`${STOCK}.fields.warehouse`)}
          value={localized(warehouse.name, locale)}
          auto
        />
        <Fact label={t(`${STOCK}.fields.warehouseCode`)} value={warehouse.code} mono />
        <Fact label={t(`${P}.fields.issue`)} value={stockReturn.stockIssueNumber} mono />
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
          of="stock-return"
          lines={lines}
          kindOf={({ condition }) => t(`${P}.conditions.${condition}`)}
          markOf={(line) => <StockReturnLineMarks line={line} />}
        />
      )}
    </AdministrationDialogFrame>
  );
};

// ── The cancel ──────────────────────────────────────────────────────────────

/** The cancel of a draft. It asks for no reason: a draft moved nothing, and the server takes none. */
export const CancelStockReturnDialog = ({
  open,
  onClose,
  stockReturn,
  unread,
  rereading,
}: StockReturnActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const cancel = useCancelStockReturn();
  const title = t(`${P}.acts.cancel`);
  const say = ({ error }: RefusedPress): string => errorMessage(error, locale);
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: nameOfStockReturn(stockReturn) },
    say,
  );
  const required = useRequiredFields([], open);
  /** A press the server never confirmed, on a return that stands cancelled: it landed, or another's did. */
  const mine = stockReturn.cancelledByUserId === readerId;
  const landed =
    failure !== null && stockReturn.status === 'cancelled' && (mine || maybeStored(failure.error));
  const listed = actOf(stockReturn, 'cancel');
  useClosedWhenActGone(
    open,
    landed ? null : failure,
    stockReturn,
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
    landed || awaitsReread(failure?.error, failure?.stockReturn, stockReturn, rereading);
  const stale =
    failure !== null && rereadFailed(unread, failure.stockReturn, stockReturn)
      ? 'staleUnread'
      : 'stale';
  const alert =
    failure === null
      ? null
      : alertOf(failure.error, t(`${P}.refusals.${stale}`), () => say(failure));

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await cancel.mutateAsync({
        id: stockReturn.id,
        body: { version: stockReturn.version },
      });
      sayStockReturnOutcome(t, t(`${P}.outcomes.cancelled`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, stockReturn });
    }
  };

  // The dismiss says «إغلاق», so «إلغاء» never stands beside «إلغاء مرتجع الصرف».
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
