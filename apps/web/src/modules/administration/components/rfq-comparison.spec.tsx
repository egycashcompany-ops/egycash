// The comparison of an RFQ's offers (P3.W2), proven against what it draws: each offer under its line in
// the server's order, with its marks beside what they are about and its own note; the lines with no
// standing offer; each quotation's totals and whether it counts; what the policy asks while the server answers it, and
// nothing of it once the RFQ ended; money in Latin digits beside counts in the reader's; and the file, for
// who holds its key. The suite runs in node with no DOM, so the buttons are watched and a case runs what a
// press would run.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import {
  ErrorCodes,
  type AdministrationQuotationDto,
  type AdministrationRfqComparisonDto,
  type AdministrationRfqDetailDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatMoney } from '../../../shared/lib/format';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import { toast } from '../../../shared/ui/toast/toast-store';
import * as rfqsApi from '../api/rfqs-api';
import { formatYmd } from '../lib/purchase-request-view';
import {
  comparedQuotation,
  comparisonLine,
  mixedComparison,
  quotation,
  quotationLine,
  rfqComparison,
  rfqDetail,
  rfqOffer,
  rfqSupplier,
} from '../rfq-fixtures';
import { ar, headings, renderScreen, rowOf, text } from '../screen-fixtures';
import { RfqComparison } from './RfqComparison';

const page = vi.hoisted(() => ({
  /** Whether the file is being written, as the export's button keeps it between two drawings. */
  exporting: false as unknown,
  buttons: [] as Record<string, unknown>[],
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) =>
      /at ExportButton /u.test(new Error().stack ?? '')
        ? [page.exporting, (next: unknown) => (page.exporting = next)]
        : actual.useState(initial),
  };
});
vi.mock('../../../shared/ui/Button', async (importOriginal) => {
  const actual = await importOriginal<typeof ButtonModule>();
  return {
    ...actual,
    Button: (props: Parameters<typeof actual.Button>[0]) => {
      page.buttons.push({ ...props });
      return actual.Button(props);
    },
  };
});
vi.mock('../api/rfqs-api', async (importOriginal) => ({
  ...(await importOriginal<typeof rfqsApi>()),
  exportRfqComparison: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'RfqComparison.tsx'), 'utf8');

const R = 'administration.rfqs';
const P = `${R}.comparison`;
const EXPORT = 'administrationRfq.export';
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const exportFile = vi.mocked(rfqsApi.exportRfqComparison);
const refetch = vi.fn(() => Promise.resolve());

beforeEach(() => {
  page.exporting = false;
  vi.clearAllMocks();
});

/** The four quotations behind `mixedComparison`, one offer of the first with a note. */
const LIST = [
  quotation({
    id: 'q-1',
    lines: [
      quotationLine({ lineId: 'ql-1a', notes: 'ماركة بديلة' }),
      quotationLine({ lineId: 'ql-1b' }),
    ],
  }),
  quotation({ id: 'q-2', lines: [quotationLine({ lineId: 'ql-2a' })] }),
  quotation({ id: 'q-3', lines: [quotationLine({ lineId: 'ql-3b' })] }),
  quotation({ id: 'q-4', lines: [quotationLine({ lineId: 'ql-4a' })] }),
];

interface Read {
  error?: unknown;
  /** Null while the quotations' list was never read. */
  list?: AdministrationQuotationDto[] | null;
  listError?: unknown;
  rfq?: Partial<AdministrationRfqDetailDto>;
  keys?: readonly string[];
}
const drawn = (
  /** Null before any read of it answered. */
  comparison: AdministrationRfqComparisonDto | null = mixedComparison(),
  { error = null, list = LIST, listError = null, rfq = {}, keys = [] }: Read = {},
): string => {
  page.buttons = [];
  return renderScreen({
    element: (
      <RfqComparison
        rfq={rfqDetail(rfq)}
        read={{ data: comparison ?? undefined, error, isFetching: false, refetch }}
        quotations={{ data: list ?? undefined, error: listError }}
        actions={<i data-handed="" />}
      />
    ),
    route: '/',
    path: '/',
    keys,
  });
};

/** One part of the card, up to the next one. */
const part = (html: string, name: 'minimums' | 'offers' | 'totals'): string =>
  html.split(`data-comparison-${name}=""`)[1]?.split('</section>')[0] ?? '';
/** The rows of the offers, each with its cells' text, and the line over them as `null`. */
const offerRows = (html: string): (string[] | null)[] =>
  [...part(html, 'offers').matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/gu)]
    .slice(1)
    .map(([, attributes = '', cells = '']) =>
      attributes.includes('data-row-group')
        ? null
        : [...cells.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gu)].map((cell) => text(cell[1] ?? '')),
    );
