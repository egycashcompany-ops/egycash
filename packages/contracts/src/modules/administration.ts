// Administrative Affairs — what the whole module shares (docs/12-planning/administration-module-design.md
// §2.8, §11.4, §19.4): the master codes (P1a.2, the supplier's in P1b.1), the yearly document
// numbers (P2.1), the people it names (P1a.3), the bound every typed attachment list keeps
// (P1b.1), the one search of its lists, what every document shares from P2.2 — its lines' cap, the
// acts its record offers and the locks its lines put on an item — and from P2.3 why a document may not
// go to its approval chain, the module's events and its notices. An item is «ITM-00001» and a supplier «SUP-00001»
// (OD-05 A), generated, global, permanent and never reused, the way IT's asset and consumable
// codes are; a purchase request is «PR-2026-000001». The formatters and the parsers live here, not
// in the API, because a screen reads a code or a number too (a scanned label, a search) — IT's
// `formatConsumableMemoNumber` precedent.
//
// Names are not folded here: the module folds them with the shared `foldName`
// (`common/fold-name.ts`), so there is one fold for every module (PC-13).
import { z } from 'zod';
import { integer, utf16Max, zod3Number } from '../common/zod-compat.js';
import { PaginationQuerySchema, isYmd, objectId } from '../common/index.js';

/** Each master that takes a generated code: the item (P1a.2) and the supplier (P1b.1). */
export const ADMINISTRATION_MASTER_KINDS = ['item', 'supplier'] as const;
export type AdministrationMasterKind = (typeof ADMINISTRATION_MASTER_KINDS)[number];

/** Each master's prefix: one per kind, and a kind without one does not compile. */
export const ADMINISTRATION_MASTER_CODE_PREFIXES = {
  item: 'ITM',
  supplier: 'SUP',
} as const satisfies Record<AdministrationMasterKind, string>;

/**
 * The width a code pads to. A number past it simply grows wider — «ITM-100000» — rather than
 * being cut, so a code is never ambiguous; only the order of the strings stops being numeric.
 */
export const ADMINISTRATION_MASTER_CODE_DIGITS = 5;

/** A number a code may carry: a whole number from 1, small enough to be counted exactly. */
const isCodeNumber = (seq: number): boolean => Number.isSafeInteger(seq) && seq >= 1;

/**
 * «ITM-00001». Throws on a number no code may carry (0, a negative, a fraction, or one past the
 * safe integers): the counter hands out 1, 2, 3 …, so anything else is a bug upstream, and a
 * code made of it would be stored for ever.
 */
export const formatAdministrationMasterCode = (
  kind: AdministrationMasterKind,
  seq: number,
): string => {
  if (!isCodeNumber(seq)) {
    throw new RangeError(`a ${kind} code takes a whole number from 1, not ${String(seq)}`);
  }
  const digits = String(seq).padStart(ADMINISTRATION_MASTER_CODE_DIGITS, '0');
  return `${ADMINISTRATION_MASTER_CODE_PREFIXES[kind]}-${digits}`;
};

const MASTER_CODE = /^([A-Z]+)-(\d+)$/;

/**
 * The master and number a code names, or null. Only the code the formatter would write is read:
 * «ITM-1» and «ITM-000001» are not «ITM-00001», and a typed code must not find an item under a
 * second spelling of its number. 0, signs, fractions and numbers past the safe integers are null.
 */
export const parseAdministrationMasterCode = (
  code: string,
): { kind: AdministrationMasterKind; seq: number } | null => {
  const match = MASTER_CODE.exec(code);
  if (match === null) return null;
  const kind = ADMINISTRATION_MASTER_KINDS.find(
    (candidate) => ADMINISTRATION_MASTER_CODE_PREFIXES[candidate] === match[1],
  );
  if (kind === undefined) return null;
  const seq = Number(match[2]);
  if (!isCodeNumber(seq)) return null;
  return formatAdministrationMasterCode(kind, seq) === code ? { kind, seq } : null;
};

// ── Document numbers — the yearly series (design §2.8) ──────────────────────
//
// A document takes «PR-2026-000001» when it leaves draft (OD-58 A): one series per document type
// for the whole company, restarted each year, gap-free, never reused. The year is the Cairo
// calendar year of the act's business date (OD-57 A), which the server works out once from the
// act's instant; the formatter takes it as given, so a screen and the server print one number
// one way. More kinds join with their phases, each with its prefix.

/**
 * Each document that takes a yearly number: the purchase request (P2), the RFQ (P3), the order (P4),
 * the documents that move stock, each with its slice of P5, the material request (P6.1), the stock issue
 * (P6.3) and the stock return (P6.4a).
 */
export const ADMINISTRATION_DOCUMENT_KINDS = [
  'purchaseRequest',
  'rfq',
  'purchaseOrder',
  'stockAdjustment',
  'openingBalance',
  'goodsReceipt',
  'supplierReturn',
  'materialRequest',
  'stockIssue',
  'stockReturn',
] as const;
export type AdministrationDocumentKind = (typeof ADMINISTRATION_DOCUMENT_KINDS)[number];

/** Each document's prefix: one per kind, and a kind without one does not compile. */
export const ADMINISTRATION_DOCUMENT_PREFIXES = {
  purchaseRequest: 'PR',
  rfq: 'RFQ',
  purchaseOrder: 'PO',
  stockAdjustment: 'ADJ',
  openingBalance: 'OB',
  goodsReceipt: 'GRN',
  supplierReturn: 'SRN',
  materialRequest: 'MR',
  stockIssue: 'ISS',
  stockReturn: 'RTN',
} as const satisfies Record<AdministrationDocumentKind, string>;

/**
 * The width a document's sequence pads to. As with the master codes, a number past it grows
 * wider — «PR-2026-1000000» — rather than being cut.
 */
export const ADMINISTRATION_DOCUMENT_DIGITS = 6;

/**
 * A year a number may carry: four digits exactly, as `{YYYY}` prints it. The server's year is a
 * Cairo calendar year, so anything else is a bug upstream, and a number made of it would be
 * stored for ever.
 */
