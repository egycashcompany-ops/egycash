// A supplier return's editor state and what it sends (P5 plan §4.2, §6.12, §9.4; P5.W4b), against the
// contracts' own schemas: one answer for the whole return, never chosen for the writer; the receipt's lines
// as cards that open empty; what is left to return, which may not be known; a reason on every line of goods,
// and the one of a correction whatever is hidden; what holds Save; an edit that sends only what changed and
// never the receipt; a stale save rebased on the draft as it now is, line by line; and a refusal found by
// the line that was sent.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_SUPPLIER_RETURN_REASONS,
  CreateAdministrationSupplierReturnSchema,
  UpdateAdministrationSupplierReturnSchema,
  type AdministrationReturnableLinesDto,
  type AdministrationSupplierReturnDetailDto,
} from '@ecms/contracts';
import {
  returnableLine,
  returnableLines,
  returnDraft,
  returnLine,
} from '../supplier-return-fixtures';
import {
  GOODS_RETURN_REASONS,
  kindMissing,
  leftToReturn,
  overReturnable,
  reasonWordsMissing,
  rebaseReturn,
  returnCards,
  returnChanges,
  returnCreateBody,
  returnErrors,
  returnFormFrom,
  returnLineTyped,
  returnRefusalStands,
  sentReturnLines,
  withReturnLine,
  type LeftToReturn,
  type ReturnForm,
  type ReturnLineChange,
  type ReturnLineForm,
} from './supplier-return-form';

const V = 'administration.supplierReturns';

/** An id as the contracts take one, told apart by its last two characters. */
const oid = (last: string): string => `65${'0'.repeat(20)}${last}`;

const RECEIPT = oid('f1');
const PAPER = { grnLineId: oid('a1'), itemId: oid('b1') };
const PENS = {
  grnLineId: oid('a2'),
  itemId: oid('b2'),
  itemCode: 'ITM-00002',
  itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
  unitName: { ar: 'علبة', en: 'Box' },
};
const TONER = {
  grnLineId: oid('a3'),
  itemId: oid('b3'),
  itemCode: 'ITM-00003',
  itemName: { ar: 'حبر طابعة', en: 'Toner' },
  unitName: null,
};

/** What the receipt has left: 50 reams, 10 boxes and 5 toners. */
const LEFT = returnableLines({
  goodsReceiptId: RECEIPT,
  lines: [
    returnableLine(PAPER),
    returnableLine({ ...PENS, returnableQty: 10 }),
    returnableLine({ ...TONER, returnableQty: 5 }),
  ],
});
/** Five reams damaged, and three boxes for a reason in words. */
const DRAFT = returnDraft({
  goodsReceiptId: RECEIPT,
  notes: null,
  lines: [
    returnLine(PAPER),
    returnLine({
      ...PENS,
      lineId: 'rl-2',
      qty: 3,
      reasonCode: 'other',
      reason: 'لون غير مطلوب',
      notes: 'في كرتونة واحدة',
      returnableQty: 10,
    }),
  ],
});
/** The same two lines, typed wrong on the receipt. */
const CORRECTION = returnDraft({
  ...DRAFT,
  lines: DRAFT.lines.map((line) => ({ ...line, reasonCode: 'entryError' as const, reason: null })),
});
const NO_LINES = returnDraft({ ...DRAFT, lines: [] });
const EMPTY = returnFormFrom(null);
const opened = returnFormFrom(DRAFT);

type Reading = AdministrationReturnableLinesDto | null;
type Detail = AdministrationSupplierReturnDetailDto;
type Changes = readonly (readonly [{ grnLineId: string }, ReturnLineChange])[];

const lineOf = (
  { lines }: { lines: readonly ReturnLineForm[] },
  { grnLineId }: { grnLineId: string },
): ReturnLineForm => {
  const found = lines.find((line) => line.grnLineId === grnLineId);
  if (found === undefined) throw new Error(`no line ${grnLineId}`);
  return found;
};
/** A form with these keys typed on its cards, as it stands on screen. */
const edited = (
  from: ReturnForm,
  changes: Changes,
  over: Partial<ReturnForm> = {},
  base: Detail | null = DRAFT,
  reading: Reading = LEFT,
): ReturnForm => {
  const held = changes.reduce(
    (form, [at, change]) =>
      withReturnLine(form, lineOf({ lines: returnCards(form, reading, base) }, at), change),
    { ...from, ...over },
  );
  return { ...held, lines: returnCards(held, reading, base) };
};
/** A new return of goods on the three cards, with these keys typed. */
const typing = (changes: Changes, over: Partial<ReturnForm> = {}): ReturnForm =>
  edited(EMPTY, changes, { kind: 'goods', ...over }, null);
