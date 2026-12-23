// The notes' data layer: the only place that reads or writes `hr_inquiry_notes`. A note carries no
// branch: whoever may read the record it is filed on may read it, and the service asks that first.
import { Types, type QueryFilter } from 'mongoose';
import { type InquiryGroup } from '@ecms/contracts';
import { BaseRepository } from '../../../shared/base/base.repository';
import { InquiryNoteModel, type InquiryNoteDoc } from './inquiry-note.model';

/** Which field names a record of each group. */
const FIELD = {
  applicants: 'applicantId',
  employees: 'employeeId',
  past: 'pastApplicationId',
} as const satisfies Record<InquiryGroup, keyof InquiryNoteDoc>;
const GROUPS = Object.keys(FIELD) as InquiryGroup[];

/** The record a note is filed on. */
export const filedOn = (note: InquiryNoteDoc): { group: InquiryGroup; id: Types.ObjectId } => {
  for (const group of GROUPS) {
    const id = note[FIELD[group]];
    if (id !== null) return { group, id };
  }
  throw new Error(`inquiry note ${String(note._id)} is filed on nothing`);
};

class InquiryNoteRepository extends BaseRepository<InquiryNoteDoc> {
  constructor() {
    super(InquiryNoteModel);
  }

  /** Every note filed on any of these records, whatever their group. Newest first. */
  async onRecords(ids: readonly string[]): Promise<InquiryNoteDoc[]> {
    if (ids.length === 0) return [];
    const among = { $in: ids.map((id) => new Types.ObjectId(id)) };
    return this.model
      .find(
        this.baseFilter(undefined, {
          $or: GROUPS.map((group) => ({ [FIELD[group]]: among })),
        } as QueryFilter<InquiryNoteDoc>),
      )
      .sort({ createdAt: -1, _id: -1 })
      .lean<InquiryNoteDoc[]>()
      .exec();
  }

  file(group: InquiryGroup, id: string, text: string, by: string): Promise<InquiryNoteDoc> {
    return this.create({ [FIELD[group]]: new Types.ObjectId(id), text }, { by });
  }
}

export const inquiryNoteRepository = new InquiryNoteRepository();
