// An RFQ draft's editor state and the bodies it sends (P3 plan §4.2, §9.2, §9.4): the lines picked
// from the queue join a line of the same item and notes or open one; a create sends the lines alone
// and an edit what changed, never a line's id; the response time is Cairo's whatever clock the
// browser keeps; a stale save keeps the reader's own changes over the other save's, and where both
// changed one list neither undoes the other, with how many to take off where the two pass the most an
// RFQ takes; a line both sides hold keeps its key through it; a press changes the one line, source or
// supplier it is on; and a refusal's place is looked for in what was sent, and stands until the reader
// has answered it.
import { describe, expect, it } from 'vitest';
import {
  CreateAdministrationRfqSchema,
  UpdateAdministrationRfqSchema,
  type AdministrationRfqDetailDto,
  type AdministrationRfqLineDto,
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
  MAX_SUPPLIERS,
  addQueueLines,
  cairoBoxInstant,
  cairoBoxText,
  citesLine,
  dueHalfTyped,
  isPast,
  lineTotal,
  overMost,
  overStillToBuy,
  rebaseRfqAfterStale,
  refusalStands,
  responseDueOk,
  rfqChanges,
  rfqCreateBody,
  rfqFormFrom,
  sentRfq,
  sourceCount,
  withNotes,
  withQty,
  withSupplier,
  withoutLine,
  withoutSource,
  withoutSupplier,
  type QueuePick,
  type RfqForm,
  type RfqLineForm,
  type RfqSupplierForm,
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
});

