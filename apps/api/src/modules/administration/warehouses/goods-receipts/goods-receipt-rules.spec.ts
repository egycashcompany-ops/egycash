// The goods receipt's pure rules (P5 plan §4.2, §4.4, §7.8, §7.10): each refusal of its own with its code,
// the field it stands at and its word; what it keeps of its order, and what its lines copy of the order's;
// why a draft is not posted, and what its posting hands to its order and to the ledger; what prints of it,
// and why nothing does; how it names another receipt to a reader who may open it and to one who may not, and
// one to whoever reads its order; what it answers an order that asks what stands on it; what is left to
// return of it, what it refuses of a return, and how it names one; and what a record offers a reader, by the
// key they hold, where it writes, and what the order says. What the order refuses is the orders' own
// `receivingProblems`, tested with them.
import {
  ADMINISTRATION_GOODS_RECEIPT_DRAFT_PROBLEMS,
  ADMINISTRATION_GOODS_RECEIPT_POST_PROBLEMS,
  ADMINISTRATION_POSTING_STATUSES,
  ADMINISTRATION_PURCHASE_ORDER_STATUSES,
  ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS,
  PO_RECEIVABLE,
  type AdministrationGoodsReceiptLine,
  type LocalizedString,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { InternalError, type AppError } from '../../../../shared/errors';
import { GOODS_RECEIPT_ACTS } from './goods-receipt-lifecycle';
import {
  draftRefOf,
  goodsReceiptActions,
  invalidTransition,
  linesFrom,
  noteOf,
  orderFactsOf,
  otherWarehouseRefusal,
  postingRefusal,
  printRefusal,
  printsAs,
  receiptLegsOf,
  receiptOnOrderOf,
  receiptSourceOf,
  receivedOf,
  retiredItemsRefusal,
  returnOf,
  returnableOf,
  returningProblems,
  standingOnOrder,
} from './goods-receipt-rules';

/** A refusal as the screen reads it: its status and code, then each `field · code`. */
const told = (refusal: AppError | null): string[] | null =>
  refusal === null
    ? null
    : [
        `${String(refusal.httpStatus)} ${refusal.code}`,
        ...(refusal.details ?? []).map(({ field, code }) => `${field ?? ''} · ${code}`),
      ];
const id = (hex: string) => new Types.ObjectId(hex);

const CREATE = 'administrationGoodsReceipt.create';
const PRINT = 'administrationGoodsReceipt.print';
const [CAIRO, GIZA] = ['64a0000000000000000000d1', '64a0000000000000000000d2'];
const [PENS, PAPER, TONER] = [
  '64a0000000000000000000a1',
  '64a0000000000000000000a2',
  '64a0000000000000000000a3',
];
const ORDER = id('64a0000000000000000000c1');

describe('the refusals', () => {
  it('names the status an act may not start from', () => {
    expect(told(invalidTransition('cancelled'))).toEqual([
      '422 ADMINISTRATION_INVALID_TRANSITION',
      'status · cancelled',
    ]);
  });

  it('is written on a store that a line of the order goes to, whatever its lines, in the contract’s word', () => {
    const order = { lines: [CAIRO, null, CAIRO].map((store) => ({ deliveryWarehouseId: store })) };
    expect(otherWarehouseRefusal(order, CAIRO)).toBeNull();
    const [word] = ADMINISTRATION_GOODS_RECEIPT_DRAFT_PROBLEMS;
    for (const elsewhere of [order, { lines: [] }]) {
      expect(told(otherWarehouseRefusal(elsewhere, GIZA))).toEqual([
        '422 ADMINISTRATION_TRANSITION_BLOCKED',
        `warehouseId · ${word}`,
      ]);
    }
  });

  it('takes no retired item in, names every line that would at its own place, and none that was refused whole (OD-70 A)', () => {
    const line = (acceptedQty: number, isActive: boolean) => ({ acceptedQty, isActive });
    expect(retiredItemsRefusal([])).toBeNull();
    expect(retiredItemsRefusal([line(4, true), line(0, false)])).toBeNull();
    const places = [line(0, false), line(4, true), line(1, false), line(0, false), line(9, false)];
    expect(told(retiredItemsRefusal(places))).toEqual([
      '422 ADMINISTRATION_REFERENCE_INACTIVE',
      'lines.2.itemId · inactive',
      'lines.4.itemId · inactive',
    ]);
  });
});

describe('why a draft is not posted (P5 plan §4.4)', () => {
  const BLOCKED = '422 ADMINISTRATION_TRANSITION_BLOCKED';
  type Line = Parameters<typeof postingRefusal>[0]['lines'][number];
  const line = (over: Partial<Line> = {}): Line => ({
    rejectedQty: 0,
    reasonCode: null,
    reason: null,
    ...over,
  });
  const refused = (lines: Line[], ofOrder: Parameters<typeof postingRefusal>[1] = []) =>
    told(postingRefusal({ lines }, ofOrder));

  it('is posted once its order takes it and it says why it refused what it did, in words where the reason is another', () => {
    expect(
      refused([
        line(),
        line({ rejectedQty: 2, reasonCode: 'damaged' }),
        line({ rejectedQty: 1, reasonCode: 'other', reason: 'علب مفتوحة' }),
      ]),
    ).toBeNull();
  });

  it('refuses each fault alone, in the contract’s words', () => {
    const [noLines, missing, required] = ADMINISTRATION_GOODS_RECEIPT_POST_PROBLEMS;
    expect(refused([])).toEqual([BLOCKED, `lines · ${noLines}`]);
    expect(refused([line({ rejectedQty: 1 })])).toEqual([
      BLOCKED,
      `lines.0.reasonCode · ${missing}`,
    ]);
    // Spaces are no words.
    for (const reason of [null, '', '  ']) {
      expect(refused([line({ rejectedQty: 1, reasonCode: 'other', reason })])).toEqual([
        BLOCKED,
        `lines.0.reason · ${required}`,
      ]);
    }
    // Words alone are not which reason it was.
    expect(refused([line({ rejectedQty: 1, reason: 'علب مفتوحة' })])).toEqual([
      BLOCKED,
      `lines.0.reasonCode · ${missing}`,
    ]);
  });

  it('says them all in one answer, what the order refuses first, each line at its own place', () => {
    const ofOrder = [
      { field: 'lines.0.acceptedQty', code: 'qtyTooLarge', message: '4' },
      { field: 'lines.4.poLineId', code: 'duplicateLine', message: 'as it stands' },
    ];
    const refusal = postingRefusal(
      {
        lines: [
          line(),
          line({ rejectedQty: 3 }),
          line({ rejectedQty: 1, reasonCode: 'expired' }),
          line({ rejectedQty: 1, reasonCode: 'other' }),
          line({ rejectedQty: 5 }),
        ],
      },
      ofOrder,
    );
    expect(told(refusal)).toEqual([
      BLOCKED,
      'lines.0.acceptedQty · qtyTooLarge',
      'lines.4.poLineId · duplicateLine',
      'lines.1.reasonCode · missing',
      'lines.3.reason · required',
      'lines.4.reasonCode · missing',
    ]);
    // How much is still to come leaves as the order said it.
    expect(refusal?.details?.slice(0, 2)).toEqual(ofOrder);
  });

  it('says what the draft lacks beside an order that receives no more, and that of an order alone where it lacks nothing', () => {
    const ended = [{ field: 'purchaseOrderId', code: 'notReceivable', message: 'issued alone' }];
    expect(refused([], ended)).toEqual([
      BLOCKED,
      'purchaseOrderId · notReceivable',
      'lines · noLines',
    ]);
    expect(refused([line()], ended)).toEqual([BLOCKED, 'purchaseOrderId · notReceivable']);
  });
});

describe('what a posting hands over (P5 plan §7.8)', () => {
  const [FIRST, WHOLE, LAST] = [
    '64a0000000000000000000e1',
    '64a0000000000000000000e2',
    '64a0000000000000000000e3',
  ];
  type Receipt = Parameters<typeof receiptLegsOf>[0];
  const line = (_id: string, acceptedQty: number, over: object = {}) => ({
    _id: id(_id),
    poLineId: id(PENS),
    itemId: id(TONER),
    itemCode: 'ITM-00003',
    unitId: id(PAPER),
    acceptedQty,
    rejectedQty: 0,
    reasonCode: null,
    reason: null,
    unitPriceMinor: 18_550,
    ...over,
  });
  const receipt = {
    warehouseId: id(CAIRO),
    currency: 'EGP',
    lines: [
      line(FIRST, 7, { rejectedQty: 1, reasonCode: 'other', reason: 'علب مفتوحة' }),
      line(WHOLE, 0, { poLineId: id(PAPER), rejectedQty: 4, reasonCode: 'damaged' }),
      line(LAST, 2, { poLineId: id(TONER), unitPriceMinor: 0 }),
    ],
  } as unknown as Receipt;

  it('to its order, every line it accepted of, one refused whole among them, each at its place', () => {
    expect(receivedOf(receipt)).toEqual({
      warehouseId: CAIRO,
      lines: [
        { index: 0, poLineId: PENS, acceptedQty: 7 },
        { index: 1, poLineId: PAPER, acceptedQty: 0 },
        { index: 2, poLineId: TONER, acceptedQty: 2 },
      ],
    });
  });

  it('to the ledger, what was accepted alone, each at its place in the receipt, at the order’s price, and with no reason', () => {
    const leg = {
      warehouseId: id(CAIRO),
      itemId: id(TONER),
      itemCode: 'ITM-00003',
      unitId: id(PAPER),
      kind: 'goodsReceipt',
      reasonCode: null,
      reason: null,
      currency: 'EGP',
    };
    expect(receiptLegsOf(receipt)).toEqual([
      { ...leg, index: 0, lineId: id(FIRST), qty: 7, unitCostMinor: 18_550 },
      // The one between them was refused whole: a ledger that names a line names it where it stands.
      { ...leg, index: 2, lineId: id(LAST), qty: 2, unitCostMinor: 0 },
    ]);
    const none = {
      ...receipt,
      lines: receipt.lines.filter(({ acceptedQty }) => acceptedQty === 0),
    };
    expect(receiptLegsOf(none)).toEqual([]);
  });

  it('is named by its number, which its transaction takes first: without one it moves nothing', () => {
    expect(receiptSourceOf({ _id: ORDER, number: 'GRN-2026-000001' })).toEqual({
      docType: 'goodsReceipt',
      docId: ORDER,
      docNumber: 'GRN-2026-000001',
    });
    expect(() => receiptSourceOf({ _id: ORDER, number: null })).toThrow(InternalError);
  });
});

describe('what prints of a receipt (P5 plan §8.1)', () => {
  it('is a preview of a draft, the paper of record of a posted one, and nothing of one that was cancelled', () => {
    expect(
      Object.fromEntries(
        ADMINISTRATION_POSTING_STATUSES.map((status) => [status, printsAs(status)]),
      ),
    ).toEqual({ draft: 'preview', posted: 'record', cancelled: null });
    // The record offers the act where there is something to print, and nowhere else.
    expect(GOODS_RECEIPT_ACTS.find(({ key }) => key === 'print')?.from).toEqual(
      ADMINISTRATION_POSTING_STATUSES.filter((status) => printsAs(status) !== null),
    );
  });

  it('refuses the rest as blocked, by the status, in the contract’s word', () => {
    const [word] = ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS;
    expect(told(printRefusal())).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      `status · ${word}`,
    ]);
  });
});

