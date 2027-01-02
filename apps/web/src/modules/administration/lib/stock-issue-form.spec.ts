// A stock issue's editor state and what it sends (P6 plan §4.1, §6.6, §9.4; P6.W3b), against the contracts'
// own schemas: a new issue that opens filled, with what is left and there; the request's lines as its cards;
// what is left to issue, and what the store holds, each of which may not be known; what holds Save, which the
// stock never does; an edit that sends only what changed and never the request; a stale save rebased on the
// draft as it now is, line by line; and a refusal found by the line that was sent.
import { describe, expect, it } from 'vitest';
import {
  CreateAdministrationStockIssueSchema,
  UpdateAdministrationStockIssueSchema,
  type AdministrationIssuableLinesDto,
  type AdministrationStockIssueDetailDto,
} from '@ecms/contracts';
import { pickerLabel } from '../components/EmployeePicker';
import { issuableLine, issuableLines, issueDraft, issueLine } from '../stock-issue-fixtures';
import {
  issueCards,
  issueChanges,
  issueCreateBody,
  issueErrors,
  issueFormFrom,
  issueLineTyped,
  issueRefusalStands,
  leftToIssueOf,
  newIssueForm,
  onHandOf,
  overIssuable,
  rebaseIssue,
  sentIssueLines,
  shortCards,
  withIssueLine,
  type IssueForm,
  type IssueLineChange,
  type IssueLineForm,
  type LeftToIssue,
} from './stock-issue-form';

const V = 'administration.stockIssues';
/** The words every stock document marks a shortage with. */
const SHORT = 'administration.stockAdjustments.lines.short';

/** An id as the contracts take one, told apart by its last two characters. */
const oid = (last: string): string => `65${'0'.repeat(20)}${last}`;

const REQUEST = oid('f1');
const ASKER = oid('e1');
const OTHER = oid('e2');
const PAPER = { mrLineId: oid('a1'), itemId: oid('b1') };
const PENS = {
  mrLineId: oid('a2'),
  itemId: oid('b2'),
  itemCode: 'ITM-00002',
  itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
  unitName: { ar: 'علبة', en: 'Box' },
};
const TONER = {
  mrLineId: oid('a3'),
  itemId: oid('b3'),
  itemCode: 'ITM-00003',
  itemName: { ar: 'حبر طابعة', en: 'Toner' },
  unitName: null,
};

/** What the request has left: 5 reams of 40 there, 10 boxes of 4, and 2 toners of none. */
const LEFT = issuableLines({
  materialRequestId: REQUEST,
  requester: { employeeId: ASKER, name: 'سمير عادل' },
  lines: [
    issuableLine(PAPER),
    issuableLine({ ...PENS, leftQty: 10, onHandQty: 4 }),
    issuableLine({ ...TONER, leftQty: 2, onHandQty: 0 }),
  ],
});
/** Three reams, and two boxes with a note. */
const DRAFT = issueDraft({
  materialRequestId: REQUEST,
  recipientEmployeeId: ASKER,
  notes: null,
  lines: [
    issueLine(PAPER),
    issueLine({
      ...PENS,
      lineId: 'il-2',
      qty: 2,
      notes: 'للدور الثاني',
      leftQty: 10,
      onHandQty: 4,
    }),
  ],
});
const NO_LINES = issueDraft({ ...DRAFT, lines: [] });
const NEW = newIssueForm(LEFT);
/** A new issue whose boxes were all emptied. */
const BARE: IssueForm = { ...NEW, lines: NEW.lines.map((line) => ({ ...line, qty: '' })) };
const opened = issueFormFrom(DRAFT);

type Reading = AdministrationIssuableLinesDto | null;
type Detail = AdministrationStockIssueDetailDto;
type Changes = readonly (readonly [{ mrLineId: string }, IssueLineChange])[];

