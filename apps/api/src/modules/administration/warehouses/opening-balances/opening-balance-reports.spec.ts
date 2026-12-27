// What the integrity report asks of the openings (P5 plan §7.15). Which rows the query finds is the
// integration suite's.
import { Types } from 'mongoose';
import { expect, it, vi } from 'vitest';
import { postedOpeningLines } from './opening-balance-reports';
import { administrationOpeningBalanceRepository as repository } from './opening-balance.repository';

const id = (n: number): Types.ObjectId => new Types.ObjectId(n.toString(16).padStart(24, '0'));

it('a posted opening should have moved all that it counted', async () => {
  const forReport = vi.spyOn(repository, 'forReport').mockResolvedValue([
    {
      ...{ _id: id(1), number: 'OPN-2026-000001', warehouseId: id(3) },
      lines: [{ _id: id(11), itemId: id(21), qty: 40 }],
    },
  ]);
  const [found] = await postedOpeningLines({ after: null });
  await postedOpeningLines({ after: String(id(1)) }, String(id(3)));
  expect(found).toMatchObject({ number: 'OPN-2026-000001', warehouseId: String(id(3)) });
  expect(found?.lines.map(({ kind, qty }) => [kind, qty])).toEqual([['openingBalance', 40]]);
  expect(forReport.mock.calls).toEqual([
    [{ after: null }, { status: { $in: ['posted'] } }],
    [{ after: String(id(1)) }, { status: { $in: ['posted'] }, warehouseId: id(3) }],
  ]);
});
