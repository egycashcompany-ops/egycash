// Who is SERVING: at work, on probation, or on leave from work (status officers' design E-4).
//
// Not `EMPLOYED_STATUSES`, which counts a suspended employee as employed: a suspension may keep the
// login, and the person still must not settle anybody's days or decide anybody's leave.
import { type EmployeeStatus } from '@ecms/contracts';

export const SERVING_STATUSES: readonly EmployeeStatus[] = ['probation', 'active', 'onLeave'];

export const isServing = (status: EmployeeStatus): boolean => SERVING_STATUSES.includes(status);
