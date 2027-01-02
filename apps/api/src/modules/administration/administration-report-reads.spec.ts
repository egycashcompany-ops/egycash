// What the reports read of the documents (P5 plan §6.12, §7.13, §7.15), field by field: the integrity
// report's rows are typed as whole, so a field left out of a query would be a counter that reads as nothing,
// and one too many would be a cost that no report has a use for. And which rows each asks for: the live ones,
// of the whole company, those whose status counts. What the rows say is each feature's `*-reports.spec.ts`'s.
import { Types, type ClientSession, type Model, type Schema } from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
// The manifest first: it loads the platform as a boot does.
import { administrationModule } from './administration.module';
import { AdministrationPurchaseOrderModel } from './procurement/purchase-orders/purchase-order.model';
import { administrationPurchaseOrderRepository } from './procurement/purchase-orders/purchase-order.repository';
import { AdministrationPurchaseRequestModel } from './procurement/purchase-requests/purchase-request.model';
import { administrationPurchaseRequestRepository } from './procurement/purchase-requests/purchase-request.repository';
import { type ReportRead } from './shared/report-read';
import { AdministrationGoodsReceiptModel } from './warehouses/goods-receipts/goods-receipt.model';
import { administrationGoodsReceiptRepository } from './warehouses/goods-receipts/goods-receipt.repository';
import { AdministrationMaterialRequestModel } from './warehouses/material-requests/material-request.model';
import { administrationMaterialRequestRepository } from './warehouses/material-requests/material-request.repository';
import { AdministrationOpeningBalanceModel } from './warehouses/opening-balances/opening-balance.model';
import { administrationOpeningBalanceRepository } from './warehouses/opening-balances/opening-balance.repository';
import { AdministrationStockAdjustmentModel } from './warehouses/stock-adjustments/stock-adjustment.model';
import { administrationStockAdjustmentRepository } from './warehouses/stock-adjustments/stock-adjustment.repository';
import { AdministrationStockIssueModel } from './warehouses/stock-issues/stock-issue.model';
import { administrationStockIssueRepository } from './warehouses/stock-issues/stock-issue.repository';
import { AdministrationStockReturnModel } from './warehouses/stock-returns/stock-return.model';
import { administrationStockReturnRepository } from './warehouses/stock-returns/stock-return.repository';
import { AdministrationSupplierReturnModel } from './warehouses/supplier-returns/supplier-return.model';
import { administrationSupplierReturnRepository } from './warehouses/supplier-returns/supplier-return.repository';

const id = (n: number): Types.ObjectId => new Types.ObjectId(n.toString(16).padStart(24, '0'));
const ids = [String(id(1)), String(id(2))];
const session = { id: 'the transaction' } as unknown as ClientSession;
const HELD = { maxTimeMS: 60_000, allowDiskUse: true } as const;
const LIVE = { isDeleted: false };

/** What was said of a model, call by call; it answers `rows`. */
const asked = (model: object, method: 'find' | 'aggregate', rows: unknown = []) => {
  const said: [string, ...unknown[]][] = [];
  const query: object = new Proxy(
    {},
    {
      get:
        (_, name: string) =>
        (...args: unknown[]) => {
          if (name === 'exec') return Promise.resolve(rows);
          said.push([name, ...args]);
          return query;
        },
    },
  );
  vi.spyOn(model as Model<object>, method).mockImplementation(((sent: unknown) => {
    said.push([method, sent]);
    return query;
  }) as never);
  return said;
};

/** Each collection that the integrity report walks, and what of a document it has a use for. */
const WALKED: readonly [
  string,
  Model<never>,
  { forReport: (read: ReportRead, filter?: never) => Promise<unknown> },
  { header: readonly string[]; line: readonly string[] },
][] = (
  [
    [
      'a receipt',
      AdministrationGoodsReceiptModel,
      administrationGoodsReceiptRepository,
      {
        header: ['number', 'warehouseId'],
        line: ['_id', 'itemId', 'acceptedQty', 'returnedQty', 'movedStock'],
      },
    ],
    [
      'a return',
      AdministrationSupplierReturnModel,
      administrationSupplierReturnRepository,
      { header: ['number', 'warehouseId'], line: ['_id', 'itemId', 'qty', 'movedStock'] },
    ],
    [
      'an adjustment',
      AdministrationStockAdjustmentModel,
      administrationStockAdjustmentRepository,
      { header: ['number', 'warehouseId'], line: ['_id', 'itemId', 'kind', 'qty'] },
    ],
    [
      'an opening',
      AdministrationOpeningBalanceModel,
      administrationOpeningBalanceRepository,
      { header: ['number', 'warehouseId'], line: ['_id', 'itemId', 'qty'] },
    ],
    [
      'an order',
      AdministrationPurchaseOrderModel,
      administrationPurchaseOrderRepository,
      { header: ['number'], line: ['_id', 'itemId', 'receivedQty'] },
    ],
    [
      'a request',
      AdministrationPurchaseRequestModel,
      administrationPurchaseRequestRepository,
      { header: ['number'], line: ['_id', 'itemId', 'qty', 'orderedQty', 'cancelledQty'] },
    ],
    [
      'a material request',
      AdministrationMaterialRequestModel,
      administrationMaterialRequestRepository,
      { header: ['number'], line: ['_id', 'itemId', 'qty', 'issuedQty', 'cancelledQty'] },
    ],
    [
      'a stock issue',
      AdministrationStockIssueModel,
      administrationStockIssueRepository,
      { header: ['number', 'warehouseId'], line: ['_id', 'itemId', 'qty', 'returnedQty'] },
    ],
    [
      'a stock return',
      AdministrationStockReturnModel,
      administrationStockReturnRepository,
      { header: ['number', 'warehouseId'], line: ['_id', 'itemId', 'qty'] },
    ],
  ] as const
).map((row) => row as never);

