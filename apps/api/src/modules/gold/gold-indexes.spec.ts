// The gold vault's three custody indexes, at the level that needs no database.
//
// `gold_drawers.ux_vault_cell` / `ux_vault_number` — a cell, and a printed number, once per vault —
// and `gold_key_handovers.ux_drawer_active_key` — one key out per drawer. Until 2026-12-13 they were
// `ux_cell`, `ux_number` and `ux_active_key_per_drawer`, over every row, and production's deploy
// step refused all three on every deploy: a unique index takes a missing reference for null, so
// every drawer in no vault, and every live key on no drawer, was held to the rule as one shared
// null. Pinned here: keys, uniqueness, the partial filter (the reference must be an ObjectId, and
// nothing else is filtered out), the names (the deploy step builds by name, which is why they are
// new ones), and that what reaches `createIndex` is still an ObjectId. That they build over rows
// shaped like production's, that they hold for live rows, and that the reads use them, is proven on
// a real mongod in tests/integration/gold-drawer-key-indexes.spec.ts.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { indexBuildPlan, indexNameOf } from '../../shared/base/index-plan';
import { NOT_AN_ID, integrityLines, type GoldIntegrityReport } from './gold-integrity';
import { GoldKeyHandoverModel } from './keys/key-handover.model';
import { anObjectId } from './shared/reference-filter';
import { GoldDrawerModel } from './vaults/drawer.model';

type IndexSpec = [Record<string, unknown>, Record<string, unknown> | undefined];

const declared = (model: { schema: { indexes: () => unknown } }): IndexSpec[] =>
  model.schema.indexes() as IndexSpec[];
const byName = (model: { schema: { indexes: () => unknown } }, name: string) =>
  declared(model).find(([, options]) => options?.name === name);

/** The value a `$gte` reference filter compares against, as hex — or null when it is not one. */
const lowerBound = (filter: unknown, field: string): string | null => {
  const clause = (filter as Record<string, { $gte?: unknown } | undefined> | undefined)?.[field];
  return clause?.$gte instanceof Types.ObjectId ? clause.$gte.toHexString() : null;
};

/** Every operator a filter uses, at any depth. */
const operatorsIn = (filter: unknown): string[] => {
  if (filter === null || typeof filter !== 'object' || filter instanceof Types.ObjectId) return [];
  return Object.entries(filter as Record<string, unknown>).flatMap(([key, value]) => [
    ...(key.startsWith('$') ? [key] : []),
    ...operatorsIn(value),
  ]);
};

const SMALLEST = '000000000000000000000000';

describe('anObjectId — «points at something»', () => {
  it('is $gte the smallest ObjectId, which every ObjectId and nothing else satisfies', () => {
    expect(lowerBound({ ref: anObjectId() }, 'ref')).toBe(SMALLEST);
  });

  it('is a fresh object each call, so no declaration shares another one', () => {
    expect(anObjectId()).not.toBe(anObjectId());
    expect(anObjectId().$gte).not.toBe(anObjectId().$gte);
  });
});

describe('gold_drawers — a cell, and a number, once per vault', () => {
  it('ux_vault_cell is unique on the vault and the cell', () => {
    const [fields, options] = byName(GoldDrawerModel, 'ux_vault_cell') ?? [];
    expect(fields).toEqual({ vaultId: 1, row: 1, col: 1 });
    expect(options?.unique).toBe(true);
  });

  it('ux_vault_number is unique on the vault and the number, in the board read order', () => {
    const [fields, options] = byName(GoldDrawerModel, 'ux_vault_number') ?? [];
    expect(fields).toEqual({ vaultId: 1, number: 1 });
    expect(options?.unique).toBe(true);
  });

  it('both cover exactly the drawers in a vault — and filter out nothing else, isDeleted included', () => {
    for (const name of ['ux_vault_cell', 'ux_vault_number']) {
      const [, options] = byName(GoldDrawerModel, name) ?? [];
      const filter = options?.partialFilterExpression as Record<string, unknown> | undefined;
      expect(Object.keys(filter ?? {}), name).toEqual(['vaultId']);
      expect(lowerBound(filter, 'vaultId'), name).toBe(SMALLEST);
      expect(operatorsIn(filter), name).toEqual(['$gte']);
    }
  });

  it('declares nothing under the old names, which the deploy step would compare as drift', () => {
    const names = declared(GoldDrawerModel).map(([, options]) => options?.name);
    expect(names).not.toContain('ux_cell');
    expect(names).not.toContain('ux_number');
  });
});

