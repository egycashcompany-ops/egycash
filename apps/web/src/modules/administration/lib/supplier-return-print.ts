// «مرتجع مشتريات», the paper of a supplier return (P5 plan §8.1), on the module's letterhead, from the
// warehouses: what goes back to the supplier of one receipt, and why. The keeper signs it, then whoever posted
// it, both by name, and whoever takes the goods for the supplier beside a line of their own.
//
// A form, not a paper of record: it prints once the return is posted, nobody counts it, and so it bears no
// mark after its number.
//
// Arabic whoever prints it, and Latin digits for everyone (`withLatinFigures`), as every file the
// browser makes. The page carries no script; the tab goes through the letterhead's one print.
import {
  type AdministrationSupplierReturnPaperDto,
  type AdministrationSupplierReturnPaperLineDto,
} from '@ecms/contracts';
import { formatNumber, withLatinFigures } from '../../../shared/lib/format';
import {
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
import { stockReasonKey } from './stock-view';

const S = 'administration.supplierReturns';
/** The words an order's paper and an RFQ's have already. */
const O = 'administration.purchaseOrders';
const R = 'administration.rfqs.paper';

const COLUMNS = [
  ['n', `${R}.columns.n`],
  ['item', `${R}.columns.item`],
  ['unit', `${R}.columns.unit`],
  ['qty', `${S}.lines.qty`],
  ['notes', `${S}.lines.reasonCode`],
] as const;

const row = (line: AdministrationSupplierReturnPaperLineDto, index: number): string =>
  `<tr>${itemCells(line, index)}<td class="qty">${formatNumber(line.qty, 'ar')}</td><td>${reasonCell(
    stockReasonKey(line.reasonCode, 'supplierReturn'),
    line.reason,
  )}</td></tr>`;

/** «مرتجع مشتريات» as a standalone printable page, in Arabic with Latin digits for every reader. */
export const buildSupplierReturnHtml = (
  paper: AdministrationSupplierReturnPaperDto,
  labels: Pick<PaperWindowLabels, 'print' | 'close'>,
): string =>
  withLatinFigures(() =>
    warehousePaper({
      title: word(`${S}.paper.title`),
      number: paper.number,
      mark: null,
      heads: [
        [
          fact(word(`${O}.fields.supplier`), named(paper.supplier.name, paper.supplier.code)),
          fact(word(`${S}.fields.receipt`), ltr(paper.goodsReceiptNumber)),
          fact(word(`${O}.sections.order`), ltr(paper.purchaseOrderNumber)),
        ],
        [...dateFact(paper.businessDate), storeFact(paper.warehouse)],
      ],
      lines: ['return', COLUMNS, paper.lines.map(row)],
      notes: paper.notes,
      keeperName: paper.keeperName,
      signatures: [
        signBlock(
          'postedBy',
          word('administration.goodsReceipts.paper.signature.postedBy'),
          paper.postedByName,
        ),
        signBlock('supplier', word(`${S}.paper.signature.supplier`), null),
      ],
      labels,
    }),
  );

/** The return's print, start to finish (`printAdministrationPaper`): nobody counts it. */
export const printSupplierReturnPaper = (
  load: () => Promise<AdministrationSupplierReturnPaperDto>,
  labels: PaperWindowLabels,
): Promise<AdministrationSupplierReturnPaperDto | null> =>
  printAdministrationPaper(load, buildSupplierReturnHtml, labels);
