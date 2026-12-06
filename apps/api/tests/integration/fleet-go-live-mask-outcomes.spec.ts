// The go-live runs' stored outcomes, masked once — against a real mongo.
//
// What is proved here is what a source-reading test cannot see: the four rows whose steps wrote a
// whole card number or phone come out naming each by its last four, everything else on those rows
// is exactly as it was, no other row is touched, the step reports counts only, and it happens
// once — a second boot finds its mark and writes nothing.
//
// Every value is SYNTHETIC: card numbers are the issuer's public prefix, six zeros and one index
// digit; mobiles are «0100000» and four digits; names are invented.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { FleetGoLiveRunModel } from '../../src/modules/fleet/go-live/go-live-run.model';
import { DRIVER_DETAILS_GO_LIVE_MARK } from '../../src/modules/fleet/go-live/driver-details';
import { DRIVERS_EXTRA_GO_LIVE_MARK } from '../../src/modules/fleet/go-live/drivers-extra';
import { FUEL_CARD_PHOTOS_GO_LIVE_MARK } from '../../src/modules/fleet/go-live/fuel-card-photos';
import { FUEL_CARDS_GO_LIVE_MARK } from '../../src/modules/fleet/go-live/fuel-cards';
import { READINGS_FIX_GO_LIVE_MARK } from '../../src/modules/fleet/go-live/readings-fix';
import {
  MASK_OUTCOMES_GO_LIVE_MARK,
  runMaskOutcomesGoLive,
} from '../../src/modules/fleet/go-live/mask-outcomes';

let replset: MongoMemoryReplSet | undefined;

const resolveMongoUri = async (): Promise<string> => {
  if (process.env['MONGO_TEST_URI'] !== undefined) return process.env['MONGO_TEST_URI'];
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  return replset.getUri();
};

const ISSUER = '548564000';
const card = (index: number): string => `${ISSUER}000000${String(index)}`;
const phone = (last: string): string => `0100000${last}`;

const FINISHED = new Date('2026-10-05T08:00:00.000Z');
const FAILED_AT = new Date('2026-10-04T08:00:00.000Z');

/** The rows as the steps wrote them before `masking.ts`: whole numbers, whole phones. */
const OUTCOMES: Record<string, Record<string, unknown>> = {
  [FUEL_CARDS_GO_LIVE_MARK]: {
    rows: 6,
    created: 6,
    onNoCar: 4,
    alreadyThere: 0,
    unknownCodes: [`${card(5)} — 999`],
    carTaken: [`${card(6)} — 62`],
  },
  [FUEL_CARD_PHOTOS_GO_LIVE_MARK]: {
    files: 3,
    attached: 2,
    kept: 0,
    unmatched: [`${card(7)}.jpg`],
  },
  [DRIVER_DETAILS_GO_LIVE_MARK]: {
    drivers: 2,
    filled: { jobId: 2, specializationId: 1, licenseTypeId: 2, licenseExpiresAt: 2, area: 1 },
    unknownCodes: ['9900009 — عادل سمير توفيق'],
    unmatchedLegacy: [`مجهول تجريبى — ${phone('0099')}`],
    ambiguousLegacy: [`نادر عبد الباسط نادر — ${phone('0061')} — 9900028, 9900061`],
    deletedRows: [`محذوف تجريبى — ${phone('0098')}`],
    failedAt: FAILED_AT,
  },
  [DRIVERS_EXTRA_GO_LIVE_MARK]: {
    enrolled: 0,
    unmatchedLegacy: [`مجهول تجريبى — ${phone('0099')}`],
    photosNotEmployees: ['9900077.jpg'],
  },
};

/** A run the step must not read — a code-only step's counts, and a phone-shaped text in it. */
const UNTOUCHED = { fixed: 4, note: `carried ${phone('0042')} as written` };

