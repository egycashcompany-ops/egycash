// The supplier contracts, pinned (design §2.3.6, §11.2, §19.4, §19.7): every write schema is strict,
// so a client-sent `code` or `nameKey`, a bank field, a stock figure or a paper smuggled into the
// body is refused instead of dropped; a supplier lists at most 20 contacts (a 21st is refused); the
// VAT status takes no value until OD-29 gives the values; an update carries its version, and so do
// a paper's link and removal; and the papers' category takes PDF and images only (OD-76 (i)).
//
// The purchase request (P2.2; phase-2 §5, §12.1): its write schemas strict, a line naming an item
// with an integer quantity from 1 to 1,000,000, at most 100 lines, `neededBy` a real date, an
// edit's line ids each sent once; the register's comma lists and their bounds; and each guard set
// pinned, one reason per status (design §5.16 spec 8). The submission (P2.3): a version and
// nothing else, and the reasons a draft is refused it. The decision and the return (P2.4): the
// platform's decision with a version and an approval's cuts — none on a rejection, one per line, at
// most 100 — a return's reason of 1 to 1,000 characters, and the awaiting list's paging alone.
// The cancel (P2.5): a version and a reason that may be left out, and the reasons it is refused.
//
// The request for quotation (P3.2; phase-3 §5, §12.1): its schemas strict, a line naming its sources
// and nothing the server reads from them; the bounds — 100 lines, 100 sources over them all, 20
// suppliers, each once; the register's query; and the guard sets, one reason per status.
//
// Its quotations (P3.4): their schemas strict, so nothing the server owns — a line's total above all
// — comes from the body; money of two decimals, only the adjustment below zero, in EGP; the bounds;
// and `quotationTotals`, the one sum, which answers null out of range and never throws.
//
// The procurement policy (P3.5; phase-3 §6.3, §8.3): 1 to 10 bands whose limits rise, the last alone
// open, each asking for 1 to 20 quotations; the default; and the signatories' save, a role once and
// with something of it.
//
// The purchase order (P4.4; phase-4 §5, §12.1): its schemas strict, so no price, supplier, branch or
// quantity of a line comes from the body; `null` for the quotation's own words; at most 100 lines, and
// 100 sources over them all; the register's query and the award's; its four guard sets, one answer per
// status; and `orderTotals`, whose net total leaves out the tax and the adjustment. From P4.7 the cancel
// of what is left, a reason and at least one line of it; and the file's query, the register's without
// its page. From P5.5 the close that ends an order short, a version and a reason; why a cancel, a close
// and a goods receipt are refused; and the register by what has arrived.
import { describe, expect, it } from 'vitest';
import {
  AddAdministrationPurchaseRequestAttachmentSchema,
  AdministrationPurchaseRequestAttachmentVersionQuerySchema,
  AdministrationPurchaseRequestSummaryQuerySchema,
  ADMINISTRATION_PURCHASE_REQUEST_ACTIONS,
  ADMINISTRATION_PURCHASE_REQUEST_ACTION_REASONS,
  ADMINISTRATION_PURCHASE_REQUEST_CANCEL_PROBLEMS,
  ADMINISTRATION_PURCHASE_REQUEST_REMAINDER_PROBLEMS,
  ADMINISTRATION_PURCHASE_REQUEST_DECISION_PROBLEMS,
  ADMINISTRATION_PURCHASE_REQUEST_ORDER_STATUSES,
  ADMINISTRATION_PURCHASE_REQUEST_STATUSES,
  ADMINISTRATION_PURCHASE_REQUEST_SUBMIT_PROBLEMS,
  APPROVAL_PENDING,
  CONTENT_EDITABLE,
  CancelAdministrationPurchaseRequestRemainderSchema,
  CancelAdministrationPurchaseRequestSchema,
  CreateAdministrationPurchaseRequestSchema,
  DecideAdministrationPurchaseRequestSchema,
  ListAdministrationPurchaseRequestsAwaitingDecisionQuerySchema,
  ListAdministrationPurchaseRequestsAwaitingSourcingQuerySchema,
  ListAdministrationPurchaseRequestsQuerySchema,
  PR_CANCELLABLE,
  PR_SOURCEABLE,
  ReturnAdministrationPurchaseRequestSchema,
  SubmitAdministrationPurchaseRequestSchema,
  UpdateAdministrationPurchaseRequestSchema,
  ADMINISTRATION_POLICY_MAX_BANDS,
  ADMINISTRATION_POLICY_MAX_QUOTATIONS,
  DEFAULT_QUOTATION_BANDS,
  UpdateAdministrationProcurementPolicySchema,
  UpdateAdministrationSignatoriesSchema,
  ADMINISTRATION_RFQ_ACTIONS,
  ADMINISTRATION_RFQ_ACTION_REASONS,
  ADMINISTRATION_RFQ_CLOSE_PROBLEMS,
  ADMINISTRATION_RFQ_ISSUE_PROBLEMS,
  ADMINISTRATION_RFQ_MAX_SOURCES,
  ADMINISTRATION_RFQ_MAX_SUPPLIERS,
  ADMINISTRATION_RFQ_PAPER_KINDS,
  ADMINISTRATION_RFQ_PRINT_PROBLEMS,
  ADMINISTRATION_RFQ_SOURCE_PROBLEMS,
  ADMINISTRATION_RFQ_STATUSES,
  CancelAdministrationRfqSchema,
  CloseAdministrationRfqBiddingSchema,
  CreateAdministrationRfqSchema,
  IssueAdministrationRfqSchema,
  ListAdministrationRfqsQuerySchema,
  PrintAdministrationRfqSchema,
  ADMINISTRATION_RFQ_AWARD_PROBLEMS,
  ADMINISTRATION_SIGNED_PAPERS_FILE_CATEGORY,
  ADMINISTRATION_SIGNED_PAPER_MAX_MB,
  ADMINISTRATION_SIGNED_PAPER_MIMES,
  AdministrationRfqSignedCopyVersionSchema,
  AwardAdministrationRfqSchema,
  RFQ_AWARDABLE,
  RFQ_CANCELLABLE,
  RFQ_CITES_LINES,
  RFQ_CONTENT_EDITABLE,
  RFQ_HOLDS_PR,
  RFQ_QUOTATION_WITHDRAWABLE,
  RFQ_TAKES_QUOTATIONS,
  RFQ_TAKES_SIGNED_COPY,
  UpdateAdministrationRfqSchema,
  ADMINISTRATION_QUOTATIONS_FILE_CATEGORY,
  ADMINISTRATION_QUOTATION_ACTIONS,
  ADMINISTRATION_QUOTATION_ACTION_REASONS,
  ADMINISTRATION_QUOTATION_DUPLICATE_FIELDS,
  ADMINISTRATION_QUOTATION_FILE_MAX_MB,
  ADMINISTRATION_QUOTATION_FILE_MIMES,
  ADMINISTRATION_QUOTATION_FILE_PROBLEMS,
  ADMINISTRATION_QUOTATION_PROBLEMS,
  ADMINISTRATION_QUOTATION_STATUSES,
  CreateAdministrationQuotationSchema,
  QUOTATION_EDITABLE,
  QUOTATION_LIVE,
  ReplaceAdministrationQuotationFileSchema,
  UpdateAdministrationQuotationSchema,
  UploadAdministrationQuotationFileSchema,
  WithdrawAdministrationQuotationSchema,
  quotationTotals,
  ADMINISTRATION_PURCHASE_ORDER_ACTIONS,
  ADMINISTRATION_PURCHASE_ORDER_ACTION_REASONS,
  ADMINISTRATION_PURCHASE_ORDER_CANCEL_PROBLEMS,
  ADMINISTRATION_PURCHASE_ORDER_CLOSE_PROBLEMS,
  ADMINISTRATION_PURCHASE_ORDER_DRAFT_PROBLEMS,
  ADMINISTRATION_PURCHASE_ORDER_MAX_SOURCES,
  ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES,
  ADMINISTRATION_PURCHASE_ORDER_RECEIVE_PROBLEMS,
  ADMINISTRATION_PURCHASE_ORDER_REMAINDER_PROBLEMS,
  ADMINISTRATION_PURCHASE_ORDER_STATUSES,
  ADMINISTRATION_PURCHASE_ORDER_SUBMIT_PROBLEMS,
  AdministrationPurchaseOrderAwardQuerySchema,
  CancelAdministrationPurchaseOrderRemainderSchema,
  CancelAdministrationPurchaseOrderSchema,
  CloseAdministrationPurchaseOrderSchema,
  CreateAdministrationPurchaseOrderSchema,
  DecideAdministrationPurchaseOrderSchema,
  ExportAdministrationPurchaseOrdersQuerySchema,
  ADMINISTRATION_PURCHASE_ORDER_PRINT_PROBLEMS,
  AdministrationPurchaseOrderSignedCopyVersionSchema,
  IssueAdministrationPurchaseOrderSchema,
  PrintAdministrationPurchaseOrderSchema,
  ListAdministrationPurchaseOrdersAwaitingDecisionQuerySchema,
  ListAdministrationPurchaseOrdersQuerySchema,
  PO_APPROVAL_PENDING,
  PO_CANCELLABLE,
  PO_CLAIM_OPEN,
  PO_CONTENT_EDITABLE,
  PO_COUNTS_AS_ORDERED,
  PO_HOLDS_WAREHOUSE,
  PO_ISSUABLE,
  PO_LOCKS_ITEM_UNIT,
  PO_PRINTS_RECORD,
  PO_RECEIVABLE,
  PO_REMAINDER_CANCELLABLE,
  PO_SIGNED_COPY_WITHDRAWABLE,
  PO_TAKES_SIGNED_COPY,
  ReturnAdministrationPurchaseOrderSchema,
  SubmitAdministrationPurchaseOrderSchema,
  UpdateAdministrationPurchaseOrderSchema,
  orderTotals,
  type AdministrationPurchaseOrderGuardSet,
  type AdministrationPurchaseOrderStatus,
  type AdministrationQuotationGuardSet,
  type AdministrationQuotationStatus,
  type AdministrationPurchaseRequestGuardSet,
  type AdministrationPurchaseRequestStatus,
  type AdministrationRfqGuardSet,
  type AdministrationRfqStatus,
  ADMINISTRATION_SUPPLIER_DOCUMENTS_FILE_CATEGORY,
  ADMINISTRATION_SUPPLIER_DOCUMENT_MAX_MB,
  ADMINISTRATION_SUPPLIER_DOCUMENT_MIMES,
  ADMINISTRATION_SUPPLIER_MAX_CATEGORIES,
  ADMINISTRATION_SUPPLIER_MAX_CONTACTS,
  ADMINISTRATION_SUPPLIER_REFERENCE_FIELDS,
  ADMINISTRATION_SUPPLIER_MAX_TAX_NUMBER_MATCHES,
  ADMINISTRATION_SUPPLIER_VAT_STATUSES,
  AddAdministrationSupplierAttachmentSchema,
  AdministrationSupplierAttachmentVersionQuerySchema,
  CreateAdministrationSupplierSchema,
  ListAdministrationSuppliersQuerySchema,
  UpdateAdministrationSupplierSchema,
} from './administration-procurement.js';
import { ADMINISTRATION_MAX_DOCUMENT_LINES } from './administration.js';
import { MONEY_MAX_AMOUNT } from './hr-payroll-money.js';

const oid = (n: number): string => n.toString(16).padStart(24, '0');
const name = { ar: 'مؤسسة النور للتوريدات', en: 'Al Nour Supplies' };
const contact = (n: number) => ({ name: `Contact ${String(n)}` });

