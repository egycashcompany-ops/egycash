// The opening balances of a store, over real HTTP, real grants and a real database (P5 plan §4.1 to §4.4,
// §7.7, §12.2; P5.4; ADR-050): who writes one and who reads it, the draft of what was counted, its cancel,
// its evidence, and what the rest of the module answers to it. Its posting is
// `administration-opening-balance-postings.spec.ts`'s.
//
// What a mocked spec cannot see: a key that counts at the company's level alone; a register and a record
// within a branch's reach; what is read and written in what order, over rows that are really there; and
// an item, a store and the platform's own file routes each asking this document's rule.
import request from 'supertest';
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ADMINISTRATION_MAX_LIST_ATTACHMENTS,
  branchTopicRoom,
  topicRoom,
  type AdministrationItemCategoryDto,
  type AdministrationItemDto,
  type AdministrationOpeningBalanceDto,
  type AdministrationStockMovementDto,
  type AdministrationWarehouseDto,
  type AdministrationWritableWarehouseDto,
} from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { hasFileEntityAuthorizer } from '../../src/platform/files/file-authorizers';
import { FileModel } from '../../src/platform/files/file.model';
import { addDaysYmd, cairoDayStart } from '../../src/modules/administration/shared/cairo-day';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { AdministrationOpeningBalanceModel } from '../../src/modules/administration/warehouses/opening-balances/opening-balance.model';
import { administrationOpeningBalanceRepository as openings } from '../../src/modules/administration/warehouses/opening-balances/opening-balance.repository';
import { ensureStockRows } from '../../src/modules/administration/warehouses/stock';
import { administrationApi, data, stopAdministration } from './helpers/administration-fixtures';
import {
  BASE,
  BLOCKED,
  NOT_FIRST,
  NOT_IN_STATUS,
  OPENINGS_TOPIC,
  ORDERS,
  PAIR,
  RETIRED,
  STOCK,
  at,
  attach,
  bootOpenings,
  cancel,
  count,
  edit,
  got,
  leaves,
  nowhere,
  onHand,
  opened,
  openingsHeldAfterEach,
  plant,
  plantPosted,
  plantStore,
  post,
  rowOf,
  said,
  sheet,
  shown,
  takeOff,
  today,
  toldBy,
  tomorrow,
  trail,
  write,
  type Detail,
  type OpeningWorld,
} from './helpers/opening-balance-world';
import {
  EVIDENCE,
  actsOf,
  answered,
  as,
  change,
  draft as adjustment,
  holding,
  into,
  item,
  made,
  out,
  person,
  posted as adjusted,
  refused,
  store,
  type Answer,
  type Person,
} from './helpers/stock-adjustment-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

let world: OpeningWorld['world'];
let piece: OpeningWorld['piece'];
let box: OpeningWorld['box'];
let keeper: Person;
let writer: Person;
let poster: Person;
let third: Person;
let local: Person;
let department: Person;
let reader: Person;
let elsewhere: Person;
let buyer: Person;
let blind: Person;

beforeAll(async () => {
  ({
    world,
    piece,
    box,
    keeper,
    writer,
    poster,
    third,
    local,
    department,
    reader,
    elsewhere,
    buyer,
    blind,
  } = await bootOpenings('opening-balances'));
}, 300_000);

afterAll(async () => {
  await stopAdministration();
}, 60_000);

afterEach(openingsHeldAfterEach);

it('the seed leaves its series, its indexes and its files’ rule in place', async () => {
  expect(await AdministrationCounterModel.countDocuments({ key: /^openingBalance:/ })).toBe(1);
  expect(hasFileEntityAuthorizer('administration', 'openingBalance')).toBe(true);
  const built = (await AdministrationOpeningBalanceModel.collection.indexes()).map(({ name }) =>
    String(name),
  );
  expect(built).toEqual(
    expect.arrayContaining(['ux_number', 'ix_branch_status_created', 'ix_warehouse_posted']),
  );
});

