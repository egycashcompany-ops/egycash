// The posting of a store's opening balances, over real HTTP, real grants and a real database (P5 plan §7.2,
// §7.7, §7.12, §12.2; P5.4; ADR-050): the whole path from the count to the balance, the second person who
// posts, what the ledger refuses, and two acts at once. The draft and its readers are
// `administration-opening-balances.spec.ts`'s, the ledger itself `administration-stock.spec.ts`'s.
//
// What a mocked spec cannot see: a number, a status and a hundred movements written together or not at
// all; a posting that meets an edit, a cancel, another posting, or stock that came first; and an attempt
// that the database undoes and that is run again.
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AdministrationEvents,
  branchTopicRoom,
  topicRoom,
  type AdministrationItemDto,
  type AdministrationOpeningBalanceDto,
  type EventEnvelope,
} from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { subscribe } from '../../src/platform/kernel/event-bus';
import { administrationItemRepository as items } from '../../src/modules/administration/catalog/items/item.repository';
import { addDaysYmd, cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import { administrationOpeningBalanceRepository as openings } from '../../src/modules/administration/warehouses/opening-balances/opening-balance.repository';
import { AdministrationStockBalanceModel } from '../../src/modules/administration/warehouses/stock/stock-balance.model';
import { administrationStockMovementRepository as ledger } from '../../src/modules/administration/warehouses/stock/stock-movement.repository';
import { administrationApi, stopAdministration } from './helpers/administration-fixtures';
import {
  BASE,
  BLOCKED,
  NOT_FIRST,
  NOT_IN_STATUS,
  OPEN,
  OPENINGS_TOPIC,
  PAIR,
  STOCK_TOPIC,
  attach,
  balance,
  bootOpenings,
  cancel,
  count,
  edit,
  got,
  lastNumber,
  leaves,
  movementsOf,
  nowhere,
  numbered,
  onHand,
  opened,
  openingsHeldAfterEach,
  plant,
  plantStore,
  post,
  rowOf,
  shown,
  statuses,
  takeOff,
  today,
  toldBy,
  trail,
  versionOf,
  write,
  type Detail,
  type OpeningWorld,
} from './helpers/opening-balance-world';
import {
  EVIDENCE,
  actsOf,
  answered,
  as,
  atLastRung,
  change,
  decide,
  draft as adjustment,
  holding,
  into,
  item,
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
let companyHead: Person;
let writer: Person;
let poster: Person;
let third: Person;
const heard: EventEnvelope[] = [];

beforeAll(async () => {
  ({ world, piece, box, companyHead, writer, poster, third } = await bootOpenings(
    'opening-balance-postings',
  ));
  for (const name of Object.values(AdministrationEvents)) {
    subscribe(name, `opening-postings-integration-${name}`, (envelope) => {
      heard.push(envelope);
    });
  }
}, 300_000);

afterAll(async () => {
  await stopAdministration();
}, 60_000);

afterEach(openingsHeldAfterEach);

describe('from the count to the balance (P5 plan §7.7)', () => {
  it('one writes it, changes it and files its sheet, and another posts it: what each step leaves', async () => {
    const [cairo, pen, paper, toner] = [
      await store(),
      await item(),
      await item(),
      // Seven of it come in under its minimum: nothing went down to it, so nobody is told.
      await item({ minQty: 9 }),
    ];
    const openingRooms = [
      topicRoom(OPENINGS_TOPIC),
      branchTopicRoom(OPENINGS_TOPIC, world.branchAId),
    ];
    let doc: Detail | undefined;
    // The audit row tells the company's room, and the act's own signal that room and the branch's.
    expect(
      await toldBy(async () => {
        doc = await opened(
          cairo,
          [count(pen, 40, { unitCost: 12.5, notes: ' من الرف الأول ' }), count(paper, 3)],
          writer,
          { notes: 'جرد أول المدة' },
        );
      }),
    ).toEqual([topicRoom(OPENINGS_TOPIC), ...openingRooms]);
    const created = doc as Detail;
    const name = { ar: 'م م', en: 'T T' };
    const row = {
      id: created.id,
      number: null,
      status: 'draft',
      warehouse: {
        warehouseId: cairo.id,
        code: cairo.code,
        name: cairo.name,
        branchName: { ar: 'فرع أ', en: 'Branch A' },
      },
      branchId: world.branchAId,
      branchName: { ar: 'فرع أ', en: 'Branch A' },
      asOfDate: today(),
      lineCount: 2,
      postedAt: null,
      createdByUserId: writer.id,
      createdAt: created.createdAt,
      version: 0,
    };
    expect(created).toEqual({
      ...row,
      businessDate: null,
      currency: 'EGP',
      notes: 'جرد أول المدة',
      lines: [
        {
          lineId: created.lines[0]?.lineId,
          itemId: pen.id,
          itemCode: pen.code,
          itemName: pen.name,
          unitId: piece.id,
          unitName: piece.name,
          qty: 40,
          unitCost: 12.5,
          notes: 'من الرف الأول',
          unitNow: null,
        },
        {
          lineId: created.lines[1]?.lineId,
          itemId: paper.id,
          itemCode: paper.code,
          itemName: paper.name,
          unitId: piece.id,
          unitName: piece.name,
          qty: 3,
          // Nobody typed one: null, and not nought.
          unitCost: null,
          notes: null,
          unitNow: null,
        },
      ],
      showsCosts: true,
      preparedBy: [{ userId: writer.id, name }],
      attachments: [],
      postedByUserId: null,
      cancelledAt: null,
      cancelledByUserId: null,
      availableActions: [
        { key: 'edit', permission: OPEN, enabled: true, reason: null },
        { key: 'post', permission: OPEN, enabled: false, reason: 'separationOfDuties' },
        { key: 'cancel', permission: OPEN, enabled: true, reason: null },
      ],
    });
    expect((await rowOf(created)).lines[0]?.unitCostMinor).toBe(1250);

    const yesterday = addDaysYmd(today(), -1);
    const edited = got(
      await edit(writer, created, {
        asOfDate: yesterday,
        lines: [count(toner, 7, { unitCost: 0 }), count(pen, 41, { unitCost: 12.5 })],
      }),
    );
    expect(edited).toMatchObject({ version: 1, asOfDate: yesterday, notes: 'جرد أول المدة' });
    expect(edited.lines.map(({ itemId, qty, unitCost }) => [itemId, qty, unitCost])).toEqual([
      [toner.id, 7, 0],
      [pen.id, 41, 12.5],
    ]);
    const filed = got(await attach(writer, edited), 201);
    expect(filed).toMatchObject({ version: 2, attachments: [{ label: 'ورقة الجرد' }] });
    // A draft moves nothing, and makes no row of stock.
    expect(await AdministrationStockBalanceModel.countDocuments({ warehouseId: cairo.id })).toBe(0);

    const number = numbered((await lastNumber()) + 1);
    let done: Detail | undefined;
    expect(
      await toldBy(async () => {
        done = got(await post(poster, filed));
      }),
    ).toEqual([
      ...openingRooms,
      topicRoom(STOCK_TOPIC),
      branchTopicRoom(STOCK_TOPIC, world.branchAId),
    ]);
    const posted = done as Detail;
    expect(posted).toEqual({
      ...filed,
      status: 'posted',
      number,
      businessDate: cairoYmd(new Date(posted.postedAt ?? 0)),
      postedAt: expect.any(String) as string,
      postedByUserId: poster.id,
      version: 3,
      availableActions: [],
    });
    expect(await shown(created, poster)).toEqual(posted);

    const instant = new Date(posted.postedAt ?? 0);
    const written = await movementsOf(created);
    const byLine = (one: (typeof written)[number]) => String(one.source.lineId);
    expect(new Map(written.map((one) => [byLine(one), one]))).toEqual(
      new Map(
        posted.lines.map(({ lineId, itemId, qty, unitCost }) => [
          lineId,
          expect.objectContaining({
            warehouseId: new Types.ObjectId(cairo.id),
            itemId: new Types.ObjectId(itemId),
            branchId: new Types.ObjectId(world.branchAId),
            kind: 'openingBalance',
            bucket: 'onHand',
            direction: 'in',
            qty,
            source: {
              docType: 'openingBalance',
              docId: new Types.ObjectId(created.id),
              docNumber: number,
              lineId: new Types.ObjectId(lineId),
            },
            at: instant,
            moveSeq: 1,
            byUserId: new Types.ObjectId(poster.id),
            reasonCode: null,
            reason: null,
            unitCostMinor: (unitCost ?? 0) * 100,
            currency: 'EGP',
          }) as unknown,
        ]),
      ),
    );
    for (const [one, qty] of [
      [pen, 41],
      [toner, 7],
    ] as const) {
      expect(await balance(cairo, one)).toMatchObject({
        onHandQty: qty,
        moveSeq: 1,
        lastMovementAt: instant,
        branchId: new Types.ObjectId(world.branchAId),
      });
    }
    // An item that moves for the first time in the store takes a new version; one left out does not.
    expect([await versionOf(pen), await versionOf(toner), await versionOf(paper)]).toEqual([
      1, 1, 0,
    ]);

    const rows = await trail(created);
    const unitId = piece.id;
    expect(rows.map(({ action, actor }) => [action, String(actor.userId)])).toEqual([
      ['create', writer.id],
      ['update', writer.id],
      ['update', writer.id],
      ['receive', poster.id],
    ]);
    expect(rows.slice(1).map(({ changes }) => changes)).toEqual([
      [
        { field: 'asOfDate', old: today(), new: yesterday },
        {
          field: 'lines',
          old: [
            { itemCode: pen.code, unitId, qty: 40, unitCostMinor: 1250, notes: 'من الرف الأول' },
            { itemCode: paper.code, unitId, qty: 3, unitCostMinor: null, notes: null },
          ],
          new: [
            { itemCode: toner.code, unitId, qty: 7, unitCostMinor: 0, notes: null },
            { itemCode: pen.code, unitId, qty: 41, unitCostMinor: 1250, notes: null },
          ],
        },
      ],
      [{ field: 'attachment', old: null, new: `${EVIDENCE}:ورقة الجرد` }],
      [
        { field: 'status', old: 'draft', new: 'posted' },
        { field: 'number', old: null, new: number },
        { field: 'warehouse', old: null, new: cairo.code },
        { field: 'asOfDate', old: null, new: yesterday },
        {
          field: 'lines',
          old: null,
          new: [
            { itemCode: toner.code, qty: 7, unitCostMinor: 0 },
            { itemCode: pen.code, qty: 41, unitCostMinor: 1250 },
          ],
        },
      ],
    ]);
    // An opening is no event of the module, and what came in by it is none either.
    const named = [created, cairo, pen, paper, toner].map(({ id }) => id);
    expect(
      heard.filter(({ payload }) => named.some((id) => JSON.stringify(payload).includes(id))),
    ).toEqual([]);
  });

  it('a store takes as many as it needs, a hundred lines each, and one refused at its last line leaves nothing', async () => {
    const cairo = await store();
    const items: AdministrationItemDto[] = [];
    for (let i = 0; i < 101; i += 1) items.push(await item());
    const [first, last] = [items[0], items[99]] as [AdministrationItemDto, AdministrationItemDto];
    expect(
      (
        await write(
          writer,
          cairo,
          items.map((one) => count(one)),
        )
      ).status,
    ).toBe(400);
    const full = await opened(
      cairo,
      items.slice(0, 100).map((one) => count(one)),
    );
    expect(full.lineCount).toBe(100);

    // The ledger meets the rows in the items' order: the ninety-nine before this one are written by then.
    await holding(cairo, last, 1, 'goodsReceipt');
    await leaves(full, async () => {
      refused(await post(poster, full), 422, NOT_FIRST, ['lines.99.itemId:alreadyMoved']);
    });
    expect(await shown(full)).toEqual(full);
    expect(await balance(cairo, first)).toMatchObject({
      onHandQty: 0,
      moveSeq: 0,
      lastMovementAt: null,
    });
    expect(await versionOf(first)).toBe(0);

    // Without that line it posts: the rows made for the posting that was refused are no movement.
    const rest = got(
      await edit(writer, full, { lines: items.slice(0, 99).map((one) => count(one)) }),
    );
    const number = await lastNumber();
    expect(got(await post(poster, rest)).number).toBe(numbered(number + 1));
    expect(await movementsOf(full)).toHaveLength(99);
    const second = await opened(cairo, [count(items[100] as AdministrationItemDto, 8)]);
    expect(got(await post(poster, second)).number).toBe(numbered(number + 2));
    expect(await onHand(cairo, items[100] as AdministrationItemDto)).toBe(8);
  }, 120_000);

  it('takes its number, its date and the last day of a count from Cairo’s calendar, at the turn of the year', async () => {
    const [cairo, pen] = [await store(), await item()];
    const year = Number(today().slice(0, 4));
    const newYear = `${String(year + 1)}-01-01`;
    // Half past midnight in Cairo, and still last year by UTC's clock.
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date(`${String(year)}-12-31T22:30:00.000Z`),
      shouldAdvanceTime: true,
    });
    const now = async (who: Person): Promise<Person> => ({
      ...who,
      token: await world.login(who.email),
    });
    const [by, second] = [await now(writer), await now(poster)];
    refused(
      await write(by, cairo, [count(pen)], { asOfDate: addDaysYmd(newYear, 1) }),
      422,
      BLOCKED,
      ['asOfDate:future'],
    );
    const doc = await opened(cairo, [count(pen)], by, { asOfDate: newYear });
    const posted = got(await post(second, doc));
    expect(posted).toMatchObject({
      number: `OB-${String(year + 1)}-000001`,
      businessDate: newYear,
      asOfDate: newYear,
      postedAt: expect.stringMatching(new RegExp(`^${String(year)}-12-31T22:3`)) as string,
    });
    const on = async (day: string) =>
      answered<AdministrationOpeningBalanceDto[]>(
        await as(by).get(`${BASE}?warehouseId=${cairo.id}&from=${day}&to=${day}`),
      ).map(({ id }) => id);
    expect(await on(newYear)).toEqual([doc.id]);
    expect(await on(addDaysYmd(newYear, -1))).toEqual([]);
  });
});

