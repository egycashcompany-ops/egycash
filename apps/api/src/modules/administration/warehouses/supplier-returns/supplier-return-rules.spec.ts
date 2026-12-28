// The supplier return's pure rules (P5 plan §4.2, §4.4, §6.5, §7.9): what it refuses itself, and how it is
// told beside what its receipt refuses; what it keeps of that receipt and what its lines copy of the
// receipt's, whether they moved stock among it; what its posting hands to its receipt, its order and the
// ledger; what a receipt is told of its posted returns; why one has no paper; and what a record offers a
// reader. What the receipt refuses of the lines is the receipts' own `returningProblems`, tested with them.
import {
  ADMINISTRATION_POSTING_STATUSES,
  ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS,
  ADMINISTRATION_SUPPLIER_RETURN_REASONS,
  type AdministrationPostingStatus,
  type AdministrationSupplierReturnLine,
  type AdministrationSupplierReturnReason,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { InternalError, type AppError } from '../../../../shared/errors';
import {
  correctsReceipt,
  draftRefusal,
  goingBack,
  invalidTransition,
  linesFrom,
  mixedProblems,
  postingRefusal,
  printRefusal,
  receiptFactsOf,
  returnLegsOf,
  returnSourceOf,
  returnsByReceipt,
  supplierReturnActions,
} from './supplier-return-rules';

/** A refusal as the screen reads it: its status and code, then each `field · code`. */
const told = (refusal: AppError | null): string[] | null =>
  refusal === null
    ? null
    : [
        `${String(refusal.httpStatus)} ${refusal.code}`,
        ...(refusal.details ?? []).map(({ field, code }) => `${field ?? ''} · ${code}`),
      ];
const id = (hex: string) => new Types.ObjectId(hex);

const CREATE = 'administrationSupplierReturn.create';
const VIEW = 'administrationSupplierReturn.view';
const [PENS, PAPER, TONER] = [
  '64a0000000000000000000a1',
  '64a0000000000000000000a2',
  '64a0000000000000000000a3',
];
const RECEIPT = id('64a0000000000000000000f2');
const because = (...reasons: AdministrationSupplierReturnReason[]) =>
  reasons.map((reasonCode) => ({ reasonCode }));

describe('the refusals', () => {
  it('names the status an act may not start from', () => {
    expect(told(invalidTransition('cancelled'))).toEqual([
      '422 ADMINISTRATION_INVALID_TRANSITION',
      'status · cancelled',
    ]);
  });

  it('prints a posted one alone, and says so of another by its status, in the contract’s word', () => {
    const [word] = ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS;
    expect(told(printRefusal())).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      `status · ${word}`,
    ]);
  });

  it('is wholly a correction of its receipt or not one at all, and says each line that is one beside others (OD-84 B)', () => {
    expect(mixedProblems([])).toEqual([]);
    expect(mixedProblems(because('entryError'))).toEqual([]);
    expect(mixedProblems(because('entryError', 'entryError'))).toEqual([]);
    const goods = ADMINISTRATION_SUPPLIER_RETURN_REASONS.filter((code) => code !== 'entryError');
    expect(mixedProblems(because(...goods)), 'goods for any reasons').toEqual([]);
    for (const reason of goods) {
      expect(
        mixedProblems(because(reason, 'entryError', reason, 'entryError')).map(
          ({ field, code }) => `${String(field)} · ${code}`,
        ),
        reason,
      ).toEqual(['lines.1.reasonCode · mixed', 'lines.3.reasonCode · mixed']);
    }
  });

  it('says at once what its receipt refuses and what it refuses itself, the receipt’s first', () => {
    const ofReceipt = [{ field: 'lines.0.qty', code: 'qtyTooLarge', message: '3' }];
    const mixed = because('damaged', 'entryError');
    expect(draftRefusal({ status: 'posted' }, [], because('damaged'))).toBeNull();
    expect(told(draftRefusal({ status: 'posted' }, ofReceipt, mixed))).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      'lines.0.qty · qtyTooLarge',
      'lines.1.reasonCode · mixed',
    ]);
    expect(told(draftRefusal({ status: 'posted' }, [], mixed))).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      'lines.1.reasonCode · mixed',
    ]);
    // What is left is told to the screen as the receipt said it.
    expect(
      draftRefusal({ status: 'posted' }, ofReceipt, because('damaged'))?.details?.[0]?.message,
    ).toBe('3');
  });

  it('says of a receipt that is not posted that alone: it has no line to give back', () => {
    const notPosted = [{ field: 'goodsReceiptId', code: 'notPosted', message: 'not posted' }];
    for (const status of ['draft', 'cancelled'] as const) {
      expect(told(draftRefusal({ status }, notPosted, because('damaged', 'entryError')))).toEqual([
        '422 ADMINISTRATION_TRANSITION_BLOCKED',
        'goodsReceiptId · notPosted',
      ]);
    }
  });
});