describe('what a receipt keeps of its order (P5 plan §6.4)', () => {
  const order = {
    _id: ORDER,
    number: 'PO-2026-000004',
    branchId: id('64a0000000000000000000b2'),
    supplierId: id('64a0000000000000000000f1'),
    supplier: {
      code: 'SUP-00001',
      name: { ar: 'النور', en: 'Al Nour' },
      taxNumber: null,
      commercialRegistry: null,
      address: null,
    },
    currency: 'EGP',
  };

  it('is which one, whose and of whom, the buyer’s branch under a name that no reach is asked of', () => {
    expect(orderFactsOf(order)).toEqual({
      purchaseOrderId: ORDER,
      purchaseOrderNumber: 'PO-2026-000004',
      purchaseOrderBranchId: order.branchId,
      supplierId: order.supplierId,
      supplier: order.supplier,
      currency: 'EGP',
    });
  });

  it('is our own fault of an order with no number: none that is issued lacks one', () => {
    expect(() => orderFactsOf({ ...order, number: null })).toThrow(InternalError);
  });
});

describe('the lines a save stores (P5 plan §6.4)', () => {
  type Ordered = Parameters<typeof linesFrom>[0]['lines'][number];
  const [PIECE, REAM] = [id('64a0000000000000000000e1'), id('64a0000000000000000000e2')];
  const ordered = (line: string, over: object = {}): Ordered =>
    ({
      _id: id(line),
      itemId: id(`${line.slice(0, 22)}ff`),
      itemCode: 'ITM-00001',
      itemName: { ar: 'أقلام جاف', en: 'Ball pens' },
      unitId: PIECE,
      unitName: { ar: 'قطعة', en: 'Piece' },
      qty: 40,
      receivedQty: 0,
      cancelledQty: 0,
      unitPriceMinor: 18_550,
      ...over,
    }) as unknown as Ordered;
  const order = {
    _id: ORDER,
    lines: [
      ordered(PENS),
      ordered(PAPER, { itemCode: 'ITM-00002', unitId: REAM, unitName: null, unitPriceMinor: 0 }),
      ordered(TONER),
    ],
  };
  const sent = (
    poLineId: string,
    over: Partial<AdministrationGoodsReceiptLine> = {},
  ): AdministrationGoodsReceiptLine => ({ poLineId, deliveredQty: 10, acceptedQty: 10, ...over });

  it('copy the order’s line, its item, its unit and its price, and count what was refused themselves', () => {
    const [line] = linesFrom(
      order,
      [
        sent(PENS, {
          acceptedQty: 7,
          reasonCode: 'other',
          reason: 'كرتونة مبللة',
          notes: 'الرف 2',
        }),
      ],
      [],
    );
    expect(line).toEqual({
      _id: expect.any(Types.ObjectId) as Types.ObjectId,
      poLineId: id(PENS),
      itemId: order.lines[0]?.itemId,
      itemCode: 'ITM-00001',
      itemName: { ar: 'أقلام جاف', en: 'Ball pens' },
      unitId: PIECE,
      unitName: { ar: 'قطعة', en: 'Piece' },
      qty: 10,
      acceptedQty: 7,
      rejectedQty: 3,
      reasonCode: 'other',
      reason: 'كرتونة مبللة',
      notes: 'الرف 2',
      returnedQty: 0,
      unitPriceMinor: 18_550,
      movedStock: null,
    });
  });

  it('stand as they were sent and in that order, one refused whole and a surplus among them, and say nothing that was not said', () => {
    const lines = linesFrom(
      order,
      [
        sent(TONER, { acceptedQty: 0 }),
        sent(PENS, { deliveredQty: 45, acceptedQty: 40 }),
        sent(PAPER),
      ],
      [],
    );
    expect(
      lines.map((line) => [String(line.poLineId), line.qty, line.acceptedQty, line.rejectedQty]),
    ).toEqual([
      [TONER, 10, 0, 10],
      [PENS, 45, 40, 5],
      [PAPER, 10, 10, 0],
    ]);
    // Goods refused with no reason yet are a draft's right (P5 plan §4.4).
    expect(lines.map(({ reasonCode, reason, notes }) => [reasonCode, reason, notes])).toEqual(
      lines.map(() => [null, null, null]),
    );
    expect(lines[2]).toMatchObject({ unitId: REAM, unitName: null, unitPriceMinor: 0 });
  });

  it('keep their ids by the order’s line, however it is spelled and wherever it is sent, and a new one takes its own', () => {
    const [pens, paper] = [new Types.ObjectId(), new Types.ObjectId()];
    const stored = [
      { _id: pens, poLineId: id(PENS) },
      { _id: paper, poLineId: id(PAPER) },
    ];
    const [toner, kept] = linesFrom(order, [sent(TONER), sent(PENS.toUpperCase())], stored);
    expect(kept?._id).toBe(pens);
    expect(kept?.poLineId).toEqual(id(PENS));
    expect([String(pens), String(paper)]).not.toContain(String(toner?._id));
    expect(linesFrom(order, [], stored)).toEqual([]);
  });

  it('are our own fault where the order has no such line: it refuses one first', () => {
    expect(() => linesFrom(order, [sent('64a0000000000000000000a9')], [])).toThrow(InternalError);
  });
});

