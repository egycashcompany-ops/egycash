// The master codes (design §2.8, §19.7; OD-05 A): «ITM-00001» and «SUP-00001» format and parse,
// one spelling per number, each prefix naming its own master, and no number a counter never hands
// out — 0, a negative, a fraction, an overflow — makes or reads a code (the
// `consumable-number.spec.ts` shape). The yearly document numbers (§2.8; OD-57 A, OD-58 A),
// «PR-2026-000001», on the same rules, with a four-digit year. And the people the module names
// (§7.8): a search with no status, since only the employed are offered, an id parameter, and the
// document that asks. And
// what every document shares (P2.2): its lines' cap and the locks its lines put on an item. And
// from P2.3 why a document may not go to its chain, its events and its notices; from P2.6 the
// request files' category; from P2.4 the pairs that keep a person off a decision, the approval's and
// the rejection's events and the requester's and the stuck notices; from P2.5 the cancel's event
// and notice; from P4.5 a purchase order's four events; from P5.3b a stock adjustment's four, and an
// item's, taken down to its minimum; from P5.5 the close of an order and of a request; from P5.7b a
// supplier return's; from P6.2 a material request's four.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES,
  ADMINISTRATION_PURCHASE_REQUEST_ORDER_STATUSES,
} from './administration-procurement.js';
import {
  ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES,
  ADMINISTRATION_STOCK_DOCUMENT_KINDS,
  ADMINISTRATION_SUPPLIER_RETURN_REASONS,
} from './administration-warehouses.js';
import {
  ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS,
  ADMINISTRATION_DOCUMENT_DIGITS,
  ADMINISTRATION_DELIVERY_DOCUMENT_FILE_CATEGORY,
  ADMINISTRATION_DELIVERY_DOCUMENT_MAX_MB,
  ADMINISTRATION_DELIVERY_DOCUMENT_MIMES,
  ADMINISTRATION_DOCUMENT_KINDS,
  ADMINISTRATION_DOCUMENT_PREFIXES,
  ADMINISTRATION_MASTER_CODE_DIGITS,
  ADMINISTRATION_MASTER_CODE_PREFIXES,
  ADMINISTRATION_ITEM_UNIT_LOCKS,
  ADMINISTRATION_MASTER_KINDS,
  ADMINISTRATION_MAX_DOCUMENT_LINES,
  ADMINISTRATION_EVIDENCE_FILE_CATEGORY,
  ADMINISTRATION_EVIDENCE_MAX_MB,
  ADMINISTRATION_EVIDENCE_MIMES,
  ADMINISTRATION_MAX_LIST_ATTACHMENTS,
  ADMINISTRATION_PEOPLE_DOCUMENTS,
  ADMINISTRATION_PERSON_STATUSES,
  ADMINISTRATION_REQUEST_ATTACHMENTS_FILE_CATEGORY,
  ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB,
  ADMINISTRATION_REQUEST_ATTACHMENT_MIMES,
  ADMINISTRATION_SEPARATION_OF_DUTIES_PAIRS,
  ADMINISTRATION_SIGNATORY_ROLES,
  AdministrationEvents,
  AdministrationGoodsReceiptPostedPayloadV1,
  AdministrationItemBelowMinPayloadV1,
  AdministrationMaterialRequestApprovedPayloadV1,
  AdministrationMaterialRequestCancelledPayloadV1,
  AdministrationMaterialRequestClosedPayloadV1,
  AdministrationMaterialRequestRejectedPayloadV1,
  AdministrationMaterialRequestSubmittedPayloadV1,
  AdministrationPersonIdParamSchema,
  AdministrationPersonQuerySchema,
  AdministrationPurchaseOrderApprovedPayloadV1,
  AdministrationPurchaseOrderCancelledPayloadV1,
  AdministrationPurchaseOrderClosedPayloadV1,
  AdministrationPurchaseOrderIssuedPayloadV1,
  AdministrationPurchaseOrderRejectedPayloadV1,
  AdministrationPurchaseOrderSubmittedPayloadV1,
  AdministrationPurchaseRequestApprovedPayloadV1,
  AdministrationPurchaseRequestCancelledPayloadV1,
  AdministrationPurchaseRequestClosedPayloadV1,
  AdministrationPurchaseRequestRejectedPayloadV1,
  AdministrationPurchaseRequestSubmittedPayloadV1,
  AdministrationRfqCancelledPayloadV1,
  AdministrationRfqAwardedPayloadV1,
  AdministrationRfqIssuedPayloadV1,
  AdministrationSettingKeys,
  AdministrationStockAdjustmentCancelledPayloadV1,
  AdministrationStockAdjustmentPostedPayloadV1,
  AdministrationStockAdjustmentRejectedPayloadV1,
  AdministrationStockAdjustmentSubmittedPayloadV1,
  AdministrationStockIssuePostedPayloadV1,
  AdministrationStockReturnPostedPayloadV1,
  AdministrationSupplierReturnPostedPayloadV1,
  AdministrationTemplates,
  ListAdministrationPeopleQuerySchema,
  administrationSearch,
  formatAdministrationMasterCode,
  formatAdministrationNumber,
  parseAdministrationMasterCode,
  parseAdministrationNumber,
} from './administration.js';

describe('the master codes', () => {
  it('codes an item «ITM-00001», five digits, generated (OD-05 A)', () => {
    expect(ADMINISTRATION_MASTER_KINDS).toEqual(['item', 'supplier']);
    expect(ADMINISTRATION_MASTER_CODE_PREFIXES).toEqual({ item: 'ITM', supplier: 'SUP' });
    expect(ADMINISTRATION_MASTER_CODE_DIGITS).toBe(5);
    expect(formatAdministrationMasterCode('item', 1)).toBe('ITM-00001');
    expect(formatAdministrationMasterCode('item', 4321)).toBe('ITM-04321');
  });

  it('codes a supplier «SUP-00001», on the same rules (OD-05 A)', () => {
    expect(formatAdministrationMasterCode('supplier', 1)).toBe('SUP-00001');
    expect(formatAdministrationMasterCode('supplier', 123_456)).toBe('SUP-123456');
    expect(parseAdministrationMasterCode('SUP-00042')).toEqual({ kind: 'supplier', seq: 42 });
  });

  it('reads each prefix as its own master — a supplier code is never an item’s', () => {
    expect(parseAdministrationMasterCode('ITM-00007')?.kind).toBe('item');
    expect(parseAdministrationMasterCode('SUP-00007')?.kind).toBe('supplier');
  });

  it('grows wider past five digits rather than cutting the number', () => {
    expect(formatAdministrationMasterCode('item', 99_999)).toBe('ITM-99999');
    expect(formatAdministrationMasterCode('item', 123_456)).toBe('ITM-123456');
  });

  it.each([
    ['zero', 0],
    ['a negative', -1],
    ['a fraction', 1.5],
    ['an overflow', Number.MAX_SAFE_INTEGER + 1],
    ['not a number', Number.NaN],
    ['infinity', Number.POSITIVE_INFINITY],
  ])('refuses to format %s', (_label, seq) => {
    for (const kind of ADMINISTRATION_MASTER_KINDS) {
      expect(() => formatAdministrationMasterCode(kind, seq), kind).toThrow(RangeError);
    }
  });

  it('parses what it formats, back to the same master and number', () => {
    for (const kind of ADMINISTRATION_MASTER_KINDS) {
      for (const seq of [1, 42, 99_999, 100_000, Number.MAX_SAFE_INTEGER]) {
        const code = formatAdministrationMasterCode(kind, seq);
        expect(parseAdministrationMasterCode(code), code).toEqual({ kind, seq });
      }
    }
  });

  it.each([
    ['zero', 'ITM-00000'],
    ['a negative', 'ITM--0001'],
    ['a fraction', 'ITM-00001.5'],
    ['an overflow', 'ITM-99999999999999999999'],
    ['too few digits', 'ITM-1'],
    ['a padding the formatter never writes', 'ITM-000001'],
    ['an unknown prefix', 'ABC-00001'],
    ['lower case', 'itm-00001'],
    ['a supplier code of zero', 'SUP-00000'],
    ['a supplier padding the formatter never writes', 'SUP-000001'],
    ['a lower-case supplier prefix', 'sup-00001'],
    ['a space', 'ITM- 00001'],
    ['nothing after the dash', 'ITM-'],
    ['Arabic-Indic digits', 'ITM-٠٠٠٠١'],
    ['an empty string', ''],
  ])('reads %s as no code', (_label, code) => {
    expect(parseAdministrationMasterCode(code)).toBeNull();
  });
});

