// What the gold vault's custody rules find in the stored rows — read at every API boot and written
// to the log, and NOTHING ELSE: this file changes no document and builds no index.
//
// THE RULES. A drawer's cell, and its printed number, are each unique within its vault
// (`ux_vault_cell`, `ux_vault_number`); a drawer's key is out to one delegate at a time
// (`ux_drawer_active_key`). The deploy step builds those indexes (shared/base/index-sync.ts) and,
// when stored rows break one, names at most five groups of at most five ids and moves on. That says
// an index is missing. It does not say what the rows ARE, and in a custody system that is the whole
// question: a row no screen can reach, or a second drawer in a cell somebody stores metal in.
//
// WHY IT EXISTS (2026-12-13). Production's deploy step refused all three indexes — under their old
// names and definitions — on every deploy, on rows whose ids date from 2026-06-24 and 2026-07-07:
// before this module (2026-08-19) or this repository (2026-07-08) existed, so no ECMS code wrote
// them. The log fits two readings, and only the rows can tell them apart:
//
//   · the rows carry NO reference ECMS reads — a drawer with no `vaultId`, a key with no `drawerId`
//     — so a unique index read them all as one vault, or one drawer, called null; or
//   · the rows carry the reference as a STRING (the vault's id written as 24 hex digits, as an
//     export or a copy between systems can leave it), several sharing one value: real duplicates
//     inside one vault, which no ECMS read sees because every read asks for an ObjectId.
//
// The new indexes cover only an ObjectId reference (`anObjectId`, shared/reference-filter.ts), so
// they build over BOTH — and the deploy step's warning goes quiet either way. This report is what
// still tells them apart. Per rule:
//
//   · the rows outside the rule — drawers whose `vaultId` is not an ObjectId, live keys whose
//     `drawerId` is not one — by the BSON TYPE of that reference (`missing`, `null`, `string`, or
//     another type's name); for strings, how many distinct values, how many read as an id, and how
//     many are the id of a stored vault (a stored drawer, for keys) — with up to five of those ids;
//     when they were created (read from the id, by the second: how a scripted load shows itself);
//     the field NAMES they carry that ECMS does not declare; and what still points at them;
//   · the rows that break the rule — grouped as a unique index would group them, except that an
//     ObjectId and its own hex string are one reference. A group in which two or more rows hold
//     the ObjectId is one the index is refused over; a group the index cannot see (every row but at
//     most one names the reference by a string) is reported apart, because the index builds over it
//     and nothing else will say it is there. Each with its size and, for up to five rows, the id,
//     the creation time and what points at it: bars inside, live keys, receiving lines, placements
//     in bar history;
//   · drawers whose vault no screen shows, and live keys on a drawer that is gone;
//   · whether each index exists.
//
// WHAT «POINTS AT IT» MEANS. The ECMS field names only — a bar's `currentDrawerId` and
// `history.toDrawerId`, a receiving line's `drawerId`, a key's `drawerId` — holding the drawer's id
// as an ObjectId or as its hex string. A reference under a field name ECMS does not declare is not
// counted (`undeclaredFields` names such fields on the drawers and keys themselves), so a zero is
// evidence about those names and forms, and about nothing else.
//
// It is what a repair would have to be decided from, and the reason there is none: a drawer in a
// custody system is not deleted, merged or re-pointed on a guess, and the owner has the facts this
// does not. A clean database logs one line.
//
// NO VALUES. Ids (a drawer's, a key's, a vault's), counts, creation times read from the ids, BSON
// type names and field names. Never a drawer number, a cell, a label, a weight or a name — and never
// a string reference that is not shaped like an id (it is counted, and shown as `NOT_AN_ID`). A
// failure is logged by its reason, cut before anything a server message might quote
// (`failureReason`).
import { Types, type Model } from 'mongoose';
import { logger } from '../../infrastructure/logging/logger';
import { failureReason, type ReportLine } from '../../shared/base/index-sync';
import { GoldBarModel } from './bars/bar.model';
import { GoldKeyHandoverModel } from './keys/key-handover.model';
import { GoldReceivingReceiptModel } from './receiving/receiving-receipt.model';
import { anObjectId } from './shared/reference-filter';
import { GoldDrawerModel } from './vaults/drawer.model';
import { GoldVaultModel } from './vaults/vault.model';

