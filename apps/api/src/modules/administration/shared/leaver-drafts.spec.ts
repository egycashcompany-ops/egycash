// The daily task that ends the drafts of leavers (P6 plan §7.10), over two kinds of request that are fakes: whom
// it asks about, a page at a time; that only a draft whose requester has left is cancelled, by nobody, at the
// version it was read at, with the words of its record and its row; what another act reached first; and that a
// failure, of one draft or of a kind, holds nothing else back and fails the task at its end.
// The real collections, the directory and the audit rows are the integration suite's
// (`administration-leavers.spec.ts`).
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError, StaleDocumentError } from '../../../shared/errors';

const mocks = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn() }));
vi.mock('../../../infrastructure/logging/logger', () => ({
  logger: { info: mocks.info, warn: mocks.warn, error: vi.fn(), debug: vi.fn() },
}));

const { cancelLeaversDrafts, leaverDraftsOf } = await import('./leaver-drafts');

const LEFT = '64a0000000000000000000e1';
const LEFT_TOO = '64a0000000000000000000e3';
const STAYS = '64a0000000000000000000e2';

let serial = 0;
const draftOf = (employeeId: string, version = 0) => {
  serial += 1;
  return {
    _id: new Types.ObjectId((0x2000 + serial).toString(16).padStart(24, '0')),
    __v: version,
    requesterEmployeeId: new Types.ObjectId(employeeId),
  };
};
type Draft = ReturnType<typeof draftOf>;

/** A kind of request over a list of drafts, in pages as its repository reads them. */
const kindOf = (name: string, drafts: Draft[]) => {
  const store = {
    ensureCollection: vi.fn().mockResolvedValue(undefined),
    draftsAfter: vi.fn(async (lastId: Types.ObjectId | null) => {
      const from = lastId === null ? 0 : drafts.findIndex(({ _id }) => _id.equals(lastId)) + 1;
      return Promise.resolve(drafts.slice(from, from + 100));
    }),
    updateById: vi.fn(async (id: string) => {
      const found = drafts.find(({ _id }) => String(_id) === id);
      if (found === undefined) throw new NotFoundError();
      return Promise.resolve(found);
    }),
  };
  const audit = vi.fn().mockResolvedValue(undefined);
  return { store, audit, drafts: leaverDraftsOf({ name, idField: `${name}Id`, store, audit }) };
};

/** Who has left, as the people feature answers, and each question it was asked. */
const leaversAmong = vi.fn();
const done = () => mocks.info.mock.calls.map(([line]) => line as Record<string, unknown>);

beforeEach(() => {
  vi.resetAllMocks();
  leaversAmong.mockImplementation((ids: readonly string[]) =>
    Promise.resolve(new Set(ids.filter((id) => id !== STAYS))),
  );
});

describe('the task', () => {
  it('cancels the drafts of those who have left and no other: by nobody, at the version read, saying why', async () => {
    const [gone, stays] = [draftOf(LEFT, 3), draftOf(STAYS)];
    const { store, audit, drafts } = kindOf('request', [gone, stays]);

    await cancelLeaversDrafts([drafts], leaversAmong);

    expect(store.updateById.mock.calls).toEqual([
      [
        String(gone._id),
        {
          status: 'cancelled',
          cancelledAt: expect.any(Date) as Date,
          cancelledByUserId: null,
          cancelReason: 'انتهاء خدمة مقدم الطلب',
        },
        { by: null, version: 3 },
      ],
    ]);
    expect(store.ensureCollection.mock.invocationCallOrder[0]).toBeLessThan(
      store.updateById.mock.invocationCallOrder[0] ?? 0,
    );
    expect(audit.mock.calls).toEqual([[{ status: 'draft' }, gone, 'administration.leaverDrafts']]);
    expect(done()).toEqual([
      { module: 'administration', swept: 2, cancelled: 1, moved: 0, kept: 1, failed: 0 },
    ]);
  });

  it('asks about the requesters of each page together, and about nobody when there is no draft', async () => {
    const many = [draftOf(LEFT), ...Array.from({ length: 99 }, () => draftOf(STAYS))];
    many.push(draftOf(LEFT_TOO));
    const { store, drafts } = kindOf('request', many);

    await cancelLeaversDrafts([drafts], leaversAmong);

    expect(store.draftsAfter.mock.calls.map(([lastId]) => lastId)).toEqual([null, many[99]?._id]);
    expect(leaversAmong.mock.calls.map(([ids]) => (ids as string[]).length)).toEqual([100, 1]);
    // Each page is judged by its own answer: a leaver met first on the second is one too.
    expect(store.updateById.mock.calls.map(([id]) => id)).toEqual(
      [many[0], many[100]].map((draft) => String(draft?._id)),
    );

    leaversAmong.mockClear();
    await cancelLeaversDrafts([kindOf('request', []).drafts], leaversAmong);
    expect(leaversAmong.mock.calls).toEqual([[[]]]);
  });

  it('leaves to the next day a draft that another act reached first, with no row, and is done', async () => {
    const [first, second] = [draftOf(LEFT), draftOf(LEFT)];
    const { store, audit, drafts } = kindOf('request', [first, second]);
    store.updateById.mockRejectedValueOnce(new StaleDocumentError());

    await cancelLeaversDrafts([drafts], leaversAmong);

    expect(audit.mock.calls.map(([, after]) => after as Draft)).toEqual([second]);
    expect(done()).toEqual([expect.objectContaining({ cancelled: 1, moved: 1, failed: 0 })]);
    expect(mocks.warn).not.toHaveBeenCalled();
  });

  it('passes over a draft it could not end, says so, and fails once it has done the rest', async () => {
    const [first, second] = [draftOf(LEFT), draftOf(LEFT)];
    const { store, audit, drafts } = kindOf('request', [first, second]);
    store.updateById.mockRejectedValueOnce(new Error('the database is away'));

    await expect(cancelLeaversDrafts([drafts], leaversAmong)).rejects.toThrow(
      'request could not sweep 1 draft(s)',
    );

    expect(audit.mock.calls.map(([, after]) => after as Draft)).toEqual([second]);
    expect(mocks.warn.mock.calls.map(([line]) => line as object)).toEqual([
      expect.objectContaining({ requestId: String(first._id) }),
    ]);
  });

  it('a kind that fails holds nothing of the next one back, and the task fails once all have run', async () => {
    const [purchase, material] = [kindOf('purchase', [draftOf(LEFT)]), kindOf('material', [])];
    const other = draftOf(LEFT);
    const third = kindOf('third', [other]);
    purchase.store.draftsAfter.mockRejectedValue(new Error('no purchase requests today'));
    material.store.draftsAfter.mockRejectedValue(new Error('no material requests today'));

    await expect(
      cancelLeaversDrafts([purchase.drafts, material.drafts, third.drafts], leaversAmong),
    ).rejects.toThrow('no purchase requests today; no material requests today');
    expect(third.audit).toHaveBeenCalledTimes(1);
  });

  it('cancels nothing when it is not told who has left', async () => {
    const { store, drafts } = kindOf('request', [draftOf(LEFT)]);
    leaversAmong.mockRejectedValue(new Error('the directory is away'));
    await expect(cancelLeaversDrafts([drafts], leaversAmong)).rejects.toThrow('is away');
    leaversAmong.mockResolvedValue(new Set());
    await cancelLeaversDrafts([drafts], leaversAmong);
    expect(store.updateById).not.toHaveBeenCalled();
  });
});
