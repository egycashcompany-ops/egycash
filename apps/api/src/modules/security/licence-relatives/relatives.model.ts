// `security_licence_relatives` — the relatives form of the licence packet (SEC-2b, design §4.1).
//
// ONE CURRENT FORM PER EMPLOYEE, and that is the retention rule rather than a convenience. §4.1
// point 4 (owner, 2026-11-30, §9 Q7): the form is kept while the licence it was filed for is live,
// «deleted as soon as a renewal's newer form replaces it», and gone within six months of the
// employee leaving. A row per filing would keep every superseded form for ever, which is exactly
// what that answer refused — so a new filing OVERWRITES, and the collection holds one row per
// person with a unique index saying so.
//
// `licenceId` NAMES THE CYCLE IT WAS FILED FOR, because the retention is tied to it: the purpose
// the family's data was collected for is ONE licence, and when that licence's cycle is over the
// justification is over too. Null is allowed — a clerk may start the form before opening the cycle
// — and the sweep treats a form with no cycle by the employee's own standing instead.
//
// WHY THIS IS NOT FIELDS ON THE EMPLOYEE (§4.1 point 1). Every other collection in this module
// holds facts about people who work here. This one holds the national IDs of a guard's brothers,
// his uncles, and his sisters' husbands — people who do not work here and never will. A separate
// collection is what lets it have a grant of its own, a sweep of its own, and a shape that can be
// dropped whole.
//
// NOTHING HERE IS EVER AN AUDIT `change` VALUE IN THE CLEAR (§4.1 point 5). The service records
// that a form was saved and by whom, never what was in it: an audit trail that quoted the diff
// would re-create, inside a collection with no grant of its own, precisely the data this one
// exists to fence off.
import { Schema, model, type Types } from 'mongoose';
import {
  type SecurityRelativeCouple,
  type SecurityRelativeWithBirth,
  type SecurityRelativeWithId,
} from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface SecurityLicenceRelativesDoc extends BaseDocFields {
  employeeId: Types.ObjectId;
  /** Denormalized from the directory at write time, as every register here does — it scopes reads. */
  employeeCode: string;
  branchId: Types.ObjectId | null;
  /** The cycle this was filed for; the retention hangs off it (§4.1 point 4). */
  licenceId: Types.ObjectId | null;
  father: SecurityRelativeWithBirth | null;
  mother: SecurityRelativeWithBirth | null;
  paternalGrandfather: SecurityRelativeWithBirth | null;
  maternalGrandfather: SecurityRelativeWithBirth | null;
  wife: SecurityRelativeWithBirth | null;
  children: SecurityRelativeWithBirth[];
  brothers: SecurityRelativeWithId[];
  sisters: SecurityRelativeCouple[];
  maternalAunts: SecurityRelativeCouple[];
  paternalAunts: SecurityRelativeCouple[];
  paternalUncles: SecurityRelativeWithId[];
  maternalUncles: SecurityRelativeWithId[];
}

/**
 * The three row shapes, as sub-schemas with no `_id`.
 *
 * `required: true` on the NAME only. Everything else is optional because the form is filled over
 * days from what a family can tell you, and «وكذا كتابة المتوفيين إن وجد» means a row may be a
 * dead uncle nobody holds a card for. A required national ID would be filled with a dash.
 */
const withBirth = new Schema<SecurityRelativeWithBirth>(
  {
    name: { type: String, required: true },
    birth: { type: String, default: null },
    job: { type: String, default: null },
    residence: { type: String, default: null },
    deceased: { type: Boolean, default: false },
  },
  { _id: false },
);

const withId = new Schema<SecurityRelativeWithId>(
  {
    name: { type: String, required: true },
    nationalId: { type: String, default: null },
    job: { type: String, default: null },
    residence: { type: String, default: null },
    deceased: { type: Boolean, default: false },
  },
  { _id: false },
);

const couple = new Schema<SecurityRelativeCouple>(
  {
    name: { type: String, required: true },
    nationalId: { type: String, default: null },
    husbandName: { type: String, default: null },
    husbandNationalId: { type: String, default: null },
    husbandJob: { type: String, default: null },
    residence: { type: String, default: null },
    deceased: { type: Boolean, default: false },
  },
  { _id: false },
);

const relativesSchema = new Schema<SecurityLicenceRelativesDoc>(
  {
    ...baseFields,
    employeeId: { type: Schema.Types.ObjectId, required: true },
    employeeCode: { type: String, required: true },
    branchId: { type: Schema.Types.ObjectId, default: null, index: true },
    licenceId: { type: Schema.Types.ObjectId, default: null, index: true },
    father: { type: withBirth, default: null },
    mother: { type: withBirth, default: null },
    paternalGrandfather: { type: withBirth, default: null },
    maternalGrandfather: { type: withBirth, default: null },
    wife: { type: withBirth, default: null },
    children: { type: [withBirth], default: [] },
    brothers: { type: [withId], default: [] },
    sisters: { type: [couple], default: [] },
    maternalAunts: { type: [couple], default: [] },
    paternalAunts: { type: [couple], default: [] },
    paternalUncles: { type: [withId], default: [] },
    maternalUncles: { type: [withId], default: [] },
  },
  baseSchemaOptions,
);

/**
 * ONE live form per employee.
 *
 * Partial on `isDeleted`, so a form the sweep has soft-deleted does not block the next one: a
 * guard who left, came back and is being licensed again gets a new form, and the old one stays
 * deleted rather than being resurrected with a family that may have changed.
 */
relativesSchema.index(
  { employeeId: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } },
);

export const SecurityLicenceRelativesModel = model<SecurityLicenceRelativesDoc>(
  'SecurityLicenceRelatives',
  relativesSchema,
  'security_licence_relatives',
);
