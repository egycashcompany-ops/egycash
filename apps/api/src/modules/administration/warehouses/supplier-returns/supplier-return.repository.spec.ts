// What the link of a return's signed copy hands to the database (P5 plan §4.3), field by field: the one
// filter, the one write, and that it answers with the return as that write left it. The repository is the
// real one over a model that is not: what two at once are given is asked of a real database by
// `administration-stock-signed-copies.spec.ts`.
import { POSTING_IS_POSTED } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ScopeSelector } from '../../../../shared/types';
import { AdministrationSupplierReturnModel as Model } from './supplier-return.model';
import { administrationSupplierReturnRepository as repository } from './supplier-return.repository';

const RETURN = '64a0000000000000000000f2';
const BRANCH = '64a0000000000000000000b1';
const KEEPER = '64a0000000000000000000aa';
const id = (hex: string) => new Types.ObjectId(hex);
const scope: ScopeSelector = {
  scope: 'branch',
  userId: '64a000000000000000000011',
  branchId: BRANCH,
  departmentId: null,
  sectionId: null,
};
const COPY = {
  fileId: id('64a0000000000000000000e3'),
  fileName: 'مرتجع موقّع.pdf',
  mime: 'application/pdf',
  size: 3,
  uploadedAt: new Date('2026-12-27T09:30:00.000Z'),
};

const write = vi.spyOn(Model, 'findOneAndUpdate');
const answers = (found: unknown): never =>
  ({ lean: () => ({ exec: () => Promise.resolve(found) }) }) as never;
const link = (signedCopy: typeof COPY | null) =>
  repository.linkSignedCopy(
    RETURN,
    { version: 7, from: POSTING_IS_POSTED },
    signedCopy,
    KEEPER,
    scope,
  );

beforeEach(() => {
  write.mockReset();
});

it.each([
  ['links a signed copy', COPY],
  ['takes it off', null],
])(
  '%s at the version it was judged at, posted and within the scope, in one write that raises the version and moves no status',
  async (_, signedCopy) => {
    const after = { _id: id(RETURN), signedCopy };
    write.mockReturnValue(answers(after));
    expect(await link(signedCopy)).toBe(after);
    expect(write).toHaveBeenCalledExactlyOnceWith(
      {
        $and: [
          { isDeleted: false },
          { branchId: id(BRANCH) },
          { _id: id(RETURN), __v: 7, status: { $in: ['posted'] } },
        ],
      },
      { $set: { signedCopy, updatedBy: id(KEEPER) }, $inc: { __v: 1 } },
      { returnDocument: 'after', session: null },
    );
  },
);

it('is null when nothing matched, and refuses nothing itself', async () => {
  write.mockReturnValue(answers(null));
  expect(await link(COPY)).toBeNull();
});

// A field that the schema does not name is dropped in silence, and the write would still answer.
it('the schema keeps the whole link, and a return without one says null', () => {
  expect(new Model({ signedCopy: COPY }).toObject().signedCopy).toEqual(COPY);
  expect(new Model({}).toObject().signedCopy).toBeNull();
});
