// «مقترح الإجازات السنوية» (leave design §19): one row per employee and leave year, holding the days
// they propose. No balance, no request and no job reads it; a proposal withdrawn has no row.
import { Schema, type Types, model } from 'mongoose';

export interface LeavePlanDoc {
  _id: Types.ObjectId;
  employeeId: Types.ObjectId;
  year: number;
  /** UTC-midnight date-only values, as leave stores every day. */
  dates: Date[];
  createdAt: Date;
  updatedAt: Date;
}

const leavePlanSchema = new Schema<LeavePlanDoc>(
  {
    employeeId: { type: Schema.Types.ObjectId, required: true },
    year: { type: Number, required: true },
    dates: { type: [Date], required: true },
  },
  { timestamps: true, versionKey: false },
);

leavePlanSchema.index({ employeeId: 1, year: 1 }, { unique: true, name: 'ux_employee_year' });

export const LeavePlanModel = model<LeavePlanDoc>('LeavePlan', leavePlanSchema, 'hr_leave_plans');
