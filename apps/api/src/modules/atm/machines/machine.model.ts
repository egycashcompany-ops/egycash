// The ATM machine master — legacy collection `atm` (models/atm.js).
//
// Field-for-field parity with two deliberate changes recorded in the port doc:
//   · `branchId` is NEW — legacy separated branches by deployment, not by data (decision D-branch).
//   · uniqueness of `machineCode` per branch is an INDEX — legacy had none and guarded only by a
//     read-then-insert in the bulk add (contad_app.js:2429-2451), which races. The legacy delete
//     renames the code to `<code>-D` (:2500) precisely so the code can return; with a partial
//     index over live rows the rename is kept for parity of the stored data, and the index holds
//     regardless.
import { Schema, model, type Types } from 'mongoose';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface AtmMachineDoc extends BaseDocFields {
  branchId: Types.ObjectId;
  /** Legacy `bank` — a label from the ATM bank list, denormalized onto the machine. */
  bankName: string;
  /** Legacy `mach_id`, normalized (trimmed, no leading zeros). */
  machineCode: string;
  name: string;
  /** Legacy `zone` — every live write path stores '' (contad_app.js:2443); kept for parity. */
  zone: string;
  area: string;
  /** Legacy `status: 1` — /all_atm and the mail reader read only active machines. */
  isActive: boolean;
}

const machineSchema = new Schema<AtmMachineDoc>(
  {
    branchId: { type: Schema.Types.ObjectId, required: true },
    bankName: { type: String, required: true },
    machineCode: { type: String, required: true },
    name: { type: String, required: true },
    // NOT `required`: every live write stores '' (the legacy wrote '' on every path,
    // contad_app.js:2443) and Mongoose's String required-validator rejects an empty string,
    // so `required: true` here made every ATM insert fail validation. `default: ''` already
    // guarantees a string, which is what the `zone: string` interface promises.
    zone: { type: String, default: '' },
    area: { type: String, required: true },
    isActive: { type: Boolean, required: true, default: true },
    ...baseFields,
  },
  baseSchemaOptions,
);

machineSchema.index(
  { branchId: 1, machineCode: 1 },
  { unique: true, name: 'ux_branch_code', partialFilterExpression: { isDeleted: false } },
);
machineSchema.index({ branchId: 1, isActive: 1, area: 1 }, { name: 'ix_branch_active_area' });
// A code looked up in EVERY branch — the mail reader's «which machine is this mail about»
// (`mail-ingestion.service.ts`: the active machines with the mail's code, across branches), once
// for every mail of every reading, every minute; and the «active in another branch» checks of the
// machine add, the sync and the register import (`activeCodesElsewhere`, `decideLive`). Each was a
// read of every machine: `ux_branch_code` leads with the branch, and these name none (Atlas
// Performance Advisor, 2026-12-13, `{isActive, isDeleted, machineCode}`).
machineSchema.index(
  { machineCode: 1, isActive: 1 },
  { name: 'ix_code_active', partialFilterExpression: { isDeleted: false } },
);
// «كل الماكينات» as it opens — a branch's active machines by code, `_id` closing the order
// (`BaseRepository.list`; MachinesPage's default sort) — its total, the ID picker's code search,
// and the map's points of one branch. Without it each page sorted the branch's machines in memory
// and the total fetched each one (Atlas Performance Advisor, 2026-12-13,
// `{branchId, isActive, isDeleted, machineCode, _id, …}`).
machineSchema.index(
  { branchId: 1, isActive: 1, machineCode: 1, _id: 1 },
  { name: 'ix_branch_active_code', partialFilterExpression: { isDeleted: false } },
);

export const AtmMachineModel = model<AtmMachineDoc>('AtmMachine', machineSchema, 'atm_machines');