/** Whoever wrote the receipts below, as the directory has them. */
const [MONA, HALA, NAMELESS, GONE] = [
  '64a0000000000000000000f1',
  '64a0000000000000000000f2',
  '64a0000000000000000000f3',
  '64a0000000000000000000f4',
];
const writers = new Map<string, { displayName: LocalizedString }>([
  [MONA, { displayName: { ar: 'منى سمير', en: 'Mona Samir' } }],
  [HALA, { displayName: { ar: '', en: 'Hala Adel' } }],
  [NAMELESS, { displayName: { ar: '', en: '' } }],
]);
const store = (code: string) => ({ code, name: { ar: 'المخزن', en: 'Store' }, branchName: null });
/** A draft of MONA's as a read answers it, with one thing beside it that the read does not ask for. */
const ref = (over: Partial<Parameters<typeof draftRefOf>[0]> = {}) => {
  const row = {
    _id: new Types.ObjectId(),
    number: null,
    status: 'draft' as const,
    branchId: id('64a0000000000000000000b1'),
    warehouseId: id(CAIRO),
    purchaseOrderId: ORDER,
    postedAt: null,
    // Half past midnight in Cairo, of the day after.
    createdAt: new Date('2026-12-25T22:30:00.000Z'),
    createdBy: id(MONA),
    // Whoever saved it last is not whoever wrote it.
    updatedBy: id(HALA),
    warehouse: store('CAI-01'),
    ...over,
  };
  return row;
};

