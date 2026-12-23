// The rows the old gold system left in the gold collections, against today's vaults — read at every
// API boot while there are any, written to the log, and NOTHING ELSE: this file changes no document.
//
// WHY IT EXISTS (owner, 2026-12-23: «ابدأ فحص الخزنة»). The integrity report (gold-integrity.ts)
// settled what production's uncovered rows ARE: 250 drawers with no `vaultId` and 92 live keys with
// no `drawerId`, loaded on 2026-06-24, 2026-07-07 and 2026-07-09 from the standalone gold system
// under ITS field names — `vault`, `drawer`, `branch`, `company`, `representative`. No vault board
// shows them, and the Keys page counts all 92 as out. The owner has to choose between linking them
// to today's vaults and archiving them, and the choice turns on facts only the rows have:
//
//   · is the vault an old drawer names one of today's vaults, and does that vault already have its
//     own drawers? A cell or a number both hold is one `ux_vault_cell` / `ux_vault_number` would
//     refuse to link; a vault with none could take the old ones as they are;
//   · did the later loads lay the same cells out again? Only one row per cell can be linked;
//   · what does an old key name: an old drawer, one of today's, or nothing stored? Are its company
//     and its delegate still in ECMS? Does today's vault hold the same cell, with its key free?
//   · does anything stored — under ANY field name, the old system's included — still point at an old
//     drawer or key? (The integrity report can answer that for ECMS's own field names only.)
//
// It says nothing once no such row is left, and can then be deleted with its spec.
//
// NO VALUES, as in the integrity report: ids (a vault's), counts, creation times read from the ids,
// BSON type names, field names and collection names. Never a drawer number, a cell, a label, a
// weight, a name, or what a reference that is not shaped like an id says.
import { Types, type Model } from 'mongoose';
import { logger } from '../../infrastructure/logging/logger';
import { failureReason, type ReportLine } from '../../shared/base/index-sync';
import { GoldBarModel } from './bars/bar.model';
import { GoldCompanyModel } from './companies/company.model';
import { GoldDeliveryReceiptModel } from './delivery/delivery-receipt.model';
import { GoldFloorModel } from './floors/floor.model';
import {
  HEX_ID,
  KEY_OUT,
  mintedAt,
  NOT_AN_ID,
  NOT_AN_OBJECT_ID,
  PLAIN_NAME,
  READ_TIME_LIMIT_MS,
  REFERENCE_ROWS,
  undeclaredFields,
} from './gold-integrity';
import { GoldKeyHandoverModel } from './keys/key-handover.model';
import { GoldReceivingReceiptModel } from './receiving/receiving-receipt.model';
import { GoldRepresentativeModel } from './representatives/representative.model';
import { branchNames } from './shared/ecms-refs';
import { anObjectId } from './shared/reference-filter';
import { GoldTransferModel } from './transfers/transfer.model';
import { GoldDrawerModel } from './vaults/drawer.model';
import { GoldVaultModel } from './vaults/vault.model';

/** Vaults logged, old and today's; the counts beside the lists are exact. */
const VAULTS = 20;
/** The day this module entered ECMS: a row minted before it was written by the old system. */
const MODULE_BORN = '2026-08-19T00:00:00.000Z';

const READ = { maxTimeMS: READ_TIME_LIMIT_MS } as const;

type Raw = Record<string, unknown>;

/** How the row a reference names is stored: readable by ECMS, there but deleted, or not there. */
export interface Standing {
  live: number;
  notLive: number;
  missing: number;
}

export interface LegacyLoad {
  /** The second the rows' ids were minted in (ISO), or null for ids that are not ObjectIds. */
  second: string | null;
  drawers: number;
  /** Of these drawers, those whose cell a LATER load of the same vault lays out again. */
  cellAgainInALaterLoad: number;
  /** Live old keys naming one of these drawers. */
  keysOut: number;
}