const left: LeftToReturn = leftToReturn(LEFT, null);
const unknown: LeftToReturn = () => null;
const ids = (lines: readonly { grnLineId: string }[]): string[] =>
  lines.map(({ grnLineId }) => grnLineId);
const at = (line: { grnLineId: string }): { grnLineId: string } => ({ grnLineId: line.grnLineId });

describe('the question', () => {
  it('has no answer on a new return, nor on a draft that holds no line', () => {
    expect(EMPTY).toEqual({ kind: null, notes: '', lines: [] });
    expect(returnFormFrom(NO_LINES).kind).toBeNull();
  });

  it('is answered on a stored draft by its lines: a correction where every one is, else goods', () => {
    expect(returnFormFrom(CORRECTION).kind).toBe('correction');
    expect(opened.kind).toBe('goods');
    for (const reasonCode of GOODS_RETURN_REASONS) {
      const one = returnDraft({ lines: [returnLine({ reasonCode })] });
      expect(returnFormFrom(one).kind, reasonCode).toBe('goods');
    }
  });

  it('holds Save of a new return, and no edit of the notes of a draft with no line', () => {
    expect(kindMissing(EMPTY, null)).toBe(true);
    for (const kind of ['goods', 'correction'] as const) {
      expect(kindMissing({ ...EMPTY, kind }, null), kind).toBe(false);
    }
    expect(kindMissing(returnFormFrom(NO_LINES), NO_LINES)).toBe(false);
  });

  it('answered the other way keeps every quantity, note and reason, and sends the new answer', () => {
    const was = typing([
      [PAPER, { qty: '5', reasonCode: 'damaged', notes: 'مبتلة' }],
      [PENS, { qty: '2', reasonCode: 'other', reason: 'لون غير مطلوب' }],
    ]);
    const correction: ReturnForm = { ...was, kind: 'correction' };
    expect(correction.lines).toEqual(was.lines);
    // The reasons it hides are not sent, and neither are the words.
    expect(returnCreateBody(RECEIPT, correction).lines).toEqual([
      { ...at(PAPER), qty: 5, reasonCode: 'entryError', notes: 'مبتلة' },
      { ...at(PENS), qty: 2, reasonCode: 'entryError' },
    ]);
    // Answered back, they are there again.
    expect(returnCreateBody(RECEIPT, { ...correction, kind: 'goods' }).lines).toEqual([
      { ...at(PAPER), qty: 5, reasonCode: 'damaged', notes: 'مبتلة' },
      { ...at(PENS), qty: 2, reasonCode: 'other', reason: 'لون غير مطلوب' },
    ]);
  });
});

describe('the form a return opens with', () => {
  it('holds the draft as it is for an edit, and no reason of goods on a correction', () => {
    expect(opened).toMatchObject({
      notes: '',
      lines: [
        { ...PAPER, qty: '5', reasonCode: 'damaged', reason: '', notes: '' },
        {
          ...PENS,
          qty: '3',
          reasonCode: 'other',
          reason: 'لون غير مطلوب',
          notes: 'في كرتونة واحدة',
        },
      ],
    });
    expect(returnFormFrom(CORRECTION).lines.map(({ reasonCode }) => reasonCode)).toEqual(['', '']);
    expect(returnFormFrom(returnDraft({ notes: 'مع السائق' })).notes).toBe('مع السائق');
  });

  it('draws a card for each line left, in the order sent, and fills in no quantity', () => {
    const cards = returnCards(EMPTY, LEFT, null);
    expect(ids(cards)).toEqual(ids([PAPER, PENS, TONER]));
    for (const card of cards) {
      expect(card).toMatchObject({ qty: '', reasonCode: '', reason: '', notes: '' });
    }
    expect(cards[1]).toMatchObject(PENS);
    expect(returnCards(EMPTY, null, null)).toEqual([]);
  });

  it('adds what the draft holds of lines with nothing left, then what was typed on a line that went', () => {
    const onlyToner = returnableLines({ lines: [returnableLine({ ...TONER, returnableQty: 5 })] });
    // The draft's own lines stay, whoever took the last of them.
    expect(ids(returnCards(opened, onlyToner, DRAFT))).toEqual(ids([TONER, PAPER, PENS]));
    expect(lineOf({ lines: returnCards(opened, onlyToner, DRAFT) }, PENS)).toMatchObject({
      qty: '3',
      reasonCode: 'other',
    });
    // Typed on, a card stands though no reading lists its line and no draft holds it.
    const typed = typing([[PENS, { qty: '2' }]]);
    expect(ids(returnCards(typed, onlyToner, null))).toEqual(ids([TONER, PENS]));
    for (const change of [{ qty: '' }, { qty: '  ' }]) {
      const emptied = withReturnLine(typed, lineOf(typed, PENS), change);
      expect(ids(returnCards(emptied, onlyToner, null)), JSON.stringify(change)).toEqual(
        ids([TONER]),
      );
    }
    const noted = withReturnLine(typed, lineOf(typed, PENS), { qty: '', notes: 'مبتلة' });
    expect(ids(returnCards(noted, onlyToner, null))).toEqual(ids([TONER, PENS]));
  });

  it('keeps what was typed on one card from the others', () => {
    const form = typing([
      [PAPER, { qty: '5' }],
      [TONER, { notes: 'مكسور' }],
    ]);
    expect(form.lines.map(({ qty, notes }) => [qty, notes])).toEqual([
      ['5', ''],
      ['', ''],
      ['', 'مكسور'],
    ]);
  });
});

