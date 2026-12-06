// IT's go-live runs' stored outcomes, masked once — against a real mongo.
//
// What is proved here is what a source-reading test cannot see: the rows whose steps wrote a whole
// phone number, SIM serial or device serial come out naming each by its last four, everything else
// on those rows is exactly as it was, a row with nothing to mask is not written, the step reports
// counts only, a row that cannot be written leaves the run unfinished for the next boot, and it
// happens once — a boot after the run row finds it and writes nothing.
//
// Every value is SYNTHETIC: mobiles are «0100000» and four digits; SIM serials are «8920», a block
// of zeros and an index; device serials, tags and printed labels are «TEST-SN-nn»; IMEIs are
// fourteen zeros and one index digit — all zeros, so no real device's (a real IMEI starts with its
// maker's type code); employee codes are «99000xx»; names are invented.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { type Types } from 'mongoose';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { ItGoLiveRunModel } from '../../src/modules/it/go-live/go-live-run.model';
import { IT_AIO_OCTOBER_MARK } from '../../src/modules/it/go-live/aio-october';
import { IT_ASSET_RESTART_MARK } from '../../src/modules/it/go-live/asset-restart';
import { IT_ASSET_SPECS_MARK } from '../../src/modules/it/go-live/asset-specs';
import { IT_BRANCH_CUSTODY_MARK } from '../../src/modules/it/go-live/branch-custody';
import { IT_CONSUMABLES_OPENING_MARK } from '../../src/modules/it/go-live/consumables-opening';
import { IT_MOBILE_LINES_CONFIRMED_MARK } from '../../src/modules/it/go-live/mobile-lines-confirmed';
import { IT_MOBILE_LINES_MARK } from '../../src/modules/it/go-live/mobile-lines';
import {
  IT_MASK_OUTCOMES_MARK,
  maskItGoLiveOutcomes,
  runItMaskOutcomesGoLive,
} from '../../src/modules/it/go-live/mask-outcomes';

let replset: MongoMemoryReplSet | undefined;

const resolveMongoUri = async (): Promise<string> => {
  if (process.env['MONGO_TEST_URI'] !== undefined) return process.env['MONGO_TEST_URI'];
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  return replset.getUri();
};

const phone = (last: string): string => `0100000${last}`;
const sim = (index: number): string => `8920${'0'.repeat(14)}${String(index)}`;
const imei = (index: number): string => `${'0'.repeat(14)}${String(index)}`;
const serial = (index: number): string => `TEST-SN-${String(index).padStart(2, '0')}`;

const FINISHED = new Date('2026-11-20T08:00:00.000Z');