const lineOf = (
  { lines }: { lines: readonly IssueLineForm[] },
  { mrLineId }: { mrLineId: string },
): IssueLineForm => {
  const found = lines.find((line) => line.mrLineId === mrLineId);
  if (found === undefined) throw new Error(`no line ${mrLineId}`);
  return found;
};
/** A form with these keys typed on its cards, as it stands on screen. */
const edited = (
  from: IssueForm,
  changes: Changes,
  over: Partial<IssueForm> = {},
  base: Detail | null = DRAFT,
  reading: Reading = LEFT,
): IssueForm => {
  const held = changes.reduce(
    (form, [at, change]) =>
      withIssueLine(form, lineOf({ lines: issueCards(form, reading, base) }, at), change),
    { ...from, ...over },
  );
  return { ...held, lines: issueCards(held, reading, base) };
};
/** A new issue emptied first, with these keys typed on its three cards. */
const typing = (changes: Changes, over: Partial<IssueForm> = {}): IssueForm =>
  edited(BARE, changes, over, null);
const left: LeftToIssue = leftToIssueOf(LEFT, null);
const unknown: LeftToIssue = () => null;
const ids = (lines: readonly { mrLineId: string }[]): string[] =>
  lines.map(({ mrLineId }) => mrLineId);
const at = (line: { mrLineId: string }): { mrLineId: string } => ({ mrLineId: line.mrLineId });
const quantities = (form: IssueForm): string[] => form.lines.map(({ qty }) => qty);

describe('the form an issue opens with', () => {
  it('a new one: whoever asked takes it, and nobody where the server names none', () => {
    expect(NEW).toMatchObject({ recipient: { id: ASKER, label: 'سمير عادل' }, notes: '' });
    const nobody = newIssueForm({ ...LEFT, requester: null });
    expect(nobody.recipient).toEqual({ id: '', label: '' });
    expect(quantities(nobody)).toEqual(quantities(NEW));
  });

  it('a new one: each quantity is what is left where the store has it, else what the store has', () => {
    expect(quantities(NEW)).toEqual(['5', '4', '']);
    // Nothing there is no line of the issue: its box is empty, and it is not sent.
    expect(ids(sentIssueLines(NEW))).toEqual(ids([PAPER, PENS]));
    expect(NEW.lines.map(({ notes }) => notes)).toEqual(['', '', '']);
    expect(NEW.lines[1]).toMatchObject(PENS);
  });

  it('a new one: two lines of one item never start with more than the store holds of it', () => {
    const starts = (onHandQty: number): string[] =>
      quantities(
        newIssueForm({
          requester: null,
          lines: [PAPER, PENS, TONER].map(({ mrLineId }) =>
            issuableLine({ mrLineId, itemId: PAPER.itemId, leftQty: 5, onHandQty }),
          ),
        }),
      );
    expect(starts(40)).toEqual(['5', '5', '5']);
    expect(starts(8)).toEqual(['5', '3', '']);
    expect(starts(0)).toEqual(['', '', '']);
  });

  it('a stored draft: its own quantities and notes, and its recipient as their chip names them', () => {
    expect(opened).toMatchObject({
      notes: '',
      lines: [
        { ...PAPER, qty: '3', notes: '' },
        { ...PENS, qty: '2', notes: 'للدور الثاني' },
      ],
    });
    expect(issueFormFrom(issueDraft({ notes: 'صباحًا' })).notes).toBe('صباحًا');
    // Picked again in the box, the same person reads the same.
    expect(opened.recipient).toEqual({
      id: ASKER,
      label: pickerLabel({ fullNameAr: 'سمير عادل', code: '9910052' }),
    });
    const noCode = issueDraft({ recipient: { ...DRAFT.recipient, employeeCode: null } });
    expect(issueFormFrom(noCode).recipient.label).toBe('سمير عادل');
  });
});