describe('how a record names another receipt (P5 plan §6.12)', () => {
  it('a draft, by whoever began it and its Cairo day, or by nobody once their account is gone', () => {
    const draft = ref();
    expect(draftRefOf(draft, writers)).toEqual({
      id: String(draft._id),
      writtenBy: { ar: 'منى سمير', en: 'Mona Samir' },
      day: '2026-12-26',
    });
    expect(draftRefOf(ref({ createdBy: id(GONE) }), writers).writtenBy).toBeNull();
  });

  it('one under the same note’s number, whole to whoever may open it', () => {
    const posted = ref({ status: 'posted', number: 'GRN-2026-000007' });
    expect(noteOf(posted, writers, true)).toEqual({
      opens: true,
      id: String(posted._id),
      number: 'GRN-2026-000007',
      status: 'posted',
      writtenBy: { ar: 'منى سمير', en: 'Mona Samir' },
      day: '2026-12-26',
    });
  });

  it('…and to anyone else by its number and its status alone: not which, not who, not when, not where', () => {
    expect(noteOf(ref({ status: 'posted', number: 'GRN-2026-000007' }), writers, false)).toEqual({
      opens: false,
      id: null,
      number: 'GRN-2026-000007',
      status: 'posted',
      writtenBy: null,
      day: null,
    });
    expect(noteOf(ref(), writers, false)).toEqual({
      opens: false,
      id: null,
      number: null,
      status: 'draft',
      writtenBy: null,
      day: null,
    });
  });
});

