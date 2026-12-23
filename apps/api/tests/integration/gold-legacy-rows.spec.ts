// The comparison of the old gold system's rows with today's vaults (gold-legacy-rows.ts), on a real
// mongod — the default 7.0 and production's major with MONGOMS_VERSION=8.0.4. The rows here are
// shaped as production's integrity report described its own on 2026-12-23: drawers naming their
// vault in `vault`, keys naming everything under the old system's names, loaded in three seconds.
// Every id, label, code and serial is synthetic (`SYN-`), which is also how «no values» is checked.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose, { Types, type Model } from 'mongoose';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { BranchModel } from '../../src/platform/organization/branches/branch.model';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { logger, PII_REDACTION_PATHS } from '../../src/infrastructure/logging/logger';
import { type ScopeSelector } from '../../src/shared/types';
import { GoldBarModel } from '../../src/modules/gold/bars/bar.model';
import { GoldCompanyModel } from '../../src/modules/gold/companies/company.model';
import {
  goldLegacyReport,
  legacyLines,
  NO_VAULT,
  runGoldLegacyReport,
  type GoldLegacyReport,
} from '../../src/modules/gold/gold-legacy-rows';
import { GoldKeyHandoverModel } from '../../src/modules/gold/keys/key-handover.model';
import { GoldRepresentativeModel } from '../../src/modules/gold/representatives/representative.model';
import { GoldDrawerModel } from '../../src/modules/gold/vaults/drawer.model';
import { GoldVaultModel } from '../../src/modules/gold/vaults/vault.model';
import { goldVaultService } from '../../src/modules/gold/vaults/vault.service';

let replSet: MongoMemoryReplSet | null = null;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-gold-legacy-test-${String(Date.now())}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const JUNE_24 = '2026-06-24T07:48:43.000Z';
const JULY_7 = '2026-07-07T07:40:36.000Z';

let minted = 0;
const idAt = (second: string): Types.ObjectId => {
  minted += 1;
  const time = Math.floor(Date.parse(second) / 1000)
    .toString(16)
    .padStart(8, '0');
  return new Types.ObjectId(`${time}${minted.toString(16).padStart(16, '0')}`);
};

const ORG: ScopeSelector = {
  scope: 'organization',
  userId: String(new Types.ObjectId()),
  branchId: null,
  departmentId: null,
  sectionId: null,
};
const BY = String(new Types.ObjectId());

const ROWS = 3;
const COLS = 4;
const PER_VAULT = ROWS * COLS;

let vaultSeq = 0;
const storedVault = async (extra: Record<string, unknown> = {}): Promise<Types.ObjectId> => {
  vaultSeq += 1;
  const vault = await GoldVaultModel.create({
    name: `SYN vault ${String(vaultSeq)}`,
    code: `SYN-V${String(vaultSeq)}`,
    status: 'active',
    order: vaultSeq,
    ...extra,
  });
  return vault._id;
};
const withDrawers = async (startNumber: number): Promise<Types.ObjectId> => {
  const vault = await storedVault();
  await goldVaultService.generateLayout(
    String(vault),
    {
      rows: ROWS,
      cols: COLS,
      orientation: 'horizontal',
      horizontalDirection: 'ltr',
      verticalDirection: 'ttb',
      startNumber,
      drawerWeightLimit: 0,
    },
    BY,
    ORG,
  );
  return vault;
};

/** One old vault's grid, numbered from `startNumber` in the order the service numbers its own. */
const oldGrid = (
  second: string,
  vault: unknown,
  startNumber: number,
  inBranch: unknown,
  countFrom = 0,
) =>
  Array.from({ length: PER_VAULT }, (_unused, i) => ({
    _id: idAt(second),
    vault,
    branch: inBranch,
    row: Math.floor(i / COLS) + countFrom,
    col: (i % COLS) + countFrom,
    number: startNumber + i,
    label: `SYN-${String(startNumber + i)}`,
    status: i === 0 ? 'occupied' : 'empty',
    barsCount: i === 0 ? 2 : 0,
    totalWeight: 0,
    weightLimit: 0,
    isDeleted: false,
  }));

