// What the two suites of an order's end share (P5 plan §12.2): the world they boot, with its buyers,
// whoever may end their orders and two stores; an order brought by the module's own routes to wherever a
// case begins; what a goods receipt and a supplier return will do to it; and what is held after every
// case. `administration-order-closing.spec.ts` has the acts that end an order and the close of its
// requests, `administration-order-receiving.spec.ts` what a receipt and a return move of it.
//
// No goods receipt exists before P5.6, so these cases keep their own, in a collection of the test: written
// in the transaction that moves the order, as a posting will, and read for the orders' registry in the
// transaction of whoever asks.
import { Types, connection, type ClientSession } from 'mongoose';
import request from 'supertest';
import { expect, vi } from 'vitest';
import {
  AUDIT_STREAM_TOPIC,
  AdministrationEvents,
  PO_CLAIM_OPEN,
  branchTopicRoom,
  topicRoom,
  type AdministrationCatalogItemDto,
  type AdministrationItemCategoryDto,
  type AdministrationItemDto,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationSupplierDetailDto,
  type AdministrationWarehouseDto,
  type ApiErrorDetail,
  type DataScope,
  type EntityChangedPayload,
  type EventEnvelope,
} from '@ecms/contracts';
import { emitToRoom } from '../../../src/infrastructure/realtime/socket-server';
import { AuditLogModel } from '../../../src/platform/audit/audit.model';
import { subscribe } from '../../../src/platform/kernel/event-bus';
import { unitOfWork } from '../../../src/platform/kernel/unit-of-work';
import { rbacService } from '../../../src/platform/rbac';
import { RoleModel } from '../../../src/platform/rbac/role.model';
import {
  giveBackReceivedLines,
  receivePurchaseOrderLines,
  registerPurchaseOrderReceiptReader,
  type GivenBackOrder,
  type ReceivedOrder,
} from '../../../src/modules/administration/procurement/purchase-orders';
import { heldBySource } from '../../../src/modules/administration/procurement/purchase-orders/purchase-order-progress';
import { AdministrationPurchaseOrderModel } from '../../../src/modules/administration/procurement/purchase-orders/purchase-order.model';
import { registerPurchaseOrderClaimReader } from '../../../src/modules/administration/procurement/purchase-requests';
import { AdministrationPurchaseRequestModel } from '../../../src/modules/administration/procurement/purchase-requests/purchase-request.model';
import { purchaseOrderApprovalType } from '../../../src/modules/administration/shared/approvals';
import {
  setAdministrationHookForTests,
  type AdministrationHookPoint,
} from '../../../src/modules/administration/shared/test-hooks';
import { AppError } from '../../../src/shared/errors';
import {
  administrationApi,
  approvedRequest,
  awardedRfq,
  bootAdministration,
  data,
  orderedClaims,
  plantEmployee,
  refusal,
  type AdministrationWorld,
} from './administration-fixtures';

export const VIEW = 'administrationPurchaseOrder.view';
export const APPROVE = 'administrationPurchaseOrder.approve';
export const CLOSE = 'administrationPurchaseOrder.close';
export const BLOCKED = 'ADMINISTRATION_TRANSITION_BLOCKED';
export const NOT_IN_STATUS = 'ADMINISTRATION_INVALID_TRANSITION';
export const STALE = 'STALE_DOCUMENT';

export type Answer = request.Response;
export type Need = AdministrationPurchaseRequestDetailDto;
export type Detail = AdministrationPurchaseOrderDetailDto;
/** An order that was submitted, as its caller last read it. */
export type Order = Detail & { number: string };
export interface Person {
  id: string;
  email: string;
  token: string;
}
export interface Place {
  branchId: string;
  departmentId: string;
}

export interface ClosingWorld {
  world: AdministrationWorld;
  atA: Place;
  atB: Place;
  paper: AdministrationItemDto;
  toner: AdministrationItemDto;
  /** One store in A, where the orders are written, and one in B, where goods of theirs may go too. */
  storeA: AdministrationWarehouseDto;
  storeB: AdministrationWarehouseDto;
  /** The seeded bundles: the officer orders, the manager may also end an order, the auditor reads. */
  officer: Person;
  manager: Person;
  affairs: Person;
  auditor: Person;
  /** Whoever asks for the goods, one a branch. */
  focalA: Person;
  focalB: Person;
  /** Who will post the receipts: a keeper of B, whom no order's branch concerns. */
  keeper: Person;
}

