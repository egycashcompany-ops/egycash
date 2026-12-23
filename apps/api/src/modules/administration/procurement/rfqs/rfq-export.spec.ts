// The comparison's CSV file (P3 plan §8.4, §12.1), read back as a spreadsheet reads it: its columns in
// both languages; a row per offer, and none for a line nobody offered for; the mark, the escaping and
// the formula guard; an amount that stays a number, a negative one too; what a HEAD request gets; and
// one audit row for each download, whole, left part-way or broken.
import { EventEmitter } from 'node:events';
import { MONEY_MAX_AMOUNT, toMinorUnits, type Locale } from '@ecms/contracts';
import type { Response } from 'express';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComparedOffer, ComparedQuotation, RfqComparison } from './rfq-comparison';
import type { AdministrationRfqDoc } from './rfq.model';

const mocks = vi.hoisted(() => ({ record: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));

const { RFQ_EXPORT_COLUMNS, rfqExportFileName, rfqExportLines, sendRfqExport } =
  await import('./rfq-export');

const RFQ = '64a0000000000000000000f9';

interface LineFacts {
  notes: string | null;
  unitName: { ar: string; en: string } | null;
}
interface OfferFacts {
  supplier: string;
  quotationNotes: string | null;
  adjustmentMinor: number;
  unitPriceMinor: number;
  lineTotalMinor: number;
  leadTimeDays: number | null;
  judged: Partial<Omit<ComparedQuotation, 'quotation'>>;
  flags: Partial<Pick<ComparedOffer, 'partial' | 'lowest' | 'awarded'>>;
}

/** One offer: 6 of a line of 10 at 12.50 each, valid, with whatever `over` says of it. */
const offer = (over: Partial<OfferFacts> = {}): ComparedOffer =>
  ({
    by: {
      quotation: {
        _id: new Types.ObjectId(),
        supplier: {
          code: 'SUP-00001',
          name: { ar: over.supplier ?? 'مكتبة النخيل', en: over.supplier ?? 'Palm Stationers' },
        },
        notes: over.quotationNotes ?? null,
        adjustmentMinor: over.adjustmentMinor ?? 0,
        validUntil: new Date('2026-12-31T00:00:00.000Z'),
      },
      valid: true,
      expired: false,
      fileUnavailable: false,
      fileBlocked: false,
      supplierInactive: false,
      ...over.judged,
    },
    offer: {
      _id: new Types.ObjectId(),
      offeredQty: 6,
      unitPriceMinor: over.unitPriceMinor ?? 12_50,
      lineTotalMinor: over.lineTotalMinor ?? 75_00,
      leadTimeDays: over.leadTimeDays === undefined ? 14 : over.leadTimeDays,
    },
    partial: true,
    lowest: false,
    awarded: false,
    ...over.flags,
  }) as unknown as ComparedOffer;

/** A comparison of these lines, each with its offers. */
const compared = (
  ...lines: { offers: ComparedOffer[]; line?: Partial<LineFacts> }[]
): RfqComparison =>
  ({
    quotations: [],
    lines: lines.map(({ offers, line }) => ({
      line: {
        itemCode: 'ITM-00001',
        itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
        unitName: { ar: 'رزمة', en: 'Ream' },
        qty: 10,
        notes: null,
        ...line,
      },
      offers,
    })),
  }) as unknown as RfqComparison;

/** The file's cells as a spreadsheet splits them (RFC 4180), the mark taken off. */
const cellsOf = (csv: string): string[][] => {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < csv.length; i += 1) {
    const char = csv[i] ?? '';
    if (quoted && char === '"' && csv[i + 1] === '"') {
      cell += '"';
      i += 1;
    } else if (char === '"') quoted = !quoted;
    else if (!quoted && (char === ',' || char === '\n')) {
      rows.at(-1)?.push(cell);
      cell = '';
      if (char === '\n') rows.push([]);
    } else cell += char;
  }
  // Every line ends with a line break, so nothing follows the last.
  expect([cell, quoted, rows.pop()]).toEqual(['', false, []]);
  return rows;
};

const file = (comparison: RfqComparison, locale: Locale = 'en'): string => {
  const { header, rows } = rfqExportLines(comparison, locale);
  return header + rows.join('');
};

