// An RFQ's two papers (P3 plan §8.2; design §11.6). The request, what a supplier is handed as the RFQ
// stands: a draft's word in place of its number, a cancelled one's notice with the day and no reason, and
// no price anywhere. The award sheet, what the award is signed on (P3.W2): the offers with the lowest
// marked, and once awarded what was chosen, why, on what figures, and which quotations did not count.
// Of both: the server's signatories in its order, everything typed made safe, no script in the page,
// Latin digits for every reader, and the one print door. The papers' fixed words are written out here,
// since a paper that lost one would still match the dictionary it came from.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AdministrationRfqAwardSheetPaperDto,
  type AdministrationRfqComparisonDto,
  type AdministrationRfqRequestPaperDto,
} from '@ecms/contracts';
import { EGYCASH_LOGO } from '@ecms/contracts/egycash-logo';
import { openPrintWindow, writePrintWindow } from '../../../shared/lib/print-window';
import { ARABIC_INDIC_FIGURE, withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import {
  awardSheet,
  awardedComparison,
  comparedQuotation,
  comparisonLine,
  mixedComparison,
  openAwardSheet,
  rfqComparison,
  rfqOffer,
  rfqPaper,
  rfqSupplier,
} from '../rfq-fixtures';
import { ar } from '../screen-fixtures';
import { formatYmd } from './purchase-request-view';
import { buildRfqAwardSheetHtml, buildRfqRequestHtml, printRfqPaper } from './rfq-print';

vi.mock('../../../shared/lib/print-window', () => ({
  openPrintWindow: vi.fn(),
  writePrintWindow: vi.fn(),
}));

const P = 'administration.rfqs.paper';
const LABELS = { print: 'Print', close: 'Close' };

const paper = (over: Partial<AdministrationRfqRequestPaperDto> = {}): string =>
  buildRfqRequestHtml(rfqPaper(over), LABELS);

/** The sheet itself: what is printed, without the tab's title, its rules or its toolbar. */
const sheet = (html: string): string => html.slice(html.indexOf('<section class="page">'));

/** The sheet's text, its markup out. */
const says = (html: string): string =>
  sheet(html)
    .replace(/<[^>]*>/gu, ' ')
    .replace(/\s+/gu, ' ');

const DRAFT = { number: null, businessDate: null, status: 'draft' as const };

describe('the request as it stands', () => {
  it('carries its number, left to right, its date and its response time on Cairo’s clock', () => {
    const html = paper();
    expect(sheet(html)).toContain(
      '<p class="number-line"><bdi dir="ltr">RFQ-2026-000007</bdi></p>',
    );
    expect(says(html)).toContain(`${ar(`${P}.date`)}:`);
    expect(says(html)).toContain(`${ar(`${P}.responseDueAt`)}:`);
    // 10:00 in UTC is noon in Cairo that day.
    expect(says(html)).toMatch(/12:00/u);
    expect(says(html)).not.toContain(ar(`${P}.draft`));
    expect(says(html)).not.toContain(ar(`${P}.cancelled`));
    expect(sheet(html)).toContain('<b>EGYCASH</b> | RFQ-2026-000007');
  });

  it('says a draft is one in the number’s place, with no date, and leaves what is unset to the pen', () => {
    const html = paper({ ...DRAFT, subject: null, responseDueAt: null });
    expect(sheet(html)).toContain(`<p class="number-line">${ar(`${P}.draft`)}</p>`);
    expect(html).toMatch(new RegExp(`<title>[^<]*${ar(`${P}.draft`)}[^<]*</title>`, 'u'));
    expect(html).toContain(`<span class="number">${ar(`${P}.draft`)}</span>`);
    expect(says(html)).not.toContain(`${ar(`${P}.date`)}:`);
    // The subject and the response time.
    expect(sheet(html).match(/<span class="blank"><\/span>/gu)).toHaveLength(2);
    expect(sheet(html)).toContain('<b>EGYCASH</b></span>');
  });

  it('says one cancelled after its issue is, with the Cairo day, and gives no reason', () => {
    // 22:30 in UTC on the 9th is half past midnight on the 10th in Cairo.
    const html = paper({ status: 'cancelled', cancelledAt: '2026-12-09T22:30:00.000Z' });
    expect(says(html)).toContain('RFQ-2026-000007');
    expect(says(html)).toContain(ar(`${P}.cancelled`));
    expect(sheet(html)).toContain(
      `${ar(`${P}.cancelledOn`)}: ${formatYmd('2026-12-10', 'ar')}</p>`,
    );
    expect(says(html)).not.toContain(ar('administration.rfqs.fields.cancelReason'));
  });
});

describe('the paper’s fixed words', () => {
  it('are its title, a draft’s and a cancelled one’s, and the office it comes from', () => {
    expect(sheet(paper())).toContain('<h1>طلب عروض أسعار</h1>');
    expect(sheet(paper())).toContain('<p class="office">المشتريات</p>');
    expect(sheet(paper(DRAFT))).toContain('<p class="number-line">مسودة</p>');
    const cancelled = sheet(
      paper({ status: 'cancelled', cancelledAt: '2026-12-10T09:00:00.000Z' }),
    );
    expect(cancelled).toContain(
      '<p class="number-line"><bdi dir="ltr">RFQ-2026-000007</bdi> — ملغى<br />',
    );
  });
});

describe('who it is for, and what is asked', () => {
  it('names the supplier, the subject and the branch in Arabic', () => {
    const html = paper();
    expect(sheet(html)).toContain(`<b>${ar(`${P}.to`)}</b> <bdi>المورد الأول</bdi>`);
    expect(sheet(html)).toContain('<bdi>توريد ورق تصوير وأقلام</bdi>');
    expect(sheet(html)).toContain('<bdi>فرع القاهرة</bdi>');
    expect(html).not.toContain('First supplier');
  });

  it('lists each item with its code, unit and quantity — and no price, not even an empty column', () => {
    const html = paper({
      lines: [
        {
          itemCode: 'ITM-00001',
          itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
          unitName: { ar: 'رزمة', en: 'Ream' },
          qty: 1250,
          notes: 'مقاس A4',
        },
        {
          itemCode: 'ITM-00031',
          itemName: { ar: 'خدمة نظافة', en: 'Cleaning' },
          unitName: null,
          qty: 1,
          notes: null,
        },
      ],
    });
    const heads = [...sheet(html).matchAll(/<th>([^<]*)<\/th>/gu)].map((m) => m[1]);
    expect(heads).toEqual(
      ['n', 'item', 'unit', 'qty', 'notes'].map((column) => ar(`${P}.columns.${column}`)),
    );
    expect(sheet(html)).toContain(
      '<span class="code"><bdi dir="ltr">ITM-00001</bdi></span></td><td class="unit"><bdi>رزمة</bdi></td><td class="qty">1,250</td><td><bdi>مقاس A4</bdi></td>',
    );
    expect(sheet(html)).toContain('<td class="unit">—</td><td class="qty">1</td><td>—</td>');
    expect(html).not.toContain('سعر');
    expect(html).not.toMatch(/price/iu);
    // A long list keeps its headings on every page and never cuts a row in two.
    expect(html).toContain('.lines thead { display: table-header-group; }');
    expect(html).toContain('.lines tr { break-inside: avoid; }');
  });

  it('writes the notes only when there are any', () => {
    expect(paper({ notes: '  ' })).not.toContain('class="paper-notes"');
    expect(paper({ notes: 'التسليم\nبالمقر' })).toContain('<bdi>التسليم\nبالمقر</bdi>');
  });
});

describe('the signatures', () => {
  it('are the server’s, titled and ordered as sent; a block with nobody named keeps its line', () => {
    const html = paper({
      signatories: [
        { role: 'procurementManager', title: 'مدير المشتريات', name: null },
        { role: 'procurementOfficer', title: 'مسئول المشتريات', name: 'هالة نبيل' },
      ],
    });
    expect([...html.matchAll(/data-sign="([a-zA-Z]+)"/gu)].map((m) => m[1])).toEqual([
      'procurementManager',
      'procurementOfficer',
    ]);
    expect(says(html)).toContain(
      `مدير المشتريات ${ar(`${P}.signature.name`)}: ${ar(`${P}.signature.sign`)}:`,
    );
    expect(says(html)).toContain(`${ar(`${P}.signature.name`)}: هالة نبيل`);
  });
});

describe('the page', () => {
  it('stands under the department’s letterhead: the logo, its banner, and the office it comes from', () => {
    const html = sheet(paper());
    expect(html).toContain(`<img src="${EGYCASH_LOGO}" alt="EGYCASH" />`);
    const banner = html.indexOf(ar('administration.paper.banner'));
    const office = html.indexOf(ar('administration.paper.department.procurement'));
    expect(banner).toBeGreaterThan(-1);
    expect(office).toBeGreaterThan(html.indexOf('<hr class="rule" />'));
    expect(office).toBeGreaterThan(banner);
    expect(office).toBeLessThan(html.indexOf('<h1>'));
  });

  it('is A4, each page numbered at its foot by the browser, which alone knows how many there are', () => {
    const rule = /@page \{[^}]*\{[^}]*\}\s*\}/u.exec(paper())?.[0] ?? '';
    expect(rule).toContain('size: A4 portrait;');
    expect(rule).toContain('@bottom-center { content: counter(page);');
  });

  it('makes everything typed or stored safe', () => {
    const typed = `<img src=x onerror="a()">&'`;
    const html = paper({
      number: typed,
      subject: typed,
      notes: typed,
      branch: { code: 'CAI', name: { ar: typed, en: typed } },
      supplier: rfqSupplier({ name: { ar: typed, en: typed } }),
      signatories: [{ role: 'procurementOfficer', title: typed, name: typed }],
      lines: [
        {
          itemCode: typed,
          itemName: { ar: typed, en: typed },
          unitName: { ar: typed, en: typed },
          qty: 1,
          notes: typed,
        },
      ],
    });
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=&quot;a()&quot;&gt;&amp;&#39;');
    // The number twice in the page and once at its foot, in the toolbar and the title; the rest once.
    expect(html.match(/&lt;img src=x/gu)?.length).toBeGreaterThanOrEqual(12);
  });

  it('carries no script and no handler: its buttons are marked, and in the reader’s words', () => {
    const html = paper();
    expect(html).not.toMatch(/<script\b/iu);
    expect(html).not.toMatch(/\son[a-z]+=/iu);
    expect(html).toContain('<button type="button" class="primary" data-print>Print</button>');
    expect(html).toContain('<button type="button" data-close>Close</button>');
  });

  it('is the same paper for a reader who chose Arabic-Indic digits', () => {
    const latin = withReaderDigits('latn', () => paper());
    const arabic = withReaderDigits('arab', () => paper());
    expect(arabic).toBe(latin);
    expect(arabic).not.toMatch(ARABIC_INDIC_FIGURE);
  });
});