let here: ClosingWorld;
let category: AdministrationItemCategoryDto;
let ream: AdministrationCatalogItemDto;
let palm: AdministrationSupplierDetailDto;

let serial = 0;
const next = (): string => String((serial += 1)).padStart(3, '0');

export const as = (who: { token: string }, activeBranchId?: string) =>
  administrationApi(here.world.app, who.token, activeBranchId);
export const answered = <T = Order>(res: Answer, status = 200): T => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return data<T>(res);
};
/** Each detail as `field:code`, with its message where that is a fact of its own and not the act's words. */
const spelled = (message: string, details: readonly ApiErrorDetail[] = []): string[] =>
  details.map(({ field, code, message: said }) =>
    said === message ? `${field}:${code}` : `${field}:${code}:${said}`,
  );
export const refused = (res: Answer, status: number, code: string, details?: string[]): void => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  const told = refusal(res) as { code: string; message: string; details?: ApiErrorDetail[] };
  expect(told.code).toBe(code);
  if (details !== undefined) expect(spelled(told.message, told.details)).toEqual(details);
};
/** The same, of what a posting throws to whoever posts. */
export const thrown = async (
  act: Promise<unknown>,
  httpStatus: number,
  code: string,
  details: string[] = [],
): Promise<void> => {
  const error: unknown = await act.then(
    () => null,
    (reason: unknown) => reason,
  );
  if (!(error instanceof AppError)) throw new Error('it was to be refused', { cause: error });
  expect([error.httpStatus, error.code]).toEqual([httpStatus, code]);
  expect(spelled(error.message, error.details)).toEqual(details);
};

// ── What is ordered ─────────────────────────────────────────────────────────

/** An approved request of A's focal point, or of `who`: each line an item and how many. */
export const need = (
  lines: readonly (readonly [item: { id: string }, qty: number])[],
  who = here.focalA,
): Promise<Need> =>
  approvedRequest(
    here.world.app,
    who.token,
    lines.map(([{ id }, qty]) => ({ itemId: id, qty })),
    { number: `PR-2025-${next().padStart(6, '0')}` },
  );

/** A line of an order: how many of which request's line, its first unless said, and the store it goes to. */
export interface Bought {
  for: readonly (readonly [pr: Need, qty: number, at?: number])[];
  store?: AdministrationWarehouseDto;
}
interface Source {
  purchaseRequestId: string;
  prLineId: string;
  qty: number;
}
const sourcesOf = (bought: Bought['for']): Source[] =>
  bought.map(([pr, qty, at = 0]) => ({
    purchaseRequestId: pr.id,
    prLineId: pr.lines[at]?.lineId ?? '',
    qty,
  }));

/** An award that orders are written from: the offer's line, by the item. */
export interface Award {
  rfqId: string;
  quotationId: string | undefined;
  offered: ReadonlyMap<string, string | undefined>;
}
const itemOf = ([source]: Bought['for']): string => {
  const [pr, , at = 0] = source ?? [];
  return pr?.lines[at]?.itemId ?? '';
};
/** The award of all that these lines buy, at 50 pounds a unit. */
export const awarded = async (lines: readonly Bought[]): Promise<Award> => {
  // The RFQ asks for an item once, whatever the stores it goes to.
  const asked = new Map<string, Map<string, Source>>();
  for (const one of lines.flatMap(({ for: bought }) => bought)) {
    const itemId = itemOf([one]);
    const sources = asked.get(itemId) ?? new Map<string, Source>();
    for (const source of sourcesOf([one])) {
      const qty = (sources.get(source.prLineId)?.qty ?? 0) + source.qty;
      sources.set(source.prLineId, { ...source, qty });
    }
    asked.set(itemId, sources);
  }
  const rfqLines = [...asked.values()].map((sources) => ({ sources: [...sources.values()] }));
  const { rfq, quotations } = await awardedRfq(
    here.world.app,
    { buyer: here.officer.token, awarder: here.manager.token },
    {
      lines: rfqLines,
      quotations: [
        {
          supplierId: palm.id,
          offers: rfqLines.map(({ sources }) => [
            sources.reduce((sum, { qty }) => sum + qty, 0),
            50,
          ]),
        },
      ],
      winners: rfqLines.map(() => [0]),
    },
  );
  const offer = quotations[0];
  return {
    rfqId: rfq.id,
    quotationId: offer?.id,
    offered: new Map([...asked.keys()].map((id, i) => [id, offer?.lines[i]?.lineId])),
  };
};

