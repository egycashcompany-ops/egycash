// An RFQ draft's editor state and the bodies it sends (P3 plan §4.2, §9.2, §9.4): the lines picked
// from the queue join a line of the same item and notes or open one; a create sends the lines alone
// and an edit what changed, never a line's id; the response time is Cairo's whatever clock the
// browser keeps; a stale save keeps the reader's own changes over the other save; and a refusal's
// place is looked for in what was sent.
import { describe, expect, it } from 'vitest';
import {
  CreateAdministrationRfqSchema,
  UpdateAdministrationRfqSchema,
  type AdministrationRfqDetailDto,
} from '@ecms/contracts';
import {
  queueLine,
  queueRequest,
  rfqDraft,
  rfqLine,
  rfqSource,
  rfqSupplier,
} from '../rfq-fixtures';
import {
  addQueueLines,
  cairoBoxInstant,
  cairoBoxText,
  citesLine,
  isPast,
  lineTotal,
  overStillToBuy,
  rebaseRfqAfterStale,
  responseDueOk,
  rfqChanges,
  rfqCreateBody,
  rfqFormFrom,
  rfqPlaceOnForm,
  sentRfq,
  sourceCount,
  withoutSource,
  type QueuePick,
  type RfqForm,
} from './rfq-form';

const REQUEST_2 = '6500000000000000000000c2';
const LINE_3 = '6500000000000000000000a3';
const LINE_4 = '6500000000000000000000a4';

const pick = (
  line: Parameters<typeof queueLine>[0] = {},
  request: Parameters<typeof queueRequest>[0] = {},
): QueuePick => ({ request: queueRequest(request), line: queueLine(line) });

/** Names each opened line in order: new-1, new-2, … */
const keys = (): (() => string) => {
  let count = 0;
  return () => {
    count += 1;
    return `new-${count}`;
  };
};

describe('lines picked from the queue', () => {
  it('joins picks of one item and one note into one line, and keeps different notes apart', () => {
    const lines = addQueueLines(
      [],
      [
        pick({ notes: ' مقاس A4 ' }),
        pick({ lineId: LINE_3, notes: 'مقاس A4', sourceableQty: 4 }, { id: REQUEST_2 }),
        pick({ lineId: LINE_4, notes: 'مقاس A3' }, { id: REQUEST_2 }),
      ],
      keys(),
    );
    expect(lines.map((line) => [line.key, line.notes, line.sources.length])).toEqual([
      ['new-1', 'مقاس A4', 2],
      ['new-2', 'مقاس A3', 1],
    ]);
    // Each source starts at all that is still to buy.
    expect(lines[0]?.sources.map((source) => [source.prLineId, source.qty])).toEqual([
      ['6500000000000000000000a1', '10'],
      [LINE_3, '4'],
    ]);
  });

  it('reads no note, a null one and spaces alike', () => {
    const lines = addQueueLines(
      [],
      [
        pick({ notes: null }),
        pick({ lineId: LINE_3, notes: '   ' }, { id: REQUEST_2 }),
        pick({ lineId: LINE_4, notes: '' }, { id: REQUEST_2 }),
      ],
      keys(),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]?.sources).toHaveLength(3);
  });

  it('joins a draft’s own line by the notes on the form now, the first of two that match', () => {
    const form = rfqFormFrom(
      rfqDraft({
        lines: [
          rfqLine({ lineId: 'd1', notes: 'قديم' }),
          rfqLine({
            lineId: 'd2',
            notes: 'جديد',
            sources: [rfqSource({ prLineId: LINE_4 })],
          }),
        ],
      }),
    );
    // The reader typed the first line's note over: it now matches too, and comes first.
    const typed = form.lines.map((line) => ({ ...line, notes: 'جديد' }));
    const lines = addQueueLines(
      typed,
      [pick({ lineId: LINE_3, notes: 'جديد' }, { id: REQUEST_2 })],
      keys(),
    );
    expect(lines.map((line) => [line.key, line.sources.length])).toEqual([
      ['d1', 2],
      ['d2', 1],
    ]);
  });

  it('skips a request line already cited, and changes the order of nothing', () => {
    const form = rfqFormFrom(rfqDraft());
    const lines = addQueueLines(
      form.lines,
      [pick(), pick({ lineId: LINE_3, itemId: 'b9' }, { id: REQUEST_2 })],
      keys(),
    );
    expect(lines.map((line) => line.key)).toEqual([...form.lines.map((line) => line.key), 'new-1']);
    expect(lines.slice(0, 2)).toEqual(form.lines);
    expect(citesLine(lines, '6500000000000000000000c1', '6500000000000000000000a1')).toBe(true);
    // A line of another request under the same id is another line.
    expect(citesLine(lines, REQUEST_2, '6500000000000000000000a1')).toBe(false);
  });

  it('counts the sources over every line, and sums a line’s while each is a whole number', () => {
    const lines = addQueueLines(
      [],
      [pick(), pick({ lineId: LINE_3, sourceableQty: 4 }, { id: REQUEST_2 })],
      keys(),
    );
    expect(sourceCount(lines)).toBe(2);
    const [line] = lines;
    if (line === undefined) throw new Error('one line was opened');
    expect(lineTotal(line)).toBe(14);
    const half = { ...line, sources: line.sources.map((one) => ({ ...one, qty: '' })) };
    expect(lineTotal(half)).toBeNull();
  });

  it('knows a picked source that asks for more than is left; a stored one is the server’s to judge', () => {
    const [line] = addQueueLines([], [pick({ sourceableQty: 4 })], keys());
    const source = line?.sources[0];
    if (source === undefined) throw new Error('one source was opened');
    expect(overStillToBuy({ ...source, qty: '4' })).toBe(false);
    expect(overStillToBuy({ ...source, qty: '5' })).toBe(true);
    expect(overStillToBuy({ ...source, qty: '5', stillToBuy: null })).toBe(false);
  });

  it('drops a source, and its line with the last of them', () => {
    const lines = addQueueLines([], [pick(), pick({ lineId: LINE_3 }, { id: REQUEST_2 })], keys());
    const one = withoutSource(lines, 'new-1', LINE_3);
    expect(one[0]?.sources.map((source) => source.prLineId)).toEqual(['6500000000000000000000a1']);
    expect(withoutSource(one, 'new-1', '6500000000000000000000a1')).toEqual([]);
  });
});

