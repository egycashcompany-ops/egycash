// Zod schemas re-exported from packages/contracts (shared with the frontend), plus
// route-local param schemas. The module validates every boundary (ADR-007).
export {
  ActionOverlapsQuerySchema,
  CancelEmployeeActionSchema,
  CompensationActionSchema,
  EmploymentActionSchema,
  ExitActionSchema,
  ExitCorrectionSchema,
  ListEmployeeActionsQuerySchema,
  RehireActionSchema,
} from '@ecms/contracts';

import { z } from 'zod';
import { objectId } from '@ecms/contracts';

export const EmployeeActionIdParamSchema = z
  .object({ id: objectId(), actionId: objectId() })
  .strict();
