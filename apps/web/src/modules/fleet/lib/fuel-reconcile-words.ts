// «مطابقة أرصدة الكروت» — how the screen counts, and what it says when the server refuses.
//
// Counting follows the custody boards' rule (`custodyPlural`: Arabic's five forms, English's two):
// «كارت واحد · كارتان · 5 كروت · 11 كارتًا · 100 كارت», and «0 كروت». After «تم اختيار», «تعديل» and
// «في» the card takes the genitive — «كارتين». The words are i18n keys,
// `fleet.fuelCards.reconcile.count.<noun>.<form>`, with `{{count}}` for the figure (Latin, grouped).
//
// Refusals: a sheet the server cannot read, and a decision it refuses (a card that moved after the
// read, one already decided), are worded here — the screen raises them itself, so the global toast
// (which would show the server's English sentence for these codes) is left only what is unnamed.
import { ErrorCodes, FLEET_FUEL_SHEET_MAX_MB, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { ApiError } from '../../../shared/lib/api-client';
import { custodyPlural, type CustodyCountForm } from './custody-words';
import { decidedCardIds, inRepairCardIds, movedCardIds } from './fuel-reconcile';
import { CARD_NAME_MAX, addCardRefusalOf, linkRefusalOf } from './fuel-reconcile-links';

export type ReconcileCountNoun =
  'card' | 'cardOf' | 'cardUnit' | 'row' | 'repeatedRow' | 'times' | 'daysAgo';
export const RECONCILE_COUNT_NOUNS: readonly ReconcileCountNoun[] = [
  'card',
  'cardOf',
  'cardUnit',
  'row',
  'repeatedRow',
  'times',
  'daysAgo',
];

/** The count's key: `fleet.fuelCards.reconcile.count.<noun>.<form>`. */
export const reconcileCountKey = (noun: ReconcileCountNoun, form: CustodyCountForm): string =>
  `fleet.fuelCards.reconcile.count.${noun}.${form}`;

const LATIN = new Intl.NumberFormat('en-US');

export interface ReconcileCount {
  /** «كارت واحد» · «كارتان» · «5 كروت» · «16 كارتًا» · «200 كارت». */
  cards: (n: number) => string;
  /** The genitive: «تم اختيار كارتين», «تعديل 5 كروت», «في 19 كارتًا». */
  cardsOf: (n: number) => string;
  /** The noun alone, for a box that writes the figure apart: «16» «كارتًا». */
  cardsNoun: (n: number) => string;
  /** «223 صفًّا» · «200 صف». */
  rows: (n: number) => string;
  /** «5 صفوف مكررة» · «11 صفًّا مكررًا». */
  repeatedRows: (n: number) => string;
  /** «مرتين» · «3 مرات». */
  times: (n: number) => string;
  /** After «قبل»: «يوم واحد» · «يومين» · «3 أيام» · «28 يومًا». */
  daysAgo: (n: number) => string;
}

export const useReconcileCount = (): ReconcileCount => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const say =
    (noun: ReconcileCountNoun) =>
    (n: number): string =>
      t(reconcileCountKey(noun, custodyPlural(locale, n)), { count: LATIN.format(n) });
  return {
    cards: say('card'),
    cardsOf: say('cardOf'),
    cardsNoun: say('cardUnit'),
    rows: say('row'),
    repeatedRows: say('repeatedRow'),
    times: say('times'),
    daysAgo: say('daysAgo'),
  };
};

/** A refusal's words: the key and what fills it. */
export interface ReconcileWords {
  key: string;
  values?: Record<string, string | number>;
}

const fileDetails = (error: ApiError): { code: string; message: string }[] =>
  (error.details ?? []).filter((detail) => detail.field === 'file');

/**
 * What the screen says when the sheet is refused — the columns it lacks, a file it cannot read,
 * a sheet too large — or `null` for a failure it leaves to the global toast.
 */
export const sheetRefusalOf = (error: unknown): ReconcileWords | null => {
  if (!(error instanceof ApiError)) return null;
  const details = fileDetails(error);
  if (error.code === ErrorCodes.FILE_TOO_LARGE) {
    return {
      key: 'fleet.fuelCards.reconcile.error.tooLarge',
      values: { mb: FLEET_FUEL_SHEET_MAX_MB },
    };
  }
  if (error.code === ErrorCodes.FLEET_FUEL_SHEET_LAYOUT) {
    const missing = details.filter((detail) => detail.code === 'MISSING_HEADER');
    if (missing.length > 0) {
      return {
        key: 'fleet.fuelCards.reconcile.error.layout',
        values: { columns: missing.map((detail) => detail.message).join(' · ') },
      };
    }
    // Over a read cap (rows, time, a zip entry) — not the upload's megabytes.
    if (details.some((detail) => detail.code === 'TOO_LARGE')) {
      return { key: 'fleet.fuelCards.reconcile.error.tooMuch' };
    }
    return { key: 'fleet.fuelCards.reconcile.error.unreadable' };
  }
  if (error.code === ErrorCodes.VALIDATION_FAILED && details.length > 0) {
    return details.some((detail) => detail.code === 'REQUIRED')
      ? { key: 'fleet.fuelCards.reconcile.compareNeedsFile' }
      : { key: 'fleet.fuelCards.reconcile.error.unreadable' };
  }
  return null;
};
/** The upload's failures the screen words itself (`toastUnlessSaid`). */
export const isSheetRefusal = (error: unknown): boolean => sheetRefusalOf(error) !== null;