describe('the cards', () => {
  it('are what is left, in the order sent: on a draft its own quantities, and the others empty', () => {
    expect(ids(issueCards(NEW, LEFT, null))).toEqual(ids([PAPER, PENS, TONER]));
    const cards = issueCards(opened, LEFT, DRAFT);
    expect(ids(cards)).toEqual(ids([PAPER, PENS, TONER]));
    expect(cards.map(({ qty, notes }) => [qty, notes])).toEqual([
      ['3', ''],
      ['2', 'للدور الثاني'],
      // A draft is not filled in: what its writer left out stays out.
      ['', ''],
    ]);
  });

  it('add what the draft holds of lines with nothing left, then what was typed on a line that went', () => {
    const onlyToner = issuableLines({ lines: [issuableLine({ ...TONER, leftQty: 2 })] });
    expect(ids(issueCards(opened, onlyToner, DRAFT))).toEqual(ids([TONER, PAPER, PENS]));
    expect(ids(issueCards(opened, null, DRAFT))).toEqual(ids([PAPER, PENS]));
    // Typed on, a card stands though no reading lists its line and no draft holds it.
    const typed = typing([[PENS, { qty: '2' }]]);
    expect(ids(issueCards(typed, onlyToner, null))).toEqual(ids([TONER, PENS]));
    for (const change of [{ qty: '' }, { qty: '  ' }]) {
      const emptied = withIssueLine(typed, lineOf(typed, PENS), change);
      expect(ids(issueCards(emptied, onlyToner, null)), JSON.stringify(change)).toEqual(
        ids([TONER]),
      );
    }
    const noted = withIssueLine(typed, lineOf(typed, PENS), { qty: '', notes: 'كرتونة' });
    expect(ids(issueCards(noted, onlyToner, null))).toEqual(ids([TONER, PENS]));
  });

  it('keep what was typed on one from the others, and what a later reading says moves none of it', () => {
    const form = typing([
      [PAPER, { qty: '5' }],
      [TONER, { notes: 'عند الوصول' }],
    ]);
    expect(form.lines.map(({ qty, notes }) => [qty, notes])).toEqual([
      ['5', ''],
      ['', ''],
      ['', 'عند الوصول'],
    ]);
    const fewer = issuableLines({ lines: [issuableLine({ ...PAPER, leftQty: 1, onHandQty: 1 })] });
    expect(lineOf({ lines: issueCards(form, fewer, null) }, PAPER).qty).toBe('5');
  });
});

describe('what is left to issue of a line', () => {
  it('is the newest reading’s figure, on a draft too, and nothing of a line it lists no more', () => {
    const fewer = issuableLines({ lines: [issuableLine({ ...PAPER, leftQty: 2 })] });
    const now = leftToIssueOf(fewer, DRAFT);
    expect(now(PAPER)).toBe(2);
    // The record said 10 when it was read; the reading lists every line that has some left.
    expect(now(PENS)).toBe(0);
    expect(leftToIssueOf(issuableLines({ lines: [] }), null)(PAPER)).toBe(0);
  });

  it('is the record’s where no reading was ever answered, and else not known: never 0', () => {
    expect(leftToIssueOf(null, DRAFT)(PENS)).toBe(10);
    expect(leftToIssueOf(null, DRAFT)(TONER)).toBeNull();
    expect(leftToIssueOf(null, null)(PAPER)).toBeNull();
  });

  it('is overdrawn by a whole quantity above it alone, and by none where it is not known', () => {
    const typed = (qty: string): IssueLineForm => lineOf(typing([[PAPER, { qty }]]), PAPER);
    expect(overIssuable(typed('6'), 5)).toBe(true);
    expect(overIssuable(typed('٦'), 5)).toBe(true);
    for (const qty of ['5', '', 'x', '5.5', '1000001']) {
      expect(overIssuable(typed(qty), 5), qty).toBe(false);
    }
    expect(overIssuable(typed('1'), 0)).toBe(true);
    expect(overIssuable(typed('6'), null)).toBe(false);
  });
});