describe('what is left to return of a line', () => {
  const recordAlone = leftToReturn(null, DRAFT);

  it('is the newest reading’s figure, on a draft too, and nothing of a line it lists no more', () => {
    const fewer = returnableLines({ lines: [returnableLine({ ...PAPER, returnableQty: 4 })] });
    const now = leftToReturn(fewer, DRAFT);
    expect(now(PAPER)).toBe(4);
    // The record said 10 when it was read; the reading lists every line that has some left.
    expect(now(PENS)).toBe(0);
    expect(leftToReturn(returnableLines({ lines: [] }), null)(PAPER)).toBe(0);
  });

  it('is the record’s where no reading was ever answered, and else not known: never 0', () => {
    expect(recordAlone(PENS)).toBe(10);
    expect(recordAlone(TONER)).toBeNull();
    expect(leftToReturn(null, null)(PAPER)).toBeNull();
  });

  it('is overdrawn by a whole quantity above it alone, and by none where it is not known', () => {
    const typed = (qty: string): ReturnLineForm => lineOf(typing([[PAPER, { qty }]]), PAPER);
    expect(overReturnable(typed('51'), 50)).toBe(true);
    expect(overReturnable(typed('٥١'), 50)).toBe(true);
    for (const qty of ['50', '', 'x', '51.5', '1000001']) {
      expect(overReturnable(typed(qty), 50), qty).toBe(false);
    }
    expect(overReturnable(typed('1'), 0)).toBe(true);
    expect(overReturnable(typed('51'), null)).toBe(false);
  });
});

describe('the reasons of goods', () => {
  it('are the contract’s but for a receipt typed wrong, which is the other answer', () => {
    expect(GOODS_RETURN_REASONS).toEqual(
      ADMINISTRATION_SUPPLIER_RETURN_REASONS.filter((reason) => reason !== 'entryError'),
    );
    expect(GOODS_RETURN_REASONS).toHaveLength(ADMINISTRATION_SUPPLIER_RETURN_REASONS.length - 1);
  });

  it('lack their words under «other» alone, while the box holds none', () => {
    const line = lineOf(opened, PENS);
    expect(reasonWordsMissing(line)).toBe(false);
    expect(reasonWordsMissing({ ...line, reason: '  ' })).toBe(true);
    expect(reasonWordsMissing({ ...line, reason: '', reasonCode: 'damaged' })).toBe(false);
    expect(reasonWordsMissing({ ...line, reason: '', reasonCode: '' })).toBe(false);
  });
});

