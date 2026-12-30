// The printed list: what the filters found, on the company's paper — «كمان عايز فلتر + إمكانية طباعة
// الفلتر». The filters themselves are written under the title, so a printed page says what it is of.
//
// The look is HR's attendance report (`modules/hr/attendance/report-paper.ts`), as the module's own
// copy, since a module imports no other's code. It has no page margin for the same reason: a browser
// writes the address and the date in a margin it is given. The page carries no script: its buttons
// are wired by `shared/lib/print-window`.
import {
  COMPLIANCE_LIST_FIELDS,
  type ComplianceEntryDto,
  type ComplianceEntryField,
  type ComplianceList,
  type Locale,
} from '@ecms/contracts';
import { EGYCASH_LOGO } from '@ecms/contracts/egycash-logo';
import { formatDate, formatNumber, toReaderNumeral } from '../../../shared/lib/format';
import { fieldLabelKey, readsLeftToRight } from './negative-lists';

type Translate = (key: string, params?: Record<string, string | number>) => string;

const esc = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

export interface EntriesPaper {
  folderName: string;
  list: ComplianceList;
  rows: readonly ComplianceEntryDto[];
  /** How many the filters find: said on the page when it is more than the page holds. */
  total: number;
  /** Each filter in force, as «name: value». */
  filters: readonly string[];
  /**
   * The responsible person's paper says who entered each row, as their table does. Anyone else's says
   * the rows are their own: a page without a name on it is no proof that the lists are without it.
   */
  withOwner: boolean;
}

export const composeEntriesPaper = (paper: EntriesPaper, t: Translate, locale: Locale): string => {
  const fields = COMPLIANCE_LIST_FIELDS[paper.list];
  // A column no row fills is left off: the paper is only as wide as what it has to say.
  const shown = fields.filter(
    (field) => field === 'name' || paper.rows.some((row) => (row.values[field] ?? '') !== ''),
  );
  const cell = (field: ComplianceEntryField, text: string): string =>
    `<td${field === 'name' ? ' class="name"' : ''}>${
      readsLeftToRight(field, text) && text !== '' ? `<bdi dir="ltr">${esc(text)}</bdi>` : esc(text)
    }</td>`;
  const head = [
    t('compliance.lists.serial'),
    ...shown.map((field) => t(fieldLabelKey(paper.list, field))),
    ...(paper.withOwner ? [t('compliance.lists.owner')] : []),
  ];
  const rows = paper.rows.map(
    (row, index) =>
      `<tr><td class="n">${toReaderNumeral(index + 1, locale)}</td>${shown
        .map((field) => cell(field, row.values[field] ?? ''))
        .join('')}${
        paper.withOwner
          ? `<td>${esc(row.owner === null ? t('compliance.lists.ownerDepartment') : (row.owner.name ?? '—'))}</td>`
          : ''
      }</tr>`,
  );
  const gap = `<tr class="gap"><td colspan="${String(head.length)}"></td></tr>`;
  const printed = formatDate(new Date().toISOString(), locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Cairo',
  });
  const title = `${paper.folderName} — ${t(`compliance.lists.tab.${paper.list}`)}`;
  const count =
    paper.total > paper.rows.length
      ? t('compliance.lists.printPartly', {
          n: formatNumber(paper.rows.length, locale),
          total: formatNumber(paper.total, locale),
        })
      : t('compliance.lists.count', { n: formatNumber(paper.total, locale) });
  return `<!doctype html>
<html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8" /><title>${esc(title)}</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap');
  * { box-sizing: border-box; }
  @page { size: A4 landscape; margin: 0; }
  body { margin: 0; font: 11px/1.5 Cairo, Tahoma, sans-serif; color: #1f2340; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 12px 20px; background: #24225f; color: #fff; font-size: 14px; }
  .bar span { flex: 1; min-width: 240px; }
  .bar button { padding: 8px 18px; border: 0; border-radius: 8px; background: #fff; color: #24225f; font: 700 14px Cairo, Tahoma, sans-serif; cursor: pointer; }
  main { padding: 10mm 11mm 0; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 24px; margin-bottom: 14px; }
  header img { flex: none; height: 46px; }
  h1 { margin: 0; font-size: 25px; font-weight: 800; line-height: 1.35; color: #24225f; }
  header p { margin: 0; font-size: 13.5px; font-weight: 600; }
  header p + p { font-size: 12px; font-weight: 400; color: #4d5170; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; } tfoot { display: table-footer-group; }
  tr { break-inside: avoid; }
  th { padding: 6px; background: #24225f; color: #fff; font-weight: 700; text-align: start; }
  td { padding: 5px 6px; border-bottom: 1px solid #dcdde8; vertical-align: top; white-space: pre-line; overflow-wrap: break-word; }
  bdi { white-space: nowrap; }
  .n { width: 1%; white-space: nowrap; color: #4d5170; }
  .name { min-width: 130px; font-weight: 700; }
  .gap { display: none; }
  .empty { padding: 40px; text-align: center; color: #4d5170; }
  .made { padding: 8px 0; font-size: 10px; color: #6a6e88; }
  @media screen { main { max-width: 1120px; margin: 0 auto; padding: 24px 20px; } }
  @media print {
    .bar { display: none; }
    .gap { display: table-row; } .gap td { height: 10mm; padding: 0; border: 0; }
    table { margin-top: -10mm; }
  }
</style></head>
<body>
  <div class="bar"><span>${esc(t('compliance.lists.printHint'))}</span><button type="button" data-print>${esc(t('common.print'))}</button><button type="button" data-close>${esc(t('common.close'))}</button></div>
  <main>
    <header>
      <div><h1>${esc(title)}</h1><p>${esc(count)}</p>${paper.filters.length === 0 ? '' : `<p>${esc(paper.filters.join(' · '))}</p>`}${paper.withOwner ? '' : `<p>${esc(t('compliance.lists.printOwnRows'))}</p>`}</div>
      <img src="${EGYCASH_LOGO}" alt="EGYCASH" />
    </header>
    ${
      rows.length === 0
        ? `<p class="empty">${esc(t('compliance.lists.emptyFiltered'))}</p>`
        : `<table><thead>${gap}<tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody><tfoot>${gap}</tfoot></table>`
    }
    <div class="made">${esc(t('compliance.lists.printedAt', { date: printed }))}</div>
  </main>
</body></html>`;
};