describe('what the store holds', () => {
  it('is the newest reading’s, then the record’s of an item it lists no more, and else not known', () => {
    const fewer = issuableLines({ lines: [issuableLine({ ...PAPER, onHandQty: 7 })] });
    const there = onHandOf(fewer, DRAFT);
    expect(there(PAPER.itemId)).toBe(7);
    expect(there(PENS.itemId)).toBe(4);
    expect(there(TONER.itemId)).toBeUndefined();
    expect(onHandOf(null, DRAFT)(PAPER.itemId)).toBe(40);
    expect(onHandOf(LEFT, null)(TONER.itemId)).toBe(0);
    // Whoever may not edit the draft is told of none.
    const untold = issueDraft({ lines: [issueLine({ ...PAPER, onHandQty: null })] });
    expect(onHandOf(null, untold)(PAPER.itemId)).toBeUndefined();
  });

  it('marks the cards it cannot meet, each in its turn, and refuses none of them', () => {
    const onHand = onHandOf(LEFT, null);
    const shown = typing([
      [PAPER, { qty: '5' }],
      [PENS, { qty: '5' }],
      [TONER, { qty: '1' }],
    ]);
    const marks = shortCards(shown.lines, onHand);
    expect([...marks]).toEqual([
      [PENS.mrLineId, { key: SHORT, qty: 4 }],
      [TONER.mrLineId, { key: `${SHORT}None` }],
    ]);
    expect(issueErrors(shown, { base: null, left, unread: false }).size).toBe(0);
    // One item on two lines: the second gets what the first leaves.
    const twice = [PAPER, PENS].map(({ mrLineId }) => ({
      ...lineOf(shown, PAPER),
      mrLineId,
      qty: '25',
    }));
    expect([...shortCards(twice, onHand)]).toEqual([[PENS.mrLineId, { key: SHORT, qty: 15 }]]);
    // An empty box takes nothing, and a stock that is not known marks nothing.
    expect(shortCards(typing([[PENS, { qty: '' }]]).lines, onHand).size).toBe(0);
    expect(shortCards(shown.lines, () => undefined).size).toBe(0);
  });
});

describe('what holds Save', () => {
  const errorsOf = (
    shown: IssueForm,
    {
      base = null,
      toIssue = left,
      unread = false,
    }: { base?: Detail | null; toIssue?: LeftToIssue; unread?: boolean } = {},
  ) => Object.fromEntries(issueErrors(shown, { base, left: toIssue, unread }));
  const wrongQty = { key: `${V}.errors.qty`, place: null };

  it('is nothing of a new issue as it opens, nor of one with no line at all', () => {
    expect(errorsOf(NEW)).toEqual({});
    expect(errorsOf(typing([]))).toEqual({});
    for (const form of [NEW, typing([])]) {
      const body = issueCreateBody(REQUEST, form);
      expect(CreateAdministrationStockIssueSchema.safeParse(body).success).toBe(true);
    }
  });

  it('is a card typed on without a whole quantity, from 1 to a million', () => {
    for (const qty of ['0', '-1', '2.5', 'x', '1000001']) {
      const errors = errorsOf(typing([[PAPER, { qty }]]), { toIssue: unknown });
      expect(errors, qty).toEqual({ [PAPER.mrLineId]: wrongQty });
    }
    for (const qty of ['1', '1000000', '٥٠']) {
      expect(errorsOf(typing([[PAPER, { qty }]]), { toIssue: unknown }), qty).toEqual({});
    }
    // Its note alone says that something goes out of it.
    expect(errorsOf(typing([[PAPER, { notes: 'عند الوصول' }]]))).toEqual({
      [PAPER.mrLineId]: wrongQty,
    });
  });

  it('is more than is left, said with its number, and in words of their own where nothing is', () => {
    const shown = typing([
      [PAPER, { qty: '6' }],
      [PENS, { qty: '10' }],
    ]);
    expect(errorsOf(shown)).toEqual({
      [PAPER.mrLineId]: { key: `${V}.lines.overLeft`, place: null, left: 5 },
    });
    const none = leftToIssueOf(issuableLines({ lines: [] }), null);
    expect(errorsOf(shown, { toIssue: none })[PAPER.mrLineId]).toEqual({
      key: `${V}.lines.leftNone`,
      place: null,
    });
    // Not known, or read before the last reading failed, it holds nothing: the server is asked.
    expect(errorsOf(shown, { toIssue: unknown })).toEqual({});
    expect(errorsOf(shown, { unread: true })).toEqual({});
  });

  it('is not a line that an edit does not send, though more goes out than is left now', () => {
    const fewer = leftToIssueOf(
      issuableLines({ lines: [issuableLine({ ...PAPER, leftQty: 2 })] }),
      DRAFT,
    );
    const noted = edited(opened, [], { notes: 'صباحًا' });
    expect(errorsOf(noted, { base: DRAFT, toIssue: fewer })).toEqual({});
    // Once one line is sent, all are judged.
    const sent = edited(opened, [[PENS, { notes: 'للدور الثالث' }]]);
    expect(errorsOf(sent, { base: DRAFT, toIssue: fewer })).toEqual({
      [PAPER.mrLineId]: { key: `${V}.lines.overLeft`, place: null, left: 2 },
      [PENS.mrLineId]: { key: `${V}.lines.leftNone`, place: null },
    });
  });
});