export interface LegacyVault {
  /** The id the old drawers name in `vault`, or `NOT_AN_ID` for anything else (none included). */
  vault: string;
  /** Whether that id is a stored ECMS vault. */
  stored: keyof Standing;
  drawers: number;
  /** Old drawers the old system marked as holding bars. */
  holdingBars: number;
  /** Distinct cells, and distinct numbers, among them (fewer than `drawers`: laid out twice). */
  cells: number;
  numbers: number;
  /** Where the old rows and columns are counted from. ECMS counts from 0: under any other answer
   *  the cells below are not comparable, and only the numbers are. */
  cellsCountFrom: number | null;
  loads: LegacyLoad[];
  /** Drawers ECMS itself keeps in that vault. */
  drawersToday: number;
  /** Of `cells` / `numbers`, those a drawer of that vault already has today: they cannot be linked. */
  cellsTakenToday: number;
  numbersTakenToday: number;
  /** Cells that today's drawer holds under the very same number: the same physical drawer. */
  sameDrawerToday: number;
  /** Cells outside the vault's layout today; null when the vault is not stored or has no layout. */
  cellsOutsideTheLayout: number | null;
  /** Today's OTHER vaults with drawers of the same cell and number, closest first (up to three). */
  alike: { vault: string; drawers: number }[];
}

export interface VaultToday {
  vault: string;
  createdAt: string | null;
  live: boolean;
  /** Rows × columns of its layout; null without one. */
  cellsInLayout: number | null;
  drawers: number;
  holdingBars: number;
  /** Old drawers naming this vault. */
  legacyDrawers: number;
  /** Live keys ECMS recorded on its drawers, and live old keys naming it in `vault`. */
  keysOut: number;
  legacyKeysOut: number;
}

export interface LegacyKeys {
  /** Handovers with no ObjectId `drawerId`: all of them, and by where they stand. */
  rows: number;
  out: number;
  returned: number;
  deleted: number;
  /** Per old field, the live ones by the BSON type of what it holds. */
  referenceTypes: Record<string, Record<string, number>>;
  /** What the live ones name in `drawer`. */
  drawer: { legacy: number; today: number; missing: number };
  /** Drawers named by more than one live old key. */
  drawersWithSeveralKeys: number;
  vault: Standing;
  company: Standing;
  representative: Standing;
  /** `branch` naming a live ECMS branch, or not. */
  branch: { live: number; missing: number };
  /** Live old keys whose drawer has a counterpart today: same vault, same cell, same number. */
  sameDrawerToday: number;
  /** Of those, the ones whose counterpart's key ECMS already has out. */
  sameDrawerKeyOutToday: number;
}

export interface GoldCollection {
  rows: number;
  /** Rows minted before this module existed. */
  fromBeforeEcms: number;
  /** Fields the ECMS schema does not declare, and how many rows carry each. */
  undeclaredFields: Record<string, number>;
}

export interface GoldLegacyReport {
  drawers: number;
  /** Set when only the first REFERENCE_ROWS old drawers, or old keys, were read. */
  readOver?: number;
  /** How many distinct vaults the old drawers name; `vaults` lists the largest. */
  vaultsNamed: number;
  vaults: LegacyVault[];
  vaultsToday: { total: number; list: VaultToday[] };
  /** `branch` of the old drawers. */
  branch: { live: number; missing: number };
  keys: LegacyKeys;
  collections: Record<string, GoldCollection>;
  /** Every field, of any gold collection and under any name, that holds an old drawer's or an old
   *  key's id — as an ObjectId or a hex string — and how many times. */
  pointingAt: { drawers: Record<string, number>; keys: Record<string, number> };
}

/** A reference as an id (lower-case hex) whether stored as an ObjectId or its string; else null. */
const idIn = (value: unknown): string | null => {
  if (value instanceof Types.ObjectId) return value.toHexString();
  return typeof value === 'string' && HEX_ID.test(value) ? value.toLowerCase() : null;
};

/** The BSON type's name, for the few a reference can have; never the value. */
const typeName = (value: unknown): string => {
  if (value === undefined) return 'missing';
  if (value === null) return 'null';
  if (value instanceof Types.ObjectId) return 'objectId';
  if (typeof value === 'string') return HEX_ID.test(value) ? 'string id' : 'string';
  return Array.isArray(value) ? 'array' : typeof value;
};

const countBy = <Row>(rows: Row[], key: (row: Row) => string): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const row of rows) counts[key(row)] = (counts[key(row)] ?? 0) + 1;
  return counts;
};

const groupBy = <Row, Key>(rows: Row[], key: (row: Row) => Key): Map<Key, Row[]> => {
  const groups = new Map<Key, Row[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group === undefined) groups.set(key(row), [row]);
    else group.push(row);
  }
  return groups;
};

interface Cell {
  id: string;
  createdAt: string | null;
  /** The vault's id, by whichever field the row names it in; null when that holds no id. */
  vault: string | null;
  branch: string | null;
  cell: string;
  number: string;
  holdsBars: boolean;
}

const DRAWER_FIELDS = {
  vaultId: 1,
  vault: 1,
  branch: 1,
  row: 1,
  col: 1,
  number: 1,
  barsCount: 1,
  status: 1,
};

