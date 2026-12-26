import { type GoldSignedPaperKind } from '@ecms/contracts';
import { BaseRepository } from '../../../shared/base/base.repository';
import { type ScopeSelector } from '../../../shared/types';
import { GoldSignedPaperModel, type GoldSignedPaperDoc } from './signed-paper.model';

class GoldSignedPaperRepository extends BaseRepository<GoldSignedPaperDoc> {
  constructor() {
    super(GoldSignedPaperModel, { branchField: 'branchId' });
  }

  /** The papers of a page of documents, newest first. */
  async findForRefs(
    kind: GoldSignedPaperKind,
    refs: readonly string[],
    scope: ScopeSelector,
  ): Promise<GoldSignedPaperDoc[]> {
    return this.model
      .find({ ...this.baseFilter(scope), kind, ref: { $in: [...refs] } })
      .sort({ uploadedAt: -1 })
      .lean<GoldSignedPaperDoc[]>()
      .exec();
  }
}

export const goldSignedPaperRepository = new GoldSignedPaperRepository();
