// The module's models, as the seed hands them to the shared index sync.
import { type Model } from 'mongoose';
import { ExecutiveAppointmentModel } from './appointments/appointment.model';
import { ExecutiveDecisionNoteModel } from './decisions/decision-note.model';
import { ExecutiveFollowUpModel } from './follow-ups/follow-up.model';

export const executiveModels: Model<never>[] = [
  ExecutiveAppointmentModel,
  ExecutiveFollowUpModel,
  ExecutiveDecisionNoteModel,
] as unknown as Model<never>[];
