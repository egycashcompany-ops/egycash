// What a print of a receipt hands to the database (P5 plan §8.1), field by field: the one filter it is
// counted under, the one write, and that it answers with the receipt as that write left it, which is where
// the number on the paper comes from. The repository is the real one over a model that is not: what two
// prints at once are given is asked of a real database by `administration-stock-papers.spec.ts`.
import { Types } from 'mongoose';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ScopeSelector } from '../../../../shared/types';
import { AdministrationGoodsReceiptModel as Model } from './goods-receipt.model';
import { administrationGoodsReceiptRepository as repository } from './goods-receipt.repository';

const RECEIPT = '64a0000000000000000000f2';
const BRANCH = '64a0000000000000000000b1';
const AT = new Date('2026-12-27T09:30:00.000Z');
const id = (hex: string) => new Types.ObjectId(hex);
const scope: ScopeSelector = {
  scope: 'branch',
  userId: '64a000000000000000000011',
  branchId: BRANCH,
  departmentId: null,
  sectionId: null,
};

const write = vi.spyOn(Model, 'findOneAndUpdate');
const answers = (found: unknown): never =>
  ({ lean: () => ({ exec: () => Promise.resolve(found) }) }) as never;

beforeEach(() => {
  write.mockReset();
});

it('counts one print of that receipt, posted and within the scope, in one write that raises no version, names no editor, and answers with its own count', async () => {
  const printed = { _id: id(RECEIPT), printCount: 3 };
  write.mockReturnValue(answers(printed));
  expect(await repository.recordPrint(RECEIPT, AT, scope)).toBe(printed);
  expect(write).toHaveBeenCalledExactlyOnceWith(
    {
      $and: [
        { isDeleted: false },
        { branchId: id(BRANCH) },
        { _id: id(RECEIPT), status: { $in: ['posted'] } },
      ],
    },
    { $inc: { printCount: 1 }, $set: { lastPrintedAt: AT } },
    // As it was before, the first paper would be numbered 0.
    { returnDocument: 'after' },
  );
});

it('is null when nothing matched, and refuses nothing itself', async () => {
  write.mockReturnValue(answers(null));
  expect(await repository.recordPrint(RECEIPT, AT, scope)).toBeNull();
});
