// A printed Fleet report — the company's own form, not a screenshot of a table.
//
// «اعمل نفس دول بالظبط», against the four documents the owner sent: EGYCASH letterhead, the
// department under the company name, the title centred in bold, a rule, the table with a «م»
// serial down its edge, the totals, and then the part that makes it a document rather than a
// print-out — the signature block it goes up for, and the line asking the executive to endorse
// the figures. It is filed in a binder and signed by hand, so every one of those is required.
//
// WHY THE SIGNATORIES ARE PASSED IN. They are people, and people move. They arrive from Fleet
// settings («في إعدادات الحركة») and this module never names one: a name frozen here would mean a
// release every time somebody was promoted.
//
// Standalone HTML on purpose, the idiom `gold/lib/gold-print.ts` and `violations-print.ts` already
// use: what prints is what this file says and nothing the app's stylesheet contributes.
import { EGYCASH_LOGO } from '../../gold/lib/egycash-logo';
import {
  openPrintDocument,
  openPrintWindow,
  writePrintWindow,
} from '../../../shared/lib/print-window';

/** The company's own indigo, from `gold-print.ts` — a printed record's letterhead is not a theme. */
const BRAND = {
  primary: '#2e2e74',
  text: '#1f2340',
  muted: '#6b6f86',
  line: '#9a9cb5',
  tintHead: '#ececf7',
} as const;

/** Who signs. Every line comes from settings; a blank one drops out rather than printing empty. */
export interface ReportSignatories {
  preparedByTitle: string;
  preparedByName: string;
  approvedByTitle: string;
  approvedByName: string;
  endorsementNote: string;
  endorsedByName: string;
}

/**
 * One figure under the table. The company sheet carries three side by side, the drivers' sheet one
 * — so this is a list, and the layout follows its length rather than the other way round.
 */
export interface ReportTotal {
  label: string;
  value: string;
}

export interface FleetReport {
  /** Centred, bold — «مخالفات تتحملهـا الشركــــة». */
  title: string;
  /** The department line under the company name. */
  department: string;
  /** What the page is a view OF — the filters in force. Omitted when there are none. */
  subtitle: string;
  header: readonly string[];
  rows: readonly (readonly string[])[];
  /**
   * Figures printed UNDER the table, side by side — the company sheet's three.
   *
   * A sheet uses this or `totalRow`, not both: they are two ways of saying the same thing, and
   * saying it twice on a document somebody signs is how two numbers come to disagree.
   */
  totals: readonly ReportTotal[];
  /**
   * The bottom LINE of the table — the drivers' sheet, where «إجمالى السائقين» runs across the
   * row and the money lands in the column it sums. Inside the border, because that is where the
   * signed copies put it.
   */
  totalRow?: ReportTotal;
  /**
   * The bottom line laid out ACROSS the columns — one cell per `header` entry, the serial cell left
   * empty — for a table whose total has a figure under every column: the Operations reports'
   * «الإجمالي» (`operations/lib/report-export.ts`), as their screens draw it. Inside the border,
   * bold, like `totalRow`; a sheet uses one of the three ways of saying its total, never two.
   */
  totalLine?: readonly string[];
  /**
   * Who signs it. Left out on a register nobody signs — the IT custody register's print — and the
   * block goes with it: two «التوقيع /» lines with nobody over them would read as a form somebody
   * forgot to fill in.
   */
  signatories?: ReportSignatories;
  /** A4 portrait unless the table is too wide for it — the IT custody register's ten columns. */
  orientation?: 'portrait' | 'landscape';
  /** The serial column's heading — «م». Passed so the caller owns every word on the page. */
  serialHeader: string;
  /** Printed when the filters matched nothing, so an empty page is still evidence. */
  emptyLabel: string;
}

const esc = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

/*
 * NO SCRIPT IN THE DOCUMENT. The tab it is written into inherits the app's Content-Security-Policy,
 * which never runs an inline script: the one this document used to carry to open the print dialog
 * — on the logo, with a timer behind it — is why «مش بعرف اطبع الpdf بيفتح شاشه وخلاص» stayed true
 * after it was rewritten. The dialog is opened from the app's own script instead, on the same
 * terms (the letterhead decoded, a timer behind it): `shared/lib/print-window.ts`.
 */

const FONTS =
  "@import url('https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&family=Tajawal:wght@400;500;700&display=swap');";

