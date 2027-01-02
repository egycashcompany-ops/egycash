// Two acts at once around the posting of a stock return, over real HTTP and a real database (P6 plan §7.7,
// §12.2; P6.4b; ADR-050): the same draft posted, edited and cancelled; two returns of one issue; and what else
// writes the same store and the same balance, an issue of the same item among it. The posting itself is
// `administration-stock-return-postings.spec.ts`'s, over the same world.
//
// A race run freely may end either way, so what is asserted is the set of its answers, and what every case is
// held to after it (`returnsHeldAfterEach`). Where one order of the two is the point, the hook of the posting
// holds it still, between its last question and its transaction, while the other act is done.
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import { administrationStockIssueRepository as issues } from '../../src/modules/administration/warehouses/stock-issues/stock-issue.repository';
import { AdministrationWarehouseModel } from '../../src/modules/administration/warehouses/warehouses/warehouse.model';
import { stopAdministration } from './helpers/administration-fixtures';
import { movementsOf } from './helpers/goods-receipt-world';
import {
  BLOCKED,
  NOT_IN_STATUS,
  approved,
  draft as draftRequest,
  line as requestLine,
  stored as requestStored,
} from './helpers/material-request-world';
import { answered, refused, type Answer } from './helpers/stock-adjustment-world';
import { begun as issueBegun, post as postIssue, some } from './helpers/stock-issue-world';
import {
  back,
  begun,
  bootStockReturns,
  edit,
  givenOut,
  heldBy,
  letGo,
  numbersGiven,
  onHandOf,
  plantReturn,
  post,
  posted,
  record,
  returnsHeldAfterEach,
  stored,
  untouched,
  type Return,
  type ReturnWorld,
} from './helpers/stock-return-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

let here: ReturnWorld;
beforeAll(async () => {
  here = await bootStockReturns('return-races');
}, 300_000);
afterEach(async () => {
  vi.restoreAllMocks();
  await returnsHeldAfterEach();
});
afterAll(async () => {
  await stopAdministration();
}, 60_000);

const STALE = 'STALE_DOCUMENT';
const SHORT = 'ADMINISTRATION_INSUFFICIENT_STOCK';
const statuses = (all: readonly Answer[]): number[] => all.map(({ status }) => status).sort();
/** What is done while the next posting stands before its transaction. */
const meanwhile = (act: () => Promise<unknown>): void => {
  setAdministrationHookForTests('stockReturn.post.beforeWrite', async () => {
    setAdministrationHookForTests('stockReturn.post.beforeWrite', null);
    await act();
  });
};

