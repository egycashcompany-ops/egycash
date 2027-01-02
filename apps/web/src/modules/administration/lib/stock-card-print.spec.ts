// The stock's cards on paper (P5 plan §7.13), proven by what they hold: the page's own columns and lines
// under the stores' office, an item's movements between the same two balances, and a store's items; which
// sheet is turned wide; what a filed sheet has to say for itself, whose stores, which branch, which category,
// and never «نطاقك»; Arabic and Latin figures whoever prints it; no signature, total or cost. And the tab:
// opened before anything is read, and closed where the card never came.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  openPrintDocument,
  openPrintWindow,
  writePrintWindow,
} from '../../../shared/lib/print-window';
import { ARABIC_INDIC_FIGURE, withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import { formatBusinessDateTime } from '../../../shared/lib/format';
import { buildFleetReportHtml } from '../../fleet/lib/fleet-report-print';
import { itemCard, itemCardRow, warehouseCard, warehouseCardRow } from '../stock-fixtures';
import { formatYmd } from './purchase-request-view';
import { itemCardReport, printStockCard, warehouseCardReport } from './stock-card-print';

vi.mock('../../../shared/lib/print-window', () => ({
  openPrintDocument: vi.fn(),
  openPrintWindow: vi.fn(),
  writePrintWindow: vi.fn(),
}));

const TODAY = '2026-12-18';
const COMPANY = { wholeCompany: true, branchName: null, today: TODAY };
const report = (
  over: Parameters<typeof itemCard>[0] = {},
  told: Partial<Parameters<typeof itemCardReport>[1]> = {},
) => itemCardReport(itemCard(over), { ...COMPANY, ...told });

const DAYS = `من تاريخ ${formatYmd('2026-11-19', 'ar')} إلى تاريخ ${formatYmd(TODAY, 'ar')}`;
const ITEM = 'ورق تصوير (ITM-00001) · الوحدة: رزمة';

beforeEach(() => {
  vi.mocked(openPrintDocument).mockReset();
  vi.mocked(openPrintWindow).mockReset();
  vi.mocked(writePrintWindow).mockReset();
});

describe('an item’s card on paper', () => {
  it('is titled and headed as the page, by the stores’ office, for nobody to sign', () => {
    const sheet = report();
    expect(sheet).toMatchObject({
      title: 'كارت صنف',
      department: 'المخازن',
      subtitle: `مخزن القاهرة الرئيسي (CAI-01) · ${ITEM} · ${DAYS}`,
      header: ['التاريخ', 'المستند', 'الحركة', 'الطرف الآخر', 'وارد', 'صادر', 'الرصيد'],
      serialHeader: 'م',
      orientation: 'portrait',
      totals: [],
    });
    for (const none of ['signatories', 'totalRow', 'totalLine'])
      expect(sheet).not.toHaveProperty(none);
  });

  it('holds every movement between its two balances, each once, the unit beside the balances', () => {
    expect(report().rows).toEqual([
      ['', '', 'رصيد أول المدة', '', '', '', '10 رزمة'],
      [
        formatBusinessDateTime('2026-12-01T09:00:00.000Z', 'ar'),
        'GRN-2026-000001',
        'توريد',
        'المتحدة للتوريدات',
        '30',
        '—',
        '40',
      ],
      [
        formatBusinessDateTime('2026-12-05T09:00:00.000Z', 'ar'),
        'SRN-2026-000001',
        'مرتجع مشتريات',
        // Whom the goods went back to, and not why.
        'المتحدة للتوريدات',
        '—',
        '5',
        '35',
      ],
      [
        formatBusinessDateTime('2026-12-10T09:00:00.000Z', 'ar'),
        'ADJ-2026-000001',
        'هالك',
        'انتهاء صلاحية — انتهت الصلاحية على الرف',
        '—',
        '2',
        '33',
      ],
      ['', '', 'رصيد آخر المدة', '', '', '', '33 رزمة'],
    ]);
    const hundreds = Array.from({ length: 230 }, (_, i) => itemCardRow({ id: `mv-${String(i)}` }));
    const long = report({ rows: hundreds, openingQty: 1200, closingQty: 8100 }).rows;
    expect(long).toHaveLength(232);
    expect([long[0]?.at(-1), long.at(-1)?.at(-1)]).toEqual(['1,200 رزمة', '8,100 رزمة']);
  });

  it('says why a movement was made where no words were written beside it, and a dash where nothing says', () => {
    const party = (over: Parameters<typeof itemCardRow>[0]): string | undefined =>
      report({ rows: [itemCardRow({ supplier: null, ...over })] }).rows[1]?.[3];
    expect(party({ kind: 'writeOff', reasonCode: 'expired' })).toBe('انتهاء صلاحية');
    expect(party({ kind: 'supplierReturn', reasonCode: 'damaged', reason: 'وصلت مبتلة' })).toBe(
      '—',
    );
    expect(party({ kind: 'openingBalance' })).toBe('—');
  });

  it('says the department that asked, of what the store gave out or took back (P6.W4a)', () => {
    const department = { ar: 'خدمة العملاء', en: 'Customer service' };
    for (const kind of ['issue', 'issueReturn'] as const) {
      const row = itemCardRow({ kind, supplier: null, department, reasonCode: 'surplus' });
      expect(report({ rows: [row] }).rows[1]?.[3], kind).toBe('خدمة العملاء');
    }
  });

  it('says of every store whose they are and which branch narrowed them, and never «نطاقك»', () => {
    const every = { warehouse: null };
    const branchName = { ar: 'الإسكندرية', en: 'Alexandria' };
    const narrower = 'كل المخازن ضمن نطاق الحساب الذي طبع الكارت';
    for (const [told, stores] of [
      [{}, 'كل المخازن'],
      [{ branchName }, 'كل المخازن · الفرع: الإسكندرية'],
      [{ wholeCompany: false }, narrower],
      [{ wholeCompany: false, branchName }, `${narrower} · الفرع: الإسكندرية`],
    ] as const) {
      const sheet = report(every, told);
      expect(sheet.subtitle).toBe(`${stores} · ${ITEM} · ${DAYS}`);
      expect(JSON.stringify(sheet)).not.toContain('نطاقك');
    }
    // Each movement says its store, and the two balances leave it to the line under the title. The column
    // more turns the sheet wide.
    const { header, rows, orientation } = report(every);
    expect(orientation).toBe('landscape');
    expect(header[4]).toBe('المخزن');
    expect(rows.map((row) => row[4])).toEqual([
      '',
      ...Array.from({ length: 3 }, () => 'مخزن القاهرة الرئيسي (CAI-01)'),
      '',
    ]);
    for (const row of rows) expect(row).toHaveLength(header.length);
    const gone = itemCardRow({ warehouseCode: null, warehouseName: null });
    expect(report({ ...every, rows: [gone] }).rows[1]?.[4]).toBe('—');
  });

  it('says from the first movement where the start was left open', () => {
    expect(report({ from: null }).subtitle).toBe(
      `مخزن القاهرة الرئيسي (CAI-01) · ${ITEM} · منذ أول حركة إلى تاريخ ${formatYmd(TODAY, 'ar')}`,
    );
  });

  it('says that nothing moved between the two balances, in words that name no reader', () => {
    const { warehouse } = itemCard();
    for (const [over, words] of [
      [{ warehouse }, 'لم يتحرك هذا الصنف في المخزن خلال هذه الفترة.'],
      [{ warehouse, from: null }, 'لم يتحرك هذا الصنف في المخزن.'],
      // It may have moved after an earlier end, so of that one it is not said that it never did.
      [
        { warehouse, from: null, to: '2026-12-17' },
        'لم يتحرك هذا الصنف في المخزن خلال هذه الفترة.',
      ],
      [{ warehouse: null }, 'لم يتحرك هذا الصنف في هذه المخازن خلال هذه الفترة.'],
    ] as const) {
      const { rows } = report({ ...over, rows: [] });
      expect(rows.map((row) => row[2])).toEqual(['رصيد أول المدة', words, 'رصيد آخر المدة']);
    }
  });

  it('leaves out a unit that the item has none of', () => {
    const { item } = itemCard();
    const sheet = report({ item: { ...item, unitName: null } });
    expect(sheet.subtitle).toBe(`مخزن القاهرة الرئيسي (CAI-01) · ورق تصوير (ITM-00001) · ${DAYS}`);
    expect(sheet.rows[0]?.at(-1)).toBe('10');
  });

  it('is written in Latin figures under a reader who chose the others, on the company’s form', () => {
    const wide = { warehouse: null, openingQty: 1234.5 };
    const chosen = withReaderDigits('arab', () => report(wide));
    expect(chosen).toEqual(report(wide));
    const html = buildFleetReportHtml(chosen);
    expect(html).not.toMatch(ARABIC_INDIC_FIGURE);
    expect(html).toContain('1,234.5 رزمة');
    expect(html).not.toContain('التوقيع');
    // The balances are rows of the table, numbered with the rest.
    expect(html).toContain('<td class="ser">5</td>');
  });
});

describe('a store’s card on paper', () => {
  const paper = (over: Parameters<typeof warehouseCard>[0] = {}, category: string | null = null) =>
    warehouseCardReport(warehouseCard(over), { category });

  it('is titled and headed as the page, on a sheet turned wide, for nobody to sign', () => {
    const sheet = paper();
    expect(sheet).toMatchObject({
      title: 'كارت مخزن',
      department: 'المخازن',
      subtitle: `مخزن القاهرة الرئيسي (CAI-01) · الفرع: القاهرة · ${DAYS}`,
      header: ['كود الصنف', 'الصنف', 'الوحدة', 'أول المدة', 'وارد', 'صادر', 'آخر المدة'],
      serialHeader: 'م',
      orientation: 'landscape',
      totals: [],
    });
    for (const none of ['signatories', 'totalRow', 'totalLine'])
      expect(sheet).not.toHaveProperty(none);
  });

  it('holds every item once, with a 0 where nothing moved and a dash for a unit that is not there', () => {
    const unnamed = warehouseCardRow({ unitName: null, openingQty: 1200.5, closingQty: 1223.5 });
    expect(paper({ rows: [...warehouseCard().rows, unnamed] }).rows).toEqual([
      ['ITM-00001', 'ورق تصوير', 'رزمة', '10', '30', '7', '33'],
      ['ITM-00002', 'أقلام جاف', 'علبة', '6', '0', '0', '6'],
      ['ITM-00001', 'ورق تصوير', '—', '1,200.5', '30', '7', '1,223.5'],
    ]);
  });

  it('says the category it was narrowed to, and only then, and a branch that has a name', () => {
    expect(paper({}, 'الأحبار — حبر ليزر').subtitle).toBe(
      `مخزن القاهرة الرئيسي (CAI-01) · الفرع: القاهرة · التصنيف: الأحبار — حبر ليزر · ${DAYS}`,
    );
    const { warehouse } = warehouseCard();
    expect(paper({ warehouse: { ...warehouse, branchName: null } }).subtitle).toBe(
      `مخزن القاهرة الرئيسي (CAI-01) · ${DAYS}`,
    );
  });

  it('says of an empty one what the page says, in the table’s place', () => {
    for (const [category, words] of [
      [null, 'لم يتحرك أي صنف في هذا المخزن حتى نهاية هذه الفترة.'],
      ['الأحبار', 'لم يتحرك أي صنف من هذا التصنيف في هذا المخزن حتى نهاية هذه الفترة.'],
    ] as const) {
      expect(buildFleetReportHtml(paper({ rows: [] }, category))).toContain(words);
    }
  });

  it('is written in Latin figures under a reader who chose the others, on the company’s form', () => {
    const chosen = withReaderDigits('arab', () => paper());
    expect(chosen).toEqual(paper());
    const html = buildFleetReportHtml(chosen);
    expect(html).not.toMatch(ARABIC_INDIC_FIGURE);
    expect(html).toContain('size: A4 landscape');
    expect(html).not.toContain('التوقيع');
  });
});

describe('the tab of a card', () => {
  const tab = (closed = false) => ({ close: vi.fn(), closed }) as unknown as Window;

  it('opens before the card is asked for, and is filled once it came whole', async () => {
    const opened = tab();
    vi.mocked(openPrintWindow).mockReturnValue(opened);
    const compose = vi.fn(() => {
      // The browser lets a tab open inside the click alone, and nothing waits before it.
      expect(openPrintWindow).toHaveBeenCalledExactlyOnceWith('لحظة');
      return Promise.resolve(report());
    });
    const printing = printStockCard('لحظة', compose);
    expect(compose).toHaveBeenCalledOnce();
    expect(writePrintWindow).not.toHaveBeenCalled();
    await expect(printing).resolves.toEqual(report());
    expect(writePrintWindow).toHaveBeenCalledExactlyOnceWith(
      opened,
      buildFleetReportHtml(report()),
    );
    expect(openPrintDocument).not.toHaveBeenCalled();
    expect(opened.close).not.toHaveBeenCalled();
  });

  it('that the browser blocked asks for nothing', async () => {
    vi.mocked(openPrintWindow).mockReturnValue(null);
    const compose = vi.fn();
    await expect(printStockCard('لحظة', compose)).resolves.toBeNull();
    expect(compose).not.toHaveBeenCalled();
  });

  it('is closed where the card could not be read, and the caller is told why', async () => {
    const opened = tab();
    vi.mocked(openPrintWindow).mockReturnValue(opened);
    const lost = new Error('lost');
    await expect(printStockCard('لحظة', () => Promise.reject(lost))).rejects.toBe(lost);
    expect(opened.close).toHaveBeenCalledOnce();
    expect(writePrintWindow).not.toHaveBeenCalled();
  });

  it('that the reader closed while it waited stays closed', async () => {
    vi.mocked(openPrintWindow).mockReturnValue(tab(true));
    await expect(printStockCard('لحظة', () => Promise.resolve(report()))).resolves.toEqual(
      report(),
    );
    expect(writePrintWindow).not.toHaveBeenCalled();
  });
});