/** A draft of an award, of its own unless one is given; the store is A's unless a line says. */
export const drafted = async (lines: readonly Bought[], from?: Award): Promise<Detail> => {
  const { rfqId, quotationId, offered } = from ?? (await awarded(lines));
  return answered(
    await as(here.officer).post('/purchase-orders', {
      ...{ rfqId, quotationId, expectedDeliveryAt: '2099-03-01', tax: 0 },
      lines: lines.map(({ for: bought, store = here.storeA }) => ({
        quotationLineId: offered.get(itemOf(bought)),
        sources: sourcesOf(bought),
        deliveryWarehouseId: store.id,
      })),
    }),
    201,
  );
};

const act = (
  who: { token: string },
  { id, version }: Pick<Detail, 'id' | 'version'>,
  name: string,
  body: object = {},
  activeBranchId?: string,
) => as(who, activeBranchId).post(`/purchase-orders/${id}/${name}`, { version, ...body });

/** The draft submitted; and approved; and sent, unless the case stops before. */
export const sent = async (
  draft: Detail,
  status: 'pendingApproval' | 'approved' | 'issued' = 'issued',
): Promise<Order> => {
  let order = answered(await act(here.officer, draft, 'submit'));
  if (status !== 'pendingApproval') {
    order = answered(await act(here.affairs, order, 'decide', { decision: 'approved' }));
  }
  if (status === 'issued') order = answered(await act(here.officer, order, 'issue'));
  expect(order.status).toBe(status);
  return order;
};
export const ordered = async (
  lines: readonly Bought[],
  status?: Parameters<typeof sent>[1],
  from?: Award,
): Promise<Order> => sent(await drafted(lines, from), status);

// ── What ends it ────────────────────────────────────────────────────────────

export const REASON = 'اعتذر المورد عن الباقي';
type Ending = Pick<Detail, 'id' | 'version'>;
export const cancel = (order: Ending, who: { token: string } = here.manager): Promise<Answer> =>
  act(who, order, 'cancel', { reason: REASON });
export const close = (
  order: Ending,
  who: { token: string } = here.manager,
  activeBranchId?: string,
): Promise<Answer> => act(who, order, 'close', { reason: REASON }, activeBranchId);
/** `cuts` as the place of each of the order's lines and the quantity cut of it. */
export const cut = (
  order: Pick<Detail, 'id' | 'version' | 'lines'>,
  cuts: readonly (readonly [at: number, qty: number])[],
  who: { token: string } = here.manager,
): Promise<Answer> =>
  act(who, order, 'cancel-remainder', {
    reason: REASON,
    lines: cuts.map(([at, qty]) => ({ lineId: order.lines[at]?.lineId, qty })),
  });
/** The cancel of what is left of a request: every line's, or the places and quantities named. */
export const cutNeed = (
  pr: Pick<Need, 'id' | 'version' | 'lines'>,
  cuts?: readonly (readonly [at: number, qty: number])[],
  who: { token: string } = here.manager,
): Promise<Answer> =>
  as(who).post(`/purchase-requests/${pr.id}/cancel-remainder`, {
    version: pr.version,
    reason: 'الباقي متوفر في المخزن',
    ...(cuts === undefined
      ? {}
      : { lines: cuts.map(([at, qty]) => ({ lineId: pr.lines[at]?.lineId, qty })) }),
  });

export const read = async (
  { id }: { id: string },
  who: { token: string } = here.manager,
): Promise<Order> => answered(await as(who).get(`/purchase-orders/${id}`));
export const readNeed = async (
  { id }: { id: string },
  who: { token: string } = here.manager,
): Promise<Need> => answered(await as(who).get(`/purchase-requests/${id}`));
export const actsOf = ({
  availableActions,
}: {
  availableActions: readonly { key: string; enabled: boolean; reason?: string | null }[];
}): string[] =>
  availableActions.map(({ key, enabled, reason }) => `${key}:${enabled ? 'on' : (reason ?? '')}`);