describe('one draft, and two acts on it', () => {
  it('posted three times together: posted once, under one number, and the others hear that it is posted', async () => {
    const { mate, taker, takerOfAll } = here;
    // All that went out comes back, so that nothing is left for a second.
    const of = await givenOut([6]);
    const doc = await begun(of, [back(of, 0, 6)]);
    const given = await numbersGiven();
    const all = await Promise.all([taker, mate, takerOfAll].map((who) => post(who, doc)));
    expect(statuses(all)).toEqual([200, 422, 422]);
    for (const res of all) {
      if (res.status !== 200) refused(res, 422, NOT_IN_STATUS, ['status:posted']);
    }
    expect(await numbersGiven()).toBe(given + 1);
    expect(await movementsOf(doc)).toHaveLength(1);
    expect(await onHandOf(of, 0)).toBe(6);
  });

  it('a second press hears that it is posted wherever the first one came between, and never of a quantity its twin brought back', async () => {
    const { mate, taker } = here;
    const of = await givenOut([6]);
    const between = async (doc: Return, first: (act: () => Promise<unknown>) => void) => {
      first(async () => answered(await post(mate, doc)));
      refused(await post(taker, doc), 422, NOT_IN_STATUS, ['status:posted']);
      expect(String((await stored(doc)).postedByUserId)).toBe(mate.id);
    };
    // Between the reading of the return and that of its issue, by which nothing is left of the line.
    await between(await begun(of, [back(of, 0, 4)]), (act) => {
      const find = issues.findById.bind(issues);
      vi.spyOn(issues, 'findById').mockImplementationOnce(async (...asked) => {
        await act();
        return find(...asked);
      });
    });
    // And once every question was asked: the return is written before its issue, and says it first.
    await between(await begun(of, [back(of, 0, 2)]), meanwhile);
  });

  it('a line refused while the return was changed: the change is told, and not the line', async () => {
    const { taker } = here;
    const of = await givenOut([5]);
    const doc = await begun(of, [back(of, 0, 4)]);
    await posted(await begun(of, [back(of, 0, 3)]));
    const find = issues.findById.bind(issues);
    vi.spyOn(issues, 'findById').mockImplementationOnce(async (...asked) => {
      await plantReturn(doc, { __v: 1 });
      return find(...asked);
    });
    refused(await post(taker, doc), 409, STALE);
    refused(await post(taker, { ...doc, version: 1 }), 422, BLOCKED, ['lines.0.qty:qtyTooLarge:2']);
  });

  it('a posting that an edit or a cancel overtook writes nothing, and says what became of the draft', async () => {
    const { mate, taker } = here;
    const of = await givenOut([6]);
    const edited = await begun(of, [back(of, 0, 2)]);
    meanwhile(async () => answered(await edit(mate, edited, { lines: [back(of, 0, 1)] })));
    refused(await post(taker, edited), 409, STALE);
    expect(await record(edited)).toMatchObject({ status: 'draft', number: null, version: 1 });

    const ended = await begun(of, [back(of, 0, 2)]);
    meanwhile(async () => answered(await letGo(mate, ended)));
    refused(await post(taker, ended), 422, NOT_IN_STATUS, ['status:cancelled']);
    // As a write that counted no version: the posting holds the row to its status too.
    const planted = await begun(of, [back(of, 0, 2)]);
    meanwhile(() => plantReturn(planted, { status: 'cancelled', cancelledAt: new Date() }));
    refused(await post(taker, planted), 422, NOT_IN_STATUS, ['status:cancelled']);
    for (const doc of [edited, ended, planted]) expect(await movementsOf(doc)).toEqual([]);
  });

  it('a posting beside an edit, and beside a cancel: one of the two lands', async () => {
    const { mate, taker } = here;
    const of = await givenOut([6]);
    const edited = await begun(of, [back(of, 0, 2)]);
    const [first, change] = await Promise.all([
      post(taker, edited),
      edit(mate, edited, { notes: 'x' }),
    ]);
    if (first.status === 200) refused(change, 422, NOT_IN_STATUS, ['status:posted']);
    else {
      expect(change.status).toBe(200);
      refused(first, 409, STALE);
    }
    const ended = await begun(of, [back(of, 0, 2)]);
    const [second, cancelled] = await Promise.all([post(taker, ended), letGo(mate, ended)]);
    if (second.status === 200) refused(cancelled, 422, NOT_IN_STATUS, ['status:posted']);
    else {
      expect(cancelled.status).toBe(200);
      refused(second, 422, NOT_IN_STATUS, ['status:cancelled']);
    }
  });
});

describe('two returns of one issue', () => {
  it('that ask for more of a line than went out: one is posted, and the other is told what is left and stays a draft', async () => {
    const { mate, taker } = here;
    const of = await givenOut([3, 5]);
    const docs = [
      await begun(of, [back(of, 0, 1), back(of, 1, 4)]),
      await begun(of, [back(of, 0, 1), back(of, 1, 3)]),
    ] as const;
    const given = await numbersGiven();
    const both = await Promise.all([post(taker, docs[0]), post(mate, docs[1])]);
    expect(statuses(both)).toEqual([200, 422]);
    const lost = both[0].status === 200 ? 1 : 0;
    refused(both[lost], 422, BLOCKED, [`lines.1.qty:qtyTooLarge:${lost === 1 ? '1' : '2'}`]);
    expect(await numbersGiven()).toBe(given + 1);
    expect(await record(docs[lost])).toMatchObject({ status: 'draft', number: null, version: 0 });

    // The same once every question was asked: inside, the issue says what is left as it then stands.
    const [late, other] = [await begun(of, [back(of, 0, 2)]), await begun(of, [back(of, 0, 1)])];
    meanwhile(() => posted(late));
    refused(await post(taker, other), 422, BLOCKED, ['lines.0.qty:qtyTooLarge:0']);
    expect(await movementsOf(other)).toEqual([]);
  });

  it('that both fit are both posted, and twenty at once take twenty numbers in a row: all of it is back', async () => {
    const { mate, taker } = here;
    const of = await givenOut([5, 20]);
    const docs = [await begun(of, [back(of, 0, 2)]), await begun(of, [back(of, 0, 3)])] as const;
    const given = await numbersGiven();
    const both = await Promise.all([post(taker, docs[0]), post(mate, docs[1])]);
    expect(statuses(both)).toEqual([200, 200]);
    expect(await numbersGiven()).toBe(given + 2);
    expect(await onHandOf(of, 0)).toBe(5);

    const many: Return[] = [];
    for (let i = 0; i < 20; i += 1) many.push(await begun(of, [back(of, 1, 1)]));
    const all = await Promise.all(many.map((doc, i) => post(i % 2 === 0 ? taker : mate, doc)));
    expect(new Set(statuses(all))).toEqual(new Set([200]));
    expect(await numbersGiven()).toBe(given + 22);
    expect(await onHandOf(of, 1)).toBe(20);
  });
});

