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
  ADMINISTRATION_QUOTATION_FILE_PROBLEMS,
  ADMINISTRATION_STOCK_LEVEL_FIELDS,
  ErrorCodes,
  parseAdministrationNumber,
  type AdministrationGoodsReceiptDraftProblem,
  type AdministrationGoodsReceiptPostProblem,
  type AdministrationOpeningBalanceDraftProblem,
  type AdministrationOpeningBalancePostProblem,
  type AdministrationPurchaseOrderAction,
  type AdministrationPurchaseOrderCancelProblem,
  type AdministrationPurchaseOrderCloseProblem,
  type AdministrationPurchaseOrderDraftProblem,
  type AdministrationPurchaseOrderPrintProblem,
  type AdministrationPurchaseOrderReceiveProblem,
  type AdministrationMaterialRequestRemainderProblem,
  type AdministrationPurchaseOrderRemainderProblem,
  type AdministrationPurchaseOrderSubmitProblem,
  type AdministrationPurchaseRequestCancelProblem,
  type AdministrationPurchaseRequestDecisionProblem,
  type AdministrationPurchaseRequestDraftProblem,
  type AdministrationPurchaseRequestRemainderProblem,
  type AdministrationPurchaseRequestSubmitProblem,
  type AdministrationQuotationDuplicateField,
  type AdministrationQuotationProblem,
  type AdministrationRfqAwardProblem,
  type AdministrationRfqCloseProblem,
  type AdministrationRfqIssueProblem,
  type AdministrationRfqPrintProblem,
  type AdministrationRfqSourceProblem,
  type AdministrationRfqStatus,
  type AdministrationSeparationOfDutiesPair,
  type AdministrationStockAdjustmentDraftProblem,
  type AdministrationStockAdjustmentSubmitProblem,
  type AdministrationStockDocumentPrintProblem,
  type AdministrationStockLegProblem,
  type AdministrationSupplierReturnDraftProblem,
  type AdministrationSupplierReturnPostProblem,
  type ApiErrorDetail,
  type Locale,
} from '@ecms/contracts';
import { ApiError, getActiveBranch, unansweredAs } from '../../../shared/lib/api-client';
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
  | 'stockTracked'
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
    // An item's unit, which a document line already names in it, or in which something of it has moved
    // (design §2.3.4; P2 plan §4.4; P5.2).
    case ErrorCodes.ADMINISTRATION_ITEM_UNIT_LOCKED:
      return detail.field === 'unitId' && isOneOf(ADMINISTRATION_ITEM_UNIT_LOCKS, detail.code)
        ? ['unitId', 'administration.refusals.unitLocked']
        : null;
    // Whether it is a stock item, once stock of it has moved: no document's line locks that (P5.2).
    case ErrorCodes.ADMINISTRATION_ITEM_KIND_LOCKED:
      return detail.field === 'stockTracked' && detail.code === 'stockMovement'
        ? ['stockTracked', 'administration.refusals.kindLocked']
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
  'administration.refusals.kindLocked',
  'administration.refusals.branchOutOfReach',
];

/**
 * A save refused for a moved `version` (409 `STALE_DOCUMENT`): someone saved the record since the
 * form opened. The form rebases on the record as it now is, so the next Save is judged against it.
 */
export const isStaleRefusal = (error: unknown): boolean =>
  error instanceof ApiError && error.code === ErrorCodes.STALE_DOCUMENT;

/**
 * Whether a save that failed may have been stored all the same: it left and no answer came, or the
 * server broke while it answered. A refusal stored nothing, and what never left did not either.
 */
export const maybeStored = (error: unknown): boolean =>
  error instanceof ApiError ? error.status >= 500 : unansweredAs(error) === 'outcomeUnknown';

/** Whether the server refused a record's read, as against a read that failed. */
export const readRefused = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 403 || error.status === 404);

/**
 * Whether the award of a draft order was refused because the DRAFT moved: out of the reader's reach
 * (403, 404), or a draft no more (422 `ADMINISTRATION_INVALID_TRANSITION`). The order's own read says
 * where it stands now, so this one is neither a read that failed nor news for a toast.
 */
export const draftMoved = (error: unknown): boolean =>
  readRefused(error) ||
  (error instanceof ApiError && error.code === ErrorCodes.ADMINISTRATION_INVALID_TRANSITION);

/** Whether what was asked for is not there, or is out of the reader's reach: the server says no more. */
export const wasNotFound = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 404;

/**
 * Whether a record that was not found may be one of another branch: the top bar holds one branch, and
 * the server answers for a record outside it as for one that does not exist.
 */
export const mayBeOfAnotherBranch = (error: unknown): boolean =>
  wasNotFound(error) && getActiveBranch() !== null;

export { carryEdits } from '../../../shared/lib/form-edits';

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

/** What of a line a detail names: its item, its quantity, or the line itself by the id it was sent. */
type RequestLinePart = 'itemId' | 'lineId' | 'qty';

/** Where one detail of a request's refusal is said, and what of a line it refuses. */
export type RequestRefusalPlace = { line: number; part: RequestLinePart } | { cut: number } | null;