/** A supplier's own words, in a cell as wide as they are up to a phone's line, never squeezed. */
const OWN_WORDS = '<span dir="auto" class="block w-max max-w-80 break-words">';
const mark = (name: string): string => ar(`${P}.marks.${name}`);
const money = (amount: number): string => formatMoney(amount, 'EGP', 'ar');

describe('the offers, line by line', () => {
  it('names each line once over its own offers, in the server’s order, whatever they cost', () => {
    const rows = offerRows(drawn());
    // Paper and its three offers, then pens and its two; the stapler has no offer and no row.
    expect(rows.map((row) => row === null)).toEqual([
      true,
      false,
      false,
      false,
      true,
      false,
      false,
    ]);
    const suppliers = rows.flatMap((row) => (row === null ? [] : [row[0] ?? '']));
    for (const [index, name] of ['الأول', 'الثاني', 'الرابع', 'الأول', 'الثالث'].entries()) {
      expect(suppliers[index], String(index)).toContain(`المورد ${name}`);
    }
    const [paper] = part(drawn(), 'offers').split('data-row-group="').slice(1);
    expect(paper).toContain('ورق تصوير');
    expect(paper).toContain('>ITM-00001</span>');
    expect(paper).toContain(ar(`${R}.dialogs.award.asked`, { qty: '10', unit: 'رزمة' }));
    expect(paper).toContain('<span dir="auto" class="font-normal">مقاس A4</span>');
    // How many offers it has.
    expect(paper).toMatch(/tabular-nums[^>]*>3<\/span>/u);
  });

  it('writes names in their own direction and codes left to right, and holds no place for what is not there', () => {
    const html = drawn();
    for (const [direction, words] of [
      ['auto', 'المورد الأول'],
      ['auto', 'التسليم خلال أسبوع'],
      ['ltr', 'SUP-00001'],
      ['ltr', 'ITM-00001'],
      ['ltr', 'Q-118'],
    ]) {
      expect(html, words).toMatch(new RegExp(`<span dir="${direction}"[^>]*>${words}</span>`, 'u'));
    }
    // An offer with no mark, a line with no note and a paper with no number of its own.
    expect(html).not.toMatch(/<(?:span|p)[^>]*><\/(?:span|p)>/u);
    const unmeasured = drawn(rfqComparison({ lines: [comparisonLine({ unitName: null })] }));
    expect(text(unmeasured)).toContain(
      ar(`${R}.dialogs.award.asked`, { qty: '10', unit: '' }).trim(),
    );
  });

  it('names the item again in every row, for a reader who hears one row at a time', () => {
    const cells = [...drawn().matchAll(/<span class="sr-only">([^<]*)<\/span>/gu)].map((m) => m[1]);
    expect(cells).toEqual(['ورق تصوير', 'ورق تصوير', 'ورق تصوير', 'أقلام جاف', 'أقلام جاف']);
  });

  it('heads each price with “before tax”', () => {
    const heads = headings(part(drawn(), 'offers'));
    expect(heads).toEqual(
      ['supplier', 'unitPrice', 'offeredQty', 'lineTotal', 'leadTime', 'notes'].map((key) =>
        ar(`${P}.columns.${key}`),
      ),
    );
    expect(heads[1]).toContain('قبل الضريبة');
    expect(heads[3]).toContain('قبل الضريبة');
  });

  it('marks every offer that ties for the lowest, never an expired one, and moves none', () => {
    const [, first, second, expired] = offerRows(drawn());
    expect(first?.[1]).toBe(`${money(120)}${mark('lowest')}`);
    expect(second?.[1]).toBe(`${money(120)}${mark('lowest')}`);
    // The cheapest of the three, and past its day.
    expect(expired?.[1]).toBe(money(100));
    expect(expired?.[0]).toContain(mark('expired'));
  });

  it('marks the lowest where it stands, on an offer nobody can award too', () => {
    const [, , , , , partial, blocked] = offerRows(drawn());
    expect(blocked?.[0]).toContain(mark('fileBlocked'));
    expect(blocked?.[1]).toContain(mark('lowest'));
    expect(partial?.[2]).toBe(`3${mark('partial')}`);
    expect(partial?.[1]).toBe(money(50));
    // The whole of what was asked for says nothing.
    expect(blocked?.[2]).toBe('5');
    // A file found infected and then archived is both, and says both; so does a supplier retired.
    const both = drawn(
      rfqComparison({
        lines: [
          comparisonLine({
            offers: [
              rfqOffer({ fileBlocked: true, fileUnavailable: true, supplierInactive: true }),
            ],
          }),
        ],
      }),
    );
    const [, offer] = offerRows(both);
    for (const name of ['fileBlocked', 'fileUnavailable', 'supplierInactive']) {
      expect(offer?.[0], name).toContain(mark(name));
    }
  });

  it('writes a lead time of no days as none, and an unknown one as a dash', () => {
    const [, first, second, , , unknown] = offerRows(drawn());
    expect([first?.[4], second?.[4], unknown?.[4]]).toEqual(['7', '0', '—']);
  });

  it('writes each offer’s own note from the quotations’ list, and a dash where it has none', () => {
    const html = drawn();
    const [, first, second] = offerRows(html);
    expect(first?.[5]).toBe('ماركة بديلة');
    expect(part(html, 'offers')).toContain(`${OWN_WORDS}ماركة بديلة</span>`);
    expect(second?.[5]).toBe('—');
    expect(html).not.toContain(ar(`${P}.notesUnread`));
  });

  it('says the notes could not be read, never that there are none', () => {
    const offline = drawn(mixedComparison(), { list: null, listError: new Error('offline') });
    expect(offerRows(offline)[1]?.[5]).toBe('');
    expect(offline).not.toContain(`${OWN_WORDS}</span>`);
    expect(offline).toContain(ar(`${P}.notesUnread`));
    // Not read yet is neither, and what a failed re-read held is what stands.
    expect(drawn(mixedComparison(), { list: null })).not.toContain(ar(`${P}.notesUnread`));
    const held = drawn(mixedComparison(), { listError: new Error('offline') });
    expect(offerRows(held)[1]?.[5]).toBe('ماركة بديلة');
    expect(held).not.toContain(ar(`${P}.notesUnread`));
    // One an offer of the comparison is not in yet: that offer's note is unknown.
    const behind = drawn(mixedComparison(), {
      list: LIST.slice(1),
      listError: new Error('offline'),
    });
    expect(offerRows(behind)[1]?.[5]).toBe('');
    expect(behind).toContain(ar(`${P}.notesUnread`));
    // A list refused is out of the reader's reach: nothing it held is shown.
    const refused = drawn(mixedComparison(), { listError: new ApiError('GONE', 'x', 404) });
    expect(refused).not.toContain('ماركة بديلة');
  });

  it('names under the table the lines with no standing offer, by their place in the request', () => {
    const html = drawn();
    const unoffered = html.split('data-comparison-unoffered=""')[1]?.split('</section>')[0] ?? '';
    expect(unoffered).toContain(ar(`${P}.linesWithoutOffers`));
    expect([...unoffered.matchAll(/<li>([^<]*)<\/li>/gu)].map((m) => m[1])).toEqual([
      ar(`${R}.quotations.lines.box`, { n: '3', label: 'دباسة' }),
    ]);
    expect(drawn(rfqComparison())).not.toContain(ar(`${P}.linesWithoutOffers`));
  });

  it('draws the largest comparison whole: a hundred lines of twenty offers', () => {
    const largest = rfqComparison({
      lines: Array.from({ length: 100 }, (_, line) =>
        comparisonLine({
          lineId: `line-${line}`,
          offers: Array.from({ length: 20 }, (_, supplier) =>
            rfqOffer({
              quotationId: `q-${supplier}`,
              quotationLineId: `ql-${line}-${supplier}`,
              supplier: rfqSupplier({ supplierId: `s-${supplier}` }),
            }),
          ),
        }),
      ),
    });
    const rows = offerRows(drawn(largest));
    expect(rows.filter((row) => row === null)).toHaveLength(100);
    expect(rows.filter((row) => row !== null)).toHaveLength(2000);
  });

  it('stands in the card with no frame of its own, on low rows, as its totals do', () => {
    expect(SOURCE.match(/<DataTable\s+embedded\s+dense\s/gu)).toHaveLength(2);
  });

  it('fits a phone as far as the price and its mark, each mark on one line', () => {
    const offers = part(drawn(), 'offers');
    // At the table's own floor for six columns, 45rem, the price's mark is past a phone's edge.
    expect(offers).toContain('min-width:40rem');
    const chips = [
      ...offers.matchAll(/<span class="([^"]*)"><span[^>]*>(?:(?!<\/span>)[\s\S])*/gu),
    ];
    for (const name of ['lowest', 'partial', 'expired'] as const) {
      const around = chips.filter(([whole]) => whole.endsWith(mark(name)));
      expect(around, name).not.toHaveLength(0);
      for (const [, classes] of around) expect(classes, name).toContain('whitespace-nowrap');
    }
  });

  it('keeps money in Latin digits beside quantities in the reader’s', () => {
    withReaderDigits('arab', () => {
      const [, , , , , partial] = offerRows(drawn());
      expect(partial?.[2]).toBe(`٣${mark('partial')}`);
      expect(partial?.[1]).toBe(money(50));
      expect(partial?.[1]).toMatch(/50\.00/u);
    });
  });
});

