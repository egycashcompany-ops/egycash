// What a print of a receipt and the link of its signed copy hand to the database (P5 plan §8.1, §4.3), field
// by field: the one filter, the one write, and that it answers with the receipt as that write left it, which
// is where the number on the paper comes from. The repository is the real one over a model that is not: what
// two at once are given is asked of a real database by `administration-stock-papers.spec.ts` and
// `administration-stock-signed-copies.spec.ts`.
import { POSTING_IS_POSTED } from '@ecms/contracts';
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

const COPY = {
  fileId: id('64a0000000000000000000e3'),
  fileName: 'إذن موقّع.pdf',
  mime: 'application/pdf',
  size: 3,
  uploadedAt: AT,
};
const KEEPER = '64a0000000000000000000aa';

it.each([
  ['links a signed copy', COPY],
  ['takes it off', null],
])(
  '%s at the version it was judged at, posted and within the scope, in one write that raises the version and moves no status',
  async (_, signedCopy) => {
    const after = { _id: id(RECEIPT), signedCopy };
    write.mockReturnValue(answers(after));
    const read = { version: 7, from: POSTING_IS_POSTED };
    expect(await repository.linkSignedCopy(RECEIPT, read, signedCopy, KEEPER, scope)).toBe(after);
    expect(write).toHaveBeenCalledExactlyOnceWith(
      {
        $and: [
          { isDeleted: false },
          { branchId: id(BRANCH) },
          { _id: id(RECEIPT), __v: 7, status: { $in: ['posted'] } },
        ],
      },
      { $set: { signedCopy, updatedBy: id(KEEPER) }, $inc: { __v: 1 } },
      { returnDocument: 'after', session: null },
    );
  },
);

// A field that the schema does not name is dropped in silence, and the write would still answer.
it('the schema keeps the whole link, and a receipt without one says null', () => {
  expect(new Model({ signedCopy: COPY }).toObject().signedCopy).toEqual(COPY);
  expect(new Model({}).toObject().signedCopy).toBeNull();
});
