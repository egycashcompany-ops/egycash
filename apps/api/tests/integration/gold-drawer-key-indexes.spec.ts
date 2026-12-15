// The gold vault's three custody indexes, against rows shaped like production's, on a real mongod —
// the default 7.0 and production's major with MONGOMS_VERSION=8.0.4.
//
// WHAT PRODUCTION LOGGED (db:sync-indexes, apply, 2026-12-13, and every deploy before it):
//   · gold_drawers.ux_cell {vaultId,row,col}: 5 groups (the step names at most 5), each listing 5
//     ids (at most 5): three minted 2026-06-24 07:48:43, one 2026-07-07 07:40:36, one 07:42:15;
//   · gold_drawers.ux_number {vaultId,number}: 5 groups, each exactly 2 ids, one of 06-24 and one
//     of 07-07;
//   · gold_key_handovers.ux_active_key_per_drawer: 1 group, ids all of 2026-06-24 07:48:43.
//
// THE SHAPE THAT REPRODUCES IT, built here with synthetic ids minted in those same three seconds:
// three vault grids loaded in one second on 06-24 with numbering continued across vaults, two of
// them laid out again on 07-07 99 seconds apart while the first rows stayed — and none of the rows
// carrying a `vaultId`, live keys of the same second carrying no `drawerId`. A unique index takes a
// missing reference for null, so every cell is shared by five rows (3 + 1 + 1) and every number of
// the two re-laid vaults by two. Nothing else that was tried reproduces it: with real `vaultId`s, a
// cell would hold two rows, not five, and three rows of ONE load in one cell is a layout the
// numbering engine cannot produce. It is still an inference from ids in a log; the boot report
// (gold-integrity.ts) is what will show the real rows. Phase 2 covers a real duplicate inside a
// vault; phase 2b the reading the log cannot rule out — rows sharing ONE string value as their
// `vaultId` (and keys their `drawerId`), which the old indexes refuse exactly as above, the new ones
// build over, and only the boot report still names.
//
// No ECMS code wrote those rows (they predate the module), and the reference field names on them
// here (`vault`, `drawer`) are this spec's choice — nobody here has seen the real ones.
//
// Every id, label, code and serial is synthetic (`SYN-`).
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose, { Schema, Types, type Model } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { logger } from '../../src/infrastructure/logging/logger';
import { type ScopeSelector } from '../../src/shared/types';
import { ConflictError } from '../../src/shared/errors';
import { syncDeclaredIndexes, type IndexSyncReport } from '../../src/shared/base/index-sync';
import { GoldDrawerModel } from '../../src/modules/gold/vaults/drawer.model';
import { GoldVaultModel } from '../../src/modules/gold/vaults/vault.model';
import { goldDrawerRepository } from '../../src/modules/gold/vaults/drawer.repository';
import { goldVaultService } from '../../src/modules/gold/vaults/vault.service';
import { GoldKeyHandoverModel } from '../../src/modules/gold/keys/key-handover.model';
import { goldKeyHandoverRepository } from '../../src/modules/gold/keys/key-handover.repository';
import { goldKeyHandoverService } from '../../src/modules/gold/keys/key-handover.service';
import { GoldBarModel } from '../../src/modules/gold/bars/bar.model';
import { GoldReceivingReceiptModel } from '../../src/modules/gold/receiving/receiving-receipt.model';
import { goldIntegrityReport, runGoldIntegrityReport } from '../../src/modules/gold/gold-integrity';
import {
  commandsOn,
  explainAggregate,
  explainFind,
  type SentCommand,
} from './helpers/explain-plan';

let replSet: MongoMemoryReplSet | null = null;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-gold-indexes-test-${String(Date.now())}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

// ── ids minted in a given second ─────────────────────────────────────────────────────────────────

const JUNE_24 = '2026-06-24T07:48:43.000Z';
const JULY_7_FIRST = '2026-07-07T07:40:36.000Z';
const JULY_7_SECOND = '2026-07-07T07:42:15.000Z';

let minted = 0;
/** An ObjectId minted in `second` — the timestamp half from the second, the rest a counter. */
const idAt = (second: string): Types.ObjectId => {
  minted += 1;
  const time = Math.floor(Date.parse(second) / 1000)
    .toString(16)
    .padStart(8, '0');
  return new Types.ObjectId(`${time}${minted.toString(16).padStart(16, '0')}`);
};
const secondOf = (id: string): string => new Types.ObjectId(id).getTimestamp().toISOString();

// ── production's shape ───────────────────────────────────────────────────────────────────────────

const ROWS = 3;
const COLS = 4;
const PER_VAULT = ROWS * COLS;
/** The source system's three vaults, numbered on from one another (1–12, 13–24, 25–36). */
const SOURCE_VAULTS = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];