describe('the quotations’ totals', () => {
  it('writes each quotation’s figures, its terms and its paper’s own number', () => {
    const totals = part(drawn(), 'totals');
    const first = rowOf(totals, 'المورد الأول').map(text);
    expect(first[0]).toBe('المورد الأولSUP-00001Q-118');
    expect(first.slice(1)).toEqual([
      ar(`${P}.isValid`),
      formatYmd('2027-01-15', 'ar'),
      money(1350),
      ar(`${P}.discount`, { amount: money(50) }),
      money(182),
      money(1482),
      'التسليم خلال أسبوع',
      '—',
      'خصم على إجمالي العرض',
    ]);
    const heads = headings(totals);
    expect(heads[3]).toContain('قبل الضريبة');
    expect(heads[4]).toContain('قبل الضريبة');
  });

  it('gives the terms and the notes room, for the notes alone run to 2,000 characters', () => {
    const words = { deliveryTerms: 'أ', paymentTerms: 'ب', notes: 'ج'.repeat(2000) };
    const row = rowOf(
      part(drawn(rfqComparison({ quotations: [comparedQuotation(words)] })), 'totals'),
      'المورد الأول',
    );
    Object.values(words).forEach((said, at) =>
      expect(row[7 + at]).toContain(`${OWN_WORDS}${said}</span>`),
    );
  });

  it('says an adjustment in words and never by a sign', () => {
    const totals = part(drawn(), 'totals');
    expect(text(rowOf(totals, 'المورد الثاني')[4] ?? '')).toBe(
      ar(`${P}.addition`, { amount: money(30) }),
    );
    expect(text(rowOf(totals, 'المورد الثالث')[4] ?? '')).toBe('—');
  });

  it('says why a quotation does not count, and no reason where none is known', () => {
    const totals = part(drawn(), 'totals');
    expect(text(rowOf(totals, 'المورد الثالث')[1] ?? '')).toBe(
      `${ar(`${P}.notValid`)}${mark('fileBlocked')}`,
    );
    expect(text(rowOf(totals, 'المورد الرابع')[1] ?? '')).toBe(
      `${ar(`${P}.notValid`)}${mark('expired')}`,
    );
    const unknown = part(
      drawn(rfqComparison({ quotations: [comparedQuotation({ valid: false })] })),
      'totals',
    );
    expect(text(rowOf(unknown, 'المورد الأول')[1] ?? '')).toBe(ar(`${P}.notValid`));
  });
});

