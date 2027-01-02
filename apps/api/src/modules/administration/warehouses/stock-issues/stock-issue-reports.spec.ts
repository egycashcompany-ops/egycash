// What the module's reports ask of the stock issues (P6 plan §7.11): what each posted one should have taken
// out, what every one says came back of it, and which department asked, which the ledger is told as this
// file loads. Which rows a query finds is the integration suite's.
import { Types } from 'mongoose';
import { afterEach, expect, it, vi } from 'vitest';
import { departmentsOfMovements } from '../stock/index';
import { postedStockIssueLines, returnedOfIssueCounters } from './stock-issue-reports';
import { administrationStockIssueRepository as repository } from './stock-issue.repository';

const id = (n: number): Types.ObjectId => new Types.ObjectId(n.toString(16).padStart(24, '0'));

afterEach(() => {
  vi.restoreAllMocks();
});

it('a posted issue should have moved all of it, in one store or in them all', async () => {
  const forReport = vi.spyOn(repository, 'forReport').mockResolvedValue([
    {
      ...{ _id: id(1), number: 'ISS-2027-000001', warehouseId: id(3) },
      lines: [
        { _id: id(11), itemId: id(21), qty: 4, returnedQty: 1 },
        { _id: id(12), itemId: id(21), qty: 6, returnedQty: 0 },
      ],
    },
  ]);
  const read = { after: null };
  const [found, ...more] = await postedStockIssueLines(read, String(id(3)));
  expect(more).toEqual([]);
  expect(found).toMatchObject({ id: String(id(1)), number: 'ISS-2027-000001' });
  expect(found?.lines.map(({ lineId, kind, qty }) => [lineId, kind, qty])).toEqual([
    [String(id(11)), 'issue', 4],
    [String(id(12)), 'issue', 6],
  ]);
  await postedStockIssueLines(read);
  expect(forReport.mock.calls).toEqual([
    [read, { status: { $in: ['posted'] }, warehouseId: id(3) }],
    [read, { status: { $in: ['posted'] } }],
  ]);
  // What came back is asked of every issue, whatever its status.
  const [counted] = await returnedOfIssueCounters(read);
  expect(counted).toMatchObject({ id: String(id(1)), number: 'ISS-2027-000001' });
  expect(counted?.lines.map(({ lineId, counted: qty }) => [lineId, qty])).toEqual([
    [String(id(11)), 1],
    [String(id(12)), 0],
  ]);
  expect(forReport.mock.calls.slice(2)).toEqual([[read]]);
});

it('the department that asked is told to whoever asks it of the issue’s movements', async () => {
  const department = { departmentName: { ar: 'الحسابات', en: 'Accounts' } };
  const departmentsOf = vi
    .spyOn(repository, 'departmentsOf')
    .mockResolvedValue([{ _id: id(1), department }]);
  const ids = [String(id(1)), String(id(2))];
  expect([...(await departmentsOfMovements({ stockIssue: ids, stockReturn: [] }))]).toEqual([
    [String(id(1)), department.departmentName],
  ]);
  expect(departmentsOf.mock.calls).toEqual([[ids]]);
});
