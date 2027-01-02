// What the integrity report asks of the stock issues (P5 plan §7.15; P6 plan §7.11): what each posted one
// should have taken out. Which rows a query finds is the integration suite's.
import { Types } from 'mongoose';
import { afterEach, expect, it, vi } from 'vitest';
import { postedStockIssueLines } from './stock-issue-reports';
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
        { _id: id(11), itemId: id(21), qty: 4 },
        { _id: id(12), itemId: id(21), qty: 6 },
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
});
