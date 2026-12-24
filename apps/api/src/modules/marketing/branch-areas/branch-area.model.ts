// The pricing area each bank branch is in (docs/12-planning/marketing-module-design.md §5.4). The
// branch is Operations' own, named by its id; one row a branch, made when an area is first set. An
// area taken off leaves the row with none.
//
// It has no dates: correcting a wrong area is meant to correct the months still open.
import { Schema, model, type Types } from 'mongoose';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface MarketingBranchAreaDoc extends BaseDocFields {
  /** An Operations bank branch. */
  branchId: Types.ObjectId;
  areaId: Types.ObjectId | null;
}

const branchAreaSchema = new Schema<MarketingBranchAreaDoc>(
  {
    branchId: { type: Schema.Types.ObjectId, required: true },
    areaId: { type: Schema.Types.ObjectId, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// Two first choices for one branch at the same moment meet here, and the second is a stale one.
branchAreaSchema.index({ branchId: 1 }, { unique: true, name: 'ux_branch' });

export const MarketingBranchAreaModel = model<MarketingBranchAreaDoc>(
  'MarketingBranchArea',
  branchAreaSchema,
  'marketing_branch_areas',
);
