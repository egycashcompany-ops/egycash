// The only place data scopes are enforced (ADR-004, ADR-015): every feature
// repository extends this class, so `own | branch | organization` filtering is
// automatic and identical everywhere. Repositories accept typed filters only —
// never raw user input (NoSQL-injection defense).
import {
  Types,
  type ApplyBasicCreateCasting,
  type ClientSession,
  type DeepPartial,
  type QueryFilter,
  type Model,
  type PipelineStage,
  type Require_id,
  type UpdateQuery,
} from 'mongoose';
import { MAX_PAGE_SIZE, type Paginated } from '@ecms/contracts';
import { ConflictError, NotFoundError, StaleDocumentError } from '../errors';
import { type ScopeSelector } from '../types';
import { type BaseDocFields } from './base.model';
import { orgScopeMatch } from './org-scope-match';

export interface BaseRepositoryOptions {
  /** Dot path of the branch scoping field (e.g. `branchId`, `organization.branchId`). */
  branchField?: string;
  /** Dot path of the department scoping field; enables the `department` scope. */
  departmentField?: string;
  /** Dot path of the section scoping field; enables the `section` scope. */
  sectionField?: string;
  /** Collection carries the standard `assignees` array (Review R17). */
  hasAssignees?: boolean;
  /**
   * Dot path of a denormalized SUBJECT-user field (Leave design C1-R): `own` scope then
   * matches records the caller created OR is the subject of (e.g. leave requests carry
   * `employeeUserId`). Opt-in per collection, like the org-scope fields above.
   */
  ownerUserField?: string;
  /** Business data soft-deletes by default; operational collections may opt out. */
  softDelete?: boolean;
  /**
   * A row filed in NO unit is visible to every caller who may read this collection — for a
   * collection where «not placed yet» is a real state rather than a data fault. Recruitment is the
   * one: a candidate who applies on the public page picks no branch, and HR fills one in during
   * screening. See `includeUnplaced` in `org-scope-match.ts` for the bug that found it and for
   * what it deliberately does NOT widen.
   */
  includeUnplaced?: boolean;
}

export interface ListParams<T> {
  filter?: QueryFilter<T>;
  page: number;
  pageSize: number;
  sortBy?: string | undefined;
  sortDir?: 'asc' | 'desc' | undefined;
  /**
   * SEVERAL columns, in precedence order — «انا عاوز اقدر اعمل الاتنين مع بعض»: the licences that
   * lapse first AND, within a day, the car code. Opt-in and additive: a caller that passes only
   * `sortBy`/`sortDir` sorts exactly as it always did, which is every caller outside Fleet.
   *
   * Filtered through `sortableFields` one entry at a time, so an unknown column is dropped
   * without taking the known ones down with it.
   */
  sorts?: readonly { by: string; dir: 'asc' | 'desc' }[];
  /** Whitelist — unknown sort fields fall back to createdAt (API Standards §4). */
  sortableFields?: readonly string[];
  /**
   * Sort keys that are NOT fields of this collection — they are joined in, or computed.
   *
   * «رتب العربيات على حسب النوع»: the registry stores a `typeId`, and what the reader orders by is
   * the type's NAME, which lives in another collection. Sorting the fetched page by it would order
   * twenty-five rows out of two hundred, so the join has to happen before the page is cut — which
   * means an aggregation, and this is what asks for one.
   *
   * Declared per repository beside `sortableFields`, never taken from the query: a caller cannot
   * name a collection, only a key the repository has already published.
   */
  sortDerived?: readonly SortDerivedField[];
  scope?: ScopeSelector;
}

/**
 * One sort key that has to be derived before the page is cut.
 *
 * Either JOINED — `from`/`localField`/`pick` name another collection's field — or COMPUTED, where
 * `expression` is an aggregation expression over this document («المتبقي», which is three stored
 * figures and a subtraction). Exactly one of the two, and the key is a name of the repository's
 * own choosing: it appears in `sortableFields` and nowhere in the stored document.
 */
