// The notes' data layer — the only place that reads or writes `executive_decision_notes`.
import { Types } from 'mongoose';
import { BaseRepository } from '../../../shared/base/base.repository';
import { ExecutiveDecisionNoteModel, type ExecutiveDecisionNoteDoc } from './decision-note.model';

class ExecutiveDecisionNoteRepository extends BaseRepository<ExecutiveDecisionNoteDoc> {
  constructor() {
    super(ExecutiveDecisionNoteModel);
  }

  /** The notes on these requests, newest first. A request's id is unique across the modules. */
  async forSubjects(ids: readonly string[]): Promise<ExecutiveDecisionNoteDoc[]> {
    if (ids.length === 0) return [];
    return this.model
      .find(
        this.baseFilter(undefined, {
          subjectId: { $in: ids.map((id) => new Types.ObjectId(id)) },
        }),
      )
      .sort({ createdAt: -1 })
      .limit(500)
      .lean<ExecutiveDecisionNoteDoc[]>()
      .exec();
  }
}

export const executiveDecisionNoteRepository = new ExecutiveDecisionNoteRepository();