/** One source vault's grid, as rows that reached `gold_drawers` without a `vaultId`. */
const sourceGrid = (second: string, vault: number) =>
  Array.from({ length: PER_VAULT }, (_unused, i) => ({
    _id: idAt(second),
    vault: SOURCE_VAULTS[vault],
    row: Math.floor(i / COLS) + 1,
    col: (i % COLS) + 1,
    number: vault * PER_VAULT + i + 1,
    label: `SYN-${String(vault)}-${String(i + 1)}`,
    status: 'empty',
    barsCount: 0,
    totalWeight: 0,
    weightLimit: 0,
    isDeleted: false,
  }));

/** Live keys of the 06-24 load, naming no drawer ECMS reads; and two returned ones. */
const sourceKeys = () =>
  Array.from({ length: 8 }, (_unused, i) => ({
    _id: idAt(JUNE_24),
    drawer: new Types.ObjectId(),
    status: i < 6 ? 'active' : 'returned',
    isDeleted: false,
  }));

/** What the deploy step's old declarations were, kept only to show they are refused here as there. */
const asDeclaredUntil20261213 = (
  name: string,
  collection: string,
  indexes: [Record<string, 1>, Record<string, unknown>][],
): Model<never> => {
  const schema = new Schema({}, { strict: false, autoIndex: false, autoCreate: false });
  for (const [keys, options] of indexes) schema.index(keys, options);
  return mongoose.model(name, schema, collection) as unknown as Model<never>;
};

const models = (...list: unknown[]): Model<never>[] => list as Model<never>[];

const missingByName = (report: IndexSyncReport) =>
  new Map(report.missing.map((m) => [`${m.collection}.${m.index}`, m]));

const ORG: ScopeSelector = {
  scope: 'organization',
  userId: String(new Types.ObjectId()),
  branchId: null,
  departmentId: null,
  sectionId: null,
};
const BY = String(new Types.ObjectId());

const layout = (
  rows: number,
  cols: number,
  orientation: 'horizontal' | 'vertical' = 'horizontal',
) => ({
  rows,
  cols,
  orientation,
  horizontalDirection: 'ltr' as const,
  verticalDirection: 'ttb' as const,
  startNumber: 1,
  drawerWeightLimit: 0,
});

let vaultSeq = 0;
/** A real ECMS vault with a laid-out grid, through the service — the write path production uses. */
const mkVault = async (rows: number, cols: number): Promise<string> => {
  vaultSeq += 1;
  const vault = await GoldVaultModel.create({
    name: `SYN vault ${String(vaultSeq)}`,
    code: `SYN-V${String(vaultSeq)}`,
    status: 'active',
    order: vaultSeq,
  });
  const id = String(vault._id);
  await goldVaultService.generateLayout(id, layout(rows, cols), BY, ORG);
  return id;
};

/** Everything the gold collections hold, in a fixed order — to prove a step changed nothing. */
const everything = async (): Promise<string> => {
  const out: Record<string, unknown[]> = {};
  for (const model of [
    GoldDrawerModel,
    GoldKeyHandoverModel,
    GoldBarModel,
    GoldReceivingReceiptModel,
    GoldVaultModel,
  ] as unknown as Model<never>[]) {
    out[model.collection.collectionName] = await model.collection
      .find({})
      .sort({ _id: 1 })
      .toArray();
  }
  return JSON.stringify(out);
};