describe('the yearly document numbers', () => {
  it('numbers a purchase request «PR-2026-000001»: its year, then six digits (OD-58 A)', () => {
    expect(ADMINISTRATION_DOCUMENT_KINDS).toEqual([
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
    ]);
    expect(ADMINISTRATION_DOCUMENT_PREFIXES).toEqual({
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
    });
    expect(ADMINISTRATION_DOCUMENT_DIGITS).toBe(6);
    expect(formatAdministrationNumber('purchaseRequest', 2026, 1)).toBe('PR-2026-000001');
    expect(formatAdministrationNumber('purchaseRequest', 2027, 4321)).toBe('PR-2027-004321');
    expect(parseAdministrationNumber('PR-2026-000001')).toEqual({
      kind: 'purchaseRequest',
      year: 2026,
      seq: 1,
    });
  });

  it('numbers an RFQ «RFQ-2026-000001», and reads it as an RFQ (P3.2)', () => {
    expect(formatAdministrationNumber('rfq', 2026, 1)).toBe('RFQ-2026-000001');
    expect(parseAdministrationNumber('RFQ-2026-000001')).toEqual({
      kind: 'rfq',
      year: 2026,
      seq: 1,
    });
  });

  it('numbers a purchase order «PO-2026-000001», and reads it as an order (P4.4)', () => {
    expect(formatAdministrationNumber('purchaseOrder', 2026, 1)).toBe('PO-2026-000001');
    expect(parseAdministrationNumber('PO-2026-000001')).toEqual({
      kind: 'purchaseOrder',
      year: 2026,
      seq: 1,
    });
  });

  it('numbers a stock adjustment «ADJ-2026-000001», and reads it as one (P5.3a)', () => {
    expect(formatAdministrationNumber('stockAdjustment', 2026, 1)).toBe('ADJ-2026-000001');
    expect(parseAdministrationNumber('ADJ-2026-000001')).toEqual({
      kind: 'stockAdjustment',
      year: 2026,
      seq: 1,
    });
  });

  it('numbers an opening balance «OB-2026-000001», and reads it as one (P5.4)', () => {
    expect(formatAdministrationNumber('openingBalance', 2026, 1)).toBe('OB-2026-000001');
    expect(parseAdministrationNumber('OB-2026-000001')).toEqual({
      kind: 'openingBalance',
      year: 2026,
      seq: 1,
    });
  });

  it('numbers a goods receipt «GRN-2026-000001», and reads it as one (P5.6)', () => {
    expect(formatAdministrationNumber('goodsReceipt', 2026, 1)).toBe('GRN-2026-000001');
    expect(parseAdministrationNumber('GRN-2026-000001')).toEqual({
      kind: 'goodsReceipt',
      year: 2026,
      seq: 1,
    });
  });

  it('numbers a supplier return «SRN-2026-000001», and reads it as one (P5.7)', () => {
    expect(formatAdministrationNumber('supplierReturn', 2026, 1)).toBe('SRN-2026-000001');
    expect(parseAdministrationNumber('SRN-2026-000001')).toEqual({
      kind: 'supplierReturn',
      year: 2026,
      seq: 1,
    });
  });

  it('numbers a material request «MR-2026-000001», and reads it as one (P6.1)', () => {
    expect(formatAdministrationNumber('materialRequest', 2026, 1)).toBe('MR-2026-000001');
    expect(parseAdministrationNumber('MR-2026-000001')).toEqual({
      kind: 'materialRequest',
      year: 2026,
      seq: 1,
    });
  });

  it('numbers a stock issue «ISS-2026-000001», and reads it as one (P6.3)', () => {
    expect(formatAdministrationNumber('stockIssue', 2026, 1)).toBe('ISS-2026-000001');
    expect(parseAdministrationNumber('ISS-2026-000001')).toEqual({
      kind: 'stockIssue',
      year: 2026,
      seq: 1,
    });
  });

  it('numbers a stock return «RTN-2026-000001», and reads it as one (P6.4a)', () => {
    expect(formatAdministrationNumber('stockReturn', 2026, 1)).toBe('RTN-2026-000001');
    expect(parseAdministrationNumber('RTN-2026-000001')).toEqual({
      kind: 'stockReturn',
      year: 2026,
      seq: 1,
    });
  });

  it('grows wider past six digits rather than cutting the number', () => {
    expect(formatAdministrationNumber('purchaseRequest', 2026, 999_999)).toBe('PR-2026-999999');
    expect(formatAdministrationNumber('purchaseRequest', 2026, 1_234_567)).toBe('PR-2026-1234567');
    expect(parseAdministrationNumber('PR-2026-1234567')).toEqual({
      kind: 'purchaseRequest',
      year: 2026,
      seq: 1_234_567,
    });
  });

  it.each([
    ['zero', 0],
    ['a negative', -1],
    ['a fraction', 1.5],
    ['an overflow', Number.MAX_SAFE_INTEGER + 1],
    ['not a number', Number.NaN],
    ['infinity', Number.POSITIVE_INFINITY],
  ])('refuses to format %s as the sequence', (_label, seq) => {
    expect(() => formatAdministrationNumber('purchaseRequest', 2026, seq)).toThrow(RangeError);
  });

  it.each([
    ['three digits', 999],
    ['five digits', 10_000],
    ['zero', 0],
    ['a negative', -2026],
    ['a fraction', 2026.5],
    ['not a number', Number.NaN],
  ])('refuses to format a year of %s — `{YYYY}` is four digits', (_label, year) => {
    expect(() => formatAdministrationNumber('purchaseRequest', year, 1)).toThrow(RangeError);
  });

  it('parses what it formats, back to the same document, year and number', () => {
    for (const kind of ADMINISTRATION_DOCUMENT_KINDS) {
      for (const year of [1000, 2026, 2027, 9999]) {
        for (const seq of [1, 42, 999_999, 1_000_000, Number.MAX_SAFE_INTEGER]) {
          const number = formatAdministrationNumber(kind, year, seq);
          expect(parseAdministrationNumber(number), number).toEqual({ kind, year, seq });
        }
      }
    }
  });

  it.each([
    ['zero', 'PR-2026-000000'],
    ['a negative', 'PR-2026--00001'],
    ['a fraction', 'PR-2026-000001.5'],
    ['an overflow', 'PR-2026-99999999999999999999'],
    ['too few digits', 'PR-2026-1'],
    ['a padding the formatter never writes', 'PR-2026-0000001'],
    ['a two-digit year', 'PR-26-000001'],
    ['a five-digit year', 'PR-20260-000001'],
    ['a year padded from three digits', 'PR-0999-000001'],
    ['no year', 'PR-000001'],
    ['an unknown prefix', 'XX-2026-000001'],
    ['a master code’s prefix', 'ITM-2026-000001'],
    ['lower case', 'pr-2026-000001'],
    ['a space', 'PR-2026- 000001'],
    ['nothing after the year', 'PR-2026-'],
    ['Arabic-Indic digits', 'PR-٢٠٢٦-٠٠٠٠٠١'],
    ['an empty string', ''],
  ])('reads %s as no number', (_label, value) => {
    expect(parseAdministrationNumber(value)).toBeNull();
  });

  it('never reads a master code as a number, nor a number as a master code', () => {
    expect(parseAdministrationNumber('ITM-00001')).toBeNull();
    expect(parseAdministrationNumber('SUP-00001')).toBeNull();
    expect(parseAdministrationMasterCode('PR-2026-000001')).toBeNull();
  });
});

