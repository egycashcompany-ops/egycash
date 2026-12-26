// A stock adjustment's editor state and what it sends (P5 plan §4.2, §6.7, §9.4; P5.W1c), against the
// contracts' own schemas: the kind chosen first, which keeps or clears the reason; the words of a reason
// sent with `other` alone and never blank; a quantity that stands in the unit it was written in, and is
// asked for again in any other; a create with no line yet; an edit that sends only what changed and never
// the store; a stale save rebased on the draft as it now is, its lines merged one by one with the kind and
// its reason as one value; a refusal found by its line and not by its number; and the lines the store
// cannot meet, marked by the rule the posting keeps.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_STOCK_ADJUSTMENT_KINDS,
  ADMINISTRATION_STOCK_ADJUSTMENT_REASONS,
  CreateAdministrationStockAdjustmentSchema,
  UpdateAdministrationStockAdjustmentSchema,
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationStockAdjustmentLineDto,
} from '@ecms/contracts';
import { item } from '../screen-fixtures';
import { STORE, adjustmentDraft, lineIn, lineOut, lineWriteOff } from '../stock-fixtures';
import { MAX_LINES } from './purchase-request-form';
import {
  adjustmentChanges,
  adjustmentCreateBody,
  adjustmentFormFrom,
  adjustmentLineRequired,
  adjustmentRefusalStands,
  itemChange,
  newAdjustmentLine,
  rebaseAdjustmentAfterStale,
  sentLine,
  shortAdjustmentLines,
  withKind,
  type AdjustmentForm,
  type AdjustmentLineForm,
} from './stock-adjustment-form';

/** An id as the contracts take one, told apart by its last two characters. */
const oid = (last: string): string => `65${'0'.repeat(20)}${last}`;

const CAIRO = { ...STORE, warehouseId: oid('e1') };
const PAPER = { ...lineIn, lineId: oid('a1'), itemId: oid('b1'), unitId: oid('d1') };
const PENS = { ...lineOut, lineId: oid('a2'), itemId: oid('b2'), unitId: oid('d2') };
const TONER = { ...lineWriteOff, lineId: oid('a3'), itemId: oid('b3'), unitId: oid('d3') };
/** The carton, which an item of any of the three may be counted in since. */
const CARTON = { unitId: oid('d9'), unitName: { ar: 'كرتونة', en: 'Carton' } };
const DRAFT: AdministrationStockAdjustmentDetailDto = adjustmentDraft({
  warehouse: CAIRO,
  notes: null,
  lines: [PAPER, PENS],
});
const opened = adjustmentFormFrom(DRAFT);
const [paper, pens] = [opened.lines[0]!, opened.lines[1]!];
/** A line added here, whole but for what a case says of it. */
const added = (n: number, over: Partial<AdjustmentLineForm> = {}): AdjustmentLineForm => ({
  ...newAdjustmentLine(n),
  kind: 'adjustmentOut',
  itemId: oid('b8'),
  unitId: oid('d2'),
  qty: '4',
  reasonCode: 'issuedOnPaper',
  ...over,
});
const createTaken = (body: unknown): boolean =>
  CreateAdministrationStockAdjustmentSchema.safeParse(body).success;
const editTaken = (changes: object): boolean =>
  UpdateAdministrationStockAdjustmentSchema.safeParse({ ...changes, version: 3 }).success;

describe('the form an adjustment opens with', () => {
  it('is empty for a new one, and holds the draft as it is for an edit — each line by its id', () => {
    expect(adjustmentFormFrom(null)).toEqual({ store: null, notes: '', lines: [] });
    expect(opened).toMatchObject({ store: CAIRO, notes: '' });
    expect(paper).toEqual({
      key: PAPER.lineId,
      lineId: PAPER.lineId,
      kind: 'adjustmentIn',
      itemId: PAPER.itemId,
      itemCode: PAPER.itemCode,
      itemName: PAPER.itemName,
      unitId: PAPER.unitId,
      unitName: PAPER.unitName,
      qty: '5',
      was: null,
      reasonCode: 'samples',
      reason: '',
      notes: '',
    });
    expect(pens).toMatchObject({
      key: PENS.lineId,
      reasonCode: 'other',
      reason: PENS.reason,
      notes: PENS.notes,
    });
    expect(adjustmentFormFrom(adjustmentDraft({ notes: 'جرد' })).notes).toBe('جرد');
    // Opened and left alone, it is no change.
    expect(adjustmentChanges(adjustmentFormFrom(DRAFT), DRAFT)).toEqual({});
  });

  it('keys each added line apart, with no id, so the server makes it new, and chooses no kind for it', () => {
    expect(newAdjustmentLine(1).key).not.toBe(newAdjustmentLine(2).key);
    expect(newAdjustmentLine(1)).toMatchObject({ lineId: null, kind: '', itemId: '', qty: '' });
  });
});

