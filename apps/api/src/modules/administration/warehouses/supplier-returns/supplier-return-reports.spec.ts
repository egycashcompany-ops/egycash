// What the module's reports ask of the returns (P5 plan §6.12, §7.15): whom the goods went back to, what each
// posted one should have moved, and what the posted ones took of their orders and their receipts. Which rows
// a query finds is the integration suite's.
import { Types, type ClientSession, type PipelineStage } from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  givenBackOfOrders,
  postedReturnLines,
  returnedOfReceipts,
  suppliersOfSupplierReturns,
} from './supplier-return-reports';
import { AdministrationSupplierReturnModel } from './supplier-return.model';
import { administrationSupplierReturnRepository as repository } from './supplier-return.repository';

const id = (n: number): Types.ObjectId => new Types.ObjectId(n.toString(16).padStart(24, '0'));
const session = {} as ClientSession;

afterEach(() => {
  vi.restoreAllMocks();
});

it('whom a return’s goods went back to is asked by its id', async () => {
  const to = { _id: id(1), supplierId: id(5), supplier: { code: 'SUP-1' } };
  vi.spyOn(repository, 'suppliersOf').mockResolvedValue([to] as never);
  expect([...(await suppliersOfSupplierReturns([String(id(1))]))]).toEqual([[String(id(1)), to]]);
});

it('a posted return should have moved what its receipt had put into the stock, and nothing else', async () => {
  const forReport = vi.spyOn(repository, 'forReport').mockResolvedValue([
    {
      ...{ _id: id(1), number: 'SRN-2026-000001', warehouseId: id(3) },
      lines: [
        { _id: id(11), itemId: id(21), qty: 4, movedStock: true },
        { _id: id(12), itemId: id(22), qty: 6, movedStock: false },
      ],
    },
  ]);
  const [found] = await postedReturnLines({ after: null }, String(id(3)));
  expect(found?.lines.map(({ kind, qty }) => [kind, qty])).toEqual([
    ['supplierReturn', 4],
    ['supplierReturn', 0],
  ]);
  expect(forReport.mock.calls).toEqual([
    [{ after: null }, { status: { $in: ['posted'] }, warehouseId: id(3) }],
  ]);
});

describe('what the posted returns took', () => {
  const summed = async (one: () => Promise<ReadonlyMap<string, number>>) => {
    const query = {
      option: vi.fn().mockReturnThis(),
      session: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([{ _id: id(8), qty: 5 }]),
    };
    const aggregate = vi
      .spyOn(AdministrationSupplierReturnModel, 'aggregate')
      .mockReturnValue(query as never);
    expect([...(await one())]).toEqual([[String(id(8)), 5]]);
    expect(query.session).toHaveBeenCalledWith(session);
    return aggregate.mock.calls[0]?.[0] as PipelineStage[];
  };

  it('of an order is what it got back: one that ended an order’s line for good gave it nothing', async () => {
    const [match, , group] = await summed(() => givenBackOfOrders([String(id(9))], session));
    expect(match).toEqual({
      $match: {
        $and: [
          { isDeleted: false },
          {
            purchaseOrderId: { $in: [id(9)] },
            gaveBack: true,
            status: { $in: ['posted'] },
          },
        ],
      },
    });
    expect(group).toEqual({ $group: { _id: '$lines.poLineId', qty: { $sum: '$lines.qty' } } });
  });

  it('of a receipt is all that went back of it, whatever its order got', async () => {
    const [match, , group] = await summed(() => returnedOfReceipts([String(id(9))], session));
    expect(match).toEqual({
      $match: {
        $and: [
          { isDeleted: false },
          { goodsReceiptId: { $in: [id(9)] }, status: { $in: ['posted'] } },
        ],
      },
    });
    expect(group).toEqual({ $group: { _id: '$lines.grnLineId', qty: { $sum: '$lines.qty' } } });
  });
});
