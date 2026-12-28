// «أمر شراء», the paper a supplier is handed (P4 plan §8.3, §8.4): what it is — a preview, the original, a
// numbered copy, the notice of a cancelled order — in each of the five places that say so; who it is for,
// what is bought and into which store; what was cancelled beside what was approved, which does not move;
// who approved it, and three blocks to sign, the supplier's last. And as every paper of the module:
// everything typed made safe, no script in the page, Latin digits for every reader, and the one print
// door. Its fixed words are written out here, since a paper that lost one would still match the dictionary
// it came from.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type AdministrationPurchaseOrderPaperDto } from '@ecms/contracts';
import { formatMoney } from '../../../shared/lib/format';
import { openPrintWindow, writePrintWindow } from '../../../shared/lib/print-window';
import { ARABIC_INDIC_FIGURE, withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import { orderPaper, orderPaperLine } from '../purchase-order-fixtures';
import { buildPurchaseOrderHtml, printPurchaseOrderPaper } from './purchase-order-print';
import { formatYmd } from './purchase-request-view';

vi.mock('../../../shared/lib/print-window', () => ({
  openPrintWindow: vi.fn(),
  writePrintWindow: vi.fn(),
}));

const LABELS = { print: 'Print', close: 'Close' };

const paper = (over: Partial<AdministrationPurchaseOrderPaperDto> = {}): string =>
  buildPurchaseOrderHtml(orderPaper(over), LABELS);

/** The sheet itself: what is printed, without the tab's title, its rules or its toolbar. */
const sheet = (html: string): string => html.slice(html.indexOf('<section class="page">'));
const plain = (markup: string): string =>
  markup
    .replace(/<[^>]*>/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
/** The sheet's text, its markup out. */
const says = (html: string): string => plain(sheet(html));
const between = (html: string, start: string, end: string): string =>
  plain(html.split(start)[1]?.split(end)[0] ?? '');
/** The lines' rows as their cells' text, the heads first. */
const rowsOf = (html: string): string[][] =>
  [...sheet(html).matchAll(/<tr>([\s\S]*?)<\/tr>/gu)].map((row) =>
    [...(row[1] ?? '').matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gu)].map((one) =>
      plain(one[1] ?? ''),
    ),
  );
const money = (amount: number): string => formatMoney(amount, 'EGP', 'ar').replace(/\s+/gu, ' ');

/** A draft that never took a number. */
const DRAFT = {
  number: null,
  businessDate: null,
  status: 'draft',
  printNumber: null,
  approvals: [],
} satisfies Partial<AdministrationPurchaseOrderPaperDto>;

describe('what the paper is', () => {
  /** Each place that says it, as its own text. */
  const said = (html: string): Record<string, string> => ({
    line: between(html, '<p class="number-line">', '</p>'),
    toolbar: between(html, '<span class="number">', '<span class="actions">'),
    tab: between(html, '<title>', '</title>'),
    foot: between(html, '<footer class="foot">', '</footer>'),
    everyPage: /content: "([^"]*) — صفحة " counter\(page\)/u.exec(html)?.[1] ?? '',
  });

  it.each([
    ['a preview of a draft returned under its number', 'draft', null, 'مسودة'],
    ['a preview of one that awaits a decision', 'pendingApproval', null, 'غير معتمد'],
    ['the first print of an approved order', 'approved', 1, 'أصل'],
    ['the next one of an order issued', 'issued', 2, 'نسخة رقم 2'],
    ['a later one of an order closed', 'closed', 12, 'نسخة رقم 12'],
    ['the first print of an order cancelled', 'cancelled', 1, 'ملغى — أصل'],
    ['a later one of an order cancelled', 'cancelled', 3, 'ملغى — نسخة رقم 3'],
  ] as const)('%s says so in its five places', (_what, status, printNumber, mark) => {
    expect(said(paper({ status, printNumber }))).toEqual({
      line: `PO-2026-000007 — ${mark}`,
      toolbar: `PO-2026-000007 — ${mark}`,
      tab: `أمر شراء PO-2026-000007 — ${mark}`,
      foot: `EGYCASH | PO-2026-000007 | ${mark}`,
      everyPage: `PO-2026-000007 — ${mark}`,
    });
  });

  it('a draft that never took a number is «مسودة» in its place, with no date', () => {
    const html = paper(DRAFT);
    expect(said(html)).toEqual({
      line: 'مسودة',
      toolbar: 'مسودة',
      tab: 'أمر شراء — مسودة',
      foot: 'EGYCASH | مسودة',
      everyPage: 'مسودة',
    });
    expect(says(html)).not.toContain('تاريخ الأمر:');
  });

  it('one cancelled after its approval is the notice of it, with the Cairo day it ended', () => {
    // 22:30 in UTC on the 21st is half past midnight on the 22nd in Cairo.
    const html = paper({ status: 'cancelled', cancelledAt: '2026-12-21T22:30:00.000Z' });
    expect(sheet(html)).toContain(
      `<p class="number-line"><bdi dir="ltr">PO-2026-000007</bdi> — ملغى — أصل<br />تاريخ الإلغاء: ${formatYmd('2026-12-22', 'ar')}</p>`,
    );
    expect(says(paper())).not.toContain('تاريخ الإلغاء');
  });

  it('numbers each page out of how many there are, over the letterhead’s own rule', () => {
    const html = paper();
    expect(html).toContain(
      '@page { @bottom-center { direction: rtl; content: "PO-2026-000007 — أصل — صفحة " counter(page) " من " counter(pages) ""; } }',
    );
    expect(html.indexOf('counter(pages)')).toBeGreaterThan(html.indexOf('counter(page);'));
    expect(html.indexOf('counter(pages)')).toBeLessThan(html.indexOf('</style>'));
  });
});