const isNumberYear = (year: number): boolean =>
  Number.isSafeInteger(year) && year >= 1000 && year <= 9999;

/**
 * «PR-2026-000001». Throws on a year that is not four digits, and on a sequence no counter hands
 * out (0, a negative, a fraction, one past the safe integers), for the master codes' reason.
 */
export const formatAdministrationNumber = (
  kind: AdministrationDocumentKind,
  year: number,
  seq: number,
): string => {
  if (!isNumberYear(year)) {
    throw new RangeError(`a ${kind} number takes a four-digit year, not ${String(year)}`);
  }
  if (!isCodeNumber(seq)) {
    throw new RangeError(`a ${kind} number takes a whole number from 1, not ${String(seq)}`);
  }
  const digits = String(seq).padStart(ADMINISTRATION_DOCUMENT_DIGITS, '0');
  return `${ADMINISTRATION_DOCUMENT_PREFIXES[kind]}-${String(year)}-${digits}`;
};

const DOCUMENT_NUMBER = /^([A-Z]+)-(\d{4})-(\d+)$/;

/**
 * The document, year and sequence a number names, or null. Only the number the formatter would
 * write is read, as with the master codes: «PR-2026-1» and «PR-2026-0000001» are not
 * «PR-2026-000001», so a typed number never finds a document under a second spelling, and a
 * number typed into the database by hand cannot floor its series (`shared/document-number.ts`).
 */
export const parseAdministrationNumber = (
  value: string,
): { kind: AdministrationDocumentKind; year: number; seq: number } | null => {
  const match = DOCUMENT_NUMBER.exec(value);
  if (match === null) return null;
  const kind = ADMINISTRATION_DOCUMENT_KINDS.find(
    (candidate) => ADMINISTRATION_DOCUMENT_PREFIXES[candidate] === match[1],
  );
  if (kind === undefined) return null;
  const year = Number(match[2]);
  const seq = Number(match[3]);
  if (!isNumberYear(year) || !isCodeNumber(seq)) return null;
  return formatAdministrationNumber(kind, year, seq) === value ? { kind, year, seq } : null;
};

// ── Search — what a person types to find a row (§19.4) ─────────────────────
//
// Every search of the module ends in a pattern that MongoDB matches, and MongoDB refuses one that holds
// a NUL, U+2028 or U+2029: the reader was answered a 500.

/** Never part of what a person looks for: the control characters and the two separators. */
const NOT_SEARCHED = /[\p{Cc}\u2028\u2029]+/gu;

/**
 * The `search` of each list and picker of the module, of `max` characters at most. A run of what nobody
 * looks for reads as one space before the trim and the bound, so a search of nothing else is no search.
 */
export const administrationSearch = (max: number) =>
  z
    .string()
    .overwrite((typed) => typed.replace(NOT_SEARCHED, ' '))
    .trim()
    .check(utf16Max(max))
    .optional();

// ── People — the employees the module names (design §7.8) ───────────────────
//
// A warehouse names its keeper (OD-10 keeper (i)), and from P2 documents name their requesters and
// recipients. The module asks the platform directory, never HR (no `employee.view`, no import of
// HR), under its own keys, and publishes exactly the facts below: who, and where HR places them.
// Nothing about a person is stored here or written by the module.

/** HR's employment status, as the directory answers it; a screen marks `exited` as «left». */
export const ADMINISTRATION_PERSON_STATUSES = [
  'probation',
  'active',
  'onLeave',
  'suspended',
  'exited',
] as const;
export type AdministrationPersonStatus = (typeof ADMINISTRATION_PERSON_STATUSES)[number];

/**
 * The document whose box asks for a person: a warehouse's keeper, a stock issue's recipient (P6.3), or
 * whoever brought the goods of a stock return back (P6.4a). Each is answered within the reach of that
 * document's own keys alone, and to nobody who holds none of them.
 */
export const ADMINISTRATION_PEOPLE_DOCUMENTS = ['warehouse', 'stockIssue', 'stockReturn'] as const;
export type AdministrationPeopleDocument = (typeof ADMINISTRATION_PEOPLE_DOCUMENTS)[number];

const peopleFor = z.enum(ADMINISTRATION_PEOPLE_DOCUMENTS).default('warehouse');

/**
 * The picker's search: the code or the name, matched the way HR's own register matches them, within
 * the reach of the keys of the document it is asked `for`. Only the people who work here today are
 * offered — a new reference never names a leaver — so the query has no status. `branchId` narrows to
 * one branch.
 */