describe('a line’s kind', () => {
  it('keeps the reason that the new kind takes too, and clears any other', () => {
    const wrong = { ...paper, reasonCode: 'entryCorrection' as const };
    expect(withKind(wrong, 'adjustmentOut')).toEqual({ ...wrong, kind: 'adjustmentOut' });
    expect(withKind(wrong, 'writeOff')).toEqual({ ...wrong, kind: 'writeOff', reasonCode: '' });
    expect(withKind(paper, 'adjustmentOut').reasonCode).toBe('');
    // Every kind takes `other`, whose words stay with it.
    for (const kind of ADMINISTRATION_STOCK_ADJUSTMENT_KINDS) {
      expect(withKind(pens, kind)).toEqual({ ...pens, kind });
    }
    // Chosen back to none, no reason fits.
    expect(withKind(pens, '')).toEqual({ ...pens, kind: '', reasonCode: '' });
  });

  it('is asked for with the item, a whole quantity from 1 to 1,000,000 and the reason', () => {
    const none = { kind: false, item: false, qty: false, reasonCode: false };
    const all = { kind: true, item: true, qty: true, reasonCode: true };
    expect(adjustmentLineRequired(newAdjustmentLine(1))).toEqual(none);
    expect(adjustmentLineRequired(added(1))).toEqual(all);
    for (const qty of ['1', '1000000', ' 7 ']) {
      expect(adjustmentLineRequired(added(1, { qty })).qty, qty).toBe(true);
    }
    for (const qty of ['0', '1000001', '1.5', '-2', '٣']) {
      expect(adjustmentLineRequired(added(1, { qty })).qty, qty).toBe(false);
    }
    // The words of `other` are the submission's to ask, so a draft is saved without them.
    expect(adjustmentLineRequired(added(1, { reasonCode: 'other', reason: '' }))).toEqual(all);
  });
});

describe('the unit a quantity is written in', () => {
  const recounted = adjustmentDraft({ warehouse: CAIRO, lines: [{ ...PAPER, unitNow: CARTON }] });
  const [line] = adjustmentFormFrom(recounted).lines;
  const box = item({ id: oid('b9'), ...CARTON });

  it('that is no longer its item’s leaves the box empty, says what it was, and is asked for anew', () => {
    expect(line).toMatchObject({
      ...CARTON,
      qty: '',
      was: { qty: '5', unitId: PAPER.unitId, unitName: PAPER.unitName },
    });
    expect(adjustmentLineRequired(line!).qty).toBe(false);
    // Even the same figure is a change once it is written: 5 cartons are not 5 reams.
    const written = { ...adjustmentFormFrom(recounted), lines: [{ ...line!, qty: '5' }] };
    const changes = adjustmentChanges(written, recounted);
    expect(changes.lines).toEqual([
      expect.objectContaining({ lineId: PAPER.lineId, unitId: CARTON.unitId, qty: 5 }),
    ]);
    expect(editTaken(changes)).toBe(true);
  });

  it('goes with a pick: the quantity stays where the unit does, and is asked for again where it does not', () => {
    const alike = item({ id: oid('b7'), unitId: PAPER.unitId, unitName: PAPER.unitName });
    expect(itemChange(paper, alike)).toMatchObject({ itemId: alike.id, qty: '5', was: null });
    const other = { ...paper, ...itemChange(paper, box) };
    expect(other).toMatchObject({
      itemId: box.id,
      itemCode: box.code,
      itemName: box.name,
      ...CARTON,
      qty: '',
      was: { qty: '5', unitId: PAPER.unitId, unitName: PAPER.unitName },
    });
    // Picked by a slip: the right one picked again has its quantity back, and so has a stored line that
    // is given an item of the unit it was written in.
    expect({ ...other, ...itemChange(other, alike) }).toMatchObject({
      unitId: PAPER.unitId,
      qty: '5',
      was: null,
    });
    expect(itemChange(line!, alike)).toMatchObject({ qty: '5', was: null });
    expect(itemChange({ ...other, qty: '2' }, alike)).toMatchObject({
      qty: '',
      was: { qty: '2', ...CARTON },
    });
    // Cleared first and picked then, it is asked for all the same; and nothing is said of an empty box.
    const cleared = { ...paper, ...itemChange(paper, null) };
    expect(cleared).toMatchObject({ itemId: '', itemCode: '', itemName: null, qty: '5' });
    expect({ ...cleared, ...itemChange(cleared, box) }).toEqual(other);
    expect(itemChange({ ...paper, qty: ' ' }, box)).toMatchObject({ qty: ' ', was: null });
    // Written before any item was chosen, it stands in the unit of the first.
    expect(itemChange({ ...newAdjustmentLine(1), qty: '7' }, box)).toMatchObject({
      unitId: CARTON.unitId,
      qty: '7',
      was: null,
    });
  });
});