describe('whoever prepared one never posts it (OB1; P5 plan §7.12)', () => {
  it('binds its writer and each who edited it, whatever came between, and nobody who only filed its sheet', async () => {
    const [cairo, pen] = [await store(), await item()];
    const doc = await opened(cairo, [count(pen)]);
    refused(await post(writer, doc), 403, PAIR, ['actor:OB1']);
    // An edit that changed nothing is an edit all the same; the trail has no row of it.
    const looked = got(await edit(third, doc, {}));
    expect(await trail(doc)).toHaveLength(1);
    const again = got(await edit(writer, looked, { notes: 'x' }));
    const filed = got(await attach(poster, again), 201);
    expect(filed.preparedBy.map(({ userId }) => userId)).toEqual([writer.id, third.id]);
    const filedAgain = got(await takeOff(poster, filed));
    const acts = async (who: Person, branch?: string) =>
      actsOf(await shown(filedAgain, who, branch));
    for (const who of [writer, third]) {
      await leaves(filedAgain, async () => {
        refused(await post(who, filedAgain), 403, PAIR, ['actor:OB1']);
      });
      expect(await acts(who)).toEqual(['edit:on', 'post:separationOfDuties', 'cancel:on']);
    }
    expect(await acts(poster)).toEqual(['edit:on', 'post:on', 'cancel:on']);
    expect(got(await post(poster, filedAgain)).postedByUserId).toBe(poster.id);
  });

  it('binds the administrator too, and still names one whose account is gone', async () => {
    const [cairo, pen] = [await store(), await item()];
    const admin: Person = { id: world.adminId, email: '', token: world.adminToken };
    const own = await opened(cairo, [count(pen)], admin);
    refused(await post(admin, own), 403, PAIR, ['actor:OB1']);
    // What is left of an editor whose account was deleted since.
    const gone = new Types.ObjectId();
    await plant(own, { preparedByUserIds: [new Types.ObjectId(admin.id), gone] });
    expect((await shown(own)).preparedBy).toEqual([
      { userId: admin.id, name: { ar: 'م م', en: 'T T' } },
      { userId: String(gone), name: null },
    ]);
    const other = await opened(cairo, [count(await item())]);
    expect(got(await post(admin, other)).postedByUserId).toBe(admin.id);
  });

  it('comes after the status and the version, and before what the draft lacks', async () => {
    const [cairo, pen] = [await store(), await item()];
    const empty = await opened(cairo, []);
    const stale = { ...empty, version: 7 };
    await leaves(empty, async () => {
      refused(await post(writer, { ...nowhere(), version: 0 }), 404, 'NOT_FOUND');
      refused(await post(writer, stale), 409, 'STALE_DOCUMENT');
      refused(await post(writer, empty), 403, PAIR, ['actor:OB1']);
      refused(await post(poster, empty), 422, BLOCKED, ['lines:noLines']);
    });
    const done = got(await post(poster, got(await edit(writer, empty, { lines: [count(pen)] }))));
    refused(await post(writer, stale), 422, NOT_IN_STATUS, ['status:posted']);
    expect(done.version).toBe(2);
  });
});