// ── The award sheet (P3.W2) ──────────────────────────────────────────────────

const award = (over: Partial<AdministrationRfqAwardSheetPaperDto> = {}): string =>
  buildRfqAwardSheetHtml(awardSheet(over), LABELS);
const openSheet = (over: Partial<AdministrationRfqAwardSheetPaperDto> = {}): string =>
  buildRfqAwardSheetHtml(openAwardSheet(over), LABELS);

/** A table's rows as their cells' text, its heads first. */
const rowsOf = (table: string): string[][] =>
  [...table.matchAll(/<tr>([\s\S]*?)<\/tr>/gu)].map((row) =>
    [...(row[1] ?? '').matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gu)].map((one) =>
      (one[1] ?? '')
        .replace(/<[^>]*>/gu, ' ')
        .replace(/\s+/gu, ' ')
        .trim(),
    ),
  );
const tableOf = (html: string, name: string, index = 0): string =>
  sheet(html).split(`<table class="lines ${name}"`)[index + 1]?.split('</table>')[0] ?? '';
/** The remarks of the offers of one line, in their order. */
const remarksOf = (html: string, index: number): string[] =>
  rowsOf(tableOf(html, 'offers', index))
    .slice(2)
    .map((row) => row[5] ?? '');

describe('the award sheet’s fixed words', () => {
  it('are its title, its parts and its heads, each head of money with its pounds and its tax', () => {
    const html = award();
    expect(sheet(html)).toContain('<h1>محضر ترسية عروض الأسعار</h1>');
    expect(sheet(html)).toContain('<p class="office">المشتريات</p>');
    expect([...sheet(html).matchAll(/<h2>([^<]*)<\/h2>/gu)].map((m) => m[1])).toEqual([
      'مقارنة العروض',
      'العروض المقدمة',
      'الترسية',
    ]);
    expect(rowsOf(tableOf(html, 'offers'))[1]).toEqual([
      'المورد',
      'الكمية المعروضة',
      'سعر الوحدة قبل الضريبة (بالجنيه)',
      'إجمالي البند قبل الضريبة (بالجنيه)',
      'مدة التوريد (بالأيام)',
      'البيان',
    ]);
    expect(rowsOf(tableOf(html, 'quotations'))[0]).toEqual([
      'المورد',
      'رقم العرض لدى المورد',
      'صالح حتى',
      'مجموع البنود قبل الضريبة (بالجنيه)',
      'الخصم أو الإضافة قبل الضريبة (بالجنيه)',
      'الضريبة (بالجنيه)',
      'الإجمالي (بالجنيه)',
    ]);
    expect(rowsOf(tableOf(html, 'awards'))[0]).toEqual(['م', 'الصنف', 'المورد', 'مبررات الاختيار']);
  });
});

