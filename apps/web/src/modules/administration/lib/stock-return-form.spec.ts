// A stock return's editor state and what it sends (P6 plan §4.3, §6.6, §9.4; P6.W4b), against the contracts'
// own schemas: a new return that opens with whoever received the goods and with no quantity; the issue's lines
// as its cards; what may still come back of each, which may not be known; what holds Save, a condition and a
// reason among it; an edit that sends only what changed and never the issue; a stale save rebased on the
// draft as it now is, line by line; and a refusal found by the line that was sent.
import { describe, expect, it } from 'vitest';
import {
  CreateAdministrationStockReturnSchema,
  UpdateAdministrationStockReturnSchema,
  type AdministrationIssueReturnableLinesDto,
  type AdministrationStockReturnDetailDto,
} from '@ecms/contracts';
import { pickerLabel } from '../components/EmployeePicker';
import {
  comesBack,
  comesBackLine,
  stockReturnDraft,
  stockReturnLine,
} from '../stock-return-fixtures';
import {
  leftToComeBack,
  newStockReturnForm,
  overComeBack,
  rebaseStockReturn,
  returnerFrom,
  sentStockReturnLines,
  stockReasonWordsMissing,
  stockReturnCards,
  stockReturnChanges,
  stockReturnCreateBody,
  stockReturnErrors,
  stockReturnFormFrom,
  stockReturnLineTyped,
  stockReturnRefusalStands,
  withStockReturnLine,
  type LeftToComeBack,
  type StockReturnForm,
  type StockReturnLineChange,
  type StockReturnLineForm,
} from './stock-return-form';

/** What a return to a supplier says of a quantity is said of this one in the same words. */
const V = 'administration.supplierReturns';

/** An id as the contracts take one, told apart by its last two characters. */
const oid = (last: string): string => `65${'0'.repeat(20)}${last}`;

const ISSUE = oid('f1');
const TAKER = oid('e1');
const OTHER = oid('e2');
const PAPER = { issueLineId: oid('a1'), itemId: oid('b1') };
const PENS = {
  issueLineId: oid('a2'),
  itemId: oid('b2'),
  itemCode: 'ITM-00002',
  itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
  unitName: { ar: 'علبة', en: 'Box' },
};
const TONER = {
  issueLineId: oid('a3'),
  itemId: oid('b3'),
  itemCode: 'ITM-00003',
  itemName: { ar: 'حبر طابعة', en: 'Toner' },
  unitName: null,
};

/** What may still come back: 5 reams, 3 boxes and 2 toners. */
const LEFT = comesBack({
  stockIssueId: ISSUE,
  recipient: { employeeId: TAKER, name: 'سمير عادل' },
  lines: [
    comesBackLine({ ...PAPER, returnableQty: 5 }),
    comesBackLine({ ...PENS, returnableQty: 3 }),
    comesBackLine({ ...TONER, returnableQty: 2 }),
  ],
});
/** Two reams in good order, and a damaged box with words and a note. */
const DRAFT = stockReturnDraft({
  stockIssueId: ISSUE,
  returnedByEmployeeId: TAKER,
  notes: null,
  lines: [
    stockReturnLine({ ...PAPER, returnableQty: 5 }),
    stockReturnLine({
      ...PENS,
      lineId: 'rt-l2',
      qty: 1,
      condition: 'damaged',
      reasonCode: 'other',
      reason: 'جفّ الحبر',
      notes: 'العلبة مفتوحة',
      returnableQty: 3,
    }),
  ],
});
const NO_LINES = stockReturnDraft({ ...DRAFT, lines: [] });
const NEW = newStockReturnForm(LEFT);
const opened = stockReturnFormFrom(DRAFT);

type Reading = AdministrationIssueReturnableLinesDto | null;
type Detail = AdministrationStockReturnDetailDto;
type Changes = readonly (readonly [{ issueLineId: string }, StockReturnLineChange])[];