const custodyModels = () => models(GoldDrawerModel, GoldKeyHandoverModel);

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  // Outside production `autoIndex` builds the declared indexes as the models initialise. Wait for
  // that, then take the custody ones away: production has never had them, and every phase below
  // starts from production's state.
  await Promise.all([GoldDrawerModel.init(), GoldKeyHandoverModel.init()]);
  await GoldDrawerModel.collection.dropIndexes();
  await GoldKeyHandoverModel.collection.dropIndexes();

  await GoldDrawerModel.collection.insertMany([
    ...sourceGrid(JUNE_24, 0),
    ...sourceGrid(JUNE_24, 1),
    ...sourceGrid(JUNE_24, 2),
    ...sourceGrid(JULY_7_FIRST, 0),
    ...sourceGrid(JULY_7_SECOND, 1),
  ] as never[]);
  await GoldKeyHandoverModel.collection.insertMany(sourceKeys() as never[]);
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('phase 1 — production as it is', () => {
  it('mints the synthetic ids in production’s own three seconds', () => {
    expect(idAt(JUNE_24).toHexString().slice(0, 8)).toBe('6a3b8bdb');
    expect(idAt(JULY_7_FIRST).toHexString().slice(0, 8)).toBe('6a4cad74');
    expect(idAt(JULY_7_SECOND).toHexString().slice(0, 8)).toBe('6a4cadd7');
  });

  it('refuses the old declarations exactly as production’s deploy step logged it', async () => {
    const oldDrawers = asDeclaredUntil20261213('GoldDrawerUntil20261213', 'gold_drawers', [
      [
        { vaultId: 1, row: 1, col: 1 },
        { unique: true, name: 'ux_cell' },
      ],
      [
        { vaultId: 1, number: 1 },
        { unique: true, name: 'ux_number' },
      ],
    ]);
    const oldKeys = asDeclaredUntil20261213('GoldKeyHandoverUntil20261213', 'gold_key_handovers', [
      [
        { drawerId: 1 },
        {
          unique: true,
          name: 'ux_active_key_per_drawer',
          partialFilterExpression: { isDeleted: false, status: 'active' },
        },
      ],
    ]);
    try {
      const report = await syncDeclaredIndexes('apply', [oldDrawers, oldKeys]);
      expect(report.built).toEqual([]);
      expect(report.failed).toEqual([]);
      const missing = missingByName(report);

      const cell = missing.get('gold_drawers.ux_cell');
      expect(cell?.duplicateGroups).toBe(5);
      for (const group of cell?.duplicateExampleIds ?? []) {
        expect(group.map(secondOf).sort()).toEqual(
          [JUNE_24, JUNE_24, JUNE_24, JULY_7_FIRST, JULY_7_SECOND].sort(),
        );
      }

      const number = missing.get('gold_drawers.ux_number');
      expect(number?.duplicateGroups).toBe(5);
      for (const group of number?.duplicateExampleIds ?? []) {
        expect(group).toHaveLength(2);
        const [first, second] = group.map(secondOf).sort();
        expect(first).toBe(JUNE_24);
        expect([JULY_7_FIRST, JULY_7_SECOND]).toContain(second);
      }

      const key = missing.get('gold_key_handovers.ux_active_key_per_drawer');
      expect(key?.duplicateGroups).toBe(1);
      expect(key?.duplicateExampleIds?.[0]).toHaveLength(5);
      expect(new Set(key?.duplicateExampleIds?.[0]?.map(secondOf))).toEqual(new Set([JUNE_24]));
    } finally {
      mongoose.deleteModel('GoldDrawerUntil20261213');
      mongoose.deleteModel('GoldKeyHandoverUntil20261213');
    }
  });

  it('reports those rows as outside every rule, by creation second, and finds nothing breaking one', async () => {
    const report = await goldIntegrityReport();
    expect(report.indexes).toEqual({
      ux_vault_cell: false,
      ux_vault_number: false,
      ux_drawer_active_key: false,
    });
    expect(report.drawers.total).toBe(5 * PER_VAULT);
    expect(report.drawers.withNoObjectIdVault).toEqual({
      rows: 5 * PER_VAULT,
      referenceTypes: { missing: 5 * PER_VAULT },
      created: [
        { second: JUNE_24, rows: 3 * PER_VAULT },
        { second: JULY_7_FIRST, rows: PER_VAULT },
        { second: JULY_7_SECOND, rows: PER_VAULT },
      ],
      undeclaredFields: { vault: 5 * PER_VAULT },
      references: { barsInside: 0, barPlacements: 0, keysOut: 0, receivingLines: 0, byString: 0 },
    });
    expect(report.keys.out).toBe(6);
    expect(report.keys.withNoObjectIdDrawer).toEqual({
      rows: 6,
      referenceTypes: { missing: 6 },
      created: [{ second: JUNE_24, rows: 6 }],
      undeclaredFields: { drawer: 6 },
    });
    // What would keep the NEW definitions from building: nothing. And no group they would build
    // over unseen.
    expect(report.drawers.sharingACell.groups).toBe(0);
    expect(report.drawers.sharingANumber.groups).toBe(0);
    expect(report.keys.sharingADrawer.groups).toBe(0);
    expect(report.drawers.sharingACellByString.groups).toBe(0);
    expect(report.drawers.sharingANumberByString.groups).toBe(0);
    expect(report.keys.sharingADrawerByString.groups).toBe(0);
    // No value of any row: no label, no cell, no number.
    expect(JSON.stringify(report)).not.toContain('SYN');
  });
});

