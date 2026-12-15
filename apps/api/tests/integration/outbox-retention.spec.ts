// How long the outbox keeps a delivered event, on a real mongod (owner, 2026-12-15: 30 days).
//
// `outbox.ttl_dispatched_occurredAt` is a TTL index partial on `status: 'dispatched'`: MongoDB's
// TTL monitor deletes a dispatched row once its event (`occurredAt`) is 30 days old, and never
// looks at a `pending` or `failed` one, which the index does not hold. The deletion cannot be
// undone, so this runs the real thing rather than reading the declaration:
//
//   · the index is built the way the deploy builds it: `autoIndex` off, the deploy step's own sync
//     in `apply`, whose `wouldRemoveNow` (the deploy log's size of the first pass) counts only the
//     rows the partial filter covers. `processed_events.at_1` keeps the same 30 days, so the index
//     the old declaration built is not drift;
//   · the TTL monitor runs: every second instead of every 60 (`ttlMonitorSleepSecs`), and the rows
//     are read back once two passes have ended since the check began, so one ran whole over them;
//   · the relay still reads its pending rows from `ix_status_occurredAt`, in order, with no sort in
//     memory: a filter on `status: 'pending'` cannot use an index partial on 'dispatched'.
//
// Passes on the default 7.0 and on production's major (MONGOMS_VERSION=8.0.4), 2026-12-15.
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectMongo, disconnectMongo } from '../../src/infrastructure/database/mongo';
import { syncDeclaredIndexes, type IndexSyncReport } from '../../src/shared/base/index-sync';
import { commandsOn, explainFind } from './helpers/explain-plan';

const DAY_MS = 24 * 60 * 60 * 1000;
const THIRTY_DAYS_IN_SECONDS = 2_592_000;

let replSet: MongoMemoryReplSet | null = null;
/** An external server's own TTL sleep, put back afterwards; null when this file started mongod. */
let externalSleepSecs: number | null = null;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-outbox-retention-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    instanceOpts: [{ args: ['--setParameter', 'ttlMonitorSleepSecs=1'] }],
  });
  return replSet.getUri(dbName);
};

const admin = () => mongoose.connection.getClient().db('admin');

/** How many passes the TTL monitor has finished since the server started. */
const ttlPasses = async (): Promise<number> => {
  const status = await admin().command({ serverStatus: 1 });
  return Number((status['metrics'] as { ttl: { passes: number } }).ttl.passes);
};

/** The models are loaded only once `autoIndex` is off, as the deploy step loads them. */
const loadKernel = async () => {
  const [models, bus] = await Promise.all([
    import('../../src/platform/kernel/outbox.model'),
    import('../../src/platform/kernel/event-bus'),
  ]);
  return { ...models, ...bus };
};
let kernel: Awaited<ReturnType<typeof loadKernel>>;

const row = (eventName: string, n: number, status: string, occurredAt: Date) => ({
  eventId: `${eventName}-${String(n)}`,
  eventName,
  schemaVersion: 1,
  payload: { n },
  actorId: null,
  requestId: null,
  occurredAt,
  status,
  attempts: status === 'pending' ? 0 : 1,
});

/** The retention case: one row on each side of the 30 days, in each status. */
const AGED = 'syn.retention.aged';
const OLD_DISPATCHED = `${AGED}-1`;
const AGED_ROWS = () => [
  row(AGED, 1, 'dispatched', new Date(Date.now() - 31 * DAY_MS)),
  row(AGED, 2, 'pending', new Date(Date.now() - 31 * DAY_MS)),
  row(AGED, 3, 'failed', new Date(Date.now() - 31 * DAY_MS)),
  row(AGED, 4, 'dispatched', new Date(Date.now() - DAY_MS)),
];

let firstSync: IndexSyncReport;

beforeAll(async () => {
  await connectMongo(await resolveMongoUri());
  if (replSet === null) {
    // A server this file did not start runs its monitor every 60 s; a change at runtime wakes it at
    // once (measured on 7.0.24 and 8.0.4).
    const set = await admin().command({ setParameter: 1, ttlMonitorSleepSecs: 1 });
    externalSleepSecs = Number(set['was']);
  }
  // As the deploy step runs: nothing builds on its own, so what is on the server afterwards was
  // put there by the sync. Set after connecting (`connectMongo` turns it on outside production)
  // and before the models load, since a model reads it when it initialises.
  mongoose.set('autoIndex', false);
  kernel = await loadKernel();

  const { OutboxModel, ProcessedEventModel } = kernel;
  // `processed_events.at_1` as the declaration before this change built it, as production has it.
  await ProcessedEventModel.collection.createIndex(
    { at: 1 },
    { name: 'at_1', expireAfterSeconds: 60 * 60 * 24 * 30 },
  );
  // The backlog the first pass meets is there before the index, as it is in production.
  await OutboxModel.collection.insertMany(AGED_ROWS() as never);
  firstSync = await syncDeclaredIndexes('apply', [OutboxModel, ProcessedEventModel] as never);
}, 180_000);

