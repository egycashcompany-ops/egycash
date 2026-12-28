// «إذن استلام», the paper of a goods receipt (P5 plan §8.1; OD-59), on the module's letterhead, from the
// warehouses: what came on an order, what of it was accepted, and what was refused and why. The keeper signs
// it, then whoever posted it, both by name, and whoever delivered the goods beside a line of their own.
//
// A PAPER OF RECORD: the server counts each print, so the paper says which one it is, the original or a
// numbered copy. A draft's is a preview, «مسودة», with no number, no day and no name, and counts for nothing.
//
// Arabic whoever prints it, and Latin digits for everyone (`withLatinFigures`), as every file the
// browser makes. The page carries no script; the tab goes through the letterhead's one print.
import {
  type AdministrationGoodsReceiptPaperDto,
  type AdministrationGoodsReceiptPaperLineDto,
} from '@ecms/contracts';
import { formatNumber, withLatinFigures } from '../../../shared/lib/format';
import {
  copyMark,
  dateFact,
  fact,
  itemCells,
  ltr,
  named,
  printAdministrationPaper,
  reasonCell,
  signBlock,
  storeFact,
  warehousePaper,
  word,
  type PaperWindowLabels,
} from './administration-letterhead';

const G = 'administration.goodsReceipts';
/** The words an order's paper and an RFQ's have already. */
const O = 'administration.purchaseOrders';
const R = 'administration.rfqs.paper';

const COLUMNS = [
  ['n', `${R}.columns.n`],
  ['item', `${R}.columns.item`],
  ['unit', `${R}.columns.unit`],
  ['delivered', `${G}.lines.delivered`],
  ['accepted', `${G}.lines.accepted`],
  ['refused', `${G}.lines.refused`],
  ['reason', `${G}.lines.reasonCode`],
] as const;

/**
 * Three quantities beside the reason leave the item less room than the shared widths give it. On a phone,
 * never on the paper, the short columns keep their heads whole.
 */
const RECEIPT_STYLE = `  .lines.receipt { font-size: 11pt; }
  .lines.receipt col.n { width: 6%; }
  .lines.receipt col.item { width: 28%; }
  .lines.receipt col.unit { width: 10%; }
  .lines.receipt col.delivered, .lines.receipt col.accepted, .lines.receipt col.refused { width: 12%; }
  .lines.receipt col.reason { width: 20%; }
  @media screen and (max-width: 860px) {
    .lines.receipt { font-size: 8pt; }
    .lines.receipt th { padding: 1mm 0.5mm; }
    .lines.receipt col.item { width: 22%; }
    .lines.receipt col.unit { width: 13%; }
    .lines.receipt col.delivered, .lines.receipt col.accepted, .lines.receipt col.refused { width: 14%; }
    .lines.receipt col.reason { width: 17%; }
    .lines.receipt .code { font-size: 7pt; }
  }
`;

const row = (line: AdministrationGoodsReceiptPaperLineDto, index: number): string =>
  `<tr>${itemCells(line, index)}${[line.deliveredQty, line.acceptedQty, line.rejectedQty]
    .map((qty) => `<td class="qty">${formatNumber(qty, 'ar')}</td>`)
    .join('')}<td>${reasonCell(
    line.reasonCode === null ? null : `${G}.rejectionReasons.${line.reasonCode}`,
    line.reason,
  )}</td></tr>`;

/** «إذن استلام» as a standalone printable page, in Arabic with Latin digits for every reader. */
export const buildGoodsReceiptHtml = (
  paper: AdministrationGoodsReceiptPaperDto,
  labels: Pick<PaperWindowLabels, 'print' | 'close'>,
): string =>
  withLatinFigures(() =>
    warehousePaper({
      title: word(`${G}.paper.title`),
      number: paper.number,
      mark: paper.printNumber === null ? word(`${R}.draft`) : copyMark(paper.printNumber),
      heads: [
        [
          fact(word(`${O}.fields.supplier`), named(paper.supplier.name, paper.supplier.code)),
          fact(word(`${O}.sections.order`), ltr(paper.purchaseOrderNumber)),
          fact(
            word(`${G}.fields.deliveryNoteNo`),
            paper.deliveryNoteNo === null ? '—' : ltr(paper.deliveryNoteNo),
          ),
        ],
        [...dateFact(paper.businessDate), storeFact(paper.warehouse)],
      ],
      lines: ['receipt', COLUMNS, paper.lines.map(row)],
      notes: paper.notes,
      keeperName: paper.keeperName,
      signatures: [
        signBlock('postedBy', word(`${G}.paper.signature.postedBy`), paper.postedByName),
        signBlock('deliveredBy', word(`${G}.paper.signature.deliveredBy`), null),
      ],
      style: RECEIPT_STYLE,
      labels,
    }),
  );

/** The receipt's print, start to finish (`printAdministrationPaper`): one of record is counted. */
export const printGoodsReceiptPaper = (
  load: () => Promise<AdministrationGoodsReceiptPaperDto>,
  labels: PaperWindowLabels,
): Promise<AdministrationGoodsReceiptPaperDto | null> =>
  printAdministrationPaper(
    load,
    buildGoodsReceiptHtml,
    labels,
    ({ printNumber }) => printNumber !== null,
  );
