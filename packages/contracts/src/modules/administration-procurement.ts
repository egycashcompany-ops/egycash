// Administrative Affairs — procurement (docs/12-planning/administration-module-design.md §2.3.6,
// §11.2–§11.5, §19.4): the supplier register, P1b.1, and the purchase request from P2.2
// (docs/12-planning/administration-module-phase-2.md §5), the request for quotation from P3.2
// (docs/12-planning/administration-module-phase-3.md §5) and its suppliers' quotations from P3.4.
// The procurement policy joined in P3.5 (the same, §6.3), and the purchase order in P4.4
// (docs/12-planning/administration-module-phase-4.md §5).
//
// The register is the module's own (OD-01 C, ADR-040): IT's vendors and Fleet's workshops stay
// where they are, and a later platform seam may read this one. The fields are OD-11 A's — identity,
// contacts, the tax and commercial registration numbers, a VAT status, payment terms, the papers —
// and nothing else: no bank, IBAN or account data, and no national id. A supplier is active or
// retired (OD-12 A, the IT vendor precedent), never deleted, and keeps its name and code retired.
//
// As in the catalog, no schema takes `code` (generated, «SUP-00001», OD-05 A) or `nameKey` (the
// service folds `name.ar`, §2.1), and every write schema is strict, so a stray key is refused
// rather than dropped.
import { z } from 'zod';
import {
  integer,
  utf16Max,
  zod3CoercedNumber,
  zod3Datetime,
  zod3Number,
} from '../common/zod-compat.js';
import {
  PaginationQuerySchema,
  booleanQuery,
  isYmd,
  listQuery,
  objectId,
} from '../common/index.js';
import { type LocalizedString } from '../common/localized.js';
import {
  DecideApprovalSchema,
  type ApprovalEntryDto,
  type ApprovalStep,
  type ApprovalTrailDto,
} from '../platform/approvals.js';
import { type ScanStatus } from '../platform/files.js';
import {
  ADMINISTRATION_APPROVAL_UNIT_PROBLEMS,
  ADMINISTRATION_MAX_DOCUMENT_LINES,
  ADMINISTRATION_SIGNATORY_ROLES,
  AdministrationDaySchema,
  type AdministrationAvailableActionDto,
  type AdministrationSignatoryDto,
} from './administration.js';
import { AdministrationNameSchema } from './administration-catalog.js';
import {
  MONEY_MAX_AMOUNT,
  MoneyAmountSchema,
  MoneyCurrencySchema,
  scaleMinorUnits,
  toMinorUnits,
} from './hr-payroll-money.js';

// ── Field shapes ────────────────────────────────────────────────────────────

/** The IT vendor card's bounds (§2.3.6: "the IT vendor card"), so one phone fits either form. */
const phone = z.string().trim().check(utf16Max(30));
const email = z.string().trim().email().check(utf16Max(200));
const address = z.string().trim().check(utf16Max(500));
/**
 * A registration number as the paper prints it, trimmed. Bounded as the Organization's own
 * `taxNumber` and `commercialRegistry` are (50), whose names these are (§2.3.6). No format is
 * imposed: the design gives none, and a supplier's papers are what the number is checked against.
 */
const registryNumber = z.string().trim().min(1).check(utf16Max(50));
/** Free text until OD-29 structures payment terms (OD-11 A). */
const paymentTerms = z.string().trim().check(utf16Max(500));
const notes = z.string().trim().check(utf16Max(2000));

/** A supplier lists at most 20 contact people (§2.3.6): reality bounds the list, IT's rule. */
export const ADMINISTRATION_SUPPLIER_MAX_CONTACTS = 20;

/**
 * The most item categories one supplier names. Not a business rule — the design states none — but
 * the bound every stored array keeps, here a list page's 100, so a row stays small.
 */
export const ADMINISTRATION_SUPPLIER_MAX_CATEGORIES = 100;

/**
 * A supplier's VAT status (OD-11 A): a closed list whose values arrive with OD-29 (VAT, §12.8).
 * Until then the list is empty and the field holds null only, so the record's shape is final and
 * the values join without a migration — none is invented here.
 */
export const ADMINISTRATION_SUPPLIER_VAT_STATUSES = [] as const;
export type AdministrationSupplierVatStatus = (typeof ADMINISTRATION_SUPPLIER_VAT_STATUSES)[number];

/**
 * What a supplier names (`ADMINISTRATION_REFERENCE_INACTIVE`'s detail `field`): the item
 * categories it supplies, which RFQ invitations will be filtered by (P3).
 */
export const ADMINISTRATION_SUPPLIER_REFERENCE_FIELDS = ['categoryIds'] as const;
export type AdministrationSupplierReferenceField =
  (typeof ADMINISTRATION_SUPPLIER_REFERENCE_FIELDS)[number];

export const AdministrationSupplierContactSchema = z
  .object({
    name: z.string().trim().min(1).check(utf16Max(120)),
    role: z.string().trim().check(utf16Max(120)).optional(),
    phone: phone.optional(),
    email: email.optional(),
  })
  .strict();
export type AdministrationSupplierContact = z.infer<typeof AdministrationSupplierContactSchema>;

const contacts = z
  .array(AdministrationSupplierContactSchema)
  .max(ADMINISTRATION_SUPPLIER_MAX_CONTACTS);
const categoryIds = z.array(objectId()).max(ADMINISTRATION_SUPPLIER_MAX_CATEGORIES);

// ── Papers — `administration-supplier-documents` (§11.2, OD-11 A) ───────────

/** The file category a supplier's papers are filed in, one key per purpose (§11.2). */
export const ADMINISTRATION_SUPPLIER_DOCUMENTS_FILE_CATEGORY = 'administration-supplier-documents';

/**
 * PDF and images only (OD-76 (i)): "a phone photo of the signed paper, or the office scanner's
 * PDF", each previewable in the browser. Office formats would be download-only, a macro risk.
 */
export const ADMINISTRATION_SUPPLIER_DOCUMENT_MIMES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

/** The category's limit, the one a user meets: the upload's own cap sits 5 MB above it (§11.2). */
export const ADMINISTRATION_SUPPLIER_DOCUMENT_MAX_MB = 10;

/**
 * The text fields sent beside the file (multipart, so each arrives as a string): what the paper
 * is — «السجل التجاري», «البطاقة الضريبية» — bounded as a file's display name is, and the
 * version of the supplier the person was looking at, because a paper's link is an edit of it.
 */
export const AddAdministrationSupplierAttachmentSchema = z
  .object({
    label: z.string().trim().min(1).check(utf16Max(200)),
    version: zod3CoercedNumber().check(integer()).min(0),
  })
  .strict();
export type AddAdministrationSupplierAttachment = z.infer<
  typeof AddAdministrationSupplierAttachmentSchema
>;

/** `?version=` on a paper's removal — a DELETE carries no body. */
export const AdministrationSupplierAttachmentVersionQuerySchema = z
  .object({ version: zod3CoercedNumber().check(integer()).min(0) })
  .strict();
export type AdministrationSupplierAttachmentVersionQuery = z.infer<
  typeof AdministrationSupplierAttachmentVersionQuerySchema
>;

// ── DTOs ────────────────────────────────────────────────────────────────────

export interface AdministrationSupplierContactDto {
  name: string;
  role: string | null;
  phone: string | null;
  email: string | null;
}

/** An item category the supplier names, by its name at read time (a retired one names itself). */
export interface AdministrationSupplierCategoryDto {
  id: string;
  name: LocalizedString | null;
}

