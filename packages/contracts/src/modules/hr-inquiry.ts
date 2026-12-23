// HR — «استعلام عن أشخاص»: one search over everybody HR has a record of, and one person's whole story.
// Nothing here changes a record; the notes readers write about a person are kept beside it.
//
// Three groups, each still behind the key that has always opened it: applicants and the people who
// applied before ECMS (`applicant.view`), employees (`employee.view`). `inquiry.view` opens the page
// and adds nothing to what its holder may already read.
import { z } from 'zod';
import { integer, utf16Max, zod3Number } from '../common/zod-compat.js';
import { PaginationQuerySchema, type LocalizedString } from '../common/index.js';
import { type ApplicantDto, type ApplicantStatus } from './hr-recruitment.js';
import { type EmployeeDto, type EmployeeStatus } from './hr-employee.js';
import {
  PAST_APPLICATION_OUTCOMES,
  type ApplicationStageDto,
  type PastApplicationDto,
  type PastApplicationOutcome,
  type PastApplicationPhase,
} from './hr-past-applications.js';
import { APPLICANT_STATUSES } from './hr-recruitment.js';

export const INQUIRY_GROUPS = ['applicants', 'employees', 'past'] as const;
export const InquiryGroupSchema = z.enum(INQUIRY_GROUPS);
export type InquiryGroup = z.infer<typeof InquiryGroupSchema>;

export const INQUIRY_EMPLOYEE_STATES = ['employed', 'exited'] as const;

/** What a group splits into. The same words the group's own page uses. */
export const INQUIRY_STATES = {
  applicants: APPLICANT_STATUSES,
  employees: INQUIRY_EMPLOYEE_STATES,
  past: PAST_APPLICATION_OUTCOMES,
} as const satisfies Record<InquiryGroup, readonly string[]>;

const search = z.string().check(utf16Max(100)).optional();

export const InquirySummaryQuerySchema = z.object({ search }).strict();
export type InquirySummaryQuery = z.infer<typeof InquirySummaryQuerySchema>;

export const ListInquiryQuerySchema = PaginationQuerySchema.pick({ page: true, pageSize: true })
  .extend({ search, group: InquiryGroupSchema.optional(), state: z.string().optional() })
  .strict()
  .refine(
    ({ group, state }) =>
      state === undefined ||
      (group !== undefined && (INQUIRY_STATES[group] as readonly string[]).includes(state)),
    { path: ['state'], message: 'not a state of this group' },
  );
export type ListInquiryQuery = z.infer<typeof ListInquiryQuerySchema>;

export const InquiryPersonParamSchema = z
  .object({ group: InquiryGroupSchema, id: z.string().regex(/^[0-9a-f]{24}$/i) })
  .strict();
export type InquiryPersonParam = z.infer<typeof InquiryPersonParamSchema>;

/** A note about the person behind a record: free text, no other field. */
export const INQUIRY_NOTE_MAX = 2000;
const noteText = z.string().trim().min(1).check(utf16Max(INQUIRY_NOTE_MAX));
export const CreateInquiryNoteSchema = z.object({ text: noteText }).strict();
export type CreateInquiryNote = z.infer<typeof CreateInquiryNoteSchema>;
export const UpdateInquiryNoteSchema = z
  .object({ text: noteText, version: zod3Number().check(integer()).min(0) })
  .strict();
export type UpdateInquiryNote = z.infer<typeof UpdateInquiryNoteSchema>;
export const InquiryNoteParamSchema = z
  .object({ noteId: z.string().regex(/^[0-9a-f]{24}$/i) })
  .strict();
export type InquiryNoteParam = z.infer<typeof InquiryNoteParamSchema>;

export interface InquiryNoteDto {
  id: string;
  text: string;
  /** Who wrote it, by their name today; null when their account is gone. */
  by: LocalizedString | null;
  at: string;
  /** When its text was last changed; null when it never was. */
  editedAt: string | null;
  /** The reader wrote it: only its writer changes or deletes a note. */
  mine: boolean;
  version: number;
}

/** How many notes a row of the list carries; the person's page has them all. */
export const INQUIRY_ROW_NOTES = 3;

export interface InquiryGroupCountDto {
  total: number;
  /** One number per state of the group (`INQUIRY_STATES`). */
  states: Record<string, number>;
}

/** Null for a group the reader holds no key to. With a search, the counts are of what it finds. */
export type InquirySummaryDto = Record<InquiryGroup, InquiryGroupCountDto | null> & {
  /** The rows of the list with no group picked: somebody hired is one, not an applicant as well. */
  all: number;
};

/**
 * Where a person's photo is: on their employee profile, or the portrait on their application. The
 * file id is its version. Each is served by its own guarded route.
 */
export type InquiryPhotoDto =
  | { from: 'employee'; employeeId: string; fileId: string }
  | { from: 'application'; fileId: string };

interface InquiryRowBase {
  id: string;
  name: LocalizedString;
  job: LocalizedString | null;
  branch: LocalizedString | null;
  /** Null when nobody filed one, or the reader may not see it. */
  photo: InquiryPhotoDto | null;
}
export type InquiryRowDto =
  | (InquiryRowBase & {
      group: 'applicants';
      code: string;
      status: ApplicantStatus;
      /**
       * The stage they are at, or the one that ended it. Of two checks open side by side, the first.
       * Null when nothing has been opened.
       */
      stage: ApplicationStageDto | null;
    })
  | (InquiryRowBase & { group: 'employees'; code: string; status: EmployeeStatus })
  | (InquiryRowBase & {
      group: 'past';
      outcome: PastApplicationOutcome;
      rejectedAt: PastApplicationPhase | null;
    });

/** A row of the list, with the notes on the person behind it: how many, and the newest of them. */
export type InquiryListRowDto = InquiryRowDto & {
  notes: { count: number; latest: InquiryNoteDto[] };
};

/**
 * `declined`: the person refused the offer. `closed`: it ended with no decision on them —
 * cancelled, or an offer taken back.
 */
export const INQUIRY_STEP_RESULTS = ['passed', 'rejected', 'open', 'declined', 'closed'] as const;
export type InquiryStepResult = (typeof INQUIRY_STEP_RESULTS)[number];

/** One hiring phase of one application. What nobody recorded is null. */
export interface InquiryStepDto {
  id: string;
  stage: ApplicationStageDto;
  result: InquiryStepResult;
  /** When it was decided; null while it is open. */
  at: string | null;
  by: LocalizedString | null;
  reason: string | null;
}

export interface InquiryApplicationDto {
  applicant: ApplicantDto;
  steps: InquiryStepDto[];
  /** Where they stand, as the list says it. */
  stage: ApplicationStageDto | null;
  /** Why it ended, when and by whom; null while it is running. */
  ending: {
    reason: string | null;
    by: LocalizedString | null;
    at: string | null;
  } | null;
}

/**
 * Everything held on one person. Records are joined ONLY where the data says so: an employee made
 * from an application, the same national ID, or an old record HR confirmed. A record out of the
 * reader's reach is not in it.
 */
export interface InquiryPersonDto {
  photo: InquiryPhotoDto | null;
  employees: EmployeeDto[];
  /** Newest first. */
  applications: InquiryApplicationDto[];
  past: PastApplicationDto[];
  /** Old records carrying the same name that nobody has confirmed. Counted, never joined. */
  unconfirmedPast: number;
  /** What readers wrote about them, on any of these records. Newest first. */
  notes: InquiryNoteDto[];
}