/** The longest any one read may run. The collections are small; a stalled read is not. */
export const READ_TIME_LIMIT_MS = 60_000;
const READ = { maxTimeMS: READ_TIME_LIMIT_MS, allowDiskUse: true } as const;
/** As the deploy step: at most five groups named, five rows each. The counts beside them are exact. */
const EXAMPLE_GROUPS = 5;
const EXAMPLE_ROWS = 5;
/** Creation seconds listed for rows a rule does not cover; the row count beside them is exact. */
const CREATION_SECONDS = 20;
const FIELD_NAMES = 20;
/** References are counted over at most this many rows (string values: distinct values); the report
 *  says when it stopped short. */
export const REFERENCE_ROWS = 20_000;

/** How a reference that is a string but not shaped like an id is shown: never by its value. */
export const NOT_AN_ID = '(a string that is not an id)';

/** The indexes this report answers for, by collection. */
export const GOLD_CUSTODY_INDEXES = {
  gold_drawers: ['ux_vault_cell', 'ux_vault_number'],
  gold_key_handovers: ['ux_drawer_active_key'],
} as const;

export interface CreatedInSecond {
  /** The second the ids were minted in (ISO), or null for an id that is not an ObjectId. */
  second: string | null;
  rows: number;
}

export interface DrawerReferences {
  /** Bars stored in the drawer now (`in_vault`, not deleted). */
  barsInside: number;
  /** Times any bar's history records it being PUT in the drawer. */
  barPlacements: number;
  /** Live, un-returned keys naming the drawer. */
  keysOut: number;
  /** Receiving lines naming the drawer, on receipts of any status. */
  receivingLines: number;
  /** Of the references above, how many name the drawer by its id as a STRING, not an ObjectId. */
  byString: number;
}

export interface DrawerRow extends DrawerReferences {
  id: string;
  createdAt: string | null;
}

export interface KeyRow {
  id: string;
  createdAt: string | null;
}

export interface BreachGroup<Row> {
  /** The shared reference — a vault's or a drawer's id — or `NOT_AN_ID`. */
  in: string;
  rows: number;
  /** Rows of the group that name the reference by a string rather than an ObjectId. */
  byString: number;
  /** Up to five rows, oldest id first. */
  sample: Row[];
}

export interface RuleBreaches<Row> {
  /** Every group of rows that share a key the rule allows once. */
  groups: number;
  /** Up to five groups, largest first. */
  examples: BreachGroup<Row>[];
}

export interface StringReferences {
  /** Rows whose reference is a string. */
  rows: number;
  /** Distinct string values among them. */
  values: number;
  /** Of those, values shaped like an id (24 hex digits). */
  idShaped: number;
  /** Of the id-shaped values, those that are the `_id` of a stored vault (for drawers) or drawer
   *  (for keys); the rows carrying them; up to five of those ids. */
  naming: { values: number; rows: number; ids: string[] };
  /** Set when only the first REFERENCE_ROWS distinct values were read. */
  valuesReadOver?: number;
}

export interface OutsideTheRule {
  rows: number;
  /** The rows by the BSON type of the reference: `missing`, `null`, `string`, or another type. */
  referenceTypes: Record<string, number>;
  /** Present when some reference is a string: what the strings are, by count. */
  strings?: StringReferences;
  created: CreatedInSecond[];
  /** Top-level field names these rows carry that the ECMS schema does not declare, and how many. */
  undeclaredFields: Record<string, number>;
}

