// An opening balance's editor state and what it sends (P5 plan §4.4, §6.6, §9.4; P5.W2), against the
// contracts' own schemas: an item that stands once; a quantity and a cost that go together with the unit
// they were written in; a cost left out when nobody knows it and sent when it is 0; a count date up to
// today on Cairo's calendar; an edit that sends only what changed and never the store; a stale save rebased
// on the draft as it now is, item by item; and a refusal found by its line and not by its number.
import { describe, expect, it } from 'vitest';
import {
  CreateAdministrationOpeningBalanceSchema,
  UpdateAdministrationOpeningBalanceSchema,
  type AdministrationOpeningBalanceDetailDto,
  type AdministrationOpeningBalanceLineDto,
} from '@ecms/contracts';
import { item } from '../screen-fixtures';
import { STORE, openingDraft, openingLine } from '../stock-fixtures';
import {
  afterToday,
  countDateReady,
  newOpeningLine,
  openingChanges,
  openingCreateBody,
  openingFormFrom,
  openingItemChange,
  openingLineReady,
  openingRefusalStands,
  rebaseOpeningAfterStale,
  repeatedItems,
  shortYear,
  type OpeningForm,
  type OpeningLineForm,
} from './opening-balance-form';
import { MAX_LINES } from './purchase-request-form';

/** An id as the contracts take one, told apart by its last two characters. */
const oid = (last: string): string => `65${'0'.repeat(20)}${last}`;

const CAIRO = { ...STORE, warehouseId: oid('e1') };
const REAM = { unitId: oid('d1'), unitName: { ar: 'رزمة', en: 'Ream' } };
/** The carton, which an item of either may be counted in since. */
const CARTON = { unitId: oid('d9'), unitName: { ar: 'كرتونة', en: 'Carton' } };
/** Forty reams at 180 each, and twelve pens whose cost nobody typed. */
const PAPER = openingLine({ lineId: oid('a1'), itemId: oid('b1'), ...REAM });
const PENS = openingLine({
  lineId: oid('a2'),
  itemId: oid('b2'),
  itemCode: 'ITM-00002',
  unitId: oid('d2'),
  qty: 12,
  unitCost: null,
  notes: 'على الرف الأعلى',
});
const TONER = openingLine({ lineId: oid('a3'), itemId: oid('b3'), unitId: oid('d3'), qty: 3 });
const DRAFT: AdministrationOpeningBalanceDetailDto = openingDraft({
  warehouse: CAIRO,
  notes: null,
  lines: [PAPER, PENS],
});
const opened = openingFormFrom(DRAFT);
const [paper, pens] = [opened.lines[0]!, opened.lines[1]!];
/** A line added here, whole but for what a case says of it. */
const added = (n: number, over: Partial<OpeningLineForm> = {}): OpeningLineForm => ({
  ...newOpeningLine(n),
  itemId: oid('b8'),
  unitId: oid('d2'),
  qty: '4',
  ...over,
});
/** A new opening of these lines. */
const creating = (lines: OpeningLineForm[], over: Partial<OpeningForm> = {}): OpeningForm => ({
  store: CAIRO,
  asOfDate: '2026-12-15',
  notes: '',
  lines,
  ...over,
});
const sentOf = (line: OpeningLineForm): unknown => openingCreateBody(creating([line])).lines?.[0];
const createTaken = (body: unknown): boolean =>
  CreateAdministrationOpeningBalanceSchema.safeParse(body).success;
const editTaken = (changes: object): boolean =>
  UpdateAdministrationOpeningBalanceSchema.safeParse({ ...changes, version: 2 }).success;
const figures = ({ qty, unitCost, unitId, was }: OpeningLineForm) => ({
  qty,
  unitCost,
  unitId,
  was,
});