/** What the record offers of the acts that end an order, or a part of it. */
export const endsOf = (order: Parameters<typeof actsOf>[0]): string[] =>
  actsOf(order).filter((one) => /^(cancel|close|cancelRemainder):/.test(one));

export const stored = async ({ id }: { id: string }) => {
  const row = await AdministrationPurchaseOrderModel.findById(id).lean().exec();
  if (row === null) throw new Error('the order is stored');
  return row;
};
export const storedNeed = async ({ id }: { id: string }) => {
  const row = await AdministrationPurchaseRequestModel.findById(id).lean().exec();
  if (row === null) throw new Error('the request is stored');
  return row;
};
/** How far an order has come: its status and what arrived, then what each line received and lost. */
export const progress = async (order: { id: string }) => {
  const { status, receiptStatus, lines } = await stored(order);
  return [status, receiptStatus, ...lines.map((one) => [one.receivedQty, one.cancelledQty])];
};
/** How far a request has: its status and what was ordered, then what each line has ordered and lost. */
export const bought = async (pr: { id: string }) => {
  const { status, orderStatus, lines } = await storedNeed(pr);
  return [status, orderStatus, ...lines.map((one) => [one.orderedQty, one.cancelledQty])];
};
export const versionOf = async (pr: { id: string }): Promise<number> => (await storedNeed(pr)).__v;
const MODELS = {
  order: AdministrationPurchaseOrderModel,
  need: AdministrationPurchaseRequestModel,
};
/** Written past the routes: what a case needs and no act leaves, which the case says why. */
export const plant = async (
  of: keyof typeof MODELS,
  { id }: { id: string },
  update: { $set?: object; $unset?: object },
): Promise<void> => {
  await MODELS[of].collection.updateOne({ _id: new Types.ObjectId(id) }, update);
};

// ── The goods receipts and the returns that P5.6 to P5.8 will write ─────────

interface Receipt {
  purchaseOrderId: string;
  /** Null on a draft. */
  number: string | null;
  warehouseCode: string;
  writtenBy: string;
  day: string;
}
const receipts = () => connection.collection<Receipt>('test_goods_receipts');
let unread: Error | null = null;
/** What the receipts answer until the case ends: that they cannot be read. */
export const receiptsUnread = (error: Error): void => {
  unread = error;
};

/** The registry's questions about orders, and the requests', each with whether a transaction asked it. */
const questions: { of: string; within: boolean }[] = [];
const inside = (session?: ClientSession): boolean => session?.inTransaction() === true;
/** Whether each question about this record that `one` made the server ask came from a transaction. */
export const askedBy = async (
  { id }: { id: string },
  one: () => Promise<unknown>,
): Promise<boolean[]> => {
  questions.length = 0;
  await one();
  return questions.flatMap(({ of, within }) => (of === id ? [within] : []));
};

/** What each order line received, less what went back of it, by its id: told by the postings alone. */
const arrived = new Map<string, number>();
const count = (
  { lines }: Pick<Detail, 'lines'>,
  moved: readonly (readonly [at: number, qty: number, index?: number])[],
  sign: 1 | -1,
): void => {
  for (const [at, qty] of moved) {
    const id = lines[at]?.lineId ?? '';
    arrived.set(id, (arrived.get(id) ?? 0) + sign * qty);
  }
};

const postedNow = (order: { id: string }): Receipt => ({
  purchaseOrderId: order.id,
  number: `GRN-TEST-${next()}`,
  warehouseCode: here.storeA.code,
  writtenBy: 'أمين المخزن',
  day: '2026-12-26',
});
/**
 * A goods receipt posted: itself, then what it accepted of the order's lines, by their place, in one
 * transaction. The place of a line on the receipt is its own, or the third of the three. `fail` is what
 * a later step of the posting throws.
 */
