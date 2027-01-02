// What is read of a store's returns over real HTTP, real grants and a real database (P6 plan §4.1, §6.6, §12.2;
// P6.4a): the register; what may still come back of a posted issue, which a return of it starts from; what the
// record of an issue says of its returns and offers, and what its request's page says of them; and the box that
// whoever hands the goods back is picked from. What writes a draft, its evidence and its hold on its store are
// `administration-stock-returns.spec.ts`'s, over the same world. No act posts an issue yet, so the posted ones
// are planted (P6.5).
//
// What a mocked spec cannot see: two keys that each open the same list, neither within the other's reach; a day
// of posting read as Cairo's; a return named on its issue to whoever may not open it; and a leaver found by the
// returns' own key.
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { AdministrationPersonDto, AdministrationStockReturnDto } from '@ecms/contracts';
import { stopAdministration } from './helpers/administration-fixtures';
import {
  actsOf,
  answered,
  as,
  refused,
  type Answer,
  type Person,
} from './helpers/stock-adjustment-world';
import { BLOCKED, withRole } from './helpers/material-request-world';
import {
  VIEW as ISSUES,
  askedFor,
  begun as issueBegun,
  letGo as issueLetGo,
  ofRequest,
  record as issueRecord,
} from './helpers/stock-issue-world';
import {
  BASE,
  CREATE,
  VIEW,
  askReturnable,
  at,
  back,
  begun,
  bootStockReturns,
  givenInB,
  givenOut,
  letGo,
  posted as postedBack,
  returnsHeldAfterEach,
  returnable,
  write,
  type Issue,
  type Return,
  type ReturnWorld,
} from './helpers/stock-return-world';

let here: ReturnWorld;
const nowhere = () => ({ id: String(new Types.ObjectId()) });

const register = async (
  who: Person,
  query: Record<string, string> = {},
  activeBranchId?: string,
): Promise<AdministrationStockReturnDto[]> =>
  answered<AdministrationStockReturnDto[]>(
    await as(who, activeBranchId).get(
      `${BASE}?${new URLSearchParams({ pageSize: '100', ...query }).toString()}`,
    ),
  );
/** Posted, on `day` where a case names one; the number that it took. */
const numbered = async (doc: Return, day?: Date): Promise<string> =>
  String((await postedBack(doc, day)).number);
const idsOf = (rows: readonly { id: string }[]): string[] => rows.map(({ id }) => id);

/** Reads issues in every branch, and takes goods back into A's stores alone. */
let mixed: Person;

beforeAll(async () => {
  here = await bootStockReturns('return-reads');
  const ofA = await here.world.person('return-mixed', [CREATE], 'branch', {
    branchId: here.world.branchAId,
  });
  mixed = await withRole(ofA, [ISSUES], 'organization');
}, 300_000);

afterAll(async () => {
  await stopAdministration();
}, 60_000);

afterEach(returnsHeldAfterEach);