/** A register row (§19.4): the record and its category names. Papers are the detail's. */
export interface AdministrationSupplierDto {
  id: string;
  /** «SUP-00001», generated at creation (OD-05 A): permanent, never reused. */
  code: string;
  name: LocalizedString;
  phone: string | null;
  email: string | null;
  address: string | null;
  contacts: AdministrationSupplierContactDto[];
  /** The item categories it supplies, in the order they were given. */
  categories: AdministrationSupplierCategoryDto[];
  taxNumber: string | null;
  commercialRegistry: string | null;
  /** Null until OD-29 gives the values (`ADMINISTRATION_SUPPLIER_VAT_STATUSES`). */
  vatStatus: AdministrationSupplierVatStatus | null;
  paymentTerms: string | null;
  notes: string | null;
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** One paper on the supplier's list (list B, §11.4), its file's scan state read at read time. */
export interface AdministrationSupplierAttachmentDto {
  /** What the paper's own read and removal name: `/suppliers/:id/attachments/:attachmentId`. */
  attachmentId: string;
  categoryKey: string;
  label: string;
  fileName: string;
  mime: string;
  size: number;
  addedByUserId: string;
  addedAt: string;
  /**
   * The file's scan state, never stored (§11.5): `pending` can be neither previewed nor
   * downloaded yet, `blocked` never. Null when the file is gone or archived — «الملف غير متاح».
   */
  scanStatus: ScanStatus | null;
}

/** Another supplier, as a warning names it. */
export interface AdministrationSupplierMatchDto {
  id: string;
  code: string;
  name: LocalizedString;
  isActive: boolean;
}

/** The record as its page reads it (§13.6 B): the register row, its papers, and its warnings. */
export interface AdministrationSupplierDetailDto extends AdministrationSupplierDto {
  attachments: AdministrationSupplierAttachmentDto[];
  /**
   * Other suppliers that hold this tax number, retired ones included — a WARNING, never a block
   * (OD-11 (i)): a supplier's branches may be separate records. At most
   * `ADMINISTRATION_SUPPLIER_MAX_TAX_NUMBER_MATCHES`, newest first; empty without a tax number.
   */
  taxNumberMatches: AdministrationSupplierMatchDto[];
}

/** How many other holders of a tax number the warning names — enough to recognize, not a report. */
export const ADMINISTRATION_SUPPLIER_MAX_TAX_NUMBER_MATCHES = 5;

// ── Writes ──────────────────────────────────────────────────────────────────

/**
 * No `code` (the server takes it inside the create's transaction), no `attachments` (a paper is
 * linked through its own endpoint, with its file), no `isActive` (a supplier starts active), and
 * no bank data of any kind (OD-11 A). `vatStatus` takes null alone until OD-29.
 */
export const CreateAdministrationSupplierSchema = z
  .object({
    name: AdministrationNameSchema,
    phone: phone.optional(),
    email: email.optional(),
    address: address.optional(),
    contacts: contacts.default([]),
    categoryIds: categoryIds.default([]),
    taxNumber: registryNumber.optional(),
    commercialRegistry: registryNumber.optional(),
    vatStatus: z.null().optional(),
    paymentTerms: paymentTerms.optional(),
    notes: notes.optional(),
  })
  .strict();
export type CreateAdministrationSupplier = z.infer<typeof CreateAdministrationSupplierSchema>;

/**
 * `null` clears a field; `contacts` and `categoryIds` replace their whole list; `isActive: false`
 * retires the supplier (OD-12 A, §5.3), which nothing refuses.
 */
export const UpdateAdministrationSupplierSchema = z
  .object({
    name: AdministrationNameSchema.optional(),
    phone: phone.nullable().optional(),
    email: email.nullable().optional(),
    address: address.nullable().optional(),
    contacts: contacts.optional(),
    categoryIds: categoryIds.optional(),
    taxNumber: registryNumber.nullable().optional(),
    commercialRegistry: registryNumber.nullable().optional(),
    vatStatus: z.null().optional(),
    paymentTerms: paymentTerms.nullable().optional(),
    notes: notes.nullable().optional(),
    isActive: z.boolean().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateAdministrationSupplier = z.infer<typeof UpdateAdministrationSupplierSchema>;

/**
 * `search` reads the code and both names, the Arabic folded too (§19.4). `categoryId` reads a
 * category with its subcategories, as the item register does: the filter is picked from the top
 * level down.
 */
export const ListAdministrationSuppliersQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().check(utf16Max(200)).optional(),
  categoryId: objectId().optional(),
  isActive: booleanQuery().optional(),
}).strict();
export type ListAdministrationSuppliersQuery = z.infer<
  typeof ListAdministrationSuppliersQuerySchema
>;

// ── Purchase requests — «طلبات الشراء» (P2; design §2.5, §5.4, §5.14) ───────
//
// A department's focal point raises a request for items (OD-16 A); it is numbered when it first
// leaves draft (OD-58 A), approved on the platform engine at the requester's Unit (OD-17 A), and
// returned, rejected, cancelled or closed. Every line names an item (OD-14 C: a service or an
// uncataloged good is a non-stock item), so a line has no free text. No schema takes the
// requester: it is always the caller (design §7.3), and the branch and department are the
// requester's department copy, never a body field (design §7.5).

/** The six statuses of design §5.4, in its order. */
export const ADMINISTRATION_PURCHASE_REQUEST_STATUSES = [
  'draft',
  'pendingApproval',
  'approved',
  'rejected',
  'cancelled',
  'closed',
] as const;
export type AdministrationPurchaseRequestStatus =
  (typeof ADMINISTRATION_PURCHASE_REQUEST_STATUSES)[number];

/**
 * The physical status beside the document's (design §5.12): derived from the lines' counters, which
 * a purchase order's claim moves (phase-4 §7.5).
 */
export const ADMINISTRATION_PURCHASE_REQUEST_ORDER_STATUSES = [
  'notOrdered',
  'partiallyOrdered',
  'fullyOrdered',
] as const;
export type AdministrationPurchaseRequestOrderStatus =
  (typeof ADMINISTRATION_PURCHASE_REQUEST_ORDER_STATUSES)[number];

/**
 * A guard set (design §5.14): every status classified, so a status added later fails compilation
 * until each set says where it stands — the payroll freeze-gap lesson. No guard tests one status.
 */
export type AdministrationPurchaseRequestGuardSet = Readonly<
  Record<AdministrationPurchaseRequestStatus, boolean>
>;

/** What an RFQ or a PO line may cite (P3, P4): an approved need, nothing ordered or not. */
export const PR_SOURCEABLE: AdministrationPurchaseRequestGuardSet = {
  draft: false,
  pendingApproval: false,
  approved: true,
  rejected: false,
  cancelled: false,
  closed: false,
};

/** What waits on a decision: the decide and return acts, the awaiting list, the sweep. */
export const APPROVAL_PENDING: AdministrationPurchaseRequestGuardSet = {
  draft: false,
  pendingApproval: true,
  approved: false,
  rejected: false,
  cancelled: false,
  closed: false,
};

/** Whose content may still change: the draft alone, which its repository's every write requires. */
export const CONTENT_EDITABLE: AdministrationPurchaseRequestGuardSet = {
  draft: true,
  pendingApproval: false,
  approved: false,
  rejected: false,
  cancelled: false,
  closed: false,
};

/** What a cancel may end (design §5.4 rows 6–8): every status before an order closes it. */
export const PR_CANCELLABLE: AdministrationPurchaseRequestGuardSet = {
  draft: true,
  pendingApproval: true,
  approved: true,
  rejected: false,
  cancelled: false,
  closed: false,
};

/**
 * The acts a request's record may offer (`availableActions`' `key`, phase-2 §4.4), in the order a
 * screen shows them: a draft's edit and submission, a decision and a return on the chain, a cancel
 * while nothing is ordered or the cancel of what is left once something is (phase-4 §7.7) — never
 * both — and the requester's own withdrawal.
 */
export const ADMINISTRATION_PURCHASE_REQUEST_ACTIONS = [
  'edit',
  'submit',
  'decide',
  'return',
  'cancel',
  'cancelRemainder',
  'withdraw',
] as const;
export type AdministrationPurchaseRequestAction =
  (typeof ADMINISTRATION_PURCHASE_REQUEST_ACTIONS)[number];

/**
 * Why a listed act is not enabled (`availableActions`' `reason`): the caller is not the requester;
 * stands on no rung and holds no override within reach; is kept off by a separation-of-duties pair
 * (OD-21 B); would withdraw after the round's first decision; or holds a key that does not cover
 * the request's Unit.
 */
export const ADMINISTRATION_PURCHASE_REQUEST_ACTION_REASONS = [
  'notRequester',
  'notYourStep',
  'separationOfDuties',
  'decided',
  'outOfReach',
] as const;
export type AdministrationPurchaseRequestActionReason =
  (typeof ADMINISTRATION_PURCHASE_REQUEST_ACTION_REASONS)[number];

/**
 * Why a request may not be created or edited as sent (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail
 * `code` on a create or a draft edit): the caller's login names no employee; the employee has no
 * branch or no department, or only a closed one (a closed copy, or a copy in a closed branch, takes
 * no new request); the employee's branch is not the one their department copy lies in; or an edited
 * line names a `lineId` the request does not have.
 */
export const ADMINISTRATION_PURCHASE_REQUEST_DRAFT_PROBLEMS = [
  'noEmployee',
  'unplaced',
  'placementMismatch',
  'unknownLine',
] as const;
export type AdministrationPurchaseRequestDraftProblem =
  (typeof ADMINISTRATION_PURCHASE_REQUEST_DRAFT_PROBLEMS)[number];

/**
 * Why a draft may not be submitted (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code` on a
 * submission, design §5.4 row 2): it has no line; a line's quantity is not above 0; a line's item
 * no longer exists, or is retired; or its department copy no longer lies in its branch, so it has
 * no approval Unit to be decided at (design §7.6) — which a decision and a return also meet (P2.4).
 */
export const ADMINISTRATION_PURCHASE_REQUEST_SUBMIT_PROBLEMS = [
  'noLines',
  'notPositive',
  'itemMissing',
  'itemInactive',
  ...ADMINISTRATION_APPROVAL_UNIT_PROBLEMS,
] as const;
export type AdministrationPurchaseRequestSubmitProblem =
  (typeof ADMINISTRATION_PURCHASE_REQUEST_SUBMIT_PROBLEMS)[number];

/**
 * Why an approver's cuts are refused (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code` on a
 * decision, OD-17 (ii); phase-2 §7.3): 'cuts.<i>.qty' with 'cutTooLarge' (more than the line's
 * open quantity), 'cuts.<i>.lineId' with 'unknownLine' (a line the request does not have), or
 * 'cuts' with 'nothingLeft' (every line would be left at nothing — such a request could never be
 * sourced, so the approver rejects it instead).
 */
export const ADMINISTRATION_PURCHASE_REQUEST_DECISION_PROBLEMS = [
  'cutTooLarge',
  'unknownLine',
  'nothingLeft',
] as const;
export type AdministrationPurchaseRequestDecisionProblem =
  (typeof ADMINISTRATION_PURCHASE_REQUEST_DECISION_PROBLEMS)[number];

/**
 * Why a cancel is refused although its caller may cancel (`ADMINISTRATION_TRANSITION_BLOCKED`'s
 * detail `code` on a cancel, phase-2 §7.4): 'approvalSteps' with 'decided' (the requester's own
 * withdrawal once the current round has its first entry — a holder of the cancel key may still end
 * it), 'lines.<i>.orderedQty' with 'ordered' (something on the line is ordered, so only what is
 * left may go: the remainder's cancel), its `message` the numbers of the orders that hold it, or
 * 'rfqs.<rfqId>' with 'cited' (an RFQ in `RFQ_HOLDS_PR` cites the request, OD-28.3; phase-3 §7.8),
 * one per RFQ, its `message` the RFQ's number, or `draft` for one that has none.
 */
export const ADMINISTRATION_PURCHASE_REQUEST_CANCEL_PROBLEMS = [
  'decided',
  'ordered',
  'cited',
] as const;
export type AdministrationPurchaseRequestCancelProblem =
  (typeof ADMINISTRATION_PURCHASE_REQUEST_CANCEL_PROBLEMS)[number];

/**
 * Why the cancel of what is left of a request is refused (`ADMINISTRATION_TRANSITION_BLOCKED`'s
 * detail `code` on it, phase-4 §4.4): 'lines' with 'nothingOrdered' (the act is the cancel) or
 * 'nothingOpen' (every line is ordered or cancelled in full); 'lines.<i>.lineId' with 'unknownLine'
 * or 'duplicateLine'; 'lines.<i>.qty' with 'qtyTooLarge' (more than the line's open quantity, which
 * `message` gives); or 'rfqs.<rfqId>' with 'cited' (an RFQ in `RFQ_HOLDS_PR` cites a chosen line,
 * OD-28.3), one per RFQ, its `message` as on a cancel.
 */
export const ADMINISTRATION_PURCHASE_REQUEST_REMAINDER_PROBLEMS = [
  'nothingOrdered',
  'nothingOpen',
  'unknownLine',
  'duplicateLine',
  'qtyTooLarge',
  'cited',
] as const;
export type AdministrationPurchaseRequestRemainderProblem =
  (typeof ADMINISTRATION_PURCHASE_REQUEST_REMAINDER_PROBLEMS)[number];

/** A line's quantity, in the item's base unit (design §2.1, Quantities). */
const MAX_REQUEST_QTY = 1_000_000;
const requestQty = zod3Number().check(integer()).min(1).max(MAX_REQUEST_QTY);
/** The catalog's `notes` bound (`administration-catalog.ts`), for the request's two texts. */
const requestText = z.string().trim().check(utf16Max(2000));
const lineNotes = z.string().trim().check(utf16Max(500));
/**
 * A Cairo calendar date, 'YYYY-MM-DD'. A past one is allowed: a returned draft may carry one, and
 * the design sets no rule against it.
 */
const ymd = z.string().refine(isYmd, { message: 'must be a real YYYY-MM-DD date' });

export const AdministrationPurchaseRequestLineSchema = z
  .object({ itemId: objectId(), qty: requestQty, notes: lineNotes.optional() })
  .strict();
export type AdministrationPurchaseRequestLine = z.infer<
  typeof AdministrationPurchaseRequestLineSchema
>;

/**
 * No requester, branch or department (the caller's own copy), no number or status (the server's),
 * no unit on a line (the item's, OD-07) and no counter. A draft may hold no line yet: the
 * submission requires one (design §5.4 row 2).
 */
export const CreateAdministrationPurchaseRequestSchema = z
  .object({
    neededBy: ymd.optional(),
    justification: requestText.optional(),
    notes: requestText.optional(),
    lines: z.array(AdministrationPurchaseRequestLineSchema).max(ADMINISTRATION_MAX_DOCUMENT_LINES),
  })
  .strict();
export type CreateAdministrationPurchaseRequest = z.infer<
  typeof CreateAdministrationPurchaseRequestSchema
>;

/** A line as an edit sends it: with the `lineId` of a line it keeps, without one for a new line. */
export const AdministrationPurchaseRequestLineEditSchema =
  AdministrationPurchaseRequestLineSchema.extend({
    lineId: objectId().optional(),
  }).strict();
export type AdministrationPurchaseRequestLineEdit = z.infer<
  typeof AdministrationPurchaseRequestLineEditSchema
>;

/**
 * A draft's edit: `null` clears a field, and `lines` replaces the whole list — a line sent with
 * its `lineId` keeps its id, one sent without is new, and a line left out is gone. A `lineId`
 * sent twice would make two lines of one, so it is refused here, before any rule.
 */
export const UpdateAdministrationPurchaseRequestSchema = z
  .object({
    neededBy: ymd.nullable().optional(),
    justification: requestText.nullable().optional(),
    notes: requestText.nullable().optional(),
    lines: z
      .array(AdministrationPurchaseRequestLineEditSchema)
      .max(ADMINISTRATION_MAX_DOCUMENT_LINES)
      .superRefine((lines, ctx) => {
        const seen = new Set<string>();
        lines.forEach((line, index) => {
          if (line.lineId === undefined) return;
          const id = line.lineId.toLowerCase();
          if (seen.has(id)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: [index, 'lineId'],
              message: 'a line is sent once',
            });
          }
          seen.add(id);
        });
      })
      .optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateAdministrationPurchaseRequest = z.infer<
  typeof UpdateAdministrationPurchaseRequestSchema
>;

/**
 * A draft sent to its approval chain (design §5.4 row 2): the version it was read at, and nothing
 * else — the number, the business date, the chain and its pin are the server's.
 */
export const SubmitAdministrationPurchaseRequestSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type SubmitAdministrationPurchaseRequest = z.infer<
  typeof SubmitAdministrationPurchaseRequestSchema
>;

/** A decision's, a return's or a cancel's reason (phase-2 §5): 1 to 1,000 characters, trimmed. */
const reason = z.string().trim().min(1).check(utf16Max(1000));

/**
 * One cut (OD-17 (ii); phase-2 §7.3): the amount an approver removes from a line's open quantity,
 * which the line keeps as its `cancelledQty`. The service bounds it by the line's open quantity.
 */
export const AdministrationPurchaseRequestCutSchema = z
  .object({ lineId: objectId(), qty: requestQty })
  .strict();
export type AdministrationPurchaseRequestCut = z.infer<
  typeof AdministrationPurchaseRequestCutSchema
>;

/**
 * A decision on the rung the caller decides (design §5.4 rows 3 and 4, and an intermediate rung's
 * in-state decision): the platform's `DecideApprovalSchema` — `approved` or `rejected`, a comment
 * the service requires on a rejection — plus the version the approver read and, on an approval
 * only, the cuts. A line is cut at most once per decision; a rejection lowers nothing.
 */
export const DecideAdministrationPurchaseRequestSchema = DecideApprovalSchema.extend({
  version: zod3Number().check(integer()).min(0),
  cuts: z
    .array(AdministrationPurchaseRequestCutSchema)
    .max(ADMINISTRATION_MAX_DOCUMENT_LINES)
    .superRefine((cuts, ctx) => {
      const seen = new Set<string>();
      cuts.forEach((cut, index) => {
        const id = cut.lineId.toLowerCase();
        if (seen.has(id)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [index, 'lineId'],
            message: 'a line is cut once per decision',
          });
        }
        seen.add(id);
      });
    })
    .optional(),
})
  .strict()
  .superRefine((body, ctx) => {
    if (body.decision === 'rejected' && body.cuts !== undefined && body.cuts.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['cuts'],
        message: 'a rejection lowers no line',
      });
    }
  });
export type DecideAdministrationPurchaseRequest = z.infer<
  typeof DecideAdministrationPurchaseRequestSchema
>;

/**
 * A return for amendment (OD-72 B; design §5.4 row 5): back to its requester as a draft, its number
 * kept and its round archived, with the reason the requester reads.
 */
export const ReturnAdministrationPurchaseRequestSchema = z
  .object({ version: zod3Number().check(integer()).min(0), reason })
  .strict();
export type ReturnAdministrationPurchaseRequest = z.infer<
  typeof ReturnAdministrationPurchaseRequestSchema
>;

/**
 * A cancel, or the requester's own withdrawal (OD-28 A, OD-28.4 (i); design §5.4 rows 6–8): the
 * version it was read at and, where the act needs one, its reason — on a request awaiting its
 * approvers or approved, and on a draft that carries a number (a returned request). The service
 * says which act the caller's is and whether the reason is required; a draft that never took a
 * number ends without one.
 */
export const CancelAdministrationPurchaseRequestSchema = z
  .object({ version: zod3Number().check(integer()).min(0), reason: reason.optional() })
  .strict();
export type CancelAdministrationPurchaseRequest = z.infer<
  typeof CancelAdministrationPurchaseRequestSchema
>;

/** One line of a remainder's cancel: how much of what is not ordered yet is cancelled. */
export const AdministrationPurchaseRequestRemainderSchema = z
  .object({ lineId: objectId(), qty: requestQty })
  .strict();
export type AdministrationPurchaseRequestRemainder = z.infer<
  typeof AdministrationPurchaseRequestRemainderSchema
>;

/**
 * The cancel of what is left of an approved request once something on it is ordered (OD-28 A;
 * phase-4 §7.7): the version it was read at, always a reason, and the lines with how much of each —
 * every line's whole open quantity when none is named. The service bounds each by what is open.
 */
export const CancelAdministrationPurchaseRequestRemainderSchema = z
  .object({
    version: zod3Number().check(integer()).min(0),
    reason,
    lines: z
      .array(AdministrationPurchaseRequestRemainderSchema)
      .min(1)
      .max(ADMINISTRATION_MAX_DOCUMENT_LINES)
      .optional(),
  })
  .strict();
export type CancelAdministrationPurchaseRequestRemainder = z.infer<
  typeof CancelAdministrationPurchaseRequestRemainderSchema
>;

/**
 * The awaiting-decision list's query (phase-2 §4.1): paging only. It lists every request awaiting
 * a decision within the reader's `.approve` reach, oldest submission first.
 */
export const ListAdministrationPurchaseRequestsAwaitingDecisionQuerySchema =
  PaginationQuerySchema.pick({ page: true, pageSize: true }).strict();
export type ListAdministrationPurchaseRequestsAwaitingDecisionQuery = z.infer<
  typeof ListAdministrationPurchaseRequestsAwaitingDecisionQuerySchema
>;

/**
 * The awaiting-sourcing queue's query (phase-3 §4.1, §7.7): paging only, by request, 50 to a page.
 * It lists the approved requests within the reader's `.view` reach that still have something to
 * buy, oldest approval first.
 */
export const ListAdministrationPurchaseRequestsAwaitingSourcingQuerySchema =
  PaginationQuerySchema.pick({ page: true })
    .extend({ pageSize: PaginationQuerySchema.shape.pageSize.removeDefault().default(50) })
    .strict();
export type ListAdministrationPurchaseRequestsAwaitingSourcingQuery = z.infer<
  typeof ListAdministrationPurchaseRequestsAwaitingSourcingQuerySchema
>;

/** The columns the register sorts on (phase-2 §4.1). */
export const ADMINISTRATION_PURCHASE_REQUEST_SORTS = [
  'number',
  'createdAt',
  'submittedAt',
  'neededBy',
] as const;

/**
 * The register's query (phase-2 §4.1): `search` is the start of a number as typed, matched from
 * its first character without regard to case; `status`, `orderStatus` and `departmentIds` are
 * comma lists; `departmentIds` only narrows — a copy outside the reader's reach adds no row — and
 * takes up to 200 because a company department picked in the filter sends every copy it has;
 * `from` and `to` are Cairo days, both inclusive, bounding `createdAt`.
 */