describe('the form an opening opens with', () => {
  it('is empty for a new one, its day too, and holds the draft as it is for an edit', () => {
    expect(openingFormFrom(null)).toEqual({ store: null, asOfDate: '', notes: '', lines: [] });
    expect(opened).toMatchObject({ store: CAIRO, asOfDate: '2026-12-15', notes: '' });
    expect(paper).toEqual({
      key: PAPER.lineId,
      itemId: PAPER.itemId,
      itemCode: PAPER.itemCode,
      itemName: PAPER.itemName,
      ...REAM,
      qty: '40',
      unitCost: '180',
      was: null,
      notes: '',
    });
    // A cost nobody typed is an empty box, and one of 0 is not.
    expect(pens).toMatchObject({ unitCost: '', notes: PENS.notes });
    const free = openingDraft({ lines: [{ ...PAPER, unitCost: 0 }] });
    expect(openingFormFrom(free).lines[0]?.unitCost).toBe('0');
    // Opened and left alone, it is no change.
    expect(openingChanges(openingFormFrom(DRAFT), DRAFT)).toEqual({});
  });

  it('keys each added line apart', () => {
    expect(newOpeningLine(1).key).not.toBe(newOpeningLine(2).key);
    expect(newOpeningLine(1)).toMatchObject({ itemId: '', qty: '', unitCost: '', was: null });
  });
});

describe('what a save asks for', () => {
  it('an item, a whole quantity from 1 to 1,000,000, and a cost no larger than an amount may be', () => {
    const none = new Set<string>();
    expect(openingLineReady(newOpeningLine(1), none)).toEqual({
      item: false,
      qty: false,
      unitCost: true,
    });
    const all = { item: true, qty: true, unitCost: true };
    expect(openingLineReady(added(1), none)).toEqual(all);
    for (const qty of ['0', '1000001', '1.5', '-2', '٣']) {
      expect(openingLineReady(added(1, { qty }), none).qty, qty).toBe(false);
    }
    for (const unitCost of ['0', '12.5', '.', '']) {
      expect(openingLineReady(added(1, { unitCost }), none), unitCost).toEqual(all);
    }
    const huge = added(1, { unitCost: '9'.repeat(16) });
    expect(openingLineReady(huge, none)).toEqual({ ...all, unitCost: false });
  });

  it('each item once: the second line of it is the one that waits', () => {
    const twice = [paper, pens, added(1, { itemId: PAPER.itemId }), added(2)];
    expect([...repeatedItems(twice)]).toEqual(['new-1']);
    expect(twice.map((line) => openingLineReady(line, repeatedItems(twice)).item)).toEqual([
      true,
      true,
      false,
      true,
    ]);
    // Three of one are two too many, and lines with no item yet are not each other's.
    const thrice = [added(1), added(2), added(3), newOpeningLine(4), newOpeningLine(5)];
    expect([...repeatedItems(thrice)]).toEqual(['new-2', 'new-3']);
  });

  it('a day up to today on Cairo’s calendar, though the day in London be the one before', () => {
    // Half past one in the morning of the sixteenth in Cairo.
    const now = new Date('2026-12-15T23:30:00.000Z');
    expect(countDateReady('2026-12-16', now)).toBe(true);
    expect(countDateReady('2026-12-17', now)).toBe(false);
    expect(['2026-12-15', '2026-12-16', '2026-12-17'].map((day) => afterToday(day, now))).toEqual([
      false,
      false,
      true,
    ]);
    // No day at all is missing, and is not called a later one.
    for (const day of ['', '2026-02-30', '2026-12']) {
      expect([countDateReady(day, now), afterToday(day, now)], day).toEqual([false, false]);
    }
  });

  it('a day whose year is written in four digits: «26» typed in its box is the year 26', () => {
    const now = new Date('2026-12-27T10:00:00.000Z');
    for (const day of ['0002-12-15', '0026-12-15', '0226-12-15']) {
      expect([countDateReady(day, now), shortYear(day), afterToday(day, now)], day).toEqual([
        false,
        true,
        false,
      ]);
    }
    expect(['2026-12-15', '1999-12-15', ''].map(shortYear)).toEqual([false, false, false]);
  });
});

