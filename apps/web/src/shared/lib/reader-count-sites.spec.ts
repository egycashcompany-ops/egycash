// «الأرقام» — the counts, days and times a screen wrote raw, which now follow the reader (the
// owner's decision 2 and answer B of 8 December 2026): each site, word for word, so a site cannot
// slip back to `String(n)`, a bare number or a hand-built Latin stamp unseen. The helpers they
// call are pinned by their own specs; the behaviour of the ones defined here is pinned below.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { sizeOf as complianceSize } from '../../modules/compliance/components/file-bits';
import { sizeOf as folderSize } from '../../modules/hr/recruitment/applicant-documents/components/folder-file-bits';
import { countText, dayText } from '../../modules/operations/components/SecuredDistributionParts';
import { withLatinFigures } from './format';
import { withReaderDigits } from './reader-digits-fixture';

/** `apps/web/src`. */
const WEB = join(dirname(fileURLToPath(import.meta.url)), '../..');

const SITES: Readonly<Record<string, readonly string[]>> = {
  // Counts a screen wrote raw (the round-2 review's coverage S2): fill ratios, hours, seats, a
  // hint's range, dependants, reopenings, custody, a panel's size, sort orders, bars, a month, the
  // calendar's days, line and row numbers.
  'modules/hr/recruitment/job-requisitions/pages/JobRequisitionsListPage.tsx': [
    '`${toReaderNumeral(row.filledCount, locale)} / ${toReaderNumeral(row.quantity, locale)}`',
  ],
  'modules/hr/recruitment/job-requisitions/pages/JobRequisitionDetailPage.tsx': [
    '`${toReaderNumeral(dto.filledCount, locale)} / ${toReaderNumeral(dto.quantity, locale)}`',
  ],
  'modules/hr/training/pages/TrainingCoursesPage.tsx': [
    'toReaderNumeral(c.defaultDurationHours, locale)',
  ],
  'modules/hr/training/pages/TrainingSessionsPage.tsx': [
    '`${toReaderNumeral(s.enrolledCount, locale)} / ${toReaderNumeral(s.capacity, locale)}`',
  ],
  'modules/hr/performance/components/AssessmentDialog.tsx': [
    'hint={`${numeral(scaleMin)}–${numeral(scaleMax)}`}',
  ],
  'modules/hr/employee-management/employees/components/PersonalView.tsx': [
    'toReaderNumeral(personal.dependentsCount, locale)',
  ],
  'modules/it/pages/TicketDetailPage.tsx': ['toReaderNumeral(ticket.reopenCount, locale)'],
  'modules/it/pages/ItEmployeeHistoryPage.tsx': [
    'value={toReaderNumeral(p.openCustodyCount, locale)}',
  ],
  'modules/hr/recruitment/interviews/pages/InterviewStageQueuePage.tsx': [
    'render: (i) => toReaderNumeral(i.panel.length, locale),',
  ],
  'modules/organization/applications/pages/ApplicationsListPage.tsx': [
    'render: (a) => toReaderNumeral(a.sortOrder, locale) },',
  ],
  'modules/organization/application-categories/pages/ApplicationCategoriesListPage.tsx': [
    'render: (c) => toReaderNumeral(c.sortOrder, locale) },',
  ],
  'modules/gold/pages/GoldReceivingPage.tsx': ['render: (r) => fmtCount(r.barsCount) },'],
  'modules/gold/pages/GoldDeliveryPage.tsx': ['render: (r) => fmtCount(r.barsCount) },'],
  'modules/gold/pages/GoldTransfersPage.tsx': ['render: (r) => fmtCount(r.barsCount) },'],
  'modules/gold/portal/pages/PortalReportsPage.tsx': [
    `render: (r) => fmtDigits(\`\${String(r.year)}-\${String(r.month).padStart(2, '0')}\`),`,
  ],
  'modules/hr/leave-management/pages/TeamCalendarPage.tsx': [
    '{toReaderNumeral(d.getUTCDate(), locale)}',
  ],
  'modules/it/components/CustodyDialogs.tsx': [
    "lines: otherBranchLines.map((n) => toReaderNumeral(n, locale)).join('، '),",
  ],
  'modules/atm/components/register-import/ImportPreviewPanel.tsx': [
    "{unreadableRows.map((row) => toReaderNumeral(row.importRow, locale)).join(', ')}",
  ],
  // Main's screens since b5826c18 (round 4): the status officers' counts — the group sizes on the
  // card and in the editor's preview, and (#909) the card's unsettled days and members with no
  // working hours — handed to their counted texts as numbers (they were `String(n)`, Latin for
  // every reader), and the leavers check's exit years (`formatNumber(year, 'en')` wrote «2,026»
  // for every reader).
  'modules/hr/status-officers/components/GroupEditor.tsx': [
    "pluralKey('hr.statusOfficers.preview.count', locale, preview.data.memberCount), {",
    'count: preview.data.memberCount,',
  ],
  'modules/hr/status-officers/pages/StatusOfficersPage.tsx': [
    "pluralKey('hr.statusOfficers.card.members', locale, group.memberCount),",
    '{ count: group.memberCount },',
    '{ count: group.unsettledDayCount },',
    '{ count: group.noWorkingHoursCount },',
  ],
  'modules/it/components/fp-leavers.tsx': [
    '{toReaderNumeral(Number(year), locale)} ({formatNumber(count, locale)})',
  ],
  // HR attendance's figures (S3) and the ATM live timer (S4).
  'modules/hr/attendance/views/EmployeeQuickView.tsx': [
    `\`\${numeral(k.daysPresent)} \${t('of')} \${numeral(k.daysExpected)}\``,
    'note={k === null ? undefined : percentText(presence)}',
    'value={k === null ? null : numeral(k.lateDays)}',
  ],
  'modules/hr/attendance/views/sheet-hero.tsx': ['percentText((onTime / arrived) * 100)'],
  'modules/atm/components/LiveTimer.tsx': [
    '{toReaderDigits(formatElapsed(seconds), store.getState().locale.locale)}',
  ],
  // Step and sequence badges (S5).
  'modules/hr/employee-management/employees/id-card/IdCardPanel.tsx': [
    '<CheckIcon className="h-4 w-4" /> : numeral(n)}',
  ],
  'shared/national-id/NationalIdOcr.tsx': ['<CheckIcon className="h-4 w-4" /> : numeral(n)}'],
  'shared/national-id/CardPhotoPicker.tsx': ['<CheckIcon className="h-4 w-4" /> : numeral(step)}'],
  'modules/hr/recruitment/shared/RecruitmentStepBar.tsx': [
    '<CheckIcon className="h-2.5 w-2.5" /> : numeral(i + 1)}',
  ],
  'modules/hr/recruitment/shared/ApplicantStepBar.tsx': ['toReaderNumeral(i + 1, locale)'],
  'modules/hr/recruitment/recruitment-form/components/ApplyLayout.tsx': [
    '<CheckIcon className="h-3 w-3" /> : toReaderNumeral(i + 1, locale)}',
  ],
  'modules/operations/mobile/StopCard.tsx': [
    '<CheckIcon className="h-4 w-4" /> : numeral(stop.sequence)}',
  ],
  // File sizes (S6).
  'modules/hr/recruitment/recruitment-form/components/CvUploadRow.tsx': [
    '· {sizeOf(picked.size, locale)}</span>',
  ],
  'modules/hr/recruitment/applicant-documents/components/folder-file-bits.tsx': [
    '{sizeOf(item.file.size, locale)}',
  ],
  'modules/compliance/components/FolderDialog.tsx': ['{sizeOf(doc.size, locale)}'],
  // Operations: the Cairo stamps, the board days and the counts the money helper wrote (B1).
  'modules/operations/components/ShipmentLogDialog.tsx': [
    '{readerStamp(stamp.day)}',
    '{readerStamp(stamp.time)}',
  ],
  'modules/operations/components/DeliveredShipmentParts.tsx': [
    'const at = readerStamp(cairoStamp(row.captainDeliveredAt).time);',
  ],
  'modules/operations/pages/SecuredDispatchPage.tsx': [
    'at: ltrIsolate(readerStamp(cairoStamp(row.vaultReceivedAt).day)),',
  ],
  'modules/operations/components/ShipmentsBoard.tsx': [
    '{readerStamp(row.collectionDate.slice(0, 10))}',
    "row.deliveryDate === null ? '—' : readerStamp(row.deliveryDate.slice(0, 10))",
    '<span className={FIGURE}>{readerStamp(row.deliveryDate.slice(0, 10))}</span>',
  ],
  'modules/operations/components/DeletedShipments.tsx': [
    '{readerStamp(row.collectionDate.slice(0, 10))}',
    'readerStamp(row.deliveryDate.slice(0, 10))',
    '{cairoStampText(row.deletedAt)}',
  ],
  'modules/operations/components/ShipmentReceiptImageCell.tsx': [
    "description={row === null ? '' : readerStamp(row.collectionDate.slice(0, 10))}",
  ],
  'modules/operations/components/BankBranchDashboard.tsx': [
    'from: ltrIsolate(readerStamp(range.from)),',
    'to: ltrIsolate(readerStamp(range.to)),',
    "measure === 'count' ? formatNumber(value, locale) : formatAmount(value, locale);",
    'count: formatNumber(row.totals.shipmentCount, locale),',
    '{ count: formatNumber(bar.rest, locale) }',
  ],
  'modules/operations/components/AssignDeliveryCrewDialog.tsx': [
    '{ date: ltrIsolate(readerStamp(day)) }',
  ],
  'modules/operations/components/SecuredDispatchDashboard.tsx': [
    'const monthDay = (day: string): string => readerStamp(day.slice(5));',
    '{ day: ltrIsolate(readerStamp(today)) }',
    "day: day === null ? '' : ltrIsolate(readerStamp(day)),",
    '? ltrIsolate(readerStamp(value))',
    'summary: withLatinFigures(() => {',
    '{formatNumber(figure.count, locale)}',
    'count: formatNumber(bucket.count, locale),',
    'count: formatNumber(undated.count, locale),',
    'count: formatNumber(unknown, locale),',
  ],
  'modules/operations/components/SecuredDistributionParts.tsx': [
    'ltrIsolate(readerStamp(iso.slice(0, 10)))',
    'export const countText = (value: number, locale: Locale): string => formatNumber(value, locale);',
  ],
  'modules/operations/components/ReportModal.tsx': [': formatNumber(value, locale)}'],
  'modules/operations/components/ReportBoard.tsx': [
    '<Figure value={formatNumber(value, locale)} dim={value === 0} />',
    'render: (line) => count(line.totals.shipmentCount),',
  ],
};

