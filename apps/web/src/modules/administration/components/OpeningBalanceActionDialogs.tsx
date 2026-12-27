// An opening balance's two acts, each a dialog on its record (P5 plan §9.4; P5.W2): the posting and the
// cancel. Written after the stock adjustment's (`StockAdjustmentActionDialogs.tsx`), and on what every
// document's acts share (`act-dialogs.ts`): each is opened by a button the record drew from the server's
// `availableActions` and handed the LIVE record, so a press after a re-read carries the version it now has.
//
// THE POSTING MOVES STOCK, and no act takes it back. So its dialog says first what the store will take in,
// for whoever posts to check against the counted sheet: how many items, how much in each unit, and every
// line. It names no cost, which the act does not ask about (OD-37 A).
//   • A PRESS NO ANSWER CAME TO is not sent again on the same reading, over a close too: it may have
//     landed. The confirm waits until the record is read again, and stays shut while that reading has
//     failed. Where the record then shows it posted, the dialog closes and says in whose name it stands.
//   • A VERSION THAT MOVES UNDER THE OPEN DIALOG is said, and the press is not held: the list is drawn
//     from the live record, and the next press carries its version. Where that record lists the posting no
//     more, posted or cancelled since or edited by this reader, that is what is said, and it is held.
//   • A REFUSAL THAT ONLY AN EDIT ANSWERS says who may make it, since whoever does no longer posts it.
//
// Both acts are pressed on a draft, which has no number: a refusal told after its dialog closed names the
// opening by its store.
//
// A WRITE MAY ANSWER 204 with no body, to a caller who may write openings and not read them: the outcome is
// said and, under it, that the opening is out of reach.
import { useEffect, useState } from 'react';
import { type AdministrationOpeningBalanceDetailDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useCancelOpeningBalance, usePostOpeningBalance } from '../api/opening-balances-queries';
import { quantitiesByUnit } from '../lib/opening-balance-view';
import { actOf, formatYmd } from '../lib/purchase-request-view';
import {
  isStaleRefusal,
  maybeStored,
  openingNeedsAmendment,
  openingRefusalAlert,
} from '../lib/refusals';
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

const P = 'administration.openingBalances';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';

type Translate = ReturnType<typeof useT>;

export interface OpeningBalanceActDialogProps {
  open: boolean;
  onClose: () => void;
  /** The record as it is now: re-read after a stale press, so the next one carries its version. */
  opening: AdministrationOpeningBalanceDetailDto;
  /** The record's last read failed: a moved version is not said to be on the page. */
  unread: boolean;
  /** The record is being read: what the page shows of a moved version is not known yet. */
  rereading: boolean;
}

/** A refused press: what refused it, and the record it was made on, whose lines the refusal numbers. */
interface RefusedPress {
  error: unknown;
  opening: Pick<AdministrationOpeningBalanceDetailDto, 'lines' | 'version'>;
}

/** Says a write's outcome and, on a 204 (`answered` undefined), that the opening is out of reach now. */
export const sayOpeningBalanceOutcome = (
  t: Translate,
  outcome: string,
  answered: unknown,
): void => {
  if (answered === undefined) toast.success(outcome, t(`${P}.outcomes.gone`));
  else toast.success(outcome);
};

/** What names the opening once its dialog or its form is gone: its number, or the store of one with none. */
export const nameOfOpening = (
  { number, warehouse }: Pick<AdministrationOpeningBalanceDetailDto, 'number' | 'warehouse'>,
  locale: Locale,
): string => number ?? isolatedLabel(localized(warehouse.name, locale));

/** Why a press was refused, in words: all that was named, each line by its item. */
const refusalWords = ({ error, opening }: RefusedPress, locale: Locale, t: Translate): string =>
  openingRefusalAlert(error, locale, t, {
    itemName: (index) => {
      const line = opening.lines[index];
      return line === undefined ? undefined : isolatedLabel(localized(line.itemName, locale));
    },
  });

/** The alert's words for a refused press, or nothing before one: a moved version's, else what `say` says. */
const actAlert = (
  failure: RefusedPress | null,
  unread: boolean,
  opening: Pick<AdministrationOpeningBalanceDetailDto, 'version'>,
  t: Translate,
  say: (refused: RefusedPress) => string,
): string | null => {
  if (failure === null) return null;
  const stale = rereadFailed(unread, failure.opening, opening) ? 'staleUnread' : 'stale';
  return alertOf(failure.error, t(`${P}.refusals.${stale}`), () => say(failure));
};

// ── The posting ─────────────────────────────────────────────────────────────

