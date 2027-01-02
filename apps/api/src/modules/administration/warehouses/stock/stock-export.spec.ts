// The stock's two CSV files (P5 plan §8.3, §12.1). Their columns, read cell by cell: their headings in both
// languages; what every kind of movement and every reason is called, a reason by the kind it stands on; a
// quantity with its sign; the clock in Cairo; a name that is not there; and what a reader may not see, which
// has no column. Then each file as it is sent: that its names are read before a header is set and for no
// HEAD request, and one audit row for each download, whole, left part-way or broken. Whose rows and whose
// names they are is `stock.service.spec.ts`'s, and what the cells go through `csv-cells.spec.ts`'s.
import { EventEmitter } from 'node:events';
import {
  ADMINISTRATION_STOCK_ADJUSTMENT_REASONS,
  ADMINISTRATION_STOCK_MOVEMENT_KINDS,
  ADMINISTRATION_STOCK_RETURN_REASONS,
  ADMINISTRATION_SUPPLIER_RETURN_REASONS,
  directionOf,
  type AdministrationStockMovementKind,
  type Locale,
  type LocalizedString,
} from '@ecms/contracts';
import type { Response } from 'express';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { csvRow } from '../../shared/csv-cells';
import type { AdministrationStockMovementDoc } from './stock-movement.model';
import type { StockBalanceFileRow } from './stock-reads';