export interface SortDerivedField {
  /** The sortable key, as the screen asks for it — e.g. `vehicleCode`, `typeName`, `remaining`. */
  key: string;
  /** The collection to join, for a joined key. */
  from?: string;
  /** The reference field on THIS document — e.g. `vehicleId`. Joined against `foreignField`. */
  localField?: string;
  /**
   * The joined document's side of the reference; `_id` unless the reference points the other way —
   * a record that names THIS document (`offerId`). Only live (not deleted) ones are joined then.
   */
  foreignField?: string;
  /** The joined document's field to order by — e.g. `code`, or a dotted `name.ar`. */
  pick?: string;
  /** An aggregation expression, for a computed key. */
  expression?: unknown;
  /**
   * How the derived value is ORDERED, when its own value is not the order.
   *
   * An aggregation expression over the key just added — `$vehicleCode`, say — whose result
   * replaces it for the `$sort` alone. A joined car code is text, and a fleet is not read in text
   * order («9» after «150»); this is where a JOINED key gets a rule without the join itself
   * learning one.
   *
   * Applied AFTER the missing-value flag, on purpose: the flag asks whether the joined value was
   * there at all, and a transform that turned null into a string would answer that question wrong
   * for every row whose reference no longer resolves.
   */
  order?: unknown;
}

interface WriteMeta {
  by: string | null;
  session?: ClientSession | undefined;
}

/**
 * What `createManyUnordered` wrote. Every input row is in exactly one of the two lists — when the
 * call returns at all: a row that failed for any other reason makes it throw `PartialCreateError`,
 * which carries this same shape for the rows that did land.
 */
export interface CreateManyResult<T> {
  /**
   * The rows written, in input order: each one's index in the input and the stored document — a
   * plain object, exactly as `create` returns it.
   */
  inserted: { index: number; doc: T }[];
  /** Input indexes a unique index refused (E11000), ascending. Nothing of them was written. */
  duplicateIndexes: number[];
}

/**
 * `createManyUnordered` hit a failure that is NOT a duplicate key — a validation error, a write
 * error of another kind. The batch is unordered, so the other rows were written all the same, and
 * they are in the database whatever the caller does next: `result` names them (and any duplicates)
 * so the caller can audit them BEFORE rethrowing `cause`, the error `insertMany` threw.
 *
 * Thrown only when the error says which rows landed. One that cannot — the connection dropped, a
 * write concern failed — is rethrown as it is, claiming nothing: the same answer `create` gives
 * about the row it was writing when the connection went.
 */
export class PartialCreateError<T> extends Error {
  readonly result: CreateManyResult<T>;

  constructor(result: CreateManyResult<T>, cause: unknown) {
    super('Bulk create failed part-way — the rows it wrote are in `result`', { cause });
    this.name = 'PartialCreateError';
    this.result = result;
  }
}

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000;

/**
 * The code of one row's write error. Mongoose 8 remaps each driver `WriteError` to the row's INPUT
 * index with `{ ...writeError, index }` — and the spread keeps only own properties, so the driver's
 * `code` getter is gone and the code survives only on the raw `err`. Both shapes are read, so a
 * Mongoose that stops remapping does not turn every duplicate into a failure.
 */
const writeErrorCode = (entry: unknown): unknown => {
  const row = entry as { code?: unknown; err?: { code?: unknown } | null };
  return row.code ?? row.err?.code;
};

const isHydratedDocument = (value: unknown): value is { toObject: () => unknown } =>
  typeof value === 'object' &&
  value !== null &&
  !(value instanceof Error) &&
  typeof (value as { toObject?: unknown }).toObject === 'function';

/**
 * Read an unordered `insertMany` failure row by row: which rows landed, which a unique index
 * refused, and whether anything ELSE failed. Null when the error carries no per-row verdict.
 *
 * Mongoose's own bookkeeping is the source (8.x, `Model.$__insertMany`): `results` holds, per INPUT
 * index, the hydrated document, the row's validation error, or its remapped write error; and
 * `writeErrors` names the refused rows by input index (remapped — the driver counts only the rows
 * that passed validation). A driver error with no `writeErrors` (a dropped connection, a write
 * concern) leaves every row's document in `results` whether it landed or not, so it is no verdict.
 */