/** The rows as the IT steps wrote them: whole phones, SIM serials and device serials. */
const OUTCOMES: Record<string, Record<string, unknown>> = {
  [IT_MOBILE_LINES_CONFIRMED_MARK]: {
    handedOver: [
      { key: 'Orange صف 1', phoneNumber: phone('0001'), employeeCode: '9900006', formNumber: 41 },
      { key: 'Orange صف 2', phoneNumber: phone('0002'), employeeCode: '9900007', formNumber: 42 },
    ],
    skipped: [
      {
        key: 'Orange صف 3',
        phoneNumber: phone('0003'),
        employeeCode: '9900008',
        reason: 'notInStock',
        status: 'assigned',
      },
    ],
    firstReceipt: 41,
    lastReceipt: 42,
  },
  [IT_MOBILE_LINES_MARK]: {
    lines: 3,
    byNetwork: { orange: 2, vodafone: 1 },
    skipped: [
      { key: 'Vodafone صف 1', field: 'phoneNumber', value: phone('0004') },
      { key: 'Vodafone صف 2', field: 'simSerial', value: sim(5) },
    ],
    held: [{ key: 'Vodafone صف 3', holderCode: '9900009', reason: 'leftCompany' }],
  },
  [IT_AIO_OCTOBER_MARK]: {
    assets: 2,
    firstCode: 'AST-00010',
    lastCode: 'AST-00011',
    branch: 'فرع تجريبى',
    template: null,
    category: { id: 'cccccccccccccccccccccccc', name: 'كمبيوتر' },
    skippedSerials: [{ key: 'AIO صف 1', serial: serial(1), existing: 'AST-00007' }],
  },
  [IT_ASSET_SPECS_MARK]: {
    rows: 1,
    assets: 1,
    filled: { processor: 1, memory: 1, storage: 0 },
    corrected: [
      { key: 'specs صف 1', serial: serial(2), registerSerial: serial(3), assetCode: 'AST-00008' },
    ],
    complete: [],
    kept: [],
    notFound: [],
    ambiguous: [],
  },
  [IT_BRANCH_CUSTODY_MARK]: {
    rows: 2,
    // As production's: the tag IS the new asset's serial number (a Dell's service tag), and the
    // printed label is the line's other identifier — here its serial.
    created: [
      {
        sheet: 'عهدة فرع تجريبى',
        row: 4,
        serial: serial(8),
        tag: serial(5),
        assetCode: 'AST-00012',
        serialNumber: serial(5),
        externalTag: serial(8),
        branch: 'فرع تجريبى',
      },
    ],
    // The custody report's own keys hold a dot — the rewrite must keep them as they are — and
    // `externalTag` here is a count, which stays a count.
    filled: { 'specs.processor': 1, 'specs.memory': 0, externalTag: 1 },
    moved: [
      {
        sheet: 'عهدة فرع تجريبى',
        row: 5,
        serial: serial(6),
        tag: null,
        assetCode: 'AST-00013',
        from: 'فرع أول',
        to: 'فرع تجريبى',
        location: null,
      },
    ],
    notFound: [
      { sheet: 'عهدة فرع تجريبى', row: 6, serial: null, tag: null, registerSerial: imei(7) },
    ],
    skipped: [
      { sheet: 'عهدة فرع تجريبى', row: 7, serial: null, tag: null, reason: 'noIdentifier' },
    ],
    complete: [
      { sheet: 'عهدة فرع تجريبى', row: 8, serial: null, tag: serial(11), assetCode: 'AST-00014' },
    ],
    kept: [
      {
        sheet: 'عهدة فرع تجريبى',
        row: 9,
        serial: null,
        tag: serial(12),
        assetCode: 'AST-00015',
        field: 'externalTag',
        register: serial(13),
        sheetValue: serial(14),
      },
      {
        sheet: 'عهدة فرع تجريبى',
        row: 10,
        serial: null,
        tag: null,
        assetCode: 'AST-00016',
        field: 'specs.memory',
        register: '8 GB',
        sheetValue: '16 GB',
      },
    ],
  },
};

/** What each of them reads afterwards: the last four, every other value as it was. */
const MASKED: Record<string, Record<string, unknown>> = {
  [IT_MOBILE_LINES_CONFIRMED_MARK]: {
    handedOver: [
      { key: 'Orange صف 1', phoneNumber: '•••• 0001', employeeCode: '9900006', formNumber: 41 },
      { key: 'Orange صف 2', phoneNumber: '•••• 0002', employeeCode: '9900007', formNumber: 42 },
    ],
    skipped: [
      {
        key: 'Orange صف 3',
        phoneNumber: '•••• 0003',
        employeeCode: '9900008',
        reason: 'notInStock',
        status: 'assigned',
      },
    ],
    firstReceipt: 41,
    lastReceipt: 42,
  },
  [IT_MOBILE_LINES_MARK]: {
    lines: 3,
    byNetwork: { orange: 2, vodafone: 1 },
    skipped: [
      { key: 'Vodafone صف 1', field: 'phoneNumber', value: '•••• 0004' },
      { key: 'Vodafone صف 2', field: 'simSerial', value: '•••• 0005' },
    ],
    held: [{ key: 'Vodafone صف 3', holderCode: '9900009', reason: 'leftCompany' }],
  },
  [IT_AIO_OCTOBER_MARK]: {
    assets: 2,
    firstCode: 'AST-00010',
    lastCode: 'AST-00011',
    branch: 'فرع تجريبى',
    template: null,
    category: { id: 'cccccccccccccccccccccccc', name: 'كمبيوتر' },
    skippedSerials: [{ key: 'AIO صف 1', serial: '•••• SN01', existing: 'AST-00007' }],
  },
  [IT_ASSET_SPECS_MARK]: {
    rows: 1,
    assets: 1,
    filled: { processor: 1, memory: 1, storage: 0 },
    corrected: [
      {
        key: 'specs صف 1',
        serial: '•••• SN02',
        registerSerial: '•••• SN03',
        assetCode: 'AST-00008',
      },
    ],
    complete: [],
    kept: [],
    notFound: [],
    ambiguous: [],
  },
  [IT_BRANCH_CUSTODY_MARK]: {
    rows: 2,
    created: [
      {
        sheet: 'عهدة فرع تجريبى',
        row: 4,
        serial: '•••• SN08',
        tag: '•••• SN05',
        assetCode: 'AST-00012',
        serialNumber: '•••• SN05',
        externalTag: '•••• SN08',
        branch: 'فرع تجريبى',
      },
    ],
    filled: { 'specs.processor': 1, 'specs.memory': 0, externalTag: 1 },
    moved: [
      {
        sheet: 'عهدة فرع تجريبى',
        row: 5,
        serial: '•••• SN06',
        tag: null,
        assetCode: 'AST-00013',
        from: 'فرع أول',
        to: 'فرع تجريبى',
        location: null,
      },
    ],
    notFound: [
      { sheet: 'عهدة فرع تجريبى', row: 6, serial: null, tag: null, registerSerial: '•••• 0007' },
    ],
    skipped: [
      { sheet: 'عهدة فرع تجريبى', row: 7, serial: null, tag: null, reason: 'noIdentifier' },
    ],
    complete: [
      { sheet: 'عهدة فرع تجريبى', row: 8, serial: null, tag: '•••• SN11', assetCode: 'AST-00014' },
    ],
    kept: [
      {
        sheet: 'عهدة فرع تجريبى',
        row: 9,
        serial: null,
        tag: '•••• SN12',
        assetCode: 'AST-00015',
        field: 'externalTag',
        register: '•••• SN13',
        sheetValue: '•••• SN14',
      },
      {
        sheet: 'عهدة فرع تجريبى',
        row: 10,
        serial: null,
        tag: null,
        assetCode: 'AST-00016',
        field: 'specs.memory',
        register: '8 GB',
        sheetValue: '16 GB',
      },
    ],
  },
};