const lineOf = (
  { lines }: { lines: readonly StockReturnLineForm[] },
  { issueLineId }: { issueLineId: string },
): StockReturnLineForm => {
  const found = lines.find((line) => line.issueLineId === issueLineId);
  if (found === undefined) throw new Error(`no line ${issueLineId}`);
  return found;
};
/** A form with these keys typed on its cards, as it stands on screen. */
const edited = (
  from: StockReturnForm,
  changes: Changes,
  over: Partial<StockReturnForm> = {},
  base: Detail | null = DRAFT,
  reading: Reading = LEFT,
): StockReturnForm => {
  const held = changes.reduce(
    (form, [at, change]) =>
      withStockReturnLine(
        form,
        lineOf({ lines: stockReturnCards(form, reading, base) }, at),
        change,
      ),
    { ...from, ...over },
  );
  return { ...held, lines: stockReturnCards(held, reading, base) };
};
/** A new return with these keys typed on its three cards. */
const typing = (changes: Changes, over: Partial<StockReturnForm> = {}): StockReturnForm =>
  edited(NEW, changes, over, null);
const left: LeftToComeBack = leftToComeBack(LEFT, null);
const unknown: LeftToComeBack = () => null;
const ids = (lines: readonly { issueLineId: string }[]): string[] =>
  lines.map(({ issueLineId }) => issueLineId);
const at = (line: { issueLineId: string }): { issueLineId: string } => ({
  issueLineId: line.issueLineId,
});
const GOOD = { condition: 'good', reasonCode: 'surplus' } as const;

describe('the form a return opens with', () => {
  it('a new one: whoever received the goods brought them back, and nothing of the goods is filled in', () => {
    expect(NEW).toEqual({ returner: { id: TAKER, label: 'سمير عادل' }, notes: '', lines: [] });
    // Whoever it is, so that the box may name them again.
    expect(returnerFrom({ recipient: { employeeId: OTHER, name: 'منى سمير' } })).toEqual({
      id: OTHER,
      label: 'منى سمير',
    });
  });

  it('a stored draft: its own lines and notes, and its returner as their chip names them', () => {
    expect(opened).toMatchObject({
      notes: '',
      lines: [
        { ...PAPER, qty: '2', condition: 'good', reasonCode: 'surplus', reason: '', notes: '' },
        {
          ...PENS,
          qty: '1',
          condition: 'damaged',
          reasonCode: 'other',
          reason: 'جفّ الحبر',
          notes: 'العلبة مفتوحة',
        },
      ],
    });
    expect(stockReturnFormFrom(stockReturnDraft({ notes: 'صباحًا' })).notes).toBe('صباحًا');
    // Picked again in the box, the same person reads the same.
    expect(opened.returner).toEqual({
      id: TAKER,
      label: pickerLabel({ fullNameAr: 'سمير عادل', code: '9910052' }),
    });
    const noCode = stockReturnDraft({ returnedBy: { ...DRAFT.returnedBy, employeeCode: null } });
    expect(stockReturnFormFrom(noCode).returner.label).toBe('سمير عادل');
  });
});

