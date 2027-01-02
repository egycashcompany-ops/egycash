// The two cards' CSV files (P5 plan §7.13, §8.3, §12.1). Their columns, read cell by cell: their headings in
// both languages; an item's movements between the balance they open with and the one they close with, each
// with its other side and in its own column of the two; a store's items, 0 where a kind moved nothing; a name
// that is not there; and no cost and no price, for anybody. Then each file as it is sent: its headers, what a
// HEAD request gets, and one audit row for each download, whole, left part-way or broken. Whose movements
// they are is `stock.service.spec.ts`'s, and what the cells go through `csv-cells.spec.ts`'s.
import { EventEmitter } from 'node:events';
import type { Locale, LocalizedString } from '@ecms/contracts';
import type { Response } from 'express';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { csvRow } from '../shared/csv-cells';
import type {
  ItemCardRow,
  StockItemCard,
  StockWarehouseCard,
  WarehouseCardRow,
} from '../warehouses/stock/index';

const mocks = vi.hoisted(() => ({ record: vi.fn() }));
// Over the real one: the stock's index loads half the platform, which finds its order by way of the audit.
vi.mock('../../../platform/audit', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  auditService: { record: mocks.record },
}));

const {
  itemCardExportColumns,
  sendItemCardExport,
  sendWarehouseCardExport,
  warehouseCardExportColumns,
} = await import('./card-export');
type ItemLine = Parameters<ReturnType<typeof itemCardExportColumns>[number]['cell']>[0];
type OtherSide = Parameters<typeof sendItemCardExport>[1]['otherSide'];

const [STORE, PEN, PIECE, OFFICE, RECEIPT, RETURN, ISSUE, BACK] = [
  '64a0000000000000000000d1',
  '64a0000000000000000000c1',
  '64a0000000000000000000e1',
  '64a0000000000000000000a7',
  '64a0000000000000000000f1',
  '64a0000000000000000000f2',
  '64a0000000000000000000b1',
  '64a0000000000000000000b2',
];
const id = (hex: string) => new Types.ObjectId(hex);

const stores = new Map([
  [STORE, { snap: { code: 'CAI-01', name: { ar: 'المخزن الرئيسي', en: 'Main store' } } }],
]) as unknown as StockItemCard['stores'];
/**
 * Whom the receipt came from, and whom the supplier's return went back to; who asked for what was issued, and
 * for what came back of it.
 */