describe('the people the module names (§7.8)', () => {
  const oid = (n: number): string => n.toString(16).padStart(24, '0');

  it('reads HR’s five employment statuses, `exited` among them', () => {
    expect(ADMINISTRATION_PERSON_STATUSES).toEqual([
      'probation',
      'active',
      'onLeave',
      'suspended',
      'exited',
    ]);
  });

  it('searches by the code or the name, by name first, a page at a time', () => {
    expect(
      ListAdministrationPeopleQuerySchema.parse({ search: ' أحمد ', branchId: oid(1) }),
    ).toEqual({
      search: 'أحمد',
      branchId: oid(1),
      for: 'warehouse',
      page: 1,
      pageSize: 25,
      sortBy: 'name',
      sortDir: 'asc',
    });
    expect(
      ListAdministrationPeopleQuerySchema.parse({ sortBy: 'code', sortDir: 'desc' }),
    ).toMatchObject({ sortBy: 'code', sortDir: 'desc' });
  });

  it('is asked for the document that names the person: a warehouse unless it says another (P6.3, P6.4a)', () => {
    expect(ADMINISTRATION_PEOPLE_DOCUMENTS).toEqual(['warehouse', 'stockIssue', 'stockReturn']);
    for (const schema of [ListAdministrationPeopleQuerySchema, AdministrationPersonQuerySchema]) {
      expect(schema.parse({}).for).toBe('warehouse');
      expect(schema.parse({ for: 'stockIssue' }).for).toBe('stockIssue');
      expect(schema.parse({ for: 'stockReturn' }).for).toBe('stockReturn');
      expect(schema.safeParse({ for: 'materialRequest' }).success).toBe(false);
    }
    // One person is asked by that alone.
    expect(AdministrationPersonQuerySchema.safeParse({ search: 'أحمد' }).success).toBe(false);
  });

  it.each([
    ['a status — only the employed are offered to a new reference', { status: 'all' }],
    ['a sort the directory cannot give', { sortBy: 'hiredAt' }],
    ['a branch that is not an id', { branchId: 'cairo' }],
    ['a page past 100', { pageSize: 101 }],
  ])('refuses %s', (_label, query) => {
    expect(ListAdministrationPeopleQuerySchema.safeParse(query).success).toBe(false);
  });

  it('names one person by an id, and nothing else', () => {
    expect(AdministrationPersonIdParamSchema.parse({ employeeId: oid(7) })).toEqual({
      employeeId: oid(7),
    });
    expect(AdministrationPersonIdParamSchema.safeParse({ employeeId: 'E-001' }).success).toBe(
      false,
    );
    expect(
      AdministrationPersonIdParamSchema.safeParse({ employeeId: oid(7), extra: 1 }).success,
    ).toBe(false);
  });
});

describe('the search of the module’s lists (§19.4)', () => {
  const read = (typed: string, max = 200): string | undefined =>
    administrationSearch(max).parse(typed);
  /** Every control character of Unicode, and the two separators MongoDB refuses in a pattern. */
  const BROKEN = [
    ...Array.from({ length: 0x20 }, (_, code) => code),
    ...Array.from({ length: 0x21 }, (_, at) => 0x7f + at),
    ...[0x2028, 0x2029],
  ].map((code) => String.fromCharCode(code));

  it('reads each control character and line separator as a space', () => {
    for (const broken of BROKEN) {
      const code = broken.charCodeAt(0).toString(16);
      expect(read(`قلم${broken}أزرق`), code).toBe('قلم أزرق');
      expect(read(`${broken}قلم${broken}`), code).toBe('قلم');
      expect(read(broken), `${code} alone is no search`).toBe('');
    }
  });

  it('reads a run of them as one space, and one of nothing else as no search', () => {
    expect(read(BROKEN.join(''))).toBe('');
    expect(read(`قلم${BROKEN.join('')}أزرق`)).toBe('قلم أزرق');
    expect(read(` \u0000 \u2028 `)).toBe('');
    // Two runs are two spaces: what a person typed between them stays.
    expect(read('PR\u0000-\u20292026')).toBe('PR - 2026');
  });

  it('keeps every other character as it was typed', () => {
    // Harakat and tatweel, a joiner and a direction mark, a hard space, a pattern's own signs, an emoji.
    for (const typed of [
      'قَلَمـ أزرق',
      'می\u200cخواهم\u200f',
      'قلم\u00a0أزرق',
      '100% (A.4)*',
      '\u{1f58a}',
    ]) {
      expect(read(typed)).toBe(typed);
    }
    expect(read('  قلم  أزرق  ')).toBe('قلم  أزرق');
  });

  it.each([200, 100])('counts its %i after that, in the characters that are left', (max) => {
    const full = 'أ'.repeat(max);
    expect(read(full, max)).toBe(full);
    expect(read(`\u0000${full}\u2028`, max)).toBe(full);
    const half = 'أ'.repeat(max / 2);
    // A run is one character however long it was.
    expect(read(`${half}\u0000\u0000\u2028${half.slice(1)}`, max)).toHaveLength(max);
    for (const over of [`${full}أ`, `${half}\u0000\u0000${half}`]) {
      expect(administrationSearch(max).safeParse(over).success).toBe(false);
    }
  });

  it('may be left out, and is one text', () => {
    expect(administrationSearch(200).parse(undefined)).toBeUndefined();
    for (const wrong of [null, 7, ['قلم', 'ورق']]) {
      expect(administrationSearch(200).safeParse(wrong).success).toBe(false);
    }
  });
});