describe('the cards', () => {
  it('are what may still come back, in the order sent, and no quantity is filled in', () => {
    const fresh = stockReturnCards(NEW, LEFT, null);
    expect(ids(fresh)).toEqual(ids([PAPER, PENS, TONER]));
    expect(fresh[1]).toMatchObject(PENS);
    for (const line of fresh) {
      expect(line).toMatchObject({ qty: '', condition: '', reasonCode: '', reason: '', notes: '' });
    }
    const cards = stockReturnCards(opened, LEFT, DRAFT);
    expect(cards.map(({ qty, condition }) => [qty, condition])).toEqual([
      ['2', 'good'],
      ['1', 'damaged'],
      ['', ''],
    ]);
  });

  it('add what the draft holds of lines with nothing left, then what was typed on a line that went', () => {
    const onlyToner = comesBack({ lines: [comesBackLine(TONER)] });
    expect(ids(stockReturnCards(opened, onlyToner, DRAFT))).toEqual(ids([TONER, PAPER, PENS]));
    expect(ids(stockReturnCards(opened, null, DRAFT))).toEqual(ids([PAPER, PENS]));
    // Typed on, a card stands though no reading lists its line and no draft holds it.
    const typed = typing([[PENS, { qty: '2' }]]);
    expect(ids(stockReturnCards(typed, onlyToner, null))).toEqual(ids([TONER, PENS]));
    for (const change of [{ qty: '' }, { qty: '  ', ...GOOD }]) {
      // A condition and a reason alone are of nothing.
      const emptied = withStockReturnLine(typed, lineOf(typed, PENS), change);
      expect(ids(stockReturnCards(emptied, onlyToner, null)), JSON.stringify(change)).toEqual(
        ids([TONER]),
      );
    }
    const noted = withStockReturnLine(typed, lineOf(typed, PENS), { qty: '', notes: 'مفتوحة' });
    expect(ids(stockReturnCards(noted, onlyToner, null))).toEqual(ids([TONER, PENS]));
  });

  it('keep what was typed on one from the others, and what a later reading says moves none of it', () => {
    const form = typing([
      [PAPER, { qty: '5' }],
      [TONER, { notes: 'عند الوصول' }],
      [PAPER, GOOD],
    ]);
    expect(form.lines.map(({ qty, condition, notes }) => [qty, condition, notes])).toEqual([
      ['5', 'good', ''],
      ['', '', ''],
      ['', '', 'عند الوصول'],
    ]);
    const fewer = comesBack({ lines: [comesBackLine({ ...PAPER, returnableQty: 1 })] });
    expect(lineOf({ lines: stockReturnCards(form, fewer, null) }, PAPER).qty).toBe('5');
  });
});

describe('what may still come back of a line', () => {
  it('is the newest reading’s figure, on a draft too, and nothing of a line it lists no more', () => {
    const now = leftToComeBack(
      comesBack({ lines: [comesBackLine({ ...PAPER, returnableQty: 1 })] }),
      DRAFT,
    );
    expect(now(PAPER)).toBe(1);
    // The record said 3 when it was read; the reading lists every line that has some left.
    expect(now(PENS)).toBe(0);
    expect(leftToComeBack(comesBack({ lines: [] }), null)(PAPER)).toBe(0);
  });

  it('is the record’s where no reading was ever answered, and else not known: never 0', () => {
    expect(leftToComeBack(null, DRAFT)(PENS)).toBe(3);
    expect(leftToComeBack(null, DRAFT)(TONER)).toBeNull();
    expect(leftToComeBack(null, null)(PAPER)).toBeNull();
    // Whoever may not edit the draft is told of none.
    const untold = { lines: [stockReturnLine({ ...PAPER, returnableQty: null })] };
    expect(leftToComeBack(null, untold)(PAPER)).toBeNull();
  });

  it('is overdrawn by a whole quantity above it alone, and by none where it is not known', () => {
    for (const qty of ['6', '٦']) expect(overComeBack({ qty }, 5), qty).toBe(true);
    for (const qty of ['5', '', 'x', '5.5', '1000001']) {
      expect(overComeBack({ qty }, 5), qty).toBe(false);
    }
    expect(overComeBack({ qty: '1' }, 0)).toBe(true);
    expect(overComeBack({ qty: '6' }, null)).toBe(false);
  });
});

describe('the words of a reason', () => {
  it('are lacking under «other» alone, while the box holds none', () => {
    expect(stockReasonWordsMissing({ reasonCode: 'other', reason: ' ' })).toBe(true);
    expect(stockReasonWordsMissing({ reasonCode: 'other', reason: 'جفّ الحبر' })).toBe(false);
    for (const reasonCode of ['', 'surplus', 'issuedInError', 'defective'] as const) {
      expect(stockReasonWordsMissing({ reasonCode, reason: '' }), reasonCode).toBe(false);
    }
  });
});

