// The key-handover slip («إيصال تسليم مفتاح») — what the two print buttons of «المفاتيح» put on
// paper: the company, the holder, the vault and drawer, who handed it over, when, and the pledge.
//
// A paper is a file the browser makes, so it is Latin for everyone, whoever prints it (the owner's
// answer C of 8 December 2026). Its one figure that follows the reader on the screen — the date —
// is therefore written HERE, inside `withLatinFigures`, from the record's own instant, never handed
// in already formatted by a screen in the reader's digits.
import { type Locale } from '@ecms/contracts';
import { withLatinFigures } from '../../../shared/lib/format';
import { fmtDateTime } from './gold-format';
import { printReceiptHtml } from './gold-print';

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** What the slip names — the names as the screen has them, and the instant it was handed over. */
export interface KeySlipFacts {
  company: string;
  holder: string;
  vault: string;
  /** The drawer's label, «درج 12» — an identifier, as the screen writes it. */
  drawer: string;
  handedBy: string;
  /** When the key was handed over: an ISO instant. */
  at: string;
  notes: string;
}

/** The receipt the slip prints — every word and the date, built inside the wrap. */
export const keySlipReceipt = (
  slip: KeySlipFacts,
  t: Translate,
  locale: Locale,
): Parameters<typeof printReceiptHtml>[0] =>
  withLatinFigures(() => ({
    title: t('gold.keys.printTitle'),
    number: '',
    meta: [
      [t('gold.keys.company'), slip.company],
      [t('gold.keys.holder'), slip.holder],
      [t('gold.common.vault'), slip.vault],
      [t('gold.common.drawer'), slip.drawer],
      [t('gold.keys.handedBy'), slip.handedBy],
      [t('gold.common.date'), fmtDateTime(slip.at, locale)],
    ],
    footer: slip.notes === '' ? t('gold.keys.printPledge') : slip.notes,
  }));

/** Print the slip; false when the popup was blocked. */
export const printKeySlip = (slip: KeySlipFacts, t: Translate, locale: Locale): boolean =>
  withLatinFigures(() => printReceiptHtml(keySlipReceipt(slip, t, locale)));
