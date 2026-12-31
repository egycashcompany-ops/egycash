// Data access only (ADR-003).
import { Types } from 'mongoose';
import { BaseRepository } from '../../../../shared/base/base.repository';
import { CandidateDraftModel, type CandidateDraftDoc } from './candidate-draft.model';

class CandidateDraftRepository extends BaseRepository<CandidateDraftDoc> {
  constructor() {
    super(CandidateDraftModel, {});
  }

  async findByOffer(offerId: string): Promise<CandidateDraftDoc | null> {
    return this.model
      .findOne({ offerId: new Types.ObjectId(offerId), isDeleted: false })
      .lean<CandidateDraftDoc>()
      .exec();
  }

  /** The employee number kept for each of these offers' candidates, by offer; none kept, not listed. */
  async numbersKeptFor(offerIds: readonly Types.ObjectId[]): Promise<Map<string, string>> {
    if (offerIds.length === 0) return new Map();
    const rows = await this.model
      .find({ offerId: { $in: offerIds }, isDeleted: false, employeeNumber: { $ne: null } })
      .select({ offerId: 1, employeeNumber: 1 })
      .lean<{ offerId: Types.ObjectId; employeeNumber: string }[]>()
      .exec();
    return new Map(rows.map((row) => [String(row.offerId), row.employeeNumber]));
  }

  /** Is employee number `number` kept for a candidate of another offer who is not hired yet? */
  async isNumberKeptForAnother(offerId: string, number: number): Promise<boolean> {
    const other = await this.model
      .exists({
        offerId: { $ne: new Types.ObjectId(offerId) },
        isDeleted: false,
        employeeId: null,
        $expr: {
          $eq: [{ $convert: { input: '$employeeNumber', to: 'long', onError: null, onNull: null } }, number],
        },
      })
      .exec();
    return other !== null;
  }
}

export const candidateDraftRepository = new CandidateDraftRepository();
