// «لوحة تشغيلة الصراف الآلي» — one crew row of one branch's day (docs/12-planning/atm-crew-board.md
// §8.2, D6).
//
// ATM's own collection, never the CIT one: every reader after the CIT board (secured distribution,
// the day board, the captain's app) reads every row of `operations_crew_assignments`, and an ATM row
// there would leak onto them.
//
// One person per slot (B1 «القادة واحد بس و أخصائي 1 يبقى 1 بس و أخصائي 2 يبقى 1 بس»); no notes (A2
// «الملاحظات هنشيلها»); a van's row works «صباحي», «مسائي» or «صباحي ومسائي» (A3, Q-shifts).
//
// Filed: a row a save CREATES is filed under the board's branch; a saved row keeps its `branchId`
// on every update, so a row filed under a linked source before its link stays there and shows on
// the target's board through `branchesFiledAs` (§8.6; the register's own rule, re-run Z2).
import { Schema, model, type Types } from 'mongoose';
import {
  ATM_CREW_SHIFTS,
  ATM_CREW_VAN_SLOTS,
  OPERATIONS_CREW_ROW_COLOURS,
  OPERATIONS_CREW_ROW_NO_COLOUR,
  type AtmCrewShift,
  type AtmCrewVanSlot,
  type OperationsCrewRowColourSetting,
} from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface AtmCrewAssignmentDoc extends BaseDocFields {
  /** The branch the row is filed under (above). */
  branchId: Types.ObjectId;
  /** 'YYYY-MM-DD' — the Cairo day (DA-1). */
  date: string;
  /** Null — a row without a van. */
  vehicleId: Types.ObjectId | null;
  shift: AtmCrewShift;
  /**
   * DERIVED, never sent: `atmVanSlotOf(shift)` while a van is held, else null (X-7) — what
   * `ux_date_vehicle_slot` keeps to one main and one evening row per van and day.
   */
  vanSlot: AtmCrewVanSlot | null;
  /** «القطاع» → operations_sectors. */
  sectorId: Types.ObjectId | null;
  /** «الاتجاه» — the CIT store rule (crew-direction.ts, through operations-boundary.ts). */
  direction: string | null;
  /** «التوقيت» — free text. */
  plannedTime: string | null;
  /** «النوع» → operations_shift_types. */
  shiftTypeId: Types.ObjectId | null;
  /**
   * The colour picked on the row — on a row of any shift, the evening row's too — or no colour: null,
   * or 'none' as rows saved before 2026-12-08 hold it. The type's colour never paints an ATM row
   * (DA-10, revised 2026-12-08).
   */
  rowColour: OperationsCrewRowColourSetting | null;
  leaderEmployeeId: Types.ObjectId | null;
  specialist1EmployeeId: Types.ObjectId | null;
  specialist2EmployeeId: Types.ObjectId | null;
  /**
   * A row without a van: the token tying its «صباحي» row to the «مسائي» row «+» added for it, as a
   * van ties its own two rows (rev 5) — null for none, and on every row holding a van. A row saved
   * before rev 5 has no field: it reads as null (`atmCrewRowFacts`).
   */
  pairToken: string | null;
}

const person = { type: Schema.Types.ObjectId, default: null } as const;

const crewAssignmentSchema = new Schema<AtmCrewAssignmentDoc>(
  {
    branchId: { type: Schema.Types.ObjectId, required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    vehicleId: { type: Schema.Types.ObjectId, default: null },
    shift: { type: String, enum: [...ATM_CREW_SHIFTS], required: true, default: 'morning' },
    vanSlot: { type: String, enum: [...ATM_CREW_VAN_SLOTS, null], default: null },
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
    pairToken: { type: String, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// D6's van half (X-7): one main and one evening row per van and date, COMPANY-WIDE (DA-18) — two
// branches' boards meet on one van here, whatever either read.
crewAssignmentSchema.index(
  { date: 1, vehicleId: 1, vanSlot: 1 },
  {
    unique: true,
    name: 'ux_date_vehicle_slot',
    partialFilterExpression: { isDeleted: false, vehicleId: { $type: 'objectId' } },
  },
);
// The board's read and the save's: the rows of every branch filed as the board's (`$in` over filedAs).
crewAssignmentSchema.index({ branchId: 1, date: 1 }, { name: 'ix_branch_date' });
// The company-wide person and van checks of a save (§8.7 step 9).
crewAssignmentSchema.index({ date: 1 }, { name: 'ix_date' });

export const AtmCrewAssignmentModel = model<AtmCrewAssignmentDoc>(
  'AtmCrewAssignment',
  crewAssignmentSchema,
  'atm_crew_assignments',
);