describe('gold_key_handovers — one key out per drawer', () => {
  it('ux_drawer_active_key is unique on the drawer', () => {
    const [fields, options] = byName(GoldKeyHandoverModel, 'ux_drawer_active_key') ?? [];
    expect(fields).toEqual({ drawerId: 1 });
    expect(options?.unique).toBe(true);
  });

  it('covers the live, un-returned keys that name a drawer — what findActiveForDrawer reads', () => {
    const [, options] = byName(GoldKeyHandoverModel, 'ux_drawer_active_key') ?? [];
    const filter = options?.partialFilterExpression as Record<string, unknown> | undefined;
    expect(Object.keys(filter ?? {}).sort()).toEqual(['drawerId', 'isDeleted', 'status']);
    expect(filter?.['isDeleted']).toBe(false);
    expect(filter?.['status']).toBe('active');
    expect(lowerBound(filter, 'drawerId')).toBe(SMALLEST);
    expect(operatorsIn(filter)).toEqual(['$gte']);
  });

  it('declares nothing under the old name', () => {
    const names = declared(GoldKeyHandoverModel).map(([, options]) => options?.name);
    expect(names).not.toContain('ux_active_key_per_drawer');
  });
});

describe('what reaches createIndex', () => {
  it('still carries an ObjectId — not a copy that lost its type on the way', () => {
    const plans = [
      ...indexBuildPlan(declared(GoldDrawerModel)),
      ...indexBuildPlan(declared(GoldKeyHandoverModel)),
    ];
    const bounds = Object.fromEntries(
      plans
        .filter((plan) => plan.options['partialFilterExpression'] !== undefined)
        .map((plan) => {
          const filter = plan.options['partialFilterExpression'];
          return [
            indexNameOf(plan),
            lowerBound(filter, 'vaultId') ?? lowerBound(filter, 'drawerId'),
          ];
        }),
    );
    expect(bounds).toEqual({
      ux_vault_cell: SMALLEST,
      ux_vault_number: SMALLEST,
      ux_drawer_active_key: SMALLEST,
    });
  });
});