export const ListAdministrationPurchaseRequestsQuerySchema = PaginationQuerySchema.extend({
  sortBy: z.enum(ADMINISTRATION_PURCHASE_REQUEST_SORTS).default('createdAt'),
  search: z.string().trim().check(utf16Max(100)).optional(),
  status: listQuery(z.enum(ADMINISTRATION_PURCHASE_REQUEST_STATUSES)),
  orderStatus: listQuery(z.enum(ADMINISTRATION_PURCHASE_REQUEST_ORDER_STATUSES)),
  departmentIds: listQuery(objectId(), 200),
  requesterUserId: objectId().optional(),
  from: AdministrationDaySchema.optional(),
  to: AdministrationDaySchema.optional(),
}).strict();
export type ListAdministrationPurchaseRequestsQuery = z.infer<
  typeof ListAdministrationPurchaseRequestsQuerySchema
>;

/**
 * The register's summary query (phase-2 §4.1; P2.7): the register's own filters and nothing else —
 * no page and no order — so its counts are those of the set the register lists under them.
 */
export const AdministrationPurchaseRequestSummaryQuerySchema =
  ListAdministrationPurchaseRequestsQuerySchema.omit({
    page: true,
    pageSize: true,
    sortBy: true,
    sortDir: true,
  });
export type AdministrationPurchaseRequestSummaryQuery = z.infer<
  typeof AdministrationPurchaseRequestSummaryQuerySchema
>;

/**
 * The register's summary (phase-2 §6.5; design §14.5's grouping), over the filtered set within the
 * reader's `.view` reach: how many, by status in the statuses' order, by department copy — most
 * first — and by the Cairo month of `createdAt`, the date the filter's `from` and `to` bound,
 * oldest first. Only the groups the set holds are listed. The rows count copies: the web folds a
 * company department's copies together, as its filter does (phase-2 §9.4).
 */
export interface AdministrationPurchaseRequestSummaryDto {
  /** The register's `totalItems` under the same filters. */
  total: number;
  byStatus: { status: AdministrationPurchaseRequestStatus; count: number }[];
  /** The copy's own name as the organization holds it now; null once it is no longer on file. */
  byDepartment: { departmentId: string; name: LocalizedString | null; count: number }[];
  /** `month` is 'YYYY-MM'. */
  byMonth: { month: string; count: number }[];
}

/** A register row (phase-2 §6.5): the request's own snapshots, so a page reads no other row. */
export interface AdministrationPurchaseRequestDto {
  id: string;
  /** «PR-2026-000001» once it first left draft; null on a draft that never did (OD-58 A). */
  number: string | null;
  status: AdministrationPurchaseRequestStatus;
  orderStatus: AdministrationPurchaseRequestOrderStatus;
  branchId: string;
  /** The filing branch as the request's snapshot names it (design §2.1, Snapshots). */
  branchName: LocalizedString;
  /** The requester's department copy (design §7.5). */
  departmentId: string;
  departmentName: LocalizedString | null;
  requesterUserId: string;
  /** The requester's Arabic name as the directory gave it (D-22). */
  requesterName: string;
  /** 'YYYY-MM-DD', or null. */
  neededBy: string | null;
  lineCount: number;
  submittedAt: string | null;
  createdAt: string;
  version: number;
}

/** One line: its item as the snapshot names it, and its counters. */
export interface AdministrationPurchaseRequestLineDto {
  /** What an edit sends to keep this line. */
  lineId: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  /** The item's base unit, never the client's (OD-07). */
  unitId: string;
  unitName: LocalizedString | null;
  qty: number;
  /** What purchase orders claim of the line, from an order's submission on (phase-4 §7.5). */
  orderedQty: number;
  /** What approvers cut (OD-17 (ii)), and what was cancelled of it since (phase-4 §7.7). */
  cancelledQty: number;
  notes: string | null;
  /**
   * The item's kind as the line copied it (design §2.1, `ItemSnap`): false marks a non-stock item
   * (OD-14 C) on the record and in the editor. Null for a line saved before the copy was kept.
   */
  stockTracked: boolean | null;
}

/**
 * An RFQ that cites the line (phase-3 §7.7): a hint, which blocks nothing — citing a line claims
 * none of it.
 */
export interface AdministrationPurchaseRequestLineRfqDto {
  rfqId: string;
  /** Null until the RFQ is issued. */
  number: string | null;
  status: AdministrationRfqStatus;
  /** Whether the RFQ's award chose an offer for this line; false before an award. */
  awarded: boolean;
  /** What became of that offer; null while the award chose none. */
  order: AdministrationAwardedLineOrderDto | null;
}

/**
 * Whether a purchase order holds a line that an award chose an offer for (phase-4 §7.7): one that
 * counts as ordered, else a draft that names it, else none.
 */
export const ADMINISTRATION_AWARDED_LINE_ORDER_STATES = [
  'ordered',
  'drafted',
  'notOrdered',
] as const;
export type AdministrationAwardedLineOrderState =
  (typeof ADMINISTRATION_AWARDED_LINE_ORDER_STATES)[number];

export interface AdministrationAwardedLineOrderDto {
  state: AdministrationAwardedLineOrderState;
  /** The newest order that holds the line; null unless `ordered`, and when the reader may not open it. */
  number: string | null;
}

/** One line of the queue (phase-3 §7.7): the item as the request's snapshot names it, and what is left. */
export interface AdministrationPurchaseRequestSourceableLineDto extends Pick<
  AdministrationPurchaseRequestLineDto,
  'lineId' | 'itemId' | 'itemCode' | 'itemName' | 'unitId' | 'unitName' | 'notes'
> {
  /** What is still to buy: asked for, less what was cut or cancelled and what is ordered. Above 0. */
  sourceableQty: number;
  /** The RFQs in `RFQ_CITES_LINES` that cite the line, oldest first (P3.2). */
  rfqs: AdministrationPurchaseRequestLineRfqDto[];
}

/**
 * A row of the awaiting-sourcing queue (phase-3 §7.7): an approved request, named by its own
 * snapshots as a register row is, with its lines still to buy — a line ordered, cut or
 * cancelled in full is left out.
 */
export interface AdministrationPurchaseRequestAwaitingSourcingDto extends Pick<
  AdministrationPurchaseRequestDto,
  | 'id'
  | 'number'
  | 'branchId'
  | 'branchName'
  | 'departmentId'
  | 'departmentName'
  | 'requesterUserId'
  | 'requesterName'
  | 'neededBy'
> {
  lines: AdministrationPurchaseRequestSourceableLineDto[];
}

/** The facts printed with the requester's name (design §2.1, `PersonSnap`). */
export interface AdministrationPurchaseRequestRequesterDto {
  employeeCode: string | null;
  jobTitle: LocalizedString | null;
  departmentId: string | null;
  departmentName: LocalizedString | null;
}

/** One stored entry of a round (design §2.1, `ApprovalEntry`), with its two snapshots. */
export type AdministrationApprovalEntryDto = ApprovalEntryDto;

/** A round a return archived (design §5.2, Rounds), of a purchase request or an order. */
export interface AdministrationApprovalRoundDto {
  /** 1 for the first round a return archived, one more for each later one. */
  round: number;
  endedBy: 'returned';
  at: string;
  steps: AdministrationApprovalEntryDto[];
}

/**
 * The record (phase-2 §6.5): the row, the request's texts and snapshots, its lines, its files with
 * their scan states (P2.6), the current round's trail (P2.4), the rounds a return archived, the
 * stamps and reasons of each act, and what this reader may do now.
 */
export interface AdministrationPurchaseRequestDetailDto extends AdministrationPurchaseRequestDto {
  justification: string | null;
  notes: string | null;
  /** The Cairo date of the first submission, 'YYYY-MM-DD': the number's year (OD-57 A). */
  businessDate: string | null;
  requester: AdministrationPurchaseRequestRequesterDto;
  lines: AdministrationPurchaseRequestLineDto[];
  /**
   * Linked and removed only while the request is a draft, by its requester, through the act's key —
   * the first of `.create` and `.edit` whose own scope finds the request and covers its Unit
   * (phase-2 §4.2, §4.3). The record offers these writes exactly when `availableActions` holds
   * `edit` or `submit` enabled; never on status and requester alone.
   */
  attachments: AdministrationPurchaseRequestAttachmentDto[];
  /**
   * The current round on the chain the request was submitted on (phase-2 §8.6), as the engine
   * reads it for this reader: each rung's outcome, the rung it waits on and whether the reader may
   * decide it or step in. Null while the request holds no pin — every draft, a returned one
   * included, and a draft cancelled. Off `pendingApproval` it marks no rung and offers nobody a
   * decision.
   */
  approvalTrail: ApprovalTrailDto | null;
  approvalRounds: AdministrationApprovalRoundDto[];
  submittedBy: string | null;
  approvedAt: string | null;
  approvedByUserId: string | null;
  rejectedAt: string | null;
  rejectedByUserId: string | null;
  returnedAt: string | null;
  returnedByUserId: string | null;
  returnReason: string | null;
  cancelledAt: string | null;
  cancelledByUserId: string | null;
  cancelReason: string | null;
  /** The last cancel of what was left (phase-4 §7.7); the audit trail holds each one. */
  remainderCancelledAt: string | null;
  remainderCancelledByUserId: string | null;
  remainderCancelReason: string | null;
  /** When it closed: all of it ordered or cancelled, and every order of it at its end. */
  closedAt: string | null;
  /** The orders that cite the request, newest first: those this reader may open (P4.4). */
  orders: AdministrationPurchaseRequestOrderDto[];
  availableActions: AdministrationAvailableActionDto[];
}

// ── A request's files — `administration-request-attachments` (phase-2 §4.3; P2.6) ──
//
// The supplier papers' shape (P1b.1): one file per upload, under the field `file`, linked by a
// version-held write and removed by its link alone. A purchase request's list changes only while
// it is a draft, and only by its requester (OD-76 after submission (i); phase-2 §1.2 item 22).

/**
 * The text fields sent beside the file (multipart, so each arrives as a string): what the file is
 * — «مواصفات الطابعة», «صورة العطل» — bounded as a file's display name is, and the version of the
 * request the requester was looking at, because a file's link is an edit of the draft.
 */
export const AddAdministrationPurchaseRequestAttachmentSchema = z
  .object({
    label: z.string().trim().min(1).check(utf16Max(200)),
    version: zod3CoercedNumber().check(integer()).min(0),
  })
  .strict();
export type AddAdministrationPurchaseRequestAttachment = z.infer<
  typeof AddAdministrationPurchaseRequestAttachmentSchema
>;

/** `?version=` on a file's removal — a DELETE carries no body. */
export const AdministrationPurchaseRequestAttachmentVersionQuerySchema = z
  .object({ version: zod3CoercedNumber().check(integer()).min(0) })
  .strict();
export type AdministrationPurchaseRequestAttachmentVersionQuery = z.infer<
  typeof AdministrationPurchaseRequestAttachmentVersionQuerySchema
>;

/** One file on the request's list (list B, design §11.4), its scan state read at read time. */
export interface AdministrationPurchaseRequestAttachmentDto {
  /** What the file’s read and removal name: `/purchase-requests/:id/attachments/:attachmentId`. */
  attachmentId: string;
  categoryKey: string;
  label: string;
  fileName: string;
  mime: string;
  size: number;
  addedByUserId: string;
  addedAt: string;
  /**
   * The file's scan state, never stored (design §11.5): `pending` can be neither previewed nor
   * downloaded yet, `blocked` never. Null when the file is gone or archived, or when this reader
   * may not open the request's files.
   */
  scanStatus: ScanStatus | null;
}

// ── The procurement policy — «سياسة المشتريات» (P3; phase-3 §6.3, §8.3) ─────
//
// How many quotations must be in hand before a supplier is chosen, by the awarded total (OD-23 A;
// P3Q-1). One policy for the whole company, a record of the module's and not a platform setting, so
// no `setting.edit` holder can rewrite it (phase-3 §1.4 item 4). Beside it, who signs the module's
// papers: six platform settings, saved under the same key (P3Q-3).

/** A policy has 1 to 10 value bands. */
export const ADMINISTRATION_POLICY_MAX_BANDS = 10;

/** A band asks for 1 to 20 quotations. */
export const ADMINISTRATION_POLICY_MAX_QUOTATIONS = 20;

/**
 * One value band: the awarded totals it covers, up to `upTo` Egyptian pounds and that amount
 * included, and the quotations they need. A null `upTo` is the open band, any higher amount.
 */
export const AdministrationQuotationBandSchema = z
  .object({
    upTo: MoneyAmountSchema.refine((amount) => amount >= 0, {
      message: 'an amount is not negative',
    }).nullable(),
    minimumQuotations: zod3Number()
      .check(integer())
      .min(1)
      .max(ADMINISTRATION_POLICY_MAX_QUOTATIONS),
  })
  .strict();
export type AdministrationQuotationBand = z.infer<typeof AdministrationQuotationBandSchema>;

/**
 * A band as the policy keeps it. `approvalBand` names the approval chain of the purchase orders whose
 * net total falls in the band (phase-4 §6.4): a number of the band's own, 1 to 10, and not its place,
 * so a band added in the middle hands nobody's chain to the next one. A new band says null, and the
 * server gives it a number; a body that does not say which band is which is refused, since it would
 * move bands off their chains.
 */
export const AdministrationPolicyBandSchema = z
  .object({
    ...AdministrationQuotationBandSchema.shape,
    approvalBand: zod3Number()
      .check(integer())
      .min(1)
      .max(ADMINISTRATION_POLICY_MAX_BANDS)
      .nullable(),
  })
  .strict();
export type AdministrationPolicyBand = z.infer<typeof AdministrationPolicyBandSchema>;

/** The policy until somebody edits it (P3Q-1): any amount needs three quotations. */
export const DEFAULT_QUOTATION_BANDS: readonly AdministrationQuotationBand[] = [
  { upTo: null, minimumQuotations: 3 },
];

/** What is wrong with a band's limit, in its place among the others; null when nothing is. */
const bandLimitProblem = (
  bands: readonly AdministrationQuotationBand[],
  index: number,
): string | null => {
  const upTo = bands[index]?.upTo ?? null;
  if (index === bands.length - 1) return upTo === null ? null : 'the last band has no limit';
  if (upTo === null) return 'only the last band has no limit';
  const previous = bands[index - 1]?.upTo ?? null;
  return previous !== null && upTo <= previous ? 'each limit is above the one before it' : null;
};

/**
 * The bands as a whole: their limits rise, and the last, alone, is open, so that every total falls
 * in exactly one of them; and no two share an approval number, or one chain would decide both.
 */
const quotationBands = z
  .array(AdministrationPolicyBandSchema)
  .min(1)
  .max(ADMINISTRATION_POLICY_MAX_BANDS)
  .superRefine((bands, ctx) => {
    bands.forEach(({ approvalBand }, index) => {
      const message = bandLimitProblem(bands, index);
      if (message !== null) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'upTo'], message });
      }
      if (approvalBand === null) return;
      if (bands.findIndex((other) => other.approvalBand === approvalBand) === index) return;
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [index, 'approvalBand'],
        message: 'a band has an approval number of its own',
      });
    });
  });

/** The policy's edit: the version it was read at, and every band, which replace the stored ones. */
export const UpdateAdministrationProcurementPolicySchema = z
  .object({ quotationBands, version: zod3Number().check(integer()).min(0) })
  .strict();
export type UpdateAdministrationProcurementPolicy = z.infer<
  typeof UpdateAdministrationProcurementPolicySchema
>;

