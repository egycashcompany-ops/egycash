// What the module's reports ask of the stock returns (P6 plan §7.11): what each posted one should have put
// back, and which department had asked for the goods, which the ledger is told as this file loads. Which rows
// a query finds is the integration suite's.
import { Types } from 'mongoose';
import { afterEach, expect, it, vi } from 'vitest';
import { departmentsOfMovements } from '../stock/index';
import { postedStockReturnLines } from './stock-return-reports';
import { administrationStockReturnRepository as repository } from './stock-return.repository';

const id = (n: number): Types.ObjectId => new Types.ObjectId(n.toString(16).padStart(24, '0'));

afterEach(() => {
  vi.restoreAllMocks();
});

it('a posted return should have moved all of it, in one store or in them all', async () => {
  const forReport = vi.spyOn(repository, 'forReport').mockResolvedValue([
    {
      ...{ _id: id(1), number: 'RTN-2027-000001', warehouseId: id(3) },
      lines: [
        { _id: id(11), itemId: id(21), qty: 4 },
        { _id: id(12), itemId: id(21), qty: 6 },
      ],
    },
  ]);
  const read = { after: null };
  const [found, ...more] = await postedStockReturnLines(read, String(id(3)));
  expect(more).toEqual([]);
  expect(found).toMatchObject({ id: String(id(1)), number: 'RTN-2027-000001' });
  expect(found?.lines.map(({ lineId, kind, qty }) => [lineId, kind, qty])).toEqual([
    [String(id(11)), 'issueReturn', 4],
    [String(id(12)), 'issueReturn', 6],
  ]);
  await postedStockReturnLines(read);
  expect(forReport.mock.calls).toEqual([
    [read, { status: { $in: ['posted'] }, warehouseId: id(3) }],
    [read, { status: { $in: ['posted'] } }],
  ]);
});

it('the department that had asked is told to whoever asks it of the return’s movements', async () => {
  const department = { departmentName: { ar: 'الخزينة', en: 'Treasury' } };
  const departmentsOf = vi
    .spyOn(repository, 'departmentsOf')
    .mockResolvedValue([{ _id: id(1), department }]);
  const ids = [String(id(1))];
  expect([...(await departmentsOfMovements({ stockIssue: [], stockReturn: ids }))]).toEqual([
    [String(id(1)), department.departmentName],
  ]);
  expect(departmentsOf.mock.calls).toEqual([[ids]]);
});
