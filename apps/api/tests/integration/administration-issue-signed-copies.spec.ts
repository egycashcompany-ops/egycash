// The papers of goods given out and brought back, once they are signed, over real HTTP, real grants, a real
// database and the real Files service (P6 plan §4.3, §8, §12.2; design §11.2, §11.4; P6.6): the copy of a posted
// stock issue's paper, which its recipient signed, and that of a posted stock return's form, by the cases that
// every signed paper of the stores is asked (`helpers/signed-copies-cases.ts`); and what the return of an
// issue's goods, or the end of its request, does to them. What is printed before anybody signs it is
// `administration-stock-issue-papers.spec.ts`'s.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ADMINISTRATION_SIGNED_PAPERS_FILE_CATEGORY as SIGNED,
  AdministrationEvents,
} from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { subscribe } from '../../src/platform/kernel/event-bus';
import { FileCategoryModel } from '../../src/platform/files/file-category.model';
import { AdministrationStockIssueModel } from '../../src/modules/administration/warehouses/stock-issues/stock-issue.model';
import { AdministrationStockReturnModel } from '../../src/modules/administration/warehouses/stock-returns/stock-return.model';
import { stopAdministration } from './helpers/administration-fixtures';
import { meanwhile } from './helpers/goods-receipt-races-world';
import { record as requestRecord, withRole } from './helpers/material-request-world';
import {
  copiesStand,
  signedCopyCases,
  type CopyDoc,
  type CopyPeople,
} from './helpers/signed-copies-cases';
import {
  actsOf,
  answered,
  as,
  pdf,
  person,
  refused,
  type Answer,
} from './helpers/stock-adjustment-world';
import * as issues from './helpers/stock-issue-world';
import { issuesHeldAfterEach, type Issue, type MaterialRequest } from './helpers/stock-issue-world';
import * as returns from './helpers/stock-return-world';
import {
  bootStockReturns,
  returnsHeldAfterEach,
  type ReturnWorld,
} from './helpers/stock-return-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

const STALE = 'STALE_DOCUMENT';

let here: ReturnWorld;
let people: Record<'stockIssue' | 'stockReturn', CopyPeople>;
/** A request that each issue here gives one of, and an issue that each return brings one back of. */
let asked: MaterialRequest;
let given: Issue;
let heard = 0;

beforeAll(async () => {
  here = await bootStockReturns('issue-copies');
  for (const name of Object.values(AdministrationEvents)) {
    subscribe(name, `issue-copies-${name}`, () => {
      heard += 1;
    });
  }
  const { blind, company, elsewhere, mate, second, taker, unit, world } = here;
  const inA = { branchId: world.branchAId };
  const files = ['file.view', 'file.edit', 'file.delete'];
  const keeper = await person(
    'copies-giver',
    [issues.VIEW, issues.CREATE, ...files],
    'branch',
    inA,
  );
  people = {
    stockIssue: {
      ...{ keeper, second, blind, unit, company, elsewhere, other: taker },
      reader: await person('copies-issues', [issues.VIEW], 'branch', inA),
    },
    stockReturn: {
      ...{ keeper: taker, second: mate, blind: here.unseeing, unit: here.takerOfUnit },
      ...{ company: here.takerOfAll, elsewhere: here.takerOfB, other: keeper },
      reader: await person('copies-returns', [returns.VIEW], 'branch', inA),
    },
  };
  asked = await issues.askedFor([900]);
  await issues.heldFor(asked, 0, 900);
  given = await returns.givenOut([300]);
}, 300_000);
afterEach(async () => {
  await issuesHeldAfterEach();
  await returnsHeldAfterEach();
  await copiesStand('stockIssue', await AdministrationStockIssueModel.find().lean());
  await copiesStand('stockReturn', await AdministrationStockReturnModel.find().lean());
});
afterAll(stopAdministration);

const copyId = ({ signedCopy }: Pick<CopyDoc, 'signedCopy'>): string => signedCopy?.fileId ?? '';
const record = (res: Answer): CopyDoc => answered<CopyDoc>(res);

/** Each kind of document, by the names that its own world gives its acts. */
const kinds = [
  [
    'stock issue',
    {
      kind: 'stockIssue',
      of: {
        ...issues,
        ...{ shown: issues.record, rowOf: issues.stored, plant: issues.plantIssue },
      },
      draft: async (): Promise<CopyDoc> => issues.begun(asked, [issues.some(asked, 0, 1)]),
    },
  ],
  [
    'stock return',
    {
      kind: 'stockReturn',
      of: {
        ...returns,
        ...{ shown: returns.record, rowOf: returns.stored, plant: returns.plantReturn },
      },
      draft: async (): Promise<CopyDoc> => returns.begun(given, [returns.back(given, 0, 1)]),
    },
  ],
] as const;

