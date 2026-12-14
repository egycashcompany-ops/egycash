// The gold papers — receipts, the key slip, the statements, the drawer minutes and the monthly
// closing — are files the browser makes, so Latin for everyone, whoever prints them (the owner's
// answer C of 8 December 2026). The letterhead's day is the one figure the paper writes for
// itself: it is written inside `withLatinFigures`, and pinned to no Arabic tag.
import { describe, expect, it, vi } from 'vitest';
import {
  ARABIC_INDIC_FIGURE,
  builtForBothReaders,
} from '../../../shared/lib/reader-digits-fixture';
import {
  printDrawerAuditHtml,
  printFundClosingHtml,
  printReceiptHtml,
  printReportHtml,
} from './gold-print';

const { written } = vi.hoisted(() => ({ written: [] as string[] }));
vi.mock('../../../shared/lib/print-window', () => ({
  openPrintDocument: (html: string) => {
    written.push(html);
    return {} as Window;
  },
}));

/** Every gold paper once, with invented values, as the screens hand them in. */
const printAll = (): string[] => {
  written.length = 0;
  printReceiptHtml({
    title: 'إيصال تجريبي',
    number: 'RCV-0001',
    meta: [['التاريخ', '7 نوفمبر 2026']],
    table: { head: ['الوزن', 'العدد'], rows: [['1,250.00', 4]], total: ['1,250.00', 4] },
  });
  printReportHtml({
    title: 'تقرير تجريبي',
    subtitle: 'نوفمبر 2026',
    table: { head: ['الشهر', 'العدد'], rows: [['2026-11', 12]] },
  });
  printDrawerAuditHtml({
    drawerNumber: 12,
    company: 'شركة تجريبية',
    bars: [
      { metalType: 'gold', weight: 100 },
      { metalType: 'gold', weight: 100 },
    ],
    metalLabel: () => 'ذهب',
  });
  printFundClosingHtml({
    funds: [
      {
        name: 'صندوق تجريبي',
        rows: [
          {
            year: 2026,
            month: 11,
            inCount: 3,
            outCount: 1,
            inWeight: 300,
            outWeight: 100,
            netWeight: 200,
            balanceCount: 2,
            balanceWeight: 200,
          },
        ],
      },
    ],
  });
  return [...written];
};

describe('the gold papers', () => {
  it('print every paper, the letterhead’s day in Latin digits', () => {
    const papers = printAll();
    expect(papers).toHaveLength(4);
    expect(papers[0]).toMatch(/\d{4}\/\d{2}\/\d{2}/u);
  });

  it('are the same papers, Latin, for a reader who chose Arabic-Indic', () => {
    const { latin, arabic } = builtForBothReaders(printAll);
    expect(arabic).toEqual(latin);
    expect(arabic.join('\n')).not.toMatch(ARABIC_INDIC_FIGURE);
  });
});
