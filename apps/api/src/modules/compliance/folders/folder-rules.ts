// The folder's pure rules (design §3.1, §4.3), apart from any database so they can be tested alone.
import { ErrorCodes, type ComplianceFolderTable } from '@ecms/contracts';
import { AppError } from '../../../shared/errors';

/** Ids compared as the database spells them: lower-case hex. */
const canonical = (id: string): string => id.toLowerCase();

/** Who a new list adds and who it takes off, against the list as it stands. */
export const viewerChanges = (
  before: readonly string[],
  after: readonly string[],
): { added: string[]; removed: string[] } => {
  const was = new Set(before.map(canonical));
  const now = new Set(after.map(canonical));
  return {
    added: [...now].filter((id) => !was.has(id)),
    removed: [...was].filter((id) => !now.has(id)),
  };
};

/**
 * A folder's list, as strings. Tolerant of a missing list: a folder a boot did not finish moving
 * (`viewer-migration.ts`) has no `viewerEmployeeIds` yet, and lean reads apply no default — it reads
 * as shared with nobody until the next boot moves it, rather than failing the whole shelf.
 */
export const viewersOf = (folder: {
  viewerEmployeeIds?: readonly unknown[] | undefined;
}): string[] => (folder.viewerEmployeeIds ?? []).map(String);

/** The table a folder opens on; null for one that opens on its files. */
export const tableOf = (folder: {
  table?: ComplianceFolderTable | null | undefined;
}): ComplianceFolderTable | null => folder.table ?? null;

/**
 * May the caller see this folder? The responsible person sees every folder; anyone else only a
 * folder whose list names the employee their login belongs to. A login that is nobody's employee
 * (`null`) is on no list.
 */
export const mayReadFolder = (
  isManager: boolean,
  callerEmployeeId: string | null,
  viewerEmployeeIds: readonly string[],
): boolean =>
  isManager ||
  (callerEmployeeId !== null &&
    viewerEmployeeIds.map(canonical).includes(canonical(callerEmployeeId)));

/** 409 — another live folder already carries this name. */
export const folderNameTaken = (): AppError =>
  new AppError(ErrorCodes.COMPLIANCE_FOLDER_NAME_TAKEN, 409, 'another folder has this name', {
    details: [{ field: 'name', code: 'taken', message: 'another folder has this name' }],
  });

/** 422 — the list names people who may not be added to it, each named in a detail. */
export const viewersRefused = (ids: readonly string[]): AppError =>
  new AppError(
    ErrorCodes.COMPLIANCE_VIEWER_INVALID,
    422,
    'a folder is shared only with employees who work for the company',
    {
      details: ids.map((id) => ({ field: 'viewerEmployeeIds', code: 'notEligible', message: id })),
    },
  );