describe('a supplier’s create', () => {
  it('takes a name alone, its lists defaulting empty', () => {
    expect(CreateAdministrationSupplierSchema.parse({ name })).toEqual({
      name,
      contacts: [],
      categoryIds: [],
    });
  });

  it('takes the OD-11 A fields, trimmed', () => {
    const parsed = CreateAdministrationSupplierSchema.parse({
      name,
      phone: ' 0225551234 ',
      email: 'sales@alnour.example',
      address: 'القاهرة',
      contacts: [{ name: ' أحمد ', role: 'مبيعات', phone: '0100', email: 'a@alnour.example' }],
      categoryIds: [oid(1), oid(2)],
      taxNumber: ' 123-456-789 ',
      commercialRegistry: '98765',
      vatStatus: null,
      paymentTerms: 'نقدًا عند الاستلام',
      notes: 'مورد الأدوات المكتبية',
    });
    expect(parsed.phone).toBe('0225551234');
    expect(parsed.taxNumber).toBe('123-456-789');
    expect(parsed.contacts).toEqual([
      { name: 'أحمد', role: 'مبيعات', phone: '0100', email: 'a@alnour.example' },
    ]);
  });

  it.each([
    ['code', { code: 'SUP-00001' }],
    ['nameKey', { nameKey: 'مؤسسهالنورللتوريدات' }],
    ['isActive', { isActive: false }],
    ['attachments', { attachments: [] }],
    ['a bank account', { bankAccount: '1234' }],
    ['an IBAN', { iban: 'EG380019000500000000263180002' }],
    ['a national id', { nationalId: '29001011200067' }],
    ['an on-hand figure', { onHandQty: 3 }],
  ])('refuses %s — the server owns it, or OD-11 A keeps no such field', (_label, extra) => {
    expect(CreateAdministrationSupplierSchema.safeParse({ name, ...extra }).success).toBe(false);
  });

  it(`lists at most ${String(ADMINISTRATION_SUPPLIER_MAX_CONTACTS)} contacts — a 21st is refused`, () => {
    expect(ADMINISTRATION_SUPPLIER_MAX_CONTACTS).toBe(20);
    const twenty = Array.from({ length: 20 }, (_, i) => contact(i));
    expect(CreateAdministrationSupplierSchema.safeParse({ name, contacts: twenty }).success).toBe(
      true,
    );
    expect(
      CreateAdministrationSupplierSchema.safeParse({ name, contacts: [...twenty, contact(20)] })
        .success,
    ).toBe(false);
    expect(
      UpdateAdministrationSupplierSchema.safeParse({
        contacts: [...twenty, contact(20)],
        version: 0,
      }).success,
    ).toBe(false);
  });

  it.each([
    ['a contact without a name', { contacts: [{ phone: '0100' }] }],
    ['a contact with a stray key', { contacts: [{ name: 'x', bankAccount: '1' }] }],
    ['an email that is not one', { email: 'sales at alnour' }],
    ['a blank tax number', { taxNumber: '  ' }],
    ['a tax number past 50 characters', { taxNumber: '1'.repeat(51) }],
    ['a category that is not an id', { categoryIds: ['stationery'] }],
    ['no Arabic name', { name: { en: 'Al Nour' } }],
  ])('refuses %s', (_label, body) => {
    expect(CreateAdministrationSupplierSchema.safeParse({ name, ...body }).success).toBe(false);
  });

  it('bounds the categories a row names, as every stored list is bounded', () => {
    const ids = Array.from({ length: ADMINISTRATION_SUPPLIER_MAX_CATEGORIES + 1 }, (_, i) =>
      oid(i),
    );
    expect(CreateAdministrationSupplierSchema.safeParse({ name, categoryIds: ids }).success).toBe(
      false,
    );
    expect(
      CreateAdministrationSupplierSchema.safeParse({ name, categoryIds: ids.slice(1) }).success,
    ).toBe(true);
  });

  it('names categories by the field the refusal names', () => {
    expect(ADMINISTRATION_SUPPLIER_REFERENCE_FIELDS).toEqual(['categoryIds']);
  });
});

describe('the VAT status (OD-11 A; its values arrive with OD-29)', () => {
  it('has no values yet, so none is invented', () => {
    expect(ADMINISTRATION_SUPPLIER_VAT_STATUSES).toEqual([]);
  });

  it('takes null, or nothing, and refuses any value', () => {
    expect(CreateAdministrationSupplierSchema.safeParse({ name, vatStatus: null }).success).toBe(
      true,
    );
    for (const vatStatus of ['registered', 'exempt', '', 14]) {
      expect(
        CreateAdministrationSupplierSchema.safeParse({ name, vatStatus }).success,
        String(vatStatus),
      ).toBe(false);
      expect(
        UpdateAdministrationSupplierSchema.safeParse({ vatStatus, version: 0 }).success,
        String(vatStatus),
      ).toBe(false);
    }
  });
});

describe('a supplier’s update', () => {
  it('updates with a version, and only with one', () => {
    expect(UpdateAdministrationSupplierSchema.safeParse({ version: 0 }).success).toBe(true);
    expect(UpdateAdministrationSupplierSchema.safeParse({ name }).success).toBe(false);
  });

  it('clears a field with null, retires with isActive, and replaces a list whole', () => {
    expect(
      UpdateAdministrationSupplierSchema.parse({
        phone: null,
        taxNumber: null,
        isActive: false,
        contacts: [],
        categoryIds: [oid(3)],
        version: 4,
      }),
    ).toEqual({
      phone: null,
      taxNumber: null,
      isActive: false,
      contacts: [],
      categoryIds: [oid(3)],
      version: 4,
    });
  });

  it.each([{ code: 'SUP-00009' }, { nameKey: 'x' }, { attachments: [] }, { iban: 'EG00' }])(
    'refuses %o',
    (extra) => {
      expect(UpdateAdministrationSupplierSchema.safeParse({ version: 0, ...extra }).success).toBe(
        false,
      );
    },
  );

  it('never clears the name', () => {
    expect(UpdateAdministrationSupplierSchema.safeParse({ name: null, version: 0 }).success).toBe(
      false,
    );
  });
});

describe('the register’s query (§19.4)', () => {
  it('searches, filters by category and status, and pages at most 100', () => {
    expect(
      ListAdministrationSuppliersQuerySchema.parse({
        search: ' نور ',
        categoryId: oid(5),
        isActive: 'true',
      }),
    ).toMatchObject({
      search: 'نور',
      categoryId: oid(5),
      isActive: true,
      page: 1,
      pageSize: 25,
      sortDir: 'desc',
    });
    expect(ListAdministrationSuppliersQuerySchema.safeParse({ pageSize: 101 }).success).toBe(false);
    expect(ListAdministrationSuppliersQuerySchema.safeParse({ branchId: oid(1) }).success).toBe(
      false,
    );
    expect(ListAdministrationSuppliersQuerySchema.safeParse({ categoryId: 'x' }).success).toBe(
      false,
    );
  });
});

describe('the papers (OD-11 A, OD-76 A, OD-77 A)', () => {
  it('file under one category of their own: PDF and images, 10 MB', () => {
    expect(ADMINISTRATION_SUPPLIER_DOCUMENTS_FILE_CATEGORY).toBe(
      'administration-supplier-documents',
    );
    // The platform's key pattern (`CreateFileCategorySchema`), so the seed's ensure accepts it.
    expect(ADMINISTRATION_SUPPLIER_DOCUMENTS_FILE_CATEGORY).toMatch(/^[a-z][a-z0-9-]{1,49}$/);
    expect([...ADMINISTRATION_SUPPLIER_DOCUMENT_MIMES]).toEqual([
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
    ]);
    expect(ADMINISTRATION_SUPPLIER_DOCUMENT_MAX_MB).toBe(10);
  });

  it('a link takes a label and the supplier’s version, both from multipart strings', () => {
    expect(
      AddAdministrationSupplierAttachmentSchema.parse({ label: ' السجل التجاري ', version: '3' }),
    ).toEqual({ label: 'السجل التجاري', version: 3 });
    for (const body of [
      { label: 'x' },
      { version: '0' },
      { label: '', version: '0' },
      { label: 'x', version: '-1' },
      { label: 'x', version: '0', categoryId: oid(1) },
    ]) {
      expect(
        AddAdministrationSupplierAttachmentSchema.safeParse(body).success,
        JSON.stringify(body),
      ).toBe(false);
    }
  });

  it('a removal carries the version in its query', () => {
    expect(AdministrationSupplierAttachmentVersionQuerySchema.parse({ version: '2' })).toEqual({
      version: 2,
    });
    expect(AdministrationSupplierAttachmentVersionQuerySchema.safeParse({}).success).toBe(false);
  });

  it('a tax-number warning names a handful of other holders, not a report', () => {
    expect(ADMINISTRATION_SUPPLIER_MAX_TAX_NUMBER_MATCHES).toBe(5);
  });
});

describe('a purchase request’s create (P2.2)', () => {
  const line = (n = 1) => ({ itemId: oid(n), qty: 3 });

  it('takes the lines alone, and the request’s three texts', () => {
    expect(CreateAdministrationPurchaseRequestSchema.parse({ lines: [] })).toEqual({ lines: [] });
    expect(
      CreateAdministrationPurchaseRequestSchema.parse({
        neededBy: '2026-12-01',
        justification: ' مستلزمات الربع الأول ',
        notes: 'تسليم المخزن الرئيسي',
        lines: [{ ...line(), notes: ' عاجل ' }],
      }),
    ).toEqual({
      neededBy: '2026-12-01',
      justification: 'مستلزمات الربع الأول',
      notes: 'تسليم المخزن الرئيسي',
      lines: [{ itemId: oid(1), qty: 3, notes: 'عاجل' }],
    });
  });

  it.each([
    ['the requester', { requesterUserId: oid(9) }],
    ['a branch', { branchId: oid(9) }],
    ['a department', { departmentId: oid(9) }],
    ['a number', { number: 'PR-2026-000001' }],
    ['a status', { status: 'approved' }],
  ])('refuses %s in the body — the server’s, never the client’s', (_label, extra) => {
    expect(
      CreateAdministrationPurchaseRequestSchema.safeParse({ lines: [], ...extra }).success,
    ).toBe(false);
  });

  it('refuses a line with a unit, a counter or free text — the item names them (OD-07, OD-14 C)', () => {
    for (const extra of [
      { unitId: oid(5) },
      { cancelledQty: 1 },
      { orderedQty: 0 },
      { description: 'ورق' },
    ]) {
      expect(
        CreateAdministrationPurchaseRequestSchema.safeParse({ lines: [{ ...line(), ...extra }] })
          .success,
        JSON.stringify(extra),
      ).toBe(false);
    }
    expect(
      CreateAdministrationPurchaseRequestSchema.safeParse({ lines: [{ qty: 1 }] }).success,
      'a line names an item',
    ).toBe(false);
  });

  it('takes 100 lines and refuses the 101st', () => {
    const lines = (count: number) => Array.from({ length: count }, (_, i) => line(i + 1));
    expect(CreateAdministrationPurchaseRequestSchema.safeParse({ lines: lines(100) }).success).toBe(
      true,
    );
    expect(CreateAdministrationPurchaseRequestSchema.safeParse({ lines: lines(101) }).success).toBe(
      false,
    );
  });

  it('takes a whole quantity from 1 to 1,000,000, and nothing else', () => {
    const parses = (qty: unknown) =>
      CreateAdministrationPurchaseRequestSchema.safeParse({ lines: [{ itemId: oid(1), qty }] })
        .success;
    expect(parses(1)).toBe(true);
    expect(parses(1_000_000)).toBe(true);
    for (const qty of [0, -1, 1_000_001, 1.5, '3']) expect(parses(qty), String(qty)).toBe(false);
  });

  it('takes a real YYYY-MM-DD date for neededBy, a past one included, and nothing else', () => {
    const parses = (neededBy: unknown) =>
      CreateAdministrationPurchaseRequestSchema.safeParse({ neededBy, lines: [] }).success;
    expect(parses('2020-01-31'), 'a returned draft may carry a past date').toBe(true);
    for (const neededBy of ['2026-02-30', '01/12/2026', '2026-12-01T00:00:00Z', '']) {
      expect(parses(neededBy), neededBy).toBe(false);
    }
  });

  it('bounds the texts as the catalog does: 2,000 for the request’s, 500 for a line’s', () => {
    expect(
      CreateAdministrationPurchaseRequestSchema.safeParse({
        justification: 'x'.repeat(2001),
        lines: [],
      }).success,
    ).toBe(false);
    expect(
      CreateAdministrationPurchaseRequestSchema.safeParse({
        lines: [{ ...line(), notes: 'x'.repeat(501) }],
      }).success,
    ).toBe(false);
  });
});

describe('a purchase request’s draft edit (P2.2)', () => {
  it('carries its version; null clears a text; lines replace the list, a kept line with its id', () => {
    expect(
      UpdateAdministrationPurchaseRequestSchema.parse({
        neededBy: null,
        notes: null,
        lines: [
          { lineId: oid(1), itemId: oid(2), qty: 2 },
          { itemId: oid(3), qty: 1 },
        ],
        version: 4,
      }),
    ).toEqual({
      neededBy: null,
      notes: null,
      lines: [
        { lineId: oid(1), itemId: oid(2), qty: 2 },
        { itemId: oid(3), qty: 1 },
      ],
      version: 4,
    });
    expect(UpdateAdministrationPurchaseRequestSchema.safeParse({ notes: 'x' }).success).toBe(false);
  });

  it('refuses one line id sent twice, in any case — two lines must never become one', () => {
    const twice = (second: string) =>
      UpdateAdministrationPurchaseRequestSchema.safeParse({
        lines: [
          { lineId: 'aaaaaaaaaaaaaaaaaaaaaaaa', itemId: oid(2), qty: 1 },
          { lineId: second, itemId: oid(3), qty: 1 },
        ],
        version: 0,
      });
    const refused = twice('AAAAAAAAAAAAAAAAAAAAAAAA');
    expect(refused.success).toBe(false);
    expect(refused.error?.issues[0]?.path).toEqual(['lines', 1, 'lineId']);
    expect(twice(oid(9)).success).toBe(true);
  });

  it('refuses a status or a requester, and 101 lines', () => {
    for (const extra of [{ status: 'draft' }, { requesterUserId: oid(1) }]) {
      expect(
        UpdateAdministrationPurchaseRequestSchema.safeParse({ ...extra, version: 0 }).success,
      ).toBe(false);
    }
    const lines = Array.from({ length: 101 }, (_, i) => ({ itemId: oid(i + 1), qty: 1 }));
    expect(UpdateAdministrationPurchaseRequestSchema.safeParse({ lines, version: 0 }).success).toBe(
      false,
    );
  });
});

