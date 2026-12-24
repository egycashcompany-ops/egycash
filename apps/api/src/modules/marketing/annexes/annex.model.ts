// Annexes (docs/12-planning/marketing-module-design.md §5.6): what changes a contract after it is
// signed. The system reads two things of one: its price table, and the end it gives the contract. Any
// other term it changes is written in its notes and on its paper.
import { Schema, model, type Types } from 'mongoose';
import { MARKETING_ANNEX_KINDS, type MarketingAnnexKind } from '@ecms/contracts';
import { baseFields, baseSchemaOptions } from '../../../shared/base/base.model';
import { agreementFields, type AgreementDoc } from '../shared/agreement';

export interface MarketingAnnexDoc extends AgreementDoc {
  contractId: Types.ObjectId;
  /** 1, 2, 3 … of its contract. */
  no: number;
  kind: MarketingAnnexKind;
  subject: string;
  notes: string | null;
  effectiveFrom: string;
  /** The contract's end from now on; null leaves it. */
  newEndsOn: string | null;
}

const annexSchema = new Schema<MarketingAnnexDoc>(
  {
    contractId: { type: Schema.Types.ObjectId, required: true },
    no: { type: Number, required: true, min: 1 },
    kind: { type: String, required: true, enum: MARKETING_ANNEX_KINDS },
    subject: { type: String, required: true },
    notes: { type: String, default: null },
    effectiveFrom: { type: String, required: true },
    newEndsOn: { type: String, default: null },
    ...agreementFields,
    ...baseFields,
  },
  baseSchemaOptions,
);

// One number an annex; a deleted draft gives its own back.
annexSchema.index(
  { contractId: 1, no: 1 },
  { unique: true, name: 'ux_contract_no', partialFilterExpression: { isDeleted: false } },
);
annexSchema.index({ status: 1, submittedAt: 1 }, { name: 'ix_status_submitted' });

export const MarketingAnnexModel = model<MarketingAnnexDoc>(
  'MarketingAnnex',
  annexSchema,
  'marketing_annexes',
);