describe('phase 2 — if production holds a real duplicate inside a vault instead', () => {
  let vaultId = '';
  let original = '';
  const twin = idAt(JULY_7_FIRST);
  const twinBar = new Types.ObjectId();
  const twinReceipt = new Types.ObjectId();
  const twinKeys = [new Types.ObjectId(), new Types.ObjectId()];

  beforeAll(async () => {
    vaultId = await mkVault(2, 2);
    const [first] = await goldDrawerRepository.findForVault(vaultId);
    original = String(first?._id);
    // A second drawer in drawer 1's cell, under its number — holding a bar, named on a receipt, and
    // with two keys out. Written straight in, as a copy would: no index exists to refuse it.
    await GoldDrawerModel.collection.insertOne({
      _id: twin,
      vaultId: new Types.ObjectId(vaultId),
      row: first?.row,
      col: first?.col,
      number: first?.number,
      label: 'SYN-TWIN',
      status: 'occupied',
      barsCount: 1,
      totalWeight: 1,
      weightLimit: 0,
      isDeleted: false,
    } as never);
    await GoldBarModel.collection.insertOne({
      _id: twinBar,
      serialNumber: 'SYN-BAR-1',
      currentVaultId: new Types.ObjectId(vaultId),
      currentDrawerId: twin,
      status: 'in_vault',
      isDeleted: false,
      history: [{ toDrawerId: twin, fromDrawerId: null }],
    } as never);
    await GoldReceivingReceiptModel.collection.insertOne({
      _id: twinReceipt,
      lines: [{ drawerId: twin }],
      isDeleted: false,
    } as never);
    await GoldKeyHandoverModel.collection.insertMany(
      twinKeys.map((_id) => ({
        _id,
        drawerId: twin,
        status: 'active',
        isDeleted: false,
      })) as never[],
    );
  });

  it('names each group with its vault, its size, and what points at every row', async () => {
    const report = await goldIntegrityReport();
    expect(report.drawers.sharingACell.groups).toBe(1);
    expect(report.drawers.sharingANumber.groups).toBe(1);
    const [group] = report.drawers.sharingACell.examples;
    expect(group?.in).toBe(vaultId);
    expect(group?.rows).toBe(2);
    expect(group?.byString).toBe(0);
    // Oldest id first: the twin carries a 07-07 id, the drawer ECMS laid out today a newer one.
    expect(group?.sample).toEqual([
      {
        id: twin.toHexString(),
        createdAt: JULY_7_FIRST,
        barsInside: 1,
        barPlacements: 1,
        keysOut: 2,
        receivingLines: 1,
        byString: 0,
      },
      expect.objectContaining({ id: original, barsInside: 0, keysOut: 0, receivingLines: 0 }),
    ]);
    expect(report.keys.sharingADrawer.groups).toBe(1);
    expect(report.keys.sharingADrawer.examples[0]?.in).toBe(twin.toHexString());
    expect(report.keys.sharingADrawer.examples[0]?.rows).toBe(2);
    // Refused by the index, so not among the groups it builds over.
    expect(report.drawers.sharingACellByString.groups).toBe(0);
    expect(report.keys.sharingADrawerByString.groups).toBe(0);
  });

  it('keeps the new definitions from building, and changes nothing — the report neither', async () => {
    const before = await everything();
    await goldIntegrityReport();
    const report = await syncDeclaredIndexes('apply', custodyModels());
    expect(report.built).not.toContain('gold_drawers.ux_vault_cell');
    expect(report.built).not.toContain('gold_drawers.ux_vault_number');
    expect(report.built).not.toContain('gold_key_handovers.ux_drawer_active_key');
    const missing = missingByName(report);
    expect(missing.get('gold_drawers.ux_vault_cell')?.duplicateExampleIds).toEqual([
      [original, twin.toHexString()],
    ]);
    expect(missing.get('gold_drawers.ux_vault_number')?.duplicateGroups).toBe(1);
    expect(missing.get('gold_key_handovers.ux_drawer_active_key')?.duplicateExampleIds).toEqual([
      twinKeys.map(String),
    ]);
    expect(await everything()).toBe(before);
  });

  afterAll(async () => {
    // The test's own fixture goes, so phase 3 starts from production's shape again.
    await GoldKeyHandoverModel.collection.deleteMany({ _id: { $in: twinKeys } });
    await GoldReceivingReceiptModel.collection.deleteOne({ _id: twinReceipt });
    await GoldBarModel.collection.deleteOne({ _id: twinBar });
    await GoldDrawerModel.collection.deleteOne({ _id: twin });
  });
});