describe('what the policy asks', () => {
  it('writes each band with its minimum, the valid count, and the recorded one where it differs', () => {
    const facts = (comparison: AdministrationRfqComparisonDto): string[][] =>
      [
        ...part(drawn(comparison), 'minimums').matchAll(
          /<dt[^>]*>([\s\S]*?)<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/gu,
        ),
      ].map((m) => [text(m[1] ?? ''), text(m[2] ?? '')]);
    expect(facts(mixedComparison())).toEqual([
      [ar(`${P}.bandUpTo`, { amount: money(1200) }), '1'],
      [ar(`${P}.bandHigher`), '3'],
      [ar(`${P}.valid`), '2'],
      [ar(`${P}.recorded`), '4'],
    ]);
    expect(facts(rfqComparison())).toHaveLength(3);
    expect(
      facts(rfqComparison({ quotationBands: [{ upTo: null, minimumQuotations: 3 }] }))[0],
    ).toEqual([ar(`${P}.bandAny`), '3']);
    expect(part(drawn(), 'minimums')).toContain(ar(`${P}.valueNote`));
  });

  it('says that no quotation stands, keeps the minimums and draws no empty table', () => {
    const none = rfqComparison({
      status: 'issued',
      lines: [comparisonLine({ offers: [] })],
      quotations: [],
      validQuotations: 0,
    });
    // The card above still shows the one that was withdrawn: to say here that none was ever recorded
    // would contradict it.
    for (const list of [[], [quotation({ status: 'withdrawn' })]]) {
      const html = drawn(none, { list });
      expect(html).toContain('لا توجد عروض قائمة للمقارنة.');
      expect(html).not.toContain(ar(`${R}.quotations.none`));
      expect(html).not.toContain(ar(`${R}.quotations.empty`));
      expect(html).not.toContain('<table');
      expect(part(html, 'minimums')).toContain(ar(`${P}.bandHigher`));
      expect(html).not.toContain(ar(`${P}.recorded`));
    }
  });
});

