// «القطاع» of ATM's crews (docs/12-planning/atm-crew-lists.md §4) — «عاوز اقدر اعمل قطاع واضيف جوا
// القطاع كذا خط». A sector belongs to one branch. The ones copied from the list Operations kept
// (`operations_sectors`) kept their `_id`, which saved rows point at, and have no branch until someone
// gives them one: offered on every branch, holding no line (CL-4). Stopped, never deleted (CL-7).
// Not the ATM map's zones, which that screen also calls «قطاع».
import { Schema, model, type Types } from 'mongoose';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface AtmCrewSectorDoc extends BaseDocFields {
  /** Null — not given a branch yet. */
  branchId: Types.ObjectId | null;
  name: string;
  nameEn: string | null;
  /** Its place among every sector; the page and the boards list a branch's by it. */
  sortOrder: number;
  isActive: boolean;
}

const crewSectorSchema = new Schema<AtmCrewSectorDoc>(
  {
    branchId: { type: Schema.Types.ObjectId, default: null },
    name: { type: String, required: true },
    nameEn: { type: String, default: null },
    sortOrder: { type: Number, required: true },
    isActive: { type: Boolean, required: true, default: true },
    ...baseFields,
  },
  baseSchemaOptions,
);

// Two sectors of one name in a branch would be two choices that read the same.
crewSectorSchema.index(
  { branchId: 1, name: 1 },
  { unique: true, name: 'ux_branch_name', partialFilterExpression: { isDeleted: false } },
);

export const AtmCrewSectorModel = model<AtmCrewSectorDoc>(
  'AtmCrewSector',
  crewSectorSchema,
  'atm_crew_sectors',
);