/** Each offer's cells under their headers. */
const rowsOf = (comparison: RfqComparison, locale: Locale = 'en'): Record<string, string>[] => {
  const [headers = [], ...rows] = cellsOf(file(comparison, locale).slice(1));
  return rows.map((row) => {
    expect(row).toHaveLength(headers.length);
    return Object.fromEntries(headers.map((header, at) => [header, row[at] ?? '']));
  });
};

/** What a cell is to a spreadsheet: a number where it reads one, a formula, or text. */
const readAs = (cell: string): number | 'formula' | 'text' => {
  if (/^[+-]?\d+(\.\d+)?$/.test(cell)) return Number(cell);
  return /^[=+\-@\t\r\n]/.test(cell) ? 'formula' : 'text';
};

describe('the columns (P3 plan §8.4)', () => {
  it('stand in this order, headed in the reader’s language', () => {
    expect(RFQ_EXPORT_COLUMNS.map(({ en }) => en)).toEqual([
      'Line number',
      'Item code',
      'Item',
      'Unit',
      'Line notes',
      'Supplier code',
      'Supplier',
      'Requested quantity',
      'Offered quantity',
      'Unit price (EGP)',
      'Line total (EGP)',
      'Adjustment to the whole quotation (EGP)',
      'Quotation notes',
      'Lead time (days)',
      'Valid until',
      'Valid',
      'Expired',
      'File unavailable',
      'File blocked',
      'Supplier retired',
      'Partial quantity',
      'Lowest price',
      'Awarded',
    ]);
    const headers = (locale: Locale) => cellsOf(rfqExportLines(compared(), locale).header)[0];
    expect(headers('en')).toEqual(
      RFQ_EXPORT_COLUMNS.map(({ en }, at) => (at ? en : `\uFEFF${en}`)),
    );
    expect(headers('ar')).toEqual(
      RFQ_EXPORT_COLUMNS.map(({ ar }, at) => (at ? ar : `\uFEFF${ar}`)),
    );
  });

  it('say one offer whole, in Arabic and in English, the same figures and dates in both', () => {
    const one = compared({
      line: { notes: 'أبيض' },
      offers: [
        offer({
          quotationNotes: 'خصم نقدي',
          adjustmentMinor: -50_00,
          judged: { valid: false, supplierInactive: true },
          flags: { lowest: true },
        }),
      ],
    });
    const cells = (locale: Locale) => Object.values(rowsOf(one, locale)[0] ?? {});
    expect(cells('ar')).toEqual(
      [
        ['1', 'ITM-00001', 'ورق تصوير', 'رزمة', 'أبيض', 'SUP-00001', 'مكتبة النخيل'],
        ['10', '6', '12.50', '75.00', '-50.00', 'خصم نقدي', '14', '2026-12-31'],
        ['لا', 'لا', 'لا', 'لا', 'نعم', 'نعم', 'نعم', 'لا'],
      ].flat(),
    );
    expect(cells('en')).toEqual(
      [
        ['1', 'ITM-00001', 'Copy paper', 'Ream', 'أبيض', 'SUP-00001', 'Palm Stationers'],
        ['10', '6', '12.50', '75.00', '-50.00', 'خصم نقدي', '14', '2026-12-31'],
        ['no', 'no', 'no', 'no', 'yes', 'yes', 'yes', 'no'],
      ].flat(),
    );
  });

  it.each([
    ['Valid', { judged: { valid: true } }, { judged: { valid: false } }],
    ['Expired', { judged: { expired: true } }, {}],
    ['File unavailable', { judged: { fileUnavailable: true } }, {}],
    ['File blocked', { judged: { fileBlocked: true } }, {}],
    ['Supplier retired', { judged: { supplierInactive: true } }, {}],
    ['Partial quantity', {}, { flags: { partial: false } }],
    ['Lowest price', { flags: { lowest: true } }, {}],
    ['Awarded', { flags: { awarded: true } }, {}],
  ] as const)('%s is its own flag of the comparison', (column, raised, not) => {
    const rows = rowsOf(compared({ offers: [offer(raised), offer(not)] }));
    expect(rows.map((row) => row[column])).toEqual(['yes', 'no']);
  });

  it('leave empty what nobody said: a note, a unit, a lead time, and what a cancel never judged', () => {
    const [row] = rowsOf(
      compared({
        line: { unitName: null },
        offers: [offer({ leadTimeDays: null, judged: { valid: null } })],
      }),
    );
    expect(row).toMatchObject({
      Unit: '',
      'Line notes': '',
      'Quotation notes': '',
      'Lead time (days)': '',
      Valid: '',
    });
    // Delivered the same day is a lead time.
    const [sameDay] = rowsOf(compared({ offers: [offer({ leadTimeDays: 0 })] }));
    expect(sameDay?.['Lead time (days)']).toBe('0');
  });
});

