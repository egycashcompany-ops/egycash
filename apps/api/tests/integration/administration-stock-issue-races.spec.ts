// Two acts at once around the posting of a stock issue, over real HTTP and a real database (P6 plan §7.6,
// §12.2; P6.5a; ADR-050): the same draft posted, edited and cancelled; two issues of the last that a request
// asks for, and two of the last that a store holds; and what else is done to its request, its store and its
// stock. The posting itself is `administration-stock-issue-postings.spec.ts`'s, over the same world; an issue
// beside a return of the same item is `administration-stock-return-races.spec.ts`'s.
//
// A race run freely may end either way, so what is asserted is the set of its answers, and what every case is
// held to after it (`issuesHeldAfterEach`). Where one order of the two is the point, the hook of the posting
// holds it still, between its last question and its transaction, while the other act is done.
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import { administrationMaterialRequestRepository as requests } from '../../src/modules/administration/warehouses/material-requests/material-request.repository';
import { AdministrationWarehouseModel } from '../../src/modules/administration/warehouses/warehouses/warehouse.model';
import { stopAdministration } from './helpers/administration-fixtures';
import { movementsOf } from './helpers/goods-receipt-world';
import {
  BLOCKED,
  NOT_IN_STATUS,
  approved,
  cancel as cancelRequest,
  cancelLeft,
  draft as draftRequest,
  line as requestLine,
  plant as plantRequest,
  record as requestRecord,
  stored as requestStored,
} from './helpers/material-request-world';
import { answered, refused, type Answer } from './helpers/stock-adjustment-world';
import {
  askedFor,
  begun,
  bootIssues,
  edit,
  heldFor,
  issuesHeldAfterEach,
  letGo,
  numbersGiven,
  onHandFor,
  plantIssue,
  post,
  posted,
  record,
  some,
  stored,
  untouched,
  type Issue,
  type IssueWorld,
  type MaterialRequest,
} from './helpers/stock-issue-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

const STALE = 'STALE_DOCUMENT';
const SHORT = 'ADMINISTRATION_INSUFFICIENT_STOCK';

let here: IssueWorld;
beforeAll(async () => {
  here = await bootIssues('issue-races');
}, 300_000);
afterEach(async () => {
  vi.restoreAllMocks();
  await issuesHeldAfterEach();
});
afterAll(async () => {
  await stopAdministration();
}, 60_000);

const statuses = (all: readonly Answer[]): number[] => all.map(({ status }) => status).sort();
/** What is done while the next posting stands before its transaction. */
const meanwhile = (act: () => Promise<unknown>): void => {
  setAdministrationHookForTests('stockIssue.post.beforeWrite', async () => {
    setAdministrationHookForTests('stockIssue.post.beforeWrite', null);
    await act();
  });
};
/** One line of so much, and so much of it in its store. */
const inStock = async (qty: number, held = qty): Promise<MaterialRequest> => {
  const of = await askedFor([qty]);
  await heldFor(of, 0, held);
  return of;
};
/** Another request, for the same item out of the same store. */
const another = async (of: MaterialRequest, qty: number): Promise<MaterialRequest> => {
  const { itemId: id = '', unitId = '' } = of.lines[0] ?? {};
  return approved(
    await draftRequest({ id: of.warehouse.warehouseId }, [requestLine({ id, unitId }, qty)]),
  );
};