const settleBulkInsert = <T>(
  error: unknown,
  count: number,
): { result: CreateManyResult<T>; failed: boolean } | null => {
  if (typeof error !== 'object' || error === null) return null;
  const { writeErrors, results, name } = error as {
    writeErrors?: unknown;
    results?: unknown;
    name?: unknown;
  };
  if (!Array.isArray(results) || results.length !== count) return null;
  const rowErrors: unknown[] = Array.isArray(writeErrors) ? writeErrors : [];
  // Validation refused some rows and every other row was written — Mongoose's own error for it.
  const validationOnly = name === 'MongooseBulkWriteError';
  if (rowErrors.length === 0 && !validationOnly) return null;

  const refused = new Map<number, unknown>();
  for (const entry of rowErrors) {
    const index = (entry as { index?: unknown }).index;
    if (typeof index === 'number') refused.set(index, writeErrorCode(entry));
  }
  const inserted: CreateManyResult<T>['inserted'] = [];
  const duplicateIndexes: number[] = [];
  let failed = false;
  results.forEach((row: unknown, index) => {
    if (refused.has(index)) {
      if (refused.get(index) === 11000) duplicateIndexes.push(index);
      else failed = true;
    } else if (isHydratedDocument(row)) {
      inserted.push({ index, doc: row.toObject() as T });
    } else {
      failed = true; // its validation error
    }
  });
  return { result: { inserted, duplicateIndexes }, failed };
};

/**
 * Turn `E11000` into a message that says WHICH constraint was violated.
 *
 * A bare "Duplicate resource" names nothing, and a collection carries several unique indexes: told
 * only that something was duplicate, the reader has to guess which, and a bulk operation makes that
 * guess thousands of times. The go-live workforce import cost three diagnostic rounds to a message
 * that could have answered it in one.
 *
 * The FIELD NAMES are reported, never the values. The names are schema — safe in a 409 body — while
 * the values are somebody's data, and this message reaches API clients.
 */
const duplicateFieldNames = (error: unknown): string[] => {
  const pattern = (error as { keyPattern?: Record<string, unknown> | null }).keyPattern;
  return typeof pattern === 'object' && pattern !== null ? Object.keys(pattern) : [];
};

const duplicateMessage = (error: unknown): string | undefined => {
  const fields = duplicateFieldNames(error);
  if (fields.length === 0) return undefined; // keep ConflictError's default
  return `Duplicate resource — another record already holds this ${fields.join(' + ')}`;
};

/** Exported for its spec: the value-redaction rule is worth pinning, and it is a pure function. */
export const duplicateMessageForTest = duplicateMessage;

export class BaseRepository<T extends BaseDocFields> {
  constructor(
    protected readonly model: Model<T>,
    protected readonly options: BaseRepositoryOptions = {},
  ) {}

  protected scopeFilter(selector: ScopeSelector | undefined): QueryFilter<T> {
    if (selector === undefined || selector.scope === 'organization') return {};
    // Hierarchical scopes filter by the units the caller's grant reaches (branch ⊃ department ⊃
    // section) — `orgScopeMatch` is the one place that rule is spelled, shared with the reads that
    // cannot come through here (aggregations, joins). Filtering by departmentId naturally includes
    // every section under it; branch includes the whole branch — the business rule for each scope.
    const hierarchical = orgScopeMatch(
      selector,
      {
        ...(this.options.branchField === undefined ? {} : { branch: this.options.branchField }),
        ...(this.options.departmentField === undefined ? {} : { department: this.options.departmentField }),
        ...(this.options.sectionField === undefined ? {} : { section: this.options.sectionField }),
      },
      { ...(this.options.includeUnplaced === true ? { includeUnplaced: true } : {}) },
    );
    if (hierarchical !== undefined) return hierarchical as QueryFilter<T>;
    // own: records the user created, is assigned to (Review R17), or is the subject of (C1-R)
    const userId = new Types.ObjectId(selector.userId);
    const ors: QueryFilter<T>[] = [{ createdBy: userId } as QueryFilter<T>];
    if (this.options.hasAssignees === true) {
      ors.push({ 'assignees.userId': userId } as QueryFilter<T>);
    }
    if (this.options.ownerUserField !== undefined) {
      ors.push({ [this.options.ownerUserField]: userId } as QueryFilter<T>);
    }
    return { $or: ors } as QueryFilter<T>;
  }