describe('phase 2b — if the rows name their vault, and their drawer, by a string id instead', () => {
  // The other reading of production's log. A unique index groups equal values of any type, so rows
  // sharing ONE string `vaultId` (the vault's id written as 24 hex digits) collide on the old
  // definitions exactly as rows with none do. The new ones cover an ObjectId only, so they build
  // over both — and from then on only the boot report can say which it was. Here: two drawers in a
  // real vault's first cell, under its number, naming the vault by a string; a bar inside the first
  // of them, its history, a receiving line and two live keys all naming it by a string too; and one
  // drawer whose `vaultId` is a string that is no id at all, which must be counted and never shown.
  let vaultId = '';
  let laidOut = '';
  const twins = [idAt(JUNE_24), idAt(JUNE_24)];
  const notAnId = idAt(JUNE_24);
  const bar = new Types.ObjectId();
  const receipt = new Types.ObjectId();
  const keys = [new Types.ObjectId(), new Types.ObjectId()];
  let before = '';

  beforeAll(async () => {
    vaultId = await mkVault(2, 2);
    const [first] = await goldDrawerRepository.findForVault(vaultId);
    laidOut = String(first?._id);
    const drawer = (_id: Types.ObjectId, vault: string) => ({
      _id,
      vaultId: vault,
      row: first?.row,
      col: first?.col,
      number: first?.number,
      label: 'SYN-STRING',
      status: 'occupied',
      barsCount: 0,
      totalWeight: 0,
      weightLimit: 0,
      isDeleted: false,
    });
    await GoldDrawerModel.collection.insertMany([
      ...twins.map((_id) => drawer(_id, vaultId)),
      drawer(notAnId, 'SYN-VAULT-NAME'),
    ] as never[]);
    const twin = twins[0]?.toHexString() ?? '';
    await GoldBarModel.collection.insertOne({
      _id: bar,
      serialNumber: 'SYN-BAR-2',
      currentDrawerId: twin,
      status: 'in_vault',
      isDeleted: false,
      history: [{ toDrawerId: twin, fromDrawerId: null }],
    } as never);
    await GoldReceivingReceiptModel.collection.insertOne({
      _id: receipt,
      lines: [{ drawerId: twin }],
      isDeleted: false,
    } as never);
    await GoldKeyHandoverModel.collection.insertMany(
      keys.map((_id) => ({ _id, drawerId: twin, status: 'active', isDeleted: false })) as never[],
    );
    before = await everything();
  });

  it('is refused by the old declarations, as production logged — and built by the new ones', async () => {
    // The old declarations over these rows alone (a copy: the deploy step names at most five groups,
    // and production's shape already fills them): one string value shared is one key to them.
    const probe = 'gold_drawers_string_probe';
    const copy = mongoose.connection.db?.collection(probe);
    await copy?.insertMany(
      await GoldDrawerModel.collection
        .find({ _id: { $in: [...twins, new Types.ObjectId(laidOut)] } })
        .toArray(),
    );
    const oldDrawers = asDeclaredUntil20261213('GoldDrawerStringProbe', probe, [
      [
        { vaultId: 1, row: 1, col: 1 },
        { unique: true, name: 'ux_cell' },
      ],
      [
        { vaultId: 1, number: 1 },
        { unique: true, name: 'ux_number' },
      ],
    ]);
    try {
      const old = missingByName(await syncDeclaredIndexes('report', [oldDrawers]));
      // The two rows naming the vault by one string — not the drawer that holds it as an ObjectId,
      // which no unique index takes for the same value.
      const pair = [twins.map((id) => id.toHexString())];
      expect(old.get(`${probe}.ux_cell`)?.duplicateExampleIds).toEqual(pair);
      expect(old.get(`${probe}.ux_number`)?.duplicateExampleIds).toEqual(pair);
    } finally {
      mongoose.deleteModel('GoldDrawerStringProbe');
      await copy?.drop();
    }
    const report = await syncDeclaredIndexes('apply', custodyModels());
    expect(report.built).toEqual(
      expect.arrayContaining([
        'gold_drawers.ux_vault_cell',
        'gold_drawers.ux_vault_number',
        'gold_key_handovers.ux_drawer_active_key',
      ]),
    );
    expect(report.missing.filter((m) => m.duplicateGroups !== undefined)).toEqual([]);
  });

  it('still names them as duplicates inside the vault, with what points at them', async () => {
    const report = await goldIntegrityReport();
    expect(report.indexes).toEqual({
      ux_vault_cell: true,
      ux_vault_number: true,
      ux_drawer_active_key: true,
    });
    expect(report.drawers.sharingACell.groups).toBe(0);
    expect(report.drawers.sharingANumber.groups).toBe(0);
    const twinRow = {
      id: twins[0]?.toHexString(),
      createdAt: JUNE_24,
      barsInside: 1,
      barPlacements: 1,
      keysOut: 2,
      receivingLines: 1,
      byString: 5,
    };
    const nothing = { barsInside: 0, barPlacements: 0, keysOut: 0, receivingLines: 0, byString: 0 };
    for (const rule of [
      report.drawers.sharingACellByString,
      report.drawers.sharingANumberByString,
    ]) {
      expect(rule.groups).toBe(1);
      expect(rule.examples).toEqual([
        {
          in: vaultId,
          rows: 3,
          byString: 2,
          // Oldest id first: the two of 06-24, then the drawer ECMS laid out today.
          sample: [
            twinRow,
            { id: twins[1]?.toHexString(), createdAt: JUNE_24, ...nothing },
            expect.objectContaining({ id: laidOut, ...nothing }),
          ],
        },
      ]);
    }
    expect(report.drawers.withNoObjectIdVault).toMatchObject({
      rows: 5 * PER_VAULT + 3,
      referenceTypes: { missing: 5 * PER_VAULT, string: 3 },
      strings: {
        rows: 3,
        values: 2,
        idShaped: 1,
        naming: { values: 1, rows: 2, ids: [vaultId] },
      },
      references: { barsInside: 1, barPlacements: 1, keysOut: 2, receivingLines: 1, byString: 5 },
    });
    expect(report.keys.sharingADrawer.groups).toBe(0);
    expect(report.keys.sharingADrawerByString).toEqual({
      groups: 1,
      examples: [
        {
          in: twins[0]?.toHexString(),
          rows: 2,
          byString: 2,
          sample: keys.map((id) => ({ id: id.toHexString(), createdAt: secondOf(String(id)) })),
        },
      ],
    });
    expect(report.keys.withNoObjectIdDrawer).toMatchObject({
      rows: 8,
      referenceTypes: { missing: 6, string: 2 },
      strings: {
        rows: 2,
        values: 1,
        idShaped: 1,
        naming: { values: 1, rows: 2, ids: [twins[0]?.toHexString()] },
      },
    });
    // No value of any row — the string that is no id included.
    expect(JSON.stringify(report)).not.toContain('SYN');
  });

  it('logs each as what it is, and changes nothing', async () => {
    const warn = vi.spyOn(logger, 'warn');
    try {
      await runGoldIntegrityReport();
      const warnings = warn.mock.calls
        .map((call) => String(call[1]))
        .filter((m) => m.startsWith('gold integrity:'));
      expect(warnings).toEqual([
        expect.stringContaining('drawers with no ObjectId vault reference'),
        expect.stringContaining('drawers naming a stored vault by its id as a string'),
        expect.stringContaining('ux_vault_cell does not cover them and builds over them'),
        expect.stringContaining('ux_vault_number does not cover them and builds over them'),
        expect.stringContaining('keys out with no ObjectId drawer reference'),
        expect.stringContaining('keys out naming a stored drawer by its id as a string'),
        expect.stringContaining('ux_drawer_active_key does not cover them and builds over them'),
      ]);
      expect(warn.mock.calls.map((call) => JSON.stringify(call[0])).join('')).not.toContain('SYN');
    } finally {
      warn.mockRestore();
    }
    expect(await everything()).toBe(before);
  });

  afterAll(async () => {
    // The test's own fixture goes, and so do the indexes it let the deploy step build, so phase 3
    // starts from production's shape again.
    await GoldKeyHandoverModel.collection.deleteMany({ _id: { $in: keys } });
    await GoldReceivingReceiptModel.collection.deleteOne({ _id: receipt });
    await GoldBarModel.collection.deleteOne({ _id: bar });
    await GoldDrawerModel.collection.deleteMany({ _id: { $in: [...twins, notAnId] } });
    await GoldDrawerModel.collection.dropIndex('ux_vault_cell');
    await GoldDrawerModel.collection.dropIndex('ux_vault_number');
    await GoldKeyHandoverModel.collection.dropIndex('ux_drawer_active_key');
  });
});

