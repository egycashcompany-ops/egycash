// The comparison as a CSV file (P3 plan §8.4): `rfq-comparison.ts`'s answer, one row per offer, so the
// file and the screen are one reading of the rules. Built in memory before the first header is sent
// (§1.4 item 10), since a comparison is bounded and has no cursor to stream; sent and audited in the
// shape of ATM's register export.
//
// A LINE NOBODY OFFERED FOR HAS NO ROW: a row is an offer, and `rowCount` counts them. Each row
// carries its RFQ line's number, as the request's paper prints it, so a missing number is that line.
//
// IN THE READER'S LANGUAGE, their account's: the headers, the names and the yes and no, as the
// attendance report has them. What a spreadsheet counts or sorts is written one way in both: a
// quantity in plain digits, an amount in pounds with two decimals, a day as YYYY-MM-DD. What nobody
// said is left empty.
//
// EVERY CELL passes the formula guard, then the escaping. A negative adjustment is a number, which
// the guard lets through: it is a value to add up, and an apostrophe would make it text. What a person
// typed is kept from becoming one: a size of `1/2` would open as a date.
import { type Response } from 'express';
import { asciiDigits, fromMinorUnits, type Locale } from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { csvEscape, guardCsvFormula } from '../../../../shared/utils/csv';
import { drainingWriter } from '../../../../shared/utils/draining-writer';
import { isHeadRequest } from '../../../../shared/utils/stream-rows';
import type { ComparedOffer, RfqComparison } from './rfq-comparison';
import type { AdministrationRfqDoc, AdministrationRfqLineSub } from './rfq.model';

/** One offer, with the RFQ line it answers and that line's number. */
interface OfferRow extends ComparedOffer {
  no: number;
  line: AdministrationRfqLineSub;
}

interface RfqExportColumn {
  ar: string;
  en: string;
  /** Free text, which stays text: see `retyped`. */
  typed?: true;
  cell: (row: OfferRow, locale: Locale) => string;
}

const YES_NO = { ar: { yes: 'نعم', no: 'لا' }, en: { yes: 'yes', no: 'no' } } as const;

const flag = (value: boolean, locale: Locale): string =>
  value ? YES_NO[locale].yes : YES_NO[locale].no;

const pounds = (minor: number): string => fromMinorUnits(minor).toFixed(2);

/** The columns in their order: the line, the supplier, the offer, its quotation, then the flags. */
export const RFQ_EXPORT_COLUMNS: readonly RfqExportColumn[] = [
  { ar: 'رقم البند', en: 'Line number', cell: ({ no }) => String(no) },
  { ar: 'كود الصنف', en: 'Item code', cell: ({ line }) => line.itemCode },
  { ar: 'الصنف', en: 'Item', typed: true, cell: ({ line }, locale) => line.itemName[locale] },
  {
    ar: 'الوحدة',
    en: 'Unit',
    typed: true,
    cell: ({ line }, locale) => line.unitName?.[locale] ?? '',
  },
  { ar: 'ملاحظات البند', en: 'Line notes', typed: true, cell: ({ line }) => line.notes ?? '' },
  { ar: 'كود المورد', en: 'Supplier code', cell: ({ by }) => by.quotation.supplier.code },
  {
    ar: 'المورد',
    en: 'Supplier',
    typed: true,
    cell: ({ by }, locale) => by.quotation.supplier.name[locale],
  },
  { ar: 'الكمية المطلوبة', en: 'Requested quantity', cell: ({ line }) => String(line.qty) },
  { ar: 'الكمية المعروضة', en: 'Offered quantity', cell: ({ offer }) => String(offer.offeredQty) },
  {
    // Before tax, as are the two after it: a reader who adds them up does not reach the paper's total.
    ar: 'سعر الوحدة قبل الضريبة (بالجنيه)',
    en: 'Unit price before tax (EGP)',
    cell: ({ offer }) => pounds(offer.unitPriceMinor),
  },
  {
    ar: 'إجمالي البند قبل الضريبة (بالجنيه)',
    en: 'Line total before tax (EGP)',
    cell: ({ offer }) => pounds(offer.lineTotalMinor),
  },
  {
    // The whole quotation's, so it repeats on each of its rows.
    ar: 'خصم أو إضافة على العرض كله قبل الضريبة (بالجنيه)',
    en: 'Adjustment to the whole quotation before tax (EGP)',
    cell: ({ by }) => pounds(by.quotation.adjustmentMinor),
  },
  {
    ar: 'ملاحظات العرض',
    en: 'Quotation notes',
    typed: true,
    cell: ({ by }) => by.quotation.notes ?? '',
  },
  {
    ar: 'مدة التوريد (بالأيام)',
    en: 'Lead time (days)',
    cell: ({ offer }) => (offer.leadTimeDays === null ? '' : String(offer.leadTimeDays)),
  },
  {
    ar: 'صالح حتى',
    en: 'Valid until',
    cell: ({ by }) => by.quotation.validUntil.toISOString().slice(0, 10),
  },
  {
    // Empty on a cancelled RFQ, whose offers nobody judged.
    ar: 'عرض صالح',
    en: 'Valid',
    cell: ({ by }, locale) => (by.valid === null ? '' : flag(by.valid, locale)),
  },
  { ar: 'منتهي الصلاحية', en: 'Expired', cell: ({ by }, locale) => flag(by.expired, locale) },
  {
    ar: 'ملف العرض غير متاح',
    en: 'File unavailable',
    cell: ({ by }, locale) => flag(by.fileUnavailable, locale),
  },
  {
    ar: 'ملف العرض محظور',
    en: 'File blocked',
    cell: ({ by }, locale) => flag(by.fileBlocked, locale),
  },
  {
    ar: 'المورد موقوف',
    en: 'Supplier retired',
    cell: ({ by }, locale) => flag(by.supplierInactive, locale),
  },
  {
    ar: 'كمية جزئية',
    en: 'Partial quantity',
    cell: ({ partial }, locale) => flag(partial, locale),
  },
  { ar: 'أقل سعر', en: 'Lowest price', cell: ({ lowest }, locale) => flag(lowest, locale) },
  { ar: 'تمت الترسية', en: 'Awarded', cell: ({ awarded }, locale) => flag(awarded, locale) },
];

