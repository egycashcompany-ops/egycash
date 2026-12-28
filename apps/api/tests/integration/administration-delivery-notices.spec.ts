// What the deliveries of a purchase order tell, over real HTTP, real grants and a real database (P5 plan
// §11.1, §12.2; P5.11b): its buyer, of every receipt and every supplier return posted on it; whoever asked
// for the goods, of what came for their request, and of what will not come. What each of those acts does is
// told by the suites of the receipts, the returns and the order's end, over the same world; the late
// deliveries' daily run is `administration-late-deliveries.spec.ts`'s.
//
// What a mocked spec cannot see: whose request the goods were for, once receipts, returns, cuts and closes
// have followed one another on one order; that a notice is sent for an act that landed, once and after it;
// a template that is not there to send; and that whoever is told may open what the notice leads to.
//
// A case names EVERY notice that its act sent, whoever to and whatever about, so that one too many fails it
// as one too few does.
import { mongo } from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { notificationTargetPath, type NotificationDto } from '@ecms/contracts';
import { notificationsService } from '../../src/platform/notifications';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { NotificationTemplateModel } from '../../src/platform/notifications/notification-template.model';
import { AdministrationPurchaseOrderModel } from '../../src/modules/administration/procurement/purchase-orders/purchase-order.model';
import { AdministrationPurchaseRequestModel } from '../../src/modules/administration/procurement/purchase-requests/purchase-request.model';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import { administrationGoodsReceiptRepository as receipts } from '../../src/modules/administration/warehouses/goods-receipts/goods-receipt.repository';
import { administrationSupplierReturnRepository as returns } from '../../src/modules/administration/warehouses/supplier-returns/supplier-return.repository';
import { data, stopAdministration } from './helpers/administration-fixtures';
import {
  begun,
  came,
  post,
  posted,
  rowOf as receiptRowOf,
  shown,
  type Lines,
  type Receipt,
} from './helpers/goods-receipt-world';
import {
  BLOCKED,
  allSince,
  answered,
  arrives,
  as,
  awarded,
  bought,
  cancel,
  close,
  cut,
  heardSoFar,
  need,
  ordered,
  progress,
  read,
  refused,
  sent,
  signIn,
  stored,
  trail,
  type Need,
  type Order,
  type Person,
} from './helpers/order-closing-world';
import {
  alsoHolds,
  back,
  begun as begunReturn,
  bootReturns,
  changeItem,
  post as postReturn,
  posted as postedReturn,
  received,
  returnsHeldAfterEach,
  rowOf as returnRowOf,
  type Arrived,
  type Return,
  type ReturnWorld,
} from './helpers/supplier-return-world';

let here: ReturnWorld;
const entryError = { reasonCode: 'entryError' };

// ── Whom an act told ────────────────────────────────────────────────────────

const OF_THE_DELIVERIES = [
  'purchaseOrder.goodsReceived',
  'purchaseOrder.goodsReturned',
  'purchaseRequest.goodsReceived',
  'purchaseRequest.deliveryEnded',
] as const;
type Template = (typeof OF_THE_DELIVERIES)[number];

/** A notice as a case names it: its template, the record that it opens, and whom it went to. */
const notice = (template: string, { id }: { id: string }, to: { id: string }): string =>
  [template, id, to.id].join(' ');
/** Its buyer hears of a receipt posted on the order, and of a return: whoever wrote it, the officer. */
const cameOn = (order: { id: string }, buyer: Person = here.officer): string =>
  notice('purchaseOrder.goodsReceived', order, buyer);
const wentBackOn = (order: { id: string }, buyer: Person = here.officer): string =>
  notice('purchaseOrder.goodsReturned', order, buyer);
/** Whoever wrote a request hears that goods came for it, and that some will not: A's focal point mostly. */
const cameFor = (pr: Need, who: Person = here.focalA): string =>
  notice('purchaseRequest.goodsReceived', pr, who);