export interface GoldIntegrityReport {
  indexes: Record<string, boolean>;
  drawers: {
    total: number;
    /** `vaultId` missing, null, a string, or any other type: no vault read returns them. */
    withNoObjectIdVault: OutsideTheRule & {
      references: DrawerReferences;
      /** Set when references were counted over the first REFERENCE_ROWS rows only. */
      referencesCountedOver?: number;
    };
    /** In a vault by id, but one that does not exist, or that no read returns (deleted). */
    inAVaultNoScreenShows: { rows: number; vaultsMissing: number; vaultsNotLive: number };
    /** Groups `ux_vault_cell` is refused over: two or more rows hold the vault as an ObjectId. */
    sharingACell: RuleBreaches<DrawerRow>;
    /** Groups `ux_vault_number` is refused over. */
    sharingANumber: RuleBreaches<DrawerRow>;
    /** Groups sharing a cell that `ux_vault_cell` does not see — the vault named by a string on
     *  all rows but at most one — so it builds over them. */
    sharingACellByString: RuleBreaches<DrawerRow>;
    /** The same, for `ux_vault_number`. */
    sharingANumberByString: RuleBreaches<DrawerRow>;
  };
  keys: {
    /** Live, un-returned handovers — what the Keys page and the board count as out. */
    out: number;
    /** Live keys whose `drawerId` is missing, null, a string or any other type. */
    withNoObjectIdDrawer: OutsideTheRule;
    onADrawerThatIsGone: { rows: number; sample: KeyRow[] };
    /** Groups `ux_drawer_active_key` is refused over. */
    sharingADrawer: RuleBreaches<KeyRow>;
    /** Groups of live keys on one drawer that the index does not see (named by a string). */
    sharingADrawerByString: RuleBreaches<KeyRow>;
  };
}

type Raw = Record<string, unknown>;

export const NOT_AN_OBJECT_ID = { $not: { $type: 'objectId' } };
/** A reference the rule could mean: the ObjectId the index covers, or a string that may hold one. */
const AN_OBJECT_ID_OR_A_STRING = { $type: ['objectId', 'string'] };
export const KEY_OUT = { status: 'active', isDeleted: false };
export const HEX_ID = /^[0-9a-f]{24}$/i;

/** When the id was minted, from the id itself; null for an id that is not an ObjectId. */
export const mintedAt = (id: unknown): string | null =>
  id instanceof Types.ObjectId ? id.getTimestamp().toISOString() : null;

/** A reference as it may be logged: an id (lower-case hex), or `NOT_AN_ID`. Never another value. */
const asId = (value: unknown): string => {
  if (value instanceof Types.ObjectId) return value.toHexString();
  if (typeof value === 'string' && HEX_ID.test(value)) return value.toLowerCase();
  return NOT_AN_ID;
};

const NAMESPACE_NOT_FOUND = 26;

const indexNames = async <T>(model: Model<T>): Promise<string[]> => {
  try {
    const live = await model.collection.listIndexes().toArray();
    return live.map((index) => String(index['name']));
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === NAMESPACE_NOT_FOUND) return [];
    throw error;
  }
};

