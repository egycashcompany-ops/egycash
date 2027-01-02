// The cancel of what is left of a material request that was partly issued, over real HTTP, real grants and a
// real database (P6 plan §7.5, §12.2; P6.5b): whose act it is, by which of its two keys; what it cuts, and
// that the request closes where nothing is left to give; whom it is refused, and why; whom it tells; and the
// draft of an issue that stands meanwhile. The cancel of one that nothing was issued of is
// `administration-material-request-decisions.spec.ts`'s, and the posting of an issue
// `administration-stock-issue-postings.spec.ts`'s, over the same world.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AdministrationEvents, type EventEnvelope } from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import { administrationMaterialRequestRepository as requests } from '../../src/modules/administration/warehouses/material-requests/material-request.repository';
import { subscribe } from '../../src/platform/kernel/event-bus';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { refusal, stopAdministration } from './helpers/administration-fixtures';
import { roomsOf, toldBy } from './helpers/order-closing-world';
import {
  BLOCKED,
  CANCEL,
  NOT_IN_STATUS,
  VIEW,
  at,
  cancelLeft,
  plantNumbered,
  record,
  stored,
  trail,
  withRole,
  type Detail,
} from './helpers/material-request-world';
import {
  actsOf,
  answered,
  as,
  person,
  refused,
  type Answer,
} from './helpers/stock-adjustment-world';
import {
  CREATE,
  askedFor,
  askedInB,
  begun,
  bootIssues,
  heldFor,
  issuable,
  issuesHeldAfterEach,
  letGo,
  post,
  posted,
  some,
  type Issue,
  type IssueWorld,
} from './helpers/stock-issue-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

const STALE = 'STALE_DOCUMENT';
const WHY = 'لم يعد مطلوبًا';

let here: IssueWorld;
const heard: EventEnvelope[] = [];
beforeAll(async () => {
  here = await bootIssues('mr-remainder');
  for (const name of Object.values(AdministrationEvents)) {
    subscribe(name, `material-request-remainder-${name}`, (envelope) => {
      heard.push(envelope);
    });
  }
}, 300_000);
afterEach(async () => {
  vi.restoreAllMocks();
  await issuesHeldAfterEach();
});
afterAll(async () => {
  await stopAdministration();
}, 60_000);

/** Approved for what each line asks, and given so much of each: what its department reads of it then. */
const partly = async (asked: readonly number[], given: readonly number[]): Promise<Detail> => {
  const of = await askedFor(asked);
  for (const [place, qty] of asked.entries()) await heldFor(of, place, qty);
  const lines = given.flatMap((qty, place) => (qty > 0 ? [some(of, place, qty)] : []));
  await posted(await begun(of, lines));
  return record(of);
};
/** What is named of the line at `place`. */
const cut = ({ lines }: Detail, place: number, qty: number) => ({
  lineId: lines[place]?.lineId,
  qty,
});
const counted = ({ lines }: Detail) =>
  lines.map(({ qty, issuedQty, cancelledQty }) => [qty, issuedQty, cancelledQty]);
/** What the act writes on its own row, and whom its notices went to since. */
const lastOf = async (of: { id: string }) => (await trail(of)).at(-1);
const toldOf = async (of: { id: string }, after: Date): Promise<unknown[]> =>
  (
    await NotificationModel.find({ 'entityRef.entityId': of.id, createdAt: { $gt: after } })
      .sort({ _id: 1 })
      .lean()
      .exec()
  ).map(({ templateKey, recipientUserId }) => [templateKey, String(recipientUserId)]);
/** That a refusal left the request as it was, and told nobody of anything. */
const leaves = async (of: { id: string }, act: () => Promise<unknown>): Promise<void> => {
  const state = async () => [await stored(of), await trail(of)];
  const before = await state();
  expect(await toldBy(act)).toEqual([]);
  expect(await state()).toEqual(before);
};
const NOTHING_LEFT = 'administration.materialRequest.unissuedCancelled';