describe('the typed attachment list (§11.4)', () => {
  it('holds at most 20 entries, the one bound every list B keeps', () => {
    expect(ADMINISTRATION_MAX_LIST_ATTACHMENTS).toBe(20);
  });
});

// The request files' category (design §11.2; OD-76 formats (i), P2.6): its own key, PDF and images,
// 10 MB — the limit a requester meets, below the upload's own cap.
describe('the request attachments’ category (P2.6)', () => {
  it('files under one key of its own: PDF and images, 10 MB', () => {
    expect(ADMINISTRATION_REQUEST_ATTACHMENTS_FILE_CATEGORY).toBe(
      'administration-request-attachments',
    );
    // The platform's key pattern (`CreateFileCategorySchema`), so the seed's ensure accepts it.
    expect(ADMINISTRATION_REQUEST_ATTACHMENTS_FILE_CATEGORY).toMatch(/^[a-z][a-z0-9-]{1,49}$/);
    expect([...ADMINISTRATION_REQUEST_ATTACHMENT_MIMES]).toEqual([
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
    ]);
    expect(ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB).toBe(10);
  });

  it('keeps the evidence of what puts stock right in a category of its own, under the same rules (P5.3a)', () => {
    expect(ADMINISTRATION_EVIDENCE_FILE_CATEGORY).toBe('administration-evidence');
    expect([...ADMINISTRATION_EVIDENCE_MIMES]).toEqual([
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
    ]);
    expect(ADMINISTRATION_EVIDENCE_MAX_MB).toBe(10);
  });

  it('keeps what came with a delivery in a third, under the same rules (P5.6)', () => {
    expect(ADMINISTRATION_DELIVERY_DOCUMENT_FILE_CATEGORY).toBe(
      'administration-delivery-documents',
    );
    expect(ADMINISTRATION_DELIVERY_DOCUMENT_FILE_CATEGORY).toMatch(/^[a-z][a-z0-9-]{1,49}$/);
    expect([...ADMINISTRATION_DELIVERY_DOCUMENT_MIMES]).toEqual([
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
    ]);
    expect(ADMINISTRATION_DELIVERY_DOCUMENT_MAX_MB).toBe(10);
  });
});

describe('what every document shares (P2.2)', () => {
  it('caps a document at 100 lines, Fleet’s supply contract’s bound (design §2.1, Lines)', () => {
    expect(ADMINISTRATION_MAX_DOCUMENT_LINES).toBe(100);
  });

  it('names what locks an item’s unit: the line of a purchase request, an RFQ, an order or a material request, and a stock movement', () => {
    // The detail codes of ADMINISTRATION_ITEM_UNIT_LOCKED, read in this order by the item edit. The
    // documents that move stock are answered for by the movement each of them writes (P5.2).
    expect([...ADMINISTRATION_ITEM_UNIT_LOCKS]).toEqual([
      'purchaseRequestLine',
      'rfqLine',
      'purchaseOrderLine',
      'materialRequestLine',
      'stockMovement',
    ]);
  });
});