export const receive = async (
  order: Pick<Detail, 'id' | 'lines'>,
  accepted: readonly (readonly [at: number, qty: number, index?: number])[],
  {
    store = here.storeA,
    at = new Date(),
    fail,
  }: { store?: { id: string }; at?: Date; fail?: Error } = {},
): Promise<ReceivedOrder & { number: string }> => {
  const receipt = postedNow(order);
  const moved = await unitOfWork(async (session) => {
    await receipts().insertOne({ ...receipt }, { session });
    const done = await receivePurchaseOrderLines(
      {
        purchaseOrderId: order.id,
        warehouseId: store.id,
        lines: accepted.map(([place, acceptedQty, index], i) => ({
          index: index ?? i,
          poLineId: order.lines[place]?.lineId ?? String(new Types.ObjectId()),
          acceptedQty,
        })),
      },
      { userId: here.keeper.id, at },
      session,
    );
    if (fail !== undefined) throw fail;
    return done;
  });
  count(order, accepted, 1);
  return { ...moved, number: receipt.number ?? '' };
};
/** A supplier return posted, of real goods or of an entry error. The receipt stays posted. */
export const giveBack = async (
  order: Pick<Detail, 'id' | 'lines'>,
  back: readonly (readonly [at: number, qty: number])[],
  entryError: boolean,
): Promise<GivenBackOrder> => {
  const moved = await unitOfWork((session) =>
    giveBackReceivedLines(
      {
        purchaseOrderId: order.id,
        lines: back.map(([place, qty]) => ({ poLineId: order.lines[place]?.lineId ?? '', qty })),
        entryError,
      },
      { userId: here.keeper.id, at: new Date() },
      session,
    ),
  );
  if (moved.gaveBack) count(order, back, -1);
  return moved;
};
/** A receipt still in draft at a store, by whom: what a refusal says of it. */
export const draftReceipt = async (
  order: { id: string },
  { code }: AdministrationWarehouseDto,
  writtenBy: string,
): Promise<string> => {
  const draft = { ...postedNow(order), number: null, warehouseCode: code, writtenBy };
  await receipts().insertOne(draft);
  return `${code} · ${writtenBy} · ${draft.day}`;
};
export const dropDrafts = async ({ id }: { id: string }): Promise<void> => {
  await receipts().deleteMany({ purchaseOrderId: id, number: null });
};

// ── What an act leaves behind ───────────────────────────────────────────────

const heard: EventEnvelope[] = [];
/** What was told since `from`, in the order it was told, of these orders and requests. */
export const eventsSince = (from: number, ...of: readonly { id: string }[]) =>
  heard.slice(from).flatMap(({ name, payload }) => {
    const { purchaseOrderId, purchaseRequestId } = payload as { [id: string]: unknown };
    const id = purchaseRequestId ?? purchaseOrderId;
    return of.some((one) => one.id === id) ? [{ name, payload }] : [];
  });
export const heardSoFar = (): number => heard.length;

export const trail = async (
  entityType: 'purchaseOrder' | 'purchaseRequest',
  { id }: { id: string },
) =>
  (
    await AuditLogModel.find({
      'entityRef.moduleId': 'administration',
      'entityRef.entityType': entityType,
      'entityRef.entityId': id,
    })
      .sort({ _id: 1 })
      .lean()
      .exec()
  ).map(({ action, actor, changes }) => ({ action, by: String(actor.userId), changes }));

/** The rooms a record is told in: the company's, then its own branch's. */
export const roomsOf = (
  entity: 'purchaseOrder' | 'purchaseRequest',
  { id }: { id: string },
  branchId: string,
): string[] => {
  const topic = `administration.${entity}`;
  return [topicRoom(topic), branchTopicRoom(topic, branchId)].map((room) => `${id} ${room}`);
};
/** Each record and room told of while `one` ran, in order; the audit screen's own hears all. */
export const toldBy = async (one: () => Promise<unknown>): Promise<string[]> => {
  const emitted = vi.mocked(emitToRoom);
  emitted.mockClear();
  await one();
  return emitted.mock.calls.flatMap(([room, , payload]) => {
    const { module, entityId } = payload as EntityChangedPayload;
    return module === 'administration' && room !== topicRoom(AUDIT_STREAM_TOPIC)
      ? [`${entityId} ${room}`]
      : [];
  });
};
/** That nothing of these orders and requests moved while `one` ran: no row, no trail, and no event. */
export const leaves = async (
  { orders, needs = [] }: { orders: readonly { id: string }[]; needs?: readonly { id: string }[] },
  one: () => Promise<unknown>,
): Promise<void> => {
  const state = async () =>
    Promise.all([
      ...orders.map(stored),
      ...needs.map(storedNeed),
      ...orders.map((order) => trail('purchaseOrder', order)),
      ...needs.map((pr) => trail('purchaseRequest', pr)),
    ]);
  const [before, from] = [await state(), heardSoFar()];
  await one();
  expect(await state()).toEqual(before);
  expect(eventsSince(from, ...orders, ...needs)).toEqual([]);
};

