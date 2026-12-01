// The two gate logs — `security_visitor_visits` and `security_equipment_movements`
// (SEC-5, design §3.3, §3.4, §5.4).
//
// ONE ROW, WRITTEN TWICE. A movement is opened on the way in (or out) and CLOSED on the way back;
// it is never two rows that something has to pair up afterwards. That shape is what makes both of
// the module's hardest questions into ordinary queries:
//
//   · «من بالداخل الآن» is `exitedAt: null` — the question a guard asks most (§3.3);
//   · «تحت الإصلاح» is `returnedAt: null` AND `exitReason: 'repair'` — not a state anybody has to
//     remember to change (§9 Q5). There is no way for a machine to read as under repair while the
//     log says it never left, because the log IS the report.
//
// THE GUARD IS ON BOTH HALVES. A night-shift handover means the person who let a visitor in is not
// always the one who saw them out (§5.4), and «who let this visitor out» is a question an incident
// investigation asks. So the exit carries its own guard rather than overwriting the entry's.
//
// `cardHeld` IS A TICK AND NOTHING MORE (§9 Q4). No scan, no number, no image. Photographs of
// non-employees' identity cards would be the largest personal-data exposure in the product, for an
// operational need a checkbox already meets.
import { Schema, model, type Types } from 'mongoose';
import {
  EQUIPMENT_DIRECTIONS,
  EQUIPMENT_EXIT_REASONS,
  type EquipmentDirection,
  type EquipmentExitReason,
} from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface SecurityVisitorVisitDoc extends BaseDocFields {
  /** «م» — per branch, per year (`shared/serial.ts`). */
  serial: number;
  visitorName: string;
  /** A Cairo business day, `YYYY-MM-DD` — the day the SHEET is for, not a timestamp. */
  visitDate: string;
  enteredAt: Date;
  /** Null means still inside. The partial index below is what makes that the cheap question. */
  exitedAt: Date | null;
  reason: string | null;
  departmentId: Types.ObjectId | null;
  cardHeld: boolean;
  guardEmployeeId: Types.ObjectId | null;
  exitGuardEmployeeId: Types.ObjectId | null;
  branchId: Types.ObjectId | null;
}

const visitSchema = new Schema<SecurityVisitorVisitDoc>(
  {
    ...baseFields,
    serial: { type: Number, required: true },
    visitorName: { type: String, required: true },
    visitDate: { type: String, required: true },
    enteredAt: { type: Date, required: true },
    exitedAt: { type: Date, default: null },
    reason: { type: String, default: null },
    departmentId: { type: Schema.Types.ObjectId, default: null, index: true },
    cardHeld: { type: Boolean, default: false },
    guardEmployeeId: { type: Schema.Types.ObjectId, default: null },
    exitGuardEmployeeId: { type: Schema.Types.ObjectId, default: null },
    branchId: { type: Schema.Types.ObjectId, default: null, index: true },
  },
  baseSchemaOptions,
);

// The sheet, as it is read: one branch's book, newest day first (§3.3).
visitSchema.index({ branchId: 1, visitDate: -1 });
/**
 * «من بالداخل الآن» — PARTIAL, on the rows that are still open.
 *
 * The question a guard asks most, and the one an index earns its keep on: by the end of a year the
 * collection is thousands of closed visits and a handful of open ones, so an index over only the
 * open rows stays the size of the answer.
 */
visitSchema.index({ branchId: 1, enteredAt: -1 }, { partialFilterExpression: { exitedAt: null } });
// «البطاقات المحتجزة» — whose card has not been collected, which is the other report §9 Q4 kept.
visitSchema.index({ branchId: 1, cardHeld: 1 }, { partialFilterExpression: { cardHeld: true } });
// The sweep reads by age alone, across every branch (§9 Q7, one year).
visitSchema.index({ enteredAt: 1 });

export const SecurityVisitorVisitModel = model<SecurityVisitorVisitDoc>(
  'SecurityVisitorVisit',
  visitSchema,
  'security_visitor_visits',
);

export interface SecurityEquipmentMovementDoc extends BaseDocFields {
  serial: number;
  /** Free text — this is NOT the IT asset register (§0 non-goals). */
  equipmentName: string;
  movementDate: string;
  direction: EquipmentDirection;
  movedAt: Date;
  /** Null means it has not come back (for an `out`) — this is half of «تحت الإصلاح». */
  returnedAt: Date | null;
  /** Chosen, on an exit only — the other half (§3.4, §9 Q5). */
  exitReason: EquipmentExitReason | null;
  reason: string | null;
  departmentId: Types.ObjectId | null;
  authorizedBy: Types.ObjectId | null;
  responsibleEmployeeId: Types.ObjectId | null;
  cardHeld: boolean;
  guardEmployeeId: Types.ObjectId | null;
  branchId: Types.ObjectId | null;
}

const movementSchema = new Schema<SecurityEquipmentMovementDoc>(
  {
    ...baseFields,
    serial: { type: Number, required: true },
    equipmentName: { type: String, required: true },
    movementDate: { type: String, required: true },
    direction: { type: String, enum: [...EQUIPMENT_DIRECTIONS], required: true },
    movedAt: { type: Date, required: true },
    returnedAt: { type: Date, default: null },
    exitReason: { type: String, enum: [...EQUIPMENT_EXIT_REASONS, null], default: null },
    reason: { type: String, default: null },
    departmentId: { type: Schema.Types.ObjectId, default: null, index: true },
    authorizedBy: { type: Schema.Types.ObjectId, default: null },
    responsibleEmployeeId: { type: Schema.Types.ObjectId, default: null },
    cardHeld: { type: Boolean, default: false },
    guardEmployeeId: { type: Schema.Types.ObjectId, default: null },
    branchId: { type: Schema.Types.ObjectId, default: null, index: true },
  },
  baseSchemaOptions,
);

movementSchema.index({ branchId: 1, movementDate: -1 });
/**
 * «تحت الإصلاح», and every other «ما زال بالخارج» question — PARTIAL, on what is still out.
 *
 * `exitReason` is in the key because the one report this log feeds filters on it: the set of
 * equipment out for REPAIR. Reading it off an index over the open movements is what lets §9 Q5's
 * answer be a query instead of a state.
 */
movementSchema.index(
  { branchId: 1, exitReason: 1, movedAt: -1 },
  { partialFilterExpression: { returnedAt: null, direction: 'out' } },
);

export const SecurityEquipmentMovementModel = model<SecurityEquipmentMovementDoc>(
  'SecurityEquipmentMovement',
  movementSchema,
  'security_equipment_movements',
);
