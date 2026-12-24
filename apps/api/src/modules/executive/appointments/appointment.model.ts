// The general manager's appointments (docs/12-planning/executive-module-design.md §6).
//
// A day and a wall-clock time rather than an instant: «الاجتماع الساعة ١٠» stays ten o'clock when
// the clocks change, and the page reads one day at a time.
import { Schema, model } from 'mongoose';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface ExecutiveAppointmentDoc extends BaseDocFields {
  /** Cairo day, 'YYYY-MM-DD'. */
  day: string;
  /** 'HH:mm', Cairo. */
  time: string;
  title: string;
  detail: string | null;
  done: boolean;
}

const appointmentSchema = new Schema<ExecutiveAppointmentDoc>(
  {
    ...baseFields,
    day: { type: String, required: true },
    time: { type: String, required: true },
    title: { type: String, required: true },
    detail: { type: String, default: null },
    done: { type: Boolean, required: true, default: false },
  },
  baseSchemaOptions,
);

// One day, in the order it is lived.
appointmentSchema.index({ day: 1, time: 1 });

export const ExecutiveAppointmentModel = model<ExecutiveAppointmentDoc>(
  'ExecutiveAppointment',
  appointmentSchema,
  'executive_appointments',
);
