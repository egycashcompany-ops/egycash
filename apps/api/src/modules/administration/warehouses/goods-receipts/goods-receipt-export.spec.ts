// The goods receipts' CSV file (P5 plan §8.3, §9.3, §12.1). Its columns, read cell by cell: their headings in
// both languages; a row per line, and one for a draft that has none yet; what was delivered, accepted,
// refused and returned, each in its own; and the prices, which have no column for a reader of no order, and
// an empty cell where the order is out of their reach or the receipt is not posted. Then what the file is
// read from, as it is sent, and its one audit row. Whose receipts it holds, and whose prices it says, is
// `goods-receipt.service.spec.ts`'s; what its cells go through is `csv-cells.spec.ts`'s.
import { EventEmitter } from 'node:events';
import {
  ADMINISTRATION_POSTING_STATUSES,
  ADMINISTRATION_REJECTION_REASONS,
  type Locale,
} from '@ecms/contracts';
import type { Response } from 'express';
import { Types } from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { branchScopeMatch } from '../../../../shared/base/branch-scope';
import type { ScopeSelector } from '../../../../shared/types';
import { csvRow } from '../../shared/csv-cells';
import type {
  AdministrationGoodsReceiptDoc,
  AdministrationGoodsReceiptLineSub,
} from './goods-receipt.model';

