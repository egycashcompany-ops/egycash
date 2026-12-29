// «Export to Excel» for the leavers check — WHAT IS ON SCREEN, not what the server holds.
//
// The owner asked for the export of the filtered view, and that is what this writes: the rows the
// page is showing, in the order it is showing them, with the same words in the same columns. An
// export that quietly widened to the whole fleet would disagree with the screen it came from, and
// the person reading the file would never know which of the two to believe.
//
// A real workbook through the shared writer (`shared/lib/xlsx-writer.ts`) — the house rule is that
// apps/web carries no spreadsheet library, and «Excel» on a button has to mean a workbook rather
// than a CSV with a misleading label.
import { type ItFpCheckDto, type ItFpLeaverRowDto, type ItFpRemovalDto, type Locale } from '@ecms/contracts';
import { withLatinFigures } from '../../../shared/lib/format';
import { buildXlsxBook, sheetName, type XlsxSheet } from '../../../shared/lib/xlsx-writer';
import { leaverBlockerText, leaverTagText, removalReasonText, removalStatusText } from '../components/fp-leavers';
import { selectable } from './fp-leaver-state';

type T = (key: string, params?: Record<string, string | number>) => string;

const day = (iso: string | null): string => (iso === null ? '' : iso.slice(0, 10));

const branchOf = (row: ItFpLeaverRowDto, locale: Locale): string =>
  row.branch.name === null ? row.serverName : row.branch.name[locale] || row.branch.name.en || row.branch.name.ar;

/** The matched rows — the leavers and the last-30-days section share their columns. */
const matchedSheet = (name: string, rows: readonly ItFpLeaverRowDto[], t: T, locale: Locale): XlsxSheet => ({
  name: sheetName(name),
  serialHeader: t('it.fp.lv.xlsx.serial'),
  header: [
    t('it.fp.lv.col.machineId'),
    t('it.fp.lv.col.nameOnMachine'),
    t('it.fp.lv.col.machine'),
    t('it.fp.lv.col.code'),
    t('it.fp.lv.col.nameInEcms'),
    t('it.fp.lv.col.branch'),
    t('it.fp.lv.col.exitDate'),
    t('it.fp.lv.col.daysSince'),
    t('it.fp.lv.col.exitType'),
    t('it.fp.lv.col.lastScan'),
    t('it.fp.lv.col.adminYesNo'),
    t('it.fp.lv.col.matchedBy'),
    t('it.fp.lv.col.flags'),
    t('it.fp.lv.col.blocked'),
    t('it.fp.lv.col.state'),
    t('it.fp.lv.col.reason'),
  ],
  rows: rows.map((r) => [
    r.personId,
    r.personName ?? '',
    r.machineName,
    r.employee?.code ?? '',
    r.employee?.name.ar ?? '',
    branchOf(r, locale),
    day(r.employee?.exitDate ?? null),
    r.employee?.daysSinceExit ?? '',
    r.employee?.exitType ?? '',
    day(r.lastScanOnMachineAt),
    r.admin ? t('common.yes') : t('common.no'),
    t(`it.fp.lv.by.${r.matchedBy ?? 'none'}`),
    leaverTagText(r, locale),
    leaverBlockerText(r, locale),
    removalStatusText(r.removal, locale, t),
    removalReasonText(r.removal, t),
  ]),
});

/** The unknowns: no employee to name, so the sheet carries the leads and the tags instead. */
const unknownSheet = (rows: readonly ItFpLeaverRowDto[], t: T, locale: Locale): XlsxSheet => ({
  name: sheetName(t('it.fp.lv.tab.unknown')),
  serialHeader: t('it.fp.lv.xlsx.serial'),
  header: [
    t('it.fp.lv.col.machineId'),
    t('it.fp.lv.col.nameOnMachine'),
    t('it.fp.lv.col.machine'),
    t('it.fp.lv.col.branch'),
    t('it.fp.lv.col.lastScan'),
    t('it.fp.lv.col.guess'),
    t('it.fp.lv.col.flags'),
    t('it.fp.lv.col.blocked'),
  ],
  rows: rows.map((r) => [
    r.personId,
    r.personName ?? '',
    r.machineName,
    branchOf(r, locale),
    day(r.lastScanOnMachineAt),
    r.nameGuesses.map((g) => `${g.code} ${g.name}`).join(' | '),
    leaverTagText(r, locale),
    leaverBlockerText(r, locale),
  ]),
});

