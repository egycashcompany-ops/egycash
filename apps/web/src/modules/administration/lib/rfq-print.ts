// «طلب عروض أسعار» — the paper each invited supplier is handed (P3 plan §8.2; design §11.6): who it is
// for, the subject, the branch, by when a quotation is taken, the items with their unit and quantity,
// the notes, and the signatures. NO PRICE is on it, not even an empty column.
//
// It is printed as the RFQ stands: a draft's says «مسودة» in the number's place and carries no date;
// one cancelled after its issue says «ملغى» with the day it ended and no reason — the notice a
// supplier is handed.
//
// The signature blocks are the paper's own, in the order sent, titled as the server titled them; one
// with nobody named keeps its line for the pen.
//
// Arabic whoever prints it, and Latin digits for everyone (`withLatinFigures`), as every file the
// browser makes. The page carries no script; the tab goes through the one print door.
import {
  cairoYmd,
  type AdministrationRfqRequestPaperDto,
  type AdministrationRfqRequestPaperLineDto,
  type AdministrationSignatoryDto,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { formatBusinessDateTime, formatNumber, withLatinFigures } from '../../../shared/lib/format';
import { openPrintWindow, writePrintWindow } from '../../../shared/lib/print-window';
import {
  PAPER_SHADE,
  administrationPaperDocument,
  esc,
  ltr,
  type PaperWindowLabels,
} from './administration-letterhead';
import { formatYmd } from './purchase-request-view';

const P = 'administration.rfqs.paper';

/** The paper's words: Arabic, whatever the reader's language. */
const word = (key: string): string => translate('ar', key);

/** What a draft has not been given yet, left for the pen. */
const BLANK = '<span class="blank"></span>';

/** Stored text as the page writes it, or a dash: an empty box never reads as left out. */
const cell = (value: string | null): string =>
  value === null || value.trim() === '' ? '—' : `<bdi>${esc(value.trim())}</bdi>`;

const fact = (label: string, value: string): string =>
  `<div class="fact"><b>${esc(label)}:</b> ${value}</div>`;

const lineRow = (line: AdministrationRfqRequestPaperLineDto, index: number): string =>
  `<tr><td class="n">${formatNumber(index + 1, 'ar')}</td><td>${cell(line.itemName.ar)}<span class="code">${ltr(line.itemCode)}</span></td><td class="unit">${cell(line.unitName?.ar ?? null)}</td><td class="qty">${formatNumber(line.qty, 'ar')}</td><td>${cell(line.notes)}</td></tr>`;

const linesTable = (lines: readonly AdministrationRfqRequestPaperLineDto[]): string =>
  `<table class="lines">
    <colgroup><col class="n" /><col class="item" /><col class="unit" /><col class="qty" /><col class="notes" /></colgroup>
    <thead><tr>${(['n', 'item', 'unit', 'qty', 'notes'] as const)
      .map((column) => `<th>${esc(word(`${P}.columns.${column}`))}</th>`)
      .join('')}</tr></thead>
    <tbody>${lines.map(lineRow).join('')}</tbody>
  </table>`;

const signBlock = (signatory: AdministrationSignatoryDto): string =>
  `<div class="sign" data-sign="${esc(signatory.role)}">
      <div class="by">${esc(signatory.title)}</div>
      <div>${esc(word(`${P}.signature.name`))}: ${signatory.name === null ? '' : `<bdi>${esc(signatory.name)}</bdi>`}</div>
      <div>${esc(word(`${P}.signature.sign`))}:</div>
    </div>`;

const RFQ_STYLE = `  .number-line { text-align: center; font-weight: 700; margin: 1mm 0 4mm; }
  .facts { margin: 0 3.7mm 3mm; }
  .fact { margin: 0 0 1mm; overflow-wrap: anywhere; }
  .to { font-size: 14pt; }
  .blank { display: inline-block; min-width: 60mm; border-bottom: 1pt dotted #000; }
  /* A hair narrower than the page and centred: print clips a collapsed border drawn on its edge. */
  .lines { width: calc(100% - 7.4mm); margin: 0 3.7mm; border-collapse: collapse; table-layout: fixed; font-size: 12pt; line-height: 1.3; }
  .lines col.n { width: 7%; }
  .lines col.item { width: 41%; }
  .lines col.unit { width: 14%; }
  .lines col.qty { width: 14%; }
  .lines col.notes { width: 24%; }
  .lines thead { display: table-header-group; }
  .lines tr { break-inside: avoid; }
  .lines th, .lines td { border: 0.5pt solid #000; padding: 1mm 1.8mm; text-align: start; vertical-align: top; overflow-wrap: anywhere; }
  .lines th { background: ${PAPER_SHADE}; font-weight: 700; text-align: center; }
  .lines td.n, .lines td.unit, .lines td.qty { text-align: center; }
  .lines td.n, .lines td.qty { white-space: nowrap; }
  .lines .code { display: block; font-size: 9.5pt; color: #444; }
  .paper-notes { margin: 3mm 3.7mm 0; white-space: pre-line; overflow-wrap: anywhere; }
  /* The tab on a phone, never the paper: the short columns keep their headings whole. */
  @media screen and (max-width: 860px) {
    .lines { font-size: 9pt; }
    .lines th, .lines td { padding: 1mm; }
    .lines col.item { width: 35%; }
    .lines col.unit, .lines col.qty { width: 18%; }
    .lines col.notes { width: 22%; }
  }
  .signs { display: flex; gap: 12mm; margin: 9mm 3.7mm 0; line-height: 1.7; break-inside: avoid; }
  .signs .sign { flex: 1; min-width: 0; }
  .signs .by { font-weight: 700; margin-bottom: 4mm; }
`;

const requestHtml = (
  paper: AdministrationRfqRequestPaperDto,
  labels: Pick<PaperWindowLabels, 'print' | 'close'>,
): string => {
  const { number } = paper;
  const draft = word(`${P}.draft`);
  const reference = number === null ? esc(draft) : ltr(number);
  const cancelled =
    paper.cancelledAt === null
      ? ''
      : ` — ${esc(word(`${P}.cancelled`))}<br />${esc(word(`${P}.cancelledOn`))}: ${esc(formatYmd(cairoYmd(new Date(paper.cancelledAt)), 'ar'))}`;
  const title = word(`${P}.title`);
  const notes = paper.notes?.trim() ?? '';
  return administrationPaperDocument({
    title: `${title} ${number ?? draft} — ${paper.supplier.name.ar}`,
    reference,
    office: word('administration.paper.department.procurement'),
    footer: number,
    style: RFQ_STYLE,
    labels,
    body: `<h1>${esc(title)}</h1>
  <p class="number-line">${reference}${cancelled}</p>
  <div class="facts">
    <div class="fact to"><b>${esc(word(`${P}.to`))}</b> ${cell(paper.supplier.name.ar)}</div>
    ${fact(word(`${P}.subject`), paper.subject === null ? BLANK : cell(paper.subject))}
    ${fact(word(`${P}.branch`), cell(paper.branch.name.ar))}
    ${
      paper.businessDate === null
        ? ''
        : fact(word(`${P}.date`), esc(formatYmd(paper.businessDate, 'ar')))
    }
    ${fact(
      word(`${P}.responseDueAt`),
      paper.responseDueAt === null ? BLANK : esc(formatBusinessDateTime(paper.responseDueAt, 'ar')),
    )}
  </div>
  ${linesTable(paper.lines)}
  ${notes === '' ? '' : `<p class="paper-notes"><b>${esc(word(`${P}.notes`))}:</b> <bdi>${esc(notes)}</bdi></p>`}
  <div class="signs">
    ${paper.signatories.map(signBlock).join('\n    ')}
  </div>`,
  });
};

/** The printable request. Exported for its own spec — composing it is where the rules live. */
export const buildRfqRequestHtml = (
  paper: AdministrationRfqRequestPaperDto,
  labels: Pick<PaperWindowLabels, 'print' | 'close'>,
): string => withLatinFigures(() => requestHtml(paper, labels));

/**
 * The whole print, start to finish: the tab first, while the click still counts as the reader's, then
 * the paper. Answers the paper that was printed, or null when the browser refused the tab — and then
 * nothing is asked. A paper that is refused closes the tab and rethrows, so no empty tab is left.
 */
export const printRfqRequest = async (
  load: () => Promise<AdministrationRfqRequestPaperDto>,
  labels: PaperWindowLabels,
): Promise<AdministrationRfqRequestPaperDto | null> => {
  const win = openPrintWindow(labels.waiting);
  if (win === null) return null;
  try {
    const paper = await load();
    writePrintWindow(win, buildRfqRequestHtml(paper, labels));
    return paper;
  } catch (error) {
    win.close();
    throw error;
  }
};