describe('the unit a line’s figures are written in', () => {
  const recounted = openingDraft({ warehouse: CAIRO, lines: [{ ...PAPER, unitNow: CARTON }] });
  const [line] = openingFormFrom(recounted).lines;
  const box = item({ id: oid('b9'), ...CARTON });
  const alike = item({ id: oid('b7'), ...REAM });
  const was = { qty: '40', unitCost: '180', ...REAM };

  it('that is no longer its item’s empties both boxes, keeps what they said, and is asked for anew', () => {
    expect(line).toMatchObject({ ...CARTON, qty: '', unitCost: '', was });
    expect(openingLineReady(line!, new Set())).toEqual({ item: true, qty: false, unitCost: true });
    // Written again, it is the carton's count and the carton's cost, or a count whose cost is not known.
    const written = (over: Partial<OpeningLineForm>) =>
      openingChanges({ ...openingFormFrom(recounted), lines: [{ ...line!, ...over }] }, recounted);
    expect(written({ qty: '40' }).lines).toEqual([
      { itemId: PAPER.itemId, unitId: CARTON.unitId, qty: 40 },
    ]);
    expect(written({ qty: '8', unitCost: '900' }).lines).toEqual([
      { itemId: PAPER.itemId, unitId: CARTON.unitId, qty: 8, unitCost: 900 },
    ]);
    expect(editTaken(written({ qty: '8', unitCost: '900' }))).toBe(true);
  });

  it('goes with a pick: both boxes stay where the unit does, and are asked for again where it does not', () => {
    expect(openingItemChange(paper, alike)).toMatchObject({
      itemId: alike.id,
      qty: '40',
      unitCost: '180',
      was: null,
    });
    const other = { ...paper, ...openingItemChange(paper, box) };
    expect(other).toMatchObject({ itemId: box.id, ...CARTON, qty: '', unitCost: '', was });
    // Picked by a slip: the right one picked again has both back, and so has a stored line that is given
    // an item of the unit it was written in.
    for (const slip of [other, line!]) {
      expect({ ...slip, ...openingItemChange(slip, alike) }).toMatchObject({
        ...REAM,
        qty: '40',
        unitCost: '180',
        was: null,
      });
    }
    // One of the two written since: neither comes back beside it, and it is asked for in its turn.
    for (const typed of [{ qty: '2' }, { unitCost: '900' }]) {
      expect(openingItemChange({ ...other, ...typed }, alike)).toMatchObject({
        qty: '',
        unitCost: '',
        was: { qty: '', unitCost: '', ...typed, ...CARTON },
      });
    }
    // Cleared first and picked then, both are asked for all the same; and empty boxes keep nothing.
    const cleared = { ...paper, ...openingItemChange(paper, null) };
    expect(cleared).toMatchObject({ itemId: '', itemName: null, qty: '40', unitCost: '180' });
    expect({ ...cleared, ...openingItemChange(cleared, box) }).toEqual(other);
    expect(openingItemChange({ ...paper, qty: '', unitCost: ' ' }, box)).toMatchObject({
      was: null,
    });
    // Written before any item was chosen, they stand in the unit of the first.
    const early = { ...newOpeningLine(1), qty: '7', unitCost: '3' };
    expect(openingItemChange(early, box)).toMatchObject({ qty: '7', unitCost: '3', was: null });
  });

  it('keeps no cost where none was written', () => {
    const none = openingDraft({ lines: [{ ...PENS, unitNow: CARTON }] });
    expect(openingFormFrom(none).lines[0]?.was).toMatchObject({ qty: '12', unitCost: '' });
  });
});

describe('what a line sends', () => {
  it('its cost where one is written, 0 among them, and nothing where it is not known', () => {
    const plain = { itemId: oid('b8'), unitId: oid('d2'), qty: 4 };
    expect(sentOf(added(1, { qty: ' 04 ', notes: '  ' }))).toEqual(plain);
    for (const [typed, unitCost] of [
      ['0', 0],
      ['12.5', 12.5],
      ['7.', 7],
      ['0.05', 0.05],
    ] as const) {
      const line = sentOf(added(1, { unitCost: typed }));
      expect(line, typed).toEqual({ ...plain, unitCost });
      expect(editTaken({ lines: [line] }), typed).toBe(true);
    }
    for (const unitCost of ['', ' ', '.']) {
      expect(sentOf(added(1, { unitCost })), unitCost).toEqual(plain);
    }
    expect(sentOf(added(1, { notes: ' بحضور الأمين ' }))).toEqual({
      ...plain,
      notes: 'بحضور الأمين',
    });
    // An opening's line has no id in what is sent: its item is its name.
    expect(sentOf(paper)).not.toHaveProperty('lineId');
  });
});