const rowOf = async (key: string) =>
  FleetGoLiveRunModel.findOne({ key })
    .lean<{ status: string; finishedAt: Date | null; outcome: Record<string, unknown> | null }>()
    .exec();

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  await FleetGoLiveRunModel.insertMany([
    ...Object.entries(OUTCOMES).map(([key, outcome]) => ({
      key,
      status: 'done',
      leaseUntil: FINISHED,
      startedAt: FINISHED,
      finishedAt: FINISHED,
      outcome,
    })),
    {
      key: READINGS_FIX_GO_LIVE_MARK,
      status: 'done',
      leaseUntil: FINISHED,
      startedAt: FINISHED,
      finishedAt: FINISHED,
      outcome: UNTOUCHED,
    },
  ]);
}, 120_000);

afterAll(async () => {
  await disconnectMongo();
  await replset?.stop();
});

describe('masking the stored go-live outcomes', () => {
  it('names every card and phone on the four rows by its last four, and keeps everything else', async () => {
    await runMaskOutcomesGoLive();

    expect((await rowOf(FUEL_CARDS_GO_LIVE_MARK))?.outcome).toEqual({
      rows: 6,
      created: 6,
      onNoCar: 4,
      alreadyThere: 0,
      unknownCodes: ['•••• 0005 — 999'],
      carTaken: ['•••• 0006 — 62'],
    });
    expect((await rowOf(FUEL_CARD_PHOTOS_GO_LIVE_MARK))?.outcome).toEqual({
      files: 3,
      attached: 2,
      kept: 0,
      unmatched: ['•••• 0007.jpg'],
    });
    const details = await rowOf(DRIVER_DETAILS_GO_LIVE_MARK);
    expect(details?.outcome).toEqual({
      drivers: 2,
      filled: { jobId: 2, specializationId: 1, licenseTypeId: 2, licenseExpiresAt: 2, area: 1 },
      unknownCodes: ['9900009 — عادل سمير توفيق'],
      unmatchedLegacy: ['مجهول تجريبى — •••• 0099'],
      ambiguousLegacy: ['نادر عبد الباسط نادر — •••• 0061 — 9900028, 9900061'],
      deletedRows: ['محذوف تجريبى — •••• 0098'],
      failedAt: FAILED_AT,
    });
    // Only the outcome is written: the run stays done, on the day it finished.
    expect(details).toMatchObject({ status: 'done', finishedAt: FINISHED });
    expect((await rowOf(DRIVERS_EXTRA_GO_LIVE_MARK))?.outcome).toEqual({
      enrolled: 0,
      unmatchedLegacy: ['مجهول تجريبى — •••• 0099'],
      photosNotEmployees: ['9900077.jpg'],
    });

    const all = await FleetGoLiveRunModel.find({ key: { $ne: READINGS_FIX_GO_LIVE_MARK } })
      .lean()
      .exec();
    expect(JSON.stringify(all)).not.toMatch(new RegExp(`${ISSUER}|0100000\\d{4}`, 'u'));
  });

  it('reads no other run', async () => {
    expect((await rowOf(READINGS_FIX_GO_LIVE_MARK))?.outcome).toEqual(UNTOUCHED);
  });

  it('finishes, reporting counts only', async () => {
    const run = await rowOf(MASK_OUTCOMES_GO_LIVE_MARK);
    expect(run?.status).toBe('done');
    expect(run?.outcome).toEqual({ rows: 4, masked: 4, cards: 3, phones: 4, failed: 0 });
  });

  it('happens once: a second boot finds its mark and writes nothing', async () => {
    const before = await FleetGoLiveRunModel.find({}).sort({ key: 1 }).lean().exec();
    await FleetGoLiveRunModel.updateOne(
      { key: FUEL_CARDS_GO_LIVE_MARK },
      { $set: { 'outcome.carTaken': [`${card(8)} — 63`] } },
    ).exec();
    await runMaskOutcomesGoLive();
    // The mark is done, so the planted number is left as planted: the step does not run twice.
    expect((await rowOf(FUEL_CARDS_GO_LIVE_MARK))?.outcome?.['carTaken']).toEqual([
      `${card(8)} — 63`,
    ]);
    const run = await rowOf(MASK_OUTCOMES_GO_LIVE_MARK);
    expect(run?.finishedAt).toEqual(
      before.find((row) => row.key === MASK_OUTCOMES_GO_LIVE_MARK)?.finishedAt,
    );
  });
});