describe('a purchase request’s submission (P2.3)', () => {
  it('carries the version it was read at, and nothing else — the number and the chain are the server’s', () => {
    expect(SubmitAdministrationPurchaseRequestSchema.parse({ version: 3 })).toEqual({ version: 3 });
    for (const body of [
      {},
      { version: -1 },
      { version: 1.5 },
      { version: 0, number: 'PR-2026-000001' },
      { version: 0, approvalWorkflowId: oid(1) },
    ]) {
      expect(
        SubmitAdministrationPurchaseRequestSchema.safeParse(body).success,
        JSON.stringify(body),
      ).toBe(false);
    }
  });

  it('names the reasons a draft is refused its submission, its copy’s move among them', () => {
    // ADMINISTRATION_TRANSITION_BLOCKED's detail codes on a submission (design §5.4 row 2, §7.6).
    expect([...ADMINISTRATION_PURCHASE_REQUEST_SUBMIT_PROBLEMS]).toEqual([
      'noLines',
      'notPositive',
      'itemMissing',
      'itemInactive',
      'copyMoved',
    ]);
  });
});

describe('a purchase request’s decision (P2.4)', () => {
  const ok = (body: Record<string, unknown>): boolean =>
    DecideAdministrationPurchaseRequestSchema.safeParse(body).success;
  const cut = (n: number, qty = 1) => ({ lineId: oid(n), qty });

  it('is the platform’s decision with the version it was read at; the comment defaults to none', () => {
    expect(
      DecideAdministrationPurchaseRequestSchema.parse({ decision: 'approved', version: 2 }),
    ).toEqual({ decision: 'approved', comment: null, version: 2 });
    expect(
      DecideAdministrationPurchaseRequestSchema.parse({
        decision: 'rejected',
        comment: 'خارج الميزانية',
        version: 0,
      }),
    ).toEqual({ decision: 'rejected', comment: 'خارج الميزانية', version: 0 });
    for (const body of [
      { decision: 'approved' },
      { decision: 'returned', version: 0 },
      { decision: 'approved', version: -1 },
      { decision: 'approved', version: 0, comment: 'x'.repeat(1001) },
      { decision: 'approved', version: 0, status: 'approved' },
      { decision: 'approved', version: 0, overriddenWith: 'approval.override' },
    ]) {
      expect(ok(body), JSON.stringify(body)).toBe(false);
    }
  });

  it('takes an approval’s cuts, each a whole amount from 1 to 1,000,000 off a line', () => {
    expect(
      DecideAdministrationPurchaseRequestSchema.parse({
        decision: 'approved',
        version: 1,
        cuts: [cut(1, 2), cut(2, 1_000_000)],
      }).cuts,
    ).toEqual([cut(1, 2), cut(2, 1_000_000)]);
    for (const qty of [0, -1, 1.5, 1_000_001]) {
      expect(ok({ decision: 'approved', version: 1, cuts: [cut(1, qty)] }), String(qty)).toBe(
        false,
      );
    }
    expect(ok({ decision: 'approved', version: 1, cuts: [{ lineId: 'x', qty: 1 }] })).toBe(false);
    expect(ok({ decision: 'approved', version: 1, cuts: [{ ...cut(1), itemId: oid(9) }] })).toBe(
      false,
    );
  });

  it('refuses cuts on a rejection, two cuts on one line in any case, and the 101st cut', () => {
    expect(ok({ decision: 'rejected', comment: 'لا', version: 1, cuts: [cut(1)] })).toBe(false);
    // An empty list lowers nothing, so a rejection may carry it.
    expect(ok({ decision: 'rejected', comment: 'لا', version: 1, cuts: [] })).toBe(true);
    const upper = { lineId: oid(10).toUpperCase(), qty: 1 };
    expect(ok({ decision: 'approved', version: 1, cuts: [upper] })).toBe(true);
    expect(ok({ decision: 'approved', version: 1, cuts: [cut(10), upper] })).toBe(false);
    const hundred = Array.from({ length: 100 }, (_, i) => cut(i + 1));
    expect(ok({ decision: 'approved', version: 1, cuts: hundred })).toBe(true);
    expect(ok({ decision: 'approved', version: 1, cuts: [...hundred, cut(101)] })).toBe(false);
  });

  it('names the reasons an approver’s cuts are refused', () => {
    // ADMINISTRATION_TRANSITION_BLOCKED's detail codes on a decision (phase-2 §7.3).
    expect([...ADMINISTRATION_PURCHASE_REQUEST_DECISION_PROBLEMS]).toEqual([
      'cutTooLarge',
      'unknownLine',
      'nothingLeft',
    ]);
  });
});

describe('a purchase request’s return (P2.4)', () => {
  it('carries the version and a reason of 1 to 1,000 characters, trimmed, and nothing else', () => {
    expect(
      ReturnAdministrationPurchaseRequestSchema.parse({ version: 2, reason: '  أضف المواصفات  ' }),
    ).toEqual({ version: 2, reason: 'أضف المواصفات' });
    expect(
      ReturnAdministrationPurchaseRequestSchema.safeParse({ version: 2, reason: 'x'.repeat(1000) })
        .success,
    ).toBe(true);
    for (const body of [
      { version: 2 },
      { version: 2, reason: '' },
      { version: 2, reason: '   ' },
      { version: 2, reason: 'x'.repeat(1001) },
      { reason: 'سبب' },
      { version: 2, reason: 'سبب', lines: [] },
    ]) {
      expect(
        ReturnAdministrationPurchaseRequestSchema.safeParse(body).success,
        JSON.stringify(body),
      ).toBe(false);
    }
  });
});

describe('a purchase request’s cancel and withdrawal (P2.5)', () => {
  it('carries the version and, where the act needs one, a reason of 1 to 1,000 characters, trimmed', () => {
    // A draft that never took a number ends without a reason; the service says where one is needed.
    expect(CancelAdministrationPurchaseRequestSchema.parse({ version: 0 })).toEqual({ version: 0 });
    expect(
      CancelAdministrationPurchaseRequestSchema.parse({ version: 4, reason: '  اشتُري خارجيًا  ' }),
    ).toEqual({ version: 4, reason: 'اشتُري خارجيًا' });
    expect(
      CancelAdministrationPurchaseRequestSchema.safeParse({ version: 4, reason: 'x'.repeat(1000) })
        .success,
    ).toBe(true);
    for (const body of [
      {},
      { reason: 'سبب' },
      { version: 4, reason: '' },
      { version: 4, reason: '   ' },
      { version: 4, reason: 'x'.repeat(1001) },
      { version: 4, reason: null },
      { version: -1 },
      { version: 4, status: 'cancelled' },
    ]) {
      expect(
        CancelAdministrationPurchaseRequestSchema.safeParse(body).success,
        JSON.stringify(body),
      ).toBe(false);
    }
  });

  it('names the reasons a cancel is refused to a caller who may cancel', () => {
    // ADMINISTRATION_TRANSITION_BLOCKED's detail codes on a cancel, which the web words one by one.
    expect([...ADMINISTRATION_PURCHASE_REQUEST_CANCEL_PROBLEMS]).toEqual([
      'decided',
      'ordered',
      'cited',
    ]);
  });
});

describe('the cancel of what is left of a purchase request (P4.3; phase-4 §4.2)', () => {
  const schema = CancelAdministrationPurchaseRequestRemainderSchema;
  const line = (n: number, qty: unknown = 1) => ({ lineId: oid(n), qty });

  it('takes the version and a reason, for everything that is left', () => {
    expect(schema.parse({ version: 4, reason: ' لم يعد مطلوبًا ' })).toEqual({
      version: 4,
      reason: 'لم يعد مطلوبًا',
    });
  });

  it('or up to 100 lines, each with how much of it', () => {
    expect(schema.parse({ version: 4, reason: 'x', lines: [line(1, 3)] }).lines).toEqual([
      line(1, 3),
    ]);
    const lines = (count: number) => Array.from({ length: count }, (_, i) => line(i + 1));
    expect(schema.safeParse({ version: 4, reason: 'x', lines: lines(100) }).success).toBe(true);
    expect(schema.safeParse({ version: 4, reason: 'x', lines: lines(101) }).success).toBe(false);
  });

  it('refuses no reason, no line, a quantity that is not one, and anything else', () => {
    for (const body of [
      { version: 4 },
      { version: 4, reason: '   ' },
      { version: 4, reason: 'x'.repeat(1001) },
      { reason: 'x' },
      { version: -1, reason: 'x' },
      { version: 4, reason: 'x', lines: [] },
      { version: 4, reason: 'x', lines: [line(1, 0)] },
      { version: 4, reason: 'x', lines: [line(1, 1.5)] },
      { version: 4, reason: 'x', lines: [{ lineId: 'x', qty: 1 }] },
      { version: 4, reason: 'x', lines: [{ ...line(1), note: 'x' }] },
      { version: 4, reason: 'x', status: 'cancelled' },
    ]) {
      expect(schema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });

  it('names the reasons it is refused', () => {
    expect([...ADMINISTRATION_PURCHASE_REQUEST_REMAINDER_PROBLEMS]).toEqual([
      'nothingOrdered',
      'nothingOpen',
      'unknownLine',
      'duplicateLine',
      'qtyTooLarge',
      'cited',
    ]);
  });
});

describe('the awaiting-decision list’s query (P2.4)', () => {
  it('pages, and takes nothing else — no filter and no sort', () => {
    expect(ListAdministrationPurchaseRequestsAwaitingDecisionQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 25,
    });
    expect(
      ListAdministrationPurchaseRequestsAwaitingDecisionQuerySchema.parse({
        page: '2',
        pageSize: '1',
      }),
    ).toEqual({ page: 2, pageSize: 1 });
    for (const query of [{ status: 'draft' }, { sortBy: 'number' }, { pageSize: '101' }]) {
      expect(
        ListAdministrationPurchaseRequestsAwaitingDecisionQuerySchema.safeParse(query).success,
        JSON.stringify(query),
      ).toBe(false);
    }
  });
});

describe('the awaiting-sourcing queue’s query (P3.1; phase-3 §4.1)', () => {
  it('pages, 50 requests unless asked otherwise, and takes nothing else — no filter and no sort', () => {
    const schema = ListAdministrationPurchaseRequestsAwaitingSourcingQuerySchema;
    expect(schema.parse({})).toEqual({ page: 1, pageSize: 50 });
    expect(schema.parse({ page: '2', pageSize: '100' })).toEqual({ page: 2, pageSize: 100 });
    for (const query of [
      { pageSize: '101' },
      { pageSize: '0' },
      { page: '0' },
      { page: '1.5' },
      { status: 'approved' },
      { sortBy: 'number' },
      { sortDir: 'desc' },
    ]) {
      expect(schema.safeParse(query).success, JSON.stringify(query)).toBe(false);
    }
  });
});

// P2.7: the summary reads the register's set, so it takes the register's filters and nothing that
// pages or orders it.
describe('the register summary’s query (P2.7; phase-2 §4.1)', () => {
  it('takes every filter of the register, read as the register reads it', () => {
    expect(
      AdministrationPurchaseRequestSummaryQuerySchema.parse({
        search: ' PR-2026-00 ',
        status: 'draft,pendingApproval',
        orderStatus: 'partiallyOrdered,fullyOrdered',
        departmentIds: `${oid(1)},${oid(2)}`,
        requesterUserId: oid(3),
        from: '2026-03-01',
        to: '2026-03-31',
      }),
    ).toEqual({
      search: 'PR-2026-00',
      status: ['draft', 'pendingApproval'],
      orderStatus: ['partiallyOrdered', 'fullyOrdered'],
      departmentIds: [oid(1), oid(2)],
      requesterUserId: oid(3),
      from: '2026-03-01',
      to: '2026-03-31',
    });
    expect(AdministrationPurchaseRequestSummaryQuerySchema.parse({})).toEqual({});
  });

  it('refuses a page, an order and anything the register would refuse', () => {
    for (const query of [
      { page: '2' },
      { pageSize: '10' },
      { sortBy: 'number' },
      { sortDir: 'asc' },
      { status: 'shipped' },
      { from: '2026-13-01' },
      { orderStatus: 'ordered' },
    ]) {
      expect(
        AdministrationPurchaseRequestSummaryQuerySchema.safeParse(query).success,
        JSON.stringify(query),
      ).toBe(false);
    }
  });
});

describe('the purchase request register’s query (P2.2)', () => {
  it('sorts by created, newest first, unless asked for a number, a submission or a need date', () => {
    expect(ListAdministrationPurchaseRequestsQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 25,
      sortBy: 'createdAt',
      sortDir: 'desc',
    });
    for (const sortBy of ['number', 'createdAt', 'submittedAt', 'neededBy']) {
      expect(ListAdministrationPurchaseRequestsQuerySchema.parse({ sortBy }).sortBy).toBe(sortBy);
    }
    expect(
      ListAdministrationPurchaseRequestsQuerySchema.safeParse({ sortBy: 'status' }).success,
    ).toBe(false);
  });

  it('reads status, orderStatus and departmentIds as comma lists', () => {
    const parsed = ListAdministrationPurchaseRequestsQuerySchema.parse({
      status: 'draft,pendingApproval',
      orderStatus: 'notOrdered,partiallyOrdered',
      departmentIds: `${oid(1)},${oid(2)}`,
    });
    expect(parsed.status).toEqual(['draft', 'pendingApproval']);
    expect(parsed.orderStatus).toEqual(['notOrdered', 'partiallyOrdered']);
    expect(parsed.departmentIds).toEqual([oid(1), oid(2)]);
    expect(
      ListAdministrationPurchaseRequestsQuerySchema.safeParse({ status: 'draft,shipped' }).success,
    ).toBe(false);
  });

  it('takes 200 department copies — a company department sends every copy it has — and refuses 201', () => {
    const copies = (count: number) => Array.from({ length: count }, (_, i) => oid(i + 1)).join(',');
    expect(
      ListAdministrationPurchaseRequestsQuerySchema.safeParse({ departmentIds: copies(200) })
        .success,
    ).toBe(true);
    expect(
      ListAdministrationPurchaseRequestsQuerySchema.safeParse({ departmentIds: copies(201) })
        .success,
    ).toBe(false);
  });

  it('bounds the days by Cairo dates, and refuses an unknown filter', () => {
    expect(
      ListAdministrationPurchaseRequestsQuerySchema.parse({ from: '2026-03-01', to: '2026-03-31' }),
    ).toMatchObject({ from: '2026-03-01', to: '2026-03-31' });
    for (const query of [
      { from: '2026-13-01' },
      { to: 'yesterday' },
      { to: '9999-12-31' },
      { orderStatus: 'notOrdered,ordered' },
    ]) {
      expect(
        ListAdministrationPurchaseRequestsQuerySchema.safeParse(query).success,
        JSON.stringify(query),
      ).toBe(false);
    }
  });
});