const mocks = vi.hoisted(() => ({ record: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));

const { goodsReceiptExportColumns, goodsReceiptRows, streamGoodsReceiptExport } =
  await import('./goods-receipt-export');

const [STORES_BRANCH, BUYERS_BRANCH] = ['64a0000000000000000000b1', '64a0000000000000000000b2'];
const id = (hex: string) => new Types.ObjectId(hex);

/** Ten came: eight taken in, two sent back at the gate; and three of the eight returned since. */
const line = (over: object = {}): AdministrationGoodsReceiptLineSub =>
  ({
    itemCode: 'ITM-00001',
    itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
    unitName: { ar: 'رزمة', en: 'Ream' },
    qty: 10,
    acceptedQty: 8,
    rejectedQty: 2,
    reasonCode: 'damaged',
    reason: 'مبلل',
    returnedQty: 3,
    unitPriceMinor: 12_50,
    ...over,
  }) as unknown as AdministrationGoodsReceiptLineSub;
const receipt = (over: object = {}): AdministrationGoodsReceiptDoc =>
  ({
    _id: new Types.ObjectId(),
    number: 'GRN-2026-000007',
    status: 'posted',
    businessDate: new Date('2026-12-20T00:00:00.000Z'),
    branchId: id(STORES_BRANCH),
    branch: { code: '80', name: { ar: 'فرع أ', en: 'Branch A' } },
    warehouse: { code: '01', name: { ar: 'المخزن الرئيسي', en: 'Main store' } },
    purchaseOrderNumber: 'PO-2026-000004',
    purchaseOrderBranchId: id(BUYERS_BRANCH),
    supplier: { code: 'SUP-00001', name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' } },
    currency: 'EGP',
    deliveryNoteNo: '0012',
    postedByName: 'سالم تجريبي',
    lines: [line()],
    ...over,
  }) as unknown as AdministrationGoodsReceiptDoc;
const everyBranch = () => true;

/** A receipt's rows, each cell under its heading. */
const cells = (
  doc: AdministrationGoodsReceiptDoc,
  seesPricesOf: ((branchId: unknown) => boolean) | null = null,
  locale: Locale = 'en',
): Record<string, string>[] =>
  goodsReceiptRows(doc).map((row) =>
    Object.fromEntries(
      goodsReceiptExportColumns(seesPricesOf).map((column) => [
        column[locale],
        column.cell(row, locale),
      ]),
    ),
  );

const COLUMNS = [
  ['Goods receipt', 'رقم إذن الاستلام'],
  ['Status', 'الحالة'],
  ['Date', 'التاريخ'],
  ['Branch', 'الفرع'],
  ['Warehouse code', 'كود المخزن'],
  ['Warehouse', 'المخزن'],
  ['Purchase order', 'رقم أمر الشراء'],
  ['Supplier code', 'كود المورد'],
  ['Supplier', 'المورد'],
  ['Supplier’s delivery-note number', 'رقم إذن تسليم المورد'],
  ['Line number', 'رقم البند'],
  ['Item code', 'كود الصنف'],
  ['Item', 'الصنف'],
  ['Unit', 'الوحدة'],
  ['Delivered by the supplier', 'المُسلَّم من المورد'],
  ['Accepted quantity', 'الكمية المقبولة'],
  ['Refused quantity', 'الكمية المرفوضة'],
  ['Reason for refusal', 'سبب الرفض'],
  ['Reason in words', 'توضيح السبب'],
  ['Returned quantity', 'الكمية المرتجعة'],
  ['Posted by', 'رحَّله'],
];
const PRICES = [
  ['Unit price before tax', 'سعر الوحدة قبل الضريبة'],
  ['Value of the accepted quantity before tax', 'قيمة الكمية المقبولة قبل الضريبة'],
  ['Currency', 'العملة'],
];

describe('the columns (P5 plan §8.3)', () => {
  it('stand in this order, headed in the reader’s language, the prices last and only for a reader of orders', () => {
    // Written out in both: an Arabic heading over another column's figures would mislead its reader.
    const headings = (sees: typeof everyBranch | null) =>
      goodsReceiptExportColumns(sees).map(({ en, ar }) => [en, ar]);
    expect(headings(null)).toEqual(COLUMNS);
    // One who reads some orders has the three columns, whichever branches those are.
    expect(headings(everyBranch)).toEqual([...COLUMNS, ...PRICES]);
    expect(headings(() => false)).toEqual([...COLUMNS, ...PRICES]);
  });

  it('say one line whole, in Arabic and in English, the same figures and dates in both', () => {
    // Ten came, eight stayed at 12.50 each: 100.00, not 125.00.
    const figures = ['12.50', '100.00', 'EGP'];
    expect(Object.values(cells(receipt(), everyBranch, 'ar')[0] ?? {})).toEqual(
      [
        ['GRN-2026-000007', 'مُرحَّل', '2026-12-20', 'فرع أ', '01', 'المخزن الرئيسي'],
        ['PO-2026-000004', 'SUP-00001', 'مكتبة النخيل', '0012'],
        ['1', 'ITM-00001', 'ورق تصوير', 'رزمة', '10', '8', '2', 'تالف', 'مبلل', '3'],
        ['سالم تجريبي', ...figures],
      ].flat(),
    );
    expect(Object.values(cells(receipt(), everyBranch)[0] ?? {})).toEqual(
      [
        ['GRN-2026-000007', 'Posted', '2026-12-20', 'Branch A', '01', 'Main store'],
        ['PO-2026-000004', 'SUP-00001', 'Palm Stationers', '0012'],
        ['1', 'ITM-00001', 'Copy paper', 'Ream', '10', '8', '2', 'Damaged', 'مبلل', '3'],
        ['سالم تجريبي', ...figures],
      ].flat(),
    );
  });

  it('name every status and every reason of a refusal in both languages, as the screens do', () => {
    const statuses = (locale: Locale, heading: string) =>
      ADMINISTRATION_POSTING_STATUSES.map(
        (status) => cells(receipt({ status }), null, locale)[0]?.[heading],
      );
    expect(statuses('ar', 'الحالة')).toEqual(['مسودة', 'مُرحَّل', 'ملغى']);
    expect(statuses('en', 'Status')).toEqual(['Draft', 'Posted', 'Cancelled']);
    const reasons = (locale: Locale, heading: string) =>
      ADMINISTRATION_REJECTION_REASONS.map((reasonCode) => [
        reasonCode,
        cells(receipt({ lines: [line({ reasonCode })] }), null, locale)[0]?.[heading],
      ]);
    expect(reasons('ar', 'سبب الرفض')).toEqual([
      ['damaged', 'تالف'],
      ['offSpec', 'مخالف للمواصفات'],
      ['expired', 'منتهي الصلاحية'],
      ['surplus', 'زائد عن المطلوب'],
      ['other', 'أخرى'],
    ]);
    expect(reasons('en', 'Reason for refusal')).toEqual([
      ['damaged', 'Damaged'],
      ['offSpec', 'Off specification'],
      ['expired', 'Expired'],
      ['surplus', 'Surplus'],
      ['other', 'Other'],
    ]);
  });

  it('leave empty what a draft does not say yet, and what nobody said', () => {
    const [row] = cells(
      receipt({
        status: 'draft',
        number: null,
        businessDate: null,
        deliveryNoteNo: null,
        postedByName: null,
        lines: [line({ unitName: null, reasonCode: null, reason: null, returnedQty: 0 })],
      }),
    );
    const empty = Object.entries(row ?? {}).filter(([, cell]) => cell === '');
    expect(empty.map(([heading]) => heading)).toEqual([
      'Goods receipt',
      'Date',
      'Supplier’s delivery-note number',
      'Unit',
      'Reason for refusal',
      'Reason in words',
      'Posted by',
    ]);
    expect(row?.['Returned quantity']).toBe('0');
  });

  it('keep what somebody typed as text: each name, a store’s code, a note’s number and a reason’s words', () => {
    const columns = goodsReceiptExportColumns(everyBranch);
    expect(columns.filter(({ typed }) => typed === true).map(({ en }) => en)).toEqual([
      'Branch',
      'Warehouse code',
      'Warehouse',
      'Supplier',
      'Supplier’s delivery-note number',
      'Item',
      'Unit',
      'Reason in words',
      'Posted by',
    ]);
    const [row] = goodsReceiptRows(receipt());
    if (row === undefined) throw new Error('a receipt has a row');
    // Digits alone keep their zeros, and an amount stays a number.
    expect(csvRow(columns, row, 'en')).toMatch(
      /,'01,Main store,.*,'0012,1,.*,12\.50,100\.00,EGP\n$/,
    );
  });
});

describe('the prices (P5 plan §9.3)', () => {
  const prices = (over: object, sees: (branchId: unknown) => boolean = everyBranch) =>
    cells(receipt(over), sees).map((row) => PRICES.map(([heading = '']) => row[heading]));

  it('are shown where the key reaches the branch that bought, never by the store’s', () => {
    const of = (branch: string) => (asked: unknown) => String(asked) === branch;
    expect(prices({}, of(BUYERS_BRANCH))).toEqual([['12.50', '100.00', 'EGP']]);
    expect(prices({}, of(STORES_BRANCH))).toEqual([['', '', '']]);
  });

  it('are of a posted receipt alone: a draft and a cancelled one say none to anybody', () => {
    for (const status of ['draft', 'cancelled']) {
      expect(prices({ status }), status).toEqual([['', '', '']]);
    }
  });

  it('are said in the order’s own currency', () => {
    expect(prices({ currency: 'USD' })).toEqual([['12.50', '100.00', 'USD']]);
  });

  it('value what was accepted: nothing of a line that was all refused, whose price still stands', () => {
    expect(prices({ lines: [line({ acceptedQty: 0, rejectedQty: 10, returnedQty: 0 })] })).toEqual([
      ['12.50', '0.00', 'EGP'],
    ]);
  });
});

describe('the rows', () => {
  it('are one per line, numbered as the receipt lists them, each with what its receipt says', () => {
    const rows = cells(
      receipt({
        lines: [line(), line({ itemCode: 'ITM-00002' }), line({ itemCode: 'ITM-00003', qty: 4 })],
      }),
    );
    expect(rows.map((row) => [row['Goods receipt'], row['Line number'], row['Item code']])).toEqual(
      [
        ['GRN-2026-000007', '1', 'ITM-00001'],
        ['GRN-2026-000007', '2', 'ITM-00002'],
        ['GRN-2026-000007', '3', 'ITM-00003'],
      ],
    );
  });

  it('hold a draft that has no line yet: one row, its line’s cells empty, a price among them', () => {
    const rows = cells(receipt({ status: 'draft', number: null, lines: [] }), everyBranch);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ Status: 'Draft', Supplier: 'Palm Stationers' });
    const ofLine = [...COLUMNS.slice(10, 20), ...PRICES].map(([heading = '']) => heading);
    expect(ofLine.map((heading) => rows[0]?.[heading])).toEqual(ofLine.map(() => ''));
  });
});