const cellOf = (row: Raw, vault: 'vault' | 'vaultId'): Cell => ({
  id: String(row['_id']).toLowerCase(),
  createdAt: mintedAt(row['_id']),
  vault: idIn(row[vault]),
  branch: idIn(row['branch']),
  cell: `${String(row['row'])}:${String(row['col'])}`,
  number: String(row['number']),
  holdsBars: Number(row['barsCount'] ?? 0) > 0 || row['status'] === 'occupied',
});

const rowsOf = async <T>(model: Model<T>, match: Raw, projection: Raw): Promise<Raw[]> =>
  (await model.collection
    .find(match as never, { projection, sort: { _id: 1 }, limit: REFERENCE_ROWS + 1, ...READ })
    .toArray()) as Raw[];

/** For each id: whether it is a stored row of `model`, and one ECMS's reads return. */
const standingOf = async <T>(
  model: Model<T>,
  ids: (string | null)[],
): Promise<(id: string | null) => keyof Standing> => {
  const hex = [...new Set(ids.filter((id): id is string => id !== null))];
  const stored =
    hex.length === 0
      ? []
      : await rowsOf(
          model,
          { _id: { $in: [...hex.map((id) => new Types.ObjectId(id)), ...hex] } },
          { isDeleted: 1 },
        );
  // Every gold read asks for `isDeleted: false`, so a row without it is as unreadable as a deleted
  // one.
  const live = new Map(stored.map((row) => [idIn(row['_id']), row['isDeleted'] === false]));
  return (id) => {
    const found = id === null ? undefined : live.get(id);
    if (found === undefined) return 'missing';
    return found ? 'live' : 'notLive';
  };
};

const tally = (standings: (keyof Standing)[]): Standing => ({
  live: standings.filter((s) => s === 'live').length,
  notLive: standings.filter((s) => s === 'notLive').length,
  missing: standings.filter((s) => s === 'missing').length,
});

/** How many of the values in `named` are among `known`. */
const shared = (named: Set<string>, known: Set<string>): number =>
  [...named].filter((value) => known.has(value)).length;

const cells = (rows: Cell[]) => new Set(rows.map((row) => row.cell));
const numbers = (rows: Cell[]) => new Set(rows.map((row) => row.number));
const cellsWithNumber = (rows: Cell[]) => new Set(rows.map((row) => `${row.cell}#${row.number}`));

const loadsOf = (rows: Cell[], keysOn: Map<string, number>): LegacyLoad[] => {
  const loads = [...groupBy(rows, (row) => row.createdAt)].sort(([a], [b]) =>
    String(a).localeCompare(String(b)),
  );
  return loads.map(([second, drawers], at) => {
    const later = cells(loads.slice(at + 1).flatMap(([, others]) => others));
    return {
      second,
      drawers: drawers.length,
      cellAgainInALaterLoad: drawers.filter((drawer) => later.has(drawer.cell)).length,
      keysOut: drawers.reduce((sum, drawer) => sum + (keysOn.get(drawer.id) ?? 0), 0),
    };
  });
};

interface StoredVault {
  id: string;
  createdAt: string | null;
  live: boolean;
  layout: { rows: number; cols: number } | null;
}

const storedVault = (row: Raw): StoredVault => {
  const layout = (row['layout'] ?? null) as Raw | null;
  const [rows, cols] = [Number(layout?.['rows']), Number(layout?.['cols'])];
  return {
    id: String(row['_id']).toLowerCase(),
    createdAt: mintedAt(row['_id']),
    live: row['isDeleted'] === false,
    layout: rows > 0 && cols > 0 ? { rows, cols } : null,
  };
};

const outsideTheLayout = (named: Set<string>, layout: StoredVault['layout']): number | null => {
  if (layout === null) return null;
  return [...named].filter((cell) => {
    const [row = Number.NaN, col = Number.NaN] = cell.split(':').map(Number);
    return !(row >= 0 && row < layout.rows && col >= 0 && col < layout.cols);
  }).length;
};

/** The lowest row or column index among the cells, or null when none is a number. */
const countedFrom = (named: Set<string>): number | null => {
  const indexes = [...named].flatMap((cell) => cell.split(':').map(Number)).filter(Number.isFinite);
  return indexes.length === 0 ? null : indexes.reduce((a, b) => Math.min(a, b));
};