describe('the rows', () => {
  it('are one per offer; a line nobody offered for has none, and its number is missing', () => {
    const rows = rowsOf(
      compared(
        { offers: [offer({ supplier: 'First' }), offer({ supplier: 'Second' })] },
        { offers: [] },
        { offers: [offer({ supplier: 'First' })] },
      ),
    );
    expect(rows.map((row) => [row['Line number'], row.Supplier])).toEqual([
      ['1', 'First'],
      ['1', 'Second'],
      ['3', 'First'],
    ]);
  });

  it('are none while nothing is recorded: the headers alone', () => {
    expect(rfqExportLines(compared({ offers: [] }), 'ar').rows).toEqual([]);
    expect(cellsOf(file(compared()))).toHaveLength(1);
  });
});

describe('what a spreadsheet makes of the cells', () => {
  it('opens as UTF-8: the byte-order mark is there once, at the start', () => {
    const csv = file(compared({ offers: [offer()] }), 'ar');
    expect(Buffer.from(csv, 'utf8').subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    expect(csv.lastIndexOf('\uFEFF')).toBe(0);
  });

  it.each([
    ['=', '=HYPERLINK("https://example.com","عرض")'],
    ['+', '+1+1'],
    ['-', '-1+1'],
    ['@', '@SUM(A1:A9)'],
    ['a tab', '\t=1+1'],
    ['a carriage return', '\r=1+1'],
    ['a line break', '\n=1+1'],
    ['a line break of two characters', '\r\n=1+1'],
  ])('shows a supplier’s name and a note that begin with %s as text, whole', (_, typed) => {
    const [row] = rowsOf(
      compared({
        line: { notes: typed },
        offers: [offer({ supplier: typed, quotationNotes: typed })],
      }),
    );
    for (const column of ['Supplier', 'Line notes', 'Quotation notes'] as const) {
      expect(readAs(typed), 'the guard has something to stop').toBe('formula');
      expect(row?.[column], column).toBe(`'${typed}`);
      expect(readAs(row?.[column] ?? ''), column).toBe('text');
    }
  });

  it('keeps quotes, commas and line breaks inside their cell', () => {
    const typed = 'ورق "فاخر", أبيض\nمقاس A4, "80" جم';
    const comparison = compared({
      line: { notes: typed },
      offers: [offer({ supplier: 'Palm, "Nile" & Co', quotationNotes: typed }), offer()],
    });
    const rows = rowsOf(comparison);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      Supplier: 'Palm, "Nile" & Co',
      'Line notes': typed,
      'Quotation notes': typed,
    });
  });

  it('adds up a negative adjustment: the guard sees its minus and lets the number through', () => {
    const adjusted = (adjustmentMinor: number) => {
      const [row] = rowsOf(compared({ offers: [offer({ adjustmentMinor })] }));
      return row?.['Adjustment to the whole quotation (EGP)'] ?? '';
    };
    expect([-50_00, -5, 0, 1, 50_00].map(adjusted)).toEqual([
      '-50.00',
      '-0.05',
      '0.00',
      '0.01',
      '50.00',
    ]);
    expect(readAs(adjusted(-50_00))).toBe(-50);
    // The same sign on something typed is a formula all the same.
    expect(readAs("'-50.00 خصم")).toBe('text');
    const [note] = rowsOf(compared({ offers: [offer({ quotationNotes: '-50.00 خصم' })] }));
    expect(note?.['Quotation notes']).toBe("'-50.00 خصم");
  });

  it('writes the largest amounts whole, to the piaster', () => {
    const largest = toMinorUnits(MONEY_MAX_AMOUNT);
    const [row] = rowsOf(
      compared({
        offers: [
          offer({
            unitPriceMinor: largest,
            lineTotalMinor: largest - 1,
            adjustmentMinor: -largest,
          }),
        ],
      }),
    );
    expect(row).toMatchObject({
      'Unit price (EGP)': '1000000000000.00',
      'Line total (EGP)': '999999999999.99',
      'Adjustment to the whole quotation (EGP)': '-1000000000000.00',
    });
  });
});