describe('what a save sends', () => {
  it('a new issue: its request, who takes it, the notes that say something, and the cards typed on', () => {
    const shown = typing(
      [
        [PENS, { qty: ' ٢ ', notes: ' علبتان ' }],
        [TONER, { qty: '1' }],
      ],
      { notes: ' صباحًا ', recipient: { id: OTHER, label: 'منى سمير' } },
    );
    const body = issueCreateBody(REQUEST, shown);
    expect(body).toEqual({
      materialRequestId: REQUEST,
      recipientEmployeeId: OTHER,
      notes: 'صباحًا',
      lines: [
        { ...at(PENS), qty: 2, notes: 'علبتان' },
        { ...at(TONER), qty: 1 },
      ],
    });
    expect(CreateAdministrationStockIssueSchema.safeParse(body).success).toBe(true);
    expect(ids(sentIssueLines(shown))).toEqual(ids([PENS, TONER]));
    expect(issueLineTyped(lineOf(shown, PAPER))).toBe(false);
  });

  it('an edit: nothing of an untouched draft, with lines or none', () => {
    for (const draft of [DRAFT, NO_LINES, issueDraft({ notes: 'صباحًا' })]) {
      const form = issueFormFrom(draft);
      expect(issueChanges(form, draft)).toEqual({});
      expect(issueChanges({ ...form, lines: issueCards(form, LEFT, draft) }, draft)).toEqual({});
    }
    // Neither for a figure typed again, nor for the order the cards stand in, nor for the same person
    // picked again.
    const again = edited(
      opened,
      [
        [PAPER, { qty: '٣' }],
        [PENS, { notes: ' للدور الثاني ' }],
      ],
      { recipient: { id: ASKER, label: 'كتابة أخرى' } },
    );
    expect(issueChanges({ ...again, lines: [...again.lines].reverse() }, DRAFT)).toEqual({});
  });

  it('an edit: what alone changed, notes emptied as null, and never the request', () => {
    const noted = issueDraft({ ...DRAFT, notes: 'صباحًا' });
    expect(issueChanges({ ...opened, notes: ' مساءً ' }, DRAFT)).toEqual({ notes: 'مساءً' });
    expect(issueChanges({ ...opened, notes: '  ' }, noted)).toEqual({ notes: null });
    const recipient = { id: OTHER, label: 'منى سمير' };
    expect(issueChanges({ ...opened, recipient }, DRAFT)).toEqual({ recipientEmployeeId: OTHER });
    const everything = edited(opened, [[PAPER, { qty: '4' }]], { notes: 'صباحًا', recipient });
    const body = { ...issueChanges(everything, DRAFT), version: DRAFT.version };
    expect(Object.keys(body).sort()).toEqual(['lines', 'notes', 'recipientEmployeeId', 'version']);
    // The schema is strict: a body that named the request would be refused.
    expect(UpdateAdministrationStockIssueSchema.safeParse(body).success).toBe(true);
  });

  it('an edit: every line once any differs', () => {
    const lines = [
      { ...at(PAPER), qty: 3 },
      { ...at(PENS), qty: 2, notes: 'للدور الثاني' },
    ] as const;
    const sent = (changes: Changes) => issueChanges(edited(opened, changes), DRAFT).lines;
    expect(sent([[PAPER, { qty: '4' }]])).toEqual([{ ...lines[0], qty: 4 }, lines[1]]);
    expect(sent([[PENS, { notes: '' }]])).toEqual([lines[0], { ...at(PENS), qty: 2 }]);
    expect(sent([[TONER, { qty: '1' }]])).toEqual([...lines, { ...at(TONER), qty: 1 }]);
    // A card emptied comes off, and the last of them leaves a draft with no line.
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
  const there = (changes: Changes, over: Partial<IssueForm> = {}): IssueForm => {
    const form = edited(opened, changes, over);
    return { ...form, lines: form.lines.filter(issueLineTyped) };
  };
  const said = (form: IssueForm) =>
    sentIssueLines(form).map(({ mrLineId, qty, notes }) => [mrLineId, qty, notes]);
  const PAPER_WAS = [PAPER.mrLineId, '3', ''];
  const PENS_WAS = [PENS.mrLineId, '2', 'للدور الثاني'];
  const mona = { id: OTHER, label: 'منى سمير' };

  it('keeps what was typed here, and takes what was changed there, box by box', () => {
    const typed = edited(
      opened,
      [
        [PAPER, { qty: '4' }],
        [PENS, { notes: 'للدور الثالث' }],
      ],
      { notes: 'صباحًا' },
    );
    const now = there(
      [
        [PAPER, { notes: 'مقاس A3' }],
        [PENS, { qty: '1' }],
        [TONER, { qty: '1' }],
      ],
      { notes: 'مساءً', recipient: mona },
    );
    const merged = rebaseIssue(opened, typed, now);
    expect([merged.recipient, merged.notes]).toEqual([mona, 'صباحًا']);
    expect(said(merged)).toEqual([
      [PAPER.mrLineId, '4', 'مقاس A3'],
      [PENS.mrLineId, '1', 'للدور الثالث'],
      [TONER.mrLineId, '1', ''],
    ]);
    expect(rebaseIssue(opened, opened, now)).toEqual(now);
    // Somebody named here stays, whoever was named there.
    const third = { id: oid('e3'), label: 'كريم عادل' };
    expect(rebaseIssue(opened, { ...opened, recipient: third }, now).recipient).toEqual(third);
  });

  it('takes no writing of the same thing for a change: what was changed there is not undone by it', () => {
    const typed = edited(
      opened,
      [
        [PAPER, { qty: '٠٣' }],
        [PENS, { notes: ' للدور الثاني ' }],
      ],
      { notes: ' ', recipient: { id: ASKER, label: 'كتابة أخرى' } },
    );
    const now = there(
      [
        [PAPER, { qty: '4' }],
        [PENS, { notes: 'للدور الثالث' }],
      ],
      { notes: 'صباحًا', recipient: mona },
    );
    const merged = rebaseIssue(opened, typed, now);
    expect([merged.recipient, merged.notes, said(merged)]).toEqual([mona, 'صباحًا', said(now)]);
  });

  it('keeps the card whole for a quantity changed here, on a line the other side took off', () => {
    const typed = edited(opened, [[PENS, { qty: '4' }]]);
    const now = there([[PENS, { qty: '', notes: '' }]]);
    expect(said(now)).toEqual([PAPER_WAS]);
    expect(said(rebaseIssue(opened, typed, now))).toEqual([
      PAPER_WAS,
      [PENS.mrLineId, '4', 'للدور الثاني'],
    ]);
  });

  it('lets a line go that was taken off there and not touched here, and keeps off one emptied here', () => {
    const now = there([[PENS, { qty: '', notes: '' }]]);
    expect(said(rebaseIssue(opened, edited(opened, [[PAPER, { qty: '4' }]]), now))).toEqual([
      [PAPER.mrLineId, '4', ''],
    ]);
    const emptied = edited(opened, [[PENS, { qty: '', notes: '' }]]);
    expect(said(rebaseIssue(opened, emptied, there([[PAPER, { qty: '4' }]])))).toEqual([
      [PAPER.mrLineId, '4', ''],
    ]);
    // Emptied here of its quantity alone, its notes were not touched: they go with it.
    const uncounted = edited(opened, [[PENS, { qty: '' }]]);
    expect(said(rebaseIssue(opened, uncounted, now))).toEqual([PAPER_WAS]);
  });

  it('keeps the card for notes changed there on a line emptied here, or here on one taken off there', () => {
    const emptied = edited(opened, [[PAPER, { qty: '' }]]);
    const noted = there([[PAPER, { notes: 'مقاس A3' }]]);
    const theirs = rebaseIssue(opened, emptied, noted);
    expect(lineOf(theirs, PAPER)).toMatchObject({ qty: '', notes: 'مقاس A3' });
    // It asks for its quantity: Save is held until somebody says how many.
    const errors = issueErrors(theirs, { base: DRAFT, left, unread: false });
    expect(errors.get(PAPER.mrLineId)?.key).toBe(`${V}.errors.qty`);
    const mine = rebaseIssue(
      opened,
      edited(opened, [[PENS, { notes: 'للدور الثالث' }]]),
      there([[PENS, { qty: '', notes: '' }]]),
    );
    expect(lineOf(mine, PENS)).toMatchObject({ qty: '', notes: 'للدور الثالث' });
  });

  it('knows what any unanswered save of this reader’s stored, and keeps what was typed since', () => {
    const first = edited(opened, [[PAPER, { qty: '4' }]], { notes: 'صباحًا', recipient: mona });
    const second = edited(opened, [[PAPER, { qty: '5' }]]);
    // Put back since: the recipient, the notes and the quantity are as they were opened.
    const typed = edited(opened, []);
    const now: IssueForm = { ...first, lines: sentIssueLines(first) };
    const merged = rebaseIssue(opened, typed, now, [first, second]);
    expect([merged.recipient, merged.notes]).toEqual([opened.recipient, '']);
    expect(said(merged)).toEqual([PAPER_WAS, PENS_WAS]);
    // Told of the last alone, the merge would take the first for somebody else's.
    const mistaken = rebaseIssue(opened, typed, now, [second]);
    expect([mistaken.recipient, mistaken.notes, mistaken.lines[0]?.qty]).toEqual([
      mona,
      'صباحًا',
      '4',
    ]);
  });

  it('keeps a line put back since this reader’s own unanswered save took it off', () => {
    const without = edited(opened, [[PENS, { qty: '', notes: '' }]]);
    const now = { ...opened, lines: sentIssueLines(without) };
    expect(said(rebaseIssue(opened, opened, now, [without]))).toEqual([PAPER_WAS, PENS_WAS]);
    expect(said(rebaseIssue(opened, opened, now))).toEqual([PAPER_WAS]);
  });
});

describe('whether a refusal still stands', () => {
  /** Two of the three cards were sent, so the second of the body is the third on screen. */
  const shown = typing([
    [PAPER, { qty: '5' }],
    [TONER, { qty: '6' }],
  ]);
  const sent = { recipientId: shown.recipient.id, lines: sentIssueLines(shown) };
  const over = { place: { line: 1, part: 'qty' as const } };
  const own = { place: { line: 1, part: 'mrLineId' as const } };
  const stands = (now: IssueForm) => issueRefusalStands(sent, now);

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
    expect(stands(shown)({ place: { line: 7, part: 'mrLineId' } })).toBe(false);
  });

  it('of the recipient, until somebody else is named, and of the request always', () => {
    const recipient = { place: { recipient: true as const } };
    expect(stands(shown)(recipient)).toBe(true);
    const named = { ...shown, recipient: { id: OTHER, label: 'منى سمير' } };
    expect(stands(named)(recipient)).toBe(false);
    expect(stands(named)({ place: null })).toBe(true);
  });
});