describe('one draft, and two acts on it', () => {
  it('posted three times together: posted once, under one number, and the others hear that it is posted', async () => {
    const { company, giver, second } = here;
    // All that was asked for goes out, and all that is there: nothing is left for a second.
    const of = await inStock(6);
    const doc = await begun(of, [some(of, 0, 6)]);
    const given = await numbersGiven();
    const all = await Promise.all([giver, second, company].map((who) => post(who, doc)));
    expect(statuses(all)).toEqual([200, 422, 422]);
    for (const res of all) {
      if (res.status !== 200) refused(res, 422, NOT_IN_STATUS, ['status:posted']);
    }
    expect(await numbersGiven()).toBe(given + 1);
    expect(await movementsOf(doc)).toHaveLength(1);
    expect(await onHandFor(of, 0)).toBe(0);
  });

  it('a second press hears that it is posted wherever the first one came between, and never of what its twin gave out', async () => {
    const { giver, second } = here;
    const of = await inStock(6);
    const between = async (doc: Issue, first: (act: () => Promise<unknown>) => void) => {
      first(async () => answered(await post(second, doc)));
      refused(await post(giver, doc), 422, NOT_IN_STATUS, ['status:posted']);
      expect(String((await stored(doc)).postedByUserId)).toBe(second.id);
    };
    // Between the reading of the issue and that of its request, by which the line asks for more than is left.
    await between(await begun(of, [some(of, 0, 4)]), (act) => {
      const find = requests.findById.bind(requests);
      vi.spyOn(requests, 'findById').mockImplementationOnce(async (...asked) => {
        await act();
        return find(...asked);
      });
    });
    // And once every question was asked, when its request closes under it: the issue is written before its
    // request, and says it first.
    await between(await begun(of, [some(of, 0, 2)]), meanwhile);
    expect((await requestStored(of)).status).toBe('closed');
  });

  it('a line refused while the issue was changed: the change is told, and not the line', async () => {
    const { giver } = here;
    const of = await inStock(5);
    const doc = await begun(of, [some(of, 0, 4)]);
    await posted(await begun(of, [some(of, 0, 3)]));
    const find = requests.findById.bind(requests);
    vi.spyOn(requests, 'findById').mockImplementationOnce(async (...asked) => {
      await plantIssue(doc, { __v: 1 });
      return find(...asked);
    });
    refused(await post(giver, doc), 409, STALE);
    refused(await post(giver, { ...doc, version: 1 }), 422, BLOCKED, ['lines.0.qty:qtyTooLarge:2']);
  });

  it('a posting that an edit or a cancel overtook writes nothing, and says what became of the draft', async () => {
    const { giver, second } = here;
    const of = await inStock(6);
    const edited = await begun(of, [some(of, 0, 2)]);
    meanwhile(async () => answered(await edit(second, edited, { lines: [some(of, 0, 1)] })));
    refused(await post(giver, edited), 409, STALE);
    expect(await record(edited)).toMatchObject({ status: 'draft', number: null, version: 1 });

    const ended = await begun(of, [some(of, 0, 2)]);
    meanwhile(async () => answered(await letGo(second, ended)));
    refused(await post(giver, ended), 422, NOT_IN_STATUS, ['status:cancelled']);
    // As a write that counted no version: the posting holds the row to its status too.
    const planted = await begun(of, [some(of, 0, 2)]);
    meanwhile(() => plantIssue(planted, { status: 'cancelled', cancelledAt: new Date() }));
    refused(await post(giver, planted), 422, NOT_IN_STATUS, ['status:cancelled']);
    for (const doc of [edited, ended, planted]) expect(await movementsOf(doc)).toEqual([]);
  });

  it('a posting beside an edit, and beside a cancel: one of the two lands', async () => {
    const { giver, second } = here;
    const of = await inStock(6);
    const edited = await begun(of, [some(of, 0, 2)]);
    const [first, change] = await Promise.all([
      post(giver, edited),
      edit(second, edited, { notes: 'x' }),
    ]);
    if (first.status === 200) refused(change, 422, NOT_IN_STATUS, ['status:posted']);
    else {
      expect(change.status).toBe(200);
      refused(first, 409, STALE);
    }
    const ended = await begun(of, [some(of, 0, 2)]);
    const [then, cancelled] = await Promise.all([post(giver, ended), letGo(second, ended)]);
    if (then.status === 200) refused(cancelled, 422, NOT_IN_STATUS, ['status:posted']);
    else {
      expect(cancelled.status).toBe(200);
      refused(then, 422, NOT_IN_STATUS, ['status:cancelled']);
    }
  });
});