// ── What holds after every case ─────────────────────────────────────────────

const HOOKS: readonly AdministrationHookPoint[] = [
  'purchaseOrder.cancel.beforeWrite',
  'purchaseOrder.close.beforeWrite',
  'purchaseOrder.cancelRemainder.beforeWrite',
  'purchaseRequest.cancelRemainder.beforeWrite',
];

/**
 * Every order and request of the database, whatever the case was about (P5 plan §7.15, checks 2 and 5):
 * a line received what the postings say, and with what was cancelled no more than was ordered; an order
 * says how far its lines have come, and is stamped closed when it is; a request is closed only once every
 * line of it is ordered or cancelled, and is not left open once no order holds any of it.
 */
export const closingHeldAfterEach = async (): Promise<void> => {
  vi.restoreAllMocks();
  unread = null;
  for (const point of HOOKS) setAdministrationHookForTests(point, null);
  const { held, said, reached, told } = await orderedClaims();
  expect(said, 'what the requests say was ordered is what the live orders hold').toEqual(held);
  expect(told, 'and how far each says it went is how far its lines did').toEqual(reached);

  const [orders, requests] = await Promise.all([
    AdministrationPurchaseOrderModel.find().lean().exec(),
    AdministrationPurchaseRequestModel.find({ approvedAt: { $ne: null } })
      .lean()
      .exec(),
  ]);
  const claimed = new Set<string>();
  for (const { number, status, receiptStatus, lines, ...order } of orders) {
    const name = `${String(number)} ${status}`;
    const [due, came] = [
      lines.map((one) => one.qty - one.receivedQty - one.cancelledQty),
      lines.map((one) => one.receivedQty),
    ];
    expect(came, `${name}: received`).toEqual(
      lines.map((one) => arrived.get(String(one._id)) ?? 0),
    );
    expect(Math.min(0, ...due), `${name}: never more than ordered`).toBe(0);
    const ended = status === 'closed';
    if (ended || status === 'issued') {
      const some = came.some((qty) => qty > 0) ? 'partiallyReceived' : 'notReceived';
      const whole = due.every((qty) => qty === 0);
      expect(receiptStatus, name).toBe(whole ? 'fullyReceived' : some);
      expect(whole, `${name}: closed with nothing to come`).toBe(ended);
    } else {
      expect(receiptStatus, name).toBe('notReceived');
    }
    const short = (order.closeReason ?? null) !== null;
    expect((order.closedAt ?? null) !== null, `${name}: closedAt`).toBe(ended);
    expect((order.closedByUserId ?? null) !== null, `${name}: who, and why`).toBe(short);
    expect(short && !ended, `${name}: a reason`).toBe(false);
    if (!PO_CLAIM_OPEN[status]) continue;
    for (const line of lines) {
      heldBySource(line).forEach((qty, i) => {
        if (qty > 0) claimed.add(String(line.sources[i]?.purchaseRequestId));
      });
    }
  }
  for (const { _id, number, status, closedAt, lines } of requests) {
    const bought = lines.every((one) => one.orderedQty + one.cancelledQty >= one.qty);
    const name = `${String(number)} ${status}`;
    expect((closedAt ?? null) !== null, `${name}: closedAt`).toBe(status === 'closed');
    if (status === 'closed') expect(bought, `${name}: all of it bought`).toBe(true);
    if (status === 'approved' && bought) {
      expect(claimed.has(String(_id)), `${name}: an order holds it open`).toBe(true);
    }
  }
};