describe('what it is read from', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is every receipt found within the scope, newest first as the register is, under a limit', async () => {
    // Loaded here: the repository's model brings its features' own with it, and the file needs none.
    const { AdministrationGoodsReceiptModel } = await import('./goods-receipt.model');
    const { administrationGoodsReceiptRepository: repository } =
      await import('./goods-receipt.repository');
    const said: unknown[][] = [];
    const query: object = new Proxy(
      {},
      {
        get:
          (_, name: string) =>
          (...args: unknown[]) => {
            said.push([name, ...args]);
            return name === 'cursor' ? 'the cursor' : query;
          },
      },
    );
    const find = vi.spyOn(AdministrationGoodsReceiptModel, 'find').mockReturnValue(query as never);
    const scope: ScopeSelector = {
      scope: 'branch',
      userId: STORES_BRANCH,
      branchId: STORES_BRANCH,
      departmentId: null,
      sectionId: null,
    };
    expect(repository.toExport({ status: { $in: ['posted'] } }, scope)).toBe('the cursor');
    expect(find.mock.calls).toEqual([
      [{ $and: [{ isDeleted: false }, branchScopeMatch(scope), { status: { $in: ['posted'] } }] }],
    ]);
    expect(said).toEqual([
      ['sort', { createdAt: -1, _id: -1 }],
      // A minute at most, and the server's disk for what its memory does not hold.
      ['setOptions', { maxTimeMS: 60_000, allowDiskUse: true }],
      ['lean'],
      ['cursor'],
    ]);
    // The second key breaks a tie of the first, and never the other way round.
    expect(Object.keys(said[0]?.[1] ?? {})).toEqual(['createdAt', '_id']);
  });
});

