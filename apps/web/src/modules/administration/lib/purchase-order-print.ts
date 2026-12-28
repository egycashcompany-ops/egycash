// «أمر شراء», the paper a supplier is handed of their order (P4 plan §8.3, §8.4): who it is for, what is
// bought of them at what price and into which store, what it comes to, its terms, who approved it, and the
// signatures, the supplier's own last. It is composed from the print route's answer and from nothing else.
//
// ITS MARK SAYS WHAT IT IS, in the number's line, in the toolbar, in the tab's title, at the foot and at
// the bottom of every page: «مسودة» or «غير معتمد» on a preview, which is not counted; «أصل» on the first
// print of an approved order, and «نسخة رقم n» on each one after it, by the server's own count.
//
// One cancelled after its approval is the notice the supplier is handed: «ملغى» before its copy's words,
// with the day it ended and no reason. It ended whole, so it says nothing of a part cancelled before that:
// the part's figures alone would read as all that was cancelled.
//
// WHAT WAS CANCELLED STANDS UNDER WHAT WAS APPROVED while the order stands: a line's quantity and price,
// and the totals, stay as they were approved, with what was cancelled and what stays on order under each.
//
// Arabic whoever prints it, and Latin digits for everyone (`withLatinFigures`), as every file the
// browser makes. The page carries no script; the tab goes through the letterhead's one print.
import {
  type AdministrationPurchaseOrderPaperDto,
  type AdministrationPurchaseOrderPaperLineDto,
} from '@ecms/contracts';
import { formatMoney, formatNumber, withLatinFigures } from '../../../shared/lib/format';
import {
  BLANK,
  HEADS_STYLE,
  PAPER_PARTS_STYLE,
  SHEET_PARTS_STYLE,
  administrationPaperDocument,
  approvedRungs,
  cell,
  copyMark,
  dayOf,
  esc,
  fact,
  facts,
  figure,
  itemCells,
  linesTable,
  ltr,
  notesHtml,
  pageFoot,
  paperNames,
  printAdministrationPaper,
  signBlock,
  signs,
  storeOf,
  word,
  type PaperWindowLabels,
} from './administration-letterhead';
import { remainingTotal, stillOrdered } from './purchase-order-view';
import { formatYmd } from './purchase-request-view';

const P = 'administration.purchaseOrders';
const R = 'administration.rfqs.paper';
const A = 'administration.rfqs.paper.award';
const C = 'administration.rfqs.comparison';
const S = 'administration.suppliers.fields';

/** What this print is: a preview by the order's status, or the first and each later one by its number. */
const markOf = ({
  status,
  printNumber,
}: Pick<AdministrationPurchaseOrderPaperDto, 'printNumber' | 'status'>): string => {
  if (printNumber === null)
    return word(status === 'draft' ? `${R}.draft` : `${P}.paper.notApproved`);
  const copy = copyMark(printNumber);
  return status === 'cancelled' ? `${word(`${R}.cancelled`)} — ${copy}` : copy;
};

const ORDER_STYLE = `  .lines.order { font-size: 11pt; }
  .lines.order col.n { width: 6%; }
  .lines.order col.item { width: 24%; }
  .lines.order col.unit { width: 10%; }
  .lines.order col.qty { width: 11%; }
  .lines.order col.unitPrice { width: 16%; }
  .lines.order col.lineTotal { width: 17%; }
  .lines.order col.warehouse { width: 16%; }
  .lines .cut { display: block; font-size: 9.5pt; white-space: normal; }
  /* Side by side, so that an order of a few lines is signed on the page that lists them: the supplier
     beside the order, and the money beside the terms, which run on under it at the page's full width. */
${HEADS_STYLE}  .sums { display: flow-root; margin-top: 3mm; break-inside: avoid; }
  .facts.money { float: left; width: 46%; margin-right: 6mm; }
  .terms .fact { white-space: pre-line; }
  /* The tab on a phone, never the paper: one fact under another, a figure and a head keep to their column,
     and a long mark takes two lines. */
  @media screen and (max-width: 860px) {
    .heads { display: block; }
    .facts.money { float: none; width: auto; margin-right: 3.7mm; }
    .lines.order { font-size: 8pt; }
    .lines.order col.item { width: 21%; }
    .lines.order col.unit { width: 13%; }
    .lines.order .code, .lines.order .cut { font-size: 7pt; }
    .bar .number { white-space: normal; }
  }
`;

