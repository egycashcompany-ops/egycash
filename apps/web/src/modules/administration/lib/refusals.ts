// The server's refusals, worded beside the field each one names (design §13.6 E, §5.15).
//
// The dialog's alert box says the refusal itself through the shared `FRIENDLY` table
// (`shared/lib/errors.ts`), in the reader's language. A refusal that names a field also carries it
// in its `details` — which name clashed, which level is out of order, why a parent was refused — and
// that is said here, on the field's own `Field error`, so the reader sees which box to change. Pure:
// the details in, the catalog key per field out, so a spec reaches it without a browser.
import {
  ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS,
  ADMINISTRATION_CATEGORY_PARENT_PROBLEMS,
  ADMINISTRATION_DEACTIVATION_PROBLEMS,
  ADMINISTRATION_ITEM_UNIT_LOCKS,
  ADMINISTRATION_STOCK_LEVEL_FIELDS,
  ErrorCodes,
  type AdministrationPurchaseRequestCancelProblem,
  type AdministrationPurchaseRequestDecisionProblem,
  type AdministrationPurchaseRequestDraftProblem,
  type AdministrationPurchaseRequestSubmitProblem,
  type AdministrationRfqStatus,
  type ApiErrorDetail,
  type Locale,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { PLURAL_FORMS, pluralKey } from '../../../shared/lib/plural';

/** The form fields a refusal can name, keyed as the module's forms key their boxes. */
export type RefusalField =
  | 'nameAr'
  | 'code'
  | 'barcode'
  | 'parentId'
  | 'minQty'
  | 'reorderPointQty'
  | 'maxQty'
  | 'unitId'
  | 'categoryId'
  | 'categoryIds'
  | 'branchId'
  | 'responsibleEmployeeId'
  | 'isActive';

/** What a duplicate names (`ADMINISTRATION_DUPLICATE_FIELDS`), as the form's box for it. */
const DUPLICATE_FIELDS: Readonly<Record<string, RefusalField>> = {
  name: 'nameAr',
  code: 'code',
  barcode: 'barcode',
};

const isOneOf = <T extends string>(values: readonly T[], value: string | undefined): value is T =>
  value !== undefined && (values as readonly string[]).includes(value);

/** The field and the catalog key one detail of one refusal is worded with, or null. */
const wording = (code: string, detail: ApiErrorDetail): [RefusalField, string] | null => {
  switch (code) {
    case ErrorCodes.ADMINISTRATION_DUPLICATE: {
      const field = detail.field === undefined ? undefined : DUPLICATE_FIELDS[detail.field];
      return field === undefined
        ? null
        : [field, `administration.refusals.duplicate.${detail.field as string}`];
    }
    case ErrorCodes.ADMINISTRATION_CATEGORY_PARENT_INVALID:
      return isOneOf(ADMINISTRATION_CATEGORY_PARENT_PROBLEMS, detail.code)
        ? ['parentId', `administration.refusals.parent.${detail.code}`]
        : null;
    case ErrorCodes.ADMINISTRATION_STOCK_LEVELS_ORDER:
      return isOneOf(ADMINISTRATION_STOCK_LEVEL_FIELDS, detail.field)
        ? [detail.field, 'administration.refusals.levelsOutOfOrder']
        : null;
    // An item's unit or category, or one of a supplier's categories (P1b.W).
    case ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE:
      return detail.field === 'unitId' ||
        detail.field === 'categoryId' ||
        detail.field === 'categoryIds'
        ? [detail.field, `administration.refusals.inactive.${detail.field}`]
        : null;
    case ErrorCodes.ADMINISTRATION_SUBCATEGORY_REQUIRED:
      return ['categoryId', 'administration.refusals.subcategoryRequired'];
    case ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED:
      return ['responsibleEmployeeId', 'administration.refusals.keeperExited'];
    case ErrorCodes.ADMINISTRATION_DEACTIVATION_BLOCKED:
      return isOneOf(ADMINISTRATION_DEACTIVATION_PROBLEMS, detail.code)
        ? ['isActive', `administration.refusals.deactivation.${detail.code}`]
        : null;
    // An item's unit, which a document line already names in it (design §2.3.4; P2 plan §4.4).
    case ErrorCodes.ADMINISTRATION_ITEM_UNIT_LOCKED:
      return detail.field === 'unitId' && isOneOf(ADMINISTRATION_ITEM_UNIT_LOCKS, detail.code)
        ? ['unitId', 'administration.refusals.unitLocked']
        : null;
    // A branch outside the top bar's choice (ADR-028): the create files a store only there.
    case ErrorCodes.VALIDATION_FAILED:
      return detail.code === 'OUT_OF_REACH' && detail.field === 'body.branchId'
        ? ['branchId', 'administration.refusals.branchOutOfReach']
        : null;
    default:
      return null;
  }
};

/**
 * For each field a refusal names, the catalog key that words it beside that field. Several details
 * on one field keep the first; a refusal that names no field (a 403, a stale version) gives none —
 * the alert box above the form says those.
 */
export const refusalFieldKeys = (error: unknown): Partial<Record<RefusalField, string>> => {
  if (!(error instanceof ApiError)) return {};
  const keys: Partial<Record<RefusalField, string>> = {};
  for (const detail of error.details ?? []) {
    const worded = wording(error.code, detail);
    if (worded !== null && keys[worded[0]] === undefined) keys[worded[0]] = worded[1];
  }
  return keys;
};

/** Every catalog key `refusalFieldKeys` can answer — what the module's i18n spec checks. */
export const REFUSAL_FIELD_KEYS: readonly string[] = [
  ...Object.keys(DUPLICATE_FIELDS).map((field) => `administration.refusals.duplicate.${field}`),
  ...ADMINISTRATION_CATEGORY_PARENT_PROBLEMS.map(
    (code) => `administration.refusals.parent.${code}`,
  ),
  'administration.refusals.levelsOutOfOrder',
  'administration.refusals.inactive.unitId',
  'administration.refusals.inactive.categoryId',
  'administration.refusals.inactive.categoryIds',
  'administration.refusals.subcategoryRequired',
  'administration.refusals.keeperExited',
  ...ADMINISTRATION_DEACTIVATION_PROBLEMS.map(
    (code) => `administration.refusals.deactivation.${code}`,
  ),
  'administration.refusals.unitLocked',
  'administration.refusals.branchOutOfReach',
];

/**
 * A save refused for a moved `version` (409 `STALE_DOCUMENT`): someone saved the record since the
 * form opened. The form rebases on the record as it now is, so the next Save is judged against it.
 */
export const isStaleRefusal = (error: unknown): boolean =>
  error instanceof ApiError && error.code === ErrorCodes.STALE_DOCUMENT;

/**
 * The form a stale save rebases on: the record as it now is, with what the reader changed since the
 * form opened laid over it. A box the reader did not touch takes the other person's value, so the
 * next Save sends only the reader's own changes and never undoes the other save; a box both changed
 * keeps the reader's typing, which they can see before pressing Save again.
 */
export const carryEdits = <F extends object>(opened: F, typed: F, fresh: F): F => {
  // Compared by value, so a list (a supplier's categories or contacts) counts as changed only when
  // what it holds differs — a form rebuilt from the same record is not an edit.
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  const mine = Object.fromEntries(
    Object.entries(typed).filter(([key, value]) => !same(value, opened[key as keyof F])),
  );
  return { ...fresh, ...mine };
};

/** One field's refusal, in the reader's words, or nothing — what its `Field error` takes. */
export const fieldRefusal = (
  keys: Partial<Record<RefusalField, string>>,
  field: RefusalField,
  t: (key: string) => string,
): string | undefined => {
  const key = keys[field];
  return key === undefined ? undefined : t(key);
};

// ── A purchase request's refusals (P2 plan §4.4; P2.W1) ─────────────────────
//
// A request's refusals name its lines and a decision's cuts by their index in the body sent
// (`lines.<i>.itemId`, `cuts.<i>.qty`), and several name no box at all: who may raise one, the
// approval chain, the copy's branch, a withdrawal after the first decision. So each detail is
// worded with the place it belongs: beside a line's item, beside a cut's box, or — named nowhere on
// the form — in the alert box, in place of the code's general sentence (`FRIENDLY`). An RFQ that
// still holds a request (P3.2) is said there too, by the number the detail's `message` carries. A
// detail no
// rule here words (a status, a pair, a reason left blank) leaves the code's own sentence, which
// already says it.

const REQUEST = 'administration.purchaseRequests.refusals';

/** Where one detail of a request's refusal is said. */
export type RequestRefusalPlace = { line: number } | { cut: number } | null;

export interface RequestRefusalWord {
  /** The catalog key that words it. */
  key: string;
  place: RequestRefusalPlace;
  /** What the sentence names: the RFQ that holds the request. */
  params?: Record<string, string>;
}

// Each vocabulary is held to the contracts' own, so a code renamed there fails to compile here
// rather than going quietly unworded.
const REQUESTER_PROBLEMS = [
  'noEmployee',
  'unplaced',
  'placementMismatch',
] as const satisfies readonly AdministrationPurchaseRequestDraftProblem[];
/** A line's own problems (`lines.<i>.…`): a create's, an edit's or a submission's. */
const LINE_PROBLEMS = [
  'notPositive',
  'itemMissing',
  'itemInactive',
  'unknownLine',
] as const satisfies readonly (
  AdministrationPurchaseRequestSubmitProblem | AdministrationPurchaseRequestDraftProblem
)[];
/** A cut's own problems (`cuts.<i>.…`). */
const CUT_PROBLEMS = [
  'cutTooLarge',
  'unknownLine',
] as const satisfies readonly AdministrationPurchaseRequestDecisionProblem[];
const NO_LINES = 'noLines' satisfies AdministrationPurchaseRequestSubmitProblem;
const COPY_MOVED = 'copyMoved' satisfies AdministrationPurchaseRequestSubmitProblem;
const NOTHING_LEFT = 'nothingLeft' satisfies AdministrationPurchaseRequestDecisionProblem;
const DECIDED = 'decided' satisfies AdministrationPurchaseRequestCancelProblem;
const CITED = 'cited' satisfies AdministrationPurchaseRequestCancelProblem;
/** What a citing RFQ's detail says in place of a number it has none of yet. */
const DRAFT = 'draft' satisfies AdministrationRfqStatus;
/** The drafts that hold a request: they have no number to tell them apart, so they are counted. */
const CITED_DRAFTS = 'administration.purchaseRequests.refusals.citedDrafts';
const CITED_DRAFT = `${CITED_DRAFTS}.one`;

const LINE_DETAIL = /^lines\.(\d+)\.(itemId|lineId|qty)$/u;
const CUT_DETAIL = /^cuts\.(\d+)\.(qty|lineId)$/u;
const RFQ_DETAIL = /^rfqs\.[0-9a-f]{24}$/u;

const requestWording = (code: string, detail: ApiErrorDetail): RequestRefusalWord | null => {
  const field = detail.field ?? '';
  const line = LINE_DETAIL.exec(field);
  const cut = CUT_DETAIL.exec(field);
  switch (code) {
    case ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED:
      if (field === 'requester' && isOneOf(REQUESTER_PROBLEMS, detail.code)) {
        return { key: `${REQUEST}.requester.${detail.code}`, place: null };
      }
      if (field === 'lines' && detail.code === NO_LINES) {
        return { key: `${REQUEST}.noLines`, place: null };
      }
      if (field === 'departmentId' && detail.code === COPY_MOVED) {
        return { key: `${REQUEST}.copyMoved`, place: null };
      }
      if (field === 'cuts' && detail.code === NOTHING_LEFT) {
        return { key: `${REQUEST}.nothingLeft`, place: null };
      }
      // The requester's withdrawal once an approver has decided: the record's own reason.
      if (field === 'approvalSteps' && detail.code === DECIDED) {
        return { key: 'administration.purchaseRequests.reasons.decided', place: null };
      }
      // An RFQ still holds the request, one detail each (OD-28.3; P3 plan §7.8).
      if (RFQ_DETAIL.test(field) && detail.code === CITED) {
        return detail.message === DRAFT
          ? { key: CITED_DRAFT, place: null }
          : { key: `${REQUEST}.cited`, place: null, params: { number: detail.message } };
      }
      if (line !== null && isOneOf(LINE_PROBLEMS, detail.code)) {
        return { key: `${REQUEST}.${detail.code}`, place: { line: Number(line[1]) } };
      }
      if (cut !== null && isOneOf(CUT_PROBLEMS, detail.code)) {
        return { key: `${REQUEST}.${detail.code}`, place: { cut: Number(cut[1]) } };
      }
      return null;
    // A new line naming a retired item — said as the submission's `itemInactive` is.
    case ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE:
      return line !== null && line[2] === 'itemId'
        ? { key: `${REQUEST}.itemInactive`, place: { line: Number(line[1]) } }
        : null;
    case ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED:
      return field === 'requester' ? { key: `${REQUEST}.requester.exited`, place: null } : null;
    case ErrorCodes.ADMINISTRATION_APPROVAL_CHAIN_MISSING:
      return field === 'approval' && isOneOf(ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS, detail.code)
        ? { key: `${REQUEST}.chain.${detail.code}`, place: null }
        : null;
    // The create files a request on its requester's copy, under the top bar's choice (ADR-028).
    case ErrorCodes.VALIDATION_FAILED:
      return field === 'branchId' && detail.code === 'OUT_OF_REACH'
        ? { key: `${REQUEST}.branchOutOfReach`, place: null }
        : null;
    default:
      return null;
  }
};

/** Every detail of a request's refusal this module words, each with its place, in the order sent. */
export const requestRefusalWords = (error: unknown): RequestRefusalWord[] => {
  if (!(error instanceof ApiError)) return [];
  return (error.details ?? []).flatMap((detail) => {
    const worded = requestWording(error.code, detail);
    return worded === null ? [] : [worded];
  });
};

/** The words beside one line's item, or beside one cut's box — the first detail placed there. */
export const requestRefusalAt = (
  words: readonly RequestRefusalWord[],
  place: { line: number } | { cut: number },
): string | undefined =>
  words.find((word) =>
    word.place === null
      ? false
      : 'line' in place
        ? 'line' in word.place && word.place.line === place.line
        : 'cut' in word.place && word.place.cut === place.cut,
  )?.key;

/**
 * The alert box's sentence: the details this form shows beside no box, in the reader's words — a
 * line's, on a form with no line boxes, prefixed by its line's number — each sentence once, the
 * drafts that hold a request in one that counts them, else the code's own sentence. `shown` says
 * which places the form draws beside a box.
 */
export const requestRefusalAlert = (
  error: unknown,
  locale: Locale,
  t: (key: string, params?: Record<string, string | number>) => string,
  shown: (place: { line: number } | { cut: number }) => boolean = () => false,
): string => {
  const alone = requestRefusalWords(error).filter(
    (word) => word.place === null || !shown(word.place),
  );
  if (alone.length === 0) return errorMessage(error, locale);
  const drafts = alone.filter((word) => word.key === CITED_DRAFT).length;
  const sentences = alone.map((word) => {
    if (word.key === CITED_DRAFT) {
      return t(pluralKey(CITED_DRAFTS, locale, drafts), { count: drafts });
    }
    return word.place !== null && 'line' in word.place
      ? t(`${REQUEST}.onLine`, {
          n: formatNumber(word.place.line + 1, locale),
          words: t(word.key),
        })
      : t(word.key, word.params);
  });
  return [...new Set(sentences)].join(' ');
};

/**
 * Which places the editor draws beside a box: a line's, while the line the refused save sent at
 * that index is still on the form. A line removed since has no box left to be worded beside, so
 * its words go to the alert with its number.
 */
export const linesShownOnForm =
  (sentKeys: readonly string[], lines: readonly { key: string }[]) =>
  (place: { line: number } | { cut: number }): boolean =>
    'line' in place && lines.some((line) => line.key === sentKeys[place.line]);

/** Every catalog key `requestRefusalWords` can answer — what the module's i18n spec checks. */
export const REQUEST_REFUSAL_KEYS: readonly string[] = [
  ...REQUESTER_PROBLEMS.map((code) => `${REQUEST}.requester.${code}`),
  `${REQUEST}.requester.exited`,
  `${REQUEST}.noLines`,
  `${REQUEST}.copyMoved`,
  `${REQUEST}.nothingLeft`,
  'administration.purchaseRequests.reasons.decided',
  `${REQUEST}.cited`,
  ...PLURAL_FORMS.map((form) => `${CITED_DRAFTS}.${form}`),
  ...LINE_PROBLEMS.map((code) => `${REQUEST}.${code}`),
  ...CUT_PROBLEMS.map((code) => `${REQUEST}.${code}`),
  ...ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS.map((code) => `${REQUEST}.chain.${code}`),
  `${REQUEST}.branchOutOfReach`,
  `${REQUEST}.onLine`,
];
