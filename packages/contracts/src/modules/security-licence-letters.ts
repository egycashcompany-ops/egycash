// The professional-licence packet's four letters — «أوراق ترخيص مزاولة المهنة» (SEC-2a).
//
// The owner supplied four Word files. They are ONE workflow and very nearly one document: each
// prints the same four facts per person — الاسم، الرقم القومى، العنوان، الوظيفة — under a different
// letterhead, to a different addressee. Nothing new is collected to produce any of them, which is
// why this slice could be built before the licence entity it will eventually hang off
// (security-module-design §4, delivery plan §3).
//
// WHAT THE FOUR ARE, and who writes to whom:
//
//   1. `companyRequest`       EGYCASH → the police station chief. Many people on one letter.
//   2. `companyRequestSigned` the same letter for ONE person, with the company's two signature
//                             blocks. Document 1 IS document 2 with more rows (design §4
//                             consequence 2) — one template, two row sets, not two code paths.
//   3. `stationReferral`      the station → the National Security sector director.
//   4. `criminalRecordCheck`  the station → Giza investigations / the criminal registry.
//
// **3 and 4 are the police station's letters, prepared by us.** That is how the packet works
// today; it is written down here so nobody later "fixes" them as a mistake (design §4
// consequence 4).
//
// THE NATIONAL ID IS PRINTED IN FULL. It has to be — the police are being asked to check a
// specific person — and that makes generating a letter a reading of fourteen digits for everybody
// it names. The route therefore demands `securityEmployee.viewSensitive` ON TOP of the letter's
// own grant, chained the way `/operations/crew-board/attendance` chains HR's `attendance.view`:
// a letter must not become the way to read a national ID without the grant that gates the column.
import { z } from 'zod';
import { PaginationQuerySchema, objectId } from '../common/index.js';

/** The four, in the order the packet is assembled. */
export const SECURITY_LICENCE_LETTER_KINDS = [
  'companyRequest',
  'companyRequestSigned',
  'stationReferral',
  'criminalRecordCheck',
] as const;
export const SecurityLicenceLetterKindSchema = z.enum(SECURITY_LICENCE_LETTER_KINDS);
export type SecurityLicenceLetterKind = z.infer<typeof SecurityLicenceLetterKindSchema>;

/**
 * The letters that name exactly ONE person.
 *
 * Document 1 is the batch sheet — the owner's own has nine ruled lines. The other three print one
 * row and then somebody's signature under it, so a second row would be a second person signed for
 * by the first one's letter.
 */
export const SINGLE_PERSON_LETTER_KINDS = [
  'companyRequestSigned',
  'stationReferral',
  'criminalRecordCheck',
] as const satisfies readonly SecurityLicenceLetterKind[];

export const isSinglePersonLetter = (kind: SecurityLicenceLetterKind): boolean =>
  (SINGLE_PERSON_LETTER_KINDS as readonly string[]).includes(kind);

/**
 * The Files category every generated letter is stored under, as contracts store theirs
 * (`CONTRACT_DOCUMENTS_FILE_CATEGORY`). One category for the packet, not one per letter: they are
 * the same kind of paper and are retained for the same reason.
 */
export const SECURITY_LICENCE_DOCUMENTS_FILE_CATEGORY = 'security-licence-documents';

/**
 * How many people one batch letter may name.
 *
 * The owner's sheet has nine ruled lines, which is a page's worth rather than a rule — a tenth
 * guard is not a different kind of request. The generated letter grows its table and breaks the
 * page, so the cap is only here to keep one request from printing a book.
 */
export const SECURITY_LICENCE_LETTER_MAX_ROWS = 50;

/**
 * One person as a letter's row prints them: «م» and the four facts, and nothing else.
 *
 * Every one of them is NULLABLE except the name, and that is deliberate: a letter is generated
 * from whatever HR holds, and a guard whose address was never entered must still be askable about.
 * The template prints a dotted line where a fact is missing, the way the owner's blank papers do,
 * rather than an empty cell that reads as a mistake — and the response says which rows are
 * incomplete so a clerk can fix them before taking the letter to the station.
 */
export interface SecurityLicenceLetterRowDto {
  /** «م» — the row's number on the letter, from 1, in the order the rows print. */
  seq: number;
  employeeId: string;
  /** The HR code. Not printed on the letter — it is how a clerk finds the row again. */
  code: string;
  fullNameAr: string;
  nationalId: string | null;
  address: string | null;
  jobTitleAr: string | null;
}

/** Which of a row's printed facts HR has nothing on file for. */
export const SECURITY_LICENCE_LETTER_FACTS = ['nationalId', 'address', 'jobTitleAr'] as const;
export type SecurityLicenceLetterFact = (typeof SECURITY_LICENCE_LETTER_FACTS)[number];

export interface SecurityLicenceLetterDto {
  id: string;
  kind: SecurityLicenceLetterKind;
  rows: SecurityLicenceLetterRowDto[];
  /**
   * The stored PDF, or null when the PDF driver is off (dev and CI have no chromium). The print
   * view is then the export path, exactly as a contract's is — see `contract-pdf.ts`.
   */
  fileId: string | null;
  /** The facts missing from this letter, by row — `[]` when every row is complete. */
  incomplete: { employeeId: string; missing: SecurityLicenceLetterFact[] }[];
  generatedAt: string;
  generatedBy: string | null;
  version: number;
}

export const GenerateSecurityLicenceLetterSchema = z
  .object({
    kind: SecurityLicenceLetterKindSchema,
    /**
     * Whom the letter is for, in the order they print. The order is the CALLER'S: «م» on the
     * owner's sheet is the order the clerk listed them, not an order we invent.
     */
    employeeIds: z.array(objectId()).min(1).max(SECURITY_LICENCE_LETTER_MAX_ROWS),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (isSinglePersonLetter(value.kind) && value.employeeIds.length !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['employeeIds'],
        message: `the ${value.kind} letter names exactly one person`,
      });
    }
    if (new Set(value.employeeIds).size !== value.employeeIds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['employeeIds'],
        // Twice on one letter is two rows asking the station about the same man.
        message: 'the same person twice on one letter',
      });
    }
  });
export type GenerateSecurityLicenceLetter = z.infer<typeof GenerateSecurityLicenceLetterSchema>;

export const ListSecurityLicenceLettersQuerySchema = PaginationQuerySchema.extend({
  kind: SecurityLicenceLetterKindSchema.optional(),
  /** Every letter that names this person — a batch letter is reachable from all nine. */
  employeeId: objectId().optional(),
}).strict();
export type ListSecurityLicenceLettersQuery = z.infer<typeof ListSecurityLicenceLettersQuerySchema>;

export const SecurityLicenceLetterIdParamSchema = z.object({ id: objectId() }).strict();