describe('what holds Save', () => {
  const errorsOf = (
    shown: StockReturnForm,
    {
      base = null,
      comes = left,
      unread = false,
    }: { base?: Detail | null; comes?: LeftToComeBack; unread?: boolean } = {},
  ) => Object.fromEntries(stockReturnErrors(shown, { base, left: comes, unread }));
  const wrongQty = { key: `${V}.errors.qty`, place: null };
  const fine = { qty: null, condition: false, reasonCode: false };

  it('is no empty card, whatever was chosen on it: a return with no line at all is saved', () => {
    for (const form of [NEW, typing([]), typing([[PAPER, GOOD]])]) {
      expect(errorsOf(form)).toEqual({});
      const body = stockReturnCreateBody(ISSUE, form);
      expect(body.lines).toEqual([]);
      expect(CreateAdministrationStockReturnSchema.safeParse(body).success).toBe(true);
    }
  });

  it('is a card typed on without a whole quantity, from 1 to a million', () => {
    for (const qty of ['0', '-1', '2.5', 'x', '1000001']) {
      const errors = errorsOf(typing([[PAPER, { qty, ...GOOD }]]), { comes: unknown });
      expect(errors, qty).toEqual({ [PAPER.issueLineId]: { ...fine, qty: wrongQty } });
    }
    for (const qty of ['1', '1000000', '٥٠']) {
      expect(errorsOf(typing([[PAPER, { qty, ...GOOD }]]), { comes: unknown }), qty).toEqual({});
    }
    // Its note alone says that some of it came back.
    expect(errorsOf(typing([[PAPER, { notes: 'مبتلة', ...GOOD }]]))).toEqual({
      [PAPER.issueLineId]: { ...fine, qty: wrongQty },
    });
  });

  it('is a line with no condition or no reason, each told apart, and not the words of «other»', () => {
    expect(errorsOf(typing([[PAPER, { qty: '2' }]]))).toEqual({
      [PAPER.issueLineId]: { qty: null, condition: true, reasonCode: true },
    });
    expect(errorsOf(typing([[PAPER, { qty: '2', condition: 'good' }]]))).toEqual({
      [PAPER.issueLineId]: { ...fine, reasonCode: true },
    });
    expect(errorsOf(typing([[PAPER, { qty: '2', reasonCode: 'surplus' }]]))).toEqual({
      [PAPER.issueLineId]: { ...fine, condition: true },
    });
    const worded = typing([[PAPER, { qty: '2', condition: 'damaged', reasonCode: 'other' }]]);
    expect(errorsOf(worded)).toEqual({});
  });

  it('is more than may come back, said with its number, and in words of their own where nothing may', () => {
    const shown = typing([
      [PAPER, { qty: '6', ...GOOD }],
      [PENS, { qty: '3', ...GOOD }],
    ]);
    expect(errorsOf(shown)).toEqual({
      [PAPER.issueLineId]: {
        ...fine,
        qty: { key: `${V}.lines.overReturnable`, place: null, left: 5 },
      },
    });
    const none = leftToComeBack(comesBack({ lines: [] }), null);
    expect(errorsOf(shown, { comes: none })[PAPER.issueLineId]?.qty).toEqual({
      key: `${V}.refusals.qtyNone`,
      place: null,
    });
    // Not known, or read before the last reading failed, it holds nothing: the server is asked.
    expect(errorsOf(shown, { comes: unknown })).toEqual({});
    expect(errorsOf(shown, { unread: true })).toEqual({});
  });

  it('is not a line that an edit does not send, though more came back than may now', () => {
    const fewer = leftToComeBack(
      comesBack({ lines: [comesBackLine({ ...PAPER, returnableQty: 1 })] }),
      DRAFT,
    );
    const noted = edited(opened, [], { notes: 'صباحًا' });
    expect(errorsOf(noted, { base: DRAFT, comes: fewer })).toEqual({});
    // Once one line is sent, all are judged.
    const sent = edited(opened, [[PENS, { notes: 'مغلقة' }]]);
    expect(errorsOf(sent, { base: DRAFT, comes: fewer })).toEqual({
      [PAPER.issueLineId]: {
        ...fine,
        qty: { key: `${V}.lines.overReturnable`, place: null, left: 1 },
      },
      [PENS.issueLineId]: { ...fine, qty: { key: `${V}.refusals.qtyNone`, place: null } },
    });
  });
});