describe('what a line sends', () => {
  it('its reason in words with `other` alone, and neither text while it is blank', () => {
    const line = added(1, { qty: ' 04 ', reason: ' تلف في النقل ', notes: ' بحضور الأمين ' });
    const plain = { itemId: line.itemId, unitId: line.unitId, kind: 'adjustmentOut', qty: 4 };
    expect(sentLine(line)).toEqual({
      ...plain,
      reasonCode: 'issuedOnPaper',
      notes: 'بحضور الأمين',
    });
    expect(sentLine({ ...line, reasonCode: 'other', notes: '  ' })).toEqual({
      ...plain,
      reasonCode: 'other',
      reason: 'تلف في النقل',
    });
    expect(sentLine({ ...line, reasonCode: 'other', reason: '  ', notes: '' })).toEqual({
      ...plain,
      reasonCode: 'other',
    });
    expect(sentLine(paper)).toHaveProperty('lineId', PAPER.lineId);
  });
});

describe('a create', () => {
  it('sends the store, the notes when set, and every line in the order entered', () => {
    const body = adjustmentCreateBody({
      store: CAIRO,
      notes: ' جرد نهاية العام ',
      lines: [
        added(1, { itemId: oid('b2'), notes: 'أ' }),
        added(2, { itemId: oid('b1'), kind: 'adjustmentIn', reasonCode: 'other', reason: 'هدية' }),
      ],
    });
    expect(body).toEqual({
      warehouseId: CAIRO.warehouseId,
      notes: 'جرد نهاية العام',
      lines: [
        {
          itemId: oid('b2'),
          unitId: oid('d2'),
          kind: 'adjustmentOut',
          qty: 4,
          reasonCode: 'issuedOnPaper',
          notes: 'أ',
        },
        {
          itemId: oid('b1'),
          unitId: oid('d2'),
          kind: 'adjustmentIn',
          qty: 4,
          reasonCode: 'other',
          reason: 'هدية',
        },
      ],
    });
    expect(createTaken(body)).toBe(true);
  });

  it('may hold no line yet, and one item on two lines', () => {
    const empty = adjustmentCreateBody({ store: CAIRO, notes: '  ', lines: [] });
    expect(empty).toEqual({ warehouseId: CAIRO.warehouseId, lines: [] });
    expect(createTaken(empty)).toBe(true);
    const twice = [added(1), added(2, { kind: 'writeOff', reasonCode: 'lost' })];
    expect(createTaken(adjustmentCreateBody({ store: CAIRO, notes: '', lines: twice }))).toBe(true);
  });

  it('is taken with every reason of every kind, and up to the contracts’ hundred lines', () => {
    const lines = ADMINISTRATION_STOCK_ADJUSTMENT_KINDS.flatMap((kind) =>
      ADMINISTRATION_STOCK_ADJUSTMENT_REASONS[kind].map((reasonCode, n) =>
        added(n, { kind, reasonCode }),
      ),
    );
    expect(createTaken(adjustmentCreateBody({ store: CAIRO, notes: '', lines }))).toBe(true);
    const many = (count: number): unknown =>
      adjustmentCreateBody({
        store: CAIRO,
        notes: '',
        lines: Array.from({ length: count }, (_, n) => added(n)),
      });
    expect([createTaken(many(MAX_LINES)), createTaken(many(MAX_LINES + 1))]).toEqual([true, false]);
  });
});

