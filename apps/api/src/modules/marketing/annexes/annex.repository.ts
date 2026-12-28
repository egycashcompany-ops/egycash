import { type ClientSession, type Types } from 'mongoose';
import { AgreementRepository } from '../shared/agreement';
import { MarketingAnnexModel, type MarketingAnnexDoc } from './annex.model';

class MarketingAnnexRepository extends AgreementRepository<MarketingAnnexDoc> {
  constructor() {
    super(MarketingAnnexModel);
  }

  /** A contract's annexes, by their number. */
  async ofContract(
    contractId: Types.ObjectId,
    session?: ClientSession,
  ): Promise<MarketingAnnexDoc[]> {
    return this.model
      .find(this.live({ contractId }))
      .sort({ no: 1 })
      .session(session ?? null)
      .lean<MarketingAnnexDoc[]>()
      .exec();
  }
}

export const marketingAnnexRepository = new MarketingAnnexRepository();