describe.each(kinds)('the signed copy of a %s (P6 plan §4.3)', (_, one) => {
  signedCopyCases({
    ...one,
    world: () => here.world,
    people: () => people[one.kind],
    alsoHolds: (who, key) => withRole(who, [key], 'organization'),
    told: () => heard,
  });
});

describe('the signed copy of a stock issue, beside what else becomes of it', () => {
  const { fileCopy, filesOf } = issues;

  it('is the only file of an issue: none is put under a draft by Files’ own route either, and it has no list of them', async () => {
    const { keeper } = people.stockIssue;
    const holder = await withRole(keeper, ['file.create'], 'organization');
    const draft = await issues.begun(asked, [issues.some(asked, 0, 1)]);
    const category = await FileCategoryModel.findOne({ key: SIGNED }).lean();
    const { buffer, ...named } = pdf('قبل الترحيل');
    const beside = (doc: { id: string }) =>
      request(here.world.app)
        .post('/api/v1/platform/files')
        .set('Authorization', `Bearer ${holder.token}`)
        .field({ moduleId: 'administration', entityType: 'stockIssue', entityId: doc.id })
        .field({ categoryId: String(category?._id) })
        .attach('file', buffer, named);
    refused(await beside(draft), 403, 'FORBIDDEN');
    refused(
      await as(keeper).upload(
        `${issues.at(draft)}/attachments`,
        { label: 'x', version: String(draft.version) },
        pdf('x'),
      ),
      404,
      'NOT_FOUND',
    );
    const gone = answered<Issue>(await issues.letGo(keeper, draft));
    refused(await beside(gone), 403, 'FORBIDDEN');
    expect(await filesOf(draft)).toEqual([]);
  });

  it('is refused as stale if a return is posted under its upload, and is filed again as the issue then stands', async () => {
    const { giver, second } = here;
    const doc = await issues.record(await returns.givenOut([5]));
    const draft = await returns.begun(doc, [returns.back(doc, 0, 2)]);
    meanwhile(() => returns.posted(draft), 'stockIssue.signedCopy.beforeWrite');
    refused(await fileCopy(giver, doc), 409, STALE);
    expect((await filesOf(doc)).map(({ isDeleted }) => isDeleted)).toEqual([true]);
    const now = await issues.record(doc);
    expect(now).toMatchObject({
      ...{ version: doc.version + 1, signedCopy: null, lines: [{ returnedQty: 2 }] },
    });
    const filed = record(await fileCopy(second, now));
    expect(filed.version).toBe(now.version + 1);
    expect((await filesOf(doc)).map(({ _id, isDeleted }) => [String(_id), isDeleted])).toEqual([
      [expect.any(String), true],
      [copyId(filed), false],
    ]);
  });

  it('is filed under a return that is being posted, and both stand, each with its own paper', async () => {
    const { giver, lister, taker } = here;
    const doc = await issues.record(await returns.givenOut([5]));
    const draft = await returns.begun(doc, [returns.back(doc, 0, 3)]);
    let filed: CopyDoc = doc;
    meanwhile(async () => {
      filed = record(await fileCopy(giver, doc));
    }, 'stockReturn.post.beforeWrite');
    const done = await returns.posted(draft);
    const now = await issues.record(doc);
    expect(now).toMatchObject({
      ...{ version: doc.version + 2, signedCopy: filed.signedCopy, lines: [{ returnedQty: 3 }] },
    });
    expect(done.signedCopy).toBeNull();
    refused(await as(lister).get(returns.copyAt(done)), 404, 'NOT_FOUND');
    const back = record(await returns.fileCopy(taker, done));
    expect(await issues.record(doc)).toEqual(now);
    expect(copyId(back)).not.toBe(copyId(filed));
    expect([await filesOf(doc), await returns.filesOf(done)].map(({ length }) => length)).toEqual([
      1, 1,
    ]);
  });

  it('is held back neither by the end of its request, nor once all of its goods came back', async () => {
    const { giver, taker } = here;
    const of = await issues.askedFor([2]);
    await issues.heldFor(of, 0, 2);
    const doc = await issues.posted(await issues.begun(of, [issues.some(of, 0, 2)]));
    expect(await requestRecord(of)).toMatchObject({ status: 'closed', issueStatus: 'fullyIssued' });
    expect(actsOf(doc)).toContain('signedCopy:on');
    const filed = record(await fileCopy(giver, doc));
    expect(record(await issues.withdrawCopy(giver, filed)).signedCopy).toBeNull();

    const back = await returns.posted(await returns.begun(doc, [returns.back(doc, 0, 2)]));
    const now = await issues.record(doc);
    expect(now).toMatchObject({ lines: [{ returnedQty: 2, returnableQty: 0 }] });
    expect(actsOf(now)).toContain('signedCopy:on');
    expect(record(await fileCopy(giver, now)).signedCopy).not.toBeNull();
    expect(actsOf(back)).toContain('signedCopy:on');
    expect(record(await returns.fileCopy(taker, back)).signedCopy).not.toBeNull();
  });
});
