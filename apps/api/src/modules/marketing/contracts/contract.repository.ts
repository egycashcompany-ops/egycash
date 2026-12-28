import { Types, type ClientSession } from 'mongoose';
import {
  MARKETING_CONTRACT_CODE_DIGITS,
  MARKETING_CONTRACT_CODE_PREFIX,
  MARKETING_IN_FORCE_STATUSES,
  parseMarketingContractCode,
} from '@ecms/contracts';
import { codeFloorFrom, highestCodePipeline } from '../../../shared/base/code-floor';
import { AgreementRepository } from '../shared/agreement';
import { MarketingContractModel, type MarketingContractDoc } from './contract.model';

class MarketingContractRepository extends AgreementRepository<MarketingContractDoc> {
  constructor() {
    super(MarketingContractModel);
  }

  /** The number of the highest code ever given, 0 before the first: the counter's floor. */
  async highestCodeNumber(): Promise<number> {
    const rows = await this.model
      .aggregate<{ top?: unknown }>(
        highestCodePipeline(MARKETING_CONTRACT_CODE_PREFIX, MARKETING_CONTRACT_CODE_DIGITS),
      )
      .exec();
    return codeFloorFrom(rows, parseMarketingContractCode);
  }

  /** The client's other contracts that count and share a service with this one. */
  async inForceBeside(
    contract: MarketingContractDoc,
    session: ClientSession,
  ): Promise<MarketingContractDoc[]> {
    return this.model
      .find(
        this.live({
          _id: { $ne: contract._id },
          clientId: contract.clientId,
          status: { $in: [...MARKETING_IN_FORCE_STATUSES] },
          serviceIds: { $in: contract.serviceIds },
        }),
      )
      .session(session)
      .lean<MarketingContractDoc[]>()
      .exec();
  }

  /** The end the annexes give now, written as part of what changed it. */
  async setAnnexEnd(
    id: string,
    annexEndsOn: string | null,
    by: string,
    session: ClientSession,
  ): Promise<MarketingContractDoc | null> {
    return this.model
      .findOneAndUpdate(
        this.live({ _id: new Types.ObjectId(id) }),
        { $set: { annexEndsOn, updatedBy: new Types.ObjectId(by) }, $inc: { __v: 1 } },
        { returnDocument: 'after', session },
      )
      .lean<MarketingContractDoc>()
      .exec();
  }

  /** Every contract `filter` finds, newest first: the contracts are few enough to read whole. */
  async matching(filter: Record<string, unknown>): Promise<MarketingContractDoc[]> {
    return this.model
      .find(this.live(filter))
      .sort({ createdAt: -1, _id: -1 })
      .lean<MarketingContractDoc[]>()
      .exec();
  }

  /** A page of the active contracts in `_id` order, for the daily sweep. */
  async activeAfter(
    lastId: Types.ObjectId | null,
    pageSize: number,
  ): Promise<MarketingContractDoc[]> {
    return this.model
      .find(this.live({ status: 'active', ...(lastId === null ? {} : { _id: { $gt: lastId } }) }))
      .sort({ _id: 1 })
      .limit(pageSize)
      .lean<MarketingContractDoc[]>()
      .exec();
  }
}

export const marketingContractRepository = new MarketingContractRepository();