describe('the approval chain, its events and its notices (P2.3)', () => {
  const oid = (n: number): string => n.toString(16).padStart(24, '0');

  it('names the three reasons a submission finds nobody to decide it (OD-19 A)', () => {
    // ADMINISTRATION_APPROVAL_CHAIN_MISSING's detail codes, which the web words one by one.
    expect([...ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS]).toEqual([
      'noChain',
      'unstaffed',
      'noEligibleApprover',
    ]);
  });

  it('declares a purchase request’s five events, an RFQ’s three, an order’s six, a stock adjustment’s four, a supplier return’s one, a goods receipt’s one, an item’s one, a material request’s five, a stock issue’s one and a stock return’s one — each name lands with its act (design §8.1)', () => {
    expect(AdministrationEvents).toEqual({
      PurchaseRequestSubmitted: 'administration.purchaseRequest.submitted',
      PurchaseRequestApproved: 'administration.purchaseRequest.approved',
      PurchaseRequestRejected: 'administration.purchaseRequest.rejected',
      // P2.5.
      PurchaseRequestCancelled: 'administration.purchaseRequest.cancelled',
      // P5.5.
      PurchaseRequestClosed: 'administration.purchaseRequest.closed',
      // P3.3.
      RfqIssued: 'administration.rfq.issued',
      // P3.6.
      RfqAwarded: 'administration.rfq.awarded',
      RfqCancelled: 'administration.rfq.cancelled',
      // P4.5b, then P4.5a.
      PurchaseOrderSubmitted: 'administration.purchaseOrder.submitted',
      PurchaseOrderApproved: 'administration.purchaseOrder.approved',
      PurchaseOrderRejected: 'administration.purchaseOrder.rejected',
      // P4.6.
      PurchaseOrderIssued: 'administration.purchaseOrder.issued',
      PurchaseOrderCancelled: 'administration.purchaseOrder.cancelled',
      // P5.5.
      PurchaseOrderClosed: 'administration.purchaseOrder.closed',
      // P5.3b.
      StockAdjustmentSubmitted: 'administration.stockAdjustment.submitted',
      StockAdjustmentPosted: 'administration.stockAdjustment.posted',
      StockAdjustmentRejected: 'administration.stockAdjustment.rejected',
      StockAdjustmentCancelled: 'administration.stockAdjustment.cancelled',
      // P5.7b.
      SupplierReturnPosted: 'administration.supplierReturn.posted',
      // P5.8.
      GoodsReceiptPosted: 'administration.goodsReceipt.posted',
      ItemBelowMin: 'administration.item.belowMin',
      // P6.2.
      MaterialRequestSubmitted: 'administration.materialRequest.submitted',
      MaterialRequestApproved: 'administration.materialRequest.approved',
      MaterialRequestRejected: 'administration.materialRequest.rejected',
      MaterialRequestCancelled: 'administration.materialRequest.cancelled',
      // P6.5a.
      MaterialRequestClosed: 'administration.materialRequest.closed',
      StockIssuePosted: 'administration.stockIssue.posted',
      // P6.4b.
      StockReturnPosted: 'administration.stockReturn.posted',
    });
  });

  it('carries ids, the number, the scope, a count and the requester’s ids — no name, no amount', () => {
    const payload = {
      purchaseRequestId: oid(1),
      number: 'PR-2026-000001',
      branchId: oid(2),
      lineCount: 3,
      departmentId: oid(3),
      requesterUserId: oid(4),
      requesterEmployeeId: oid(5),
    };
    expect(AdministrationPurchaseRequestSubmittedPayloadV1.parse(payload)).toEqual(payload);
    expect(Object.keys(AdministrationPurchaseRequestSubmittedPayloadV1.shape).sort()).toEqual(
      Object.keys(payload).sort(),
    );
    // A plain object: a consumer reads it tolerantly, so a later field is additive (design §8.1).
    expect(
      AdministrationPurchaseRequestSubmittedPayloadV1.safeParse({ ...payload, status: 'x' })
        .success,
    ).toBe(true);
    for (const missing of ['number', 'branchId', 'requesterEmployeeId'] as const) {
      const rest: Record<string, unknown> = { ...payload };
      delete rest[missing];
      expect(AdministrationPurchaseRequestSubmittedPayloadV1.safeParse(rest).success, missing).toBe(
        false,
      );
    }
  });

  it('keys every notice under the module, one key per notice (phase-2 §11.1; phase-3 §11; phase-5 §11.1; phase-6 §11.1)', () => {
    expect(AdministrationTemplates).toEqual({
      PurchaseRequestAwaitingDecision: 'administration.purchaseRequest.awaitingDecision',
      // P2.7: the daily sweep's reminder.
      PurchaseRequestReminder: 'administration.purchaseRequest.reminder',
      // P2.4: the requester's three, and the stuck notice.
      PurchaseRequestApproved: 'administration.purchaseRequest.approved',
      PurchaseRequestRejected: 'administration.purchaseRequest.rejected',
      PurchaseRequestReturned: 'administration.purchaseRequest.returned',
      PurchaseRequestStuck: 'administration.purchaseRequest.stuck',
      // P2.5: the cancel's.
      PurchaseRequestCancelled: 'administration.purchaseRequest.cancelled',
      // P3.8: the RFQ's two, the close of bidding's and its daily sweep's.
      RfqAwaitingAward: 'administration.rfq.awaitingAward',
      RfqBiddingDue: 'administration.rfq.biddingDue',
      // P4.8: the purchase order's seven, and what an award and an order tell of the documents before.
      PurchaseOrderAwaitingDecision: 'administration.purchaseOrder.awaitingDecision',
      PurchaseOrderReminder: 'administration.purchaseOrder.reminder',
      PurchaseOrderStuck: 'administration.purchaseOrder.stuck',
      PurchaseOrderApproved: 'administration.purchaseOrder.approved',
      PurchaseOrderRejected: 'administration.purchaseOrder.rejected',
      PurchaseOrderReturned: 'administration.purchaseOrder.returned',
      PurchaseOrderCancelled: 'administration.purchaseOrder.cancelled',
      RfqAwaitingOrder: 'administration.rfq.awaitingOrder',
      PurchaseRequestOrdered: 'administration.purchaseRequest.ordered',
      PurchaseRequestOrderCancelled: 'administration.purchaseRequest.orderCancelled',
      PurchaseRequestRemainderCancelled: 'administration.purchaseRequest.remainderCancelled',
      // P5.11a: the stock adjustment's seven, an order's in its own words.
      StockAdjustmentAwaitingDecision: 'administration.stockAdjustment.awaitingDecision',
      StockAdjustmentReminder: 'administration.stockAdjustment.reminder',
      StockAdjustmentStuck: 'administration.stockAdjustment.stuck',
      StockAdjustmentApproved: 'administration.stockAdjustment.approved',
      StockAdjustmentRejected: 'administration.stockAdjustment.rejected',
      StockAdjustmentReturned: 'administration.stockAdjustment.returned',
      StockAdjustmentCancelled: 'administration.stockAdjustment.cancelled',
      // P5.11b: what the deliveries of an order tell its buyer, its stores' keepers and its requesters.
      PurchaseOrderGoodsReceived: 'administration.purchaseOrder.goodsReceived',
      PurchaseOrderGoodsReturned: 'administration.purchaseOrder.goodsReturned',
      PurchaseOrderDeliveryLate: 'administration.purchaseOrder.deliveryLate',
      DeliveryDueLate: 'administration.deliveryDue.late',
      PurchaseRequestGoodsReceived: 'administration.purchaseRequest.goodsReceived',
      PurchaseRequestDeliveryEnded: 'administration.purchaseRequest.deliveryEnded',
      // P6.2: the material request's seven, and what its requester is told when somebody else ends it.
      MaterialRequestAwaitingDecision: 'administration.materialRequest.awaitingDecision',
      MaterialRequestReminder: 'administration.materialRequest.reminder',
      MaterialRequestStuck: 'administration.materialRequest.stuck',
      MaterialRequestApproved: 'administration.materialRequest.approved',
      MaterialRequestRejected: 'administration.materialRequest.rejected',
      MaterialRequestReturned: 'administration.materialRequest.returned',
      MaterialRequestCancelled: 'administration.materialRequest.cancelled',
      MaterialRequestUnissuedCancelled: 'administration.materialRequest.unissuedCancelled',
      // P6.3: whoever gives goods out of its store.
      MaterialRequestReadyToIssue: 'administration.materialRequest.readyToIssue',
      // P6.5a.
      MaterialRequestIssued: 'administration.materialRequest.issued',
    });
  });
});

describe('the decision (P2.4)', () => {
  const oid = (n: number): string => n.toString(16).padStart(24, '0');
  const submitted = {
    purchaseRequestId: oid(1),
    number: 'PR-2026-000001',
    branchId: oid(2),
    lineCount: 3,
    departmentId: oid(3),
    requesterUserId: oid(4),
    requesterEmployeeId: oid(5),
  };

  it('names the pairs that keep a person off a decision: A1, B1 and, of an order, B3 (OD-21 B); and those that keep one off a posting: OB1, of an opening balance (P5.4), and A2, of an order’s goods receipt (P5.8)', () => {
    // ADMINISTRATION_SEPARATION_OF_DUTIES's detail codes, on the field 'actor'.
    expect([...ADMINISTRATION_SEPARATION_OF_DUTIES_PAIRS]).toEqual(['A1', 'B1', 'B3', 'OB1', 'A2']);
  });

  it.each([
    ['approved', AdministrationPurchaseRequestApprovedPayloadV1],
    ['rejected', AdministrationPurchaseRequestRejectedPayloadV1],
  ] as const)(
    'the %s event carries the submission’s facts and the status it reached — that status alone',
    (status, schema) => {
      expect(schema.parse({ ...submitted, status })).toEqual({ ...submitted, status });
      expect(Object.keys(schema.shape).sort()).toEqual(
        [...Object.keys(submitted), 'status'].sort(),
      );
      // Each event names its own outcome: the other one, or none, does not parse.
      const other = status === 'approved' ? 'rejected' : 'approved';
      expect(schema.safeParse({ ...submitted, status: other }).success).toBe(false);
      expect(schema.safeParse(submitted).success).toBe(false);
    },
  );
});