describe('what a create sends', () => {
  it('is the lines alone, as the contract takes them', () => {
    const body = rfqCreateBody(
      addQueueLines(
        [],
        [pick({ notes: 'مقاس A4' }), pick({ lineId: LINE_3 }, { id: REQUEST_2 })],
        keys(),
      ),
    );
    expect(Object.keys(body)).toEqual(['lines']);
    expect(CreateAdministrationRfqSchema.parse(body)).toEqual(body);
    expect(body.lines).toEqual([
      {
        sources: [
          {
            purchaseRequestId: '6500000000000000000000c1',
            prLineId: '6500000000000000000000a1',
            qty: 10,
          },
        ],
        notes: 'مقاس A4',
      },
      { sources: [{ purchaseRequestId: REQUEST_2, prLineId: LINE_3, qty: 10 }] },
    ]);
  });
});

describe('what an edit sends', () => {
  const base = rfqDraft({ notes: 'التسليم بالمقر' });
  const changed = (over: Partial<RfqForm>) => rfqChanges({ ...rfqFormFrom(base), ...over }, base);

  it('is nothing for a form nobody touched, a time stored with seconds included', () => {
    expect(rfqChanges(rfqFormFrom(base), base)).toEqual({});
    const seconds = rfqDraft({ responseDueAt: '2026-12-20T10:00:42.500Z' });
    expect(rfqChanges(rfqFormFrom(seconds), seconds)).toEqual({});
  });

  it('is null for a field emptied, which clears it', () => {
    const body = changed({ subject: '  ', notes: '', responseDueAt: '' });
    expect(body).toEqual({ subject: null, notes: null, responseDueAt: null });
    expect(UpdateAdministrationRfqSchema.parse({ ...body, version: 3 })).toMatchObject(body);
  });

  it('is the list whole once one of it changed, with no line’s id, and absent when none did', () => {
    const form = rfqFormFrom(base);
    const lines = form.lines.map((line, index) =>
      index === 1
        ? { ...line, sources: line.sources.map((source) => ({ ...source, qty: ' 3 ' })) }
        : line,
    );
    const body = changed({ lines });
    expect(Object.keys(body)).toEqual(['lines']);
    expect(body.lines).toHaveLength(2);
    expect(body.lines?.[1]?.sources[0]?.qty).toBe(3);
    expect(JSON.stringify(body)).not.toMatch(/lineId"|"key"|stillToBuy/u);
    expect(UpdateAdministrationRfqSchema.safeParse({ ...body, version: 3 }).success).toBe(true);
  });

  it('is the invited suppliers whole once the list changed', () => {
    const [first] = rfqFormFrom(base).suppliers;
    if (first === undefined) throw new Error('the draft invites two');
    expect(changed({ suppliers: [first] })).toEqual({ supplierIds: [first.supplierId] });
    expect(changed({ suppliers: [] })).toEqual({ supplierIds: [] });
  });

  it('sends nothing for a line removed and picked again as it was', () => {
    const form = rfqFormFrom(base);
    const [first, second] = form.lines;
    if (first === undefined || second === undefined) throw new Error('the draft has two lines');
    // The last line removed and picked again comes back under a key of its own, with what is left.
    const again = addQueueLines(
      [first],
      [
        pick({
          lineId: '6500000000000000000000a2',
          itemId: second.itemId,
          sourceableQty: 5,
        }),
      ],
      keys(),
    );
    expect(again[1]?.key).toBe('new-1');
    expect(changed({ lines: again })).toEqual({});
  });
});

describe('the response time, on Cairo’s clock', () => {
  const under = <T>(timeZone: string, run: () => T): T => {
    const zone = process.env.TZ;
    process.env.TZ = timeZone;
    try {
      return run();
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  };

  it('goes there and back in winter and in summer, whatever clock the browser keeps', () => {
    for (const timeZone of ['Africa/Cairo', 'America/New_York', 'Asia/Tokyo']) {
      under(timeZone, () => {
        // Two hours ahead of UTC in winter, three in summer.
        expect(cairoBoxText('2026-12-20T10:15:00.000Z')).toBe('2026-12-20T12:15');
        expect(cairoBoxInstant('2026-12-20T12:15')).toBe('2026-12-20T10:15:00.000Z');
        expect(cairoBoxText('2026-07-20T10:15:00.000Z')).toBe('2026-07-20T13:15');
        expect(cairoBoxInstant('2026-07-20T13:15')).toBe('2026-07-20T10:15:00.000Z');
        // Past midnight in Cairo is the day after UTC's.
        expect(cairoBoxText('2026-12-20T22:30:00.000Z')).toBe('2026-12-21T00:30');
        expect(cairoBoxInstant('2026-12-21T00:30')).toBe('2026-12-20T22:30:00.000Z');
      });
    }
  });

  it('moves an hour the spring change skips to the hour after it', () => {
    // On 24 April 2026 the clock jumps from 00:00 to 01:00.
    expect(cairoBoxInstant('2026-04-24T00:30')).toBe('2026-04-23T22:30:00.000Z');
    expect(cairoBoxText('2026-04-23T22:30:00.000Z')).toBe('2026-04-24T01:30');
    expect(cairoBoxInstant('2026-04-24T01:30')).toBe('2026-04-23T22:30:00.000Z');
  });

  it('leaves alone a stored time in the hour the autumn change repeats, until it is changed', () => {
    // On 29 October 2026 the clock goes back from midnight to 23:00: 23:30 comes twice.
    for (const stored of ['2026-10-29T20:30:00.000Z', '2026-10-29T21:30:00.000Z']) {
      const rfq = rfqDraft({ responseDueAt: stored });
      expect(rfqFormFrom(rfq).responseDueAt).toBe('2026-10-29T23:30');
      expect(rfqChanges(rfqFormFrom(rfq), rfq)).toEqual({});
    }
  });

  it('saves an empty box or a whole date and time, and nothing between', () => {
    expect(responseDueOk('')).toBe(true);
    expect(responseDueOk('2026-12-20T12:15')).toBe(true);
    for (const typed of ['2026-12-20', '2026-02-30T12:00', '2026-12-20T24:00', '2026-12-20T9:00']) {
      expect(responseDueOk(typed), typed).toBe(false);
    }
  });

  it('knows a time already past, and advises on nothing else', () => {
    const at = Date.parse('2026-12-20T10:15:00.000Z');
    expect(isPast('2026-12-20T12:15', at)).toBe(true);
    expect(isPast('2026-12-20T12:15', at - 1)).toBe(false);
    expect(isPast('', at)).toBe(false);
  });
});

describe('a stale save', () => {
  const base = rfqDraft();
  const fresh: AdministrationRfqDetailDto = rfqDraft({
    version: 4,
    subject: 'كتبه غيري',
    notes: 'ملاحظة غيري',
    invitedSuppliers: [rfqSupplier()],
  });

  it('keeps what the reader typed and takes the other save’s value everywhere else', () => {
    const form = { ...rfqFormFrom(base), subject: 'كتبته أنا' };
    const rebased = rebaseRfqAfterStale(base, form, fresh);
    expect(rebased.base).toBe(fresh);
    expect(rebased.form.subject).toBe('كتبته أنا');
    expect(rebased.form.notes).toBe('ملاحظة غيري');
    expect(rebased.form.suppliers).toHaveLength(1);
    // The next save sends the reader's own change alone, judged against the RFQ as it now is.
    expect(rfqChanges(rebased.form, rebased.base)).toEqual({ subject: 'كتبته أنا' });
  });

  it('keeps the reader’s lines when they changed, and the other save’s when they did not', () => {
    const others = rfqDraft({
      version: 4,
      lines: [rfqLine({ qty: 2, sources: [rfqSource({ qty: 2 })] })],
    });
    const untouched = rebaseRfqAfterStale(base, rfqFormFrom(base), others);
    expect(untouched.form.lines).toHaveLength(1);
    const mine = { ...rfqFormFrom(base), lines: rfqFormFrom(base).lines.slice(1) };
    expect(rebaseRfqAfterStale(base, mine, others).form.lines).toEqual(mine.lines);
  });

  it('counts a line removed and picked again as no change, so the other save’s stands', () => {
    const others = rfqDraft({
      version: 4,
      lines: [rfqLine({ qty: 2, sources: [rfqSource({ qty: 2 })] })],
    });
    const opened = rfqFormFrom(base);
    // The same lines as sent, under the keys and with the figure a pick from the queue gives them.
    const again = opened.lines.map((line, index) => ({
      ...line,
      key: `new-${index + 1}`,
      stockTracked: null,
      sources: line.sources.map((source) => ({ ...source, stillToBuy: 9 })),
    }));
    expect(rebaseRfqAfterStale(base, { ...opened, lines: again }, others).form.lines).toEqual(
      rfqFormFrom(others).lines,
    );
  });
});

describe('where a refused save’s words belong', () => {
  const form = rfqFormFrom(rfqDraft());
  const sent = sentRfq(form);

  it('is beside what the form still draws, found by what was sent and not by its place now', () => {
    const shown = rfqPlaceOnForm(sent, { ...form, lines: [...form.lines].reverse() });
    expect(shown({ line: 0 })).toBe(true);
    expect(shown({ line: 1, source: 0 })).toBe(true);
    expect(shown({ line: 1, source: 0, qty: true })).toBe(true);
    expect(shown({ supplier: 1 })).toBe(true);
  });

  it('is the alert’s for a line, a source or a supplier removed since', () => {
    const shown = rfqPlaceOnForm(sent, {
      ...form,
      lines: form.lines.slice(1),
      suppliers: form.suppliers.slice(1),
    });
    expect(shown({ line: 0 })).toBe(false);
    expect(shown({ line: 0, source: 0 })).toBe(false);
    expect(shown({ supplier: 0 })).toBe(false);
    expect(shown({ supplier: 1 })).toBe(true);
    const [line] = form.lines;
    if (line === undefined) throw new Error('the draft has a line');
    const swapped = rfqPlaceOnForm(sent, {
      ...form,
      lines: [{ ...line, sources: line.sources.map((one) => ({ ...one, prLineId: LINE_3 })) }],
    });
    expect(swapped({ line: 0 })).toBe(true);
    expect(swapped({ line: 0, source: 0 })).toBe(false);
  });

  it('is nowhere for an index that was never sent', () => {
    expect(rfqPlaceOnForm(sent, form)({ line: 9 })).toBe(false);
    expect(rfqPlaceOnForm(sent, form)({ supplier: 9 })).toBe(false);
  });
});
