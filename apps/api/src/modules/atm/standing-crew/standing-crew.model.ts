// «الطاقم الثابت للصراف الآلي» — one standing row of one ATM van (docs/12-planning/atm-crew-board.md
// §22.5.1, SC-2, SC-3).
//
// ST-shifts «صباحي ومسائي»: a van has a standing main row («صباحي» or «صباحي ومسائي») and, when it
// has one, a standing «مسائي» row — in each of the branch's TWO standing crews («يبقى فى اتنين طقم ثابت
// مش واحد», §26): so a row's identity is (van, crew, van slot) and nothing else, one each COMPANY-WIDE
// (`ux_vehicle_ordinal_slot`). ST-fields «كل حاجة في الصف» and ST-colour «يحفظ اللون كمان»:
// every field of the board's row, the colour included; no notes (A2).
//
// NO BRANCH (SC-4): a standing row belongs to its van, and its branch is the one Fleet gives the van
// now — a van Fleet moves to another branch arrives there with its rows, as Fleet's own standing
// crew follows its car (fleet/fixed-roster/fixed-crew.model.ts). No date: the standing crew is no
// day's. No pair token: every standing row has its van (SC-2).
import { Schema, model, type Types } from 'mongoose';
import {
  ATM_CREW_SHIFTS,
  ATM_CREW_VAN_SLOTS,
  OPERATIONS_CREW_ROW_COLOURS,
  OPERATIONS_CREW_ROW_NO_COLOUR,
  type AtmCrewShift,
  type AtmCrewVanSlot,
  type AtmStandingOrdinal,
  type OperationsCrewRowColourSetting,
} from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

/**
 * Which of the two standing crews a row or a head is of (§26), as stored. Null is the FIRST: every row
 * and head saved before there were two is the first's as it stands, so nothing was rewritten, and an
 * older server still running beside the new one writes the first crew's rows.
 */
export type StoredOrdinal = 'second' | null;
export const storedOrdinal = (ordinal: AtmStandingOrdinal): StoredOrdinal =>
  ordinal === 'second' ? 'second' : null;

export interface AtmStandingCrewDoc extends BaseDocFields {
  /** The van — the row's only tie to a branch, which is the van's in Fleet (SC-4). */
  vehicleId: Types.ObjectId;
  /** Absent on a row saved before there were two: the first crew's, as null is. */
  ordinal?: StoredOrdinal;
  shift: AtmCrewShift;
  /** DERIVED, never sent: `atmVanSlotOf(shift)` — what the unique index keeps to one each. */
  vanSlot: AtmCrewVanSlot;
  /** «القطاع» → atm_crew_sectors. */
  sectorId: Types.ObjectId | null;
  /** «الاتجاه» — the day rows' store rule (`directionResolver`, through operations-boundary.ts). */
  direction: string | null;
  /** «التوقيت» — free text. */
  plannedTime: string | null;
  /** «النوع» → operations_shift_types. */
  shiftTypeId: Types.ObjectId | null;
  /** «اللون» — picked by hand on any row, an evening row's too, or none (SC-3, ST-colour). */
  rowColour: OperationsCrewRowColourSetting | null;
  leaderEmployeeId: Types.ObjectId | null;
  specialist1EmployeeId: Types.ObjectId | null;
  specialist2EmployeeId: Types.ObjectId | null;
}

const person = { type: Schema.Types.ObjectId, default: null } as const;

const standingCrewSchema = new Schema<AtmStandingCrewDoc>(
  {
    vehicleId: { type: Schema.Types.ObjectId, required: true },
    ordinal: { type: String, enum: ['second', null], default: null },
    shift: { type: String, enum: [...ATM_CREW_SHIFTS], required: true, default: 'morning' },
    vanSlot: { type: String, enum: [...ATM_CREW_VAN_SLOTS], required: true },
    sectorId: { type: Schema.Types.ObjectId, default: null },
    direction: { type: String, default: null },
    plannedTime: { type: String, default: null },
    shiftTypeId: { type: Schema.Types.ObjectId, default: null },
    rowColour: {
      type: String,
      enum: [...OPERATIONS_CREW_ROW_COLOURS, OPERATIONS_CREW_ROW_NO_COLOUR, null],
      default: null,
    },
    leaderEmployeeId: person,
    specialist1EmployeeId: person,
    specialist2EmployeeId: person,
    ...baseFields,
  },
  baseSchemaOptions,
);

// SC-2: one standing main row and one standing evening row per van and crew, company-wide; partial on
// live rows, so a save may delete a van slot's row and create another for it (the delete runs first).
// Also the page's and the board's read: `vehicleId $in` the branch's vans, of one crew. A row without
// the field and a null one are one key to the server, so the first crew's stay one each.
standingCrewSchema.index(
  { vehicleId: 1, ordinal: 1, vanSlot: 1 },
  { unique: true, name: 'ux_vehicle_ordinal_slot', partialFilterExpression: { isDeleted: false } },
);
/** The one-crew form (§22): kept, it would refuse a van's row in the second. Dropped at boot. */
export const RETIRED_STANDING_ROW_INDEX_NAMES: readonly string[] = ['ux_vehicle_slot'];

export const AtmStandingCrewModel = model<AtmStandingCrewDoc>(
  'AtmStandingCrew',
  standingCrewSchema,
  'atm_standing_crews',
);