/** One line of a signature block, bounded as the settings that keep it are (phase-3 §8.3). */
const signatureLine = z.string().trim().check(utf16Max(160));

/**
 * What changed of who signs the papers, and nothing else: a value left out stays as it is, so a page
 * opened before someone else's save does not write the old values back. A title is required, since a
 * signature stands over an office; a blank name prints a line for the pen.
 */
export const UpdateAdministrationSignatoriesSchema = z
  .object({
    signatories: z
      .array(
        z
          .object({
            role: z.enum(ADMINISTRATION_SIGNATORY_ROLES),
            title: signatureLine.min(1).optional(),
            name: signatureLine.optional(),
          })
          .strict()
          .refine(({ title, name }) => title !== undefined || name !== undefined, {
            message: 'a signatory is sent with a title, a name or both',
          }),
      )
      .superRefine((signatories, ctx) => {
        signatories.forEach(({ role }, index) => {
          if (signatories.findIndex((other) => other.role === role) === index) return;
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [index, 'role'],
            message: 'a role is sent once',
          });
        });
      }),
  })
  .strict();
export type UpdateAdministrationSignatories = z.infer<typeof UpdateAdministrationSignatoriesSchema>;

/** A rung of a band's approval chain, as an approval panel names it: its caption, or its level. */
export type AdministrationPolicyRung = Pick<ApprovalStep, 'level' | 'label'>;

/**
 * An approval chain that is set and switched on for a band's orders (phase-4 §6.4). One set for a
 * department or for a branch serves the buyers of that department or that branch alone; a null one
 * serves any. It names desks, never people.
 */
export interface AdministrationPolicyChainDto {
  department: { ar: string; en: string } | null;
  branch: { ar: string; en: string } | null;
  rungs: AdministrationPolicyRung[];
}

/** One band as the policy's page reads it. */
export interface AdministrationPolicyBandDto extends AdministrationQuotationBand {
  approvalBand: number;
  /** Empty when nobody has set who approves the band's orders: each is then refused (OD-19 A). */
  chains: AdministrationPolicyChainDto[];
}

/** The policy as its page reads it (phase-3 §6.6), with who signs the papers now. */
export interface AdministrationProcurementPolicyDto {
  /** In the order of their limits, in Egyptian pounds; the last is the open one. */
  quotationBands: AdministrationPolicyBandDto[];
  signatories: AdministrationSignatoryDto[];
  /** What the next edit of the bands sends; the signatories have none. */
  version: number;
}

// ── Requests for quotation — «طلبات عروض الأسعار» (P3; design §2.5, §5.5) ───
//
// The buyer combines lines of approved purchase requests, from any department and branch, into one
// request sent to several suppliers (OD-25 A). An RFQ belongs to the branch of whoever drafts it
// (OD-22 A; design §7.5), never a body field; it is numbered at its issue, never deleted, and its
// status is the server's. A line names its sources and nothing else: its item, its unit and
// its quantity are the server's, read from the lines it cites.

/** The five statuses of design §5.5, in its order. */
export const ADMINISTRATION_RFQ_STATUSES = [
  'draft',
  'issued',
  'evaluating',
  'awarded',
  'cancelled',
] as const;
export type AdministrationRfqStatus = (typeof ADMINISTRATION_RFQ_STATUSES)[number];

/** A guard set over the RFQ's statuses (design §5.14; phase-3 §7.4), each status classified. */
export type AdministrationRfqGuardSet = Readonly<Record<AdministrationRfqStatus, boolean>>;

/** Whose content may still change: the draft alone, which its repository's every edit requires. */
export const RFQ_CONTENT_EDITABLE: AdministrationRfqGuardSet = {
  draft: true,
  issued: false,
  evaluating: false,
  awarded: false,
  cancelled: false,
};

/** While suppliers' offers come in: what closing the bidding ends (phase-3 §7.1, RF3). */
export const RFQ_TAKES_QUOTATIONS: AdministrationRfqGuardSet = {
  draft: false,
  issued: true,
  evaluating: false,
  awarded: false,
  cancelled: false,
};

/**
 * While a quotation already in may still be withdrawn, and its file changed: from the issue to the
 * award or the cancel, which settle every one (phase-3 §4.2, §7.4).
 */
export const RFQ_QUOTATION_WITHDRAWABLE: AdministrationRfqGuardSet = {
  draft: false,
  issued: true,
  evaluating: true,
  awarded: false,
  cancelled: false,
};

/** Once bidding is closed and until the RFQ ends: whose offers may be awarded (phase-3 §7.1, RF4). */
export const RFQ_AWARDABLE: AdministrationRfqGuardSet = {
  draft: false,
  issued: false,
  evaluating: true,
  awarded: false,
  cancelled: false,
};

/** Whose award sheet may be filed signed: an awarded RFQ's (design §11.4; phase-3 §4.2). */
export const RFQ_TAKES_SIGNED_COPY: AdministrationRfqGuardSet = {
  draft: false,
  issued: false,
  evaluating: false,
  awarded: true,
  cancelled: false,
};

/** Which RFQs may be cancelled (RF5 to RF7): every one not ended, so none is without a way out. */
export const RFQ_CANCELLABLE: AdministrationRfqGuardSet = {
  draft: true,
  issued: true,
  evaluating: true,
  awarded: false,
  cancelled: false,
};

/** Which RFQs the queue shows beside a line they cite, and which lock their items' units. */
export const RFQ_CITES_LINES: AdministrationRfqGuardSet = {
  draft: true,
  issued: true,
  evaluating: true,
  awarded: true,
  cancelled: false,
};

/**
 * Which RFQs refuse the cancel of a purchase request they cite (OD-28.3). An awarded one no longer
 * does: a department whose need is gone is released once the award leaves its line unselected.
 */
export const RFQ_HOLDS_PR: AdministrationRfqGuardSet = {
  draft: true,
  issued: true,
  evaluating: true,
  awarded: false,
  cancelled: false,
};

/** The acts an RFQ's record may offer (phase-3 §4.4): each joins with the slice that ships it. */
export const ADMINISTRATION_RFQ_ACTIONS = [
  'edit',
  'issue',
  'recordQuotation',
  'closeBidding',
  'award',
  'cancel',
  'signedCopy',
] as const;
export type AdministrationRfqAction = (typeof ADMINISTRATION_RFQ_ACTIONS)[number];

/**
 * Why a listed act is not enabled: 'outOfReach', the act's key does not reach the RFQ's branch;
 * 'beforeDue', bidding cannot be closed before the response time.
 */
export const ADMINISTRATION_RFQ_ACTION_REASONS = ['outOfReach', 'beforeDue'] as const;
export type AdministrationRfqActionReason = (typeof ADMINISTRATION_RFQ_ACTION_REASONS)[number];

/**
 * Why an RFQ's lines are refused (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code` on a create,
 * a draft's edit or an issue, phase-3 §4.4): 'lines.<i>.sources.<j>' with 'notSourceable' (no such
 * line within the caller's reach, or its request is not approved) or 'duplicateSource' (the RFQ
 * already cites that line); 'lines.<i>.sources.<j>.qty' with 'qtyTooLarge' (more than is still to
 * buy); or 'lines.<i>.sources' with 'mixedItems' (the line's sources name different items).
 */
export const ADMINISTRATION_RFQ_SOURCE_PROBLEMS = [
  'notSourceable',
  'qtyTooLarge',
  'duplicateSource',
  'mixedItems',
] as const;
export type AdministrationRfqSourceProblem = (typeof ADMINISTRATION_RFQ_SOURCE_PROBLEMS)[number];

/**
 * What a draft still lacks when it is issued (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code`,
 * phase-3 §4.4), beside its lines' own problems above: 'lines' with 'noLines'; 'supplierIds' with
 * 'noSuppliers'; 'subject' or 'responseDueAt' with 'missing'; or 'responseDueAt' with 'notFuture',
 * a response time that has passed.
 */
export const ADMINISTRATION_RFQ_ISSUE_PROBLEMS = [
  'noLines',
  'noSuppliers',
  'missing',
  'notFuture',
] as const;
export type AdministrationRfqIssueProblem = (typeof ADMINISTRATION_RFQ_ISSUE_PROBLEMS)[number];

/** Why bidding cannot be closed yet: 'responseDueAt', the time the suppliers were given. */
export const ADMINISTRATION_RFQ_CLOSE_PROBLEMS = ['notReached'] as const;
export type AdministrationRfqCloseProblem = (typeof ADMINISTRATION_RFQ_CLOSE_PROBLEMS)[number];

/**
 * Why a paper does not print (phase-3 §4.4): 'kind' with 'notAvailable', a paper the RFQ does not
 * have now; or 'supplierId' with 'notInvited'.
 */
export const ADMINISTRATION_RFQ_PRINT_PROBLEMS = ['notAvailable', 'notInvited'] as const;
export type AdministrationRfqPrintProblem = (typeof ADMINISTRATION_RFQ_PRINT_PROBLEMS)[number];

/** The most suppliers one RFQ invites (phase-3 §5). */
export const ADMINISTRATION_RFQ_MAX_SUPPLIERS = 20;

/** The most purchase-request lines one RFQ cites, over all its lines (phase-3 §5). */
export const ADMINISTRATION_RFQ_MAX_SOURCES = 100;

/** One source: a line of a purchase request, and how much of it this RFQ asks prices for. */
export const AdministrationRfqSourceSchema = z
  .object({ purchaseRequestId: objectId(), prLineId: objectId(), qty: requestQty })
  .strict();
export type AdministrationRfqSource = z.infer<typeof AdministrationRfqSourceSchema>;

/** No item, unit or quantity on a line: each is the server's, from the sources it names. */
export const AdministrationRfqLineSchema = z
  .object({ sources: z.array(AdministrationRfqSourceSchema).min(1), notes: requestText.optional() })
  .strict();
export type AdministrationRfqLine = z.infer<typeof AdministrationRfqLineSchema>;

const rfqSubject = z.string().trim().min(1).check(utf16Max(200));
/**
 * An ISO instant, its offset a real one: `zod3Datetime` takes any four digits there, as zod 3 did,
 * and a time at `+24:00` names no instant to store.
 */
const rfqInstant = z
  .string()
  .check(zod3Datetime({ offset: true }))
  .refine((value) => !Number.isNaN(Date.parse(value)), { message: 'must name a real instant' });
const rfqLines = z
  .array(AdministrationRfqLineSchema)
  .max(ADMINISTRATION_MAX_DOCUMENT_LINES)
  .superRefine((lines, ctx) => {
    const cited = lines.reduce((sum, line) => sum + line.sources.length, 0);
    if (cited <= ADMINISTRATION_RFQ_MAX_SOURCES) return;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `an RFQ cites at most ${String(ADMINISTRATION_RFQ_MAX_SOURCES)} purchase-request lines`,
    });
  });

/**
 * A draft starts from chosen lines (phase-3 §9.2). No branch (the creator's own, design §7.5), no
 * number or status (the server's), and no supplier or response time, which its edit gives. A draft
 * may hold no line yet: the issue requires one.
 */
export const CreateAdministrationRfqSchema = z
  .object({ subject: rfqSubject.optional(), notes: requestText.optional(), lines: rfqLines })
  .strict();
export type CreateAdministrationRfq = z.infer<typeof CreateAdministrationRfqSchema>;

/**
 * A draft's edit: a field left out is kept, `null` clears one, and `supplierIds` or `lines` replaces
 * its whole list, the lines under new ids. An invited supplier is named once.
 */
export const UpdateAdministrationRfqSchema = z
  .object({
    subject: rfqSubject.nullable().optional(),
    notes: requestText.nullable().optional(),
    responseDueAt: rfqInstant.nullable().optional(),
    supplierIds: z
      .array(objectId())
      .max(ADMINISTRATION_RFQ_MAX_SUPPLIERS)
      .superRefine((ids, ctx) => {
        ids.forEach((id, index) => {
          if (ids.findIndex((other) => other.toLowerCase() === id.toLowerCase()) === index) return;
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [index],
            message: 'a supplier is invited once',
          });
        });
      })
      .optional(),
    lines: rfqLines.optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateAdministrationRfq = z.infer<typeof UpdateAdministrationRfqSchema>;

/** The issue, and the close of bidding: each acts on the RFQ as it was read, and adds nothing. */
export const IssueAdministrationRfqSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type IssueAdministrationRfq = z.infer<typeof IssueAdministrationRfqSchema>;

export const CloseAdministrationRfqBiddingSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type CloseAdministrationRfqBidding = z.infer<typeof CloseAdministrationRfqBiddingSchema>;

/** A cancel: the version it was read at and, once the RFQ is issued, the reason it needs. */
export const CancelAdministrationRfqSchema = z
  .object({ version: zod3Number().check(integer()).min(0), reason: reason.optional() })
  .strict();
export type CancelAdministrationRfq = z.infer<typeof CancelAdministrationRfqSchema>;

/**
 * The register's query (phase-3 §4.1), newest first: `status` is a comma list, and `search` is the
 * start of a number or any part of the subject, without regard to case.
 */
export const ListAdministrationRfqsQuerySchema = PaginationQuerySchema.pick({
  page: true,
  pageSize: true,
})
  .extend({
    status: listQuery(z.enum(ADMINISTRATION_RFQ_STATUSES)),
    search: z.string().trim().check(utf16Max(200)).optional(),
  })
  .strict();
export type ListAdministrationRfqsQuery = z.infer<typeof ListAdministrationRfqsQuerySchema>;

/** A register row (phase-3 §6.6), named by the RFQ's own snapshots. */
export interface AdministrationRfqDto {
  id: string;
  /** «RFQ-2026-000001» from the issue; null on a draft, and on one cancelled as a draft. */
  number: string | null;
  status: AdministrationRfqStatus;
  subject: string | null;
  /** The buyer's branch, which the RFQ belongs to. */
  branchId: string;
  branchName: LocalizedString;
  /** The instant offers are due by, or null. */
  responseDueAt: string | null;
  lineCount: number;
  supplierCount: number;
  createdAt: string;
  issuedAt: string | null;
  version: number;
}

/** Where a line's quantity came from: one purchase-request line, and its part. */
export interface AdministrationRfqSourceDto {
  purchaseRequestId: string;
  /** Kept as the source was cited; every request that may be cited holds one. */
  purchaseRequestNumber: string | null;
  prLineId: string;
  qty: number;
}

export interface AdministrationRfqLineDto {
  lineId: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitId: string;
  unitName: LocalizedString | null;
  /** The item's kind as the line copied it (design §2.1, `ItemSnap`). */
  stockTracked: boolean;
  /** The sum of its sources'. */
  qty: number;
  notes: string | null;
  sources: AdministrationRfqSourceDto[];
}

export interface AdministrationRfqSupplierDto {
  supplierId: string;
  code: string;
  name: LocalizedString;
}

/**
 * An RFQ's papers (phase-3 §8.2): the request, one per invited supplier, and the award sheet, one per
 * RFQ from the close of its bidding.
 */
export const ADMINISTRATION_RFQ_PAPER_KINDS = ['request', 'awardSheet'] as const;
export type AdministrationRfqPaperKind = (typeof ADMINISTRATION_RFQ_PAPER_KINDS)[number];