describe('how a receipt is told to whoever reads its order (P5 plan §4.1)', () => {
  const MONAS = { ar: 'منى سمير', en: 'Mona Samir' };
  const back = {
    opens: false,
    id: null,
    number: 'SRN-2026-000003',
    day: '2026-12-26',
    gaveBack: true,
    entryError: false,
    reasons: ['damaged' as const],
  };

  it('whole, but for its id where they may not open it: which store, who, when and what went back are told', () => {
    const posted = ref({
      status: 'posted',
      number: 'GRN-2026-000007',
      postedAt: new Date('2026-12-27T09:00:00.000Z'),
      warehouse: { ...store('CAI-01'), branchName: { ar: 'القاهرة', en: 'Cairo' } },
    });
    const TOLD = {
      number: 'GRN-2026-000007',
      status: 'posted',
      warehouse: {
        warehouseId: CAIRO,
        code: 'CAI-01',
        name: { ar: 'المخزن', en: 'Store' },
        branchName: { ar: 'القاهرة', en: 'Cairo' },
      },
      writtenBy: MONAS,
      day: '2026-12-27',
      returns: [back],
    };
    expect(receiptOnOrderOf(posted, writers, true, [back])).toEqual({
      ...TOLD,
      opens: true,
      id: String(posted._id),
    });
    expect(receiptOnOrderOf(posted, writers, false, [back])).toEqual({
      ...TOLD,
      opens: false,
      id: null,
    });
  });

  it('by the Cairo day it was posted, and by the one it was begun while it is a draft', () => {
    const day = (over: Parameters<typeof ref>[0]) =>
      receiptOnOrderOf(ref(over), writers, false, []).day;
    const posted = (at: string) => day({ status: 'posted', postedAt: new Date(at) });
    expect(posted('2026-12-28T21:30:00.000Z')).toBe('2026-12-28');
    expect(posted('2026-12-28T22:30:00.000Z')).toBe('2026-12-29');
    expect(day({ createdAt: new Date('2026-12-25T21:30:00.000Z') })).toBe('2026-12-25');
    expect(day({ createdAt: new Date('2026-12-25T22:30:00.000Z') })).toBe('2026-12-26');
  });

  it('by nobody once whoever began it has no account, and in no branch where its copy of the store names none', () => {
    const older = { code: 'GIZ-02', name: store('GIZ-02').name } as ReturnType<typeof store>;
    const told = receiptOnOrderOf(
      ref({ createdBy: id(GONE), warehouse: older }),
      writers,
      true,
      [],
    );
    expect(told.writtenBy).toBeNull();
    // Said as null, for the answer is JSON and an absent name would leave it out.
    expect(told.warehouse.branchName).toBeNull();
  });
});

