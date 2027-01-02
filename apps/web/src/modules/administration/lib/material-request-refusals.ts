// What the server refuses of a material request, worded (P6 plan §4.4, §9.4; P6.W1b, P6.W2). What it refuses of any
// request is said in the purchase request's words (`requestWording`): a line whose item is gone or retired, a
// decision's cuts. Worded here is what is its own: the store it asks, an item no store keeps, a unit that is no
// longer the item's, something of it already given out, a stock issue of it in draft, which the detail's message
// names by its writer and its day (P6.3), and the chain of its own kind, which an administrator finds by the
// kind's name; and that its department left its branch, which a submission may be refused for too.
//
// Its alert says each thing refused on a line of its own, and names a line by its item, as the other
// documents of the warehouses do: its record numbers none.
//
// THE EDITOR IS TOLD WHAT TO CHANGE ON IT, where the record's dialogs are told to edit the request: of its
// store, and of an item whose unit changed.
import {
  ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS,
  ErrorCodes,
  type AdministrationApprovalUnitProblem,
  type AdministrationMaterialRequestCancelProblem,
  type AdministrationMaterialRequestDraftProblem,
  type AdministrationMaterialRequestSubmitProblem,
  type AdministrationStockLegProblem,
  type ApiErrorDetail,
  type Locale,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import {
  requestWording,
  stockRefusalAlert,
  type RequestRefusalPlace,
  type StockAlertOptions,
} from './refusals';

const P = 'administration.materialRequests';
const E = 'administration.materialRequests.editor';
/** What an item no store keeps is called on any document of the warehouses. */
const NOT_STOCKED_WORDS = 'administration.stockAdjustments.refusals.notStocked';
/** What marks such a line on the record too. */
const UNIT_CHANGED_WORDS = `${P}.lines.unitChanged`;
/** What a top bar on another branch is said as, where there is a form to save again. */
const OUT_OF_REACH_WORDS = 'administration.purchaseRequests.refusals.branchOutOfReach';

/** What the editor says in place of the record's words, for it is where the thing is changed. */
const ON_THE_FORM: Readonly<Record<string, string>> = {
  [`${P}.refusals.otherBranch`]: `${E}.otherBranch`,
  [`${P}.refusals.warehouseInactive`]: 'administration.purchaseOrders.refusals.warehouseInactive',
  [UNIT_CHANGED_WORDS]: 'administration.stockAdjustments.editor.pickAgain',
};

/** Where one detail is said: on its store, or as any request's. */
export type MaterialRefusalPlace = NonNullable<RequestRefusalPlace> | { warehouse: true };

export interface MaterialRefusalWord {
  /** The catalog key that words it. */
  key: string;
  /** Its place, or null for the whole request. */
  place: MaterialRefusalPlace | null;
  /** What the detail itself says: whose draft issue holds the request, and since when. */
  said?: string;
}

const OTHER_BRANCH = 'otherBranch' satisfies AdministrationMaterialRequestDraftProblem;
const TWICE = 'duplicateLine' satisfies AdministrationMaterialRequestDraftProblem;
const NOT_STOCKED = 'notStocked' satisfies AdministrationMaterialRequestSubmitProblem;
const ISSUED = 'issued' satisfies AdministrationMaterialRequestCancelProblem;
const DRAFT_ISSUE = 'draft' satisfies AdministrationMaterialRequestCancelProblem;
const UNIT_CHANGED = 'unitChanged' satisfies AdministrationStockLegProblem;
const RETIRED = 'inactive' satisfies AdministrationStockLegProblem;
const COPY_MOVED = 'copyMoved' satisfies AdministrationApprovalUnitProblem;

const ITEM_DETAIL = /^lines\.(\d+)\.itemId$/u;
const LINE_ID_DETAIL = /^lines\.(\d+)\.lineId$/u;
const ISSUED_DETAIL = /^lines\.\d+\.issuedQty$/u;

/** What a material request alone is refused for, or null. */
const ownWording = (code: string, detail: ApiErrorDetail): MaterialRefusalWord | null => {
  const field = detail.field ?? '';
  const is = (at: string, problem: string): boolean => field === at && detail.code === problem;
  const item = ITEM_DETAIL.exec(field);
  const twice = LINE_ID_DETAIL.exec(field);
  const ofItem = (problem: string, key: string): MaterialRefusalWord | null =>
    item !== null && detail.code === problem
      ? { key, place: { line: Number(item[1]), part: 'itemId' } }
      : null;
  switch (code) {
    case ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED:
      if (is('warehouseId', OTHER_BRANCH)) {
        return { key: `${P}.refusals.otherBranch`, place: { warehouse: true } };
      }
      if (twice !== null && detail.code === TWICE) {
        return {
          key: `${P}.refusals.duplicateLine`,
          place: { line: Number(twice[1]), part: 'lineId' },
        };
      }
      if (is('departmentId', COPY_MOVED)) return { key: `${P}.refusals.copyMoved`, place: null };
      // One detail for each line something was given of: it is said of the request, once.
      if (ISSUED_DETAIL.test(field) && detail.code === ISSUED) {
        return { key: `${P}.refusals.issued`, place: null };
      }
      if (is('issues', DRAFT_ISSUE)) {
        return { key: `${P}.refusals.draftIssue`, place: null, said: detail.message };
      }
      return ofItem(NOT_STOCKED, NOT_STOCKED_WORDS);
    case ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE:
      return is('warehouseId', RETIRED)
        ? { key: `${P}.refusals.warehouseInactive`, place: { warehouse: true } }
        : null;
    case ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED:
      return ofItem(UNIT_CHANGED, UNIT_CHANGED_WORDS);
    case ErrorCodes.ADMINISTRATION_APPROVAL_CHAIN_MISSING: {
      const problem = ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS.find((one) => is('approval', one));
      return problem === undefined ? null : { key: `${P}.refusals.chain.${problem}`, place: null };
    }
    default:
      return null;
  }
};

/** Every detail of its refusal this module words, each with its place, in the order sent. */
export const materialRefusalWords = (error: unknown, onForm = false): MaterialRefusalWord[] => {
  if (!(error instanceof ApiError)) return [];
  return (error.details ?? []).flatMap((detail): MaterialRefusalWord[] => {
    const worded: MaterialRefusalWord | null =
      ownWording(error.code, detail) ?? requestWording(error.code, detail);
    if (worded === null) return [];
    const { key, place, said } = worded;
    return [
      {
        key: (onForm ? ON_THE_FORM[key] : undefined) ?? key,
        place,
        ...(said === undefined ? {} : { said }),
      },
    ];
  });
};

/** The words of the first detail placed there, for the box that draws it. */
export const materialRefusalAt = (
  words: readonly MaterialRefusalWord[],
  at: { warehouse: true } | { line: number; part: 'itemId' | 'lineId' | 'qty' },
): string | undefined =>
  words.find(({ place }) => {
    if (place === null) return false;
    if ('warehouse' in at) return 'warehouse' in place;
    return 'line' in place && place.line === at.line && place.part === at.part;
  })?.key;

/** The alert's sentence for its refusal. */
export const materialRefusalAlert = (
  error: unknown,
  locale: Locale,
  t: (key: string, params?: Record<string, string | number>) => string,
  {
    onForm = false,
    ...options
  }: StockAlertOptions<MaterialRefusalPlace> & {
    /** Whether it is the editor that says it. */
    onForm?: boolean;
  } = {},
): string =>
  stockRefusalAlert(
    error,
    materialRefusalWords(error, onForm),
    // What the server said of the draft is laid out in its own direction inside the sentence.
    ({ key, said }) => (said === undefined ? t(key) : t(key, { issue: `\u2068${said}\u2069` })),
    locale,
    t,
    options,
  );

/**
 * Why no request can be begun, by the refusal of the stores it might ask: what is wrong with who asks, or a
 * top bar on a branch that is not theirs. Null for any other failure, which is the read's own.
 */
export const materialStartKey = (error: unknown): string | null => {
  const key = materialRefusalWords(error)[0]?.key;
  if (key === undefined) return null;
  return key === OUT_OF_REACH_WORDS ? `${E}.branchOutOfReach` : key;
};

/** Every catalog key `materialRefusalWords` answers of its own: what the module's i18n spec checks. */
export const MATERIAL_REFUSAL_KEYS: readonly string[] = [
  `${P}.refusals.otherBranch`,
  `${P}.refusals.duplicateLine`,
  `${P}.refusals.issued`,
  `${P}.refusals.draftIssue`,
  `${P}.refusals.warehouseInactive`,
  `${P}.refusals.copyMoved`,
  ...ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS.map((problem) => `${P}.refusals.chain.${problem}`),
  NOT_STOCKED_WORDS,
  UNIT_CHANGED_WORDS,
  ...Object.values(ON_THE_FORM),
  `${E}.branchOutOfReach`,
];