describe('an edit', () => {
  it('sends only what changed, emptied notes as null, and never the store', () => {
    const noted = { ...opened, store: { ...CAIRO, warehouseId: oid('e9') }, notes: ' جديد ' };
    expect(adjustmentChanges(noted, DRAFT)).toEqual({ notes: 'جديد' });
    expect(editTaken(adjustmentChanges(noted, DRAFT))).toBe(true);
    const was = adjustmentDraft({ warehouse: CAIRO, notes: 'قديم', lines: [PAPER, PENS] });
    expect(adjustmentChanges({ ...opened, notes: '  ' }, was)).toEqual({ notes: null });
    expect(adjustmentChanges({ ...opened, notes: ' قديم' }, was)).toEqual({});
  });

  it('sends the lines whole once any differs, each kept line with its id — also when its item changed', () => {
    const lines = [{ ...paper, itemId: oid('b9') }, pens, added(1)];
    const changes = adjustmentChanges({ ...opened, lines }, DRAFT);
    expect(changes).toEqual({
      lines: [
        {
          lineId: PAPER.lineId,
          itemId: oid('b9'),
          unitId: PAPER.unitId,
          kind: 'adjustmentIn',
          qty: 5,
          reasonCode: 'samples',
        },
        {
          lineId: PENS.lineId,
          itemId: PENS.itemId,
          unitId: PENS.unitId,
          kind: 'adjustmentOut',
          qty: 2,
          reasonCode: 'other',
          reason: PENS.reason,
          notes: PENS.notes,
        },
        {
          itemId: oid('b8'),
          unitId: oid('d2'),
          kind: 'adjustmentOut',
          qty: 4,
          reasonCode: 'issuedOnPaper',
        },
      ],
    });
    expect(editTaken(changes)).toBe(true);
    expect(adjustmentChanges({ ...opened, lines: [pens] }, DRAFT).lines).toEqual([sentLine(pens)]);
  });

  it('counts a quantity by its value, and words that no reason takes for nothing', () => {
    const same = [{ ...paper, qty: ' 05', reason: 'لا يُرسل' }, pens];
    expect(adjustmentChanges({ ...opened, lines: same }, DRAFT)).toEqual({});
  });
});