describe('what stands on an order, as the acts that end it are told (P5 plan §7.10)', () => {
  const posted = (number: string, day: string, over: Parameters<typeof ref>[0] = {}) =>
    ref({ status: 'posted', number, postedAt: new Date(`${day}T09:00:00.000Z`), ...over });
  const NEWEST = 'GRN-2026-000002';

  it('is nothing of an order that no receipt was written on, nor of one whose receipts were cancelled', () => {
    expect(standingOnOrder([], writers)).toEqual({ posted: null, drafts: [] });
    expect(standingOnOrder([ref({ status: 'cancelled' })], writers)).toEqual({
      posted: null,
      drafts: [],
    });
  });

  it('is each draft by its store, whoever began it and its Cairo day, in the order they were read', () => {
    const later = ref({
      createdAt: new Date('2026-12-26T09:00:00.000Z'),
      createdBy: id(HALA),
      warehouse: store('GIZ-02'),
    });
    expect(standingOnOrder([ref(), later], writers)).toEqual({
      posted: null,
      drafts: [
        { warehouseCode: 'CAI-01', writtenBy: 'منى سمير', day: '2026-12-26' },
        // No Arabic name on file.
        { warehouseCode: 'GIZ-02', writtenBy: 'Hala Adel', day: '2026-12-26' },
      ],
    });
  });

  it('says a dash for a writer who has no name, or no account: a missing name holds nobody back', () => {
    const { drafts } = standingOnOrder(
      [ref({ createdBy: id(NAMELESS) }), ref({ createdBy: id(GONE) })],
      writers,
    );
    expect(drafts.map(({ writtenBy }) => writtenBy)).toEqual(['—', '—']);
  });

  it('names the latest posted by the instant it was posted, neither by its number nor by when it was begun', () => {
    const refs = [
      posted('GRN-2026-000009', '2026-12-20', { createdAt: new Date('2026-12-20T08:00:00.000Z') }),
      posted(NEWEST, '2026-12-24', { createdAt: new Date('2026-12-01T08:00:00.000Z') }),
      posted('GRN-2026-000005', '2026-12-22', { createdAt: new Date('2026-12-22T08:00:00.000Z') }),
    ];
    for (const read of [refs, [...refs].reverse()]) {
      expect(standingOnOrder(read, writers)).toEqual({ posted: NEWEST, drafts: [] });
    }
  });

  it('…and of two posted at one instant the one written last, however they were read', () => {
    const refs = [
      posted('GRN-2026-000001', '2026-12-24', { _id: id('64a0000000000000000000a1') }),
      posted(NEWEST, '2026-12-24', { _id: id('64a0000000000000000000a2') }),
    ];
    for (const read of [refs, [...refs].reverse()]) {
      expect(standingOnOrder(read, writers).posted).toBe(NEWEST);
    }
  });

  it('says both at once, and a cancelled one beside them not at all', () => {
    const refs = [ref({ status: 'cancelled' }), posted(NEWEST, '2026-12-24'), ref()];
    expect(standingOnOrder(refs, writers)).toEqual({
      posted: NEWEST,
      drafts: [{ warehouseCode: 'CAI-01', writtenBy: 'منى سمير', day: '2026-12-26' }],
    });
  });

  it('never reads a posted receipt that has no number as none: its order would be cancelled over goods in the store', () => {
    const broken = ref({ status: 'posted', postedAt: new Date('2026-12-24T09:00:00.000Z') });
    expect(() => standingOnOrder([broken], writers)).toThrow(InternalError);
  });
});

describe('what a return may take back (P5 plan §4.4, §7.9)', () => {
  const line = (hex: string, acceptedQty: number, returnedQty: number) => ({
    _id: id(hex),
    acceptedQty,
    returnedQty,
  });
  // Of the pens four are left; all of the paper went back; none of the toner was accepted.
  const lines = [line(PENS, 7, 3), line(PAPER, 5, 5), line(TONER, 0, 0)];
  const posted = { status: 'posted' as const, lines };
  const back = (grnLineId: string, qty: number) => ({ grnLineId, qty });
  /** Each as the screen reads it: `field · code`, and what is left where that is the reason. */
  const problems = (...sent: ReturnType<typeof back>[]) =>
    returningProblems(posted, sent).map(({ field, code, message }) =>
      [field, code, ...(code === 'qtyTooLarge' ? [message] : [])].join(' · '),
    );

  it('is what was accepted of each line, less what went back of it', () => {
    expect(returnableOf(posted)).toEqual(
      new Map([
        [PENS, 4],
        [PAPER, 0],
        [TONER, 0],
      ]),
    );
  });

  it('is all that is left of a line, and no more, though it says none is', () => {
    expect(problems()).toEqual([]);
    expect(problems(back(PENS, 4))).toEqual([]);
    expect(problems(back(PENS, 5))).toEqual(['lines.0.qty · qtyTooLarge · 4']);
    expect(problems(back(PAPER, 1), back(TONER, 1))).toEqual([
      'lines.0.qty · qtyTooLarge · 0',
      'lines.1.qty · qtyTooLarge · 0',
    ]);
  });

  it('is of the receipt’s own lines, each named once, however its id is spelled', () => {
    expect(problems(back(PENS.toUpperCase(), 4))).toEqual([]);
    expect(problems(back(PENS, 1), back(PENS.toUpperCase(), 1))).toEqual([
      'lines.1.grnLineId · duplicateLine',
    ]);
    expect(problems(back('64a0000000000000000000a9', 1))).toEqual([
      'lines.0.grnLineId · unknownLine',
    ]);
  });

  it('is told every line of it at once, at its own place, one that is not the receipt’s or is named again not asked its quantity', () => {
    expect(
      problems(
        back('64a0000000000000000000a9', 99),
        back(PENS, 5),
        back(PENS, 99),
        back('64a0000000000000000000a9', 1),
        back(PAPER, 2),
      ),
    ).toEqual([
      'lines.0.grnLineId · unknownLine',
      'lines.1.qty · qtyTooLarge · 4',
      'lines.2.grnLineId · duplicateLine',
      'lines.3.grnLineId · unknownLine',
      'lines.4.qty · qtyTooLarge · 0',
    ]);
  });

  it('is nothing of a receipt that is not posted, whatever is sent, and says that alone', () => {
    for (const status of ['draft', 'cancelled'] as const) {
      for (const sent of [[], [back(PENS, 99), back('64a0000000000000000000a9', 1)]]) {
        expect(
          returningProblems({ status, lines }, sent).map(({ field, code }) => [field, code]),
        ).toEqual([['goodsReceiptId', 'notPosted']]);
      }
    }
  });
});

