// What an attendance export is CALLED once it is on somebody's disk.
//
// Its own module because three screens save the same kind of file — the daily sheet, an employee's
// month in HR, and an employee's own page — and a folder of them is only readable if they agree on
// the rule. It is pure, so `export-name.spec.ts` can hold it to the owner's wording.
import type { Locale, OrgUnitOptionDto } from '@ecms/contracts';

/**
 * WHAT THE SAVED FILE IS CALLED — the owner's rule: `attendance-2026-11-18.csv`, a range as
 * `attendance-2026-11-01_2026-11-18.csv`, and a name appended to say WHICH slice of the company it
 * is: the branch when the file holds exactly one — by the page's filter or the command bar's
 * branch — or the employee's code on their own page.
 *
 * It is built on the CLIENT because the client is what knows which branch the reader picked and in
 * which language they are reading; the server's `Content-Disposition` names the dates alone as a
 * fallback. Exported, and pure, so the naming rule is a test rather than a claim.
 *
 * `label` is reduced to what a file system accepts everywhere: separators, the characters Windows
 * refuses, and runs of whitespace all become single hyphens. Arabic letters are KEPT — the
 * branches are named in Arabic, and «attendance-2026-11-18-المهندسين.csv» is exactly what makes a
 * folder of these files readable at a glance.
 */
export const exportFileName = (from: string, to: string, label?: string | undefined): string =>
  `${exportBaseName(from, to, label)}.csv`;

/** The same name without its ending: what the browser offers when a report is saved as a PDF. */
export const exportBaseName = (from: string, to: string, label?: string | undefined): string => {
  const span = from === to ? from : `${from}_${to}`;
  const suffix =
    label === undefined || label === ''
      ? ''
      : `-${label
          .replace(/[\\/:*?"<>|]/g, ' ')
          .trim()
          .replace(/\s+/g, '-')}`;
  return `attendance-${span}${suffix}`;
};

/**
 * The branches the daily file holds: the page's filter, or the branch the server says it narrowed
 * the file to. That is the command bar's choice only where this reader's export reaches it, which
 * the server alone knows. A filter that leaves the narrowed branch out stays the name: it is what
 * the reader asked for, and the file is empty.
 */
export const exportedBranches = (
  filtered: readonly string[],
  /** `X-Active-Branch` on the export's answer; `null` when the server narrowed it to no branch. */
  narrowedTo: string | null,
): readonly string[] =>
  narrowedTo === null || (filtered.length > 0 && !filtered.includes(narrowedTo))
    ? filtered
    : [narrowedTo];

/** The branch's name when the file holds exactly one — what it is named after. */
export const soleBranchName = (
  branchIds: readonly string[],
  branches: readonly OrgUnitOptionDto[] | undefined,
  locale: Locale,
): string | undefined =>
  branchIds.length === 1
    ? branches?.find((branch) => branch.id === branchIds[0])?.name[locale]
    : undefined;