export const ListAdministrationPeopleQuerySchema = PaginationQuerySchema.extend({
  search: administrationSearch(100),
  branchId: objectId().optional(),
  sortBy: z.enum(['name', 'code']).default('name'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
  for: peopleFor,
}).strict();
export type ListAdministrationPeopleQuery = z.infer<typeof ListAdministrationPeopleQuerySchema>;

export const AdministrationPersonIdParamSchema = z.object({ employeeId: objectId() }).strict();

/** One person's read: `for` the same document as the picker's, whose box shows whom it already holds. */
export const AdministrationPersonQuerySchema = z.object({ for: peopleFor }).strict();
export type AdministrationPersonQuery = z.infer<typeof AdministrationPersonQuerySchema>;

/** One person, as the module's screens print them (§7.8): these seven facts and nothing else. */
export interface AdministrationPersonDto {
  employeeId: string;
  code: string;
  fullNameAr: string;
  status: AdministrationPersonStatus;
  branchId: string | null;
  departmentId: string | null;
  jobTitleId: string | null;
}

/**
 * The most entries one typed attachment list holds (design §11.4, list B): a supplier's papers, a
 * purchase request's files, the evidence of a stock adjustment (P5.3) and of an opening balance
 * (P5.4), and what came with a goods receipt (P5.6). It bounds the record's size and keeps one list
 * inside a single read of its files' scan states (§11.5); the write that would add one more is refused
 * (`ADMINISTRATION_ATTACHMENT_LIMIT`), its filter carrying the bound so two racing adds cannot both
 * pass it.
 */
export const ADMINISTRATION_MAX_LIST_ATTACHMENTS = 20;

// ── Request attachments — `administration-request-attachments` (design §11.2; P2.6) ──

/**
 * The file category a request's own files are filed in: a purchase request's spec sheet, photo or
 * memo now, a material request's from P6 (design §11.2). One key per purpose, so this purpose's
 * formats and retention stay its own decisions (OD-76, OD-77), whatever another list's become.
 */
export const ADMINISTRATION_REQUEST_ATTACHMENTS_FILE_CATEGORY =
  'administration-request-attachments';

/** PDF and images only (OD-76 formats (i)), each previewable in the browser; no Office file. */
export const ADMINISTRATION_REQUEST_ATTACHMENT_MIMES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

/** The category's limit, the one a user meets: the upload's own cap sits 5 MB above it (§11.2). */
export const ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB = 10;

// ── What shows why stock was put right — `administration-evidence` (design §11.2; P5.3) ──

/**
 * The file category of what a document that puts stock right rests on: a write-off's photograph, a
 * handover note, the counted sheet of an opening balance (P5.4), what shows why goods went back to their
 * supplier (P5.7), and what shows how goods came back to a store that gave them out (P6.4a).
 */
export const ADMINISTRATION_EVIDENCE_FILE_CATEGORY = 'administration-evidence';

/** PDF and images only (OD-76 (i)), as a request's own files. */
export const ADMINISTRATION_EVIDENCE_MIMES = ADMINISTRATION_REQUEST_ATTACHMENT_MIMES;

/** The category's limit, the one a user meets: the upload's own cap sits 5 MB above it. */
export const ADMINISTRATION_EVIDENCE_MAX_MB = 10;

// ── What came with a delivery — `administration-delivery-documents` (design §11.2; P5.6) ──

/**
 * The file category of a goods receipt's papers, and of nothing else: the supplier's delivery note, the
 * packing list, photographs of the goods that were refused.
 */
export const ADMINISTRATION_DELIVERY_DOCUMENT_FILE_CATEGORY = 'administration-delivery-documents';

/** PDF and images only (OD-76 (i)), as a request's own files. */
export const ADMINISTRATION_DELIVERY_DOCUMENT_MIMES = ADMINISTRATION_REQUEST_ATTACHMENT_MIMES;

/** The category's limit, the one a user meets: the upload's own cap sits 5 MB above it. */
export const ADMINISTRATION_DELIVERY_DOCUMENT_MAX_MB = 10;

// ── What every document shares (design §2.1, §5.1.4; P2.2) ─────────────────

/**
 * The most lines one document holds (design §2.1, Lines): Fleet's vehicle supply contract's 100,
 * so one posting transaction stays bounded (RK-33, measured in P5). A purchase request is the
 * first document to keep it; a count is the one exception (§2.6).
 */
export const ADMINISTRATION_MAX_DOCUMENT_LINES = 100;

/**
 * A Cairo calendar date, 'YYYY-MM-DD', but 9999-12-31: a filter reads up to the start of the day after
 * its last one, and after that one no four-digit year is left.
 */
export const AdministrationDaySchema = z
  .string()
  .refine((value) => isYmd(value) && value < '9999-12-31', {
    message: 'must be a real YYYY-MM-DD date',
  });

/**
 * One act a document's record offers its reader (design §5.1.4), recruitment's `WorkflowActionDto`
 * shape: the act, the key it runs under, and whether this reader may run it now — with the reason
 * when not, so a screen shows the button disabled and says why instead of hiding it. Computed on
 * the server from the document's whole lifecycle table, so the web never re-implements one.
 */
export interface AdministrationAvailableActionDto {
  key: string;
  permission: string;
  enabled: boolean;
  /** Null when `enabled`; otherwise one of the document's own reasons. */
  reason: string | null;
}

/**
 * Why an item's base unit may not change now (`ADMINISTRATION_ITEM_UNIT_LOCKED`'s detail `code`,
 * design §2.3.4): a document line names the item in that unit, or stock moved in it. A purchase
 * request's line from P2.2, an RFQ's from P3.2, a purchase order's from P4.4, a material request's from
 * P6.1, and from P5.2 a stock movement, whatever document wrote it. The last also keeps whether the item
 * is a stock item (`ADMINISTRATION_ITEM_KIND_LOCKED`).
 */
export const ADMINISTRATION_ITEM_UNIT_LOCKS = [
  'purchaseRequestLine',
  'rfqLine',
  'purchaseOrderLine',
  'materialRequestLine',
  'stockMovement',
] as const;
export type AdministrationItemUnitLock = (typeof ADMINISTRATION_ITEM_UNIT_LOCKS)[number];

// ── Approvals — what every approval document shares (design §5.2; P2.3) ────

/**
 * Why a document may not go to its approval chain (`ADMINISTRATION_APPROVAL_CHAIN_MISSING`'s
 * detail `code`, OD-19 A): no chain applies to its Unit; nobody holds any rung of the chain that
 * does; or the rung it would wait on is held only by those the pairs keep off it (design §6.4 item 5,
 * §6.6) — its requester, creator or submitter, and of a purchase order whoever made the award it buys
 * from — so nobody could decide it there.
 */
export const ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS = [
  'noChain',
  'unstaffed',
  'noEligibleApprover',
] as const;
export type AdministrationApprovalChainProblem =
  (typeof ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS)[number];

/**
 * Why a document has no Unit to be decided at (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code`,
 * field 'departmentId', on its submission, a decision and a return; design §7.6): the department copy
 * it was raised in no longer lies in its branch.
 */
export const ADMINISTRATION_APPROVAL_UNIT_PROBLEMS = ['copyMoved'] as const;
export type AdministrationApprovalUnitProblem =
  (typeof ADMINISTRATION_APPROVAL_UNIT_PROBLEMS)[number];

/**
 * Which separation-of-duties pair keeps the caller off a decision, a return or a posting
 * (`ADMINISTRATION_SEPARATION_OF_DUTIES`' detail `code`, field 'actor'; design §6.6, OD-21 B): A1,
 * the document's requester, creator or submitter, on every decision and every return; B1, the
 * decider of another rung of the current round, on every decision; B3, whoever chose the offer that a
 * purchase order buys, on every decision of it (P4.5a); OB1, whoever wrote or edited an opening
 * balance, on its posting (P5.4); A2, whoever approved a purchase order, in any round of it, on the
 * posting of a goods receipt of it (P5.8). They bind override holders and delegates too. A document's
 * later pairs (A3, B2, B4) join with the phases that check them.
 */
export const ADMINISTRATION_SEPARATION_OF_DUTIES_PAIRS = ['A1', 'B1', 'B3', 'OB1', 'A2'] as const;
export type AdministrationSeparationOfDutiesPair =
  (typeof ADMINISTRATION_SEPARATION_OF_DUTIES_PAIRS)[number];

// ── Who signs the module's papers (design §11.6.5; phase-3 §8.3) ────────────

/**
 * The three roles whose titles and names the papers print, in the order they sign: the first two
 * sign the request for quotation and the purchase order, and all three the award sheet.
 */
export const ADMINISTRATION_SIGNATORY_ROLES = [
  'procurementOfficer',
  'procurementManager',
  'affairsManager',
] as const;
export type AdministrationSignatoryRole = (typeof ADMINISTRATION_SIGNATORY_ROLES)[number];

/**
 * The module's settings: a title and a name per signatory role, organization-wide. People move and
 * posts are renamed, so neither is code; the names are blank until someone types them.
 */
export const AdministrationSettingKeys = {
  ProcurementOfficerTitle: 'administration.signatory.procurementOfficerTitle',
  ProcurementOfficerName: 'administration.signatory.procurementOfficerName',
  ProcurementManagerTitle: 'administration.signatory.procurementManagerTitle',
  ProcurementManagerName: 'administration.signatory.procurementManagerName',
  AffairsManagerTitle: 'administration.signatory.affairsManagerTitle',
  AffairsManagerName: 'administration.signatory.affairsManagerName',
} as const;
export type AdministrationSettingKey =
  (typeof AdministrationSettingKeys)[keyof typeof AdministrationSettingKeys];

/** One signature block of a paper; a null name prints a blank line for the pen. */
export interface AdministrationSignatoryDto {
  role: AdministrationSignatoryRole;
  title: string;
  name: string | null;
}

// ── Events (design §8; phase-2 §10.3) ───────────────────────────────────────
//
// One flat constant, the form `scripts/check-event-reachability.mjs` reads, and each name declared
// in the slice that emits it, `stable` on arrival (design §8.1): nothing waits here `planned` for a
// publisher, because an automation built on a name nobody emits never fires. A request's approval
// and rejection join with the decision (P2.4), its cancel with that act (P2.5); an RFQ's issue and
// its cancel together (P3.3), its award with that act (P3.6); a purchase order's approval, rejection
// and cancel together (P4.5a), then its submission (P4.5b) and its issue (P4.6). A stock adjustment's
// four and an item gone down to its minimum come together, with the first posting (P5.3b); the close
// of an order and of a request, with the act that ends an order short (P5.5); a supplier return's one,
// with its posting (P5.7b); a goods receipt's one, with its own (P5.8); a material request's four, with its
// decision (P6.2); a stock return's one, with its posting (P6.4b); and a stock issue's one, with its own,
// beside the close of the request that it completes (P6.5a).

export const AdministrationEvents = {
  PurchaseRequestSubmitted: 'administration.purchaseRequest.submitted',
  PurchaseRequestApproved: 'administration.purchaseRequest.approved',
  PurchaseRequestRejected: 'administration.purchaseRequest.rejected',
  PurchaseRequestCancelled: 'administration.purchaseRequest.cancelled',
  PurchaseRequestClosed: 'administration.purchaseRequest.closed',
  RfqIssued: 'administration.rfq.issued',
  RfqAwarded: 'administration.rfq.awarded',
  RfqCancelled: 'administration.rfq.cancelled',
  PurchaseOrderSubmitted: 'administration.purchaseOrder.submitted',
  PurchaseOrderApproved: 'administration.purchaseOrder.approved',
  PurchaseOrderRejected: 'administration.purchaseOrder.rejected',
  PurchaseOrderIssued: 'administration.purchaseOrder.issued',
  PurchaseOrderCancelled: 'administration.purchaseOrder.cancelled',
  PurchaseOrderClosed: 'administration.purchaseOrder.closed',
  StockAdjustmentSubmitted: 'administration.stockAdjustment.submitted',
  StockAdjustmentPosted: 'administration.stockAdjustment.posted',
  StockAdjustmentRejected: 'administration.stockAdjustment.rejected',
  StockAdjustmentCancelled: 'administration.stockAdjustment.cancelled',
  SupplierReturnPosted: 'administration.supplierReturn.posted',
  GoodsReceiptPosted: 'administration.goodsReceipt.posted',
  ItemBelowMin: 'administration.item.belowMin',
  MaterialRequestSubmitted: 'administration.materialRequest.submitted',
  MaterialRequestApproved: 'administration.materialRequest.approved',
  MaterialRequestRejected: 'administration.materialRequest.rejected',
  MaterialRequestCancelled: 'administration.materialRequest.cancelled',
  MaterialRequestClosed: 'administration.materialRequest.closed',
  StockIssuePosted: 'administration.stockIssue.posted',
  StockReturnPosted: 'administration.stockReturn.posted',
} as const;
export type AdministrationEventName =
  (typeof AdministrationEvents)[keyof typeof AdministrationEvents];

/**
 * A purchase request left draft for its chain (design §8.2): its id and number, the scope ids a
 * filter needs, its line count, and the requester's login and employee ids — the path an HR rule's
 * audience reads a person by (design §8.2, last note). No names, no free text and no amounts
 * (design §8.1); a plain object, which consumers read tolerantly.
 */
export const AdministrationPurchaseRequestSubmittedPayloadV1 = z.object({
  purchaseRequestId: objectId(),
  number: z.string(),
  branchId: objectId(),
  lineCount: zod3Number().check(integer()).min(0),
  departmentId: objectId(),
  requesterUserId: objectId(),
  requesterEmployeeId: objectId(),
});
export type AdministrationPurchaseRequestSubmittedPayload = z.infer<
  typeof AdministrationPurchaseRequestSubmittedPayloadV1
>;

/**
 * A purchase request's chain settled it approved (design §5.4 row 3; §8.2): the submission's facts
 * and the status it reached. Only the settling rung emits; an intermediate rung's decision is no
 * event (design §8.2). An approved need is what procurement sources from (P3, P4).
 */
export const AdministrationPurchaseRequestApprovedPayloadV1 =
  AdministrationPurchaseRequestSubmittedPayloadV1.extend({ status: z.literal('approved') });
export type AdministrationPurchaseRequestApprovedPayload = z.infer<
  typeof AdministrationPurchaseRequestApprovedPayloadV1
>;

/**
 * A purchase request's chain rejected it (design §5.4 row 4): the submission's facts and the
 * status it reached. A rejection is final (OD-72 B); its reason stays on the record, never here.
 */
export const AdministrationPurchaseRequestRejectedPayloadV1 =
  AdministrationPurchaseRequestSubmittedPayloadV1.extend({ status: z.literal('rejected') });
export type AdministrationPurchaseRequestRejectedPayload = z.infer<
  typeof AdministrationPurchaseRequestRejectedPayloadV1
>;

/**
 * A purchase request cancelled once it had left draft (design §5.4 rows 7 and 8; phase-2 §7.4): by
 * a holder of the cancel key, or withdrawn by its requester before its round's first decision. The
 * submission's facts, the status it reached and its order status. A draft's cancel is no event,
 * numbered or not: nothing that happens to a draft is one (design §8.1). Its reason stays on the
 * record, never here.
 *
 * The order status is spelled out rather than imported: the procurement contracts import this
 * file, and a cycle between the two would leave one's constants unset while the other loads. The
 * contracts' spec holds the two lists equal.
 */
export const AdministrationPurchaseRequestCancelledPayloadV1 =
  AdministrationPurchaseRequestSubmittedPayloadV1.extend({
    status: z.literal('cancelled'),
    orderStatus: z.enum(['notOrdered', 'partiallyOrdered', 'fullyOrdered']),
  });
export type AdministrationPurchaseRequestCancelledPayload = z.infer<
  typeof AdministrationPurchaseRequestCancelledPayloadV1
>;

/**
 * A purchase request closed (design §5.4 row 9; phase-5 §7.11): every line of it ordered or cancelled,
 * and no order still holding an open claim on it. It closes with the order whose end settled it, or
 * with the cancel of what was left of it. The order status is spelled out as the cancel's is.
 */
export const AdministrationPurchaseRequestClosedPayloadV1 =
  AdministrationPurchaseRequestSubmittedPayloadV1.extend({
    status: z.literal('closed'),
    orderStatus: z.enum(['notOrdered', 'partiallyOrdered', 'fullyOrdered']),
  });
export type AdministrationPurchaseRequestClosedPayload = z.infer<
  typeof AdministrationPurchaseRequestClosedPayloadV1
>;

/** What every event of an RFQ says of it: ids, its number, its branch and its line count. */
const rfqFacts = {
  rfqId: objectId(),
  number: z.string(),
  branchId: objectId(),
  lineCount: zod3Number().check(integer()).min(0),
};

/**
 * An RFQ sent to its suppliers (design §5.5 RF2; phase-3 §10): its facts and the suppliers it
 * invites, by id. No amount: it asks for prices and holds none.
 */
export const AdministrationRfqIssuedPayloadV1 = z.object({
  ...rfqFacts,
  supplierIds: z.array(objectId()),
});
export type AdministrationRfqIssuedPayload = z.infer<typeof AdministrationRfqIssuedPayloadV1>;

/**
 * An RFQ awarded (design §5.5 RF4): the quotations chosen for at least one line and their suppliers,
 * by id. No amount and no justification: the record holds them.
 */
export const AdministrationRfqAwardedPayloadV1 = z.object({
  ...rfqFacts,
  quotationIds: z.array(objectId()),
  supplierIds: z.array(objectId()),
  status: z.literal('awarded'),
});
export type AdministrationRfqAwardedPayload = z.infer<typeof AdministrationRfqAwardedPayloadV1>;

/**
 * An RFQ cancelled once it had been issued (RF6, RF7). A draft's cancel is no event, since no
 * supplier has seen it. The reason stays on the record, never here.
 */
export const AdministrationRfqCancelledPayloadV1 = z.object({
  ...rfqFacts,
  status: z.literal('cancelled'),
});
export type AdministrationRfqCancelledPayload = z.infer<typeof AdministrationRfqCancelledPayloadV1>;

/** What every event of a purchase order says of it: ids, its number and its line count, no amount. */
const purchaseOrderFacts = {
  purchaseOrderId: objectId(),
  number: z.string(),
  branchId: objectId(),
  lineCount: zod3Number().check(integer()).min(0),
  supplierId: objectId(),
};

/**
 * A purchase order left draft for the chain of its band (design §5.6 row 2; phase-4 §10.3), its
 * quantities claimed of the requests it buys for. One submitted again after a return says so again.
 */
export const AdministrationPurchaseOrderSubmittedPayloadV1 = z.object({
  ...purchaseOrderFacts,
  status: z.literal('pendingApproval'),
});
export type AdministrationPurchaseOrderSubmittedPayload = z.infer<
  typeof AdministrationPurchaseOrderSubmittedPayloadV1
>;

/**
 * A purchase order's chain settled it (design §5.6 rows 3 and 4; phase-4 §10.3): approved, or
 * rejected, which is final and gave its quantities back. A rung that does not settle is no event, nor
 * is a return. The rejection's reason stays on the record.
 */
export const AdministrationPurchaseOrderApprovedPayloadV1 = z.object({
  ...purchaseOrderFacts,
  status: z.literal('approved'),
});
export type AdministrationPurchaseOrderApprovedPayload = z.infer<
  typeof AdministrationPurchaseOrderApprovedPayloadV1
>;
export const AdministrationPurchaseOrderRejectedPayloadV1 = z.object({
  ...purchaseOrderFacts,
  status: z.literal('rejected'),
});
export type AdministrationPurchaseOrderRejectedPayload = z.infer<
  typeof AdministrationPurchaseOrderRejectedPayloadV1
>;

/**
 * An approved order was sent to its supplier (design §5.6 row 6; phase-4 §10.3): the warehouses it is
 * to be delivered to, and their branches, each named once.
 */
export const AdministrationPurchaseOrderIssuedPayloadV1 = z.object({
  ...purchaseOrderFacts,
  deliveryWarehouseIds: z.array(objectId()),
  deliveryBranchIds: z.array(objectId()),
});
export type AdministrationPurchaseOrderIssuedPayload = z.infer<
  typeof AdministrationPurchaseOrderIssuedPayloadV1
>;

/**
 * A purchase order cancelled once it had been submitted (rows 10 to 12): the branches it was to be
 * delivered to, what had arrived of it, and `shortClosed`, always false here: an order closed short is
 * `closed`, and never cancelled. A draft's cancel is no event. The reason stays on the record.
 *
 * The receipt status is spelled out for the reason the request's order status is, above; the
 * contracts' spec holds the two lists equal.
 */
export const AdministrationPurchaseOrderCancelledPayloadV1 = z.object({
  ...purchaseOrderFacts,
  deliveryBranchIds: z.array(objectId()),
  receiptStatus: z.enum(['notReceived', 'partiallyReceived', 'fullyReceived']),
  shortClosed: z.boolean(),
});
export type AdministrationPurchaseOrderCancelledPayload = z.infer<
  typeof AdministrationPurchaseOrderCancelledPayloadV1
>;

/**
 * An issued order closed (rows 7 and 8; phase-5 §10.3): by the goods receipt that completed it, or
 * short, which `shortClosed` says. The branches are those its goods were still to go to, or had come
 * to, before that act; the receipt status is spelled out as the cancel's is.
 */
export const AdministrationPurchaseOrderClosedPayloadV1 = z.object({
  ...purchaseOrderFacts,
  deliveryBranchIds: z.array(objectId()),
  receiptStatus: z.enum(['notReceived', 'partiallyReceived', 'fullyReceived']),
  shortClosed: z.boolean(),
});
export type AdministrationPurchaseOrderClosedPayload = z.infer<
  typeof AdministrationPurchaseOrderClosedPayloadV1
>;

/** What every event of a stock adjustment says of it: ids, its number and its line count. */
const stockAdjustmentFacts = {
  stockAdjustmentId: objectId(),
  number: z.string(),
  branchId: objectId(),
  lineCount: zod3Number().check(integer()).min(0),
  warehouseId: objectId(),
};

/**
 * A stock adjustment left draft for its chain (phase-5 §10.3). One submitted again after a return says
 * so again.
 */
export const AdministrationStockAdjustmentSubmittedPayloadV1 = z.object(stockAdjustmentFacts);
export type AdministrationStockAdjustmentSubmittedPayload = z.infer<
  typeof AdministrationStockAdjustmentSubmittedPayloadV1
>;

/**
 * A stock adjustment's chain settled it: posted, its last approval having moved the stock, or rejected,
 * which moved nothing. A rung that does not settle is no event, nor is a return.
 */
export const AdministrationStockAdjustmentPostedPayloadV1 = z.object(stockAdjustmentFacts);
export type AdministrationStockAdjustmentPostedPayload = z.infer<
  typeof AdministrationStockAdjustmentPostedPayloadV1
>;
export const AdministrationStockAdjustmentRejectedPayloadV1 = z.object(stockAdjustmentFacts);
export type AdministrationStockAdjustmentRejectedPayload = z.infer<
  typeof AdministrationStockAdjustmentRejectedPayloadV1
>;

/** A stock adjustment cancelled while it awaited its decision. A draft's cancel is no event. */
export const AdministrationStockAdjustmentCancelledPayloadV1 = z.object(stockAdjustmentFacts);
export type AdministrationStockAdjustmentCancelledPayload = z.infer<
  typeof AdministrationStockAdjustmentCancelledPayloadV1
>;

/**
 * Goods went back to their supplier, or a receipt entered in error was put right: `reasonCodes` is then
 * `entryError` alone (phase-5 §10.3). Each reason once, and none in words; `at` is the instant of the
 * posting. No quantity and no price.
 *
 * The reasons are spelled out for the reason the request's order status is, above; the contracts' spec
 * holds the two lists equal.
 */
export const AdministrationSupplierReturnPostedPayloadV1 = z.object({
  supplierReturnId: objectId(),
  number: z.string(),
  branchId: objectId(),
  lineCount: zod3Number().check(integer()).min(0),
  warehouseId: objectId(),
  supplierId: objectId(),
  goodsReceiptId: objectId(),
  purchaseOrderId: objectId(),
  reasonCodes: z.array(z.enum(['damaged', 'offSpec', 'expired', 'entryError', 'other'])),
  at: z.string(),
});
export type AdministrationSupplierReturnPostedPayload = z.infer<
  typeof AdministrationSupplierReturnPostedPayloadV1
>;

/**
 * A goods receipt was posted: what it accepted is in its store, and its order counts it (phase-5 §10.3).
 * `purchaseOrderReceiptStatus` is how far the order has come with it: 'notReceived' where all of it was
 * refused and nothing had come before. `at` is the instant of the posting. No quantity and no price.
 *
 * The receipt status is spelled out for the reason the request's order status is, above; the contracts'
 * spec holds the two lists equal.
 */
export const AdministrationGoodsReceiptPostedPayloadV1 = z.object({
  goodsReceiptId: objectId(),
  number: z.string(),
  branchId: objectId(),
  lineCount: zod3Number().check(integer()).min(0),
  warehouseId: objectId(),
  supplierId: objectId(),
  purchaseOrderId: objectId(),
  purchaseOrderReceiptStatus: z.enum(['notReceived', 'partiallyReceived', 'fullyReceived']),
  at: z.string(),
});
export type AdministrationGoodsReceiptPostedPayload = z.infer<
  typeof AdministrationGoodsReceiptPostedPayloadV1
>;

/**
 * A posting took items out of a store, from above their minimum to it or below (OD-09; phase-5 §10.3):
 * one event a posting, naming the store, the document and each such item with what is left of it.
 *
 * The document's kind is spelled out for the reason the request's order status is, above; the
 * contracts' spec holds the two lists equal.
 */
export const AdministrationItemBelowMinPayloadV1 = z.object({
  warehouseId: objectId(),
  warehouseCode: z.string(),
  branchId: objectId(),
  docType: z.enum([
    'goodsReceipt',
    'supplierReturn',
    'openingBalance',
    'stockAdjustment',
    'stockIssue',
    'stockReturn',
  ]),
  docId: objectId(),
  number: z.string(),
  items: z.array(
    z.object({
      itemId: objectId(),
      itemCode: z.string(),
      onHandQty: zod3Number().check(integer()).min(0),
      minQty: zod3Number().check(integer()).min(0),
    }),
  ),
});
export type AdministrationItemBelowMinPayload = z.infer<typeof AdministrationItemBelowMinPayloadV1>;

/**
 * What every event of a material request says of it (phase-6 §10.3): a purchase request's facts, the store
 * it asks, and how much of it has been given out. The issue status is spelled out rather than imported, as
 * a purchase request's order status is; the contracts' spec holds the two lists equal.
 */
const materialRequestFacts = {
  materialRequestId: objectId(),
  number: z.string(),
  branchId: objectId(),
  lineCount: zod3Number().check(integer()).min(0),
  departmentId: objectId(),
  requesterUserId: objectId(),
  requesterEmployeeId: objectId(),
  warehouseId: objectId(),
  issueStatus: z.enum(['notIssued', 'partiallyIssued', 'fullyIssued']),
};

/**
 * A material request left draft for its chain. One submitted again after a return says so again.
 */
export const AdministrationMaterialRequestSubmittedPayloadV1 = z.object({
  ...materialRequestFacts,
  status: z.literal('pendingApproval'),
});
export type AdministrationMaterialRequestSubmittedPayload = z.infer<
  typeof AdministrationMaterialRequestSubmittedPayloadV1
>;

/**
 * A material request's chain settled it: approved, so that its store may give it out, or rejected, for good
 * (OD-72 B). A rung that does not settle is no event, nor is a return; a rejection's reason stays on the
 * record, never here.
 */
export const AdministrationMaterialRequestApprovedPayloadV1 = z.object({
  ...materialRequestFacts,
  status: z.literal('approved'),
});
export type AdministrationMaterialRequestApprovedPayload = z.infer<
  typeof AdministrationMaterialRequestApprovedPayloadV1
>;
export const AdministrationMaterialRequestRejectedPayloadV1 = z.object({
  ...materialRequestFacts,
  status: z.literal('rejected'),
});
export type AdministrationMaterialRequestRejectedPayload = z.infer<
  typeof AdministrationMaterialRequestRejectedPayloadV1
>;

/**
 * A material request cancelled, or withdrawn by whoever asked for it, once it had left draft. A draft's
 * cancel is no event.
 */
export const AdministrationMaterialRequestCancelledPayloadV1 = z.object({
  ...materialRequestFacts,
  status: z.literal('cancelled'),
});
export type AdministrationMaterialRequestCancelledPayload = z.infer<
  typeof AdministrationMaterialRequestCancelledPayloadV1
>;

/**
 * Nothing is left to issue of a material request, by the stock issue that gave out the last of it or by the
 * cancel of what was left. What was cancelled of it counts as settled, and goods that come back later open
 * nothing again.
 */
export const AdministrationMaterialRequestClosedPayloadV1 = z.object({
  ...materialRequestFacts,
  status: z.literal('closed'),
});
export type AdministrationMaterialRequestClosedPayload = z.infer<
  typeof AdministrationMaterialRequestClosedPayloadV1
>;

/**
 * A store gave goods out of a material request (phase-6 §10.3). `departmentId` is the department that asked
 * for them, and `recipientDepartmentId` that of whoever received them, null where HR had given none. `at` is
 * the instant of the posting. No item, no quantity and nobody's name.
 */
export const AdministrationStockIssuePostedPayloadV1 = z.object({
  stockIssueId: objectId(),
  number: z.string(),
  branchId: objectId(),
  lineCount: zod3Number().check(integer()).min(0),
  warehouseId: objectId(),
  materialRequestId: objectId(),
  departmentId: objectId(),
  recipientEmployeeId: objectId(),
  recipientDepartmentId: objectId().nullable(),
  at: z.string(),
});
export type AdministrationStockIssuePostedPayload = z.infer<
  typeof AdministrationStockIssuePostedPayloadV1
>;

/**
 * Goods of a stock issue came back to the store that gave them out (phase-6 §10.3). `departmentId` is the
 * department that had asked for them, and `recipientDepartmentId` that of whoever received them, as the issue
 * names both, the second null where HR had given none. `at` is the instant of the posting. No quantity, no
 * condition, no reason and nobody's name.
 */
export const AdministrationStockReturnPostedPayloadV1 = z.object({
  stockReturnId: objectId(),
  number: z.string(),
  branchId: objectId(),
  lineCount: zod3Number().check(integer()).min(0),
  warehouseId: objectId(),
  stockIssueId: objectId(),
  departmentId: objectId(),
  recipientDepartmentId: objectId().nullable(),
  at: z.string(),
});
export type AdministrationStockReturnPostedPayload = z.infer<
  typeof AdministrationStockReturnPostedPayloadV1
>;

// ── Notices (phase-2 §11.1; phase-3 §11) ────────────────────────────────────

/**
 * The module's notification templates, HR leave's shape: one key per notice, each ensured by the
 * module's seed, which a spec holds to every key a send names — a send whose template was never
 * seeded says nothing to anybody (RK-22). The approvers' notice ships with the submission (P2.3);
 * the requester's three and the stuck notice with the decision and the return (P2.4); the cancel's
 * with its act (P2.5); the reminder with the daily sweep (P2.7). The RFQ's two (P3.8; phase-3 §11):
 * bidding closed, to whoever may award it, and a response day over with bidding still open, to
 * whoever issued it. The purchase order's seven (P4.8; phase-4 §11.1), as a request's; and with them
 * what an award and an order tell the documents before them: an RFQ awarded, to whoever may write its
 * order, and a request's requester of what was ordered or cancelled of it. The stock adjustment's seven
 * (P5.11a; phase-5 §11.1), an order's in its own words: what asks for a decision goes to whom it waits
 * on, or to whoever may step in when nobody is left, and what became of it to whoever wrote it. And what
 * the deliveries of an order tell (P5.11b): its buyer, of each receipt and return posted on it and once its
 * delivery date has passed; whoever receives at a store that something late is still to come to; and the
 * requesters it bought for, of what arrived for them and of what will not. The material request's eight
 * (P6.2; phase-6 §11.1): a purchase request's seven in its own words, and one to whoever asked, when
 * somebody else ended what the store had not given out. And two with the stock issue: an approved request, to
 * whoever may give it out (P6.3), and what was given out of one, to whoever asked for it (P6.5a).
 */
export const AdministrationTemplates = {
  PurchaseRequestAwaitingDecision: 'administration.purchaseRequest.awaitingDecision',
  // P2.7: the daily sweep's, to the same approvers once their wait has crossed a Cairo day.
  PurchaseRequestReminder: 'administration.purchaseRequest.reminder',
  PurchaseRequestApproved: 'administration.purchaseRequest.approved',
  PurchaseRequestRejected: 'administration.purchaseRequest.rejected',
  PurchaseRequestReturned: 'administration.purchaseRequest.returned',
  PurchaseRequestStuck: 'administration.purchaseRequest.stuck',
  // P2.5: a cancel or a withdrawal of a request awaiting its approvers.
  PurchaseRequestCancelled: 'administration.purchaseRequest.cancelled',
  // P3.8: the close of bidding's, and the RFQs' daily sweep's.
  RfqAwaitingAward: 'administration.rfq.awaitingAward',
  RfqBiddingDue: 'administration.rfq.biddingDue',
  // P4.8: the purchase order's own, on its chain and once it settles.
  PurchaseOrderAwaitingDecision: 'administration.purchaseOrder.awaitingDecision',
  PurchaseOrderReminder: 'administration.purchaseOrder.reminder',
  PurchaseOrderStuck: 'administration.purchaseOrder.stuck',
  PurchaseOrderApproved: 'administration.purchaseOrder.approved',
  PurchaseOrderRejected: 'administration.purchaseOrder.rejected',
  PurchaseOrderReturned: 'administration.purchaseOrder.returned',
  PurchaseOrderCancelled: 'administration.purchaseOrder.cancelled',
  // P4.8: an award whose order is still to be written, and what became of a request's items.
  RfqAwaitingOrder: 'administration.rfq.awaitingOrder',
  PurchaseRequestOrdered: 'administration.purchaseRequest.ordered',
  PurchaseRequestOrderCancelled: 'administration.purchaseRequest.orderCancelled',
  PurchaseRequestRemainderCancelled: 'administration.purchaseRequest.remainderCancelled',
  // P5.11a: the stock adjustment's own, on its chain and once it settles.
  StockAdjustmentAwaitingDecision: 'administration.stockAdjustment.awaitingDecision',
  StockAdjustmentReminder: 'administration.stockAdjustment.reminder',
  StockAdjustmentStuck: 'administration.stockAdjustment.stuck',
  StockAdjustmentApproved: 'administration.stockAdjustment.approved',
  StockAdjustmentRejected: 'administration.stockAdjustment.rejected',
  StockAdjustmentReturned: 'administration.stockAdjustment.returned',
  StockAdjustmentCancelled: 'administration.stockAdjustment.cancelled',
  // P5.11b: what arrived of an order, what went back of it, and what is late.
  PurchaseOrderGoodsReceived: 'administration.purchaseOrder.goodsReceived',
  PurchaseOrderGoodsReturned: 'administration.purchaseOrder.goodsReturned',
  PurchaseOrderDeliveryLate: 'administration.purchaseOrder.deliveryLate',
  DeliveryDueLate: 'administration.deliveryDue.late',
  PurchaseRequestGoodsReceived: 'administration.purchaseRequest.goodsReceived',
  PurchaseRequestDeliveryEnded: 'administration.purchaseRequest.deliveryEnded',
  // P6.2: the material request's own, on its chain and once it ends.
  MaterialRequestAwaitingDecision: 'administration.materialRequest.awaitingDecision',
  MaterialRequestReminder: 'administration.materialRequest.reminder',
  MaterialRequestStuck: 'administration.materialRequest.stuck',
  MaterialRequestApproved: 'administration.materialRequest.approved',
  MaterialRequestRejected: 'administration.materialRequest.rejected',
  MaterialRequestReturned: 'administration.materialRequest.returned',
  MaterialRequestCancelled: 'administration.materialRequest.cancelled',
  MaterialRequestUnissuedCancelled: 'administration.materialRequest.unissuedCancelled',
  // P6.3: an approved one, to whoever may give it out.
  MaterialRequestReadyToIssue: 'administration.materialRequest.readyToIssue',
  // P6.5a: what the store gave out of one, to its requester.
  MaterialRequestIssued: 'administration.materialRequest.issued',
} as const;
export type AdministrationTemplateKey =
  (typeof AdministrationTemplates)[keyof typeof AdministrationTemplates];