const legacyVault = (
  vault: string | null,
  rows: Cell[],
  stored: StoredVault | undefined,
  today: Map<string | null, Cell[]>,
  keysOn: Map<string, number>,
): LegacyVault => {
  const own = vault === null ? [] : (today.get(vault) ?? []);
  const [named, numbered, exact] = [cells(rows), numbers(rows), cellsWithNumber(rows)];
  const alike = [...today]
    .filter(([id]) => id !== null && id !== vault)
    .map(([id, others]) => ({ vault: id ?? '', drawers: shared(exact, cellsWithNumber(others)) }))
    .filter((other) => other.drawers > 0)
    .sort((a, b) => b.drawers - a.drawers || a.vault.localeCompare(b.vault))
    .slice(0, 3);
  return {
    vault: vault ?? NOT_AN_ID,
    stored: stored === undefined ? 'missing' : stored.live ? 'live' : 'notLive',
    drawers: rows.length,
    holdingBars: rows.filter((row) => row.holdsBars).length,
    cells: named.size,
    numbers: numbered.size,
    cellsCountFrom: countedFrom(named),
    loads: loadsOf(rows, keysOn),
    drawersToday: own.length,
    cellsTakenToday: shared(named, cells(own)),
    numbersTakenToday: shared(numbered, numbers(own)),
    sameDrawerToday: shared(exact, cellsWithNumber(own)),
    cellsOutsideTheLayout: outsideTheLayout(named, stored?.layout ?? null),
    alike,
  };
};

const KEY_FIELDS = ['vault', 'drawer', 'branch', 'company', 'representative'] as const;
const PEOPLE_FIELDS = ['handedOverBy', 'returnedBy'] as const;

/** Live and un-returned: what the Keys page counts as out. */
const isOut = (key: Raw): boolean => key['isDeleted'] === false && key['status'] === 'active';

const legacyKeys = async (
  rows: Raw[],
  legacy: Map<string, Cell>,
  today: Cell[],
  keysToday: Raw[],
  branches: Set<string>,
): Promise<LegacyKeys> => {
  const out = rows.filter(isOut);
  const refs = out.map((row) => ({
    vault: idIn(row['vault']),
    drawer: idIn(row['drawer']),
    branch: idIn(row['branch']),
    company: idIn(row['company']),
    representative: idIn(row['representative']),
  }));
  const [vault, company, representative] = await Promise.all([
    standingOf(
      GoldVaultModel,
      refs.map((ref) => ref.vault),
    ),
    standingOf(
      GoldCompanyModel,
      refs.map((ref) => ref.company),
    ),
    standingOf(
      GoldRepresentativeModel,
      refs.map((ref) => ref.representative),
    ),
  ]);
  const todayIds = new Set(today.map((drawer) => drawer.id));
  const keyOutToday = new Set(keysToday.map((key) => idIn(key['drawerId'])));
  const place = (drawer: Cell) => `${String(drawer.vault)}/${drawer.cell}#${drawer.number}`;
  const inThatPlace = new Map(today.map((drawer) => [place(drawer), drawer.id]));
  const counterparts = refs.flatMap((ref) => {
    const drawer = ref.drawer === null ? undefined : legacy.get(ref.drawer);
    const found = drawer === undefined ? undefined : inThatPlace.get(place(drawer));
    return found === undefined ? [] : [found];
  });
  const named = refs.flatMap((ref) => (ref.drawer === null ? [] : [ref.drawer]));
  const deleted = rows.filter((row) => row['isDeleted'] !== false).length;
  return {
    rows: rows.length,
    out: out.length,
    returned: rows.length - out.length - deleted,
    deleted,
    referenceTypes: Object.fromEntries(
      [...KEY_FIELDS, ...PEOPLE_FIELDS].map((field) => [
        field,
        countBy(out, (row) => typeName(row[field])),
      ]),
    ),
    drawer: {
      legacy: named.filter((id) => legacy.has(id)).length,
      today: named.filter((id) => todayIds.has(id)).length,
      missing: refs.length - named.filter((id) => legacy.has(id) || todayIds.has(id)).length,
    },
    drawersWithSeveralKeys: Object.values(countBy(named, (id) => id)).filter((n) => n > 1).length,
    vault: tally(refs.map((ref) => vault(ref.vault))),
    company: tally(refs.map((ref) => company(ref.company))),
    representative: tally(refs.map((ref) => representative(ref.representative))),
    branch: inBranches(refs, branches),
    sameDrawerToday: counterparts.length,
    sameDrawerKeyOutToday: counterparts.filter((id) => keyOutToday.has(id)).length,
  };
};

