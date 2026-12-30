// The licence import — what the screen sends and what it gets back.
//
// Both licence registers are filled from the ministry's own Word sheets, and the button that does
// it is on both pages (design `docs/12-planning/security-licence-import-design.md`). The shapes
// here are shared by the two: the steps are identical and only the register differs.
//
// TWO CALLS WITH ONE BODY. The sheets are posted once as a PREVIEW, which writes nothing and
// reports exactly what it would write, and once again to APPLY, with the same files and the
// operator's answers for the rows the matcher could not settle. Nothing is held on the server
// between them, so the run cannot differ from the preview that was agreed to.
//
// THIS DTO NAMES PEOPLE, AND THE WRITTEN REPORT DOES NOT. `licence-import/run.ts` keeps its report
// file nameless on purpose — it identifies a row by its position and, where it helps, an employee
// code, because that file is a thing people pass around. This is a different object with a
// different life: it is the answer to the person who just uploaded the sheet, who is holding it and
// reading the names off it, and it is never written anywhere. Without the names the screen cannot
// ask «is this the same man?», which is the one question only a person can answer.
import { z } from 'zod';
import { integer, zod3Number } from '../common/zod-compat.js';

/** Which register the sheets are for — the page the operator is standing on. */
export const LICENCE_IMPORT_REGISTERS = ['weapon', 'practice'] as const;
export const LicenceImportRegisterSchema = z.enum(LICENCE_IMPORT_REGISTERS);
export type LicenceImportRegister = z.infer<typeof LicenceImportRegisterSchema>;

/**
 * The sheets, held in memory and never spooled to disk.
 *
 * A set is eleven files and the largest the owner has sent is under two megabytes, so the cap is
 * against a mistake rather than a size. It is per file, as multer counts it.
 */
export const LICENCE_IMPORT_MAX_MB = 20;
export const LICENCE_IMPORT_MAX_FILES = 24;

/**
 * One row the operator resolved by hand, as the screen sends it.
 *
 * `at` is the row's POSITION in the rows the upload read, which is what the preview returned
 * against it. The same files are posted again, so the position still names the same row.
 */
export const LicenceImportDecisionSchema = z
  .object({ at: zod3Number().check(integer()).min(0), code: z.string().min(1) })
  .strict();
export type LicenceImportDecisionDto = z.infer<typeof LicenceImportDecisionSchema>;

/** A candidate for a row the matcher could not settle — somebody a person might recognise. */
export interface LicenceImportCandidateDto {
  code: string;
  /** `personal.fullNameAr` as HR holds it, so the two spellings can be read side by side. */
  nameAr: string;
  /** The branch the employee is in, named — the strongest corroboration a reader has. */
  branchAr: string | null;
}

/** Why a row is waiting for a person. */
export const LICENCE_IMPORT_HOLDS = [
  /** Nobody in the directory answers to the name, in any of the forms the matcher tries. */
  'unmatched',
  /** Several people answer to it and the row's branch does not single one out. */
  'ambiguous',
] as const;
export type LicenceImportHold = (typeof LICENCE_IMPORT_HOLDS)[number];

/**
 * A row the import will not write until somebody says who it is about.
 *
 * `candidates` is what the server found nearest, and it is a SUGGESTION and never a decision: the
 * matching rule that keeps a legal document off the wrong man is not loosened by this screen, so
 * the row is written only if a person ticks one of these.
 */
export interface LicenceImportHoldingRowDto {
  at: number;
  hold: LicenceImportHold;
  /** The name exactly as the sheet wrote it, elongations, branch word and all. */
  sheetName: string;
  /** The branch the row belongs to, as the sheet or its file name said. */
  sheetBranchAr: string | null;
  licenceNumber: string | null;
  /** `yyyy-mm-dd`, already read by `dates.ts`. */
  issuedAt: string | null;
  expiresAt: string | null;
  candidates: LicenceImportCandidateDto[];
}

/** A field where the register and the sheet disagree. Neither is written; a person decides. */
export interface LicenceImportConflictDto {
  at: number;
  field: string;
  stored: string;
  sheet: string;
}

/** A row the sheet repeats, and the row it repeats. Skipped after the first copy. */
export interface LicenceImportRepeatDto {
  at: number;
  repeats: number;
}

/** Why a file could not be read at all. A tuple, so the screen's labels can be checked against it. */
export const LICENCE_IMPORT_SHEET_REASONS = [
  /** Not a Word document — the zip has no `word/document.xml`. */
  'not-a-word-file',
  /** A Word document with no licence table in it. */
  'no-tables',
] as const;
export type LicenceImportSheetReason = (typeof LICENCE_IMPORT_SHEET_REASONS)[number];

/** A file that could not be read at all, and why. */
export interface LicenceImportUnreadableSheetDto {
  name: string;
  reason: LicenceImportSheetReason;
}

/** A row read, with a cell that would not parse. The row is still imported without it. */
export interface LicenceImportUnreadableCellDto {
  at: number;
  cells: string[];
}

/** Why a decision a person made was not used. A tuple, for the same reason as the one above. */
export const LICENCE_IMPORT_REFUSALS = [
  /** No employee holds the code the decision names. */
  'unknown-code',
  /** The row's holder was already known, so a decision about it would override the matcher. */
  'row-already-matched',
  /** The position the decision names is past the end of the rows the upload read. */
  'no-such-row',
  /** Two decisions name the same row. Neither is used. */
  'repeated-decision',
] as const;
export type LicenceImportRefusal = (typeof LICENCE_IMPORT_REFUSALS)[number];

/**
 * What a run says about itself — the same shape for a preview and for the real thing, so a preview
 * can never be reassuring about something the run would do differently.
 */
export interface LicenceImportReportDto {
  mode: 'preview' | 'applied';
  register: LicenceImportRegister;
  counts: {
    /** Rows the sheets held. A blank row and a repeated header are not rows. */
    rowsRead: number;
    /** Rows whose holder is known — by the name, or by a decision a person made. */
    matched: number;
    /** Of `matched`, the rows a person resolved because the matcher could not. */
    byDecision: number;
    /** Rows the sheets say twice: reported, and skipped after the first copy. */
    repeated: number;
    /**
     * Rows about a holder an earlier row already covered, FOLDED INTO IT so the two become the one
     * licence they describe. Not `repeated`: a repeat says nothing new, a folded row each carries
     * something the other lacked — and where the two disagree, the field lands in `conflicts`.
     */
    merged: number;
    /** Rows whose register row existed and had blanks this filled. */
    filled: number;
    /** Rows the holder had no row for, so one was opened. */
    created: number;
    /** The register already said everything the sheet says. A second run lands here. */
    alreadyRight: number;
    /** Waiting for a person — the two kinds, counted apart. */
    ambiguous: number;
    unmatched: number;
    /** A cell where the sheet's heading landed instead of a name. */
    noName: number;
    conflicts: number;
    unreadableCells: number;
  };
  /** Every row waiting for a person, with what the server found nearest. */
  holding: LicenceImportHoldingRowDto[];
  conflicts: LicenceImportConflictDto[];
  repeats: LicenceImportRepeatDto[];
  unreadableCells: LicenceImportUnreadableCellDto[];
  unreadableSheets: LicenceImportUnreadableSheetDto[];
  /** Decisions the server would not use, and why — a typo must not become a licence. */
  refusedDecisions: {
    at: number;
    code: string;
    reason: LicenceImportRefusal;
  }[];
}