describe('the purchase request’s statuses and guard sets (design §5.14; spec 8)', () => {
  it('declares design §5.4’s six statuses and §5.12’s three order statuses', () => {
    expect([...ADMINISTRATION_PURCHASE_REQUEST_STATUSES]).toEqual([
      'draft',
      'pendingApproval',
      'approved',
      'rejected',
      'cancelled',
      'closed',
    ]);
    expect([...ADMINISTRATION_PURCHASE_REQUEST_ORDER_STATUSES]).toEqual([
      'notOrdered',
      'partiallyOrdered',
      'fullyOrdered',
    ]);
  });

  /** Each set, every status, and the reason it is in or out. */
  const SETS: Record<
    string,
    [AdministrationPurchaseRequestGuardSet, Record<AdministrationPurchaseRequestStatus, string>]
  > = {
    PR_SOURCEABLE: [
      PR_SOURCEABLE,
      {
        draft: 'out — not yet approved',
        pendingApproval: 'out — not yet approved',
        approved: 'in — the approved need an RFQ or a PO cites',
        rejected: 'out — refused for good',
        cancelled: 'out — ended',
        closed: 'out — every line ordered or cancelled',
      },
    ],
    APPROVAL_PENDING: [
      APPROVAL_PENDING,
      {
        draft: 'out — nobody decides a draft',
        pendingApproval: 'in — the chain decides it',
        approved: 'out — the chain is settled',
        rejected: 'out — the chain is settled',
        cancelled: 'out — ended',
        closed: 'out — ended',
      },
    ],
    CONTENT_EDITABLE: [
      CONTENT_EDITABLE,
      {
        draft: 'in — its requester composes it',
        pendingApproval: 'out — the approvers decide what was submitted',
        approved: 'out — what was approved is what is sourced',
        rejected: 'out — refused for good',
        cancelled: 'out — ended',
        closed: 'out — ended',
      },
    ],
    PR_CANCELLABLE: [
      PR_CANCELLABLE,
      {
        draft: 'in — row 6',
        pendingApproval: 'in — row 7',
        approved: 'in — row 8, while nothing is ordered',
        rejected: 'out — already final',
        cancelled: 'out — already final',
        closed: 'out — already final',
      },
    ],
  };

  it.each(Object.entries(SETS))('%s classifies every status as its reasons say', (_name, entry) => {
    const [set, reasons] = entry;
    expect(Object.keys(set).sort()).toEqual([...ADMINISTRATION_PURCHASE_REQUEST_STATUSES].sort());
    for (const status of ADMINISTRATION_PURCHASE_REQUEST_STATUSES) {
      expect(set[status], `${status}: ${reasons[status]}`).toBe(reasons[status].startsWith('in'));
    }
  });
});

describe('the acts a purchase request’s record offers (phase-2 §4.4)', () => {
  it('lists the seven acts in the order a screen shows them, and the five reasons', () => {
    expect([...ADMINISTRATION_PURCHASE_REQUEST_ACTIONS]).toEqual([
      'edit',
      'submit',
      'decide',
      'return',
      'cancel',
      'cancelRemainder',
      'withdraw',
    ]);
    expect([...ADMINISTRATION_PURCHASE_REQUEST_ACTION_REASONS]).toEqual([
      'notRequester',
      'notYourStep',
      'separationOfDuties',
      'decided',
      'outOfReach',
    ]);
  });
});

// A request's files (P2.6; phase-2 §4.3): the supplier papers' shape, read from multipart strings —
// a link names what the file is and the version of the draft it is an edit of, and nothing else
// (never a file id, so no stored file of another request is linked); a removal carries its version.
describe('a purchase request’s files (P2.6)', () => {
  it('a link takes a label and the request’s version, both from multipart strings', () => {
    expect(
      AddAdministrationPurchaseRequestAttachmentSchema.parse({
        label: ' مواصفات الطابعة ',
        version: '4',
      }),
    ).toEqual({ label: 'مواصفات الطابعة', version: 4 });
    for (const body of [
      { label: 'x' },
      { version: '0' },
      { label: '', version: '0' },
      { label: '   ', version: '0' },
      { label: 'x'.repeat(201), version: '0' },
      { label: 'x', version: '-1' },
      { label: 'x', version: '1.5' },
      { label: 'x', version: '0', fileId: oid(1) },
    ]) {
      expect(
        AddAdministrationPurchaseRequestAttachmentSchema.safeParse(body).success,
        JSON.stringify(body),
      ).toBe(false);
    }
    expect(
      AddAdministrationPurchaseRequestAttachmentSchema.safeParse({
        label: 'x'.repeat(200),
        version: '0',
      }).success,
    ).toBe(true);
  });

  it('a removal carries the version in its query, and nothing else', () => {
    expect(
      AdministrationPurchaseRequestAttachmentVersionQuerySchema.parse({ version: '2' }),
    ).toEqual({ version: 2 });
    expect(AdministrationPurchaseRequestAttachmentVersionQuerySchema.safeParse({}).success).toBe(
      false,
    );
    expect(
      AdministrationPurchaseRequestAttachmentVersionQuerySchema.safeParse({ version: '2', x: '1' })
        .success,
    ).toBe(false);
  });
});

describe('the procurement policy (P3.5; phase-3 §6.3)', () => {
  /** A new band, as an edit sends it. */
  const band = (upTo: unknown, minimumQuotations: unknown = 3) => ({
    upTo,
    minimumQuotations,
    approvalBand: null,
  });
  /** Where a save of these bands is refused; nothing when it is taken. */
  const refusedAt = (quotationBands: unknown): string[] => {
    const parsed = UpdateAdministrationProcurementPolicySchema.safeParse({
      version: 0,
      quotationBands,
    });
    return parsed.success ? [] : parsed.error.issues.map((issue) => issue.path.join('.'));
  };

  it('ships one open band that asks for three quotations, a policy its own edit takes', () => {
    expect(DEFAULT_QUOTATION_BANDS).toEqual([{ upTo: null, minimumQuotations: 3 }]);
    expect(refusedAt(DEFAULT_QUOTATION_BANDS.map((one) => ({ ...one, approvalBand: 1 })))).toEqual(
      [],
    );
  });

  it('an edit carries its version and the bands, and nothing the policy keeps for itself', () => {
    const body = { version: 4, quotationBands: [band(50_000.25, 1), band(null, 3)] };
    expect(UpdateAdministrationProcurementPolicySchema.parse(body)).toEqual(body);
    for (const extra of [
      { version: undefined },
      { version: -1 },
      { version: 1.5 },
      { quotationBands: undefined },
      { currency: 'EGP' },
      { key: 'organization' },
      { signatories: [] },
      { quotationBands: [{ ...band(null), upToMinor: null }] },
      { quotationBands: [{ minimumQuotations: 3, approvalBand: null }] },
    ]) {
      expect(
        UpdateAdministrationProcurementPolicySchema.safeParse({ ...body, ...extra }).success,
        JSON.stringify(extra),
      ).toBe(false);
    }
  });

  it('the limits rise, and the last band, alone, is open', () => {
    expect(refusedAt([band(0), band(10_000), band(50_000), band(null)])).toEqual([]);
    // Two bands up to one amount, and a limit below the one before it.
    expect(refusedAt([band(10_000), band(10_000), band(null)])).toEqual(['quotationBands.1.upTo']);
    expect(refusedAt([band(10_000), band(9_999.99), band(null)])).toEqual([
      'quotationBands.1.upTo',
    ]);
    // No open band leaves the amounts above the last limit without a rule; a second one is never
    // reached, and neither is what follows it.
    expect(refusedAt([band(10_000)])).toEqual(['quotationBands.0.upTo']);
    expect(refusedAt([band(null), band(null)])).toEqual(['quotationBands.0.upTo']);
    expect(refusedAt([band(null), band(10_000)])).toEqual([
      'quotationBands.0.upTo',
      'quotationBands.1.upTo',
    ]);
  });

  it('a band sent back carries its approval number, 1 to 10 and its own; a new one says null (P4)', () => {
    const numbered = (upTo: number | null, approvalBand: unknown) => ({
      ...band(upTo),
      approvalBand,
    });
    expect(refusedAt([numbered(10_000, 10), band(50_000), numbered(null, 1)])).toEqual([]);
    // Any number of new bands: none of them has a number that another could share.
    expect(refusedAt([band(10_000), band(50_000), band(null)])).toEqual([]);
    // A page loaded before the numbers existed: its save would move every band off its chain.
    expect(refusedAt([{ upTo: null, minimumQuotations: 3 }])).toEqual([
      'quotationBands.0.approvalBand',
    ]);
    expect(refusedAt([numbered(10_000, 2), numbered(50_000, 1), numbered(null, 2)])).toEqual([
      'quotationBands.2.approvalBand',
    ]);
    for (const approvalBand of [0, 11, 1.5, '1', undefined]) {
      expect(refusedAt([numbered(null, approvalBand)]), String(approvalBand)).toEqual([
        'quotationBands.0.approvalBand',
      ]);
    }
    // Its chains are the platform's to set, never this save's.
    expect(refusedAt([{ ...numbered(null, 1), chains: [] }])).toEqual(['quotationBands.0']);
  });

  it('takes 1 to 10 bands, each asking for 1 to 20 quotations', () => {
    const bands = (count: number) =>
      Array.from({ length: count }, (_, i) => band(i === count - 1 ? null : (i + 1) * 1_000));
    expect(ADMINISTRATION_POLICY_MAX_BANDS).toBe(10);
    expect(refusedAt(bands(10))).toEqual([]);
    expect(refusedAt(bands(11))).toEqual(['quotationBands']);
    expect(refusedAt([])).toEqual(['quotationBands']);
    expect(ADMINISTRATION_POLICY_MAX_QUOTATIONS).toBe(20);
    for (const minimum of [1, 20]) expect(refusedAt([band(null, minimum)])).toEqual([]);
    for (const minimumQuotations of [0, 21, 2.5, '3', null, undefined]) {
      const sent = { ...band(null), minimumQuotations };
      expect(refusedAt([sent]), String(minimumQuotations)).toEqual([
        'quotationBands.0.minimumQuotations',
      ]);
    }
  });

  it('a limit is an amount in pounds: not negative, to the piaster, within the money bound', () => {
    for (const upTo of [0.01, 1.5, MONEY_MAX_AMOUNT]) {
      expect(refusedAt([band(upTo), band(null)]), String(upTo)).toEqual([]);
    }
    for (const upTo of [-0.01, 1.005, MONEY_MAX_AMOUNT + 1, '100', undefined]) {
      expect(refusedAt([{ ...band(null), upTo }, band(null)]), String(upTo)).toContain(
        'quotationBands.0.upTo',
      );
    }
  });
});