export const bootOrderClosing = async (label: string): Promise<ClosingWorld> => {
  const world = await bootAdministration(label);
  // What `as` needs, before the rest of the world is there.
  here = { world } as ClosingWorld;
  const admin = { token: world.adminToken };
  const made = async <T>(path: string, body: Record<string, unknown>): Promise<T> =>
    answered<T>(await as(admin).post(path, body), 201);
  const platform = async (path: string, body: object): Promise<string> => {
    const res = await request(world.app)
      .post(`/api/v1/platform${path}`)
      .set('Authorization', `Bearer ${world.adminToken}`)
      .send(body);
    return answered<{ id: string }>(res, 201).id;
  };
  const purchasing = await platform('/department-catalog', {
    code: 'ADM-OC',
    name: { ar: 'المشتريات', en: 'Purchasing' },
  });
  const department = (code: string, branchId: string) =>
    platform('/departments', { code, branchId, catalogId: purchasing });
  here.atA = {
    branchId: world.branchAId,
    departmentId: await department('OC-A', world.branchAId),
  };
  here.atB = {
    branchId: world.branchBId,
    departmentId: await department('OC-B', world.branchBId),
  };

  ream = await made('/catalog-items', { kind: 'unit', name: { ar: 'رزمة', en: 'Ream' } });
  category = await made('/item-categories', { name: { ar: 'قرطاسية', en: 'Stationery' } });
  const item = (ar: string, en: string): Promise<AdministrationItemDto> =>
    made('/items', { name: { ar, en }, categoryId: category.id, unitId: ream.id });
  here.paper = await item('ورق', 'Paper');
  here.toner = await item('حبر', 'Toner');
  palm = await made('/suppliers', { name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' } });
  const store = (code: string, branchId: string): Promise<AdministrationWarehouseDto> =>
    made('/warehouses', {
      code,
      name: { ar: `مخزن ${code}`, en: `Store ${code}` },
      branchId,
      type: 'main',
    });
  here.storeA = await store('OC-ST-A', world.branchAId);
  here.storeB = await store('OC-ST-B', world.branchBId);

  const bundled = async (who: string, key: string, at = here.atA): Promise<Person> => {
    const signed = await signIn(who, [], 'own', at);
    const bundle = await RoleModel.findOne({ key: `administration-${key}` })
      .lean()
      .exec();
    await rbacService.ensureAssignment(signed.id, String(bundle?._id), 'organization');
    return { ...signed, token: await world.login(signed.email) };
  };
  here.officer = await bundled('officer', 'procurement-officer');
  here.manager = await bundled('head-buyer', 'procurement-manager');
  here.affairs = await bundled('affairs', 'affairs-manager');
  here.auditor = await bundled('auditor', 'auditor');
  const asks = ['administrationPurchaseRequest.view', 'administrationPurchaseRequest.create'];
  here.focalA = await signIn('focal-a', asks, 'department', here.atA);
  here.focalB = await signIn('focal-b', asks, 'department', here.atB);
  here.keeper = await signIn('keeper', [], 'own', here.atB);

  // One rung over the company, for the one band the policy opens with.
  answered(
    await request(world.app)
      .put('/api/v1/platform/approvals')
      .set('Authorization', `Bearer ${world.adminToken}`)
      .send({
        requestType: purchaseOrderApprovalType(1),
        departmentCatalogId: purchasing,
        branchId: null,
        steps: [{ permissionKey: APPROVE, level: 'organization', label: null }],
        isActive: true,
        basedOn: null,
      }),
  );

  await connection.createCollection('test_goods_receipts');
  registerPurchaseOrderReceiptReader(async (purchaseOrderId, session) => {
    questions.push({ of: purchaseOrderId, within: inside(session) });
    if (unread !== null) throw unread;
    const rows = await receipts()
      .find({ purchaseOrderId }, session === undefined ? {} : { session })
      .sort({ _id: 1 })
      .toArray();
    return {
      posted: rows.findLast(({ number }) => number !== null)?.number ?? null,
      drafts: rows.filter(({ number }) => number === null),
    };
  });
  // Beside the orders' own reader: it claims nothing, and says who asked.
  registerPurchaseOrderClaimReader((purchaseRequestIds, session) => {
    for (const of of purchaseRequestIds) questions.push({ of, within: inside(session) });
    return Promise.resolve(new Set<string>());
  });
  for (const name of Object.values(AdministrationEvents)) {
    subscribe(name, `${label}-integration-${name}`, (envelope) => {
      heard.push(envelope);
    });
  }
  return here;
};

/** Someone signed in with exactly `keys` at `scope`, and at work where they are placed. */
export const signIn = async (
  who: string,
  keys: string[],
  scope: DataScope,
  at: Place,
): Promise<Person> => {
  const signed = await here.world.person(`oc-${who}`, keys, scope, at);
  await plantEmployee(
    `OC-${next()}`,
    `موظف ${who}`,
    at.branchId,
    at.departmentId,
    'active',
    signed.id,
  );
  return signed;
};
