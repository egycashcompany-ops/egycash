// A material request's editor state and what it sends (P6 plan §6.4, §9.4; P6.W2), against the contracts' own
// schemas: the store among a few, chosen already where there is one; a quantity that stands in the unit it
// was written in, and is asked for again in any other; a create with no line yet; an edit that sends only what
// changed, its store among it; a stale save rebased on the draft as it now is, the store as one box and the
// lines one by one; an item and a store gone since, each said where it stands; and a refusal found by its
// line and not by its number.
import { describe, expect, it } from 'vitest';
import {
  CreateAdministrationMaterialRequestSchema,
  UpdateAdministrationMaterialRequestSchema,
  type AdministrationMaterialRequestDetailDto,
  type AdministrationMaterialRequestLineDto,
} from '@ecms/contracts';
import { materialDraft, materialLine, materialUntouched } from '../material-request-fixtures';
import { item } from '../screen-fixtures';
import {
  materialChanges,
  materialCreateBody,
  materialFormFrom,
  materialItemChange,
  materialLineRequired,
  materialRefusalStands,
  newMaterialForm,
  newMaterialLine,
  rebaseMaterialAfterStale,
  retiredItems,
  storeChoices,
  type MaterialLineForm,
  type MaterialRequestForm,
  type MaterialStore,
} from './material-request-form';
import { MAX_LINES } from './purchase-request-form';

/** An id as the contracts take one, told apart by its last two characters. */
const oid = (last: string): string => `65${'0'.repeat(20)}${last}`;
const store = (last: string, code: string): MaterialStore => ({
  warehouseId: oid(last),
  code,
  name: { ar: `مخزن ${code}`, en: `Store ${code}` },
});
const MAIN = store('e1', 'CAI-01');
const SPARE = store('e2', 'CAI-02');
const THIRD = store('e3', 'CAI-03');

/** A store as the document that asks it names it: with its branch. */
const on = (one: MaterialStore): AdministrationMaterialRequestDetailDto['warehouse'] => ({
  ...one,
  branchName: { ar: 'القاهرة', en: 'Cairo' },
});

const PAPER = materialLine({
  lineId: oid('a1'),
  itemId: oid('b1'),
  unitId: oid('d1'),
  issuedQty: 0,
  cancelledQty: 0,
  notes: null,
});
const PENS = materialUntouched({
  lineId: oid('a2'),
  itemId: oid('b2'),
  unitId: oid('d2'),
  notes: 'أزرق',
});
/** The carton, which an item of either may be counted in since. */
const CARTON = { unitId: oid('d9'), unitName: { ar: 'كرتونة', en: 'Carton' } };
const DRAFT: AdministrationMaterialRequestDetailDto = materialDraft({
  warehouse: on(MAIN),
  notes: null,
  lines: [PAPER, PENS],
});
const opened = materialFormFrom(DRAFT);
const [paper, pens] = [opened.lines[0]!, opened.lines[1]!];
/** A line added here, whole but for what a case says of it. */
const added = (n: number, over: Partial<MaterialLineForm> = {}): MaterialLineForm => ({
  ...newMaterialLine(n),
  itemId: oid('b8'),
  unitId: oid('d2'),
  qty: '4',
  ...over,
});
const createTaken = (body: unknown): boolean =>
  CreateAdministrationMaterialRequestSchema.safeParse(body).success;
const editTaken = (changes: object): boolean =>
  UpdateAdministrationMaterialRequestSchema.safeParse({ ...changes, version: 3 }).success;

describe('the form a request opens with', () => {
  it('has the store of a branch that has one, and asks for it among several', () => {
    expect(newMaterialForm([MAIN])).toEqual({ store: MAIN, notes: '', lines: [] });
    for (const stores of [[], [MAIN, SPARE]]) {
      expect(newMaterialForm(stores), String(stores.length)).toEqual({
        store: null,
        notes: '',
        lines: [],
      });
    }
  });

  it('holds the draft as it is for an edit, each line by its id, which left alone is no change', () => {
    expect(opened).toMatchObject({ store: MAIN, notes: '' });
    expect(paper).toEqual({
      key: PAPER.lineId,
      lineId: PAPER.lineId,
      itemId: PAPER.itemId,
      itemCode: PAPER.itemCode,
      itemName: PAPER.itemName,
      unitId: PAPER.unitId,
      unitName: PAPER.unitName,
      qty: '10',
      was: null,
      notes: '',
    });
    expect(pens).toMatchObject({ key: PENS.lineId, qty: '5', notes: 'أزرق' });
    expect(materialFormFrom(materialDraft({ notes: 'عاجل' })).notes).toBe('عاجل');
    expect(materialChanges(materialFormFrom(DRAFT), DRAFT)).toEqual({});
  });

  it('keys each added line apart, with no id, so the server makes it new', () => {
    expect(newMaterialLine(1).key).not.toBe(newMaterialLine(2).key);
    expect(newMaterialLine(1)).toMatchObject({ lineId: null, itemId: '', qty: '' });
  });
});

