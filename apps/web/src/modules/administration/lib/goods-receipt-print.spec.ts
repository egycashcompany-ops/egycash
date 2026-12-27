// «إذن استلام», the paper of a goods receipt (P5 plan §8.1): which one it is, a preview, the original or a
// numbered copy, in each of the five places that say so; whom the goods came from, on what, and into which
// warehouse; what came of each line, with why it was refused, and no price; and three blocks to sign, the
// deliverer's left to them. Its fixed words are written out here, since a paper that lost one would still
// match the dictionary it came from.
import { describe, expect, it, vi } from 'vitest';
import { type AdministrationGoodsReceiptPaperDto } from '@ecms/contracts';
import { ARABIC_INDIC_FIGURE, withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import { receiptPaper, receiptPaperLine, receiptPreview } from '../goods-receipt-fixtures';
import {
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
import { buildGoodsReceiptHtml, printGoodsReceiptPaper } from './goods-receipt-print';
import { formatYmd } from './purchase-request-view';

vi.mock('../../../shared/lib/print-window', () => ({
  openPrintWindow: vi.fn(),
  writePrintWindow: vi.fn(),
}));

const paper = (over: Partial<AdministrationGoodsReceiptPaperDto> = {}): string =>
  buildGoodsReceiptHtml(receiptPaper(over), LABELS);

describe('what the paper is', () => {
  it.each([
    [1, 'أصل'],
    [2, 'نسخة رقم 2'],
    [12, 'نسخة رقم 12'],
  ])('print %d of record is «%s» in its five places', (printNumber, mark) => {
    expect(placesOf(paper({ printNumber }))).toEqual({
      line: `GRN-2026-000001 — ${mark}`,
      toolbar: `GRN-2026-000001 — ${mark}`,
      tab: `إذن استلام GRN-2026-000001 — ${mark}`,
      foot: `EGYCASH | GRN-2026-000001 | ${mark}`,
      everyPage: `GRN-2026-000001 — ${mark} — `,
    });
  });

  it('a draft’s is a preview: «مسودة», with no number, no day and nobody’s name', () => {
    const html = buildGoodsReceiptHtml(receiptPreview(), LABELS);
    expect(placesOf(html)).toEqual({
      line: 'مسودة',
      toolbar: 'مسودة',
      tab: 'إذن استلام — مسودة',
      foot: 'EGYCASH | مسودة',
      everyPage: 'مسودة — ',
    });
    expect(headsOf(html)[1]).toBe('المخزن: مخزن القاهرة الرئيسي CAI-01 — القاهرة');
    expect(signaturesOf(html).map(([, text]) => text)).toEqual([
      'أمين المخزن الاسم: التوقيع:',
      'القائم بالترحيل الاسم: التوقيع:',
      'القائم بالتسليم الاسم: التوقيع:',
    ]);
  });

  it('has its title, and comes from the warehouses', () => {
    expect(sheet(paper())).toContain('<h1>إذن استلام</h1>');
    expect(sheet(paper())).toContain('<p class="office">المخازن</p>');
  });
});

describe('its facts', () => {
  it('are whom the goods came from and on what, beside its day and its warehouse', () => {
    const html = paper();
    expect(headsOf(html)).toEqual([
      'المورد: المتحدة للتوريدات SUP-00001 أمر الشراء: PO-2026-000001 رقم إذن تسليم المورد: DN-4471',
      `التاريخ: ${formatYmd('2026-12-20', 'ar')} المخزن: مخزن القاهرة الرئيسي CAI-01 — القاهرة`,
    ]);
    for (const code of ['SUP-00001', 'PO-2026-000001', 'DN-4471'])
      expect(sheet(html)).toContain(`<bdi dir="ltr">${code}</bdi>`);
    // Nothing on it is in English.
    expect(html).not.toContain('United Supplies');
  });

  it('say «—» for a delivery that came with no note of its supplier’s', () => {
    expect(headsOf(paper({ deliveryNoteNo: null }))[0]).toMatch(/رقم إذن تسليم المورد: —$/u);
  });

  it('stand one under another on a phone alone', () => {
    const html = paper();
    expect(html).toContain('.heads { display: flex; gap: 8mm;');
    expect(html.slice(html.indexOf('@media screen'))).toContain('.heads { display: block; }');
    expect(html).toContain('.bar .number { white-space: normal; }');
  });
});

describe('its lines', () => {
  it('say what came, what was accepted, what was refused, and why, in the receipt’s own words', () => {
    const html = paper({
      lines: [
        receiptPaperLine({ deliveredQty: 1250.5, acceptedQty: 1250.5 }),
        // A code an adjustment has too, in words of its own.
        receiptPaperLine({
          itemCode: 'ITM-00002',
          itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
          unitName: null,
          deliveredQty: 12,
          acceptedQty: 10,
          rejectedQty: 2,
          reasonCode: 'expired',
        }),
        receiptPaperLine({
          acceptedQty: 0,
          rejectedQty: 50,
          reasonCode: 'other',
          reason: 'لون غير مطلوب',
        }),
        // The one a supplier's return has no words for: it shares the others with a receipt.
        receiptPaperLine({ acceptedQty: 45, rejectedQty: 5, reasonCode: 'surplus' }),
      ],
    });
    expect(rowsOf(html)).toEqual([
      ['م', 'الصنف', 'الوحدة', 'المُسلَّم من المورد', 'المقبول', 'المرفوض', 'سبب الرفض'],
      ['1', 'ورق تصوير ITM-00001', 'رزمة', '1,250.5', '1,250.5', '0', '—'],
      ['2', 'أقلام جاف ITM-00002', '—', '12', '10', '2', 'منتهي الصلاحية'],
      ['3', 'ورق تصوير ITM-00001', 'رزمة', '50', '0', '50', 'أخرى لون غير مطلوب'],
      ['4', 'ورق تصوير ITM-00001', 'رزمة', '50', '45', '5', 'زائد عن المطلوب'],
    ]);
    expect(sheet(html)).toContain('أخرى<span class="code"><bdi>لون غير مطلوب</bdi></span>');
  });

  it('say «—» for the reason a draft does not say yet', () => {
    const line = receiptPaperLine({ acceptedQty: 40, rejectedQty: 10 });
    const html = buildGoodsReceiptHtml(receiptPreview({ lines: [line] }), LABELS);
    expect(rowsOf(html)[1]?.slice(3)).toEqual(['50', '40', '10', '—']);
  });

  it('are one table however many they are, with no total and no price', () => {
    const html = paper({ lines: Array.from({ length: 100 }, () => receiptPaperLine()) });
    expectOneTable(html, 'receipt', 100);
    expectNoMoney(html);
  });
});

describe('what it closes on', () => {
  it('is the keeper and whoever posted it by name, and whoever delivered by nobody’s', () => {
    expect(signaturesOf(paper())).toEqual([
      ['keeper', 'أمين المخزن الاسم: كريم فؤاد التوقيع:'],
      ['postedBy', 'القائم بالترحيل الاسم: هالة نبيل التوقيع:'],
      ['deliveredBy', 'القائم بالتسليم الاسم: التوقيع:'],
    ]);
  });

  it('leaves the line of a warehouse without a keeper blank', () => {
    expect(signaturesOf(paper({ keeperName: null }))[0]).toEqual([
      'keeper',
      'أمين المخزن الاسم: التوقيع:',
    ]);
  });

  it('is one block, and says no approval: a receipt has none', () => {
    expect(closeOf(paper())).toEqual([
      expect.stringMatching(/^<div class="award-close"><div class="signs">/u),
    ]);
    expect(sheet(paper())).not.toContain('<h2>');
  });

  it('comes after the notes, on the lines they were typed on, when there are any', () => {
    expect(closeOf(paper({ notes: ' وصلت\nمع السائق ' }))).toEqual([
      '<p class="paper-notes"><b>ملاحظات:</b> <bdi>وصلت\nمع السائق</bdi></p>',
      expect.stringContaining('<div class="award-close">'),
    ]);
    for (const none of [null, '  ']) expect(says(paper({ notes: none }))).not.toContain('ملاحظات');
  });
});

describe('the page', () => {
  it('makes everything typed or stored safe', () => {
    // The number's four places; the order's and the note's (2); the supplier (2); the warehouse (3); the
    // line (4); the notes (1); the two names (2).
    expectTypedTextSafe(
      paper({
        number: typed.text,
        purchaseOrderNumber: typed.text,
        deliveryNoteNo: typed.text,
        supplier: { code: typed.text, name: typed.name },
        warehouse: { code: typed.text, name: typed.name, branchName: typed.name },
        lines: [
          receiptPaperLine({
            itemCode: typed.text,
            itemName: typed.name,
            unitName: typed.name,
            rejectedQty: 1,
            reasonCode: 'other',
            reason: typed.text,
          }),
        ],
        notes: typed.text,
        keeperName: typed.text,
        postedByName: typed.text,
      }),
      18,
    );
  });

  it('is the same paper for a reader who chose Arabic-Indic digits', () => {
    const copy = (): string => paper({ printNumber: 12 });
    const latin = withReaderDigits('latn', copy);
    const arabic = withReaderDigits('arab', copy);
    expect(arabic).toBe(latin);
    expect(arabic).not.toMatch(ARABIC_INDIC_FIGURE);
  });
});

describePrint({
  print: printGoodsReceiptPaper,
  build: buildGoodsReceiptHtml,
  paper: receiptPreview(),
  counted: receiptPaper(),
});