/** The removals: who went, by whom, and whether their fingerprints are still held. */
const removalSheet = (removals: readonly ItFpRemovalDto[], t: T, locale: Locale): XlsxSheet => ({
  name: sheetName(t('it.fp.lv.tab.history')),
  serialHeader: t('it.fp.lv.xlsx.serial'),
  header: [
    t('it.fp.lv.col.machineId'),
    t('it.fp.lv.col.nameOnMachine'),
    t('it.fp.lv.col.machine'),
    t('it.fp.lv.col.code'),
    t('it.fp.lv.col.who'),
    t('it.fp.lv.col.when'),
    t('it.fp.lv.col.state'),
    t('it.fp.lv.col.reason'),
    t('it.fp.lv.col.backup'),
    t('it.fp.lv.col.restored'),
  ],
  rows: removals.map((r) => [
    r.userId,
    r.personName ?? '',
    r.machineName,
    r.employeeCode ?? '',
    r.source === 'auto' ? t('it.fp.lv.byAuto') : (r.requestedBy.name ?? ''),
    r.createdAt.slice(0, 16).replace('T', ' '),
    removalStatusText(r, locale, t),
    removalReasonText(r, t),
    r.backupAt === null ? t('common.no') : `${r.backupFingers ?? 0} · ${day(r.backupAt)}`,
    day(r.restoredAt ?? r.earlierRestores.at(-1)?.at ?? null),
  ]),
});

/**
 * The book: a summary of the figures, then one sheet per section that has rows in it.
 *
 * The summary comes first because the owner reads the file the way he reads the page — the counts,
 * then the people. The `checkedAt` on it is the moment the list was computed, not the moment the
 * file was saved, so two exports of the same check are the same document.
 */
const buildLeaversBook = (
  check: ItFpCheckDto,
  shown: readonly ItFpLeaverRowDto[],
  removals: readonly ItFpRemovalDto[],
  t: T,
  locale: Locale,
): Blob => {
  const leavers = shown.filter((r) => r.group === 'leaver');
  const recent = shown.filter((r) => r.group === 'recentExit');
  const unknown = shown.filter((r) => r.group === 'unknown');
  const summary: XlsxSheet = {
    name: sheetName(t('it.fp.lv.xlsx.summary')),
    serialHeader: t('it.fp.lv.xlsx.serial'),
    header: [t('it.fp.lv.xlsx.figure'), t('it.fp.lv.xlsx.value')],
    rows: [
      [t('it.fp.lv.xlsx.checkedAt'), check.checkedAt.slice(0, 16).replace('T', ' ')],
      [t('it.fp.lv.card.leavers'), leavers.length],
      [t('it.fp.lv.card.recent'), recent.length],
      [t('it.fp.lv.card.unknown'), unknown.length],
      [t('it.fp.lv.card.scanning'), shown.filter((r) => r.tags.includes('scanningNow')).length],
      [t('it.fp.lv.card.test'), shown.filter((r) => r.tags.includes('testEntry')).length],
      [t('it.fp.lv.xlsx.ready'), shown.filter((r) => r.group === 'leaver' && selectable(r, check.checkedAt)).length],
      [t('it.fp.lv.xlsx.blocked'), shown.filter((r) => r.blockers.length > 0).length],
      [
        t('it.fp.lv.col.matchedBy'),
        `${t('it.fp.lv.by.enrollment')}: ${shown.filter((r) => r.matchedBy === 'enrollment').length} · ${t('it.fp.lv.by.code')}: ${shown.filter((r) => r.matchedBy === 'code').length}`,
      ],
      [
        t('it.fp.lv.xlsx.auto'),
        check.policy.enabled ? (check.policy.dryRun ? t('it.fp.lv.auto.dry') : t('it.fp.lv.auto.on')) : t('it.fp.lv.auto.off'),
      ],
      ...check.exitYears.map((y) => [`${t('it.fp.lv.xlsx.exitYear')} ${y.year}`, y.count] as [string, number]),
    ],
  };
  return buildXlsxBook([
    summary,
    ...(leavers.length > 0 ? [matchedSheet(t('it.fp.lv.tab.leaver'), leavers, t, locale)] : []),
    ...(recent.length > 0 ? [matchedSheet(t('it.fp.lv.tab.recentExit'), recent, t, locale)] : []),
    ...(unknown.length > 0 ? [unknownSheet(unknown, t, locale)] : []),
    ...(removals.length > 0 ? [removalSheet(removals, t, locale)] : []),
  ]);
};

/**
 * The book, as the page saves it. A file is Latin for everyone, whoever downloads it, whatever
 * digits they chose for their screens («الأرقام»): it is built inside `withLatinFigures`.
 */
export const leaversBook = (
  check: ItFpCheckDto,
  shown: readonly ItFpLeaverRowDto[],
  removals: readonly ItFpRemovalDto[],
  t: T,
  locale: Locale,
): Blob => withLatinFigures(() => buildLeaversBook(check, shown, removals, t, locale));