/** Runs with nothing to mask — counts, codes and a refusal — which must not be written at all. */
const NOTHING_TO_MASK: Record<string, Record<string, unknown>> = {
  [IT_CONSUMABLES_OPENING_MARK]: { branch: 'فرع تجريبى', items: 9, units: 120, reused: [] },
  [IT_ASSET_RESTART_MARK]: { deletedAssets: 2, deletedCodes: ['AST-00002', 'AST-00003'] },
};

interface RunRow {
  _id: Types.ObjectId;
  key: string;
  finishedAt: Date;
  outcome: Record<string, unknown>;
}

const rowOf = async (key: string): Promise<RunRow | null> =>
  ItGoLiveRunModel.findOne({ key }).lean<RunRow>().exec();

const plant = async (outcomes: Record<string, Record<string, unknown>>): Promise<void> => {
  await ItGoLiveRunModel.collection.insertMany(
    Object.entries(outcomes).map(([key, outcome]) => ({ key, finishedAt: FINISHED, outcome })),
  );
};

/** Every synthetic value this suite plants, as a whole — none may be left after the masking. */
const WHOLE = /0100000\d{4}|89200{10,}\d|TEST-SN-\d{2}|(?<!\d)0{14}\d(?!\d)/u;

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  await ItGoLiveRunModel.deleteMany({}).exec();
}, 120_000);

afterAll(async () => {
  vi.restoreAllMocks();
  await disconnectMongo();
  await replset?.stop();
});