const otherSide = {
  suppliers: new Map([
    [RECEIPT, { supplier: { name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' } } }],
    [RETURN, { supplier: { name: { ar: '=مكتبة النيل', en: '=Nile' } } }],
  ]),
  departments: new Map([
    [ISSUE, { ar: 'الحسابات', en: 'Accounts' }],
    [BACK, { ar: 'الخزينة', en: 'Treasury' }],
  ]),
} as unknown as OtherSide;
const nobody: OtherSide = { suppliers: new Map(), departments: new Map() };

const moved = (over: object = {}): ItemCardRow =>
  ({
    _id: new Types.ObjectId(),
    warehouseId: id(STORE),
    kind: 'goodsReceipt',
    direction: 'in',
    qty: 12,
    source: { docType: 'goodsReceipt', docId: id(RECEIPT), docNumber: 'GRN-2026-000007' },
    // Five minutes into the day after, in Cairo.
    at: new Date('2026-12-20T22:05:00.000Z'),
    reasonCode: null,
    reason: null,
    after: 17,
    ...over,
  }) as unknown as ItemCardRow;
const writtenOff = (over: object = {}): ItemCardRow =>
  moved({
    kind: 'writeOff',
    direction: 'out',
    qty: 4,
    source: { docType: 'stockAdjustment', docId: id(PEN), docNumber: 'ADJ-2026-000003' },
    reasonCode: 'damaged',
    reason: 'سقط من الرف',
    after: 13,
    ...over,
  });
const itemCard = (over: Partial<StockItemCard> = {}): StockItemCard =>
  ({
    item: { snap: { itemCode: 'ITM-00001' } },
    openingQty: 5,
    closingQty: 13,
    rows: [moved(), writtenOff()],
    stores,
    ...over,
  }) as unknown as StockItemCard;

const held = (over: object = {}): WarehouseCardRow =>
  ({
    itemId: id(PEN),
    item: {
      code: 'ITM-00001',
      name: { ar: 'قلم أزرق', en: 'Blue pen' },
      unitId: id(PIECE),
      categoryId: id(OFFICE),
    },
    openingQty: 5,
    inQty: 21,
    outQty: 9,
    byKind: {
      ...{ goodsReceipt: 17, issueReturn: 3, adjustmentIn: 1 },
      ...{ supplierReturn: 2, issue: 4, writeOff: 3 },
    },
    closingQty: 17,
    ...over,
  }) as WarehouseCardRow;
const names = {
  categories: new Map([[OFFICE, { name: { ar: 'أدوات مكتبية', en: 'Stationery' } }]]),
  units: new Map([[PIECE, { ar: 'قطعة', en: 'Piece' }]]),
};
const warehouseCard = (rows: WarehouseCardRow[]): StockWarehouseCard =>
  ({ warehouse: { snap: { code: 'CAI-01' } }, rows, ...names }) as unknown as StockWarehouseCard;

/** A line, each cell under its heading. */
const cellsOf = <Row>(
  columns: readonly ({ cell: (row: Row, locale: Locale) => string } & LocalizedString)[],
  row: Row,
  locale: Locale,
): Record<string, string> =>
  Object.fromEntries(columns.map((column) => [column[locale], column.cell(row, locale)]));
const lineOf = (movement: ItemCardRow | null): ItemLine => ({
  movement,
  says: { ar: 'توريد', en: 'Receipt' },
  balance: 17,
});
const movement = (row: ItemCardRow, locale: Locale = 'en', from = otherSide) =>
  cellsOf(itemCardExportColumns({ stores, ...from }), lineOf(row), locale);
const item = (row: WarehouseCardRow, locale: Locale = 'en') =>
  cellsOf(warehouseCardExportColumns(names), row, locale);
const headings = (columns: readonly LocalizedString[]) => columns.map(({ en, ar }) => [en, ar]);
const typed = (columns: readonly { en: string; typed?: true }[]) =>
  columns.filter((column) => column.typed === true).map(({ en }) => en);

/** A response that takes `room` writes, then says its client has left, or breaks with `failure`. */
class FakeResponse extends EventEmitter {
  destroyed = false;
  ended = false;
  body = '';
  readonly headers = new Map<string, string>();
  readonly req: { method: string };
  constructor(
    method = 'GET',
    private room = Infinity,
    private readonly failure: Error | null = null,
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
    setImmediate(() => {
      if (this.failure !== null) this.emit('error', this.failure);
      this.emit('close');
    });
    return false;
  }
  end(): void {
    this.ended = true;
  }
  /** The file's lines, less the mark it opens with. */
  get lines(): string[] {
    return this.body.replace('\uFEFF', '').trimEnd().split('\n');
  }
}

beforeEach(() => {
  mocks.record.mockReset();
  mocks.record.mockResolvedValue(undefined);
});

describe('the item card’s columns (P5 plan §8.3)', () => {
  const columns = itemCardExportColumns({ stores, ...otherSide });

  it('stand in this order, headed in the reader’s language, and none of them is a cost', () => {
    // Written out in both: an Arabic heading over another column's figures would mislead its reader.
    expect(headings(columns)).toEqual([
      ['Date', 'التاريخ'],
      ['Document number', 'رقم المستند'],
      ['Movement', 'الحركة'],
      ['Other party', 'الطرف الآخر'],
      ['Warehouse code', 'كود المخزن'],
      ['Warehouse', 'المخزن'],
      ['In', 'وارد'],
      ['Out', 'صادر'],
      ['Balance', 'الرصيد'],
    ]);
    // Whoever typed a name or a reason typed no formula.
    expect(typed(columns)).toEqual(['Other party', 'Warehouse code', 'Warehouse']);
  });

  it('say one movement whole, in Arabic and in English, by Cairo’s day', () => {
    expect(Object.values(movement(moved(), 'ar'))).toEqual(
      [
        ['2026-12-21', 'GRN-2026-000007', 'توريد', 'مكتبة النخيل'],
        ['CAI-01', 'المخزن الرئيسي'],
        ['12', '', '17'],
      ].flat(),
    );
    expect(Object.values(movement(moved()))).toEqual(
      [
        ['2026-12-21', 'GRN-2026-000007', 'Receipt', 'Palm Stationers'],
        ['CAI-01', 'Main store'],
        ['12', '', '17'],
      ].flat(),
    );
    expect(movement(writtenOff())).toMatchObject({ In: '', Out: '4' });
  });

  it('name the other side: a supplier, the department that asked, or why it was adjusted; and none of an opening', () => {
    const other = (row: ItemCardRow, locale: Locale = 'en', from = otherSide) =>
      movement(row, locale, from)[locale === 'en' ? 'Other party' : 'الطرف الآخر'];
    const source = { docType: 'supplierReturn', docId: id(RETURN), docNumber: 'SRN-2026-000001' };
    const back = moved({
      ...{ kind: 'supplierReturn', direction: 'out', source },
      ...{ reasonCode: 'damaged', reason: 'مبلل' },
    });
    expect([other(moved()), other(back)]).toEqual(['Palm Stationers', '=Nile']);
    const ofARequest = { docType: 'stockIssue', docId: id(ISSUE), docNumber: 'ISS-2027-000001' };
    const issued = moved({ kind: 'issue', direction: 'out', source: ofARequest });
    expect([other(issued), other(issued, 'ar')]).toEqual(['Accounts', 'الحسابات']);
    // What an issue gave out came back: its department is named, and not why it did.
    const ofAnIssue = { docType: 'stockReturn', docId: id(BACK), docNumber: 'RTN-2027-000001' };
    const returned = moved({
      ...{ kind: 'issueReturn', source: ofAnIssue, reasonCode: 'other', reason: 'انتهى المشروع' },
    });
    expect([other(returned), other(returned, 'ar')]).toEqual(['Treasury', 'الخزينة']);
    // A write-off's word and a return's are not one: this is the write-off's.
    expect(other(writtenOff(), 'ar')).toBe('تلف: سقط من الرف');
    expect(other(writtenOff())).toBe('Damaged: سقط من الرف');
    expect(other(writtenOff({ reason: null }))).toBe('Damaged');
    const opening = moved({ kind: 'openingBalance', source: { ...source, docId: id(PEN) } });
    expect(other(opening)).toBe('');
    // Its document is gone: nobody is named, and why the goods went back is not whom they went to.
    for (const row of [moved(), back, issued, returned]) expect(other(row, 'en', nobody)).toBe('');
  });

  it('say of a balance what it is and how much, and nothing else', () => {
    const says = { ar: 'رصيد أول المدة', en: 'Balance at start of period' };
    const cells = Object.values(cellsOf(columns, { movement: null, says, balance: 5 }, 'en'));
    expect(cells.join()).toBe(',,Balance at start of period,,,,,,5');
  });

  it('keep a movement whose store has no name any more', () => {
    const cells = cellsOf(
      itemCardExportColumns({ stores: new Map(), ...otherSide }),
      lineOf(moved()),
      'en',
    );
    expect(cells).toMatchObject({ 'Warehouse code': '', Warehouse: '', In: '12', Balance: '17' });
  });
});

describe('the warehouse card’s columns (P5 plan §8.3)', () => {
  const columns = warehouseCardExportColumns(names);

  it('stand in this order, a kind each in the order they are told, and none of them is a cost', () => {
    expect(headings(columns)).toEqual([
      ['Item code', 'كود الصنف'],
      ['Item', 'الصنف'],
      ['Category', 'التصنيف'],
      ['Unit', 'الوحدة'],
      ['Start of period', 'أول المدة'],
      ['Opening balance', 'رصيد افتتاحي'],
      ['Receipt', 'توريد'],
      ['Supplier return', 'مرتجع مشتريات'],
      ['Issue', 'صرف'],
      ['Stock return', 'مرتجع صرف'],
      ['Adjustment in', 'تسوية بالزيادة'],
      ['Adjustment out', 'تسوية بالنقص'],
      ['Write-off', 'هالك'],
      ['In', 'وارد'],
      ['Out', 'صادر'],
      ['End of period', 'آخر المدة'],
    ]);
    expect(typed(columns)).toEqual(['Item', 'Category', 'Unit']);
  });

  it('say one item whole, in Arabic and in English, 0 where a kind moved nothing', () => {
    const figures = ['5', '0', '17', '2', '4', '3', '1', '0', '3', '21', '9', '17'];
    expect(Object.values(item(held(), 'ar'))).toEqual([
      ...['ITM-00001', 'قلم أزرق', 'أدوات مكتبية', 'قطعة'],
      ...figures,
    ]);
    expect(Object.values(item(held()))).toEqual([
      ...['ITM-00001', 'Blue pen', 'Stationery', 'Piece'],
      ...figures,
    ]);
  });

  it('keep an item whose category and unit have no name any more', () => {
    const cells = cellsOf(
      warehouseCardExportColumns({ categories: new Map(), units: new Map() }),
      held(),
      'en',
    );
    expect(cells).toMatchObject({ Item: 'Blue pen', Category: '', Unit: '', In: '21' });
  });
});

describe('the item card’s file', () => {
  const send = async (card: StockItemCard, locale: Locale = 'en') => {
    const res = new FakeResponse();
    await sendItemCardExport(
      res as unknown as Response,
      { card, otherSide },
      { itemId: PEN },
      locale,
    );
    return res.lines;
  };

  it('opens with the balance before the range and closes with the one after it, in the card’s order', async () => {
    expect(await send(itemCard())).toEqual([
      'Date,Document number,Movement,Other party,Warehouse code,Warehouse,In,Out,Balance',
      ',,Balance at start of period,,,,,,5',
      '2026-12-21,GRN-2026-000007,Receipt,Palm Stationers,CAI-01,Main store,12,,17',
      '2026-12-21,ADJ-2026-000003,Write-off,Damaged: سقط من الرف,CAI-01,Main store,,4,13',
      ',,Balance at end of period,,,,,,13',
    ]);
    const [, opening, , , closing] = await send(itemCard(), 'ar');
    expect([opening, closing]).toEqual([',,رصيد أول المدة,,,,,,5', ',,رصيد آخر المدة,,,,,,13']);
  });

  it('of a range where nothing moved is the two balances, and counts no row', async () => {
    const [, ...lines] = await send(itemCard({ openingQty: 7, closingQty: 7, rows: [] }));
    expect(lines).toEqual([
      ',,Balance at start of period,,,,,,7',
      ',,Balance at end of period,,,,,,7',
    ]);
    expect(mocks.record.mock.calls[0]?.[0]).toMatchObject({
      changes: [{}, { field: 'rowCount', new: 0 }, { field: 'completed', new: true }, {}],
    });
  });
});

const ITEM_QUERY = { itemId: PEN, warehouseId: STORE, from: '2026-12-01' };
const STORE_QUERY = { warehouseId: STORE, from: '2026-12-01', to: '2026-12-31' };

/** Each file by its name, sent in Arabic with three rows of its own, and what stands about them. */
const FILES = [
  {
    ...{ report: 'item-card', of: 'ITM-00001', query: ITEM_QUERY },
    ...{ before: 2, after: 1, first: 'التاريخ' },
    send: (res: FakeResponse) =>
      sendItemCardExport(
        res as unknown as Response,
        {
          card: itemCard({
            rows: ['=a', '=b', '=c'].map((reason) => writtenOff({ reasonCode: null, reason })),
          }),
          otherSide,
        },
        ITEM_QUERY,
        'ar',
      ),
  },
  {
    ...{ report: 'warehouse-card', of: 'CAI-01', query: STORE_QUERY },
    ...{ before: 1, after: 0, first: 'كود الصنف' },
    send: (res: FakeResponse) =>
      sendWarehouseCardExport(
        res as unknown as Response,
        warehouseCard(
          ['=a', '=b', '=c'].map((ar) => held({ item: { ...held().item, name: { ar, en: 'x' } } })),
        ),
        STORE_QUERY,
        'ar',
      ),
  },
] as const;

describe.each(FILES)('the download of $report', (file) => {
  const { report, of, query, before, after, first, send } = file;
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

  it('is private, stored by nobody, and named by its card, whose it is and its day in Cairo', async () => {
    // Half an hour after midnight there, and still the day before in UTC.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-20T22:30:00.000Z') });
    const res = new FakeResponse();
    await send(res).finally(() => vi.useRealTimers());
    expect(Object.fromEntries(res.headers)).toEqual({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${report}-${of}-2026-12-21.csv"`,
      'Cache-Control': 'private, no-store',
    });
  });

  it('is every row of the card, in its order and guarded, audited once it has gone, by its rows', async () => {
    const res = new FakeResponse();
    mocks.record.mockImplementation(() => {
      expect(res.ended, 'the reader never waits for the audit').toBe(true);
      return Promise.resolve();
    });
    await send(res);
    expect(res.body.startsWith('\uFEFF')).toBe(true);
    expect(res.body.lastIndexOf('\uFEFF')).toBe(0);
    expect(res.lines).toHaveLength(before + 3 + after);
    // Its headings are in its reader's language, as its rows are.
    expect(res.lines[0]?.split(',')[0]).toBe(first);
    const rows = res.lines.slice(before, before + 3);
    expect(rows.map((row) => /,'=(\w),/.exec(row)?.[1])).toEqual(['a', 'b', 'c']);
    // The balances an item's card opens and closes with are no movement.
    expect(mocks.record.mock.calls).toEqual([[audited(3, true)]]);
  });

  it('answers HEAD with the same headers, no byte and no audit row', async () => {
    const [get, head] = [new FakeResponse(), new FakeResponse('HEAD')];
    await send(get);
    mocks.record.mockClear();
    await send(head);
    expect(head.headers).toEqual(get.headers);
    expect([head.body, head.ended]).toEqual(['', true]);
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it.each([
    ['before the first byte', () => 0, 0],
    ['at the headings', () => 1, 0],
    ['at the last line before its rows', () => before, 0],
    ['after a row of it', () => before + 2, 1],
    ['at its last line', () => before + 3 + after, after === 0 ? 2 : 3],
  ])('left %s, is audited as not completed, with the rows that went', async (_, room, rows) => {
    const res = new FakeResponse('GET', room());
    await send(res);
    expect(mocks.record.mock.calls).toEqual([[audited(rows, false)]]);
    // Nothing is written to a client that has gone.
    expect(res.body === '' ? 0 : res.lines.length).toBe(room());
  });

  it('that breaks is audited by what went, then fails as it did, and is not ended as if whole', async () => {
    const failure = new Error('write EPIPE');
    const res = new FakeResponse('GET', before + 2, failure);
    await expect(send(res)).rejects.toBe(failure);
    expect(mocks.record.mock.calls).toEqual([[audited(1, false)]]);
    expect(res.ended).toBe(false);
  });
});

it('no cell of either file is what something cost, though a row that held it were handed over', () => {
  const cost = { unitCostMinor: 98_76, unitPriceMinor: 98_76, currency: 'EGP' };
  const lines = [
    csvRow(itemCardExportColumns({ stores, ...otherSide }), lineOf(moved(cost)), 'en'),
    csvRow(warehouseCardExportColumns(names), held(cost), 'en'),
  ];
  expect(lines.join()).not.toMatch(/98|EGP/);
});