const endedFor = (pr: Need, who: Person = here.focalA): string =>
  notice('purchaseRequest.deliveryEnded', pr, who);

/** What `act` answers, once the notices it sent are found to be `these`, each as often as it is named. */
const tells = async <T>(act: () => Promise<T>, ...these: string[]): Promise<T> => {
  const before = await NotificationModel.distinct('_id').exec();
  const done = await act();
  const rows = await NotificationModel.find({ _id: { $nin: before } })
    .lean()
    .exec();
  expect(
    rows
      .map(({ templateKey, entityRef, recipientUserId }) =>
        notice(
          templateKey.replace('administration.', ''),
          { id: entityRef.entityId },
          { id: String(recipientUserId) },
        ),
      )
      .sort(),
  ).toEqual([...these].sort());
  return done;
};
/** As an administrator leaves the catalog who switched these notices off. */
const switchedOff = async <T>(keys: readonly Template[], act: () => Promise<T>): Promise<T> => {
  const turn = (status: 'active' | 'inactive') =>
    NotificationTemplateModel.updateMany(
      { key: { $in: keys.map((key) => `administration.${key}`) } },
      { $set: { status } },
    ).exec();
  expect((await turn('inactive')).modifiedCount).toBe(keys.length);
  try {
    return await act();
  } finally {
    await turn('active');
  }
};

/** Each record of the two kinds, by its id: the number that its notices say. */
const numbersOf = async (): Promise<Record<string, Map<string, string | null>>> => {
  const [orders, requests] = await Promise.all([
    AdministrationPurchaseOrderModel.find().select({ number: 1 }).lean().exec(),
    AdministrationPurchaseRequestModel.find().select({ number: 1 }).lean().exec(),
  ]);
  const by = (rows: readonly { _id: unknown; number: string | null }[]) =>
    new Map(rows.map(({ _id, number }) => [String(_id), number]));
  return { purchaseOrder: by(orders), purchaseRequest: by(requests) };
};
/**
 * That every notice of a delivery, whatever case sent it, opens the record that its template is named after
 * and says the number of that one and nothing else, in either language: no other number, so no price, no
 * quantity and, to whoever asked for the goods, no order; and no name of a supplier, an item or a store.
 */
const noticesSayTheNumber = async (): Promise<void> => {
  const [rows, numbers] = [
    await NotificationModel.find({
      templateKey: { $in: OF_THE_DELIVERIES.map((key) => `administration.${key}`) },
    })
      .lean()
      .exec(),
    await numbersOf(),
  ];
  const { paper, toner, pen, glue, visit, storeA, storeB } = here;
  const names = [paper, toner, pen, glue, visit, storeA, storeB].flatMap(({ code, name }) => [
    ...[code, name.ar, name.en],
  ]);
  for (const { templateKey, entityRef, data: said, title, body } of rows) {
    const [, entityType = ''] = templateKey.split('.');
    expect([entityRef.moduleId, entityRef.entityType], templateKey).toEqual([
      ...['administration', entityType],
    ]);
    const number = numbers[entityType]?.get(entityRef.entityId) ?? '';
    expect(said, templateKey).toEqual({ number });
    for (const text of [title.ar, title.en, body.ar, body.en]) {
      const rest = text.replace(number, '');
      expect(rest, templateKey).not.toMatch(/\p{Nd}/u);
      for (const fact of [...names, 'النخيل', 'Palm'])
        expect(rest, templateKey).not.toContain(fact);
    }
  }
};

beforeAll(async () => {
  here = await bootReturns('delivery-notices');
}, 240_000);
afterEach(async () => {
  await returnsHeldAfterEach();
  await noticesSayTheNumber();
});
afterAll(stopAdministration);

// ── What the acts are ───────────────────────────────────────────────────────

/** A receipt written and posted by whoever keeps the store, with lines of the case's own. */
const brings = async (order: Order, lines: Lines): Promise<Receipt> =>
  posted(await begun(order, lines));