describe('the paper’s fixed words', () => {
  it('are its title, the office it comes from and the heads of its lines', () => {
    const html = sheet(paper());
    expect(html).toContain('<h1>أمر شراء</h1>');
    expect(html).toContain('<p class="office">المشتريات</p>');
    expect(rowsOf(html)[0]).toEqual([
      'م',
      'الصنف',
      'الوحدة',
      'الكمية',
      'سعر الوحدة قبل الضريبة (بالجنيه)',
      'إجمالي البند قبل الضريبة (بالجنيه)',
      'مخزن التسليم',
    ]);
    expect(html).toContain('<h2>مسار الموافقة</h2>');
  });
});

describe('who it is for, and what it answers', () => {
  it('names the supplier as the order kept them, its day, its RFQ and the supplier’s own reference', () => {
    const { supplier } = orderPaper();
    const html = paper({
      supplier: {
        ...supplier,
        commercialRegistry: '45678',
        taxNumber: '11-22-33',
        address: '12 شارع المثال، القاهرة',
      },
    });
    expect(sheet(html)).toContain(
      '<div class="fact to"><b>السادة /</b> <bdi>المورد الأول</bdi></div>',
    );
    expect(says(html)).toContain(
      [
        'السادة / المورد الأول',
        'رقم السجل التجاري: 45678',
        'رقم التسجيل الضريبي: 11-22-33',
        'العنوان: 12 شارع المثال، القاهرة',
        `تاريخ الأمر: ${formatYmd('2026-12-18', 'ar')}`,
        'رقم طلب عروض الأسعار: RFQ-2026-000007',
        'رقم العرض لدى المورد: Q-88/2026',
      ].join(' '),
    );
    for (const code of ['RFQ-2026-000007', 'Q-88/2026']) {
      expect(sheet(html)).toContain(`<bdi dir="ltr">${code}</bdi>`);
    }
    // Neither the supplier's code, which is the system's own, nor a name in English.
    expect(html).not.toContain('SUP-00001');
    expect(html).not.toContain('First supplier');
  });

  it('writes a dash for what the order does not have', () => {
    const html = says(paper({ rfqNumber: null, supplierQuoteRef: null }));
    for (const label of [
      'رقم السجل التجاري',
      'رقم التسجيل الضريبي',
      'العنوان',
      'رقم طلب عروض الأسعار',
      'رقم العرض لدى المورد',
      'شروط التسليم',
      'شروط الدفع',
    ]) {
      expect(html).toContain(`${label}: —`);
    }
  });
});

