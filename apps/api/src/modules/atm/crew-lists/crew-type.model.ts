// «النوع» of ATM's crews (docs/12-planning/atm-crew-lists.md §4, L-7) — ATM's own list, begun as a
// copy of the cash-transfer types (`operations_shift_types`) under their own `_id`s, which saved rows
// point at: «دا كله خاص بتشغيلة الatm», so stopping one here stops nothing there. Stopped, never deleted.
import { Schema, model } from 'mongoose';
import { OPERATIONS_SHIFT_TYPE_COLOURS, type OperationsShiftTypeColour } from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface AtmCrewTypeDoc extends BaseDocFields {
  name: string;
  nameEn: string | null;
  colour: OperationsShiftTypeColour | null;
  sortOrder: number;
  isActive: boolean;
}

const crewTypeSchema = new Schema<AtmCrewTypeDoc>(
  {
    name: { type: String, required: true },
    nameEn: { type: String, default: null },
    colour: { type: String, enum: [...OPERATIONS_SHIFT_TYPE_COLOURS, null], default: null },
    sortOrder: { type: Number, required: true },
    isActive: { type: Boolean, required: true, default: true },
    ...baseFields,
  },
  baseSchemaOptions,
);

crewTypeSchema.index(
  { name: 1 },
  { unique: true, name: 'ux_name', partialFilterExpression: { isDeleted: false } },
);

export const AtmCrewTypeModel = model<AtmCrewTypeDoc>(
  'AtmCrewType',
  crewTypeSchema,
  'atm_crew_types',
);