/** Everything the gold collections hold, in a fixed order — to prove a run changed nothing. */
const everything = async (): Promise<string> => {
  const out: Record<string, unknown[]> = {};
  for (const model of [
    GoldBarModel,
    GoldCompanyModel,
    GoldDrawerModel,
    GoldKeyHandoverModel,
    GoldRepresentativeModel,
    GoldVaultModel,
  ] as unknown as Model<never>[]) {
    out[model.collection.collectionName] = await model.collection
      .find({})
      .sort({ _id: 1 })
      .toArray();
  }
  return JSON.stringify(out);
};

const written = async (): Promise<{ level: string; msg: string; fields: unknown }[]> => {
  const lines: { level: string; msg: string; fields: unknown }[] = [];
  const spies = (['info', 'warn'] as const).map((level) =>
    vi.spyOn(logger, level).mockImplementation(((fields: unknown, msg: unknown) => {
      lines.push({ level, msg: String(msg), fields });
    }) as never),
  );
  try {
    await runGoldLegacyReport();
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
  return lines.filter((line) => line.msg.startsWith('gold legacy:'));
};

let branch: Types.ObjectId;
/** Stored, with its own drawers numbered as the old ones were. */
let taken: Types.ObjectId;
/** Stored, never laid out by ECMS. */
let empty: Types.ObjectId;
/** Stored but deleted. */
let removed: Types.ObjectId;
/** Not stored in ECMS at all. */
const unknown = new Types.ObjectId();

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  const stored = await BranchModel.collection.insertOne({
    code: 'SYN-B1',
    name: { ar: 'SYN فرع', en: 'SYN branch' },
    isDeleted: false,
  } as never);
  branch = stored.insertedId as unknown as Types.ObjectId;
  taken = await withDrawers(1);
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('a database the old system left nothing in', () => {
  it('has nothing to compare, and logs nothing', async () => {
    expect(await goldLegacyReport()).toBeNull();
    expect(legacyLines(null)).toEqual([]);
    expect(await written()).toEqual([]);
  });
});

describe('the old system’s drawers and keys against today’s vaults', () => {
  let report: GoldLegacyReport;
  const vaultNamed = (name: Types.ObjectId | string) =>
    report.vaults.find((vault) => vault.vault === String(name));

  beforeAll(async () => {
    empty = await storedVault({ layout: { rows: 2, cols: COLS } });
    removed = await storedVault({ isDeleted: true });
    const first = oldGrid(JUNE_24, taken, 1, branch);
    // Eight of its cells laid out again, each pair of numbers the other way round.
    const again = oldGrid(JULY_7, taken, 1, branch)
      .slice(0, 8)
      .map((drawer, i) => ({ ...drawer, number: i % 2 === 0 ? i + 2 : i }));
    const inEmpty = oldGrid(JUNE_24, empty.toHexString(), 13, branch);
    const inUnknown = oldGrid(JUNE_24, unknown, 1, new Types.ObjectId());
    const inRemoved = oldGrid(JUNE_24, removed, 501, branch, 1)
      .slice(0, 3)
      .map((drawer, i) => (i === 0 ? { ...drawer, isDeleted: true, label: '' } : drawer));
    await GoldDrawerModel.collection.insertMany([
      ...first,
      ...again,
      ...inEmpty,
      ...oldGrid(JULY_7, empty, 13, branch).slice(0, 4),
      ...inUnknown,
      ...inRemoved,
      ...oldGrid(JUNE_24, 'SYN not an id', 601, null).slice(0, 2),
      ...oldGrid(JUNE_24, 'SYN another', 601, null).slice(0, 1),
      ...oldGrid(JUNE_24, null, 601, null).slice(0, 1),
    ] as never[]);

    const company = await GoldCompanyModel.create({ name: 'SYN company' });
    const gone = await GoldCompanyModel.create({ name: 'SYN gone', isDeleted: true });
    const delegate = await GoldRepresentativeModel.create({
      companyId: company._id,
      fullName: 'SYN delegate',
    });
    const today = await GoldDrawerModel.find({ vaultId: taken }).sort({ number: 1 }).lean();
    const [second, sixth] = [today[1], today[5]];
    if (second === undefined || sixth === undefined) throw new Error('the vault has no drawers');
    const oldKey = (extra: Record<string, unknown>) => ({
      _id: idAt(JUNE_24),
      vault: taken,
      branch,
      company: company._id,
      representative: delegate._id,
      handedOverBy: new Types.ObjectId(),
      handoverDate: new Date(JUNE_24),
      status: 'active',
      isDeleted: false,
      ...extra,
    });
    const onFirst = oldKey({ drawer: first[0]?._id, returnedBy: null });
    await GoldKeyHandoverModel.collection.insertMany([
      onFirst,
      // The same drawer again, and again through the row the later load has for its number.
      oldKey({ drawer: first[0]?._id, returnedBy: null }),
      oldKey({ drawer: again[1]?._id }),
      oldKey({ drawer: first[1]?._id.toHexString(), company: gone._id }),
      oldKey({ drawer: again[2]?._id, company: new Types.ObjectId() }),
      oldKey({ drawer: inEmpty[0]?._id, vault: empty }),
      oldKey({ drawer: sixth._id }),
      oldKey({ drawer: new Types.ObjectId(), representative: 'SYN nobody', branch: null }),
      oldKey({ drawer: first[3]?._id, status: 'returned', returnedBy: new Types.ObjectId() }),
      oldKey({ drawer: first[4]?._id, isDeleted: true }),
    ] as never[]);
    // ECMS already has the key of the second drawer out.
    await GoldKeyHandoverModel.create({
      companyId: company._id,
      representativeId: delegate._id,
      vaultId: taken,
      drawerId: second._id,
      status: 'active',
    });
    // Old bars naming old rows under the old system's own names: inside a list, under a name the
    // logger blanks (`keys`), and one no longer in the vault.
    await GoldBarModel.collection.insertMany([
      {
        _id: idAt(JUNE_24),
        serialNumber: 'SYN-BAR-1',
        status: 'in_vault',
        currentDrawer: first[0]?._id,
        history: [{ toDrawer: first[0]?._id }, { toDrawer: first[1]?._id.toHexString() }],
        keys: onFirst._id,
        isDeleted: false,
      },
      {
        _id: idAt(JUNE_24),
        serialNumber: 'SYN-BAR-2',
        status: 'archived',
        currentDrawer: first[2]?._id,
        isDeleted: false,
      },
    ] as never[]);
    // A collection of the old system's that ECMS has no model for.
    await mongoose.connection.collection('gold_stocktakes').insertOne({ drawer: first[5]?._id });

    const found = await goldLegacyReport();
    if (found === null) throw new Error('no report');
    report = found;
  }, 120_000);

  it('groups the old drawers by the vault they name, and says when they name none', () => {
    expect(report.drawers).toBe(20 + 16 + 12 + 3 + 2 + 1 + 1);
    expect(report.vaultsNamed).toBe(6);
    expect(report.vaults.map((vault) => vault.drawers)).toEqual([20, 16, 12, 3, 2, 1, 1]);
    expect(report.branch).toEqual({ live: 20 + 16 + 3, missing: 12 + 4 });
    expect(vaultNamed(NO_VAULT)).toMatchObject({ drawers: 1, referenceTypes: { null: 1 } });
    // Two values that are not ids stay two vaults, and neither value is shown.
    expect(vaultNamed('(a string that is not an id) #1')).toMatchObject({
      stored: 'missing',
      drawers: 2,
      referenceTypes: { string: 2 },
    });
    expect(vaultNamed('(a string that is not an id) #2')).toMatchObject({ drawers: 1 });
  });

  it('shows a vault whose drawers ECMS has already: what linking would be refused', () => {
    expect(vaultNamed(taken)).toEqual({
      vault: String(taken),
      stored: 'live',
      referenceTypes: { objectId: 20 },
      drawers: 20,
      marked: { live: 20, deleted: 0, unmarked: 0 },
      holdingBars: 2,
      cells: 12,
      numbers: 12,
      withoutRequired: [],
      rowsCountFrom: 0,
      colsCountFrom: 0,
      cellsOutsideTheLayout: 0,
      keysOut: 5,
      loads: [
        {
          second: JUNE_24,
          drawers: 12,
          // Laid out again with the numbers in other cells: a key moved by its cell would open
          // another drawer.
          numberAgainLater: 8,
          cellAgainLater: 8,
          bothAgainLater: 0,
          keysOut: 3,
          keysOutOnRepeated: 3,
        },
        {
          second: JULY_7,
          drawers: 8,
          numberAgainLater: 0,
          cellAgainLater: 0,
          bothAgainLater: 0,
          keysOut: 2,
          keysOutOnRepeated: 0,
        },
      ],
      ifLinked: { taken: 0, refused: 20, keysOutOnRefused: 5 },
      itsDrawersToday: {
        vault: String(taken),
        drawers: 12,
        sameNumber: 20,
        sameCell: 20,
        sameNumberAndCell: 12,
        sameNumberOrCell: 20,
        keysOut: 5,
        keysOutOnBoth: 1,
      },
      otherVaultsToday: [],
      // The same twelve drawers under another vault's id.
      otherOldVaults: [
        {
          vault: String(unknown),
          drawers: 12,
          sameNumber: 20,
          sameCell: 20,
          sameNumberAndCell: 12,
          sameNumberOrCell: 20,
          keysOut: 5,
          keysOutOnBoth: 0,
        },
      ],
    });
  });

  it('shows a vault with no drawers of its own: what it would take, one row per drawer', () => {
    expect(vaultNamed(empty)).toMatchObject({
      stored: 'live',
      referenceTypes: { 'string id': 12, objectId: 4 },
      drawers: 16,
      cellsOutsideTheLayout: 4,
      // The later load's four, and the eight only the first has. The key is on a refused one.
      ifLinked: { taken: 12, refused: 4, keysOutOnRefused: 1 },
      itsDrawersToday: { drawers: 0, sameNumber: 0, sameCell: 0, keysOut: 0 },
      otherVaultsToday: [],
      otherOldVaults: [],
    });
    expect(vaultNamed(empty)?.loads[0]).toMatchObject({ bothAgainLater: 4, keysOutOnRepeated: 1 });
  });

  it('for a vault that is not stored, names today’s vault with the same drawers', () => {
    expect(vaultNamed(unknown)).toMatchObject({
      stored: 'missing',
      cellsOutsideTheLayout: null,
      itsDrawersToday: { drawers: 0 },
      otherVaultsToday: [
        { vault: String(taken), drawers: 12, sameNumber: 12, sameNumberAndCell: 12 },
      ],
    });
  });

  it('says what a row lacks, that the old system had deleted it, and where it counts from', () => {
    expect(vaultNamed(removed)).toMatchObject({
      stored: 'notLive',
      marked: { live: 2, deleted: 1, unmarked: 0 },
      withoutRequired: [{ field: 'label', rows: 1 }],
      rowsCountFrom: 1,
      colsCountFrom: 1,
      cellsOutsideTheLayout: null,
    });
  });

  it('lists today’s vaults with their own drawers and keys beside the old ones', () => {
    expect(report.vaultsToday.total).toBe(3);
    const today = new Map(report.vaultsToday.list.map((vault) => [vault.vault, vault]));
    expect(today.get(String(taken))).toMatchObject({
      live: true,
      cellsInLayout: 12,
      drawers: 12,
      oldDrawers: 20,
      keysOut: 1,
      oldKeysOut: 7,
    });
    expect(today.get(String(empty))).toMatchObject({
      live: true,
      cellsInLayout: 8,
      drawers: 0,
      oldDrawers: 16,
      keysOut: 0,
      oldKeysOut: 1,
    });
    expect(today.get(String(removed))).toMatchObject({ live: false, cellsInLayout: null });
  });

  it('says what the old keys name, which share a drawer, and which have it today', () => {
    expect(report.oldKeys).toEqual({
      rows: 10,
      out: 8,
      returned: 1,
      deleted: 1,
      referenceTypes: {
        vault: { objectId: 8 },
        drawer: { objectId: 7, 'string id': 1 },
        branch: { objectId: 7, null: 1 },
        company: { objectId: 8 },
        representative: { objectId: 7, string: 1 },
        handedOverBy: { objectId: 8 },
        handoverDate: { date: 8 },
        returnedBy: { null: 2, missing: 6 },
      },
      drawer: { old: 6, today: 1, missing: 1 },
      // Two on the first load's row for drawer 1, one on the later load's.
      severalOnOneDrawer: { drawers: 1, keysOut: 3 },
      sameDrawerToday: 6,
      sameDrawerKeyOutToday: 1,
      vault: { live: 8, notLive: 0, missing: 0 },
      company: { live: 6, notLive: 1, missing: 1 },
      representative: { live: 7, notLive: 0, missing: 1 },
      branch: { live: 7, missing: 1 },
    });
  });

  it('finds what still names an old row, under any field and in any gold collection', () => {
    expect(report.namedIn).toEqual({
      oldDrawers: [
        { field: 'gold_bars.currentDrawer', inUse: 1, other: 1 },
        { field: 'gold_bars.history.toDrawer', inUse: 2, other: 0 },
        { field: 'gold_key_handovers.drawer', inUse: 6, other: 2 },
        { field: 'gold_stocktakes.drawer', inUse: 0, other: 1 },
      ],
      oldKeys: [{ field: 'gold_bars.keys', inUse: 1, other: 0 }],
    });
  });

  it('says which gold collections hold rows from before ECMS, and their undeclared fields', () => {
    const collections = new Map(report.collections.map((c) => [c.collection, c]));
    expect(collections.get('gold_drawers')).toEqual({
      collection: 'gold_drawers',
      known: true,
      rows: 12 + 55,
      fromBeforeEcms: 55,
      undeclaredFields: [
        { field: 'branch', rows: 55 },
        { field: 'vault', rows: 55 },
      ],
    });
    expect(collections.get('gold_bars')).toMatchObject({
      fromBeforeEcms: 2,
      undeclaredFields: [
        { field: 'currentDrawer', rows: 2 },
        { field: 'keys', rows: 1 },
      ],
    });
    expect(collections.get('gold_stocktakes')).toMatchObject({ known: false, rows: 1 });
    expect(collections.has('gold_transfers')).toBe(false);
  });

  it('writes one fact a line, at info, and changes nothing', async () => {
    const before = await everything();
    const lines = await written();
    expect(await everything()).toBe(before);
    expect(lines.map((line) => line.level)).toEqual(lines.map(() => 'info'));
    const facts = lines.map((line) =>
      line.msg.replace(/^gold legacy: |; nothing was changed$/g, ''),
    );
    expect(facts).toEqual([
      ...Array.from({ length: 7 }, () => 'old drawers, by the vault they name'),
      ...Array.from({ length: 3 }, () => 'a vault of today'),
      'old keys',
      'fields holding an old drawer’s or key’s id',
      'gold collections',
      'done',
    ]);
    expect(lines.at(-1)?.fields).toEqual({
      drawers: 55,
      vaultsNamed: 6,
      branch: { live: 39, missing: 16 },
      vaultsToday: 3,
      oldKeys: 10,
      oldKeysOut: 8,
    });
  });

  it('shows no value, and loses nothing to the logger’s own redaction', () => {
    // Through pino with the paths the real logger blanks: a count under a field called `keys` would
    // come out as [REDACTED], and the report exists to be read from the log.
    let out = '';
    const real = pino(
      { redact: { paths: PII_REDACTION_PATHS, censor: '[REDACTED]' } },
      { write: (line: string) => (out += line) },
    );
    for (const { level, fields, msg } of legacyLines(report)) real[level](fields, msg);
    expect(out).not.toContain('[REDACTED]');
    expect(out).not.toContain('SYN');
    expect(out).toContain('{"field":"gold_bars.keys","inUse":1,"other":0}');
  });

  it('knows a drawer by its number after a reshape has moved it to another cell', async () => {
    await goldVaultService.reshapeLayout(
      String(taken),
      {
        rows: ROWS,
        cols: COLS,
        orientation: 'vertical',
        horizontalDirection: 'rtl',
        verticalDirection: 'ttb',
        startNumber: 1,
        drawerWeightLimit: 0,
      },
      BY,
      ORG,
    );
    const after = await goldLegacyReport();
    const vault = after?.vaults.find((found) => found.vault === String(taken));
    expect(vault?.itsDrawersToday).toMatchObject({ sameNumber: 20, keysOut: 5, keysOutOnBoth: 1 });
    expect(vault?.itsDrawersToday.sameNumberAndCell).toBeLessThan(12);
    expect(after?.oldKeys).toMatchObject({ sameDrawerToday: 6, sameDrawerKeyOutToday: 1 });
  });

  it('logs a failure by its reason instead of throwing', async () => {
    const broken = vi.spyOn(mongoose.Query.prototype, 'exec').mockRejectedValue(new Error('SYN'));
    try {
      const lines = await written();
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        level: 'warn',
        msg: 'gold legacy: the comparison could not be read; nothing was changed',
      });
    } finally {
      broken.mockRestore();
    }
  });
});