describe('phase 3 — the new definitions over production’s shape', () => {
  it('builds all three over the rows in no vault and the keys on no drawer', async () => {
    const report = await syncDeclaredIndexes('apply', custodyModels());
    expect(report.built).toEqual(
      expect.arrayContaining([
        'gold_drawers.ux_vault_cell',
        'gold_drawers.ux_vault_number',
        'gold_key_handovers.ux_drawer_active_key',
      ]),
    );
    expect(report.failed).toEqual([]);
    expect(report.missing.filter((m) => m.duplicateGroups !== undefined)).toEqual([]);
    // Nothing was removed to get there.
    expect(await GoldDrawerModel.collection.countDocuments({ vaultId: { $exists: false } })).toBe(
      5 * PER_VAULT,
    );
  });

  it('reads back as declared on the next deploy — present, not drifted', async () => {
    const report = await syncDeclaredIndexes('apply', custodyModels());
    expect(report.missing).toEqual([]);
    expect(report.drifted).toEqual([]);
    expect(report.conflicts).toEqual([]);
  });

  it('builds beside the old names where a database already has them', async () => {
    // A database whose old indexes WERE built (clean data): the new ones coexist with them, and the
    // deploy step does not call either a conflict or drift.
    const scratch = mongoose.connection.db?.collection('gold_drawers_old_names_probe');
    await scratch?.createIndex({ vaultId: 1, row: 1, col: 1 }, { unique: true, name: 'ux_cell' });
    await scratch?.createIndex({ vaultId: 1, number: 1 }, { unique: true, name: 'ux_number' });
    for (const [keys, options] of GoldDrawerModel.schema.indexes()) {
      await scratch?.createIndex(keys as never, options as never);
    }
    const names = (await scratch?.listIndexes().toArray())?.map((index) => index['name']);
    expect(names).toEqual(
      expect.arrayContaining(['ux_cell', 'ux_number', 'ux_vault_cell', 'ux_vault_number']),
    );
    await scratch?.drop();
  });
});

