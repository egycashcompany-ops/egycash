// What the integrity report asks of the adjustments (P5 plan §7.15). Which rows the query finds is the
// integration suite's.
import { Types } from 'mongoose';
import { expect, it, vi } from 'vitest';
import { postedAdjustmentLines } from './stock-adjustment-reports';
import { administrationStockAdjustmentRepository as repository } from './stock-adjustment.repository';

const id = (n: number): Types.ObjectId => new Types.ObjectId(n.toString(16).padStart(24, '0'));

it('a posted adjustment should have moved each line by its own kind, and one that waits or was refused nothing', async () => {
  const forReport = vi.spyOn(repository, 'forReport').mockResolvedValue([
    {
      ...{ _id: id(1), number: 'ADJ-2026-000001', warehouseId: id(3) },
      lines: [
        { _id: id(11), itemId: id(21), kind: 'adjustmentIn', qty: 4 },
        { _id: id(12), itemId: id(22), kind: 'writeOff', qty: 6 },
      ],
    },
  ]);
  const [found] = await postedAdjustmentLines({ after: null });
  await postedAdjustmentLines({ after: String(id(1)) }, String(id(3)));
  expect(found).toMatchObject({ number: 'ADJ-2026-000001', warehouseId: String(id(3)) });
  expect(found?.lines.map(({ kind, qty }) => [kind, qty])).toEqual([
    ['adjustmentIn', 4],
    ['writeOff', 6],
  ]);
  expect(forReport.mock.calls).toEqual([
    [{ after: null }, { status: { $in: ['posted'] } }],
    [{ after: String(id(1)) }, { status: { $in: ['posted'] }, warehouseId: id(3) }],
  ]);
});