/** Which paper to print, and for which supplier: the request is each supplier's own. */
export const PrintAdministrationRfqSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('request'), supplierId: objectId() }).strict(),
  z.object({ kind: z.literal('awardSheet') }).strict(),
]);
export type PrintAdministrationRfq = z.infer<typeof PrintAdministrationRfqSchema>;

/** The record (phase-3 §6.6). */
export interface AdministrationRfqDetailDto extends AdministrationRfqDto {
  notes: string | null;
  lines: AdministrationRfqLineDto[];
  invitedSuppliers: AdministrationRfqSupplierDto[];
  createdByUserId: string | null;
  issuedByUserId: string | null;
  biddingClosedAt: string | null;
  biddingClosedByUserId: string | null;
  /** The offers chosen, one per awarded line; empty until the award. */
  awards: AdministrationRfqAwardDto[];
  /** Null until the award. */
  awardFigures: AdministrationRfqAwardFiguresDto | null;
  awardedAt: string | null;
  awardedByUserId: string | null;
  /** The award sheet once it is signed and filed. */
  awardSignedCopy: AdministrationRfqSignedCopyDto | null;
  cancelledAt: string | null;
  cancelledByUserId: string | null;
  cancelReason: string | null;
  /** The orders written from its award that this reader may open, newest first (phase-4 §6.7). */
  orders: AdministrationPurchaseOrderRefDto[];
  /** The papers that print now. */
  papers: AdministrationRfqPaperKind[];
  availableActions: AdministrationAvailableActionDto[];
}

/** One line as the request asks a price for it. */
export interface AdministrationRfqRequestPaperLineDto {
  itemCode: string;
  itemName: LocalizedString;
  unitName: LocalizedString | null;
  qty: number;
  notes: string | null;
}

/** What both papers say of their RFQ (phase-3 §6.6), as it stored it. */
interface AdministrationRfqPaperFacts {
  number: string | null;
  /** The Cairo date of the issue, YYYY-MM-DD; null on a draft. */
  businessDate: string | null;
  status: AdministrationRfqStatus;
  branch: { code: string; name: LocalizedString };
  subject: string | null;
  responseDueAt: string | null;
  cancelledAt: string | null;
  /** Who signs this paper, in the order of its blocks. */
  signatories: AdministrationSignatoryDto[];
}

/**
 * «طلب عروض أسعار», the paper one supplier is handed (phase-3 §8.2), as the RFQ stored it: a draft's
 * is unnumbered, and one cancelled after its issue is marked with the day it ended and no reason.
 * No price is on it.
 */
export interface AdministrationRfqRequestPaperDto extends AdministrationRfqPaperFacts {
  kind: 'request';
  supplier: AdministrationRfqSupplierDto;
  notes: string | null;
  lines: AdministrationRfqRequestPaperLineDto[];
}

// ── Quotations — «عروض أسعار الموردين» (P3.4; design §2.5, §5.5) ─────────────
//
// What one supplier answers an RFQ with, typed from the supplier's paper, whose file is uploaded
// first and is always there (OD-76 A). Money is in pounds on the wire, at most two decimals, EGP
// alone (OD-29 B). A quotation is never deleted: it is withdrawn, or settled by the RFQ's end.

/** The four statuses of phase-3 §7.2, in its order. */
export const ADMINISTRATION_QUOTATION_STATUSES = [
  'received',
  'selected',
  'notSelected',
  'withdrawn',
] as const;
export type AdministrationQuotationStatus = (typeof ADMINISTRATION_QUOTATION_STATUSES)[number];

/** A guard set over the quotation's statuses (design §5.14; phase-3 §7.4), each one classified. */
export type AdministrationQuotationGuardSet = Readonly<
  Record<AdministrationQuotationStatus, boolean>
>;

/** Which quotations still change: one that is neither withdrawn nor settled. */
export const QUOTATION_EDITABLE: AdministrationQuotationGuardSet = {
  received: true,
  selected: false,
  notSelected: false,
  withdrawn: false,
};

/** Which quotations stand: a supplier has one of them on an RFQ, and a file backs one of them. */
export const QUOTATION_LIVE: AdministrationQuotationGuardSet = {
  received: true,
  selected: true,
  notSelected: true,
  withdrawn: false,
};

/** The acts a quotation may offer (phase-3 §4.4), in the order a screen shows them. */
export const ADMINISTRATION_QUOTATION_ACTIONS = ['edit', 'replaceFile', 'withdraw'] as const;
export type AdministrationQuotationAction = (typeof ADMINISTRATION_QUOTATION_ACTIONS)[number];

/**
 * Why a listed act is not enabled: its key does not reach the RFQ's branch, or, on 'replaceFile',
 * the file is archived or deleted and has no new version.
 */
export const ADMINISTRATION_QUOTATION_ACTION_REASONS = ['outOfReach', 'fileUnavailable'] as const;
export type AdministrationQuotationActionReason =
  (typeof ADMINISTRATION_QUOTATION_ACTION_REASONS)[number];

/**
 * Why the file a recording names cannot back it (phase-3 §4.3): 'wrongFile', another record's,
 * another category's, or a version since replaced; 'fileUnavailable', archived or deleted;
 * 'fileBlocked', found infected. A file still being scanned passes (OD-76 A).
 */
export const ADMINISTRATION_QUOTATION_FILE_PROBLEMS = [
  'wrongFile',
  'fileUnavailable',
  'fileBlocked',
] as const;
export type AdministrationQuotationFileProblem =
  (typeof ADMINISTRATION_QUOTATION_FILE_PROBLEMS)[number];

/**
 * Why a quotation is refused (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code`, phase-3 §4.4).
 * On a recording: 'supplierId' with 'notInvited', and 'fileId' with one of the file's above. On a
 * recording and an edit: 'lines.<i>.rfqLineId' with 'unknownLine' or 'duplicateLine';
 * 'lines.<i>.offeredQty' with 'qtyTooLarge' (more than was asked); 'lines.<i>.unitPrice' or 'total'
 * with 'tooLarge' (the line's total, or the sum, is above `MONEY_MAX_AMOUNT`); 'total' with
 * 'mismatch' (the lines, the adjustment and the tax do not make it); or 'notes' with 'required' (an
 * adjustment that nothing explains). On a file's replacement: 'quotationFile' with 'frozen' (bidding
 * is closed, and the file is not a blocked one) or 'fileUnavailable' (it is archived or deleted).
 */
export const ADMINISTRATION_QUOTATION_PROBLEMS = [
  'notInvited',
  'unknownLine',
  'duplicateLine',
  'qtyTooLarge',
  'tooLarge',
  'mismatch',
  'required',
  ...ADMINISTRATION_QUOTATION_FILE_PROBLEMS,
  'frozen',
] as const;
export type AdministrationQuotationProblem = (typeof ADMINISTRATION_QUOTATION_PROBLEMS)[number];

/**
 * What a recording finds taken (`ADMINISTRATION_DUPLICATE`'s detail `field`): the supplier already
 * has a live quotation on the RFQ, or the file already backs one.
 */
export const ADMINISTRATION_QUOTATION_DUPLICATE_FIELDS = ['supplierId', 'fileId'] as const;
export type AdministrationQuotationDuplicateField =
  (typeof ADMINISTRATION_QUOTATION_DUPLICATE_FIELDS)[number];

/** The file category a supplier's quotation is filed in, one key per purpose (design §11.2). */
export const ADMINISTRATION_QUOTATIONS_FILE_CATEGORY = 'administration-quotations';

/** PDF and images only (OD-76 (i)), each previewable in the browser. */
export const ADMINISTRATION_QUOTATION_FILE_MIMES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

/** The category's limit, the one a user meets: the upload's own cap sits 5 MB above it. */
export const ADMINISTRATION_QUOTATION_FILE_MAX_MB = 20;

/** The only currency a quotation is recorded in (OD-29 B). */
export const ADMINISTRATION_QUOTATION_CURRENCY = 'EGP';

const MAX_MINOR = toMinorUnits(MONEY_MAX_AMOUNT);

/** A quotation's figures in piasters, as `quotationTotals` reads them. */
export interface AdministrationQuotationFigures {
  lines: readonly { offeredQty: number; unitPriceMinor: number }[];
  /** Signed: what the paper adds or takes off between its lines and its tax. */
  adjustmentMinor: number;
  taxMinor: number;
}

/** What a quotation's figures make, in piasters. */
export interface AdministrationQuotationTotals {
  /** Each line's total, in the lines' order; null for one above `MONEY_MAX_AMOUNT`. */
  lineTotalsMinor: (number | null)[];
  /** The lines, the adjustment and the tax; null when a line, or the sum, is above that bound. */
  sumMinor: number | null;
}

/**
 * The one sum a quotation is judged by and its form shows (phase-3 §6.2): a line's total is its unit
 * price times what is offered, and the paper's total must equal the lines, the adjustment and the
 * tax. It never throws, where `scaleMinorUnits` and `sumMinorUnits` do past a safe integer, which
 * the contract's own bounds allow: a figure above `MONEY_MAX_AMOUNT` is answered as null.
 */
export const quotationTotals = (
  figures: AdministrationQuotationFigures,
): AdministrationQuotationTotals => {
  const lineTotalsMinor = figures.lines.map(({ offeredQty, unitPriceMinor }) =>
    unitPriceMinor * offeredQty > MAX_MINOR ? null : scaleMinorUnits(unitPriceMinor, offeredQty),
  );
  // No line is below zero, so a sum within the bound was within it at every step, and is exact.
  const sum = lineTotalsMinor.reduce<number>(
    (total, lineTotal) => total + (lineTotal ?? Infinity),
    figures.adjustmentMinor + figures.taxMinor,
  );
  return { lineTotalsMinor, sumMinor: sum > MAX_MINOR ? null : sum };
};

const quotationAmount = MoneyAmountSchema.refine((value) => value >= 0, {
  message: 'an amount is zero or more',
});
/** The shared code without its default: the paper's currency is said, never assumed. */
const quotationCurrency = MoneyCurrencySchema.unwrap().refine(
  (code) => code === ADMINISTRATION_QUOTATION_CURRENCY,
  { message: 'a quotation is recorded in EGP' },
);
const supplierQuoteRef = z.string().trim().min(1).check(utf16Max(100));
const deliveryTerms = z.string().trim().check(utf16Max(500));
/**
 * What is offered of a line, up to the most an RFQ's line can ask for: that is the sum of its
 * sources, each up to a purchase request's own bound. The RFQ's line is the real limit
 * ('qtyTooLarge').
 */
const offeredQty = zod3Number()
  .check(integer())
  .min(1)
  .max(ADMINISTRATION_RFQ_MAX_SOURCES * MAX_REQUEST_QTY);

/** One line's offer. No line total: the server counts it, and never reads the client's. */
export const AdministrationQuotationLineSchema = z
  .object({
    rfqLineId: objectId(),
    offeredQty,
    unitPrice: quotationAmount,
    leadTimeDays: zod3Number().check(integer()).min(0).max(365).optional(),
    notes: requestText.optional(),
  })
  .strict();
export type AdministrationQuotationLine = z.infer<typeof AdministrationQuotationLineSchema>;

const quotationLines = z
  .array(AdministrationQuotationLineSchema)
  .min(1)
  .max(ADMINISTRATION_MAX_DOCUMENT_LINES);

/**
 * A quotation as its supplier's paper has it (phase-3 §4.1). `validUntil` may be past: the record
 * says what the paper says, and the offer is then expired from the start. `fileId` names a file
 * uploaded to this RFQ; its name, type and size are the server's to read. No status, no supplier
 * name and no received date: each is the server's.
 */
export const CreateAdministrationQuotationSchema = z
  .object({
    supplierId: objectId(),
    supplierQuoteRef: supplierQuoteRef.optional(),
    validUntil: ymd,
    currency: quotationCurrency,
    deliveryTerms: deliveryTerms.optional(),
    paymentTerms: paymentTerms.optional(),
    adjustment: MoneyAmountSchema.optional(),
    tax: quotationAmount,
    total: quotationAmount,
    notes: requestText.optional(),
    fileId: objectId(),
    lines: quotationLines,
  })
  .strict();
export type CreateAdministrationQuotation = z.infer<typeof CreateAdministrationQuotationSchema>;

/**
 * An edit: a field left out is kept, `null` clears one that may be empty (an adjustment back to
 * none), and `lines` replaces the whole list under new ids. The supplier never changes, and the file
 * has a route of its own.
 */