describe('the award sheet as the RFQ stands', () => {
  it('carries its number and its facts, and the Cairo day it was awarded on', () => {
    // 22:30 in UTC on the 12th is half past midnight on the 13th in Cairo.
    const html = award({ awardedAt: '2026-12-12T22:30:00.000Z' });
    expect(sheet(html)).toContain(
      '<p class="number-line"><bdi dir="ltr">RFQ-2026-000007</bdi></p>',
    );
    expect(html).toContain('<title>محضر ترسية عروض الأسعار RFQ-2026-000007</title>');
    expect(sheet(html)).toContain('<b>EGYCASH</b> | RFQ-2026-000007');
    for (const said of [
      'الموضوع: توريد ورق تصوير وأقلام',
      'الفرع: فرع القاهرة',
      `التاريخ: ${formatYmd('2026-12-02', 'ar')}`,
      `تاريخ الترسية: ${formatYmd('2026-12-13', 'ar')}`,
    ]) {
      expect(says(html)).toContain(said);
    }
    expect(says(html)).toContain(`${ar(`${P}.responseDueAt`)}:`);
    expect(says(html)).not.toContain('ملغى');
  });

  it('holds the offers alone before the award, and nothing of one', () => {
    const html = openSheet();
    expect(sheet(html)).toContain('<table class="lines offers"');
    expect(sheet(html)).toContain('<table class="lines quotations"');
    expect(sheet(html)).not.toContain('<table class="lines awards"');
    // That one has expired is said, as its lowest was marked by it («the offers, line by line»); a file
    // that is blocked today is not.
    for (const word of ['الترسية', 'تمت الترسية', 'غير صالح', 'سبب', 'ملف العرض محظور']) {
      expect(says(html), word).not.toContain(word);
    }
  });

  it('says one cancelled after the close is, on its Cairo day, with no reason and no mark of validity', () => {
    const evaluated = mixedComparison();
    const html = openSheet({
      status: 'cancelled',
      cancelledAt: '2026-12-15T22:30:00.000Z',
      comparison: {
        ...evaluated,
        status: 'cancelled',
        validQuotations: null,
        quotationBands: null,
        quotations: evaluated.quotations.map((one) => ({ ...one, valid: null })),
      },
    });
    expect(sheet(html)).toContain(
      `</bdi> — ملغى<br />تاريخ الإلغاء: ${formatYmd('2026-12-16', 'ar')}</p>`,
    );
    expect(says(html)).not.toContain(ar('administration.rfqs.fields.cancelReason'));
    expect(says(html)).not.toContain('غير صالح');
    // Its offers were judged on the day it ended, the lowest among them.
    expect(remarksOf(html, 0)).toEqual(['أقل سعر', 'أقل سعر', 'منتهي الصلاحية']);
  });
});