describe('who writes one, and who reads it (P5 plan §4.1, §9.3; OD-69 A)', () => {
  const routes = (warehouse: { id: string }, doc: Detail) => ({
    reads: [
      (who: Person) => as(who).get(BASE),
      (who: Person) => as(who).get(at(doc)),
      (who: Person) => as(who).get(sheet(doc)),
    ],
    writes: [
      (who: Person) => write(who, warehouse, []),
      (who: Person) => edit(who, doc, { notes: 'x' }),
      (who: Person) => post(who, doc),
      (who: Person) => cancel(who, doc),
      (who: Person) => attach(who, doc),
      (who: Person) => takeOff(who, doc),
    ],
  });

  it('every write asks its key at the company’s level, before it says whether there is such a store or an opening', async () => {
    const [cairo, pen] = [await store(), await item()];
    const doc = got(await attach(writer, await opened(cairo, [count(pen)])), 201);
    const { reads, writes } = routes(cairo, doc);
    const unknown = routes(nowhere(), { ...doc, ...nowhere() }).writes;
    await leaves(doc, async () => {
      for (const who of [local, department]) {
        for (const one of [...writes, ...unknown]) {
          const res = await one(who);
          refused(res, 403, 'FORBIDDEN');
          expect(said(res)).toContain('set once for the company, by its central desk');
        }
        expect(actsOf(await shown(doc, who))).toEqual([
          'edit:outOfReach',
          'post:outOfReach',
          'cancel:outOfReach',
        ]);
      }
      const outsider = { ...reader, token: world.outsiderToken };
      for (const one of writes) {
        for (const who of [reader, buyer, outsider]) refused(await one(who), 403, 'FORBIDDEN');
      }
      for (const one of reads) {
        for (const who of [blind, outsider]) refused(await one(who), 403, 'FORBIDDEN');
        expect((await one(reader)).status).toBe(200);
      }
      expect(actsOf(await shown(doc, reader))).toEqual([]);
      expect((await as({ ...reader, token: 'none' }).get(BASE)).status).toBe(401);
    });
    expect(await AdministrationOpeningBalanceModel.countDocuments({ warehouseId: cairo.id })).toBe(
      1,
    );
  });

  it('is filed where the top bar stands, and found there alone; a reader finds their branch’s', async () => {
    const [cairo, giza] = [await store(), await store({ branchId: world.branchBId })];
    const [a, b] = [world.branchAId, world.branchBId];
    refused(await write(writer, giza, [], {}, a), 400, 'VALIDATION_FAILED', [
      'branchId:OUT_OF_REACH',
    ]);
    const here = got(await write(writer, cairo, [], {}, a), 201);
    const there = got(await attach(writer, await opened(giza, [count(await item())])), 201);
    for (const res of [
      await as(writer, a).get(at(there)),
      await as(writer, a).get(sheet(there)),
      await edit(writer, there, { notes: 'x' }, a),
      await post(poster, there, a),
      await cancel(writer, there, a),
      await attach(writer, there, 'x', a),
      await takeOff(writer, there, a),
      await as(reader).get(at(there)),
      await as(reader).get(sheet(there)),
      await as(elsewhere).get(at(here)),
    ]) {
      refused(res, 404, 'NOT_FOUND');
    }
    expect((await shown(there, elsewhere)).id).toBe(there.id);
    expect(got(await edit(writer, there, { notes: 'x' }, b)).notes).toBe('x');
    // A department's reader reads their branch, and whoever reads their own alone reads none.
    expect((await shown(here, department)).id).toBe(here.id);
    const own = await person('opening-own', [STOCK], 'own', { branchId: a });
    refused(await as(own).get(at(here)), 404, 'NOT_FOUND');
    expect(answered<unknown[]>(await as(own).get(BASE))).toEqual([]);
  });

  it('a writer who may not read is answered with no body, and posts what another wrote', async () => {
    const [cairo, pen] = [await store(), await item()];
    const written = (res: Answer) => {
      expect(res.status, JSON.stringify(res.body)).toBe(204);
      expect(res.text).toBe('');
    };
    written(await write(blind, cairo, [count(pen)]));
    const row = await AdministrationOpeningBalanceModel.findOne({ warehouseId: cairo.id })
      .lean()
      .exec();
    const id = String(row?._id);
    written(await edit(blind, { id, version: 0 }, { notes: 'x' }));
    written(await attach(blind, { id, version: 1 }));
    written(await takeOff(blind, await shown({ id })));
    refused(await post(blind, { id, version: 3 }), 403, PAIR, ['actor:OB1']);
    written(await cancel(blind, { id, version: 3 }));
    expect(await rowOf({ id })).toMatchObject({ status: 'cancelled', notes: 'x', attachments: [] });

    const other = await opened(cairo, [count(pen, 2)]);
    written(await post(blind, other));
    expect((await shown(other)).postedByUserId).toBe(blind.id);
  });

  it('a cost goes to whoever types it or sees the company’s orders, and to nobody else (OD-73 A)', async () => {
    const [cairo, pen, paper] = [await store(), await item(), await item()];
    const doc = await opened(cairo, [count(pen, 4, { unitCost: 7.25 }), count(paper, 2)]);
    const localBuyer = await person('opening-local-buyer', [STOCK, ORDERS], 'branch', {
      branchId: world.branchAId,
    });
    const auditor = await person('opening-auditor', [STOCK], 'organization');
    const seen = async (who: Person, activeBranchId?: string) => {
      const { showsCosts, lines } = await shown(doc, who, activeBranchId);
      // The rest of the line is the same to every reader.
      expect(lines.map(({ qty }) => qty)).toEqual([4, 2]);
      return [showsCosts, ...lines.map(({ unitCost }) => unitCost)];
    };
    const check = async () => {
      // Null beside `showsCosts` is a cost that nobody typed, and without it one that is held back.
      expect(await seen(writer)).toEqual([true, 7.25, null]);
      expect(await seen(writer, world.branchAId)).toEqual([true, 7.25, null]);
      expect(await seen(buyer)).toEqual([true, 7.25, null]);
      // The orders' key held for a branch shows none, nor does reading the stock of the whole company.
      for (const who of [reader, local, department, localBuyer, auditor]) {
        expect(await seen(who)).toEqual([false, null, null]);
      }
    };
    await check();
    got(await post(poster, doc));
    await check();
    // The movement keeps its own rule, the orders' key alone, and opens its document to every reader.
    const moved = async (who: Person) =>
      answered<AdministrationStockMovementDto[]>(
        await as(who).get(
          `/stock-movements?from=${today()}&to=${today()}&warehouseId=${cairo.id}&itemId=${pen.id}`,
        ),
      ).map(({ kind, qty, unitCost, currency, document }) => [
        kind,
        qty,
        unitCost,
        currency,
        document,
      ]);
    const { number } = await shown(doc);
    const document = { kind: 'openingBalance', id: doc.id, number, opens: true };
    expect(await moved(buyer)).toEqual([['openingBalance', 4, 7.25, 'EGP', document]]);
    expect(await moved(writer)).toEqual([['openingBalance', 4, null, null, document]]);
    expect(await moved(reader)).toEqual([['openingBalance', 4, null, null, document]]);
  });

  it('the register lists a reader’s branches, newest first, by status, store, days of posting and number', async () => {
    const [cairo, giza] = [await store(), await store({ branchId: world.branchBId })];
    const pen = await item();
    const early = await opened(cairo, [count(pen, 4, { unitCost: 7.25 })]);
    const late = await opened(cairo, []);
    const waits = await opened(cairo, []);
    const ended = got(await cancel(writer, await opened(cairo, [])));
    const other = await opened(giza, []);
    // Posted a minute before a Cairo day began, and as it began.
    const midnight = cairoDayStart('2024-05-02');
    const number = await plantPosted(early, new Date(midnight.getTime() - 60_000));
    await plantPosted(late, midnight);
    const list = async (who: Person, query: Record<string, string> = {}, branch?: string) =>
      as(who, branch).get(
        `${BASE}?${new URLSearchParams({ pageSize: '100', ...query }).toString()}`,
      );
    const all = [early, late, waits, ended, other].map(({ id }) => id);
    const ours = async (who: Person, query: Record<string, string> = {}, branch?: string) =>
      answered<AdministrationOpeningBalanceDto[]>(await list(who, query, branch))
        .map(({ id }) => all.indexOf(id))
        .filter((i) => i >= 0);
    expect(await ours(writer)).toEqual([4, 3, 2, 1, 0]);
    expect(await ours(writer, {}, world.branchBId), 'the top bar narrows').toEqual([4]);
    expect(await ours(reader)).toEqual([3, 2, 1, 0]);
    expect(await ours(elsewhere)).toEqual([4]);
    expect(await ours(reader, { warehouseId: giza.id }), 'a store out of reach').toEqual([]);
    expect(await ours(writer, { warehouseId: cairo.id, status: 'draft,cancelled' })).toEqual([
      3, 2,
    ]);
    // A draft was never posted: no range of days finds it.
    expect(await ours(writer, { from: '2024-05-01', to: '2024-05-01' })).toEqual([0]);
    expect(await ours(writer, { from: '2024-05-02', to: '2024-05-02' })).toEqual([1]);
    expect(await ours(writer, { from: '2024-05-01' })).toEqual([1, 0]);
    expect(await ours(writer, { to: '2024-05-01' })).toEqual([0]);
    expect(await ours(writer, { search: number.toLowerCase() })).toEqual([0]);
    expect(await ours(writer, { search: 'ob-2024-' })).toEqual([1, 0]);
    expect(await ours(writer, { search: number.slice(3) })).toEqual([]);
    expect(await ours(writer, { search: 'OB.2024' }), 'a dot is a dot').toEqual([]);
    const page = await list(writer, { warehouseId: cairo.id, pageSize: '3', page: '2' });
    // The whole row, so that it says no cost.
    expect(answered<AdministrationOpeningBalanceDto[]>(page)).toEqual([
      {
        id: early.id,
        number,
        status: 'posted',
        warehouse: early.warehouse,
        branchId: world.branchAId,
        branchName: { ar: 'فرع أ', en: 'Branch A' },
        asOfDate: early.asOfDate,
        lineCount: 1,
        postedAt: new Date(midnight.getTime() - 60_000).toISOString(),
        createdByUserId: writer.id,
        createdAt: early.createdAt,
        version: 0,
      },
    ]);
    expect((page.body as { meta: unknown }).meta).toEqual({
      page: 2,
      pageSize: 3,
      totalItems: 4,
      totalPages: 2,
    });
    for (const query of [
      { status: 'pendingApproval' },
      { from: '2024-02-30' },
      { sortBy: 'number' },
    ]) {
      expect((await list(writer, query)).status, JSON.stringify(query)).toBe(400);
    }
  });
});