describe('what a posting refuses (P5 plan §4.4)', () => {
  const said = (reasonCode: AdministrationSupplierReturnReason, reason: string | null = null) => ({
    reasonCode,
    reason,
  });

  it('is a return with no line, and `other` without its words: the other reasons need none', () => {
    expect(told(postingRefusal([], []))).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      'lines · noLines',
    ]);
    const all = ADMINISTRATION_SUPPLIER_RETURN_REASONS.map((code) => said(code));
    expect(told(postingRefusal(all, []))).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      `lines.${String(ADMINISTRATION_SUPPLIER_RETURN_REASONS.indexOf('other'))}.reason · required`,
    ]);
    expect(postingRefusal([said('other', 'مقاس آخر'), said('damaged')], [])).toBeNull();
  });

  it('and all that its receipt refuses, beside its own and in one answer', () => {
    const ofReceipt = [
      { field: 'lines.0.qty', code: 'qtyTooLarge', message: '3' },
      { field: 'lines.2.grnLineId', code: 'unknownLine', message: 'no such line' },
    ];
    const lines = [said('damaged'), said('other'), said('expired'), said('other')];
    const refused = postingRefusal(lines, ofReceipt);
    expect(told(refused)).toEqual([
      '422 ADMINISTRATION_TRANSITION_BLOCKED',
      'lines.1.reason · required',
      'lines.3.reason · required',
      'lines.0.qty · qtyTooLarge',
      'lines.2.grnLineId · unknownLine',
    ]);
    // What is left is told to the screen as the receipt said it.
    expect(refused?.details?.slice(2)).toEqual(ofReceipt);
    expect(told(postingRefusal([said('damaged')], ofReceipt.slice(0, 1)))).toHaveLength(2);
  });
});

describe('what a posting hands over (P5 plan §7.6, §7.9)', () => {
  const STORE = id('64a0000000000000000000d1');
  const line = (over: object = {}) =>
    ({
      _id: id('64a0000000000000000000aa'),
      grnLineId: id(PENS),
      poLineId: id('64a0000000000000000000ee'),
      itemId: id('64a0000000000000000000ff'),
      itemCode: 'ITM-00001',
      itemName: { ar: 'أقلام جاف', en: 'Ball pens' },
      unitId: id('64a0000000000000000000e1'),
      unitName: { ar: 'قطعة', en: 'Piece' },
      qty: 3,
      reasonCode: 'damaged',
      reason: null,
      notes: 'الرف 9',
      unitPriceMinor: 18_550,
      movedStock: true,
      ...over,
    }) as Parameters<typeof returnLegsOf>[0]['lines'][number];

  it('is a correction to its order only where each line is one', () => {
    expect(correctsReceipt(because('entryError', 'entryError'))).toBe(true);
    for (const reason of ADMINISTRATION_SUPPLIER_RETURN_REASONS) {
      expect(correctsReceipt(because(reason)), reason).toBe(reason === 'entryError');
    }
    expect(correctsReceipt(because('entryError', 'damaged'))).toBe(false);
  });

  it('is every line to its receipt and its order, by theirs, also one that moved no stock', () => {
    const [first, second] = [
      line(),
      line({ grnLineId: id(PAPER), poLineId: id('64a0000000000000000000ed'), movedStock: false }),
    ];
    expect(goingBack([first, second])).toEqual([
      { grnLineId: PENS, poLineId: '64a0000000000000000000ee', qty: 3 },
      { grnLineId: PAPER, poLineId: '64a0000000000000000000ed', qty: 3 },
    ]);
  });

  it('is to the ledger what its receipt put into the stock, each at its place in the return, with its reason and no cost', () => {
    const [kept, words] = [id('64a0000000000000000000ab'), 'لون غير المتفق عليه'];
    const legs = returnLegsOf({
      warehouseId: STORE,
      lines: [
        line({ movedStock: false }),
        line({ _id: kept, qty: 2, reasonCode: 'other', reason: words }),
        line({ movedStock: false }),
        line(),
      ],
    });
    const leg = {
      warehouseId: STORE,
      itemId: id('64a0000000000000000000ff'),
      itemCode: 'ITM-00001',
      unitId: id('64a0000000000000000000e1'),
      kind: 'supplierReturn',
      unitCostMinor: null,
      currency: null,
    };
    expect(legs).toEqual([
      { ...leg, index: 1, lineId: kept, qty: 2, reasonCode: 'other', reason: words },
      { ...leg, index: 3, lineId: line()._id, qty: 3, reasonCode: 'damaged', reason: null },
    ]);
    expect(returnLegsOf({ warehouseId: STORE, lines: [line({ movedStock: false })] })).toEqual([]);
  });

  it('names itself by its number, and is our own fault without one', () => {
    const _id = id('64a0000000000000000000f3');
    expect(returnSourceOf({ _id, number: 'SRN-2026-000001' })).toEqual({
      docType: 'supplierReturn',
      docId: _id,
      docNumber: 'SRN-2026-000001',
    });
    expect(() => returnSourceOf({ _id, number: null })).toThrow(InternalError);
  });
});

