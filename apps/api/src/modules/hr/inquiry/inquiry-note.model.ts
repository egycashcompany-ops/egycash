// What a reader of «استعلام عن أشخاص» wrote about a person.
//
// A person is not a row of their own here: a note is filed on the ONE record its writer had open,
// and shows on every record that is certainly the same person (`inquiry-people.ts`). So a note on an
// applicant is still there once they are employed, and only for somebody who may read the application.
import { Schema, model, type Types } from 'mongoose';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface InquiryNoteDoc extends BaseDocFields {
  /** Exactly one of the three is set. */
  applicantId: Types.ObjectId | null;
  employeeId: Types.ObjectId | null;
  pastApplicationId: Types.ObjectId | null;
  text: string;
  /** When the text was last changed by its writer. */
  editedAt: Date | null;
}

const noteSchema = new Schema<InquiryNoteDoc>(
  {
    ...baseFields,
    applicantId: { type: Schema.Types.ObjectId, default: null },
    employeeId: { type: Schema.Types.ObjectId, default: null },
    pastApplicationId: { type: Schema.Types.ObjectId, default: null },
    text: { type: String, required: true },
    editedAt: { type: Date, default: null },
  },
  baseSchemaOptions,
);

noteSchema.index({ applicantId: 1 }, { name: 'ix_applicantId' });
noteSchema.index({ employeeId: 1 }, { name: 'ix_employeeId' });
noteSchema.index({ pastApplicationId: 1 }, { name: 'ix_pastApplicationId' });

export const InquiryNoteModel = model<InquiryNoteDoc>(
  'InquiryNote',
  noteSchema,
  'hr_inquiry_notes',
);
