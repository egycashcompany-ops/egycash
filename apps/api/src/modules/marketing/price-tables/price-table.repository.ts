import { Types, type ClientSession } from 'mongoose';
import { BaseRepository } from '../../../shared/base/base.repository';
import { collectionReady } from '../../../shared/base/collection-ready';
import { NotFoundError } from '../../../shared/errors';
import { MarketingPriceTableModel, type MarketingPriceTableDoc } from './price-table.model';

/** A table without its prices: whose it is, and what it was copied from. */
export type PriceTableRef = Pick<
  MarketingPriceTableDoc,
  '_id' | 'contractId' | 'annexId' | 'basedOnTableId'
>;

class MarketingPriceTableRepository extends BaseRepository<MarketingPriceTableDoc> {
  readonly ensureCollection = collectionReady(MarketingPriceTableModel);

  constructor() {
    super(MarketingPriceTableModel, {}); // the whole company's, so no scope field
  }

  async getIn(id: string, session: ClientSession): Promise<MarketingPriceTableDoc> {
    const table = await this.model
      .findOne(this.baseFilter(undefined, { _id: new Types.ObjectId(id) }))
      .session(session)
      .lean<MarketingPriceTableDoc>()
      .exec();
    if (table === null) throw new NotFoundError();
    return table;
  }

  /** Which tables a contract has, its annexes' too. */
  async refsOf(contractId: Types.ObjectId, session?: ClientSession): Promise<PriceTableRef[]> {
    return this.model
      .find(this.baseFilter(undefined, { contractId }))
      .select('contractId annexId basedOnTableId')
      .session(session ?? null)
      .lean<PriceTableRef[]>()
      .exec();
  }

  /** The table of a contract (`annexId` null) or of an annex; null when the annex changes no price. */
  async ofDocument(
    contractId: Types.ObjectId,
    annexId: Types.ObjectId | null,
    session?: ClientSession,
  ): Promise<MarketingPriceTableDoc | null> {
    return this.model
      .findOne(this.baseFilter(undefined, { contractId, annexId }))
      .session(session ?? null)
      .lean<MarketingPriceTableDoc>()
      .exec();
  }

  async deleteOf(
    contractId: Types.ObjectId,
    annexId: Types.ObjectId | null,
    by: string,
    session: ClientSession,
  ): Promise<void> {
    const deletedBy = new Types.ObjectId(by);
    await this.model
      .updateOne(
        this.baseFilter(undefined, { contractId, annexId }),
        { $set: { isDeleted: true, deletedAt: new Date(), deletedBy, updatedBy: deletedBy } },
        { session },
      )
      .exec();
  }
}

export const marketingPriceTableRepository = new MarketingPriceTableRepository();