describe('a posting that the ledger refuses, or that cannot be written', () => {
  it('leaves the draft as it was: an item retired, no longer kept, or counted in another unit since', async () => {
    const cairo = await store();
    for (const [set, status, code, why] of [
      [{ isActive: false }, 422, 'ADMINISTRATION_ITEM_INACTIVE', 'inactive'],
      [{ stockTracked: false }, 422, BLOCKED, 'notStocked'],
      [{ unitId: box.id }, 409, 'ADMINISTRATION_ITEM_UNIT_CHANGED', 'unitChanged'],
    ] as const) {
      const [pen, paper] = [await item(), await item()];
      const doc = await opened(cairo, [count(pen), count(paper)]);
      await change('/items', paper, set);
      await leaves(doc, async () => {
        refused(await post(poster, doc), status, code, [`lines.1.itemId:${why}`]);
      });
      expect(await onHand(cairo, pen)).toBe(0);
      if (why !== 'unitChanged') continue;
      // A save that says nothing of the lines leaves them in the old unit, and is refused as before.
      const noted = got(await edit(third, doc, { notes: 'روجع' }));
      refused(await post(poster, noted), status, code, [`lines.1.itemId:${why}`]);
      // Nor does one that sends them as they were counted.
      const same = got(await edit(third, noted, { lines: [count(pen), count(paper)] }));
      expect(same.lines[1]).toMatchObject({ unitId: piece.id, unitNow: { unitId: box.id } });
      refused(await post(poster, same), status, code, [`lines.1.itemId:${why}`]);
      // Counted again in the new unit, of the same figure too: the trail says so, and it posts.
      const inBoxes = count(paper, 5, { unitId: box.id });
      const again = got(await edit(third, same, { lines: [count(pen), inBoxes] }));
      expect(again.lines.map(({ unitId }) => unitId)).toEqual([piece.id, box.id]);
      expect((await trail(doc)).slice(1).map(({ changes }) => changes)).toMatchObject([
        [{ field: 'notes' }],
        [{ field: 'lines', old: [{}, { unitId: piece.id }], new: [{}, { unitId: box.id }] }],
      ]);
      expect(got(await post(poster, again)).status).toBe('posted');
    }
  });

  it('is undone with its status and its number when its movements cannot be written', async () => {
    const [cairo, pen] = [await store(), await item()];
    const doc = await opened(cairo, [count(pen)]);
    vi.spyOn(ledger, 'insertLegs').mockRejectedValueOnce(new Error('the disk is full'));
    await leaves(doc, async () => {
      expect((await post(poster, doc)).status).toBe(500);
    });
    expect(await balance(cairo, pen)).toMatchObject({ onHandQty: 0, moveSeq: 0 });
    expect(got(await post(poster, doc)).status).toBe('posted');
  });

  it('is run again whole when the database undoes an attempt: one number, one movement, one instant', async () => {
    const [cairo, pen] = [await store(), await item()];
    const doc = await opened(cairo, [count(pen)]);
    const number = numbered((await lastNumber()) + 1);
    const insert = ledger.insertLegs.bind(ledger);
    let met = 0;
    const spy = vi.spyOn(ledger, 'insertLegs').mockImplementationOnce(async (...asked) => {
      await insert(...asked);
      // The item is edited after this attempt read it, so its own write of the item conflicts.
      await change('/items', pen, { minQty: 4 });
      met = Date.now();
    });
    const posted = got(await post(poster, doc));
    expect(spy).toHaveBeenCalledTimes(2);
    expect(posted.number).toBe(number);
    // The instant is of the attempt that stood.
    expect(Date.parse(posted.postedAt ?? '')).toBeGreaterThanOrEqual(met);
    expect(await movementsOf(doc)).toHaveLength(1);
    expect(await balance(cairo, pen)).toMatchObject({ onHandQty: 5, moveSeq: 1 });
    expect(await versionOf(pen), 'the edit, and the first movement').toBe(2);
  });
});