describe('what holds Save', () => {
  const errorsOf = (
    shown: ReturnForm,
    {
      base = null,
      toReturn = left,
      unread = false,
    }: { base?: Detail | null; toReturn?: LeftToReturn; unread?: boolean } = {},
  ) => Object.fromEntries(returnErrors(shown, { base, left: toReturn, unread }));
  const wrongQty = { key: `${V}.errors.qty`, place: null };

  it('is no empty card: a return with no line at all is saved', () => {
    expect(errorsOf(typing([]))).toEqual({});
    const body = returnCreateBody(RECEIPT, typing([]));
    expect(body).toEqual({ goodsReceiptId: RECEIPT, lines: [] });
    expect(CreateAdministrationSupplierReturnSchema.safeParse(body).success).toBe(true);
    expect(errorsOf(EMPTY)).toEqual({});
  });

  it('is a card typed on without a whole quantity, from 1 to a million', () => {
    for (const qty of ['0', '-1', '2.5', 'x', '1000001']) {
      const errors = errorsOf(typing([[PAPER, { qty, reasonCode: 'damaged' }]]), {
        toReturn: unknown,
      });
      expect(errors, qty).toEqual({ [PAPER.grnLineId]: { qty: wrongQty, reasonCode: false } });
    }
    for (const qty of ['1', '1000000', '٥٠']) {
      const errors = errorsOf(typing([[PAPER, { qty, reasonCode: 'damaged' }]]), {
        toReturn: unknown,
      });
      expect(errors, qty).toEqual({});
    }
    // Its note alone says that something goes back of it.
    expect(errorsOf(typing([[PAPER, { notes: 'مبتلة', reasonCode: 'damaged' }]]))).toEqual({
      [PAPER.grnLineId]: { qty: wrongQty, reasonCode: false },
    });
  });

  it('is a line of goods with no reason, and never a correction’s', () => {
    const shown = typing([[PAPER, { qty: '5' }]]);
    expect(errorsOf(shown)).toEqual({ [PAPER.grnLineId]: { qty: null, reasonCode: true } });
    expect(errorsOf({ ...shown, kind: 'correction' })).toEqual({});
  });

  it('is not the words of «other», which wait for the posting', () => {
    const shown = typing([[PAPER, { qty: '5', reasonCode: 'other' }]]);
    expect(errorsOf(shown)).toEqual({});
    const body = returnCreateBody(RECEIPT, shown);
    expect(body.lines).toEqual([{ ...at(PAPER), qty: 5, reasonCode: 'other' }]);
    expect(CreateAdministrationSupplierReturnSchema.safeParse(body).success).toBe(true);
  });

  it('is more than is left, said with its number, and in words of their own where nothing is', () => {
    const shown = typing([
      [PAPER, { qty: '51', reasonCode: 'damaged' }],
      [PENS, { qty: '10', reasonCode: 'damaged' }],
    ]);
    expect(errorsOf(shown)).toEqual({
      [PAPER.grnLineId]: {
        qty: { key: `${V}.refusals.qtyTooLarge`, place: null, left: 50 },
        reasonCode: false,
      },
    });
    const none = leftToReturn(returnableLines({ lines: [] }), null);
    expect(errorsOf(shown, { toReturn: none })[PAPER.grnLineId]?.qty).toEqual({
      key: `${V}.refusals.qtyNone`,
      place: null,
    });
    // Not known, or read before the last reading failed, it holds nothing: the server is asked.
    expect(errorsOf(shown, { toReturn: unknown })).toEqual({});
    expect(errorsOf(shown, { unread: true })).toEqual({});
  });

  it('is not a line that an edit does not send, though more goes back than is left now', () => {
    const fewer = leftToReturn(
      returnableLines({ lines: [returnableLine({ ...PAPER, returnableQty: 4 })] }),
      DRAFT,
    );
    const noted = edited(opened, [], { notes: 'مع السائق' });
    expect(errorsOf(noted, { base: DRAFT, toReturn: fewer })).toEqual({});
    // Once one line is sent, all are judged.
    const sent = edited(opened, [[PENS, { notes: 'في كرتونتين' }]]);
    expect(errorsOf(sent, { base: DRAFT, toReturn: fewer })).toEqual({
      [PAPER.grnLineId]: {
        qty: { key: `${V}.refusals.qtyTooLarge`, place: null, left: 4 },
        reasonCode: false,
      },
      [PENS.grnLineId]: { qty: { key: `${V}.refusals.qtyNone`, place: null }, reasonCode: false },
    });
  });
});