const createdInSeconds = async <T>(model: Model<T>, match: Raw): Promise<CreatedInSecond[]> => {
  const rows = await model.collection
    .aggregate<{ _id: Date | null; rows: number }>(
      [
        { $match: match },
        {
          $group: {
            _id: { $convert: { input: '$_id', to: 'date', onError: null, onNull: null } },
            rows: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
        { $limit: CREATION_SECONDS },
      ],
      READ,
    )
    .toArray();
  return rows.map((row) => ({
    second: row._id === null ? null : row._id.toISOString(),
    rows: row.rows,
  }));
};

/** A field name fit for a log line: an identifier, nothing that could be somebody's data. */
export const PLAIN_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

export const undeclaredFields = async <T>(
  model: Model<T>,
  match: Raw,
): Promise<Record<string, number>> => {
  const declared = new Set(Object.keys(model.schema.paths).map((path) => path.split('.')[0]));
  declared.add('_id');
  declared.add('__v');
  const rows = await model.collection
    .aggregate<{ _id: unknown; rows: number }>(
      [
        { $match: match },
        { $project: { names: { $map: { input: { $objectToArray: '$$ROOT' }, in: '$$this.k' } } } },
        { $unwind: '$names' },
        { $group: { _id: '$names', rows: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ],
      READ,
    )
    .toArray();
  const named: Record<string, number> = {};
  let others = 0;
  for (const row of rows) {
    if (typeof row._id !== 'string' || declared.has(row._id)) continue;
    if (PLAIN_NAME.test(row._id) && Object.keys(named).length < FIELD_NAMES)
      named[row._id] = row.rows;
    else others += 1;
  }
  if (others > 0) named['(more names)'] = others;
  return named;
};

/** The rows by the BSON type of `field` — the type's name only (`missing` when there is none). */
const referenceTypes = async <T>(
  model: Model<T>,
  match: Raw,
  field: string,
): Promise<Record<string, number>> => {
  const rows = await model.collection
    .aggregate<{ _id: unknown; rows: number }>(
      [
        { $match: match },
        { $group: { _id: { $type: `$${field}` }, rows: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ],
      READ,
    )
    .toArray();
  return Object.fromEntries(rows.map((row) => [String(row._id), row.rows]));
};

/**
 * What the string references in `field` are — counted, never shown — and which of them are the id of
 * a stored `target` row: those are the ones that may be real custody rows no ECMS read can see.
 */
const stringReferences = async <T, U>(
  model: Model<T>,
  match: Raw,
  field: string,
  target: Model<U>,
  rows: number,
): Promise<StringReferences> => {
  const values = await model.collection
    .aggregate<{ _id: string; rows: number }>(
      [
        { $match: { ...match, [field]: { $type: 'string' } } },
        { $group: { _id: `$${field}`, rows: { $sum: 1 } } },
        { $sort: { _id: 1 } },
        { $limit: REFERENCE_ROWS + 1 },
      ],
      READ,
    )
    .toArray();
  const read = values.slice(0, REFERENCE_ROWS);
  const idShaped = read.filter((value) => HEX_ID.test(value._id));
  const hex = [...new Set(idShaped.map((value) => value._id.toLowerCase()))];
  // The target's own `_id`, as stored: an ObjectId, or (from the same kind of copy) its string.
  const named: Raw = { _id: { $in: [...hex.map((id) => new Types.ObjectId(id)), ...hex] } };
  const stored =
    hex.length === 0
      ? []
      : await target.collection
          .find(named, { projection: { _id: 1 }, maxTimeMS: READ_TIME_LIMIT_MS })
          .toArray();
  const storedIds = new Set(stored.map((row) => asId(row._id)));
  const naming = idShaped.filter((value) => storedIds.has(value._id.toLowerCase()));
  return {
    rows,
    values: read.length,
    idShaped: idShaped.length,
    naming: {
      values: naming.length,
      rows: naming.reduce((sum, value) => sum + value.rows, 0),
      ids: [...new Set(naming.map((value) => value._id.toLowerCase()))].slice(0, EXAMPLE_ROWS),
    },
    ...(values.length > REFERENCE_ROWS && { valuesReadOver: REFERENCE_ROWS }),
  };
};

const outsideTheRule = async <T, U>(
  model: Model<T>,
  match: Raw,
  field: string,
  target: Model<U>,
): Promise<OutsideTheRule> => {
  const rows = await model.collection.countDocuments(match, { maxTimeMS: READ_TIME_LIMIT_MS });
  if (rows === 0) return { rows, referenceTypes: {}, created: [], undeclaredFields: {} };
  const [types, created, fields] = await Promise.all([
    referenceTypes(model, match, field),
    createdInSeconds(model, match),
    undeclaredFields(model, match),
  ]);
  const strings = types['string'] ?? 0;
  return {
    rows,
    referenceTypes: types,
    ...(strings > 0 && { strings: await stringReferences(model, match, field, target, strings) }),
    created,
    undeclaredFields: fields,
  };
};

const noReferences = (): DrawerReferences => ({
  barsInside: 0,
  barPlacements: 0,
  keysOut: 0,
  receivingLines: 0,
  byString: 0,
});

/**
 * Per drawer id: what still points at it, through the ECMS field names, by the id as an ObjectId
 * or as its hex string. One read per kind of reference, for all of them.
 */
const drawerReferences = async (ids: unknown[]): Promise<Map<string, DrawerReferences>> => {
  const references = new Map<string, DrawerReferences>();
  const of = (id: unknown): DrawerReferences => {
    const key = String(id).toLowerCase();
    const found = references.get(key) ?? noReferences();
    references.set(key, found);
    return found;
  };
  for (const id of ids) of(id);
  if (ids.length === 0) return references;
  const forms = [...ids, ...new Set(ids.map((id) => String(id)))];
  const counted = async <T>(model: Model<T>, pipeline: Raw[]) =>
    model.collection.aggregate<{ _id: unknown; n: number }>(pipeline, READ).toArray();
  const [inside, placements, keys, lines] = await Promise.all([
    counted(GoldBarModel, [
      { $match: { currentDrawerId: { $in: forms }, status: 'in_vault', isDeleted: false } },
      { $group: { _id: '$currentDrawerId', n: { $sum: 1 } } },
    ]),
    counted(GoldBarModel, [
      { $match: { 'history.toDrawerId': { $in: forms } } },
      { $unwind: '$history' },
      { $match: { 'history.toDrawerId': { $in: forms } } },
      { $group: { _id: '$history.toDrawerId', n: { $sum: 1 } } },
    ]),
    counted(GoldKeyHandoverModel, [
      { $match: { ...KEY_OUT, drawerId: { $in: forms } } },
      { $group: { _id: '$drawerId', n: { $sum: 1 } } },
    ]),
    counted(GoldReceivingReceiptModel, [
      { $match: { 'lines.drawerId': { $in: forms } } },
      { $unwind: '$lines' },
      { $match: { 'lines.drawerId': { $in: forms } } },
      { $group: { _id: '$lines.drawerId', n: { $sum: 1 } } },
    ]),
  ]);
  const add = (rows: { _id: unknown; n: number }[], kind: keyof DrawerReferences) => {
    for (const row of rows) {
      const found = of(row._id);
      found[kind] += row.n;
      if (typeof row._id === 'string') found.byString += row.n;
    }
  };
  add(inside, 'barsInside');
  add(placements, 'barPlacements');
  add(keys, 'keysOut');
  add(lines, 'receivingLines');
  return references;
};

const total = (references: Iterable<DrawerReferences>): DrawerReferences => {
  const sum = noReferences();
  for (const r of references) {
    sum.barsInside += r.barsInside;
    sum.barPlacements += r.barPlacements;
    sum.keysOut += r.keysOut;
    sum.receivingLines += r.receivingLines;
    sum.byString += r.byString;
  }
  return sum;
};

interface FoundGroups {
  groups: number;
  examples: { in: string; rows: number; byString: number; ids: unknown[] }[];
}

/**
 * Groups of rows sharing a key the rule allows once — the grouping a unique index makes (a missing
 * field and a null are one key), over the rows whose reference is an ObjectId or a string, with an
 * ObjectId and its hex string read as one reference. Split by what the partial index sees: groups in
 * which two or more rows hold the ObjectId (it is refused over them), and the rest (it builds over
 * them, since it covers no string). Ids come back oldest first.
 */
const breaches = async <T>(
  model: Model<T>,
  scope: Raw,
  key: Record<string, string>,
  reference: string,
): Promise<{ refused: FoundGroups; unseen: FoundGroups }> => {
  const groupKey = Object.fromEntries(
    Object.entries(key).map(([alias, field]) => [
      alias,
      field === reference ? { $toString: `$${field}` } : { $ifNull: [`$${field}`, null] },
    ]),
  );
  const examples = [
    { $limit: EXAMPLE_GROUPS },
    {
      $project: {
        rows: 1,
        byString: { $subtract: ['$rows', '$indexed'] },
        ids: { $slice: [{ $sortArray: { input: '$ids', sortBy: 1 } }, EXAMPLE_ROWS] },
      },
    },
  ];
  const refused = { $match: { indexed: { $gt: 1 } } };
  const unseen = { $match: { indexed: { $lte: 1 } } };
  type Example = { _id: Record<string, unknown>; rows: number; byString: number; ids: unknown[] };
  const [result] = await model.collection
    .aggregate<{
      refusedCount: { n: number }[];
      refused: Example[];
      unseenCount: { n: number }[];
      unseen: Example[];
    }>(
      [
        { $match: { ...scope, [reference]: AN_OBJECT_ID_OR_A_STRING } },
        {
          $group: {
            _id: groupKey,
            rows: { $sum: 1 },
            indexed: {
              $sum: { $cond: [{ $eq: [{ $type: `$${reference}` }, 'objectId'] }, 1, 0] },
            },
            ids: { $push: '$_id' },
          },
        },
        { $match: { rows: { $gt: 1 } } },
        { $sort: { rows: -1, _id: 1 } },
        {
          $facet: {
            refusedCount: [refused, { $count: 'n' }],
            refused: [refused, ...examples],
            unseenCount: [unseen, { $count: 'n' }],
            unseen: [unseen, ...examples],
          },
        },
      ],
      READ,
    )
    .toArray();
  const alias = Object.entries(key).find(([, field]) => field === reference)?.[0] ?? '';
  const found = (count: { n: number }[] | undefined, groups: Example[] | undefined) => ({
    groups: count?.[0]?.n ?? 0,
    examples: (groups ?? []).map((group) => ({
      in: asId(group._id[alias]),
      rows: group.rows,
      byString: group.byString,
      ids: group.ids,
    })),
  });
  return {
    refused: found(result?.refusedCount, result?.refused),
    unseen: found(result?.unseenCount, result?.unseen),
  };
};

const drawerBreaches = async (
  key: Record<string, string>,
): Promise<{ refused: RuleBreaches<DrawerRow>; unseen: RuleBreaches<DrawerRow> }> => {
  const found = await breaches(GoldDrawerModel, {}, key, 'vaultId');
  const references = await drawerReferences(
    [...found.refused.examples, ...found.unseen.examples].flatMap((group) => group.ids),
  );
  const withReferences = (groups: FoundGroups): RuleBreaches<DrawerRow> => ({
    groups: groups.groups,
    examples: groups.examples.map((group) => ({
      in: group.in,
      rows: group.rows,
      byString: group.byString,
      sample: group.ids.map((id) => ({
        id: String(id),
        createdAt: mintedAt(id),
        ...(references.get(String(id).toLowerCase()) ?? noReferences()),
      })),
    })),
  });
  return { refused: withReferences(found.refused), unseen: withReferences(found.unseen) };
};

const keyRows = (groups: FoundGroups): RuleBreaches<KeyRow> => ({
  groups: groups.groups,
  examples: groups.examples.map((group) => ({
    in: group.in,
    rows: group.rows,
    byString: group.byString,
    sample: group.ids.map((id) => ({ id: String(id), createdAt: mintedAt(id) })),
  })),
});

const vaultsNoScreenShows = async (): Promise<
  GoldIntegrityReport['drawers']['inAVaultNoScreenShows']
> => {
  const vaultIds = (await GoldDrawerModel.collection.distinct(
    'vaultId',
    { vaultId: anObjectId() },
    { maxTimeMS: READ_TIME_LIMIT_MS },
  )) as Types.ObjectId[];
  if (vaultIds.length === 0) return { rows: 0, vaultsMissing: 0, vaultsNotLive: 0 };
  const vaults = await GoldVaultModel.collection
    .find(
      { _id: { $in: vaultIds } },
      {
        projection: { _id: 1, isDeleted: 1 },
        maxTimeMS: READ_TIME_LIMIT_MS,
      },
    )
    .toArray();
  const stored = new Map(vaults.map((vault) => [String(vault._id), vault['isDeleted']]));
  const missing = vaultIds.filter((id) => !stored.has(String(id)));
  // Every vault read filters `isDeleted: false`, so a vault without it is as unreachable as a
  // deleted one.
  const notLive = vaultIds.filter(
    (id) => stored.has(String(id)) && stored.get(String(id)) !== false,
  );
  const unreachable = [...missing, ...notLive];
  const rows =
    unreachable.length === 0
      ? 0
      : await GoldDrawerModel.collection.countDocuments(
          { vaultId: { $in: unreachable } },
          { maxTimeMS: READ_TIME_LIMIT_MS },
        );
  return { rows, vaultsMissing: missing.length, vaultsNotLive: notLive.length };
};

const keysOnAGoneDrawer = async (): Promise<GoldIntegrityReport['keys']['onADrawerThatIsGone']> => {
  const drawerIds = (await GoldKeyHandoverModel.collection.distinct(
    'drawerId',
    { ...KEY_OUT, drawerId: anObjectId() },
    { maxTimeMS: READ_TIME_LIMIT_MS },
  )) as Types.ObjectId[];
  if (drawerIds.length === 0) return { rows: 0, sample: [] };
  const drawers = await GoldDrawerModel.collection
    .find(
      { _id: { $in: drawerIds } },
      {
        projection: { _id: 1 },
        maxTimeMS: READ_TIME_LIMIT_MS,
      },
    )
    .toArray();
  const stored = new Set(drawers.map((drawer) => String(drawer._id)));
  const gone = drawerIds.filter((id) => !stored.has(String(id)));
  if (gone.length === 0) return { rows: 0, sample: [] };
  const match = { ...KEY_OUT, drawerId: { $in: gone } };
  const [rows, sample] = await Promise.all([
    GoldKeyHandoverModel.collection.countDocuments(match, { maxTimeMS: READ_TIME_LIMIT_MS }),
    GoldKeyHandoverModel.collection
      .find(match, {
        projection: { _id: 1 },
        sort: { _id: 1 },
        limit: EXAMPLE_ROWS,
        maxTimeMS: READ_TIME_LIMIT_MS,
      })
      .toArray(),
  ]);
  return {
    rows,
    sample: sample.map((key) => ({ id: String(key._id), createdAt: mintedAt(key._id) })),
  };
};

/** The whole report. Reads only; safe to run at any time, as often as wanted. */
export const goldIntegrityReport = async (): Promise<GoldIntegrityReport> => {
  const drawers = GoldDrawerModel;
  const keys = GoldKeyHandoverModel;
  const noObjectIdVault = { vaultId: NOT_AN_OBJECT_ID };
  const noObjectIdDrawer = { ...KEY_OUT, drawerId: NOT_AN_OBJECT_ID };

  const [drawerIndexes, keyIndexes] = await Promise.all([indexNames(drawers), indexNames(keys)]);
  const indexes: Record<string, boolean> = {};
  for (const name of GOLD_CUSTODY_INDEXES.gold_drawers)
    indexes[name] = drawerIndexes.includes(name);
  for (const name of GOLD_CUSTODY_INDEXES.gold_key_handovers) {
    indexes[name] = keyIndexes.includes(name);
  }

  const [drawerTotal, outsideVaults, outsideIds, unreachableVaults, cells, numbers] =
    await Promise.all([
      GoldDrawerModel.collection.countDocuments({}, { maxTimeMS: READ_TIME_LIMIT_MS }),
      outsideTheRule(drawers, noObjectIdVault, 'vaultId', GoldVaultModel),
      GoldDrawerModel.collection
        .find(noObjectIdVault, {
          projection: { _id: 1 },
          sort: { _id: 1 },
          limit: REFERENCE_ROWS + 1,
          maxTimeMS: READ_TIME_LIMIT_MS,
        })
        .toArray(),
      vaultsNoScreenShows(),
      drawerBreaches({ v: 'vaultId', r: 'row', c: 'col' }),
      drawerBreaches({ v: 'vaultId', n: 'number' }),
    ]);
  const counted = outsideIds.slice(0, REFERENCE_ROWS).map((row) => row._id as unknown);
  const outsideReferences = total((await drawerReferences(counted)).values());

  const [keysOut, keysOnNoDrawer, keysOnGoneDrawer, sharedDrawers] = await Promise.all([
    GoldKeyHandoverModel.collection.countDocuments(KEY_OUT, { maxTimeMS: READ_TIME_LIMIT_MS }),
    outsideTheRule(keys, noObjectIdDrawer, 'drawerId', GoldDrawerModel),
    keysOnAGoneDrawer(),
    breaches(keys, KEY_OUT, { d: 'drawerId' }, 'drawerId'),
  ]);

  return {
    indexes,
    drawers: {
      total: drawerTotal,
      withNoObjectIdVault: {
        ...outsideVaults,
        references: outsideReferences,
        ...(outsideIds.length > REFERENCE_ROWS && { referencesCountedOver: REFERENCE_ROWS }),
      },
      inAVaultNoScreenShows: unreachableVaults,
      sharingACell: cells.refused,
      sharingANumber: numbers.refused,
      sharingACellByString: cells.unseen,
      sharingANumberByString: numbers.unseen,
    },
    keys: {
      out: keysOut,
      withNoObjectIdDrawer: keysOnNoDrawer,
      onADrawerThatIsGone: keysOnGoneDrawer,
      sharingADrawer: keyRows(sharedDrawers.refused),
      sharingADrawerByString: keyRows(sharedDrawers.unseen),
    },
  };
};

const UNCHANGED = 'nothing was changed';

/** The log lines for a report: one per finding, at warn, and always a closing summary at info. */
export const integrityLines = (report: GoldIntegrityReport): ReportLine[] => {
  const lines: ReportLine[] = [];
  const warn = (when: boolean, msg: string, fields: object) => {
    if (when) lines.push({ level: 'warn', msg: `gold integrity: ${msg}; ${UNCHANGED}`, fields });
  };
  const { drawers, keys } = report;
  warn(
    drawers.withNoObjectIdVault.rows > 0,
    'drawers with no ObjectId vault reference — no vault board shows them and the vault rules do not cover them (referenceTypes says whether the reference is missing, null or a string)',
    drawers.withNoObjectIdVault,
  );
  warn(
    (drawers.withNoObjectIdVault.strings?.naming.values ?? 0) > 0,
    'drawers naming a stored vault by its id as a string — they may be drawers of that vault, yet no vault board shows them and ux_vault_cell / ux_vault_number do not cover them',
    drawers.withNoObjectIdVault.strings ?? {},
  );
  warn(
    drawers.inAVaultNoScreenShows.rows > 0,
    'drawers of a vault that does not exist or is deleted',
    drawers.inAVaultNoScreenShows,
  );
  warn(
    drawers.sharingACell.groups > 0,
    'drawers sharing a cell of one vault — ux_vault_cell cannot be built until the owner resolves them',
    drawers.sharingACell,
  );
  warn(
    drawers.sharingANumber.groups > 0,
    'drawers sharing a number in one vault — ux_vault_number cannot be built until the owner resolves them',
    drawers.sharingANumber,
  );
  warn(
    drawers.sharingACellByString.groups > 0,
    'drawers sharing a cell of one vault, the vault named by a string id — ux_vault_cell does not cover them and builds over them, so only this report shows them',
    drawers.sharingACellByString,
  );
  warn(
    drawers.sharingANumberByString.groups > 0,
    'drawers sharing a number in one vault, the vault named by a string id — ux_vault_number does not cover them and builds over them, so only this report shows them',
    drawers.sharingANumberByString,
  );
  warn(
    keys.withNoObjectIdDrawer.rows > 0,
    'keys out with no ObjectId drawer reference — one key per drawer does not cover them, and the Keys page counts them as out (referenceTypes says whether the reference is missing, null or a string)',
    keys.withNoObjectIdDrawer,
  );
  warn(
    (keys.withNoObjectIdDrawer.strings?.naming.values ?? 0) > 0,
    'keys out naming a stored drawer by its id as a string — they may be keys of that drawer, yet neither the handover check nor ux_drawer_active_key sees them, so the key of that drawer can be handed over again',
    keys.withNoObjectIdDrawer.strings ?? {},
  );
  warn(
    keys.onADrawerThatIsGone.rows > 0,
    'keys out on a drawer that no longer exists',
    keys.onADrawerThatIsGone,
  );
  warn(
    keys.sharingADrawer.groups > 0,
    'drawers with more than one key out — ux_drawer_active_key cannot be built until the owner resolves them',
    keys.sharingADrawer,
  );
  warn(
    keys.sharingADrawerByString.groups > 0,
    'drawers with more than one key out, the drawer named by a string id — ux_drawer_active_key does not cover them and builds over them, so only this report shows them',
    keys.sharingADrawerByString,
  );
  lines.push({
    level: 'info',
    msg: 'gold integrity: done',
    fields: {
      findings: lines.length,
      drawers: drawers.total,
      keysOut: keys.out,
      // A missing index with no breach above is the deploy step's to build on its next run.
      indexes: report.indexes,
    },
  });
  return lines;
};

/** Read the report and log it. Never throws: a report that cannot be read is logged as such. */
export const runGoldIntegrityReport = async (): Promise<void> => {
  try {
    for (const line of integrityLines(await goldIntegrityReport())) {
      logger[line.level](line.fields, line.msg);
    }
  } catch (error) {
    logger.warn(
      { reason: failureReason(error) },
      `gold integrity: the report could not be read; ${UNCHANGED}`,
    );
  }
};

/** At boot, NOT awaited: a read over the gold collections must not stand before /health/ready. */
export const startGoldIntegrityReport = (): void => {
  void runGoldIntegrityReport();
};
