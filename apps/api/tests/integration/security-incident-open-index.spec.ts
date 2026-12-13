// «ما لم يُغلق بعد» — `security_incidents.ix_incident_open`, on a real mongod.
//
// THE INDEX NEVER EXISTED IN PRODUCTION. It was declared with `status: { $ne: 'closed' }`, which
// MongoDB refuses in a partial filter, and the deploy step logged the refusal on every deploy. And
// had it been built, nothing would have read it: the supervisor's count asked `$ne` too, and a
// partial index serves only a query whose predicate implies its filter — `$ne: 'closed'` matches a
// row with no status, so it implies nothing about `$in`. Measured on the dataset below before the
// change: that count walked every incident the branch ever filed through `branchId_1`.
//
// So this builds it the way the deploy step does — its own sync, in `apply`, beside the plain
// index on the same keys — and explains the count as the repository sends it: a branch's
// unsettled incidents, read from the index that holds only those.
//
// An organization-wide count names no branch, so no index led by the branch can serve it; it is
// still counted right, and that is all this asks of it.
//
// Every row is synthetic: no names, descriptions are placeholders, ids are fresh.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectMongo, disconnectMongo } from '../../src/infrastructure/database/mongo';
import { syncDeclaredIndexes } from '../../src/shared/base/index-sync';
import { type ScopeSelector } from '../../src/shared/types';
import {
  SecurityIncidentModel,
  UNSETTLED_INCIDENT_STATUSES,
} from '../../src/modules/security/incidents/incident.model';
import { securityIncidentRepository } from '../../src/modules/security/incidents/incident.repository';
import { commandsOn, explainAggregate } from './helpers/explain-plan';

let replSet: MongoMemoryReplSet | null = null;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-incident-open-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const INDEX = 'ix_incident_open';
const READER = new Types.ObjectId().toString();
const BRANCHES = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];
const [A, B] = BRANCHES.map(String) as [string, string];

/** Years of a log: most incidents settled long ago, a handful still open. */
const INCIDENTS = 6_000;
const statusAt = (i: number): string =>
  i % 25 === 0 ? 'open' : i % 25 === 1 ? 'underReview' : 'closed';
const deletedAt = (i: number): boolean => i % 40 === 7;
const branchAt = (i: number): Types.ObjectId => BRANCHES[i % 3] as Types.ObjectId;

const rows = Array.from({ length: INCIDENTS }, (_unused, i) => ({
  serial: i + 1,
  occurredAt: new Date(Date.UTC(2024, 0, 1) + i * 3_600_000),
  kind: 'other',
  description: 'SYN incident',
  status: statusAt(i),
  resolution: statusAt(i) === 'closed' ? 'SYN settled' : null,
  branchId: branchAt(i),
  reportedByEmployeeId: null,
  isDeleted: deletedAt(i),
  schemaVersion: 1,
  createdBy: null,
  updatedBy: null,
  deletedAt: null,
  deletedBy: null,
  createdAt: new Date(Date.UTC(2024, 0, 1) + i * 3_600_000),
  updatedAt: new Date(Date.UTC(2024, 0, 1) + i * 3_600_000),
  __v: 0,
}));

const unsettled = (row: (typeof rows)[number]): boolean =>
  UNSETTLED_INCIDENT_STATUSES.includes(row.status as never);
/** What the count must say for these branches: unsettled and not deleted. */
const expected = (branches: readonly string[]): number =>
  rows.filter((r) => branches.includes(String(r.branchId)) && unsettled(r) && !r.isDeleted).length;
/** What the index holds for these branches — the deleted ones too; it knows only the status. */
const held = (branches: readonly string[]): number =>
  rows.filter((r) => branches.includes(String(r.branchId)) && unsettled(r)).length;

const organization: ScopeSelector = {
  scope: 'organization',
  userId: READER,
  branchId: null,
  departmentId: null,
  sectionId: null,
};
const branchReader: ScopeSelector = {
  scope: 'branch',
  userId: READER,
  branchId: A,
  departmentId: null,
  sectionId: null,
};
const twoBranchReader: ScopeSelector = { ...branchReader, branchIds: [A, B] };

beforeAll(async () => {
  await connectMongo(await resolveMongoUri());
  // Outside production `autoIndex` builds in the background — and a refused build was silent
  // there. Let it settle, take every index away, and have the deploy step's own sync build them.
  await SecurityIncidentModel.init();
  await SecurityIncidentModel.collection.dropIndexes();
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('the index is built', () => {
  it('by the deploy step, beside the plain index on the same keys', async () => {
    const report = await syncDeclaredIndexes('apply', [SecurityIncidentModel as never]);
    expect(report.failed).toEqual([]);
    expect(report.conflicts).toEqual([]);
    expect(report.built).toEqual(
      expect.arrayContaining([
        `security_incidents.${INDEX}`,
        'security_incidents.branchId_1_occurredAt_-1',
      ]),
    );

    const live = (await SecurityIncidentModel.collection.listIndexes().toArray()).find(
      (index) => index['name'] === INDEX,
    );
    expect(live?.['key']).toEqual({ branchId: 1, occurredAt: -1 });
    expect(live?.['partialFilterExpression']).toEqual({
      status: { $in: ['open', 'underReview'] },
    });

    const again = await syncDeclaredIndexes('report', [SecurityIncidentModel as never]);
    expect(again.missing).toEqual([]);
    expect(again.drifted).toEqual([]);
  });
});

describe('the supervisor’s count reads it', () => {
  beforeAll(async () => {
    await SecurityIncidentModel.collection.insertMany(rows.map((row) => ({ ...row })));
  });

  const explainCount = async (scope: ScopeSelector, branchId?: string) => {
    const [sent] = await commandsOn('security_incidents', () =>
      securityIncidentRepository.countUnsettled(scope, branchId),
    );
    expect(sent?.commandName).toBe('aggregate');
    return explainAggregate(SecurityIncidentModel.collection, sent as never);
  };

  it('counts the branch the reader chose from the unsettled rows alone', async () => {
    const plan = await explainCount(organization, A);
    expect(plan.indexes, plan.text).toEqual([INDEX]);
    // The branch's unsettled rows — never the thousands it settled.
    expect(plan.keysExamined, plan.text).toBeLessThanOrEqual(held([A]) + 1);
    expect(plan.docsExamined, plan.text).toBe(held([A]));
    expect(await securityIncidentRepository.countUnsettled(organization, A)).toBe(expected([A]));
  });

  it('counts a branch-level reader’s own branch the same way', async () => {
    const plan = await explainCount(branchReader);
    expect(plan.indexes, plan.text).toEqual([INDEX]);
    expect(plan.docsExamined, plan.text).toBe(held([A]));
    expect(await securityIncidentRepository.countUnsettled(branchReader)).toBe(expected([A]));
  });

  it('counts a reader whose grant reaches two branches, one range each', async () => {
    const plan = await explainCount(twoBranchReader);
    expect(plan.indexes, plan.text).toEqual([INDEX]);
    expect(plan.docsExamined, plan.text).toBe(held([A, B]));
    expect(await securityIncidentRepository.countUnsettled(twoBranchReader)).toBe(expected([A, B]));
  });

  it('counts the whole organization right — open and under review, nothing settled or deleted', async () => {
    expect(await securityIncidentRepository.countUnsettled(organization)).toBe(
      expected(BRANCHES.map(String)),
    );
  });
});