const mocks = vi.hoisted(() => ({ record: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));

const {
  stockBalanceExportColumns,
  stockMovementExportColumns,
  streamStockBalanceExport,
  streamStockMovementExport,
} = await import('./stock-export');
type BalanceLabels = Parameters<typeof stockBalanceExportColumns>[0];
type MovementLabels = Parameters<typeof stockMovementExportColumns>[0];

const [STORE, PEN, PIECE, OFFICE, SALEM, RECEIPT, ISSUE] = [
  '64a0000000000000000000d1',
  '64a0000000000000000000c1',
  '64a0000000000000000000e1',
  '64a0000000000000000000a7',
  '64a000000000000000000011',
  '64a0000000000000000000f1',
  '64a0000000000000000000b2',
];
const id = (hex: string) => new Types.ObjectId(hex);

const stores = new Map([
  [
    STORE,
    {
      snap: {
        code: '01',
        name: { ar: 'المخزن الرئيسي', en: 'Main store' },
        branchName: { ar: 'فرع أ', en: 'Branch A' },
      },
    },
  ],
]) as unknown as BalanceLabels['stores'];
const categories = new Map([[OFFICE, { name: { ar: 'أدوات مكتبية', en: 'Stationery' } }]]);
const units = new Map([[PIECE, { ar: 'قطعة', en: 'Piece' }]]);

const held = (over: object = {}): StockBalanceFileRow =>
  ({
    warehouseId: id(STORE),
    itemId: id(PEN),
    branchId: id('64a0000000000000000000b1'),
    onHandQty: 12,
    // Half an hour into the day after, in Cairo.
    lastMovementAt: new Date('2026-12-20T22:30:00.000Z'),
    warehouse: { code: '01', name: { ar: 'المخزن الرئيسي', en: 'Main store' } },
    item: {
      code: 'ITM-00001',
      name: { ar: 'قلم أزرق', en: 'Blue pen' },
      unitId: id(PIECE),
      minQty: 5,
      categoryId: id(OFFICE),
    },
    ...over,
  }) as StockBalanceFileRow;
const balanceLabels = (over: Partial<BalanceLabels> = {}): BalanceLabels => ({
  stores,
  categories,
  units,
  onOrder: null,
  ...over,
});

const moved = (over: object = {}): AdministrationStockMovementDoc =>
  ({
    _id: new Types.ObjectId(),
    warehouseId: id(STORE),
    itemId: id(PEN),
    kind: 'goodsReceipt',
    direction: 'in',
    qty: 12,
    source: { docType: 'goodsReceipt', docId: id(RECEIPT), docNumber: 'GRN-2026-000007' },
    at: new Date('2026-12-20T22:05:00.000Z'),
    byUserId: id(SALEM),
    reasonCode: null,
    reason: null,
    unitCostMinor: 12_50,
    currency: 'EGP',
    ...over,
  }) as unknown as AdministrationStockMovementDoc;
const movementLabels = (over: object = {}): MovementLabels =>
  ({
    stores,
    items: new Map([
      [
        PEN,
        {
          snap: {
            itemCode: 'ITM-00001',
            itemName: { ar: 'قلم أزرق', en: 'Blue pen' },
            unitName: { ar: 'قطعة', en: 'Piece' },
          },
        },
      ],
    ]),
    people: new Map([[SALEM, { displayName: { ar: 'سالم تجريبي', en: 'Salem Test' } }]]),
    departments: new Map([[ISSUE, { ar: '=الحسابات', en: '=Accounts' }]]),
    showsCosts: false,
    ...over,
  }) as unknown as MovementLabels;

/** A row, each cell under its heading. */
const balance = (
  row: StockBalanceFileRow,
  labels: BalanceLabels = balanceLabels(),
  locale: Locale = 'en',
): Record<string, string> =>
  Object.fromEntries(
    stockBalanceExportColumns(labels).map((column) => [column[locale], column.cell(row, locale)]),
  );
const movement = (
  row: AdministrationStockMovementDoc,
  labels: MovementLabels = movementLabels(),
  locale: Locale = 'en',
): Record<string, string> =>
  Object.fromEntries(
    stockMovementExportColumns(labels).map((column) => [column[locale], column.cell(row, locale)]),
  );
const headings = (columns: readonly LocalizedString[]) => columns.map(({ en, ar }) => [en, ar]);
const typed = (columns: readonly { en: string; typed?: true }[]) =>
  columns.filter((column) => column.typed === true).map(({ en }) => en);

const BALANCE_COLUMNS = [
  ['Warehouse code', 'كود المخزن'],
  ['Warehouse', 'المخزن'],
  ['Branch', 'الفرع'],
  ['Item code', 'كود الصنف'],
  ['Item', 'الصنف'],
  ['Category', 'التصنيف'],
  ['Unit', 'الوحدة'],
  ['On hand', 'الرصيد'],
  ['Minimum', 'الحد الأدنى'],
  ['Level', 'المستوى'],
  ['Last movement', 'آخر حركة'],
];
const MOVEMENT_COLUMNS = [
  ['Date', 'التاريخ'],
  ['Time', 'الوقت'],
  ['Document number', 'رقم المستند'],
  ['Movement', 'الحركة'],
  ['Warehouse code', 'كود المخزن'],
  ['Warehouse', 'المخزن'],
  ['Branch', 'الفرع'],
  ['Item code', 'كود الصنف'],
  ['Item', 'الصنف'],
  ['Unit', 'الوحدة'],
  ['Quantity', 'الكمية'],
  ['Reason', 'السبب'],
  ['Reason in words', 'توضيح السبب'],
  ['Asking department', 'الإدارة الطالبة'],
  ['By', 'بواسطة'],
];

describe('the balances’ columns (P5 plan §8.3)', () => {
  it('stand in this order, headed in the reader’s language, with what is on order last and only where it is said', () => {
    // Written out in both: an Arabic heading over another column's figures would mislead its reader.
    expect(headings(stockBalanceExportColumns(balanceLabels()))).toEqual(BALANCE_COLUMNS);
    expect(headings(stockBalanceExportColumns(balanceLabels({ onOrder: () => 0 })))).toEqual([
      ...BALANCE_COLUMNS,
      ['On order', 'قيد التوريد'],
    ]);
  });

  it('say one row whole, in Arabic and in English, the same figures and dates in both', () => {
    const labels = balanceLabels({ onOrder: () => 30 });
    expect(Object.values(balance(held({ onHandQty: 5 }), labels, 'ar'))).toEqual(
      [
        ['01', 'المخزن الرئيسي', 'فرع أ', 'ITM-00001', 'قلم أزرق', 'أدوات مكتبية', 'قطعة'],
        ['5', '5', 'بلغ الحد الأدنى', '2026-12-21', '30'],
      ].flat(),
    );
    expect(Object.values(balance(held({ onHandQty: 5 }), labels))).toEqual(
      [
        ['01', 'Main store', 'Branch A', 'ITM-00001', 'Blue pen', 'Stationery', 'Piece'],
        ['5', '5', 'At or below minimum', '2026-12-21', '30'],
      ].flat(),
    );
  });

  it('call a balance out at nothing, with a minimum or without, and low at its minimum or under it', () => {
    const level = (onHandQty: number, minQty: number | null, locale: Locale) => {
      const row = held({ onHandQty, item: { ...held().item, minQty } });
      const cells = balance(row, balanceLabels(), locale);
      return [cells.Minimum ?? cells['الحد الأدنى'], cells.Level ?? cells['المستوى']];
    };
    expect([level(0, 5, 'en'), level(0, null, 'en'), level(0, 0, 'en')]).toEqual([
      ['5', 'Out of stock'],
      ['', 'Out of stock'],
      ['0', 'Out of stock'],
    ]);
    expect([level(5, 5, 'en'), level(1, 5, 'en')]).toEqual([
      ['5', 'At or below minimum'],
      ['5', 'At or below minimum'],
    ]);
    expect([level(6, 5, 'en'), level(1, null, 'en')]).toEqual([
      ['5', ''],
      ['', ''],
    ]);
    expect(level(0, 5, 'ar')).toEqual(['5', 'نفد الرصيد']);
  });

  it('say 0 of what has nothing to come, and nothing of a row that nobody asked the orders about', () => {
    const onOrder = (answer: number | null) =>
      balance(held(), balanceLabels({ onOrder: () => answer }))['On order'];
    expect([onOrder(7), onOrder(0), onOrder(null)]).toEqual(['7', '0', '']);
    const asked = vi.fn(() => 1);
    const row = held();
    balance(row, balanceLabels({ onOrder: asked }));
    expect(asked.mock.calls).toEqual([[row]]);
  });

  it('keep a row whose names were not among those read: it says its own, and the rest is empty', () => {
    const cells = balance(held(), {
      stores: new Map(),
      categories: new Map(),
      units: new Map(),
      onOrder: null,
    });
    expect(Object.keys(cells).filter((heading) => cells[heading] === '')).toEqual([
      'Branch',
      'Category',
      'Unit',
      'Level',
    ]);
    expect(cells).toMatchObject({ Warehouse: 'Main store', Item: 'Blue pen', 'On hand': '12' });
  });

  it('keep what somebody typed as text: a store’s code too, which may be digits alone', () => {
    expect(typed(stockBalanceExportColumns(balanceLabels({ onOrder: () => 0 })))).toEqual([
      'Warehouse code',
      'Warehouse',
      'Branch',
      'Item',
      'Category',
      'Unit',
    ]);
    expect(csvRow(stockBalanceExportColumns(balanceLabels()), held(), 'en')).toMatch(/^'01,Main/);
  });
});

describe('the movements’ columns (P5 plan §8.3)', () => {
  it('stand in this order, headed in the reader’s language, a cost last and only for whoever sees it', () => {
    expect(headings(stockMovementExportColumns(movementLabels()))).toEqual(MOVEMENT_COLUMNS);
    expect(headings(stockMovementExportColumns(movementLabels({ showsCosts: true })))).toEqual([
      ...MOVEMENT_COLUMNS,
      ['Unit cost before tax', 'تكلفة الوحدة قبل الضريبة'],
      ['Currency', 'العملة'],
    ]);
  });

  it('say one row whole, in Arabic and in English, the same figures and dates in both', () => {
    const labels = movementLabels({ showsCosts: true });
    const row = moved({
      kind: 'writeOff',
      direction: 'out',
      reasonCode: 'other',
      reason: 'سقط من الرف',
      source: { docType: 'stockAdjustment', docId: id(PEN), docNumber: 'ADJ-2026-000003' },
    });
    expect(Object.values(movement(row, labels, 'ar'))).toEqual(
      [
        ['2026-12-21', '00:05', 'ADJ-2026-000003', 'هالك', '01', 'المخزن الرئيسي', 'فرع أ'],
        ['ITM-00001', 'قلم أزرق', 'قطعة', '-12', 'أخرى', 'سقط من الرف', '', 'سالم تجريبي'],
        ['12.50', 'EGP'],
      ].flat(),
    );
    expect(Object.values(movement(row, labels))).toEqual(
      [
        ['2026-12-21', '00:05', 'ADJ-2026-000003', 'Write-off', '01', 'Main store', 'Branch A'],
        ['ITM-00001', 'Blue pen', 'Piece', '-12', 'Other', 'سقط من الرف', '', 'Salem Test'],
        ['12.50', 'EGP'],
      ].flat(),
    );
  });

  it('name the department that asked, by the document that moved the goods, and none where there is none', () => {
    const source = { docType: 'stockIssue', docId: id(ISSUE), docNumber: 'ISS-2027-000001' };
    const issued = moved({ kind: 'issue', direction: 'out', source });
    expect(movement(issued)['Asking department']).toBe('=Accounts');
    expect(movement(issued, movementLabels(), 'ar')['الإدارة الطالبة']).toBe('=الحسابات');
    expect(movement(moved())['Asking department']).toBe('');
  });

  it('name every kind as the stock’s own list does, no two alike (P5 plan §5)', () => {
    const words = (locale: Locale, heading: string) =>
      Object.fromEntries(
        ADMINISTRATION_STOCK_MOVEMENT_KINDS.map((kind) => [
          kind,
          movement(moved({ kind }), movementLabels(), locale)[heading],
        ]),
      );
    expect(words('ar', 'الحركة')).toEqual({
      openingBalance: 'رصيد افتتاحي',
      goodsReceipt: 'توريد',
      supplierReturn: 'مرتجع مشتريات',
      issue: 'صرف',
      issueReturn: 'مرتجع صرف',
      adjustmentIn: 'تسوية بالزيادة',
      adjustmentOut: 'تسوية بالنقص',
      writeOff: 'هالك',
    });
    expect(words('en', 'Movement')).toEqual({
      openingBalance: 'Opening balance',
      goodsReceipt: 'Receipt',
      supplierReturn: 'Supplier return',
      issue: 'Issue',
      issueReturn: 'Stock return',
      adjustmentIn: 'Adjustment in',
      adjustmentOut: 'Adjustment out',
      writeOff: 'Write-off',
    });
  });

  it('name every reason by the kind it stands on: a return’s «تالف» is a write-off’s «تلف» (P5 plan §5)', () => {
    const REASONS: Partial<Record<AdministrationStockMovementKind, readonly string[]>> = {
      supplierReturn: ADMINISTRATION_SUPPLIER_RETURN_REASONS,
      issueReturn: ADMINISTRATION_STOCK_RETURN_REASONS,
      ...ADMINISTRATION_STOCK_ADJUSTMENT_REASONS,
    };
    const words = (locale: Locale, heading: string) =>
      Object.fromEntries(
        Object.entries(REASONS).map(([kind, reasons]) => [
          kind,
          Object.fromEntries(
            reasons.map((reasonCode) => [
              reasonCode,
              movement(moved({ kind, reasonCode }), movementLabels(), locale)[heading],
            ]),
          ),
        ]),
      );
    expect(words('ar', 'السبب')).toEqual({
      supplierReturn: {
        damaged: 'تالف',
        offSpec: 'مخالف للمواصفات',
        expired: 'منتهي الصلاحية',
        entryError: 'خطأ في إدخال الاستلام',
        other: 'أخرى',
      },
      issueReturn: {
        surplus: 'زائد عن الحاجة',
        issuedInError: 'صُرف خطأً',
        defective: 'عيب في الصنف',
        other: 'أخرى',
      },
      adjustmentIn: {
        samples: 'عينات أو تبرعات',
        lateOpening: 'رصيد افتتاحي متأخر',
        replacement: 'بدل مرتجع',
        entryCorrection: 'تصحيح إدخال',
        other: 'أخرى',
      },
      adjustmentOut: {
        entryCorrection: 'تصحيح إدخال',
        issuedOnPaper: 'صُرف على الورق',
        other: 'أخرى',
      },
      writeOff: { damaged: 'تلف', expired: 'انتهاء صلاحية', lost: 'فقد', other: 'أخرى' },
    });
    expect(words('en', 'Reason')).toEqual({
      supplierReturn: {
        damaged: 'Damaged',
        offSpec: 'Off specification',
        expired: 'Expired',
        entryError: 'Receipt typed wrong',
        other: 'Other',
      },
      issueReturn: {
        surplus: 'Surplus',
        issuedInError: 'Issued in error',
        defective: 'Defective',
        other: 'Other',
      },
      adjustmentIn: {
        samples: 'Samples or gifts',
        lateOpening: 'Late opening balance',
        replacement: 'Replacement of returned goods',
        entryCorrection: 'Entry correction',
        other: 'Other',
      },
      adjustmentOut: {
        entryCorrection: 'Entry correction',
        issuedOnPaper: 'Issued on paper',
        other: 'Other',
      },
      writeOff: { damaged: 'Damaged', expired: 'Expired', lost: 'Lost', other: 'Other' },
    });
    // None on a receipt; and one that a later version wrote is told as it stands, never dropped.
    expect(movement(moved()).Reason).toBe('');
    expect(movement(moved({ kind: 'writeOff', reasonCode: 'stolen' })).Reason).toBe('stolen');
  });

  it('write what went out below nought and what came in above it, so that the column adds up', () => {
    const quantity = (kind: AdministrationStockMovementKind) =>
      movement(moved({ kind, direction: directionOf(kind, 'onHand') })).Quantity;
    expect(ADMINISTRATION_STOCK_MOVEMENT_KINDS.map((kind) => [kind, quantity(kind)])).toEqual([
      ['openingBalance', '12'],
      ['goodsReceipt', '12'],
      ['supplierReturn', '-12'],
      ['issue', '-12'],
      ['issueReturn', '12'],
      ['adjustmentIn', '12'],
      ['adjustmentOut', '-12'],
      ['writeOff', '-12'],
    ]);
    // A number still, past the guard that a formula is held by.
    const out = csvRow(
      stockMovementExportColumns(movementLabels()),
      moved({ direction: 'out' }),
      'en',
    );
    expect(out).toContain(',-12,');
  });

  it('tell the day and the hour in Cairo, in winter and in summer, and midnight as 00:00', () => {
    const when = (at: string) => {
      const { Date: day, Time: time } = movement(moved({ at: new Date(at) }));
      return `${day ?? ''} ${time ?? ''}`;
    };
    expect(when('2026-12-20T22:05:00.000Z')).toBe('2026-12-21 00:05');
    expect(when('2026-12-20T21:59:59.000Z')).toBe('2026-12-20 23:59');
    expect(when('2026-08-31T21:00:00.000Z')).toBe('2026-09-01 00:00');
    expect(when('2026-08-31T12:30:00.000Z')).toBe('2026-08-31 15:30');
  });

  it('say a cost only where the movement carries one, to the reader who sees them', () => {
    const labels = movementLabels({ showsCosts: true });
    const cost = (over: object) => {
      const cells = movement(moved(over), labels);
      return [cells['Unit cost before tax'], cells.Currency];
    };
    expect(cost({})).toEqual(['12.50', 'EGP']);
    expect(cost({ unitCostMinor: 0, currency: 'USD' })).toEqual(['0.00', 'USD']);
    expect(cost({ unitCostMinor: null, currency: null })).toEqual(['', '']);
    expect(JSON.stringify(movement(moved()))).not.toMatch(/12\.50|EGP/);
  });

  it('keep a movement whose names were not among those read, with those cells empty', () => {
    const cells = movement(
      moved(),
      movementLabels({ stores: new Map(), items: new Map(), people: new Map() }),
    );
    expect(Object.keys(cells).filter((heading) => cells[heading] === '')).toEqual([
      'Warehouse code',
      'Warehouse',
      'Branch',
      'Item code',
      'Item',
      'Unit',
      'Reason',
      'Reason in words',
      'Asking department',
      'By',
    ]);
    expect(cells).toMatchObject({ 'Document number': 'GRN-2026-000007', Quantity: '12' });
  });

  it('keep what somebody typed as text: each name, a store’s code and a reason’s words', () => {
    expect(typed(stockMovementExportColumns(movementLabels({ showsCosts: true })))).toEqual([
      'Warehouse code',
      'Warehouse',
      'Branch',
      'Item',
      'Unit',
      'Reason in words',
      'Asking department',
      'By',
    ]);
  });
});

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

const closed = vi.fn(async () => undefined);
const opened = vi.fn();
const named = vi.fn();
/** The rows as a cursor hands them over, breaking after `breaksAfter` of them. */
const found = <Row, Labels>(rows: Row[], labels: Labels, breaksAfter = Infinity) => ({
  labels: async (): Promise<Labels> => {
    await named();
    return labels;
  },
  cursor: () => {
    opened();
    return {
      async *[Symbol.asyncIterator]() {
        for (const [i, row] of rows.entries()) {
          if (i >= breaksAfter) throw new Error('cursor id not found');
          yield await Promise.resolve(row);
        }
      },
      close: closed,
    };
  },
});
const BALANCES_QUERY = { level: 'low' as const, search: 'قلم' };
const MOVEMENTS_QUERY = { from: '2026-12-01', to: '2026-12-31' };

/** Each file by its name, sent with three rows of its own. */
const FILES = [
  {
    report: 'stock-balances',
    query: BALANCES_QUERY,
    send: (res: FakeResponse, breaksAfter?: number) =>
      streamStockBalanceExport(
        res as unknown as Response,
        found(['a', 'b', 'c'].map(itemOf), balanceLabels({ onOrder: () => 3 }), breaksAfter),
        BALANCES_QUERY as never,
        'ar',
      ),
  },
  {
    report: 'stock-movements',
    query: MOVEMENTS_QUERY,
    send: (res: FakeResponse, breaksAfter?: number) =>
      streamStockMovementExport(
        res as unknown as Response,
        found(['a', 'b', 'c'].map(numbered), movementLabels(), breaksAfter),
        MOVEMENTS_QUERY as never,
        'ar',
      ),
  },
] as const;
function itemOf(word: string): StockBalanceFileRow {
  return held({ item: { ...held().item, name: { ar: `=${word}`, en: 'x' } } });
}
function numbered(word: string): AdministrationStockMovementDoc {
  return moved({ reason: `=${word}` });
}

describe.each(FILES)('the download of $report', ({ report, query, send }) => {
  const audited = (rowCount: number, completed: boolean) => ({
    entityRef: { moduleId: 'administration', entityType: 'stock', entityId: 'export' },
    action: 'export',
    changes: [
      { field: 'report', old: null, new: report },
      { field: 'rowCount', old: null, new: rowCount },
      { field: 'completed', old: null, new: completed },
      { field: 'filter', old: null, new: JSON.stringify(query) },
    ],
  });

  beforeEach(() => {
    vi.clearAllMocks();
    named.mockResolvedValue(undefined);
    mocks.record.mockResolvedValue(undefined);
  });

  it('is private, stored by nobody, and named by its list and its day in Cairo', async () => {
    // Half an hour after midnight there, and still the day before in UTC.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-20T22:30:00.000Z') });
    const res = new FakeResponse();
    await send(res).finally(() => vi.useRealTimers());
    expect(Object.fromEntries(res.headers)).toEqual({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${report}-2026-12-21.csv"`,
      'Cache-Control': 'private, no-store',
    });
  });

  it('is a row for each found, in order and guarded, audited once it has gone, by its rows', async () => {
    const res = new FakeResponse();
    mocks.record.mockImplementation(() => {
      expect(res.ended, 'the reader never waits for the audit').toBe(true);
      return Promise.resolve();
    });
    // The names stand before the first header, and before a row is asked for.
    named.mockImplementation(() => {
      expect([res.headers.size, opened.mock.calls.length]).toEqual([0, 0]);
      return Promise.resolve();
    });
    await send(res);
    const [header = '', ...rows] = res.body.trimEnd().split('\n');
    expect(header.startsWith('\uFEFF')).toBe(true);
    expect(res.body.lastIndexOf('\uFEFF')).toBe(0);
    expect(header).toContain('كود الصنف');
    expect(rows.map((row) => /,'=(\w),/.exec(row)?.[1])).toEqual(['a', 'b', 'c']);
    for (const row of rows) expect(row).toContain('المخزن الرئيسي');
    expect(mocks.record.mock.calls).toEqual([[audited(3, true)]]);
    for (const once of [named, opened, closed]) expect(once).toHaveBeenCalledTimes(1);
  });

  it('answers HEAD with the same headers: no name and no row read, no byte and no audit row', async () => {
    const [get, head] = [new FakeResponse(), new FakeResponse('HEAD')];
    await send(get);
    vi.clearAllMocks();
    await send(head);
    expect(head.headers).toEqual(get.headers);
    expect([head.body, head.ended]).toEqual(['', true]);
    for (const mock of [named, opened, mocks.record]) expect(mock).not.toHaveBeenCalled();
  });

  it.each([
    ['before the first byte', 0, 0],
    ['at the headers', 1, 0],
    ['at its first row', 2, 0],
    ['after a row of it', 3, 1],
  ])('left %s, is audited as not completed, with the rows that went', async (_, room, rows) => {
    await send(new FakeResponse('GET', room));
    expect(mocks.record.mock.calls).toEqual([[audited(rows, false)]]);
    // What was opened was closed.
    expect(closed.mock.calls).toHaveLength(opened.mock.calls.length);
  });

  it('whose read breaks is audited by what went, then fails as it did, and is not ended as if whole', async () => {
    const res = new FakeResponse();
    await expect(send(res, 1)).rejects.toThrow('cursor id not found');
    expect(mocks.record.mock.calls).toEqual([[audited(1, false)]]);
    expect(res.ended).toBe(false);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('whose names cannot be read is an error, not half a file: no header set, nothing audited', async () => {
    const res = new FakeResponse();
    named.mockRejectedValueOnce(new Error('no primary'));
    await expect(send(res)).rejects.toThrow('no primary');
    expect([res.headers.size, res.body, res.ended]).toEqual([0, '', false]);
    for (const mock of [opened, mocks.record]) expect(mock).not.toHaveBeenCalled();
  });
});