describe('the offers, line by line', () => {
  it('stand under the line’s number, item, code, unit, quantity and note, each figure bare', () => {
    const html = openSheet();
    const [asked, , ...offers] = rowsOf(tableOf(html, 'offers'));
    expect(asked).toEqual([
      'البند 1: ورق تصوير ( ITM-00001 ) — الوحدة: رزمة — الكمية المطلوبة: 10 ملاحظات: مقاس A4',
    ]);
    expect(offers.map((row) => row.slice(0, 5))).toEqual([
      ['المورد الأول SUP-00001', '10', '120.00', '1,200.00', '7'],
      ['المورد الثاني SUP-00002', '10', '120.00', '1,200.00', '0'],
      ['المورد الرابع SUP-00004', '10', '100.00', '1,000.00', '7'],
    ]);
    // No days given is a dash, and none is none.
    expect(rowsOf(tableOf(html, 'offers', 1))[2]?.[4]).toBe('—');
    expect(sheet(html).match(/<table class="lines offers"/gu)).toHaveLength(3);
  });

  it('say so where no offer stands, one withdrawn included, with no heads over nothing', () => {
    const none = rowsOf(tableOf(openSheet(), 'offers', 2));
    expect(none).toEqual([
      ['البند 3: دباسة ( ITM-00003 ) — الكمية المطلوبة: 2'],
      ['لا يوجد عرض قائم لهذا البند.'],
    ]);
  });

  it('are marked in words: each of two tied lowest, a part, and once awarded the one chosen', () => {
    // The third is cheaper than both: it has expired, and says so, or the mark would read as wrong.
    expect(remarksOf(openSheet(), 0)).toEqual(['أقل سعر', 'أقل سعر', 'منتهي الصلاحية']);
    expect(remarksOf(openSheet(), 1)).toEqual(['كمية جزئية', 'أقل سعر']);
    expect(remarksOf(award(), 0)).toEqual([
      'أقل سعر',
      'تمت الترسية أقل سعر',
      'غير صالح: منتهي الصلاحية',
    ]);
    expect(remarksOf(award(), 1)).toEqual([
      'تمت الترسية كمية جزئية',
      'أقل سعر غير صالح: ملف العرض محظور',
    ]);
  });

  it('say before the award that they expired, and nothing of what is of the moment', () => {
    const html = openSheet({
      comparison: rfqComparison({
        lines: [
          comparisonLine({
            offers: [
              rfqOffer({ fileBlocked: true, fileUnavailable: true, supplierInactive: true }),
              rfqOffer({ quotationId: 'q-2', expired: true, fileBlocked: true }),
            ],
          }),
        ],
        quotations: ['q-1', 'q-2'].map((quotationId) =>
          comparedQuotation({ quotationId, valid: false, deliveryTerms: null, notes: null }),
        ),
      }),
    });
    expect(remarksOf(html, 0)).toEqual(['', 'منتهي الصلاحية']);
    expect(
      rowsOf(tableOf(html, 'quotations'))
        .slice(1)
        .map((row) => row[0]),
    ).toEqual(['المورد الأول SUP-00001', 'المورد الأول SUP-00001 منتهي الصلاحية']);
  });

  it('did not count by `valid` alone, with every reason stored and none guessed', () => {
    const judged = (
      valid: boolean,
      flags: Partial<ReturnType<typeof rfqOffer>>,
    ): AdministrationRfqComparisonDto =>
      awardedComparison({
        lines: [comparisonLine({ offers: [rfqOffer(flags)] })],
        quotations: [comparedQuotation({ valid })],
      });
    const every = {
      expired: true,
      fileBlocked: true,
      fileUnavailable: true,
      supplierInactive: true,
    };
    const said = (comparison: AdministrationRfqComparisonDto): unknown[] => {
      const html = award({ comparison });
      return [remarksOf(html, 0)[0], rowsOf(tableOf(html, 'quotations'))[1]?.[0]];
    };
    // A flag of an offer that did count is no mark of anything.
    expect(said(judged(true, every))).toEqual(['', 'المورد الأول SUP-00001']);
    // An award made before its reasons were stored.
    expect(said(judged(false, {}))).toEqual(['غير صالح', 'المورد الأول SUP-00001 غير صالح']);
    const reasons = 'منتهي الصلاحية، ملف العرض محظور، ملف العرض غير متاح، المورد موقوف';
    expect(said(judged(false, every))).toEqual([
      `غير صالح: ${reasons}`,
      `المورد الأول SUP-00001 غير صالح: ${reasons}`,
    ]);
  });
});