describe('a draft (P5 plan §4.2, §4.4)', () => {
  it('is refused in the plan’s order, and nothing is stored of one that was', async () => {
    const closed = await store({ branchId: world.branchBId });
    await change('/warehouses', closed, { isActive: false });
    const [cairo, pen, moved, service, retired] = [
      await store(),
      await item(),
      await item(),
      await item({ stockTracked: false }),
      await item(),
    ];
    await change('/items', retired, { isActive: false });
    await holding(cairo, moved, 2, 'goodsReceipt');
    const unknown = nowhere();

    // The body, then the key, the store, the top bar and whether the store is in use.
    expect((await write(local, unknown, [count(pen, 0)])).status).toBe(400);
    refused(await write(local, unknown, [count(pen)]), 403, 'FORBIDDEN');
    const noStore = await write(writer, unknown, [count(unknown)], {}, world.branchAId);
    refused(noStore, 404, 'NOT_FOUND');
    expect(said(noStore)).toBe('warehouse not found');
    refused(await write(writer, closed, [], {}, world.branchAId), 400, 'VALIDATION_FAILED', [
      'branchId:OUT_OF_REACH',
    ]);
    refused(await write(writer, closed, [count(unknown)]), 422, RETIRED, ['warehouseId:inactive']);
    // Then the lines: whether each item is there, is in use, may stand so, and has not moved yet.
    const noItem = await write(writer, cairo, [count(retired), count(unknown)]);
    refused(noItem, 404, 'NOT_FOUND');
    expect(said(noItem)).toContain('lines[1]');
    refused(
      await write(writer, cairo, [count(service), count(retired), count(pen), count(retired)], {
        asOfDate: tomorrow(),
      }),
      422,
      RETIRED,
      ['lines.1.itemId:inactive', 'lines.3.itemId:inactive'],
    );
    refused(
      await write(
        writer,
        cairo,
        [
          count(moved),
          count(service),
          count(service),
          count({ id: moved.id.toUpperCase() }),
          count(moved),
        ],
        { asOfDate: tomorrow() },
      ),
      422,
      BLOCKED,
      [
        'asOfDate:future',
        'lines.1.itemId:notStocked',
        'lines.2.itemId:notStocked',
        'lines.2.itemId:duplicateItem',
        'lines.3.itemId:duplicateItem',
        'lines.4.itemId:duplicateItem',
      ],
    );
    refused(await write(writer, cairo, [count(pen), count(moved)]), 422, NOT_FIRST, [
      'lines.1.itemId:alreadyMoved',
    ]);
    expect(
      await AdministrationOpeningBalanceModel.countDocuments({
        warehouseId: { $in: [cairo.id, closed.id] },
      }),
    ).toBe(0);
  });

  it('says what the server alone decides in no body, and takes no figure that is none', async () => {
    const [cairo, pen] = [await store(), await item()];
    const doc = await opened(cairo, [count(pen)]);
    for (const [why, res] of [
      ['half a unit', await write(writer, cairo, [count(pen, 1.5)])],
      ['a cost below nought', await write(writer, cairo, [count(pen, 1, { unitCost: -1 })])],
      ['a third decimal', await write(writer, cairo, [count(pen, 1, { unitCost: 1.005 })])],
      ['no unit', await write(writer, cairo, [count(pen, 1, { unitId: undefined })])],
      ['a unit’s name', await write(writer, cairo, [count(pen, 1, { unitName: piece.name })])],
      ['a day that is none', await write(writer, cairo, [], { asOfDate: '2026-02-30' })],
      ['a branch', await write(writer, cairo, [], { branchId: world.branchAId })],
      ['a currency', await write(writer, cairo, [], { currency: 'USD' })],
      ['another store', await edit(writer, doc, { warehouseId: cairo.id })],
      ['a status', await edit(writer, doc, { status: 'posted' })],
      ['a number', await as(poster).post(`${at(doc)}/post`, { version: 0, number: 'OB-1' })],
      ['no version', await as(poster).post(`${at(doc)}/post`, {})],
      ['a reason', await as(writer).post(`${at(doc)}/cancel`, { version: 0, reason: 'x' })],
    ] as const) {
      expect(res.status, why).toBe(400);
    }
    expect(await shown(doc)).toEqual(doc);
  });

  it('names every item that has moved in the store, whatever moved it, and no other (ADR-050 decision 6)', async () => {
    const [cairo, giza] = [await store(), await store({ branchId: world.branchBId })];
    const [fresh, received, there, put, waits, first, gone] = [
      await item(),
      await item(),
      await item(),
      await item(),
      await item(),
      await item(),
      await item(),
    ];
    await holding(cairo, received, 2, 'goodsReceipt');
    await holding(giza, there, 2);
    await adjusted(await adjustment(cairo, [into(put, 3)]));
    // One that is only drafted has moved nothing, nor has a row made for a posting that never came.
    await adjustment(cairo, [into(waits, 3)]);
    await ensureStockRows([{ warehouseId: cairo.id, itemId: fresh.id }]);
    got(await post(poster, await opened(cairo, [count(first)])));
    // All gone since: it is the movement that counts, not what is left.
    await holding(cairo, gone, 4);
    await holding(cairo, gone, 4, 'adjustmentOut');
    const all = [fresh, received, there, put, waits, first, gone];
    const moved = [1, 3, 5, 6].map((i) => `lines.${String(i)}.itemId:alreadyMoved`);
    const lines = all.map((one) => count(one));
    refused(await write(writer, cairo, lines), 422, NOT_FIRST, moved);
    const doc = await opened(cairo, [count(fresh)]);
    await leaves(doc, async () => {
      refused(await edit(writer, doc, { lines }), 422, NOT_FIRST, moved);
    });
    const kept = got(
      await edit(writer, doc, { lines: [count(fresh), count(there), count(waits)] }),
    );
    expect(got(await post(poster, kept)).status).toBe('posted');
    expect(await onHand(cairo, there)).toBe(5);
  });

  it('is changed under its version: a field left out is kept, null clears it, and its copies are taken afresh', async () => {
    const [cairo, pen, paper, toner] = [await store(), await item(), await item(), await item()];
    const created = await opened(
      cairo,
      [count(pen, 4, { unitCost: 12.5, notes: 'رف' }), count(paper, 2)],
      writer,
      { notes: 'أولى' },
    );
    const [first, second] = created.lines;
    const renamed = { ar: 'قلم جاف أحمر', en: 'Red pen' };
    await change('/items', pen, { name: renamed, unitId: box.id });
    await change('/warehouses', cairo, { name: { ar: 'مخزن الدور الأول', en: 'First floor' } });
    // As if its branch had been renamed since the draft was saved.
    await plant(created, { 'branch.name': { ar: 'اسم قديم', en: 'Old name' } });

    const noted = got(await edit(third, created, { notes: 'ثانية' }));
    expect(noted).toMatchObject({
      version: 1,
      notes: 'ثانية',
      asOfDate: created.asOfDate,
      createdByUserId: writer.id,
      warehouse: { name: { ar: 'مخزن الدور الأول' } },
      branchName: { ar: 'فرع أ' },
    });
    // The four were counted in pieces, and stay so: nobody has said how many boxes they are.
    const boxes = { unitId: box.id, unitName: box.name };
    expect(first).toMatchObject({ unitId: piece.id, unitNow: null });
    expect(noted.lines).toEqual([{ ...first, itemName: renamed, unitNow: boxes }, second]);

    // Lines sent are the whole list: an item sent again keeps its line, in whatever letters its id comes.
    const relined = got(
      await edit(writer, noted, {
        lines: [count(toner, 1), count({ id: pen.id.toUpperCase() }, 6, { unitId: box.id })],
      }),
    );
    expect(relined.notes).toBe('ثانية');
    expect(relined.lines).toMatchObject([
      { itemId: toner.id, qty: 1, unitId: piece.id },
      {
        lineId: first?.lineId,
        itemId: pen.id,
        qty: 6,
        ...boxes,
        unitNow: null,
        unitCost: null,
        notes: null,
      },
    ]);
    expect([first?.lineId, second?.lineId]).not.toContain(relined.lines[0]?.lineId);
    const yesterday = addDaysYmd(today(), -1);
    const dated = got(await edit(writer, relined, { asOfDate: yesterday, notes: null }));
    expect(dated).toMatchObject({ asOfDate: yesterday, notes: null, lines: relined.lines });
    const emptied = got(await edit(writer, dated, { lines: [] }));
    expect(emptied).toMatchObject({ lineCount: 0, lines: [] });
    expect(
      (await trail(created)).slice(1).map(({ changes }) => changes.map(({ field }) => field)),
    ).toEqual([['notes'], ['lines'], ['asOfDate', 'notes'], ['lines']]);
  });

  it('a figure stands in the unit its counter was shown: the item’s own, or the one it was counted in', async () => {
    const [cairo, pen, paper] = [await store(), await item(), await item()];
    const inBoxes = (one: { id: string }, qty: number) => count(one, qty, { unitId: box.id });
    // Counted in boxes, of an item that never was.
    const changed = [409, 'ADMINISTRATION_ITEM_UNIT_CHANGED'] as const;
    refused(await write(writer, cairo, [count(pen), inBoxes(paper, 5)]), ...changed, [
      'lines.1.itemId:unitChanged',
    ]);
    const doc = await opened(cairo, [count(pen, 40, { unitCost: 2 })]);
    const boxedPen = await change('/items', pen, { unitId: box.id });
    await change('/items', paper, { unitId: box.id });
    // Its own line keeps its pieces. One that a form open before the change adds has none to keep.
    const kept = got(await edit(third, doc, { lines: [count(pen, 41)] }));
    expect(kept.lines).toMatchObject([
      { lineId: doc.lines[0]?.lineId, qty: 41, unitId: piece.id, unitNow: { unitId: box.id } },
    ]);
    await leaves(kept, async () => {
      refused(await edit(third, kept, { lines: [count(pen, 41), count(paper)] }), ...changed, [
        'lines.1.itemId:unitChanged',
      ]);
    });
    // Counted again in boxes, it does not go back to pieces.
    const boxed = got(await edit(third, kept, { lines: [inBoxes(pen, 2)] }));
    expect(boxed.lines).toMatchObject([
      { lineId: doc.lines[0]?.lineId, qty: 2, unitId: box.id, unitNow: null },
    ]);
    refused(await edit(third, boxed, { lines: [count(pen, 41)] }), ...changed, [
      'lines.0.itemId:unitChanged',
    ]);
    // Ended, it asks nobody for its items' units any more.
    await change('/items', boxedPen, { unitId: piece.id });
    expect((await shown(boxed)).lines[0]?.unitNow?.unitId).toBe(piece.id);
    expect(got(await cancel(third, boxed)).lines[0]).toMatchObject({
      unitId: box.id,
      unitNow: null,
    });
  });

  it('is judged on what an edit sends: the status, the version, the store, then its lines and its day', async () => {
    const [cairo, pen, moved, retired] = [await store(), await item(), await item(), await item()];
    const doc = await opened(cairo, [count(pen), count(moved), count(retired)]);
    await holding(cairo, moved, 1);
    await change('/items', retired, { isActive: false });
    const stale = { ...doc, version: 7 };
    await leaves(doc, async () => {
      refused(await edit(writer, stale, { lines: [count(nowhere())] }), 409, 'STALE_DOCUMENT');
      // No store retires under a draft (below), so this is what a race of the two would leave.
      await plantStore(cairo, { isActive: false });
      refused(await edit(writer, doc, { lines: [count(nowhere())] }), 422, RETIRED, [
        'warehouseId:inactive',
      ]);
      await plantStore(cairo, { isActive: true });
      refused(await edit(writer, doc, { lines: [count(nowhere())] }), 404, 'NOT_FOUND');
      refused(await edit(writer, doc, { lines: [count(retired), count(moved)] }), 422, RETIRED, [
        'lines.0.itemId:inactive',
      ]);
      refused(
        await edit(writer, doc, { asOfDate: tomorrow(), lines: [count(pen), count(pen)] }),
        422,
        BLOCKED,
        ['asOfDate:future', 'lines.1.itemId:duplicateItem'],
      );
      refused(await edit(writer, doc, { asOfDate: tomorrow() }), 422, BLOCKED, ['asOfDate:future']);
      refused(await edit(writer, doc, { lines: [count(pen), count(moved)] }), 422, NOT_FIRST, [
        'lines.1.itemId:alreadyMoved',
      ]);
    });
    // Lines left out are not asked again: the posting asks them.
    const noted = got(await edit(writer, doc, { notes: 'x' }));
    expect(noted.lineCount).toBe(3);
    const ended = got(await cancel(writer, noted));
    refused(await edit(writer, stale, { notes: 'y' }), 422, NOT_IN_STATUS, ['status:cancelled']);
    expect(ended.version).toBe(2);
  });
});