/**
 * Text that a spreadsheet would turn into a date, a time or another number: digits and their marks
 * alone, `1/2`, `10:30`, `50%`, `0105`, or `(1)`, which it takes for -1; and `1E5`. Arabic digits count
 * as the Latin ones do, since a reader whose spreadsheet is in Arabic has «١/٢» read as a date too. A
 * plain number is read as the number it is, up to the fifteen digits a spreadsheet keeps.
 */
const retyped = (text: string): boolean => {
  const digits = asciiDigits(text);
  if (/^\d[\d.]*e[+-]?\d+$/i.test(digits)) return true;
  return /^[( ]*\d[\d ,./:%()-]*$/.test(digits) && !/^(0|[1-9]\d{0,14})(\.\d+)?$/.test(digits);
};

const cellText = ({ typed, cell }: RfqExportColumn, row: OfferRow, locale: Locale): string => {
  const text = cell(row, locale);
  return typed === true && retyped(text) ? `'${text}` : text;
};

const csvLine = (cells: readonly string[]): string =>
  `${cells.map((cell) => csvEscape(guardCsvFormula(cell))).join(',')}\n`;

/** The file's lines: its headers behind the mark Excel reads the Arabic by, then a row per offer. */
export const rfqExportLines = (
  comparison: RfqComparison,
  locale: Locale,
): { header: string; rows: string[] } => ({
  header: `\uFEFF${csvLine(RFQ_EXPORT_COLUMNS.map((column) => column[locale]))}`,
  rows: comparison.lines.flatMap(({ line, offers }, at) =>
    offers.map((offer) => {
      const row = { ...offer, line, no: at + 1 };
      return csvLine(RFQ_EXPORT_COLUMNS.map((column) => cellText(column, row, locale)));
    }),
  ),
});

/** The number is the server's own, letters, digits and hyphens; a draft has none. */
export const rfqExportFileName = ({ number }: Pick<AdministrationRfqDoc, 'number'>): string =>
  `rfq-comparison-${number ?? 'draft'}.csv`;

/**
 * Send the file, and audit it once it has gone. A download the client left part-way, or that broke,
 * is audited too, with the rows handed over before it ended.
 */
export const sendRfqExport = async (
  res: Response,
  { rfq, comparison }: { rfq: AdministrationRfqDoc; comparison: RfqComparison },
  locale: Locale,
): Promise<void> => {
  const { header, rows } = rfqExportLines(comparison, locale);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${rfqExportFileName(rfq)}"`);
  res.setHeader('Cache-Control', 'private, no-store');

  // A HEAD request gets the headers alone, and nothing is audited: see `isHeadRequest`.
  if (isHeadRequest(res)) {
    res.end();
    return;
  }

  // Made before the first write: see `drainingWriter`. A false from it means the client has gone.
  const write = drainingWriter(res);
  let rowCount = 0;
  let completed = false;
  try {
    let open = await write(header);
    for (const row of rows) {
      open = open && (await write(row));
      if (!open) break;
      rowCount += 1;
    }
    completed = open;
    res.end();
  } finally {
    await auditService.record({
      entityRef: { moduleId: 'administration', entityType: 'rfq', entityId: 'export' },
      action: 'export',
      changes: [
        { field: 'rowCount', old: null, new: rowCount },
        { field: 'completed', old: null, new: completed },
        {
          field: 'filter',
          old: null,
          new: JSON.stringify({ rfqId: String(rfq._id), number: rfq.number }),
        },
      ],
    });
  }
};
