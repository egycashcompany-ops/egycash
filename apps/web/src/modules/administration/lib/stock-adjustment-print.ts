// «تسوية مخزنية», the paper of a stock adjustment (P5 plan §8.1; design §11.4), on the module's letterhead,
// from the warehouses: what is added to a store or taken off it, and why. The keeper signs it, then whoever
// submitted it, both by name.
//
// It prints before the decision too, so that it can be signed and filed first, and then says «غير معتمد»;
// once posted it bears no mark, for the approvals on it say the rest. An approver has no line to sign: each
// step they approved is printed with their name and its day. A form, not a paper of record: nobody counts it.
//
// Arabic whoever prints it, and Latin digits for everyone (`withLatinFigures`), as every file the
// browser makes. The page carries no script; the tab goes through the letterhead's one print.
import {
  type AdministrationStockAdjustmentPaperDto,
  type AdministrationStockAdjustmentPaperLineDto,
} from '@ecms/contracts';
import { formatNumber, withLatinFigures } from '../../../shared/lib/format';
import {
  dateFact,
  esc,
  itemCells,
  printAdministrationPaper,
  reasonCell,
  signBlock,
  storeFact,
  warehousePaper,
  word,
  type PaperWindowLabels,
} from './administration-letterhead';
import { stockReasonKey } from './stock-view';

const A = 'administration.stockAdjustments';
/** The words an RFQ's paper has already. */
const R = 'administration.rfqs.paper';

const COLUMNS = [
  ['n', `${R}.columns.n`],
  ['item', `${R}.columns.item`],
  ['unit', `${R}.columns.unit`],
  ['kind', `${A}.lines.kind`],
  ['qty', `${A}.lines.qty`],
  ['reason', `${A}.lines.reasonCode`],
] as const;

/** The kind has a column of its own. On a phone, never on the paper, the short columns keep their heads whole. */
const ADJUSTMENT_STYLE = `  .lines.adjustment { font-size: 11pt; }
  .lines.adjustment col.n { width: 6%; }
  .lines.adjustment col.item { width: 31%; }
  .lines.adjustment col.unit, .lines.adjustment col.qty { width: 11%; }
  .lines.adjustment col.kind { width: 17%; }
  .lines.adjustment col.reason { width: 24%; }
  @media screen and (max-width: 860px) {
    .lines.adjustment { font-size: 8pt; }
    .lines.adjustment th { padding: 1mm 0.5mm; }
    .lines.adjustment col.item { width: 26%; }
    .lines.adjustment col.unit { width: 13%; }
    .lines.adjustment col.qty { width: 14%; }
    .lines.adjustment .code { font-size: 7pt; }
  }
`;

/** The kind says which way the quantity goes: a quantity bears no sign. */
const row = (line: AdministrationStockAdjustmentPaperLineDto, index: number): string =>
  `<tr>${itemCells(line, index)}<td>${esc(word(`administration.stock.kind.${line.kind}`))}</td><td class="qty">${formatNumber(line.qty, 'ar')}</td><td>${reasonCell(
    stockReasonKey(line.reasonCode, line.kind),
    line.reason,
  )}</td></tr>`;

/** «تسوية مخزنية» as a standalone printable page, in Arabic with Latin digits for every reader. */
export const buildStockAdjustmentHtml = (
  paper: AdministrationStockAdjustmentPaperDto,
  labels: Pick<PaperWindowLabels, 'print' | 'close'>,
): string =>
  withLatinFigures(() =>
    warehousePaper({
      title: word(`${A}.paper.title`),
      number: paper.number,
      mark:
        paper.status === 'posted' ? null : word('administration.purchaseOrders.paper.notApproved'),
      heads: [[storeFact(paper.warehouse)], dateFact(paper.businessDate)],
      lines: ['adjustment', COLUMNS, paper.lines.map(row)],
      notes: paper.notes,
      approvals: paper.approvals,
      keeperName: paper.keeperName,
      signatures: [
        signBlock('submittedBy', word(`${A}.paper.signature.submittedBy`), paper.submittedByName),
      ],
      style: ADJUSTMENT_STYLE,
      labels,
    }),
  );

/** The adjustment's print, start to finish (`printAdministrationPaper`): nobody counts it. */
export const printStockAdjustmentPaper = (
  load: () => Promise<AdministrationStockAdjustmentPaperDto>,
  labels: PaperWindowLabels,
): Promise<AdministrationStockAdjustmentPaperDto | null> =>
  printAdministrationPaper(load, buildStockAdjustmentHtml, labels);