describe('what a save sends', () => {
  it('a new return: its receipt, the notes that say something, and the cards typed on', () => {
    const shown = typing(
      [
        [PENS, { qty: ' ٢ ', reasonCode: 'other', reason: ' لون آخر ', notes: ' علبتان ' }],
        // Words left under a reason that is not «other» are nobody’s.
        [TONER, { qty: '1', reasonCode: 'offSpec', reason: 'لون آخر' }],
      ],
      { notes: ' مع السائق ' },
    );
    const body = returnCreateBody(RECEIPT, shown);
    expect(body).toEqual({
      goodsReceiptId: RECEIPT,
      notes: 'مع السائق',
      lines: [
        { ...at(PENS), qty: 2, reasonCode: 'other', reason: 'لون آخر', notes: 'علبتان' },
        { ...at(TONER), qty: 1, reasonCode: 'offSpec' },
      ],
    });
    expect(CreateAdministrationSupplierReturnSchema.safeParse(body).success).toBe(true);
    expect(sentReturnLines(shown).map(({ grnLineId }) => grnLineId)).toEqual(ids([PENS, TONER]));
    expect(returnLineTyped(lineOf(shown, PAPER))).toBe(false);
  });

  it('no card whose reason alone was chosen, and none before the question is answered', () => {
    const shown = typing([[PAPER, { reasonCode: 'damaged' }]]);
    expect(returnCreateBody(RECEIPT, shown).lines).toEqual([]);
    expect(sentReturnLines({ ...typing([[PAPER, { qty: '5' }]]), kind: null })).toEqual([]);
  });

  it('an edit: nothing of an untouched draft, of either kind or with no line', () => {
    for (const draft of [DRAFT, CORRECTION, NO_LINES, returnDraft({ notes: 'مع السائق' })]) {
      const form = returnFormFrom(draft);
      expect(returnChanges(form, draft), draft.id).toEqual({});
      expect(returnChanges({ ...form, lines: returnCards(form, LEFT, draft) }, draft)).toEqual({});
    }
    // Neither for a figure typed again, nor for the order the cards stand in.
    const again = edited(opened, [
      [PAPER, { qty: '٥' }],
      [PENS, { notes: ' في كرتونة واحدة ' }],
    ]);
    expect(returnChanges({ ...again, lines: [...again.lines].reverse() }, DRAFT)).toEqual({});
  });

  it('an edit: nothing for what its cards keep out of sight', () => {
    // The words of «other» under another reason, and a reason of goods under a correction.
    const worded = edited(opened, [[PAPER, { reason: 'مبتلة' }]]);
    expect(returnChanges(worded, DRAFT)).toEqual({});
    const reasoned = edited(
      returnFormFrom(CORRECTION),
      [[PAPER, { reasonCode: 'damaged' }]],
      {},
      CORRECTION,
    );
    expect(returnChanges(reasoned, CORRECTION)).toEqual({});
  });

  it('an edit: the notes alone when they alone changed, null once emptied, and never the receipt', () => {
    const noted = returnDraft({ ...DRAFT, notes: 'مع السائق' });
    expect(returnChanges({ ...opened, notes: ' صباحًا ' }, DRAFT)).toEqual({ notes: 'صباحًا' });
    expect(returnChanges({ ...opened, notes: '  ' }, noted)).toEqual({ notes: null });
    const everything = edited(opened, [[PAPER, { qty: '6' }]], { notes: 'صباحًا' });
    const body = { ...returnChanges(everything, DRAFT), version: DRAFT.version };
    expect(Object.keys(body).sort()).toEqual(['lines', 'notes', 'version']);
    // The schema is strict: a body that named the receipt would be refused.
    expect(UpdateAdministrationSupplierReturnSchema.safeParse(body).success).toBe(true);
  });

  it('an edit: every line once any differs', () => {
    const lines = [
      { ...at(PAPER), qty: 5, reasonCode: 'damaged' },
      {
        ...at(PENS),
        qty: 3,
        reasonCode: 'other',
        reason: 'لون غير مطلوب',
        notes: 'في كرتونة واحدة',
      },
    ] as const;
    const sent = (changes: Changes) => returnChanges(edited(opened, changes), DRAFT).lines;
    expect(sent([[PAPER, { qty: '6' }]])).toEqual([{ ...lines[0], qty: 6 }, lines[1]]);
    expect(sent([[PAPER, { reasonCode: 'expired' }]])).toEqual([
      { ...lines[0], reasonCode: 'expired' },
      lines[1],
    ]);
    expect(sent([[PENS, { reason: 'مقاس آخر' }]])).toEqual([
      lines[0],
      { ...lines[1], reason: 'مقاس آخر' },
    ]);
    expect(sent([[TONER, { qty: '1', reasonCode: 'damaged' }]])).toEqual([
      ...lines,
      { ...at(TONER), qty: 1, reasonCode: 'damaged' },
    ]);
    // A card emptied comes off; its reason is of nothing.
    expect(sent([[PAPER, { qty: '' }]])).toEqual([lines[1]]);
  });

  it('an edit: every line once the answer changed, and nothing where there is no line to keep it', () => {
    expect(returnChanges({ ...opened, kind: 'correction' }, DRAFT)).toEqual({
      lines: [
        { ...at(PAPER), qty: 5, reasonCode: 'entryError' },
        { ...at(PENS), qty: 3, reasonCode: 'entryError', notes: 'في كرتونة واحدة' },
      ],
    });
    expect(returnChanges({ ...returnFormFrom(NO_LINES), kind: 'goods' }, NO_LINES)).toEqual({});
  });
});

