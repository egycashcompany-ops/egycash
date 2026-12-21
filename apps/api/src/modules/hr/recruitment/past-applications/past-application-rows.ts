// The old applicants' sheet, from cells to records. PURE — no file, no database.
//
// A word is read as a decision only when it is one the sheet is known to use («لائق», «لا مانع»,
// «ناجح», «مرفوض», «راسب»), spelled the several ways it is spelled there. Anything else is kept as
// typed and reported, never guessed: a wrong «rejected» follows a person around.
import { createHash } from 'node:crypto';
import {
  PAST_APPLICATION_PHASES,
  foldSheetHeader,
  type PastApplicationOutcome,
  type PastApplicationPhase,
  type PastApplicationPhaseDto,
  type PastApplicationPhaseResult,
} from '@ecms/contracts';
import { normalizeArabic } from '../../shared/arabic';
import { nameKey, nameLookupKey } from './name-key';

export type PastSheetRole =
  'fullName' | 'jobTitle' | 'site' | PastApplicationPhase | 'hiring' | 'armament' | 'notes';

/** Each column by its headers. The first of each is the file's own wording. */
const HEADERS: Record<PastSheetRole, readonly string[]> = {
  fullName: ['الإسم', 'اسم المرشح', 'اسم المتقدم'],
  jobTitle: ['الوظيفة'],
  site: ['الموقع', 'الفرع'],
  firstInterview: ['المقابلة الأولية'],
  faceInterview: ['موقف المواجهه', 'المواجهة'],
  securityCheck: ['موقف الأمنى', 'الموقف الأمنى'],
  drivingTest: ['موقف السواقة', 'موقف القيادة'],
  medicalCheck: ['الموقف الطبى', 'موقف الطبى'],
  hiring: ['موقف التعيين'],
  armament: ['التسليح'],
  notes: ['ملاحظات', 'الملاحظات'],
};

const ROLE_OF_HEADER = new Map<string, PastSheetRole>(
  (Object.keys(HEADERS) as PastSheetRole[]).flatMap((role) =>
    HEADERS[role].map((header) => [foldSheetHeader(header), role] as const),
  ),
);

export const roleOfHeader = (text: string): PastSheetRole | null =>
  ROLE_OF_HEADER.get(foldSheetHeader(text)) ?? null;

/** Folded and with no spaces or hamza: «لأئق», «لا ئق» and «لائق» are one word. */
const fold = (text: string): string => normalizeArabic(text).replace(/[\sء]/g, '');
const foldAll = (words: readonly string[]): Set<string> => new Set(words.map(fold));

const PASSED = foldAll(['لائق', 'لأئق', 'لا مانع', 'ناجح', 'مقبول', 'اجتاز']);
const REJECTED = foldAll(['مرفوض', 'راسب', 'غير لائق', 'رفض']);
const HIRED = foldAll(['تم التعيين', 'تم للتعيين', 'تم العيين', 'تم التعين']);
const READY = foldAll(['جاهز للتعيين']);

export const phaseResult = (text: string): PastApplicationPhaseResult => {
  const word = fold(text);
  if (PASSED.has(word)) return 'passed';
  if (REJECTED.has(word)) return 'rejected';
  return 'other';
};

/** One line of the sheet, as read. */
export interface PastSheetLine {
  row: number;
  values: Partial<Record<PastSheetRole, string>>;
}

export interface PastApplicationRecord {
  /** 24 hex characters, the same for the same line of the same sheet every time it is uploaded. */
  id: string;
  contentHash: string;
  row: number;
  fullName: string;
  nameKey: string;
  nameLookupKey: string;
  jobTitle: string | null;
  site: string | null;
  phases: PastApplicationPhaseDto[];
  outcome: PastApplicationOutcome;
  rejectedAt: PastApplicationPhase | null;
  hiringText: string | null;
  armamentText: string | null;
  notes: string | null;
}

export interface PastApplicationRows {
  records: PastApplicationRecord[];
  repeatedLines: number;
  namelessLines: number;
}

const sha = (value: string): string => createHash('sha256').update(value).digest('hex');

/** A hiring result is the later word, so it decides over a phase that had said no before it. */
const outcomeOf = (
  hiring: string | null,
  rejectedAt: PastApplicationPhase | null,
): PastApplicationOutcome => {
  const word = hiring === null ? '' : fold(hiring);
  if (HIRED.has(word)) return 'hired';
  if (READY.has(word)) return 'readyToHire';
  return rejectedAt === null ? 'notHired' : 'rejected';
};

export const buildRecords = (lines: readonly PastSheetLine[]): PastApplicationRows => {
  const records: PastApplicationRecord[] = [];
  const seenContent = new Set<string>();
  const perIdentity = new Map<string, number>();
  let repeatedLines = 0;
  let namelessLines = 0;

  for (const { row, values } of lines) {
    const cell = (role: PastSheetRole): string | null => {
      const text = (values[role] ?? '').replace(/\s+/gu, ' ').trim();
      return text === '' ? null : text;
    };
    const fullName = cell('fullName');
    const key = fullName === null ? '' : nameKey(fullName);
    if (fullName === null || key === '') {
      namelessLines += 1;
      continue;
    }
    const phases = PAST_APPLICATION_PHASES.flatMap((phase) => {
      const text = cell(phase);
      return text === null ? [] : [{ phase, result: phaseResult(text), text }];
    });
    const rejectedAt = phases.find((p) => p.result === 'rejected')?.phase ?? null;
    const hiringText = cell('hiring');
    const content = {
      fullName,
      jobTitle: cell('jobTitle'),
      site: cell('site'),
      phases,
      outcome: outcomeOf(hiringText, rejectedAt),
      rejectedAt,
      hiringText,
      armamentText: cell('armament'),
      notes: cell('notes'),
    };
    const contentHash = sha(JSON.stringify(content));
    if (seenContent.has(contentHash)) {
      repeatedLines += 1;
      continue;
    }
    seenContent.add(contentHash);
    // The sheet has no number of its own, so a line is named by who, for what and where, and by
    // which of them it is when the same name applied for the same job at the same site twice.
    const identity = JSON.stringify([key, fold(content.jobTitle ?? ''), fold(content.site ?? '')]);
    const nth = perIdentity.get(identity) ?? 0;
    perIdentity.set(identity, nth + 1);
    records.push({
      id: sha(`${identity}#${String(nth)}`).slice(0, 24),
      contentHash,
      row,
      nameKey: key,
      nameLookupKey: nameLookupKey(fullName),
      ...content,
    });
  }
  return { records, repeatedLines, namelessLines };
};