describe('the download', () => {
  /** A response that takes `room` writes, then says its client has left. */
  class FakeResponse extends EventEmitter {
    destroyed = false;
    ended = false;
    body = '';
    readonly headers = new Map<string, string>();
    readonly req: { method: string };
    constructor(
      method = 'GET',
      private room = Infinity,
    ) {
      super();
      this.req = { method };
      this.destroyed = room === 0;
    }
    setHeader(name: string, value: string): void {
      expect(this.body, 'every header before the first byte').toBe('');
      this.headers.set(name, value);
    }
    write(chunk: string): boolean {
      this.body += chunk;
      this.room -= 1;
      if (this.room > 0) return true;
      setImmediate(() => this.emit('close'));
      return false;
    }
    end(): void {
      this.ended = true;
    }
  }
  const QUERY = { status: ['posted' as const], search: 'GRN-2026' };
  const two = [receipt({ lines: [line(), line({ itemCode: 'ITM-00002' })] }), receipt()];
  const closed = vi.fn(async () => undefined);
  const opened = vi.fn();
  /** The receipts as a cursor hands them over, breaking after `breaksAfter` of them. */
  const found = (docs: AdministrationGoodsReceiptDoc[], breaksAfter = Infinity) => ({
    seesPricesOf: everyBranch,
    cursor: () => {
      opened();
      return {
        async *[Symbol.asyncIterator]() {
          for (const [i, doc] of docs.entries()) {
            if (i >= breaksAfter) throw new Error('cursor id not found');
            yield await Promise.resolve(doc);
          }
        },
        close: closed,
      };
    },
  });
  const send = (
    res: FakeResponse,
    receipts: Parameters<typeof streamGoodsReceiptExport>[1] = found(two),
  ) => streamGoodsReceiptExport(res as unknown as Response, receipts, QUERY as never, 'ar');
  const audited = (rowCount: number, completed: boolean) => ({
    entityRef: { moduleId: 'administration', entityType: 'goodsReceipt', entityId: 'export' },
    action: 'export',
    changes: [
      { field: 'rowCount', old: null, new: rowCount },
      { field: 'completed', old: null, new: completed },
      { field: 'filter', old: null, new: JSON.stringify(QUERY) },
    ],
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.record.mockResolvedValue(undefined);
  });

  it('is private, stored by nobody, and named by its day in Cairo', async () => {
    // Half an hour after midnight there, and still the day before in UTC.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-20T22:30:00.000Z') });
    const res = new FakeResponse();
    await send(res).finally(() => vi.useRealTimers());
    expect(Object.fromEntries(res.headers)).toEqual({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="goods-receipts-2026-12-21.csv"',
      'Cache-Control': 'private, no-store',
    });
  });

  it('is a row per line of every receipt, in order, audited once it has gone, by its rows', async () => {
    const res = new FakeResponse();
    mocks.record.mockImplementation(() => {
      expect(res.ended, 'the reader never waits for the audit').toBe(true);
      return Promise.resolve();
    });
    await send(res);
    const [header = '', ...rows] = res.body.trimEnd().split('\n');
    expect(header.startsWith('\uFEFF')).toBe(true);
    expect(res.body.lastIndexOf('\uFEFF')).toBe(0);
    expect(header).toContain('رقم إذن الاستلام');
    expect(rows.map((row) => /ITM-\d+/.exec(row)?.[0])).toEqual([
      'ITM-00001',
      'ITM-00002',
      'ITM-00001',
    ]);
    expect(mocks.record.mock.calls).toEqual([[audited(3, true)]]);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('guards and escapes what somebody typed, and has no word of a price for a reader of no order', async () => {
    const hostile = receipt({
      deliveryNoteNo: '=1+1',
      lines: [line({ itemName: { ar: 'ورق, A4', en: 'x' }, reason: '-2 "مبلل"' })],
    });
    const res = new FakeResponse();
    await send(res, { ...found([hostile]), seesPricesOf: null });
    const [header = '', row = ''] = res.body.trimEnd().split('\n');
    for (const cell of [",'=1+1,", ',"ورق, A4",', `,"'-2 ""مبلل""",`]) expect(row).toContain(cell);
    expect(header).not.toMatch(/سعر|قيمة|العملة/);
    expect(row).not.toMatch(/12\.50|100\.00|EGP/);
  });

  it('answers HEAD with the same headers: nothing read, no byte and no audit row', async () => {
    const [get, head] = [new FakeResponse(), new FakeResponse('HEAD')];
    await send(get);
    vi.clearAllMocks();
    await send(head);
    expect(head.headers).toEqual(get.headers);
    expect([head.body, head.ended]).toEqual(['', true]);
    for (const mock of [opened, mocks.record]) expect(mock).not.toHaveBeenCalled();
  });

  it.each([
    ['before the first byte', 0, 0],
    ['at the headers', 1, 0],
    ['part-way through a receipt', 2, 0],
    ['after a row of it', 3, 1],
  ])('left %s, is audited as not completed, with the rows that went', async (_, room, rows) => {
    await send(new FakeResponse('GET', room));
    expect(mocks.record.mock.calls).toEqual([[audited(rows, false)]]);
    // What was opened was closed.
    expect(closed.mock.calls).toHaveLength(opened.mock.calls.length);
  });

  it('whose read breaks is audited by what went, then fails as it did, and is not ended as if whole', async () => {
    const res = new FakeResponse();
    await expect(send(res, found(two, 1))).rejects.toThrow('cursor id not found');
    expect(mocks.record.mock.calls).toEqual([[audited(2, false)]]);
    expect(res.ended).toBe(false);
    expect(closed).toHaveBeenCalledTimes(1);
  });
});