describe('two issues of one request', () => {
  it('that ask for more of a line than is left: one is posted, and the other is told what is left and stays a draft', async () => {
    const { giver, second } = here;
    const of = await inStock(5, 20);
    const docs = [await begun(of, [some(of, 0, 4)]), await begun(of, [some(of, 0, 3)])] as const;
    const given = await numbersGiven();
    const both = await Promise.all([post(giver, docs[0]), post(second, docs[1])]);
    expect(statuses(both)).toEqual([200, 422]);
    const lost = both[0].status === 200 ? 1 : 0;
    refused(both[lost], 422, BLOCKED, [`lines.0.qty:qtyTooLarge:${lost === 1 ? '1' : '2'}`]);
    expect(await numbersGiven()).toBe(given + 1);
    expect(await record(docs[lost])).toMatchObject({ status: 'draft', number: null, version: 0 });
  });

  it('the last that a request asks for, once every question was asked: the other hears that it gives out no more', async () => {
    const { giver } = here;
    const of = await inStock(5, 20);
    const [late, other] = [await begun(of, [some(of, 0, 5)]), await begun(of, [some(of, 0, 1)])];
    meanwhile(() => posted(late));
    refused(await post(giver, other), 422, BLOCKED, ['materialRequestId:notIssuable']);
    expect(await movementsOf(other)).toEqual([]);

    // And what is left of one that still does, as it then stands.
    const more = await inStock(5, 20);
    const [most, rest] = [
      await begun(more, [some(more, 0, 4)]),
      await begun(more, [some(more, 0, 2)]),
    ];
    meanwhile(() => posted(most));
    refused(await post(giver, rest), 422, BLOCKED, ['lines.0.qty:qtyTooLarge:1']);
    expect(await movementsOf(rest)).toEqual([]);
  });

  it('that both fit are both posted, and twenty at once take twenty numbers in a row and close their request once', async () => {
    const { giver, second } = here;
    const of = await inStock(20);
    const many: Issue[] = [];
    for (let i = 0; i < 20; i += 1) many.push(await begun(of, [some(of, 0, 1)]));
    const given = await numbersGiven();
    const all = await Promise.all(many.map((doc, i) => post(i % 2 === 0 ? giver : second, doc)));
    expect(new Set(statuses(all))).toEqual(new Set([200]));
    expect(await numbersGiven()).toBe(given + 20);
    expect(await onHandFor(of, 0)).toBe(0);
    expect(await requestStored(of)).toMatchObject({
      ...{ status: 'closed', issueStatus: 'fullyIssued' },
      lines: [{ issuedQty: 20 }],
    });
  });
});

describe('two issues of one item, on two requests', () => {
  it('of the last that the store holds: one is posted, and the other is told what is there and its request is as it was', async () => {
    const { giver, second } = here;
    const of = await inStock(5);
    const theirs = await another(of, 4);
    const docs = [
      await begun(of, [some(of, 0, 5)]),
      await begun(theirs, [some(theirs, 0, 4)]),
    ] as const;
    const given = await numbersGiven();
    const both = await Promise.all([post(giver, docs[0]), post(second, docs[1])]);
    expect(statuses(both)).toEqual([200, 422]);
    const lost = both[0].status === 200 ? 1 : 0;
    refused(both[lost], 422, SHORT, [`lines.0.qty:insufficientStock:${lost === 1 ? '0' : '1'}`]);
    expect(await numbersGiven()).toBe(given + 1);
    expect(await requestRecord(lost === 1 ? theirs : of)).toMatchObject({
      ...{ status: 'approved', issueStatus: 'notIssued' },
      lines: [{ issuedQty: 0 }],
    });
  });

  it('the same once every question was asked: inside, the ledger says what it holds as it then stands, and nothing of the posting stays', async () => {
    const { giver } = here;
    const of = await inStock(5);
    const theirs = await another(of, 4);
    const [first, late] = [
      await begun(theirs, [some(theirs, 0, 3)]),
      await begun(of, [some(of, 0, 4)]),
    ];
    const before = [await stored(late), await requestStored(of)];
    meanwhile(() => posted(first));
    refused(await post(giver, late), 422, SHORT, ['lines.0.qty:insufficientStock:2']);
    expect([await stored(late), await requestStored(of)]).toEqual(before);
  });
});