describe('once the RFQ has ended', () => {
  it('awarded: marks what was chosen, says when it was judged, and leaves the figures to their card', () => {
    const [line] = rfqComparison().lines;
    const html = drawn(
      rfqComparison({
        status: 'awarded',
        lines: [{ ...line!, offers: [rfqOffer({ lowest: true, awarded: true })] }],
        validQuotations: null,
        quotationBands: null,
        awardFigures: {
          awardedTotal: 1200,
          currency: 'EGP',
          requiredQuotations: 3,
          validQuotations: 1,
          shortfallReason: 'سبب الترسية',
        },
      }),
    );
    expect(offerRows(html)[1]?.[0]).toContain(mark('awarded'));
    expect(html).toContain(ar(`${P}.judgedAtAward`));
    expect(part(html, 'minimums')).toBe('');
    expect(html).not.toContain('سبب الترسية');
    expect(html).not.toContain(ar(`${P}.awardedTotal`));
    expect(headings(part(html, 'totals'))).toContain(ar(`${P}.totals.validity`));
    expect(drawn()).not.toContain(ar(`${P}.judgedAtAward`));
  });

  it('cancelled: says of no quotation that it counts, and asks no minimum', () => {
    const html = drawn(
      rfqComparison({
        status: 'cancelled',
        quotations: [comparedQuotation({ valid: null })],
        validQuotations: null,
        quotationBands: null,
      }),
    );
    expect(headings(part(html, 'totals'))).not.toContain(ar(`${P}.totals.validity`));
    expect(html).not.toContain(`>${ar(`${P}.isValid`)}</span>`);
    expect(html).not.toContain(ar(`${P}.notValid`));
    expect(part(html, 'minimums')).toBe('');
    expect(html).not.toContain(ar(`${P}.judgedAtAward`));
  });
});