describe('a cancel, and what has ended', () => {
  it('ends a draft for good, by anybody who holds the key and without a reason, and frees its items', async () => {
    const [cairo, pen] = [await store(), await item()];
    const doc = await opened(cairo, [count(pen)]);
    refused(await cancel(third, { ...doc, version: 7 }), 409, 'STALE_DOCUMENT');
    refused(await cancel(third, { ...nowhere(), version: 0 }), 404, 'NOT_FOUND');
    let ended: Detail | undefined;
    expect(
      await toldBy(async () => {
        ended = got(await cancel(third, doc));
      }),
    ).toEqual([topicRoom(OPENINGS_TOPIC), branchTopicRoom(OPENINGS_TOPIC, world.branchAId)]);
    expect(ended).toEqual({
      ...doc,
      status: 'cancelled',
      cancelledAt: expect.any(String) as string,
      cancelledByUserId: third.id,
      version: 1,
      availableActions: [],
    });
    expect((await trail(doc)).at(-1)).toMatchObject({
      action: 'cancel',
      changes: [{ field: 'status', old: 'draft', new: 'cancelled' }],
    });
    expect(got(await post(poster, await opened(cairo, [count(pen)]))).status).toBe('posted');
  });

  it('nothing is written on one that is posted or cancelled, by any of its routes, at any version', async () => {
    const [cairo, pen] = [await store(), await item()];
    const filed = got(await attach(writer, await opened(cairo, [count(pen)])), 201);
    const other = got(await attach(writer, await opened(cairo, [])), 201);
    for (const ended of [got(await post(poster, filed)), got(await cancel(writer, other))]) {
      await leaves(ended, async () => {
        for (const doc of [ended, { ...ended, version: 0 }]) {
          for (const res of [
            await edit(third, doc, { notes: 'x' }),
            await post(third, doc),
            await cancel(third, doc),
            await attach(third, doc),
            await takeOff(third, doc),
          ]) {
            refused(res, 422, NOT_IN_STATUS, [`status:${ended.status}`]);
          }
        }
      });
    }
  });
});