describe('the quotations of the award sheet', () => {
  it('each on one row, its adjustment in words, and what it said under it', () => {
    const rows = rowsOf(tableOf(openSheet(), 'quotations')).slice(1);
    const day = formatYmd('2027-01-15', 'ar');
    expect(rows).toEqual([
      ['المورد الأول SUP-00001', 'Q-118', day, '1,350.00', 'خصم: 50.00', '182.00', '1,482.00'],
      ['شروط التسليم: التسليم خلال أسبوع ملاحظات: خصم على إجمالي العرض'],
      ['المورد الثاني SUP-00002', '—', day, '1,200.00', 'إضافة: 30.00', '172.20', '1,402.20'],
      ['شروط الدفع: خلال ثلاثين يومًا ملاحظات: مصاريف نقل'],
      ['المورد الثالث SUP-00003', 'B-9', day, '200.00', '—', '28.00', '228.00'],
      [
        'المورد الرابع SUP-00004 منتهي الصلاحية',
        'D/44',
        formatYmd('2026-12-10', 'ar'),
        '1,000.00',
        '—',
        '140.00',
        '1,140.00',
      ],
    ]);
  });

  it('are said to be none when none stands, one withdrawn included', () => {
    const html = openSheet({
      comparison: mixedComparison({
        lines: [comparisonLine({ offers: [] })],
        quotations: [],
        validQuotations: 0,
      }),
    });
    expect(says(html)).toContain('لا توجد عروض قائمة.');
    expect(sheet(html)).not.toContain('<table class="lines quotations"');
  });
});