describe('the read', () => {
  it('waits for the first, and says one that failed with its retry', () => {
    const waiting = drawn(null);
    expect(waiting).not.toContain('<table');
    expect(waiting).toContain(ar(`${P}.title`));
    expect(waiting).toContain(ar('common.loading'));
    expect(waiting).not.toContain(ar('common.retry'));
    expect(drawn(null, { error: new Error('offline') })).toContain(ar('common.retry'));
    expect(SOURCE).toContain('<ErrorState error={error} onRetry={() => void refetch()} />');
  });

  it('keeps what it held through a re-read that failed, and drops it once one is refused', () => {
    expect(offerRows(drawn(mixedComparison(), { error: new Error('offline') }))).toHaveLength(7);
    const refused = drawn(mixedComparison(), { error: new ApiError('GONE', 'x', 404) });
    expect(refused).not.toContain('<table');
  });
});

describe('the file', () => {
  const button = (): Record<string, unknown> | undefined =>
    page.buttons.find((props) => 'data-comparison-export' in props);

  it('is offered to who holds its key, beside what the record hands the card, once there is an offer', () => {
    const html = drawn(mixedComparison(), { keys: [EXPORT] });
    expect(html).toContain('data-handed=""');
    expect(html).toContain(ar(`${P}.export`));
    // On a phone the two go under the title, which the shared header would cut to a letter instead.
    expect(html).toMatch(/^[^>]*<div class="[^"]*\[&amp;&gt;div:first-child\]:flex-wrap/u);
    expect(drawn(mixedComparison(), { keys: ['administrationRfq.view'] })).not.toContain(
      ar(`${P}.export`),
    );
    const none = rfqComparison({ lines: [comparisonLine({ offers: [] })], quotations: [] });
    const empty = drawn(none, { keys: [EXPORT] });
    expect(empty).not.toContain(ar(`${P}.export`));
    // The record's own print still stands: the sheet is a paper of an RFQ with no quotation too.
    expect(empty).toContain('data-handed=""');
  });

  it('asks for this RFQ’s, by its number, and waits for it', async () => {
    let written: () => void = () => undefined;
    exportFile.mockImplementation(() => new Promise<void>((resolve) => (written = resolve)));
    drawn(mixedComparison(), { keys: [EXPORT] });
    expect(button()?.loading).toBe(false);
    (button()?.onClick as () => void)();
    expect(exportFile).toHaveBeenCalledWith('rfq-1', 'RFQ-2026-000007');
    drawn(mixedComparison(), { keys: [EXPORT] });
    expect(button()?.loading).toBe(true);
    written();
    await vi.waitFor(() => expect(page.exporting).toBe(false));
    expect(failed).not.toHaveBeenCalled();
  });

  it('says that none was written, and why, in a title that fits one line', async () => {
    const refusal = new ApiError(ErrorCodes.NOT_FOUND, 'server english', 404);
    exportFile.mockRejectedValue(refusal);
    drawn(mixedComparison(), { keys: [EXPORT] });
    (button()?.onClick as () => void)();
    await vi.waitFor(() =>
      expect(failed).toHaveBeenCalledWith(ar(`${P}.exportFailed`), errorMessage(refusal, 'ar')),
    );
    expect(page.exporting).toBe(false);
  });
});
