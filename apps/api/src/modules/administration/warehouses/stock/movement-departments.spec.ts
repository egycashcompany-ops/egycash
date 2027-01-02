// Which department asked for the goods of a movement (P6 plan §7.11): each kind of document asked once for all
// that is cited, by the reader its feature registered, and nobody asked of a kind that nothing cites. What the
// two features answer is their own reports specs'.
import type { LocalizedString } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, expect, it, vi } from 'vitest';

const { departmentsOfMovements, registerMovementDepartmentReader } =
  await import('./movement-departments');

const id = (n: number): string => n.toString(16).padStart(24, '0');
const named = (en: string): LocalizedString => ({ ar: `إدارة ${en}`, en });
const row = (n: number, departmentName: LocalizedString | null) => ({
  _id: new Types.ObjectId(id(n)),
  department: { departmentName },
});
const readers = { stockIssue: vi.fn(), stockReturn: vi.fn() };

// First, for it is what the file is as it loads.
it('nothing is known of a kind whose feature has registered nobody', async () => {
  const found = await departmentsOfMovements({ stockIssue: [id(1)], stockReturn: [id(2)] });
  expect(found.size).toBe(0);
});

beforeEach(() => {
  for (const kind of ['stockIssue', 'stockReturn'] as const) {
    readers[kind].mockReset().mockResolvedValue([]);
    registerMovementDepartmentReader(kind, readers[kind]);
  }
});

it('each kind is asked for its own documents, and each document’s department is found by its id', async () => {
  readers.stockIssue.mockResolvedValue([row(1, named('Accounts')), row(2, named('Vault'))]);
  readers.stockReturn.mockResolvedValue([row(3, named('Accounts'))]);
  const found = await departmentsOfMovements({
    ...{ stockIssue: [id(1), id(2)], stockReturn: [id(3)] },
  });
  expect(readers.stockIssue.mock.calls).toEqual([[[id(1), id(2)]]]);
  expect(readers.stockReturn.mock.calls).toEqual([[[id(3)]]]);
  expect(Object.fromEntries(found)).toEqual({
    [id(1)]: named('Accounts'),
    [id(2)]: named('Vault'),
    [id(3)]: named('Accounts'),
  });
});

it('a kind that nothing cites is not asked', async () => {
  await departmentsOfMovements({ stockIssue: [], stockReturn: [id(3)] });
  expect(readers.stockIssue).not.toHaveBeenCalled();
  expect(readers.stockReturn).toHaveBeenCalledTimes(1);
});

it('a document that is gone, and one whose department has no name, name nobody', async () => {
  readers.stockIssue.mockResolvedValue([row(2, null)]);
  const found = await departmentsOfMovements({ stockIssue: [id(1), id(2)], stockReturn: [] });
  expect([...found.keys()]).toEqual([]);
});

it('a reader that fails, fails the read', async () => {
  readers.stockReturn.mockRejectedValue(new Error('no primary'));
  await expect(
    departmentsOfMovements({ stockIssue: [id(1)], stockReturn: [id(3)] }),
  ).rejects.toThrow('no primary');
});