describe('the cancel (P2.5)', () => {
  const oid = (n: number): string => n.toString(16).padStart(24, '0');
  const submitted = {
    purchaseRequestId: oid(1),
    number: 'PR-2026-000001',
    branchId: oid(2),
    lineCount: 3,
    departmentId: oid(3),
    requesterUserId: oid(4),
    requesterEmployeeId: oid(5),
  };

  it('the cancelled event carries the submission’s facts, the status it reached and its order status', () => {
    const payload = { ...submitted, status: 'cancelled', orderStatus: 'notOrdered' };
    expect(AdministrationPurchaseRequestCancelledPayloadV1.parse(payload)).toEqual(payload);
    expect(Object.keys(AdministrationPurchaseRequestCancelledPayloadV1.shape).sort()).toEqual(
      Object.keys(payload).sort(),
    );
    // Its own outcome alone, and an order status of the request's own three.
    for (const wrong of [
      { ...payload, status: 'approved' },
      { ...payload, orderStatus: 'ordered' },
      { ...submitted, status: 'cancelled' },
    ]) {
      expect(
        AdministrationPurchaseRequestCancelledPayloadV1.safeParse(wrong).success,
        JSON.stringify(wrong),
      ).toBe(false);
    }
  });

  it('spells the order status as the procurement contracts list it — the two cannot import each other', () => {
    expect(AdministrationPurchaseRequestCancelledPayloadV1.shape.orderStatus.options).toEqual([
      ...ADMINISTRATION_PURCHASE_REQUEST_ORDER_STATUSES,
    ]);
  });
});