/** One signature column: the office, the person, and the line they sign on. */
const signature = (title: string, name: string): string =>
  `<div class="sig"><div class="office">${esc(title)}</div><div class="who">${esc(name)}</div><div class="on">التوقيع / </div></div>`;

/** One page of the document: letterhead, table, totals and the signature block. */
const pageHtml = (doc: FleetReport): string => {
  const s = doc.signatories;
  const head = [doc.serialHeader, ...doc.header].map((h) => `<th>${esc(h)}</th>`).join('');
  // THE SERIAL IS GENERATED, NOT CARRIED. «م» numbers the printed page — 1, 2, 3 down the sheet —
  // so a reader signing it can point at a line. It is not a row id and never survives a re-sort.
  const body = doc.rows
    .map(
      (row, i) =>
        `<tr><td class="ser">${String(i + 1)}</td>${row.map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`,
    )
    .join('');
  // The bottom line, inside the table's border: the label spans everything up to the last column
  // and the figure lands in it — which is the money column on both of these sheets.
  const span = doc.header.length;
  const totalRow =
    doc.totalRow === undefined
      ? ''
      : `<tr class="trow"><th colspan="${String(span)}">${esc(doc.totalRow.label)}</th><td>${esc(doc.totalRow.value)}</td></tr>`;
  const totalLine =
    doc.totalLine === undefined
      ? ''
      : `<tr class="trow"><td class="ser"></td>${doc.totalLine.map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`;
  const totals = doc.totals
    .map(
      (total) =>
        `<div class="total"><div class="tl">${esc(total.label)}</div><div class="tv">${esc(total.value)}</div></div>`,
    )
    .join('');
  return `<section class="page">
  <div class="head">
    <img src="${EGYCASH_LOGO}" alt="EGYCASH" />
    <div class="rtitle">${esc(doc.title)}</div>
    <div class="org"><div>ايجى كاش للحلول النقدية</div><div>${esc(doc.department)}</div></div>
  </div>
  <hr class="rule" />
  ${doc.subtitle === '' ? '' : `<p class="sub">${esc(doc.subtitle)}</p>`}
  ${
    doc.rows.length === 0
      ? `<p class="empty">${esc(doc.emptyLabel)}</p>`
      : `<table><thead><tr>${head}</tr></thead><tbody>${body}${totalRow}${totalLine}</tbody></table>`
  }
  ${totals === '' ? '' : `<div class="totals">${totals}</div>`}
  ${
    s === undefined
      ? ''
      : `<div class="signs">${signature(s.preparedByTitle, s.preparedByName)}${signature(s.approvedByTitle, s.approvedByName)}</div>`
  }
  ${
    s === undefined || (s.endorsementNote === '' && s.endorsedByName === '')
      ? ''
      : `<div class="endorse"><div>${esc(s.endorsementNote)}</div><div class="who">${esc(s.endorsedByName)}</div><div>التوقيع / </div></div>`
  }
</section>`;
};

/**
 * The printable document — ONE OR MORE pages, each a whole form with its own letterhead and
 * signatures. The drivers' report prints two in one go: every fine, then one line per driver
 * («صورتين ينزلو مره واحده»). Each page after the first starts on a new sheet of paper.
 */