describe('the lines', () => {
  it('each say their item, code, unit, quantity, bare figures and store', () => {
    const html = paper({
      lines: [
        orderPaperLine({ qty: 1250, unitPrice: 125.5, lineTotal: 156875 }),
        orderPaperLine({
          itemCode: 'ITM-00002',
          itemName: { ar: 'أقلام جاف', en: 'Pens' },
          unitName: null,
          warehouse: {
            code: 'TNT-01',
            name: { ar: 'مخزن طنطا', en: 'Tanta store' },
            branchName: null,
          },
        }),
        orderPaperLine({ itemCode: 'ITM-00003', warehouse: null }),
      ],
    });
    expect(rowsOf(html).slice(1)).toEqual([
      [
        '1',
        'ورق تصوير ITM-00001',
        'رزمة',
        '1,250',
        '125.50',
        '156,875.00',
        'مخزن القاهرة الرئيسي CAI-01 — القاهرة',
      ],
      ['2', 'أقلام جاف ITM-00002', '—', '10', '125.00', '1,250.00', 'مخزن طنطا TNT-01'],
      ['3', 'ورق تصوير ITM-00003', 'رزمة', '10', '125.00', '1,250.00', '—'],
    ]);
    expect(sheet(html)).toContain(
      '<span class="code"><bdi dir="ltr">CAI-01</bdi> — <bdi>القاهرة</bdi></span>',
    );
  });

  it('stand in one table however many they are, whose heads the browser draws on each page', () => {
    const html = paper({ lines: Array.from({ length: 100 }, () => orderPaperLine()) });
    expect(sheet(html).match(/<table\b/gu)).toHaveLength(1);
    expect(sheet(html).match(/<thead>/gu)).toHaveLength(1);
    expect(rowsOf(html)).toHaveLength(101);
    expect(html).toContain('.lines thead { display: table-header-group; }');
    expect(html).toContain('.lines tr { break-inside: avoid; }');
  });

  it('share the sheet’s whole width, each column by its own name', () => {
    const html = paper();
    const drawn = [...sheet(html).matchAll(/<col class="([a-zA-Z]+)" \/>/gu)].map((m) => m[1]);
    const rules = [...html.matchAll(/\.lines\.order col\.([a-zA-Z]+) \{ width: (\d+)%; \}/gu)];
    const paperRules = rules.slice(0, 7);
    expect(paperRules.map((m) => m[1])).toEqual(drawn);
    expect(drawn).toHaveLength(7);
    const total = (of: Map<string | undefined, number>): number =>
      [...of.values()].reduce((sum, width) => sum + width, 0);
    const widths = new Map(paperRules.map((m) => [m[1], Number(m[2])]));
    expect(total(widths)).toBe(100);
    // A phone gives the unit's head its width out of the item's, and the sheet is as wide.
    for (const [, column, width] of rules.slice(7)) widths.set(column, Number(width));
    expect(widths.get('unit')).toBe(13);
    expect(total(widths)).toBe(100);
  });

  it('take less of a phone’s screen than of the paper', () => {
    const html = paper();
    const phone = html.slice(html.lastIndexOf('@media screen and (max-width: 860px)'));
    expect(phone).toContain('.lines.order { font-size: 8pt; }');
    expect(phone).toContain('.lines.order .code, .lines.order .cut { font-size: 7pt; }');
    expect(phone).toContain('.bar .number { white-space: normal; }');
    expect(html.indexOf('.lines.order { font-size: 11pt; }')).toBeGreaterThan(-1);
  });
});

