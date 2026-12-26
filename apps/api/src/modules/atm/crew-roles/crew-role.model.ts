// «القادة والأخصائيون» — whether a person is a leader, a specialist or (§21) a reserve on the ATM
// crew board (docs/12-planning/atm-crew-board.md §8.2, §9, §21, D9, X-10).
//
// B3 «وعاوز شاشة اقدر احدد برضو هو اخصائى ولا قائد», and since 2026-12-08 «وانا احدد قائد ولا اخصائى
// ولا احتياطى»: the enum is the contracts' list, so a stored row keeps its role and no migration was
// needed (RT-6). A role is a fact about the PERSON, and HR may
// move the person: one row per employee, read by employee, so the role follows him. `branchId`
// records the branch it was set under — for the audit and the branch signal — and decides nothing.
// No row = specialist (D7). Since §26 (2026-12-24, «اوبشن رابع انه ليس ضمن التشغيله») a row may say
// instead that its person is not of the crew at all (`ATM_CREW_ROLE_CHOICES`): `crew-people.ts` alone
// reads that, and answers no role for it.
import { Schema, model, type Types } from 'mongoose';
import { ATM_CREW_ROLE_CHOICES, type AtmCrewRoleChoice } from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface AtmCrewRoleDoc extends BaseDocFields {
  employeeId: Types.ObjectId;
  role: AtmCrewRoleChoice;
  /** The branch the role was set under. */
  branchId: Types.ObjectId;
}

const crewRoleSchema = new Schema<AtmCrewRoleDoc>(
  {
    employeeId: { type: Schema.Types.ObjectId, required: true },
    role: { type: String, enum: [...ATM_CREW_ROLE_CHOICES], required: true },
    branchId: { type: Schema.Types.ObjectId, required: true },
    ...baseFields,
  },
  baseSchemaOptions,
);

// One live role per person.
crewRoleSchema.index(
  { employeeId: 1 },
  { unique: true, name: 'ux_employee', partialFilterExpression: { isDeleted: false } },
);

export const AtmCrewRoleModel = model<AtmCrewRoleDoc>(
  'AtmCrewRole',
  crewRoleSchema,
  'atm_crew_roles',
);