export const buildFleetReportsHtml = (docs: readonly FleetReport[]): string => {
  const doc = docs[0];
  if (doc === undefined) throw new Error('nothing to print');
  return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8" /><title>${esc(doc.title)}</title>
<style>
  ${FONTS}
  .page + .page { break-before: page; page-break-before: always; }
  * { box-sizing: border-box; }
  @page { size: A4 ${doc.orientation ?? 'portrait'}; margin: 14mm; }
  body { font-family: Tajawal, sans-serif; color: ${BRAND.text}; margin: 0; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
  .head img { height: 46px; }
  .org { text-align: right; font-size: 12.5px; line-height: 1.9; font-weight: 700; }
  .rtitle { flex: 1; text-align: center; font-family: Cairo; font-weight: 800; font-size: 19px; color: ${BRAND.text}; }
  .rule { border: none; border-top: 1px solid ${BRAND.line}; margin: 12px 0 18px; }
  .sub { font-size: 12px; color: ${BRAND.muted}; margin: -8px 0 14px; text-align: center; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #333; padding: 6px 8px; text-align: center; }
  thead th { background: ${BRAND.tintHead}; font-weight: 700; }
  td.ser { width: 34px; }
  .totals { display: flex; justify-content: center; gap: 72px; margin: 30px 0 0; }
  .total { text-align: center; font-size: 13px; }
  .total .tl { font-weight: 700; }
  .total .tv { font-weight: 700; margin-top: 14px; }
  .signs { display: flex; justify-content: center; gap: 110px; margin-top: 54px; }
  .sig { text-align: center; font-size: 12.5px; line-height: 2; }
  .sig .office { font-weight: 700; }
  .sig .who { font-weight: 700; }
  .endorse { text-align: center; font-size: 12.5px; line-height: 2; margin-top: 46px; }
  .endorse .who { font-weight: 700; }
  tr.trow th, tr.trow td { font-weight: 800; font-size: 13px; padding: 9px 8px; }
  .empty { text-align: center; font-size: 12px; color: ${BRAND.muted}; padding: 18px 0; }
</style></head>
<body>
  ${docs.map(pageHtml).join('\n')}
</body></html>`;
};

/** The printable document. Exported for its own test — composing it is where the rules live. */
export const buildFleetReportHtml = (doc: FleetReport): string => buildFleetReportsHtml([doc]);

/** One report or several pages of one, as the builders take them. */
const pagesOf = (doc: FleetReport | readonly FleetReport[]): readonly FleetReport[] =>
  Array.isArray(doc) ? doc : [doc as FleetReport];

/**
 * Open the composed document and print it — the dialog opened from here, once the letterhead has
 * decoded (`openPrintDocument`).
 *
 * Throws on a blocked popup so the caller can say so — a silent no-op reads as a broken button.
 */
export const printFleetReport = (doc: FleetReport | readonly FleetReport[]): void => {
  const win = openPrintDocument(buildFleetReportsHtml(pagesOf(doc)));
  if (win === null) throw new Error('popup blocked');
};

/** A report's tab, opened before its rows are in — `openFleetReport`. */
export interface PendingFleetReport {
  /**
   * Write the composed report into the tab and print it, as `printFleetReport` would have. A tab
   * the reader closed while it waited stays closed: nothing is written into it.
   */
  fill: (doc: FleetReport | readonly FleetReport[]) => void;
  /** The rows never came — close the tab rather than leave it waiting for ever. */
  close: () => void;
}

/**
 * The same document in TWO steps, for a report whose rows are still on their way (the drivers'
 * report, which fetches the pages the board has not loaded). The tab opens NOW, inside the click,
 * showing `waiting` — a tab opened once a fetch has come back is one a popup blocker eats — and
 * the report is written into it by `fill` when the rows are in.
 *
 * Throws on a blocked popup, as `printFleetReport` does, so the caller says so.
 */
export const openFleetReport = (waiting: string): PendingFleetReport => {
  const win = openPrintWindow(waiting);
  if (win === null) throw new Error('popup blocked');
  return {
    fill: (doc) => {
      if (win.closed) return;
      writePrintWindow(win, buildFleetReportsHtml(pagesOf(doc)));
    },
    close: () => {
      if (!win.closed) win.close();
    },
  };
};

/**
 * Money on a Fleet report: two decimals, and NOTHING else.
 *
 * Not `formatMoney`. That is the screen's format and it is right there — «7,344.40 ج.م.» tells a
 * reader glancing at a board what the number is. A form does not need telling: the column is
 * already headed «القيمة», every figure on the page is money, and the sent documents print
 * «7344.40». The separator goes too, for the same reason it is not on them.
 */
export const reportMoney = (value: number): string => value.toFixed(2);

/**
 * The signature block as SHEET ROWS — the same three columns the printed page carries.
 *
 * The sent workbooks hold it inside the sheet, under the table, not only on the printed page: it
 * is what makes the file something a reader prints and signs rather than a dump of the table. One
 * builder for both halves, so the two workbooks cannot drift apart from each other or from the
 * page, and `at` comes from `signatureColumns` so the spacing is not invented twice.
 */
export const signatureRows = (
  s: ReportSignatories,
  at: readonly [number, number, number],
  signLabel: string,
): string[][] => {
  const line = (...values: [string, string, string]): string[] => {
    const row: string[] = [];
    at.forEach((column, i) => {
      row[column] = values[i] ?? '';
    });
    // The gaps between the three are real empty cells, not missing ones.
    for (let i = 0; i < row.length; i += 1) row[i] ??= '';
    return row;
  };
  return [
    line(s.preparedByTitle, s.approvedByTitle, s.endorsementNote),
    line(s.preparedByName, s.approvedByName, s.endorsedByName),
    line(signLabel, signLabel, signLabel),
  ];
};
