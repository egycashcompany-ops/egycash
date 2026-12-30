// What the module's writes leave in the audit trail (design §9): one row per act, under the folder
// or the file it touched. LITERAL entity pairs, so the realtime registry's scan can classify them.
// A person opening or downloading a file is NOT audited here — that is the access log's (§7), and
// a trail row per opening would bury the writes in reads.
import { type ComplianceEntryValues, type ComplianceList } from '@ecms/contracts';
import { auditService } from '../../platform/audit';
import { diffChanges } from '../../shared/utils/diff';

export const folderEntityRef = (id: string) => ({
  moduleId: 'compliance',
  entityType: 'folder',
  entityId: id,
});

export const documentEntityRef = (id: string) => ({
  moduleId: 'compliance',
  entityType: 'document',
  entityId: id,
});

export const listEntryEntityRef = (id: string) => ({
  moduleId: 'compliance',
  entityType: 'listEntry',
  entityId: id,
});

/** A folder's facts as the trail compares them: its name, who it is shown to, what it opens on. */
export interface FolderSnapshot {
  name: string;
  viewerEmployeeIds: string[];
  cover: string | null;
  table: string | null;
  /** On a deletion: how many rows of its table went with it. */
  rows?: number;
}

export const auditFolderCreated = async (id: string, after: FolderSnapshot): Promise<void> => {
  await auditService.record({
    entityRef: folderEntityRef(id),
    action: 'create',
    changes: diffChanges({}, { ...after }),
  });
};

export const auditFolderUpdated = async (
  id: string,
  before: FolderSnapshot,
  after: FolderSnapshot,
): Promise<void> => {
  const changes = diffChanges({ ...before }, { ...after });
  if (changes.length === 0) return;
  await auditService.record({ entityRef: folderEntityRef(id), action: 'update', changes });
};

export const auditFolderDeleted = async (id: string, before: FolderSnapshot): Promise<void> => {
  await auditService.record({
    entityRef: folderEntityRef(id),
    action: 'delete',
    changes: diffChanges({ ...before }, {}),
  });
};

export interface DocumentSnapshot {
  folderId: string;
  name: string;
  fileName: string;
  size: number;
}

export const auditDocumentCreated = async (id: string, after: DocumentSnapshot): Promise<void> => {
  await auditService.record({
    entityRef: documentEntityRef(id),
    action: 'create',
    changes: diffChanges({}, { ...after }),
  });
};

export const auditDocumentRenamed = async (
  id: string,
  before: string,
  after: string,
): Promise<void> => {
  if (before === after) return;
  await auditService.record({
    entityRef: documentEntityRef(id),
    action: 'update',
    changes: [{ field: 'name', old: before, new: after }],
  });
};

export const auditDocumentDeleted = async (id: string, before: DocumentSnapshot): Promise<void> => {
  await auditService.record({
    entityRef: documentEntityRef(id),
    action: 'delete',
    changes: diffChanges({ ...before }, {}),
  });
};

// ── The negative lists ──────────────────────────────────────────────────────
// A row written in the form is one trail row; an upload is one for the whole workbook, under its
// folder: thousands of rows at once would bury every other act of the day.

export interface EntrySnapshot extends ComplianceEntryValues {
  folderId: string;
  list: ComplianceList;
  ownerEmployeeId: string | null;
}

export const auditEntryCreated = async (id: string, after: EntrySnapshot): Promise<void> => {
  await auditService.record({
    entityRef: listEntryEntityRef(id),
    action: 'create',
    changes: diffChanges({}, { ...after }),
  });
};

export const auditEntryUpdated = async (
  id: string,
  before: EntrySnapshot,
  after: EntrySnapshot,
): Promise<void> => {
  const changes = diffChanges({ ...before }, { ...after });
  if (changes.length === 0) return;
  await auditService.record({ entityRef: listEntryEntityRef(id), action: 'update', changes });
};

export const auditEntryDeleted = async (id: string, before: EntrySnapshot): Promise<void> => {
  await auditService.record({
    entityRef: listEntryEntityRef(id),
    action: 'delete',
    changes: diffChanges({ ...before }, {}),
  });
};

export const auditEntriesUploaded = async (
  folderId: string,
  upload: {
    fileName: string;
    ownerEmployeeId: string | null;
    removeMissing: boolean;
    lists: { list: ComplianceList; added: number; updated: number; removed: number }[];
  },
): Promise<void> => {
  await auditService.record({
    entityRef: folderEntityRef(folderId),
    action: 'update',
    changes: [{ field: 'negativeLists', old: null, new: upload }],
  });
};