describe('a line', () => {
  it('is asked for its item and a whole quantity from 1 to 1,000,000', () => {
    expect(materialLineRequired(newMaterialLine(1))).toEqual({ item: false, qty: false });
    expect(materialLineRequired(added(1))).toEqual({ item: true, qty: true });
    for (const qty of ['1', '1000000', ' 7 ']) {
      expect(materialLineRequired(added(1, { qty })).qty, qty).toBe(true);
    }
    for (const qty of ['0', '1000001', '1.5', '-2', '٣']) {
      expect(materialLineRequired(added(1, { qty })).qty, qty).toBe(false);
    }
  });

  it('asks for its quantity again in another unit: of a stored item’s since, or of one picked', () => {
    const recounted = materialDraft({
      warehouse: on(MAIN),
      lines: [{ ...PAPER, unitNow: CARTON }],
    });
    const [line] = materialFormFrom(recounted).lines;
    expect(line).toMatchObject({
      ...CARTON,
      qty: '',
      was: { qty: '10', unitId: PAPER.unitId, unitName: PAPER.unitName },
    });
    // Even the same figure is a change once it is written: 10 cartons are not 10 reams.
    const written = { ...materialFormFrom(recounted), lines: [{ ...line!, qty: '10' }] };
    const changes = materialChanges(written, recounted);
    expect(changes.lines).toEqual([
      expect.objectContaining({ lineId: PAPER.lineId, unitId: CARTON.unitId, qty: 10 }),
    ]);
    expect(editTaken(changes)).toBe(true);
    const box = item({ id: oid('b9'), ...CARTON });
    expect(materialItemChange(paper, box)).toMatchObject({
      itemId: box.id,
      ...CARTON,
      qty: '',
      was: { qty: '10', unitId: PAPER.unitId, unitName: PAPER.unitName },
    });
    const alike = item({ id: oid('b7'), unitId: PAPER.unitId, unitName: PAPER.unitName });
    expect(materialItemChange(paper, alike)).toMatchObject({ itemId: alike.id, qty: '10' });
    // Cleared, it keeps what was written until an item is picked.
    expect({ ...paper, ...materialItemChange(paper, null) }).toMatchObject({
      itemId: '',
      itemName: null,
      qty: '10',
    });
  });
});

describe('what is gone since', () => {
  it('of the stores is the chosen one, once they are read and it is not among them', () => {
    const renamed = { ...SPARE, name: { ar: 'مخزن جديد', en: 'New name' } };
    for (const [filed, missing] of [
      [true, 'retired'],
      // The list of a new request follows its writer's branch: a store out of it may be in use.
      [false, 'notOffered'],
    ] as const) {
      const choices = (
        ...[stores, chosen]: [Parameters<typeof storeChoices>[0], typeof MAIN | null]
      ) => storeChoices(stores, chosen, filed);
      // Not read yet, nothing is known of it, and the box still names it.
      expect(choices(undefined, MAIN)).toEqual({ offered: [MAIN], missing: null });
      expect(choices(undefined, null)).toEqual({ offered: [], missing: null });
      expect(choices([MAIN, SPARE], SPARE)).toEqual({ offered: [MAIN, SPARE], missing: null });
      expect(choices([MAIN, SPARE], null)).toEqual({ offered: [MAIN, SPARE], missing: null });
      // By its id: a store named anew since is the same one.
      expect(choices([renamed], SPARE)).toEqual({ offered: [renamed], missing: null });
      expect(choices([SPARE], MAIN)).toEqual({ offered: [SPARE, MAIN], missing });
      expect(choices([], MAIN)).toEqual({ offered: [MAIN], missing });
    }
  });

  it('of the items is each that the draft says so of, by its line', () => {
    const request = { lines: [{ ...PAPER, itemInactive: true }, PENS] };
    expect([...retiredItems(request)]).toEqual([[PAPER.lineId, PAPER.itemId]]);
    expect(retiredItems(null).size).toBe(0);
  });
});