describe('the award of the award sheet', () => {
  it('names who won each line and why, or that nobody did, then what it was judged on', () => {
    const html = award();
    expect(rowsOf(tableOf(html, 'awards')).slice(1)).toEqual([
      ['1', 'ورق تصوير ITM-00001', 'المورد الثاني', '—'],
      ['2', 'أقلام جاف ITM-00002', 'المورد الأول', 'العرض الصالح الوحيد'],
      ['3', 'دباسة ITM-00003', 'لم تتم ترسية هذا البند'],
    ]);
    const figures = says(html).split('إجمالي الترسية:')[1] ?? '';
    expect(figures).toMatch(/^ [^\d]*1,350\.00/u);
    for (const said of [
      ar('administration.rfqs.comparison.valueNote'),
      'الحد الأدنى المطلوب: 3',
      'العروض الصالحة: 2',
      'سبب الترسية بعدد عروض أقل من الحد الأدنى: لا يوجد مورد ثالث',
    ]) {
      expect(figures).toContain(said);
    }
  });

  it('has no reason for a shortfall there was not', () => {
    const { awardFigures, ...comparison } = awardedComparison();
    const html = award({
      comparison: {
        ...comparison,
        awardFigures: awardFigures === null ? null : { ...awardFigures, shortfallReason: null },
      },
    });
    expect(says(html)).toContain('العروض الصالحة: 2');
    expect(says(html)).not.toContain('سبب الترسية');
  });
});