describe('what a save sends', () => {
  it('a new return: its issue, who brought it, the notes that say something, and the cards typed on', () => {
    const shown = typing(
      [
        [PENS, { qty: ' ٢ ', condition: 'damaged', reasonCode: 'other', reason: ' جفّ الحبر ' }],
        [PENS, { notes: ' مفتوحة ' }],
        // Words typed before another reason was chosen are not sent with it.
        [TONER, { qty: '1', ...GOOD, reason: 'كلمات قديمة' }],
      ],
      { notes: ' صباحًا ', returner: { id: OTHER, label: 'منى سمير' } },
    );
    const body = stockReturnCreateBody(ISSUE, shown);
    expect(body).toEqual({
      stockIssueId: ISSUE,
      returnedByEmployeeId: OTHER,
      notes: 'صباحًا',
      lines: [
        {
          ...at(PENS),
          qty: 2,
          condition: 'damaged',
          reasonCode: 'other',
          reason: 'جفّ الحبر',
          notes: 'مفتوحة',
        },
        { ...at(TONER), qty: 1, condition: 'good', reasonCode: 'surplus' },
      ],
    });
    expect(CreateAdministrationStockReturnSchema.safeParse(body).success).toBe(true);
    expect(ids(sentStockReturnLines(shown))).toEqual(ids([PENS, TONER]));
    expect(stockReturnLineTyped(lineOf(shown, PAPER))).toBe(false);
  });

  it('an edit: nothing of an untouched draft, with lines or none', () => {
    for (const draft of [DRAFT, NO_LINES, stockReturnDraft({ notes: 'صباحًا' })]) {
      const form = stockReturnFormFrom(draft);
      expect(stockReturnChanges(form, draft)).toEqual({});
      const shown = { ...form, lines: stockReturnCards(form, LEFT, draft) };
      expect(stockReturnChanges(shown, draft)).toEqual({});
    }
    // Neither for a figure typed again, nor for words that no reason asks for, nor for the order the cards
    // stand in, nor for the same person picked again.
    const again = edited(
      opened,
      [
        [PAPER, { qty: '٢', reason: 'كلمات لا تُرسل' }],
        [PENS, { reason: ' جفّ الحبر ', notes: ' العلبة مفتوحة ' }],
      ],
      { returner: { id: TAKER, label: 'كتابة أخرى' } },
    );
    expect(stockReturnChanges({ ...again, lines: [...again.lines].reverse() }, DRAFT)).toEqual({});
  });

  it('an edit: what alone changed, notes emptied as null, and never the issue', () => {
    const noted = stockReturnDraft({ ...DRAFT, notes: 'صباحًا' });
    expect(stockReturnChanges({ ...opened, notes: ' مساءً ' }, DRAFT)).toEqual({ notes: 'مساءً' });
    expect(stockReturnChanges({ ...opened, notes: '  ' }, noted)).toEqual({ notes: null });
    const returner = { id: OTHER, label: 'منى سمير' };
    expect(stockReturnChanges({ ...opened, returner }, DRAFT)).toEqual({
      returnedByEmployeeId: OTHER,
    });
    const everything = edited(opened, [[PAPER, { qty: '4' }]], { notes: 'صباحًا', returner });
    const body = { ...stockReturnChanges(everything, DRAFT), version: DRAFT.version };
    expect(Object.keys(body).sort()).toEqual(['lines', 'notes', 'returnedByEmployeeId', 'version']);
    // The schema is strict: a body that named the issue would be refused.
    expect(UpdateAdministrationStockReturnSchema.safeParse(body).success).toBe(true);
  });

  it('an edit: every line once any differs', () => {
    const lines = [
      { ...at(PAPER), qty: 2, condition: 'good', reasonCode: 'surplus' },
      {
        ...at(PENS),
        qty: 1,
        condition: 'damaged',
        reasonCode: 'other',
        reason: 'جفّ الحبر',
        notes: 'العلبة مفتوحة',
      },
    ] as const;
    const sent = (changes: Changes) => stockReturnChanges(edited(opened, changes), DRAFT).lines;
    expect(sent([[PAPER, { qty: '4' }]])).toEqual([{ ...lines[0], qty: 4 }, lines[1]]);
    expect(sent([[PAPER, { condition: 'damaged' }]])).toEqual([
      { ...lines[0], condition: 'damaged' },
      lines[1],
    ]);
    expect(sent([[PAPER, { reasonCode: 'defective' }]])).toEqual([
      { ...lines[0], reasonCode: 'defective' },
      lines[1],
    ]);
    expect(sent([[PENS, { reason: 'انكسرت' }]])).toEqual([
      lines[0],
      { ...lines[1], reason: 'انكسرت' },
    ]);
    expect(sent([[TONER, { qty: '1', ...GOOD }]])).toEqual([
      ...lines,
      { ...at(TONER), qty: 1, ...GOOD },
    ]);
    // A card emptied comes off, whatever was chosen on it, and the last of them leaves a draft with no line.
    expect(sent([[PAPER, { qty: '' }]])).toEqual([lines[1]]);
    expect(
      sent([
        [PAPER, { qty: '' }],
        [PENS, { qty: '', notes: '' }],
      ]),
    ).toEqual([]);
  });
});

