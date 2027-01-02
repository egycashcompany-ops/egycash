// What the stores hold, what moved in them and the goods receipts, each taken away as a file (P5 plan §8.3,
// §9.3, §12.2; P5.10a; OD-60 A), over real HTTP, real grants and a real database: what a file says, in
// both languages; that it holds what its list lists, and no less than all of it; who may take one, over
// which stores, and which of its columns are theirs; and what a download leaves in the trail, whole, broken
// or left. Beside them, what the orders' file says of goods that came.
//
// Every movement here is of a document that its own routes posted: an opening balance, a goods receipt, a
// supplier return and a stock adjustment.
import { once } from 'node:events';
import http from 'node:http';
import { type AddressInfo } from 'node:net';
import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AdministrationGoodsReceiptDto,
  type AdministrationItemDto,
  type AdministrationStockBalanceDto,
  type AdministrationStockMovementDto,
} from '@ecms/contracts';
import { directoryProfileService } from '../../src/platform/directory';
import { type ClosableCursor } from '../../src/shared/utils/stream-rows';
import { administrationCatalogItemService } from '../../src/modules/administration/catalog/catalog-items';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
import {
  addDaysYmd,
  cairoDayStart,
  cairoYmd,
} from '../../src/modules/administration/shared/cairo-day';
import { administrationGoodsReceiptRepository as receipts } from '../../src/modules/administration/warehouses/goods-receipts/goods-receipt.repository';
import { administrationStockMovementRepository as movements } from '../../src/modules/administration/warehouses/stock/stock-movement.repository';
import { stopAdministration } from './helpers/administration-fixtures';
import { sheetOf, tableOf } from './helpers/csv-sheet';
import { commandsOn } from './helpers/explain-plan';
import { begun, came, letGo, made, orderOf, posted } from './helpers/goods-receipt-world';
import {
  RECEIPTS,
  answered,
  as,
  read,
  refused,
  signIn,
  type Answer,
  type Person,
} from './helpers/order-closing-world';
import {
  BALANCES,
  LISTS,
  MOVEMENTS,
  RANGE,
  REGISTER,
  bootStockExports,
  cellsOf,
  dayOf,
  exported,
  headingsOf,
  linesOf,
  openedWith,
  takenOf,
  whenOf,
  type StockExportWorld,
} from './helpers/stock-export-world';
import { alsoHolds, returnsHeldAfterEach, storeOf } from './helpers/supplier-return-world';

let here: StockExportWorld;
beforeAll(async () => {
  here = await bootStockExports('stock-exports');
}, 300_000);
afterEach(returnsHeldAfterEach);
afterAll(stopAdministration);