describe('what a return keeps of its receipt (P5 plan §6.5)', () => {
  const receipt = {
    _id: RECEIPT,
    number: 'GRN-2026-000007',
    purchaseOrderId: id('64a0000000000000000000c1'),
    purchaseOrderNumber: 'PO-2026-000004',
    purchaseOrderBranchId: id('64a0000000000000000000b2'),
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

  it('is which one, of which order and whose, and of whom it bought', () => {
    const { _id, number, ...ofOrder } = receipt;
    expect(receiptFactsOf(receipt)).toEqual({
      goodsReceiptId: _id,
      goodsReceiptNumber: number,
      ...ofOrder,
    });
  });

  it('is our own fault of a receipt with no number: none that is posted lacks one', () => {
    expect(() => receiptFactsOf({ ...receipt, number: null })).toThrow(InternalError);
  });
});

describe('the lines a save stores (P5 plan §6.5)', () => {
  type Received = Parameters<typeof linesFrom>[0]['lines'][number];
  const [PIECE, REAM] = [id('64a0000000000000000000e1'), id('64a0000000000000000000e2')];
  const received = (line: string, over: object = {}): Received =>
    ({
      _id: id(line),
      poLineId: id(`${line.slice(0, 22)}ee`),
      itemId: id(`${line.slice(0, 22)}ff`),
      itemCode: 'ITM-00001',
      itemName: { ar: 'أقلام جاف', en: 'Ball pens' },
      unitId: PIECE,
      unitName: { ar: 'قطعة', en: 'Piece' },
      qty: 40,
      acceptedQty: 38,
      rejectedQty: 2,
      // The receipt's own words of what it refused, and none of the return's.
      reasonCode: 'damaged',
      reason: 'كرتونة مبللة',
      notes: 'الرف 9',
      returnedQty: 0,
      unitPriceMinor: 18_550,
      movedStock: true,
      ...over,
    }) as unknown as Received;
  const receipt = {
    _id: RECEIPT,
    lines: [
      received(PENS),
      received(PAPER, {
        itemCode: 'ITM-00002',
        unitId: REAM,
        unitName: null,
        unitPriceMinor: 0,
        movedStock: false,
      }),
      received(TONER),
    ],
  };
  const sent = (
    grnLineId: string,
    over: Partial<AdministrationSupplierReturnLine> = {},
  ): AdministrationSupplierReturnLine => ({ grnLineId, qty: 3, reasonCode: 'damaged', ...over });

  it('copy the receipt’s line, its item, its unit, its price and whether it moved stock, and say why themselves', () => {
    const [line] = linesFrom(
      receipt,
      [sent(PENS, { reasonCode: 'other', reason: 'لون غير المتفق عليه', notes: 'الرف 2' })],
      [],
    );
    expect(line).toEqual({
      _id: expect.any(Types.ObjectId) as Types.ObjectId,
      grnLineId: id(PENS),
      poLineId: receipt.lines[0]?.poLineId,
      itemId: receipt.lines[0]?.itemId,
      itemCode: 'ITM-00001',
      itemName: { ar: 'أقلام جاف', en: 'Ball pens' },
      unitId: PIECE,
      unitName: { ar: 'قطعة', en: 'Piece' },
      qty: 3,
      reasonCode: 'other',
      reason: 'لون غير المتفق عليه',
      notes: 'الرف 2',
      unitPriceMinor: 18_550,
      movedStock: true,
    });
  });

  it('stand as they were sent and in that order, and say nothing that was not said', () => {
    const lines = linesFrom(receipt, [sent(TONER, { qty: 38 }), sent(PAPER)], []);
    expect(lines.map((line) => [String(line.grnLineId), line.qty, line.movedStock])).toEqual([
      [TONER, 38, true],
      // Of an item that no store keeps: what moved none in moves none out.
      [PAPER, 3, false],
    ]);
    // `other` without its words is a draft's right (P5 plan §4.4).
    expect(lines.map(({ reason, notes }) => [reason, notes])).toEqual(
      lines.map(() => [null, null]),
    );
    expect(lines[1]).toMatchObject({ unitId: REAM, unitName: null, unitPriceMinor: 0 });
  });

  it('keep the words said beside any reason, not beside `other` alone', () => {
    const words = 'كرتونة مبللة';
    for (const reasonCode of ADMINISTRATION_SUPPLIER_RETURN_REASONS) {
      const [line] = linesFrom(receipt, [sent(PENS, { reasonCode, reason: words })], []);
      expect(line, reasonCode).toMatchObject({ reasonCode, reason: words });
    }
  });

  it('keep their ids by the receipt’s line, however it is spelled and wherever it is sent, and a new one takes its own', () => {
    const [pens, paper] = [new Types.ObjectId(), new Types.ObjectId()];
    const stored = [
      { _id: pens, grnLineId: id(PENS) },
      { _id: paper, grnLineId: id(PAPER) },
    ];
    const [toner, kept] = linesFrom(receipt, [sent(TONER), sent(PENS.toUpperCase())], stored);
    expect(kept?._id).toBe(pens);
    expect(kept?.grnLineId).toEqual(id(PENS));
    expect([String(pens), String(paper)]).not.toContain(String(toner?._id));
    expect(linesFrom(receipt, [], stored)).toEqual([]);
  });

  it('are our own fault where the receipt has no such line, or does not say whether it moved stock: never “it moved none”', () => {
    expect(() => linesFrom(receipt, [sent('64a0000000000000000000a9')], [])).toThrow(InternalError);
    const silent = { _id: RECEIPT, lines: [received(PENS, { movedStock: null })] };
    expect(() => linesFrom(silent, [sent(PENS)], [])).toThrow(InternalError);
  });
});

describe('what each receipt is told of its posted returns (P5 plan §6.12)', () => {
  const posted = (goodsReceiptId: string, number: string, over: object = {}) => ({
    _id: new Types.ObjectId(),
    number,
    branchId: id('64a0000000000000000000b1'),
    goodsReceiptId: id(goodsReceiptId),
    gaveBack: true,
    postedAt: new Date('2026-12-26T10:00:00.000Z'),
    lines: because('damaged', 'damaged', 'expired'),
    ...over,
  });
  const [ONE, OTHER] = ['64a0000000000000000000f2', '64a0000000000000000000f3'];

  it('is each of its own, whole and in the order they were read, and nothing of one that gave none back', () => {
    const [first, elsewhere, second] = [
      posted(ONE, 'SRN-2026-000002'),
      posted(OTHER, 'SRN-2026-000001', { gaveBack: false }),
      posted(ONE, 'SRN-2026-000003', { lines: because('entryError') }),
    ];
    const byReceipt = returnsByReceipt([first, elsewhere, second]);
    expect([...byReceipt.keys()]).toEqual([ONE, OTHER]);
    expect(byReceipt.get(ONE)).toEqual([
      {
        id: String(first._id),
        number: 'SRN-2026-000002',
        postedAt: first.postedAt,
        branchId: '64a0000000000000000000b1',
        gaveBack: true,
        reasonCodes: ['damaged', 'damaged', 'expired'],
      },
      expect.objectContaining({ id: String(second._id), reasonCodes: ['entryError'] }),
    ]);
    expect(byReceipt.get(OTHER)).toEqual([
      expect.objectContaining({ number: 'SRN-2026-000001', gaveBack: false }),
    ]);
    expect(returnsByReceipt([])).toEqual(new Map());
  });

  it('is our own fault of a posted one that lacks its number, its instant or what its order got', () => {
    for (const lacks of [{ number: null }, { postedAt: null }, { gaveBack: null }]) {
      expect(
        () => returnsByReceipt([posted(ONE, 'SRN-2026-000002', lacks)]),
        JSON.stringify(lacks),
      ).toThrow(InternalError);
    }
  });
});

describe('what a record offers (P5 plan §4.4)', () => {
  const offered = (
    status: AdministrationPostingStatus,
    [holds, reaches]: [boolean, boolean] = [true, true],
  ) =>
    supplierReturnActions(status, {
      holds: (key) => holds && key === CREATE,
      reaches: (key) => reaches && key === CREATE,
    });

  it('offers a draft’s edit, its posting and its cancel to whoever writes in its branch, and the signed copy alone once it is posted', () => {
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

  it('offers the form of a posted one to whoever reads it, wherever their key writes, and to nobody else', () => {
    // A key held over a department opens the record and reaches no branch.
    const forms = (status: AdministrationPostingStatus, held: string) =>
      supplierReturnActions(status, { holds: (key) => key === held, reaches: () => false });
    const enabled = { permission: VIEW, enabled: true, reason: null };
    expect(forms('posted', VIEW)).toEqual([{ key: 'print', ...enabled }]);
    expect(forms('posted', CREATE).map(({ key }) => key)).toEqual(['signedCopy']);
    for (const status of ['draft', 'cancelled'] as const) {
      expect(forms(status, VIEW), status).toEqual([]);
    }
  });
});