describe('its evidence, the counted sheet (P5 plan §4.3)', () => {
  const filesOf = ({ id }: { id: string }) =>
    FileModel.find({ 'entityRef.entityType': 'openingBalance', 'entityRef.entityId': id })
      .sort({ _id: 1 })
      .lean()
      .exec();
  /** `other` lands once between an upload and the write that links it. */
  const beforeLinking = (other: () => Promise<unknown>): void => {
    const push = openings.pushAttachment.bind(openings);
    vi.spyOn(openings, 'pushAttachment').mockImplementationOnce(async (...asked) => {
      await other();
      return push(...asked);
    });
  };
  const withdrawn = async (doc: Detail): Promise<void> => {
    expect((await filesOf(doc)).map(({ isDeleted }) => isDeleted)).toEqual([true]);
  };
  /** The platform's own routes of one file, as a person who holds its keys. */
  const platform = (who: Person, fileId: unknown) => {
    const signed = (req: request.Test) => req.set('Authorization', `Bearer ${who.token}`);
    const path = `/api/v1/platform/files/${String(fileId)}`;
    return {
      read: () => signed(request(world.app).get(path)),
      replace: () =>
        signed(request(world.app).post(`${path}/replace`)).attach(
          'file',
          Buffer.from('%PDF-1.4 another'),
          { filename: 'another.pdf', contentType: 'application/pdf' },
        ),
      archive: () => signed(request(world.app).post(`${path}/archive`)),
      delete: () => signed(request(world.app).delete(path)),
    };
  };

  it('is filed under a draft by its version, read by whoever reads the record, and taken off', async () => {
    const doc = await opened(await store(), []);
    const filed = got(await attach(writer, doc), 201);
    expect(filed.version).toBe(1);
    expect(filed.attachments).toMatchObject([
      {
        categoryKey: EVIDENCE,
        label: 'ورقة الجرد',
        fileName: 'ورقة الجرد.pdf',
        mime: 'application/pdf',
        addedByUserId: writer.id,
        scanStatus: 'unscanned',
      },
    ]);
    expect(filed.attachments[0]).not.toHaveProperty('fileId');
    expect((await filesOf(doc)).map(({ entityRef }) => entityRef)).toEqual([
      { moduleId: 'administration', entityType: 'openingBalance', entityId: doc.id },
    ]);
    const bytes = await as(reader).get(sheet(filed)).buffer(true);
    expect(bytes.status).toBe(200);
    expect(bytes.headers['cache-control']).toBe('private, no-store');
    refused(await attach(writer, doc), 409, 'STALE_DOCUMENT');
    refused(await takeOff(writer, { ...filed, version: 0 }), 409, 'STALE_DOCUMENT');
    const none = got(await takeOff(third, filed));
    expect(none).toMatchObject({ version: 2, attachments: [] });
    refused(await as(reader).get(sheet(filed)), 404, 'NOT_FOUND');
    refused(await takeOff(writer, { ...filed, version: 2 }), 404, 'NOT_FOUND');
    const label = `${EVIDENCE}:ورقة الجرد`;
    expect((await trail(doc)).slice(1).map(({ changes }) => changes)).toEqual([
      [{ field: 'attachment', old: null, new: label }],
      [{ field: 'attachment', old: label, new: null }],
    ]);
  });

  it('holds twenty and no more, and nothing is kept of the one refused', async () => {
    const doc = await opened(await store(), []);
    const entry = (i: number) => ({
      attachmentId: new Types.ObjectId(),
      fileId: new Types.ObjectId(),
      categoryKey: EVIDENCE,
      label: `ورقة ${String(i)}`,
      fileName: `${String(i)}.pdf`,
      mime: 'application/pdf',
      size: 1,
      addedByUserId: new Types.ObjectId(writer.id),
      addedAt: new Date(),
    });
    const most = ADMINISTRATION_MAX_LIST_ATTACHMENTS;
    const holdsAlready = (one: Detail, files: number) =>
      plant(one, { attachments: Array.from({ length: files }, (_, i) => entry(i)) });
    const isFull = (res: Answer) => {
      refused(res, 422, 'ADMINISTRATION_ATTACHMENT_LIMIT', ['attachments:limit']);
    };
    await holdsAlready(doc, most - 1);
    const full = got(await attach(writer, doc), 201);
    expect(full.attachments).toHaveLength(most);
    isFull(await attach(writer, full));
    expect(await filesOf(doc)).toHaveLength(1);

    // As a write that counted no version: the link holds the list to its bound too.
    const other = await opened(await store(), []);
    beforeLinking(() => holdsAlready(other, most));
    isFull(await attach(writer, other));
    await withdrawn(other);
  });

  it('is what the figures rest on: once posted, no route of the platform changes it', async () => {
    const [cairo, pen] = [await store(), await item()];
    const filed = got(await attach(writer, await opened(cairo, [count(pen)])), 201);
    const fileId = (await filesOf(filed))[0]?._id;
    // The key held in the branch alone reads it there, and writes on it no more than on the record.
    expect((await platform(local, fileId).read()).status).toBe(200);
    for (const one of ['replace', 'archive', 'delete'] as const) {
      refused(await platform(local, fileId)[one](), 403, 'FORBIDDEN');
    }
    const giza = await store({ branchId: world.branchBId });
    const there = got(await attach(writer, await opened(giza, [])), 201);
    refused(await platform(local, (await filesOf(there))[0]?._id).read(), 404, 'NOT_FOUND');
    // A draft's, the company's holder may still replace.
    expect((await platform(writer, fileId).replace()).status).toBe(201);

    const own = got(await attach(writer, await opened(cairo, [count(await item())])), 201);
    const listed = (await filesOf(own))[0]?._id;
    got(await post(poster, own));
    const none = got(await attach(writer, await opened(cairo, [])), 201);
    const cancelled = (await filesOf(none))[0]?._id;
    got(await cancel(writer, none));
    for (const one of ['replace', 'archive', 'delete'] as const) {
      refused(await platform(writer, listed)[one](), 403, 'FORBIDDEN');
      refused(await platform(writer, cancelled)[one](), 403, 'FORBIDDEN');
    }
    expect((await filesOf(own)).map(({ isDeleted, status }) => [isDeleted, status])).toEqual([
      [false, 'active'],
    ]);
    expect((await as(reader).get(sheet(own))).status).toBe(200);
  });

  it('that another act overtook is not filed, and the upload is taken back', async () => {
    const cairo = await store();
    const doc = await opened(cairo, [count(await item())]);
    beforeLinking(async () => got(await post(poster, doc)));
    refused(await attach(writer, doc), 422, NOT_IN_STATUS, ['status:posted']);
    await withdrawn(doc);
    expect((await shown(doc)).attachments).toEqual([]);

    // The link is held to the version and to the status, each by itself.
    const edited = await opened(cairo, []);
    beforeLinking(async () => got(await edit(third, edited, { notes: 'x' })));
    refused(await attach(writer, edited), 409, 'STALE_DOCUMENT');
    await withdrawn(edited);
    const ended = await opened(cairo, []);
    beforeLinking(() => plant(ended, { status: 'cancelled' }));
    refused(await attach(writer, ended), 422, NOT_IN_STATUS, ['status:cancelled']);
    await withdrawn(ended);

    // Posted a moment sooner, before the file was taken in, it takes none, and says why.
    const sooner = await opened(cairo, [count(await item())]);
    vi.spyOn(openings, 'ensureCollection').mockImplementationOnce(async () => {
      got(await post(poster, sooner));
    });
    refused(await attach(writer, sooner), 422, NOT_IN_STATUS, ['status:posted']);
    expect(await filesOf(sooner)).toEqual([]);

    const filed = got(await attach(writer, await opened(cairo, [count(await item())])), 201);
    const pull = openings.pullAttachment.bind(openings);
    vi.spyOn(openings, 'pullAttachment').mockImplementationOnce(async (...asked) => {
      got(await post(poster, filed));
      return pull(...asked);
    });
    refused(await takeOff(writer, filed), 422, NOT_IN_STATUS, ['status:posted']);
    expect((await shown(filed)).attachments).toHaveLength(1);
  });
});