afterEach(() => {
  vi.restoreAllMocks();
});

it('the module loads', () => {
  expect(administrationModule).toBeDefined();
});

describe.each(WALKED)('%s, as the integrity report reads it', (_, model, repository, fields) => {
  it('is what it moved or counts and no more, and each is a field that the document has', async () => {
    const said = asked(model, 'find', ['a row']);
    expect(await repository.forReport({ after: null })).toEqual(['a row']);
    const wanted = [...fields.header, ...fields.line.map((field) => `lines.${field}`)];
    expect(said.filter(([name]) => name === 'select')).toEqual([['select', wanted]]);
    const { schema } = model as unknown as { schema: Schema };
    const lines = (schema.path('lines') as unknown as { schema: Schema }).schema;
    for (const field of fields.header) expect(schema.path(field), field).toBeDefined();
    for (const field of fields.line) expect(lines.path(field), field).toBeDefined();
  });

  it('is asked of the live ones, whoever’s they are, with what it is told to find', async () => {
    const said = asked(model, 'find');
    await repository.forReport({ after: null }, { status: 'posted' } as never);
    const [[, filter] = []] = said;
    // An order is asked for whole: no filter of its own is taken.
    const told = fields.line.includes('receivedQty')
      ? LIVE
      : { $and: [LIVE, { status: 'posted' }] };
    expect(filter).toEqual({ $and: [told, {}] });
  });
});

describe.each([
  ['a receipt', AdministrationGoodsReceiptModel, administrationGoodsReceiptRepository],
  ['a return', AdministrationSupplierReturnModel, administrationSupplierReturnRepository],
] as const)('the other side of %s, for an item’s card', (_, model, repository) => {
  it('is its supplier and nothing else of it, asked of all its documents at once', async () => {
    const said = asked(model, 'find');
    await repository.suppliersOf(ids);
    expect(said).toEqual([
      ['find', { $and: [LIVE, { _id: { $in: [id(1), id(2)] } }] }],
      ['select', { supplierId: 1, supplier: 1 }],
      ['lean'],
    ]);
  });
});

it('what was accepted of an order is summed over its posted receipts, by its own line', async () => {
  const said = asked(AdministrationGoodsReceiptModel, 'aggregate', [{ _id: id(8), qty: 5 }]);
  const found = await administrationGoodsReceiptRepository.acceptedOn(ids, session);
  expect([...found]).toEqual([[String(id(8)), 5]]);
  expect(said).toEqual([
    [
      'aggregate',
      [
        {
          $match: {
            $and: [LIVE, { purchaseOrderId: { $in: [id(1), id(2)] }, status: { $in: ['posted'] } }],
          },
        },
        { $unwind: '$lines' },
        { $group: { _id: '$lines.poLineId', qty: { $sum: '$lines.acceptedQty' } } },
      ],
    ],
    ['option', HELD],
    ['session', session],
  ]);
});

it('the orders of a request are read as they were for whoever sets no limit, and within the report’s for it', async () => {
  const limitsOf = async (...limits: [] | [typeof HELD]) => {
    const said = asked(AdministrationPurchaseOrderModel, 'find');
    await administrationPurchaseOrderRepository.citing(ids, session, ...limits);
    expect(said).toContainEqual(['session', session]);
    return said.filter(([name]) => name === 'setOptions');
  };
  expect(await limitsOf()).toEqual([['setOptions', {}]]);
  expect(await limitsOf(HELD)).toEqual([['setOptions', HELD]]);
});