describe('what it does (P6 plan §7.5)', () => {
  it('its department cuts some, and the store the rest: the request says who each time, and closes once nothing is left', async () => {
    const { asker, giver, keeper, world } = here;
    const of = await partly([5, 4, 3], [2, 0, 3]);
    expect(counted(of)).toEqual([
      [5, 2, 0],
      [4, 0, 0],
      [3, 3, 0],
    ]);
    expect(actsOf(await record(of, keeper))).toEqual(['cancelRemainder:on']);
    const [asItWent, from, before] = [await stored(of), heard.length, new Date()];
    let some_ = of;
    const rooms = await toldBy(async () => {
      some_ = answered<Detail>(
        await cancelLeft(keeper, of, [cut(of, 1, 3)], 'وُجدت في المخزن القديم'),
      );
    });
    expect(some_).toEqual({
      ...of,
      ...{ version: of.version + 1, availableActions: some_.availableActions },
      lines: of.lines.map((line, i) => (i === 1 ? { ...line, cancelledQty: 3 } : line)),
      remainderCancelledAt: expect.any(String) as string,
      remainderCancelledByUserId: keeper.id,
      remainderCancelReason: 'وُجدت في المخزن القديم',
      remainderCancelledAs: 'department',
    });
    expect(await record(of, keeper)).toEqual(some_);
    // What the store has still to give is less by it, and of what it gave nothing is touched.
    expect((await issuable(of)).lines.map(({ leftQty }) => leftQty)).toEqual([3, 1]);
    const row = await stored(of);
    expect(row).toMatchObject({
      status: 'approved',
      issueStatus: 'partiallyIssued',
      closedAt: null,
    });
    expect(row.__v).toBe(asItWent.__v + 1);
    expect(await lastOf(of)).toMatchObject({
      action: 'cancel',
      actor: { userId: expect.anything() as unknown },
      changes: [
        { field: 'scope', old: null, new: 'remainder' },
        { field: 'permission', old: null, new: CANCEL },
        { field: 'lines', old: null, new: [{ itemCode: of.lines[1]?.itemCode, qty: 3 }] },
        { field: 'reason', old: null, new: 'وُجدت في المخزن القديم' },
      ],
    });
    expect(rooms).toEqual(roomsOf('materialRequest', of, world.branchAId));
    expect(await toldOf(of, before)).toEqual([[NOTHING_LEFT, asker.id]]);
    expect(heard.slice(from)).toEqual([]);

    // All that is left of it, by whoever gives goods out of its store; they may open no request.
    const [then, moment] = [heard.length, new Date()];
    expect((await cancelLeft(giver, some_)).status).toBe(204);
    const over = await record(of);
    expect(over).toMatchObject({
      ...{ status: 'closed', issueStatus: 'fullyIssued', version: some_.version + 1 },
      ...{ remainderCancelledByUserId: giver.id, remainderCancelledAs: 'keeper' },
      ...{ remainderCancelReason: WHY, availableActions: [] },
    });
    expect(over.closedAt).toBe(over.remainderCancelledAt);
    expect(counted(over)).toEqual([
      [5, 2, 3],
      [4, 0, 4],
      [3, 3, 0],
    ]);
    expect((await lastOf(of))?.changes).toEqual([
      { field: 'scope', old: null, new: 'remainder' },
      { field: 'permission', old: null, new: CREATE },
      {
        field: 'lines',
        old: null,
        new: [
          { itemCode: of.lines[0]?.itemCode, qty: 3 },
          { itemCode: of.lines[1]?.itemCode, qty: 1 },
        ],
      },
      { field: 'status', old: 'approved', new: 'closed' },
      { field: 'issueStatus', old: 'partiallyIssued', new: 'fullyIssued' },
      { field: 'reason', old: null, new: WHY },
    ]);
    expect(await toldOf(of, moment)).toEqual([[NOTHING_LEFT, asker.id]]);
    expect(heard.slice(then).map(({ name, payload }) => ({ name, payload }))).toEqual([
      {
        name: 'administration.materialRequest.closed',
        payload: expect.objectContaining({ materialRequestId: of.id, number: of.number }) as object,
      },
    ]);
    // It takes no more, of anybody.
    refused(await cancelLeft(keeper, over), 422, NOT_IN_STATUS, ['status:closed']);
  });
});

