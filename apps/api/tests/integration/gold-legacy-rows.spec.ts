// The comparison of the old gold system's rows with today's vaults (gold-legacy-rows.ts), on a real
// mongod — the default 7.0 and production's major with MONGOMS_VERSION=8.0.4. The rows here are
// shaped as production's integrity report described its own on 2026-12-23: drawers naming their
// vault in `vault`, keys naming everything under the old system's names, loaded in three seconds.
// Every id, label, code and serial is synthetic (`SYN-`), which is also how «no values» is checked.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose, { Types, type Model } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { BranchModel } from '../../src/platform/organization/branches/branch.model';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { logger } from '../../src/infrastructure/logging/logger';
import { type ScopeSelector } from '../../src/shared/types';
import { GoldBarModel } from '../../src/modules/gold/bars/bar.model';
import { GoldCompanyModel } from '../../src/modules/gold/companies/company.model';
import {
  goldLegacyReport,
  legacyLines,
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
  const vaultNamed = (id: Types.ObjectId | string) =>
    report.vaults.find((vault) => vault.vault === String(id));

  beforeAll(async () => {
    empty = await storedVault({ layout: { rows: 2, cols: COLS } });
    removed = await storedVault({ isDeleted: true });
    const first = oldGrid(JUNE_24, taken, 1, branch);
    const again = oldGrid(JULY_7, taken, 101, branch).slice(0, 8);
    const inEmpty = oldGrid(JUNE_24, empty.toHexString(), 13, branch);
    const inUnknown = oldGrid(JUNE_24, unknown, 1, new Types.ObjectId());
    const inRemoved = oldGrid(JUNE_24, removed, 501, branch, 1).slice(0, 3);
    const inNone = oldGrid(JUNE_24, 'SYN not an id', 601, null).slice(0, 2);
    await GoldDrawerModel.collection.insertMany([
      ...first,
      ...again,
      ...inEmpty,
      ...inUnknown,
      ...inRemoved,
      ...inNone,
    ] as never[]);

    const company = await GoldCompanyModel.create({ name: 'SYN company' });
    const gone = await GoldCompanyModel.create({ name: 'SYN gone', isDeleted: true });
    const delegate = await GoldRepresentativeModel.create({
      companyId: company._id,
      fullName: 'SYN delegate',
    });
    const today = await GoldDrawerModel.find({ vaultId: taken }).sort({ number: 1 }).lean();
    const oldKey = (extra: Record<string, unknown>) => ({
      _id: idAt(JUNE_24),
      vault: taken,
      branch,
      company: company._id,
      representative: delegate._id,
      handedOverBy: new Types.ObjectId(),
      status: 'active',
      isDeleted: false,
      ...extra,
    });
    await GoldKeyHandoverModel.collection.insertMany([
      oldKey({ drawer: first[0]?._id, returnedBy: null }),
      // The same drawer again: one physical key, two live handovers.
      oldKey({ drawer: first[0]?._id, returnedBy: null }),
      oldKey({ drawer: first[1]?._id.toHexString(), company: gone._id }),
      oldKey({ drawer: again[2]?._id, company: new Types.ObjectId() }),
      oldKey({ drawer: inEmpty[0]?._id, vault: empty }),
      oldKey({ drawer: today[5]?._id }),
      oldKey({ drawer: new Types.ObjectId(), representative: 'SYN nobody', branch: null }),
      oldKey({ drawer: first[3]?._id, status: 'returned', returnedBy: new Types.ObjectId() }),
      oldKey({ drawer: first[4]?._id, isDeleted: true }),
    ] as never[]);
    // ECMS already has the key of the drawer in the second cell out.
    const second = today[1];
    if (second === undefined) throw new Error('the vault has no second drawer');
    await GoldKeyHandoverModel.create({
      companyId: company._id,
      representativeId: delegate._id,
      vaultId: taken,
      drawerId: second._id,
      status: 'active',
    });
    // An old bar naming old drawers under the old system's own names, one of them inside a list.
    await GoldBarModel.collection.insertOne({
      _id: idAt(JUNE_24),
      serialNumber: 'SYN-BAR-1',
      currentDrawer: first[0]?._id,
      history: [{ toDrawer: first[0]?._id }, { toDrawer: first[1]?._id.toHexString() }],
      isDeleted: false,
    } as never);

    const found = await goldLegacyReport();
    if (found === null) throw new Error('no report');
    report = found;
  }, 120_000);

  it('groups the old drawers by the vault they name, largest first', () => {
    expect(report.drawers).toBe(12 + 8 + 12 + 12 + 3 + 2);
    expect(report.vaultsNamed).toBe(5);
    expect(report.vaults.map((vault) => vault.drawers)).toEqual([20, 12, 12, 3, 2]);
    expect(report.vaults.map((vault) => vault.stored).sort()).toEqual([
      'live',
      'live',
      'missing',
      'missing',
      'notLive',
    ]);
    expect(report.branch).toEqual({ live: 12 + 8 + 12 + 3, missing: 12 + 2 });
  });

  it('shows a vault whose cells ECMS has drawers in — the same drawers, or a second layout', () => {
    expect(vaultNamed(taken)).toEqual({
      vault: String(taken),
      stored: 'live',
      drawers: 20,
      holdingBars: 2,
      cells: 12,
      numbers: 20,
      cellsCountFrom: 0,
      loads: [
        // The later load lays eight of its cells out again. Three live keys, two on one drawer.
        { second: JUNE_24, drawers: 12, cellAgainInALaterLoad: 8, keysOut: 3 },
        { second: JULY_7, drawers: 8, cellAgainInALaterLoad: 0, keysOut: 1 },
      ],
      drawersToday: 12,
      cellsTakenToday: 12,
      numbersTakenToday: 12,
      sameDrawerToday: 12,
      cellsOutsideTheLayout: 0,
      alike: [],
    });
  });

  it('shows a vault with no drawers of its own, named by its id as a string, and what its layout lacks', () => {
    expect(vaultNamed(empty)).toMatchObject({
      stored: 'live',
      drawers: 12,
      drawersToday: 0,
      cellsTakenToday: 0,
      numbersTakenToday: 0,
      cellsOutsideTheLayout: 4,
      alike: [],
    });
  });

  it('for a vault that is not stored, names today’s vault with the same drawers', () => {
    expect(vaultNamed(unknown)).toMatchObject({
      stored: 'missing',
      drawersToday: 0,
      cellsOutsideTheLayout: null,
      alike: [{ vault: String(taken), drawers: 12 }],
    });
    expect(vaultNamed(removed)).toMatchObject({
      stored: 'notLive',
      // Counted from 1, where ECMS counts from 0: said, so its cells are not compared as they are.
      cellsCountFrom: 1,
      cellsOutsideTheLayout: null,
    });
    expect(vaultNamed('(a string that is not an id)')).toMatchObject({
      stored: 'missing',
      drawers: 2,
    });
  });

  it('lists today’s vaults with their own drawers and keys beside the old ones', () => {
    expect(report.vaultsToday.total).toBe(3);
    const today = new Map(report.vaultsToday.list.map((vault) => [vault.vault, vault]));
    expect(today.get(String(taken))).toMatchObject({
      live: true,
      cellsInLayout: 12,
      drawers: 12,
      legacyDrawers: 20,
      keysOut: 1,
      legacyKeysOut: 6,
    });
    expect(today.get(String(empty))).toMatchObject({
      live: true,
      cellsInLayout: 8,
      drawers: 0,
      legacyDrawers: 12,
      keysOut: 0,
      legacyKeysOut: 1,
    });
    expect(today.get(String(removed))).toMatchObject({ live: false, cellsInLayout: null });
  });

  it('says what the old keys name, and which have the same drawer today', () => {
    expect(report.keys).toEqual({
      rows: 9,
      out: 7,
      returned: 1,
      deleted: 1,
      referenceTypes: {
        vault: { objectId: 7 },
        drawer: { objectId: 6, 'string id': 1 },
        branch: { objectId: 6, null: 1 },
        company: { objectId: 7 },
        representative: { objectId: 6, string: 1 },
        handedOverBy: { objectId: 7 },
        returnedBy: { null: 2, missing: 5 },
      },
      drawer: { legacy: 5, today: 1, missing: 1 },
      drawersWithSeveralKeys: 1,
      vault: { live: 7, notLive: 0, missing: 0 },
      company: { live: 5, notLive: 1, missing: 1 },
      representative: { live: 6, notLive: 0, missing: 1 },
      branch: { live: 6, missing: 1 },
      // The two on the first cell and the one on the second; the July drawer's number is not today's.
      sameDrawerToday: 3,
      sameDrawerKeyOutToday: 1,
    });
  });

  it('finds what still names an old drawer under any field name, inside lists too', () => {
    expect(report.pointingAt).toEqual({
      drawers: {
        'gold_bars.currentDrawer': 1,
        'gold_bars.history.toDrawer': 2,
        'gold_key_handovers.drawer': 7,
      },
      keys: {},
    });
  });

  it('says which gold collections hold rows from before ECMS, and their undeclared fields', () => {
    expect(report.collections['gold_drawers']).toEqual({
      rows: 12 + 49,
      fromBeforeEcms: 49,
      undeclaredFields: { branch: 49, vault: 49 },
    });
    expect(report.collections['gold_bars']).toEqual({
      rows: 1,
      fromBeforeEcms: 1,
      undeclaredFields: { currentDrawer: 1 },
    });
    expect(report.collections['gold_companies']).toMatchObject({ rows: 2, fromBeforeEcms: 0 });
    expect(report.collections).not.toHaveProperty('gold_transfers');
  });

  it('writes one fact a line, at info, with no value in any of them — and changes nothing', async () => {
    const before = await everything();
    const lines = await written();
    expect(await everything()).toBe(before);
    expect(lines.map((line) => line.level)).toEqual(lines.map(() => 'info'));
    expect(
      lines.map((line) => line.msg.replace(/^gold legacy: |; nothing was changed$/g, '')),
    ).toEqual([
      ...Array.from({ length: 5 }, () => 'old drawers, by the vault they name'),
      ...Array.from({ length: 3 }, () => 'a vault of today'),
      'old keys',
      'fields holding an old drawer’s or key’s id',
      'gold collections',
      'done',
    ]);
    expect(lines.at(-1)?.fields).toEqual({
      drawers: 49,
      vaultsNamed: 5,
      branch: { live: 35, missing: 14 },
      vaultsToday: 3,
      keys: 9,
      keysOut: 7,
    });
    expect(JSON.stringify(lines)).not.toContain('SYN');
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
