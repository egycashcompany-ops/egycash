// The daily run over the late deliveries, over real HTTP, real grants and a real database (P5 plan §11.2,
// §12.2; P5.11b): an order whose delivery date has passed with something of it still to come, told once to
// its buyer and to whoever receives at the stores it is to come to. What its receipts and its returns tell
// is `administration-delivery-notices.spec.ts`'s.
//
// Its task was armed with the key that records a receipt (P5.12). A case calls the run from the orders'
// index, as the manifest does, to say at which instant; the last one has the scheduler run it, by its name.
//
// What a mocked spec cannot see: who holds the receipts' key in the branch of a store; that one notice stays
// one, over runs that follow one another and two that meet; the orders that the database hands over, beyond
// a page of them too; and what lands on an order between the run's two reads of it.
//
// The run reads every order on file. So the orders of a case are due years ahead, on a day that the case
// has the run come after; they are put out of its reach once the case is over; and a case names EVERY notice
// that a run sent, whoever to, with all that the run says it did.
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  notificationTargetPath,
  type AdministrationReceivableOrderDto,
  type NotificationDto,
} from '@ecms/contracts';
import { logger } from '../../src/infrastructure/logging/logger';
import { notificationsService } from '../../src/platform/notifications';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { NotificationTemplateModel } from '../../src/platform/notifications/notification-template.model';
import { RoleAssignmentModel } from '../../src/platform/rbac/role-assignment.model';
import { lateDeliverySweeps } from '../../src/modules/administration/procurement/purchase-orders';
import { AdministrationPurchaseOrderModel } from '../../src/modules/administration/procurement/purchase-orders/purchase-order.model';
import {
  LATE_ORDER_PAGE,
  administrationPurchaseOrderRepository as orders,
} from '../../src/modules/administration/procurement/purchase-orders/purchase-order.repository';
import { addDaysYmd, cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { data, stopAdministration } from './helpers/administration-fixtures';
import {
  bootReceipts,
  draftOf,
  orderOf,
  receiptsHeldAfterEach,
  type ReceiptWorld,
} from './helpers/goods-receipt-world';
import {
  RECEIPTS,
  RECEIVE,
  answered,
  arrives,
  as,
  cancel,
  close,
  cut,
  giveBack,
  leaves,
  plant,
  progress,
  read,
  refused,
  stored,
  type Order,
  type Person,
} from './helpers/order-closing-world';

let here: ReceiptWorld;
/** Whoever receives at a store of A, of B, and of both: placed in A, with B named beside it. */
let ofA: Person;
let ofB: Person;
let ofBoth: Person;

/** The day that a case's orders are to come, unless it says another. */
const DUE = '2040-05-10';
const dayAt = (ymd: string): Date => new Date(`${ymd}T00:00:00.000Z`);
/** The hour of the module's daily tasks, so many days after `DUE`. */
const morning = (daysAfter: number): Date =>
  new Date(`${addDaysYmd(DUE, daysAfter)}T06:00:00.000Z`);

beforeAll(async () => {
  here = await bootReceipts('late-deliveries');
  // Their keys given as an administrator gives them: the grant names its branch, by which the run finds who
  // holds it. The grants of the world's own keepers name none.
  const { atA, atB, world } = here;
  const keys = [RECEIPTS, RECEIVE];
  ofA = await world.person('keeps-a', keys, 'branch', atA, { branchIds: [] });
  ofB = await world.person('keeps-b', keys, 'branch', atB, { branchIds: [] });
  ofBoth = await world.person('keeps-both', keys, 'branch', atA, { branchIds: [atB.branchId] });
  // Who reads A's receipts and writes none, and who writes in one department of A: no case names them.
  await world.person('looks-on', [RECEIPTS], 'branch', atA, { branchIds: [] });
  await world.person('keeps-a-unit', keys, 'department', atA, { branchIds: [] });
}, 240_000);
afterEach(async () => {
  await AdministrationPurchaseOrderModel.collection.updateMany(
    {},
    { $set: { expectedDeliveryAt: dayAt('2099-03-01') } },
  );
  await receiptsHeldAfterEach();
});
afterAll(stopAdministration);

// ── What a run does ─────────────────────────────────────────────────────────

const LATE = 'administration.purchaseOrder.deliveryLate';
const TO_COME = 'administration.deliveryDue.late';

/** A notice as a case names it: its template, what it leads to, and whom it went to. */
const notice = (template: string, entity: string, id: string, to: string): string =>
  [template, `${entity}/${id}`, to].join(' ');
/** An order's buyer is told that it is late. */
const toBuyer = ({ id }: { id: string }): string =>
  notice(LATE, 'purchaseOrder', id, here.officer.id);
/** And whoever receives in these branches, once each: those over the whole company in every one. */
const toKeepers = ({ id }: { id: string }, ...branches: ('A' | 'B')[]): string[] => {
  const of = { A: [ofA, ofBoth], B: [ofB, ofBoth] };
  const all = [
    ...[here.world.adminId, here.company.id],
    ...branches.flatMap((branch) => of[branch].map((one) => one.id)),
  ];
  return [...new Set(all)].map((to) => notice(TO_COME, 'deliveryDue', id, to));
};
const toAll = (order: { id: string }, ...branches: ('A' | 'B')[]): string[] => [
  toBuyer(order),
  ...toKeepers(order, ...branches),
];

const noticeIds = () => NotificationModel.distinct('_id').exec();
/** Every notice sent since those, whoever to and whatever about. */
const sentSince = async (before: Awaited<ReturnType<typeof noticeIds>>): Promise<string[]> =>
  (
    await NotificationModel.find({ _id: { $nin: before } })
      .lean()
      .exec()
  )
    .map(({ templateKey, entityRef, recipientUserId }) =>
      notice(templateKey, entityRef.entityType, entityRef.entityId, String(recipientUserId)),
    )
    .sort();

/** How many orders a run found so, beside those not due yet: none, unless the case says. */
interface Found {
  /** Late, and told of: by this run or by an earlier one. */
  late?: number;
  /** Late as their page was read, and no longer once read again. */
  movedOn?: number;
  /** That it could not read again, or tell everybody of. */
  failed?: number;
}
/**
 * One run at `at`, once it is found to have sent `these` notices and no other, read every order that is
 * issued and to come on a day, and found `found` among them; and to have failed if one of them did.
 */
const runs = async (at: Date | undefined, found: Found, ...these: string[]): Promise<void> => {
  const { late = 0, movedOn = 0, failed = 0 } = found;
  const [before, swept] = [
    await noticeIds(),
    await AdministrationPurchaseOrderModel.countDocuments({
      ...{ status: 'issued', expectedDeliveryAt: { $ne: null } },
    }).exec(),
  ];
  const info = vi.spyOn(logger, 'info');
  const error = await lateDeliverySweeps.run(at).then(
    () => null,
    (reason: unknown) => reason as Error,
  );
  const said = info.mock.calls.filter(([, words]) => String(words).includes('late-delivery'));
  info.mockRestore();
  expect(await sentSince(before)).toEqual([...these].sort());
  const notDue = swept - late - movedOn - failed;
  expect(said).toEqual([
    [
      { module: 'administration', swept, late, notDue, movedOn, failed },
      'the late-delivery sweep is done',
    ],
  ]);
  expect(error?.message).toBe(
    failed === 0 ? undefined : `the late-delivery sweep could not sweep ${String(failed)} order(s)`,
  );
};
/**
 * What `act` does between the next run's two reads: its page is read, and none of it told of yet. What those
 * acts tell of themselves is not the run's, and is let go of.
 */
const onceItsPageIsRead = (act: () => Promise<unknown>): void => {
  const page = orders.datedAfter.bind(orders);
  vi.spyOn(orders, 'datedAfter').mockImplementationOnce(async (after) => {
    const [rows, before] = [await page(after), await noticeIds()];
    await act();
    await NotificationModel.deleteMany({ _id: { $nin: before } }).exec();
    return rows;
  });
};
/** As an administrator leaves the catalog who switched one of the two notices off. */
const switchedOff = async (key: string, act: () => Promise<void>): Promise<void> => {
  const turn = (status: 'active' | 'inactive') =>
    NotificationTemplateModel.updateOne({ key }, { $set: { status } }).exec();
  expect((await turn('inactive')).modifiedCount).toBe(1);
  try {
    await act();
  } finally {
    await turn('active');
  }
};

// ── The orders ──────────────────────────────────────────────────────────────

/** So many reams to come into A's store by `day`. */
const intoA = (day = DUE, qty = 4): Promise<Order> => orderOf([[here.paper, qty]], 'issued', day);
/** 6 reams to come into A's store and 4 toners into B's, by `DUE`. */
const intoBoth = (): Promise<Order> =>
  orderOf(
    [
      [here.paper, 6],
      [here.toner, 4, here.storeB],
    ],
    'issued',
    DUE,
  );
/** No act moves the day of an order that was issued: a case that needs it moved writes it. */
const dueOn = (order: { id: string }, day: string): Promise<void> =>
  plant('order', order, { $set: { expectedDeliveryAt: dayAt(day) } });

describe('who is told, and when (P5 plan §11.1, §11.2)', () => {
  it('the morning after the day, its buyer and whoever receives at each store it is to come to, once each; and never again, however often it runs; a morning without a run is made good by the next', async () => {
    const order = await intoBoth();
    await runs(morning(0), {});
    await runs(morning(1), { late: 1 }, ...toAll(order, 'A', 'B'));
    await runs(morning(1), { late: 1 });
    await runs(morning(2), { late: 1 });

    // Its first run is a week late.
    const missed = await intoA(addDaysYmd(DUE, 2));
    await runs(morning(9), { late: 2 }, ...toAll(missed, 'A'));
    await runs(morning(40), { late: 2 });
  });

  it('from Cairo’s midnight, in summer time and in winter', async () => {
    const [summer, winter] = [await intoA('2040-07-14'), await intoA('2040-12-23')];
    await runs(new Date('2040-07-14T20:59:59.999Z'), {});
    await runs(new Date('2040-07-14T21:00:00.000Z'), { late: 1 }, ...toAll(summer, 'A'));
    await runs(new Date('2040-12-23T21:59:59.999Z'), { late: 1 });
    await runs(new Date('2040-12-23T22:00:00.000Z'), { late: 2 }, ...toAll(winter, 'A'));
  });

  it('again once its day has moved and the new one has passed, and not on the way; never twice of one day', async () => {
    const order = await intoA();
    await runs(morning(1), { late: 1 }, ...toAll(order, 'A'));
    await dueOn(order, addDaysYmd(DUE, 5));
    await runs(morning(5), {});
    await runs(morning(6), { late: 1 }, ...toAll(order, 'A'));
    await runs(morning(7), { late: 1 });
    await dueOn(order, DUE);
    await runs(morning(8), { late: 1 });
  });

  it('the stores that something is still to come to, and not one that got all of its goods, or whose rest was cancelled', async () => {
    const [came, was, part] = [await intoBoth(), await intoBoth(), await intoBoth()];
    await arrives(came, [[0, 6]]);
    // Three came of B's four, and the last is cancelled.
    await arrives(was, [[1, 3]], { store: here.storeB });
    answered(await cut(await read(was), [[1, 1]]));
    // Some of each came: both still wait.
    await arrives(part, [[0, 5]]);
    await arrives(part, [[1, 1]], { store: here.storeB });
    await runs(
      morning(1),
      { late: 3 },
      ...toAll(came, 'B'),
      ...toAll(was, 'A'),
      ...toAll(part, 'A', 'B'),
    );
  });

  it('nobody of an order that came whole, was ended short or was cancelled, nor of one that was never sent or has no day; and of one that a correction opens again, if none was told of it before', async () => {
    const [whole, short, cancelled] = [await intoA(), await intoA(), await intoA()];
    await arrives(whole, [[0, 4]]);
    await arrives(short, [[0, 1]]);
    answered(await close(await read(short)));
    answered(await cancel(cancelled));
    await draftOf([[here.paper, 1]], DUE);
    for (const status of ['pendingApproval', 'approved'] as const) {
      await orderOf([[here.paper, 1]], status, DUE);
    }
    // No submission leaves an order without its day.
    await plant('order', await intoA(), { $set: { expectedDeliveryAt: null } });
    const late = await intoA();
    await runs(morning(1), { late: 1 }, ...toAll(late, 'A'));

    // Both come whole, and prove to be a ream short: the one was told of already, for the same day.
    await arrives(late, [[0, 4]]);
    await runs(morning(2), {});
    for (const order of [whole, late]) await giveBack(order, [[0, 1]], true);
    expect(await progress(whole)).toEqual(['issued', 'partiallyReceived', [3, 0]]);
    await runs(morning(3), { late: 2 }, ...toAll(whole, 'A'));
  });

  it('its buyer alone where nobody receives; and whoever is given the key later, on the next run', async () => {
    const order = await orderOf([[here.toner, 2, here.storeB]], 'issued', DUE);
    // All who hold the key in B, or over the company, until yesterday: the grants stand, and have run out.
    const theirs = {
      userId: { $in: [ofB.id, ofBoth.id, here.company.id, here.world.adminId] },
    };
    const until = (validTo: Date | null) =>
      RoleAssignmentModel.updateMany(theirs, { $set: { validTo } }).exec();
    expect((await until(new Date(Date.now() - 1_000))).modifiedCount).toBe(4);
    try {
      await runs(morning(1), { late: 1 }, toBuyer(order));
    } finally {
      await until(null);
    }
    await runs(morning(2), { late: 1 }, ...toKeepers(order, 'B'));
  });
});

describe('a run that something meets, or that fails (P5 plan §11.2)', () => {
  it('reads an order again just before it tells of it: what landed since its page was read is no longer late, or late at fewer stores', async () => {
    const [whole, atA] = [await intoA(), await intoBoth()];
    const [short, cancelled] = [await intoA(), await intoA()];
    const [moved, late] = [await intoA(), await intoA()];
    await arrives(short, [[0, 1]]);
    onceItsPageIsRead(async () => {
      await arrives(whole, [[0, 4]]);
      await arrives(atA, [[0, 6]]);
      answered(await close(await read(short)));
      answered(await cancel(cancelled));
      await dueOn(moved, addDaysYmd(DUE, 1));
    });
    await runs(morning(1), { late: 2, movedOn: 4 }, ...toAll(atA, 'B'), ...toAll(late, 'A'));
    await runs(morning(2), { late: 3 }, ...toAll(moved, 'A'));
  });

  it('beside another at one moment sends one notice each, whichever sends it; and the next run finds nothing left to say', async () => {
    const order = await intoBoth();
    // Each run waits for the other as both have read the order again, and are about to tell of it.
    const again = orders.findById.bind(orders);
    let other: (() => void) | null = null;
    vi.spyOn(orders, 'findById').mockImplementation(async (...asked) => {
      const doc = await again(...asked);
      if (other === null) await new Promise<void>((go) => (other = go));
      else other();
      return doc;
    });
    const before = await noticeIds();
    const both = await Promise.allSettled([
      lateDeliverySweeps.run(morning(1)),
      lateDeliverySweeps.run(morning(1)),
    ]);
    vi.restoreAllMocks();
    expect(other).not.toBeNull();
    expect(await sentSince(before)).toEqual(toAll(order, 'A', 'B').sort());
    // One that found a notice written under its hand says so, for the scheduler to run it again.
    const lost = both.flatMap((one) => (one.status === 'rejected' ? [String(one.reason)] : []));
    expect(lost).toEqual(
      lost.map(() => 'Error: the late-delivery sweep could not sweep 1 order(s)'),
    );
    await runs(morning(1), { late: 1 });
  });

  it('that cannot tell of one order tells of the rest, and fails; and the run after it sends what is missing, and nothing twice', async () => {
    const [unsent, untold] = [await intoBoth(), await intoA()];
    const [unread, late] = [await intoA(), await intoA()];
    const lost = new Error('the connection is lost');
    const sends = notificationsService.notify.bind(notificationsService);
    vi.spyOn(notificationsService, 'notify').mockImplementation(async (...asked) => {
      const [{ template, entityRef }] = asked;
      if (template === LATE && entityRef.entityId === unsent.id) throw lost;
      if (template === TO_COME && entityRef.entityId === untold.id) throw lost;
      return sends(...asked);
    });
    const again = orders.findById.bind(orders);
    vi.spyOn(orders, 'findById').mockImplementation((...asked) =>
      asked[0] === unread.id ? Promise.reject(lost) : again(...asked),
    );
    // Neither of an order's two notices holds back the other.
    await runs(
      morning(1),
      { late: 1, failed: 3 },
      ...toKeepers(unsent, 'A', 'B'),
      toBuyer(untold),
      ...toAll(late, 'A'),
    );
    vi.restoreAllMocks();
    await runs(
      morning(1),
      { late: 4 },
      toBuyer(unsent),
      ...toKeepers(untold, 'A'),
      ...toAll(unread, 'A'),
    );
  });

  it('with one of its two notices switched off sends the other, and fails each morning until it is on again', async () => {
    const order = await intoA();
    await switchedOff(LATE, async () => {
      await runs(morning(1), { failed: 1 }, ...toKeepers(order, 'A'));
      await runs(morning(2), { failed: 1 });
    });
    await runs(morning(3), { late: 1 }, toBuyer(order));
    const next = await intoA();
    await switchedOff(TO_COME, () => runs(morning(4), { failed: 2 }, toBuyer(next)));
    await runs(morning(5), { late: 2 }, ...toKeepers(next, 'A'));
  });

  it('reads on past a full page, and skips no order where one ends and the next begins', async () => {
    const late = await intoA();
    const row = await stored(late);
    // Two pages and a half of copies, whose ids come before those of every order there is. Late are the last
    // of the first page, the first of the second, and the last of all.
    const size = LATE_ORDER_PAGE * 2.5;
    const isLate = [LATE_ORDER_PAGE - 1, LATE_ORDER_PAGE, size - 1];
    const copies = Array.from({ length: size }, (_, i) => ({
      ...row,
      _id: Types.ObjectId.createFromTime(i + 1),
      number: `${late.number}-${String(i)}`,
      expectedDeliveryAt: dayAt(isLate.includes(i) ? DUE : addDaysYmd(DUE, 1)),
    }));
    const { collection } = AdministrationPurchaseOrderModel;
    await collection.insertMany(copies);
    try {
      await runs(
        morning(1),
        { late: 4 },
        ...isLate.flatMap((i) => toAll({ id: String(copies[i]?._id) }, 'A')),
        ...toAll(late, 'A'),
      );
    } finally {
      await collection.deleteMany({ _id: { $in: copies.map((copy) => copy._id) } });
    }
  });
});

describe('each of its notices (P5 plan §11.1, §11.3)', () => {
  it('says the order’s number and nothing else, in both languages; the buyer’s opens the order, and a keeper’s what is due of it at their stores; and leaves the order as it was', async () => {
    const order = await intoBoth();
    // By the clock that the list of what is due goes by, as a run with no moment of its own does.
    await dueOn(order, addDaysYmd(cairoYmd(new Date()), -1));
    await leaves({ orders: [order] }, () =>
      runs(undefined, { late: 1 }, ...toAll(order, 'A', 'B')),
    );

    const inbox = async (who: Person): Promise<NotificationDto[]> => {
      const res = await request(here.world.app)
        .get(`/api/v1/platform/notifications?pageSize=100&entityId=${order.id}`)
        .set('Authorization', `Bearer ${who.token}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return data<NotificationDto[]>(res).filter(({ templateKey }) =>
        [LATE, TO_COME].includes(templateKey),
      );
    };
    const said = (rows: readonly NotificationDto[]) =>
      rows.map(({ title, body, category, channels }) => [
        ...[title.en, body.en, title.ar, body.ar, category],
        channels.map(({ channel }) => channel).join(' '),
      ]);
    const { number } = order;
    const ofBuyer = await inbox(here.officer);
    expect(said(ofBuyer)).toEqual([
      [
        'Purchase order past its delivery date',
        `The delivery date of purchase order ${number} has passed, and not all of it is recorded as received.`,
        'أمر شراء تأخر توريده',
        `انقضى موعد تسليم أمر الشراء ${number} ولم يُسجَّل استلام كل ما فيه بعد.`,
        ...['workflow', 'inApp email'],
      ],
    ]);
    const [forBuyer = ''] = ofBuyer.map((row) => notificationTargetPath(row.entityRef, row.id));
    expect(forBuyer).toBe(`/administration/purchase-orders/${order.id}`);
    answered(await as(here.officer).get(forBuyer.replace('/administration', '')));

    const [paper, toner] = ['OC-ST-A: Paper 6', 'OC-ST-B: Toner 4'];
    for (const [who, due] of [
      [ofA, [paper]],
      [ofB, [toner]],
      [ofBoth, [paper, toner]],
      [here.company, [paper, toner]],
    ] as const) {
      const rows = await inbox(who);
      expect(said(rows)).toEqual([
        [
          'A delivery to your warehouse is late',
          `The delivery date of purchase order ${number} has passed, and items on it are not recorded as received at the warehouse.`,
          'توريد تأخر وصوله إلى مخزنك',
          `انقضى موعد تسليم أمر الشراء ${number}، وما زالت فيه بنود لم يُسجَّل استلامها في المخزن.`,
          ...['workflow', 'inApp email'],
        ],
      ]);
      const [path = ''] = rows.map((row) => notificationTargetPath(row.entityRef, row.id));
      expect(path).toBe(`/administration/goods-receipts/receivable?purchaseOrderId=${order.id}`);
      // The page asks the list for that order, by the address it was opened with.
      const list = answered<AdministrationReceivableOrderDto[]>(
        await as(who).get(path.replace('/administration', '')),
      );
      expect(
        list.map((group) => [
          `${group.warehouse.code}: ${group.lines.map((line) => `${line.itemName.en} ${String(line.toComeQty)}`).join(', ')}`,
          ...[group.purchaseOrderNumber, group.isLate, group.mayPost],
        ]),
      ).toEqual(due.map((one) => [one, number, true, true]));
      // Not the order itself, which they may not open.
      refused(await as(who).get(`/purchase-orders/${order.id}`), 403, 'FORBIDDEN');
    }
  });
});

describe('its task (P5 plan §11.2, §15; P5.12)', () => {
  it('is one of the module’s seven, and the scheduler runs it by its name: an order of yesterday is told of, and one of today is not', async () => {
    const tasks = '/api/v1/platform/scheduled-tasks';
    const signed = (req: request.Test): request.Test =>
      req.set('Authorization', `Bearer ${here.world.adminToken}`);
    const res = await signed(request(here.world.app).get(tasks));
    const known = answered<{ key: string; cron: string; status: string }[]>(res);
    expect(
      known
        .filter(({ key }) => key.startsWith('administration.'))
        .map(({ key, cron, status }) => [key, cron, status]),
    ).toEqual(
      [
        'administration.lateDeliveries',
        'administration.leaverDrafts',
        'administration.materialRequestApprovals',
        'administration.purchaseOrderApprovals',
        'administration.purchaseRequestApprovals',
        'administration.rfqBiddingDue',
        'administration.stockAdjustmentApprovals',
      ].map((key) => [key, '0 6 * * *', 'active']),
    );

    const [late, due] = [await intoA(), await intoA()];
    const today = cairoYmd(new Date());
    await dueOn(late, addDaysYmd(today, -1));
    await dueOn(due, today);
    const before = await noticeIds();
    const ran = await signed(
      request(here.world.app).post(`${tasks}/administration.lateDeliveries/run`),
    );
    expect(ran.status, JSON.stringify(ran.body)).toBe(204);
    expect(await sentSince(before)).toEqual([...toAll(late, 'A')].sort());
  });
});