describe('a stale save’s rebase', () => {
  /** The form once the other save left `theirs`, with this reader's `typed` and what they sent before. */
  const rebased = (
    typed: AdjustmentLineForm[],
    theirs: AdministrationStockAdjustmentLineDto[],
    unanswered: AdjustmentLineForm[][] = [],
  ): AdjustmentLineForm[] =>
    rebaseAdjustmentAfterStale(
      opened,
      { ...opened, lines: typed },
      adjustmentFormFrom({ ...DRAFT, lines: theirs }),
      unanswered.map((lines) => ({ ...opened, lines })),
    ).lines;
  const stored = (over: Partial<AdministrationStockAdjustmentLineDto>) =>
    adjustmentFormFrom({ ...DRAFT, lines: [{ ...PAPER, ...over }] }).lines[0]!;

  it('keeps the reader’s notes over the other save’s, takes theirs where untouched, and leaves the store', () => {
    const now = adjustmentFormFrom({ ...DRAFT, notes: 'من نافذة أخرى' });
    const notes = (typed: string): string =>
      rebaseAdjustmentAfterStale(opened, { ...opened, notes: typed }, now).notes;
    expect([notes('ملاحظتي'), notes('')]).toEqual(['ملاحظتي', 'من نافذة أخرى']);
    const form: AdjustmentForm = { ...opened, notes: 'ملاحظتي' };
    const next = rebaseAdjustmentAfterStale(opened, form, now);
    expect(next.store).toEqual(CAIRO);
    expect(adjustmentChanges(next, { ...DRAFT, notes: 'من نافذة أخرى' })).toEqual({
      notes: 'ملاحظتي',
    });
  });

  it('lays each box the reader changed on the line as the other save left it', () => {
    const lines = rebased(
      [
        { ...paper, qty: '12' },
        { ...pens, notes: '' },
      ],
      [
        { ...PAPER, qty: 50, notes: 'رف 3' },
        { ...PENS, qty: 8, notes: 'مستعجل' },
      ],
    );
    expect(lines.map(({ key, qty, notes }) => [key, qty, notes])).toEqual([
      [PAPER.lineId, '12', 'رف 3'],
      [PENS.lineId, '8', ''],
    ]);
  });

  it('takes the kind and its reason from one side, never a pair that the server refuses', () => {
    // The reader made it a write-off; meanwhile it was made another reason of the kind it had.
    const mine = { ...paper, kind: 'writeOff' as const, reasonCode: 'damaged' as const };
    const theirs = { ...PAPER, reasonCode: 'lateOpening' as const, qty: 9 };
    expect(rebased([mine, pens], [theirs, PENS])[0]).toEqual({ ...mine, qty: '9' });
    expect(rebased([{ ...paper, qty: '7' }, pens], [theirs, PENS])[0]).toEqual({
      ...stored(theirs),
      qty: '7',
    });
    // The words of `other` are of that one value too, and so is what they were before.
    const worded = { ...pens, reason: 'لفرع آخر' };
    const other = { ...PENS, kind: 'writeOff' as const, reason: 'تالف' };
    expect(rebased([paper, worded], [PAPER, other])[1]).toEqual(worded);
    expect(rebased([paper, pens], [PAPER, other])[1]).toMatchObject({
      kind: 'writeOff',
      reason: 'تالف',
    });
    for (const line of rebased([mine, worded], [theirs, other])) {
      expect(editTaken({ lines: [sentLine(line)] })).toBe(true);
    }
  });

  it('takes an item whole from one side, with its code, its name and its unit', () => {
    const chair = {
      itemId: oid('b9'),
      itemCode: 'ITM-00009',
      itemName: { ar: 'كرسي مكتب', en: 'Office chair' },
      unitId: PAPER.unitId,
      unitName: PAPER.unitName,
    };
    const theirs = { ...PAPER, itemId: oid('b7'), itemCode: 'ITM-00007', qty: 3 };
    const picked = { ...paper, ...chair };
    expect(rebased([picked, pens], [theirs, PENS])[0]).toEqual({ ...picked, qty: '3' });
    expect(rebased([paper, pens], [theirs, PENS])[0]).toEqual(stored(theirs));
    // The same item, named anew since: the draft's own name of it stands.
    const renamed = { ...PAPER, itemName: { ar: 'ورق A4', en: 'A4 paper' } };
    expect(rebased([{ ...paper, qty: '7' }, pens], [renamed, PENS])[0]).toEqual({
      ...stored(renamed),
      qty: '7',
    });
  });

  it('keeps a quantity in the unit it was written in, whichever side wrote it', () => {
    const typed = { ...paper, qty: '50' };
    const [again] = rebased([typed, pens], [{ ...PAPER, unitNow: CARTON }, PENS]);
    // The item is counted in cartons since: the fifty reams typed here are asked for again.
    expect(again).toMatchObject({
      ...CARTON,
      qty: '',
      was: { qty: '50', unitId: PAPER.unitId, unitName: PAPER.unitName },
    });
    // Left alone here, it says what the draft held.
    const [left] = rebased([paper, pens], [{ ...PAPER, unitNow: CARTON }, PENS]);
    expect(left).toMatchObject({
      qty: '',
      was: { qty: '5', unitId: PAPER.unitId, unitName: PAPER.unitName },
    });
    // Written anew there already, in the new unit: theirs, though the figure is the same.
    const [theirs] = rebased([paper, pens], [{ ...PAPER, ...CARTON }, PENS]);
    expect(theirs).toMatchObject({ ...CARTON, qty: '5', was: null });
    // An item of another unit picked here, a quantity changed there: neither is the other's.
    const box = item({ id: oid('b9'), ...CARTON });
    const picked = { ...paper, ...itemChange(paper, box), qty: '3' };
    expect(rebased([picked, pens], [{ ...PAPER, qty: 60 }, PENS])[0]).toMatchObject({
      itemId: box.id,
      ...CARTON,
      qty: '3',
    });
    const [mixed] = rebased(
      [{ ...paper, ...itemChange({ ...paper, qty: '' }, box), qty: '' }, pens],
      [{ ...PAPER, qty: 60 }, PENS],
    );
    expect(mixed).toMatchObject({ itemId: box.id, ...CARTON, qty: '' });
  });

  it('keeps off a line either side took off, and keeps on what each added, the reader’s last', () => {
    // The other save took the paper off and added toner; a note was typed on the paper here.
    const mine = added(1);
    const theirs = rebased([{ ...paper, notes: 'أ' }, pens, mine], [PENS, TONER]);
    expect(theirs.map(({ key }) => key)).toEqual([PENS.lineId, TONER.lineId, mine.key]);
    expect(theirs[2]).toBe(mine);
    // The reader took the paper off; the other save changed it.
    expect(rebased([pens], [{ ...PAPER, qty: 50 }, PENS]).map(({ key }) => key)).toEqual([
      PENS.lineId,
    ]);
  });

  describe('after a save of this reader’s whose answer never came', () => {
    const mine = added(1, { reasonCode: 'other', reason: ' لفرع مغلق', qty: ' 04 ' });
    const twin = { ...mine, key: 'new-2' };
    /** As that save stored it, under an id the form never learned. */
    const asMine: AdministrationStockAdjustmentLineDto = {
      ...PENS,
      lineId: oid('c1'),
      itemId: mine.itemId,
      unitId: mine.unitId,
      qty: 4,
      reason: 'لفرع مغلق',
      notes: null,
    };
    const ids = (lines: AdjustmentLineForm[]) =>
      lines.map(({ lineId, qty }) => [lineId, qty.trim()]);

    it('takes its new line for the one it stored, once, under the id it got and on the card it had', () => {
      const once = rebased([paper, pens, mine], [PAPER, PENS, asMine], [[paper, pens, mine]]);
      expect(once).toHaveLength(3);
      expect(once[2]).toMatchObject({ key: mine.key, lineId: asMine.lineId });
      // Told nothing of such a save, it takes the line for another window's, and keeps both.
      expect(rebased([paper, pens, mine], [PAPER, PENS, asMine])).toHaveLength(4);
      // The next save sends it by its id, and says nothing changed.
      const after = { ...DRAFT, lines: [PAPER, PENS, asMine] };
      expect(adjustmentChanges({ ...opened, lines: once }, after)).toEqual({});
      // Merged once more, it is found by that id.
      const again = rebaseAdjustmentAfterStale(
        adjustmentFormFrom(after),
        { ...opened, lines: once },
        adjustmentFormFrom({ ...after, lines: [PAPER, PENS, { ...asMine, qty: 30 }] }),
      );
      expect(again.lines[2]).toMatchObject({ key: mine.key, lineId: asMine.lineId, qty: '30' });
    });

    it('knows its new line though the item is counted in another unit since', () => {
      const recounted = { ...asMine, unitNow: CARTON };
      const once = rebased([paper, pens, mine], [PAPER, PENS, recounted], [[paper, pens, mine]]);
      expect(once).toHaveLength(3);
      expect(once[2]).toMatchObject({
        key: mine.key,
        lineId: asMine.lineId,
        ...CARTON,
        qty: '',
        was: { qty: '4', unitId: mine.unitId },
      });
    });

    it('lays on it what was changed since, leaves it off when it was taken off, and counts two alike as two', () => {
      const all = [PAPER, PENS, asMine];
      const sent = [[paper, pens, mine]];
      expect(ids(rebased([paper, pens, { ...mine, qty: '9' }], all, sent))[2]).toEqual([
        asMine.lineId,
        '9',
      ]);
      expect(rebased([paper, pens], all, sent)).toHaveLength(2);
      const alike = { ...asMine, lineId: oid('c2') };
      expect(ids(rebased([mine, twin], [asMine, alike], [[mine, twin]]))).toEqual([
        [asMine.lineId, '04'],
        [alike.lineId, '04'],
      ]);
      expect(ids(rebased([mine, twin], [asMine], [[mine]]))).toEqual([
        [asMine.lineId, '04'],
        [null, '04'],
      ]);
      // A line that says otherwise is another window's.
      const less = { ...asMine, reason: 'سبب آخر' };
      expect(ids(rebased([mine], [less], [[mine]]))).toEqual([
        [less.lineId, '4'],
        [null, '04'],
      ]);
    });

    it('keeps a value put back since, and takes it from a window that changed it again', () => {
      const sent = [[{ ...paper, qty: '06', reasonCode: 'lateOpening' as const }, pens]];
      const theirs = { ...PAPER, qty: 6, reasonCode: 'lateOpening' as const };
      expect(rebased([paper, pens], [theirs, PENS], sent)[0]).toEqual(paper);
      expect(rebased([paper, pens], [{ ...theirs, qty: 7 }, PENS], sent)[0]).toEqual({
        ...paper,
        qty: '7',
      });
      const notes = rebaseAdjustmentAfterStale(opened, opened, { ...opened, notes: 'عاجل' }, [
        { ...opened, notes: ' عاجل' },
      ]).notes;
      expect(notes).toBe('');
    });
  });
});