describe('who signs the papers (P3.5; phase-3 §4.1, §8.3)', () => {
  const taken = (signatories: unknown): boolean =>
    UpdateAdministrationSignatoriesSchema.safeParse({ signatories }).success;

  it('takes what changed alone, trimmed: a title, a name or both, a blank name included', () => {
    expect(
      UpdateAdministrationSignatoriesSchema.parse({
        signatories: [
          { role: 'procurementOfficer', name: '  موظف تجريبي  ' },
          { role: 'procurementManager', title: ' رئيس المشتريات ' },
          { role: 'affairsManager', title: 'مدير الشئون الإدارية', name: '   ' },
        ],
      }),
    ).toEqual({
      signatories: [
        { role: 'procurementOfficer', name: 'موظف تجريبي' },
        { role: 'procurementManager', title: 'رئيس المشتريات' },
        { role: 'affairsManager', title: 'مدير الشئون الإدارية', name: '' },
      ],
    });
    // Nothing changed, nothing to write.
    expect(taken([])).toBe(true);
  });

  it('refuses a role twice, a role with neither value, a blank title and an unknown role', () => {
    const role = 'procurementManager';
    expect(
      taken([
        { role, title: 'أ' },
        { role, name: 'ب' },
      ]),
    ).toBe(false);
    expect(taken([{ role }])).toBe(false);
    expect(taken([{ role, title: '   ' }])).toBe(false);
    expect(taken([{ role, name: null }])).toBe(false);
    expect(taken([{ role: 'chairman', name: 'أ' }])).toBe(false);
    expect(taken([{ role, name: 'أ', key: 'administration.signatory.x' }])).toBe(false);
    expect(UpdateAdministrationSignatoriesSchema.safeParse({}).success).toBe(false);
    expect(
      UpdateAdministrationSignatoriesSchema.safeParse({ signatories: [], version: 1 }).success,
    ).toBe(false);
  });

  it('holds each value to 160 characters, as the settings that keep them do', () => {
    const role = 'affairsManager';
    expect(taken([{ role, title: 'م'.repeat(160), name: 'م'.repeat(160) }])).toBe(true);
    expect(taken([{ role, title: 'م'.repeat(161) }])).toBe(false);
    expect(taken([{ role, name: 'م'.repeat(161) }])).toBe(false);
  });
});

