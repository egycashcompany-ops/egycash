// «تسوية مخزنية», the paper of a stock adjustment (P5 plan §8.1; design §11.4): «غير معتمد» while it awaits its
// decision, so that it can be signed first, and no mark once it is posted; which way each quantity goes, and
// why, with no price; each step approved, with who approved it, on which day; and two blocks to sign. Its fixed
// words are written out here, since a paper that lost one would still match the dictionary it came from.
import { describe, expect, it, vi } from 'vitest';
import { type AdministrationStockAdjustmentPaperDto } from '@ecms/contracts';
import { ARABIC_INDIC_FIGURE, withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import {
  between,
  closeOf,
  describePrint,
  expectNoMoney,
  expectOneTable,
  expectTypedTextSafe,
  headsOf,
  LABELS,
  placesOf,
  rowsOf,
  says,
  sheet,
  signaturesOf,
  typed,
} from '../paper-fixtures';
import { adjustmentPaper, adjustmentPaperLine, adjustmentPaperPending } from '../stock-fixtures';
import { formatYmd } from './purchase-request-view';
import { buildStockAdjustmentHtml, printStockAdjustmentPaper } from './stock-adjustment-print';

vi.mock('../../../shared/lib/print-window', () => ({
  openPrintWindow: vi.fn(),
  writePrintWindow: vi.fn(),
}));

const paper = (over: Partial<AdministrationStockAdjustmentPaperDto> = {}): string =>
  buildStockAdjustmentHtml(adjustmentPaper(over), LABELS);

describe('what the paper is', () => {
  it('is «غير معتمد» in its five places while it awaits its decision', () => {
    expect(placesOf(buildStockAdjustmentHtml(adjustmentPaperPending(), LABELS))).toEqual({
      line: 'ADJ-2026-000001 — غير معتمد',
      toolbar: 'ADJ-2026-000001 — غير معتمد',
      tab: 'تسوية مخزنية ADJ-2026-000001 — غير معتمد',
      foot: 'EGYCASH | ADJ-2026-000001 | غير معتمد',
      everyPage: 'ADJ-2026-000001 — غير معتمد — ',
    });
  });

  it('is «غير معتمد» until its last approval, whoever approved it so far', () => {
    const { approvals } = adjustmentPaper();
    expect(approvals).toHaveLength(1);
    const html = buildStockAdjustmentHtml(adjustmentPaperPending({ approvals }), LABELS);
    expect(placesOf(html).line).toBe('ADJ-2026-000001 — غير معتمد');
    expect(says(html)).toContain('مسار الموافقة');
  });

  it('is its number alone once it is posted: nobody counts it', () => {
    expect(placesOf(paper())).toEqual({
      line: 'ADJ-2026-000001',
      toolbar: 'ADJ-2026-000001',
      tab: 'تسوية مخزنية ADJ-2026-000001',
      foot: 'EGYCASH | ADJ-2026-000001',
      everyPage: 'ADJ-2026-000001 — ',
    });
    expect(says(paper())).not.toContain('معتمد');
  });

  it('has its title, comes from the warehouses, and says its warehouse beside its day', () => {
    expect(sheet(paper())).toContain('<h1>تسوية مخزنية</h1>');
    expect(sheet(paper())).toContain('<p class="office">المخازن</p>');
    expect(headsOf(paper())).toEqual([
      'المخزن: مخزن القاهرة الرئيسي CAI-01 — القاهرة',
      `التاريخ: ${formatYmd('2026-12-18', 'ar')}`,
    ]);
  });
});

describe('its lines', () => {
  it('say which way each quantity goes, with no sign, and why, in the adjustment’s own words', () => {
    const html = paper({
      lines: [
        adjustmentPaperLine({ qty: 1250.5 }),
        // A return has this code too, and says «منتهي الصلاحية» of it.
        adjustmentPaperLine({ kind: 'writeOff', reasonCode: 'expired', unitName: null }),
        adjustmentPaperLine({ kind: 'adjustmentOut', reasonCode: 'issuedOnPaper' }),
        adjustmentPaperLine({ kind: 'writeOff', reasonCode: 'other', reason: 'تلف أثناء النقل' }),
        // One the screens have no words for yet: the key must not be printed in their place.
        adjustmentPaperLine({ kind: 'writeOff', reasonCode: 'later' as never }),
      ],
    });
    expect(rowsOf(html)).toEqual([
      ['م', 'الصنف', 'الوحدة', 'النوع', 'الكمية', 'السبب'],
      ['1', 'ورق تصوير ITM-00001', 'رزمة', 'تسوية بالزيادة', '1,250.5', 'عينات أو تبرعات'],
      ['2', 'ورق تصوير ITM-00001', '—', 'هالك', '5', 'انتهاء صلاحية'],
      ['3', 'ورق تصوير ITM-00001', 'رزمة', 'تسوية بالنقص', '5', 'صُرف على الورق'],
      ['4', 'ورق تصوير ITM-00001', 'رزمة', 'هالك', '5', 'أخرى تلف أثناء النقل'],
      ['5', 'ورق تصوير ITM-00001', 'رزمة', 'هالك', '5', '—'],
    ]);
  });

  it('are one table however many they are, with no total and no price', () => {
    const html = paper({ lines: Array.from({ length: 100 }, () => adjustmentPaperLine()) });
    expectOneTable(html, 'adjustment', 100);
    expectNoMoney(html);
  });
});

describe('what it closes on', () => {
  it('is each step approved, by its own caption, with who approved it and the Cairo day', () => {
    const [approval] = adjustmentPaper().approvals;
    if (approval === undefined) throw new Error('the fixture has an approval');
    const html = paper({
      notes: 'بعد جرد المخزن',
      approvals: [
        // 22:30 in UTC on the 18th is half past midnight on the 19th in Cairo.
        { ...approval, decidedAt: '2026-12-18T22:30:00.000Z' },
        { stepLabel: null, deciderName: null, decidedAt: '2026-12-20T09:00:00.000Z' },
      ],
    });
    expect(between(html, '<div class="award-close">', '<div class="signs">')).toBe(
      `مسار الموافقة مدير المخازن: سارة نبيل — ${formatYmd('2026-12-19', 'ar')} صاحب القرار: — — ${formatYmd('2026-12-20', 'ar')}`,
    );
    expect(closeOf(html).map((part) => /^<\w+ class="([\w-]+)"/u.exec(part)?.[1])).toEqual([
      'paper-notes',
      'award-close',
    ]);
  });

  it('has no head over approvals there are none of', () => {
    const html = buildStockAdjustmentHtml(adjustmentPaperPending(), LABELS);
    expect(sheet(html)).not.toContain('<h2>');
    expect(closeOf(html).at(-1)).toMatch(/^<div class="award-close"><div class="signs">/u);
  });

  it('is the keeper and whoever submitted it by name, and no approver', () => {
    expect(signaturesOf(paper())).toEqual([
      ['keeper', 'أمين المخزن الاسم: كريم فؤاد التوقيع:'],
      ['submittedBy', 'مقدِّم التسوية الاسم: هالة نبيل التوقيع:'],
    ]);
    expect(signaturesOf(paper({ keeperName: null }))[0]?.[1]).toBe('أمين المخزن الاسم: التوقيع:');
  });
});

describe('the page', () => {
  it('makes everything typed or stored safe', () => {
    // The number's four places; the warehouse (3); the line (4); the notes (1); the approval (2); the two
    // names (2).
    expectTypedTextSafe(
      paper({
        number: typed.text,
        warehouse: { code: typed.text, name: typed.name, branchName: typed.name },
        lines: [
          adjustmentPaperLine({
            itemCode: typed.text,
            itemName: typed.name,
            unitName: typed.name,
            reasonCode: 'other',
            reason: typed.text,
          }),
        ],
        notes: typed.text,
        approvals: [
          {
            stepLabel: typed.name,
            deciderName: typed.text,
            decidedAt: '2026-12-19T09:00:00.000Z',
          },
        ],
        keeperName: typed.text,
        submittedByName: typed.text,
      }),
      16,
    );
  });

  it('is the same paper for a reader who chose Arabic-Indic digits', () => {
    const latin = withReaderDigits('latn', () => paper());
    const arabic = withReaderDigits('arab', () => paper());
    expect(arabic).toBe(latin);
    expect(arabic).not.toMatch(ARABIC_INDIC_FIGURE);
  });
});

describePrint({
  print: printStockAdjustmentPaper,
  build: buildStockAdjustmentHtml,
  paper: adjustmentPaper(),
});