describe('the boot report’s log lines', () => {
  const clean = (): GoldIntegrityReport => ({
    indexes: { ux_vault_cell: true, ux_vault_number: true, ux_drawer_active_key: true },
    drawers: {
      total: 12,
      withNoObjectIdVault: {
        rows: 0,
        referenceTypes: {},
        created: [],
        undeclaredFields: {},
        references: { barsInside: 0, barPlacements: 0, keysOut: 0, receivingLines: 0, byString: 0 },
      },
      inAVaultNoScreenShows: { rows: 0, vaultsMissing: 0, vaultsNotLive: 0 },
      sharingACell: { groups: 0, examples: [] },
      sharingANumber: { groups: 0, examples: [] },
      sharingACellByString: { groups: 0, examples: [] },
      sharingANumberByString: { groups: 0, examples: [] },
    },
    keys: {
      out: 1,
      withNoObjectIdDrawer: { rows: 0, referenceTypes: {}, created: [], undeclaredFields: {} },
      onADrawerThatIsGone: { rows: 0, sample: [] },
      sharingADrawer: { groups: 0, examples: [] },
      sharingADrawerByString: { groups: 0, examples: [] },
    },
  });

  const drawerRow = () => ({
    id: new Types.ObjectId().toHexString(),
    createdAt: null,
    barsInside: 0,
    barPlacements: 0,
    keysOut: 0,
    receivingLines: 0,
    byString: 0,
  });

  it('says one thing about a clean database: done, with nothing found', () => {
    const lines = integrityLines(clean());
    expect(lines).toHaveLength(1);
    expect(lines[0]?.level).toBe('info');
    expect(lines[0]?.msg).toBe('gold integrity: done');
    expect(lines[0]?.fields).toMatchObject({ findings: 0, drawers: 12, keysOut: 1 });
  });

  it('warns once per finding, each saying nothing was changed, then sums up', () => {
    const report = clean();
    report.drawers.withNoObjectIdVault.rows = 30;
    report.drawers.withNoObjectIdVault.referenceTypes = { missing: 30 };
    report.keys.withNoObjectIdDrawer.rows = 6;
    report.keys.withNoObjectIdDrawer.referenceTypes = { missing: 6 };
    report.drawers.sharingACell = {
      groups: 1,
      examples: [
        { in: new Types.ObjectId().toHexString(), rows: 2, byString: 0, sample: [drawerRow()] },
      ],
    };
    const lines = integrityLines(report);
    expect(lines.map((line) => line.level)).toEqual(['warn', 'warn', 'warn', 'info']);
    for (const line of lines.slice(0, -1)) expect(line.msg).toMatch(/nothing was changed$/);
    expect(lines[0]?.msg).toContain('drawers with no ObjectId vault reference');
    expect(lines[1]?.msg).toContain('ux_vault_cell cannot be built');
    expect(lines[2]?.msg).toContain('keys out with no ObjectId drawer reference');
    expect(lines.at(-1)?.fields).toMatchObject({ findings: 3 });
  });

  it('says it apart when a reference is a string that names a stored row — the index builds over those', () => {
    const report = clean();
    const vault = new Types.ObjectId().toHexString();
    const drawer = new Types.ObjectId().toHexString();
    report.drawers.withNoObjectIdVault.rows = 5;
    report.drawers.withNoObjectIdVault.referenceTypes = { string: 5 };
    report.drawers.withNoObjectIdVault.strings = {
      rows: 5,
      values: 1,
      idShaped: 1,
      naming: { values: 1, rows: 5, ids: [vault] },
    };
    report.drawers.sharingACellByString = {
      groups: 1,
      examples: [{ in: vault, rows: 5, byString: 5, sample: [drawerRow()] }],
    };
    report.drawers.sharingANumberByString = {
      groups: 1,
      examples: [{ in: vault, rows: 2, byString: 2, sample: [drawerRow()] }],
    };
    report.keys.withNoObjectIdDrawer.rows = 2;
    report.keys.withNoObjectIdDrawer.referenceTypes = { string: 2 };
    report.keys.withNoObjectIdDrawer.strings = {
      rows: 2,
      values: 1,
      idShaped: 1,
      naming: { values: 1, rows: 2, ids: [drawer] },
    };
    report.keys.sharingADrawerByString = {
      groups: 1,
      examples: [{ in: drawer, rows: 2, byString: 2, sample: [] }],
    };
    const messages = integrityLines(report).map((line) => line.msg);
    expect(messages).toEqual([
      expect.stringContaining('drawers with no ObjectId vault reference'),
      expect.stringContaining('drawers naming a stored vault by its id as a string'),
      expect.stringContaining('ux_vault_cell does not cover them and builds over them'),
      expect.stringContaining('ux_vault_number does not cover them and builds over them'),
      expect.stringContaining('keys out with no ObjectId drawer reference'),
      expect.stringContaining('keys out naming a stored drawer by its id as a string'),
      expect.stringContaining('ux_drawer_active_key does not cover them and builds over them'),
      'gold integrity: done',
    ]);
    // None of them claims the index is refused: it is not, and that is why they are said at all.
    expect(messages.filter((msg) => msg.includes('cannot be built'))).toEqual([]);
  });

  it('a string reference that is not an id is counted, never shown', () => {
    const report = clean();
    report.drawers.withNoObjectIdVault.rows = 3;
    report.drawers.withNoObjectIdVault.referenceTypes = { string: 3 };
    report.drawers.withNoObjectIdVault.strings = {
      rows: 3,
      values: 2,
      idShaped: 0,
      naming: { values: 0, rows: 0, ids: [] },
    };
    report.drawers.sharingACellByString = {
      groups: 1,
      examples: [{ in: NOT_AN_ID, rows: 2, byString: 2, sample: [drawerRow()] }],
    };
    const messages = integrityLines(report).map((line) => line.msg);
    // No «naming a stored vault» line: nothing does.
    expect(messages.filter((msg) => msg.includes('naming a stored vault'))).toEqual([]);
    expect(messages).toHaveLength(3);
  });
});
