// An RFQ's two papers, printed as it stands (P3 plan §8.2; design §11.6).
//
// «طلب عروض أسعار» is what each invited supplier is handed: who it is for, the subject, the branch, by
// when a quotation is taken, the items with their unit and quantity, the notes, and the signatures. NO
// PRICE is on it, not even an empty column. A draft's says «مسودة» in the number's place and carries no
// date.
//
// «محضر ترسية عروض الأسعار» is what the award is signed on (P3.W2), from the close of bidding: each
// line's offers side by side, then the quotations they came on, with the lowest marked. An expired one is
// never the lowest, so it says that it has expired whenever the sheet is printed, or a signer would read a
// dearer offer marked over it. Once awarded it carries what was chosen, for what reason and on what
// figures, and it marks the quotations that did not count, from `valid` and from nothing else, with their
// reasons when the award stored them. Its figures stand bare, since every head of theirs says that it is
// pounds and whether tax is in it.
//
// One cancelled after its issue says «ملغى» with the day it ended and no reason, on either paper: the
// request is then the notice a supplier is handed.
//
// The signature blocks are the paper's own, in the order sent, titled as the server titled them; one
// with nobody named keeps its line for the pen.
//
// Arabic whoever prints it, and Latin digits for everyone (`withLatinFigures`), as every file the
// browser makes. The page carries no script; the tab goes through the one print door.
import {
  cairoYmd,
  type AdministrationRfqAwardFiguresDto,
  type AdministrationRfqAwardSheetPaperDto,
  type AdministrationRfqComparisonLineDto,
  type AdministrationRfqComparisonQuotationDto,
  type AdministrationRfqPaperDto,
  type AdministrationRfqRequestPaperDto,
  type AdministrationRfqRequestPaperLineDto,
  type AdministrationSignatoryDto,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import {
  formatBusinessDateTime,
  formatMoney,
  formatMoneyParts,
  formatNumber,
  withLatinFigures,
} from '../../../shared/lib/format';
import { openPrintWindow, writePrintWindow } from '../../../shared/lib/print-window';
import {
  PAPER_SHADE,
  administrationPaperDocument,
  esc,
  ltr,
  type PaperWindowLabels,
} from './administration-letterhead';
import { formatYmd } from './purchase-request-view';
import { invalidReasons, offerMarks } from './rfq-view';

const P = 'administration.rfqs.paper';

/** The paper's words: Arabic, whatever the reader's language. */
const word = (key: string, vars?: Record<string, string>): string => translate('ar', key, vars);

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

/** «ملغى» and the Cairo day, after the number of an RFQ cancelled since its issue; its reason is not said. */
const cancelledOn = ({ cancelledAt }: Pick<AdministrationRfqPaperDto, 'cancelledAt'>): string =>
  cancelledAt === null
    ? ''
    : ` — ${esc(word(`${P}.cancelled`))}<br />${esc(word(`${P}.cancelledOn`))}: ${esc(formatYmd(cairoYmd(new Date(cancelledAt)), 'ar'))}`;

/** What both papers say of their RFQ: its subject, its branch, its date and by when it was answered. */
const commonFacts = (paper: AdministrationRfqPaperDto): string =>
  [
    fact(word(`${P}.subject`), paper.subject === null ? BLANK : cell(paper.subject)),
    fact(word(`${P}.branch`), cell(paper.branch.name.ar)),
    ...(paper.businessDate === null
      ? []
      : [fact(word(`${P}.date`), esc(formatYmd(paper.businessDate, 'ar')))]),
    fact(
      word(`${P}.responseDueAt`),
      paper.responseDueAt === null ? BLANK : esc(formatBusinessDateTime(paper.responseDueAt, 'ar')),
    ),
  ].join('\n    ');

const signs = ({ signatories }: Pick<AdministrationRfqPaperDto, 'signatories'>): string =>
  `<div class="signs">
    ${signatories.map(signBlock).join('\n    ')}
  </div>`;

const requestHtml = (
  paper: AdministrationRfqRequestPaperDto,
  labels: Pick<PaperWindowLabels, 'print' | 'close'>,
): string => {
  const { number } = paper;
  const draft = word(`${P}.draft`);
  const reference = number === null ? esc(draft) : ltr(number);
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
  <p class="number-line">${reference}${cancelledOn(paper)}</p>
  <div class="facts">
    <div class="fact to"><b>${esc(word(`${P}.to`))}</b> ${cell(paper.supplier.name.ar)}</div>
    ${commonFacts(paper)}
  </div>
  ${linesTable(paper.lines)}
  ${notes === '' ? '' : `<p class="paper-notes"><b>${esc(word(`${P}.notes`))}:</b> <bdi>${esc(notes)}</bdi></p>`}
  ${signs(paper)}`,
  });
};

/** The printable request. Exported for its own spec — composing it is where the rules live. */
export const buildRfqRequestHtml = (
  paper: AdministrationRfqRequestPaperDto,
  labels: Pick<PaperWindowLabels, 'print' | 'close'>,
): string => withLatinFigures(() => requestHtml(paper, labels));

// ── The award sheet ──────────────────────────────────────────────────────────

const A = 'administration.rfqs.paper.award';
const C = 'administration.rfqs.comparison';

const AWARD_STYLE = `${RFQ_STYLE}  h2 { font-size: 13pt; margin: 5mm 3.7mm 1.5mm; break-after: avoid; }
  /* Seven figures under a head of two lines, on a sheet that stands upright. */
  .lines.offers, .lines.quotations { font-size: 11pt; }
  .lines.offers { margin-bottom: 3mm; }
  .lines.offers col.supplier { width: 27%; }
  .lines.offers col.offeredQty { width: 13%; }
  .lines.offers col.unitPrice, .lines.offers col.lineTotal { width: 17%; }
  .lines.offers col.leadTime { width: 11%; }
  .lines.offers col.remarks { width: 15%; }
  .lines.quotations col.supplier { width: 22%; }
  .lines.quotations col.reference { width: 13%; }
  .lines.quotations col.validUntil { width: 12%; }
  .lines.quotations col.linesTotal, .lines.quotations col.total { width: 14%; }
  .lines.quotations col.adjustment { width: 13%; }
  .lines.quotations col.tax { width: 12%; }
  .lines.awards col.n { width: 7%; }
  .lines.awards col.item { width: 28%; }
  .lines.awards col.supplier { width: 25%; }
  .lines.awards col.justification { width: 40%; }
  .lines th.line { background: none; font-weight: 400; text-align: start; }
  .lines th.line .line-notes { display: block; }
  .lines td.f, .lines td.d { white-space: nowrap; text-align: center; }
  /* A quotation and what it said stay on one page. */
  .lines.quotations tbody { break-inside: avoid; }
  .lines td.said > div { white-space: pre-line; }
  .award-figures { margin: 3mm 3.7mm 0; break-inside: avoid; }
  /* Nobody signs a page that shows nothing of the award: what comes before the signatures stays with them,
     and they keep the foot's room, which would otherwise be a page of its own. A browser avoids a break
     between blocks and not between a flex box's parts, so the sheet's parts and its signatures have blocks. */
  .award-close { break-before: avoid; break-inside: avoid; padding-bottom: 14mm; margin-bottom: -14mm; }
  .award-figures .note { margin: 0 0 1mm; font-size: 10.5pt; color: #444; }
`;

/** The money of a column whose head says that it is pounds: the figure alone. */
const figure = (amount: number, currency: string): string =>
  esc(formatMoneyParts(amount, currency, 'ar').figure);

/** A quotation's adjustment under its column's head: in words, since a bare minus could be misread. */
const adjustment = ({
  adjustment: amount,
  currency,
}: Pick<AdministrationRfqComparisonQuotationDto, 'adjustment' | 'currency'>): string =>
  amount === 0
    ? '—'
    : esc(
        word(amount < 0 ? `${C}.discount` : `${C}.addition`, {
          amount: formatMoneyParts(Math.abs(amount), currency, 'ar').figure,
        }),
      );

const heads = (keys: readonly string[]): string =>
  `<tr>${keys.map((key) => `<th>${esc(word(`${A}.columns.${key}`))}</th>`).join('')}</tr>`;
const cols = (keys: readonly string[]): string =>
  `<colgroup>${keys.map((key) => `<col class="${key}" />`).join('')}</colgroup>`;

/**
 * What stands against a quotation, or null. Once awarded, «غير صالح» with its reasons, of one the award did
 * not count: `valid` alone says it, and an award made before its reasons were stored has the mark alone.
 * Without an award nothing has been counted yet, and what Files and the register say is of the moment:
 * all it says is that the quotation has expired, for the lowest beside it was marked without it.
 */
const standsAgainst = (
  quotation: AdministrationRfqComparisonQuotationDto | undefined,
  { awardedAt, comparison }: Pick<AdministrationRfqAwardSheetPaperDto, 'awardedAt' | 'comparison'>,
): string | null => {
  if (quotation === undefined) return null;
  const marks = invalidReasons(quotation, comparison);
  if (awardedAt === null) return marks.includes('expired') ? word(`${C}.marks.expired`) : null;
  if (quotation.valid !== false) return null;
  const reasons = marks.map((mark) => word(`${C}.marks.${mark}`));
  return [word(`${C}.notValid`), ...(reasons.length === 0 ? [] : [reasons.join('، ')])].join(': ');
};

const OFFER_COLUMNS = [
  'supplier',
  'offeredQty',
  'unitPrice',
  'lineTotal',
  'leadTime',
  'remarks',
] as const;

/** One line's offers under what was asked for, which heads the table again on each page it takes. */
const offersTable = (
  line: AdministrationRfqComparisonLineDto,
  index: number,
  paper: AdministrationRfqAwardSheetPaperDto,
): string => {
  const asked = [
    ...(line.unitName === null
      ? []
      : [`${esc(word(`${P}.columns.unit`))}: ${cell(line.unitName.ar)}`]),
    `${esc(word(`${A}.asked`))}: ${formatNumber(line.qty, 'ar')}`,
  ].join(' — ');
  const rows = line.offers.map((offer) => {
    const quotation = paper.comparison.quotations.find(
      ({ quotationId }) => quotationId === offer.quotationId,
    );
    const currency = quotation?.currency ?? 'EGP';
    const against = standsAgainst(quotation, paper);
    const remarks = [
      ...offerMarks(offer)
        .filter((mark) => mark === 'awarded' || mark === 'lowest' || mark === 'partial')
        .map((mark) => word(`${C}.marks.${mark}`)),
      ...(against === null ? [] : [against]),
    ];
    return `<tr><td>${cell(offer.supplier.name.ar)}<span class="code">${ltr(offer.supplier.code)}</span></td><td class="f">${formatNumber(offer.offeredQty, 'ar')}</td><td class="f">${figure(offer.unitPrice, currency)}</td><td class="f">${figure(offer.lineTotal, currency)}</td><td class="f">${offer.leadTimeDays === null ? '—' : formatNumber(offer.leadTimeDays, 'ar')}</td><td>${remarks.map((remark) => `<div>${esc(remark)}</div>`).join('')}</td></tr>`;
  });
  return `<table class="lines offers" data-line="${esc(line.itemCode)}">
    ${cols(OFFER_COLUMNS)}
    <thead><tr><th class="line" colspan="6"><b>${esc(word(`${A}.line`, { n: formatNumber(index + 1, 'ar') }))}:</b> ${cell(line.itemName.ar)} (${ltr(line.itemCode)}) — ${asked}${
      line.notes === null
        ? ''
        : `<span class="line-notes">${esc(word(`${P}.columns.notes`))}: ${cell(line.notes)}</span>`
    }</th></tr>${rows.length === 0 ? '' : heads(OFFER_COLUMNS)}</thead>
    <tbody>${rows.length === 0 ? `<tr><td colspan="6">${esc(word(`${A}.noOffers`))}</td></tr>` : rows.join('')}</tbody>
  </table>`;
};

const QUOTATION_COLUMNS = [
  'supplier',
  'reference',
  'validUntil',
  'linesTotal',
  'adjustment',
  'tax',
  'total',
] as const;

const quotationRows = (
  quotation: AdministrationRfqComparisonQuotationDto,
  paper: AdministrationRfqAwardSheetPaperDto,
): string => {
  const { currency } = quotation;
  const against = standsAgainst(quotation, paper);
  const said = (
    [
      [`${A}.deliveryTerms`, quotation.deliveryTerms],
      [`${A}.paymentTerms`, quotation.paymentTerms],
      [`${P}.columns.notes`, quotation.notes],
    ] as const
  ).flatMap(([key, value]) =>
    value === null ? [] : [`<div><b>${esc(word(key))}:</b> ${cell(value)}</div>`],
  );
  return `<tbody><tr><td>${cell(quotation.supplier.name.ar)}<span class="code">${ltr(quotation.supplier.code)}</span>${against === null ? '' : `<div>${esc(against)}</div>`}</td><td>${quotation.supplierQuoteRef === null ? '—' : ltr(quotation.supplierQuoteRef)}</td><td class="d">${esc(formatYmd(quotation.validUntil, 'ar'))}</td><td class="f">${figure(quotation.linesTotal, currency)}</td><td class="f">${adjustment(quotation)}</td><td class="f">${figure(quotation.tax, currency)}</td><td class="f">${figure(quotation.total, currency)}</td></tr>${said.length === 0 ? '' : `<tr><td class="said" colspan="7">${said.join('')}</td></tr>`}</tbody>`;
};

const quotationsTable = (paper: AdministrationRfqAwardSheetPaperDto): string => {
  const { quotations } = paper.comparison;
  return quotations.length === 0
    ? `<p class="paper-notes">${esc(word(`${A}.noQuotations`))}</p>`
    : `<table class="lines quotations">
    ${cols(QUOTATION_COLUMNS)}
    <thead>${heads(QUOTATION_COLUMNS)}</thead>
    ${quotations.map((quotation) => quotationRows(quotation, paper)).join('\n    ')}
  </table>`;
};

/** What the award was judged on, as it stored it. */
const figuresHtml = (figures: AdministrationRfqAwardFiguresDto): string =>
  `<div class="award-figures">
    ${fact(word(`${C}.awardedTotal`), `<bdi>${esc(formatMoney(figures.awardedTotal, figures.currency, 'ar'))}</bdi>`)}
    <p class="note">${esc(word(`${C}.valueNote`))}</p>
    ${fact(word(`${C}.required`), formatNumber(figures.requiredQuotations, 'ar'))}
    ${fact(word(`${C}.valid`), formatNumber(figures.validQuotations, 'ar'))}
    ${figures.shortfallReason === null ? '' : fact(word(`${C}.shortfallReason`), cell(figures.shortfallReason))}
  </div>`;

/** What was chosen on each line, or that nothing was; nothing at all until something is. */
const awardHtml = ({ comparison, awards }: AdministrationRfqAwardSheetPaperDto): string => {
  if (awards.length === 0) return '';
  const rows = comparison.lines.map((line, index) => {
    const award = awards.find(({ lineId }) => lineId === line.lineId);
    const winner = comparison.quotations.find(
      ({ quotationId }) => quotationId === award?.quotationId,
    );
    return `<tr><td class="n">${formatNumber(index + 1, 'ar')}</td><td>${cell(line.itemName.ar)}<span class="code">${ltr(line.itemCode)}</span></td>${
      award === undefined
        ? `<td colspan="2">${esc(word('administration.purchaseRequests.sourcing.lineNotAwarded'))}</td>`
        : `<td>${cell(winner?.supplier.name.ar ?? null)}</td><td>${cell(award.justification)}</td>`
    }</tr>`;
  });
  return `<h2>${esc(word(`${A}.award`))}</h2>
  <table class="lines awards">
    ${cols(['n', 'item', 'supplier', 'justification'])}
    <thead><tr>${[
      `${P}.columns.n`,
      `${P}.columns.item`,
      `${A}.columns.supplier`,
      `${C}.justification`,
    ]
      .map((key) => `<th>${esc(word(key))}</th>`)
      .join('')}</tr></thead>
    <tbody>${rows.join('')}</tbody>
  </table>
  ${comparison.awardFigures === null ? '' : figuresHtml(comparison.awardFigures)}`;
};

const awardSheetHtml = (
  paper: AdministrationRfqAwardSheetPaperDto,
  labels: Pick<PaperWindowLabels, 'print' | 'close'>,
): string => {
  const title = word(`${A}.title`);
  // It prints from the close of bidding, so its RFQ has a number.
  const reference = ltr(paper.number ?? '');
  return administrationPaperDocument({
    title: `${title} ${paper.number ?? ''}`.trim(),
    reference,
    office: word('administration.paper.department.procurement'),
    footer: paper.number,
    style: AWARD_STYLE,
    labels,
    body: `<div>
  <h1>${esc(title)}</h1>
  <p class="number-line">${reference}${cancelledOn(paper)}</p>
  <div class="facts">
    ${commonFacts(paper)}
    ${
      paper.awardedAt === null
        ? ''
        : fact(word(`${A}.awardedOn`), esc(formatYmd(cairoYmd(new Date(paper.awardedAt)), 'ar')))
    }
  </div>
  <h2>${esc(word(`${A}.offers`))}</h2>
  ${paper.comparison.lines.map((line, index) => offersTable(line, index, paper)).join('\n  ')}
  <h2>${esc(word(`${A}.quotations`))}</h2>
  ${quotationsTable(paper)}
  ${awardHtml(paper)}
  <div class="award-close">${signs(paper)}</div>
  </div>`,
  });
};

/** The printable award sheet. Exported for its own spec, as the request is. */
export const buildRfqAwardSheetHtml = (
  paper: AdministrationRfqAwardSheetPaperDto,
  labels: Pick<PaperWindowLabels, 'print' | 'close'>,
): string => withLatinFigures(() => awardSheetHtml(paper, labels));

// ── The print ────────────────────────────────────────────────────────────────

/**
 * The whole print of either paper, start to finish: the tab first, while the click still counts as the
 * reader's, then the paper. Answers the paper that was printed, or null when the browser refused the
 * tab — and then nothing is asked. A paper that is refused closes the tab and rethrows, so no empty tab
 * is left.
 */
export const printRfqPaper = async <TPaper extends AdministrationRfqPaperDto>(
  load: () => Promise<TPaper>,
  labels: PaperWindowLabels,
): Promise<TPaper | null> => {
  const win = openPrintWindow(labels.waiting);
  if (win === null) return null;
  try {
    const paper: TPaper = await load();
    writePrintWindow(
      win,
      paper.kind === 'request'
        ? buildRfqRequestHtml(paper, labels)
        : buildRfqAwardSheetHtml(paper, labels),
    );
    return paper;
  } catch (error) {
    win.close();
    throw error;
  }
};
