// How the supplier screens show a supplier (design §6.8, §11.5, §13.6 B): pure, so a spec proves
// each rule without a browser.
//
//   • A PHONE IS MASKED IN THE REGISTER (§6.8: phones are PII, masked in lists and never in a URL),
//     in the shape the security architecture writes for a list view — the first three digits and
//     the last four, every other digit a star (`298*******4567`). The record's own page shows it
//     whole: that is the page a reader opens to call the supplier.
//   • A PAPER'S SCAN STATE decides what it offers (§11.5): a clean or unscanned file opens; one
//     still being scanned waits, and the page reads again with backoff, because no signal is sent
//     when the scanner answers; a blocked file never opens; a file gone or archived (no state) says
//     «الملف غير متاح». Any of them can be removed by a writer.
import {
  ADMINISTRATION_MAX_LIST_ATTACHMENTS,
  type AdministrationSupplierAttachmentDto,
  type AdministrationSupplierDto,
  type Locale,
} from '@ecms/contracts';
import { localized } from '../../../shared/lib/format';
import { nextScanWait as nextWait, type ScanWait } from '../../../shared/lib/stored-file';

// ── Phones in the register ──────────────────────────────────────────────────

/** Digits shown at each end of a masked phone: `298*******4567`. */
const SHOWN_START = 3;
const SHOWN_END = 4;

/**
 * A digit in any script: a phone is stored as typed (the contract trims it, nothing more), and an
 * Arabic keyboard types «٠١٠…» — `\d` reads only 0–9, even with the `u` flag.
 */
const DIGIT = /\p{Nd}/u;

/**
 * A phone as the register shows it: its digits masked but the first three and the last four, its
 * spaces, dashes and `+` kept so it still reads as the number it is. A short number — seven digits
 * or fewer, where three and four would show it whole — keeps only its last half, so no phone is
 * ever shown in full in a list. Latin, Arabic-Indic and Persian digits are masked alike.
 */
export const maskPhone = (phone: string): string => {
  const value = phone.trim();
  const digits = [...value].filter((char) => DIGIT.test(char)).length;
  const long = digits > SHOWN_START + SHOWN_END;
  const start = long ? SHOWN_START : 0;
  const end = long ? SHOWN_END : Math.floor(digits / 2);
  let seen = 0;
  return [...value]
    .map((char) => {
      if (!DIGIT.test(char)) return char;
      seen += 1;
      return seen <= start || seen > digits - end ? char : '*';
    })
    .join('');
};

// ── Categories ──────────────────────────────────────────────────────────────

/** The names of the categories a supplier supplies, in its own order; a vanished one is skipped. */
export const supplierCategoryNames = (
  supplier: Pick<AdministrationSupplierDto, 'categories'>,
  locale: Locale,
): string[] =>
  supplier.categories.flatMap((category) =>
    category.name === null ? [] : [localized(category.name, locale)],
  );

// ── Papers ──────────────────────────────────────────────────────────────────
//
// What a paper's scan state offers, its size and the wait while it is scanned are shared code
// (`shared/lib/stored-file.ts`), read from here by the module.
export {
  PAPER_CHIPS,
  paperSize,
  paperState,
  scanRecheckDelay,
  type PaperChip,
  type ScanWait,
} from '../../../shared/lib/stored-file';

/** Is the supplier's list full (§11.4: at most 20)? Then no paper is offered to be added. */
export const papersFull = (papers: readonly AdministrationSupplierAttachmentDto[]): boolean =>
  papers.length >= ADMINISTRATION_MAX_LIST_ATTACHMENTS;

/** The scan wait after a read at `now` (ms), over the module's attachments. */
export const nextScanWait = (
  papers:
    readonly Pick<AdministrationSupplierAttachmentDto, 'attachmentId' | 'scanStatus'>[] | undefined,
  now: number,
  wait: ScanWait | undefined,
): ScanWait | undefined =>
  nextWait(
    papers?.map((paper) => ({ id: paper.attachmentId, scanStatus: paper.scanStatus })),
    now,
    wait,
  );
