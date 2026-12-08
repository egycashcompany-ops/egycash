// One head document per (branch, day) of «لوحة تشغيلة الصراف الآلي»: the version of that board's
// plan (docs/12-planning/atm-crew-board.md §8.2, X-6). The zone set's shape exactly
// (map/zone-set.model.ts).
//
// D6's person rule spans rows ("a person may not be in two rows of the same shift"), so no unique
// index can hold it: two desks saving one board would each pass a read of the other's rows. Every
// save carries the version it read and moves it by one, atomically, inside its transaction; a
// mismatch is 409 `ATM_CREW_PLAN_STALE` and writes nothing. An absent document is version 0; the
// first save of a day creates it with version 1, and a second "first save" meets `ux_branch_date`.
//
// Only the BOARD branch's head is read and moved: a head filed under a linked source before its
// link is ignored (its rows are read through `filedAs`, and the board's version is the target's).
// A link change moves no head, so the save also checks `filedAs` (§8.7 step 1). Holds no fact, so
// it is not audited.
import { Schema, model, type Types } from 'mongoose';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface AtmCrewDayDoc extends BaseDocFields {
  branchId: Types.ObjectId;
  /** 'YYYY-MM-DD' — the Cairo day. */
  date: string;
  /** ≥ 1 once the board's first save happened; an absent document is version 0. */
  version: number;
}

const crewDaySchema = new Schema<AtmCrewDayDoc>(
  {
    branchId: { type: Schema.Types.ObjectId, required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    version: { type: Number, required: true, min: 0, default: 0 },
    ...baseFields,
  },
  baseSchemaOptions,
);

// The first save's create is the compare-and-set for version 0: a second first save is 409.
crewDaySchema.index({ branchId: 1, date: 1 }, { unique: true, name: 'ux_branch_date' });

export const AtmCrewDayModel = model<AtmCrewDayDoc>('AtmCrewDay', crewDaySchema, 'atm_crew_days');