describe('what was cancelled of it', () => {
  const CUT = {
    lines: [
      orderPaperLine({ qty: 1250, cancelledQty: 1200, lineTotal: 156250 }),
      orderPaperLine({ itemCode: 'ITM-00002' }),
    ],
    netTotal: 157500,
    cancelledTotal: 150000,
  } satisfies Partial<AdministrationPurchaseOrderPaperDto>;

  it('stands under the line it was cut from, with what stays, beside figures that did not move', () => {
    const html = paper(CUT);
    const [, cut, whole] = rowsOf(html);
    expect(cut?.slice(3, 6)).toEqual([
      '1,250 الملغى: 1,200 بعد الإلغاء: 50',
      '125.00',
      '156,250.00',
    ]);
    // Ordered less cancelled, whatever has come since: the paper must not promise it as still to come.
    expect(says(html)).not.toContain('المتبقي');
    expect(whole?.[3]).toBe('10');
    expect(sheet(html).match(/<span class="cut">/gu)).toHaveLength(2);
    const sums = between(html, '<div class="facts money">', '<div class="facts terms">');
    expect(sums).toContain(`صافي قيمة الأمر قبل الضريبة: ${money(157500)}`);
    expect(sums).toContain(`إجمالي الأمر: ${money(1482)}`);
    expect(sums).toMatch(
      /قيمة الكميات الملغاة قبل الضريبة: .* قيمة الأمر بعد الإلغاء قبل الضريبة: /u,
    );
    expect(sums).toContain(`قيمة الكميات الملغاة قبل الضريبة: ${money(150000)}`);
    expect(sums).toContain(`قيمة الأمر بعد الإلغاء قبل الضريبة: ${money(7500)}`);
  });

  it('is not spoken of on an order cancelled whole since: its part alone would read as all of it', () => {
    const html = paper({ ...CUT, status: 'cancelled', cancelledAt: '2026-12-22T09:00:00.000Z' });
    expect(rowsOf(html)[1]?.[3]).toBe('1,250');
    expect(sheet(html)).not.toContain('class="cut"');
    for (const word of ['الملغى', 'الملغاة', 'المتبقي', 'بعد الإلغاء'])
      expect(says(html), word).not.toContain(word);
    expect(says(html)).toContain(`إجمالي الأمر: ${money(1482)}`);
  });

  it('is not spoken of where nothing was', () => {
    expect(sheet(paper())).not.toContain('class="cut"');
    expect(says(paper())).not.toContain('الملغاة');
    expect(says(paper())).not.toContain('المتبقي');
    expect(says(paper())).not.toContain('بعد الإلغاء');
  });
});

describe('what it comes to', () => {
  const sums = (over: Partial<AdministrationPurchaseOrderPaperDto>): string =>
    between(paper(over), '<div class="facts money">', '<div class="facts terms">');
  const NET = `صافي قيمة الأمر قبل الضريبة: ${money(1250)}`;
  const REST = `ضريبة الأمر: ${money(182)} إجمالي الأمر: ${money(1482)}`;

  it('says an addition or a discount in words, with its reason when there is one', () => {
    expect(sums({ adjustmentNote: 'مصاريف نقل' })).toBe(
      `${NET} خصم أو إضافة على الأمر: إضافة: ${money(50)} سبب الخصم أو الإضافة: مصاريف نقل ${REST}`,
    );
    expect(sums({ adjustment: -50 })).toBe(
      `${NET} خصم أو إضافة على الأمر: خصم: ${money(50)} ${REST}`,
    );
  });

  it('says neither of an order that has none', () => {
    expect(sums({ adjustment: 0 })).toBe(`${NET} ${REST}`);
  });
});

describe('its terms', () => {
  it('are its delivery day, both terms on the lines they were typed on, and notes when there are any', () => {
    const html = paper({
      deliveryTerms: 'خلال أسبوعين\nعلى نفقة المورد',
      paymentTerms: 'خلال ثلاثين يومًا',
      notes: ' التسليم\nبالمخزن ',
    });
    expect(says(html)).toContain(
      `موعد التسليم: ${formatYmd('2027-01-10', 'ar')} شروط التسليم: خلال أسبوعين على نفقة المورد شروط الدفع: خلال ثلاثين يومًا ملاحظات: التسليم بالمخزن`,
    );
    expect(sheet(html)).toContain('<bdi>خلال أسبوعين\nعلى نفقة المورد</bdi>');
    expect(html).toContain('.terms .fact { white-space: pre-line; }');
    expect(sheet(html)).toContain(
      '<p class="paper-notes"><b>ملاحظات:</b> <bdi>التسليم\nبالمخزن</bdi></p>',
    );
    for (const none of [null, '  ']) {
      expect(sheet(paper({ notes: none }))).not.toContain('class="paper-notes"');
    }
  });

  it('leave a draft’s delivery day to the pen', () => {
    const html = paper({ ...DRAFT, expectedDeliveryAt: null });
    expect(sheet(html)).toContain('<b>موعد التسليم:</b> <span class="blank"></span>');
    expect(sheet(html).match(/<span class="blank"><\/span>/gu)).toHaveLength(1);
    expect(sheet(paper())).not.toContain('class="blank"');
  });
});