/** That receipt, or another of an order into A's store, as a return of it is begun. */
const arrivedOf = ({ id, number, lines }: Receipt, order: Order): Arrived => ({
  ...{ id, number: number ?? '', order, lines },
  storeId: here.storeA.id,
});
/** A return of a receipt's lines, written and posted by whoever keeps its store: damaged goods, unless said. */
const goesBack = async (
  receipt: Arrived,
  lines: readonly (readonly [place: number, qty: number])[],
  over: Record<string, unknown> = {},
): Promise<Return> =>
  postedReturn(
    await begunReturn(
      receipt,
      lines.map(([place, qty]) => back(receipt, place, qty, over)),
    ),
  );
/** Six reams for A's focal point and then four for B's, on one line of an order. */
const sixAndFour = async (): Promise<{ a: Need; b: Need; order: Order }> => {
  const { focalB, paper } = here;
  const [a, b] = [await need([[paper, 6]]), await need([[paper, 4]], focalB)];
  const order = await ordered([
    {
      for: [
        [a, 6],
        [b, 4],
      ],
    },
  ]);
  return { a, b, order };
};

describe('a posted goods receipt (P5 plan §11.1)', () => {
  it('tells its buyer each time, and whoever asked for what it accepted, the oldest need first; one that refused it all, its buyer alone', async () => {
    const { focalB, paper, storeB, toner } = here;
    const a = await need([[paper, 6]]);
    const b = await need(
      [
        [paper, 4],
        [toner, 5],
      ],
      focalB,
    );
    // Sent with the newest first: an order keeps them by when each was approved.
    const order = await ordered([
      {
        for: [
          [b, 4],
          [a, 6],
        ],
      },
      { for: [[b, 5, 1]], store: storeB },
    ]);
    await tells(() => received(order, [[0, 4]]), cameOn(order), cameFor(a));
    // The last two of the first need, and one of the second.
    await tells(
      () => received(order, [[0, 3]]),
      ...[cameOn(order), cameFor(a), cameFor(b, focalB)],
    );
    // What was accepted alone counts: one of three, and then none of two.
    const damaged = { reasonCode: 'damaged' };
    await tells(
      () => brings(order, [came(order, 0, 3, 1, damaged)]),
      ...[cameOn(order), cameFor(b, focalB)],
    );
    await tells(() => brings(order, [came(order, 0, 2, 0, damaged)]), cameOn(order));
    await tells(
      () => received(order, [[1, 5]], { store: storeB }),
      ...[cameOn(order), cameFor(b, focalB)],
    );
    expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [8, 0], [5, 0]]);
  });

  it('sends one notice a request: two to whoever wrote two, and one of a request with two lines on it', async () => {
    const { paper, toner } = here;
    const [first, second] = [
      await need([
        [paper, 3],
        [toner, 4],
      ]),
      await need([[paper, 2]]),
    ];
    const order = await ordered([
      {
        for: [
          [first, 3],
          [second, 2],
        ],
      },
      { for: [[first, 4, 1]] },
    ]);
    const all = [
      [0, 5],
      [1, 4],
    ] as const;
    await tells(() => received(order, all), cameOn(order), cameFor(first), cameFor(second));
  });

  it('of the last two of an order at one moment, tells of what each brought and not of the other’s', async () => {
    const { focalB } = here;
    // Five and five of the ten: whichever is counted first fills five of the six, and the other the rest.
    const halves = async () => {
      const { a, b, order } = await sixAndFour();
      const drafts = [
        await begun(order, [came(order, 0, 5)]),
        await begun(order, [came(order, 0, 5)]),
      ] as const;
      const both = [cameOn(order), cameFor(a)];
      return { order, drafts, these: [...both, ...both, cameFor(b, focalB)] };
    };
    const atOnce = await halves();
    await tells(() => Promise.all(atOnce.drafts.map((doc) => posted(doc))), ...atOnce.these);
    expect((await read(atOnce.order)).status).toBe('closed');

    // And the second posted whole, its order closed by it, while the first is still telling the buyer.
    const { order, drafts, these } = await halves();
    const sends = notificationsService.notify.bind(notificationsService);
    let lands = false;
    vi.spyOn(notificationsService, 'notify').mockImplementationOnce(async (...asked) => {
      await posted(drafts[1]);
      lands = (await read(order)).status === 'closed';
      return sends(...asked);
    });
    await tells(() => posted(drafts[0]), ...these);
    expect(lands).toBe(true);
  });

  it('tells whoever wrote the order, though others sent and issued it; and somebody who buys, asks for the goods and receives them hears as each', async () => {
    const { atA, focalB, paper } = here;
    const asks = ['administrationPurchaseRequest.view', 'administrationPurchaseRequest.create'];
    const receives = ['administrationGoodsReceipt.view', 'administrationGoodsReceipt.create'];
    let one = await signIn('buys-and-keeps', [...asks, ...receives], 'branch', atA);
    for (const key of ['Rfq.view', 'PurchaseOrder.view', 'PurchaseOrder.create']) {
      one = await alsoHolds(one, `administration${key}`, 'organization');
    }
    const [theirs, other] = [await need([[paper, 2]], one), await need([[paper, 3]], focalB)];
    const { rfqId, quotationId, offered } = await awarded([
      {
        for: [
          [theirs, 2],
          [other, 3],
        ],
      },
    ]);
    const sources = [theirs, other].map(({ id, lines }) => ({
      ...{ purchaseRequestId: id, prLineId: lines[0]?.lineId, qty: lines[0]?.qty },
    }));
    const written = answered<Order>(
      await as(one).post('/purchase-orders', {
        ...{ rfqId, quotationId, expectedDeliveryAt: '2099-03-01', tax: 0 },
        lines: [
          {
            ...{ quotationLineId: offered.get(paper.id), sources },
            deliveryWarehouseId: here.storeA.id,
          },
        ],
      }),
      201,
    );
    // The officer submits it, and issues it.
    const order = await sent(written);
    const receipt = await tells(
      () => arrives(order, [[0, 4]], { who: one }),
      cameOn(order, one),
      cameFor(theirs, one),
      cameFor(other, focalB),
    );
    await tells(() => goesBack(arrivedOf(receipt, order), [[0, 1]]), wentBackOn(order, one));
  });
});

