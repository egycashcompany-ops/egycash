import { z } from 'zod';
import { objectId } from '@ecms/contracts';

export { UpdateLeaveSubstituteDepartmentSchema } from '@ecms/contracts';

export const LeaveSubstituteDepartmentParamSchema = z
  .object({ departmentCatalogId: objectId() })
  .strict();