describe('phase 4 — the rules hold for live rows, and the write paths live with them', () => {
  it('refuses a second drawer in a vault’s cell, or under its number — and only in that vault', async () => {
    const vaultId = await mkVault(2, 3);
    const drawers = await goldDrawerRepository.findForVault(vaultId);
    const [first] = drawers;
    const last = drawers.at(-1);
    const twin = {
      vaultId: new Types.ObjectId(vaultId),
      label: 'SYN-DUP',
      status: 'empty' as const,
    };
    await expect(
      GoldDrawerModel.create({ ...twin, row: first?.row as number, col: first?.col as number, number: 999 }),
    ).rejects.toMatchObject({ code: 11000 });
    await expect(
      GoldDrawerModel.create({ ...twin, row: 99, col: 99, number: first?.number as number }),
    ).rejects.toMatchObject({ code: 11000 });
    // Drawer 6's number, in a vault whose only drawer is number 1: another vault, another rule.
    const elsewhere = await mkVault(1, 1);
    await expect(
      GoldDrawerModel.create({
        ...twin,
        vaultId: new Types.ObjectId(elsewhere),
        row: 50,
        col: 50,
        number: last?.number as number,
      }),
    ).resolves.toBeDefined();
  });

  it('lets the layout be regenerated and reshaped in place under both rules', async () => {
    const vaultId = await mkVault(3, 4);
    await goldVaultService.generateLayout(vaultId, layout(3, 4), BY, ORG);
    // Same count and start, another shape: every drawer moves cell, none changes number.
    const before = await goldDrawerRepository.findForVault(vaultId);
    const reshaped = await goldVaultService.reshapeLayout(
      vaultId,
      layout(4, 3, 'vertical'),
      BY,
      ORG,
    );
    expect(reshaped.drawerCount).toBe(12);
    const after = await goldDrawerRepository.findForVault(vaultId);
    expect(after.map((d) => String(d._id))).toEqual(before.map((d) => String(d._id)));
    expect(new Set(after.map((d) => `${String(d.row)}:${String(d.col)}`)).size).toBe(12);
  });

  it('refuses a second key out on a drawer, a returned one aside', async () => {
    const vaultId = await mkVault(1, 2);
    const [drawer] = await goldDrawerRepository.findForVault(vaultId);
    const input = {
      companyId: String(new Types.ObjectId()),
      representativeId: String(new Types.ObjectId()),
      vaultId,
      drawerId: String(drawer?._id),
    };
    const first = await goldKeyHandoverService.create(input, BY);
    await expect(goldKeyHandoverService.create(input, BY)).rejects.toBeInstanceOf(ConflictError);
    await goldKeyHandoverService.returnKey(String(first._id), BY, ORG);
    await expect(goldKeyHandoverService.create(input, BY)).resolves.toBeDefined();
    await expect(
      GoldKeyHandoverModel.collection.insertOne({
        drawerId: drawer?._id,
        status: 'active',
        isDeleted: false,
      } as never),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it('answers two handovers of one drawer at the same moment with who holds the key', async () => {
    const vaultId = await mkVault(1, 1);
    const [drawer] = await goldDrawerRepository.findForVault(vaultId);
    const input = {
      companyId: String(new Types.ObjectId()),
      representativeId: String(new Types.ObjectId()),
      vaultId,
      drawerId: String(drawer?._id),
    };
    await goldKeyHandoverService.create(input, BY);
    // The race: the second handover's check ran before the first one's insert landed.
    const check = vi
      .spyOn(goldKeyHandoverRepository, 'findActiveForDrawer')
      .mockResolvedValueOnce(null);
    try {
      await expect(goldKeyHandoverService.create(input, BY)).rejects.toThrow(/مُسلّم بالفعل/);
    } finally {
      check.mockRestore();
    }
    expect(
      await GoldKeyHandoverModel.countDocuments({
        drawerId: drawer?._id as Types.ObjectId,
        status: 'active',
        isDeleted: false,
      }),
    ).toBe(1);
  });
});

describe('phase 4 — the reads use them (explain, executionStats)', () => {
  let boardVault = '';
  let keyedDrawer = '';

  beforeAll(async () => {
    boardVault = await mkVault(10, 20);
    await mkVault(10, 20);
    const [drawer] = await goldDrawerRepository.findForVault(boardVault);
    keyedDrawer = String(drawer?._id);
    await GoldKeyHandoverModel.collection.insertMany(
      Array.from({ length: 400 }, () => ({
        drawerId: new Types.ObjectId(),
        status: 'returned',
        isDeleted: false,
      })) as never[],
    );
    await goldKeyHandoverService.create(
      {
        companyId: String(new Types.ObjectId()),
        representativeId: String(new Types.ObjectId()),
        vaultId: boardVault,
        drawerId: keyedDrawer,
      },
      BY,
    );
  }, 120_000);

  it('reads the vault board in drawer order from ux_vault_number, with no sort in memory', async () => {
    const sent = await commandsOn('gold_drawers', async () => {
      expect(await goldDrawerRepository.findForVault(boardVault)).toHaveLength(200);
    });
    const finds = sent.filter((c) => c.commandName === 'find');
    expect(finds).toHaveLength(1);
    const plan = await explainFind(GoldDrawerModel.collection, finds[0] as SentCommand);
    expect(plan.indexes, plan.text).toEqual(['ux_vault_number']);
    expect(plan.sortsInMemory, plan.text).toBe(false);
    expect(plan.docsExamined, plan.text).toBe(200);
    expect(plan.returned, plan.text).toBe(200);
  });

  it('counts a vault’s drawers from an index', async () => {
    const sent = await commandsOn('gold_drawers', async () => {
      expect(await goldDrawerRepository.countForVault(boardVault)).toBe(200);
    });
    const aggregate = sent.find((c) => c.commandName === 'aggregate');
    const plan = await explainAggregate(GoldDrawerModel.collection, aggregate as SentCommand);
    expect(plan.stages, plan.text).not.toContain('COLLSCAN');
    expect(['ux_vault_cell', 'ux_vault_number']).toEqual(expect.arrayContaining(plan.indexes));
    expect(plan.indexes.length, plan.text).toBeGreaterThan(0);
  });

  it('checks «is this drawer’s key out?» through ux_drawer_active_key', async () => {
    const sent = await commandsOn('gold_key_handovers', async () => {
      expect(await goldKeyHandoverRepository.findActiveForDrawer(keyedDrawer)).not.toBeNull();
      expect(
        await goldKeyHandoverRepository.findActiveForDrawer(String(new Types.ObjectId())),
      ).toBeNull();
    });
    const finds = sent.filter((c) => c.commandName === 'find');
    expect(finds).toHaveLength(2);
    for (const find of finds) {
      const plan = await explainFind(GoldKeyHandoverModel.collection, find);
      expect(plan.indexes, plan.text).toEqual(['ux_drawer_active_key']);
      expect(plan.docsExamined, plan.text).toBeLessThanOrEqual(1);
    }
  });
});

describe('phase 5 — the boot report', () => {
  it('is read only, and says the same thing twice', async () => {
    const before = await everything();
    const first = await goldIntegrityReport();
    const second = await goldIntegrityReport();
    expect(second).toEqual(first);
    expect(await everything()).toBe(before);
    expect(first.indexes).toEqual({
      ux_vault_cell: true,
      ux_vault_number: true,
      ux_drawer_active_key: true,
    });
    // Production's rows are still there, still outside the rules, still named.
    expect(first.drawers.withNoObjectIdVault.rows).toBe(5 * PER_VAULT);
    expect(first.keys.withNoObjectIdDrawer.rows).toBe(6);
    expect(JSON.stringify(first)).not.toContain('SYN');
  });

  it('logs one warning per finding and a closing line, and never throws', async () => {
    const warn = vi.spyOn(logger, 'warn');
    const info = vi.spyOn(logger, 'info');
    try {
      await runGoldIntegrityReport();
      const warnings = warn.mock.calls.map((call) => String(call[1]));
      expect(warnings.filter((m) => m.startsWith('gold integrity:'))).toEqual([
        expect.stringContaining('drawers with no ObjectId vault reference'),
        expect.stringContaining('keys out with no ObjectId drawer reference'),
      ]);
      const done = info.mock.calls.find((call) => call[1] === 'gold integrity: done');
      expect(done?.[0]).toMatchObject({ findings: 2 });
    } finally {
      warn.mockRestore();
      info.mockRestore();
    }
  });
});
