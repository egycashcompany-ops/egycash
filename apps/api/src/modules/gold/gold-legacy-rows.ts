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
//     own drawers? A cell or a number both hold is one `ux_vault_cell` / `ux_vault_number` refuses;
//   · did a later load lay the same drawers out again, under the same vault or a new one?
//   · what does an old key name: an old drawer, one of today's, or nothing stored? Is another key
//     out on that same drawer? Are its company and its delegate still in ECMS?
//   · does anything stored — under ANY field name, the old system's included — still point at an old
//     drawer or key? (The integrity report can answer that for ECMS's own field names only.)
//
// THE SAME DRAWER means the same vault and the same NUMBER. A reshape moves a drawer to another cell
// and never renumbers it (`reshapeLayout`), so a cell is where a drawer was and its number is which
// drawer it is. Cells are counted beside the numbers because the index holds them too.
//
// It says nothing once no such row is left, and can then be deleted with its spec.
//
// NO VALUES, as in the integrity report: ids (a vault's), counts, creation times read from the ids,
// BSON type names, field names and collection names. Never a drawer number, a cell, a label, a
// weight, a name, or what a reference that is not shaped like an id says. FIELD NAMES ARE LOGGED AS
// VALUES, never as object keys, and nothing here is called `keys`: the logger blanks fields by name
// (`PII_REDACTION_PATHS`), and would blank those counts too.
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
/** Other vaults an old one is compared with, closest first. */
const CLOSEST = 3;
/** The day this module entered ECMS: a row minted before it was written by the old system. */
const MODULE_BORN = '2026-08-19T00:00:00.000Z';
/** How a drawer whose `vault` is missing or null is grouped. */
export const NO_VAULT = '(none)';

const READ = { maxTimeMS: READ_TIME_LIMIT_MS } as const;

type Raw = Record<string, unknown>;

/** How the row a reference names is stored: readable by ECMS, there but deleted, or not there. */
export interface Standing {
  live: number;
  notLive: number;
  missing: number;
}

export interface FieldCount {
  field: string;
  rows: number;
}

export interface LegacyLoad {
  /** The second the rows' ids were minted in (ISO), or null for ids that are not ObjectIds. */
  second: string | null;
  drawers: number;
  /** Of these, the ones a LATER load of the same vault holds again: by number, by cell, by both. */
  numberAgainLater: number;
  cellAgainLater: number;
  bothAgainLater: number;
  /** Live old keys naming one of these drawers, and those on a drawer whose number or cell comes
   *  again later. */
  keysOut: number;
  keysOutOnRepeated: number;
}

/** Old drawers of one vault, held against the drawers of a vault. Counts of OLD drawers. */
export interface VaultMatch {
  vault: string;
  /** The drawers it is compared with. */
  drawers: number;
  sameNumber: number;
  sameCell: number;
  sameNumberAndCell: number;
  /** What the unique indexes would refuse if the old drawers joined that vault. */
  sameNumberOrCell: number;
  /** Live old keys on the old drawers whose number it has … */
  keysOut: number;
  /** … and those whose counterpart there has a key out as well. */
  keysOutOnBoth: number;
}

export interface LegacyVault {
  /** The id the old drawers name in `vault`; `NOT_AN_ID` and a count for another value; `NO_VAULT`
   *  (its comparisons mix whatever vaults the rows were in). */
  vault: string;
  /** Whether that id is a stored ECMS vault. */
  stored: keyof Standing;
  /** The rows by the type of what `vault` holds. */
  referenceTypes: Record<string, number>;
  drawers: number;
  /** By the old system's own `isDeleted`. No drawer read of ECMS looks at it: a deleted drawer
   *  linked to its vault is back on the board. */
  marked: { live: number; deleted: number; unmarked: number };
  /** Old drawers the old system marked as holding bars. */
  holdingBars: number;
  /** Distinct cells, and distinct numbers, among them (fewer than `drawers`: laid out twice). */
  cells: number;
  numbers: number;
  /** Rows without a usable value in a field ECMS requires of a drawer. */
  withoutRequired: FieldCount[];
  /** Where the old rows and columns are counted from. ECMS counts from 0: under any other answer
   *  the cells below are not comparable, and only the numbers are. */
  rowsCountFrom: number | null;
  colsCountFrom: number | null;
  /** Cells outside the vault's layout today; null when the vault is not stored or has no layout. */
  cellsOutsideTheLayout: number | null;
  keysOut: number;
  loads: LegacyLoad[];
  /** Linking them to their vault as it stands, newest first: how many its indexes would take, how
   *  many they would refuse, and the live old keys on the refused ones. */
  ifLinked: { taken: number; refused: number; keysOutOnRefused: number };
  /** Against the drawers their own vault has in ECMS today. */
  itsDrawersToday: VaultMatch;
  /** Today's other vaults, and the other old ones, that share numbers with it. */
  otherVaultsToday: VaultMatch[];
  otherOldVaults: VaultMatch[];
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
  oldDrawers: number;
  /** Live keys ECMS recorded in it, and live old keys naming it in `vault`. */
  keysOut: number;
  oldKeysOut: number;
}

