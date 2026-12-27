// The register's CSV file (P4 plan §8.5, §12.1). Its columns, read cell by cell: their headings in both
// languages; a row per order line, and one for a draft that has none yet; the order's own amounts on
// its first row alone, so that a column adds each order up once; what nobody said left empty. Then the
// file as it is sent: that each cell goes through the module's guard and escaping, whose own rules are
// `csv-cells.spec.ts`'s; what a HEAD request gets; and one audit row for each download, whole, left
// part-way or broken.
import { EventEmitter } from 'node:events';
import {
  ADMINISTRATION_PURCHASE_ORDER_STATUSES,
  cairoYmd,
  type Locale,
  type LocalizedString,
} from '@ecms/contracts';
import type { Response } from 'express';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AdministrationPurchaseOrderDoc,
  AdministrationPurchaseOrderLineSub,
} from './purchase-order.model';

const mocks = vi.hoisted(() => ({ record: vi.fn(), resolve: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/directory', () => ({
  directoryProfileService: { resolve: mocks.resolve },
}));

const { PURCHASE_ORDER_EXPORT_COLUMNS, purchaseOrderRows, streamPurchaseOrderExport } =
  await import('./purchase-order-export');

const BUYER = '64a0000000000000000000a1';
const NAME = { ar: 'سالم تجريبي', en: 'Salem Test' };

const line = (over: object = {}): AdministrationPurchaseOrderLineSub =>
  ({
    itemCode: 'ITM-00001',
    itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
    unitName: { ar: 'رزمة', en: 'Ream' },
    qty: 10,
    receivedQty: 3,
    cancelledQty: 4,
    unitPriceMinor: 12_50,
    lineTotalMinor: 125_00,
    deliveryWarehouse: { code: 'WH-01', name: { ar: 'المخزن الرئيسي', en: 'Main store' } },
    sources: [{ purchaseRequestNumber: 'PR-2026-000004' }],
    ...over,
  }) as unknown as AdministrationPurchaseOrderLineSub;
