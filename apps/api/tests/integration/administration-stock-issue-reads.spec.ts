// What is read of a store's issues over real HTTP, real grants and a real database (P6 plan §4.1, §6.6, §12.2;
// P6.3): the register; what is left to issue of a request, which an issue of it starts from; the issues that a
// request's own page lists, for whoever reads that request; and the box that a recipient is picked from. What
// writes a draft, and what it does to its request, are `administration-stock-issues.spec.ts`'s, and its posting
// is `administration-stock-issue-postings.spec.ts`'s, over the same world.
//
// What a mocked spec cannot see: what each key and the top bar really reach; a day of posting read as Cairo's;
// what the store holds beside what is left; an issue told to whoever reads its request and may not open it;
// and two boxes of people, each within the keys of its own document.
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { AdministrationPersonDto, AdministrationStockIssueDto } from '@ecms/contracts';
import { cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { stopAdministration } from './helpers/administration-fixtures';
import {
  actsOf,
  answered,
  as,
  heldAfterEach,
  refused,
  type Answer,
  type Person,
} from './helpers/stock-adjustment-world';
import {
  cancelLeft,
  plant as plantRequest,
  record as requestRecord,
  withRole,
} from './helpers/material-request-world';
import {
  BASE,
  askIssuable,
  askOfRequest,
  askedFor,
  askedInB,
  at,
  begun,
  bootIssues,
  heldFor,
  issuable,
  letGo,
  ofRequest,
  posted as givenOut,
  some,
  write,
  type Issue,
  type IssueWorld,
  type MaterialRequest,
} from './helpers/stock-issue-world';

let here: IssueWorld;
const nowhere = () => ({ id: String(new Types.ObjectId()) });
/** Whoever a suite signs in, as the directory names their account. */
const BY = { ar: 'م م', en: 'T T' };
/** The day that a draft is known by. */
const begunOn = ({ createdAt }: Issue): string => cairoYmd(new Date(createdAt));

const register = async (
  who: Person,
  query: Record<string, string> = {},
  activeBranchId?: string,
): Promise<AdministrationStockIssueDto[]> =>
  answered<AdministrationStockIssueDto[]>(
    await as(who, activeBranchId).get(
      `${BASE}?${new URLSearchParams({ pageSize: '100', ...query }).toString()}`,
    ),
  );
const idsOf = (rows: readonly { id: string }[]): string[] => rows.map(({ id }) => id);

beforeAll(async () => {
  here = await bootIssues('issue-reads');
}, 300_000);

afterAll(async () => {
  await stopAdministration();
}, 60_000);

/** Nothing here moves any stock but what a case puts in a store itself. */
afterEach(heldAfterEach);

describe('the register (P6 plan §4.1)', () => {
  let ofA: MaterialRequest;
  let other: MaterialRequest;
  let ofB: MaterialRequest;
  /** Oldest first: a draft, one posted, one let go of, all three of A; and B's draft. */
  let drafted: Issue;
  let posted: Issue;
  let ended: Issue;
  let inB: Issue;
  let number: string;

  beforeAll(async () => {
    const { company, giver, neighbour, wh } = here;
    ofA = await askedFor([5, 4]);
    other = await askedFor([3]);
    ofB = await askedInB();
    drafted = await begun(ofA, [some(ofA, 0, 2)]);
    posted = await begun(ofA, [some(ofA, 1, 1)], giver, {
      recipientEmployeeId: neighbour.employeeId,
    });
    // Two minutes into the first of May in Cairo, which is still April by the clock the row is kept in.
    await heldFor(ofA, 1, 1);
    number = (await givenOut(posted, new Date('2024-04-30T21:02:00.000Z'))).number ?? '';
    ended = answered<Issue>(await letGo(giver, await begun(other, [some(other, 0, 1)])));
    inB = await begun(ofB, [some(ofB, 0, 1)], company, { recipientEmployeeId: wh.keeperBId });
  }, 120_000);

  it('is its reader’s branches, newest first, each row as its record has it', async () => {
    const { auditor, company, elsewhere, giver, unit, world } = here;
    const ofBranchA = [ended.id, posted.id, drafted.id];
    for (const who of [giver, unit]) expect(idsOf(await register(who))).toEqual(ofBranchA);
    expect(idsOf(await register(elsewhere))).toEqual([inB.id]);
    expect(idsOf(await register(auditor))).toEqual([inB.id, ...ofBranchA]);
    expect(idsOf(await register(company, {}, world.branchAId))).toEqual(ofBranchA);
    expect(idsOf(await register(company, {}, world.branchBId))).toEqual([inB.id]);

    const [row] = await register(giver, { status: 'posted' });
    const whole = answered<Issue>(await as(giver).get(at(posted)));
    expect(row).toMatchObject({ status: 'posted', number });
    for (const [key, value] of Object.entries(row ?? {})) {
      expect(whole[key as keyof Issue], key).toEqual(value);
    }

    const res = await as(auditor).get(`${BASE}?pageSize=2&page=2`);
    expect(idsOf(answered(res))).toEqual([posted.id, drafted.id]);
    expect((res.body as { meta: unknown }).meta).toMatchObject({
      page: 2,
      pageSize: 2,
      totalItems: 4,
    });
  });

  it('narrows by status, store, request, department, recipient, item, days of posting and the start of either number', async () => {
    const { asker, auditor, neighbour, wh } = here;
    const found = async (query: Record<string, string>) => idsOf(await register(auditor, query));
    for (const [query, rows] of [
      [{ status: 'draft' }, [inB, drafted]],
      [{ status: 'posted,cancelled' }, [ended, posted]],
      [{ warehouseId: ofA.warehouse.warehouseId }, [posted, drafted]],
      [{ materialRequestId: other.id }, [ended]],
      // One department is a copy of itself in each branch, so it is asked by all of them.
      [{ departmentIds: wh.departmentAId }, [ended, posted, drafted]],
      [{ departmentIds: `${wh.departmentAId},${wh.departmentBId}` }, [inB, ended, posted, drafted]],
      [{ departmentIds: here.departmentA2Id }, []],
      [{ recipientEmployeeId: neighbour.employeeId }, [posted]],
      [{ recipientEmployeeId: asker.employeeId, status: 'draft' }, [drafted]],
      [{ itemId: ofA.lines[0]?.itemId ?? '' }, [drafted]],
      [{ from: '2024-05-01' }, [posted]],
      [{ from: '2024-05-01', to: '2024-05-01' }, [posted]],
      [{ to: '2024-04-30' }, []],
      [{ from: '2024-05-02' }, []],
      [{ search: number.toLowerCase() }, [posted]],
      [{ search: 'ISS-2024' }, [posted]],
      [{ search: other.number ?? '' }, [ended]],
      [{ search: '2024' }, []],
      [{ search: '.*' }, []],
    ] as const) {
      expect(await found(query), JSON.stringify(query)).toEqual(idsOf(rows));
    }
    // A branch is chosen in the top bar, and the order is one.
    for (const query of ['branchId=x', 'sortBy=number', 'status=approved']) {
      expect((await as(auditor).get(`${BASE}?${query}`)).status, query).toBe(400);
    }
  });
});

describe('what is left to issue of a request (P6 plan §4.1, §6.6)', () => {
  it('is the lines with something left, in the request’s order, each with what the store holds; a draft holds none of it', async () => {
    const { asker, giver, second, world } = here;
    const of = await askedFor([5, 4, 3]);
    await heldFor(of, 1, 4);
    await heldFor(of, 2, 10);
    const first = await begun(of, [some(of, 0, 5)]);
    const then = await begun(of, [], second);
    answered(await letGo(giver, await begun(of)));
    // Its second line is given out, and its third in part; some of that one is not wanted any more.
    await givenOut(await begun(of, [some(of, 1, 4), some(of, 2, 1)]));
    const cut = [{ lineId: of.lines[2]?.lineId, qty: 1 }];
    answered(await cancelLeft(here.keeper, await requestRecord(of), cut));
    const asked = (place: number) => {
      const { lineId, itemId, itemCode, itemName, unitId, unitName, qty, notes } =
        of.lines[place] ?? {};
      return { mrLineId: lineId, itemId, itemCode, itemName, unitId, unitName, qty, notes };
    };
    expect(await issuable(of)).toEqual({
      ...{ materialRequestId: of.id, materialRequestNumber: of.number },
      departmentName: of.departmentName,
      warehouse: of.warehouse,
      branchId: world.branchAId,
      requester: { employeeId: asker.employeeId, name: 'موظف asker' },
      lines: [
        { ...asked(0), issuedQty: 0, cancelledQty: 0, leftQty: 5, onHandQty: 0 },
        { ...asked(2), issuedQty: 1, cancelledQty: 1, leftQty: 1, onHandQty: 9 },
      ],
      drafts: [
        { id: first.id, writtenBy: BY, day: begunOn(first) },
        { id: then.id, writtenBy: BY, day: begunOn(then) },
      ],
    });
  });

  it('is for whoever writes issues at its store, and for nobody else', async () => {
    const { asker, auditor, blind, company, elsewhere, giver, unit } = here;
    const of = await askedFor([5]);
    for (const who of [giver, blind, company]) {
      expect((await issuable(of, who)).lines).toHaveLength(1);
    }
    for (const who of [asker, auditor]) refused(await askIssuable(who, of), 403, 'FORBIDDEN');
    for (const who of [elsewhere, unit]) refused(await askIssuable(who, of), 404, 'NOT_FOUND');
    refused(await askIssuable(giver, nowhere()), 404, 'NOT_FOUND');
    expect((await as(giver).get(`${BASE}/issuable-lines`)).status).toBe(400);
  });

  it('is nothing of a request that gives nothing out, and starts with nobody once its requester has left', async () => {
    const { asker, giver } = here;
    const of = await askedFor([5]);
    await begun(of);
    for (const status of ['pendingApproval', 'closed'] as const) {
      await plantRequest(of, { status });
      expect(await issuable(of), status).toMatchObject({ lines: [], drafts: [] });
    }
    await plantRequest(of, { status: 'approved' });
    const left = (status: string) =>
      EmployeeModel.updateOne({ _id: asker.employeeId }, { $set: { status } });
    await left('exited');
    try {
      expect(await issuable(of, giver)).toMatchObject({ requester: null, lines: [{ leftQty: 5 }] });
    } finally {
      await left('active');
    }
  });
});

describe('the issues of one request, on its own page (P6 plan §4.1, §6.6)', () => {
  it('its drafts and its posted issues, the first begun first and none that was let go of, to whoever reads the request; only its store’s readers may open one', async () => {
    const { asker, auditor, companyHead, giver, keeper, neighbour, reader } = here;
    const of = await askedFor([5, 4]);
    expect(await ofRequest(of, asker)).toEqual([]);
    const first = await begun(of, [some(of, 0, 2), some(of, 1, 4)]);
    answered(await letGo(giver, await begun(of, [some(of, 0, 1)])));
    const given = await begun(of, [some(of, 0, 1)], giver, {
      recipientEmployeeId: neighbour.employeeId,
    });
    await heldFor(of, 0, 1);
    const { number } = await givenOut(given, new Date('2024-04-30T21:02:00.000Z'));
    const line = (place: number, qty: number) => ({
      ...{ mrLineId: of.lines[place]?.lineId, qty, returnedQty: 0 },
    });
    const shown = [
      {
        ...{ opens: false, id: null, number: null, status: 'draft' },
        ...{ writtenBy: BY, day: begunOn(first), recipientName: 'موظف asker' },
        lines: [line(0, 2), line(1, 4)],
      },
      {
        ...{ opens: false, id: null, number, status: 'posted' },
        // The Cairo day it was posted on, and not the one it was begun on.
        ...{ writtenBy: BY, day: '2024-05-01', recipientName: 'موظف neighbour' },
        lines: [line(0, 1)],
      },
    ];
    // Whoever asked, whoever reads the company's requests, and whoever decides them.
    for (const who of [asker, keeper, reader, companyHead]) {
      expect(await ofRequest(of, who)).toEqual(shown);
    }
    // Whoever holds both: the request's reading key finds the page, and the issues' own opens the issue.
    const opened = await here.world.person(
      'issue-both',
      ['administrationMaterialRequest.view', 'administrationStockIssue.view'],
      'branch',
      { branchId: here.world.branchAId },
    );
    expect(await ofRequest(of, opened)).toEqual([
      { ...shown[0], opens: true, id: first.id },
      { ...shown[1], opens: true, id: given.id },
    ]);
    // The issues' keys alone open no request's page.
    for (const who of [giver, auditor]) refused(await askOfRequest(who, of), 403, 'FORBIDDEN');
  });

  it('is found as the request is: another department’s, another branch’s and one that does not exist are one answer', async () => {
    const { asker, away, neighbour, reader, world } = here;
    const of = await askedFor([5]);
    await begun(of);
    for (const res of [
      await askOfRequest(neighbour, of),
      await askOfRequest(away, of),
      await askOfRequest(asker, nowhere()),
      await askOfRequest(reader, of, world.branchBId),
    ]) {
      refused(res, 404, 'NOT_FOUND');
    }
    expect(await ofRequest(of, asker)).toHaveLength(1);
    expect((await as(asker).get(`${BASE}/of-request/x`)).status).toBe(400);
  });
});

describe('the act that the record of a request offers whoever gives out of its store (P6 plan §4.4)', () => {
  it('where the key of issues writes, and not wherever the request is read', async () => {
    const { asker, world } = here;
    const [ofA, ofB] = [await askedFor([5]), await askedInB()];
    // Issues in A alone, and every request of the company.
    const ofBranchA = await world.person(
      'issue-from-request',
      ['administrationStockIssue.create'],
      'branch',
      { branchId: world.branchAId },
    );
    const both = await withRole(ofBranchA, ['administrationMaterialRequest.view'], 'organization');
    // Whoever gives out of its store ends what is left of it too, once something was issued (P6 plan §7.5).
    expect(actsOf(await requestRecord(ofA, both))).toEqual([
      ...['cancelRemainder:nothingIssued', 'issue:on'],
    ]);
    expect(actsOf(await requestRecord(ofB, both))).toEqual(['issue:outOfReach']);
    // As the act itself answers, with no body to whoever may not open issues; and it is offered to nobody else.
    answered(await write(both, ofA), 204);
    refused(await write(both, ofB), 404, 'NOT_FOUND');
    expect(actsOf(await requestRecord(ofA, asker))).toEqual([]);
  });
});

describe('whom an issue may be for (P6 plan §1.3 item 9, §4.1)', () => {
  const people = (who: Person, query: string, activeBranchId?: string): Promise<Answer> =>
    as(who, activeBranchId).get(`/people?pageSize=100${query}`);
  const namesIn = async (who: Person, query: string): Promise<string[]> =>
    answered<AdministrationPersonDto[]>(await people(who, query)).map(
      ({ employeeId }) => employeeId,
    );

  it('everybody at work in the branch of the key, whatever their department, and nobody who has left', async () => {
    const { asker, away, blind, colleague, company, giver, neighbour, wh } = here;
    const near = [asker.employeeId, neighbour.employeeId, wh.keeperAId];
    const far = [away.employeeId, wh.keeperBId];
    for (const who of [giver, blind]) {
      const offered = await namesIn(who, '&for=stockIssue');
      expect(offered).toEqual(expect.arrayContaining(near));
      for (const id of [...far, wh.leaverAId]) expect(offered).not.toContain(id);
    }
    const all = await namesIn(company, '&for=stockIssue');
    expect(all).toEqual(expect.arrayContaining([...near, ...far]));
    expect(all).not.toContain(wh.leaverAId);
    // By the start of their code: whoever asks the stores of A, and not whoever asks those of B.
    expect((await namesIn(giver, '&for=stockIssue&search=MRQ-')).sort()).toEqual(
      [asker, colleague, neighbour].map(({ employeeId }) => employeeId).sort(),
    );

    // One of them by id: whoever a stored draft names, a leaver among them.
    const one = (id: string, query = '?for=stockIssue') => as(giver).get(`/people/${id}${query}`);
    expect(answered<AdministrationPersonDto>(await one(wh.leaverAId)).status).toBe('exited');
    refused(await one(wh.keeperBId), 404, 'NOT_FOUND');
  });

  it('a box for each document: the keys of one open no other’s, and one key is never lent another’s reach', async () => {
    const { auditor, giver, wh, world } = here;
    for (const res of [
      await people(giver, ''),
      await people(giver, '&for=warehouse'),
      await as(giver).get(`/people/${wh.keeperAId}`),
      await people(auditor, '&for=stockIssue'),
    ]) {
      refused(res, 403, 'FORBIDDEN');
    }
    expect((await people(giver, '&for=materialRequest')).status).toBe(400);

    // Issues in A alone, and stores over the company.
    const ofA = await world.person('issue-mixed', ['administrationStockIssue.create'], 'branch', {
      branchId: world.branchAId,
    });
    const both = await withRole(ofA, ['administrationWarehouse.edit'], 'organization');
    expect(await namesIn(both, '&for=warehouse')).toContain(wh.keeperBId);
    const offered = await namesIn(both, '&for=stockIssue');
    expect(offered).toContain(wh.keeperAId);
    expect(offered).not.toContain(wh.keeperBId);
    // And what its box does not offer, a body cannot name.
    const of = await askedFor([5]);
    refused(await write(both, of, [], { recipientEmployeeId: wh.keeperBId }), 404, 'NOT_FOUND');
  });
});