export interface LegacyKeys {
  /** Handovers with no ObjectId `drawerId`: all of them, and by where they stand. */
  rows: number;
  out: number;
  returned: number;
  deleted: number;
  /** Per field, the live ones by the type of what it holds. */
  referenceTypes: Record<string, Record<string, number>>;
  /** What the live ones name in `drawer`. */
  drawer: { old: number; today: number; missing: number };
  /** Drawers (vault and number) with several live old keys, and how many keys those are. */
  severalOnOneDrawer: { drawers: number; keysOut: number };
  /** Live old keys whose drawer — vault and number — is one of today's, or that name it directly. */
  sameDrawerToday: number;
  /** Of those, the ones whose drawer's key ECMS already has out. */
  sameDrawerKeyOutToday: number;
  vault: Standing;
  company: Standing;
  representative: Standing;
  /** `branch` naming a live ECMS branch, or not. */
  branch: { live: number; missing: number };
}

export interface GoldCollection {
  collection: string;
  /** Whether ECMS has a model for it. */
  known: boolean;
  rows: number;
  /** Rows minted before this module existed. */
  fromBeforeEcms: number;
  /** Fields the ECMS schema does not declare. */
  undeclaredFields: FieldCount[];
  /** Set when only its first REFERENCE_ROWS rows were read for references. */
  readOver?: number;
}

/** A field that holds an old row's id: `collection.path`, how often in a row still in use (a bar in
 *  the vault, a key out, any other row not deleted), and how often in one that is not. */
export interface NamedIn {
  field: string;
  inUse: number;
  other: number;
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
  oldKeys: LegacyKeys;
  collections: GoldCollection[];
  /** Every field, of any `gold_` collection and under any name, that holds an old drawer's or an old
   *  key's id — as an ObjectId or a hex string. */
  namedIn: { oldDrawers: NamedIn[]; oldKeys: NamedIn[] };
}

/** A reference as an id (lower-case hex) whether stored as an ObjectId or its string; else null. */
const idIn = (value: unknown): string | null => {
  if (value instanceof Types.ObjectId) return value.toHexString();
  return typeof value === 'string' && HEX_ID.test(value) ? value.toLowerCase() : null;
};