const inBranches = (rows: { branch: string | null }[], branches: Set<string>) => {
  const live = rows.filter((row) => row.branch !== null && branches.has(row.branch)).length;
  return { live, missing: rows.length - live };
};

const GOLD_MODELS = [
  GoldBarModel,
  GoldCompanyModel,
  GoldDeliveryReceiptModel,
  GoldDrawerModel,
  GoldFloorModel,
  GoldKeyHandoverModel,
  GoldReceivingReceiptModel,
  GoldRepresentativeModel,
  GoldTransferModel,
  GoldVaultModel,
] as unknown as Model<unknown>[];

const goldCollections = async (): Promise<Record<string, GoldCollection>> => {
  const born = Types.ObjectId.createFromTime(Date.parse(MODULE_BORN) / 1000);
  const oldest = new Types.ObjectId('000000000000000000000000');
  const found = await Promise.all(
    GOLD_MODELS.map(async (model): Promise<[string, GoldCollection]> => {
      const [rows, fromBeforeEcms, fields] = await Promise.all([
        model.collection.countDocuments({}, READ),
        model.collection.countDocuments({ _id: { $gte: oldest, $lt: born } }, READ),
        undeclaredFields(model, {}),
      ]);
      return [model.collection.collectionName, { rows, fromBeforeEcms, undeclaredFields: fields }];
    }),
  );
  return Object.fromEntries(found.filter(([, collection]) => collection.rows > 0));
};

/** A field name as it may be logged: only one that reads as an identifier. */
const fieldName = (name: string): string => (PLAIN_NAME.test(name) ? name : '(a name)');

/** Every id inside a stored value, with the path of field names it sits at (array places left out). */
const eachId = (value: unknown, path: string, see: (path: string, id: string) => void): void => {
  const id = idIn(value);
  if (id !== null) {
    see(path, id);
  } else if (Array.isArray(value)) {
    for (const item of value) eachId(item, path, see);
  } else if (value !== null && Object.getPrototypeOf(value) === Object.prototype) {
    for (const [name, inner] of Object.entries(value as Raw)) {
      eachId(inner, `${path}.${fieldName(name)}`, see);
    }
  }
};

/** Read every gold row (up to REFERENCE_ROWS a collection) for ids of the old drawers and keys. */
const pointingAt = async (
  drawers: Set<string>,
  keys: Set<string>,
): Promise<GoldLegacyReport['pointingAt']> => {
  const found: GoldLegacyReport['pointingAt'] = { drawers: {}, keys: {} };
  const see = (path: string, id: string) => {
    if (drawers.has(id)) found.drawers[path] = (found.drawers[path] ?? 0) + 1;
    if (keys.has(id)) found.keys[path] = (found.keys[path] ?? 0) + 1;
  };
  for (const model of GOLD_MODELS) {
    const rows = model.collection.find({}, { sort: { _id: 1 }, limit: REFERENCE_ROWS, ...READ });
    for await (const row of rows) {
      for (const [name, value] of Object.entries(row)) {
        if (name === '_id') continue; // the row itself, not a reference to it
        eachId(value, `${model.collection.collectionName}.${fieldName(name)}`, see);
      }
    }
  }
  return found;
};