describe('the counts, days and times a screen writes in the reader’s digits', () => {
  it.each(Object.entries(SITES))('%s', (file, sites) => {
    const code = readFileSync(join(WEB, file), 'utf8');
    for (const site of sites) expect(code, site).toContain(site);
  });
});

describe('a file’s size, as the folders and the CV row write it', () => {
  it.each([
    ['compliance', complianceSize],
    ['applicant folders', folderSize],
  ] as const)(
    '%s: as `toFixed(1)` wrote it by default, in the reader’s digits otherwise',
    (_, size) => {
      expect(size(1_468_006, 'ar')).toBe('1.4 MB');
      expect(size(2 * 1024 * 1024, 'ar')).toBe('2.0 MB');
      expect(size(327_680, 'ar')).toBe('320 KB');
      expect(size(100, 'ar')).toBe('1 KB');
      expect(size(1500 * 1024 * 1024, 'en')).toBe('1500.0 MB');
      withReaderDigits('arab', () => {
        expect(size(1_468_006, 'ar')).toBe('١٫٤ MB');
        expect(size(327_680, 'ar')).toBe('٣٢٠ KB');
        expect(size(1_468_006, 'en')).toBe('1.4 MB');
      });
    },
  );
});

describe('Operations’ days and counts', () => {
  it('write a card’s day year first, in the reader’s digits', () => {
    expect(dayText('2026-11-19T00:00:00.000Z')).toBe('\u20662026-11-19\u2069');
    expect(withReaderDigits('arab', () => dayText('2026-11-19T00:00:00.000Z'))).toBe(
      '\u2066٢٠٢٦-١١-١٩\u2069',
    );
    expect(dayText(null)).toBe('—');
  });

  it('write a count grouped as before, in the reader’s digits — Latin inside a file', () => {
    expect(countText(1250, 'ar')).toBe('1,250');
    expect(withReaderDigits('arab', () => countText(1250, 'ar'))).toBe('١٬٢٥٠');
    expect(withReaderDigits('arab', () => countText(1250, 'en'))).toBe('1,250');
    expect(withReaderDigits('arab', () => withLatinFigures(() => countText(7, 'ar')))).toBe('7');
  });
});