describe('whether a refused save’s words still stand', () => {
  const sent = { store: CAIRO, lines: opened.lines };
  const holding = (lines: AdjustmentLineForm[]) =>
    adjustmentRefusalStands(sent, { ...opened, lines });

  it('finds the line by its key, wherever it stands now, and gives it up once it is taken off', () => {
    for (const part of ['itemId', 'lineId'] as const) {
      const of = (lines: AdjustmentLineForm[]): boolean[] =>
        [0, 1].map((line) => holding(lines)({ line, part }));
      expect(of([paper, pens]), part).toEqual([true, true]);
      expect(of([pens, paper]), part).toEqual([true, true]);
      expect(of([pens]), part).toEqual([false, true]);
    }
    // An index nothing was sent at, as when an edit sent no lines.
    expect(holding([paper, pens])({ line: 9, part: 'itemId' })).toBe(false);
    const unsent = adjustmentRefusalStands({ store: CAIRO, lines: [] }, opened);
    expect(unsent({ line: 0, part: 'itemId' })).toBe(false);
  });

  it('is answered by another item, or the same one in another unit, and a line’s own by taking it off', () => {
    const recounted = holding([{ ...paper, ...CARTON }, pens]);
    expect(recounted({ line: 0, part: 'itemId' })).toBe(false);
    expect(recounted({ line: 0, part: 'lineId' })).toBe(true);
    const other = holding([{ ...paper, itemId: oid('b9') }, pens]);
    expect(other({ line: 0, part: 'itemId' })).toBe(false);
    expect(other({ line: 0, part: 'lineId' })).toBe(true);
    const more = holding([{ ...paper, qty: '9', notes: 'أ' }, pens]);
    expect(more({ line: 0, part: 'itemId' })).toBe(true);
  });

  it('holds the store’s while the same store is chosen', () => {
    const at = (store: AdjustmentForm['store']): boolean =>
      adjustmentRefusalStands(sent, { ...opened, store })({ warehouse: true });
    expect([at(CAIRO), at({ ...CAIRO, warehouseId: oid('e2') }), at(null)]).toEqual([
      true,
      false,
      false,
    ]);
  });
});