describe('a stale save, laid over the draft as it now is', () => {
  /** The draft as somebody else left it. */
  const there = (changes: Changes, over: Partial<StockReturnForm> = {}): StockReturnForm => {
    const form = edited(opened, changes, over);
    return { ...form, lines: form.lines.filter(stockReturnLineTyped) };
  };
  const said = (form: StockReturnForm) =>
    sentStockReturnLines(form).map((line) => [
      line.issueLineId,
      line.qty,
      line.condition,
      line.reasonCode,
      line.reason,
      line.notes,
    ]);
  const PAPER_WAS = [PAPER.issueLineId, '2', 'good', 'surplus', '', ''];
  const PENS_WAS = [PENS.issueLineId, '1', 'damaged', 'other', 'جفّ الحبر', 'العلبة مفتوحة'];
  const mona = { id: OTHER, label: 'منى سمير' };
  /** The other side took the boxes off. */
  const withoutPens = there([[PENS, { qty: '', notes: '' }]]);

  it('keeps what was typed here, and takes what was changed there, box by box', () => {
    const typed = edited(
      opened,
      [
        [PAPER, { qty: '4' }],
        [PENS, { condition: 'good' }],
      ],
      { notes: 'صباحًا' },
    );
    const now = there(
      [
        [PAPER, { condition: 'damaged', notes: 'مبتلة' }],
        [PENS, { qty: '3', reasonCode: 'defective', reason: '' }],
        [TONER, { qty: '1', ...GOOD }],
      ],
      { notes: 'مساءً', returner: mona },
    );
    const merged = rebaseStockReturn(opened, typed, now);
    expect([merged.returner, merged.notes]).toEqual([mona, 'صباحًا']);
    expect(said(merged)).toEqual([
      [PAPER.issueLineId, '4', 'damaged', 'surplus', '', 'مبتلة'],
      [PENS.issueLineId, '3', 'good', 'defective', '', 'العلبة مفتوحة'],
      [TONER.issueLineId, '1', 'good', 'surplus', '', ''],
    ]);
    expect(rebaseStockReturn(opened, opened, now)).toEqual(now);
    // Somebody named here stays, whoever was named there.
    const third = { id: oid('e3'), label: 'كريم عادل' };
    expect(rebaseStockReturn(opened, { ...opened, returner: third }, now).returner).toEqual(third);
  });

  it('takes no writing of the same thing for a change: what was changed there is not undone by it', () => {
    const typed = edited(
      opened,
      [
        [PAPER, { qty: '٠٢', reason: 'كلمات لا تُرسل' }],
        [PENS, { notes: ' العلبة مفتوحة ' }],
      ],
      { notes: ' ', returner: { id: TAKER, label: 'كتابة أخرى' } },
    );
    const now = there(
      [
        [PAPER, { qty: '3', reasonCode: 'issuedInError' }],
        [PENS, { notes: 'مغلقة' }],
      ],
      { notes: 'صباحًا', returner: mona },
    );
    const merged = rebaseStockReturn(opened, typed, now);
    expect([merged.returner, merged.notes, said(merged)]).toEqual([mona, 'صباحًا', said(now)]);
  });

  it('takes a reason with its words, as one', () => {
    const typed = edited(opened, [[PENS, { reason: 'انكسرت' }]]);
    const now = there([[PENS, { reasonCode: 'defective' }]]);
    expect(lineOf(rebaseStockReturn(opened, typed, now), PENS)).toMatchObject({
      reasonCode: 'other',
      reason: 'انكسرت',
    });
    expect(lineOf(rebaseStockReturn(opened, opened, now), PENS).reasonCode).toBe('defective');
  });

  it('keeps the card whole for a quantity changed here, on a line the other side took off', () => {
    expect(said(withoutPens)).toEqual([PAPER_WAS]);
    const typed = edited(opened, [[PENS, { qty: '3' }]]);
    expect(said(rebaseStockReturn(opened, typed, withoutPens))).toEqual([
      PAPER_WAS,
      [PENS.issueLineId, '3', 'damaged', 'other', 'جفّ الحبر', 'العلبة مفتوحة'],
    ]);
  });

  it('keeps its quantity for a condition or a reason changed here, on such a line', () => {
    for (const change of [
      { condition: 'good' },
      { reasonCode: 'defective' },
      { reason: 'انكسرت' },
    ] as const) {
      const typed = edited(opened, [[PENS, change]]);
      const merged = lineOf(rebaseStockReturn(opened, typed, withoutPens), PENS);
      expect(merged, JSON.stringify(change)).toMatchObject({
        qty: '1',
        notes: 'العلبة مفتوحة',
        ...change,
      });
    }
  });

  it('lets a line go that was taken off there and not touched here, and keeps off one emptied here', () => {
    const PAPER_NOW = [PAPER.issueLineId, '4', 'good', 'surplus', '', ''];
    const counted = edited(opened, [[PAPER, { qty: '4' }]]);
    expect(said(rebaseStockReturn(opened, counted, withoutPens))).toEqual([PAPER_NOW]);
    const emptied = edited(opened, [[PENS, { qty: '', notes: '' }]]);
    const now = there([[PAPER, { qty: '4' }]]);
    expect(said(rebaseStockReturn(opened, emptied, now))).toEqual([PAPER_NOW]);
    // Emptied here of its quantity alone, its notes were not touched: they go with it.
    const uncounted = edited(opened, [[PENS, { qty: '' }]]);
    expect(said(rebaseStockReturn(opened, uncounted, withoutPens))).toEqual([PAPER_WAS]);
  });

  it('takes the other side’s line whole over a card filled and emptied here: it says nothing of it', () => {
    const now = there([[TONER, { qty: '2', condition: 'damaged', reasonCode: 'defective' }]]);
    const emptied = edited(opened, [
      [TONER, { qty: '1', ...GOOD }],
      [TONER, { qty: '' }],
    ]);
    expect(said(rebaseStockReturn(opened, emptied, now))).toEqual(said(now));
  });

  it('keeps the card for notes changed there on a line emptied here, or here on one taken off there', () => {
    const emptied = edited(opened, [[PAPER, { qty: '' }]]);
    const noted = there([[PAPER, { notes: 'مبتلة' }]]);
    const theirs = rebaseStockReturn(opened, emptied, noted);
    expect(lineOf(theirs, PAPER)).toMatchObject({ qty: '', notes: 'مبتلة', ...GOOD });
    // It asks for its quantity: Save is held until somebody says how many.
    const errors = stockReturnErrors(theirs, { base: DRAFT, left, unread: false });
    expect(errors.get(PAPER.issueLineId)?.qty?.key).toBe(`${V}.errors.qty`);
    const mine = rebaseStockReturn(
      opened,
      edited(opened, [[PENS, { notes: 'مغلقة' }]]),
      withoutPens,
    );
    // Its condition and its reason are not asked for again.
    expect(lineOf(mine, PENS)).toMatchObject({
      qty: '',
      notes: 'مغلقة',
      condition: 'damaged',
      reasonCode: 'other',
      reason: 'جفّ الحبر',
    });
  });

  it('knows what any unanswered save of this reader’s stored, and keeps what was typed since', () => {
    const first = edited(opened, [[PAPER, { qty: '4', condition: 'damaged' }]], {
      notes: 'صباحًا',
      returner: mona,
    });
    const second = edited(opened, [[PAPER, { qty: '5' }]]);
    // Put back since: the returner, the notes, the quantity and the condition are as they were opened.
    const typed = edited(opened, []);
    const now: StockReturnForm = { ...first, lines: sentStockReturnLines(first) };
    const merged = rebaseStockReturn(opened, typed, now, [first, second]);
    expect([merged.returner, merged.notes]).toEqual([opened.returner, '']);
    expect(said(merged)).toEqual([PAPER_WAS, PENS_WAS]);
    // Told of the last alone, the merge would take the first for somebody else's.
    const mistaken = rebaseStockReturn(opened, typed, now, [second]);
    expect([mistaken.returner, mistaken.notes]).toEqual([mona, 'صباحًا']);
    expect(mistaken.lines[0]).toMatchObject({ qty: '4', condition: 'damaged' });
  });

  it('keeps a line put back since this reader’s own unanswered save took it off', () => {
    const without = edited(opened, [[PENS, { qty: '', notes: '' }]]);
    const now = { ...opened, lines: sentStockReturnLines(without) };
    const merged = rebaseStockReturn(opened, opened, now, [without]);
    expect(said(merged)).toEqual([PAPER_WAS, PENS_WAS]);
    expect(said(rebaseStockReturn(opened, opened, now))).toEqual([PAPER_WAS]);
  });
});