describe('two acts at once (P5 plan §12.2)', () => {
  const HOOK = 'openingBalance.post.beforeWrite';
  /** `other` lands once between what an edit or a cancel has read and its write. */
  const overtaken = (other: () => Promise<unknown>): void => {
    vi.spyOn(openings, 'ensureCollection').mockImplementationOnce(async () => {
      await other();
    });
  };

  it('a posting that an edit overtook is stale, and its poster, if the edit was theirs, may no longer post', async () => {
    const [cairo, pen] = [await store(), await item()];
    const doc = await opened(cairo, [count(pen)]);
    setAdministrationHookForTests(HOOK, async () => {
      got(await edit(poster, doc, { lines: [count(pen, 9)] }));
    });
    refused(await post(poster, doc), 409, 'STALE_DOCUMENT');
    expect(await movementsOf(doc)).toEqual([]);
    const now = await shown(doc);
    expect(now).toMatchObject({ status: 'draft', number: null, lines: [{ qty: 9 }], version: 1 });
    refused(await post(poster, now), 403, PAIR, ['actor:OB1']);
    expect(got(await post(third, now)).status).toBe('posted');
    expect(await onHand(cairo, pen)).toBe(9);
  });

  it('a posting against a cancel, and against another of the same draft: the later says what it became', async () => {
    const cairo = await store();
    const first = await opened(cairo, [count(await item())]);
    setAdministrationHookForTests(HOOK, async () => {
      got(await cancel(writer, first));
    });
    refused(await post(poster, first), 422, NOT_IN_STATUS, ['status:cancelled']);
    expect(await movementsOf(first)).toEqual([]);

    // Not that its items had moved already, which its own twin did.
    const second = await opened(cairo, [count(await item())]);
    setAdministrationHookForTests(HOOK, async () => {
      got(await post(third, second));
    });
    refused(await post(poster, second), 422, NOT_IN_STATUS, ['status:posted']);
    expect(await movementsOf(second)).toHaveLength(1);
    expect((await shown(second)).postedByUserId).toBe(third.id);

    // As a write that counted no version: the posting holds the row to its status too.
    const last = await opened(cairo, [count(await item())]);
    setAdministrationHookForTests(HOOK, () => plant(last, { status: 'cancelled' }));
    refused(await post(poster, last), 422, NOT_IN_STATUS, ['status:cancelled']);
  });

  it('an edit or a cancel that another act overtook writes nothing, and its author prepared nothing', async () => {
    const [cairo, pen] = [await store(), await item()];
    const doc = await opened(cairo, [count(pen)]);
    overtaken(async () => got(await edit(writer, doc, { notes: 'أولى' })));
    refused(await edit(third, doc, { notes: 'ثانية' }), 409, 'STALE_DOCUMENT');
    const now = await shown(doc);
    expect(now).toMatchObject({ notes: 'أولى', version: 1, preparedBy: [{ userId: writer.id }] });
    expect(now.preparedBy).toHaveLength(1);
    overtaken(async () => got(await edit(writer, now, { notes: 'ثالثة' })));
    refused(await cancel(third, now), 409, 'STALE_DOCUMENT');

    const last = await shown(doc);
    overtaken(async () => got(await post(poster, last)));
    refused(await edit(writer, last, { lines: [] }), 422, NOT_IN_STATUS, ['status:posted']);
    const other = await opened(cairo, [count(await item())]);
    overtaken(async () => got(await post(poster, other)));
    refused(await cancel(writer, other), 422, NOT_IN_STATUS, ['status:posted']);
    // By its status alone, as a posting is.
    const ended = await opened(cairo, []);
    overtaken(() => plant(ended, { status: 'cancelled' }));
    refused(await edit(writer, ended, { notes: 'x' }), 422, NOT_IN_STATUS, ['status:cancelled']);
    expect([(await rowOf(doc)).lines.length, (await rowOf(other)).cancelledAt]).toEqual([1, null]);
  });

  it('stock that came first refuses the whole opening, and names each line of it that moved', async () => {
    const [cairo, pen, paper, toner] = [await store(), await item(), await item(), await item()];
    const doc = await opened(cairo, [count(pen), count(paper), count(toner)]);
    await leaves(doc, async () => {
      setAdministrationHookForTests(HOOK, async () => {
        await holding(cairo, toner, 1, 'goodsReceipt');
        await holding(cairo, pen, 2);
      });
      refused(await post(poster, doc), 422, NOT_FIRST, [
        'lines.0.itemId:alreadyMoved',
        'lines.2.itemId:alreadyMoved',
      ]);
    });
    expect(await onHand(cairo, paper)).toBe(0);
    const rest = got(await edit(writer, doc, { lines: [count(paper)] }));
    expect(got(await post(poster, rest)).status).toBe('posted');
  });

  it('an item edited, or a store retired, after the posting read them is judged as it then stands', async () => {
    const cairo = await store();
    const refusedAfter = async (
      before: (pen: AdministrationItemDto) => Promise<unknown>,
      ...[status, code, why]: [number, string, string]
    ) => {
      const pen = await item();
      const doc = await opened(cairo, [count(pen)]);
      await leaves(doc, async () => {
        setAdministrationHookForTests(HOOK, async () => {
          await before(pen);
        });
        refused(await post(poster, doc), status, code, [why]);
      });
    };
    const line = 'lines.0.itemId';
    await refusedAfter(
      (pen) => change('/items', pen, { unitId: box.id }),
      ...([409, 'ADMINISTRATION_ITEM_UNIT_CHANGED', `${line}:unitChanged`] as const),
    );
    await refusedAfter(
      (pen) => change('/items', pen, { stockTracked: false }),
      ...([422, BLOCKED, `${line}:notStocked`] as const),
    );
    await refusedAfter(
      (pen) => change('/items', pen, { isActive: false }),
      ...([422, 'ADMINISTRATION_ITEM_INACTIVE', `${line}:inactive`] as const),
    );
    // Written retired, since the act itself refuses while the draft stands.
    await refusedAfter(
      () => plantStore(cairo, { isActive: false }),
      ...([422, 'ADMINISTRATION_WAREHOUSE_INACTIVE', 'warehouseId:inactive'] as const),
    );
    await plantStore(cairo, { isActive: true });

    // The posting first, once the item's edit had found that nothing holds its unit: it meets the item's
    // new version, and read again, its lock.
    const pen = await item();
    const doc = await opened(cairo, [count(pen)]);
    const admin = administrationApi(world.app, world.adminToken);
    const patch = (version: number, body: Record<string, unknown>) =>
      admin.patch(`/items/${pen.id}`, { version, ...body });
    vi.spyOn(items, 'ensureCollection').mockImplementationOnce(async () => {
      got(await post(poster, doc));
    });
    refused(await patch(pen.version, { unitId: box.id }), 409, 'STALE_DOCUMENT');
    refused(await patch(1, { unitId: box.id }), 422, 'ADMINISTRATION_ITEM_UNIT_LOCKED', [
      'unitId:stockMovement',
    ]);
    refused(await patch(1, { stockTracked: false }), 422, 'ADMINISTRATION_ITEM_KIND_LOCKED', [
      'stockTracked:stockMovement',
    ]);
  });

  it('one draft posted three times together: posted once, under one number', async () => {
    const [cairo, pen] = [await store(), await item()];
    const doc = await opened(cairo, [count(pen, 6)]);
    const last = await lastNumber();
    const all = await Promise.all([post(poster, doc), post(third, doc), post(poster, doc)]);
    expect(statuses(all)).toEqual([200, 422, 422]);
    for (const res of all) {
      if (res.status !== 200) refused(res, 422, NOT_IN_STATUS, ['status:posted']);
    }
    expect(await lastNumber()).toBe(last + 1);
    expect(await movementsOf(doc)).toHaveLength(1);
    expect(await onHand(cairo, pen)).toBe(6);
  });

  it('two openings of one item together: one is posted, and the other stays a draft without a number', async () => {
    const [cairo, pen, paper, toner] = [await store(), await item(), await item(), await item()];
    const docs = [
      await opened(cairo, [count(paper, 1), count(pen, 2)]),
      await opened(cairo, [count(toner, 1), count(pen, 3)]),
    ] as const;
    const both = await Promise.all([post(poster, docs[0]), post(third, docs[1])]);
    expect(statuses(both)).toEqual([200, 422]);
    const [won, lost] = both[0].status === 200 ? [0, 1] : [1, 0];
    refused(both[lost] as Answer, 422, NOT_FIRST, ['lines.1.itemId:alreadyMoved']);
    expect(await onHand(cairo, pen)).toBe([2, 3][won as number]);
    const other = [paper, toner][lost as number] as AdministrationItemDto;
    expect(await onHand(cairo, other), 'the whole of it is refused').toBe(0);
    const left = await shown(docs[lost as 0 | 1]);
    expect(left).toEqual(docs[lost as 0 | 1]);
    const again = got(await edit(writer, left, { lines: [count(other)] }));
    expect(got(await post(poster, again)).number).toBe(numbered(await lastNumber()));
  });

  it('an opening and an adjustment of one item together: what lands first keeps its place', async () => {
    const [cairo, pen] = [await store(), await item()];
    const doc = await opened(cairo, [count(pen, 6)]);
    const passed = await atLastRung(await adjustment(cairo, [into(pen, 1)]));
    const [opening, approval] = await Promise.all([
      post(poster, doc),
      decide(companyHead, passed, 'approved'),
    ]);
    // An adjustment asks no first place, so it always lands.
    expect(approval.status).toBe(200);
    if (opening.status === 200) {
      expect((await movementsOf(doc)).map(({ moveSeq }) => moveSeq)).toEqual([1]);
    } else {
      refused(opening, 422, NOT_FIRST, ['lines.0.itemId:alreadyMoved']);
    }
    expect(await onHand(cairo, pen)).toBe(opening.status === 200 ? 7 : 1);
  });

  it('a posting beside an edit, and beside a cancel: one of the two lands', async () => {
    const cairo = await store();
    const edited = await opened(cairo, [count(await item())]);
    const [first, change_] = await Promise.all([
      post(poster, edited),
      edit(writer, edited, { notes: 'x' }),
    ]);
    if (first.status === 200) {
      refused(change_, 422, NOT_IN_STATUS, ['status:posted']);
    } else {
      refused(first, 409, 'STALE_DOCUMENT');
      expect(change_.status).toBe(200);
    }
    const ended = await opened(cairo, [count(await item())]);
    const [second, end] = await Promise.all([post(poster, ended), cancel(writer, ended)]);
    expect(statuses([second, end])).toEqual([200, 422]);
    refused(second.status === 200 ? end : second, 422, NOT_IN_STATUS, [
      `status:${second.status === 200 ? 'posted' : 'cancelled'}`,
    ]);
  });

  it('twenty postings of the series at once take twenty numbers in a row', async () => {
    const cairo = await store();
    const docs: Detail[] = [];
    for (let i = 0; i < 20; i += 1) docs.push(await opened(cairo, [count(await item(), i + 1)]));
    const last = await lastNumber();
    const answers = await Promise.all(docs.map((doc) => post(poster, doc)));
    expect(
      answers
        .map((res) => got(res).number)
        .sort((one, other) => (String(one) < String(other) ? -1 : 1)),
    ).toEqual(docs.map((_, i) => numbered(last + 1 + i)));
  }, 60_000);
});