describe('the close of a request and of an order (P5.5; phase-5 §10.3)', () => {
  const oid = (n: number): string => n.toString(16).padStart(24, '0');
  const keysOf = (shape: object): string[] => Object.keys(shape).sort();

  it('a request’s carries the submission’s facts, its one status and how much of it was ordered', () => {
    const facts = {
      purchaseRequestId: oid(1),
      number: 'PR-2026-000001',
      branchId: oid(2),
      lineCount: 3,
      departmentId: oid(3),
      requesterUserId: oid(4),
      requesterEmployeeId: oid(5),
    };
    const payload = { ...facts, status: 'closed', orderStatus: 'fullyOrdered' };
    const schema = AdministrationPurchaseRequestClosedPayloadV1;
    expect(schema.parse(payload)).toEqual(payload);
    expect(keysOf(schema.shape)).toEqual(keysOf(payload));
    for (const wrong of [
      { ...payload, status: 'cancelled' },
      { ...payload, orderStatus: 'ordered' },
      { ...payload, number: null },
      { ...facts, status: 'closed' },
    ]) {
      expect(schema.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
    }
    // The procurement contracts' list, which this file cannot import.
    expect(schema.shape.orderStatus.options).toEqual([
      ...ADMINISTRATION_PURCHASE_REQUEST_ORDER_STATUSES,
    ]);
  });

  it('an order’s says where its goods were to go, what arrived and whether it ended short — no reason, no amount', () => {
    const payload = {
      purchaseOrderId: oid(1),
      number: 'PO-2026-000001',
      branchId: oid(2),
      lineCount: 3,
      supplierId: oid(3),
      deliveryBranchIds: [oid(2), oid(4)],
      receiptStatus: 'fullyReceived',
      shortClosed: true,
    };
    const schema = AdministrationPurchaseOrderClosedPayloadV1;
    expect(schema.parse(payload)).toEqual(payload);
    // The goods receipt that completes an order says so with the same payload.
    expect(schema.parse({ ...payload, shortClosed: false }).shortClosed).toBe(false);
    expect(keysOf(schema.shape)).toEqual(keysOf(payload));
    for (const wrong of [
      { ...payload, number: null },
      { ...payload, receiptStatus: 'closed' },
      { ...payload, shortClosed: undefined },
      { ...payload, deliveryBranchIds: ['فرع المعادي'] },
    ]) {
      expect(schema.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
    }
    expect([...schema.shape.receiptStatus.options]).toEqual([
      ...ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES,
    ]);
  });
});

describe('an RFQ’s issue, award and cancel, and who signs its papers (P3.3, P3.6)', () => {
  const oid = (n: number): string => n.toString(16).padStart(24, '0');
  const facts = { rfqId: oid(1), number: 'RFQ-2026-000001', branchId: oid(2), lineCount: 3 };
  const keysOf = (shape: object): string[] => Object.keys(shape).sort();

  it('the issued event names the RFQ, its branch and the suppliers it invites — no name, no amount', () => {
    const payload = { ...facts, supplierIds: [oid(3), oid(4)] };
    expect(AdministrationRfqIssuedPayloadV1.parse(payload)).toEqual(payload);
    expect(keysOf(AdministrationRfqIssuedPayloadV1.shape)).toEqual(keysOf(payload));
    for (const wrong of [
      facts,
      { ...payload, number: null },
      { ...payload, supplierIds: ['شركة الدلتا للتوريدات'] },
    ]) {
      expect(AdministrationRfqIssuedPayloadV1.safeParse(wrong).success, JSON.stringify(wrong)).toBe(
        false,
      );
    }
  });

  it('the awarded event names the quotations chosen and who sent them — no name, no price, no reason', () => {
    const payload = {
      ...facts,
      quotationIds: [oid(5), oid(6)],
      supplierIds: [oid(3)],
      status: 'awarded',
    };
    expect(AdministrationRfqAwardedPayloadV1.parse(payload)).toEqual(payload);
    expect(keysOf(AdministrationRfqAwardedPayloadV1.shape)).toEqual(keysOf(payload));
    for (const wrong of [
      { ...payload, status: 'evaluating' },
      { ...payload, number: null },
      { ...payload, quotationIds: undefined },
      { ...payload, supplierIds: ['شركة الدلتا للتوريدات'] },
    ]) {
      expect(
        AdministrationRfqAwardedPayloadV1.safeParse(wrong).success,
        JSON.stringify(wrong),
      ).toBe(false);
    }
  });

  it('the cancelled event carries the same facts and its one outcome, and no reason', () => {
    const payload = { ...facts, status: 'cancelled' };
    expect(AdministrationRfqCancelledPayloadV1.parse(payload)).toEqual(payload);
    expect(keysOf(AdministrationRfqCancelledPayloadV1.shape)).toEqual(keysOf(payload));
    // A draft's cancel is no event, and a draft has no number.
    for (const wrong of [
      { ...payload, status: 'issued' },
      { ...payload, number: null },
    ]) {
      expect(
        AdministrationRfqCancelledPayloadV1.safeParse(wrong).success,
        JSON.stringify(wrong),
      ).toBe(false);
    }
  });

  it('declares a title and a name for each signatory role, in the order they sign', () => {
    expect([...ADMINISTRATION_SIGNATORY_ROLES]).toEqual([
      'procurementOfficer',
      'procurementManager',
      'affairsManager',
    ]);
    expect(Object.values(AdministrationSettingKeys)).toEqual(
      ADMINISTRATION_SIGNATORY_ROLES.flatMap((role) => [
        `administration.signatory.${role}Title`,
        `administration.signatory.${role}Name`,
      ]),
    );
  });
});

describe('a purchase order’s submission, approval, rejection, issue and cancel (P4.5, P4.6; phase-4 §10.3)', () => {
  const oid = (n: number): string => n.toString(16).padStart(24, '0');
  const facts = {
    purchaseOrderId: oid(1),
    number: 'PO-2026-000001',
    branchId: oid(2),
    lineCount: 3,
    supplierId: oid(3),
  };
  const keysOf = (shape: object): string[] => Object.keys(shape).sort();

  it.each([
    ['pendingApproval', AdministrationPurchaseOrderSubmittedPayloadV1],
    ['approved', AdministrationPurchaseOrderApprovedPayloadV1],
    ['rejected', AdministrationPurchaseOrderRejectedPayloadV1],
  ] as const)(
    'the event of an order now %s names the order, its branch and its supplier — no amount, no reason',
    (status, schema) => {
      const payload = { ...facts, status };
      expect(schema.parse(payload)).toEqual(payload);
      expect(keysOf(schema.shape)).toEqual(keysOf(payload));
      for (const wrong of [
        facts,
        { ...payload, status: status === 'approved' ? 'rejected' : 'approved' },
        { ...payload, number: null },
        { ...payload, supplierId: 'شركة الدلتا للتوريدات' },
      ]) {
        expect(schema.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
      }
    },
  );

  it('the issued event says which warehouses the goods go to, and their branches', () => {
    const payload = {
      ...facts,
      deliveryWarehouseIds: [oid(5), oid(6)],
      deliveryBranchIds: [oid(2)],
    };
    const schema = AdministrationPurchaseOrderIssuedPayloadV1;
    expect(schema.parse(payload)).toEqual(payload);
    expect(keysOf(schema.shape)).toEqual(keysOf(payload));
    for (const wrong of [
      { ...payload, number: null },
      { ...payload, deliveryWarehouseIds: ['المخزن الرئيسي'] },
      { ...payload, deliveryBranchIds: undefined },
    ]) {
      expect(schema.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
    }
  });

  it('the cancelled event says where the goods were to go, what had arrived and whether it closed short', () => {
    const payload = {
      ...facts,
      deliveryBranchIds: [oid(2), oid(4)],
      receiptStatus: 'notReceived',
      shortClosed: false,
    };
    const schema = AdministrationPurchaseOrderCancelledPayloadV1;
    expect(schema.parse(payload)).toEqual(payload);
    expect(keysOf(schema.shape)).toEqual(keysOf(payload));
    // A draft's cancel is no event, and an unnumbered order is a draft.
    for (const wrong of [
      { ...payload, number: null },
      { ...payload, receiptStatus: 'cancelled' },
      { ...payload, shortClosed: undefined },
      { ...payload, deliveryBranchIds: ['فرع المعادي'] },
    ]) {
      expect(schema.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
    }
    // The procurement contracts' list, which this file cannot import.
    expect([...schema.shape.receiptStatus.options]).toEqual([
      ...ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES,
    ]);
  });
});

describe('a material request’s events (P6.2; phase-6 §10.3)', () => {
  const oid = (n: number): string => n.toString(16).padStart(24, '0');
  const facts = {
    ...{ materialRequestId: oid(1), number: 'MR-2027-000001', branchId: oid(2), lineCount: 3 },
    ...{ departmentId: oid(3), requesterUserId: oid(4), requesterEmployeeId: oid(5) },
    ...{ warehouseId: oid(6), issueStatus: 'notIssued' },
  };

  it.each([
    ['pendingApproval', AdministrationMaterialRequestSubmittedPayloadV1],
    ['approved', AdministrationMaterialRequestApprovedPayloadV1],
    ['rejected', AdministrationMaterialRequestRejectedPayloadV1],
    ['cancelled', AdministrationMaterialRequestCancelledPayloadV1],
    ['closed', AdministrationMaterialRequestClosedPayloadV1],
  ] as const)(
    'the event of one that became %s names it, who asked, its store and that status alone — no item, no reason',
    (status, schema) => {
      const payload = { ...facts, status };
      expect(schema.parse(payload)).toEqual(payload);
      expect(Object.keys(schema.shape).sort()).toEqual(Object.keys(payload).sort());
      for (const wrong of [
        facts,
        { ...payload, status: 'draft' },
        // A draft that was never submitted has no number, and nothing that happens to it is an event.
        { ...payload, number: null },
        { ...payload, warehouseId: 'المخزن الرئيسي' },
        { ...payload, issueStatus: 'issued' },
      ]) {
        expect(schema.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
      }
    },
  );

  it('spells the issue statuses out as the request’s own contract does', () => {
    expect(AdministrationMaterialRequestCancelledPayloadV1.shape.issueStatus.options).toEqual([
      ...ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES,
    ]);
  });
});

describe('a stock adjustment’s events, and an item down to its minimum (P5.3b; phase-5 §10.3)', () => {
  const oid = (n: number): string => n.toString(16).padStart(24, '0');
  const keysOf = (shape: object): string[] => Object.keys(shape).sort();

  it.each([
    ['submitted', AdministrationStockAdjustmentSubmittedPayloadV1],
    ['posted', AdministrationStockAdjustmentPostedPayloadV1],
    ['rejected', AdministrationStockAdjustmentRejectedPayloadV1],
    ['cancelled', AdministrationStockAdjustmentCancelledPayloadV1],
  ] as const)(
    'the event of one %s names it, its store and its branch — no item, no reason',
    (_act, schema) => {
      const payload = {
        stockAdjustmentId: oid(1),
        number: 'ADJ-2026-000001',
        branchId: oid(2),
        lineCount: 3,
        warehouseId: oid(3),
      };
      expect(schema.parse(payload)).toEqual(payload);
      expect(keysOf(schema.shape)).toEqual(keysOf(payload));
      for (const wrong of [
        // A draft that was never submitted has no number, and nothing that happens to it is an event.
        { ...payload, number: null },
        { ...payload, warehouseId: 'المخزن الرئيسي' },
        { ...payload, lineCount: 1.5 },
      ]) {
        expect(schema.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
      }
    },
  );

  it('one event a posting names the store, the document and each item it took down to its minimum', () => {
    const payload = {
      warehouseId: oid(1),
      warehouseCode: 'CAI-01',
      branchId: oid(2),
      docType: 'stockAdjustment',
      docId: oid(3),
      number: 'ADJ-2026-000001',
      items: [
        { itemId: oid(4), itemCode: 'ITM-000004', onHandQty: 5, minQty: 5 },
        { itemId: oid(5), itemCode: 'ITM-000005', onHandQty: 0, minQty: 2 },
      ],
    };
    const schema = AdministrationItemBelowMinPayloadV1;
    expect(schema.parse(payload)).toEqual(payload);
    expect(keysOf(schema.shape)).toEqual(keysOf(payload));
    expect(keysOf(schema.shape.items.element.shape)).toEqual(
      keysOf({ itemId: '', itemCode: '', onHandQty: 0, minQty: 0 }),
    );
    for (const wrong of [
      { ...payload, docType: 'purchaseOrder' },
      { ...payload, number: null },
      { ...payload, items: [{ ...payload.items[0], onHandQty: -1 }] },
      { ...payload, items: undefined },
    ]) {
      expect(schema.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
    }
    // The stores' contracts' list, which this file cannot import.
    expect([...schema.shape.docType.options]).toEqual([...ADMINISTRATION_STOCK_DOCUMENT_KINDS]);
  });
});

describe('a supplier return’s event (P5.7b; phase-5 §10.3)', () => {
  const oid = (n: number): string => n.toString(16).padStart(24, '0');
  const schema = AdministrationSupplierReturnPostedPayloadV1;
  const payload = {
    supplierReturnId: oid(1),
    number: 'SRN-2026-000001',
    branchId: oid(2),
    lineCount: 3,
    warehouseId: oid(3),
    supplierId: oid(4),
    goodsReceiptId: oid(5),
    purchaseOrderId: oid(6),
    reasonCodes: ['damaged', 'other'],
    at: '2026-12-27T08:00:00.000Z',
  };

  it('names it, its store, its supplier, its receipt and its order, and why by code — no quantity, no price, no word', () => {
    expect(schema.parse(payload)).toEqual(payload);
    expect(Object.keys(schema.shape).sort()).toEqual(Object.keys(payload).sort());
    // What put a receipt right says so by its one reason.
    const correction = { ...payload, reasonCodes: ['entryError'] };
    expect(schema.parse(correction)).toEqual(correction);
    for (const wrong of [
      // Only its posting is an event, and a posted one has its number.
      { ...payload, number: null },
      { ...payload, goodsReceiptId: 'GRN-2026-000001' },
      { ...payload, reasonCodes: ['كرتونة مبللة'] },
      { ...payload, reasonCodes: undefined },
      { ...payload, at: undefined },
    ]) {
      expect(schema.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
    }
  });

  it('spells out the stores’ own reasons, whose list its file cannot import', () => {
    expect([...schema.shape.reasonCodes.element.options]).toEqual([
      ...ADMINISTRATION_SUPPLIER_RETURN_REASONS,
    ]);
  });
});

describe('a stock issue’s event (P6.5a; phase-6 §10.3)', () => {
  const oid = (n: number): string => n.toString(16).padStart(24, '0');
  const schema = AdministrationStockIssuePostedPayloadV1;
  const payload = {
    stockIssueId: oid(1),
    number: 'ISS-2027-000001',
    branchId: oid(2),
    lineCount: 3,
    warehouseId: oid(3),
    materialRequestId: oid(4),
    departmentId: oid(5),
    recipientEmployeeId: oid(6),
    recipientDepartmentId: oid(7),
    at: '2027-01-02T08:00:00.000Z',
  };

  it('names it, its store, its request, the two departments and whoever took the goods, by their id alone', () => {
    expect(schema.parse(payload)).toEqual(payload);
    expect(Object.keys(schema.shape).sort()).toEqual(Object.keys(payload).sort());
    const unplaced = { ...payload, recipientDepartmentId: null };
    expect(schema.parse(unplaced)).toEqual(unplaced);
    // Whatever else a sender put beside them goes no further.
    expect(schema.parse({ ...payload, recipientName: 'هالة', qty: 2 })).toEqual(payload);
    for (const wrong of [
      // Only its posting is an event, and a posted one has its number.
      { ...payload, number: null },
      { ...payload, materialRequestId: 'MR-2027-000001' },
      { ...payload, departmentId: null },
      { ...payload, recipientEmployeeId: null },
      { ...payload, recipientDepartmentId: undefined },
      { ...payload, lineCount: 1.5 },
      { ...payload, at: undefined },
    ]) {
      expect(schema.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
    }
  });
});

describe('a stock return’s event (P6.4b; phase-6 §10.3)', () => {
  const oid = (n: number): string => n.toString(16).padStart(24, '0');
  const schema = AdministrationStockReturnPostedPayloadV1;
  const payload = {
    stockReturnId: oid(1),
    number: 'RTN-2027-000001',
    branchId: oid(2),
    lineCount: 3,
    warehouseId: oid(3),
    stockIssueId: oid(4),
    departmentId: oid(5),
    recipientDepartmentId: oid(6),
    at: '2027-01-02T08:00:00.000Z',
  };

  it('names it, its store, its issue and the two departments — no quantity, no condition, no reason, nobody', () => {
    expect(schema.parse(payload)).toEqual(payload);
    expect(Object.keys(schema.shape).sort()).toEqual(Object.keys(payload).sort());
    // Whoever received the goods may have had no department on file.
    const unplaced = { ...payload, recipientDepartmentId: null };
    expect(schema.parse(unplaced)).toEqual(unplaced);
    // Whatever else a sender put beside them goes no further.
    expect(schema.parse({ ...payload, returnedByName: 'هالة', qty: 2 })).toEqual(payload);
    for (const wrong of [
      // Only its posting is an event, and a posted one has its number.
      { ...payload, number: null },
      { ...payload, stockIssueId: 'ISS-2027-000001' },
      { ...payload, departmentId: null },
      { ...payload, recipientDepartmentId: undefined },
      { ...payload, lineCount: 1.5 },
      { ...payload, at: undefined },
    ]) {
      expect(schema.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
    }
  });
});

describe('a goods receipt’s event (P5.8; phase-5 §10.3)', () => {
  const oid = (n: number): string => n.toString(16).padStart(24, '0');
  const schema = AdministrationGoodsReceiptPostedPayloadV1;
  const payload = {
    goodsReceiptId: oid(1),
    number: 'GRN-2026-000001',
    branchId: oid(2),
    lineCount: 3,
    warehouseId: oid(3),
    supplierId: oid(4),
    purchaseOrderId: oid(5),
    purchaseOrderReceiptStatus: 'partiallyReceived',
    at: '2026-12-27T08:00:00.000Z',
  };

  it('names it, its store, its supplier and its order, and how far the order has come — no quantity, no price, no word', () => {
    expect(schema.parse(payload)).toEqual(payload);
    expect(Object.keys(schema.shape).sort()).toEqual(Object.keys(payload).sort());
    // Whatever else a sender put beside them goes no further.
    expect(schema.parse({ ...payload, acceptedQty: 5, unitPrice: 185.5 })).toEqual(payload);
    for (const wrong of [
      // Only its posting is an event, and a posted one has its number.
      { ...payload, number: null },
      { ...payload, purchaseOrderId: 'PO-2026-000001' },
      { ...payload, purchaseOrderReceiptStatus: 'closed' },
      { ...payload, lineCount: 1.5 },
      { ...payload, at: undefined },
    ]) {
      expect(schema.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
    }
  });

  it('spells out the orders’ own receipt statuses, whose list its file cannot import', () => {
    expect([...schema.shape.purchaseOrderReceiptStatus.options]).toEqual([
      ...ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES,
    ]);
  });
});