describe('a create', () => {
  it('sends the store, the notes when set, and every line in the order entered', () => {
    const body = materialCreateBody({
      store: MAIN,
      notes: ' لمكتب الاستقبال ',
      lines: [
        added(1, { itemId: oid('b2'), qty: ' 04 ', notes: ' أزرق ' }),
        added(2, { itemId: oid('b1'), notes: '  ' }),
      ],
    });
    expect(body).toEqual({
      warehouseId: MAIN.warehouseId,
      notes: 'لمكتب الاستقبال',
      lines: [
        { itemId: oid('b2'), unitId: oid('d2'), qty: 4, notes: 'أزرق' },
        { itemId: oid('b1'), unitId: oid('d2'), qty: 4 },
      ],
    });
    expect(createTaken(body)).toBe(true);
  });

  it('may hold no line yet, one item on two lines, and up to the contracts’ hundred', () => {
    const empty = materialCreateBody({ store: MAIN, notes: '  ', lines: [] });
    expect(empty).toEqual({ warehouseId: MAIN.warehouseId, lines: [] });
    expect(createTaken(empty)).toBe(true);
    const twice = materialCreateBody({ store: MAIN, notes: '', lines: [added(1), added(2)] });
    expect(createTaken(twice)).toBe(true);
    const many = (count: number): unknown =>
      materialCreateBody({
        store: MAIN,
        notes: '',
        lines: Array.from({ length: count }, (_, n) => added(n)),
      });
    expect([createTaken(many(MAX_LINES)), createTaken(many(MAX_LINES + 1))]).toEqual([true, false]);
  });
});

describe('an edit', () => {
  it('sends only what changed: another store, and emptied notes as null', () => {
    const moved = materialChanges({ ...opened, store: SPARE, notes: ' جديد ' }, DRAFT);
    expect(moved).toEqual({ warehouseId: SPARE.warehouseId, notes: 'جديد' });
    expect(editTaken(moved)).toBe(true);
    // Taken off it, there is none to send: the form asks for one before it sends anything.
    expect(materialChanges({ ...opened, store: null }, DRAFT)).toEqual({});
    const was = { ...DRAFT, notes: 'قديم' };
    expect(materialChanges({ ...opened, notes: '  ' }, was)).toEqual({ notes: null });
    expect(materialChanges({ ...opened, notes: ' قديم' }, was)).toEqual({});
  });

  it('sends the lines whole once any differs, each kept line with its id', () => {
    const lines = [{ ...paper, itemId: oid('b9') }, pens, added(1)];
    const changes = materialChanges({ ...opened, lines }, DRAFT);
    expect(changes).toEqual({
      lines: [
        { lineId: PAPER.lineId, itemId: oid('b9'), unitId: PAPER.unitId, qty: 10 },
        {
          lineId: PENS.lineId,
          itemId: PENS.itemId,
          unitId: PENS.unitId,
          qty: 5,
          notes: 'أزرق',
        },
        { itemId: oid('b8'), unitId: oid('d2'), qty: 4 },
      ],
    });
    expect(editTaken(changes)).toBe(true);
    expect(materialChanges({ ...opened, lines: [pens] }, DRAFT).lines).toHaveLength(1);
    expect(materialChanges({ ...opened, lines: [] }, DRAFT)).toEqual({ lines: [] });
    // Counted by its value: « 010» is the ten that is stored.
    expect(materialChanges({ ...opened, lines: [{ ...paper, qty: ' 010' }, pens] }, DRAFT)).toEqual(
      {},
    );
  });
});