describe('who approved it, and who signs', () => {
  const approval = orderPaper().approvals[0];
  if (approval === undefined) throw new Error('the fixture has an approval');

  it('names each rung in the order sent, who decided it, and the Cairo day', () => {
    const html = paper({
      approvals: [
        // 22:30 in UTC on the 18th is half past midnight on the 19th in Cairo.
        { ...approval, decidedAt: '2026-12-18T22:30:00.000Z' },
        { stepLabel: null, deciderName: null, decidedAt: '2026-12-20T09:00:00.000Z' },
      ],
    });
    expect(between(html, '<h2>', '<div class="signs">')).toBe(
      `مسار الموافقة مدير المشتريات: سارة نبيل — ${formatYmd('2026-12-19', 'ar')} صاحب القرار: — — ${formatYmd('2026-12-20', 'ar')}`,
    );
  });

  it('has three blocks to sign, the supplier’s last with its stamp and its date', () => {
    const html = paper();
    expect([...html.matchAll(/data-sign="([a-zA-Z]+)"/gu)].map((m) => m[1])).toEqual([
      'procurementOfficer',
      'procurementManager',
      'supplier',
    ]);
    expect(between(html, '<div class="award-close">', '<footer')).toMatch(
      /مسؤول المشتريات الاسم: هالة نبيل التوقيع: مدير المشتريات الاسم: التوقيع: المورد الاسم: التوقيع: الختم: التاريخ:$/u,
    );
  });

  it('keeps the approvals and the signatures in one block, and the totals and the terms with them', () => {
    const html = paper();
    expect(sheet(html)).toMatch(
      /<div class="award-close">\s*<h2>(?:(?!award-close)[\s\S])*<div class="signs">(?:(?!<footer)[\s\S])*<\/div>\s*<\/div>\s*<footer class="foot">/u,
    );
    // So the page the supplier signs says what it comes to: the close asks for what is before it, and
    // that is one block too.
    expect(html).toContain('.award-close { break-before: avoid; break-inside: avoid;');
    expect(html.match(/break-before/gu)).toHaveLength(1);
    expect(html).toMatch(/\.sums \{[^}]*break-inside: avoid; \}/u);
    // A browser keeps blocks together and not the parts of a flex box, which the page is.
    expect(html).toMatch(/<\/p>\s*<div>\s*<h1>/u);
  });

  it('sets the supplier beside the order and the money beside the terms, so a short order takes one page', () => {
    const html = paper();
    const facts = [
      ...sheet(html).matchAll(/<div class="facts([a-z ]*)">([\s\S]*?)\n {2}<\/div>/gu),
    ];
    const labels = facts.map((block) => [
      block[1],
      [...(block[2] ?? '').matchAll(/<b>([^<]*):?<\/b>/gu)].length,
    ]);
    // Who it is for, theirs, the order's own; the money, the terms; who approved it.
    expect(labels).toEqual([
      ['', 1],
      ['', 3],
      ['', 3],
      [' money', 4],
      [' terms', 3],
      ['', 1],
    ]);
    const at = (markup: string): number => sheet(html).indexOf(markup);
    const inOrder = [
      '<div class="heads">',
      '<table class="lines order">',
      '<div class="sums">',
      '<div class="facts money">',
      '<div class="facts terms">',
      '<div class="award-close',
    ].map(at);
    expect(inOrder).not.toContain(-1);
    expect(inOrder).toEqual([...inOrder].sort((one, other) => one - other));
    expect(html).toContain('.heads { display: flex; gap: 8mm;');
    expect(html).toContain('.facts.money { float: left; width: 46%;');
    // Not parted between two pages, and what the money floats in ends below it.
    expect(html).toContain('.sums { display: flow-root; margin-top: 3mm; break-inside: avoid; }');
    // On a phone they stand one under another again.
    const phone = html.slice(html.lastIndexOf('@media screen and (max-width: 860px)'));
    expect(phone).toContain('.heads { display: block; }');
    expect(phone).toContain('.facts.money { float: none; width: auto;');
  });

  it('has no head over approvals there are none of, and keeps what comes before with the signatures', () => {
    const html = sheet(paper({ status: 'pendingApproval', printNumber: null, approvals: [] }));
    expect(html).not.toContain('<h2>');
    expect(html).toContain('<div class="award-close"><div class="signs">');
  });
});