describe('whether a refusal still stands', () => {
  /** Two of the three cards were sent, so the second of the body is the third on screen. */
  const shown = typing([
    [PAPER, { qty: '5', ...GOOD }],
    [TONER, { qty: '6', ...GOOD }],
  ]);
  const sent = sentStockReturnLines(shown);
  const over = { place: { line: 1, part: 'qty' as const } };
  const own = { place: { line: 1, part: 'issueLineId' as const } };
  const stands = (now: StockReturnForm) => stockReturnRefusalStands(sent, now);

  it('of a quantity, until that changes, on the line that was sent and not the card of its number', () => {
    expect(stands(shown)(over)).toBe(true);
    // The card second on screen is the boxes', and says nothing of it.
    expect(stands(edited(shown, [[PENS, { qty: '9' }]], {}, null))(over)).toBe(true);
    expect(stands(edited(shown, [[TONER, { qty: '5' }]], {}, null))(over)).toBe(false);
    expect(stands(edited(shown, [[TONER, { qty: '٦' }]], {}, null))(over)).toBe(true);
  });

  it('of the line itself, until its card is empty', () => {
    expect(stands(edited(shown, [[TONER, { qty: '5' }]], {}, null))(own)).toBe(true);
    expect(stands(edited(shown, [[TONER, { qty: '' }]], {}, null))(own)).toBe(false);
    expect(stands(shown)({ place: { line: 7, part: 'issueLineId' } })).toBe(false);
  });

  it('of the issue or of the store, always', () => {
    expect(stands(typing([]))({ place: null })).toBe(true);
  });
});
