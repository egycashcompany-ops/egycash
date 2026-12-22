// The api's ceiling on one database read (`limitQueryTime`, MONGO_QUERY_TIME_LIMIT_MS) and the name
// each process gives the cluster (`appName`), on a real mongod.
//
// WHAT THE CEILING REACHES IS MONGOOSE'S DESIGN, NOT OURS. `mongoose.set('maxTimeMS', n)` is copied
// into some commands and not others, so this pins it command by command, as the driver puts each
// one on the wire: every find, findOne, countDocuments, distinct, aggregate().exec() and
// findOneAndUpdate carries it; a `.cursor()` stream (the CSV exports), a write and a native-driver
// call carry none. A query's own `.maxTimeMS()` keeps its own.
//
// AND WHAT A STOPPED READ BECOMES: MongoDB's MaxTimeMSExpired (50), which the error handler answers
// 503 QUERY_TIMEOUT, and which the connection logs with its command and collection even when the
// caller swallows the failure. `$where: sleep(…)` makes a read that cannot finish in 1 ms. The whole
// file passes on the default 7.0 and on production's major (MONGOMS_VERSION=8.0.4), 2026-12-15.
import mongoose, { Schema, type Model } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { type NextFunction, type Request, type Response } from 'express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ErrorCodes, type ApiFailure } from '@ecms/contracts';
import {
  connectMongo,
  disconnectMongo,
  limitQueryTime,
  processAppName,
} from '../../src/infrastructure/database/mongo';
import { errorHandler } from '../../src/infrastructure/http/error-handler';
import { logger } from '../../src/infrastructure/logging/logger';
import { commandsOn, type SentCommand } from './helpers/explain-plan';

const COLLECTION = 'query_limit_probe';
/** What Atlas's own connect string carries; the process's name must win over it. */
const URI_APP_NAME = 'FromUri';

let replSet: MongoMemoryReplSet | null = null;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-query-time-limit-test-${Date.now()}`;
  let uri: string;
  if (external !== undefined && external !== '') {
    uri = external;
  } else {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    uri = replSet.getUri();
  }
  const url = new URL(uri);
  url.pathname = `/${dbName}`;
  url.searchParams.set('appName', URI_APP_NAME);
  return url.toString();
};

interface ProbeRow {
  n: number;
  tag: string;
}

let Probe: Model<ProbeRow>;

beforeAll(async () => {
  await connectMongo(await resolveMongoUri());
  Probe = mongoose.model<ProbeRow>(
    'QueryLimitProbe',
    new Schema<ProbeRow>({ n: Number, tag: String }, { autoIndex: false, autoCreate: false }),
    COLLECTION,
  );
  await Probe.collection.insertMany(
    Array.from({ length: 20 }, (_, i) => ({ n: i, tag: i % 2 === 0 ? 'even' : 'odd' })),
  );
}, 180_000);

afterEach(() => {
  // The ceiling lives on the mongoose instance: no test hands it to the next.
  delete (mongoose as unknown as { options: Record<string, unknown> }).options['maxTimeMS'];
  vi.resetAllMocks().restoreAllMocks();
});

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

/** Each read or write command as sent, with the `maxTimeMS` it carried (undefined: none). */
const limits = (sent: SentCommand[]): [string, unknown][] =>
  sent
    .filter((c) =>
      ['find', 'aggregate', 'distinct', 'findAndModify', 'update'].includes(c.commandName),
    )
    .map((c) => [c.commandName, c.command['maxTimeMS']]);

describe('which reads the ceiling reaches', () => {
  it('carries it on every mongoose read it is meant for', async () => {
    limitQueryTime(25_000);

    const sent = await commandsOn(COLLECTION, async () => {
      await Probe.find({ tag: 'even' }).lean().exec();
      await Probe.findOne({ n: 3 }).lean().exec();
      await Probe.countDocuments({ tag: 'odd' }).exec();
      await Probe.distinct('tag').exec();
      await Probe.aggregate([{ $match: { tag: 'even' } }, { $count: 'rows' }]).exec();
      await Probe.findOneAndUpdate({ n: 4 }, { $set: { tag: 'even' } }).exec();
    });

    expect(limits(sent)).toEqual([
      ['find', 25_000],
      ['find', 25_000], // findOne
      ['aggregate', 25_000], // countDocuments is sent as a pipeline
      ['distinct', 25_000],
      ['aggregate', 25_000],
      ['findAndModify', 25_000],
    ]);
  });

  it('lets a query that sets its own limit keep it', async () => {
    limitQueryTime(25_000);

    const sent = await commandsOn(COLLECTION, () => Probe.find({}).maxTimeMS(5_000).lean().exec());

    expect(limits(sent)).toEqual([['find', 5_000]]);
  });

  it('does not reach a cursor stream, a write or a native-driver call', async () => {
    limitQueryTime(25_000);

    const sent = await commandsOn(COLLECTION, async () => {
      for await (const row of Probe.find({}).lean().cursor()) void row;
      await Probe.updateOne({ n: 5 }, { $set: { tag: 'odd' } }).exec();
      await Probe.collection.find({}).toArray();
    });

    expect(limits(sent)).toEqual([
      ['find', undefined],
      ['update', undefined],
      ['find', undefined],
    ]);
  });

  it('sets nothing at 0', async () => {
    limitQueryTime(0);

    const sent = await commandsOn(COLLECTION, () => Probe.find({}).lean().exec());

    expect(limits(sent)).toEqual([['find', undefined]]);
  });
});

describe('a read past the ceiling', () => {
  it('is stopped by the server, said in the log with its collection, and answered 503', async () => {
    const warn = vi.spyOn(logger, 'warn');
    limitQueryTime(1);

    // Twenty rows at 100 ms each: the read cannot finish inside 1 ms.
    const stopped: unknown = await Probe.find({ $where: 'sleep(100) || true' })
      .lean()
      .exec()
      .then(
        () => null,
        (error: unknown) => error,
      );

    expect(stopped).toMatchObject({ code: 50, codeName: 'MaxTimeMSExpired' });
    // The connection's own line: there even when a caller swallows the failure.
    expect(warn).toHaveBeenCalledWith(
      { command: 'find', collection: COLLECTION, durationMs: expect.any(Number) },
      'mongo operation stopped at its time limit',
    );

    const answer: { status?: number; body?: ApiFailure } = {};
    const res = {
      status(code: number) {
        answer.status = code;
        return this;
      },
      json(body: ApiFailure) {
        answer.body = body;
        return this;
      },
      setHeader: vi.fn(),
    };
    errorHandler(
      stopped,
      { path: '/api/v1/spec/read' } as Request,
      res as unknown as Response,
      vi.fn() as NextFunction,
    );
    expect(answer.status).toBe(503);
    expect(answer.body?.error.code).toBe(ErrorCodes.QUERY_TIMEOUT);
  });
});

describe('the name this process gives the cluster', () => {
  it("is the process's own, over the one in the connection string", async () => {
    const appName = processAppName(process.argv[1]);
    expect(appName).toMatch(/^ecms/u);
    expect(appName).not.toBe(URI_APP_NAME);
    expect(mongoose.connection.getClient().options.appName).toBe(appName);

    // And it is the name the server sees beside this process's operations.
    const db = mongoose.connection.db;
    if (db === undefined) throw new Error('not connected');
    const reply = await db
      .admin()
      .command({ currentOp: 1, $ownOps: true, active: true, 'command.currentOp': 1 });
    const ops = (reply['inprog'] ?? []) as { appName?: string }[];
    expect(ops.map((op) => op.appName)).toContain(appName);
  });
});