export const UpdateAdministrationQuotationSchema = z
  .object({
    supplierQuoteRef: supplierQuoteRef.nullable().optional(),
    validUntil: ymd.optional(),
    currency: quotationCurrency.optional(),
    deliveryTerms: deliveryTerms.nullable().optional(),
    paymentTerms: paymentTerms.nullable().optional(),
    adjustment: MoneyAmountSchema.nullable().optional(),
    tax: quotationAmount.optional(),
    total: quotationAmount.optional(),
    notes: requestText.nullable().optional(),
    lines: quotationLines.optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateAdministrationQuotation = z.infer<typeof UpdateAdministrationQuotationSchema>;

/** A quotation's file uploaded before the quotation is recorded: the file alone, and no field. */
export const UploadAdministrationQuotationFileSchema = z.object({}).strict();

/** The field beside a replacing file (multipart, so a string): the quotation's version. */
export const ReplaceAdministrationQuotationFileSchema = z
  .object({ version: zod3CoercedNumber().check(integer()).min(0) })
  .strict();
export type ReplaceAdministrationQuotationFile = z.infer<
  typeof ReplaceAdministrationQuotationFileSchema
>;

/** A withdrawal: the version it was read at, and the reason the server asks for. */
export const WithdrawAdministrationQuotationSchema = z
  .object({ version: zod3Number().check(integer()).min(0), reason: reason.optional() })
  .strict();
export type WithdrawAdministrationQuotation = z.infer<typeof WithdrawAdministrationQuotationSchema>;

/** What an upload answers: the file a recording may then name. */
export interface AdministrationQuotationUploadDto {
  fileId: string;
  fileName: string;
  mime: string;
  size: number;
}

export interface AdministrationQuotationLineDto {
  lineId: string;
  rfqLineId: string;
  offeredQty: number;
  unitPrice: number;
  lineTotal: number;
  leadTimeDays: number | null;
  notes: string | null;
}

/** The supplier's paper, as the quotation links it. */
export interface AdministrationQuotationFileDto extends AdministrationQuotationUploadDto {
  uploadedAt: string;
  /** Read live, never stored; null when the file is archived or deleted. */
  scanStatus: ScanStatus | null;
}

/** The supplier as the quotation copied it when it was recorded. */
export interface AdministrationQuotationSupplierDto extends AdministrationRfqSupplierDto {
  taxNumber: string | null;
  commercialRegistry: string | null;
  address: string | null;
}

/** A quotation (phase-3 §6.6), its amounts in pounds. */
export interface AdministrationQuotationDto {
  id: string;
  rfqId: string;
  /** Every RFQ that takes quotations holds one. */
  rfqNumber: string | null;
  branchId: string;
  status: AdministrationQuotationStatus;
  supplier: AdministrationQuotationSupplierDto;
  supplierQuoteRef: string | null;
  /** The last Cairo day the offer holds, YYYY-MM-DD. */
  validUntil: string;
  /** Whether that day has passed; on a settled quotation, whether it had when the RFQ ended. */
  expired: boolean;
  deliveryTerms: string | null;
  paymentTerms: string | null;
  notes: string | null;
  receivedAt: string;
  receivedByUserId: string;
  currency: string;
  /** Signed; 0 when the paper has nothing between its lines and its tax. */
  adjustment: number;
  tax: number;
  total: number;
  lines: AdministrationQuotationLineDto[];
  quotationFile: AdministrationQuotationFileDto;
  withdrawnAt: string | null;
  withdrawnByUserId: string | null;
  withdrawReason: string | null;
  /** When the RFQ's award or cancel settled it. */
  settledAt: string | null;
  version: number;
  availableActions: AdministrationAvailableActionDto[];
}

// ── The comparison and the award — «الترسية» (P3.6; phase-3 §7.5, §7.6) ─────
//
// Once bidding is closed the offers are set side by side, line by line, and each line goes to one
// offer or to none (OD-24 A). The comparison is worked out at each read and never stored; the award
// stores what it was judged on, so nothing later moves it. An offer may be awarded, and its
// quotation counts toward the policy's minimum, only while it is VALID: not withdrawn, not expired
// on the day it is judged, its file active in Files and not found infected, its supplier active.

/**
 * Why an award is refused (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code`, phase-3 §4.4):
 * 'selections' with 'empty'. 'selections.<i>.lineId' with 'unknownLine', 'duplicateLine', or
 * 'notSourceable' (a purchase-request line it cites can no longer be bought).
 * 'selections.<i>.quotationId' with 'notReceived' (another RFQ's, or no longer in hand), 'noOffer'
 * (it leaves the line out), 'expired', 'fileUnavailable', 'fileBlocked' or 'supplierInactive'.
 * 'selections.<i>.justification' with 'required', a choice other than the line's lowest offer.
 * 'shortfallReason' with 'required', fewer valid quotations than the policy asks.
 */
export const ADMINISTRATION_RFQ_AWARD_PROBLEMS = [
  'empty',
  'unknownLine',
  'duplicateLine',
  'notSourceable',
  'notReceived',
  'noOffer',
  'expired',
  'fileUnavailable',
  'fileBlocked',
  'supplierInactive',
  'required',
] as const;
export type AdministrationRfqAwardProblem = (typeof ADMINISTRATION_RFQ_AWARD_PROBLEMS)[number];

/** One line's choice: the quotation whose offer wins it. Its figures are the server's to read. */
export const AdministrationRfqSelectionSchema = z
  .object({ lineId: objectId(), quotationId: objectId(), justification: reason.optional() })
  .strict();
export type AdministrationRfqSelection = z.infer<typeof AdministrationRfqSelectionSchema>;

/**
 * An award: one choice per line, and a line left out goes to nobody. The reasons are asked by rule
 * and answered 422, so the body may lack them.
 */
export const AwardAdministrationRfqSchema = z
  .object({
    version: zod3Number().check(integer()).min(0),
    selections: z.array(AdministrationRfqSelectionSchema).max(ADMINISTRATION_MAX_DOCUMENT_LINES),
    shortfallReason: reason.optional(),
  })
  .strict();
export type AwardAdministrationRfq = z.infer<typeof AwardAdministrationRfqSchema>;

/** The offer the award chose for one line. */
export interface AdministrationRfqAwardDto {
  lineId: string;
  quotationId: string;
  quotationLineId: string;
  supplierId: string;
  /** Always there when the offer was not the lowest. */
  justification: string | null;
}

/** What the award was judged on, as it stored it (phase-3 §6.1), its amount in pounds. */
export interface AdministrationRfqAwardFiguresDto {
  /** The chosen offers' line totals, before their quotations' adjustments and tax. */
  awardedTotal: number;
  currency: string;
  /** The minimum the policy asked at that total. */
  requiredQuotations: number;
  /** How many quotations of the RFQ were valid. */
  validQuotations: number;
  /** Always there when fewer were valid than the policy asked. */
  shortfallReason: string | null;
}

/** One quotation's offer for a line, beside the others. */
export interface AdministrationRfqOfferDto {
  quotationId: string;
  quotationLineId: string;
  supplier: AdministrationRfqSupplierDto;
  offeredQty: number;
  unitPrice: number;
  lineTotal: number;
  leadTimeDays: number | null;
  /**
   * This and the three below say why its quotation is not `valid`. Once awarded, they are what the
   * award judged and stored; an award made before P3.7 stored no reason, so a quotation it did not
   * count is `expired` or bears none. Once cancelled, expiry is judged on the date of the cancel, and
   * the file and the supplier are as they are today.
   */
  expired: boolean;
  fileBlocked: boolean;
  fileUnavailable: boolean;
  supplierInactive: boolean;
  /** Less than the line asks for. */
  partial: boolean;
  /** The smallest unit price among the line's unexpired offers, valid or not; a tie marks each. */
  lowest: boolean;
  /** The award chose it. */
  awarded: boolean;
}

/** An RFQ line, and what it was offered, in the order the quotations were recorded. */
export interface AdministrationRfqComparisonLineDto {
  lineId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitName: LocalizedString | null;
  qty: number;
  /** What is still to buy of its sources together (phase-4 §6.7); null once the RFQ has ended. */
  sourceableQty: number | null;
  notes: string | null;
  offers: AdministrationRfqOfferDto[];
}

/** What a quotation says of all its lines at once. */
export interface AdministrationRfqComparisonQuotationDto {
  quotationId: string;
  supplier: AdministrationRfqSupplierDto;
  supplierQuoteRef: string | null;
  status: AdministrationQuotationStatus;
  /**
   * Whether it may be awarded and counts toward the minimum; as the award judged it, once awarded;
   * null once cancelled, when nothing asks.
   */
  valid: boolean | null;
  /** The last Cairo day the offer holds, YYYY-MM-DD. */
  validUntil: string;
  deliveryTerms: string | null;
  paymentTerms: string | null;
  notes: string | null;
  currency: string;
  /** The sum of its lines, before the adjustment and the tax. */
  linesTotal: number;
  adjustment: number;
  tax: number;
  total: number;
}

/** The offers side by side (phase-3 §7.6): a withdrawn quotation's are not among them. */
export interface AdministrationRfqComparisonDto {
  rfqId: string;
  status: AdministrationRfqStatus;
  /** The RFQ as it was compared: an award sends this, so a quotation changed since refuses it. */
  version: number;
  lines: AdministrationRfqComparisonLineDto[];
  quotations: AdministrationRfqComparisonQuotationDto[];
  /** How many of them are valid; null once the RFQ has ended, when `awardFigures` says it. */
  validQuotations: number | null;
  /** The policy's minimums by value, ascending; null once the RFQ has ended. */
  quotationBands: AdministrationQuotationBand[] | null;
  /** Null until the award. */
  awardFigures: AdministrationRfqAwardFiguresDto | null;
}

/**
 * «محضر ترسية عروض الأسعار», the sheet the award is signed on (phase-3 §8.2), printed from the close
 * of bidding: before the award it holds the offers alone, and `awards` is empty.
 */
export interface AdministrationRfqAwardSheetPaperDto extends AdministrationRfqPaperFacts {
  kind: 'awardSheet';
  /** When it was awarded, on whose Cairo day the offers' expiry was judged; null until then. */
  awardedAt: string | null;
  comparison: AdministrationRfqComparisonDto;
  awards: AdministrationRfqAwardDto[];
}

/** What a print answers, by the kind it asked for. */
export type AdministrationRfqPaperDto =
  AdministrationRfqRequestPaperDto | AdministrationRfqAwardSheetPaperDto;

/** The file category the module's signed papers are filed in (design §11.2). */
export const ADMINISTRATION_SIGNED_PAPERS_FILE_CATEGORY = 'administration-signed-papers';

/** PDF and images only, as the quotations' (phase-3 §8.1). */
export const ADMINISTRATION_SIGNED_PAPER_MIMES = ADMINISTRATION_QUOTATION_FILE_MIMES;

/** The category's limit, the one a user meets: the upload's own cap sits 5 MB above it. */
export const ADMINISTRATION_SIGNED_PAPER_MAX_MB = 10;

/**
 * The RFQ's version, a string either way: the field beside the signed copy's file (multipart), and
 * the query of its withdrawal, which has no body.
 */
export const AdministrationRfqSignedCopyVersionSchema = z
  .object({ version: zod3CoercedNumber().check(integer()).min(0) })
  .strict();
export type AdministrationRfqSignedCopyVersion = z.infer<
  typeof AdministrationRfqSignedCopyVersionSchema
>;

/** The signed award sheet, as the RFQ links it: a quotation's file's shape. */
export type AdministrationRfqSignedCopyDto = AdministrationQuotationFileDto;

// ── Purchase orders — «أوامر الشراء» (P4; design §2.5, §5.6; phase-4 §5) ─────
//
// An order buys lines that an RFQ's award gave one supplier (OD-27 A), at the award's prices. Its
// lines name the offer's lines, and how much of each purchase request they buy for: the item, the
// unit, the line's quantity, the prices and the totals are the server's. A draft holds no quantity;
// the submission claims it. The order belongs to the branch of whoever drafts it, takes its number at
// its first submission and is never deleted.

/** The seven statuses of design §5.6, in its order. */
export const ADMINISTRATION_PURCHASE_ORDER_STATUSES = [
  'draft',
  'pendingApproval',
  'approved',
  'issued',
  'closed',
  'rejected',
  'cancelled',
] as const;
export type AdministrationPurchaseOrderStatus =
  (typeof ADMINISTRATION_PURCHASE_ORDER_STATUSES)[number];

/**
 * What has arrived of an order (design §5.12; phase-5 §7.4). `fullyReceived` is an order of which
 * nothing is to come, so one ended short reads it too, whatever arrived.
 */
export const ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES = [
  'notReceived',
  'partiallyReceived',
  'fullyReceived',
] as const;
export type AdministrationPurchaseOrderReceiptStatus =
  (typeof ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES)[number];

/** A guard set over the order's statuses (design §5.14; phase-4 §7.4), each status classified. */
export type AdministrationPurchaseOrderGuardSet = Readonly<
  Record<AdministrationPurchaseOrderStatus, boolean>
>;

/** Whose content may still change: the draft alone, which its repository's every edit requires. */
export const PO_CONTENT_EDITABLE: AdministrationPurchaseOrderGuardSet = {
  draft: true,
  pendingApproval: false,
  approved: false,
  issued: false,
  closed: false,
  rejected: false,
  cancelled: false,
};

/** What waits on a decision: the decision and the return, and the list of what awaits one. */
export const PO_APPROVAL_PENDING: AdministrationPurchaseOrderGuardSet = {
  draft: false,
  pendingApproval: true,
  approved: false,
  issued: false,
  closed: false,
  rejected: false,
  cancelled: false,
};

/** What may be sent to its supplier (design §5.6 row 6): an approved order, once. */
export const PO_ISSUABLE: AdministrationPurchaseOrderGuardSet = {
  draft: false,
  pendingApproval: false,
  approved: true,
  issued: false,
  closed: false,
  rejected: false,
  cancelled: false,
};

/**
 * Whose print is the paper of record, counted (phase-4 §8.3): every order that was approved. A
 * cancelled one is asked for its approval too, since the status alone does not tell.
 */
export const PO_PRINTS_RECORD: AdministrationPurchaseOrderGuardSet = {
  draft: false,
  pendingApproval: false,
  approved: true,
  issued: true,
  closed: true,
  rejected: false,
  cancelled: true,
};

/** Whose copy signed by the supplier may be filed, or replaced (OD-31 A; phase-4 §8.2). */
export const PO_TAKES_SIGNED_COPY: AdministrationPurchaseOrderGuardSet = {
  draft: false,
  pendingApproval: false,
  approved: false,
  issued: true,
  closed: true,
  rejected: false,
  cancelled: false,
};

/** Whose filed copy may be withdrawn, for a wrong file: never a closed order's (OD-59 (iii)). */
export const PO_SIGNED_COPY_WITHDRAWABLE: AdministrationPurchaseOrderGuardSet = {
  draft: false,
  pendingApproval: false,
  approved: false,
  issued: true,
  closed: false,
  rejected: false,
  cancelled: false,
};

/** What a cancel may end (design §5.6 rows 9 to 12): every order that has not ended. */
export const PO_CANCELLABLE: AdministrationPurchaseOrderGuardSet = {
  draft: true,
  pendingApproval: true,
  approved: true,
  issued: true,
  closed: false,
  rejected: false,
  cancelled: false,
};

/** What the cancel of a remainder may cut (OD-26 A): an order whose quantities are agreed. */
export const PO_REMAINDER_CANCELLABLE: AdministrationPurchaseOrderGuardSet = {
  draft: false,
  pendingApproval: false,
  approved: true,
  issued: true,
  closed: false,
  rejected: false,
  cancelled: false,
};

/**
 * The live orders: what they name of a purchase request's line, or of an offer's, is ordered, less
 * what was cancelled of it. A draft names it and holds nothing; a rejected or cancelled one gave it
 * back.
 */
export const PO_COUNTS_AS_ORDERED: AdministrationPurchaseOrderGuardSet = {
  draft: false,
  pendingApproval: true,
  approved: true,
  issued: true,
  closed: true,
  rejected: false,
  cancelled: false,
};

/** Which orders keep a warehouse they name from retiring (OD-70 B): every one not ended. */
export const PO_HOLDS_WAREHOUSE: AdministrationPurchaseOrderGuardSet = {
  draft: true,
  pendingApproval: true,
  approved: true,
  issued: true,
  closed: false,
  rejected: false,
  cancelled: false,
};

/** Which orders goods still come on (phase-5 §7.5): what a receipt is written on, and what is on order. */
export const PO_RECEIVABLE: AdministrationPurchaseOrderGuardSet = {
  draft: false,
  pendingApproval: false,
  approved: false,
  issued: true,
  closed: false,
  rejected: false,
  cancelled: false,
};

/**
 * Whose hold on a purchase request is not settled yet (design §4.2.2; phase-5 §7.11): while one of
 * these holds some of it, the request does not close.
 */
export const PO_CLAIM_OPEN: AdministrationPurchaseOrderGuardSet = {
  draft: false,
  pendingApproval: true,
  approved: true,
  issued: true,
  closed: false,
  rejected: false,
  cancelled: false,
};

/** Which orders lock the unit of the items they name: every one that still says its quantities. */
export const PO_LOCKS_ITEM_UNIT: AdministrationPurchaseOrderGuardSet = {
  draft: true,
  pendingApproval: true,
  approved: true,
  issued: true,
  closed: true,
  rejected: true,
  cancelled: false,
};

/** The acts an order's record may offer (phase-4 §4.4): each joins with the slice that ships it. */
export const ADMINISTRATION_PURCHASE_ORDER_ACTIONS = [
  'edit',
  'submit',
  'decide',
  'return',
  'print',
  'issue',
  'signedCopy',
  'cancel',
  'close',
  'cancelRemainder',
] as const;
export type AdministrationPurchaseOrderAction =
  (typeof ADMINISTRATION_PURCHASE_ORDER_ACTIONS)[number];

/**
 * Why a listed act is not enabled: the act's key does not reach the order's branch; a
 * separation-of-duties pair keeps the reader off it (OD-21 B); they stand on no rung the order waits
 * on, and no override of theirs reaches it; of a cancel of a remainder, one unit is all that is still
 * to come, which the act that ends the order takes; or, of that act, a draft goods receipt stands on
 * the order, to be posted or cancelled first.
 */
export const ADMINISTRATION_PURCHASE_ORDER_ACTION_REASONS = [
  'outOfReach',
  'separationOfDuties',
  'notYourStep',
  'nothingLeft',
  'draftReceipt',
] as const;
export type AdministrationPurchaseOrderActionReason =
  (typeof ADMINISTRATION_PURCHASE_ORDER_ACTION_REASONS)[number];

/**
 * Why a draft is refused (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code` on a create or an edit,
 * phase-4 §4.4): 'rfqId' with 'notAwarded'; 'quotationId' with 'notSelected', a quotation that won no
 * line of the award; 'lines.<i>.quotationLineId' with 'notSelected', a line of another quotation or
 * one the award did not choose; 'lines.<i>.lineId' with 'unknownLine' or 'duplicateLine' (an edit's);
 * 'lines.<i>.sources.<j>' with 'notSource' (the RFQ's line does not cite it), 'duplicateSource' (named
 * twice on the line) or 'notSourceable' (its request is no longer approved);
 * 'lines.<i>.sources.<j>.qty' with 'qtyTooLarge' and 'lines.<i>.qty' with 'overOffered', each with
 * what is left to the whole order as its `message`; 'adjustmentNote' with 'required'; or 'finalTotal'
 * with 'negative' or 'tooLarge', the latter for any amount above `MONEY_MAX_AMOUNT`.
 */
export const ADMINISTRATION_PURCHASE_ORDER_DRAFT_PROBLEMS = [
  'notAwarded',
  'notSelected',
  'unknownLine',
  'duplicateLine',
  'notSource',
  'duplicateSource',
  'notSourceable',
  'qtyTooLarge',
  'overOffered',
  'required',
  'negative',
  'tooLarge',
] as const;
export type AdministrationPurchaseOrderDraftProblem =
  (typeof ADMINISTRATION_PURCHASE_ORDER_DRAFT_PROBLEMS)[number];

/**
 * What a draft still lacks when it is submitted (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code`,
 * phase-4 §4.4), beside a draft's own problems above, which it is judged by again: 'lines' with
 * 'noLines'; 'lines.<i>.deliveryWarehouseId' with 'missing'; 'expectedDeliveryAt' with 'missing', or
 * with 'past', a Cairo day before today; or 'expiredOfferNote' with 'required', where the offer's last
 * day has passed and nothing says that the supplier still holds its price.
 */
export const ADMINISTRATION_PURCHASE_ORDER_SUBMIT_PROBLEMS = [
  'noLines',
  'missing',
  'past',
  'required',
] as const;
export type AdministrationPurchaseOrderSubmitProblem =
  (typeof ADMINISTRATION_PURCHASE_ORDER_SUBMIT_PROBLEMS)[number];

/**
 * Why an order does not print (phase-4 §4.4, §8.3): 'status' with 'notAvailable', on one rejected, or
 * cancelled before it was approved, which the supplier never held.
 */
export const ADMINISTRATION_PURCHASE_ORDER_PRINT_PROBLEMS = ['notAvailable'] as const;
export type AdministrationPurchaseOrderPrintProblem =
  (typeof ADMINISTRATION_PURCHASE_ORDER_PRINT_PROBLEMS)[number];

/**
 * Why the cancel of what is left of an order is refused (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail
 * `code` on it, phase-4 §4.4): 'lines.<i>.lineId' with 'unknownLine' or 'duplicateLine';
 * 'lines.<i>.qty' with 'qtyTooLarge' (more than is still to come of the line, which `message` gives);
 * or 'lines' with 'nothingLeft' (it would leave nothing to come: `message` is the record's act that
 * ends the order, 'cancel' or, once a goods receipt was posted on it, 'close').
 */
export const ADMINISTRATION_PURCHASE_ORDER_REMAINDER_PROBLEMS = [
  'unknownLine',
  'duplicateLine',
  'qtyTooLarge',
  'nothingLeft',
] as const;
export type AdministrationPurchaseOrderRemainderProblem =
  (typeof ADMINISTRATION_PURCHASE_ORDER_REMAINDER_PROBLEMS)[number];

/**
 * Why an issued order is not cancelled (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code` on its
 * cancel, phase-5 §4.4): 'receipts' with 'posted', a goods receipt was posted on it, whose number is
 * the `message` (the act is the close); or with 'draft', one detail a draft, whose `message` is its
 * store's code, whoever wrote it and the day.
 */
export const ADMINISTRATION_PURCHASE_ORDER_CANCEL_PROBLEMS = ['posted', 'draft'] as const;
export type AdministrationPurchaseOrderCancelProblem =
  (typeof ADMINISTRATION_PURCHASE_ORDER_CANCEL_PROBLEMS)[number];

/**
 * Why an order is not ended short (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code` on its close,
 * phase-5 §4.4): 'receipts' with 'none', no goods receipt was ever posted on it (the act is the
 * cancel); or with 'draft', as the cancel's.
 */
export const ADMINISTRATION_PURCHASE_ORDER_CLOSE_PROBLEMS = ['none', 'draft'] as const;
export type AdministrationPurchaseOrderCloseProblem =
  (typeof ADMINISTRATION_PURCHASE_ORDER_CLOSE_PROBLEMS)[number];

/**
 * Why an order does not take what a goods receipt says of it (`ADMINISTRATION_TRANSITION_BLOCKED`'s
 * detail `code`, phase-5 §4.4): 'purchaseOrderId' with 'notReceivable', it is not issued;
 * 'lines.<i>.poLineId' with 'unknownLine', 'duplicateLine' or 'otherWarehouse', a line that goes to
 * another store; or 'lines.<i>.acceptedQty' with 'qtyTooLarge' (`message` what is to come of the line).
 */
export const ADMINISTRATION_PURCHASE_ORDER_RECEIVE_PROBLEMS = [
  'notReceivable',
  'unknownLine',
  'duplicateLine',
  'otherWarehouse',
  'qtyTooLarge',
] as const;
export type AdministrationPurchaseOrderReceiveProblem =
  (typeof ADMINISTRATION_PURCHASE_ORDER_RECEIVE_PROBLEMS)[number];

/** The most purchase-request lines one order cites, over all its lines (phase-4 §5). */
export const ADMINISTRATION_PURCHASE_ORDER_MAX_SOURCES = 100;

/** An order's figures in piasters, as `orderTotals` reads them. */
export interface AdministrationPurchaseOrderFigures {
  lines: readonly { qty: number; unitPriceMinor: number }[];
  /** Signed: a charge above the lines, or a discount below them. */
  adjustmentMinor: number;
  taxMinor: number;
}

/** What an order's figures make, in piasters; null for each that passes `MONEY_MAX_AMOUNT`. */
export interface AdministrationPurchaseOrderTotals {
  /** Each line's total, in the lines' order. */
  lineTotalsMinor: (number | null)[];
  /** The lines alone: what the order is approved by (OD-18 A), before its tax and its adjustment. */
  netTotalMinor: number | null;
  /** What the supplier is paid. Below zero when a discount is above the lines and the tax. */
  finalTotalMinor: number | null;
}

/**
 * The one sum an order is judged by and its form shows (phase-4 §6.2), over the quotation's own: a
 * figure out of range is answered as null, never thrown. An order's net total leaves out the tax and
 * the adjustment, where a quotation's total holds both.
 */
export const orderTotals = ({
  lines,
  adjustmentMinor,
  taxMinor,
}: AdministrationPurchaseOrderFigures): AdministrationPurchaseOrderTotals => {
  const priced = lines.map(({ qty, unitPriceMinor }) => ({ offeredQty: qty, unitPriceMinor }));
  const net = quotationTotals({ lines: priced, adjustmentMinor: 0, taxMinor: 0 });
  const netTotalMinor = net.sumMinor;
  const { sumMinor } = quotationTotals({ lines: priced, adjustmentMinor, taxMinor });
  return {
    lineTotalsMinor: net.lineTotalsMinor,
    netTotalMinor,
    // A discount could bring a net total that is out of range back within it: neither is stored.
    finalTotalMinor: netTotalMinor === null ? null : sumMinor,
  };
};

/** One source: a line of a purchase request, and how much of it this order's line buys. */
export const AdministrationPurchaseOrderSourceSchema = z
  .object({ purchaseRequestId: objectId(), prLineId: objectId(), qty: requestQty })
  .strict();
export type AdministrationPurchaseOrderSource = z.infer<
  typeof AdministrationPurchaseOrderSourceSchema
>;

/**
 * No item, unit, price, total or quantity on a line: the offer's line gives the first three, and its
 * sources add up to the last. The warehouse is where it is delivered, which a draft may leave out.
 */
export const AdministrationPurchaseOrderLineSchema = z
  .object({
    quotationLineId: objectId(),
    deliveryWarehouseId: objectId().optional(),
    notes: lineNotes.optional(),
    sources: z.array(AdministrationPurchaseOrderSourceSchema).min(1),
  })
  .strict();
export type AdministrationPurchaseOrderLine = z.infer<typeof AdministrationPurchaseOrderLineSchema>;

/** A line as an edit sends it: with the `lineId` of a line it keeps, without one for a new line. */
export const AdministrationPurchaseOrderLineEditSchema =
  AdministrationPurchaseOrderLineSchema.extend({ lineId: objectId().optional() }).strict();
export type AdministrationPurchaseOrderLineEdit = z.infer<
  typeof AdministrationPurchaseOrderLineEditSchema
>;

/** What every line of one order cites together, bounded: each source is claimed in one transaction. */
const boundedOrderSources = (
  lines: readonly { sources: readonly unknown[] }[],
  ctx: z.RefinementCtx,
): void => {
  const cited = lines.reduce((sum, line) => sum + line.sources.length, 0);
  if (cited <= ADMINISTRATION_PURCHASE_ORDER_MAX_SOURCES) return;
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    message: `an order cites at most ${String(ADMINISTRATION_PURCHASE_ORDER_MAX_SOURCES)} purchase-request lines`,
  });
};
/** The buyer's word on an amount or a date: why there is a charge, or that a price still holds. */
const orderNote = z.string().trim().check(utf16Max(1000));