describe('masking the stored IT go-live outcomes', () => {
  it('on a database with no IT go-live rows records zeros, and the run row is counts only', async () => {
    expect(await maskItGoLiveOutcomes()).toEqual({
      status: 'done',
      rows: 0,
      masked: 0,
      phones: 0,
      sims: 0,
      serials: 0,
      failed: 0,
    });
    expect((await rowOf(IT_MASK_OUTCOMES_MARK))?.outcome).toEqual({
      rows: 0,
      masked: 0,
      phones: 0,
      sims: 0,
      serials: 0,
      failed: 0,
    });
    // For the rest of the suite: a database that went live, before this step ran.
    await ItGoLiveRunModel.deleteMany({ key: IT_MASK_OUTCOMES_MARK }).exec();
    await plant({ ...OUTCOMES, ...NOTHING_TO_MASK });
  });

  it('a row it cannot write leaves the run unfinished — no run row — and that row as it was', async () => {
    const failing = await rowOf(IT_BRANCH_CUSTODY_MARK);
    const original = ItGoLiveRunModel.updateOne.bind(ItGoLiveRunModel);
    const spy = vi
      .spyOn(ItGoLiveRunModel, 'updateOne')
      .mockImplementation(((filter: { _id?: unknown }, update: Record<string, unknown>) =>
        String(filter._id) === String(failing?._id)
          ? { exec: () => Promise.reject(new Error('simulated write failure')) }
          : original(
              filter as never,
              update as never,
            )) as unknown as typeof ItGoLiveRunModel.updateOne);
    try {
      expect(await maskItGoLiveOutcomes()).toEqual({
        status: 'unfinished',
        rows: 7,
        masked: 4,
        phones: 4,
        sims: 1,
        serials: 3,
        failed: 1,
      });
    } finally {
      spy.mockRestore();
    }
    expect(await rowOf(IT_MASK_OUTCOMES_MARK)).toBeNull();
    expect((await rowOf(IT_BRANCH_CUSTODY_MARK))?.outcome).toEqual(
      OUTCOMES[IT_BRANCH_CUSTODY_MARK],
    );
    // What was written stays written: the next boot finds those rows masked already.
    expect((await rowOf(IT_MOBILE_LINES_CONFIRMED_MARK))?.outcome).toEqual(
      MASKED[IT_MOBILE_LINES_CONFIRMED_MARK],
    );
  });

  it('the next boot finishes: every phone, SIM and serial by its last four, nothing else changed', async () => {
    const before = await ItGoLiveRunModel.find({}).lean<RunRow[]>().exec();
    const written: string[] = [];
    const original = ItGoLiveRunModel.updateOne.bind(ItGoLiveRunModel);
    const spy = vi.spyOn(ItGoLiveRunModel, 'updateOne').mockImplementation(((
      filter: { _id?: unknown },
      update: Record<string, unknown>,
    ) => {
      written.push(String(filter._id));
      return original(filter as never, update as never);
    }) as unknown as typeof ItGoLiveRunModel.updateOne);
    try {
      await runItMaskOutcomesGoLive();
    } finally {
      spy.mockRestore();
    }

    for (const [key, outcome] of Object.entries(MASKED)) {
      const row = await rowOf(key);
      expect(row?.outcome, key).toEqual(outcome);
      // Only the outcome is written: the run keeps its key and the day it finished.
      expect(row?.finishedAt, key).toEqual(FINISHED);
    }
    // Only the row the failed boot left was written now; a row with nothing to mask, never.
    const custody = before.find((row) => row.key === IT_BRANCH_CUSTODY_MARK);
    expect(written).toEqual([String(custody?._id)]);
    for (const [key, outcome] of Object.entries(NOTHING_TO_MASK)) {
      expect((await rowOf(key))?.outcome, key).toEqual(outcome);
    }

    const all = await ItGoLiveRunModel.find({}).lean<RunRow[]>().exec();
    expect(all).toHaveLength(8);
    expect(JSON.stringify(all)).not.toMatch(WHOLE);
  });

  it('records its run reporting counts only', async () => {
    const run = await rowOf(IT_MASK_OUTCOMES_MARK);
    // The custody row's serials and serial number (3), tags (3), printed label (1), kept labels
    // (2) and the review's register serial (1, an IMEI): ten.
    expect(run?.outcome).toEqual({
      rows: 7,
      masked: 1,
      phones: 0,
      sims: 0,
      serials: 10,
      failed: 0,
    });
    expect(run?.finishedAt).toBeInstanceOf(Date);
  });

  it('happens once: a boot after the run row writes nothing', async () => {
    const run = await rowOf(IT_MASK_OUTCOMES_MARK);
    await ItGoLiveRunModel.updateOne(
      { key: IT_AIO_OCTOBER_MARK },
      {
        $set: {
          'outcome.skippedSerials': [{ key: 'AIO صف 2', serial: serial(9), existing: 'AST-00009' }],
        },
      },
    ).exec();
    expect(await maskItGoLiveOutcomes()).toEqual({ status: 'alreadyDone' });
    await runItMaskOutcomesGoLive();
    // The mark is done, so the planted serial is left as planted: the step does not run twice.
    expect((await rowOf(IT_AIO_OCTOBER_MARK))?.outcome['skippedSerials']).toEqual([
      { key: 'AIO صف 2', serial: serial(9), existing: 'AST-00009' },
    ]);
    expect(await ItGoLiveRunModel.countDocuments({ key: IT_MASK_OUTCOMES_MARK }).exec()).toBe(1);
    expect((await rowOf(IT_MASK_OUTCOMES_MARK))?.finishedAt).toEqual(run?.finishedAt);
  });
});
