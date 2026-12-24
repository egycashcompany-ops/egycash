// One head document per branch and standing crew (§26) of «الطاقم الثابت للصراف الآلي»: the version of
// that crew's page on that branch (docs/12-planning/atm-crew-board.md §22.5.2, SC-6) — the day head's
// shape exactly (crew/crew-day.model.ts), without the date. Two desks, one on each crew, never make
// each other stale.
//
// D6's person rule spans rows (one person, one row a shift), so per-row writes would allow write
// skew: every save carries the version it read and moves it by one, atomically, inside its
// transaction; a mismatch is 409 `ATM_STANDING_CREW_STALE` and writes nothing. An absent document is
// version 0; the first save creates it at 1, and a second "first save" meets `ux_branch_ordinal`.
//
// Holds no fact and names nobody, so it is not audited.
import { Schema, model, type Types } from 'mongoose';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';
import { type StoredOrdinal } from './standing-crew.model';

export interface AtmStandingCrewHeadDoc extends BaseDocFields {
  branchId: Types.ObjectId;
  /** As a row's: absent or null is the first crew. */
  ordinal?: StoredOrdinal;
  /** ≥ 1 once the page's first save happened; an absent document is version 0. */
  version: number;
}

const standingCrewHeadSchema = new Schema<AtmStandingCrewHeadDoc>(
  {
    branchId: { type: Schema.Types.ObjectId, required: true },
    ordinal: { type: String, enum: ['second', null], default: null },
    version: { type: Number, required: true, min: 0, default: 0 },
    ...baseFields,
  },
  baseSchemaOptions,
);

// The first save's create is the compare-and-set for version 0: a second first save is 409.
standingCrewHeadSchema.index(
  { branchId: 1, ordinal: 1 },
  { unique: true, name: 'ux_branch_ordinal' },
);
/** The one-crew form (§22): kept, it would refuse the second crew's head. Dropped at boot. */
export const RETIRED_STANDING_HEAD_INDEX_NAMES: readonly string[] = ['ux_branch'];

export const AtmStandingCrewHeadModel = model<AtmStandingCrewHeadDoc>(
  'AtmStandingCrewHead',
  standingCrewHeadSchema,
  'atm_standing_crew_heads',
);