describe('beside another act on its store or its stock', () => {
  it('goods that come into the store meanwhile: both are on the balance', async () => {
    const { taker } = here;
    const of = await givenOut([5]);
    await heldBy(of, 0, 1);
    const doc = await begun(of, [back(of, 0, 2)]);
    const [res] = await Promise.all([post(taker, doc), heldBy(of, 0, 4)]);
    answered(res);
    expect(await onHandOf(of, 0)).toBe(1 + 4 + 2);
  });

  it('an issue of the same item, in the same store: each waits for the other’s write, and both are on the balance', async () => {
    const { asker, giver, taker } = here;
    const of = await givenOut([6]);
    await heldBy(of, 0, 4);
    const { itemId: id = '', unitId = '' } = of.lines[0] ?? {};
    const more = await approved(
      await draftRequest({ id: of.warehouse.warehouseId }, [requestLine({ id, unitId }, 9)], asker),
    );
    // Four are there before either, so the four go out whichever of the two is first.
    const [doc, out] = [
      await begun(of, [back(of, 0, 2)]),
      await issueBegun(more, [some(more, 0, 4)]),
    ] as const;
    const [came, went] = await Promise.all([post(taker, doc), postIssue(giver, out)]);
    answered(came);
    answered(went);
    expect(await onHandOf(of, 0)).toBe(4 + 2 - 4);

    // What comes back may go out again at once; more than is there by then may not.
    const late = await issueBegun(more, [some(more, 0, 5)]);
    refused(await postIssue(giver, late), 422, SHORT, ['lines.0.qty:insufficientStock:2']);
    await posted(await begun(of, [back(of, 0, 4)]));
    answered(await postIssue(giver, late));
    expect(await onHandOf(of, 0)).toBe(1);
    expect((await requestStored(more)).status).toBe('closed');
  });

  it('its store retired or its item counted anew meanwhile, which no route does while the draft is there: refused as they then stand', async () => {
    const { box, taker } = here;
    const of = await givenOut([5]);
    const doc = await begun(of, [back(of, 0, 2)]);
    const plantStore = (isActive: boolean) =>
      AdministrationWarehouseModel.updateOne(
        { _id: of.warehouse.warehouseId },
        { $set: { isActive } },
      ).exec();
    const plantUnit = (unitId = '') =>
      AdministrationItemModel.updateOne(
        { _id: of.lines[0]?.itemId ?? '' },
        { $set: { unitId: new Types.ObjectId(unitId) } },
      ).exec();
    await untouched(doc, async () => {
      meanwhile(() => plantStore(false));
      refused(await post(taker, doc), 422, 'ADMINISTRATION_WAREHOUSE_INACTIVE', [
        'warehouseId:inactive',
      ]);
    });
    await plantStore(true);
    await untouched(doc, async () => {
      meanwhile(() => plantUnit(box.id));
      refused(await post(taker, doc), 409, 'ADMINISTRATION_ITEM_UNIT_CHANGED', [
        'lines.0.itemId:unitChanged',
      ]);
    });
    await plantUnit(of.lines[0]?.unitId);
    expect((await posted(doc)).status).toBe('posted');
  });
});