/**
 * A draft written from an award (phase-4 §4.1). `deliveryTerms`, `paymentTerms` and `notes` left out
 * are the quotation's own, and `null` says none. `adjustment` and `tax` are this order's (P4Q-4), in
 * pounds.
 * No supplier, branch, number or status: each is the server's. A draft may hold no line yet.
 */
export const CreateAdministrationPurchaseOrderSchema = z
  .object({
    rfqId: objectId(),
    quotationId: objectId(),
    expectedDeliveryAt: ymd.optional(),
    deliveryTerms: deliveryTerms.nullable().optional(),
    paymentTerms: paymentTerms.nullable().optional(),
    notes: requestText.nullable().optional(),
    adjustment: MoneyAmountSchema.optional(),
    adjustmentNote: orderNote.optional(),
    tax: quotationAmount,
    expiredOfferNote: orderNote.optional(),
    lines: z
      .array(AdministrationPurchaseOrderLineSchema)
      .max(ADMINISTRATION_MAX_DOCUMENT_LINES)
      .superRefine(boundedOrderSources),
  })
  .strict();
export type CreateAdministrationPurchaseOrder = z.infer<
  typeof CreateAdministrationPurchaseOrderSchema
>;

/**
 * A draft's edit: a field left out is kept, `null` clears one that may be empty, and `lines` replaces
 * the whole list, a line sent with its `lineId` keeping it. The award it was written from never
 * changes: for another supplier the buyer writes another order.
 */