describe('what a file says (P5 plan §8.3)', () => {
  it('of what the stores hold: each store’s items as they are called now, and how low they are', async () => {
    const { gone, inA, inB, mop, odd, opened, paper, pen, put, soap, storeA, storeB, toner } = here;
    const res = await exported(BALANCES, here.auditor);
    expect(res.headers).toMatchObject({
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="stock-balances-${cairoYmd(new Date())}.csv"`,
      'cache-control': 'private, no-store',
    });
    expect(res.text.startsWith('\uFEFF')).toBe(true);
    const [a, b] = [`${storeA.code} | Store OC-ST-A | Branch A`, `${storeB.code} | Store OC-ST-B`];
    const [out, low] = ['Out of stock', 'At or below minimum'];
    expect(await linesOf(res)).toEqual([
      'Warehouse code | Warehouse | Branch | Item code | Item | Category | Unit | On hand | Minimum | Level | Last movement',
      `${a} | ${paper.code} | Paper | Stationery | Ream | 4 | 5 | ${low} | ${dayOf(gone)}`,
      `${b} | Branch B | ${toner.code} | Toner | Stationery | Ream | 3 | 5 | ${low} | ${dayOf(inB)}`,
      `${a} | ${pen.code} | Pen | Stationery | Ream | 10 | 10 | ${low} | ${dayOf(inA)}`,
      `${a} | ${soap.code} | Liquid soap | Soaps | Ream | 0 |  | ${out} | ${dayOf(put)}`,
      `${b} | Branch B | ${soap.code} | Liquid soap | Soaps | Ream | 7 |  |  | ${dayOf(opened[1])}`,
      `${a} | ${mop.code} | Mop | Tools | Ream | 6 |  |  | ${dayOf(put)}`,
      // What a person typed is the text they typed: a code of digits, and a name that reads as a day.
      `'007 | Kiosk | Branch A | ${odd.code} | '1/2 | Tools | Ream | 3 |  |  | ${dayOf(opened[2])}`,
    ]);
    const [taken] = await takenOf('stock', {}, 1);
    expect(taken).toEqual({
      action: 'export',
      by: here.auditor.id,
      changes: [
        { field: 'report', old: null, new: 'stock-balances' },
        { field: 'rowCount', old: null, new: 7 },
        { field: 'completed', old: null, new: true },
        { field: 'filter', old: null, new: '{}' },
      ],
    });
  });

  it('the same in Arabic, and what is still to come of what is low', async () => {
    const { arab, gone, inA, inB, odd, opened, paper, pen, put, soap, storeA, storeB, toner } =
      here;
    const [a, b] = [
      `${storeA.code} | مخزن OC-ST-A | فرع أ`,
      `${storeB.code} | مخزن OC-ST-B | فرع ب`,
    ];
    const [out, low] = ['نفد الرصيد', 'بلغ الحد الأدنى'];
    const headings =
      'كود المخزن | المخزن | الفرع | كود الصنف | الصنف | التصنيف | الوحدة | الرصيد | الحد الأدنى | المستوى | آخر حركة';
    expect(await linesOf(await exported(BALANCES, arab, 'level=low'))).toEqual([
      `${headings} | قيد التوريد`,
      `${a} | ${paper.code} | ورق | قرطاسية | رزمة | 4 | 5 | ${low} | ${dayOf(gone)} | 6`,
      `${b} | ${toner.code} | حبر | قرطاسية | رزمة | 3 | 5 | ${low} | ${dayOf(inB)} | 1`,
      `${a} | ${pen.code} | قلم | قرطاسية | رزمة | 10 | 10 | ${low} | ${dayOf(inA)} | 25`,
    ]);
    // Of what nothing is coming, it says so.
    expect(await linesOf(await exported(BALANCES, arab, 'level=out'))).toEqual([
      `${headings} | قيد التوريد`,
      `${a} | ${soap.code} | صابون سائل | صابون | رزمة | 0 |  | ${out} | ${dayOf(put)} | 0`,
    ]);
    expect(await linesOf(await exported(BALANCES, arab, `itemId=${odd.id}`))).toEqual([
      headings,
      `'007 | كشك | فرع أ | ${odd.code} | '=1+1 | أدوات | رزمة | 3 |  |  | ${dayOf(opened[2])}`,
    ]);
  });

  it('of what moved: the newest first, what left below nought, why, and by whom', async () => {
    const { gone, inA, inB, mop, odd, opened, paper, pen, put, soap, storeA, storeB, toner } = here;
    const res = await exported(MOVEMENTS, here.auditor, RANGE);
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="stock-movements-${cairoYmd(new Date())}.csv"`,
    );
    const [a, b] = [`${storeA.code} | Store OC-ST-A | Branch A`, `${storeB.code} | Store OC-ST-B`];
    const [first, second, third] = opened;
    expect(await linesOf(res)).toEqual([
      'Date | Time | Document number | Movement | Warehouse code | Warehouse | Branch | Item code | Item | Unit | Quantity | Reason | Reason in words | Asking department | By | Unit cost before tax | Currency',
      `${whenOf(put)} | ${put.number} | Adjustment in | ${a} | ${mop.code} | Mop | Ream | 1 | Entry correction |  |  | Salwa Salem |  | `,
      `${whenOf(put)} | ${put.number} | Write-off | ${a} | ${soap.code} | Liquid soap | Ream | -2 | Damaged | '-1 عبوة |  | Salwa Salem |  | `,
      `${whenOf(gone)} | ${String(gone.number)} | Supplier return | ${a} | ${paper.code} | Paper | Ream | -2 | Damaged |  |  | Amira Salem |  | `,
      `${whenOf(inB)} | ${String(inB.number)} | Receipt | ${b} | Branch B | ${toner.code} | Toner | Ream | 3 |  |  |  | Hala Salem | 50.00 | EGP`,
      `${whenOf(inA)} | ${String(inA.number)} | Receipt | ${a} | ${pen.code} | Pen | Ream | 10 |  |  |  | Mona Salem | 50.00 | EGP`,
      // What was refused never came in, and what no store keeps moves nothing.
      `${whenOf(inA)} | ${String(inA.number)} | Receipt | ${a} | ${paper.code} | Paper | Ream | 6 |  |  |  | Mona Salem | 50.00 | EGP`,
      `${whenOf(third)} | ${third.number} | Opening balance | '007 | Kiosk | Branch A | ${odd.code} | '1/2 | Ream | 3 |  |  |  | Tarek Salem |  | `,
      `${whenOf(second)} | ${second.number} | Opening balance | ${b} | Branch B | ${soap.code} | Liquid soap | Ream | 7 |  |  |  | Tarek Salem |  | `,
      `${whenOf(first)} | ${first.number} | Opening balance | ${a} | ${mop.code} | Mop | Ream | 5 |  |  |  | Tarek Salem | 12.50 | EGP`,
      `${whenOf(first)} | ${first.number} | Opening balance | ${a} | ${soap.code} | Liquid soap | Ream | 2 |  |  |  | Tarek Salem |  | `,
    ]);
    const [taken] = await takenOf('stock', daysOf(RANGE), 1);
    expect(taken?.changes.slice(0, 3)).toMatchObject([
      { field: 'report', new: 'stock-movements' },
      { field: 'rowCount', new: 10 },
      { field: 'completed', new: true },
    ]);
  });

  it('the same in Arabic: what a return took back is «تالف», and what a store wrote off «تلف»', async () => {
    const { arab } = here;
    const res = await exported(MOVEMENTS, arab, RANGE);
    const table = await tableOf(res);
    expect(table[0]?.join(' | ')).toBe(
      'التاريخ | الوقت | رقم المستند | الحركة | كود المخزن | المخزن | الفرع | كود الصنف | الصنف | الوحدة | الكمية | السبب | توضيح السبب | الإدارة الطالبة | بواسطة | تكلفة الوحدة قبل الضريبة | العملة',
    );
    const words = [
      'الحركة',
      'المخزن',
      'الصنف',
      'الوحدة',
      'الكمية',
      'السبب',
      'توضيح السبب',
      'بواسطة',
    ];
    expect(await cellsOf(res, ...words)).toEqual([
      'تسوية بالزيادة | مخزن OC-ST-A | ممسحة | رزمة | 1 | تصحيح إدخال |  | سلوى سالم',
      "هالك | مخزن OC-ST-A | صابون سائل | رزمة | -2 | تلف | '-1 عبوة | سلوى سالم",
      'مرتجع مشتريات | مخزن OC-ST-A | ورق | رزمة | -2 | تالف |  | أميرة سالم',
      'توريد | مخزن OC-ST-B | حبر | رزمة | 3 |  |  | هالة سالم',
      'توريد | مخزن OC-ST-A | قلم | رزمة | 10 |  |  | منى سالم',
      'توريد | مخزن OC-ST-A | ورق | رزمة | 6 |  |  | منى سالم',
      "رصيد افتتاحي | كشك | '=1+1 | رزمة | 3 |  |  | طارق سالم",
      'رصيد افتتاحي | مخزن OC-ST-B | صابون سائل | رزمة | 7 |  |  | طارق سالم',
      'رصيد افتتاحي | مخزن OC-ST-A | ممسحة | رزمة | 5 |  |  | طارق سالم',
      'رصيد افتتاحي | مخزن OC-ST-A | صابون سائل | رزمة | 2 |  |  | طارق سالم',
    ]);
  });

  it('of the receipts: a row a line, what came, was taken in, refused and went back, each in its place', async () => {
    const { inA, inB, order, paper, pen, storeA, storeB, toner, visit } = here;
    const mine = `purchaseOrderId=${order.id}`;
    const res = await exported(REGISTER, here.auditor, mine);
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="goods-receipts-${cairoYmd(new Date())}.csv"`,
    );
    const from = `${order.number} | ${order.supplier.code} | Palm Stationers`;
    const [a, b] = [
      `Branch A | ${storeA.code} | Store OC-ST-A | ${from}`,
      `Branch B | ${storeB.code} | Store OC-ST-B | ${from}`,
    ];
    const ofA = `${String(inA.number)} | Posted | ${dayOf(inA)} | ${a} | '0012`;
    // Who posted it is written once, in Arabic, whichever language the file is in.
    const [mona, hala] = [here.mona.name.ar, here.hala.name.ar];
    expect(await linesOf(res)).toEqual([
      'Goods receipt | Status | Date | Branch | Warehouse code | Warehouse | Purchase order | Supplier code | Supplier | Supplier’s delivery-note number | Line number | Item code | Item | Unit | Delivered by the supplier | Accepted quantity | Refused quantity | Reason for refusal | Reason in words | Returned quantity | Posted by | Unit price before tax | Value of the accepted quantity before tax | Currency',
      // No price of what was not posted, as its record says none.
      ` | Cancelled |  | ${a} |  | 1 | ${paper.code} | Paper | Ream | 1 | 1 | 0 |  |  | 0 |  |  |  | `,
      ` | Draft |  | ${a} |  | 1 | ${pen.code} | Pen | Ream | 5 | 5 | 0 |  |  | 0 |  |  |  | `,
      ` | Draft |  | ${a} |  |  |  |  |  |  |  |  |  |  |  |  |  |  | `,
      `${String(inB.number)} | Posted | ${dayOf(inB)} | ${b} | B-7 | 1 | ${toner.code} | Toner | Ream | 3 | 3 | 0 |  |  | 0 | ${hala} | 50.00 | 150.00 | EGP`,
      `${ofA} | 1 | ${paper.code} | Paper | Ream | 9 | 6 | 3 | Damaged | '=2+2 مبلل | 2 | ${mona} | 50.00 | 300.00 | EGP`,
      `${ofA} | 2 | ${pen.code} | Pen | Ream | 10 | 10 | 0 |  |  | 0 | ${mona} | 50.00 | 500.00 | EGP`,
      `${ofA} | 3 | ${visit.code} | Servicing visit | Ream | 2 | 2 | 0 |  |  | 0 | ${mona} | 50.00 | 100.00 | EGP`,
    ]);
    const [taken] = await takenOf('goodsReceipt', { purchaseOrderId: order.id }, 1);
    expect(taken).toMatchObject({ action: 'export', by: here.auditor.id });
    // The rows of the file, and not the receipts.
    expect(taken?.changes.slice(0, -1)).toEqual([
      { field: 'rowCount', old: null, new: 7 },
      { field: 'completed', old: null, new: true },
    ]);
  });

  it('the same in Arabic, a receipt’s names as it holds them', async () => {
    const { arab, hala, inA, inB, mona, order, paper, pen, storeA, storeB, toner, visit } = here;
    const mine = `purchaseOrderId=${order.id}&status=posted`;
    const from = `${order.number} | ${order.supplier.code} | ${order.supplier.name.ar}`;
    const ofA = `${String(inA.number)} | مُرحَّل | ${dayOf(inA)} | فرع أ | ${storeA.code} | مخزن OC-ST-A | ${from} | '0012`;
    const [ream, none] = ['رزمة', '0 |  |  | 0'];
    expect(await linesOf(await exported(REGISTER, arab, mine))).toEqual([
      'رقم إذن الاستلام | الحالة | التاريخ | الفرع | كود المخزن | المخزن | رقم أمر الشراء | كود المورد | المورد | رقم إذن تسليم المورد | رقم البند | كود الصنف | الصنف | الوحدة | المُسلَّم من المورد | الكمية المقبولة | الكمية المرفوضة | سبب الرفض | توضيح السبب | الكمية المرتجعة | رحَّله | سعر الوحدة قبل الضريبة | قيمة الكمية المقبولة قبل الضريبة | العملة',
      `${String(inB.number)} | مُرحَّل | ${dayOf(inB)} | فرع ب | ${storeB.code} | مخزن OC-ST-B | ${from} | B-7 | 1 | ${toner.code} | حبر | ${ream} | 3 | 3 | ${none} | ${hala.name.ar} | 50.00 | 150.00 | EGP`,
      `${ofA} | 1 | ${paper.code} | ورق | ${ream} | 9 | 6 | 3 | تالف | '=2+2 مبلل | 2 | ${mona.name.ar} | 50.00 | 300.00 | EGP`,
      `${ofA} | 2 | ${pen.code} | قلم | ${ream} | 10 | 10 | ${none} | ${mona.name.ar} | 50.00 | 500.00 | EGP`,
      `${ofA} | 3 | ${visit.code} | ${visit.name.ar} | ${ream} | 2 | 2 | ${none} | ${mona.name.ar} | 50.00 | 100.00 | EGP`,
    ]);
  });
});

/** The filter that the trail says of a range. */
const daysOf = (query: string): Record<string, unknown> =>
  Object.fromEntries(new URLSearchParams(query));

describe('a file holds what its list lists (P5 plan §8.3)', () => {
  type Listed =
    AdministrationStockBalanceDto | AdministrationStockMovementDto | AdministrationGoodsReceiptDto;
  const STATUS = { draft: 'Draft', posted: 'Posted', cancelled: 'Cancelled' };
  /** What the file says of a row of the list, under the headings that each case names. */
  const rowsOf = (row: Listed): string[] => {
    if ('onHandQty' in row) {
      return [`${row.warehouseCode} | ${row.itemCode} | ${String(row.onHandQty)}`];
    }
    if ('direction' in row) {
      const qty = row.direction === 'out' ? -row.qty : row.qty;
      return [`${row.document.number} | ${String(row.itemCode)} | ${String(qty)}`];
    }
    // A receipt has as many rows as lines, and one with none has one.
    const { number, status, warehouse, deliveryNoteNo, lineCount } = row;
    const said = `${number ?? ''} | ${STATUS[status]} | ${warehouse.code} | ${deliveryNoteNo ?? ''}`;
    return Array.from({ length: Math.max(1, lineCount) }, () => said);
  };
  /** The list and then its file, asked the same: how many rows both have for each query. */
  const bothOf = async (
    path: string,
    headings: readonly string[],
    queries: readonly string[],
  ): Promise<number[]> => {
    const found: number[] = [];
    for (const query of queries) {
      const listed = answered<Listed[]>(
        await as(here.auditor).get(`${path}?pageSize=100&${query}`),
      ).flatMap((row) => rowsOf(row));
      const filed = await cellsOf(await exported(path, here.auditor, query), ...headings);
      // Without the mark that keeps a typed cell text.
      const rows = filed.map((row) => row.replace(/(^|\| )'/g, '$1'));
      expect([query, rows]).toEqual([query, listed]);
      found.push(rows.length);
    }
    return found;
  };

  it('the balances: by store, item, category with those under it, level and search, alone and together', async () => {
    const { cleaning, mop, paper, soap, storeA, storeB } = here;
    const found = await bothOf(
      BALANCES,
      ['Warehouse code', 'Item code', 'On hand'],
      [
        '',
        `warehouseId=${storeA.id}`,
        `warehouseId=${storeA.id},${storeB.id}`,
        `itemId=${soap.id}`,
        `categoryId=${cleaning.id}`,
        `categoryId=${mop.categoryId}`,
        'level=low',
        'level=out',
        'search=SOAP',
        `search=${encodeURIComponent('صابون')}`,
        `search=${paper.code}`,
        `categoryId=${cleaning.id}&warehouseId=${storeA.id}&search=mop`,
      ],
    );
    expect(found).toEqual([7, 4, 6, 2, 4, 2, 3, 1, 2, 2, 1, 1]);
  });

  it('the movements: by store, item, kinds, days and the start of a document’s number', async () => {
    const { gone, paper, storeB } = here;
    const today = cairoYmd(new Date());
    const found = await bothOf(
      MOVEMENTS,
      ['Document number', 'Item code', 'Quantity'],
      [
        RANGE,
        `${RANGE}&warehouseId=${storeB.id}`,
        `${RANGE}&itemId=${paper.id}`,
        `${RANGE}&kinds=goodsReceipt`,
        `${RANGE}&kinds=goodsReceipt,writeOff`,
        `${RANGE}&search=${String(gone.number).toLowerCase()}`,
        `${RANGE}&itemId=${paper.id}&kinds=supplierReturn`,
        `from=${addDaysYmd(today, -9)}&to=${addDaysYmd(today, -2)}`,
      ],
    );
    expect(found).toEqual([10, 2, 2, 3, 4, 1, 1, 0]);
  });

  it('the receipts: by status, store, supplier, order, item, days of posting and either number or the note’s', async () => {
    const { glue, inB, order, pen, storeB, toner } = here;
    // An order of what no store has, so that nothing more of the rest is to come.
    const other = await orderOf([[glue, 1]]);
    answered(await letGo(here.mona, await begun(other, [came(other, 0, 1)])));
    const found = await bothOf(
      REGISTER,
      ['Goods receipt', 'Status', 'Warehouse code', 'Supplier’s delivery-note number'],
      [
        '',
        'status=draft',
        'status=draft,cancelled',
        `warehouseId=${storeB.id}`,
        `supplierId=${order.supplier.supplierId}`,
        `supplierId=${String(new Types.ObjectId())}`,
        `purchaseOrderId=${order.id}`,
        // Every line of a receipt that has the item, and not the item's alone.
        `itemId=${pen.id}`,
        `itemId=${toner.id}`,
        RANGE,
        `search=${order.number.toLowerCase()}`,
        `search=${String(inB.number)}`,
        'search=b-',
        'search=001',
      ],
    );
    expect(found).toEqual([8, 2, 4, 1, 8, 0, 7, 4, 1, 4, 7, 1, 1, 3]);
  });

  it('and is asked by its list’s words alone: no page, none it does not know, and no more days', async () => {
    const today = cairoYmd(new Date());
    const wrong: [path: string, query: string][] = [
      ...[
        [BALANCES, ''],
        [MOVEMENTS, `${RANGE}&`],
        [REGISTER, ''],
      ].flatMap(([path = '', query = '']): [string, string][] =>
        ['page=1', 'pageSize=100', 'everything=1'].map((more) => [path, `${query}${more}`]),
      ),
      [MOVEMENTS, ''],
      [MOVEMENTS, `from=${today}`],
      [MOVEMENTS, `from=${today}&to=${addDaysYmd(today, -1)}`],
      [MOVEMENTS, `from=${addDaysYmd(today, -366)}&to=${today}`],
      [REGISTER, 'from=yesterday'],
      [BALANCES, 'level=high'],
    ];
    for (const [path, query] of wrong) {
      const res = await exported(path, here.auditor, query);
      expect([path, query, res.status]).toEqual([path, query, 400]);
      refused(res, 400, 'VALIDATION_FAILED');
      expect(res.headers['content-disposition']).toBeUndefined();
    }
    const year = `from=${addDaysYmd(today, -365)}&to=${today}`;
    expect(await cellsOf(await exported(MOVEMENTS, here.auditor, year), 'Quantity')).toHaveLength(
      10,
    );
  });
});

describe('who takes a file, and what is in theirs (P5 plan §9.3)', () => {
  const ALL = [
    [BALANCES, ''],
    [MOVEMENTS, RANGE],
    [REGISTER, ''],
  ] as const;
  /** The stores of whose rows each of the three is. */
  const storesOf = async (who: Person, activeBranchId?: string, more = ''): Promise<string[]> =>
    Promise.all(
      ALL.map(async ([path, query]) => {
        const res = await exported(path, who, `${query}${more}`, activeBranchId);
        return [...new Set(await cellsOf(res, 'Warehouse code'))].sort().join();
      }),
    );
  const COST = ['Unit cost before tax', 'Currency'];
  const PRICES = ['Unit price before tax', 'Value of the accepted quantity before tax', 'Currency'];

  it('whoever holds its key, which no list opens and which opens no list; the ready-made roles as they say', async () => {
    const { affairs, atA, auditor, near, officer, world } = here;
    const lists = await signIn('files-none', [LISTS, RECEIPTS], 'organization', atA);
    const codes = async (who: { token: string }, file: boolean): Promise<number[]> =>
      Promise.all(
        ALL.map(async ([path, query]) => {
          const res = file
            ? await exported(path, who, query)
            : await as(who).get(`${path}?${query}`);
          if (res.status === 403) refused(res, 403, 'FORBIDDEN');
          return res.status;
        }),
      );
    expect([await codes(lists, false), await codes(lists, true)]).toEqual([
      [200, 200, 200],
      [403, 403, 403],
    ]);
    expect([await codes(near, false), await codes(near, true)]).toEqual([
      [403, 403, 403],
      [200, 200, 200],
    ]);
    expect(await codes(auditor, true)).toEqual([200, 200, 200]);
    expect(await codes(affairs, true)).toEqual([200, 200, 403]);
    expect(await codes(officer, true)).toEqual([403, 403, 403]);
    expect(await codes({ token: world.outsiderToken }, true)).toEqual([403, 403, 403]);
    expect(await codes({ token: 'none' }, true)).toEqual([401, 401, 401]);
  });

  it('over the stores of that key, whatever the lists show, and of the branch chosen in the top bar', async () => {
    const { atA, atB, far, near, own, storeA, whole } = here;
    const [a, b] = ["'007,OC-ST-A", 'OC-ST-B'];
    const lists = await alsoHolds(
      await alsoHolds(far, LISTS, 'organization'),
      RECEIPTS,
      'organization',
    );
    expect(
      new Set(
        answered<AdministrationStockBalanceDto[]>(await as(lists).get(BALANCES)).map(
          ({ warehouseCode }) => warehouseCode,
        ),
      ),
    ).toEqual(new Set(['007', 'OC-ST-A', 'OC-ST-B']));
    expect(await storesOf(lists)).toEqual([b, b, b]);
    // A store out of reach finds nothing, as its list would.
    expect(await storesOf(lists, undefined, `&warehouseId=${storeA.id}`)).toEqual(['', '', '']);
    expect(await storesOf(near)).toEqual([a, a, 'OC-ST-A']);
    expect(await storesOf(whole)).toEqual([`${a},${b}`, `${a},${b}`, `OC-ST-A,${b}`]);
    expect(await storesOf(whole, atA.branchId)).toEqual([a, a, 'OC-ST-A']);
    expect(await storesOf(whole, atB.branchId)).toEqual([b, b, b]);
    // A store is nobody's own.
    expect(await storesOf(own)).toEqual(['', '', '']);
  });

  it('what a unit cost to whoever sees the whole company’s orders, and to others no such column', async () => {
    const { buyerA, decider, near, own, whole } = here;
    const costs = async (who: Person, activeBranchId?: string) => {
      const res = await exported(MOVEMENTS, who, RANGE, activeBranchId);
      const headings = await headingsOf(res);
      return COST.every((name) => headings.includes(name))
        ? cellsOf(res, ...COST)
        : headings.slice(-1);
    };
    for (const who of [near, buyerA, decider, own, whole]) expect(await costs(who)).toEqual(['By']);
    const [none, bought] = [' | ', '50.00 | EGP'];
    expect(await costs(here.auditor)).toEqual([
      ...[none, none, none, bought, bought, bought],
      ...[none, none, '12.50 | EGP', none],
    ]);
    // A branch chosen in the top bar takes rows out of the file, and hides no cost of those in it.
    expect(await costs(here.auditor, here.atA.branchId)).toEqual([
      ...[none, none, none, bought, bought, none, '12.50 | EGP', none],
    ]);
    expect(await costs(here.auditor, here.atB.branchId)).toEqual([bought, none]);
  });

  it('what an order bought at to whoever reads the orders of the branch that bought, wherever the goods went', async () => {
    const { atA, atB, auditor, buyerA, buyerB, decider, near, order, own, whole } = here;
    const mine = `purchaseOrderId=${order.id}&status=posted`;
    const prices = async (who: Person, activeBranchId?: string) => {
      const res = await exported(REGISTER, who, mine, activeBranchId);
      const headings = await headingsOf(res);
      return PRICES.every((name) => headings.includes(name))
        ? cellsOf(res, 'Warehouse code', ...PRICES)
        : headings.slice(-1);
    };
    const toA = [
      'OC-ST-A | 50.00 | 300.00 | EGP',
      'OC-ST-A | 50.00 | 500.00 | EGP',
      'OC-ST-A | 50.00 | 100.00 | EGP',
    ];
    // Whoever reads no order has no such column: deciding one does not open the register of them.
    for (const who of [near, whole, decider]) expect(await prices(who)).toEqual(['Posted by']);
    expect(await prices(buyerA)).toEqual(toA);
    // Bought by A and delivered to B, whose own buyer reads orders, and not this one.
    expect(await prices(buyerB)).toEqual(['OC-ST-B |  |  | ']);
    expect(await prices(auditor)).toEqual(['OC-ST-B | 50.00 | 150.00 | EGP', ...toA]);
    expect(await prices(auditor, atA.branchId)).toEqual(toA);
    // The whole company's reader, with B chosen, reads B's orders alone.
    expect(await prices(auditor, atB.branchId)).toEqual(['OC-ST-B |  |  | ']);
    expect(await prices(own)).toEqual([]);
  });

  it('what is still to come by the orders they read, as the list says it, and to a reader of none no such column', async () => {
    const { atB, auditor, buyerB, decider, near, whole } = here;
    const toCome = async (who: Person, activeBranchId?: string) =>
      sheetOf(await exported(BALANCES, who, 'level=low', activeBranchId));
    for (const who of [near, whole, decider]) {
      const res = await exported(BALANCES, who, 'level=low');
      expect((await headingsOf(res)).slice(-1)).toEqual(['Last movement']);
    }
    const listed = async (activeBranchId?: string) =>
      answered<AdministrationStockBalanceDto[]>(
        await as(auditor, activeBranchId).get(`${BALANCES}?level=low`),
      ).map(({ onOrderQty }) => String(onOrderQty));
    const says = (rows: Record<string, string>[]) => rows.map((row) => row['On order']);
    expect(says(await toCome(auditor))).toEqual(['6', '1', '25']);
    expect(await listed()).toEqual(['6', '1', '25']);
    // Of what A bought for B's store, whoever reads B's orders is told of none.
    expect(says(await toCome(buyerB))).toEqual(['0']);
    expect(says(await toCome(auditor, atB.branchId))).toEqual(['0']);
    expect(await listed(atB.branchId)).toEqual(['0']);
  });
});

describe('the whole of it (OD-60 A)', () => {
  it('has every row its filters find, each named, and asks what is to come of every one', async () => {
    const { auditor, mona, near, paper, soap, tarek } = here;
    const store = await storeOf();
    // Before every other by their codes, so that the last to be told of is what is still to come.
    const [row] = await AdministrationItemModel.find({ _id: soap.id }).lean().exec();
    const many = Array.from({ length: 101 }, (_, i) => ({
      ...row,
      _id: new Types.ObjectId(),
      ...{ code: `AAA-${String(i).padStart(3, '0')}`, nameKey: `many ${String(i)}`, minQty: 3 },
      name: { ar: `كثير ${String(i)}`, en: `Many ${String(i)}` },
    }));
    await AdministrationItemModel.collection.insertMany(many as never[]);
    const counted = many.map(({ _id }) => [{ id: String(_id), unitId: soap.unitId }, 2] as const);
    await openedWith(store, counted.slice(0, 100));
    await openedWith(store, counted.slice(100));
    const bought = await orderOf([[paper, 9, store]]);
    await posted(await begun(bought, [came(bought, 0, 3)], {}, store));

    const inStore = `warehouseId=${store.id}`;
    const pages = async <T>(path: string, query: string): Promise<T[]> => [
      ...answered<T[]>(await as(auditor).get(`${path}?pageSize=100&page=1&${query}`)),
      ...answered<T[]>(await as(auditor).get(`${path}?pageSize=100&page=2&${query}`)),
    ];
    const low = `level=low&${inStore}`;
    const rows = await sheetOf(await exported(BALANCES, auditor, low));
    expect(rows).toHaveLength(102);
    expect(rows.map((one) => [one['Item code'], one['On hand'], one['On order']])).toEqual(
      (await pages<AdministrationStockBalanceDto>(BALANCES, low)).map(
        ({ itemCode, onHandQty, onOrderQty }) => [itemCode, String(onHandQty), String(onOrderQty)],
      ),
    );
    expect(rows.at(-1)).toMatchObject({ 'Item code': paper.code, 'On hand': '3', 'On order': '6' });
    const moved = await sheetOf(await exported(MOVEMENTS, auditor, `${RANGE}&${inStore}`));
    expect(moved.map((one) => [one['Item code'], one.Quantity])).toEqual(
      (await pages<AdministrationStockMovementDto>(MOVEMENTS, `${RANGE}&${inStore}`)).map(
        ({ itemCode, qty }) => [itemCode, String(qty)],
      ),
    );
    expect(moved).toHaveLength(102);
    for (const [file, ...named] of [
      [rows, 'Warehouse', 'Branch', 'Item', 'Category', 'Unit'],
      [moved, 'Warehouse code', 'Warehouse', 'Branch', 'Item', 'Unit', 'By'],
    ] as const) {
      expect(file.filter((one) => named.some((name) => one[name] === ''))).toEqual([]);
    }
    expect(new Set(moved.map(({ By }) => By))).toEqual(new Set([mona.name.en, tarek.name.en]));
    expect(await sheetOf(await exported(BALANCES, near, inStore))).toHaveLength(102);
  });

  it('has a day from its first minute to its last, by Cairo’s clock', async () => {
    const { auditor, paper } = here;
    const store = await storeOf();
    // In summer time, and far from the nights on which the clock is moved.
    const [day, next] = ['2026-06-10', '2026-06-11'];
    const bought = await orderOf([[paper, 10, store]]);
    const minutes = (from: Date, n: number) => new Date(from.getTime() + n * 60_000);
    const numbers: (string | null)[] = [];
    for (const [i, at] of [
      minutes(cairoDayStart(day), -1),
      minutes(cairoDayStart(day), 5),
      minutes(cairoDayStart(next), -1),
      cairoDayStart(next),
    ].entries()) {
      const doc = await posted(await begun(bought, [came(bought, 0, i + 1)], {}, store), at);
      numbers.push(doc.number);
    }
    const that = `from=${day}&to=${day}&warehouseId=${store.id}`;
    expect(
      await cellsOf(
        await exported(MOVEMENTS, auditor, that),
        ...['Date', 'Time', 'Document number', 'Quantity'],
      ),
    ).toEqual([
      `${day} | 23:59 | ${String(numbers[2])} | 3`,
      `${day} | 00:05 | ${String(numbers[1])} | 2`,
    ]);
    const received = await cellsOf(
      await exported(REGISTER, auditor, that),
      ...['Date', 'Goods receipt', 'Accepted quantity'],
    );
    expect(received).toEqual([
      `${day} | ${String(numbers[2])} | 3`,
      `${day} | ${String(numbers[1])} | 2`,
    ]);
    const held = await exported(BALANCES, auditor, `warehouseId=${store.id}`);
    expect(await cellsOf(held, 'On hand', 'Last movement')).toEqual([`10 | ${next}`]);
  });

  it('has what was posted while its names were read, and does not guess what it did not ask', async () => {
    const { auditor, mop, paper } = here;
    const [store, other] = [await storeOf(), await storeOf()];
    const [first, second] = [
      await made<AdministrationItemDto>('/items', {
        ...{ name: { ar: 'متأخر', en: 'Late' }, categoryId: mop.categoryId },
        ...{ unitId: paper.unitId, minQty: 5 },
      }),
      await made<AdministrationItemDto>('/items', {
        ...{ name: { ar: 'أشد تأخرا', en: 'Later' }, categoryId: mop.categoryId },
        ...{ unitId: paper.unitId },
      }),
    ];
    const at = `${store.code} | Store ${store.code}`;
    const units = administrationCatalogItemService.unitNames.bind(administrationCatalogItemService);
    vi.spyOn(administrationCatalogItemService, 'unitNames').mockImplementationOnce(async (ids) => {
      const names = await units(ids);
      await openedWith(store, [[first, 1]]);
      return names;
    });
    const low = `level=low&warehouseId=${store.id}`;
    const words = ['Warehouse code', 'Warehouse', 'Branch', 'Item', 'Category', 'Unit'];
    const said = async () =>
      cellsOf(await exported(BALANCES, auditor, low), ...words, 'On hand', 'On order');
    // Nobody asked whether any of it is to come, and a 0 would say that nothing is.
    expect(await said()).toEqual([`${at} |  | Late |  |  | 1 | `]);
    expect(await said()).toEqual([`${at} | Branch A | Late | Tools | Ream | 1 | 0`]);

    const people = directoryProfileService.resolve.bind(directoryProfileService);
    vi.spyOn(directoryProfileService, 'resolve').mockImplementationOnce(async (ids) => {
      const names = await people(ids);
      await openedWith(other, [[second, 4]], 'ola');
      return names;
    });
    const moves = async () =>
      cellsOf(
        await exported(MOVEMENTS, auditor, `${RANGE}&warehouseId=${other.id}`),
        ...['Movement', 'Warehouse code', 'Warehouse', 'Branch', 'Item', 'Unit', 'Quantity', 'By'],
      );
    expect(await moves()).toEqual(['Opening balance |  |  |  |  |  | 4 | ']);
    expect(await moves()).toEqual([
      `Opening balance | ${other.code} | Store ${other.code} | Branch A | Later | Ream | 4 | Ola Salem`,
    ]);
  });
});

describe('a download in the trail (P5 plan §8.3)', () => {
  const NOTHING = new Types.ObjectId().toHexString();
  /** Days that no other case asks for, so that what they leave in the trail is the case's own. */
  const since = (days: number): string =>
    RANGE.replace(/^from=[^&]+/, `from=${addDaysYmd(cairoYmd(new Date()), -days)}`);
  /** Of each file asked with `filter`: how many rows went, and whether that was all of it. */
  const wentOf = async (path: string, filter: Record<string, unknown>, n: number) =>
    (await takenOf(path === REGISTER ? 'goodsReceipt' : 'stock', filter, n)).map(({ changes }) =>
      ['rowCount', 'completed'].map((name) => changes.find(({ field }) => field === name)?.new),
    );
  /** Before the second of its rows, the next file of either waits for `meanwhile`. */
  const pausing = (path: string, meanwhile: () => Promise<void>): void => {
    const paused = <T>(rows: ClosableCursor<T>): ClosableCursor<T> => ({
      async *[Symbol.asyncIterator]() {
        let first = true;
        for await (const row of rows) {
          if (!first) await meanwhile();
          first = false;
          yield row;
        }
      },
      close: () => rows.close(),
    });
    if (path === REGISTER) {
      const real = receipts.toExport.bind(receipts);
      vi.spyOn(receipts, 'toExport').mockImplementationOnce((...asked) => paused(real(...asked)));
      return;
    }
    const real = movements.toExport.bind(movements);
    vi.spyOn(movements, 'toExport').mockImplementationOnce((...asked) => {
      const found = real(...asked);
      return { ...found, cursor: () => paused(found.cursor()) };
    });
  };
  /** The whole lines of a file under its headings. */
  const rowsIn = (text: string): number => Math.max(0, text.split('\n').length - 2);
  /**
   * A file as it comes over a wire, to a client that leaves at its first row or stays to its end: how
   * many rows came under its headings, and whether it ended or was broken off. `closed` once it is over.
   */
  const download = async (
    path: string,
    query: string,
    { leaves = false, closed = () => undefined }: { leaves?: boolean; closed?: () => void } = {},
  ): Promise<{ rows: number; ended: boolean }> => {
    const server = http.createServer((req, res) => {
      res.once('close', closed);
      here.world.app(req, res);
    });
    await once(server.listen(0), 'listening');
    try {
      const { port } = server.address() as AddressInfo;
      const asked = http.get({
        ...{ port, path: `/api/v1/administration${path}/export?${query}` },
        headers: { Authorization: `Bearer ${here.auditor.token}` },
      });
      const [res] = (await once(asked, 'response')) as [http.IncomingMessage];
      // What is broken off is an error of its reader's.
      for (const one of [asked, res]) one.on('error', () => undefined);
      let text = '';
      await new Promise<void>((done) => {
        res.once('close', done);
        res.setEncoding('utf8').on('data', (chunk: string) => {
          text += chunk;
          if (leaves && rowsIn(text) > 0) asked.destroy();
        });
      });
      return { rows: rowsIn(text), ended: res.complete };
    } finally {
      server.closeAllConnections();
      server.close();
    }
  };

  it('whose read breaks is in it, by the rows that went, and comes to its reader broken off', async () => {
    const query = since(2);
    for (const path of [MOVEMENTS, REGISTER]) {
      pausing(path, () => Promise.reject(new Error('the read broke')));
      const { rows, ended } = await download(path, query);
      expect([path, ended]).toEqual([path, false]);
      expect(rows, path).toBeGreaterThan(0);
      expect(await wentOf(path, daysOf(query), 1)).toEqual([[rows, false]]);
    }
  });

  it('whose reader leaves is in it, by the rows that went', async () => {
    const query = since(3);
    for (const path of [MOVEMENTS, REGISTER]) {
      let closed: () => void = () => undefined;
      const left = new Promise<void>((done) => {
        closed = done;
      });
      pausing(path, () => left);
      expect(await download(path, query, { leaves: true, closed })).toMatchObject({ ended: false });
      const [[went, completed] = []] = await wentOf(path, daysOf(query), 1);
      expect([path, completed]).toEqual([path, false]);
      // And one who stays has more, and all of it.
      const whole = await download(path, query);
      expect([path, whole.ended]).toEqual([path, true]);
      expect(await wentOf(path, daysOf(query), 2)).toEqual([
        [went, false],
        [whole.rows, true],
      ]);
      expect(went).toBeGreaterThan(0);
      expect(went).toBeLessThan(whole.rows);
    }
  });

  it('asked for by its headers alone: they are the file’s, nothing is read for them, and it is not in it', async () => {
    const people = vi.spyOn(directoryProfileService, 'resolve');
    /** The module's collections that are read while `act` runs, and its answer. */
    const readBy = async (act: () => Promise<Answer>): Promise<[res: Answer, read: string[]]> => {
      const seen = new Set<string>();
      const listener = ({ commandName, command }: { commandName: string; command: object }) => {
        const of: unknown = (command as Record<string, unknown>)[commandName];
        if (typeof of === 'string' && of.startsWith('administration_')) seen.add(of);
      };
      const client = mongoose.connection.getClient();
      client.on('commandStarted', listener);
      try {
        return [await act(), [...seen]];
      } finally {
        client.off('commandStarted', listener);
      }
    };
    const headers = (res: Answer) =>
      ['content-type', 'content-disposition', 'cache-control'].map((name) => res.headers[name]);
    for (const [path, query, filter] of [
      [BALANCES, `itemId=${NOTHING}&level=low`, { itemId: NOTHING, level: 'low' }],
      [MOVEMENTS, `itemId=${NOTHING}&${RANGE}`, { itemId: NOTHING, ...daysOf(RANGE) }],
      [REGISTER, `itemId=${NOTHING}`, { itemId: NOTHING }],
    ] as const) {
      const [head, readForHead] = await readBy(() =>
        request(here.world.app)
          .head(`/api/v1/administration${path}/export?${query}`)
          .set('Authorization', `Bearer ${here.auditor.token}`),
      );
      expect([path, head.status, readForHead]).toEqual([path, 200, []]);
      expect(people).not.toHaveBeenCalled();
      const [file, readForFile] = await readBy(() => exported(path, here.auditor, query));
      expect(readForFile.length, path).toBeGreaterThan(0);
      expect(headers(head)).toEqual(headers(file));
      // The one row is the file's, which had none and was whole.
      expect(await wentOf(path, filter, 1)).toEqual([[0, true]]);
      people.mockClear();
    }
  });

  it('whose names cannot be read is an error and no file, and is not in it', async () => {
    const gone = new Error('gone');
    vi.spyOn(administrationCatalogItemService, 'unitNames').mockRejectedValueOnce(gone);
    vi.spyOn(directoryProfileService, 'resolve').mockRejectedValueOnce(gone);
    for (const [path, query, filter] of [
      [BALANCES, `itemId=${NOTHING}`, { itemId: NOTHING }],
      [MOVEMENTS, `${RANGE}&warehouseId=${NOTHING}`, { warehouseId: NOTHING, ...daysOf(RANGE) }],
    ] as const) {
      const res = await exported(path, here.auditor, query);
      expect([path, res.status]).toEqual([path, 500]);
      expect(res.headers['content-type']).toContain('application/json');
      expect(res.headers['content-disposition']).toBeUndefined();
      expect(await linesOf(await exported(path, here.auditor, query))).toHaveLength(1);
      expect(await wentOf(path, filter, 1)).toEqual([[0, true]]);
    }
  });

  it('is of one read to its end, with no page in it, a minute of the server’s work and its disk to sort on', async () => {
    for (const [collection, name, path, query] of [
      ['administration_stock_balances', 'aggregate', BALANCES, ''],
      ['administration_stock_movements', 'find', MOVEMENTS, RANGE],
      ['administration_goods_receipts', 'find', REGISTER, ''],
    ] as const) {
      const sent = await commandsOn(collection, () => exported(path, here.auditor, query));
      const whole = sent.filter(({ command }) => command.allowDiskUse === true);
      expect(whole.map(({ commandName, command }) => [commandName, command.maxTimeMS])).toEqual([
        [name, 60_000],
      ]);
      const { limit, skip, pipeline } = whole[0]?.command ?? {};
      expect([limit, skip, JSON.stringify(pipeline ?? [])]).toEqual([
        ...[undefined, undefined, expect.not.stringMatching(/\$(limit|skip)/)],
      ]);
    }
  });
});

describe('the orders’ file (P4 plan §8.5)', () => {
  it('says what was received of each line, what went back told, before what was cancelled of it', async () => {
    const { order } = here;
    const res = await exported('/purchase-orders', here.auditor, `search=${order.number}`);
    const headings = await headingsOf(res);
    const at = headings.indexOf('Received quantity');
    expect(headings.slice(at - 1, at + 2)).toEqual([
      ...['Quantity', 'Received quantity', 'Cancelled quantity'],
    ]);
    const { lines } = await read(order);
    const cells = await cellsOf(res, 'Quantity', 'Received quantity', 'Cancelled quantity');
    expect(cells).toEqual(['10 | 4 | 0', '4 | 3 | 0', '40 | 10 | 5', '2 | 2 | 0']);
    expect(cells).toEqual(
      lines.map(({ qty, receivedQty, cancelledQty }) =>
        [qty, receivedQty, cancelledQty].map(String).join(' | '),
      ),
    );
  });
});
