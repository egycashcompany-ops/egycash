// «اسم الشهرة» — what a person of the ATM crews is called, beside HR's full name
// (docs/12-planning/atm-crew-board.md §27).
//
// The owner, 2026-12-30: «عاوز اضيف بعد الاسم nice name اقدر اعمل سيرش به فى التشغيلة او الصيانات او
// التغذية يعتبر فى الatm كله». HR records none, and a role's row (`atm_crew_roles`) means that a role IS
// recorded — somebody not set yet may have a nickname — so it is kept in a collection of its own: one
// row per employee, read by employee, so it follows the person to another branch as the role does.
// `branchId` is the branch it was set under — for the audit and the branch signal — and decides
// nothing. No row, or null, is no nickname. Two people may share one.
import { Schema, model, type Types } from 'mongoose';
import { ATM_CREW_NICKNAME_MAX } from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface AtmCrewNicknameDoc extends BaseDocFields {
  employeeId: Types.ObjectId;
  /** Null once it was taken back: the row stays, so its history does. */
  nickname: string | null;
  /** The branch it was set under. */
  branchId: Types.ObjectId;
}

const crewNicknameSchema = new Schema<AtmCrewNicknameDoc>(
  {
    employeeId: { type: Schema.Types.ObjectId, required: true },
    nickname: { type: String, default: null, maxlength: ATM_CREW_NICKNAME_MAX },
    branchId: { type: Schema.Types.ObjectId, required: true },
    ...baseFields,
  },
  baseSchemaOptions,
);

// One live nickname per person.
crewNicknameSchema.index(
  { employeeId: 1 },
  { unique: true, name: 'ux_employee', partialFilterExpression: { isDeleted: false } },
);

export const AtmCrewNicknameModel = model<AtmCrewNicknameDoc>(
  'AtmCrewNickname',
  crewNicknameSchema,
  'atm_crew_nicknames',
);