describe('the request for quotation (P3.2, P3.3; phase-3 §5)', () => {
  const source = (n = 1, qty = 5) => ({ purchaseRequestId: oid(100), prLineId: oid(n), qty });
  const refusedAt = (schema: typeof CreateAdministrationRfqSchema, body: unknown): string[] => {
    const parsed = schema.safeParse(body);
    return parsed.success ? [] : parsed.error.issues.map((issue) => issue.path.join('.'));
  };

  it('names its statuses, its acts and their reasons, its papers, and each refusal', () => {
    expect([...ADMINISTRATION_RFQ_STATUSES]).toEqual([
      'draft',
      'issued',
      'evaluating',
      'awarded',
      'cancelled',
    ]);
    expect([...ADMINISTRATION_RFQ_ACTIONS]).toEqual([
      'edit',
      'issue',
      'recordQuotation',
      'closeBidding',
      'award',
      'cancel',
      'signedCopy',
    ]);
    expect([...ADMINISTRATION_RFQ_ACTION_REASONS]).toEqual(['outOfReach', 'beforeDue']);
    expect([...ADMINISTRATION_RFQ_PAPER_KINDS]).toEqual(['request', 'awardSheet']);
    expect([...ADMINISTRATION_RFQ_SOURCE_PROBLEMS]).toEqual([
      'notSourceable',
      'qtyTooLarge',
      'duplicateSource',
      'mixedItems',
    ]);
    expect([...ADMINISTRATION_RFQ_ISSUE_PROBLEMS]).toEqual([
      'noLines',
      'noSuppliers',
      'missing',
      'notFuture',
    ]);
    expect([...ADMINISTRATION_RFQ_CLOSE_PROBLEMS]).toEqual(['notReached']);
    expect([...ADMINISTRATION_RFQ_PRINT_PROBLEMS]).toEqual(['notAvailable', 'notInvited']);
  });

  it.each<[string, AdministrationRfqGuardSet, AdministrationRfqStatus[]]>([
    // A paper sent to suppliers never changes under them.
    ['RFQ_CONTENT_EDITABLE', RFQ_CONTENT_EDITABLE, ['draft']],
    // An offer comes in only between the issue and the close, and only that is closed.
    ['RFQ_TAKES_QUOTATIONS', RFQ_TAKES_QUOTATIONS, ['issued']],
    // An offer already in may still be taken back until the award or the cancel settles it.
    ['RFQ_QUOTATION_WITHDRAWABLE', RFQ_QUOTATION_WITHDRAWABLE, ['issued', 'evaluating']],
    // Nobody chooses while an offer may still come in, and an RFQ is awarded once (P3.6).
    ['RFQ_AWARDABLE', RFQ_AWARDABLE, ['evaluating']],
    // The award sheet is filed signed once there is an award to sign (P3.6).
    ['RFQ_TAKES_SIGNED_COPY', RFQ_TAKES_SIGNED_COPY, ['awarded']],
    // Every RFQ that has not ended has a way out.
    ['RFQ_CANCELLABLE', RFQ_CANCELLABLE, ['draft', 'issued', 'evaluating']],
    // Every RFQ that still says something of the line; a cancelled one says nothing.
    ['RFQ_CITES_LINES', RFQ_CITES_LINES, ['draft', 'issued', 'evaluating', 'awarded']],
    // An awarded RFQ no longer holds the requests it cites (P3Q-4).
    ['RFQ_HOLDS_PR', RFQ_HOLDS_PR, ['draft', 'issued', 'evaluating']],
  ])('%s classifies every status', (_name, set, members) => {
    expect(Object.keys(set)).toEqual([...ADMINISTRATION_RFQ_STATUSES]);
    expect(ADMINISTRATION_RFQ_STATUSES.filter((status) => set[status])).toEqual(members);
  });

  it('a create takes a subject, notes and lines of sources, and nothing the server gives', () => {
    const body = { subject: '  ورق تصوير  ', lines: [{ sources: [source()], notes: 'مقاس A4' }] };
    expect(CreateAdministrationRfqSchema.parse(body)).toEqual({ ...body, subject: 'ورق تصوير' });
    expect(CreateAdministrationRfqSchema.parse({ lines: [] })).toEqual({ lines: [] });
    for (const extra of [
      { branchId: oid(1) },
      { number: 'RFQ-2026-000001' },
      { status: 'issued' },
      { supplierIds: [oid(1)] },
      { responseDueAt: '2026-12-30T10:00:00Z' },
      { subject: '' },
      { subject: 'x'.repeat(201) },
      { notes: 'x'.repeat(2001) },
      { lines: undefined },
      { lines: [{ sources: [] }] },
      { lines: [{ sources: [source()], itemId: oid(1) }] },
      { lines: [{ sources: [source()], qty: 5 }] },
      { lines: [{ sources: [{ ...source(), itemId: oid(1) }] }] },
      ...[0, 1.5, 1_000_001].map((qty) => ({ lines: [{ sources: [source(1, qty)] }] })),
    ]) {
      expect(
        CreateAdministrationRfqSchema.safeParse({ lines: [], ...extra }).success,
        JSON.stringify(extra),
      ).toBe(false);
    }
  });

  it('caps an RFQ at 100 lines, and at 100 sources over all of them', () => {
    expect(ADMINISTRATION_RFQ_MAX_SOURCES).toBe(100);
    const lines = (count: number, each: number) =>
      Array.from({ length: count }, (_, i) => ({
        sources: Array.from({ length: each }, (_unused, j) => source(1 + i * each + j)),
      }));
    expect(refusedAt(CreateAdministrationRfqSchema, { lines: lines(100, 1) })).toEqual([]);
    expect(refusedAt(CreateAdministrationRfqSchema, { lines: lines(2, 50) })).toEqual([]);
    expect(refusedAt(CreateAdministrationRfqSchema, { lines: lines(3, 34) })).toEqual(['lines']);
    // 101 lines cite 101 sources, which the other bound refuses too: the code says the lines' own does.
    const over = CreateAdministrationRfqSchema.safeParse({ lines: lines(101, 1) });
    expect(over.error?.issues.map((issue) => issue.code)).toContain('too_big');
    expect(
      UpdateAdministrationRfqSchema.safeParse({ version: 0, lines: lines(3, 34) }).success,
    ).toBe(false);
  });

  it('an edit carries its version, clears with null what may be empty, and keeps what it leaves out', () => {
    expect(UpdateAdministrationRfqSchema.parse({ version: 3 })).toEqual({ version: 3 });
    const cleared = { version: 3, subject: null, notes: null, responseDueAt: null };
    expect(UpdateAdministrationRfqSchema.parse(cleared)).toEqual(cleared);
    for (const responseDueAt of ['2026-12-30T10:00:00Z', '2026-12-30T12:00:00+02:00']) {
      expect(
        UpdateAdministrationRfqSchema.safeParse({ version: 3, responseDueAt }).success,
        responseDueAt,
      ).toBe(true);
    }
    for (const body of [
      {},
      { version: -1 },
      { version: 3, responseDueAt: '2026-12-30' },
      // Offsets no clock has: each reads as one and names no instant.
      { version: 3, responseDueAt: '2026-12-30T10:00:00+24:00' },
      { version: 3, responseDueAt: '2026-12-30T10:00:00+02:60' },
      { version: 3, lines: null },
      { version: 3, supplierIds: null },
      { version: 3, status: 'issued' },
      { version: 3, branchId: oid(1) },
      { version: 3, lines: [{ lineId: oid(1), sources: [source()] }] },
    ]) {
      expect(UpdateAdministrationRfqSchema.safeParse(body).success, JSON.stringify(body)).toBe(
        false,
      );
    }
  });

  it('invites at most 20 suppliers, each once, however its id is written', () => {
    const ids = (count: number) => Array.from({ length: count }, (_, i) => oid(i + 1));
    const invites = (supplierIds: string[]): boolean =>
      UpdateAdministrationRfqSchema.safeParse({ version: 0, supplierIds }).success;
    expect(ADMINISTRATION_RFQ_MAX_SUPPLIERS).toBe(20);
    expect(invites([])).toBe(true);
    expect(invites(ids(20))).toBe(true);
    expect(invites(ids(21))).toBe(false);
    expect(invites([oid(171), oid(171)])).toBe(false);
    expect(invites([oid(171), oid(171).toUpperCase()])).toBe(false);
  });

  it('a cancel takes the version, and a reason the server asks for after the issue', () => {
    expect(CancelAdministrationRfqSchema.parse({ version: 2 })).toEqual({ version: 2 });
    expect(CancelAdministrationRfqSchema.parse({ version: 2, reason: ' ألغي الاحتياج ' })).toEqual({
      version: 2,
      reason: 'ألغي الاحتياج',
    });
    for (const body of [
      {},
      { version: 2, reason: ' ' },
      { version: 2, reason: 'x'.repeat(1001) },
    ]) {
      expect(CancelAdministrationRfqSchema.safeParse(body).success, JSON.stringify(body)).toBe(
        false,
      );
    }
  });

  it.each([
    ['an issue', IssueAdministrationRfqSchema],
    ['the close of bidding', CloseAdministrationRfqBiddingSchema],
  ])('%s takes the version alone — the server gives the rest', (_name, schema) => {
    expect(schema.parse({ version: 2 })).toEqual({ version: 2 });
    for (const body of [
      {},
      { version: -1 },
      { version: 1.5 },
      { version: 2, number: 'RFQ-2026-000001' },
      { version: 2, reason: 'لا يلزم سبب' },
    ]) {
      expect(schema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });

  it('a print names its paper, and the supplier where the paper is one supplier’s', () => {
    const request = { kind: 'request', supplierId: oid(171) };
    expect(PrintAdministrationRfqSchema.parse(request)).toEqual(request);
    expect(PrintAdministrationRfqSchema.parse({ kind: 'awardSheet' })).toEqual({
      kind: 'awardSheet',
    });
    for (const body of [
      {},
      { kind: 'request' },
      { kind: 'request', supplierId: 'x' },
      { kind: 'awardSheet', supplierId: oid(171) },
      { kind: 'comparison' },
    ]) {
      expect(PrintAdministrationRfqSchema.safeParse(body).success, JSON.stringify(body)).toBe(
        false,
      );
    }
  });

  it('the register filters by status and search, pages, and takes no sort', () => {
    expect(ListAdministrationRfqsQuerySchema.parse({})).toEqual({ page: 1, pageSize: 25 });
    expect(
      ListAdministrationRfqsQuerySchema.parse({ status: 'draft,issued', search: ' ورق ' }),
    ).toEqual({ page: 1, pageSize: 25, status: ['draft', 'issued'], search: 'ورق' });
    for (const query of [
      { status: 'approved' },
      { sortBy: 'number' },
      { branchId: oid(1) },
      { pageSize: '101' },
      { search: 'x'.repeat(201) },
    ]) {
      expect(
        ListAdministrationRfqsQuerySchema.safeParse(query).success,
        JSON.stringify(query),
      ).toBe(false);
    }
  });
});

describe('a supplier’s quotation (P3.4; phase-3 §5, §6.2)', () => {
  const line = { rfqLineId: oid(1), offeredQty: 5, unitPrice: 12.5 };
  const paper = {
    supplierId: oid(171),
    validUntil: '2026-12-31',
    currency: 'EGP',
    tax: 8.75,
    total: 71.25,
    fileId: oid(200),
    lines: [line],
  };
  const records = (over: Record<string, unknown>): boolean =>
    CreateAdministrationQuotationSchema.safeParse({ ...paper, ...over }).success;
  const edits = (body: Record<string, unknown>): boolean =>
    UpdateAdministrationQuotationSchema.safeParse({ version: 1, ...body }).success;

  it('names its statuses, its acts and their reason, each refusal and what may be taken', () => {
    expect([...ADMINISTRATION_QUOTATION_STATUSES]).toEqual([
      'received',
      'selected',
      'notSelected',
      'withdrawn',
    ]);
    expect([...ADMINISTRATION_QUOTATION_ACTIONS]).toEqual(['edit', 'replaceFile', 'withdraw']);
    expect([...ADMINISTRATION_QUOTATION_ACTION_REASONS]).toEqual(['outOfReach', 'fileUnavailable']);
    expect([...ADMINISTRATION_QUOTATION_FILE_PROBLEMS]).toEqual([
      'wrongFile',
      'fileUnavailable',
      'fileBlocked',
    ]);
    expect([...ADMINISTRATION_QUOTATION_PROBLEMS]).toEqual([
      'notInvited',
      'unknownLine',
      'duplicateLine',
      'qtyTooLarge',
      'tooLarge',
      'mismatch',
      'required',
      'wrongFile',
      'fileUnavailable',
      'fileBlocked',
      'frozen',
    ]);
    expect([...ADMINISTRATION_QUOTATION_DUPLICATE_FIELDS]).toEqual(['supplierId', 'fileId']);
  });

  it('shares no status with its RFQ, so a refusal’s status names the document', () => {
    const rfqs: readonly string[] = ADMINISTRATION_RFQ_STATUSES;
    expect(ADMINISTRATION_QUOTATION_STATUSES.filter((status) => rfqs.includes(status))).toEqual([]);
  });

  it.each<[string, AdministrationQuotationGuardSet, AdministrationQuotationStatus[]]>([
    // One settled or withdrawn is a record: nothing changes it.
    ['QUOTATION_EDITABLE', QUOTATION_EDITABLE, ['received']],
    // A withdrawn one makes room for the same supplier, and the same file, again.
    ['QUOTATION_LIVE', QUOTATION_LIVE, ['received', 'selected', 'notSelected']],
  ])('%s classifies every status', (_name, set, members) => {
    expect(Object.keys(set)).toEqual([...ADMINISTRATION_QUOTATION_STATUSES]);
    expect(ADMINISTRATION_QUOTATION_STATUSES.filter((status) => set[status])).toEqual(members);
  });

  it('files the supplier’s paper as PDF or images of at most 20 MB', () => {
    expect(ADMINISTRATION_QUOTATIONS_FILE_CATEGORY).toBe('administration-quotations');
    expect([...ADMINISTRATION_QUOTATION_FILE_MIMES]).toEqual([
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
    ]);
    expect(ADMINISTRATION_QUOTATION_FILE_MAX_MB).toBe(20);
  });

  it('a recording takes what the paper says, a past validity date included', () => {
    expect(CreateAdministrationQuotationSchema.parse(paper)).toEqual(paper);
    const whole = {
      ...paper,
      supplierQuoteRef: ' Q-17 ',
      validUntil: '2020-01-01',
      deliveryTerms: 'تسليم المخزن',
      paymentTerms: '30 يومًا',
      adjustment: -0.25,
      notes: 'خصم تقريب',
      lines: [{ ...line, leadTimeDays: 0, notes: 'بديل' }],
    };
    expect(CreateAdministrationQuotationSchema.parse(whole)).toEqual({
      ...whole,
      supplierQuoteRef: 'Q-17',
    });
  });

  it.each(['supplierId', 'validUntil', 'currency', 'tax', 'total', 'fileId', 'lines'])(
    'a recording needs its %s',
    (field) => {
      expect(records({ [field]: undefined })).toBe(false);
    },
  );

  it('a recording takes nothing the server gives, and no line total', () => {
    for (const extra of [
      { status: 'received' },
      { receivedAt: '2026-12-22T10:00:00Z' },
      { branchId: oid(1) },
      { version: 0 },
      { quotationFile: { fileId: oid(200) } },
      { lines: [{ ...line, lineTotal: 62.5 }] },
      { lines: [{ ...line, lineId: oid(1) }] },
    ]) {
      expect(records(extra), JSON.stringify(extra)).toBe(false);
    }
  });

  it('money has at most two decimals and is EGP, and only the adjustment may be below zero', () => {
    for (const amount of [0, 0.01, MONEY_MAX_AMOUNT]) {
      expect(records({ tax: amount }), String(amount)).toBe(true);
    }
    expect(records({ adjustment: -10 })).toBe(true);
    for (const over of [
      { tax: -0.01 },
      { total: -1 },
      { lines: [{ ...line, unitPrice: -1 }] },
      { tax: 1.005 },
      { adjustment: 0.001 },
      { total: MONEY_MAX_AMOUNT + 1 },
      { currency: 'USD' },
      { currency: 'egp' },
    ]) {
      expect(records(over), JSON.stringify(over)).toBe(false);
    }
    expect(edits({ currency: 'USD' }), 'an edit holds the same currency').toBe(false);
    expect(edits({ tax: -1 }), 'and the same signs').toBe(false);
  });

  it('bounds its lines, quantities, delivery days and texts', () => {
    const lines = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ ...line, rfqLineId: oid(i + 1) }));
    expect(records({ lines: lines(100) })).toBe(true);
    for (const over of [
      { lines: [] },
      { lines: lines(101) },
      ...[0, 1.5, 100_000_001].map((offeredQty) => ({ lines: [{ ...line, offeredQty }] })),
      ...[-1, 1.5, 366].map((leadTimeDays) => ({ lines: [{ ...line, leadTimeDays }] })),
      { lines: [{ ...line, notes: 'x'.repeat(2001) }] },
      { supplierQuoteRef: 'x'.repeat(101) },
      { supplierQuoteRef: ' ' },
      { deliveryTerms: 'x'.repeat(501) },
      { paymentTerms: 'x'.repeat(501) },
      { notes: 'x'.repeat(2001) },
      { validUntil: '2026-02-30' },
      { validUntil: '2026-12-31T00:00:00Z' },
    ]) {
      expect(records(over), JSON.stringify(over).slice(0, 120)).toBe(false);
    }
    expect(records({ lines: [{ ...line, leadTimeDays: 365 }] })).toBe(true);
    // The last day there is, for an offer with no end: only a list's last day may not be it.
    expect(records({ validUntil: '9999-12-31' })).toBe(true);
  });

  it('may offer the whole of the largest line an RFQ can ask for: every source it cites, each at its most', () => {
    const sources = Array.from({ length: 100 }, (_, i) => ({
      purchaseRequestId: oid(900),
      prLineId: oid(i + 1),
      qty: 1_000_000,
    }));
    expect(CreateAdministrationRfqSchema.safeParse({ lines: [{ sources }] }).success).toBe(true);
    const offeredQty = sources.reduce((sum, source) => sum + source.qty, 0);
    expect(records({ lines: [{ ...line, offeredQty }] })).toBe(true);
    expect(edits({ lines: [{ ...line, offeredQty }] })).toBe(true);
  });

  it('an edit carries its version, clears with null what may be empty, and keeps what it leaves out', () => {
    expect(UpdateAdministrationQuotationSchema.parse({ version: 1 })).toEqual({ version: 1 });
    const cleared = {
      version: 1,
      supplierQuoteRef: null,
      deliveryTerms: null,
      paymentTerms: null,
      adjustment: null,
      notes: null,
    };
    expect(UpdateAdministrationQuotationSchema.parse(cleared)).toEqual(cleared);
    for (const body of [
      { version: undefined },
      { version: -1 },
      { validUntil: null },
      { tax: null },
      { total: null },
      { lines: null },
      { lines: [] },
      // Neither the supplier nor the file moves by an edit.
      { supplierId: oid(171) },
      { fileId: oid(200) },
      { status: 'withdrawn' },
    ]) {
      expect(edits(body), JSON.stringify(body)).toBe(false);
    }
  });

  it('a withdrawal takes the version, and the reason the server asks for', () => {
    expect(WithdrawAdministrationQuotationSchema.parse({ version: 2 })).toEqual({ version: 2 });
    expect(
      WithdrawAdministrationQuotationSchema.parse({ version: 2, reason: ' سحب المورد عرضه ' }),
    ).toEqual({ version: 2, reason: 'سحب المورد عرضه' });
    for (const body of [
      {},
      { version: 2, reason: ' ' },
      { version: 2, reason: 'x'.repeat(1001) },
      { version: 2, reason: 'سبب', status: 'withdrawn' },
    ]) {
      expect(
        WithdrawAdministrationQuotationSchema.safeParse(body).success,
        JSON.stringify(body),
      ).toBe(false);
    }
  });

  it('a file goes up with no field, and replaces another with the quotation’s version', () => {
    expect(UploadAdministrationQuotationFileSchema.parse({})).toEqual({});
    expect(UploadAdministrationQuotationFileSchema.safeParse({ version: '1' }).success).toBe(false);
    expect(ReplaceAdministrationQuotationFileSchema.parse({ version: '4' })).toEqual({
      version: 4,
    });
    for (const body of [{}, { version: '-1' }, { version: '1.5' }, { version: '1', label: 'x' }]) {
      expect(
        ReplaceAdministrationQuotationFileSchema.safeParse(body).success,
        JSON.stringify(body),
      ).toBe(false);
    }
  });
});

describe('an RFQ’s award (P3.6; phase-3 §5, §7.5)', () => {
  const choice = (n: number, over: object = {}) => ({
    lineId: oid(n),
    quotationId: oid(500),
    ...over,
  });
  const accepts = (body: unknown): boolean => AwardAdministrationRfqSchema.safeParse(body).success;

  it('names each rule an award may break', () => {
    expect([...ADMINISTRATION_RFQ_AWARD_PROBLEMS]).toEqual([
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
    ]);
  });

  it('takes the version and a choice per line, each reason trimmed, up to every line an RFQ may have', () => {
    expect(
      AwardAdministrationRfqSchema.parse({
        version: 4,
        selections: [choice(1), choice(2, { justification: ' مدة توريد أقصر ' })],
        shortfallReason: ' مورد وحيد ',
      }),
    ).toEqual({
      version: 4,
      selections: [choice(1), choice(2, { justification: 'مدة توريد أقصر' })],
      shortfallReason: 'مورد وحيد',
    });
    const lines = (count: number) => Array.from({ length: count }, (_, n) => choice(n + 1));
    expect(accepts({ version: 0, selections: lines(100) })).toBe(true);
    expect(accepts({ version: 0, selections: lines(101) })).toBe(false);
  });

  it('leaves the rules to the server, which says them all at once: no choice, a line twice, no reason', () => {
    expect(accepts({ version: 1, selections: [] })).toBe(true);
    expect(accepts({ version: 1, selections: [choice(1), choice(1)] })).toBe(true);
  });

  it('takes no figure and nothing the server gives: an amount sent is refused, not believed', () => {
    for (const wrong of [
      { selections: [choice(1)] },
      { version: 1 },
      { version: -1, selections: [] },
      { version: '1', selections: [] },
      { version: 1, selections: [{ lineId: oid(1) }] },
      { version: 1, selections: [{ quotationId: oid(1) }] },
      { version: 1, selections: [choice(1, { lineId: 'line' })] },
      { version: 1, selections: [choice(1, { justification: ' ' })] },
      { version: 1, selections: [choice(1, { justification: 'x'.repeat(1001) })] },
      { version: 1, selections: [choice(1, { unitPrice: 5 })] },
      { version: 1, selections: [choice(1)], shortfallReason: '' },
      { version: 1, selections: [choice(1)], shortfallReason: 'x'.repeat(1001) },
      { version: 1, selections: [choice(1)], awardedTotal: 5 },
      { version: 1, selections: [choice(1)], status: 'awarded' },
    ]) {
      expect(accepts(wrong), JSON.stringify(wrong).slice(0, 120)).toBe(false);
    }
  });

  it('files the signed sheet as PDF or images of at most 10 MB, in the module’s signed papers', () => {
    expect(ADMINISTRATION_SIGNED_PAPERS_FILE_CATEGORY).toBe('administration-signed-papers');
    expect([...ADMINISTRATION_SIGNED_PAPER_MIMES]).toEqual([
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
    ]);
    expect(ADMINISTRATION_SIGNED_PAPER_MAX_MB).toBe(10);
  });

  it('the signed copy goes up and is withdrawn with the RFQ’s version, a string from either way in', () => {
    expect(AdministrationRfqSignedCopyVersionSchema.parse({ version: '4' })).toEqual({
      version: 4,
    });
    for (const body of [{}, { version: '-1' }, { version: '1.5' }, { version: '1', label: 'x' }]) {
      expect(
        AdministrationRfqSignedCopyVersionSchema.safeParse(body).success,
        JSON.stringify(body),
      ).toBe(false);
    }
  });
});