/** The type's name, for the few a reference can have; never the value. */
const typeName = (value: unknown): string => {
  if (value === undefined) return 'missing';
  if (value === null) return 'null';
  if (value instanceof Types.ObjectId) return 'objectId';
  if (value instanceof Date) return 'date';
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

interface Drawer {
  id: string;
  createdAt: string | null;
  /** What it is grouped by: the vault's id, `NO_VAULT`, or the text of any other value (which is
   *  never logged). */
  group: string;
  vaultType: string;
  branch: string | null;
  row: number | null;
  col: number | null;
  /** `row:col`, or null when either is not a number. */
  cell: string | null;
  number: number | null;
  labelled: boolean;
  isDeleted: unknown;
  holdsBars: boolean;
}

const DRAWER_FIELDS = {
  vaultId: 1,
  vault: 1,
  branch: 1,
  row: 1,
  col: 1,
  number: 1,
  label: 1,
  barsCount: 1,
  status: 1,
  isDeleted: 1,
};

const aNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const drawerOf = (row: Raw, vaultField: 'vault' | 'vaultId'): Drawer => {
  const [at, across, vault] = [aNumber(row['row']), aNumber(row['col']), row[vaultField]];
  return {
    id: String(row['_id']).toLowerCase(),
    createdAt: mintedAt(row['_id']),
    group:
      vault === undefined || vault === null ? NO_VAULT : (idIn(vault) ?? JSON.stringify(vault)),
    vaultType: typeName(vault),
    branch: idIn(row['branch']),
    row: at,
    col: across,
    cell: at === null || across === null ? null : `${String(at)}:${String(across)}`,
    number: aNumber(row['number']),
    labelled: typeof row['label'] === 'string' && row['label'] !== '',
    isDeleted: row['isDeleted'],
    holdsBars: Number(row['barsCount'] ?? 0) > 0 || row['status'] === 'occupied',
  };
};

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

/** Live keys by the id of the drawer they name. */
type KeysOn = Map<string, number>;

const keysOver = (drawers: Drawer[], keysOn: KeysOn): number =>
  drawers.reduce((sum, drawer) => sum + (keysOn.get(drawer.id) ?? 0), 0);

/** Whether a drawer's number, its cell, or both are among `others` (a missing one never is). */
const among = (others: Drawer[]) => {
  const numbers = new Set(others.map((other) => other.number));
  const cells = new Set(others.map((other) => other.cell));
  const both = new Set(others.map((other) => `${String(other.cell)}#${String(other.number)}`));
  const number = (d: Drawer) => d.number !== null && numbers.has(d.number);
  const cell = (d: Drawer) => d.cell !== null && cells.has(d.cell);
  return {
    number,
    cell,
    both: (d: Drawer) => number(d) && cell(d) && both.has(`${String(d.cell)}#${String(d.number)}`),
    either: (d: Drawer) => number(d) || cell(d),
  };
};

const loadsOf = (drawers: Drawer[], keysOn: KeysOn): LegacyLoad[] => {
  const loads = [...groupBy(drawers, (drawer) => drawer.createdAt)].sort(([a], [b]) =>
    String(a).localeCompare(String(b)),
  );
  return loads.map(([second, rows], at) => {
    const later = among(loads.slice(at + 1).flatMap(([, others]) => others));
    return {
      second,
      drawers: rows.length,
      numberAgainLater: rows.filter(later.number).length,
      cellAgainLater: rows.filter(later.cell).length,
      bothAgainLater: rows.filter(later.both).length,
      keysOut: keysOver(rows, keysOn),
      keysOutOnRepeated: keysOver(rows.filter(later.either), keysOn),
    };
  });
};

const match = (
  vault: string,
  drawers: Drawer[],
  others: Drawer[],
  keysOn: KeysOn,
  keysThere: KeysOn,
): VaultMatch => {
  const there = among(others);
  const keyOutThere = among(others.filter((other) => keysThere.has(other.id)));
  const same = drawers.filter(there.number);
  return {
    vault,
    drawers: others.length,
    sameNumber: same.length,
    sameCell: drawers.filter(there.cell).length,
    sameNumberAndCell: drawers.filter(there.both).length,
    sameNumberOrCell: drawers.filter(there.either).length,
    keysOut: keysOver(same, keysOn),
    keysOutOnBoth: keysOver(same.filter(keyOutThere.number), keysOn),
  };
};

const closest = (matches: VaultMatch[]): VaultMatch[] =>
  matches
    .filter((other) => other.sameNumber > 0)
    .sort(
      (a, b) =>
        b.sameNumberAndCell - a.sameNumberAndCell ||
        b.sameNumber - a.sameNumber ||
        a.vault.localeCompare(b.vault),
    )
    .slice(0, CLOSEST);

/** Put the drawers in the vault one by one, the newest first, as its two unique indexes would. */
const ifLinked = (drawers: Drawer[], own: Drawer[], keysOn: KeysOn): LegacyVault['ifLinked'] => {
  const numbers = new Set(own.map((drawer) => drawer.number));
  const cells = new Set(own.map((drawer) => drawer.cell));
  const refused: Drawer[] = [];
  for (const drawer of [...drawers].reverse()) {
    const { number, cell } = drawer;
    if (number === null || cell === null || numbers.has(number) || cells.has(cell)) {
      refused.push(drawer);
    } else {
      numbers.add(number);
      cells.add(cell);
    }
  }
  return {
    taken: drawers.length - refused.length,
    refused: refused.length,
    keysOutOnRefused: keysOver(refused, keysOn),
  };
};

interface StoredVault {
  id: string;
  createdAt: string | null;
  live: boolean;
  layout: { rows: number; cols: number } | null;
}

const storedVault = (row: Raw): StoredVault => {
  const layout = (row['layout'] ?? null) as Raw | null;
  const [rows, cols] = [aNumber(layout?.['rows']), aNumber(layout?.['cols'])];
  return {
    id: idIn(row['_id']) ?? NOT_AN_ID,
    createdAt: mintedAt(row['_id']),
    live: row['isDeleted'] === false,
    layout: rows !== null && cols !== null ? { rows, cols } : null,
  };
};

const outsideTheLayout = (drawers: Drawer[], layout: StoredVault['layout']): number | null => {
  if (layout === null) return null;
  const outside = drawers.filter(
    ({ row, col }) =>
      !(row !== null && row >= 0 && row < layout.rows) ||
      !(col !== null && col >= 0 && col < layout.cols),
  );
  return new Set(outside.map((drawer) => drawer.cell)).size;
};

const lowest = (values: (number | null)[]): number | null =>
  values.reduce(
    (low, value) => (value !== null && (low === null || value < low) ? value : low),
    null,
  );

const withoutRequired = (drawers: Drawer[]): FieldCount[] =>
  [
    { field: 'row', rows: drawers.filter((drawer) => drawer.row === null).length },
    { field: 'col', rows: drawers.filter((drawer) => drawer.col === null).length },
    { field: 'number', rows: drawers.filter((drawer) => drawer.number === null).length },
    { field: 'label', rows: drawers.filter((drawer) => !drawer.labelled).length },
  ].filter((missing) => missing.rows > 0);

const distinct = (values: unknown[]): number =>
  new Set(values.filter((value) => value !== null)).size;

interface Held {
  /** Old drawers, and today's, by the vault they name. */
  old: Map<string, Drawer[]>;
  today: Map<string, Drawer[]>;
  /** Live old keys by the drawer they name; the live keys on today's drawers, old ones included. */
  oldKeysOn: KeysOn;
  keysOnToday: KeysOn;
  stored: Map<string, StoredVault>;
  /** What each group of old drawers is called in the log. */
  nameOf: (group: string) => string;
}

const legacyVault = (group: string, drawers: Drawer[], held: Held): LegacyVault => {
  const { old, today, oldKeysOn, keysOnToday, nameOf } = held;
  const own = today.get(group) ?? [];
  const stored = held.stored.get(group);
  const others = (vaults: Map<string, Drawer[]>, keysThere: KeysOn) =>
    closest(
      [...vaults]
        .filter(([other]) => other !== group && other !== NO_VAULT)
        .map(([other, rows]) => match(nameOf(other), drawers, rows, oldKeysOn, keysThere)),
    );
  return {
    vault: nameOf(group),
    stored: stored === undefined ? 'missing' : stored.live ? 'live' : 'notLive',
    referenceTypes: countBy(drawers, (drawer) => drawer.vaultType),
    drawers: drawers.length,
    marked: {
      live: drawers.filter((drawer) => drawer.isDeleted === false).length,
      deleted: drawers.filter((drawer) => drawer.isDeleted === true).length,
      unmarked: drawers.filter((drawer) => typeof drawer.isDeleted !== 'boolean').length,
    },
    holdingBars: drawers.filter((drawer) => drawer.holdsBars).length,
    cells: distinct(drawers.map((drawer) => drawer.cell)),
    numbers: distinct(drawers.map((drawer) => drawer.number)),
    withoutRequired: withoutRequired(drawers),
    rowsCountFrom: lowest(drawers.map((drawer) => drawer.row)),
    colsCountFrom: lowest(drawers.map((drawer) => drawer.col)),
    cellsOutsideTheLayout: outsideTheLayout(drawers, stored?.layout ?? null),
    keysOut: keysOver(drawers, oldKeysOn),
    loads: loadsOf(drawers, oldKeysOn),
    ifLinked: ifLinked(drawers, own, oldKeysOn),
    itsDrawersToday: match(nameOf(group), drawers, own, oldKeysOn, keysOnToday),
    otherVaultsToday: others(today, keysOnToday),
    otherOldVaults: others(old, oldKeysOn),
  };
};

/** Live and un-returned: what the Keys page counts as out. */
const isOut = (key: Raw): boolean => key['isDeleted'] === false && key['status'] === 'active';

const KEY_FIELDS = ['vault', 'drawer', 'branch', 'company', 'representative'] as const;
const OTHER_KEY_FIELDS = ['handedOverBy', 'handoverDate', 'returnedBy'] as const;

const inBranches = (named: (string | null)[], branches: Set<string>) => {
  const live = named.filter((branch) => branch !== null && branches.has(branch)).length;
  return { live, missing: named.length - live };
};

const legacyKeys = async (
  rows: Raw[],
  old: Drawer[],
  today: Drawer[],
  keysToday: KeysOn,
  branches: Set<string>,
): Promise<LegacyKeys> => {
  const out = rows.filter(isOut);
  const named = (field: (typeof KEY_FIELDS)[number]) => out.map((row) => idIn(row[field]));
  const [vault, company, representative] = await Promise.all([
    standingOf(GoldVaultModel, named('vault')),
    standingOf(GoldCompanyModel, named('company')),
    standingOf(GoldRepresentativeModel, named('representative')),
  ]);
  const oldById = new Map(old.map((drawer) => [drawer.id, drawer]));
  const todayById = new Map(today.map((drawer) => [drawer.id, drawer]));
  // A drawer is its vault and its number; one missing either is only itself.
  const place = (drawer: Drawer) =>
    drawer.number === null || drawer.group === NO_VAULT
      ? drawer.id
      : `${drawer.group}#${String(drawer.number)}`;
  const todayIn = new Map(today.map((drawer) => [place(drawer), drawer]));
  const places = named('drawer').flatMap((id) => {
    const drawer = id === null ? undefined : (oldById.get(id) ?? todayById.get(id));
    return drawer === undefined ? [] : [place(drawer)];
  });
  const several = Object.values(countBy(places, (at) => at)).filter((n) => n > 1);
  const counterparts = places.flatMap((at) => todayIn.get(at) ?? []);
  return {
    rows: rows.length,
    out: out.length,
    returned: rows.filter((row) => row['isDeleted'] === false && row['status'] === 'returned')
      .length,
    deleted: rows.filter((row) => row['isDeleted'] === true).length,
    referenceTypes: Object.fromEntries(
      [...KEY_FIELDS, ...OTHER_KEY_FIELDS].map((field) => [
        field,
        countBy(out, (row) => typeName(row[field])),
      ]),
    ),
    drawer: {
      old: named('drawer').filter((id) => id !== null && oldById.has(id)).length,
      today: named('drawer').filter((id) => id !== null && todayById.has(id)).length,
      missing: out.length - places.length,
    },
    severalOnOneDrawer: {
      drawers: several.length,
      keysOut: several.reduce((sum, n) => sum + n, 0),
    },
    sameDrawerToday: counterparts.length,
    sameDrawerKeyOutToday: counterparts.filter((drawer) => keysToday.has(drawer.id)).length,
    vault: tally(named('vault').map(vault)),
    company: tally(named('company').map(company)),
    representative: tally(named('representative').map(representative)),
    branch: inBranches(named('branch'), branches),
  };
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

/** Every `gold_` collection the database holds, those ECMS has no model for included. */
const goldCollections = async (): Promise<GoldCollection[]> => {
  const { db } = GoldDrawerModel.db;
  if (db === undefined) throw new Error('no database connection');
  const models = new Map(GOLD_MODELS.map((model) => [model.collection.collectionName, model]));
  const stored = await db
    .listCollections({ name: { $regex: /^gold_/ }, type: 'collection' }, { nameOnly: true })
    .toArray();
  const oldest = new Types.ObjectId('000000000000000000000000');
  const born = Types.ObjectId.createFromTime(Date.parse(MODULE_BORN) / 1000);
  const found = await Promise.all(
    stored.map(async ({ name }): Promise<GoldCollection> => {
      const collection = db.collection(name);
      const model = models.get(name);
      const [rows, fromBeforeEcms, fields] = await Promise.all([
        collection.countDocuments({}, READ),
        collection.countDocuments({ _id: { $gte: oldest, $lt: born } }, READ),
        model === undefined ? ({} as Record<string, number>) : undeclaredFields(model, {}),
      ]);
      return {
        collection: name,
        known: model !== undefined,
        rows,
        fromBeforeEcms,
        undeclaredFields: Object.entries(fields).map(([field, n]) => ({ field, rows: n })),
        ...(rows > REFERENCE_ROWS && { readOver: REFERENCE_ROWS }),
      };
    }),
  );
  return found
    .filter((collection) => collection.rows > 0)
    .sort((a, b) => a.collection.localeCompare(b.collection));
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

/** Whether a row says how things stand now: a bar in the vault, a key out, any other live row. */
const inUse = (collection: string, row: Raw): boolean => {
  if (collection === GoldKeyHandoverModel.collection.collectionName) return isOut(row);
  if (collection === GoldBarModel.collection.collectionName && row['status'] !== 'in_vault') {
    return false;
  }
  return row['isDeleted'] === false;
};

/** Read those collections (up to REFERENCE_ROWS rows each) for the ids of the old rows. */
const namedIn = async (
  collections: string[],
  oldDrawers: Set<string>,
  oldKeys: Set<string>,
): Promise<GoldLegacyReport['namedIn']> => {
  const { db } = GoldDrawerModel.db;
  if (db === undefined) throw new Error('no database connection');
  const found = { oldDrawers: new Map<string, NamedIn>(), oldKeys: new Map<string, NamedIn>() };
  for (const name of collections) {
    const rows = db.collection(name).find({}, { sort: { _id: 1 }, limit: REFERENCE_ROWS, ...READ });
    for await (const row of rows) {
      const kind = inUse(name, row) ? 'inUse' : 'other';
      const note = (into: Map<string, NamedIn>, field: string) => {
        const entry = into.get(field) ?? { field, inUse: 0, other: 0 };
        entry[kind] += 1;
        into.set(field, entry);
      };
      for (const [field, value] of Object.entries(row)) {
        if (field === '_id') continue; // the row itself, not a reference to it
        eachId(value, `${name}.${fieldName(field)}`, (path, id) => {
          if (oldDrawers.has(id)) note(found.oldDrawers, path);
          if (oldKeys.has(id)) note(found.oldKeys, path);
        });
      }
    }
  }
  const sorted = (entries: Map<string, NamedIn>) =>
    [...entries.values()].sort((a, b) => a.field.localeCompare(b.field));
  return { oldDrawers: sorted(found.oldDrawers), oldKeys: sorted(found.oldKeys) };
};

/** The comparison, or null when the old system left no row. Reads only; safe to run at any time. */
export const goldLegacyReport = async (): Promise<GoldLegacyReport | null> => {
  const [oldDrawerRows, oldKeyRows] = await Promise.all([
    rowsOf(GoldDrawerModel, { vaultId: NOT_AN_OBJECT_ID }, DRAWER_FIELDS),
    rowsOf(
      GoldKeyHandoverModel,
      { drawerId: NOT_AN_OBJECT_ID },
      Object.fromEntries(
        [...KEY_FIELDS, ...OTHER_KEY_FIELDS, 'status', 'isDeleted'].map((field) => [field, 1]),
      ),
    ),
  ]);
  if (oldDrawerRows.length === 0 && oldKeyRows.length === 0) return null;
  const readOver = Math.max(oldDrawerRows.length, oldKeyRows.length) > REFERENCE_ROWS;
  const old = oldDrawerRows.slice(0, REFERENCE_ROWS).map((row) => drawerOf(row, 'vault'));
  const keyRows = oldKeyRows.slice(0, REFERENCE_ROWS);

  const [todayRows, keysToday, vaultRows, branchMap, collections] = await Promise.all([
    rowsOf(GoldDrawerModel, { vaultId: anObjectId() }, DRAWER_FIELDS),
    rowsOf(
      GoldKeyHandoverModel,
      { ...KEY_OUT, drawerId: anObjectId() },
      { drawerId: 1, vaultId: 1 },
    ),
    rowsOf(GoldVaultModel, {}, { isDeleted: 1, 'layout.rows': 1, 'layout.cols': 1 }),
    branchNames(),
    goldCollections(),
  ]);
  const named = await namedIn(
    collections.map((collection) => collection.collection),
    new Set(old.map((drawer) => drawer.id)),
    new Set(keyRows.map((key) => String(key['_id']).toLowerCase())),
  );

  const today = todayRows.map((row) => drawerOf(row, 'vaultId'));
  const vaults = vaultRows.map(storedVault);
  const branches = new Set(branchMap.keys());
  const byId = (rows: Raw[], field: string): KeysOn =>
    new Map(Object.entries(countBy(rows, (row) => idIn(row[field]) ?? NOT_AN_ID)));
  const oldKeysOut = keyRows.filter(isOut);
  const oldKeysOn = byId(oldKeysOut, 'drawer');
  const ecmsKeysOn = byId(keysToday, 'drawerId');

  const oldByVault = groupBy(old, (drawer) => drawer.group);
  const todayByVault = groupBy(today, (drawer) => drawer.group);
  const bySize = [...oldByVault].sort(
    ([a, x], [b, y]) => y.length - x.length || a.localeCompare(b),
  );
  // A value that is not an id is never shown: those vaults are told apart by a count.
  const unnamed = bySize
    .map(([group]) => group)
    .filter((group) => group !== NO_VAULT && !HEX_ID.test(group));
  const held: Held = {
    old: oldByVault,
    today: todayByVault,
    oldKeysOn,
    keysOnToday: new Map([...oldKeysOn, ...ecmsKeysOn]),
    stored: new Map(vaults.map((vault) => [vault.id, vault])),
    nameOf: (group) => {
      const at = unnamed.indexOf(group);
      return at < 0 ? group : `${NOT_AN_ID} #${String(at + 1)}`;
    },
  };
  const ecmsKeysIn = byId(keysToday, 'vaultId');
  const oldKeysIn = byId(oldKeysOut, 'vault');
  return {
    drawers: old.length,
    ...(readOver && { readOver: REFERENCE_ROWS }),
    vaultsNamed: bySize.filter(([group]) => group !== NO_VAULT).length,
    vaults: bySize.slice(0, VAULTS).map(([group, drawers]) => legacyVault(group, drawers, held)),
    vaultsToday: {
      total: vaults.length,
      list: vaults.slice(0, VAULTS).map((vault) => {
        const drawers = todayByVault.get(vault.id) ?? [];
        return {
          vault: vault.id,
          createdAt: vault.createdAt,
          live: vault.live,
          cellsInLayout: vault.layout === null ? null : vault.layout.rows * vault.layout.cols,
          drawers: drawers.length,
          holdingBars: drawers.filter((drawer) => drawer.holdsBars).length,
          oldDrawers: oldByVault.get(vault.id)?.length ?? 0,
          keysOut: ecmsKeysIn.get(vault.id) ?? 0,
          oldKeysOut: oldKeysIn.get(vault.id) ?? 0,
        };
      }),
    },
    branch: inBranches(
      old.map((drawer) => drawer.branch),
      branches,
    ),
    oldKeys: await legacyKeys(keyRows, old, today, ecmsKeysOn, branches),
    collections,
    namedIn: named,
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
  const { vaults, vaultsToday, oldKeys, collections, namedIn: named, ...totals } = report;
  return [
    ...vaults.map((vault) => line('old drawers, by the vault they name', vault)),
    ...vaultsToday.list.map((vault) => line('a vault of today', vault)),
    line('old keys', oldKeys),
    line('fields holding an old drawer’s or key’s id', named),
    line('gold collections', { collections }),
    line('done', {
      ...totals,
      vaultsToday: vaultsToday.total,
      oldKeys: oldKeys.rows,
      oldKeysOut: oldKeys.out,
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
