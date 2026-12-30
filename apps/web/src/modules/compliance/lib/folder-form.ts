// The folder form's pure rules, so a spec reaches them without a browser.
import {
  type ComplianceFolderDto,
  type ComplianceFolderTable,
  type CompliancePersonDto,
} from '@ecms/contracts';

/** The longest name a folder or a file takes (`ComplianceNameSchema`). */
export const COMPLIANCE_NAME_MAX = 150;

export interface FolderChanges {
  name?: string;
  viewerEmployeeIds?: string[];
  table?: ComplianceFolderTable | null;
}

/**
 * What an edit sends: the name when it changed, the list when it changed (order aside), whether the
 * folder opens on a table when that changed, or null when nothing did — the picture is its own call.
 */
export const folderChanges = (
  folder: Pick<ComplianceFolderDto, 'name' | 'viewers' | 'table'>,
  name: string,
  viewerEmployeeIds: readonly string[],
  table: ComplianceFolderTable | null,
): FolderChanges | null => {
  const changes: FolderChanges = {};
  if (table !== folder.table) changes.table = table;
  const trimmed = name.trim();
  if (trimmed !== folder.name) changes.name = trimmed;
  const before = folder.viewers.map((person) => person.employeeId).sort();
  const after = [...viewerEmployeeIds].sort();
  if (before.length !== after.length || before.some((id, i) => id !== after[i])) {
    changes.viewerEmployeeIds = [...viewerEmployeeIds];
  }
  return Object.keys(changes).length === 0 ? null : changes;
};

/** A file's own name without its extension — what a document is called when none is typed. */
export const baseNameOf = (fileName: string): string => {
  const dot = fileName.lastIndexOf('.');
  return (dot > 0 ? fileName.slice(0, dot) : fileName).trim();
};

/**
 * After a save refused because the folder was saved elsewhere: the person's own edits — measured
 * against the folder the form opened on — laid over the folder as it now is. A name they did not
 * touch takes the new one; people they added stay added and people they removed stay removed, and
 * every other change to the list is the other save's, kept. So is the table, unless they changed it.
 */
export const carryFolderEdits = (
  opened: Pick<ComplianceFolderDto, 'name' | 'viewers' | 'table'>,
  typed: {
    name: string;
    viewers: readonly CompliancePersonDto[];
    table: ComplianceFolderTable | null;
  },
  fresh: Pick<ComplianceFolderDto, 'name' | 'viewers' | 'table'>,
): { name: string; viewers: CompliancePersonDto[]; table: ComplianceFolderTable | null } => {
  const before = new Set(opened.viewers.map((person) => person.employeeId));
  const now = new Set(typed.viewers.map((person) => person.employeeId));
  const removed = new Set([...before].filter((id) => !now.has(id)));
  const added = typed.viewers.filter((person) => !before.has(person.employeeId));
  const kept = fresh.viewers.filter((person) => !removed.has(person.employeeId));
  const keptIds = new Set(kept.map((person) => person.employeeId));
  return {
    name: typed.name.trim() === opened.name ? fresh.name : typed.name,
    viewers: [...kept, ...added.filter((person) => !keptIds.has(person.employeeId))],
    table: typed.table === opened.table ? fresh.table : typed.table,
  };
};