describe('the lines the store cannot meet', () => {
  const of = (key: string, over: Partial<AdjustmentLineForm>): AdjustmentLineForm => ({
    ...added(1, over),
    key,
  });
  const short = (
    lines: AdjustmentLineForm[],
    onHand: number | 'none' | undefined,
  ): (readonly [string, number])[] => [...shortAdjustmentLines(lines, () => onHand)];

  it('are asked in the document’s order, one item over three lines: what is put in first may be taken out', () => {
    const put = of('put', { kind: 'adjustmentIn', reasonCode: 'samples', qty: '5' });
    const take = of('take', { qty: '6' });
    const loss = of('loss', { kind: 'writeOff', reasonCode: 'lost', qty: '3' });
    expect(short([put, take, loss], 2)).toEqual([['loss', 1]]);
    // Out before in: the first is short, is left out, and the rest go on without it.
    expect(short([take, put, loss], 2)).toEqual([['take', 2]]);
    expect(short([take, loss], 0)).toEqual([
      ['take', 0],
      ['loss', 0],
    ]);
  });

  it('mark nothing of an item whose figure is not known, an empty answer among them', () => {
    expect(short([of('take', { qty: '6' })], undefined)).toEqual([]);
    expect(short([of('take', { qty: '6' })], 'none')).toEqual([]);
  });

  it('ask each item for itself, and nothing for a line not whole yet', () => {
    const lines = [
      of('a', { qty: '6' }),
      of('b', { itemId: oid('b7'), qty: '6' }),
      of('no kind', { kind: '', qty: '6' }),
      of('no item', { itemId: '', qty: '6' }),
      of('no quantity', { qty: '6.5' }),
    ];
    const onHand = new Map([
      [oid('b8'), 6],
      [oid('b7'), 5],
      ['', 0],
    ]);
    expect([...shortAdjustmentLines(lines, (itemId) => onHand.get(itemId))]).toEqual([['b', 5]]);
  });
});