describe('what the rest of the module answers to it', () => {
  it('the stores its form offers: those in use, to the company’s holder of the key alone', async () => {
    const [cairo, giza] = [
      await store(),
      // Made second, and first by its code.
      await store({ branchId: world.branchBId, code: 'AA-0004' }),
    ];
    const retired: AdministrationWarehouseDto = await change('/warehouses', await store(), {
      isActive: false,
    });
    const ask = (who: Person, kind: string, branch?: string) =>
      as(who, branch).get(`/warehouses/writable?for=${kind}`);
    const ids = async (who: Person, branch?: string, kind = 'openingBalance') =>
      answered<AdministrationWritableWarehouseDto[]>(await ask(who, kind, branch))
        .map(({ warehouseId }) => warehouseId)
        .filter((id) => [cairo.id, giza.id, retired.id].includes(id));
    expect(await ids(writer)).toEqual([giza.id, cairo.id]);
    expect(await ids(blind)).toEqual([giza.id, cairo.id]);
    expect(await ids(writer, world.branchBId)).toEqual([giza.id]);
    // It never offers what a create would refuse.
    for (const who of [local, department]) {
      expect(data<unknown[]>(await ask(who, 'openingBalance'))).toEqual([]);
    }
    // Each document's own key, though one route serves them both.
    refused(await ask(keeper, 'openingBalance'), 403, 'FORBIDDEN');
    refused(await ask(writer, 'stockAdjustment'), 403, 'FORBIDDEN');
    refused(await ask(reader, 'openingBalance'), 403, 'FORBIDDEN');
    expect(await ids(keeper, undefined, 'stockAdjustment')).toEqual([cairo.id]);
    expect((await ask(writer, 'goodsReceipt')).status).toBe(400);
  });

  it('the items its form searches open to its key alone, for reading', async () => {
    const group = await made<AdministrationItemCategoryDto>('/item-categories', {
      name: { ar: 'أصناف الافتتاح', en: 'Opened items' },
    });
    const own = { categoryId: group.id };
    const [pen, service] = [await item(own), await item({ ...own, stockTracked: false })];
    const found = async (who: Person, query = '') =>
      answered<AdministrationItemDto[]>(
        await as(who).get(`/items?categoryId=${group.id}${query}`),
      ).map(({ id }) => id);
    expect((await found(blind)).sort()).toEqual([pen.id, service.id].sort());
    expect(await found(blind, `&stockTracked=true&search=${pen.code}`)).toEqual([pen.id]);
    expect(answered<AdministrationItemDto>(await as(blind).get(`/items/${pen.id}`)).id).toBe(
      pen.id,
    );
    refused(await as(reader).get('/items'), 403, 'FORBIDDEN');
    refused(await as(blind).post('/items', {}), 403, 'FORBIDDEN');
  });

  it('a store does not retire under a draft, nor over what one brought in; a cancelled one does not hold it', async () => {
    const [cairo, pen] = [await store(), await item()];
    const retire = () =>
      administrationApi(world.app, world.adminToken).patch(`/warehouses/${cairo.id}`, {
        version: 0,
        isActive: false,
      });
    const blocked = async (...why: string[]) => {
      refused(await retire(), 422, 'ADMINISTRATION_DEACTIVATION_BLOCKED', why);
    };
    const first = await opened(cairo, []);
    await blocked('isActive:openDocument');
    got(await cancel(writer, first));
    const second = await opened(cairo, [count(pen, 2)]);
    await blocked('isActive:openDocument');
    // Posted as the retirement asks whether a draft still stands: the stock, asked after, answers for it.
    const names = openings.namesWarehouse.bind(openings);
    vi.spyOn(openings, 'namesWarehouse').mockImplementationOnce(async (...asked) => {
      got(await post(poster, second));
      return names(...asked);
    });
    await blocked('isActive:holdsStock');
    // Taken out again, nothing is left to hold it: the posted opening is of the past.
    await adjusted(await adjustment(cairo, [out(pen, 2)]));
    answered(await retire());
  });
});