describe('how a record names a return of it (P5 plan §6.12)', () => {
  const returned = (over: Partial<Parameters<typeof returnOf>[0]> = {}) => ({
    id: '64a0000000000000000000d9',
    number: 'SRN-2026-000003',
    // Half past midnight in Cairo, of the day after.
    postedAt: new Date('2026-12-25T22:30:00.000Z'),
    branchId: '64a0000000000000000000b1',
    gaveBack: true,
    reasonCodes: ['damaged', 'expired', 'damaged'] as const,
    ...over,
  });
  const NAMED = {
    number: 'SRN-2026-000003',
    day: '2026-12-26',
    gaveBack: true,
    entryError: false,
    reasons: ['damaged', 'expired'],
  };

  it('whole, each reason once, to whoever may open it, and to anyone else without the way to it', () => {
    expect(returnOf(returned(), true)).toEqual({
      ...NAMED,
      opens: true,
      id: '64a0000000000000000000d9',
    });
    expect(returnOf(returned(), false)).toEqual({ ...NAMED, opens: false, id: null });
  });

  it('as a correction where its lines correct the receipt, and says when the order got none of it back', () => {
    const correction = returned({ reasonCodes: ['entryError', 'entryError'] });
    expect(returnOf(correction, true)).toMatchObject({ entryError: true, reasons: ['entryError'] });
    expect(returnOf(returned({ gaveBack: false }), true)).toMatchObject({ gaveBack: false });
  });
});