describe('quotationTotals: the one sum the server judges by and the form shows (phase-3 §6.2)', () => {
  const MAX = MONEY_MAX_AMOUNT * 100;
  const totals = (
    lines: [offeredQty: number, unitPriceMinor: number][],
    adjustmentMinor = 0,
    taxMinor = 0,
  ) =>
    quotationTotals({
      lines: lines.map(([offeredQty, unitPriceMinor]) => ({ offeredQty, unitPriceMinor })),
      adjustmentMinor,
      taxMinor,
    });

  it('multiplies each line, then adds the adjustment and the tax', () => {
    expect(
      totals(
        [
          [3, 3333],
          [2, 5000],
        ],
        1,
        2800,
      ),
    ).toEqual({ lineTotalsMinor: [9999, 10000], sumMinor: 22800 });
    // Three pieces at a net 100.00, and a discount the paper takes off the whole.
    expect(totals([[3, 3333]], 1).sumMinor).toBe(10000);
    expect(totals([[3, 3334]], -2).sumMinor).toBe(10000);
    expect(totals([[1, 100]], -300).sumMinor, 'below zero, no total can equal it').toBe(-200);
  });

  it('a line above the bound is null, and so is the sum; its neighbours keep their totals', () => {
    expect(
      totals([
        [2, 100],
        [2, MAX],
        [1, MAX],
      ]),
    ).toEqual({ lineTotalsMinor: [200, null, MAX], sumMinor: null });
  });

  it('a sum above the bound is null though every line is within it', () => {
    expect(totals([[1, MAX]]).sumMinor).toBe(MAX);
    expect(totals([[1, MAX]], 0, 1)).toEqual({ lineTotalsMinor: [MAX], sumMinor: null });
    expect(totals([[1, MAX]], -1, 1).sumMinor, 'an adjustment may bring it back').toBe(MAX);
    expect(totals([], 0, MAX + 1).sumMinor).toBeNull();
  });

  it('never throws on the largest figures the contract lets in', () => {
    const hundred = Array.from({ length: 100 }, (): [number, number] => [1, MAX]);
    expect(totals(hundred, MAX, MAX).sumMinor).toBeNull();
    expect(totals([[100_000_000, MAX]], -MAX, MAX)).toEqual({
      lineTotalsMinor: [null],
      sumMinor: null,
    });
  });
});

