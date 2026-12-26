// The one write that links a file to a stock document or takes it off (P5 plan §4.3). A document's
// repository holds the write to its draft: its scope, its version, its status and what the act asks of
// the list. This file makes the write, and nothing here knows which document it is.
import { Types, type Model, type QueryFilter, type UpdateQuery } from 'mongoose';
import { ADMINISTRATION_MAX_LIST_ATTACHMENTS } from '@ecms/contracts';

/** The list's last slot: while it is empty, the list holds fewer than the bound (design §11.4). */
export const LAST_ATTACHMENT_SLOT = `attachments.${String(ADMINISTRATION_MAX_LIST_ATTACHMENTS - 1)}`;

/**
 * A link write is an edit of the draft: it names who made it and raises the version, so an edit judged at
 * the one before misses. Null when the filter matched nothing; the caller re-reads to say why.
 */
export async function writeLink<TDoc>(
  model: Model<TDoc>,
  filter: QueryFilter<TDoc>,
  change: UpdateQuery<TDoc>,
  by: string,
): Promise<TDoc | null> {
  return model
    .findOneAndUpdate(
      filter,
      { ...change, $set: { updatedBy: new Types.ObjectId(by) }, $inc: { __v: 1 } },
      { returnDocument: 'after' },
    )
    .lean<TDoc>()
    .exec();
}
