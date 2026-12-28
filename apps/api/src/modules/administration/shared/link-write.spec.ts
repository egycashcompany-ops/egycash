// The shared link write (P5 plan §4.3): what it adds to a repository's filter and to an act's change.
import { describe, expect, it, vi } from 'vitest';
import { Types, type Model } from 'mongoose';
import { ADMINISTRATION_MAX_LIST_ATTACHMENTS } from '@ecms/contracts';
import { LAST_ATTACHMENT_SLOT, writeLink } from './link-write';

interface Doc {
  _id: Types.ObjectId;
  attachments: string[];
}

const BY = '66f000000000000000000001';

const answering = (doc: Doc | null) => {
  const findOneAndUpdate = vi.fn(() => ({ lean: () => ({ exec: () => Promise.resolve(doc) }) }));
  return { findOneAndUpdate, model: { findOneAndUpdate } as unknown as Model<Doc> };
};

describe('the link write', () => {
  it('writes once, by the filter it is given, names who wrote and raises the version', async () => {
    const doc: Doc = { _id: new Types.ObjectId(), attachments: ['sheet'] };
    const { model, findOneAndUpdate } = answering(doc);
    const filter = { _id: doc._id, __v: 3 };
    await expect(writeLink(model, filter, { $push: { attachments: 'sheet' } }, BY)).resolves.toBe(
      doc,
    );
    expect(findOneAndUpdate.mock.calls).toEqual([
      [
        filter,
        {
          $push: { attachments: 'sheet' },
          $set: { updatedBy: new Types.ObjectId(BY) },
          $inc: { __v: 1 },
        },
        { returnDocument: 'after' },
      ],
    ]);
  });

  it('answers null when the filter matched nothing', async () => {
    const { model } = answering(null);
    await expect(writeLink(model, {}, { $pull: { attachments: 'sheet' } }, BY)).resolves.toBeNull();
  });

  it('knows a full list by its last slot, counted from nought', () => {
    expect(ADMINISTRATION_MAX_LIST_ATTACHMENTS).toBe(20);
    expect(LAST_ATTACHMENT_SLOT).toBe('attachments.19');
  });
});