describe('a posted supplier return (P5 plan §11.1)', () => {
  it('tells the buyer alone of goods that go back, on an order that goes on and on one that has ended, as its goods came or short', async () => {
    const { paper } = here;
    for (const [how, brought, gaveBack] of [
      ['goes on', 5, true],
      ['whole', 8, false],
      ['short', 5, false],
    ] as const) {
      const pr = await need([[paper, 8]]);
      const order = await ordered([{ for: [[pr, 8]] }]);
      const receipt = await received(order, [[0, brought]]);
      if (how === 'short') answered(await close(await read(order)));
      const doc = await tells(() => goesBack(receipt, [[0, 2]]), wentBackOn(order));
      expect(doc.gaveBack, how).toBe(gaveBack);
    }
  });

  it('tells the buyer alone of an entry error on an order that goes on, and on one that it opens again; what comes after it is told as it was', async () => {
    const { focalB } = here;
    const { a, b, order } = await sixAndFour();
    const first = await received(order, [[0, 8]]);
    await tells(() => goesBack(first, [[0, 1]], entryError), wentBackOn(order));
    // Seven are there: the last three are of the second need.
    await tells(() => received(order, [[0, 3]]), cameOn(order), cameFor(b, focalB));
    expect((await read(order)).status).toBe('closed');

    await tells(() => goesBack(first, [[0, 7]], entryError), wentBackOn(order));
    expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [3, 0]]);
    expect([(await bought(a))[0], (await bought(b))[0]]).toEqual(['closed', 'closed']);
    // The right ones: told again, of requests that closed long ago too.
    await tells(
      () => received(order, [[0, 7]]),
      ...[cameOn(order), cameFor(a), cameFor(b, focalB)],
    );
  });

  it('tells whoever asked for the goods too, of an entry error on an order that ended short: of what it gives back, the newest need first, a closed request’s among them', async () => {
    const { focalB, paper, toner } = here;
    const [a, b, untold] = [
      await need([[paper, 6]]),
      await need([[paper, 4]], focalB),
      await need([[toner, 3]]),
    ];
    const order = await ordered([
      {
        for: [
          [a, 6],
          [b, 4],
        ],
      },
      { for: [[untold, 3]] },
    ]);
    const receipt = await received(order, [
      [0, 8],
      [1, 3],
    ]);
    answered(await close(await read(order)));
    expect([(await bought(a))[0], (await bought(b))[0]]).toEqual(['closed', 'approved']);
    await tells(
      () => goesBack(receipt, [[0, 1]], entryError),
      ...[wentBackOn(order), endedFor(b, focalB)],
    );
    // One is left of the second need's, and two are of the first's, whose request has closed.
    await tells(
      () => goesBack(receipt, [[0, 3]], entryError),
      ...[wentBackOn(order), endedFor(b, focalB), endedFor(a)],
    );
    expect((await bought(a))[0]).toBe('closed');
    expect((await read(order)).status).toBe('closed');
  });
});

