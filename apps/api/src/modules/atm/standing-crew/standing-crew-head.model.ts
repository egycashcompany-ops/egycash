// One head document per branch of «الطاقم الثابت للصراف الآلي»: the version of that branch's
// standing page (docs/12-planning/atm-crew-board.md §22.5.2, SC-6) — the day head's shape exactly
// (crew/crew-day.model.ts), without the date.
//
// D6's person rule spans rows (one person, one row a shift), so per-row writes would allow write
// skew: every save carries the version it read and moves it by one, atomically, inside its
// transaction; a mismatch is 409 `ATM_STANDING_CREW_STALE` and writes nothing. An absent document is
// version 0; the first save creates it at 1, and a second "first save" meets `ux_branch`.
//
// Only the PAGE branch's head is read and moved (a target, never a source): once a branch becomes a
// linked source its head is never read again, and a link change is caught by the `filedAs` the save
// sends back. Holds no fact and names nobody, so it is not audited.
import { Schema, model, type Types } from 'mongoose';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface AtmStandingCrewHeadDoc extends BaseDocFields {
  branchId: Types.ObjectId;
  /** ≥ 1 once the page's first save happened; an absent document is version 0. */
  version: number;
}

const standingCrewHeadSchema = new Schema<AtmStandingCrewHeadDoc>(
  {
    branchId: { type: Schema.Types.ObjectId, required: true },
    version: { type: Number, required: true, min: 0, default: 0 },
    ...baseFields,
  },
  baseSchemaOptions,
);

// The first save's create is the compare-and-set for version 0: a second first save is 409.
standingCrewHeadSchema.index({ branchId: 1 }, { unique: true, name: 'ux_branch' });

export const AtmStandingCrewHeadModel = model<AtmStandingCrewHeadDoc>(
  'AtmStandingCrewHead',
  standingCrewHeadSchema,
  'atm_standing_crew_heads',
);
