// The paper the attendance reports are printed on: the company's letterhead, what the report is of, its
// figures, then a table whose head repeats on every page.
//
// THE PAGE HAS NO MARGIN OF ITS OWN. A browser writes the date, the document's name and its address in
// the margins of whatever it prints, and has nowhere to write them on a page that has none. The white
// round the paper is the paper's: at the sides padding, and above and below an empty first and last row
// that the table repeats on each page with its head.
import { EGYCASH_LOGO } from '@ecms/contracts/egycash-logo';
import { formatDate } from '../../../shared/lib/format';
import { hm, num } from './views/view-format';
import type { ViewLabels } from './views/view-labels';

export const esc = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

export const cell = (main: string, note = '', tone = ''): string =>
  `<td${tone === '' ? '' : ` class="${tone}"`}>${esc(main)}${note === '' ? '' : `<small>${esc(note)}</small>`}</td>`;

export interface PaperFigure {
  label: string;
  value: string;
  note?: string;
  /** Its colour on the screen, where it has one. */
  color?: string;
}

/** The figures in a row, each under its own name. */
export const figures = (all: readonly PaperFigure[]): string =>
  `<div class="figures">${all
    .map(
      (one) =>
        `<div>${one.color === undefined ? '' : `<i style="background:${one.color}"></i>`}<span>${esc(one.label)}</span><b>${esc(one.value)}</b>${one.note === undefined ? '' : `<small>${esc(one.note)}</small>`}</div>`,
    )
    .join('')}</div>`;

/** «من 1 ديسمبر 2026 إلى 7 ديسمبر 2026»: in words, so it cannot be read backwards. */
export const periodText = (
  range: { from: string; to: string },
  { t, locale }: Pick<ViewLabels, 't' | 'locale'>,
): string => {
  const at = (date: string): string =>
    formatDate(`${date}T00:00:00.000Z`, locale, { dateStyle: 'long', timeZone: 'UTC' });
  return t('reportPeriod', { from: at(range.from), to: at(range.to) });
};

/** «من 5 أيام عمل», «من 22 يوم عمل». */
export const ofWorkingDays = (n: number, t: ViewLabels['t']): string =>
  t(n > 10 ? 'outOf' : 'ofDays', { n: num(n) });

/** Under a number of late days: the time they come to, and how many had the shift completed. */
export const lateNote = (
  late: { lateMinutesTotal: number; lateDoneDays: number },
  { t, locale }: ViewLabels,
): string =>
  [
    late.lateMinutesTotal > 0 && t('inAll', { time: hm(late.lateMinutesTotal, locale) }),
    late.lateDoneDays > 0 && t('lateDoneOf', { n: num(late.lateDoneDays) }),
  ]
    .filter(Boolean)
    .join(' · ');

export interface Paper {
  /** The saved file's name, without its ending: the browser offers the document's title. */
  fileName: string;
  title: string;
  /** Under the title: the day or the days, then what the reader narrowed it to. */
  about: readonly string[];
  /** Already markup. */
  summary: string;
  head: readonly string[];
  /** Each a `<tr>`, already markup. */
  rows: readonly string[];
  wide: boolean;
}

export const composePaper = (
  paper: Paper,
  { t, locale }: Pick<ViewLabels, 't' | 'locale'>,
): string => {
  const [first = '', ...more] = paper.about;
  const gap = `<tr class="gap"><td colspan="${String(paper.head.length)}"></td></tr>`;
  const printed = formatDate(new Date().toISOString(), locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Cairo',
  });
  return `<!doctype html>
<html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8" /><title>${esc(paper.fileName)}</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap');
  * { box-sizing: border-box; }
  @page { size: A4 ${paper.wide ? 'landscape' : 'portrait'}; margin: 0; }
  body { margin: 0; font: 11px/1.5 Cairo, Tahoma, sans-serif; color: #1f2340; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 12px 20px; background: #24225f; color: #fff; font-size: 14px; }
  .bar span { flex: 1; min-width: 240px; }
  .bar button { padding: 8px 18px; border: 0; border-radius: 8px; background: #fff; color: #24225f; font: 700 14px Cairo, Tahoma, sans-serif; cursor: pointer; }
  main { padding: 10mm 11mm 0; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 24px; }
  header img { flex: none; height: 46px; }
  h1 { margin: 0; font-size: 25px; font-weight: 800; line-height: 1.35; color: #24225f; }
  header p { margin: 0; font-size: 13.5px; font-weight: 600; }
  header p + p { font-size: 12px; font-weight: 400; color: #4d5170; }
  .summary { display: flex; align-items: center; gap: 14px 34px; margin: 16px 0 14px; padding: 14px 20px; border-radius: 12px; background: #f1f1fa; }
  .big { flex: none; display: flex; align-items: center; gap: 12px; }
  .big b { font-size: 48px; font-weight: 800; line-height: 1; color: #24225f; }
  .big span { max-width: 170px; font-size: 13px; font-weight: 600; line-height: 1.45; }
  .rest { flex: 1; min-width: 0; }
  .share { display: flex; gap: 2px; height: 9px; margin-bottom: 11px; border-radius: 5px; overflow: hidden; background: #dcdcec; }
  .share i { display: block; }
  .figures { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 22px; }
  .summary > .figures { flex: 1; }
  .figures div { position: relative; }
  .figures i { display: inline-block; width: 8px; height: 8px; margin-inline-end: 5px; border-radius: 50%; }
  .figures span { font-size: 11.5px; color: #4d5170; }
  .figures b { display: block; font-size: 19px; font-weight: 800; line-height: 1.35; }
  .figures small { display: block; font-size: 10.5px; color: #4d5170; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; } tfoot { display: table-footer-group; }
  tr { break-inside: avoid; }
  th { padding: 6px; background: #24225f; color: #fff; font-weight: 700; text-align: start; }
  td { padding: 5px 6px; border-bottom: 1px solid #dcdde8; vertical-align: top; }
  .gap { display: none; }
  td small { display: block; font-size: 9.5px; color: #4d5170; }
  .name { font-weight: 700; }
  .warn small, .bad { font-weight: 700; color: #a34a00; } .bad { color: #b3261e; } .quiet { color: #6a6e88; }
  .empty { padding: 40px; text-align: center; color: #4d5170; }
  .made { padding: 8px 0; font-size: 10px; color: #6a6e88; }
  @media screen { main { max-width: ${paper.wide ? '1120' : '820'}px; margin: 0 auto; padding: 24px 20px; } }
  @media print {
    .bar { display: none; }
    .gap { display: table-row; } .gap td { height: 10mm; padding: 0; border: 0; background: none; }
    table { margin-top: -10mm; }
  }
</style></head>
<body>
  <div class="bar"><span>${esc(t('reportSaveHint'))}</span><button type="button" data-print>${esc(t('reportPrint'))}</button><button type="button" data-close>${esc(t('reportClose'))}</button></div>
  <main>
    <header>
      <div><h1>${esc(paper.title)}</h1><p>${esc(first)}</p>${more.length === 0 ? '' : `<p>${esc(more.join(' · '))}</p>`}</div>
      <img src="${EGYCASH_LOGO}" alt="EGYCASH" />
    </header>
    <div class="summary">${paper.summary}</div>
    ${
      paper.rows.length === 0
        ? `<p class="empty">${esc(t('noRows'))}</p>`
        : `<table><thead>${gap}<tr>${paper.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${paper.rows.join('')}</tbody><tfoot>${gap}</tfoot></table>`
    }
    <div class="made">${esc(t('reportMade', { date: printed }))}</div>
  </main>
</body></html>`;
};
