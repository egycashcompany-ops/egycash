import { Schema, model } from 'mongoose';
import { type Address } from '@ecms/contracts';
import {
  addOrgUnitIndexes,
  baseSchemaOptions,
  orgUnitFields,
  type OrgUnitDoc,
} from '../shared/org-unit';

export interface BranchDoc extends OrgUnitDoc {
  address: Address | null;
  /**
   * The company's head office: its people stand in a structure of their own on the org chart, and
   * every other branch shares one (org-chart design §12). One branch at most. Set at boot by
   * `markHeadOffice`; absent reads as false.
   */
  isHeadOffice?: boolean;
}

const addressSchema = new Schema(
  {
    line1: { type: String, required: true },
    line2: { type: String },
    city: { type: String, required: true },
    governorate: { type: String, required: true },
    postalCode: { type: String },
  },
  { _id: false },
);

const branchSchema = new Schema<BranchDoc>(
  {
    ...orgUnitFields,
    address: { type: addressSchema, default: null },
    isHeadOffice: { type: Boolean, default: false },
  },
  baseSchemaOptions,
);
addOrgUnitIndexes(branchSchema);

export const BranchModel = model<BranchDoc>('Branch', branchSchema, 'branches');