describe('beside another act on its request, its store or its stock', () => {
  it('a cancel of its request, which waits for no draft to end while it is asked: whatever of it was given stays given', async () => {
    const { giver, keeper } = here;
    const of = await inStock(5);
    const doc = await begun(of, [some(of, 0, 2)]);
    const [went, cancelled] = await Promise.all([
      post(giver, doc),
      cancelRequest(keeper, of, 'لا حاجة إليه'),
    ]);
    // The draft or what it gave out holds the request: the cancel never lands.
    answered(went);
    expect(cancelled.status).toBe(422);
    expect(await requestStored(of)).toMatchObject({
      ...{ status: 'approved', issueStatus: 'partiallyIssued' },
      cancelledAt: null,
    });

    // One given out between the cancel's own question and its write holds it too.
    const other = await inStock(5);
    setAdministrationHookForTests('materialRequest.cancel.beforeWrite', async () => {
      await posted(await begun(other, [some(other, 0, 2)]));
    });
    refused(await cancelRequest(keeper, other, 'x'), 422, BLOCKED, ['lines.0.issuedQty:issued']);
    expect((await requestStored(other)).status).toBe('approved');
  });

  it('its request ended meanwhile, which no route does while the draft is there: refused as it then stands', async () => {
    const { giver } = here;
    const of = await inStock(5);
    const doc = await begun(of, [some(of, 0, 2)]);
    for (const set of [{ status: 'cancelled' }, { status: 'closed' }]) {
      meanwhile(() => plantRequest(of, set));
      refused(await post(giver, doc), 422, BLOCKED, ['materialRequestId:notIssuable']);
      await plantRequest(of, { status: 'approved' });
    }
    expect(await movementsOf(doc)).toEqual([]);
  });

  it('some of its request cut meanwhile, which leaves less than the draft asks for: refused by what is left', async () => {
    const { giver, keeper } = here;
    const of = await inStock(6);
    await posted(await begun(of, [some(of, 0, 1)]));
    const doc = await begun(of, [some(of, 0, 2)]);
    const cut = [{ lineId: of.lines[0]?.lineId, qty: 4 }];
    meanwhile(async () => answered(await cancelLeft(keeper, await requestRecord(of), cut)));
    refused(await post(giver, doc), 422, BLOCKED, ['lines.0.qty:qtyTooLarge:1']);
    expect(await movementsOf(doc)).toEqual([]);
    expect(await requestStored(of)).toMatchObject({
      ...{ status: 'approved', lines: [{ issuedQty: 1, cancelledQty: 4 }] },
    });
  });

  it('goods that come into the store meanwhile: both are on the balance', async () => {
    const { giver } = here;
    const of = await inStock(5);
    const doc = await begun(of, [some(of, 0, 2)]);
    const [res] = await Promise.all([post(giver, doc), heldFor(of, 0, 4)]);
    answered(res);
    expect(await onHandFor(of, 0)).toBe(5 + 4 - 2);
  });

  it('its store retired or its item counted anew meanwhile, which no route does while the draft is there: refused as they then stand', async () => {
    const { box, giver } = here;
    const of = await inStock(5);
    const doc = await begun(of, [some(of, 0, 2)]);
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
      refused(await post(giver, doc), 422, 'ADMINISTRATION_WAREHOUSE_INACTIVE', [
        'warehouseId:inactive',
      ]);
    });
    await plantStore(true);
    await untouched(doc, async () => {
      meanwhile(() => plantUnit(box.id));
      refused(await post(giver, doc), 409, 'ADMINISTRATION_ITEM_UNIT_CHANGED', [
        'lines.0.itemId:unitChanged',
      ]);
    });
    await plantUnit(of.lines[0]?.unitId);
    expect((await posted(doc)).status).toBe('posted');
  });
});