/**
 * A refused decision: the cards that moved after the read (or whose pending request changed —
 * `REQUEST_CHANGED` is the same 409, read again), that were already decided, or a charge to cancel
 * the sheet does not allow (`FLEET_FUEL_RECONCILE_CANCEL_REFUSED`: not one of its candidates,
 * already cancelled, or more than the sheet takes off the card).
 */
export interface DecideRefusal {
  /** 6d: `inRepair` — a ✓ named a line of the repair pair before «تصحيح أرقام الكروت» ran. */
  kind: 'moved' | 'decided' | 'cancel' | 'inRepair';
  cardIds: string[];
  /** For `cancel`: why — `NOT_A_CANDIDATE`, `CANCELLED` or `EXCEEDS_DIFFERENCE`. */
  code?: string;
}
export const decideRefusalOf = (error: unknown): DecideRefusal | null => {
  const moved = movedCardIds(error);
  if (moved.length > 0) return { kind: 'moved', cardIds: moved };
  const decided = decidedCardIds(error);
  if (decided.length > 0) return { kind: 'decided', cardIds: decided };
  // 6d: worded as the link ✓'s own refusal — «هذا الكارت ضمن تصحيح الأرقام — لم يُسجَّل شيء.»
  if (error instanceof ApiError && error.code === ErrorCodes.FLEET_FUEL_RECONCILE_IN_REPAIR) {
    return { kind: 'inRepair', cardIds: inRepairCardIds(error) };
  }
  if (error instanceof ApiError && error.code === ErrorCodes.FLEET_FUEL_RECONCILE_CANCEL_REFUSED) {
    const details = (error.details ?? []).filter((detail) => detail.field === 'cancelCharges');
    return {
      kind: 'cancel',
      cardIds: [],
      code: details[0]?.code ?? 'NOT_A_CANDIDATE',
    };
  }
  return null;
};
/** The words of a refused cancel — the reason the server gave. */
export const cancelRefusalKey = (code: string | undefined): string =>
  code === 'EXCEEDS_DIFFERENCE'
    ? 'fleet.fuelCards.reconcile.refusal.cancelExceeds'
    : code === 'CANCELLED'
      ? 'fleet.fuelCards.reconcile.refusal.cancelCancelled'
      : 'fleet.fuelCards.reconcile.refusal.cancelNotCandidate';
/** The decision's failures the screen words itself (`toastUnlessSaid`). */
export const isDecideRefusal = (error: unknown): boolean => decideRefusalOf(error) !== null;

/** What the screen says when a link decision is refused; `null` for what the global toast says. */
export const linkRefusalWords = (error: unknown): ReconcileWords | null => {
  const refusal = linkRefusalOf(error);
  if (refusal === null) return null;
  const key = {
    changed: 'fleet.fuelCards.reconcile.refusal.linkChanged',
    decided: 'fleet.fuelCards.reconcile.refusal.linkDecided',
    slotHeld: 'fleet.fuelCards.reconcile.refusal.slotHeld',
    inRepair: 'fleet.fuelCards.reconcile.refusal.inRepair',
    pick: 'fleet.fuelCards.reconcile.refusal.pickRequired',
  }[refusal.kind];
  return { key };
};
/** What the screen says when «إضافة» is refused; `null` for what the global toast says. */
export const addCardRefusalWords = (error: unknown): ReconcileWords | null => {
  const refusal = addCardRefusalOf(error);
  return refusal === null
    ? null
    : {
        key: {
          numberRequired: 'fleet.fuelCards.reconcile.refusal.numberRequired',
          numberMismatch: 'fleet.fuelCards.reconcile.refusal.numberMismatch',
          added: 'fleet.fuelCards.reconcile.refusal.cardAdded',
          nameOtherCompany: 'fleet.fuelCards.reconcile.refusal.nameOtherCompany',
          nameTooLong: 'fleet.fuelCards.reconcile.refusal.nameTooLong',
          wrongCompany: 'fleet.fuelCards.reconcile.refusal.wrongCompany',
        }[refusal],
        ...(refusal === 'nameTooLong' ? { values: { max: CARD_NAME_MAX } } : {}),
      };
};
