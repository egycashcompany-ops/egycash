import { z } from 'zod';
import { objectId } from '@ecms/contracts';

export {
  AnswerLeaveSubstituteSchema,
  AssignLeaveSubstituteSchema,
  CancelLeaveRequestSchema,
  CreateLeaveRequestSchema,
  DecideLeaveRequestSchema,
  HandLeaveToManagerSchema,
  LeaveCalendarQuerySchema,
  LeaveEligibilityQuerySchema,
  ListLeaveRequestsQuerySchema,
  ReturnLeaveRequestSchema,
} from '@ecms/contracts';

export const LeaveRequestIdParamSchema = z.object({ id: objectId() }).strict();
export const LeaveAttachmentParamSchema = z.object({ id: objectId(), fileId: objectId() }).strict();
