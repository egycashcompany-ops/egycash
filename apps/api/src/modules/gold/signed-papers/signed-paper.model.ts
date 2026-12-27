// The signed copy of a gold paper: the link between the paper and the scan or photo of it, whose
// bytes the Files service owns. One row per paper.
import { Schema, model, type Types } from 'mongoose';
import { GOLD_SIGNED_PAPER_KINDS, type GoldSignedPaperKind } from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface GoldSignedPaperDoc extends BaseDocFields {
  kind: GoldSignedPaperKind;
  /** What the paper is about (`GoldSignedPaperDto.ref`): a document, or a month. */
  ref: string;
  fileId: Types.ObjectId;
  fileName: string;
  mime: string;
  size: number;
  uploadedAt: Date;
  uploadedByUserId: Types.ObjectId;
  /** The paper's own branch, so it is seen by exactly the people who see what it is about. */
  branchId: Types.ObjectId | null;
}

const signedPaperSchema = new Schema<GoldSignedPaperDoc>(
  {
    kind: { type: String, enum: GOLD_SIGNED_PAPER_KINDS, required: true },
    ref: { type: String, required: true },
    fileId: { type: Schema.Types.ObjectId, required: true },
    fileName: { type: String, required: true },
    mime: { type: String, required: true },
    size: { type: Number, required: true },
    uploadedAt: { type: Date, required: true },
    uploadedByUserId: { type: Schema.Types.ObjectId, required: true },
    branchId: { type: Schema.Types.ObjectId, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

signedPaperSchema.index({ kind: 1, ref: 1 }, { name: 'ix_kind_ref' });

export const GoldSignedPaperModel = model<GoldSignedPaperDoc>(
  'GoldSignedPaper',
  signedPaperSchema,
  'gold_signed_papers',
);