describe('a create', () => {
  it('sends the store, the day, the notes when set, and every line in the order entered', () => {
    const lines = [added(1, { itemId: oid('b2') }), added(2, { itemId: oid('b1'), unitCost: '9' })];
    const body = openingCreateBody(creating(lines, { notes: ' جرد نهاية العام ' }));
    expect(body).toEqual({
      warehouseId: CAIRO.warehouseId,
      asOfDate: '2026-12-15',
      notes: 'جرد نهاية العام',
      lines: [
        { itemId: oid('b2'), unitId: oid('d2'), qty: 4 },
        { itemId: oid('b1'), unitId: oid('d2'), qty: 4, unitCost: 9 },
      ],
    });
    expect(createTaken(body)).toBe(true);
  });

  it('may hold no line yet, and up to the contracts’ hundred', () => {
    const empty = openingCreateBody(creating([], { notes: '  ' }));
    expect(empty).toEqual({ warehouseId: CAIRO.warehouseId, asOfDate: '2026-12-15', lines: [] });
    expect(createTaken(empty)).toBe(true);
    const many = (count: number): unknown =>
      openingCreateBody(creating(Array.from({ length: count }, (_, n) => added(n))));
    expect([createTaken(many(MAX_LINES)), createTaken(many(MAX_LINES + 1))]).toEqual([true, false]);
  });
});

describe('an edit', () => {
  it('sends only what changed, emptied notes as null, and never the store', () => {
    const changed = {
      ...opened,
      store: { ...CAIRO, warehouseId: oid('e9') },
      asOfDate: '2026-12-14',
      notes: ' جديد ',
    };
    expect(openingChanges(changed, DRAFT)).toEqual({ asOfDate: '2026-12-14', notes: 'جديد' });
    expect(editTaken(openingChanges(changed, DRAFT))).toBe(true);
    const was = openingDraft({ warehouse: CAIRO, notes: 'قديم', lines: [PAPER, PENS] });
    expect(openingChanges({ ...opened, notes: '  ' }, was)).toEqual({ notes: null });
    expect(openingChanges({ ...opened, notes: ' قديم' }, was)).toEqual({});
  });

  it('sends the lines whole once any differs, a cost taken off among them', () => {
    const changes = openingChanges(
      { ...opened, lines: [{ ...paper, unitCost: '' }, pens, added(1)] },
      DRAFT,
    );
    expect(changes).toEqual({
      lines: [
        { itemId: PAPER.itemId, unitId: REAM.unitId, qty: 40 },
        { itemId: PENS.itemId, unitId: PENS.unitId, qty: 12, notes: PENS.notes },
        { itemId: oid('b8'), unitId: oid('d2'), qty: 4 },
      ],
    });
    expect(editTaken(changes)).toBe(true);
    expect(openingChanges({ ...opened, lines: [pens] }, DRAFT).lines).toHaveLength(1);
    // Figures count by their value: the same ones typed otherwise are no change.
    const same = [{ ...paper, qty: ' 040', unitCost: '180.00' }, pens];
    expect(openingChanges({ ...opened, lines: same }, DRAFT)).toEqual({});
  });
});