describe('goods that will not come (P5 plan §11.1)', () => {
  it('an order ended short tells whoever asked for what it gives back, once a request; not whoever got all of theirs, nor its buyer', async () => {
    const { focalB, glue, paper, toner } = here;
    const [whole, some, none] = [
      await need([[paper, 6]]),
      await need(
        [
          [paper, 4],
          [toner, 5],
        ],
        focalB,
      ),
      await need([[glue, 2]]),
    ];
    const order = await ordered([
      {
        for: [
          [whole, 6],
          [some, 4],
        ],
      },
      { for: [[some, 5, 1]] },
      { for: [[none, 2]] },
    ]);
    await received(order, [[0, 7]]);
    const now = await read(order);
    const ended = await tells(() => close(now), endedFor(some, focalB), endedFor(none));
    expect(answered(ended).status).toBe('closed');
  });

  it('a remainder cut tells whoever wrote a request that has closed, which can be ordered no more, if it takes any of theirs, and nobody of one still open; and the close after it tells them all', async () => {
    const { focalB, glue, paper, toner } = here;
    const [closes, uncut, open] = [
      await need([[paper, 6]]),
      await need([[glue, 2]]),
      await need(
        [
          [paper, 9],
          [toner, 5],
        ],
        focalB,
      ),
    ];
    const order = await ordered([
      {
        for: [
          [closes, 6],
          [open, 2],
        ],
      },
      { for: [[open, 5, 1]] },
      { for: [[uncut, 2]] },
    ]);
    const cuts = async (qty: number): Promise<void> => {
      answered(await cut(await read(order), [[0, qty]]));
    };
    const statuses = async () =>
      Promise.all([closes, uncut, open].map(async (pr) => (await bought(pr))[0]));
    await tells(() => cuts(1));
    // What still comes goes to the same needs, in the same order.
    const all = [
      [0, 7],
      [1, 5],
      [2, 2],
    ] as const;
    const receipt = await tells(
      () => received(order, all),
      ...[cameOn(order), cameFor(closes), cameFor(uncut), cameFor(open, focalB)],
    );
    expect(await statuses()).toEqual(['closed', 'closed', 'approved']);
    await goesBack(receipt, all, entryError);
    expect(await progress(order)).toEqual(['issued', 'notReceived', [0, 1], [0, 0], [0, 0]]);

    // The one left of the open request's, and two of the closed one's; none of the other closed one's.
    await tells(() => cuts(3), endedFor(closes));
    await received(order, [[0, 1]]);
    // What an order gives back as it ends is told of an open request too.
    await tells(
      async () => answered(await close(await read(order))),
      ...[endedFor(closes), endedFor(uncut), endedFor(open, focalB)],
    );
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [1, 7], [0, 5], [0, 2]]);
  });

  it('an order cancelled whole says what it said before the receipts, and nothing of its deliveries', async () => {
    const { focalA, focalB } = here;
    const { a, b, order } = await sixAndFour();
    const cancelled = (pr: Need, who: Person) => notice('purchaseRequest.orderCancelled', pr, who);
    await tells(
      async () => answered(await cancel(order)),
      ...[cancelled(a, focalA), cancelled(b, focalB)],
    );
  });
});