export const PostOpeningBalanceDialog = ({
  open,
  onClose,
  opening,
  unread,
  rereading,
}: OpeningBalanceActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const posting = usePostOpeningBalance();
  const [sending, press] = usePress();
  const title = t(`${P}.dialogs.post.title`);
  const say = (refused: RefusedPress): string => {
    const words = refusalWords(refused, locale, t);
    return openingNeedsAmendment(refused.error)
      ? `${words}\n${t(`${P}.dialogs.post.amend`)}`
      : words;
  };
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: nameOfOpening(opening, locale) },
    say,
  );
  /**
   * A press no answer came to, until the record moves on. A close forgets a refusal; this one may have
   * moved the stock, so the next opening of the dialog waits for the same reading.
   */
  const [lost, setLost] = useState<RefusedPress | null>(null);
  /** The version the reader has been told of: the one they opened the dialog on, or last pressed on. */
  const [seen, setSeen] = useState(opening.version);
  useEffect(() => {
    if (open) return;
    setSeen(opening.version);
    // Told on this opening, or read while the dialog was closed: the next one is on another version.
    if (lost !== null && lost.opening.version !== opening.version) setLost(null);
  }, [open, opening.version]);
  const pressed = failure ?? lost;
  /** A press the server never confirmed, on an opening that stands posted: it landed, or another's did. */
  const mine = opening.postedByUserId === readerId;
  const landed =
    pressed !== null &&
    opening.status === 'posted' &&
    (mine || lost !== null || maybeStored(pressed.error));
  const required = useRequiredFields([], open);
  useClosedWhenActGone(
    open,
    landed ? null : pressed,
    opening,
    'post',
    t(`${P}.refusals.moved`),
    onClose,
  );
  useClosedWhenLanded(
    open,
    landed,
    t(`${P}.outcomes.posted`),
    t(`${P}.dialogs.post.${mine ? 'landed' : 'overtaken'}`),
    onClose,
  );
  const waits =
    landed ||
    awaitsReread(failure?.error, failure?.opening, opening, rereading) ||
    awaitsReread(lost?.error, lost?.opening, opening, rereading, maybeStored);
  const moved = !sending && seen !== opening.version;
  /** It moved to where there is no posting left to press. */
  const gone = moved && actOf(opening, 'post')?.enabled !== true;
  const alert = moved
    ? t(`${P}.refusals.${gone ? 'moved' : 'stale'}`)
    : actAlert(failure, unread, opening, t, say);
  /** A moved version the page could not read again says so in its own words. */
  const saysUnread =
    isStaleRefusal(failure?.error) && rereadFailed(unread, failure?.opening, opening);
  const said = [
    ...(alert === null ? [] : [alert]),
    ...(unread && !saysUnread ? [t(`${P}.dialogs.post.unread`)] : []),
  ];

  const save = (): Promise<void> =>
    press(async () => {
      setFailure(null);
      setLost(null);
      setSeen(opening.version);
      try {
        const answered = await posting.mutateAsync({
          id: opening.id,
          body: { version: opening.version },
        });
        sayOpeningBalanceOutcome(t, t(`${P}.outcomes.posted`), answered);
        onClose();
      } catch (error) {
        const refused = { error, opening };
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
      saveLabel={t(`${P}.acts.post`)}
      saveDisabled={unread || gone}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.dialogs.post.body`)}</p>
      <dl className="grid gap-x-6 sm:grid-cols-2" data-opening-post-sum="">
        <Fact
          label={t(`${STOCK}.fields.warehouse`)}
          value={localized(opening.warehouse.name, locale)}
          auto
        />
        <Fact label={t(`${STOCK}.fields.warehouseCode`)} value={opening.warehouse.code} mono />
        <Fact label={t(`${P}.fields.asOfDate`)} value={formatYmd(opening.asOfDate, locale)} />
        <Fact
          label={t(`${P}.dialogs.post.items`)}
          value={formatNumber(opening.lines.length, locale)}
        />
        <Fact
          label={t(`${P}.dialogs.post.totals`)}
          value={quantitiesByUnit(opening.lines)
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
      </dl>
      <StockMoves of="opening" lines={opening.lines} />
    </AdministrationDialogFrame>
  );
};

// ── The cancel ──────────────────────────────────────────────────────────────

export const CancelOpeningBalanceDialog = ({
  open,
  onClose,
  opening,
  unread,
  rereading,
}: OpeningBalanceActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const cancel = useCancelOpeningBalance();
  const title = t(`${P}.dialogs.cancel.title`);
  const say = (refused: RefusedPress): string => refusalWords(refused, locale, t);
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: nameOfOpening(opening, locale) },
    say,
  );
  const required = useRequiredFields([], open);
  /** A press the server never confirmed, on an opening that stands cancelled: it landed, or another's did. */
  const mine = opening.cancelledByUserId === readerId;
  const landed =
    failure !== null && opening.status === 'cancelled' && (mine || maybeStored(failure.error));
  useClosedWhenActGone(
    open,
    landed ? null : failure,
    opening,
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
  const waits = landed || awaitsReread(failure?.error, failure?.opening, opening, rereading);

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await cancel.mutateAsync({
        id: opening.id,
        body: { version: opening.version },
      });
      sayOpeningBalanceOutcome(t, t(`${P}.outcomes.cancelled`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, opening });
    }
  };

  // The dismiss says «إغلاق», so «إلغاء» never stands beside «إلغاء الرصيد الافتتاحي».
  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={title}
      required={required}
      onSave={save}
      busy={cancel.isPending || waits}
      error={waits ? null : actAlert(failure, unread, opening, t, say)}
      saveLabel={t(`${P}.acts.cancel`)}
      saveVariant="danger"
      dismissLabel={t('common.close')}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.dialogs.cancel.body`)}</p>
    </AdministrationDialogFrame>
  );
};