describe('whose it is (P6 plan §4.2, §7.5)', () => {
  it('either key’s that reaches it: its department’s, or the one that gives goods out of its store', async () => {
    const { asker, auditor, elsewhere, unit, unitHead, world } = here;
    const of = await partly([5], [2]);
    // Neither key: whoever asked for it, whoever reads the issues, and whoever decides it.
    for (const who of [asker, auditor, unitHead]) {
      refused(await cancelLeft(who, of), 403, 'FORBIDDEN');
    }
    await leaves(of, async () => {
      // The store's key over another branch, and over its own department alone: neither keeps the store.
      refused(await cancelLeft(elsewhere, of), 404, 'NOT_FOUND');
      refused(await cancelLeft(unit, of), 404, 'NOT_FOUND');
    });
    // The top bar narrows either, as it does a read.
    const boss = await person('remainder-boss', [VIEW, CANCEL, CREATE], 'organization');
    refused(await cancelLeft(boss, of, undefined, WHY, world.branchBId), 404, 'NOT_FOUND');
    // Both keys: the department's is the one it is done under.
    const done = answered<Detail>(await cancelLeft(boss, of, [cut(of, 0, 1)]));
    expect(done.remainderCancelledAs).toBe('department');
    // Its department's key over the department alone reaches it too.
    const inA = { branchId: world.branchAId, departmentId: here.wh.departmentAId };
    const head = await person('remainder-head', [VIEW, CANCEL], 'department', inA);
    expect(answered<Detail>(await cancelLeft(head, done)).status).toBe('closed');
  });

  it('is offered to each as the route would answer them, and not before something was issued', async () => {
    const { blind, keeper } = here;
    const of = await askedFor([5]);
    await heldFor(of, 0, 5);
    const gives = await withRole(blind, [VIEW], 'branch');
    expect(actsOf(await record(of, keeper))).toEqual(['cancel:on']);
    // The store is told that the act is there, and why not yet: until then it is the department's to cancel.
    expect(actsOf(await record(of, gives))).toEqual(['cancelRemainder:nothingIssued', 'issue:on']);
    refused(await cancelLeft(gives, of), 422, BLOCKED, ['lines:nothingIssued']);
    await posted(await begun(of, [some(of, 0, 2)]));
    const now = await record(of, gives);
    expect(now.availableActions).toMatchObject([
      { key: 'cancelRemainder', enabled: true, permission: CREATE },
      { key: 'issue', enabled: true, permission: CREATE },
    ]);
    expect((await record(of, keeper)).availableActions).toMatchObject([
      { key: 'cancelRemainder', enabled: true, permission: CANCEL },
    ]);
    answered(await cancelLeft(gives, now));
  });

  it('another branch’s is its own store’s', async () => {
    const { company, elsewhere, giver, wh, world } = here;
    const of = await askedInB(5);
    await heldFor(of, 0, 5);
    const given = { recipientEmployeeId: wh.keeperBId };
    await posted(await begun(of, [some(of, 0, 1)], company, given), undefined, elsewhere);
    const read = await record(of, here.away);
    refused(await cancelLeft(giver, read), 404, 'NOT_FOUND');
    const rooms = await toldBy(async () => {
      expect((await cancelLeft(elsewhere, read)).status).toBe(204);
    });
    expect(rooms).toEqual(roomsOf('materialRequest', of, world.branchBId));
  });
});

describe('what it is refused for (P6 plan §4.4)', () => {
  it('its status first, then its version, then its lines, each by its place; and it needs a reason', async () => {
    const { keeper } = here;
    const of = await partly([5, 4], [2, 0]);
    const unknown = { lineId: 'f'.repeat(24), qty: 1 };
    await leaves(of, async () => {
      refused(await cancelLeft(keeper, { ...of, version: of.version - 1 }), 409, STALE);
      refused(
        await cancelLeft(keeper, of, [cut(of, 0, 4), unknown, cut(of, 1, 1), cut(of, 1, 1)]),
        ...([422, BLOCKED] as const),
        ['lines.0.qty:qtyTooLarge:3', 'lines.1.lineId:unknownLine', 'lines.3.lineId:duplicateLine'],
      );
      for (const body of [{ version: of.version }, { version: of.version, reason: ' ' }]) {
        expect((await as(keeper).post(`${at(of)}/cancel-remainder`, body)).status).toBe(400);
      }
      expect((await cancelLeft(keeper, of, [])).status).toBe(400);
    });
    // Nothing was given of this one: it is cancelled whole instead.
    const whole = await askedFor([5]);
    await leaves(whole, async () => {
      refused(await cancelLeft(keeper, whole), 422, BLOCKED, ['lines:nothingIssued']);
    });
    await plantNumbered(whole, { status: 'pendingApproval' });
    refused(await cancelLeft(keeper, { ...whole, version: 0 }), 422, NOT_IN_STATUS, [
      'status:pendingApproval',
    ]);
  });

  it('while an issue of it is in draft, a cut that leaves something goes through, and one that leaves nothing does not', async () => {
    const { giver, keeper } = here;
    const of = await partly([5, 4], [2, 0]);
    const doc = await begun(of, [some(of, 0, 3)]);
    // Its page says it may be done: whether a cut leaves nothing is known once it is sent.
    expect(actsOf(await record(of, keeper))).toEqual(['cancelRemainder:on']);
    const heldBack = (res: Answer, by: Issue | undefined): void => {
      refused(res, 422, BLOCKED, ['issues:draft']);
      const day = cairoYmd(new Date(by?.createdAt ?? ''));
      expect(refusal(res).details).toMatchObject([{ message: `م م · ${day}` }]);
    };
    await leaves(of, async () => {
      heldBack(await cancelLeft(keeper, of), doc);
    });
    const less = answered<Detail>(await cancelLeft(keeper, of, [cut(of, 0, 2), cut(of, 1, 4)]));
    expect([less.status, less.issueStatus]).toEqual(['approved', 'partiallyIssued']);
    // The draft stays, and is told when it is posted that it asks for more than is left.
    refused(await post(giver, doc), 422, BLOCKED, ['lines.0.qty:qtyTooLarge:1']);
    answered(await letGo(giver, doc));

    // One written between the last question and the write takes the cut back with it.
    let late: Issue | undefined;
    setAdministrationHookForTests('materialRequest.cancelRemainder.beforeWrite', async () => {
      setAdministrationHookForTests('materialRequest.cancelRemainder.beforeWrite', null);
      late = await begun(of, [some(of, 0, 1)]);
    });
    const before = [await stored(of), await trail(of)];
    heldBack(await cancelLeft(keeper, less), late);
    expect([await stored(of), await trail(of)]).toEqual(before);
    answered(await letGo(giver, late as Issue));
    expect(answered<Detail>(await cancelLeft(keeper, less)).status).toBe('closed');
  });
});