const COLUMNS = [
  ['n', `${R}.columns.n`],
  ['item', `${R}.columns.item`],
  ['unit', `${R}.columns.unit`],
  ['qty', `${R}.columns.qty`],
  ['unitPrice', `${A}.columns.unitPrice`],
  ['lineTotal', `${A}.columns.lineTotal`],
  ['warehouse', `${P}.lines.warehouse`],
] as const;

/** What was cancelled of a line, and what it then comes to, whatever has come of it since. */
const cutOf = ({
  qty,
  cancelledQty,
}: Pick<AdministrationPurchaseOrderPaperLineDto, 'cancelledQty' | 'qty'>): string =>
  cancelledQty === 0
    ? ''
    : [
        word(`${P}.lines.cancelled`, { qty: formatNumber(cancelledQty, 'ar') }),
        word(`${P}.lines.left`, { qty: formatNumber(qty - cancelledQty, 'ar') }),
      ]
        .map((words) => `<span class="cut">${esc(words)}</span>`)
        .join('');

const orderLines = (paper: AdministrationPurchaseOrderPaperDto): string => {
  const { currency } = paper;
  const live = stillOrdered(paper);
  const rows = paper.lines.map(
    (line, index) =>
      `<tr>${itemCells(line, index)}<td class="qty">${formatNumber(line.qty, 'ar')}${live ? cutOf(line) : ''}</td><td class="f">${figure(line.unitPrice, currency)}</td><td class="f">${figure(line.lineTotal, currency)}</td><td>${storeOf(line.warehouse)}</td></tr>`,
  );
  return linesTable('order', COLUMNS, rows);
};

/** Who the order is for, as it kept them, and beside them what it answers. */
const headFacts = ({
  supplier,
  businessDate,
  rfqNumber,
  supplierQuoteRef,
}: AdministrationPurchaseOrderPaperDto): string =>
  `${facts([`<div class="fact to"><b>${esc(word(`${R}.to`))}</b> ${cell(supplier.name.ar)}</div>`])}
  <div class="heads">
  ${facts([
    fact(word(`${S}.commercialRegistry`), cell(supplier.commercialRegistry)),
    fact(word(`${S}.taxNumber`), cell(supplier.taxNumber)),
    fact(word(`${S}.address`), cell(supplier.address)),
  ])}
  ${facts([
    ...(businessDate === null
      ? []
      : [fact(word(`${P}.fields.businessDate`), esc(formatYmd(businessDate, 'ar')))]),
    fact(word(`${P}.fields.rfq`), rfqNumber === null ? '—' : ltr(rfqNumber)),
    fact(word(`${A}.columns.reference`), supplierQuoteRef === null ? '—' : ltr(supplierQuoteRef)),
  ])}
  </div>`;