/** The comparison, or null when the old system left no row. Reads only; safe to run at any time. */
export const goldLegacyReport = async (): Promise<GoldLegacyReport | null> => {
  const [oldDrawers, oldKeys] = await Promise.all([
    rowsOf(GoldDrawerModel, { vaultId: NOT_AN_OBJECT_ID }, DRAWER_FIELDS),
    rowsOf(
      GoldKeyHandoverModel,
      { drawerId: NOT_AN_OBJECT_ID },
      Object.fromEntries(
        [...KEY_FIELDS, ...PEOPLE_FIELDS, 'status', 'isDeleted'].map((field) => [field, 1]),
      ),
    ),
  ]);
  if (oldDrawers.length === 0 && oldKeys.length === 0) return null;
  const readOver = Math.max(oldDrawers.length, oldKeys.length) > REFERENCE_ROWS;

  const legacy = oldDrawers.slice(0, REFERENCE_ROWS).map((row) => cellOf(row, 'vault'));
  const keyRows = oldKeys.slice(0, REFERENCE_ROWS);
  const [todayRows, keysToday, vaultRows, branchMap, collections, pointing] = await Promise.all([
    rowsOf(GoldDrawerModel, { vaultId: anObjectId() }, DRAWER_FIELDS),
    rowsOf(
      GoldKeyHandoverModel,
      { ...KEY_OUT, drawerId: anObjectId() },
      { drawerId: 1, vaultId: 1 },
    ),
    rowsOf(GoldVaultModel, {}, { isDeleted: 1, 'layout.rows': 1, 'layout.cols': 1 }),
    branchNames(),
    goldCollections(),
    pointingAt(
      new Set(legacy.map((drawer) => drawer.id)),
      new Set(keyRows.map((key) => String(key['_id']).toLowerCase())),
    ),
  ]);
  const today = todayRows.map((row) => cellOf(row, 'vaultId'));
  const branches = new Set(branchMap.keys());
  const vaults = new Map(vaultRows.map((row) => [storedVault(row).id, storedVault(row)]));

  const keys = await legacyKeys(
    keyRows,
    new Map(legacy.map((drawer) => [drawer.id, drawer])),
    today,
    keysToday,
    branches,
  );
  const liveOldKeys = keyRows.filter(isOut);
  const keysOn = new Map(
    Object.entries(countBy(liveOldKeys, (row) => idIn(row['drawer']) ?? NOT_AN_ID)),
  );
  const keysIn = countBy(liveOldKeys, (row) => idIn(row['vault']) ?? NOT_AN_ID);
  const keysOutToday = countBy(keysToday, (row) => idIn(row['vaultId']) ?? NOT_AN_ID);

  const byVaultToday = groupBy(today, (drawer) => drawer.vault);
  const byLegacyVault = groupBy(legacy, (drawer) => drawer.vault);
  const bySize = [...byLegacyVault].sort(
    ([a, x], [b, y]) => y.length - x.length || String(a).localeCompare(String(b)),
  );
  return {
    drawers: legacy.length,
    ...(readOver && { readOver: REFERENCE_ROWS }),
    vaultsNamed: bySize.length,
    vaults: bySize
      .slice(0, VAULTS)
      .map(([vault, rows]) =>
        legacyVault(
          vault,
          rows,
          vault === null ? undefined : vaults.get(vault),
          byVaultToday,
          keysOn,
        ),
      ),
    vaultsToday: {
      total: vaults.size,
      list: [...vaults.values()].slice(0, VAULTS).map((vault) => ({
        vault: vault.id,
        createdAt: vault.createdAt,
        live: vault.live,
        cellsInLayout: vault.layout === null ? null : vault.layout.rows * vault.layout.cols,
        drawers: byVaultToday.get(vault.id)?.length ?? 0,
        holdingBars: (byVaultToday.get(vault.id) ?? []).filter((d) => d.holdsBars).length,
        legacyDrawers: byLegacyVault.get(vault.id)?.length ?? 0,
        keysOut: keysOutToday[vault.id] ?? 0,
        legacyKeysOut: keysIn[vault.id] ?? 0,
      })),
    },
    branch: inBranches(legacy, branches),
    keys,
    collections,
    pointingAt: pointing,
  };
};

const UNCHANGED = 'nothing was changed';

/** The log lines for a report: the comparison one fact a line, all at info. */
export const legacyLines = (report: GoldLegacyReport | null): ReportLine[] => {
  if (report === null) return [];
  const line = (msg: string, fields: object): ReportLine => ({
    level: 'info',
    msg: `gold legacy: ${msg}; ${UNCHANGED}`,
    fields,
  });
  const { vaults, vaultsToday, keys, collections, pointingAt: pointing, ...totals } = report;
  return [
    ...vaults.map((vault) => line('old drawers, by the vault they name', vault)),
    ...vaultsToday.list.map((vault) => line('a vault of today', vault)),
    line('old keys', keys),
    line('fields holding an old drawer’s or key’s id', pointing),
    line('gold collections', collections),
    line('done', {
      ...totals,
      vaultsToday: vaultsToday.total,
      keys: keys.rows,
      keysOut: keys.out,
    }),
  ];
};

/** Read the comparison and log it. Never throws: one that cannot be read is logged as such. */
export const runGoldLegacyReport = async (): Promise<void> => {
  try {
    for (const { level, fields, msg } of legacyLines(await goldLegacyReport())) {
      logger[level](fields, msg);
    }
  } catch (error) {
    logger.warn(
      { reason: failureReason(error) },
      `gold legacy: the comparison could not be read; ${UNCHANGED}`,
    );
  }
};

/** At boot, NOT awaited, for the integrity report's reason: it must not hold up /health/ready. */
export const startGoldLegacyReport = (): void => {
  void runGoldLegacyReport();
};
