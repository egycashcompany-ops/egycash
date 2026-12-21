// HR / Recruitment — past applications: the people who applied before ECMS, kept from the
// company's own Excel sheet, and what HR is told when somebody applies again.
//
// THE SHEET NAMES NOBODY FOR CERTAIN. It has a name, a job, a site and the result of each phase —
// no national ID, no phone, no date (whoever uploads it may type the day its people were examined).
// So a row of it found by name is always a POSSIBLE match, and
// becomes a certain one only when a person confirms it. Two ECMS applications carrying the same
// national ID are certain without anybody saying so.
import { z } from 'zod';
import { firstCheckedOption, utf16Max, validBeforeTransform } from '../common/zod-compat.js';
import {
  PaginationQuerySchema,
  listQuery,
  objectId,
  type LocalizedString,
} from '../common/index.js';
import { type ApplicantStatus } from './hr-recruitment.js';
import { type RecruitmentStageKind } from './hr-recruitment-workflow.js';

/** The phases the old sheet records, in the order the company runs them. */
export const PAST_APPLICATION_PHASES = [
  'firstInterview',
  'faceInterview',
  'securityCheck',
  'drivingTest',
  'medicalCheck',
] as const;
export const PastApplicationPhaseSchema = z.enum(PAST_APPLICATION_PHASES);
export type PastApplicationPhase = z.infer<typeof PastApplicationPhaseSchema>;

/** `other` keeps a word nobody recognised, shown as typed and never guessed into a decision. */
export const PAST_APPLICATION_PHASE_RESULTS = ['passed', 'rejected', 'other'] as const;
export type PastApplicationPhaseResult = (typeof PAST_APPLICATION_PHASE_RESULTS)[number];

/** How the old application ended. `notHired`: nothing rejected them and nothing hired them. */
export const PAST_APPLICATION_OUTCOMES = ['rejected', 'hired', 'readyToHire', 'notHired'] as const;
export const PastApplicationOutcomeSchema = z.enum(PAST_APPLICATION_OUTCOMES);
export type PastApplicationOutcome = z.infer<typeof PastApplicationOutcomeSchema>;

export interface PastApplicationPhaseDto {
  phase: PastApplicationPhase;
  result: PastApplicationPhaseResult;
  /** The cell as it was typed. */
  text: string;
}

export interface PastApplicationDto {
  id: string;
  fullName: string;
  jobTitle: string | null;
  site: string | null;
  phases: PastApplicationPhaseDto[];
  outcome: PastApplicationOutcome;
  /** The first phase that rejected them; kept even when they were hired in the end. */
  rejectedAt: PastApplicationPhase | null;
  /** «موقف التعيين» and «التسليح» as typed. */
  hiringText: string | null;
  armamentText: string | null;
  notes: string | null;
  /**
   * The day these people were examined, as typed by whoever uploaded the sheet — one date for the
   * whole file, since the sheet itself carries none. Null when nobody gave one.
   */
  examinedOn: string | null;
  /** The file the row came from, as it was named when uploaded. */
  fileName: string;
  importedAt: string;
}