describe('the page', () => {
  it('makes everything typed or stored safe', () => {
    const typed = `<img src=x onerror="a()">&'`;
    const name = { ar: typed, en: 'not on the paper' };
    const html = paper({
      number: typed,
      rfqNumber: typed,
      supplierQuoteRef: typed,
      supplier: {
        supplierId: 's-1',
        code: 'SUP-00001',
        name,
        commercialRegistry: typed,
        taxNumber: typed,
        address: typed,
      },
      lines: [
        orderPaperLine({
          itemCode: typed,
          itemName: name,
          unitName: name,
          warehouse: { code: typed, name, branchName: name },
        }),
      ],
      adjustmentNote: typed,
      deliveryTerms: typed,
      paymentTerms: typed,
      notes: typed,
      approvals: [{ stepLabel: name, deciderName: typed, decidedAt: '2026-12-19T09:00:00.000Z' }],
      signatories: [{ role: 'procurementOfficer', title: typed, name: typed }],
    });
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('not on the paper');
    // The number's four places; the RFQ and the reference (2); the supplier (4); the line (6); the reason
    // for the adjustment (1); the terms and the notes (3); the approval (2); the signature (2).
    expect(html.match(/&lt;img src=x onerror=&quot;a\(\)&quot;&gt;&amp;&#39;/gu)).toHaveLength(24);
    expect(html.slice(html.indexOf('<style>'), html.indexOf('</style>'))).not.toMatch(
      /img src|onerror|a\(\)/u,
    );
  });

  it('carries no script and no handler: its buttons are marked, and in the reader’s words', () => {
    const html = paper();
    expect(html).not.toMatch(/<script\b/iu);
    expect(html).not.toMatch(/\son[a-z]+=/iu);
    expect(html).toContain('<button type="button" class="primary" data-print>Print</button>');
    expect(html).toContain('<button type="button" data-close>Close</button>');
  });

  it('is the same paper for a reader who chose Arabic-Indic digits', () => {
    const cut = (): string =>
      paper({
        printNumber: 12,
        lines: [orderPaperLine({ cancelledQty: 4 })],
        cancelledTotal: 500,
      });
    const latin = withReaderDigits('latn', cut);
    const arabic = withReaderDigits('arab', cut);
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

  it('asks for nothing when the browser blocked the tab, so nothing is counted', async () => {
    open.mockReturnValue(null);
    const load = vi.fn(() => Promise.resolve(orderPaper()));
    expect(await printPurchaseOrderPaper(load, labels)).toBeNull();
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
      return Promise.resolve(orderPaper());
    });
    expect(await printPurchaseOrderPaper(load, labels)).toEqual(orderPaper());
    expect(order).toEqual(['open', 'load']);
    expect(open).toHaveBeenCalledWith('Loading…');
    expect(write).toHaveBeenCalledWith(win, buildPurchaseOrderHtml(orderPaper(), labels));
    expect(win.close).not.toHaveBeenCalled();
  });

  it('says that a counted paper came to a tab closed meanwhile, and nothing of a preview', async () => {
    open.mockReturnValue({ close: vi.fn(), closed: true } as unknown as Window);
    await expect(
      printPurchaseOrderPaper(() => Promise.resolve(orderPaper({ printNumber: 1 })), labels),
    ).rejects.toThrow('closed');
    expect(write).not.toHaveBeenCalled();
    const preview = orderPaper({ status: 'pendingApproval', printNumber: null });
    expect(await printPurchaseOrderPaper(() => Promise.resolve(preview), labels)).toEqual(preview);
  });

  it('closes the tab on a refusal and hands it back', async () => {
    const win = { close: vi.fn() } as unknown as Window;
    open.mockReturnValue(win);
    const refused = new Error('422');
    await expect(printPurchaseOrderPaper(() => Promise.reject(refused), labels)).rejects.toBe(
      refused,
    );
    expect(win.close).toHaveBeenCalledTimes(1);
    expect(write).not.toHaveBeenCalled();
  });

  it('closes the tab on a paper it could not write into it, and hands that back too', async () => {
    const win = { close: vi.fn() } as unknown as Window;
    open.mockReturnValue(win);
    const broken = new Error('the tab is gone');
    write.mockImplementation(() => {
      throw broken;
    });
    await expect(printPurchaseOrderPaper(() => Promise.resolve(orderPaper()), labels)).rejects.toBe(
      broken,
    );
    expect(win.close).toHaveBeenCalledTimes(1);
  });
});
