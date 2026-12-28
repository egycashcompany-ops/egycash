// «مرتجع مشتريات», the paper of a supplier return (P5 plan §8.1): a form nobody counts, so its number bears no
// mark in any of its places; whom the goods go back to, of which receipt and out of which warehouse; what goes
// back of each line and why, with no price; and three blocks to sign, the supplier's side left to them. Its
// fixed words are written out here, since a paper that lost one would still match the dictionary it came from.
import { describe, expect, it, vi } from 'vitest';
import { type AdministrationSupplierReturnPaperDto } from '@ecms/contracts';
import { ARABIC_INDIC_FIGURE, withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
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
  sheet,
  signaturesOf,
  typed,
} from '../paper-fixtures';
import { returnPaper, returnPaperLine } from '../supplier-return-fixtures';
import { formatYmd } from './purchase-request-view';
import { buildSupplierReturnHtml, printSupplierReturnPaper } from './supplier-return-print';

vi.mock('../../../shared/lib/print-window', () => ({
  openPrintWindow: vi.fn(),
  writePrintWindow: vi.fn(),
}));

const paper = (over: Partial<AdministrationSupplierReturnPaperDto> = {}): string =>
  buildSupplierReturnHtml(returnPaper(over), LABELS);

describe('what the paper is', () => {
  it('is its number alone in its five places: nobody counts it, so it bears no mark', () => {
    expect(placesOf(paper())).toEqual({
      line: 'SRN-2026-000001',
      toolbar: 'SRN-2026-000001',
      tab: 'مرتجع مشتريات SRN-2026-000001',
      foot: 'EGYCASH | SRN-2026-000001',
      everyPage: 'SRN-2026-000001 — ',
    });
  });

  it('has its title, and comes from the warehouses', () => {
    expect(sheet(paper())).toContain('<h1>مرتجع مشتريات</h1>');
    expect(sheet(paper())).toContain('<p class="office">المخازن</p>');
  });

  it('says whom the goods go back to, of which receipt and order, its day and its warehouse', () => {
    expect(headsOf(paper())).toEqual([
      'المورد: المتحدة للتوريدات SUP-00001 إذن الاستلام: GRN-2026-000001 أمر الشراء: PO-2026-000001',
      `التاريخ: ${formatYmd('2026-12-23', 'ar')} المخزن: مخزن القاهرة الرئيسي CAI-01 — القاهرة`,
    ]);
  });
});

describe('its lines', () => {
  it('say what goes back and why, in the return’s own words', () => {
    const html = paper({
      lines: [
        returnPaperLine({ qty: 1250.5 }),
        // An adjustment has this code too, and says «انتهاء صلاحية» of it.
        returnPaperLine({ itemCode: 'ITM-00002', unitName: null, reasonCode: 'expired' }),
        returnPaperLine({ reasonCode: 'entryError' }),
        returnPaperLine({ reasonCode: 'other', reason: 'لون غير مطلوب' }),
      ],
    });
    expect(rowsOf(html)).toEqual([
      ['م', 'الصنف', 'الوحدة', 'الكمية المرتجعة', 'سبب الإرجاع'],
      ['1', 'ورق تصوير ITM-00001', 'رزمة', '1,250.5', 'تالف'],
      ['2', 'ورق تصوير ITM-00002', '—', '5', 'منتهي الصلاحية'],
      ['3', 'ورق تصوير ITM-00001', 'رزمة', '5', 'خطأ في إدخال الاستلام'],
      ['4', 'ورق تصوير ITM-00001', 'رزمة', '5', 'أخرى لون غير مطلوب'],
    ]);
  });

  it('are one table however many they are, with no total and no price', () => {
    const html = paper({ lines: Array.from({ length: 100 }, () => returnPaperLine()) });
    expectOneTable(html, 'return', 100);
    expectNoMoney(html);
  });
});

describe('what it closes on', () => {
  it('is the keeper and whoever posted it by name, and the supplier’s representative by nobody’s', () => {
    expect(signaturesOf(paper())).toEqual([
      ['keeper', 'أمين المخزن الاسم: كريم فؤاد التوقيع:'],
      ['postedBy', 'القائم بالترحيل الاسم: هالة نبيل التوقيع:'],
      ['supplier', 'مندوب المورد المستلم الاسم: التوقيع:'],
    ]);
    expect(signaturesOf(paper({ keeperName: null }))[0]?.[1]).toBe('أمين المخزن الاسم: التوقيع:');
  });

  it('comes after the notes, when there are any', () => {
    const signed = expect.stringMatching(
      /^<div class="award-close"><div class="signs">/u,
    ) as string;
    expect(closeOf(paper({ notes: 'يستلمها سائق المورد' }))).toEqual([
      '<p class="paper-notes"><b>ملاحظات:</b> <bdi>يستلمها سائق المورد</bdi></p>',
      signed,
    ]);
    expect(closeOf(paper())).toEqual([signed]);
  });
});

describe('the page', () => {
  it('makes everything typed or stored safe', () => {
    // The number's four places; the receipt's and the order's (2); the supplier (2); the warehouse (3); the
    // line (4); the notes (1); the two names (2).
    expectTypedTextSafe(
      paper({
        number: typed.text,
        goodsReceiptNumber: typed.text,
        purchaseOrderNumber: typed.text,
        supplier: { code: typed.text, name: typed.name },
        warehouse: { code: typed.text, name: typed.name, branchName: typed.name },
        lines: [
          returnPaperLine({
            itemCode: typed.text,
            itemName: typed.name,
            unitName: typed.name,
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
    const latin = withReaderDigits('latn', () => paper());
    const arabic = withReaderDigits('arab', () => paper());
    expect(arabic).toBe(latin);
    expect(arabic).not.toMatch(ARABIC_INDIC_FIGURE);
  });
});

describePrint({
  print: printSupplierReturnPaper,
  build: buildSupplierReturnHtml,
  paper: returnPaper(),
});