describe('the register (P6 plan §4.1)', () => {
  let ofA: Issue;
  let other: Issue;
  let ofB: Issue;
  /** Oldest first: a draft, one posted, one let go of, all three of A; and B's draft. */
  let drafted: Return;
  let posted: Return;
  let ended: Return;
  let inB: Return;
  let number: string;

  beforeAll(async () => {
    const { taker, takerOfAll } = here;
    [ofA, other, ofB] = [await givenOut([5, 4]), await givenOut([3]), await givenInB()];
    drafted = await begun(ofA, [back(ofA, 0, 2)]);
    posted = await begun(ofA, [back(ofA, 1, 1, { condition: 'damaged', reasonCode: 'defective' })]);
    // Two minutes into the first of June in Cairo, which is still May by the clock the row is kept in.
    number = await numbered(posted, new Date('2024-05-31T21:02:00.000Z'));
    ended = answered<Return>(await letGo(taker, await begun(other, [back(other, 0, 1)])));
    inB = await begun(ofB, [back(ofB, 0, 1)], takerOfAll);
  }, 120_000);

  it('is its reader’s branches, newest first, each row as its record has it', async () => {
    const { lister, taker, takerOfAll, takerOfB, takerOfUnit, world } = here;
    const ofBranchA = [ended.id, posted.id, drafted.id];
    for (const who of [taker, takerOfUnit]) expect(idsOf(await register(who))).toEqual(ofBranchA);
    expect(idsOf(await register(takerOfB))).toEqual([inB.id]);
    expect(idsOf(await register(lister))).toEqual([inB.id, ...ofBranchA]);
    expect(idsOf(await register(takerOfAll, {}, world.branchAId))).toEqual(ofBranchA);
    expect(idsOf(await register(takerOfAll, {}, world.branchBId))).toEqual([inB.id]);

    const [row] = await register(taker, { status: 'posted' });
    const whole = answered<Return>(await as(taker).get(at(posted)));
    expect(row).toMatchObject({ status: 'posted', number, hasDamaged: true });
    for (const [key, value] of Object.entries(row ?? {})) {
      expect(whole[key as keyof Return], key).toEqual(value);
    }

    const res = await as(lister).get(`${BASE}?pageSize=2&page=2`);
    expect(idsOf(answered(res))).toEqual([posted.id, drafted.id]);
    expect((res.body as { meta: unknown }).meta).toMatchObject({
      page: 2,
      pageSize: 2,
      totalItems: 4,
    });
  });

  it('narrows by status, store, issue, department, days of posting and the start of either number', async () => {
    const { lister, wh } = here;
    const found = async (query: Record<string, string>) => idsOf(await register(lister, query));
    for (const [query, rows] of [
      [{ status: 'draft' }, [inB, drafted]],
      [{ status: 'posted,cancelled' }, [ended, posted]],
      [{ warehouseId: ofA.warehouse.warehouseId }, [posted, drafted]],
      [{ stockIssueId: other.id }, [ended]],
      // One department is a copy of itself in each branch, so it is asked by all of them.
      [{ departmentIds: wh.departmentAId }, [ended, posted, drafted]],
      [{ departmentIds: `${wh.departmentAId},${wh.departmentBId}` }, [inB, ended, posted, drafted]],
      [{ departmentIds: here.departmentA2Id }, []],
      [{ from: '2024-06-01' }, [posted]],
      [{ from: '2024-06-01', to: '2024-06-01' }, [posted]],
      [{ to: '2024-05-31' }, []],
      [{ from: '2024-06-02' }, []],
      [{ search: number.toLowerCase() }, [posted]],
      [{ search: 'RTN-2024' }, [posted]],
      [{ search: other.number ?? '' }, [ended]],
      [{ search: '2024' }, []],
      [{ search: '.*' }, []],
    ] as const) {
      expect(await found(query), JSON.stringify(query)).toEqual(idsOf(rows));
    }
    // A branch is chosen in the top bar, and the order is one.
    for (const query of ['branchId=x', 'sortBy=number', 'status=approved']) {
      expect((await as(lister).get(`${BASE}?${query}`)).status, query).toBe(400);
    }
  });
});