describe('the award sheet’s page', () => {
  it('has the three signatures, in the server’s order, and a line for the pen where nobody is named', () => {
    const html = award();
    expect([...html.matchAll(/data-sign="([a-zA-Z]+)"/gu)].map((m) => m[1])).toEqual([
      'procurementOfficer',
      'procurementManager',
      'affairsManager',
    ]);
    expect(says(html)).toContain('مدير الشئون الإدارية الاسم: التوقيع:');
    expect(says(html)).toContain('الاسم: هالة نبيل');
  });

  it('keeps the heads of a long list on every page, and what a quotation said beside it', () => {
    expect(award()).toContain('.lines thead { display: table-header-group; }');
    expect(award()).toContain('.lines tr { break-inside: avoid; }');
    expect(award()).toContain('.lines.quotations tbody { break-inside: avoid; }');
  });

  it('is never signed on a page that shows nothing of the award, and has no page of its foot alone', () => {
    // A browser keeps a block with the one before it, and not a part of a flex box: the frame is one, and
    // so is the row of signatures. Hence a block around the sheet's parts, and one around that row.
    const closing =
      '.award-close { break-before: avoid; break-inside: avoid; padding-bottom: 14mm; margin-bottom: -14mm; }';
    for (const html of [award(), buildRfqAwardSheetHtml(openAwardSheet(), LABELS)]) {
      expect(html).toContain(closing);
      expect(html).toContain('.award-figures { margin: 3mm 3.7mm 0; break-inside: avoid; }');
      expect(html).toMatch(/<div>\s*<h1>/u);
      expect(html).toMatch(
        /<div class="award-close"><div class="signs">(?:(?!<footer)[\s\S])*<\/div>\s*<\/div>\s*<footer class="foot">/u,
      );
    }
  });

  it('makes everything typed or stored safe', () => {
    const typed = `<img src=x onerror="a()">&'`;
    const name = { ar: typed, en: typed };
    const supplier = rfqSupplier({ code: typed, name });
    const html = award({
      number: typed,
      subject: typed,
      branch: { code: 'CAI', name },
      signatories: [{ role: 'affairsManager', title: typed, name: typed }],
      comparison: awardedComparison({
        lines: [
          comparisonLine({
            itemCode: typed,
            itemName: name,
            unitName: name,
            notes: typed,
            offers: [rfqOffer({ supplier })],
          }),
        ],
        quotations: [
          comparedQuotation({
            supplier,
            supplierQuoteRef: typed,
            deliveryTerms: typed,
            paymentTerms: typed,
            notes: typed,
          }),
        ],
        awardFigures: {
          awardedTotal: 1200,
          currency: 'EGP',
          requiredQuotations: 3,
          validQuotations: 1,
          shortfallReason: typed,
        },
      }),
      awards: [
        {
          lineId: '6500000000000000000000d1',
          quotationId: 'q-1',
          quotationLineId: 'ql-1',
          supplierId: supplier.supplierId,
          justification: typed,
        },
      ],
    });
    expect(html).not.toContain('<img src=x');
    // The title, the toolbar, the line and the foot (4); the facts (2); the line and its offer (6, its
    // code twice); the quotation (6); the award (5); the signature (2).
    expect(html.match(/&lt;img src=x onerror=&quot;a\(\)&quot;&gt;&amp;&#39;/gu)).toHaveLength(26);
  });

  it('carries no script and no handler, and is the same paper for a reader of Arabic-Indic digits', () => {
    expect(award()).not.toMatch(/<script\b/iu);
    expect(award()).not.toMatch(/\son[a-z]+=/iu);
    const latin = withReaderDigits('latn', () => award());
    const arabic = withReaderDigits('arab', () => award());
    expect(arabic).toBe(latin);
    expect(arabic).not.toMatch(ARABIC_INDIC_FIGURE);
  });
});

describe('the print, start to finish', () => {
  const open = vi.mocked(openPrintWindow);
  const write = vi.mocked(writePrintWindow);
  const labels = { waiting: 'Loading…', ...LABELS };
  beforeEach(() => {
    open.mockReset();
    write.mockReset();
  });

  it('asks for nothing when the browser blocked the tab', async () => {
    open.mockReturnValue(null);
    const load = vi.fn(() => Promise.resolve(rfqPaper()));
    expect(await printRfqPaper(load, labels)).toBeNull();
    expect(load).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it('opens the tab first, while the click still counts, then writes the paper into it', async () => {
    const order: string[] = [];
    const win = { close: vi.fn() } as unknown as Window;
    open.mockImplementation(() => {
      order.push('open');
      return win;
    });
    const load = vi.fn(() => {
      order.push('load');
      return Promise.resolve(rfqPaper());
    });
    expect(await printRfqPaper(load, labels)).toEqual(rfqPaper());
    expect(order).toEqual(['open', 'load']);
    expect(open).toHaveBeenCalledWith('Loading…');
    expect(write).toHaveBeenCalledWith(win, buildRfqRequestHtml(rfqPaper(), labels));
  });

  it('writes the paper that came, whichever of the two it is', async () => {
    const win = { close: vi.fn() } as unknown as Window;
    open.mockReturnValue(win);
    expect(await printRfqPaper(() => Promise.resolve(awardSheet()), labels)).toEqual(awardSheet());
    expect(write).toHaveBeenCalledWith(win, buildRfqAwardSheetHtml(awardSheet(), labels));
  });

  it('closes the tab on a refusal and hands it back', async () => {
    const win = { close: vi.fn() } as unknown as Window;
    open.mockReturnValue(win);
    const refused = new Error('422');
    await expect(printRfqPaper(() => Promise.reject(refused), labels)).rejects.toBe(refused);
    expect(win.close).toHaveBeenCalledTimes(1);
    expect(write).not.toHaveBeenCalled();
  });
});