describe('the purchase order (P4.4; phase-4 §5)', () => {
  const source = (n = 1, qty = 5) => ({ purchaseRequestId: oid(100), prLineId: oid(n), qty });
  const line = { quotationLineId: oid(50), sources: [source()] };
  const create = { rfqId: oid(1), quotationId: oid(2), tax: 0, lines: [line] };
  const takes = (body: object): boolean =>
    CreateAdministrationPurchaseOrderSchema.safeParse({ ...create, ...body }).success;
  const edits = (body: object): boolean =>
    UpdateAdministrationPurchaseOrderSchema.safeParse({ version: 3, ...body }).success;

  it('names its statuses, its acts and their reasons, and each refusal of a draft, of its submission and of its end', () => {
    expect([...ADMINISTRATION_PURCHASE_ORDER_STATUSES]).toEqual([
      'draft',
      'pendingApproval',
      'approved',
      'issued',
      'closed',
      'rejected',
      'cancelled',
    ]);
    expect([...ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES]).toEqual([
      'notReceived',
      'partiallyReceived',
      'fullyReceived',
    ]);
    expect([...ADMINISTRATION_PURCHASE_ORDER_ACTIONS]).toEqual([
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
    ]);
    // A purchase request's own three, why no part of an order may be cancelled, and what holds its end.
    expect([...ADMINISTRATION_PURCHASE_ORDER_ACTION_REASONS]).toEqual([
      'outOfReach',
      'separationOfDuties',
      'notYourStep',
      'nothingLeft',
      'draftReceipt',
    ]);
    expect([...ADMINISTRATION_PURCHASE_ORDER_DRAFT_PROBLEMS]).toEqual([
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
    ]);
    expect([...ADMINISTRATION_PURCHASE_ORDER_SUBMIT_PROBLEMS]).toEqual([
      'noLines',
      'missing',
      'past',
      'required',
    ]);
    expect([...ADMINISTRATION_PURCHASE_ORDER_REMAINDER_PROBLEMS]).toEqual([
      'unknownLine',
      'duplicateLine',
      'qtyTooLarge',
      'nothingLeft',
    ]);
    // P5.5: the cancel is for an order that no goods receipt was posted on, the close for the others.
    expect([...ADMINISTRATION_PURCHASE_ORDER_CANCEL_PROBLEMS]).toEqual(['posted', 'draft']);
    expect([...ADMINISTRATION_PURCHASE_ORDER_CLOSE_PROBLEMS]).toEqual(['none', 'draft']);
    expect([...ADMINISTRATION_PURCHASE_ORDER_RECEIVE_PROBLEMS]).toEqual([
      'notReceivable',
      'unknownLine',
      'duplicateLine',
      'otherWarehouse',
      'qtyTooLarge',
    ]);
  });

  it.each<[string, AdministrationPurchaseOrderGuardSet, AdministrationPurchaseOrderStatus[]]>([
    ['whose content changes', PO_CONTENT_EDITABLE, ['draft']],
    ['what a decision or a return is asked of', PO_APPROVAL_PENDING, ['pendingApproval']],
    ['what may be sent to its supplier', PO_ISSUABLE, ['approved']],
    [
      'whose print is counted: every order approved, whatever it became',
      PO_PRINTS_RECORD,
      ['approved', 'issued', 'closed', 'cancelled'],
    ],
    ['what takes the copy its supplier signed', PO_TAKES_SIGNED_COPY, ['issued', 'closed']],
    ['whose copy may be withdrawn (OD-59 (iii))', PO_SIGNED_COPY_WITHDRAWABLE, ['issued']],
    [
      'what a cancel may end: every order not ended',
      PO_CANCELLABLE,
      ['draft', 'pendingApproval', 'approved', 'issued'],
    ],
    ['whose goods are still received (P5.2)', PO_RECEIVABLE, ['issued']],
    [
      'whose hold on a purchase request is not settled yet, unlike a closed one’s (P5.5)',
      PO_CLAIM_OPEN,
      ['pendingApproval', 'approved', 'issued'],
    ],
    [
      'of which a part may be cancelled: every order whose quantities were approved, until it ends (OD-26 A)',
      PO_REMAINDER_CANCELLABLE,
      ['approved', 'issued'],
    ],
    [
      'whose quantities are ordered: a draft holds none, and an order that ended without buying gave its own back',
      PO_COUNTS_AS_ORDERED,
      ['pendingApproval', 'approved', 'issued', 'closed'],
    ],
    [
      'what keeps a warehouse from retiring: every order not ended (OD-70 B)',
      PO_HOLDS_WAREHOUSE,
      ['draft', 'pendingApproval', 'approved', 'issued'],
    ],
    [
      'what locks an item’s unit: every order that still says its quantities',
      PO_LOCKS_ITEM_UNIT,
      ['draft', 'pendingApproval', 'approved', 'issued', 'closed', 'rejected'],
    ],
  ])('classifies every status, %s', (_name, set, members) => {
    expect(Object.keys(set)).toEqual([...ADMINISTRATION_PURCHASE_ORDER_STATUSES]);
    expect(ADMINISTRATION_PURCHASE_ORDER_STATUSES.filter((status) => set[status])).toEqual(members);
  });

  it('a create names the award’s offer and what it takes of it, and nothing the server gives', () => {
    const body = {
      ...create,
      expectedDeliveryAt: '2027-01-15',
      deliveryTerms: null,
      paymentTerms: '  خلال 30 يومًا  ',
      adjustment: -12.5,
      adjustmentNote: 'خصم الكمية',
      tax: 140.25,
      lines: [{ ...line, deliveryWarehouseId: oid(7), notes: 'الدور الأرضي' }],
    };
    expect(CreateAdministrationPurchaseOrderSchema.parse(body)).toEqual({
      ...body,
      paymentTerms: 'خلال 30 يومًا',
    });
    // A draft may hold no line yet; its words left out are the quotation's own.
    expect(takes({ lines: [] })).toBe(true);
    for (const extra of [
      { supplierId: oid(3) },
      { branchId: oid(3) },
      { number: 'PO-2026-000001' },
      { status: 'approved' },
      { currency: 'EGP' },
      { finalTotal: 10 },
      { quotationId: undefined },
      { rfqId: undefined },
      { tax: undefined },
      { lines: undefined },
      { expectedDeliveryAt: '2027-02-30' },
      { expectedDeliveryAt: null },
      { lines: [{ ...line, itemId: oid(1) }] },
      { lines: [{ ...line, unitPrice: 10 }] },
      { lines: [{ ...line, qty: 5 }] },
      { lines: [{ ...line, lineId: oid(9) }] },
      { lines: [{ ...line, sources: [] }] },
      { lines: [{ ...line, sources: [{ ...source(), openQty: 5 }] }] },
      ...[0, 1.5, 1_000_001].map((qty) => ({ lines: [{ ...line, sources: [source(1, qty)] }] })),
    ]) {
      expect(takes(extra), JSON.stringify(extra)).toBe(false);
    }
  });

  it('money has at most two decimals, and only the adjustment may be below zero', () => {
    expect(takes({ adjustment: -0.01, tax: 0.01 })).toBe(true);
    for (const extra of [
      { tax: -0.01 },
      { tax: 0.001 },
      { adjustment: 1.005 },
      { adjustment: MONEY_MAX_AMOUNT + 1 },
      { tax: MONEY_MAX_AMOUNT + 1 },
    ]) {
      expect(takes(extra), JSON.stringify(extra)).toBe(false);
    }
  });

  it('bounds its texts, its lines, and its sources over all of them', () => {
    for (const [field, max] of [
      ['deliveryTerms', 500],
      ['paymentTerms', 500],
      ['notes', 2000],
      ['adjustmentNote', 1000],
      ['expiredOfferNote', 1000],
    ] as const) {
      expect(takes({ [field]: 'x'.repeat(max) }), field).toBe(true);
      expect(takes({ [field]: 'x'.repeat(max + 1) }), field).toBe(false);
    }
    expect(takes({ lines: [{ ...line, notes: 'x'.repeat(501) }] })).toBe(false);

    expect(ADMINISTRATION_PURCHASE_ORDER_MAX_SOURCES).toBe(100);
    const lines = (count: number, each: number) =>
      Array.from({ length: count }, (_, i) => ({
        quotationLineId: oid(1000 + i),
        sources: Array.from({ length: each }, (_unused, j) => source(1 + i * each + j)),
      }));
    expect(takes({ lines: lines(100, 1) })).toBe(true);
    expect(takes({ lines: lines(2, 50) })).toBe(true);
    const refused = CreateAdministrationPurchaseOrderSchema.safeParse({
      ...create,
      lines: lines(3, 34),
    });
    expect(refused.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['lines']);
    expect(edits({ lines: lines(3, 34) })).toBe(false);
    const over = CreateAdministrationPurchaseOrderSchema.safeParse({
      ...create,
      lines: lines(101, 1),
    });
    expect(over.error?.issues.map((issue) => issue.code)).toContain('too_big');
  });

  it('an edit carries its version, clears with null what may be empty, and keeps what it leaves out', () => {
    expect(UpdateAdministrationPurchaseOrderSchema.parse({ version: 3 })).toEqual({ version: 3 });
    const cleared = {
      version: 3,
      expectedDeliveryAt: null,
      deliveryTerms: null,
      paymentTerms: null,
      notes: null,
      adjustment: null,
      adjustmentNote: null,
      expiredOfferNote: null,
    };
    expect(UpdateAdministrationPurchaseOrderSchema.parse(cleared)).toEqual(cleared);
    expect(edits({ lines: [{ ...line, lineId: oid(9) }, line] })).toBe(true);
    for (const body of [
      { version: undefined },
      { version: -1 },
      { tax: null },
      { lines: null },
      // For another supplier the buyer writes another order.
      { rfqId: oid(1) },
      { quotationId: oid(2) },
      { status: 'approved' },
      { branchId: oid(3) },
      { lines: [{ ...line, unitPrice: 10 }] },
    ]) {
      expect(edits(body), JSON.stringify(body)).toBe(false);
    }
  });

  it('a submission takes the version alone: everything else is what the draft holds', () => {
    expect(SubmitAdministrationPurchaseOrderSchema.parse({ version: 2 })).toEqual({ version: 2 });
    for (const body of [{}, { version: -1 }, { version: 2, lines: [] }, { version: 2, tax: 0 }]) {
      expect(
        SubmitAdministrationPurchaseOrderSchema.safeParse(body).success,
        JSON.stringify(body),
      ).toBe(false);
    }
  });

  it('a cancel takes the version, and a reason the server asks for once there is a number', () => {
    expect(CancelAdministrationPurchaseOrderSchema.parse({ version: 2 })).toEqual({ version: 2 });
    expect(
      CancelAdministrationPurchaseOrderSchema.parse({ version: 2, reason: ' اعتذر المورد ' }),
    ).toEqual({ version: 2, reason: 'اعتذر المورد' });
    for (const body of [
      {},
      { version: 2, reason: ' ' },
      { version: 2, reason: 'x'.repeat(1001) },
      { version: 2, status: 'cancelled' },
    ]) {
      expect(
        CancelAdministrationPurchaseOrderSchema.safeParse(body).success,
        JSON.stringify(body),
      ).toBe(false);
    }
  });

  it('a cancel of what is left names its lines and says why, always (P4.7)', () => {
    const schema = CancelAdministrationPurchaseOrderRemainderSchema;
    const cut = { lineId: oid(1), qty: 2 };
    const body = { version: 2, reason: 'اعتذر عن الباقي', lines: [cut] };
    expect(schema.parse({ ...body, reason: ' اعتذر عن الباقي ' })).toEqual(body);
    // A line sent twice is the server's to refuse, by its place.
    expect(schema.safeParse({ ...body, lines: [cut, cut] }).success).toBe(true);
    const many = (count: number) => ({ ...body, lines: Array.from({ length: count }, () => cut) });
    expect(schema.safeParse(many(ADMINISTRATION_MAX_DOCUMENT_LINES)).success).toBe(true);
    for (const bad of [
      { ...body, version: undefined },
      { ...body, version: -1 },
      { ...body, reason: undefined },
      { ...body, reason: ' ' },
      { ...body, reason: 'x'.repeat(1001) },
      // All of what is left is the act that ends the order, so there is no short way to say it here.
      { ...body, lines: undefined },
      { ...body, lines: [] },
      many(ADMINISTRATION_MAX_DOCUMENT_LINES + 1),
      { ...body, lines: [{ ...cut, qty: 0 }] },
      { ...body, lines: [{ ...cut, qty: 1.5 }] },
      { ...body, lines: [{ ...cut, lineId: 'x' }] },
      { ...body, lines: [{ ...cut, reason: 'x' }] },
      { ...body, status: 'closed' },
    ]) {
      expect(schema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('a close takes the version and always a reason, and no line: it ends all that is to come (P5.5)', () => {
    const schema = CloseAdministrationPurchaseOrderSchema;
    expect(schema.parse({ version: 4, reason: ' توقف المورد ' })).toEqual({
      version: 4,
      reason: 'توقف المورد',
    });
    for (const bad of [
      {},
      { version: 4 },
      { reason: 'توقف المورد' },
      { version: -1, reason: 'توقف المورد' },
      { version: 1.5, reason: 'توقف المورد' },
      { version: 4, reason: ' ' },
      { version: 4, reason: 'x'.repeat(1001) },
      { version: 4, reason: 'توقف المورد', lines: [{ lineId: oid(1), qty: 2 }] },
      { version: 4, reason: 'توقف المورد', status: 'closed' },
    ]) {
      expect(schema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('an issue takes the version alone, and a print nothing: it raises none (P4.6)', () => {
    expect(IssueAdministrationPurchaseOrderSchema.parse({ version: 3 })).toEqual({ version: 3 });
    for (const body of [{}, { version: -1 }, { version: 3, issuedAt: '2026-12-20' }]) {
      expect(
        IssueAdministrationPurchaseOrderSchema.safeParse(body).success,
        JSON.stringify(body),
      ).toBe(false);
    }
    expect(PrintAdministrationPurchaseOrderSchema.parse({})).toEqual({});
    for (const body of [{ version: 3 }, { paper: 'purchaseOrder' }, { copies: 2 }]) {
      expect(
        PrintAdministrationPurchaseOrderSchema.safeParse(body).success,
        JSON.stringify(body),
      ).toBe(false);
    }
    expect([...ADMINISTRATION_PURCHASE_ORDER_PRINT_PROBLEMS]).toEqual(['notAvailable']);
  });

  it('its signed copy goes up and is withdrawn as the RFQ’s does', () => {
    expect(AdministrationPurchaseOrderSignedCopyVersionSchema).toBe(
      AdministrationRfqSignedCopyVersionSchema,
    );
  });

  it('a decision is the platform’s with the version read, and changes no quantity', () => {
    const decision = { version: 2, decision: 'rejected', comment: 'السعر أعلى من السوق' };
    expect(DecideAdministrationPurchaseOrderSchema.parse(decision)).toEqual(decision);
    expect(
      DecideAdministrationPurchaseOrderSchema.parse({ version: 0, decision: 'approved' }),
    ).toEqual({ version: 0, decision: 'approved', comment: null });
    for (const body of [
      { decision: 'approved' },
      { version: 2 },
      { version: 2, decision: 'returned' },
      { ...decision, comment: 'x'.repeat(1001) },
      // An approver who wants another order returns this one.
      { ...decision, cuts: [] },
      { ...decision, lines: [] },
    ]) {
      expect(
        DecideAdministrationPurchaseOrderSchema.safeParse(body).success,
        JSON.stringify(body),
      ).toBe(false);
    }
  });

  it('a return always says why', () => {
    expect(
      ReturnAdministrationPurchaseOrderSchema.parse({ version: 2, reason: ' راجع الكميات ' }),
    ).toEqual({ version: 2, reason: 'راجع الكميات' });
    for (const body of [
      { version: 2 },
      { reason: 'راجع الكميات' },
      { version: 2, reason: ' ' },
      { version: 2, reason: 'x'.repeat(1001) },
      { version: 2, reason: 'راجع الكميات', status: 'draft' },
    ]) {
      expect(
        ReturnAdministrationPurchaseOrderSchema.safeParse(body).success,
        JSON.stringify(body),
      ).toBe(false);
    }
  });

  it('what awaits a decision is paged, and takes no filter and no sort', () => {
    const schema = ListAdministrationPurchaseOrdersAwaitingDecisionQuerySchema;
    expect(schema.parse({})).toEqual({ page: 1, pageSize: 25 });
    expect(schema.parse({ page: '2', pageSize: '5' })).toEqual({ page: 2, pageSize: 5 });
    for (const bad of [{ status: 'draft' }, { sortBy: 'submittedAt' }, { branchId: oid(1) }]) {
      expect(schema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('the register filters by status, what arrived, supplier, award, request, days and search, and takes no sort', () => {
    expect(ListAdministrationPurchaseOrdersQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 25,
    });
    const query = {
      supplierId: oid(3),
      rfqId: oid(1),
      purchaseRequestId: oid(100),
      from: '2026-12-01',
      to: '2026-12-31',
    };
    expect(
      ListAdministrationPurchaseOrdersQuerySchema.parse({
        ...query,
        status: 'draft,issued',
        receiptStatus: 'notReceived,partiallyReceived',
        search: ' النور ',
      }),
    ).toEqual({
      ...query,
      page: 1,
      pageSize: 25,
      status: ['draft', 'issued'],
      receiptStatus: ['notReceived', 'partiallyReceived'],
      search: 'النور',
    });
    expect(
      ListAdministrationPurchaseOrdersQuerySchema.parse({ receiptStatus: 'fullyReceived' })
        .receiptStatus,
    ).toEqual(['fullyReceived']);
    for (const bad of [
      { status: 'evaluating' },
      { receiptStatus: 'issued' },
      { receiptStatus: 'notReceived,ordered' },
      { supplierId: 'x' },
      { from: '2026-02-30' },
      { to: '9999-12-31' },
      { sortBy: 'number' },
      { branchId: oid(1) },
      { pageSize: '101' },
      { search: 'x'.repeat(201) },
    ]) {
      expect(
        ListAdministrationPurchaseOrdersQuerySchema.safeParse(bad).success,
        JSON.stringify(bad),
      ).toBe(false);
    }
  });

  it('the register’s file takes the register’s filters, and no page: it holds every order they find (P4.7)', () => {
    const schema = ExportAdministrationPurchaseOrdersQuerySchema;
    const filters = {
      supplierId: oid(3),
      rfqId: oid(1),
      purchaseRequestId: oid(100),
      from: '2026-12-01',
      to: '2026-12-31',
      search: 'النور',
    };
    expect(schema.parse({})).toEqual({});
    expect(
      schema.parse({ ...filters, status: 'draft,issued', receiptStatus: 'partiallyReceived' }),
    ).toEqual({ ...filters, status: ['draft', 'issued'], receiptStatus: ['partiallyReceived'] });
    const listed = ListAdministrationPurchaseOrdersQuerySchema.shape;
    expect([...Object.keys(schema.shape), 'page', 'pageSize'].sort()).toEqual(
      Object.keys(listed).sort(),
    );
    for (const bad of [{ page: '1' }, { pageSize: '25' }, { status: 'x' }, { branchId: oid(1) }]) {
      expect(schema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('an award is read by its RFQ, and for the draft being edited', () => {
    const query = { rfqId: oid(1), purchaseOrderId: oid(2) };
    expect(AdministrationPurchaseOrderAwardQuerySchema.parse(query)).toEqual(query);
    expect(AdministrationPurchaseOrderAwardQuerySchema.parse({ rfqId: oid(1) })).toEqual({
      rfqId: oid(1),
    });
    for (const bad of [{}, { purchaseOrderId: oid(2) }, { ...query, quotationId: oid(3) }]) {
      expect(
        AdministrationPurchaseOrderAwardQuerySchema.safeParse(bad).success,
        JSON.stringify(bad),
      ).toBe(false);
    }
  });
});

describe('orderTotals: the one sum an order is judged by and its form shows (phase-4 §6.2)', () => {
  const MAX = MONEY_MAX_AMOUNT * 100;
  const totals = (
    lines: [qty: number, unitPriceMinor: number][],
    adjustmentMinor = 0,
    taxMinor = 0,
  ) =>
    orderTotals({
      lines: lines.map(([qty, unitPriceMinor]) => ({ qty, unitPriceMinor })),
      adjustmentMinor,
      taxMinor,
    });

  it('sums the lines alone into the net total, and all of it into what the supplier is paid', () => {
    expect(
      totals(
        [
          [3, 3333],
          [2, 5000],
        ],
        -500,
        2800,
      ),
    ).toEqual({ lineTotalsMinor: [9999, 10000], netTotalMinor: 19999, finalTotalMinor: 22299 });
    expect(totals([])).toEqual({ lineTotalsMinor: [], netTotalMinor: 0, finalTotalMinor: 0 });
    expect(totals([[1, 100]], -300).finalTotalMinor, 'the server refuses it').toBe(-200);
  });

  it('answers null for each figure out of range, and never throws', () => {
    expect(
      totals([
        [2, 100],
        [2, MAX],
      ]),
    ).toEqual({ lineTotalsMinor: [200, null], netTotalMinor: null, finalTotalMinor: null });
    expect(totals([[1, MAX]], 0, 1)).toEqual({
      lineTotalsMinor: [MAX],
      netTotalMinor: MAX,
      finalTotalMinor: null,
    });
    // A discount brings the sum back in range, and the net total stays out of it.
    const above = totals(
      [
        [1, MAX],
        [1, 100],
      ],
      -100,
    );
    expect(above).toEqual({
      lineTotalsMinor: [MAX, 100],
      netTotalMinor: null,
      finalTotalMinor: null,
    });
  });
});