describe('what may still come back of an issue (P6 plan §4.1, §7.7)', () => {
  it('is the lines with something left to bring back, in the issue’s order; a draft holds none of it', async () => {
    const { asker, taker } = here;
    const of = await givenOut([5, 4, 3]);
    await begun(of, [back(of, 0, 5)]);
    // Its second line has come back, and its third in part.
    await postedBack(await begun(of, [back(of, 1, 4), back(of, 2, 1)]));
    const told = (place: number) => {
      const { lineId, itemId, itemCode, itemName, unitId, unitName, qty } = of.lines[place] ?? {};
      return { issueLineId: lineId, itemId, itemCode, itemName, unitId, unitName, issuedQty: qty };
    };
    const shown = {
      ...{ stockIssueId: of.id, stockIssueNumber: of.number },
      departmentName: of.departmentName,
      warehouse: of.warehouse,
      recipient: { employeeId: asker.employeeId, name: 'موظف asker' },
      lines: [
        { ...told(0), returnedQty: 0, returnableQty: 5 },
        { ...told(2), returnedQty: 1, returnableQty: 2 },
      ],
    };
    expect(await returnable(of)).toEqual(shown);
    await postedBack(await begun(of, [back(of, 0, 5), back(of, 2, 2)]));
    expect(await returnable(of, taker)).toEqual({ ...shown, lines: [] });
  });

  it('is for whoever reads issues and for whoever takes goods back, each where that key reaches, and for nobody else', async () => {
    const { asker, auditor, elsewhere, giver, lister, taker, takerOfAll, takerOfB, world } = here;
    const [ofA, ofB] = [await givenOut([5]), await givenInB()];
    for (const who of [taker, giver, here.unseeing, auditor, takerOfAll, mixed]) {
      expect((await returnable(ofA, who)).lines).toMatchObject([{ returnableQty: 5 }]);
    }
    // Whoever opens returns and takes none back has no list to begin one from.
    for (const who of [asker, lister]) refused(await askReturnable(who, ofA), 403, 'FORBIDDEN');
    for (const who of [takerOfB, elsewhere]) {
      refused(await askReturnable(who, ofA), 404, 'NOT_FOUND');
    }
    // One key finds A's alone; the other, which writes nothing, finds B's.
    expect((await returnable(ofB, mixed)).lines).toHaveLength(1);
    refused(await write(mixed, ofB), 404, 'NOT_FOUND');
    refused(await askReturnable(taker, ofB), 404, 'NOT_FOUND');

    refused(await askReturnable(takerOfAll, ofA, world.branchBId), 404, 'NOT_FOUND');
    refused(await askReturnable(taker, nowhere()), 404, 'NOT_FOUND');
    for (const asked of ['', '?stockIssueId=x', `?stockIssueId=${ofA.id}&qty=1`]) {
      expect((await as(taker).get(`/stock-issues/returnable-lines${asked}`)).status).toBe(400);
    }
  });

  it('is refused of an issue that gave nothing out', async () => {
    const { giver, taker } = here;
    const drafted = await issueBegun(await askedFor([5]));
    const why = ['stockIssueId:notPosted'];
    refused(await askReturnable(taker, drafted), 422, BLOCKED, why);
    answered(await issueLetGo(giver, drafted));
    refused(await askReturnable(taker, drafted), 422, BLOCKED, why);
  });
});