  protected baseFilter(scope?: ScopeSelector, extra?: QueryFilter<T>): QueryFilter<T> {
    const clauses: QueryFilter<T>[] = [];
    if (this.options.softDelete !== false) clauses.push({ isDeleted: false } as QueryFilter<T>);
    const scoped = this.scopeFilter(scope);
    if (Object.keys(scoped).length > 0) clauses.push(scoped);
    if (extra !== undefined && Object.keys(extra).length > 0) clauses.push(extra);
    if (clauses.length === 0) return {};
    if (clauses.length === 1) return clauses[0] as QueryFilter<T>;
    return { $and: clauses } as QueryFilter<T>;
  }

  /**
   * The live documents that EVERY one of these selectors reaches — for a screen narrowed by two
   * grants at once, where the wider of the two must not decide.
   */
  visibleTo(scopes: readonly ScopeSelector[]): QueryFilter<T> {
    const narrowed = scopes
      .map((scope) => this.scopeFilter(scope))
      .filter((filter) => Object.keys(filter).length > 0);
    return this.baseFilter(
      undefined,
      narrowed.length === 0 ? undefined : ({ $and: narrowed } as QueryFilter<T>),
    );
  }

  async findById(id: string, scope?: ScopeSelector): Promise<T | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.model
      .findOne(this.baseFilter(scope, { _id: new Types.ObjectId(id) } as QueryFilter<T>))
      .lean<T>()
      .exec();
  }

  async getById(id: string, scope?: ScopeSelector): Promise<T> {
    const doc = await this.findById(id, scope);
    if (doc === null) throw new NotFoundError();
    return doc;
  }

  async findOne(filter: QueryFilter<T>, scope?: ScopeSelector): Promise<T | null> {
    return this.model.findOne(this.baseFilter(scope, filter)).lean<T>().exec();
  }

  /**
   * Every document whose id is in `ids`, in ANY state and without scope.
   *
   * For resolving references, not for browsing: the caller already holds the ids, so scope was
   * decided when the referencing row was read. Soft-deleted rows are included on purpose — an
   * employee filed under a section that has since been retired must still show that section's
   * name, not a blank. Order is not guaranteed; callers build a map.
   */
  async findByIdsSystem(ids: readonly string[]): Promise<T[]> {
    const distinct = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id));
    if (distinct.length === 0) return [];
    return this.model
      .find({ _id: { $in: distinct.map((id) => new Types.ObjectId(id)) } } as QueryFilter<T>)
      .lean<T[]>()
      .exec();
  }

  async exists(filter: QueryFilter<T>): Promise<boolean> {
    const found = await this.model.exists(this.baseFilter(undefined, filter)).exec();
    return found !== null;
  }

  async count(filter: QueryFilter<T> = {}, scope?: ScopeSelector): Promise<number> {
    return this.model.countDocuments(this.baseFilter(scope, filter)).exec();
  }

  /**
   * One `$group` producing every status bucket at once, scope- and soft-delete-aware. Callers that
   * need per-status numbers use this instead of a count per status, so a queue dashboard costs one
   * round trip per collection rather than one per bucket.
   */
  async countByStatus(
    filter: QueryFilter<T> = {},
    scope?: ScopeSelector,
  ): Promise<Record<string, number>> {
    const rows = await this.model
      .aggregate<{ _id: string; count: number }>([
        { $match: this.baseFilter(scope, filter) },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ])
      .exec();
    return Object.fromEntries(rows.map((r) => [String(r._id), r.count]));
  }

  /**
   * The same `$group`, split by a second key as well — the per-stage / per-phase form of
   * `countByStatus`. Returns `{ [groupId]: { [status]: count } }`.
   */
  async countByStatusGrouped(
    groupField: string,
    filter: QueryFilter<T> = {},
    scope?: ScopeSelector,
  ): Promise<Record<string, Record<string, number>>> {
    const rows = await this.model
      .aggregate<{ _id: { group: unknown; status: string }; count: number }>([
        { $match: this.baseFilter(scope, filter) },
        { $group: { _id: { group: `$${groupField}`, status: '$status' }, count: { $sum: 1 } } },
      ])
      .exec();
    const out: Record<string, Record<string, number>> = {};
    for (const row of rows) {
      const key = String(row._id.group);
      out[key] = { ...(out[key] ?? {}), [String(row._id.status)]: row.count };
    }
    return out;
  }

  /**
   * How many live documents hold each value of `field` — a figure split by branch in ONE
   * aggregation, so twenty branches cost one read rather than twenty counts. `null` holds the
   * documents with no value there. `aggregate` casts nothing: ids and dates in `filter` come as
   * ObjectIds and Dates.
   */
  async countBy(
    field: string,
    filter: QueryFilter<T> = {},
    scope?: ScopeSelector,
  ): Promise<{ id: string | null; count: number }[]> {
    const rows = await this.model
      .aggregate<{ _id: unknown; count: number }>([
        { $match: this.baseFilter(scope, filter) },
        { $group: { _id: { $ifNull: [`$${field}`, null] }, count: { $sum: 1 } } },
      ])
      .exec();
    return rows.map((row) => ({ id: row._id === null ? null : String(row._id), count: row.count }));
  }

  /**
   * `countBy` for a queue: how many wait at each value of `field` (null: all of them together), and
   * since when the first of them has — the earliest `since`. Casts nothing.
   */
  async countWaitingBy(
    field: string | null,
    filter: QueryFilter<T>,
    scope?: ScopeSelector,
    since = 'createdAt',
  ): Promise<{ id: string | null; count: number; oldestAt: Date | null }[]> {
    const rows = await this.model
      .aggregate<{ _id: unknown; count: number; oldestAt: Date | null }>([
        { $match: this.baseFilter(scope, filter) },
        {
          $group: {
            _id: field === null ? null : { $ifNull: [`$${field}`, null] },
            count: { $sum: 1 },
            oldestAt: { $min: `$${since}` },
          },
        },
      ])
      .exec();
    return rows.map(({ _id, count, oldestAt }) => ({
      id: _id === null ? null : String(_id),
      count,
      oldestAt,
    }));
  }

  /** One queue: how many wait, and since when the first of them has. */
  async countWaiting(
    filter: QueryFilter<T>,
    scope?: ScopeSelector,
    since?: string,
  ): Promise<{ count: number; oldestAt: Date | null }> {
    const [row] = await this.countWaitingBy(null, filter, scope, since);
    return { count: row?.count ?? 0, oldestAt: row?.oldestAt ?? null };
  }

  /** A numeric field added up over the live documents `filter` matches. Casts nothing (`countBy`). */
  async sumOf(field: string, filter: QueryFilter<T> = {}, scope?: ScopeSelector): Promise<number> {
    const [row] = await this.model
      .aggregate<{ total: number }>([
        { $match: this.baseFilter(scope, filter) },
        { $group: { _id: null, total: { $sum: `$${field}` } } },
      ])
      .exec();
    return row?.total ?? 0;
  }

  async list(params: ListParams<T>): Promise<Paginated<T>> {
    const pageSize = Math.min(params.pageSize, MAX_PAGE_SIZE);
    const page = Math.max(1, params.page);
    const filter = this.baseFilter(params.scope, params.filter);

    const allowed = params.sortableFields ?? [];
    const sortField =
      params.sortBy !== undefined && allowed.includes(params.sortBy) ? params.sortBy : 'createdAt';
    const sortDir = params.sortDir === 'asc' ? 1 : -1;
    // The multi-column order when there is one, the single field otherwise. `_id` closes either:
    // without a tiebreaker two rows equal on every sorted column can swap places between one page
    // and the next, which shows a reader the same row twice and hides another entirely.
    const requested = (params.sorts ?? []).filter((entry) => allowed.includes(entry.by));
    const sort: Record<string, 1 | -1> =
      requested.length > 0
        ? {
            ...Object.fromEntries(
              requested.map((entry) => [entry.by, entry.dir === 'asc' ? 1 : -1] as const),
            ),
            _id: requested[requested.length - 1]?.dir === 'asc' ? 1 : -1,
          }
        : { [sortField]: sortDir, _id: sortDir };

    // A key that has to be JOINED or COMPUTED cannot be sorted by `find().sort()` — the value is
    // not in the document. Only then does this become an aggregation: every existing caller, and
    // every screen ordering by a stored field, keeps the plain query and its indexes.
    const derived = (params.sortDerived ?? []).filter((field) =>
      Object.keys(sort).includes(field.key),
    );
    const [items, totalItems] = await Promise.all([
      derived.length === 0
        ? this.model
            .find(filter)
            .sort(sort)
            .skip((page - 1) * pageSize)
            .limit(pageSize)
            .lean<T[]>()
            .exec()
        : this.aggregatePage(filter, sort, derived, page, pageSize),
      this.model.countDocuments(filter).exec(),
    ]);

    return {
      items,
      meta: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
      },
    };
  }

  /**
   * One page, ordered by keys this collection does not store.
   *
   * The join happens BEFORE `$skip`/`$limit`, which is the whole point: joining the fetched page
   * would order twenty-five rows out of two hundred and call it the registry's order. The count
   * beside it is still `countDocuments` — a lookup adds no rows and removes none, so it cannot
   * change how many there are.
   *
   * Every derived key is stripped again on the way out, so a caller reads exactly the documents
   * `find()` would have handed it and no mapper has to learn about the sort.
   */
  private async aggregatePage(
    filter: QueryFilter<T>,
    sort: Record<string, 1 | -1>,
    derived: readonly SortDerivedField[],
    page: number,
    pageSize: number,
  ): Promise<T[]> {
    const stages: PipelineStage[] = [{ $match: filter } as PipelineStage];
    const added: Record<string, unknown> = {};
    const strip: Record<string, 0> = {};
    for (const field of derived) {
      if (field.expression !== undefined) {
        added[field.key] = field.expression;
        strip[field.key] = 0;
        continue;
      }
      // A joined key. `$first` because a reference resolves to at most one document, and a car
      // that no longer exists leaves it null — which sorts last, the same way a missing value
      // does everywhere else in this file.
      const holder = `__sort_${field.key}`;
      stages.push({
        $lookup: {
          from: field.from ?? '',
          localField: field.localField ?? '',
          foreignField: field.foreignField ?? '_id',
          ...(field.foreignField === undefined ? {} : { pipeline: [{ $match: { isDeleted: false } }] }),
          as: holder,
        },
      });
      added[field.key] = { $first: `$${holder}.${field.pick}` };
      strip[holder] = 0;
      strip[field.key] = 0;
    }
    stages.push({ $addFields: added });
    // A DERIVED VALUE THAT IS MISSING SORTS LAST, whichever way the arrow points — the same rule
    // the drivers registry and the whole-board screens follow, and the one Mongo does NOT: it
    // orders null before every value, so ascending by «اسم السائق» would open on every reading
    // nobody drove home rather than on أحمد.
    //
    // A companion flag per derived key, sorted ASCENDING in front of the key itself, is what
    // turns that round without touching the key's own direction. It needs its own `$addFields`
    // stage: within one stage a field cannot read another field the same stage is adding.
    const flags: Record<string, unknown> = {};
    const ordered: Record<string, 1 | -1> = {};
    for (const [field, direction] of Object.entries(sort)) {
      if (derived.some((entry) => entry.key === field)) {
        const flag = `__missing_${field}`;
        flags[flag] = { $cond: [{ $eq: [{ $ifNull: [`$${field}`, null] }, null] }, 1, 0] };
        strip[flag] = 0;
        ordered[flag] = 1;
      }
      ordered[field] = direction;
    }
    if (Object.keys(flags).length > 0) stages.push({ $addFields: flags });
    // …and only now the order transforms, so the flags above read the value the join produced.
    const orders = Object.fromEntries(
      derived
        .filter((field) => field.order !== undefined && Object.keys(sort).includes(field.key))
        .map((field) => [field.key, field.order]),
    );
    if (Object.keys(orders).length > 0) stages.push({ $addFields: orders });
    stages.push({ $sort: ordered });
    stages.push({ $skip: (page - 1) * pageSize });
    stages.push({ $limit: pageSize });
    stages.push({ $project: strip });
    return this.model.aggregate<T>(stages).exec();
  }

  async create(data: Partial<T>, meta: WriteMeta): Promise<T> {
    const by = meta.by === null ? null : new Types.ObjectId(meta.by);
    const payload = { ...data, createdBy: by, updatedBy: by };
    try {
      // `create` with options takes mongoose 9's cast row type, which a generic `Partial<T>` cannot
      // be checked against; the payload is unchanged.
      const row = payload as unknown as DeepPartial<ApplyBasicCreateCasting<Require_id<T>>>;
      const [doc] = await this.model.create([row], { session: meta.session ?? null });
      if (doc === undefined) throw new NotFoundError('create returned no document');
      return doc.toObject() as T;
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new ConflictError(duplicateMessage(error));
      throw error;
    }
  }

  /**
   * Several rows in ONE round trip — `create` for a batch whose rows stand alone.
   *
   * A batch open of fifty lines through `create` was fifty round trips to the database, one after
   * the other, and the request waited for every one. Here it is one `insertMany`, stamped exactly as
   * `create` stamps a row (`createdBy`/`updatedBy`; the model's casting, defaults, validation and
   * timestamps run as they do for `create`).
   *
   * UNORDERED, because the rows are independent: one refused row does not stop the rest, as one
   * line's failure never stopped the lines after it. A row a unique index refuses is not an error
   * here — it comes back in `duplicateIndexes`, for the caller to report per line where `create`
   * would have thrown a 409 for the whole request. Any OTHER failure throws `PartialCreateError`,
   * whose `result` names the rows that landed anyway, so they are audited before the caller rethrows
   * its `cause`. Fleet's repositories carry a `createMany` of their own, ordered and all-or-error by
   * design (an import's take-over finds where it stopped); this one is neither, hence its own name.
   */
  async createManyUnordered(
    docs: readonly Partial<T>[],
    meta: WriteMeta,
  ): Promise<CreateManyResult<T>> {
    if (docs.length === 0) return { inserted: [], duplicateIndexes: [] };
    const by = meta.by === null ? null : new Types.ObjectId(meta.by);
    const payloads = docs.map((data) => ({ ...data, createdBy: by, updatedBy: by }));
    try {
      const created = await this.model.insertMany(payloads, {
        ordered: false,
        // Without it an unordered insertMany DROPS a row that fails validation and reports
        // success; `create` would have thrown, and so must this.
        throwOnValidationError: true,
        ...(meta.session === undefined ? {} : { session: meta.session }),
      });
      return {
        inserted: created.map((doc, index) => ({ index, doc: doc.toObject() as T })),
        duplicateIndexes: [],
      };
    } catch (error) {
      const settled = settleBulkInsert<T>(error, payloads.length);
      if (settled === null) throw error;
      if (settled.failed) throw new PartialCreateError(settled.result, error);
      return settled.result;
    }
  }

  /**
   * Extra conditions EVERY write through this seam must satisfy, on top of id, version and scope.
   * Empty here; a subclass narrows it to make a class of rows permanently unwritable.
   *
   * It is a filter rather than a pre-check on purpose: the condition rides inside the same atomic
   * `findOneAndUpdate` as the write, so a concurrent change that makes the row unwritable cannot be
   * overtaken by a request that read it a moment earlier.
   */
  protected writeConditions(): QueryFilter<T> {
    return {} as QueryFilter<T>;
  }

  /**
   * Explain a write that matched nothing because `writeConditions()` excluded the row. Called with
   * the row as it actually is, BEFORE the miss is reported as a version conflict or a 404, so the
   * caller is told the real reason. No-op here; a subclass that narrows the conditions throws.
   */
  protected assertWritable(_current: T): void {
    /* nothing is excluded by default */
  }

  /**
   * Optimistic-concurrency update (API Standards §6): the caller supplies the document
   * `version` (__v); mismatch → 409 STALE_DOCUMENT.
   */
  async updateById(
    id: string,
    set: UpdateQuery<T>['$set'],
    meta: WriteMeta & { version: number; scope?: ScopeSelector | undefined },
  ): Promise<T> {
    const filter = this.baseFilter(meta.scope, {
      _id: new Types.ObjectId(id),
      __v: meta.version,
      ...this.writeConditions(),
    } as QueryFilter<T>);
    const by = meta.by === null ? null : new Types.ObjectId(meta.by);
    const updated = await this.model
      .findOneAndUpdate(
        filter,
        { $set: { ...set, updatedBy: by }, $inc: { __v: 1 } } as UpdateQuery<T>,
        { returnDocument: 'after', session: meta.session ?? null },
      )
      .lean<T>()
      .exec();
    if (updated !== null) return updated;

    const current = await this.findById(id, meta.scope);
    if (current === null) throw new NotFoundError();
    // Why it missed, in order of precision: "this row may never be written" beats "someone else
    // wrote it first", because retrying with a fresh version would not help.
    this.assertWritable(current);
    throw new StaleDocumentError();
  }

  async softDeleteById(
    id: string,
    meta: WriteMeta & { scope?: ScopeSelector | undefined },
  ): Promise<T> {
    const by = meta.by === null ? null : new Types.ObjectId(meta.by);
    const deleted = await this.model
      .findOneAndUpdate(
        this.baseFilter(meta.scope, {
          _id: new Types.ObjectId(id),
          ...this.writeConditions(),
        } as QueryFilter<T>),
        {
          $set: { isDeleted: true, deletedAt: new Date(), deletedBy: by, updatedBy: by },
          $inc: { __v: 1 },
        } as UpdateQuery<T>,
        { returnDocument: 'after', session: meta.session ?? null },
      )
      .lean<T>()
      .exec();
    if (deleted !== null) return deleted;

    const current = await this.findById(id, meta.scope);
    if (current !== null) this.assertWritable(current);
    throw new NotFoundError();
  }

  /**
   * Bring a soft-deleted row back — the inverse of `softDeleteById`: the delete stamp is cleared,
   * `updatedBy` is the restorer and the version moves on, so a client holding the row from before
   * its deletion cannot write over the restored one unseen.
   *
   * ONE atomic write that matches only a row that IS deleted, so of two restores racing on the
   * same row exactly one succeeds. Null when no deleted row has that id within scope; telling
   * "never existed" (404) from "is not deleted" (409) is the caller's, because only the caller can
   * name the second in its own vocabulary.
   */
  async restoreById(
    id: string,
    meta: WriteMeta & { scope?: ScopeSelector | undefined },
  ): Promise<T | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const scoped = this.scopeFilter(meta.scope);
    const target = {
      _id: new Types.ObjectId(id),
      isDeleted: true,
      ...this.writeConditions(),
    } as QueryFilter<T>;
    const by = meta.by === null ? null : new Types.ObjectId(meta.by);
    return this.model
      .findOneAndUpdate(
        (Object.keys(scoped).length === 0 ? target : { $and: [target, scoped] }) as QueryFilter<T>,
        {
          $set: { isDeleted: false, deletedAt: null, deletedBy: null, updatedBy: by },
          $inc: { __v: 1 },
        } as UpdateQuery<T>,
        { returnDocument: 'after', session: meta.session ?? null },
      )
      .lean<T>()
      .exec();
  }
}
