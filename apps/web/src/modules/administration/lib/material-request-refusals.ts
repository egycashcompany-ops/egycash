// What the server refuses of a material request, worded (P6 plan §4.4, §9.4; P6.W1b). What it refuses of any
// request is said in the purchase request's words (`requestWording`): a line whose item is gone or retired, a
// decision's cuts. Worded here is what is its own: the store it asks, an item no store keeps, a unit that is no
// longer the item's, something of it already given out, and the chain of its own kind, which an administrator
// finds by the kind's name; and that its department left its branch, which a submission may be refused for too.
//
// Its alert says each thing refused on a line of its own, and names a line by its item, as the other
// documents of the warehouses do: its record numbers none.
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
  type RequestRefusalWord,
  type StockAlertOptions,
} from './refusals';

const P = 'administration.materialRequests';
/** What an item no store keeps is called on any document of the warehouses. */
const NOT_STOCKED_WORDS = 'administration.stockAdjustments.refusals.notStocked';
/** What marks such a line on the record too. */
const UNIT_CHANGED_WORDS = `${P}.lines.unitChanged`;

const OTHER_BRANCH = 'otherBranch' satisfies AdministrationMaterialRequestDraftProblem;
const NOT_STOCKED = 'notStocked' satisfies AdministrationMaterialRequestSubmitProblem;
const ISSUED = 'issued' satisfies AdministrationMaterialRequestCancelProblem;
const UNIT_CHANGED = 'unitChanged' satisfies AdministrationStockLegProblem;
const RETIRED = 'inactive' satisfies AdministrationStockLegProblem;
const COPY_MOVED = 'copyMoved' satisfies AdministrationApprovalUnitProblem;

const ITEM_DETAIL = /^lines\.(\d+)\.itemId$/u;
const ISSUED_DETAIL = /^lines\.\d+\.issuedQty$/u;

/** What a material request alone is refused for, or null. */
const ownWording = (code: string, detail: ApiErrorDetail): RequestRefusalWord | null => {
  const field = detail.field ?? '';
  const is = (at: string, problem: string): boolean => field === at && detail.code === problem;
  const item = ITEM_DETAIL.exec(field);
  const ofItem = (problem: string, key: string): RequestRefusalWord | null =>
    item !== null && detail.code === problem
      ? { key, place: { line: Number(item[1]), part: 'itemId' } }
      : null;
  switch (code) {
    case ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED:
      if (is('warehouseId', OTHER_BRANCH)) return { key: `${P}.refusals.otherBranch`, place: null };
      if (is('departmentId', COPY_MOVED)) return { key: `${P}.refusals.copyMoved`, place: null };
      // One detail for each line something was given of: it is said of the request, once.
      if (ISSUED_DETAIL.test(field) && detail.code === ISSUED) {
        return { key: `${P}.refusals.issued`, place: null };
      }
      return ofItem(NOT_STOCKED, NOT_STOCKED_WORDS);
    case ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE:
      return is('warehouseId', RETIRED)
        ? { key: `${P}.refusals.warehouseInactive`, place: null }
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
export const materialRefusalWords = (error: unknown): RequestRefusalWord[] => {
  if (!(error instanceof ApiError)) return [];
  return (error.details ?? []).flatMap((detail) => {
    const worded = ownWording(error.code, detail) ?? requestWording(error.code, detail);
    return worded === null ? [] : [worded];
  });
};

/** The alert's sentence for its refusal. */
export const materialRefusalAlert = (
  error: unknown,
  locale: Locale,
  t: (key: string, params?: Record<string, string | number>) => string,
  options: StockAlertOptions<NonNullable<RequestRefusalPlace>> = {},
): string =>
  stockRefusalAlert(error, materialRefusalWords(error), ({ key }) => t(key), locale, t, options);

/** Every catalog key `materialRefusalWords` answers of its own: what the module's i18n spec checks. */
export const MATERIAL_REFUSAL_KEYS: readonly string[] = [
  `${P}.refusals.otherBranch`,
  `${P}.refusals.issued`,
  `${P}.refusals.warehouseInactive`,
  `${P}.refusals.copyMoved`,
  ...ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS.map((problem) => `${P}.refusals.chain.${problem}`),
  NOT_STOCKED_WORDS,
  UNIT_CHANGED_WORDS,
];