export interface RequestRefusalWord {
  /** The catalog key that words it. */
  key: string;
  place: RequestRefusalPlace;
  /** What the sentence names: the RFQ that holds the request, by its number. */
  params?: Record<string, string>;
  /** That RFQ's id, for the screen that may open it (P3.W1). */
  rfqId?: string;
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
const ORDERED = 'ordered' satisfies AdministrationPurchaseRequestCancelProblem;
const CITED = 'cited' satisfies AdministrationPurchaseRequestCancelProblem;
/** What a citing RFQ's detail says in place of a number it has none of yet. */
const DRAFT = 'draft' satisfies AdministrationRfqStatus;
/** The drafts that hold a request: they have no number to tell them apart, so they are counted. */
const CITED_DRAFTS = 'administration.purchaseRequests.refusals.citedDrafts';
const CITED_DRAFT = `${CITED_DRAFTS}.one`;

const LINE_DETAIL = /^lines\.(\d+)\.(itemId|lineId|qty)$/u;
const CUT_DETAIL = /^cuts\.(\d+)\.(qty|lineId)$/u;
const ORDERED_DETAIL = /^lines\.\d+\.orderedQty$/u;
const RFQ_DETAIL = /^rfqs\.([0-9a-f]{24})$/u;

/** One detail of a request's refusal in this module's words, with its place, or null for none of them. */
export const requestWording = (code: string, detail: ApiErrorDetail): RequestRefusalWord | null => {
  const field = detail.field ?? '';
  const line = LINE_DETAIL.exec(field);
  const linePlace =
    line === null ? null : { line: Number(line[1]), part: line[2] as RequestLinePart };
  const cut = CUT_DETAIL.exec(field);
  const rfqId = RFQ_DETAIL.exec(field)?.[1];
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
      // Something on it is ordered, one detail for each line (OD-28 A; P4 plan §7.7): the request
      // cannot be cancelled whichever line it is, so it is said of the request, once.
      if (ORDERED_DETAIL.test(field) && detail.code === ORDERED) {
        return { key: `${REQUEST}.ordered`, place: null };
      }
      // An RFQ still holds the request, one detail each (OD-28.3; P3 plan §7.8).
      if (rfqId !== undefined && detail.code === CITED) {
        return detail.message === DRAFT
          ? { key: CITED_DRAFT, place: null }
          : { key: `${REQUEST}.cited`, place: null, params: { number: detail.message }, rfqId };
      }
      if (linePlace !== null && isOneOf(LINE_PROBLEMS, detail.code)) {
        return { key: `${REQUEST}.${detail.code}`, place: linePlace };
      }
      if (cut !== null && isOneOf(CUT_PROBLEMS, detail.code)) {
        return { key: `${REQUEST}.${detail.code}`, place: { cut: Number(cut[1]) } };
      }
      return null;
    // A new line naming a retired item — said as the submission's `itemInactive` is.
    case ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE:
      return linePlace?.part === 'itemId'
        ? { key: `${REQUEST}.itemInactive`, place: linePlace }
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

type Translate = (key: string, params?: Record<string, string | number>) => string;

/**
 * One sentence of the alert box and, where it names one, the RFQ it names (P3.W1), or the numbers of
 * the purchase orders it names (P4.W1), in the order it says them.
 */
export interface RefusalSentence {
  text: string;
  rfq?: { id: string; number: string };
  orders?: readonly string[];
}

/**
 * The purchase orders a refused cancel says hold the request, each once: a line's detail carries in
 * its `message` the numbers of the orders that hold the line, or a sentence for the log when the API
 * knew of none, which is not one of them.
 */
export const orderedNumbers = (error: unknown): string[] => [
  ...new Set(
    (error instanceof ApiError ? (error.details ?? []) : [])
      .filter(({ field, code }) => ORDERED_DETAIL.test(field ?? '') && code === ORDERED)
      .flatMap(({ message }) => message.split(', '))
      .filter((one) => parseAdministrationNumber(one)?.kind === 'purchaseOrder'),
  ),
];

/** That a request is ordered, so it is not cancelled whole: on which orders, where that is known. */
export const orderedSentence = (
  orders: readonly string[],
  locale: Locale,
  t: Translate,
): RefusalSentence =>
  orders.length === 0
    ? { text: t(`${REQUEST}.ordered`) }
    : {
        text: t(`${REQUEST}.orderedBy`, { numbers: orders.join(locale === 'ar' ? '، ' : ', ') }),
        orders,
      };

/** Each sentence once, in the order first said. */
const onceEach = (sentences: readonly RefusalSentence[]): RefusalSentence[] =>
  sentences.filter(
    (sentence, index) => sentences.findIndex((one) => one.text === sentence.text) === index,
  );

/**
 * The alert box's sentences: the details this form shows beside no box, in the reader's words — a
 * line's, on a form with no line boxes, prefixed by its line's number — each sentence once, the
 * drafts that hold a request in one that counts them and the orders in one that names them, else the
 * code's own sentence. `shown` says which places the form draws beside a box, and `itemName` the item
 * of the line at an index, which then takes the place of its number: where the form is gone, no line
 * is numbered any more.
 */
export const requestRefusalSentences = (
  error: unknown,
  locale: Locale,
  t: Translate,
  shown: (place: { line: number } | { cut: number }) => boolean = () => false,
  itemName?: (line: number) => string | undefined,
): RefusalSentence[] => {
  const alone = requestRefusalWords(error).filter(
    (word) => word.place === null || !shown(word.place),
  );
  if (alone.length === 0) return [{ text: errorMessage(error, locale) }];
  const drafts = alone.filter((word) => word.key === CITED_DRAFT).length;
  return onceEach(
    alone.map((word): RefusalSentence => {
      if (word.key === CITED_DRAFT) {
        return { text: t(pluralKey(CITED_DRAFTS, locale, drafts), { count: drafts }) };
      }
      if (word.key === `${REQUEST}.ordered`) {
        return orderedSentence(orderedNumbers(error), locale, t);
      }
      if (word.place !== null && 'line' in word.place) {
        const item = itemName?.(word.place.line);
        const n = formatNumber(word.place.line + 1, locale);
        return {
          text:
            item === undefined
              ? t(`${REQUEST}.onLine`, { n, words: t(word.key) })
              : t(`${RFQ}.onItem`, { item, words: t(word.key) }),
        };
      }
      const number = word.params?.number;
      return {
        text: t(word.key, word.params),
        ...(word.rfqId === undefined || number === undefined
          ? {}
          : { rfq: { id: word.rfqId, number } }),
      };
    }),
  );
};

/** The same sentences as one text, for the box that draws them plain. */
export const requestRefusalAlert = (
  error: unknown,
  locale: Locale,
  t: Translate,
  shown?: (place: { line: number } | { cut: number }) => boolean,
  itemName?: (line: number) => string | undefined,
): string =>
  requestRefusalSentences(error, locale, t, shown, itemName)
    .map((sentence) => sentence.text)
    .join(' ');

/** Every catalog key `requestRefusalWords` can answer — what the module's i18n spec checks. */
export const REQUEST_REFUSAL_KEYS: readonly string[] = [
  ...REQUESTER_PROBLEMS.map((code) => `${REQUEST}.requester.${code}`),
  `${REQUEST}.requester.exited`,
  `${REQUEST}.noLines`,
  `${REQUEST}.copyMoved`,
  `${REQUEST}.nothingLeft`,
  'administration.purchaseRequests.reasons.decided',
  `${REQUEST}.ordered`,
  `${REQUEST}.orderedBy`,
  `${REQUEST}.cited`,
  ...PLURAL_FORMS.map((form) => `${CITED_DRAFTS}.${form}`),
  ...LINE_PROBLEMS.map((code) => `${REQUEST}.${code}`),
  ...CUT_PROBLEMS.map((code) => `${REQUEST}.${code}`),
  ...ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS.map((code) => `${REQUEST}.chain.${code}`),
  `${REQUEST}.branchOutOfReach`,
  `${REQUEST}.onLine`,
];

// ── An RFQ's refusals (P3 plan §4.4, §9.4; P3.W1) ───────────────────────────
//
// An RFQ's refusals name its lines, their sources and its suppliers by their index in the body sent
// (`lines.<i>.sources.<j>.qty`, `supplierIds.<k>`), so whoever words one keeps what it sent. Three
// screens word them: the queue, whose reader never saw the lines numbered and is told which ITEM is
// meant; the editor, beside each box; and the record's dialogs, in their alert, by the item too and
// the purchase request a bad source is of, since the record does not number its lines. A detail nobody
// words here leaves the code's own sentence, which `FRIENDLY` holds for every code an RFQ act answers.

const RFQ = 'administration.rfqs.refusals';

/**
 * Where one detail of an RFQ's refusal is said: in a line's head (`line`), beside one of its sources
 * (`source`), under that source's quantity (`qty`), or on an invited supplier (`supplier`).
 */
export interface RfqRefusalPlace {
  line?: number;
  source?: number;
  qty?: true;
  supplier?: number;
}

export interface RfqRefusalWord {
  /** The catalog key that words it. */
  key: string;
  /** Its place, or null for what no box of any screen shows. */
  place: RfqRefusalPlace | null;
}

// Held to the contracts' own vocabularies, as the request's are above.
const RFQ_OWN_REQUESTER_PROBLEMS = [
  'noEmployee',
] as const satisfies readonly AdministrationPurchaseRequestDraftProblem[];
/** Said in the purchase request's own words: they name the reader's placement, not a document. */
const RFQ_SHARED_REQUESTER_PROBLEMS = [
  'unplaced',
  'placementMismatch',
] as const satisfies readonly AdministrationPurchaseRequestDraftProblem[];
const SOURCE_PROBLEMS = [
  'notSourceable',
  'duplicateSource',
] as const satisfies readonly AdministrationRfqSourceProblem[];
const QTY_TOO_LARGE = 'qtyTooLarge' satisfies AdministrationRfqSourceProblem;
const MIXED_ITEMS = 'mixedItems' satisfies AdministrationRfqSourceProblem;
const RFQ_NO_LINES = 'noLines' satisfies AdministrationRfqIssueProblem;
const NO_SUPPLIERS = 'noSuppliers' satisfies AdministrationRfqIssueProblem;
const MISSING = 'missing' satisfies AdministrationRfqIssueProblem;
const NOT_FUTURE = 'notFuture' satisfies AdministrationRfqIssueProblem;
const NOT_REACHED = 'notReached' satisfies AdministrationRfqCloseProblem;
const PAPER_NOT_AVAILABLE = 'notAvailable' satisfies AdministrationRfqPrintProblem;
const NOT_INVITED = 'notInvited' satisfies AdministrationRfqPrintProblem;

const SOURCE_DETAIL = /^lines\.(\d+)\.sources\.(\d+)(\.qty)?$/u;
const RFQ_LINE_DETAIL = /^lines\.(\d+)\.(itemId|sources)$/u;
const SUPPLIER_DETAIL = /^supplierIds\.(\d+)$/u;

const rfqWording = (code: string, detail: ApiErrorDetail): RfqRefusalWord | null => {
  const field = detail.field ?? '';
  const source = SOURCE_DETAIL.exec(field);
  const line = RFQ_LINE_DETAIL.exec(field);
  const supplier = SUPPLIER_DETAIL.exec(field);
  switch (code) {
    case ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED:
      if (source !== null) {
        const place = { line: Number(source[1]), source: Number(source[2]) };
        if (source[3] !== undefined) {
          return detail.code === QTY_TOO_LARGE
            ? { key: `${RFQ}.qtyTooLarge`, place: { ...place, qty: true } }
            : null;
        }
        return isOneOf(SOURCE_PROBLEMS, detail.code)
          ? { key: `${RFQ}.${detail.code}`, place }
          : null;
      }
      if (line !== null && line[2] === 'sources' && detail.code === MIXED_ITEMS) {
        return { key: `${RFQ}.mixedItems`, place: { line: Number(line[1]) } };
      }
      if (field === 'requester' && isOneOf(RFQ_OWN_REQUESTER_PROBLEMS, detail.code)) {
        return { key: `${RFQ}.requester.${detail.code}`, place: null };
      }
      if (field === 'requester' && isOneOf(RFQ_SHARED_REQUESTER_PROBLEMS, detail.code)) {
        return { key: `${REQUEST}.requester.${detail.code}`, place: null };
      }
      if (field === 'lines' && detail.code === RFQ_NO_LINES) {
        return { key: `${RFQ}.noLines`, place: null };
      }
      if (field === 'supplierIds' && detail.code === NO_SUPPLIERS) {
        return { key: `${RFQ}.noSuppliers`, place: null };
      }
      if (field === 'subject' && detail.code === MISSING) {
        return { key: `${RFQ}.subjectMissing`, place: null };
      }
      if (field === 'responseDueAt') {
        if (detail.code === MISSING) return { key: `${RFQ}.responseDueMissing`, place: null };
        if (detail.code === NOT_FUTURE) return { key: `${RFQ}.responseDuePassed`, place: null };
        // The close, before its time: the record's own reason beside the disabled button.
        if (detail.code === NOT_REACHED) {
          return { key: 'administration.rfqs.reasons.beforeDue', place: null };
        }
      }
      if (field === 'kind' && detail.code === PAPER_NOT_AVAILABLE) {
        return { key: `${RFQ}.paperNotAvailable`, place: null };
      }
      if (field === 'supplierId' && detail.code === NOT_INVITED) {
        return { key: `${RFQ}.notInvited`, place: null };
      }
      return null;
    // A line's item, or an invited supplier, retired since it was chosen.
    case ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE:
      if (line !== null && line[2] === 'itemId') {
        return { key: `${RFQ}.itemInactive`, place: { line: Number(line[1]) } };
      }
      return supplier === null
        ? null
        : { key: `${RFQ}.supplierInactive`, place: { supplier: Number(supplier[1]) } };
    case ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED:
      return field === 'requester' ? { key: `${RFQ}.requester.exited`, place: null } : null;
    // The create files a draft on the buyer's own branch, under the top bar's choice (ADR-028).
    case ErrorCodes.VALIDATION_FAILED:
      return field === 'branchId' && detail.code === 'OUT_OF_REACH'
        ? { key: `${RFQ}.branchOutOfReach`, place: null }
        : null;
    default:
      return null;
  }
};

/** Every detail of an RFQ's refusal this module words, each with its place, in the order sent. */
export const rfqRefusalWords = (error: unknown): RfqRefusalWord[] => {
  if (!(error instanceof ApiError)) return [];
  return (error.details ?? []).flatMap((detail) => {
    const worded = rfqWording(error.code, detail);
    return worded === null ? [] : [worded];
  });
};

const samePlace = (a: RfqRefusalPlace, b: RfqRefusalPlace): boolean =>
  a.line === b.line && a.source === b.source && a.qty === b.qty && a.supplier === b.supplier;

/** The catalog key of the first detail placed there, for the box that draws it. */
export const rfqRefusalAt = (
  words: readonly RfqRefusalWord[],
  place: RfqRefusalPlace,
): string | undefined =>
  words.find((word) => word.place !== null && samePlace(word.place, place))?.key;

/** What an RFQ's alert is told by the screen that shows it. */
export interface RfqRefusalOptions {
  /** Which places the screen draws beside a box; none when it draws none. */
  shown?: (place: RfqRefusalPlace) => boolean;
  /** The supplier at an index of what was sent, or of the record: its sentence names it. */
  supplierName?: (index: number) => string | undefined;
  /**
   * The item of the line at an index, on a screen whose reader never saw the lines numbered; the
   * line's number says which one everywhere else.
   */
  itemName?: (line: number) => string | undefined;
  /**
   * The number of the purchase request a line's source is of, beside its item: a line may join
   * several, and the reader has to know which one to take off.
   */
  requestNumber?: (line: number, source: number) => string | undefined;
}

/**
 * The alert's sentence for an RFQ's refusal: the details the screen shows beside no box, each
 * sentence once, in the order sent, else the code's own. A line's words say which line — by its
 * number, or by its item where the screen names items, with the request of a bad source where it
 * names those too — and two bad sources of one line that would read alike are said once.
 */
export const rfqRefusalAlert = (
  error: unknown,
  locale: Locale,
  t: Translate,
  { shown = () => false, supplierName, itemName, requestNumber }: RfqRefusalOptions = {},
): string => {
  const alone = rfqRefusalWords(error).filter((word) => word.place === null || !shown(word.place));
  if (alone.length === 0) return errorMessage(error, locale);
  const sentences = alone.map(({ key, place }): string => {
    if (place?.supplier !== undefined) {
      const name = supplierName?.(place.supplier);
      return name === undefined ? errorMessage(error, locale) : t(key, { name });
    }
    if (place?.line === undefined) return t(key);
    const item = itemName?.(place.line);
    if (item === undefined) {
      return t(`${REQUEST}.onLine`, { n: formatNumber(place.line + 1, locale), words: t(key) });
    }
    const number =
      place.source === undefined ? undefined : requestNumber?.(place.line, place.source);
    return number === undefined
      ? t(`${RFQ}.onItem`, { item, words: t(key) })
      : t(`${RFQ}.onSource`, { item, number, words: t(key) });
  });
  return [...new Set(sentences)].join(' ');
};

/** Every catalog key `rfqRefusalWords` can answer — what the module's i18n spec checks. */
export const RFQ_REFUSAL_KEYS: readonly string[] = [
  ...RFQ_OWN_REQUESTER_PROBLEMS.map((code) => `${RFQ}.requester.${code}`),
  ...RFQ_SHARED_REQUESTER_PROBLEMS.map((code) => `${REQUEST}.requester.${code}`),
  `${RFQ}.requester.exited`,
  `${RFQ}.branchOutOfReach`,
  ...SOURCE_PROBLEMS.map((code) => `${RFQ}.${code}`),
  `${RFQ}.qtyTooLarge`,
  `${RFQ}.mixedItems`,
  `${RFQ}.itemInactive`,
  `${RFQ}.supplierInactive`,
  `${RFQ}.noLines`,
  `${RFQ}.noSuppliers`,
  `${RFQ}.subjectMissing`,
  `${RFQ}.responseDueMissing`,
  `${RFQ}.responseDuePassed`,
  'administration.rfqs.reasons.beforeDue',
  `${RFQ}.paperNotAvailable`,
  `${RFQ}.notInvited`,
  `${RFQ}.onItem`,
  `${RFQ}.onSource`,
];

// ── A file that did not arrive (P3.W2) ──────────────────────────────────────

/** What a multipart route of the module answers for a file part that it could not read, or that is empty. */
const FILE_PART_PROBLEMS = ['REQUIRED', 'INVALID'] as const;
const FILE_MISSING = `${RFQ}.fileMissing`;

const filePartMissing = (code: string, detail: ApiErrorDetail): boolean =>
  code === ErrorCodes.VALIDATION_FAILED &&
  detail.field === 'file' &&
  isOneOf(FILE_PART_PROBLEMS, detail.code);

/**
 * The word for a file that was sent and could not be read, or had nothing in it, for its box: a
 * quotation's, a signed copy's, one attached to a document, or a supplier's paper.
 */
export const fileMissingKey = (error: unknown): string | undefined =>
  error instanceof ApiError &&
  (error.details ?? []).some((detail) => filePartMissing(error.code, detail))
    ? FILE_MISSING
    : undefined;

// ── A quotation's refusals (P3 plan §4.3, §4.4; P3.W2) ───────────────────────
//
// They are a family of their own: `lines.<i>` is a line of the BODY SENT — the offered rows alone,
// or the stored ones when an edit sent none — where the RFQ's is a line of its draft, and the
// supplier here has a box. A duplicate's own sentence is about names, codes and barcodes, so the
// alert never falls back to it: what was taken is said above the form as well as at its place.

const QUOTATION = 'administration.rfqs.quotations.refusals';

/** Where one detail of a quotation's refusal is said: a line's head or one of its boxes, or a field. */
export interface QuotationRefusalPlace {
  line?: number;
  part?: 'qty' | 'price';
  supplier?: true;
  total?: true;
  notes?: true;
  file?: true;
}

export interface QuotationRefusalWord {
  /** The catalog key that words it. */
  key: string;
  /** Its place, or null for what no box of the editor shows: the replacement's dialog says it. */
  place: QuotationRefusalPlace | null;
}

const QUOTATION_LINE_PROBLEMS = [
  'unknownLine',
  'duplicateLine',
] as const satisfies readonly AdministrationQuotationProblem[];
const QUOTATION_NOT_INVITED = 'notInvited' satisfies AdministrationQuotationProblem;
const QUOTATION_QTY = 'qtyTooLarge' satisfies AdministrationQuotationProblem;
const TOO_LARGE = 'tooLarge' satisfies AdministrationQuotationProblem;
const MISMATCH = 'mismatch' satisfies AdministrationQuotationProblem;
const NOTES_REQUIRED = 'required' satisfies AdministrationQuotationProblem;
const FROZEN = 'frozen' satisfies AdministrationQuotationProblem;
const FILE_GONE = 'fileUnavailable' satisfies AdministrationQuotationProblem;
const QUOTATION_TAKEN = {
  supplierId: { key: `${QUOTATION}.supplierTaken`, place: { supplier: true } },
  fileId: { key: `${QUOTATION}.fileTaken`, place: { file: true } },
} as const satisfies Record<AdministrationQuotationDuplicateField, QuotationRefusalWord>;

const OFFER_DETAIL = /^lines\.(\d+)\.(rfqLineId|offeredQty|unitPrice)$/u;

const quotationWording = (code: string, detail: ApiErrorDetail): QuotationRefusalWord | null => {
  if (filePartMissing(code, detail)) return { key: FILE_MISSING, place: { file: true } };
  const field = detail.field ?? '';
  if (code === ErrorCodes.ADMINISTRATION_DUPLICATE) {
    return field === 'supplierId' || field === 'fileId' ? QUOTATION_TAKEN[field] : null;
  }
  if (code !== ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED) return null;
  const offer = OFFER_DETAIL.exec(field);
  if (offer !== null) {
    const line = Number(offer[1]);
    if (offer[2] === 'rfqLineId') {
      return isOneOf(QUOTATION_LINE_PROBLEMS, detail.code)
        ? { key: `${QUOTATION}.${detail.code}`, place: { line } }
        : null;
    }
    if (offer[2] === 'offeredQty') {
      return detail.code === QUOTATION_QTY
        ? { key: `${QUOTATION}.qtyTooLarge`, place: { line, part: 'qty' } }
        : null;
    }
    return detail.code === TOO_LARGE
      ? { key: `${QUOTATION}.lineTooLarge`, place: { line, part: 'price' } }
      : null;
  }
  switch (field) {
    case 'supplierId':
      return detail.code === QUOTATION_NOT_INVITED
        ? { key: `${RFQ}.notInvited`, place: { supplier: true } }
        : null;
    case 'total':
      if (detail.code === MISMATCH) return { key: `${QUOTATION}.mismatch`, place: { total: true } };
      return detail.code === TOO_LARGE
        ? { key: `${QUOTATION}.totalTooLarge`, place: { total: true } }
        : null;
    case 'notes':
      return detail.code === NOTES_REQUIRED
        ? { key: `${QUOTATION}.notesRequired`, place: { notes: true } }
        : null;
    case 'fileId':
      return isOneOf(ADMINISTRATION_QUOTATION_FILE_PROBLEMS, detail.code)
        ? { key: `${QUOTATION}.${detail.code}`, place: { file: true } }
        : null;
    // The replacement of a file, in its dialog: the closed bidding, or the file as it now is.
    case 'quotationFile':
      if (detail.code === FROZEN) return { key: `${QUOTATION}.frozen`, place: null };
      return detail.code === FILE_GONE
        ? { key: 'administration.rfqs.quotations.reasons.fileUnavailable', place: null }
        : null;
    default:
      return null;
  }
};

/** Every detail of a quotation's refusal this module words, each with its place, in the order sent. */
export const quotationRefusalWords = (error: unknown): QuotationRefusalWord[] => {
  if (!(error instanceof ApiError)) return [];
  return (error.details ?? []).flatMap((detail) => {
    const worded = quotationWording(error.code, detail);
    return worded === null ? [] : [worded];
  });
};

/** The catalog key of the first detail placed there, for the box that draws it. */
export const quotationRefusalAt = (
  words: readonly QuotationRefusalWord[],
  place: QuotationRefusalPlace,
): string | undefined =>
  words.find(
    ({ place: at }) =>
      at !== null &&
      at.line === place.line &&
      at.part === place.part &&
      at.supplier === place.supplier &&
      at.total === place.total &&
      at.notes === place.notes &&
      at.file === place.file,
  )?.key;

/** What a quotation's alert is told by the screen that shows it. */
export interface QuotationRefusalOptions {
  /** Which places the screen draws beside a box; none when it draws none. */
  shown?: (place: QuotationRefusalPlace) => boolean;
  /** The number the reader sees on the line judged at an index, which skips the lines not offered. */
  lineNumber?: (index: number) => number | undefined;
}

/**
 * The alert's sentence for a quotation's refusal: the details the screen shows beside no box, and a
 * duplicate's in any case, each sentence once, in the order sent; else the code's own.
 */
export const quotationRefusalAlert = (
  error: unknown,
  locale: Locale,
  t: Translate,
  { shown = () => false, lineNumber }: QuotationRefusalOptions = {},
): string => {
  const taken = error instanceof ApiError && error.code === ErrorCodes.ADMINISTRATION_DUPLICATE;
  const alone = quotationRefusalWords(error).filter(
    ({ place }) => taken || place === null || !shown(place),
  );
  if (alone.length === 0) return errorMessage(error, locale);
  const sentences = alone.map(({ key, place }): string => {
    const n = place?.line === undefined ? undefined : lineNumber?.(place.line);
    return n === undefined
      ? t(key)
      : t(`${REQUEST}.onLine`, { n: formatNumber(n, locale), words: t(key) });
  });
  return [...new Set(sentences)].join(' ');
};

/** Every catalog key `quotationRefusalWords` can answer — what the module's i18n spec checks. */
export const QUOTATION_REFUSAL_KEYS: readonly string[] = [
  FILE_MISSING,
  ...Object.values(QUOTATION_TAKEN).map(({ key }) => key),
  ...QUOTATION_LINE_PROBLEMS.map((code) => `${QUOTATION}.${code}`),
  `${QUOTATION}.qtyTooLarge`,
  `${QUOTATION}.lineTooLarge`,
  `${RFQ}.notInvited`,
  `${QUOTATION}.mismatch`,
  `${QUOTATION}.totalTooLarge`,
  `${QUOTATION}.notesRequired`,
  ...ADMINISTRATION_QUOTATION_FILE_PROBLEMS.map((code) => `${QUOTATION}.${code}`),
  `${QUOTATION}.frozen`,
  'administration.rfqs.quotations.reasons.fileUnavailable',
];

// ── An award's refusals (P3 plan §7.5; P3.W2) ───────────────────────────────
//
// An award names its choices by their index in the body sent (`selections.<i>.quotationId`), so the
// dialog keeps the order it sent. One choice can be refused for its line and for its offer at once,
// and an offer for several of the ways it is not valid: each is said.

const AWARD = 'administration.rfqs.refusals.award';

/** Where one detail of an award's refusal is said: a line, its chosen offer or justification, or the reason below. */
export interface AwardRefusalPlace {
  line?: number;
  part?: 'offer' | 'justification';
  shortfall?: true;
}

export interface AwardRefusalWord {
  /** The catalog key that words it. */
  key: string;
  /** Its place, or null for what no box shows. */
  place: AwardRefusalPlace | null;
}

const AWARD_EMPTY = 'empty' satisfies AdministrationRfqAwardProblem;
const AWARD_UNKNOWN_LINE = 'unknownLine' satisfies AdministrationRfqAwardProblem;
const AWARD_LINE_PROBLEMS = [
  'duplicateLine',
  'notSourceable',
] as const satisfies readonly AdministrationRfqAwardProblem[];
const AWARD_OFFER_PROBLEMS = [
  'notReceived',
  'noOffer',
  'expired',
  'fileUnavailable',
  'fileBlocked',
  'supplierInactive',
] as const satisfies readonly AdministrationRfqAwardProblem[];
const AWARD_REQUIRED = 'required' satisfies AdministrationRfqAwardProblem;

const SELECTION_DETAIL = /^selections\.(\d+)\.(lineId|quotationId|justification)$/u;

const awardWording = (code: string, detail: ApiErrorDetail): AwardRefusalWord | null => {
  if (code !== ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED) return null;
  const chosen = SELECTION_DETAIL.exec(detail.field ?? '');
  if (chosen !== null) {
    const line = Number(chosen[1]);
    if (chosen[2] === 'lineId') {
      if (detail.code === AWARD_UNKNOWN_LINE) {
        return { key: `${QUOTATION}.unknownLine`, place: { line } };
      }
      return isOneOf(AWARD_LINE_PROBLEMS, detail.code)
        ? { key: `${AWARD}.${detail.code}`, place: { line } }
        : null;
    }
    if (chosen[2] === 'quotationId') {
      return isOneOf(AWARD_OFFER_PROBLEMS, detail.code)
        ? { key: `${AWARD}.${detail.code}`, place: { line, part: 'offer' } }
        : null;
    }
    return detail.code === AWARD_REQUIRED
      ? { key: `${AWARD}.justification`, place: { line, part: 'justification' } }
      : null;
  }
  if (detail.field === 'selections' && detail.code === AWARD_EMPTY) {
    return { key: 'administration.rfqs.dialogs.award.nothing', place: null };
  }
  return detail.field === 'shortfallReason' && detail.code === AWARD_REQUIRED
    ? { key: `${AWARD}.shortfall`, place: { shortfall: true } }
    : null;
};

/** Every detail of an award's refusal this module words, each with its place, in the order sent. */
export const awardRefusalWords = (error: unknown): AwardRefusalWord[] => {
  if (!(error instanceof ApiError)) return [];
  return (error.details ?? []).flatMap((detail) => {
    const worded = awardWording(error.code, detail);
    return worded === null ? [] : [worded];
  });
};

/** The catalog keys of every detail placed there: an offer can be refused for more than one reason. */
export const awardRefusalsAt = (
  words: readonly AwardRefusalWord[],
  place: AwardRefusalPlace,
): string[] =>
  words.flatMap(({ key, place: at }) =>
    at !== null &&
    at.line === place.line &&
    at.part === place.part &&
    at.shortfall === place.shortfall
      ? [key]
      : [],
  );

/** What an award's alert is told by its dialog. */
export interface AwardRefusalOptions {
  /** Which places the dialog draws; none when it draws none. */
  shown?: (place: AwardRefusalPlace) => boolean;
  /** The item of the line chosen at an index, isolated by who hands it: the lines are not numbered. */
  itemName?: (index: number) => string | undefined;
}

/** The alert's sentence for an award's refusal: what no place shows, each sentence once, else the code's own. */
export const awardRefusalAlert = (
  error: unknown,
  locale: Locale,
  t: Translate,
  { shown = () => false, itemName }: AwardRefusalOptions = {},
): string => {
  const alone = awardRefusalWords(error).filter(({ place }) => place === null || !shown(place));
  if (alone.length === 0) return errorMessage(error, locale);
  const sentences = alone.map(({ key, place }): string => {
    const item = place?.line === undefined ? undefined : itemName?.(place.line);
    return item === undefined ? t(key) : t(`${RFQ}.onItem`, { item, words: t(key) });
  });
  return [...new Set(sentences)].join(' ');
};

/** Every catalog key `awardRefusalWords` can answer — what the module's i18n spec checks. */
export const AWARD_REFUSAL_KEYS: readonly string[] = [
  'administration.rfqs.dialogs.award.nothing',
  `${QUOTATION}.unknownLine`,
  ...AWARD_LINE_PROBLEMS.map((code) => `${AWARD}.${code}`),
  ...AWARD_OFFER_PROBLEMS.map((code) => `${AWARD}.${code}`),
  `${AWARD}.justification`,
  `${AWARD}.shortfall`,
];

// ── A purchase order's refusals (P4 plan §4.4, §9.4; P4.W2) ─────────────────
//
// The create, the edit and the submission are judged by one set of rules, so one family words them. The
// editor says a detail beside its box; the submission's dialog says each in its alert, by the item and
// the request it is about, since the record numbers no line. A detail names a line and a source by
// their index in what was judged: the body's lines, or the stored ones at a submission. A print's one
// problem is said here too (P4.W4), by the record's toast.
//
// Two problems carry a number as their message: what is left to the whole order, and the number of the
// approval chain, which is not the place of its band on the policy page (§6.4). One that came without it
// is not worded here, and the code's own sentence stands.
//
// An issued order's cancel is judged on the goods receipts that stand on it, and says it in its alert: one
// was posted, and the order is ended instead; or a draft is to be posted or cancelled first, which its
// message names by its store, whoever wrote it and the day (P5.5).

const ORDER = 'administration.purchaseOrders.refusals';
const ORDER_LINES = 'administration.purchaseOrders.lines';

/**
 * Where one detail of an order's refusal is said: on a line or on one of its sources, beside its
 * quantity or its warehouse where `part` says so; under the adjustment's note; or by the final total.
 */
export interface OrderRefusalPlace {
  line?: number;
  source?: number;
  part?: 'qty' | 'warehouse';
  adjustmentNote?: true;
  finalTotal?: true;
}

export interface OrderRefusalWord {
  /** The catalog key that words it. */
  key: string;
  /** Its place, or null for what no box of any screen shows. */
  place: OrderRefusalPlace | null;
  /** What is left to the whole order, which the words name. */
  left?: number;
  /** The number of the approval chain that the words name. */
  chain?: number;
  /** The draft goods receipt that the words name, as the server says it. */
  said?: string;
}

const ORDER_OWN_REQUESTER_PROBLEMS = [
  'noEmployee',
] as const satisfies readonly AdministrationPurchaseRequestDraftProblem[];
const ORDER_NOT_AWARDED = 'notAwarded' satisfies AdministrationPurchaseOrderDraftProblem;
const NOT_SELECTED = 'notSelected' satisfies AdministrationPurchaseOrderDraftProblem;
const ORDER_LINE_PROBLEMS = [
  'unknownLine',
  'duplicateLine',
] as const satisfies readonly AdministrationPurchaseOrderDraftProblem[];
const NOT_SOURCE = 'notSource' satisfies AdministrationPurchaseOrderDraftProblem;
const DUPLICATE_SOURCE = 'duplicateSource' satisfies AdministrationPurchaseOrderDraftProblem;
const NOT_SOURCEABLE = 'notSourceable' satisfies AdministrationPurchaseOrderDraftProblem;
const ORDER_QTY = 'qtyTooLarge' satisfies AdministrationPurchaseOrderDraftProblem;
const OVER_OFFERED = 'overOffered' satisfies AdministrationPurchaseOrderDraftProblem;
const ORDER_REQUIRED = 'required' satisfies AdministrationPurchaseOrderDraftProblem;
const ORDER_NEGATIVE = 'negative' satisfies AdministrationPurchaseOrderDraftProblem;
const ORDER_TOO_LARGE = 'tooLarge' satisfies AdministrationPurchaseOrderDraftProblem;
const ORDER_NO_LINES = 'noLines' satisfies AdministrationPurchaseOrderSubmitProblem;
const ORDER_MISSING = 'missing' satisfies AdministrationPurchaseOrderSubmitProblem;
const ORDER_PAST = 'past' satisfies AdministrationPurchaseOrderSubmitProblem;
const ORDER_PAPER_NOT_AVAILABLE = 'notAvailable' satisfies AdministrationPurchaseOrderPrintProblem;
const RECEIPT_POSTED = 'posted' satisfies AdministrationPurchaseOrderCancelProblem;
const RECEIPT_DRAFT = 'draft' satisfies AdministrationPurchaseOrderCancelProblem &
  AdministrationPurchaseOrderCloseProblem;
const RECEIPT_NONE = 'none' satisfies AdministrationPurchaseOrderCloseProblem;

const ORDER_LINE_DETAIL =
  /^lines\.(\d+)\.(deliveryWarehouseId|itemId|lineId|qty|quotationLineId)$/u;

/** The whole number a detail carries as its message. */
export const carriedNumber = (detail: ApiErrorDetail): number | null =>
  /^\d+$/u.test(detail.message) ? Number(detail.message) : null;

/** What is left, in the words the record marks a line with; null when the detail carries no number. */
const leftWord = (
  of: 'Offer' | 'Source',
  detail: ApiErrorDetail,
  place: OrderRefusalPlace,
): OrderRefusalWord | null => {
  const left = carriedNumber(detail);
  if (left === null) return null;
  return left === 0
    ? { key: `${ORDER_LINES}.taken${of}None`, place }
    : { key: `${ORDER_LINES}.taken${of}`, place, left };
};

/** One detail about a line, or about one of its sources, on a code that blocks a transition. */
const orderLineWording = (detail: ApiErrorDetail): OrderRefusalWord | null => {
  const field = detail.field ?? '';
  const source = SOURCE_DETAIL.exec(field);
  if (source !== null) {
    const place = { line: Number(source[1]), source: Number(source[2]) };
    if (source[3] !== undefined) {
      return detail.code === ORDER_QTY
        ? leftWord('Source', detail, { ...place, part: 'qty' })
        : null;
    }
    if (detail.code === NOT_SOURCEABLE) return { key: `${ORDER_LINES}.takenSourceNone`, place };
    if (detail.code === NOT_SOURCE) return { key: `${ORDER}.notOfAward`, place };
    return detail.code === DUPLICATE_SOURCE ? { key: `${ORDER}.duplicateSource`, place } : null;
  }
  const line = ORDER_LINE_DETAIL.exec(field);
  if (line === null) return null;
  const place = { line: Number(line[1]) };
  switch (line[2]) {
    case 'quotationLineId':
      return detail.code === NOT_SELECTED ? { key: `${ORDER}.notOfAward`, place } : null;
    case 'lineId':
      return isOneOf(ORDER_LINE_PROBLEMS, detail.code)
        ? { key: `${ORDER}.${detail.code}`, place }
        : null;
    case 'qty':
      return detail.code === OVER_OFFERED
        ? leftWord('Offer', detail, { ...place, part: 'qty' })
        : null;
    case 'deliveryWarehouseId':
      return detail.code === ORDER_MISSING
        ? { key: `${ORDER}.warehouseMissing`, place: { ...place, part: 'warehouse' } }
        : null;
    default:
      return null;
  }
};

const orderWording = (code: string, detail: ApiErrorDetail): OrderRefusalWord | null => {
  const field = detail.field ?? '';
  const is = (at: string, problem: string): boolean => field === at && detail.code === problem;
  switch (code) {
    case ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED: {
      const ofLine = orderLineWording(detail);
      if (ofLine !== null) return ofLine;
      if (field === 'requester' && isOneOf(ORDER_OWN_REQUESTER_PROBLEMS, detail.code)) {
        return { key: `${ORDER}.requester.${detail.code}`, place: null };
      }
      if (field === 'requester' && isOneOf(RFQ_SHARED_REQUESTER_PROBLEMS, detail.code)) {
        return { key: `${REQUEST}.requester.${detail.code}`, place: null };
      }
      if (is('rfqId', ORDER_NOT_AWARDED)) {
        return { key: 'administration.purchaseOrders.editor.notAwarded', place: null };
      }
      if (is('quotationId', NOT_SELECTED)) return { key: `${ORDER}.notOfAward`, place: null };
      if (is('adjustmentNote', ORDER_REQUIRED)) {
        return {
          key: 'administration.rfqs.quotations.fields.notesHint',
          place: { adjustmentNote: true },
        };
      }
      if (is('finalTotal', ORDER_NEGATIVE)) {
        return { key: `${ORDER}.totalNegative`, place: { finalTotal: true } };
      }
      if (is('finalTotal', ORDER_TOO_LARGE)) {
        return {
          key: 'administration.rfqs.quotations.refusals.totalTooLarge',
          place: { finalTotal: true },
        };
      }
      if (is('lines', ORDER_NO_LINES)) return { key: `${ORDER}.noLines`, place: null };
      if (is('expectedDeliveryAt', ORDER_MISSING)) {
        return { key: `${ORDER}.deliveryMissing`, place: null };
      }
      if (is('expectedDeliveryAt', ORDER_PAST))
        return { key: `${ORDER}.deliveryPast`, place: null };
      if (is('expiredOfferNote', ORDER_REQUIRED))
        return { key: `${ORDER}.expiredNote`, place: null };
      if (is('status', ORDER_PAPER_NOT_AVAILABLE)) {
        return { key: `${ORDER}.paperNotAvailable`, place: null };
      }
      if (is('receipts', RECEIPT_POSTED)) return { key: `${ORDER}.receiptPosted`, place: null };
      if (is('receipts', RECEIPT_DRAFT)) {
        return { key: `${ORDER}.receiptDraft`, place: null, said: detail.message };
      }
      if (is('receipts', RECEIPT_NONE)) return { key: `${ORDER}.receiptNone`, place: null };
      return is('departmentId', COPY_MOVED) ? { key: `${ORDER}.copyMoved`, place: null } : null;
    }
    // A warehouse, an item or the supplier, retired since it was chosen.
    case ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE: {
      if (field === 'supplierId') return { key: `${ORDER}.supplierInactive`, place: null };
      const line = ORDER_LINE_DETAIL.exec(field);
      if (line === null) return null;
      const place = { line: Number(line[1]) };
      if (line[2] === 'deliveryWarehouseId') {
        return { key: `${ORDER}.warehouseInactive`, place: { ...place, part: 'warehouse' } };
      }
      return line[2] === 'itemId' ? { key: `${ORDER}.itemInactive`, place } : null;
    }
    case ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED:
      return field === 'requester' ? { key: `${ORDER}.requester.exited`, place: null } : null;
    // The create files a draft on the buyer's own branch, under the top bar's choice (ADR-028).
    case ErrorCodes.VALIDATION_FAILED:
      return is('branchId', 'OUT_OF_REACH')
        ? { key: `${ORDER}.branchOutOfReach`, place: null }
        : null;
    case ErrorCodes.ADMINISTRATION_APPROVAL_CHAIN_MISSING: {
      const chain = carriedNumber(detail);
      return field === 'approval' &&
        chain !== null &&
        isOneOf(ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS, detail.code)
        ? { key: `${ORDER}.chain.${detail.code}`, place: null, chain }
        : null;
    }
    default:
      return null;
  }
};

/** Every detail of an order's refusal this module words, each with its place, in the order sent. */
export const orderRefusalWords = (error: unknown): OrderRefusalWord[] => {
  if (!(error instanceof ApiError)) return [];
  return (error.details ?? []).flatMap((detail) => {
    const worded = orderWording(error.code, detail);
    return worded === null ? [] : [worded];
  });
};

/**
 * One detail in words: a quantity, a chain's number or a draft receipt stands inside its sentence, the
 * last isolated, since it mixes a code with a name.
 */
export const orderRefusalSentence = (
  { key, left, chain, said }: OrderRefusalWord,
  locale: Locale,
  t: Translate,
): string =>
  t(key, {
    ...(left === undefined ? {} : { qty: formatNumber(left, locale) }),
    ...(chain === undefined ? {} : { n: formatNumber(chain, locale) }),
    ...(said === undefined ? {} : { receipt: `\u2068${said}\u2069` }),
  });

const sameOrderPlace = (a: OrderRefusalPlace, b: OrderRefusalPlace): boolean =>
  a.line === b.line &&
  a.source === b.source &&
  a.part === b.part &&
  a.adjustmentNote === b.adjustmentNote &&
  a.finalTotal === b.finalTotal;

/** The first detail placed there, for the box that draws it. */
export const orderRefusalAt = (
  words: readonly OrderRefusalWord[],
  place: OrderRefusalPlace,
): OrderRefusalWord | undefined =>
  words.find((word) => word.place !== null && sameOrderPlace(word.place, place));

/** What an order's alert is told by the screen that shows it. */
export interface OrderRefusalOptions {
  /** Which places the screen draws beside a box; none when it draws none. */
  shown?: (place: OrderRefusalPlace) => boolean;
  /** The item of the line at an index, for a screen that numbers no line; without it, its number. */
  itemName?: (line: number) => string | undefined;
  /** The number of the request that a line's source is of, beside its item. */
  requestNumber?: (line: number, source: number) => string | undefined;
}

/**
 * The alert's sentence for an order's refusal: the details the screen shows beside no box, each once,
 * in the order sent and on a line of its own, for an order may lack a word on every line; else the
 * code's own. A line's words name its item, and its source's request too.
 */
export const orderRefusalAlert = (
  error: unknown,
  locale: Locale,
  t: Translate,
  { shown = () => false, itemName, requestNumber }: OrderRefusalOptions = {},
): string => {
  const alone = orderRefusalWords(error).filter(
    (word) => word.place === null || !shown(word.place),
  );
  if (alone.length === 0) return errorMessage(error, locale);
  const sentences = alone.map((word): string => {
    const words = orderRefusalSentence(word, locale, t);
    const { place } = word;
    if (place?.line === undefined) return words;
    const item = itemName?.(place.line);
    if (item === undefined) {
      return t(`${REQUEST}.onLine`, { n: formatNumber(place.line + 1, locale), words });
    }
    const number =
      place.source === undefined ? undefined : requestNumber?.(place.line, place.source);
    return number === undefined
      ? t(`${RFQ}.onItem`, { item, words })
      : t(`${RFQ}.onSource`, { item, number, words });
  });
  return [...new Set(sentences)].join('\n');
};

/** Every catalog key `orderRefusalWords` can answer — what the module's i18n spec checks. */
export const ORDER_REFUSAL_KEYS: readonly string[] = [
  ...ORDER_OWN_REQUESTER_PROBLEMS.map((code) => `${ORDER}.requester.${code}`),
  ...RFQ_SHARED_REQUESTER_PROBLEMS.map((code) => `${REQUEST}.requester.${code}`),
  `${ORDER}.requester.exited`,
  `${ORDER}.branchOutOfReach`,
  'administration.purchaseOrders.editor.notAwarded',
  `${ORDER}.notOfAward`,
  ...ORDER_LINE_PROBLEMS.map((code) => `${ORDER}.${code}`),
  `${ORDER}.duplicateSource`,
  ...(['Offer', 'Source'] as const).flatMap((of) => [
    `${ORDER_LINES}.taken${of}`,
    `${ORDER_LINES}.taken${of}None`,
  ]),
  'administration.rfqs.quotations.fields.notesHint',
  `${ORDER}.totalNegative`,
  'administration.rfqs.quotations.refusals.totalTooLarge',
  `${ORDER}.warehouseInactive`,
  `${ORDER}.itemInactive`,
  `${ORDER}.supplierInactive`,
  `${ORDER}.noLines`,
  `${ORDER}.warehouseMissing`,
  `${ORDER}.deliveryMissing`,
  `${ORDER}.deliveryPast`,
  `${ORDER}.expiredNote`,
  `${ORDER}.paperNotAvailable`,
  `${ORDER}.receiptPosted`,
  `${ORDER}.receiptDraft`,
  `${ORDER}.receiptNone`,
  `${ORDER}.copyMoved`,
  ...ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS.map((code) => `${ORDER}.chain.${code}`),
  `${REQUEST}.onLine`,
  `${RFQ}.onItem`,
  `${RFQ}.onSource`,
];

// ── The refusals of a cancel of a part (P4 plan §4.4, §7.7; P6 plan §4.4, §7.5; P4.W3, P6.W5a) ──
//
// An order's and a request's name their lines alike, by their index in the body sent, and each says
// what is left in its own words: a family of its own, since `lines.<i>.qty` is a draft's too much in the
// order's family, and `cited` is of the whole request in the request's. An RFQ that holds a chosen line
// is named by its number, and a draft of one, which has none, is said once. A stock issue in draft holds a
// material request that nothing would be left of: it has no number either, and is named by who wrote it and
// the day.

const REMAINDER_LINE_DETAIL = /^lines\.(\d+)\.(lineId|qty)$/u;
/** What the server refuses of each document alike. */
type RemainderProblem = AdministrationMaterialRequestRemainderProblem &
  AdministrationPurchaseOrderRemainderProblem &
  AdministrationPurchaseRequestRemainderProblem;
const REMAINDER_UNKNOWN = 'unknownLine' satisfies RemainderProblem;
const REMAINDER_TWICE = 'duplicateLine' satisfies RemainderProblem;
const REMAINDER_QTY = 'qtyTooLarge' satisfies RemainderProblem;
const REMAINDER_CITED = 'cited' satisfies AdministrationPurchaseRequestRemainderProblem;
const REMAINDER_DRAFT_ISSUE = 'draft' satisfies AdministrationMaterialRequestRemainderProblem;
/** What a cancel of a part finds wrong with its lines together, of each document. */
const REMAINDER_WHOLE = {
  order: ['nothingLeft'],
  request: ['nothingOrdered', 'nothingOpen'],
  material: ['nothingIssued', 'nothingOpen'],
} as const satisfies {
  order: readonly AdministrationPurchaseOrderRemainderProblem[];
  request: readonly AdministrationPurchaseRequestRemainderProblem[];
  material: readonly AdministrationMaterialRequestRemainderProblem[];
};

/** What the server names, as that detail's message, where the act that ends the order is its short-close. */
const ENDS_SHORT = 'close' satisfies AdministrationPurchaseOrderAction;

/** Whose part is cancelled. */
export type RemainderOf = keyof typeof REMAINDER_WHOLE;

const MATERIAL = 'administration.materialRequests.refusals';
/** Where what is said of each document alone is worded. */
const REMAINDER_REFUSALS = {
  order: ORDER,
  request: REQUEST,
  material: MATERIAL,
} as const satisfies Record<RemainderOf, string>;

const REMAINDER_WORDS = {
  order: {
    unknownLine: `${ORDER}.unknownLine`,
    left: `${ORDER}.leftOnLine`,
    leftNone: `${ORDER}.leftOnLineNone`,
  },
  request: {
    unknownLine: `${REQUEST}.unknownLine`,
    left: `${ORDER_LINES}.takenSource`,
    leftNone: `${ORDER_LINES}.takenSourceNone`,
  },
  // An order's say what is left to cancel of a line, and name neither buying nor an order.
  material: {
    unknownLine: `${REQUEST}.unknownLine`,
    left: `${ORDER}.leftOnLine`,
    leftNone: `${ORDER}.leftOnLineNone`,
  },
} as const satisfies Record<RemainderOf, Record<'left' | 'leftNone' | 'unknownLine', string>>;

export interface RemainderRefusalWord {
  /** The catalog key that words it. */
  key: string;
  /** The line sent that it is about, by its index there; null for the whole cancel. */
  place: { line: number; part: 'lineId' | 'qty' } | null;
  /** What is left of the line, which the words name. */
  left?: number;
  /** The RFQ that holds a chosen line, by its number. */
  rfq?: { id: string; number: string };
  /** The stock issue in draft that holds the request: who wrote it, and the day. */
  issue?: string;
}

/** What is left of a line that a cancel asks more of, in the words of its document. */
export const remainderLeftWord = (
  of: RemainderOf,
  left: number,
  place: RemainderRefusalWord['place'] = null,
): RemainderRefusalWord =>
  left === 0
    ? { key: REMAINDER_WORDS[of].leftNone, place }
    : { key: REMAINDER_WORDS[of].left, place, left };

const remainderWording = (
  code: string,
  detail: ApiErrorDetail,
  of: RemainderOf,
): RemainderRefusalWord | null => {
  if (code !== ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED) return null;
  const field = detail.field ?? '';
  const line = REMAINDER_LINE_DETAIL.exec(field);
  if (line !== null) {
    const place = { line: Number(line[1]), part: line[2] as 'lineId' | 'qty' };
    if (place.part === 'qty') {
      const left = carriedNumber(detail);
      return detail.code !== REMAINDER_QTY || left === null
        ? null
        : remainderLeftWord(of, left, place);
    }
    if (detail.code === REMAINDER_UNKNOWN) return { key: REMAINDER_WORDS[of].unknownLine, place };
    // A request's twice named line has no words of its own: the body here names each line once.
    return detail.code === REMAINDER_TWICE && of === 'order'
      ? { key: `${ORDER}.duplicateLine`, place }
      : null;
  }
  if (field === 'lines' && isOneOf(REMAINDER_WHOLE[of], detail.code)) {
    // By the server's word and not the record's: the page may show the order as it was before the answer.
    return of === 'order' && detail.message === ENDS_SHORT
      ? { key: `${ORDER}.nothingLeftClose`, place: null }
      : { key: `${REMAINDER_REFUSALS[of]}.${detail.code}`, place: null };
  }
  if (of === 'material' && field === 'issues' && detail.code === REMAINDER_DRAFT_ISSUE) {
    return {
      key: `${REMAINDER_REFUSALS.material}.remainderDraftIssue`,
      place: null,
      issue: detail.message,
    };
  }
  const rfqId = RFQ_DETAIL.exec(field)?.[1];
  if (of === 'request' && rfqId !== undefined && detail.code === REMAINDER_CITED) {
    return detail.message === DRAFT
      ? { key: `${REQUEST}.remainderCitedDraft`, place: null }
      : {
          key: `${REQUEST}.remainderCited`,
          place: null,
          rfq: { id: rfqId, number: detail.message },
        };
  }
  return null;
};

/** Every detail of a refused cancel of a part that this module words, in the order sent. */
export const remainderRefusalWords = (error: unknown, of: RemainderOf): RemainderRefusalWord[] => {
  if (!(error instanceof ApiError)) return [];
  return (error.details ?? []).flatMap((detail) => {
    const worded = remainderWording(error.code, detail, of);
    return worded === null ? [] : [worded];
  });
};

/** One detail in words: a quantity, an RFQ's number or a draft's writer stands inside its sentence. */
export const remainderRefusalSentence = (
  { key, left, rfq, issue }: RemainderRefusalWord,
  locale: Locale,
  t: Translate,
): string =>
  t(key, {
    ...(left === undefined ? {} : { qty: formatNumber(left, locale) }),
    ...(rfq === undefined ? {} : { number: rfq.number }),
    // Laid out in its own direction, as the cancel of a whole request says it.
    ...(issue === undefined ? {} : { issue: `\u2068${issue}\u2069` }),
  });

/**
 * The alert's sentences for a refused cancel of a part: the details its dialog shows beside no box,
 * each once, a line's by its item, and an RFQ's with what its link needs; else the code's own.
 */
export const remainderRefusalSentences = (
  error: unknown,
  of: RemainderOf,
  locale: Locale,
  t: Translate,
  {
    shown,
    itemName,
  }: {
    /** Whether the dialog draws the words of a line sent beside its box. */
    shown: (line: number) => boolean;
    /** The item of a line sent, isolated by who hands it. */
    itemName: (line: number) => string | undefined;
  },
): RefusalSentence[] => {
  const alone = remainderRefusalWords(error, of).filter(
    ({ place }) => place === null || place.part !== 'qty' || !shown(place.line),
  );
  if (alone.length === 0) return [{ text: errorMessage(error, locale) }];
  return onceEach(
    alone.map((word): RefusalSentence => {
      const words = remainderRefusalSentence(word, locale, t);
      const item = word.place === null ? undefined : itemName(word.place.line);
      return {
        text: item === undefined ? words : t(`${RFQ}.onItem`, { item, words }),
        ...(word.rfq === undefined ? {} : { rfq: word.rfq }),
      };
    }),
  );
};

/** Every catalog key `remainderRefusalWords` can answer — what the module's i18n spec checks. */
export const REMAINDER_REFUSAL_KEYS: readonly string[] = [
  ...Object.values(REMAINDER_WORDS).flatMap((words) => Object.values(words)),
  `${ORDER}.duplicateLine`,
  ...REMAINDER_WHOLE.order.map((code) => `${ORDER}.${code}`),
  `${ORDER}.nothingLeftClose`,
  ...REMAINDER_WHOLE.request.map((code) => `${REQUEST}.${code}`),
  ...REMAINDER_WHOLE.material.map((code) => `${REMAINDER_REFUSALS.material}.${code}`),
  `${REMAINDER_REFUSALS.material}.remainderDraftIssue`,
  `${REQUEST}.remainderCited`,
  `${REQUEST}.remainderCitedDraft`,
  `${RFQ}.onItem`,
];

// ── A stock adjustment's refusals (P5 plan §4.4, §7.3; P5.W1b, P5.W1c) ──────
//
// A draft's save finds a store that takes no adjustment, an item no store keeps, or a line the draft no
// longer has; the submission, what it still lacks and whether its chain has anyone to decide it; the
// decision that posts, what the store no longer holds, or an item counted in another unit since. One
// family words them. A detail names a line by its index in the document, which its item then names.
//
// A SHORT LINE'S DETAIL CARRIES A NUMBER as its message: what there was of its item at that line's turn,
// after the lines before it, so it is said as what is available and not as what the store holds. A
// chain's message is the server's English and no number, unlike an order's: an adjustment has one chain.

const ADJUSTMENT = 'administration.stockAdjustments.refusals';
const ADJUSTMENT_LINES = 'administration.stockAdjustments.lines';

type AdjustmentLinePart = 'itemId' | 'lineId' | 'qty' | 'reason';

/**
 * Where one detail of an adjustment's refusal is said: on a part of a line (`lineId` is the line itself),
 * or on its store.
 */
export type AdjustmentRefusalPlace =
  { line: number; part: AdjustmentLinePart } | { warehouse: true };

export interface AdjustmentRefusalWord {
  /** The catalog key that words it. */
  key: string;
  /** Its place, or null for the whole document. */
  place: AdjustmentRefusalPlace | null;
  /** What there is of the line's item, which the words name. */
  left?: number;
}

const NOT_STOCKED = 'notStocked' satisfies AdministrationStockAdjustmentDraftProblem &
  AdministrationStockLegProblem;
const ADJUSTMENT_NO_LINES = 'noLines' satisfies AdministrationStockAdjustmentSubmitProblem;
const REASON_WORDS = 'required' satisfies AdministrationStockAdjustmentSubmitProblem;
const EVIDENCE_MISSING = 'evidenceMissing' satisfies AdministrationStockAdjustmentSubmitProblem;
const INSUFFICIENT = 'insufficientStock' satisfies AdministrationStockLegProblem;
const UNIT_CHANGED = 'unitChanged' satisfies AdministrationStockAdjustmentSubmitProblem &
  AdministrationStockLegProblem;
const RETIRED = 'inactive' satisfies AdministrationStockLegProblem;
/** What an edit says of a `lineId` it cannot keep. */
const ADJUSTMENT_LINE_IDS = [
  'unknownLine',
  'duplicateLine',
] as const satisfies readonly AdministrationStockAdjustmentDraftProblem[];

const ADJUSTMENT_LINE_DETAIL = /^lines\.(\d+)\.(itemId|lineId|qty|reason)$/u;

/** What there is for a line that asks more, in the words that mark it on the record too. */
export const shortLineWord = (
  left: number,
  place: AdjustmentRefusalWord['place'] = null,
): AdjustmentRefusalWord =>
  left === 0
    ? { key: `${ADJUSTMENT_LINES}.shortNone`, place }
    : { key: `${ADJUSTMENT_LINES}.short`, place, left };

/** The print's, of the three documents of the warehouses alike: it has no paper as it stands now. */
const STOCK_PAPER_NOT_AVAILABLE = 'notAvailable' satisfies AdministrationStockDocumentPrintProblem;

const adjustmentWording = (
  code: string,
  detail: ApiErrorDetail,
  pending: boolean,
): AdjustmentRefusalWord | null => {
  const field = detail.field ?? '';
  const is = (at: string, problem: string): boolean => field === at && detail.code === problem;
  const at = ADJUSTMENT_LINE_DETAIL.exec(field);
  const place = at === null ? null : { line: Number(at[1]), part: at[2] as AdjustmentLinePart };
  const ofLine = (part: AdjustmentLinePart, problem: string): boolean =>
    place?.part === part && detail.code === problem;
  switch (code) {
    case ErrorCodes.VALIDATION_FAILED:
      // The branch is the store's: one the reader may write to, outside the choice in the top bar.
      return is('branchId', 'OUT_OF_REACH')
        ? { key: `${ADJUSTMENT}.branchOutOfReach`, place: { warehouse: true } }
        : null;
    case ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED:
      if (place?.part === 'lineId') {
        return isOneOf(ADJUSTMENT_LINE_IDS, detail.code)
          ? { key: `${ADJUSTMENT}.${detail.code}`, place }
          : null;
      }
      if (ofLine('itemId', NOT_STOCKED)) return { key: `${ADJUSTMENT}.notStocked`, place };
      if (ofLine('itemId', UNIT_CHANGED)) return { key: `${ADJUSTMENT}.unitChanged`, place };
      if (ofLine('reason', REASON_WORDS)) return { key: `${ADJUSTMENT}.reasonMissing`, place };
      if (is('lines', ADJUSTMENT_NO_LINES)) return { key: `${ADJUSTMENT}.noLines`, place: null };
      if (is('attachments', EVIDENCE_MISSING)) {
        return { key: `${ADJUSTMENT}.evidenceMissing`, place: null };
      }
      if (is('status', STOCK_PAPER_NOT_AVAILABLE)) {
        return { key: `${ADJUSTMENT}.paperNotAvailable`, place: null };
      }
      // A draft may go to another department; one submitted holds the one it went under.
      return is('departmentId', COPY_MOVED)
        ? { key: `${ADJUSTMENT}.${pending ? 'copyMovedPending' : 'copyMoved'}`, place: null }
        : null;
    case ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE:
      return is('warehouseId', RETIRED)
        ? { key: `${ADJUSTMENT}.warehouseInactive`, place: { warehouse: true } }
        : null;
    case ErrorCodes.ADMINISTRATION_INSUFFICIENT_STOCK: {
      const left = carriedNumber(detail);
      return left !== null && ofLine('qty', INSUFFICIENT) ? shortLineWord(left, place) : null;
    }
    case ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED:
      return ofLine('itemId', UNIT_CHANGED) ? { key: `${ADJUSTMENT}.unitChanged`, place } : null;
    case ErrorCodes.ADMINISTRATION_APPROVAL_CHAIN_MISSING:
      return field === 'approval' && isOneOf(ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS, detail.code)
        ? { key: `${ADJUSTMENT}.chain.${detail.code}`, place: null }
        : null;
    default:
      return null;
  }
};

/**
 * Every detail of an adjustment's refusal this module words, each with its place, in the order sent.
 * `pending` says the adjustment waits for its approval: a department that moved then has another remedy.
 */
export const adjustmentRefusalWords = (
  error: unknown,
  pending = false,
): AdjustmentRefusalWord[] => {
  if (!(error instanceof ApiError)) return [];
  return (error.details ?? []).flatMap((detail) => {
    const worded = adjustmentWording(error.code, detail, pending);
    return worded === null ? [] : [worded];
  });
};

/** One detail in words: what there is of a line's item stands inside its sentence. */
export const adjustmentRefusalSentence = (
  { key, left }: AdjustmentRefusalWord,
  locale: Locale,
  t: Translate,
): string => t(key, left === undefined ? {} : { qty: formatNumber(left, locale) });

const sameAdjustmentPlace = (a: AdjustmentRefusalPlace, b: AdjustmentRefusalPlace): boolean =>
  'warehouse' in a || 'warehouse' in b
    ? 'warehouse' in a && 'warehouse' in b
    : a.line === b.line && a.part === b.part;

/** The first detail placed there, for the box that draws it. */
export const adjustmentRefusalAt = (
  words: readonly AdjustmentRefusalWord[],
  place: AdjustmentRefusalPlace,
): AdjustmentRefusalWord | undefined =>
  words.find((word) => word.place !== null && sameAdjustmentPlace(word.place, place));

/** What the alert of a stock document's refusal is told by the screen that shows it. */
export interface StockAlertOptions<Place> {
  /** Which places the screen draws beside a box; none when it draws none. */
  shown?: (place: Place) => boolean;
  /** The item of the line at an index, for a screen that numbers no line; without it, its number. */
  itemName?: (line: number) => string | undefined;
}

/**
 * The alert's sentence for a stock document's refusal: the details the screen shows beside no box, each
 * once, in the order sent and on a line of its own; else the code's own.
 */
export const stockRefusalAlert = <Place extends object, Word extends { place: Place | null }>(
  error: unknown,
  words: readonly Word[],
  sentenceOf: (word: Word) => string,
  locale: Locale,
  t: Translate,
  { shown = () => false, itemName }: StockAlertOptions<Place>,
): string => {
  const alone = words.filter(({ place }) => place === null || !shown(place));
  if (alone.length === 0) return errorMessage(error, locale);
  const sentences = alone.map((word): string => {
    const said = sentenceOf(word);
    const { place } = word;
    if (place === null || !('line' in place) || typeof place.line !== 'number') return said;
    const item = itemName?.(place.line);
    return item === undefined
      ? t(`${REQUEST}.onLine`, { n: formatNumber(place.line + 1, locale), words: said })
      : t(`${RFQ}.onItem`, { item, words: said });
  });
  return [...new Set(sentences)].join('\n');
};

/** What an adjustment's alert is told by the screen that shows it. */
export interface AdjustmentRefusalOptions extends StockAlertOptions<AdjustmentRefusalPlace> {
  /** Whether the adjustment waits for its approval, as at a decision and a return. */
  pending?: boolean;
}

/** The alert's sentence for an adjustment's refusal. */
export const adjustmentRefusalAlert = (
  error: unknown,
  locale: Locale,
  t: Translate,
  { pending = false, ...options }: AdjustmentRefusalOptions = {},
): string =>
  stockRefusalAlert(
    error,
    adjustmentRefusalWords(error, pending),
    (word) => adjustmentRefusalSentence(word, locale, t),
    locale,
    t,
    options,
  );

/**
 * Whether a refused approval is one that only an edit of the adjustment answers, so whoever decides is
 * told to return or reject it. A department that moved and a store retired since are not: neither act
 * mends them.
 */
export const adjustmentNeedsAmendment = (error: unknown): boolean =>
  error instanceof ApiError &&
  (error.code === ErrorCodes.ADMINISTRATION_INSUFFICIENT_STOCK ||
    error.code === ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED ||
    adjustmentRefusalWords(error).some(({ key }) => key === `${ADJUSTMENT}.notStocked`));

/** Every catalog key `adjustmentRefusalAlert` can say — what the module's i18n spec checks. */
export const ADJUSTMENT_REFUSAL_KEYS: readonly string[] = [
  `${ADJUSTMENT}.noLines`,
  `${ADJUSTMENT}.notStocked`,
  `${ADJUSTMENT}.reasonMissing`,
  `${ADJUSTMENT}.evidenceMissing`,
  `${ADJUSTMENT}.paperNotAvailable`,
  `${ADJUSTMENT}.copyMoved`,
  `${ADJUSTMENT}.copyMovedPending`,
  `${ADJUSTMENT}.warehouseInactive`,
  `${ADJUSTMENT}.branchOutOfReach`,
  ...ADJUSTMENT_LINE_IDS.map((code) => `${ADJUSTMENT}.${code}`),
  `${ADJUSTMENT_LINES}.short`,
  `${ADJUSTMENT_LINES}.shortNone`,
  `${ADJUSTMENT}.unitChanged`,
  ...ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS.map((code) => `${ADJUSTMENT}.chain.${code}`),
  `${REQUEST}.onLine`,
  `${RFQ}.onItem`,
];

// ── An opening balance's refusals (P5 plan §4.4, §7.7; P5.W2) ───────────────
//
// A draft's save finds a store that takes no opening, a count dated after today, or an item that cannot
// stand in one: retired, kept in no store, named twice, counted in another unit since, or moved there
// already. The posting asks the same of its items again, in the ledger's own codes, and that somebody
// else post it. One family words them all, each item by its line's index in the document.
//
// ONLY AN ITEM'S FIRST MOVEMENT (ADR-050 decision 6): one that has moved there stays refused, so its words
// name the way out, an adjustment.

const OPENING = 'administration.openingBalances.refusals';

/** Where one detail of an opening's refusal is said: on a line's item, on its store, or on its count date. */
export type OpeningRefusalPlace =
  { line: number; part: 'itemId' } | { warehouse: true } | { date: true };

export interface OpeningRefusalWord {
  /** The catalog key that words it. */
  key: string;
  /** Its place, or null for the whole document. */
  place: OpeningRefusalPlace | null;
}

const FUTURE_COUNT = 'future' satisfies AdministrationOpeningBalanceDraftProblem;
const DUPLICATE_ITEM = 'duplicateItem' satisfies AdministrationOpeningBalanceDraftProblem;
const NOTHING_COUNTED = 'noLines' satisfies AdministrationOpeningBalancePostProblem;
const ALREADY_MOVED = 'alreadyMoved' satisfies AdministrationStockLegProblem;
/** Whoever wrote or edited an opening does not post it. */
const PREPARED_IT = 'OB1' satisfies AdministrationSeparationOfDutiesPair;

const OPENING_LINE_DETAIL = /^lines\.(\d+)\.itemId$/u;

const openingWording = (code: string, detail: ApiErrorDetail): OpeningRefusalWord | null => {
  const field = detail.field ?? '';
  const is = (at: string, problem: string): boolean => field === at && detail.code === problem;
  const at = OPENING_LINE_DETAIL.exec(field);
  const ofItem = (problem: string, key: string): OpeningRefusalWord | null =>
    at !== null && detail.code === problem
      ? { key, place: { line: Number(at[1]), part: 'itemId' } }
      : null;
  switch (code) {
    case ErrorCodes.VALIDATION_FAILED:
      return is('branchId', 'OUT_OF_REACH')
        ? { key: `${ADJUSTMENT}.branchOutOfReach`, place: { warehouse: true } }
        : null;
    case ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE:
      return is('warehouseId', RETIRED)
        ? { key: `${OPENING}.warehouseInactive`, place: { warehouse: true } }
        : ofItem(RETIRED, `${REQUEST}.itemInactive`);
    case ErrorCodes.ADMINISTRATION_ITEM_INACTIVE:
      return ofItem(RETIRED, `${REQUEST}.itemInactive`);
    case ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED:
      if (is('asOfDate', FUTURE_COUNT)) return { key: `${OPENING}.future`, place: { date: true } };
      if (is('lines', NOTHING_COUNTED)) return { key: `${OPENING}.noLines`, place: null };
      return (
        ofItem(NOT_STOCKED, `${ADJUSTMENT}.notStocked`) ??
        ofItem(DUPLICATE_ITEM, `${OPENING}.duplicateItem`)
      );
    case ErrorCodes.ADMINISTRATION_OPENING_BALANCE_NOT_FIRST:
      return ofItem(ALREADY_MOVED, `${OPENING}.alreadyMoved`);
    case ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED:
      return ofItem(UNIT_CHANGED, `${OPENING}.unitChanged`);
    case ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES:
      // The words of the act's own reason: who may not, and who does.
      return is('actor', PREPARED_IT)
        ? { key: 'administration.openingBalances.reasons.separationOfDuties', place: null }
        : null;
    default:
      return null;
  }
};

/** Every detail of an opening's refusal this module words, each with its place, in the order sent. */
export const openingRefusalWords = (error: unknown): OpeningRefusalWord[] => {
  if (!(error instanceof ApiError)) return [];
  return (error.details ?? []).flatMap((detail) => openingWording(error.code, detail) ?? []);
};

const sameOpeningPlace = (a: OpeningRefusalPlace, b: OpeningRefusalPlace): boolean => {
  if ('line' in a) return 'line' in b && a.line === b.line;
  return 'warehouse' in a ? 'warehouse' in b : 'date' in b;
};

/** The first detail placed there, for the box that draws it. */
export const openingRefusalAt = (
  words: readonly OpeningRefusalWord[],
  place: OpeningRefusalPlace,
): OpeningRefusalWord | undefined =>
  words.find((word) => word.place !== null && sameOpeningPlace(word.place, place));

/** The alert's sentence for an opening's refusal. */
export const openingRefusalAlert = (
  error: unknown,
  locale: Locale,
  t: Translate,
  options: StockAlertOptions<OpeningRefusalPlace> = {},
): string =>
  stockRefusalAlert(error, openingRefusalWords(error), ({ key }) => t(key), locale, t, options);

/**
 * Whether a refused posting is one that only an edit of the opening answers: an item that cannot stand in
 * it, or no line at all. Whoever makes that edit no longer posts it, so the poster is told who should.
 */
export const openingNeedsAmendment = (error: unknown): boolean =>
  openingRefusalWords(error).some(
    ({ key, place }) => (place !== null && 'line' in place) || key === `${OPENING}.noLines`,
  );

/** Every catalog key `openingRefusalAlert` can say — what the module's i18n spec checks. */
export const OPENING_REFUSAL_KEYS: readonly string[] = [
  `${ADJUSTMENT}.branchOutOfReach`,
  `${ADJUSTMENT}.notStocked`,
  `${REQUEST}.itemInactive`,
  `${OPENING}.warehouseInactive`,
  `${OPENING}.future`,
  `${OPENING}.noLines`,
  `${OPENING}.duplicateItem`,
  `${OPENING}.alreadyMoved`,
  `${OPENING}.unitChanged`,
  'administration.openingBalances.reasons.separationOfDuties',
  `${REQUEST}.onLine`,
  `${RFQ}.onItem`,
];

// ── A goods receipt's refusals (P5 plan §4.2, §4.4, §7.4; P5.W3b, P5.W4b) ───
//
// Saving a draft asks its order whether it still takes goods, whether each line is due at the receipt's
// store, and whether no more is accepted than is left to come. An item retired since may be delivered,
// but none of it accepted, so its words belong beside what was accepted, as those of too much do.
//
// The posting asks the order the same again, and what a save lets pass: that something came, and why the
// rest was refused. Its items are the ledger's to judge, in codes of its own, and nobody who approved the
// order posts what came on it. A CHANGED UNIT IS SAID IN THE RECEIPT'S WORDS: the code's own ask for the
// quantity to be written again, and a receipt is in its order's unit.

const RECEIPT = 'administration.goodsReceipts.refusals';

/** Where one detail of a receipt's refusal is said: on a line, by its place among those the server judged. */
export interface ReceiptRefusalPlace {
  line: number;
  part: 'acceptedQty' | 'itemId' | 'poLineId' | 'reason' | 'reasonCode';
}

export interface ReceiptRefusalWord {
  /** The catalog key that words it. */
  key: string;
  /** Its place, or null for the order, the store and its branch, which no box of the form shows. */
  place: ReceiptRefusalPlace | null;
  /** What is still to come of the line, which the words name. */
  left?: number;
}

const ELSEWHERE = 'otherWarehouse' satisfies AdministrationGoodsReceiptDraftProblem &
  AdministrationPurchaseOrderReceiveProblem;
const NOT_RECEIVABLE = 'notReceivable' satisfies AdministrationPurchaseOrderReceiveProblem;
const OVER_TO_COME = 'qtyTooLarge' satisfies AdministrationPurchaseOrderReceiveProblem;
const RECEIPT_LINE_IDS = [
  'unknownLine',
  'duplicateLine',
] as const satisfies readonly AdministrationPurchaseOrderReceiveProblem[];
const NOTHING_CAME = 'noLines' satisfies AdministrationGoodsReceiptPostProblem;
/** What a posting asks of a reason and a save does not, by the box that lacks it, as the record marks it. */
const RECEIPT_REASONS = {
  reasonCode: {
    problem: 'missing' satisfies AdministrationGoodsReceiptPostProblem,
    key: 'administration.goodsReceipts.lines.reasonMissing',
  },
  reason: {
    problem: 'required' satisfies AdministrationGoodsReceiptPostProblem,
    key: 'administration.goodsReceipts.lines.reasonWordsMissing',
  },
} as const;
/** Whoever approved an order does not post what came on it. */
const APPROVED_IT = 'A2' satisfies AdministrationSeparationOfDutiesPair;

const RECEIPT_LINE_DETAIL = /^lines\.(\d+)\.(acceptedQty|itemId|poLineId|reason|reasonCode)$/u;

/** What is left of a line that accepts more: the server's words and the form's own, before it is asked. */
export const overToComeWord = (
  left: number,
  place: ReceiptRefusalPlace | null = null,
): ReceiptRefusalWord =>
  left === 0
    ? { key: `${RECEIPT}.qtyNone`, place }
    : { key: `${RECEIPT}.qtyTooLarge`, place, left };

const receiptWording = (code: string, detail: ApiErrorDetail): ReceiptRefusalWord | null => {
  const field = detail.field ?? '';
  const is = (at: string, problem: string): boolean => field === at && detail.code === problem;
  const at = RECEIPT_LINE_DETAIL.exec(field);
  const place =
    at === null ? null : { line: Number(at[1]), part: at[2] as ReceiptRefusalPlace['part'] };
  const ofItem = (problem: string, key: string): ReceiptRefusalWord | null =>
    place?.part === 'itemId' && detail.code === problem ? { key, place } : null;
  switch (code) {
    case ErrorCodes.VALIDATION_FAILED:
      return is('branchId', 'OUT_OF_REACH')
        ? { key: `${ADJUSTMENT}.branchOutOfReach`, place: null }
        : null;
    // The save's code for a retired item, and the posting's.
    case ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE:
    case ErrorCodes.ADMINISTRATION_ITEM_INACTIVE:
      return ofItem(RETIRED, `${RECEIPT}.itemInactive`);
    case ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED:
      return ofItem(UNIT_CHANGED, `${RECEIPT}.unitChanged`);
    case ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES:
      return is('actor', APPROVED_IT)
        ? { key: 'administration.goodsReceipts.reasons.separationOfDuties', place: null }
        : null;
    case ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED: {
      if (is('lines', NOTHING_CAME)) return { key: `${RECEIPT}.noLines`, place: null };
      if (is('status', STOCK_PAPER_NOT_AVAILABLE)) {
        return { key: `${RECEIPT}.paperNotAvailable`, place: null };
      }
      if (is('purchaseOrderId', NOT_RECEIVABLE)) {
        return { key: `${RECEIPT}.notReceivable`, place: null };
      }
      if (is('warehouseId', ELSEWHERE)) return { key: `${RECEIPT}.otherWarehouse`, place: null };
      if (place?.part === 'poLineId') {
        if (detail.code === ELSEWHERE) return { key: `${RECEIPT}.lineOtherWarehouse`, place };
        return isOneOf(RECEIPT_LINE_IDS, detail.code)
          ? { key: `${RECEIPT}.${detail.code}`, place }
          : null;
      }
      if (place?.part === 'reasonCode' || place?.part === 'reason') {
        const { problem, key } = RECEIPT_REASONS[place.part];
        return detail.code === problem ? { key, place } : null;
      }
      if (place?.part !== 'acceptedQty' || detail.code !== OVER_TO_COME) return null;
      const left = carriedNumber(detail);
      return left === null ? null : overToComeWord(left, place);
    }
    default:
      return null;
  }
};

/** Every detail of a receipt's refusal this module words, each with its place, in the order sent. */
export const receiptRefusalWords = (error: unknown): ReceiptRefusalWord[] => {
  if (!(error instanceof ApiError)) return [];
  return (error.details ?? []).flatMap((detail) => receiptWording(error.code, detail) ?? []);
};

/** One detail in words: what is still to come of its line stands inside its sentence. */
export const receiptRefusalSentence = (
  { key, left }: ReceiptRefusalWord,
  locale: Locale,
  t: Translate,
): string => t(key, left === undefined ? {} : { qty: formatNumber(left, locale) });

/** The first detail placed there, for the box that draws it. */
export const receiptRefusalAt = (
  words: readonly ReceiptRefusalWord[],
  place: ReceiptRefusalPlace,
): ReceiptRefusalWord | undefined =>
  words.find((word) => word.place?.line === place.line && word.place.part === place.part);

/** The alert's sentence for a receipt's refusal. */
export const receiptRefusalAlert = (
  error: unknown,
  locale: Locale,
  t: Translate,
  options: StockAlertOptions<ReceiptRefusalPlace> = {},
): string =>
  stockRefusalAlert(
    error,
    receiptRefusalWords(error),
    (word) => receiptRefusalSentence(word, locale, t),
    locale,
    t,
    options,
  );

/** Every catalog key `receiptRefusalAlert` can say — what the module's i18n spec checks. */
export const RECEIPT_REFUSAL_KEYS: readonly string[] = [
  `${ADJUSTMENT}.branchOutOfReach`,
  `${RECEIPT}.notReceivable`,
  `${RECEIPT}.otherWarehouse`,
  ...RECEIPT_LINE_IDS.map((code) => `${RECEIPT}.${code}`),
  `${RECEIPT}.lineOtherWarehouse`,
  `${RECEIPT}.qtyTooLarge`,
  `${RECEIPT}.qtyNone`,
  `${RECEIPT}.itemInactive`,
  `${RECEIPT}.unitChanged`,
  `${RECEIPT}.noLines`,
  `${RECEIPT}.paperNotAvailable`,
  ...Object.values(RECEIPT_REASONS).map(({ key }) => key),
  'administration.goodsReceipts.reasons.separationOfDuties',
  `${REQUEST}.onLine`,
  `${RFQ}.onItem`,
];

// ── A supplier return's refusals (P5 plan §4.2, §4.4, §7.9; P5.W4) ──────────
//
// A save asks its receipt whether it is posted, whether each line is the receipt's and named once, and
// whether no more goes back than is left of it; and that no line corrects the receipt beside one that sends
// goods back. That last is the answer to the form's one question, not a line's: it is said once, there.
//
// The posting asks the receipt again what is left of each line, and the store what it holds of it; each of
// the two says its figure as the detail's message. What the store lacks is said in the adjustment's words,
// as of any document that takes stock out. A CHANGED UNIT IS NOT SAID IN THE CODE'S OWN WORDS, which ask for
// the quantity to be written again: a return is in its receipt's unit, so it waits until the item's is put
// back.

const RETURN = 'administration.supplierReturns.refusals';

type ReturnLinePart = 'grnLineId' | 'itemId' | 'qty' | 'reason';

/**
 * Where one detail of a return's refusal is said: on a line, by its place among those the server judged, or
 * on which of the two kinds the whole return is.
 */
export type ReturnRefusalPlace = { line: number; part: ReturnLinePart } | { kind: true };

export interface ReturnRefusalWord {
  /** The catalog key that words it. */
  key: string;
  /** Its place, or null for the whole return. */
  place: ReturnRefusalPlace | null;
  /** What is left to return of the line, or on hand of its item, which the words name. */
  left?: number;
}

const NOTHING_RETURNED = 'noLines' satisfies AdministrationSupplierReturnPostProblem;
const RETURN_REASON_WORDS = 'required' satisfies AdministrationSupplierReturnPostProblem;
const RECEIPT_NOT_POSTED = 'notPosted' satisfies AdministrationSupplierReturnDraftProblem;
const TWO_KINDS = 'mixed' satisfies AdministrationSupplierReturnDraftProblem;
/** What a save and the posting both ask of a line. */
const OVER_RETURNABLE = 'qtyTooLarge' satisfies AdministrationSupplierReturnDraftProblem &
  AdministrationSupplierReturnPostProblem;
const RETURN_LINE_IDS = [
  'unknownLine',
  'duplicateLine',
] as const satisfies readonly (AdministrationSupplierReturnDraftProblem &
  AdministrationSupplierReturnPostProblem)[];

const RETURN_LINE_DETAIL = /^lines\.(\d+)\.(grnLineId|itemId|qty|reason)$/u;
const RETURN_REASON_CODE = /^lines\.\d+\.reasonCode$/u;

/** What is left of a line that sends back more: the server's words and the form's own, before it is asked. */
export const overReturnableWord = (
  left: number,
  place: ReturnRefusalPlace | null = null,
): ReturnRefusalWord =>
  left === 0 ? { key: `${RETURN}.qtyNone`, place } : { key: `${RETURN}.qtyTooLarge`, place, left };

const returnWording = (code: string, detail: ApiErrorDetail): ReturnRefusalWord | null => {
  const field = detail.field ?? '';
  const is = (at: string, problem: string): boolean => field === at && detail.code === problem;
  const at = RETURN_LINE_DETAIL.exec(field);
  const place = at === null ? null : { line: Number(at[1]), part: at[2] as ReturnLinePart };
  switch (code) {
    case ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED: {
      if (place === null) {
        if (is('lines', NOTHING_RETURNED)) return { key: `${RETURN}.noLines`, place };
        if (is('goodsReceiptId', RECEIPT_NOT_POSTED)) return { key: `${RETURN}.notPosted`, place };
        if (is('status', STOCK_PAPER_NOT_AVAILABLE)) {
          return { key: `${RETURN}.paperNotAvailable`, place };
        }
        return RETURN_REASON_CODE.test(field) && detail.code === TWO_KINDS
          ? { key: `${RETURN}.mixed`, place: { kind: true } }
          : null;
      }
      if (place.part === 'grnLineId') {
        return isOneOf(RETURN_LINE_IDS, detail.code)
          ? { key: `${RETURN}.${detail.code}`, place }
          : null;
      }
      if (place.part === 'reason') {
        return detail.code === RETURN_REASON_WORDS
          ? { key: 'administration.supplierReturns.lines.reasonWordsMissing', place }
          : null;
      }
      if (place.part !== 'qty' || detail.code !== OVER_RETURNABLE) return null;
      const left = carriedNumber(detail);
      return left === null ? null : overReturnableWord(left, place);
    }
    case ErrorCodes.ADMINISTRATION_INSUFFICIENT_STOCK: {
      const there = carriedNumber(detail);
      return there !== null && place?.part === 'qty' && detail.code === INSUFFICIENT
        ? { ...shortLineWord(there), place }
        : null;
    }
    case ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED:
      return place?.part === 'itemId' && detail.code === UNIT_CHANGED
        ? { key: `${RETURN}.unitChanged`, place }
        : null;
    default:
      return null;
  }
};

/** Every detail of a return's refusal this module words, each with its place, in the order sent. */
export const returnRefusalWords = (error: unknown): ReturnRefusalWord[] => {
  if (!(error instanceof ApiError)) return [];
  return (error.details ?? []).flatMap((detail) => returnWording(error.code, detail) ?? []);
};

/** One detail in words: what is left of its line, or on hand of its item, stands inside its sentence. */
export const returnRefusalSentence = (
  { key, left }: ReturnRefusalWord,
  locale: Locale,
  t: Translate,
): string => t(key, left === undefined ? {} : { qty: formatNumber(left, locale) });

const sameReturnPlace = (a: ReturnRefusalPlace, b: ReturnRefusalPlace): boolean =>
  'kind' in a || 'kind' in b ? 'kind' in a && 'kind' in b : a.line === b.line && a.part === b.part;

/** The first detail placed there, for the box that draws it. */
export const returnRefusalAt = (
  words: readonly ReturnRefusalWord[],
  place: ReturnRefusalPlace,
): ReturnRefusalWord | undefined =>
  words.find((word) => word.place !== null && sameReturnPlace(word.place, place));

/** The alert's sentence for a return's refusal. */
export const returnRefusalAlert = (
  error: unknown,
  locale: Locale,
  t: Translate,
  options: StockAlertOptions<ReturnRefusalPlace> = {},
): string =>
  stockRefusalAlert(
    error,
    returnRefusalWords(error),
    (word) => returnRefusalSentence(word, locale, t),
    locale,
    t,
    options,
  );

/** Every catalog key `returnRefusalAlert` can say — what the module's i18n spec checks. */
export const RETURN_REFUSAL_KEYS: readonly string[] = [
  `${RETURN}.noLines`,
  `${RETURN}.notPosted`,
  `${RETURN}.paperNotAvailable`,
  `${RETURN}.mixed`,
  ...RETURN_LINE_IDS.map((code) => `${RETURN}.${code}`),
  `${RETURN}.qtyTooLarge`,
  `${RETURN}.qtyNone`,
  'administration.supplierReturns.lines.reasonWordsMissing',
  `${ADJUSTMENT_LINES}.short`,
  `${ADJUSTMENT_LINES}.shortNone`,
  `${RETURN}.unitChanged`,
  `${REQUEST}.onLine`,
  `${RFQ}.onItem`,
];