describe('the download', () => {
  /** A response that takes `room` writes, then says its client has left. */
  class FakeResponse extends EventEmitter {
    destroyed = false;
    ended = false;
    body = '';
    readonly headers = new Map<string, string>();
    readonly req: { method: string };
    constructor(
      method = 'GET',
      private room = Infinity,
      private readonly failure: Error | null = null,
    ) {
      super();
      this.req = { method };
      this.destroyed = room === 0;
    }
    setHeader(name: string, value: string): void {
      expect(this.body, 'every header before the first byte').toBe('');
      this.headers.set(name, value);
    }
    write(chunk: string): boolean {
      this.body += chunk;
      this.room -= 1;
      if (this.room > 0) return true;
      setImmediate(() => {
        if (this.failure !== null) this.emit('error', this.failure);
        this.emit('close');
      });
      return false;
    }
    end(): void {
      this.ended = true;
    }
  }
  const rfq = (number: string | null) =>
    ({ _id: new Types.ObjectId(RFQ), number }) as unknown as AdministrationRfqDoc;
  const three = compared({ offers: [offer(), offer(), offer()] });
  const send = (res: FakeResponse, number: string | null = 'RFQ-2026-000004') =>
    sendRfqExport(res as unknown as Response, { rfq: rfq(number), comparison: three }, 'ar');
  const audited = (rowCount: number, completed: boolean, number: string | null) => ({
    entityRef: { moduleId: 'administration', entityType: 'rfq', entityId: 'export' },
    action: 'export',
    changes: [
      { field: 'rowCount', old: null, new: rowCount },
      { field: 'completed', old: null, new: completed },
      { field: 'filter', old: null, new: JSON.stringify({ rfqId: RFQ, number }) },
    ],
  });

  beforeEach(() => {
    mocks.record.mockReset();
    mocks.record.mockResolvedValue(undefined);
  });

  it('is private, stored by nobody and named after the RFQ, a draft’s by the word', async () => {
    const res = new FakeResponse();
    await send(res);
    expect(Object.fromEntries(res.headers)).toEqual({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="rfq-comparison-RFQ-2026-000004.csv"',
      'Cache-Control': 'private, no-store',
    });
    expect(rfqExportFileName(rfq(null))).toBe('rfq-comparison-draft.csv');
  });

  it('is the whole file, audited once it has gone, with its rows and its RFQ', async () => {
    const res = new FakeResponse();
    mocks.record.mockImplementation(() => {
      expect(res.ended, 'the reader never waits for the audit').toBe(true);
      return Promise.resolve();
    });
    await send(res);
    expect(res.body).toBe(file(three, 'ar'));
    expect(mocks.record.mock.calls).toEqual([[audited(3, true, 'RFQ-2026-000004')]]);
    await send(new FakeResponse(), null);
    expect(mocks.record).toHaveBeenLastCalledWith(audited(3, true, null));
  });

  it('answers HEAD with the same headers, no byte and no audit row', async () => {
    const [get, head] = [new FakeResponse(), new FakeResponse('HEAD')];
    await send(get);
    mocks.record.mockClear();
    await send(head);
    expect(head.headers).toEqual(get.headers);
    expect([head.body, head.ended]).toEqual(['', true]);
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it.each([
    ['before the first byte', 0, 0],
    ['at the headers', 1, 0],
    ['part-way', 3, 1],
  ])('left %s, is audited as not completed, with the rows that went', async (_, room, rows) => {
    const res = new FakeResponse('GET', room);
    await send(res);
    expect(mocks.record.mock.calls).toEqual([[audited(rows, false, 'RFQ-2026-000004')]]);
  });

  it('that breaks is audited, then fails as it did', async () => {
    const failure = new Error('write EPIPE');
    await expect(send(new FakeResponse('GET', 2, failure))).rejects.toBe(failure);
    expect(mocks.record.mock.calls).toEqual([[audited(0, false, 'RFQ-2026-000004')]]);
  });
});
