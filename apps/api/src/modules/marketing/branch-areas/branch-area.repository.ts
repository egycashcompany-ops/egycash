import { Types, type ClientSession } from 'mongoose';
import { BaseRepository } from '../../../shared/base/base.repository';
import { collectionReady } from '../../../shared/base/collection-ready';
import { MarketingBranchAreaModel, type MarketingBranchAreaDoc } from './branch-area.model';

class MarketingBranchAreaRepository extends BaseRepository<MarketingBranchAreaDoc> {
  /** Awaited before every write: `ux_branch` is what two first choices for one branch meet. */
  readonly ensureCollection = collectionReady(MarketingBranchAreaModel);

  constructor() {
    super(MarketingBranchAreaModel, {}); // the whole company's, so no scope field
  }

  /** The area of each of these branches, by branch id; a branch nobody has set is missing. */
  async areasOf(
    branchIds: readonly string[],
    session?: ClientSession,
  ): Promise<Map<string, string | null>> {
    const rows = await this.model
      .find({ branchId: { $in: branchIds.map((id) => new Types.ObjectId(id)) } })
      .select('branchId areaId')
      .session(session ?? null)
      .lean<Pick<MarketingBranchAreaDoc, 'branchId' | 'areaId'>[]>()
      .exec();
    return new Map(
      rows.map((row) => [String(row.branchId), row.areaId === null ? null : String(row.areaId)]),
    );
  }

  /** Set each branch's area, making its row when it has none. Inside the caller's transaction. */
  async setAreas(
    choices: readonly { branchId: string; areaId: string | null }[],
    by: string,
    session: ClientSession,
  ): Promise<void> {
    const userId = new Types.ObjectId(by);
    await this.model.bulkWrite(
      choices.map(({ branchId, areaId }) => ({
        updateOne: {
          filter: { branchId: new Types.ObjectId(branchId) },
          update: {
            $set: {
              areaId: areaId === null ? null : new Types.ObjectId(areaId),
              updatedBy: userId,
            },
            $setOnInsert: { createdBy: userId, isDeleted: false, schemaVersion: 1 },
            $inc: { __v: 1 },
          },
          upsert: true,
        },
      })),
      { session },
    );
  }
}

export const marketingBranchAreaRepository = new MarketingBranchAreaRepository();