afterAll(async () => {
  if (externalSleepSecs !== null) {
    await admin().command({ setParameter: 1, ttlMonitorSleepSecs: externalSleepSecs });
  }
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('the delivered-event retention, as the deploy builds it', () => {
  it('builds the partial TTL beside the relay index, sizing its first pass by the filter', async () => {
    expect(kernel.DELIVERED_EVENT_RETENTION_SECONDS).toBe(THIRTY_DAYS_IN_SECONDS);
    expect(firstSync.failed).toEqual([]);
    expect(firstSync.conflicts).toEqual([]);
    expect(firstSync.drifted).toEqual([]);
    expect(firstSync.built).toEqual([
      'outbox.eventId_1',
      'outbox.ix_status_occurredAt',
      'outbox.ttl_dispatched_occurredAt',
    ]);
    // Three rows are past the 30 days; the index will remove the one that is dispatched.
    expect(firstSync.missing).toContainEqual(
      expect.objectContaining({
        collection: 'outbox',
        index: 'ttl_dispatched_occurredAt',
        ttl: { seconds: THIRTY_DAYS_IN_SECONDS, wouldRemoveNow: 1 },
      }),
    );

    const live = await kernel.OutboxModel.collection.listIndexes().toArray();
    expect(live.map((index) => String(index['name'])).sort()).toEqual([
      '_id_',
      'eventId_1',
      'ix_status_occurredAt',
      'ttl_dispatched_occurredAt',
    ]);
    const ttl = live.find((index) => index['name'] === 'ttl_dispatched_occurredAt');
    expect(ttl).toMatchObject({
      key: { occurredAt: 1 },
      expireAfterSeconds: THIRTY_DAYS_IN_SECONDS,
      partialFilterExpression: { status: 'dispatched' },
    });
    expect(ttl?.['unique']).toBeUndefined();
  });

  it('keeps processed_events on the same 30 days: the index production holds is no drift', async () => {
    // Built above as the old declaration built it, and found as declared.
    expect(firstSync.alreadyPresent).toBe(1);
    expect(firstSync.missing.map((missing) => missing.index)).not.toContain('at_1');

    const again = await syncDeclaredIndexes('apply', [
      kernel.OutboxModel,
      kernel.ProcessedEventModel,
    ] as never);
    expect(again).toMatchObject({
      declared: 4,
      alreadyPresent: 4,
      missing: [],
      built: [],
      conflicts: [],
      drifted: [],
      failed: [],
    });
  });
});

describe('the TTL monitor', () => {
  it('deletes only the dispatched row past 30 days', async () => {
    const start = await ttlPasses();
    const deadline = Date.now() + 15_000;
    // Two passes ended after `start`: at least one ran from beginning to end with the rows there.
    while ((await ttlPasses()) < start + 2 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    expect(await ttlPasses()).toBeGreaterThanOrEqual(start + 2);

    const left = await kernel.OutboxModel.collection
      .find({ eventName: AGED }, { projection: { _id: 0, eventId: 1, status: 1 } })
      .sort({ eventId: 1 })
      .toArray();
    expect(left.map((kept) => kept['eventId'])).not.toContain(OLD_DISPATCHED);
    expect(left).toEqual([
      { eventId: `${AGED}-2`, status: 'pending' },
      { eventId: `${AGED}-3`, status: 'failed' },
      { eventId: `${AGED}-4`, status: 'dispatched' },
    ]);
  }, 30_000);
});

describe('the relay', () => {
  it('still reads its pending rows from ix_status_occurredAt, in order, with no sort', async () => {
    const SENT = 'syn.retention.sent';
    const WAITING = 'syn.retention.waiting';
    const now = Date.now();
    await kernel.OutboxModel.collection.insertMany([
      ...Array.from({ length: 500 }, (_, i) =>
        row(SENT, i, 'dispatched', new Date(now - DAY_MS + i * 1_000)),
      ),
      ...Array.from({ length: 5 }, (_, i) =>
        row(WAITING, i, 'pending', new Date(now - 60_000 + i * 1_000)),
      ),
    ] as never);
    // The aged case's pending row is still waiting too.
    const waiting = (await kernel.OutboxModel.collection.find({ status: 'pending' }).toArray()).map(
      (pending) => String(pending['eventId']),
    );
    expect(waiting).toHaveLength(6);
    kernel.registerOutboxJobHandlers();

    const sent = await commandsOn('outbox', () => kernel.relayOutbox());
    const finds = sent.filter((command) => command.commandName === 'find');
    expect(finds).toHaveLength(1);
    const { filter, sort, limit } = finds[0]!.command as {
      filter: unknown;
      sort: Record<string, number> | Map<string, number>;
      limit: number;
    };
    expect(filter).toEqual({ status: 'pending' });
    expect(sort instanceof Map ? [...sort] : Object.entries(sort)).toEqual([['occurredAt', 1]]);
    expect(limit).toBe(100);
    // It ran: every row it read was handed on and marked dispatched.
    expect(await kernel.OutboxModel.countDocuments({ status: 'pending' })).toBe(0);

    // Explained with the five fresh rows put back as the relay found them. The aged one stays
    // dispatched: its event is 31 days old, so the next pass deletes it.
    const restored = await kernel.OutboxModel.collection.updateMany(
      { eventName: WAITING },
      { $set: { status: 'pending' } },
    );
    expect(restored.modifiedCount).toBe(5);
    const plan = await explainFind(kernel.OutboxModel.collection, finds[0]!);
    expect(plan.indexes, plan.text).toEqual(['ix_status_occurredAt']);
    expect(plan.sortsInMemory, plan.text).toBe(false);
    // Only the pending rows are fetched, none of the 500 dispatched ones beside them.
    expect(plan.docsExamined, plan.text).toBe(5);
    expect(plan.returned, plan.text).toBe(5);
  });
});