const order = (over: object = {}): AdministrationPurchaseOrderDoc =>
  ({
    _id: new Types.ObjectId(),
    number: 'PO-2026-000001',
    status: 'issued',
    businessDate: new Date('2026-12-20T00:00:00.000Z'),
    branch: { code: '80', name: { ar: 'فرع أ', en: 'Branch A' } },
    supplier: { code: 'SUP-00001', name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' } },
    rfqNumber: 'RFQ-2026-000003',
    supplierQuoteRef: 'Q-118',
    expectedDeliveryAt: new Date('2027-01-15T00:00:00.000Z'),
    totalMinor: 125_00,
    adjustmentMinor: -5_00,
    taxMinor: 16_80,
    finalTotalMinor: 136_80,
    createdBy: new Types.ObjectId(BUYER),
    lines: [line()],
    ...over,
  }) as unknown as AdministrationPurchaseOrderDoc;

/** An order's rows, each cell under its heading. */
const cells = (
  doc: AdministrationPurchaseOrderDoc,
  locale: Locale = 'en',
  buyer: LocalizedString | null = NAME,
): Record<string, string>[] =>
  purchaseOrderRows(doc, buyer).map((row) =>
    Object.fromEntries(
      PURCHASE_ORDER_EXPORT_COLUMNS.map((column) => [column[locale], column.cell(row, locale)]),
    ),
  );

const COLUMNS = [
  ['Purchase order', 'رقم أمر الشراء'],
  ['Status', 'الحالة'],
  ['Date', 'التاريخ'],
  ['Branch', 'الفرع'],
  ['Buyer', 'المشتري'],
  ['Supplier code', 'كود المورد'],
  ['Supplier', 'المورد'],
  ['RFQ', 'رقم طلب عروض الأسعار'],
  ['Supplier’s reference', 'رقم العرض لدى المورد'],
  ['Line number', 'رقم البند'],
  ['Item code', 'كود الصنف'],
  ['Item', 'الصنف'],
  ['Unit', 'الوحدة'],
  ['Quantity', 'الكمية'],
  ['Received quantity', 'الكمية المستلمة'],
  ['Cancelled quantity', 'الكمية الملغاة'],
  ['Unit price before tax (EGP)', 'سعر الوحدة قبل الضريبة (بالجنيه)'],
  ['Line total before tax (EGP)', 'إجمالي البند قبل الضريبة (بالجنيه)'],
  ['Delivery warehouse', 'مخزن التسليم'],
  ['Delivery date', 'موعد التسليم'],
  ['Purchase requests', 'أرقام طلبات الشراء'],
  [
    'Order net total before tax (EGP), on the order’s first row',
    'صافي قيمة الأمر قبل الضريبة (بالجنيه)، على أول سطر من الأمر',
  ],
  [
    'Order adjustment (EGP), on the order’s first row',
    'خصم أو إضافة على الأمر (بالجنيه)، على أول سطر من الأمر',
  ],
  ['Order tax (EGP), on the order’s first row', 'ضريبة الأمر (بالجنيه)، على أول سطر من الأمر'],
  ['Order total (EGP), on the order’s first row', 'إجمالي الأمر (بالجنيه)، على أول سطر من الأمر'],
];
const OWN = COLUMNS.slice(-4).map(([en = '']) => en);

describe('the columns (P4 plan §8.5)', () => {
  it('stand in this order, headed in the reader’s language', () => {
    // Written out in both: an Arabic heading over another column's figures would mislead its reader.
    expect(PURCHASE_ORDER_EXPORT_COLUMNS.map(({ en, ar }) => [en, ar])).toEqual(COLUMNS);
  });

  it('say one line whole, in Arabic and in English, the same figures and dates in both', () => {
    const own = ['125.00', '-5.00', '16.80', '136.80'];
    expect(Object.values(cells(order(), 'ar')[0] ?? {})).toEqual(
      [
        ['PO-2026-000001', 'صادر', '2026-12-20', 'فرع أ', 'سالم تجريبي'],
        ['SUP-00001', 'مكتبة النخيل', 'RFQ-2026-000003', 'Q-118'],
        ['1', 'ITM-00001', 'ورق تصوير', 'رزمة', '10', '3', '4', '12.50', '125.00'],
        ['المخزن الرئيسي', '2027-01-15', 'PR-2026-000004'],
        own,
      ].flat(),
    );
    expect(Object.values(cells(order())[0] ?? {})).toEqual(
      [
        ['PO-2026-000001', 'Issued', '2026-12-20', 'Branch A', 'Salem Test'],
        ['SUP-00001', 'Palm Stationers', 'RFQ-2026-000003', 'Q-118'],
        ['1', 'ITM-00001', 'Copy paper', 'Ream', '10', '3', '4', '12.50', '125.00'],
        ['Main store', '2027-01-15', 'PR-2026-000004'],
        own,
      ].flat(),
    );
  });

  it('names every status in both languages, no two alike', () => {
    const words = (locale: Locale, heading: string) =>
      ADMINISTRATION_PURCHASE_ORDER_STATUSES.map(
        (status) => cells(order({ status }), locale)[0]?.[heading],
      );
    expect(words('en', 'Status')).toEqual([
      'Draft',
      'Awaiting approval',
      'Approved',
      'Issued',
      'Closed',
      'Rejected',
      'Cancelled',
    ]);
    expect(words('ar', 'الحالة')).toEqual([
      'مسودة',
      'بانتظار الاعتماد',
      'معتمد',
      'صادر',
      'مغلق',
      'مرفوض',
      'ملغى',
    ]);
  });

  it('leave empty what nobody said, and a buyer whose account is gone', () => {
    const [row] = cells(
      order({
        number: null,
        businessDate: null,
        rfqNumber: null,
        supplierQuoteRef: null,
        expectedDeliveryAt: null,
        lines: [
          line({
            unitName: null,
            deliveryWarehouse: null,
            sources: [{ purchaseRequestNumber: null }],
          }),
        ],
      }),
      'en',
      null,
    );
    const empty = Object.entries(row ?? {}).filter(([, cell]) => cell === '');
    expect(empty.map(([heading]) => heading)).toEqual([
      'Purchase order',
      'Date',
      'Buyer',
      'RFQ',
      'Supplier’s reference',
      'Unit',
      'Delivery warehouse',
      'Delivery date',
      'Purchase requests',
    ]);
  });

  it('keeps what somebody typed as text: each name, each unit and the supplier’s reference', () => {
    const typed = PURCHASE_ORDER_EXPORT_COLUMNS.filter((column) => column.typed === true);
    expect(typed.map(({ en }) => en)).toEqual([
      'Branch',
      'Buyer',
      'Supplier',
      'Supplier’s reference',
      'Item',
      'Unit',
      'Delivery warehouse',
    ]);
  });
});

describe('the rows', () => {
  const three = order({
    lines: [
      line({ sources: ['PR-2026-000004', 'PR-2026-000009', 'PR-2026-000004'].map(cited) }),
      line({ itemCode: 'ITM-00002' }),
      line({ itemCode: 'ITM-00003' }),
    ],
  });
  function cited(purchaseRequestNumber: string) {
    return { purchaseRequestNumber };
  }

  it('are one per line, numbered as the paper numbers them, each request once', () => {
    const rows = cells(three);
    expect(
      rows.map((row) => [row['Line number'], row['Item code'], row['Purchase order']]),
    ).toEqual([
      ['1', 'ITM-00001', 'PO-2026-000001'],
      ['2', 'ITM-00002', 'PO-2026-000001'],
      ['3', 'ITM-00003', 'PO-2026-000001'],
    ]);
    expect(rows[0]?.['Purchase requests']).toBe('PR-2026-000004 PR-2026-000009');
  });

  it('carry the order’s own amounts on the first alone, so a column adds each order up once', () => {
    const rows = [...cells(three), ...cells(order())];
    for (const heading of OWN) {
      const column = rows.map((row) => row[heading]);
      expect(column.slice(1, 3), heading).toEqual(['', '']);
      expect(column[0], heading).toBe(column[3]);
      expect(column[0], heading).not.toBe('');
    }
    // A line's total is the line's, on every row.
    expect(rows.map((row) => row['Line total before tax (EGP)'])).toEqual(Array(4).fill('125.00'));
  });

  it('hold a draft that has no line yet: one row, its line’s cells empty', () => {
    const rows = cells(order({ status: 'draft', number: null, lines: [], totalMinor: 0 }));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      Status: 'Draft',
      Supplier: 'Palm Stationers',
      'Line number': '',
      'Item code': '',
      Quantity: '',
      'Received quantity': '',
      'Line total before tax (EGP)': '',
      'Purchase requests': '',
      'Order net total before tax (EGP), on the order’s first row': '0.00',
    });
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
  }
  const QUERY = { status: ['issued' as const], search: 'نخيل' };
  const two = [order({ lines: [line(), line({ itemCode: 'ITM-00002' })] }), order()];
  const closed = vi.fn(async () => undefined);
  const opened = vi.fn();
  const buyers = vi.fn(async () => [BUYER]);
  /** The orders as a cursor hands them over, breaking after `breaksAfter` of them. */
  const found = (docs: AdministrationPurchaseOrderDoc[], breaksAfter = Infinity) => ({
    buyers,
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
  const send = (res: FakeResponse, orders = found(two)) =>
    streamPurchaseOrderExport(res as unknown as Response, orders, QUERY as never, 'ar');
  const audited = (rowCount: number, completed: boolean) => ({
    entityRef: { moduleId: 'administration', entityType: 'purchaseOrder', entityId: 'export' },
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
    mocks.resolve.mockResolvedValue(new Map([[BUYER, { displayName: NAME }]]));
  });

  it('is private, stored by nobody, and named by its day', async () => {
    const res = new FakeResponse();
    await send(res);
    expect(Object.fromEntries(res.headers)).toEqual({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="purchase-orders-${cairoYmd(new Date())}.csv"`,
      'Cache-Control': 'private, no-store',
    });
  });

  it('is a row per line of every order, in order, audited once it has gone, by its rows', async () => {
    const res = new FakeResponse();
    mocks.record.mockImplementation(() => {
      expect(res.ended, 'the reader never waits for the audit').toBe(true);
      return Promise.resolve();
    });
    await send(res);
    const [header = '', ...rows] = res.body.trimEnd().split('\n');
    expect(header.startsWith('\uFEFF')).toBe(true);
    expect(res.body.lastIndexOf('\uFEFF')).toBe(0);
    expect(rows.map((row) => /ITM-\d+/.exec(row)?.[0])).toEqual([
      'ITM-00001',
      'ITM-00002',
      'ITM-00001',
    ]);
    for (const row of rows) expect(row).toContain('سالم تجريبي');
    // Each buyer is read once, whatever they bought.
    expect(mocks.resolve.mock.calls).toEqual([[[BUYER]]]);
    expect(mocks.record.mock.calls).toEqual([[audited(3, true)]]);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('guards and escapes what somebody typed, and leaves an amount a number', async () => {
    const hostile = order({
      supplierQuoteRef: '=1+1',
      lines: [
        line({ itemName: { ar: 'ورق, A4', en: 'x' }, unitName: { ar: '1/2', en: 'x' } }),
        line({ itemName: { ar: 'قلم "أزرق"', en: 'x' } }),
      ],
    });
    const res = new FakeResponse();
    await send(res, found([hostile]));
    const [, first = '', second = ''] = res.body.trimEnd().split('\n');
    for (const cell of [",'=1+1,", ',"ورق, A4",', ",'1/2,", ',-5.00,']) {
      expect(first).toContain(cell);
    }
    expect(second).toContain(',"قلم ""أزرق""",');
  });

  it('answers HEAD with the same headers: nothing read, no byte and no audit row', async () => {
    const [get, head] = [new FakeResponse(), new FakeResponse('HEAD')];
    await send(get);
    vi.clearAllMocks();
    await send(head);
    expect(head.headers).toEqual(get.headers);
    expect([head.body, head.ended]).toEqual(['', true]);
    for (const mock of [opened, buyers, mocks.resolve, mocks.record]) {
      expect(mock).not.toHaveBeenCalled();
    }
  });

  it.each([
    ['before the first byte', 0, 0],
    ['at the headers', 1, 0],
    ['part-way through an order', 2, 0],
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

  it('whose buyers cannot be read is an error, not half a file: no header set, nothing audited', async () => {
    const res = new FakeResponse();
    buyers.mockRejectedValueOnce(new Error('no primary'));
    await expect(send(res)).rejects.toThrow('no primary');
    expect([res.headers.size, res.body, res.ended]).toEqual([0, '', false]);
    expect(mocks.record).not.toHaveBeenCalled();
  });
});
