// The request for quotation on paper (P3 plan §8.2; design §11.6): what a supplier is handed as the
// RFQ stands — a draft's word in place of its number, a cancelled one's notice with the day and no
// reason — no price anywhere, the server's signatories in its order, everything typed made safe, no
// script in the page, Latin digits for every reader, and the one print door. The paper's fixed words
// are written out here, since a paper that lost one would still match the dictionary it came from.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type AdministrationRfqRequestPaperDto } from '@ecms/contracts';
import { EGYCASH_LOGO } from '@ecms/contracts/egycash-logo';
import { openPrintWindow, writePrintWindow } from '../../../shared/lib/print-window';
import { ARABIC_INDIC_FIGURE, withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import { rfqPaper, rfqSupplier } from '../rfq-fixtures';
import { ar } from '../screen-fixtures';
import { formatYmd } from './purchase-request-view';
import { buildRfqRequestHtml, printRfqRequest } from './rfq-print';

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
    expect(await printRfqRequest(load, labels)).toBeNull();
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
    expect(await printRfqRequest(load, labels)).toEqual(rfqPaper());
    expect(order).toEqual(['open', 'load']);
    expect(open).toHaveBeenCalledWith('Loading…');
    expect(write).toHaveBeenCalledWith(win, buildRfqRequestHtml(rfqPaper(), labels));
  });

  it('closes the tab on a refusal and hands it back', async () => {
    const win = { close: vi.fn() } as unknown as Window;
    open.mockReturnValue(win);
    const refused = new Error('422');
    await expect(printRfqRequest(() => Promise.reject(refused), labels)).rejects.toBe(refused);
    expect(win.close).toHaveBeenCalledTimes(1);
    expect(write).not.toHaveBeenCalled();
  });
});