describe('what a press changes', () => {
  const lines = (): RfqLineForm[] =>
    addQueueLines(
      [],
      [
        pick({ notes: 'مقاس A4' }),
        pick({ lineId: LINE_3, notes: 'مقاس A4', sourceableQty: 4 }, { id: REQUEST_2 }),
        pick({ lineId: LINE_4, itemId: 'b9' }, { id: REQUEST_2 }),
      ],
      keys(),
    );
  const supplier = (n: number): RfqSupplierForm => ({
    supplierId: `e-${String(n)}`,
    code: `SUP-${String(n)}`,
    name: { ar: `المورد ${String(n)}`, en: `Supplier ${String(n)}` },
  });
  const invited = (count: number): RfqSupplierForm[] =>
    Array.from({ length: count }, (_, n) => supplier(n));

  it('is one source’s quantity, as it was typed', () => {
    const typed = withQty(lines(), 'new-1', LINE_3, '3');
    expect(typed.flatMap((line) => line.sources.map((source) => source.qty))).toEqual([
      '10',
      '3',
      '10',
    ]);
    // Of the line it is on: the same id under another line's key is not its own.
    expect(withQty(lines(), 'new-2', LINE_3, '3')).toEqual(lines());
  });

  it('is one line’s notes, as they were typed', () => {
    const typed = withNotes(lines(), 'new-2', ' أزرق ');
    expect(typed.map((line) => line.notes)).toEqual(['مقاس A4', ' أزرق ']);
  });

  it('drops a line with its sources, and no other', () => {
    expect(withoutLine(lines(), 'new-1').map((line) => line.key)).toEqual(['new-2']);
    expect(withoutLine(lines(), 'new-2').map((line) => line.key)).toEqual(['new-1']);
  });

  it('drops a source, and its line with the last of them', () => {
    const two = addQueueLines([], [pick(), pick({ lineId: LINE_3 }, { id: REQUEST_2 })], keys());
    const one = withoutSource(two, 'new-1', LINE_3);
    expect(one[0]?.sources.map((source) => source.prLineId)).toEqual(['6500000000000000000000a1']);
    expect(withoutSource(one, 'new-1', '6500000000000000000000a1')).toEqual([]);
  });

  it('invites a supplier last, once, and twenty at most', () => {
    expect(withSupplier(invited(2), supplier(7)).map((one) => one.supplierId)).toEqual([
      'e-0',
      'e-1',
      'e-7',
    ]);
    // The save would be refused whole for either, and the box draws an invited one as pressable.
    expect(withSupplier(invited(2), supplier(1))).toEqual(invited(2));
    expect(MAX_SUPPLIERS).toBe(20);
    expect(withSupplier(invited(19), supplier(19))).toHaveLength(20);
    expect(withSupplier(invited(20), supplier(20))).toEqual(invited(20));
  });

  it('drops one supplier, and no other', () => {
    expect(withoutSupplier(invited(3), 'e-1').map((one) => one.supplierId)).toEqual(['e-0', 'e-2']);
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

  it('knows a half-typed box, which reads as an empty one, by its own validity', () => {
    const box = (value: string, badInput: boolean) => ({ value, validity: { badInput } });
    expect(dueHalfTyped(box('', true))).toBe(true);
    expect(dueHalfTyped(box('', false))).toBe(false);
    expect(dueHalfTyped(box('2026-12-20T12:15', false))).toBe(false);
    // A year the box takes and no date of ours has.
    expect(dueHalfTyped(box('+12026-12-20T12:15', false))).toBe(true);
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

  it('takes a list one side alone changed as that side left it', () => {
    const others = rfqDraft({
      version: 4,
      lines: [rfqLine({ qty: 2, sources: [rfqSource({ qty: 2 })] })],
    });
    const untouched = rebaseRfqAfterStale(base, rfqFormFrom(base), others);
    expect(untouched.form.lines).toEqual(rfqFormFrom(others).lines);
    // The other save left the lines alone: the reader's stand, even where two now read alike.
    const picked = addQueueLines(
      rfqFormFrom(base).lines,
      [pick({ lineId: LINE_3, notes: 'مقاس A4' }, { id: REQUEST_2 })],
      keys(),
    );
    const mine = withNotes(picked, picked[0]?.key ?? '', 'مقاس A4').filter((_, at) => at !== 1);
    expect(mine.map((line) => [line.itemId, line.notes])).toEqual([
      ['6500000000000000000000b1', 'مقاس A4'],
      ['6500000000000000000000b1', 'مقاس A4'],
    ]);
    expect(
      rebaseRfqAfterStale(base, { ...rfqFormFrom(base), lines: mine }, fresh).form.lines,
    ).toEqual(mine);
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
    // The keys are the reader's own, which nothing sends.
    expect(rebaseRfqAfterStale(base, { ...opened, lines: again }, others).form.lines).toEqual(
      rfqFormFrom(others).lines.map((line) => ({ ...line, key: 'new-1' })),
    );
  });
});

describe('a stale save where both sides changed one list', () => {
  const A1 = '6500000000000000000000a1';
  const A2 = '6500000000000000000000a2';
  const base = rfqDraft();
  const opened = rfqFormFrom(base);
  /** The RFQ as the other save left it: every line under a new id, as the server gives them. */
  const saved = (...lines: Partial<AdministrationRfqLineDto>[]): AdministrationRfqDetailDto =>
    rfqDraft({
      version: 4,
      lines: lines.map((line, index) => rfqLine({ ...line, lineId: `n${String(index + 1)}` })),
    });
  const paper = { sources: [rfqSource()] };
  const pens = {
    itemId: '6500000000000000000000b2',
    sources: [rfqSource({ prLineId: A2, qty: 5 })],
  };
  const added = { itemId: 'b9', sources: [rfqSource({ prLineId: LINE_3, qty: 7 })] };
  /** Each line as its note and its sources with their quantities. */
  const drawn = (lines: readonly RfqLineForm[]): string[] =>
    lines.map(
      (line) =>
        `${line.notes}|${line.sources.map((source) => `${source.prLineId}=${source.qty}`).join(',')}`,
    );
  const rebased = (lines: RfqLineForm[], others: AdministrationRfqDetailDto): RfqForm => {
    const { form } = rebaseRfqAfterStale(base, { ...opened, lines }, others);
    // Two lines under one key would be drawn, and changed, as one.
    expect(new Set(form.lines.map((line) => line.key)).size).toBe(form.lines.length);
    return form;
  };

  it('keeps the supplier each side invited, and drops the one each side took off', () => {
    const three = rfqSupplier({ supplierId: 'e3', code: 'SUP-00003' });
    const four = rfqSupplier({ supplierId: 'e4', code: 'SUP-00004' });
    const five = rfqSupplier({ supplierId: 'e5', code: 'SUP-00005' });
    const [first, second] = base.invitedSuppliers;
    if (first === undefined || second === undefined) throw new Error('the draft invites two');
    const before = rfqDraft({ invitedSuppliers: [first, second, three] });
    // The other officer took the first off and invited the fourth.
    const others = rfqDraft({ version: 4, invitedSuppliers: [second, three, four] });
    // The reader took the second off, and invited the fourth too and a fifth.
    const suppliers = [first, three, four, five];
    const { form } = rebaseRfqAfterStale(before, { ...rfqFormFrom(before), suppliers }, others);
    expect(form.suppliers.map((one) => one.supplierId)).toEqual(['e3', 'e4', 'e5']);
    // One side's change alone: theirs, then the reader's.
    const untouched = rebaseRfqAfterStale(before, rfqFormFrom(before), others);
    expect(untouched.form.suppliers.map((one) => one.supplierId)).toEqual([
      second.supplierId,
      'e3',
      'e4',
    ]);
    expect(
      rebaseRfqAfterStale(before, { ...rfqFormFrom(before), suppliers }, before).form.suppliers,
    ).toEqual(suppliers);
  });

  it('keeps a line the other save added beside the quantity the reader changed', () => {
    const form = rebased(
      withQty(opened.lines, opened.lines[0]?.key ?? '', A1, '3'),
      saved(paper, pens, added),
    );
    expect(drawn(form.lines)).toEqual([`|${A1}=3`, `|${A2}=5`, `|${LINE_3}=7`]);
    // The next save carries both, by what the RFQ now holds.
    expect(rfqChanges(form, saved(paper, pens, added)).lines).toHaveLength(3);
  });

  it('takes the other save’s quantity on a source the reader did not change', () => {
    const others = saved({ sources: [rfqSource({ qty: 8 })] }, pens);
    const form = rebased(withQty(opened.lines, opened.lines[1]?.key ?? '', A2, '4'), others);
    expect(drawn(form.lines)).toEqual([`|${A1}=8`, `|${A2}=4`]);
    // The reader's where both changed one, an emptied box included.
    const both = rebased(withQty(opened.lines, opened.lines[0]?.key ?? '', A1, ''), others);
    expect(drawn(both.lines)).toEqual([`|${A1}=`, `|${A2}=5`]);
  });

  it('keeps the reader’s note on the sources they changed it for, and the other save’s elsewhere', () => {
    const others = saved(
      { sources: [rfqSource(), rfqSource({ prLineId: LINE_4, qty: 2 })] },
      { ...pens, notes: 'أزرق' },
    );
    const form = rebased(withNotes(opened.lines, opened.lines[0]?.key ?? '', 'مقاس A4'), others);
    // What the other save joined to that line was joined by its old note, and stays under it.
    expect(drawn(form.lines)).toEqual([`مقاس A4|${A1}=10`, `|${LINE_4}=2`, `أزرق|${A2}=5`]);
    const both = rebased(withNotes(opened.lines, opened.lines[1]?.key ?? '', 'أحمر'), others);
    expect(drawn(both.lines)).toEqual([`|${A1}=10,${LINE_4}=2`, `أحمر|${A2}=5`]);
  });

  it('drops what either side took off, whatever the other had typed on it', () => {
    const others = saved({ sources: [rfqSource({ qty: 8 })] }, added);
    // The reader took the paper off and changed the pens, which the other save had taken off.
    const mine = withoutLine(
      withQty(opened.lines, opened.lines[1]?.key ?? '', A2, '4'),
      opened.lines[0]?.key ?? '',
    );
    expect(drawn(rebased(mine, others).lines)).toEqual([`|${LINE_3}=7`]);
  });

  it('joins what the reader added to a line of the same item and note, else opens its line', () => {
    const picked = addQueueLines(
      opened.lines,
      [
        pick({ lineId: LINE_4, sourceableQty: 6 }, { id: REQUEST_2 }),
        pick({ lineId: 'a5', itemId: 'b7', sourceableQty: 1 }, { id: REQUEST_2 }),
      ],
      keys(),
    );
    const form = rebased(picked, saved(paper, pens, added));
    expect(drawn(form.lines)).toEqual([
      `|${A1}=10,${LINE_4}=6`,
      `|${A2}=5`,
      `|${LINE_3}=7`,
      '|a5=1',
    ]);
    // The other save gave the paper a note: the pick no longer matches it, and opens its own line.
    const noted = rebased(picked, saved({ ...paper, notes: 'مقاس A3' }, pens));
    expect(drawn(noted.lines)).toEqual([`مقاس A3|${A1}=10`, `|${A2}=5`, `|${LINE_4}=6`, '|a5=1']);
  });

  it('cites a line both sides added once, at the reader’s quantity', () => {
    const picked = addQueueLines(
      opened.lines,
      [pick({ lineId: LINE_3, itemId: 'b9', sourceableQty: 9 })],
      keys(),
    );
    expect(drawn(rebased(picked, saved(paper, pens, added)).lines)).toEqual([
      `|${A1}=10`,
      `|${A2}=5`,
      `|${LINE_3}=9`,
    ]);
  });

  it('keeps the key of a line the reader’s form holds, so the box being typed in stays', () => {
    const [first, second] = opened.lines.map((line) => line.key);
    // The other save changed a note and added a line; the reader is typing a quantity.
    const typing = withQty(opened.lines, second ?? '', A2, '2');
    const others = saved({ ...paper, notes: 'مقاس A3' }, pens, added);
    expect(rebased(typing, others).lines.map((line) => line.key)).toEqual([first, second, 'n3']);
    // And a line picked here, which the other save picked too, under the key it was given here.
    const picked = addQueueLines(typing, [pick({ lineId: LINE_3, itemId: 'b9' })], keys());
    const key = picked[2]?.key;
    expect(rebased(picked, others).lines.map((line) => line.key)).toEqual([first, second, key]);
  });

  it('never gives two lines one key where the merge parts a line the reader joined', () => {
    const noted = { notes: 'مقاس A4', sources: [rfqSource()] };
    const before = rfqDraft({ lines: [rfqLine(noted), rfqLine({ ...pens, lineId: 'd-2' })] });
    const [first] = rfqFormFrom(before).lines;
    if (first === undefined) throw new Error('the draft has two lines');
    // The reader took the second line off and picked its request line again, onto the first.
    const joined = { ...first, sources: rfqFormFrom(before).lines.flatMap((line) => line.sources) };
    const others = saved({ ...noted, sources: [rfqSource({ qty: 8 })] }, pens);
    const { form } = rebaseRfqAfterStale(
      before,
      { ...rfqFormFrom(before), lines: [joined] },
      others,
    );
    expect(drawn(form.lines)).toEqual([`مقاس A4|${A1}=8`, `مقاس A4|${A2}=5`]);
    expect(form.lines.map((line) => line.key)).toEqual(['n1', first.key]);
  });

  it('leaves nothing to save when the save that moved it was the reader’s own, its answer lost', () => {
    const mine = addQueueLines(
      withNotes(
        withQty(opened.lines, opened.lines[0]?.key ?? '', A1, '3'),
        opened.lines[1]?.key ?? '',
        'أزرق',
      ),
      [pick({ lineId: LINE_3, itemId: 'b9', sourceableQty: 7 })],
      keys(),
    );
    const others = saved({ sources: [rfqSource({ qty: 3 })] }, { ...pens, notes: 'أزرق' }, added);
    const { form } = rebaseRfqAfterStale(base, { ...opened, lines: mine }, others);
    expect(rfqChanges(form, others)).toEqual({});
  });
});

describe('a stale save whose two sides pass the most an RFQ takes', () => {
  const suppliers = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, i) =>
      rfqSupplier({ supplierId: `s${String(from + i)}` }),
    );
  const lines = (from: number, to: number) => [
    rfqLine({
      lineId: `l${String(from)}-${String(to)}`,
      itemId: `i${String(from)}`,
      sources: Array.from({ length: to - from }, (_, i) =>
        rfqSource({ prLineId: `p${String(from + i)}` }),
      ),
    }),
  ];
  /** The form once a stale save over `opened` has merged this reader's changes with the other's. */
  const merged = (
    opened: Partial<AdministrationRfqDetailDto>,
    mine: Partial<AdministrationRfqDetailDto>,
    theirs: Partial<AdministrationRfqDetailDto>,
  ): RfqForm =>
    rebaseRfqAfterStale(
      rfqDraft(opened),
      rfqFormFrom(rfqDraft(mine)),
      rfqDraft({ version: 4, ...theirs }),
    ).form;

  it('holds what each invited, and says how many suppliers to take off', () => {
    const third = { invitedSuppliers: [...suppliers(0, 18), ...suppliers(20, 21)] };
    const over = merged({ invitedSuppliers: suppliers(0, 18) }, third, {
      invitedSuppliers: suppliers(0, 20),
    });
    expect(over.suppliers).toHaveLength(21);
    expect(overMost(over)).toEqual({ sources: 0, suppliers: 1 });
    // Twenty between them is within it.
    const full = merged({ invitedSuppliers: suppliers(0, 18) }, third, {
      invitedSuppliers: suppliers(0, 19),
    });
    expect(full.suppliers).toHaveLength(20);
    expect(overMost(full)).toEqual({ sources: 0, suppliers: 0 });
  });

  it('holds the lines each added, and says how many purchase request lines to take off', () => {
    const over = merged(
      { lines: lines(0, 60) },
      { lines: [...lines(0, 60), ...lines(60, 90)] },
      { lines: [...lines(0, 60), ...lines(90, 120)] },
    );
    expect(sourceCount(over.lines)).toBe(120);
    expect(overMost(over)).toEqual({ sources: 20, suppliers: 0 });
    const full = merged(
      { lines: lines(0, 60) },
      { lines: [...lines(0, 60), ...lines(60, 80)] },
      { lines: [...lines(0, 60), ...lines(80, 100)] },
    );
    expect(sourceCount(full.lines)).toBe(100);
    expect(overMost(full)).toEqual({ sources: 0, suppliers: 0 });
  });
});

describe('where a refused save’s words belong', () => {
  const form = rfqFormFrom(rfqDraft());
  const sent = sentRfq(form);

  it('is beside what the form still draws, found by what was sent and not by its place now', () => {
    const shown = refusalStands(sent, { ...form, lines: [...form.lines].reverse() });
    expect(shown({ line: 0 })).toBe(true);
    expect(shown({ line: 1, source: 0 })).toBe(true);
    expect(shown({ line: 1, source: 0, qty: true })).toBe(true);
    expect(shown({ supplier: 1 })).toBe(true);
  });

  it('is nowhere for a line, a source or a supplier removed since: that has answered it', () => {
    const shown = refusalStands(sent, {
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
    const swapped = refusalStands(sent, {
      ...form,
      lines: [{ ...line, sources: line.sources.map((one) => ({ ...one, prLineId: LINE_3 })) }],
    });
    expect(swapped({ line: 0 })).toBe(true);
    expect(swapped({ line: 0, source: 0 })).toBe(false);
  });

  it('is under a quantity only while the box holds the one that was refused', () => {
    const [line] = form.lines;
    const [source] = line?.sources ?? [];
    if (line === undefined || source === undefined) throw new Error('the draft has a line');
    const typed = (qty: string) =>
      refusalStands(sent, { ...form, lines: withQty(form.lines, line.key, source.prLineId, qty) });
    const under = { line: 0, source: 0, qty: true } as const;
    expect(typed('9')(under)).toBe(false);
    expect(typed('')(under)).toBe(false);
    expect(typed(` ${source.qty} `)(under)).toBe(true);
    // What was refused of the source itself is not its quantity's to answer.
    expect(typed('9')({ line: 0, source: 0 })).toBe(true);
  });

  it('is nowhere for an index that was never sent', () => {
    expect(refusalStands(sent, form)({ line: 9 })).toBe(false);
    expect(refusalStands(sent, form)({ supplier: 9 })).toBe(false);
  });
});