describe('a stale save’s rebase', () => {
  const after = (over: Partial<AdministrationMaterialRequestDetailDto>): MaterialRequestForm =>
    materialFormFrom({ ...DRAFT, ...over });

  it('keeps the store and the notes the reader chose, and takes the other save’s where they chose none', () => {
    const now = after({ warehouse: on(THIRD), notes: 'من نافذة أخرى' });
    const mine = rebaseMaterialAfterStale(opened, { ...opened, store: SPARE, notes: 'لي' }, now);
    expect(mine).toMatchObject({ store: SPARE, notes: 'لي' });
    const theirs = rebaseMaterialAfterStale(opened, opened, now);
    expect(theirs).toMatchObject({ store: THIRD, notes: 'من نافذة أخرى' });
    // Taken off and not chosen anew, it is asked for, and the other save's is not put in its place.
    expect(rebaseMaterialAfterStale(opened, { ...opened, store: null }, now).store).toBeNull();
  });

  it('knows its own unanswered save in the store and the notes that it finds', () => {
    // The reader moved it to the spare store, heard nothing, and put the first one back: it stays theirs.
    const sent = { ...opened, store: SPARE, notes: 'عاجل' };
    const now = after({ warehouse: on(SPARE), notes: 'عاجل' });
    expect(rebaseMaterialAfterStale(opened, opened, now, [sent])).toMatchObject({
      store: MAIN,
      notes: '',
    });
    expect(rebaseMaterialAfterStale(opened, opened, now)).toMatchObject({
      store: SPARE,
      notes: 'عاجل',
    });
  });

  it('merges the lines one by one, each box from whoever changed it, and the reader’s added last', () => {
    const mine = added(1);
    const other: AdministrationMaterialRequestLineDto = { ...PAPER, lineId: oid('a9'), qty: 3 };
    const { lines } = rebaseMaterialAfterStale(
      opened,
      { ...opened, lines: [{ ...paper, qty: '12' }, pens, mine] },
      after({ lines: [{ ...PAPER, qty: 50, notes: 'رف 3' }, other] }),
    );
    // The pens, which the other save took off, stay off.
    expect(lines.map(({ key, qty, notes }) => [key, qty, notes])).toEqual([
      [PAPER.lineId, '12', 'رف 3'],
      [other.lineId, '3', ''],
      [mine.key, '4', ''],
    ]);
    expect(editTaken(materialChanges({ ...opened, lines }, DRAFT))).toBe(true);
  });

  it('takes a line of its own unanswered save for the one stored, once, by what it says', () => {
    const mine = added(1, { notes: ' أزرق ' });
    const stored: AdministrationMaterialRequestLineDto = {
      ...PENS,
      lineId: oid('c1'),
      itemId: mine.itemId,
      unitId: mine.unitId,
      qty: 4,
    };
    const typed = { ...opened, lines: [paper, pens, mine] };
    const now = after({ lines: [PAPER, PENS, stored] });
    const once = rebaseMaterialAfterStale(opened, typed, now, [typed]).lines;
    expect(once.map(({ key, lineId }) => [key, lineId])).toEqual([
      [PAPER.lineId, PAPER.lineId],
      [PENS.lineId, PENS.lineId],
      [mine.key, stored.lineId],
    ]);
    expect(rebaseMaterialAfterStale(opened, typed, now).lines).toHaveLength(4);
    // Its notes tell it from another window's.
    const less = after({ lines: [PAPER, PENS, { ...stored, notes: null }] });
    expect(rebaseMaterialAfterStale(opened, typed, less, [typed]).lines).toHaveLength(4);
  });
});

describe('whether a refused save’s words still stand', () => {
  const sent = { store: MAIN, lines: opened.lines };
  const holding = (lines: MaterialLineForm[]) => materialRefusalStands(sent, { ...opened, lines });

  it('finds the line by its key, wherever it stands now, and gives it up once it is taken off', () => {
    for (const part of ['itemId', 'lineId'] as const) {
      const of = (lines: MaterialLineForm[]): boolean[] =>
        [0, 1].map((line) => holding(lines)({ line, part }));
      expect(of([paper, pens]), part).toEqual([true, true]);
      expect(of([pens, paper]), part).toEqual([true, true]);
      expect(of([pens]), part).toEqual([false, true]);
    }
    // An index nothing was sent at, as when an edit sent no lines.
    const unsent = materialRefusalStands({ store: MAIN, lines: [] }, opened);
    expect(unsent({ line: 0, part: 'itemId' })).toBe(false);
  });

  it('is answered by another item, or the same one in another unit, and a line’s own by taking it off', () => {
    const recounted = holding([{ ...paper, ...CARTON }, pens]);
    expect(recounted({ line: 0, part: 'itemId' })).toBe(false);
    expect(recounted({ line: 0, part: 'lineId' })).toBe(true);
    const other = holding([{ ...paper, itemId: oid('b9') }, pens]);
    expect(other({ line: 0, part: 'itemId' })).toBe(false);
    expect(holding([{ ...paper, qty: '9' }, pens])({ line: 0, part: 'itemId' })).toBe(true);
  });

  it('holds the store’s while the same store is chosen, and a decision’s always', () => {
    const at = (chosen: MaterialStore | null): boolean =>
      materialRefusalStands(sent, { ...opened, store: chosen })({ warehouse: true });
    expect([at({ ...MAIN, code: 'X' }), at(SPARE), at(null)]).toEqual([true, false, false]);
    expect(holding([])({ cut: 0 })).toBe(true);
  });
});