/** A calendar day, `YYYY-MM-DD`, that exists and is not in the future. */
const PastDaySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((day) => {
    const date = new Date(`${day}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day);
  }, 'not a calendar day');

/** What is typed beside the file: the day the sheet's people were examined. */
export const PastApplicationsImportFormSchema = z
  .object({
    examinedOn: z
      .union([PastDaySchema, z.literal('')])
      .check(firstCheckedOption())
      .optional()
      .check(validBeforeTransform())
      .transform((day) => (day === undefined || day === '' ? null : day))
      .refine(
        (day) => day === null || day <= new Date().toISOString().slice(0, 10),
        'the examination cannot be in the future',
      ),
  })
  .strict();
export type PastApplicationsImportForm = z.output<typeof PastApplicationsImportFormSchema>;

export const ListPastApplicationsQuerySchema = PaginationQuerySchema.extend({
  search: z.string().check(utf16Max(200)).optional(),
  outcome: listQuery(PastApplicationOutcomeSchema),
  rejectedAt: listQuery(PastApplicationPhaseSchema),
  examinedFrom: PastDaySchema.optional(),
  examinedTo: PastDaySchema.optional(),
}).strict();
export type ListPastApplicationsQuery = z.infer<typeof ListPastApplicationsQuerySchema>;

// ── The upload ──────────────────────────────────────────────────────────────

export const PAST_APPLICATIONS_IMPORT_MAX_MB = 10;
export const PAST_APPLICATIONS_IMPORT_MAX_ROWS = 20_000;
/** The preview lists this many people already in ECMS; `matchesTotal` says how many there are. */
export const PAST_APPLICATIONS_PREVIEW_MATCHES = 500;

/** Where an ECMS application stands, or stood when it ended. */
export interface ApplicationStageDto {
  kind: RecruitmentStageKind;
  /** The interview round or the evaluation phase by name; null for a stage with only one form. */
  name: LocalizedString | null;
}

/** `fullName`: the whole name agrees. `firstNames`: one name is the start of the other. */
export const NAME_MATCHES = ['fullName', 'firstNames'] as const;
export type NameMatch = (typeof NAME_MATCHES)[number];

export interface PastApplicationsImportMatchDto {
  row: number;
  fullName: string;
  outcome: PastApplicationOutcome;
  rejectedAt: PastApplicationPhase | null;
  matchedBy: NameMatch;
  applicant: {
    /** null when the applicant is in a branch the reader may not open. */
    id: string | null;
    code: string;
    fullName: string;
    status: ApplicantStatus;
    stage: ApplicationStageDto | null;
    appliedAt: string;
  };
}

export interface PastApplicationsImportPreviewDto {
  fileName: string;
  sheetName: string;
  /** People the file holds, each repeated line counted once. */
  people: number;
  /** Lines written twice, word for word. */
  repeatedLines: number;
  /** Lines with results and no name; they are left out. */
  namelessLines: number;
  added: number;
  updated: number;
  unchanged: number;
  outcomes: Record<PastApplicationOutcome, number>;
  rejectedAt: Record<PastApplicationPhase, number>;
  /** Phase words nobody recognised, kept as typed. */
  unknownResults: { phase: PastApplicationPhase; text: string; count: number }[];
  /** Sites that are no branch in ECMS; those rows are listed to organization-wide readers only. */
  unknownSites: { site: string; count: number }[];
  matchesTotal: number;
  matches: PastApplicationsImportMatchDto[];
}

export interface PastApplicationsImportResultDto {
  people: number;
  added: number;
  updated: number;
  unchanged: number;
}

// ── Who applied before ──────────────────────────────────────────────────────

/**
 * Why two applications are said to be one person's. `nationalId` and `confirmed` are certain; the
 * rest are possible, and the screens say so.
 */
export const APPLICATION_MATCHES = ['nationalId', 'confirmed', 'phone', ...NAME_MATCHES] as const;
export type ApplicationMatch = (typeof APPLICATION_MATCHES)[number];

/** Another application in ECMS by the same person. */
export interface SystemApplicationDto {
  source: 'system';
  /** null when the reader may not open it. */
  applicantId: string | null;
  code: string;
  fullName: string;
  matchedBy: ApplicationMatch;
  certain: boolean;
  /** Filed before the application being looked at. */
  earlier: boolean;
  status: ApplicantStatus;
  /** The stage that ended it, or the one it is in. */
  stage: ApplicationStageDto | null;
  reason: string | null;
  /** The name of who decided it, when a person did. */
  decidedBy: LocalizedString | null;
  appliedAt: string;
  endedAt: string | null;
  position: string | null;
  branch: string | null;
}

/** An application from before ECMS, off the old sheet. */
export interface ImportedApplicationDto {
  source: 'imported';
  matchedBy: ApplicationMatch;
  certain: boolean;
  record: PastApplicationDto;
}

export type ApplicationHistoryItemDto = SystemApplicationDto | ImportedApplicationDto;

export interface ApplicationHistoryDto {
  items: ApplicationHistoryItemDto[];
}

/** The mark on a list row. Absent for an applicant with nothing before them. */
export interface ApplicationHistorySummaryDto {
  applicantId: string;
  /** Earlier applications, certain and possible. */
  count: number;
  certain: boolean;
  /**
   * How sure it is that one of them ended in a rejection; null when none did. Said apart from
   * `certain`, which may rest on another application: one known for certain to have been withdrawn
   * does not make a same-name rejection certain.
   */
  rejected: 'certain' | 'possible' | null;
}

export const ApplicationHistorySummaryQuerySchema = z
  .object({ applicantIds: listQuery(objectId(), 100) })
  .strict();
export type ApplicationHistorySummaryQuery = z.infer<typeof ApplicationHistorySummaryQuerySchema>;

/** HR's answer to «is this the same person?»; null takes the answer back. */
export const DecidePastApplicationSchema = z
  .object({
    applicantId: objectId(),
    samePerson: z.boolean().nullable(),
  })
  .strict();
export type DecidePastApplication = z.infer<typeof DecidePastApplicationSchema>;