describe('a stale save, laid over the draft as it now is', () => {
  /** The draft as somebody else left it. */
  const there = (changes: Changes, over: Partial<ReturnForm> = {}): ReturnForm => {
    const form = edited(opened, changes, over);
    return { ...form, lines: form.lines.filter(returnLineTyped) };
  };
  const said = (form: ReturnForm) =>
    sentReturnLines(form).map(({ grnLineId, qty, reasonCode, reason, notes }) => [
      grnLineId,
      qty,
      reasonCode,
      reason,
      notes,
    ]);
  const PAPER_WAS = [PAPER.grnLineId, '5', 'damaged', '', ''];
  const PENS_WAS = [PENS.grnLineId, '3', 'other', 'لون غير مطلوب', 'في كرتونة واحدة'];

  it('keeps what was typed here, and takes what was changed there, box by box', () => {
    const typed = edited(
      opened,
      [
        [PAPER, { qty: '6' }],
        [PENS, { notes: 'في كرتونتين' }],
      ],
      { notes: 'مع السائق' },
    );
    const now = there(
      [
        [PAPER, { reasonCode: 'expired', notes: 'مبتلة' }],
        [PENS, { qty: '2' }],
        [TONER, { qty: '1', reasonCode: 'offSpec' }],
      ],
      { notes: 'صباحًا' },
    );
    const merged = rebaseReturn(opened, typed, now);
    expect(merged.kind).toBe('goods');
    expect(merged.notes).toBe('مع السائق');
    expect(said(merged)).toEqual([
      [PAPER.grnLineId, '6', 'expired', '', 'مبتلة'],
      [PENS.grnLineId, '2', 'other', 'لون غير مطلوب', 'في كرتونتين'],
      [TONER.grnLineId, '1', 'offSpec', '', ''],
    ]);
    expect(rebaseReturn(opened, opened, now)).toEqual(now);
  });

  it('takes no writing of the same thing for a change: what was changed there is not undone by it', () => {
    const typed = edited(
      opened,
      [
        [PAPER, { qty: '٠٥', reason: 'مبتلة' }],
        [PENS, { notes: ' في كرتونة واحدة ' }],
      ],
      { notes: ' ' },
    );
    const now = there(
      [
        [PAPER, { qty: '6', reasonCode: 'expired' }],
        [PENS, { notes: 'في كرتونتين' }],
      ],
      { notes: 'صباحًا' },
    );
    const merged = rebaseReturn(opened, typed, now);
    expect(merged.notes).toBe('صباحًا');
    expect(said(merged)).toEqual([
      [PAPER.grnLineId, '6', 'expired', '', ''],
      [PENS.grnLineId, '3', 'other', 'لون غير مطلوب', 'في كرتونتين'],
    ]);
  });

  it('takes the answer as one value for the whole return, and never one kind a line', () => {
    const corrected = returnFormFrom(CORRECTION);
    // Answered there, untouched here.
    const theirs = rebaseReturn(opened, edited(opened, [[PAPER, { qty: '6' }]]), corrected);
    expect(theirs.kind).toBe('correction');
    expect(said(theirs).map(([, qty]) => qty)).toEqual(['6', '3']);
    // Answered here, while the other side added a line of goods.
    const mine = rebaseReturn(
      opened,
      edited(opened, [], { kind: 'correction' }),
      there([[TONER, { qty: '1', reasonCode: 'offSpec' }]]),
    );
    expect(mine.kind).toBe('correction');
    const codes = returnCreateBody(RECEIPT, mine).lines.map(({ reasonCode }) => reasonCode);
    expect(codes).toEqual(['entryError', 'entryError', 'entryError']);
  });

  it('keeps an answer given here over a draft that holds no line now, for that says nothing', () => {
    const none = returnFormFrom(NO_LINES);
    for (const kind of ['goods', 'correction'] as const) {
      expect(rebaseReturn(none, { ...none, kind }, none).kind, kind).toBe(kind);
      expect(rebaseReturn(opened, { ...opened, kind }, none).kind, kind).toBe(kind);
    }
    expect(rebaseReturn(none, none, none).kind).toBeNull();
    // Not answered here, it is what the other side answered.
    expect(rebaseReturn(none, none, opened).kind).toBe('goods');
  });

  it('keeps the reasons of goods given here over a correction, and asks for those nobody gave', () => {
    const correction = returnFormFrom(CORRECTION);
    const typed = edited(
      correction,
      [[PAPER, { reasonCode: 'damaged' }]],
      { kind: 'goods' },
      CORRECTION,
    );
    const now: ReturnForm = {
      ...correction,
      lines: [
        ...correction.lines,
        lineOf(typing([[TONER, { qty: '1' }]], { kind: 'correction' }), TONER),
      ],
    };
    const merged = rebaseReturn(correction, typed, now);
    expect(merged.kind).toBe('goods');
    expect(said(merged).map(([id, qty, code]) => [id, qty, code])).toEqual([
      [PAPER.grnLineId, '5', 'damaged'],
      [PENS.grnLineId, '3', ''],
      [TONER.grnLineId, '1', ''],
    ]);
    const errors = returnErrors(merged, { base: null, left, unread: false });
    expect([...errors].map(([id, { reasonCode }]) => [id, reasonCode])).toEqual([
      [PENS.grnLineId, true],
      [TONER.grnLineId, true],
    ]);
    // Hidden by an answer given there, a reason of goods is not forgotten here.
    expect(lineOf(rebaseReturn(opened, opened, correction), PENS)).toMatchObject({
      reasonCode: 'other',
      reason: 'لون غير مطلوب',
    });
  });

  it('takes a reason with its words, as one', () => {
    const typed = edited(opened, [[PENS, { reason: 'مقاس آخر' }]]);
    const now = there([[PENS, { reasonCode: 'damaged' }]]);
    expect(lineOf(rebaseReturn(opened, typed, now), PENS)).toMatchObject({
      reasonCode: 'other',
      reason: 'مقاس آخر',
    });
    expect(lineOf(rebaseReturn(opened, opened, now), PENS).reasonCode).toBe('damaged');
  });

  it('keeps the card whole for a quantity changed here, on a line the other side took off', () => {
    const typed = edited(opened, [[PENS, { qty: '4' }]]);
    const now = there([[PENS, { qty: '', notes: '' }]]);
    expect(said(now)).toEqual([PAPER_WAS]);
    expect(said(rebaseReturn(opened, typed, now))).toEqual([
      PAPER_WAS,
      [PENS.grnLineId, '4', 'other', 'لون غير مطلوب', 'في كرتونة واحدة'],
    ]);
  });

  it('keeps its quantity for a reason changed here, on such a line', () => {
    const now = there([[PENS, { qty: '', notes: '' }]]);
    for (const change of [{ reasonCode: 'damaged' }, { reason: 'مقاس آخر' }] as const) {
      const typed = edited(opened, [[PENS, change]]);
      const merged = lineOf(rebaseReturn(opened, typed, now), PENS);
      expect(merged, JSON.stringify(change)).toMatchObject({ qty: '3', ...change });
    }
    // One that the answer hides is of nothing, and brings no line back.
    const hidden = rebaseReturn(
      opened,
      edited(opened, [[PENS, { reasonCode: 'damaged' }]], { kind: 'correction' }),
      now,
    );
    expect(said(hidden).map(([id]) => id)).toEqual([PAPER.grnLineId]);
  });

  it('lets a line go that was taken off there and not touched here, and keeps off one emptied here', () => {
    const now = there([[PENS, { qty: '', notes: '' }]]);
    expect(said(rebaseReturn(opened, edited(opened, [[PAPER, { qty: '6' }]]), now))).toEqual([
      [PAPER.grnLineId, '6', 'damaged', '', ''],
    ]);
    const emptied = edited(opened, [[PENS, { qty: '', notes: '' }]]);
    expect(said(rebaseReturn(opened, emptied, there([[PAPER, { qty: '6' }]])))).toEqual([
      [PAPER.grnLineId, '6', 'damaged', '', ''],
    ]);
    // Emptied here of its quantity alone, its notes were not touched: they go with it.
    const uncounted = edited(opened, [[PENS, { qty: '' }]]);
    expect(said(rebaseReturn(opened, uncounted, now))).toEqual([PAPER_WAS]);
  });

  it('brings no line back for a reason that nobody gave: a correction’s have none to show', () => {
    const correction = returnFormFrom(CORRECTION);
    const now = {
      ...correction,
      lines: correction.lines.filter(({ grnLineId }) => grnLineId !== PENS.grnLineId),
    };
    const merged = rebaseReturn(correction, { ...correction, kind: 'goods' }, now);
    expect(merged.kind).toBe('goods');
    expect(said(merged).map(([id]) => id)).toEqual([PAPER.grnLineId]);
  });

  it('takes the other side’s line whole over a card filled and emptied here: it says nothing of it', () => {
    const now = there([[TONER, { qty: '1', reasonCode: 'offSpec' }]]);
    const emptied = edited(opened, [
      [TONER, { qty: '2', reasonCode: 'damaged' }],
      [TONER, { qty: '' }],
    ]);
    expect(said(rebaseReturn(opened, emptied, now))).toEqual(said(now));
  });

  it('keeps the card for notes changed there on a line emptied here, or here on one taken off there', () => {
    const emptied = edited(opened, [[PAPER, { qty: '' }]]);
    const noted = there([[PAPER, { notes: 'مبتلة' }]]);
    const theirs = rebaseReturn(opened, emptied, noted);
    expect(lineOf(theirs, PAPER)).toMatchObject({
      qty: '',
      reasonCode: 'damaged',
      notes: 'مبتلة',
    });
    // It asks for its quantity: Save is held until somebody says how many.
    const errors = returnErrors(theirs, { base: DRAFT, left, unread: false });
    expect(errors.get(PAPER.grnLineId)?.qty?.key).toBe(`${V}.errors.qty`);
    const mine = rebaseReturn(
      opened,
      edited(opened, [[PENS, { notes: 'مبتلة' }]]),
      there([[PENS, { qty: '', notes: '' }]]),
    );
    expect(lineOf(mine, PENS)).toMatchObject({ qty: '', notes: 'مبتلة' });
  });

  it('knows what any unanswered save of this reader’s stored, and keeps what was typed since', () => {
    const first = edited(opened, [[PAPER, { qty: '6' }]], { kind: 'correction', notes: 'صباحًا' });
    const second = edited(opened, [[PAPER, { qty: '7' }]], { kind: 'correction' });
    // Put back since: the answer, the notes and the quantity are as they were opened.
    const typed = edited(opened, []);
    const now: ReturnForm = {
      ...first,
      lines: sentReturnLines(first).map((line) => ({ ...line, reasonCode: '', reason: '' })),
    };
    const merged = rebaseReturn(opened, typed, now, [first, second]);
    expect([merged.kind, merged.notes]).toEqual(['goods', '']);
    expect(said(merged)).toEqual([PAPER_WAS, PENS_WAS]);
    // Told of the last alone, the merge would take the first for somebody else's.
    expect(rebaseReturn(opened, typed, now, [second]).lines[0]?.qty).toBe('6');
  });

  it('keeps a line put back since this reader’s own unanswered save took it off', () => {
    const without = edited(opened, [[PENS, { qty: '', notes: '' }]]);
    const now = { ...opened, lines: sentReturnLines(without) };
    expect(said(rebaseReturn(opened, opened, now, [without]))).toEqual([PAPER_WAS, PENS_WAS]);
    expect(said(rebaseReturn(opened, opened, now))).toEqual([PAPER_WAS]);
  });
});