describe('a stale save’s rebase', () => {
  const drafted = (lines: AdministrationOpeningBalanceLineDto[]): OpeningForm =>
    openingFormFrom({ ...DRAFT, lines });
  /** The form once the other save left `theirs`, with this reader's `typed` and what they sent before. */
  const rebased = (
    typed: OpeningLineForm[],
    theirs: AdministrationOpeningBalanceLineDto[],
    unanswered: OpeningLineForm[][] = [],
  ): OpeningLineForm[] =>
    rebaseOpeningAfterStale(
      opened,
      { ...opened, lines: typed },
      drafted(theirs),
      unanswered.map((lines) => ({ ...opened, lines })),
    ).lines;
  const keys = (lines: OpeningLineForm[]): string[] => lines.map(({ key }) => key);

  it('keeps the reader’s day and notes over the other save’s, theirs where untouched, and the store', () => {
    const now = openingFormFrom({ ...DRAFT, asOfDate: '2026-12-10', notes: 'من نافذة أخرى' });
    const mine: OpeningForm = { ...opened, asOfDate: '2026-12-14', store: null };
    expect(rebaseOpeningAfterStale(opened, mine, now)).toMatchObject({
      store: CAIRO,
      asOfDate: '2026-12-14',
      notes: 'من نافذة أخرى',
    });
    const noted = { ...opened, notes: 'ملاحظتي' };
    expect(rebaseOpeningAfterStale(opened, noted, now)).toMatchObject({
      asOfDate: '2026-12-10',
      notes: 'ملاحظتي',
    });
    // A day put back since a save that landed unheard is a change of its own.
    const back = rebaseOpeningAfterStale(opened, opened, now, [
      { ...opened, asOfDate: '2026-12-10', notes: 'من نافذة أخرى' },
    ]);
    expect(back).toMatchObject({ asOfDate: '2026-12-15', notes: '' });
  });

  it('lays each box the reader changed on the item’s line as the other save left it', () => {
    const lines = rebased(
      [
        { ...paper, qty: '50' },
        { ...pens, unitCost: '2.5', notes: '' },
      ],
      [
        { ...PENS, qty: 8, notes: 'مستعجل' },
        { ...PAPER, qty: 45, unitCost: 175, notes: 'رف 3' },
      ],
    );
    // In the other save's order, each on the card it had; the two figures of one unit are a box each.
    expect(lines.map(({ key, qty, unitCost, notes }) => [key, qty, unitCost, notes])).toEqual([
      [PENS.lineId, '8', '2.5', ''],
      [PAPER.lineId, '50', '175', 'رف 3'],
    ]);
    // Named anew since: the draft's own name of the item stands.
    const renamed = { ...PAPER, itemName: { ar: 'ورق A4', en: 'A4 paper' } };
    expect(rebased([{ ...paper, qty: '50' }, pens], [renamed, PENS])[0]).toMatchObject({
      itemName: renamed.itemName,
      qty: '50',
    });
  });

  it('keeps figures in the unit they were written in, whichever side wrote them', () => {
    const [reams, cartons] = [
      { ...PAPER, unitNow: CARTON },
      { ...PAPER, ...CARTON },
    ];
    const typed = { ...paper, qty: '50' };
    // The item is counted in cartons since: the fifty reams typed here are asked for again, with the cost.
    expect(figures(rebased([typed, pens], [reams, PENS])[0]!)).toEqual({
      qty: '',
      unitCost: '',
      unitId: CARTON.unitId,
      was: { qty: '50', unitCost: '180', ...REAM },
    });
    // Left alone here, it says what the draft held.
    expect(rebased([paper, pens], [reams, PENS])[0]).toMatchObject({
      qty: '',
      was: { qty: '40', unitCost: '180', ...REAM },
    });
    // Written anew there already: theirs, though the figures are the same.
    expect(figures(rebased([paper, pens], [cartons, PENS])[0]!)).toEqual({
      qty: '40',
      unitCost: '180',
      unitId: CARTON.unitId,
      was: null,
    });
    // Typed here in reams all the same: one value, so no ream's count meets a carton's cost.
    expect(rebased([typed, pens], [{ ...cartons, qty: 8, unitCost: 900 }, PENS])[0]).toMatchObject({
      ...CARTON,
      qty: '',
      unitCost: '',
      was: { qty: '50', unitCost: '180', ...REAM },
    });
  });

  it('lays a line written anew here over one whose unit moved, and puts back one whose unit came back', () => {
    const recounted = openingFormFrom({ ...DRAFT, lines: [{ ...PAPER, unitNow: CARTON }] });
    const [stood] = recounted.lines;
    const again = (typed: Partial<OpeningLineForm>, theirs: AdministrationOpeningBalanceLineDto) =>
      rebaseOpeningAfterStale(
        recounted,
        { ...recounted, lines: [{ ...stood!, ...typed }] },
        drafted([theirs]),
      ).lines[0]!;
    // Eight cartons written here, and only a note there: they stay, with what the line was before.
    expect(again({ qty: '8' }, { ...PAPER, unitNow: CARTON, notes: 'أ' })).toMatchObject({
      ...CARTON,
      qty: '8',
      unitCost: '',
      was: { unitCost: '180', ...REAM },
      notes: 'أ',
    });
    // Nothing written here, and the item is counted in reams again: its figures are back.
    expect(figures(again({}, PAPER))).toEqual({
      qty: '40',
      unitCost: '180',
      unitId: REAM.unitId,
      was: null,
    });
  });

  it('keeps off a line either side took off, and keeps on what each added, the reader’s last', () => {
    // The other save took the paper off and added toner; a note was typed on the paper here.
    const mine = added(1);
    const theirs = rebased([{ ...paper, notes: 'أ' }, pens, mine], [PENS, TONER]);
    expect(keys(theirs)).toEqual([PENS.lineId, TONER.lineId, mine.key]);
    expect(theirs[2]).toBe(mine);
    // The reader took the paper off; the other save changed it.
    expect(keys(rebased([pens], [{ ...PAPER, qty: 50 }, PENS]))).toEqual([PENS.lineId]);
    // Taken off and written again on a new card, it is the same item: laid over the draft's.
    const anew = added(1, { itemId: PAPER.itemId, ...REAM, qty: '50', unitCost: '180' });
    const back = rebased([pens, anew], [{ ...PAPER, unitCost: 175 }, PENS]);
    expect(back.map(({ key, qty, unitCost }) => [key, qty, unitCost])).toEqual([
      [anew.key, '50', '175'],
      [PENS.lineId, '12', ''],
    ]);
  });

  it('takes a line given another item for one taken off and one added', () => {
    const changed = { ...paper, itemId: oid('b9'), itemCode: 'ITM-00009' };
    const lines = rebased([changed, pens], [{ ...PAPER, qty: 50 }, PENS, TONER]);
    expect(lines.map(({ itemId }) => itemId)).toEqual([PENS.itemId, TONER.itemId, oid('b9')]);
    expect(lines[2]).toBe(changed);
    // Its item cleared, it waits for one after the draft's own.
    const cleared = { ...paper, ...openingItemChange(paper, null) };
    expect(keys(rebased([cleared, pens], [PAPER, PENS]))).toEqual([PENS.lineId, PAPER.lineId]);
  });

  it('leaves an item both sides added on both cards, the reader’s marked as the second', () => {
    const mine = added(1, { itemId: TONER.itemId });
    const lines = rebased([paper, pens, mine], [PAPER, PENS, TONER]);
    expect(keys(lines)).toEqual([PAPER.lineId, PENS.lineId, TONER.lineId, mine.key]);
    expect([...repeatedItems(lines)]).toEqual([mine.key]);
    // A second line of an item the draft had stays the second, and is not laid over the first.
    const twice = added(1, { itemId: PAPER.itemId, ...REAM });
    const both = rebased([paper, pens, twice], [{ ...PAPER, qty: 45 }, PENS]);
    expect(both.map(({ key, qty }) => [key, qty])).toEqual([
      [PAPER.lineId, '45'],
      [PENS.lineId, '12'],
      [twice.key, '4'],
    ]);
  });

  describe('after a save of this reader’s whose answer never came', () => {
    const mine = added(1, { qty: ' 04 ', unitCost: '9', notes: ' رف ' });
    /** As that save stored it, under an id the form never learned. */
    const asMine = openingLine({
      lineId: oid('c1'),
      itemId: mine.itemId,
      unitId: mine.unitId,
      qty: 4,
      unitCost: 9,
      notes: 'رف',
    });

    it('takes its new line for the one it stored, once, on the card it had', () => {
      const all = [PAPER, PENS, asMine];
      const once = rebased([paper, pens, mine], all, [[paper, pens, mine]]);
      expect(keys(once)).toEqual([PAPER.lineId, PENS.lineId, mine.key]);
      // The next save says nothing changed.
      const after = { ...DRAFT, lines: all };
      expect(openingChanges({ ...opened, lines: once }, after)).toEqual({});
      // Told nothing of such a save, it takes the line for another window's, and keeps both.
      expect(rebased([paper, pens, mine], all)).toHaveLength(4);
      // Merged once more, it is found by its item, and goes with it.
      const next = (theirs: AdministrationOpeningBalanceLineDto[]): OpeningLineForm[] =>
        rebaseOpeningAfterStale(drafted(all), { ...opened, lines: once }, drafted(theirs)).lines;
      expect(next([PAPER, PENS, { ...asMine, qty: 30 }])[2]).toMatchObject({
        key: mine.key,
        qty: '30',
      });
      expect(keys(next([PAPER, PENS]))).toEqual([PAPER.lineId, PENS.lineId]);
    });

    it('knows its new line though the item is counted in another unit since', () => {
      const recounted = { ...asMine, unitNow: CARTON };
      const once = rebased([mine], [recounted], [[mine]]);
      expect(once).toHaveLength(1);
      expect(once[0]).toMatchObject({
        key: mine.key,
        ...CARTON,
        qty: '',
        unitCost: '',
        was: { qty: '04', unitCost: '9', unitId: mine.unitId },
      });
    });

    it('lays on it what was changed since, and leaves it off when it was taken off', () => {
      const all = [PAPER, PENS, asMine];
      const sent = [[paper, pens, mine]];
      expect(rebased([paper, pens, { ...mine, qty: '9' }], all, sent)[2]).toMatchObject({
        key: mine.key,
        qty: '9',
        unitCost: '9',
      });
      expect(rebased([paper, pens], all, sent)).toHaveLength(2);
    });

    it('keeps a value put back since, and takes it from a window that changed it again', () => {
      const sent = [[{ ...paper, qty: '060', unitCost: '175.00' }, pens]];
      const theirs = { ...PAPER, qty: 60, unitCost: 175 };
      expect(rebased([paper, pens], [theirs, PENS], sent)[0]).toEqual(paper);
      expect(rebased([paper, pens], [{ ...theirs, qty: 70 }, PENS], sent)[0]).toMatchObject({
        qty: '70',
        unitCost: '180',
      });
    });

    it('keeps a line put back since one of them had taken it off, or given it another item', () => {
      // Taken off and saved, unheard; then written again on a card of its own.
      const anew = added(1, { itemId: PAPER.itemId, ...REAM, qty: '44', unitCost: '181' });
      expect(rebased([pens, anew], [PENS], [[pens]])).toEqual([pens, anew]);
      // Its card given another item and saved, unheard; then the first item again.
      const other = { ...paper, itemId: oid('b9'), qty: '4' };
      const stored = openingLine({ lineId: oid('c2'), itemId: oid('b9'), ...REAM, qty: 4 });
      const back = { ...paper, qty: '41' };
      expect(rebased([back, pens], [stored, PENS], [[other, pens]])).toEqual([pens, back]);
      // Put back and saved once more, unheard too: the first of the two had taken it off all the same.
      expect(rebased([back, pens], [PENS], [[pens], [back, pens]])).toEqual([pens, back]);
    });

    it('leaves off a line that none of them had taken off: the other save did', () => {
      const typed = { ...paper, qty: '50' };
      expect(rebased([typed, pens], [PENS], [[{ ...paper, qty: '45' }, pens]])).toEqual([pens]);
    });
  });
});