export const UpdateAdministrationPurchaseOrderSchema = z
  .object({
    expectedDeliveryAt: ymd.nullable().optional(),
    deliveryTerms: deliveryTerms.nullable().optional(),
    paymentTerms: paymentTerms.nullable().optional(),
    notes: requestText.nullable().optional(),
    adjustment: MoneyAmountSchema.nullable().optional(),
    adjustmentNote: orderNote.nullable().optional(),
    tax: quotationAmount.optional(),
    expiredOfferNote: orderNote.nullable().optional(),
    lines: z
      .array(AdministrationPurchaseOrderLineEditSchema)
      .max(ADMINISTRATION_MAX_DOCUMENT_LINES)
      .superRefine(boundedOrderSources)
      .optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateAdministrationPurchaseOrder = z.infer<
  typeof UpdateAdministrationPurchaseOrderSchema
>;

/**
 * A draft sent to the chain of its band (phase-4 §4.2): the version it was read at, and nothing else.
 * The number, the business date, the band, its chain and the quantities it claims are the server's.
 */
export const SubmitAdministrationPurchaseOrderSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type SubmitAdministrationPurchaseOrder = z.infer<
  typeof SubmitAdministrationPurchaseOrderSchema
>;

/**
 * A decision on the rung the caller decides (phase-4 §4.2): the platform's own, whose comment the
 * service requires on a rejection, and the version the approver read. It changes no quantity: an
 * approver who wants another order returns this one.
 */
export const DecideAdministrationPurchaseOrderSchema = DecideApprovalSchema.extend({
  version: zod3Number().check(integer()).min(0),
}).strict();
export type DecideAdministrationPurchaseOrder = z.infer<
  typeof DecideAdministrationPurchaseOrderSchema
>;

/** A return for amendment (OD-72 B): a draft again under its number, with why. */
export const ReturnAdministrationPurchaseOrderSchema = z
  .object({ version: zod3Number().check(integer()).min(0), reason })
  .strict();
export type ReturnAdministrationPurchaseOrder = z.infer<
  typeof ReturnAdministrationPurchaseOrderSchema
>;

/** The issue to the supplier (phase-4 §4.2): the version it was read at, and nothing else. */
export const IssueAdministrationPurchaseOrderSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type IssueAdministrationPurchaseOrder = z.infer<
  typeof IssueAdministrationPurchaseOrderSchema
>;

/** A print: the order has one paper, and its version does not move, so nothing is sent. */
export const PrintAdministrationPurchaseOrderSchema = z.object({}).strict();

/** The order's version, beside the signed copy's file or on its withdrawal, as an RFQ's. */
export const AdministrationPurchaseOrderSignedCopyVersionSchema =
  AdministrationRfqSignedCopyVersionSchema;
export type AdministrationPurchaseOrderSignedCopyVersion = z.infer<
  typeof AdministrationPurchaseOrderSignedCopyVersionSchema
>;

/** A cancel: the version it was read at and, once the order carries a number, its reason. */
export const CancelAdministrationPurchaseOrderSchema = z
  .object({ version: zod3Number().check(integer()).min(0), reason: reason.optional() })
  .strict();
export type CancelAdministrationPurchaseOrder = z.infer<
  typeof CancelAdministrationPurchaseOrderSchema
>;

/** One line of the cancel of an order's remainder: how much of what is still to come is cancelled. */
export const AdministrationPurchaseOrderRemainderSchema = z
  .object({ lineId: objectId(), qty: requestQty })
  .strict();
export type AdministrationPurchaseOrderRemainder = z.infer<
  typeof AdministrationPurchaseOrderRemainderSchema
>;

/**
 * The cancel of what is left of an order, or of a part of it (OD-26 A; phase-4 §4.2): the version it
 * was read at, always a reason, and the lines with how much of each. Unlike a request's, it names its
 * lines always, since all of what is left is the act that ends the order.
 */
export const CancelAdministrationPurchaseOrderRemainderSchema = z
  .object({
    version: zod3Number().check(integer()).min(0),
    reason,
    lines: z
      .array(AdministrationPurchaseOrderRemainderSchema)
      .min(1)
      .max(ADMINISTRATION_MAX_DOCUMENT_LINES),
  })
  .strict();
export type CancelAdministrationPurchaseOrderRemainder = z.infer<
  typeof CancelAdministrationPurchaseOrderRemainderSchema
>;

/**
 * The short-close of an issued order (OD-28 A; phase-5 §4.1), once a goods receipt was posted on it:
 * the version it was read at, and always a reason. All that is still to come is cancelled.
 */
export const CloseAdministrationPurchaseOrderSchema = z
  .object({ version: zod3Number().check(integer()).min(0), reason })
  .strict();
export type CloseAdministrationPurchaseOrder = z.infer<
  typeof CloseAdministrationPurchaseOrderSchema
>;

/**
 * The register's query (phase-4 §4.1), newest first: `status` and `receiptStatus` are comma lists,
 * `from` and `to` are Cairo days of the order's creation, both included, and `search` is the start of
 * a number or any part of the supplier's name, without regard to case.
 */
export const ListAdministrationPurchaseOrdersQuerySchema = PaginationQuerySchema.pick({
  page: true,
  pageSize: true,
})
  .extend({
    status: listQuery(z.enum(ADMINISTRATION_PURCHASE_ORDER_STATUSES)),
    receiptStatus: listQuery(z.enum(ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES)),
    supplierId: objectId().optional(),
    rfqId: objectId().optional(),
    purchaseRequestId: objectId().optional(),
    from: AdministrationDaySchema.optional(),
    to: AdministrationDaySchema.optional(),
    search: z.string().trim().check(utf16Max(200)).optional(),
  })
  .strict();
export type ListAdministrationPurchaseOrdersQuery = z.infer<
  typeof ListAdministrationPurchaseOrdersQuerySchema
>;

/** The register's file (phase-4 §8.5): its filters, and every order they find rather than a page. */
export const ExportAdministrationPurchaseOrdersQuerySchema =
  ListAdministrationPurchaseOrdersQuerySchema.omit({ page: true, pageSize: true }).strict();
export type ExportAdministrationPurchaseOrdersQuery = z.infer<
  typeof ExportAdministrationPurchaseOrdersQuerySchema
>;

/** What awaits a decision within the reader's `.approve` reach, the oldest submission first. */
export const ListAdministrationPurchaseOrdersAwaitingDecisionQuerySchema =
  PaginationQuerySchema.pick({ page: true, pageSize: true }).strict();
export type ListAdministrationPurchaseOrdersAwaitingDecisionQuery = z.infer<
  typeof ListAdministrationPurchaseOrdersAwaitingDecisionQuerySchema
>;

/** What may be ordered of an award, and for which draft: the one being edited, or a new one. */
export const AdministrationPurchaseOrderAwardQuerySchema = z
  .object({ rfqId: objectId(), purchaseOrderId: objectId().optional() })
  .strict();
export type AdministrationPurchaseOrderAwardQuery = z.infer<
  typeof AdministrationPurchaseOrderAwardQuerySchema
>;

/** An order as another document names it: its number and its status, never a price (OD-73 A). */
export interface AdministrationPurchaseOrderRefDto {
  id: string;
  /** Null on a draft that was never submitted. */
  number: string | null;
  status: AdministrationPurchaseOrderStatus;
}

/** An order as a purchase request names it: with what has arrived of the order (phase-5 §6.12). */
export interface AdministrationPurchaseRequestOrderDto extends AdministrationPurchaseOrderRefDto {
  receiptStatus: AdministrationPurchaseOrderReceiptStatus;
}

/** A register row (phase-4 §6.7), named by the order's own snapshots, its amounts in pounds. */
export interface AdministrationPurchaseOrderDto extends AdministrationPurchaseOrderRefDto {
  receiptStatus: AdministrationPurchaseOrderReceiptStatus;
  supplier: AdministrationRfqSupplierDto;
  /** Null together on an order that no award was behind; P4 writes none (P4Q-2). */
  rfqId: string | null;
  rfqNumber: string | null;
  currency: string;
  finalTotal: number;
  /** A Cairo day, YYYY-MM-DD, or null. */
  expectedDeliveryAt: string | null;
  /** The buyer's branch, which the order belongs to. */
  branchId: string;
  branchName: LocalizedString;
  /** The buyer: whoever wrote it. */
  createdByUserId: string | null;
  createdAt: string;
  issuedAt: string | null;
  version: number;
}

/** A row of what awaits a decision: the register's, with how much it buys and since when it waits. */
export interface AdministrationPurchaseOrderAwaitingDecisionDto extends AdministrationPurchaseOrderDto {
  lineCount: number;
  /** Since its current rung began to wait: the round's latest decision, else the submission. */
  waitingSince: string | null;
}

/** Where a line's quantity came from. */
export interface AdministrationPurchaseOrderSourceDto {
  purchaseRequestId: string;
  purchaseRequestNumber: string | null;
  prLineId: string;
  qty: number;
}

/** Where a line is delivered, as the order named it when it was last saved or submitted. */
export interface AdministrationPurchaseOrderWarehouseDto {
  code: string;
  name: LocalizedString;
  /** The branch the warehouse is in; null on an order that kept only the warehouse's own name. */
  branchName: LocalizedString | null;
}

export interface AdministrationPurchaseOrderLineDto {
  lineId: string;
  quotationLineId: string | null;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitId: string;
  unitName: LocalizedString | null;
  stockTracked: boolean;
  /** The sum of its sources'. */
  qty: number;
  receivedQty: number;
  cancelledQty: number;
  unitPrice: number;
  lineTotal: number;
  /** Where it is delivered; null on a draft that has not said. */
  deliveryWarehouse: ({ warehouseId: string } & AdministrationPurchaseOrderWarehouseDto) | null;
  notes: string | null;
  /** The oldest request first, by when each was approved (OD-25). */
  sources: AdministrationPurchaseOrderSourceDto[];
}

/** What the award's quotation said, and why the award chose as it did (phase-4 §6.7). */
export interface AdministrationPurchaseOrderAwardFactsDto {
  quotationId: string;
  supplierQuoteRef: string | null;
  linesTotal: number;
  adjustment: number;
  tax: number;
  total: number;
  /** The last Cairo day the offer holds, YYYY-MM-DD. */
  validUntil: string;
  /** Whether that day has passed: on the day the order was submitted, or today before it was, or once it is a draft again. */
  expired: boolean;
  awardedByUserId: string | null;
  /** Why the award went ahead on fewer quotations than the policy asks for; null when it had them. */
  shortfallReason: string | null;
  /** Why an offer was chosen, by this quotation's lines the award gave a reason for. */
  justifications: { itemCode: string; itemName: LocalizedString; justification: string }[];
}

/** Another order of the same award (phase-4 §6.7), whoever its supplier is. Never a draft. */
export interface AdministrationPurchaseOrderSiblingDto extends AdministrationPurchaseOrderRefDto {
  supplier: AdministrationRfqSupplierDto;
  netTotal: number;
  adjustment: number;
  tax: number;
  finalTotal: number;
  /** What whoever rejected it wrote; null unless it was. */
  rejectionReason: string | null;
}

/** The record (phase-4 §6.7), one for whoever views orders and whoever decides them. */
export interface AdministrationPurchaseOrderDetailDto extends AdministrationPurchaseOrderDto {
  /** The Cairo date its number was taken on, YYYY-MM-DD; null until it is first submitted. */
  businessDate: string | null;
  supplier: AdministrationQuotationSupplierDto;
  deliveryTerms: string | null;
  paymentTerms: string | null;
  notes: string | null;
  lines: AdministrationPurchaseOrderLineDto[];
  /** The lines alone: what the approval is judged by. */
  netTotal: number;
  /** Signed: a charge, or a discount. */
  adjustment: number;
  adjustmentNote: string | null;
  tax: number;
  /**
   * What the quantities cancelled since the approval came to, at the order's prices. The totals stay
   * as approved (phase-4 §6.2): what is still on order comes to `netTotal` less this.
   */
  cancelledTotal: number;
  /** That the supplier still holds the price of an offer whose last day has passed. */
  expiredOfferNote: string | null;
  /** Null for an order that no award was behind. */
  award: AdministrationPurchaseOrderAwardFactsDto | null;
  /**
   * What the live orders of the quotation carry together above what it said, this draft among them
   * (phase-4 §6.2). It names no order, since one may be hidden from the reader; and an order that
   * ended without buying carries nothing, so on its record both are false.
   */
  aboveQuotation: { adjustment: boolean; tax: boolean };
  /** Those this reader may open. */
  otherOrders: AdministrationPurchaseOrderSiblingDto[];
  /**
   * The current round on the chain the order was submitted on, as the engine reads it for this
   * reader. Null while the order holds no pin, as every draft, and once its department left its
   * branch; off `pendingApproval` it marks no rung and offers nobody a decision. A rejection's reason
   * is its entry's `comment`.
   */
  approvalTrail: ApprovalTrailDto | null;
  approvalRounds: AdministrationApprovalRoundDto[];
  submittedAt: string | null;
  submittedBy: string | null;
  approvedAt: string | null;
  approvedByUserId: string | null;
  rejectedAt: string | null;
  rejectedByUserId: string | null;
  /** The latest return; the audit trail holds each one. */
  returnedAt: string | null;
  returnedByUserId: string | null;
  returnReason: string | null;
  issuedByUserId: string | null;
  /** What came back from the supplier, signed; null until it is filed. */
  signedCopy: AdministrationQuotationFileDto | null;
  /** How many papers of record were printed, and when the last one was; a preview is not counted. */
  printCount: number;
  lastPrintedAt: string | null;
  cancelledAt: string | null;
  cancelledByUserId: string | null;
  cancelReason: string | null;
  /** When it closed: by the goods receipt that completed it, or short. */
  closedAt: string | null;
  /** Who ended it short, and why; null together on one that a goods receipt closed. */
  closedByUserId: string | null;
  closedByName: LocalizedString | null;
  closeReason: string | null;
  /**
   * While it is issued, the numbers of its purchase requests that have closed already: only an order
   * that a correction reopened has any, and what is cancelled of their part cannot be ordered again.
   */
  closedRequests: string[];
  /** The latest cancel of what was left; the audit trail holds each one, with what it cut. */
  remainderCancelledAt: string | null;
  remainderCancelledByUserId: string | null;
  remainderCancelReason: string | null;
  availableActions: AdministrationAvailableActionDto[];
}

/** A line as the paper prints it, with what was cancelled of it since it was approved. */
export interface AdministrationPurchaseOrderPaperLineDto {
  itemCode: string;
  itemName: LocalizedString;
  unitName: LocalizedString | null;
  qty: number;
  unitPrice: number;
  lineTotal: number;
  cancelledQty: number;
  /** Null only on a draft's preview. */
  warehouse: AdministrationPurchaseOrderWarehouseDto | null;
}

/** A rung of the chain that somebody approved, as the paper names it. */
export interface AdministrationPurchaseOrderPaperApprovalDto {
  /** The rung's own caption; null when the chain gave it none. */
  stepLabel: LocalizedString | null;
  deciderName: string | null;
  decidedAt: string;
}

/**
 * «أمر شراء», the paper the supplier is handed (phase-4 §8.3), as the order stood when it was printed.
 * `status` and `printNumber` give its mark: with no number it is a preview of an order not yet
 * approved; the first is the original and each later one a numbered copy; and an order cancelled after
 * it was approved prints as the notice of that. The totals stay as approved, with `cancelledTotal`
 * beside them.
 */
export interface AdministrationPurchaseOrderPaperDto {
  number: string | null;
  /** The Cairo date its number was taken on, YYYY-MM-DD. */
  businessDate: string | null;
  status: AdministrationPurchaseOrderStatus;
  /** Which print of record this is, from 1; null on a preview. */
  printNumber: number | null;
  rfqNumber: string | null;
  supplierQuoteRef: string | null;
  supplier: AdministrationQuotationSupplierDto;
  lines: AdministrationPurchaseOrderPaperLineDto[];
  currency: string;
  netTotal: number;
  /** Signed: a charge, or a discount. */
  adjustment: number;
  adjustmentNote: string | null;
  tax: number;
  finalTotal: number;
  /** What the cancelled quantities came to, at the order's prices; 0 when nothing was cancelled. */
  cancelledTotal: number;
  /** A Cairo day, YYYY-MM-DD; null only on a draft's preview. */
  expectedDeliveryAt: string | null;
  deliveryTerms: string | null;
  paymentTerms: string | null;
  notes: string | null;
  /** The current round's approvals, in the chain's order. */
  approvals: AdministrationPurchaseOrderPaperApprovalDto[];
  /** Who signs for the company, in the order of their blocks; the supplier's block follows them. */
  signatories: AdministrationSignatoryDto[];
  cancelledAt: string | null;
}

/** One request line behind a won line, as it may be ordered now. */
export interface AdministrationPurchaseOrderAwardSourceDto extends AdministrationPurchaseOrderSourceDto {
  /** Whose need it is; null when the request can no longer be read. */
  requesterName: string | null;
  branchName: LocalizedString | null;
  /** What is still to buy of it; 0 once its request is no longer approved. `qty` is what the RFQ cited. */
  openQty: number;
  /** What the default split gives it, the oldest request first (phase-4 §7.5). */
  defaultQty: number;
}

/** A line the award gave one supplier, and what of it may still be ordered. */
export interface AdministrationPurchaseOrderAwardLineDto {
  quotationLineId: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitId: string;
  unitName: LocalizedString | null;
  stockTracked: boolean;
  offeredQty: number;
  unitPrice: number;
  /** What the live orders already hold of the offer. */
  orderedQty: number;
  /** The smaller of what is left of the offer and what is still to buy of its sources together. */
  orderableQty: number;
  justification: string | null;
  sources: AdministrationPurchaseOrderAwardSourceDto[];
}

/** One winning quotation of the award, as the form of an order starts from it. */
export interface AdministrationPurchaseOrderAwardOfferDto {
  quotationId: string;
  supplier: AdministrationRfqSupplierDto;
  supplierQuoteRef: string | null;
  /** The last Cairo day the offer holds, YYYY-MM-DD, and whether that day has passed. */
  validUntil: string;
  expired: boolean;
  deliveryTerms: string | null;
  paymentTerms: string | null;
  notes: string | null;
  linesTotal: number;
  adjustment: number;
  tax: number;
  total: number;
  /**
   * Whether the default split takes the whole quotation: the form then starts from the quotation's
   * own adjustment and tax (P4Q-4).
   */
  takesWhole: boolean;
  lines: AdministrationPurchaseOrderAwardLineDto[];
}

/** What may be ordered of an award now (phase-4 §7.8), a supplier at a time. */
export interface AdministrationPurchaseOrderAwardDto {
  rfqId: string;
  rfqNumber: string | null;
  offers: AdministrationPurchaseOrderAwardOfferDto[];
}
