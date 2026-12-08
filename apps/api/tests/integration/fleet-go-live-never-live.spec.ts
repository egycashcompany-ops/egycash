// The Fleet repairs that still start at boot, on a database the go-live never reached — a
// developer's, a fresh install, CI, a preview — against a real mongo.
//
// Their prerequisites are the marks of imports that no longer start (PR-1 of the 2026-12 security
// remediation took the owner's files out of the build). Before `never-live.ts`, every boot of the
// api and the worker waited ten minutes per repair for marks that never come, then wrote a refusal
// and a warning, forever. Now each closes at once, for good, as `{ notLive: true }`, and writes
// nothing else. A database that went live keeps the old behaviour: each step's own spec marks the
// vehicles done first and proves the refusals and the repair there.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { FleetAccidentModel } from '../../src/modules/fleet/accidents/accident.model';
import { FleetGoLiveRunModel } from '../../src/modules/fleet/go-live/go-live-run.model';
import {
  ACCIDENTS_CLEAR_GO_LIVE_MARK,
  runAccidentsClearGoLive,
} from '../../src/modules/fleet/go-live/accidents-clear';
import {
  DEALERSHIP_BACKFILL_GO_LIVE_MARK,
  runDealershipBackfillGoLive,
} from '../../src/modules/fleet/go-live/dealership-backfill';
import {
  ODOMETER_FIX_GO_LIVE_MARK,
  runOdometerFixGoLive,
} from '../../src/modules/fleet/go-live/odometer-fix';
import {
  READINGS_FIX_GO_LIVE_MARK,
  runReadingsFixGoLive,
} from '../../src/modules/fleet/go-live/readings-fix';
import {
  VIOLATIONS_RESTORE_MARK,
  runViolationsRestoreGoLive,
} from '../../src/modules/fleet/go-live/violations-restore';
import { fleetNeverWentLive } from '../../src/modules/fleet/go-live/never-live';

let replset: MongoMemoryReplSet | undefined;

const resolveMongoUri = async (): Promise<string> => {
  if (process.env['MONGO_TEST_URI'] !== undefined) return process.env['MONGO_TEST_URI'];
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  return replset.getUri();
};

const REPAIRS: ReadonlyArray<readonly [string, () => Promise<void>]> = [
  [ACCIDENTS_CLEAR_GO_LIVE_MARK, runAccidentsClearGoLive],
  [VIOLATIONS_RESTORE_MARK, runViolationsRestoreGoLive],
  [ODOMETER_FIX_GO_LIVE_MARK, runOdometerFixGoLive],
  [READINGS_FIX_GO_LIVE_MARK, runReadingsFixGoLive],
  [DEALERSHIP_BACKFILL_GO_LIVE_MARK, runDealershipBackfillGoLive],
];

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  // One live accident file: the accidents clear would delete it on a database that went live.
  await FleetAccidentModel.collection.insertOne({
    vehicleId: new Types.ObjectId(),
    occurredAt: new Date(),
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
    __v: 0,
  });
}, 120_000);

afterAll(async () => {
  await disconnectMongo();
  await replset?.stop();
});

describe('a database that never went live', () => {
  it('is one: the vehicle import never finished here', async () => {
    expect(await fleetNeverWentLive()).toBe(true);
  });

  it.each(REPAIRS)(
    '%s closes at once, for good, as notLive — no refusal, no wait',
    async (key, run) => {
      await run();
      const row = await FleetGoLiveRunModel.findOne({ key }).lean().exec();
      expect(row?.status).toBe('done');
      expect(row?.outcome).toEqual({ notLive: true });
    },
  );

  it('wrote nothing else: the accident file is still on the screen', async () => {
    expect(await FleetAccidentModel.countDocuments({ isDeleted: false }).exec()).toBe(1);
    expect(await FleetAccidentModel.countDocuments({}).exec()).toBe(1);
  });

  it('a later boot changes nothing — the run rows stay as they closed', async () => {
    const before = await FleetGoLiveRunModel.find({}).sort({ key: 1 }).lean().exec();
    for (const [, run] of REPAIRS) await run();
    const after = await FleetGoLiveRunModel.find({}).sort({ key: 1 }).lean().exec();
    expect(after).toEqual(before);
    expect(after.map((row) => row.key).sort()).toEqual(REPAIRS.map(([key]) => key).sort());
  });
});
