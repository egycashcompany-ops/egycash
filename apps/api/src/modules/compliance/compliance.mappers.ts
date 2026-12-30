// Documents as the API answers them (design §3). Pure, so the shapes are tested without a database.
import {
  COMPLIANCE_LIST_FIELDS,
  type ComplianceDocumentDto,
  type ComplianceEntryDto,
  type ComplianceEntryOwnerDto,
  type ComplianceFolderDto,
  type CompliancePersonDto,
  type ComplianceSeenSummaryDto,
} from '@ecms/contracts';
import { type ComplianceDocumentDoc } from './documents/document.model';
import { type ComplianceFolderDoc } from './folders/folder.model';
import { tableOf, viewersOf } from './folders/folder-rules';
import { type ComplianceEntryDoc } from './negative-lists/entry.model';

/**
 * A folder for one caller. The list of who sees it goes to the responsible person only — a reader
 * is told the folder is theirs, never who else has it — and an employee whose record is gone is left
 * out rather than shown as an id. How many rows its table holds is theirs alone too: a reader is told
 * of their own rows, and never that there are others.
 */
export const toComplianceFolderDto = (
  doc: ComplianceFolderDoc,
  stats: { count: number; lastUploadedAt: Date } | undefined,
  people: ReadonlyMap<string, CompliancePersonDto> | null,
  rows: ReadonlyMap<string, number> | null,
): ComplianceFolderDto => ({
  id: String(doc._id),
  name: doc.name,
  hasCover: doc.cover !== null,
  coverVersion: doc.cover === null ? null : String(doc.cover.fileId),
  documentCount: stats?.count ?? 0,
  lastUploadedAt: stats === undefined ? null : stats.lastUploadedAt.toISOString(),
  table: tableOf(doc),
  tableRows: rows === null || tableOf(doc) === null ? null : (rows.get(String(doc._id)) ?? 0),
  viewers:
    people === null
      ? []
      : viewersOf(doc)
          .map((id) => people.get(id.toLowerCase()))
          .filter((person): person is CompliancePersonDto => person !== undefined),
  createdAt: doc.createdAt.toISOString(),
  updatedAt: doc.updatedAt.toISOString(),
  version: doc.__v,
});

export const toComplianceDocumentDto = (
  doc: ComplianceDocumentDoc,
  seen: ComplianceSeenSummaryDto | null,
): ComplianceDocumentDto => ({
  id: String(doc._id),
  folderId: String(doc.folderId),
  name: doc.name,
  fileName: doc.fileName,
  kind: doc.kind,
  mime: doc.mime,
  size: doc.size,
  uploadedAt: doc.uploadedAt.toISOString(),
  seen,
  version: doc.__v,
});

/**
 * A row of the negative lists for one caller. `owners` names who entered each, for the responsible
 * person; null for anyone else, whose rows are all their own.
 */
export const toComplianceEntryDto = (
  doc: ComplianceEntryDoc,
  owners: ReadonlyMap<string, ComplianceEntryOwnerDto> | null,
): ComplianceEntryDto => ({
  id: String(doc._id),
  folderId: String(doc.folderId),
  list: doc.list,
  values: Object.fromEntries(
    COMPLIANCE_LIST_FIELDS[doc.list].map((field) => [field, doc.values[field] ?? null]),
  ),
  owner:
    owners === null || doc.ownerEmployeeId === null
      ? null
      : (owners.get(String(doc.ownerEmployeeId).toLowerCase()) ?? null),
  createdAt: doc.createdAt.toISOString(),
  updatedAt: doc.updatedAt.toISOString(),
  version: doc.__v,
});