describe('whether a refused save’s words still stand', () => {
  const P = 'administration.openingBalances.refusals';
  const sent = { store: CAIRO, asOfDate: '2026-12-15', lines: opened.lines };
  const holding =
    (over: Partial<OpeningForm>) =>
    (key: string, line = 0): boolean =>
      openingRefusalStands(sent, { ...opened, ...over })({
        key: `${P}.${key}`,
        place: { line, part: 'itemId' },
      });

  it('finds the line by its key, wherever it stands now, and gives it up once it is taken off', () => {
    const of = (lines: OpeningLineForm[]): boolean[] =>
      [0, 1].map((line) => holding({ lines })('unitChanged', line));
    expect(of([paper, pens])).toEqual([true, true]);
    expect(of([pens, paper])).toEqual([true, true]);
    expect(of([pens])).toEqual([false, true]);
    // An index nothing was sent at, as when an edit sent no lines.
    expect(holding({})('unitChanged', 9)).toBe(false);
  });

  it('is answered by another item, or the same one in another unit, and by nothing else typed', () => {
    const changed = (over: Partial<OpeningLineForm>): boolean =>
      holding({ lines: [{ ...paper, ...over }, pens] })('unitChanged');
    expect(changed({ ...CARTON })).toBe(false);
    expect(changed({ itemId: oid('b9') })).toBe(false);
    expect(changed({ qty: '9', unitCost: '', notes: 'أ' })).toBe(true);
  });

  it('is answered by another store too where the item has moved in the one it was refused for', () => {
    const elsewhere = holding({ store: { ...CAIRO, warehouseId: oid('e2') } });
    expect([holding({})('alreadyMoved'), elsewhere('alreadyMoved')]).toEqual([true, false]);
    expect(elsewhere('unitChanged')).toBe(true);
  });

  it('holds the store’s while it is chosen, the day’s while it is written, and the whole document’s', () => {
    const stands = (form: Partial<OpeningForm>, place: object | null): boolean =>
      openingRefusalStands(sent, { ...opened, ...form })({ key: 'any', place: place as never });
    expect(stands({}, { warehouse: true })).toBe(true);
    expect(stands({ store: null }, { warehouse: true })).toBe(false);
    expect(stands({ store: null }, { date: true })).toBe(true);
    expect(stands({ asOfDate: '2026-12-14' }, { date: true })).toBe(false);
    expect(stands({ store: null, asOfDate: '', lines: [] }, null)).toBe(true);
  });
});
