// `/compliance/folders/:id/entries` (compliance-negative-lists-design.md §7) — the negative lists of
// one folder. Every route but the deletion takes either page key: a person the folder is shared with
// enters rows and changes their own, and the service holds them to those. Deleting a row takes
// `complianceFile.manage`, checked here and again in the service.
import { Router } from 'express';
import { z } from 'zod';
import {
  COMPLIANCE_IMPORT_MAX_MB,
  ComplianceEntryOptionsQuerySchema,
  ComplianceVersionQuerySchema,
  CreateComplianceEntrySchema,
  ImportComplianceEntriesSchema,
  ListComplianceEntriesQuerySchema,
  PrintComplianceEntriesQuerySchema,
  UpdateComplianceEntrySchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize, authorizeAny } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import { COMPLIANCE_MANAGE_KEY, COMPLIANCE_PAGE_KEYS } from '../shared/authority';
import { multipartUpload } from '../shared/file-intake';
import {
  createComplianceEntry,
  deleteComplianceEntry,
  getComplianceEntry,
  getComplianceEntryOptions,
  importComplianceEntries,
  listComplianceEntries,
  printComplianceEntries,
  updateComplianceEntry,
} from './entry.controller';

const FolderParamSchema = z.object({ id: objectId() }).strict();
const EntryParamSchema = z.object({ id: objectId(), entryId: objectId() }).strict();

export const buildComplianceEntriesRouter = (): Router => {
  const router = Router();
  router.get(
    '/:id/entries',
    authenticate,
    authorizeAny(...COMPLIANCE_PAGE_KEYS),
    validate({ query: ListComplianceEntriesQuerySchema, params: FolderParamSchema }),
    asyncHandler(listComplianceEntries),
  );
  router.get(
    '/:id/entries/options',
    authenticate,
    authorizeAny(...COMPLIANCE_PAGE_KEYS),
    validate({ query: ComplianceEntryOptionsQuerySchema, params: FolderParamSchema }),
    asyncHandler(getComplianceEntryOptions),
  );
  router.get(
    '/:id/entries/print',
    authenticate,
    authorizeAny(...COMPLIANCE_PAGE_KEYS),
    validate({ query: PrintComplianceEntriesQuerySchema, params: FolderParamSchema }),
    asyncHandler(printComplianceEntries),
  );
  // After the two names above, which are no row's id.
  router.get(
    '/:id/entries/:entryId',
    authenticate,
    authorizeAny(...COMPLIANCE_PAGE_KEYS),
    validate({ params: EntryParamSchema }),
    asyncHandler(getComplianceEntry),
  );
  router.post(
    '/:id/entries',
    authenticate,
    authorizeAny(...COMPLIANCE_PAGE_KEYS),
    validate({ body: CreateComplianceEntrySchema, params: FolderParamSchema }),
    asyncHandler(createComplianceEntry),
  );
  // The multipart part comes first, so its text fields are the body the schema reads.
  router.post(
    '/:id/entries/import',
    authenticate,
    authorizeAny(...COMPLIANCE_PAGE_KEYS),
    multipartUpload(COMPLIANCE_IMPORT_MAX_MB),
    validate({ body: ImportComplianceEntriesSchema, params: FolderParamSchema }),
    asyncHandler(importComplianceEntries),
  );
  router.patch(
    '/:id/entries/:entryId',
    authenticate,
    authorizeAny(...COMPLIANCE_PAGE_KEYS),
    validate({ body: UpdateComplianceEntrySchema, params: EntryParamSchema }),
    asyncHandler(updateComplianceEntry),
  );
  router.delete(
    '/:id/entries/:entryId',
    authenticate,
    authorize(COMPLIANCE_MANAGE_KEY),
    validate({ query: ComplianceVersionQuerySchema, params: EntryParamSchema }),
    asyncHandler(deleteComplianceEntry),
  );
  return router;
};