describe('whether a refusal still stands', () => {
  /** Two of the three cards were sent, so the second of the body is the third on screen. */
  const shown = typing([
    [PAPER, { qty: '5', reasonCode: 'damaged' }],
    [TONER, { qty: '6', reasonCode: 'damaged' }],
  ]);
  const sent = sentReturnLines(shown);
  const over = { place: { line: 1, part: 'qty' as const } };
  const own = { place: { line: 1, part: 'grnLineId' as const } };

  it('of a quantity, until that changes, on the line that was sent and not the card of its number', () => {
    expect(returnRefusalStands(sent, shown)(over)).toBe(true);
    // The card second on screen is the boxes', and says nothing of it.
    const boxes = edited(shown, [[PENS, { qty: '9' }]], {}, null);
    expect(returnRefusalStands(sent, boxes)(over)).toBe(true);
    const mended = edited(shown, [[TONER, { qty: '5' }]], {}, null);
    expect(returnRefusalStands(sent, mended)(over)).toBe(false);
    const again = edited(shown, [[TONER, { qty: '٦' }]], {}, null);
    expect(returnRefusalStands(sent, again)(over)).toBe(true);
  });

  it('of the line itself, until its card is empty', () => {
    const changed = edited(shown, [[TONER, { qty: '5' }]], {}, null);
    expect(returnRefusalStands(sent, changed)(own)).toBe(true);
    const emptied = edited(shown, [[TONER, { qty: '' }]], {}, null);
    expect(returnRefusalStands(sent, emptied)(own)).toBe(false);
    expect(returnRefusalStands(sent, shown)({ place: { line: 7, part: 'grnLineId' } })).toBe(false);
  });

  it('of the receipt, or of the answer, always', () => {
    for (const place of [null, { kind: true } as const]) {
      expect(returnRefusalStands([], typing([]))({ place })).toBe(true);
    }
  });
});
