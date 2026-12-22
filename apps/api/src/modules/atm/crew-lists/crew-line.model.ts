// A line («خط») of a sector — what «الاتجاه» of a crew row names (docs/12-planning/atm-crew-lists.md
// §4, CL-5). A row stores the line's NAME, never its id: a past day keeps the name it was planned
// under, and an older release reads rows as it always did. So a rename rewrites the standing rows and
// the day rows from today on, and the line keeps its old keys (`formerKeys`): a page opened before the
// rename still sends the old name, and the save still knows it. Stopped, never deleted.
import { Schema, model, type Types } from 'mongoose';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface AtmCrewLineDoc extends BaseDocFields {
  sectorId: Types.ObjectId;
  /** As a row sends it back (`normalizeOperationsDirection`). */
  name: string;
  /** `atmLineKey(name)`. */
  nameKey: string;
  /** The keys it went by before; one another line of the sector takes is dropped. */
  formerKeys: string[];
  sortOrder: number;
  isActive: boolean;
}

const crewLineSchema = new Schema<AtmCrewLineDoc>(
  {
    sectorId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    nameKey: { type: String, required: true },
    formerKeys: { type: [String], default: [] },
    sortOrder: { type: Number, required: true },
    isActive: { type: Boolean, required: true, default: true },
    ...baseFields,
  },
  baseSchemaOptions,
);

// One line of a name in a sector, however it is spelt. Also the read of a sector's lines.
crewLineSchema.index(
  { sectorId: 1, nameKey: 1 },
  { unique: true, name: 'ux_sector_name', partialFilterExpression: { isDeleted: false } },
);

export const AtmCrewLineModel = model<AtmCrewLineDoc>(
  'AtmCrewLine',
  crewLineSchema,
  'atm_crew_lines',
);