describe('what the record of an issue says of its returns, and offers (P6 plan §4.4, §6.6)', () => {
  it('each line with what came back of it and what still may, and the returns posted, the oldest first, opened by the returns’ own key', async () => {
    const { auditor, taker } = here;
    const of = await givenOut([5, 4]);
    expect(of.returns).toEqual([]);
    expect(of.lines).toMatchObject([
      { returnedQty: 0, returnableQty: 5 },
      { returnedQty: 0, returnableQty: 4 },
    ]);
    const later = await begun(of, [back(of, 0, 2)]);
    const sooner = await begun(of, [
      back(of, 0, 1),
      back(of, 1, 4, { condition: 'damaged', reasonCode: 'defective' }),
    ]);
    // Neither a draft nor one let go of has brought anything back.
    await begun(of, [back(of, 0, 1)]);
    answered(await letGo(taker, await begun(of, [back(of, 0, 1)])));
    expect(await issueRecord(of, auditor)).toMatchObject({ returns: [], lines: of.lines });

    const second = await numbered(later, new Date('2024-07-01T09:00:00.000Z'));
    // The first of June in Cairo, and the last of May by the clock the row is kept in.
    const first = await numbered(sooner, new Date('2024-05-31T21:02:00.000Z'));
    const shown = (opens: boolean) => [
      {
        ...{ opens, id: opens ? sooner.id : null, number: first },
        ...{ day: '2024-06-01', hasDamaged: true },
      },
      {
        ...{ opens, id: opens ? later.id : null, number: second },
        ...{ day: '2024-07-01', hasDamaged: false },
      },
    ];
    const read = await issueRecord(of, auditor);
    expect(read.returns).toEqual(shown(false));
    expect(read.lines).toMatchObject([
      { qty: 5, returnedQty: 3, returnableQty: 2 },
      { qty: 4, returnedQty: 4, returnableQty: 0 },
    ]);
    // Whoever may open returns in its branch is given their ids, and one who may in another is not.
    const { branchAId, branchBId } = here.world;
    for (const [name, branchId] of [
      ['a', branchAId],
      ['b', branchBId],
    ] as const) {
      const opens = await here.world.person(`returns-${name}`, [VIEW], 'branch', { branchId });
      const both = await withRole(opens, [ISSUES], 'organization');
      expect((await issueRecord(of, both)).returns, name).toEqual(shown(name === 'a'));
    }
    // And the page of its request says of each line what came back, to whoever reads that.
    const [told] = await ofRequest({ id: of.materialRequestId }, here.asker);
    expect(told?.lines).toMatchObject([
      { qty: 5, returnedQty: 3 },
      { qty: 4, returnedQty: 4 },
    ]);
  });

  it('a return of it, while something may still come back, where the returns’ key writes', async () => {
    const { giver } = here;
    const [ofA, ofB] = [await givenOut([5]), await givenInB()];
    expect(actsOf(await issueRecord(ofA, mixed))).toEqual(['return:on']);
    expect(actsOf(await issueRecord(ofB, mixed))).toEqual(['return:outOfReach']);
    // The issues' own keys take nothing back.
    expect(actsOf(await issueRecord(ofA, giver))).toEqual([]);
    const drafted = await issueBegun(await askedFor([5]));
    expect(actsOf(await issueRecord(drafted, mixed))).toEqual([]);

    await postedBack(await begun(ofA, [back(ofA, 0, 4)]));
    expect(actsOf(await issueRecord(ofA, mixed))).toEqual(['return:on']);
    await postedBack(await begun(ofA, [back(ofA, 0, 1)]));
    expect(actsOf(await issueRecord(ofA, mixed))).toEqual([]);
    // As the act itself would answer.
    refused(await write(here.taker, ofA, [back(ofA, 0, 1)]), 422, BLOCKED, [
      'lines.0.qty:qtyTooLarge:0',
    ]);
  });
});

describe('who may hand the goods back (P6 plan §1.3 item 12, §4.1)', () => {
  const people = (who: Person, query: string): Promise<Answer> =>
    as(who).get(`/people?pageSize=100${query}`);
  const namesIn = async (who: Person, query: string): Promise<string[]> =>
    answered<AdministrationPersonDto[]>(await people(who, query)).map(
      ({ employeeId }) => employeeId,
    );

  it('is offered of those at work in the branch of the key, and read by id of one who has left', async () => {
    const { asker, away, neighbour, taker, takerOfAll, unseeing, wh } = here;
    const near = [asker.employeeId, neighbour.employeeId, wh.keeperAId];
    const far = [away.employeeId, wh.keeperBId];
    for (const who of [taker, unseeing]) {
      const offered = await namesIn(who, '&for=stockReturn');
      expect(offered).toEqual(expect.arrayContaining(near));
      for (const id of [...far, wh.leaverAId]) expect(offered).not.toContain(id);
    }
    expect(await namesIn(takerOfAll, '&for=stockReturn')).toEqual(
      expect.arrayContaining([...near, ...far]),
    );
    const one = (id: string) => as(taker).get(`/people/${id}?for=stockReturn`);
    expect(answered<AdministrationPersonDto>(await one(wh.leaverAId)).status).toBe('exited');
    refused(await one(wh.keeperBId), 404, 'NOT_FOUND');
  });

  it('is a box of its own: no other document’s keys open it, and its key opens no other’s', async () => {
    const { giver, lister, taker, wh } = here;
    for (const res of [
      await people(giver, '&for=stockReturn'),
      await people(lister, '&for=stockReturn'),
      await people(taker, '&for=stockIssue'),
      await people(taker, '&for=warehouse'),
      await people(taker, ''),
      await as(taker).get(`/people/${wh.keeperAId}`),
    ]) {
      refused(res, 403, 'FORBIDDEN');
    }
  });
});