describe('what a record offers (P5 plan §4.4)', () => {
  type Order = Parameters<typeof goodsReceiptActions>[1];
  const [TAKES, APPROVED] = [
    { status: 'issued', mayPost: true },
    { status: 'issued', mayPost: false },
  ] as const;
  const offered = (
    status: (typeof ADMINISTRATION_POSTING_STATUSES)[number],
    [holds, reaches]: [boolean, boolean] = [true, true],
    // Of one that has ended the record reads no order.
    order: Order = status === 'draft' ? TAKES : null,
  ) =>
    goodsReceiptActions(
      { status, lines: [{ _id: id(PENS), acceptedQty: 7, returnedQty: 0 }] },
      order,
      { holds: (key) => holds && key === CREATE, reaches: (key) => reaches && key === CREATE },
    );

  it('offers a draft’s edit, its posting and its cancel to whoever writes in its branch, and the signed copy alone under that key once it is posted', () => {
    const enabled = { permission: CREATE, enabled: true, reason: null };
    const answers = ADMINISTRATION_POSTING_STATUSES.map((status) => [status, offered(status)]);
    expect(Object.fromEntries(answers)).toEqual({
      draft: [
        { key: 'edit', ...enabled },
        { key: 'post', ...enabled },
        { key: 'cancel', ...enabled },
      ],
      posted: [{ key: 'signedCopy', ...enabled }],
      cancelled: [],
    });
  });

  it('says that a key which does not write there is out of reach, and shows a reader without it no act', () => {
    expect(
      offered('draft', [true, false]).map(({ key, enabled, reason }) => [key, enabled, reason]),
    ).toEqual([
      ['edit', false, 'outOfReach'],
      ['post', false, 'outOfReach'],
      ['cancel', false, 'outOfReach'],
    ]);
    expect(offered('posted', [true, false])).toEqual([
      { key: 'signedCopy', permission: CREATE, enabled: false, reason: 'outOfReach' },
    ]);
    for (const status of ['draft', 'posted'] as const) {
      expect(offered(status, [false, false]), status).toEqual([]);
    }
  });

  const closed = { status: 'closed' } as const;
  it('files the signed copy whatever became of the order, and whoever approved that', () => {
    for (const order of [TAKES, APPROVED, { ...closed, mayPost: false }]) {
      expect(offered('posted', [true, true], order)).toEqual(offered('posted'));
    }
  });
  it.each<[string, boolean, Order, (string | null)[]]>([
    ['an order that takes goods holds nothing', true, TAKES, [null, null, null]],
    [
      'whoever approved it does not post, and may still correct the draft',
      true,
      APPROVED,
      [null, 'separationOfDuties', null],
    ],
    [
      'one that takes no more goods holds the edit and the posting, and the draft is let go',
      true,
      { ...closed, mayPost: true },
      ['notReceivable', 'notReceivable', null],
    ],
    [
      'whoever approved it is told that first of its posting, for another person would be told the rest',
      true,
      { ...closed, mayPost: false },
      ['notReceivable', 'separationOfDuties', null],
    ],
    ['one that cannot be read takes nothing', true, null, ['notReceivable', 'notReceivable', null]],
    [
      'and a key that does not write there is told that before any of it',
      false,
      { ...closed, mayPost: false },
      ['outOfReach', 'outOfReach', 'outOfReach'],
    ],
  ])(
    'one reason an act, the first that the act itself would answer: %s',
    (_, reaches, order, reasons) => {
      const acts = offered('draft', [true, reaches], order);
      expect(acts.map(({ key }) => key)).toEqual(['edit', 'post', 'cancel']);
      expect(acts.map(({ reason }) => reason)).toEqual(reasons);
      expect(acts.map(({ enabled }) => enabled)).toEqual(reasons.map((reason) => reason === null));
    },
  );

  it('asks whether the order takes goods of the statuses’ own table', () => {
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES) {
      const [edit, post] = offered('draft', [true, true], { status, mayPost: true });
      const enabled = PO_RECEIVABLE[status];
      expect([edit?.enabled, post?.enabled], status).toEqual([enabled, enabled]);
    }
  });

  it('offers its paper to the key that prints, a draft’s and a posted one’s, whatever became of its order and whoever approved that', () => {
    const prints = (
      status: (typeof ADMINISTRATION_POSTING_STATUSES)[number],
      reaches: boolean,
      order: Order,
    ) =>
      goodsReceiptActions({ status, lines: [] }, order, {
        holds: (key) => key === PRINT,
        reaches: (key) => reaches && key === PRINT,
      });
    const open = [{ key: 'print', permission: PRINT, enabled: true, reason: null }];
    expect(prints('draft', true, TAKES)).toEqual(open);
    // Beside the acts that write, each of which an order that has ended, or its approval, holds.
    for (const [order, held] of [
      [APPROVED, [null, 'separationOfDuties', null]],
      [{ ...closed, mayPost: false }, ['notReceivable', 'separationOfDuties', null]],
      [null, ['notReceivable', 'notReceivable', null]],
    ] as const) {
      const both = goodsReceiptActions({ status: 'draft', lines: [] }, order, {
        holds: (key) => key === PRINT || key === CREATE,
        reaches: () => true,
      });
      expect(both.slice(0, 3).map(({ reason }) => reason)).toEqual(held);
      expect(both.slice(3)).toEqual(open);
    }
    expect(prints('posted', true, null)).toEqual(open);
    expect(prints('cancelled', true, null)).toEqual([]);
    for (const status of ['draft', 'posted'] as const) {
      expect(prints(status, false, null), status).toEqual([
        { key: 'print', permission: PRINT, enabled: false, reason: 'outOfReach' },
      ]);
    }
  });

  describe('a return of it', () => {
    const RETURN = 'administrationSupplierReturn.create';
    const act = (
      [acceptedQty, returnedQty]: [number, number],
      [holds, reaches]: [readonly string[], readonly string[]] = [[RETURN], [RETURN]],
      status: (typeof ADMINISTRATION_POSTING_STATUSES)[number] = 'posted',
    ) =>
      goodsReceiptActions(
        {
          status,
          lines: [
            { _id: id(PAPER), acceptedQty: 5, returnedQty: 5 },
            { _id: id(PENS), acceptedQty, returnedQty },
          ],
        },
        null,
        { holds: (key) => holds.includes(key), reaches: (key) => reaches.includes(key) },
      );

    it('is offered of a posted one, under the key of returns and not under its own, while anything is left of any line', () => {
      const offer = [{ key: 'return', permission: RETURN, enabled: true, reason: null }];
      expect(act([7, 6])).toEqual(offer);
      expect(act([7, 7]), 'all of it went back').toEqual([]);
      expect(act([0, 0]), 'nothing was accepted').toEqual([]);
      const ofReceipts = act([7, 0], [[CREATE], [CREATE]]);
      expect(ofReceipts.map(({ key }) => key)).toEqual(['signedCopy']);
      for (const status of ['draft', 'cancelled'] as const) {
        expect(act([7, 0], [[RETURN], [RETURN]], status), status).toEqual([]);
      }
    });

    it('is out of reach where that key does not write, wherever the key of receipts does', () => {
      expect(act([7, 0], [[RETURN, CREATE], [CREATE]])).toEqual([
        { key: 'signedCopy', permission: CREATE, enabled: true, reason: null },
        { key: 'return', permission: RETURN, enabled: false, reason: 'outOfReach' },
      ]);
    });
  });
});