describe('each of these notices (P5 plan §11.1)', () => {
  it('says which record it is about, in both languages, and leads whoever is told to a page that they may open', async () => {
    const { focalA, focalB, officer, world } = here;
    const { a, b, order } = await sixAndFour();
    const receipt = await received(order, [[0, 8]]);
    answered(await close(await read(order)));
    await goesBack(receipt, [[0, 3]], entryError);

    /** What somebody's own inbox shows of a record, the deliveries' alone and the oldest first. */
    const inbox = async (who: Person, { id }: { id: string }): Promise<NotificationDto[]> => {
      const res = await request(world.app)
        .get(`/api/v1/platform/notifications?pageSize=100&entityId=${id}`)
        .set('Authorization', `Bearer ${who.token}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return data<NotificationDto[]>(res)
        .filter(({ templateKey }) =>
          OF_THE_DELIVERIES.some((key) => templateKey === `administration.${key}`),
        )
        .reverse();
    };
    const said = (rows: readonly NotificationDto[]) =>
      rows.map(({ title, body, category, channels }) => [
        ...[title.en, body.en, title.ar, body.ar, category],
        channels.map(({ channel }) => channel).join(' '),
      ]);
    const by = ['workflow', 'inApp email'];
    const ofOrder = await inbox(officer, order);
    expect(said(ofOrder)).toEqual([
      [
        'Goods receipt on a purchase order',
        `A goods receipt was posted on purchase order ${order.number}. Its record shows what arrived and what is still to come.`,
        'إذن استلام على أمر شراء',
        `رُحِّل إذن استلام على أمر الشراء ${order.number}، وتعرض صفحته ما وصل وما بقي توريده.`,
        ...by,
      ],
      [
        'Supplier return on a purchase order',
        `A supplier return was posted on purchase order ${order.number}.`,
        'مرتجع مشتريات على أمر شراء',
        `رُحِّل مرتجع مشتريات على أمر الشراء ${order.number}.`,
        ...by,
      ],
    ]);
    const arrived = ({ number }: Need) => [
      'Items of your request have arrived',
      `The warehouse received items of your request ${number ?? ''}.`,
      'وصلت بنود من طلبك',
      `استلم المخزن بنودًا من طلب الشراء ${number ?? ''}.`,
      ...by,
    ];
    const ended = ({ number }: Need) => [
      'Items of your request will not arrive',
      `Items of your request ${number ?? ''} will not arrive. If the request is closed they need a new one; otherwise they can be ordered again.`,
      'بنود من طلبك لن تصل',
      `لن تصل بنود من طلب الشراء ${number ?? ''}. إن كان الطلب مغلقًا لزمها طلب جديد، وإلا أمكن شراؤها من جديد.`,
      ...by,
    ];
    const [ofA, ofB] = [await inbox(focalA, a), await inbox(focalB, b)];
    expect(said(ofA)).toEqual([arrived(a), ended(a)]);
    // Of the close, and then of the correction.
    expect(said(ofB)).toEqual([arrived(b), ended(b), ended(b)]);

    // Where each leads, and the record of that page as its reader is answered it.
    for (const [who, rows, path] of [
      [officer, ofOrder, `/purchase-orders/${order.id}`],
      [focalA, ofA, `/purchase-requests/${a.id}`],
      [focalB, ofB, `/purchase-requests/${b.id}`],
    ] as const) {
      expect(new Set(rows.map((row) => notificationTargetPath(row.entityRef, row.id)))).toEqual(
        new Set([`/administration${path}`]),
      );
      expect((await as(who).get(path)).status, path).toBe(200);
    }
    // Whoever asked for the goods opens no order, so no notice of theirs names one.
    refused(await as(focalA).get(`/purchase-orders/${order.id}`), 403, 'FORBIDDEN');
    expect(JSON.stringify([ofA, ofB])).not.toContain(order.number);
    expect(JSON.stringify([ofA, ofB])).not.toContain(order.id);
  });

  it('goes once its act has landed and is in the trail, the buyer’s first, and before the act is announced', async () => {
    const { glue, paper } = here;
    const [one, other] = [await need([[paper, 6]]), await need([[glue, 9]])];
    const order = await ordered([{ for: [[one, 6]] }, { for: [[other, 9]] }]);
    const sends = notificationsService.notify.bind(notificationsService);
    /**
     * Each notice of `act`, with how a record stood and what the act had put in its trail as that notice
     * went, and what was announced by then; and last all that the act announced.
     */
    const asSent = async (
      act: () => Promise<unknown>,
      [entity, doc]: Parameters<typeof trail>,
      stands: () => Promise<unknown>,
    ): Promise<unknown[]> => {
      const [had, from] = [(await trail(entity, doc)).length, heardSoFar()];
      const [found, announced] = [
        [] as unknown[],
        () => allSince(from).map(({ name }) => name.replace('administration.', '')),
      ];
      const spy = vi.spyOn(notificationsService, 'notify').mockImplementation(async (...asked) => {
        const rows = (await trail(entity, doc)).slice(had).map(({ action }) => action);
        const template = asked[0].template.replace('administration.', '');
        found.push([template, await stands(), ...rows, ...announced()]);
        return sends(...asked);
      });
      await act();
      spy.mockRestore();
      return [...found, announced()];
    };
    const ended = 'purchaseRequest.deliveryEnded';

    const draft = await begun(order, [came(order, 0, 6), came(order, 1, 9)]);
    const status = async () => (await receiptRowOf(draft)).status;
    expect(await asSent(() => posted(draft), ['goodsReceipt', draft], status)).toEqual([
      ['purchaseOrder.goodsReceived', 'posted', 'receive'],
      ['purchaseRequest.goodsReceived', 'posted', 'receive'],
      ['purchaseRequest.goodsReceived', 'posted', 'receive'],
      [
        ...['goodsReceipt.posted', 'purchaseOrder.closed'],
        ...['purchaseRequest.closed', 'purchaseRequest.closed'],
      ],
    ]);
    const receipt = arrivedOf(await shown(draft), order);
    await goesBack(receipt, [[1, 4]], entryError);

    // The order's own two, of a request that has closed: one of the four cut, and then the rest.
    const now = async () => [(await stored(order)).status, (await progress(order)).at(-1)];
    const cuts = async () => answered(await cut(await read(order), [[1, 1]]));
    expect(await asSent(cuts, ['purchaseOrder', order], now)).toEqual([
      [ended, ['issued', [5, 1]], 'cancel'],
      [],
    ]);
    const ends = async () => answered(await close(await read(order)));
    expect(await asSent(ends, ['purchaseOrder', order], now)).toEqual([
      [ended, ['closed', [5, 4]], 'cancel'],
      ['purchaseOrder.closed'],
    ]);

    // And a return that puts the receipt right, and leaves its store with no more than the least of an item.
    await changeItem(glue, { minQty: 3 });
    const goingBack = await begunReturn(receipt, [back(receipt, 1, 3, entryError)]);
    const itself = async () => (await returnRowOf(goingBack)).status;
    expect(
      await asSent(() => postedReturn(goingBack), ['supplierReturn', goingBack], itself),
    ).toEqual([
      ['purchaseOrder.goodsReturned', 'posted', 'return'],
      [ended, 'posted', 'return'],
      ['supplierReturn.posted', 'item.belowMin'],
    ]);
    await changeItem(glue, { minQty: null });
  });

  it('is sent of no act that was refused, or undone as it was written; and once of one that the database had run again', async () => {
    const { amira, focalB, mona } = here;
    const { a, b, order } = await sixAndFour();
    const [seven, eight] = [
      await begun(order, [came(order, 0, 7)]),
      await begun(order, [came(order, 0, 8)]),
    ];
    const disk = new Error('the disk is full');
    vi.spyOn(receipts, 'storeMovedStock').mockRejectedValueOnce(disk);
    expect((await tells(() => post(mona, eight))).status).toBe(500);
    // A receipt in draft on it: asked for once the order is written as closed.
    const now = await read(order);
    refused(await tells(() => close(now)), 422, BLOCKED);

    // Undone as it commits, once all of it is written.
    let undone = 0;
    setAdministrationHookForTests('goodsReceipt.post.beforeWrite', () => {
      vi.spyOn(mongo.ClientSession.prototype, 'commitTransaction').mockImplementationOnce(
        async function (this: mongo.ClientSession) {
          await this.abortTransaction();
          undone += 1;
          const error = new mongo.MongoServerError({ message: 'the attempt is undone' });
          error.addErrorLabel(mongo.MongoErrorLabel.TransientTransactionError);
          throw error;
        },
      );
      return Promise.resolve();
    });
    const done = await tells(
      () => posted(eight),
      ...[cameOn(order), cameFor(a), cameFor(b, focalB)],
    );
    expect(undone).toBe(1);
    refused(await tells(() => post(mona, seven)), 422, BLOCKED);

    const receipt = arrivedOf(done, order);
    const goingBack = await begunReturn(receipt, [back(receipt, 0, 2)]);
    vi.spyOn(returns, 'storeGaveBack').mockRejectedValueOnce(disk);
    expect((await tells(() => postReturn(amira, goingBack))).status).toBe(500);
    expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [8, 0]]);
  });

  it('undoes nothing when it cannot be sent, and holds back none of the others', async () => {
    const { focalB } = here;
    const { a, b, order } = await sixAndFour();
    const { a: reopened, order: whole } = await sixAndFour();
    await switchedOff(OF_THE_DELIVERIES, async () => {
      const receipt = await tells(() => received(order, [[0, 7]]));
      await tells(async () => answered(await close(await read(order))));
      await tells(() => goesBack(receipt, [[0, 2]], entryError));
      expect(await progress(order)).toEqual(['closed', 'fullyReceived', [5, 5]]);
      const all = await received(whole, [[0, 10]]);
      await goesBack(all, [[0, 9]], entryError);
      await tells(async () => answered(await cut(await read(whole), [[0, 6]])));
      expect(await progress(whole)).toEqual(['issued', 'partiallyReceived', [1, 6]]);
    });
    expect((await bought(reopened))[0]).toBe('closed');

    // The buyer's alone, and then the others' alone.
    const { a: c, b: d, order: next } = await sixAndFour();
    const ofBuyer = ['purchaseOrder.goodsReceived', 'purchaseOrder.goodsReturned'] as const;
    const receipt = await switchedOff(ofBuyer, () =>
      tells(() => received(next, [[0, 7]]), cameFor(c), cameFor(d, focalB)),
    );
    answered(await close(await read(next)));
    await switchedOff(ofBuyer, () =>
      tells(() => goesBack(receipt, [[0, 1]], entryError), endedFor(d, focalB)),
    );
    await switchedOff(['purchaseRequest.deliveryEnded'], () =>
      tells(() => goesBack(receipt, [[0, 1]], entryError), wentBackOn(next)),
    );
    expect([(await bought(a))[0], (await bought(b))[0]]).toEqual(['closed', 'approved']);
  });
});