/** What the order comes to, in the order it adds up, then what was cancelled of one that stands. */
const moneyFacts = (paper: AdministrationPurchaseOrderPaperDto): string => {
  const { adjustment, adjustmentNote, cancelledTotal } = paper;
  const money = (amount: number): string => formatMoney(amount, paper.currency, 'ar');
  const sum = (key: string, words: string): string =>
    fact(word(`${P}.totals.${key}`), `<bdi>${esc(words)}</bdi>`);
  const rows = [
    sum('net', money(paper.netTotal)),
    ...(adjustment === 0
      ? []
      : [
          // In words, since a bare minus could be misread.
          sum(
            'adjustment',
            word(adjustment < 0 ? `${C}.discount` : `${C}.addition`, {
              amount: money(Math.abs(adjustment)),
            }),
          ),
          ...(adjustmentNote === null
            ? []
            : [fact(word(`${P}.totals.adjustmentNote`), cell(adjustmentNote))]),
        ]),
    sum('tax', money(paper.tax)),
    sum('final', money(paper.finalTotal)),
    ...(cancelledTotal > 0 && stillOrdered(paper)
      ? [sum('cancelled', money(cancelledTotal)), sum('remaining', money(remainingTotal(paper)))]
      : []),
  ];
  return facts(rows, ' money');
};

const terms = ({
  expectedDeliveryAt,
  deliveryTerms,
  paymentTerms,
  notes,
}: AdministrationPurchaseOrderPaperDto): string =>
  `${facts(
    [
      fact(
        word(`${P}.fields.delivery`),
        expectedDeliveryAt === null ? BLANK : esc(formatYmd(expectedDeliveryAt, 'ar')),
      ),
      fact(word(`${P}.fields.deliveryTerms`), cell(deliveryTerms)),
      fact(word(`${P}.fields.paymentTerms`), cell(paymentTerms)),
    ],
    ' terms',
  )}
  ${notesHtml(notes)}`;

/**
 * What the paper closes on: each rung that was approved, by its own caption, with who decided it and on
 * which day; then the signatures, the supplier's last. They are one block, since a browser that has to
 * keep the head, the approvals and the signatures together as blocks of their own parts them instead.
 */
const closeHtml = (paper: AdministrationPurchaseOrderPaperDto): string => {
  const supplier = signBlock('supplier', word(`${P}.fields.supplier`), null, [
    word(`${P}.paper.stamp`),
    word(`${R}.date`),
  ]);
  return `<div class="award-close">${approvedRungs(paper.approvals)}${signs(paper, [supplier])}</div>`;
};

const orderHtml = (
  paper: AdministrationPurchaseOrderPaperDto,
  labels: Pick<PaperWindowLabels, 'print' | 'close'>,
): string => {
  const { number, cancelledAt } = paper;
  const mark = markOf(paper);
  const title = word(`${P}.paper.title`);
  const names = paperNames(title, number, mark);
  return administrationPaperDocument({
    ...names,
    office: word('administration.paper.department.procurement'),
    style: `${PAPER_PARTS_STYLE}${SHEET_PARTS_STYLE}${ORDER_STYLE}${pageFoot(number, mark)}`,
    labels,
    body: `<div>
  <h1>${esc(title)}</h1>
  <p class="number-line">${names.reference}${
    cancelledAt === null ? '' : `<br />${esc(word(`${R}.cancelledOn`))}: ${esc(dayOf(cancelledAt))}`
  }</p>
  ${headFacts(paper)}
  ${orderLines(paper)}
  <div class="sums">
  ${moneyFacts(paper)}
  ${terms(paper)}
  </div>
  ${closeHtml(paper)}
  </div>`,
  });
};

/** The printable order. Exported for its own spec — composing it is where the rules live. */
export const buildPurchaseOrderHtml = (
  paper: AdministrationPurchaseOrderPaperDto,
  labels: Pick<PaperWindowLabels, 'print' | 'close'>,
): string => withLatinFigures(() => orderHtml(paper, labels));

/** The order's print, start to finish (`printAdministrationPaper`): one of record is counted. */
export const printPurchaseOrderPaper = (
  load: () => Promise<AdministrationPurchaseOrderPaperDto>,
  labels: PaperWindowLabels,
): Promise<AdministrationPurchaseOrderPaperDto | null> =>
  printAdministrationPaper(
    load,
    buildPurchaseOrderHtml,
    labels,
    ({ printNumber }) => printNumber !== null,
  );