describe('beside an issue of it, at once (P6 plan §12.2)', () => {
  const between = (act: () => Promise<unknown>): void => {
    setAdministrationHookForTests('materialRequest.cancelRemainder.beforeWrite', async () => {
      setAdministrationHookForTests('materialRequest.cancelRemainder.beforeWrite', null);
      await act();
    });
  };

  it('one of the two lands, and the other hears what the request became: never more cut than was left', async () => {
    const { giver, keeper } = here;
    for (let round = 0; round < 3; round += 1) {
      const of = await partly([6], [1]);
      const doc = await begun(of, [some(of, 0, 3)]);
      const [cutRes, issueRes] = await Promise.all([
        cancelLeft(keeper, of, [cut(of, 0, 4)]),
        post(giver, doc),
      ]);
      const [cuts, gives] = [cutRes.status === 200, issueRes.status === 200];
      expect([cuts, gives].filter(Boolean), 'one lands').toHaveLength(1);
      if (cuts) refused(issueRes, 422, BLOCKED, ['lines.0.qty:qtyTooLarge:1']);
      // It hears that the request moved, or, once it has read it, what is left of it now.
      else if (cutRes.status === 409) refused(cutRes, 409, STALE);
      else refused(cutRes, 422, BLOCKED, ['lines.0.qty:qtyTooLarge:2']);
      expect(counted(await record(of))).toEqual([cuts ? [6, 1, 4] : [6, 4, 0]]);
    }
  });

  it('what lands between its read and its write refuses it, in the words of what the request became', async () => {
    const { giver, keeper } = here;
    // Given out in between: the cut is judged against what is no more, and is not made.
    const of = await partly([6], [1]);
    const doc = await begun(of, [some(of, 0, 2)]);
    between(async () => answered(await post(giver, doc)));
    refused(await cancelLeft(keeper, of, [cut(of, 0, 1)]), 409, STALE);
    // Two cuts of the same lines: the second is told the request has moved.
    const now = await record(of);
    between(async () => answered(await cancelLeft(keeper, now, [cut(of, 0, 1)])));
    refused(await cancelLeft(keeper, now, [cut(of, 0, 1)]), 409, STALE);
    expect(counted(await record(of))).toEqual([[6, 3, 1]]);
    // Less is left than it cuts.
    const less = await record(of);
    const more = await begun(of, [some(of, 0, 1)]);
    between(async () => answered(await post(giver, more)));
    refused(await cancelLeft(keeper, less, [cut(of, 0, 2)]), 422, BLOCKED, [
      'lines.0.qty:qtyTooLarge:1',
    ]);
    // Nothing is left: the request has closed.
    const open = await record(of);
    const last = await begun(of, [some(of, 0, 1)]);
    between(async () => answered(await post(giver, last)));
    refused(await cancelLeft(keeper, open, [cut(of, 0, 1)]), 422, NOT_IN_STATUS, ['status:closed']);
    expect(counted(await record(of))).toEqual([[6, 5, 1]]);
  });

  it('a fault after its write leaves nothing of it', async () => {
    const { keeper } = here;
    const of = await partly([5], [2]);
    const write = requests.cancelRemainderWrite.bind(requests);
    vi.spyOn(requests, 'cancelRemainderWrite').mockImplementationOnce(async (...given) => {
      await write(...given);
      throw new Error('the connection fell');
    });
    await leaves(of, async () => {
      expect((await cancelLeft(keeper, of)).status).toBe(500);
    });
    expect(answered<Detail>(await cancelLeft(keeper, of)).status).toBe('closed');
  });
});

// The last, for the grant stays with whoever asks for everything above.
it('whoever asked for it is not told of what they did themselves', async () => {
  const { asker } = here;
  const of = await partly([5], [2]);
  const both = await withRole(asker, [CANCEL], 'branch');
  const before = new Date();
  answered(await cancelLeft(both, of));
  expect(await toldOf(of, before)).toEqual([]);
});
