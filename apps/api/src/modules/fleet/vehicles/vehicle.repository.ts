import { type ClientSession, type QueryFilter, Types } from 'mongoose';
import { BaseRepository, type ListParams } from '../../../shared/base/base.repository';
import { type ScopeSelector } from '../../../shared/types';
import {
  FLEET_FIRST_WORKING_CODE,
  type ListFleetVehiclesQuery,
  type Paginated,
  calendarDayBounds,
  compareFleetVehicleCodes,
  fleetMonthWindow,
} from '@ecms/contracts';
import { FleetVehicleModel, type FleetVehicleDoc } from './vehicle.model';
import { memoisedVehicleIds } from './vehicle-filter-memo';
import { anyVehicleCode } from './vehicle-code-match';
import { FleetVehicleTypeModel } from '../vehicle-types/vehicle-type.model';

/**
 * THE SAME THREE GROUPS `fleetVehicleCodeOrderKey` builds, spelled as an aggregation expression.
 *
 * «اى عربيات تتعرض من اول 150 وانت طالع ... وبعدين الملاكى اللى هما بيبدا 61». The working fleet
 * first counting up, then the cars written in words, then «الملاكى» below 150.
 *
 * WRITTEN TWICE, DELIBERATELY, AND TESTED AGAINST ITS TWIN. The browser cannot run an aggregation
 * expression and Mongo cannot run a TypeScript function, so the rule has to exist in both
 * languages; what must not happen is the two DRIFTING, which is why the contract owns the rule,
 * the boundary constant is imported rather than spelled, and a spec walks the same codes through
 * both and expects the same order.
 *
 * `$convert` with `onError: null` is the numeric test as well as the conversion: a code that is
 * not a plain number simply fails to convert and falls to the middle group, which is exactly the
 * regular expression the contract uses, without a second pattern to keep in step.
 */
export const vehicleCodeOrder = (ref: string): unknown => ({
  $let: {
    vars: {
      n: { $convert: { input: ref, to: 'long', onError: null, onNull: null } },
      // LEFT-padded to a fixed width, so that text order and numeric order agree: the last twenty
      // characters of «00000000000000000000150» are «150» with nineteen zeros in front of it.
      padded: {
        $let: {
          // `$ifNull` because `$let` evaluates every var even when the `$cond` below discards it:
          // a row whose join found no car (a fuel card on no car) has no code, `$concat` of a
          // missing value is null, and `$strLenCP(null)` fails the whole query.
          vars: { s: { $concat: ['00000000000000000000', { $ifNull: [ref, ''] }] } },
          in: {
            $substrCP: ['$$s', { $subtract: [{ $strLenCP: '$$s' }, 20] }, 20],
          },
        },
      },
    },
    in: {
      $cond: [
        { $eq: [{ $ifNull: [ref, null] }, null] },
        // No code at all — a row kept from the old book. Left null, which the missing-value flag
        // beside every derived sort already sends to the end.
        null,
        {
          $cond: [
            { $eq: ['$$n', null] },
            { $concat: ['1', ref] },
            {
              $concat: [
                { $cond: [{ $gte: ['$$n', FLEET_FIRST_WORKING_CODE] }, '0', '2'] },
                '$$padded',
              ],
            },
          ],
        },
      ],
    },
  },
});

/**
 * The registry's OWN code column, ordered by the same rule.
 *
 * A key of its own rather than computing over `code` in place: the derived machinery projects a
 * computed key away after sorting, so naming it `code` would strip the real column off every row
 * the registry hands back. `listVehicles` maps a request for `code` onto this.
 */
export const VEHICLE_CODE_ORDER_SORT = {
  key: 'codeOrder',
  expression: vehicleCodeOrder('$code'),
} as const;

/**
 * «كود السيارة», as a sort key for the registers that REFERENCE a car.
 *
 * An odometer reading, a workshop visit, an accident file and a fine all store a `vehicleId`, and
 * the reader orders them by the car's CODE — which lives on the vehicle. So the code is joined in
 * before the page is cut (see `SortDerivedField`): sorting the fetched page instead would order
 * twenty-five rows out of two thousand and call it the register's order.
 *
 * One declaration, shared, so the four registers cannot drift into four spellings of one column.
 */
export const VEHICLE_CODE_SORT = {
  key: 'vehicleCode',
  from: FleetVehicleModel.collection.name,
  localField: 'vehicleId',
  pick: 'code',
  // …and ordered by the FLEET's rule, not by the text of the code — see `vehicleCodeOrder`.
  order: vehicleCodeOrder('$vehicleCode'),
} as const;

/**
 * «النوع» — the make, as a sort key for the registry itself.
 *
 * The vehicle stores a `typeId` and the column prints the type's NAME. Ordered by the ARABIC name,
 * which is what this screen is read in; an English-only type falls back to nothing and sorts last,
 * the same as any other missing value.
 */
export const VEHICLE_TYPE_NAME_SORT = {
  key: 'typeName',
  from: FleetVehicleTypeModel.collection.name,
  localField: 'typeId',
  pick: 'name.ar',
} as const;

class FleetVehicleRepository extends BaseRepository<FleetVehicleDoc> {
  constructor() {
    // Vehicles are branch-scoped assets (design §7): a branch-scoped caller sees that branch's
    // fleet, exactly as the legacy hardcoded `المهندسين` filter intended (§13-Q4 answered).
    super(FleetVehicleModel, { branchField: 'branchId', departmentField: 'departmentId' });
  }

  async findByCode(code: string): Promise<FleetVehicleDoc | null> {
    return this.model.findOne({ code, isDeleted: false }).lean<FleetVehicleDoc>().exec();
  }

  /**
   * The live holder of one of FR-1's other unique identifiers — plate, chassis or motor number.
   *
   * All four carry a partial unique index over non-deleted rows, so a caller that checks only
   * `code` before writing learns about the rest from a mid-write database rejection. This is what
   * lets an importer ask the question up front, while nothing has been written yet.
   */
  async findOneBy(
    where: Partial<Pick<FleetVehicleDoc, 'plateNumber' | 'chassisNumber' | 'motorNumber'>>,
  ): Promise<FleetVehicleDoc | null> {
    return this.model
      .findOne({ ...where, isDeleted: false })
      .lean<FleetVehicleDoc>()
      .exec();
  }

  /** Every active car with its branch and its licence's end — the company figures' one read. */
  async activeLicenceFacts(): Promise<
    Pick<FleetVehicleDoc, '_id' | 'status' | 'branchId' | 'licenseExpiresAt'>[]
  > {
    return this.model
      .find({ isDeleted: false, status: 'active' })
      .select({ status: 1, branchId: 1, licenseExpiresAt: 1 })
      .lean<Pick<FleetVehicleDoc, '_id' | 'status' | 'branchId' | 'licenseExpiresAt'>[]>()
      .exec();
  }

  /**
   * The registry, ordered by the FLEET's rule whenever the reader asks for «كود السيارة».
   *
   * A request for `code` is rewritten onto `codeOrder` — the same column, the fleet's own three
   * groups — before it reaches the generic list. Rewritten rather than exposed: `code:asc` is
   * what every screen, every saved link and every other module's caller already sends, and the
   * rule is not a second sort a reader chooses between. Nothing about the request or the rows
   * changes; only the order does.
   */
  async listVehicles(params: ListParams<FleetVehicleDoc>): Promise<Paginated<FleetVehicleDoc>> {
    const ORDER = VEHICLE_CODE_ORDER_SORT.key;
    return this.list({
      ...params,
      ...(params.sortBy === 'code' ? { sortBy: ORDER } : {}),
      ...(params.sorts === undefined
        ? {}
        : {
            sorts: params.sorts.map((entry) =>
              entry.by === 'code' ? { ...entry, by: ORDER } : entry,
            ),
          }),
      sortableFields: ['code', ORDER, 'createdAt', 'licenseExpiresAt', VEHICLE_TYPE_NAME_SORT.key],
      sortDerived: [VEHICLE_TYPE_NAME_SORT, VEHICLE_CODE_ORDER_SORT],
    });
  }

  /**
   * Which of these vehicles point at one of these licence classes — a membership question, asked
   * about a known set of ids and answered without loading the registry.
   *
   * Unscoped and not `isDeleted`-filtered, deliberately: the caller (the licensing board's sweep)
   * is asking «is this car still on the board at all», which is a fact about the fleet rather than
   * about who is looking. Answered under a scope it would report every other branch's cars as
   * gone, and the sweep would retire their marks.
   */
  async idsOfClasses(
    vehicleIds: readonly string[],
    classIds: readonly string[],
  ): Promise<Set<string>> {
    if (vehicleIds.length === 0 || classIds.length === 0) return new Set();
    const rows = await this.model
      .find({
        _id: { $in: vehicleIds.map((id) => new Types.ObjectId(id)) },
        licenseClassId: { $in: classIds.map((id) => new Types.ObjectId(id)) },
      })
      .select({ _id: 1 })
      .lean<{ _id: Types.ObjectId }[]>()
      .exec();
    return new Set(rows.map((row) => String(row._id)));
  }

  /**
   * `idsOfClasses` under a reader's scope: which of these vehicles the reader's `scope` reaches
   * (the registry's base filter — live cars, the grant's branches) AND point at one of these licence
   * classes. ONE `find` of the ids, for a known handful (the fleet dashboard's ≤ 6 licence rows).
   */
  async idsOfClassesInScope(
    scope: ScopeSelector,
    vehicleIds: readonly string[],
    classIds: readonly string[],
  ): Promise<Set<string>> {
    if (vehicleIds.length === 0 || classIds.length === 0) return new Set();
    const rows = await this.model
      .find(
        this.baseFilter(scope, {
          _id: { $in: vehicleIds.map((id) => new Types.ObjectId(id)) },
          licenseClassId: { $in: classIds.map((id) => new Types.ObjectId(id)) },
        }),
      )
      .select({ _id: 1 })
      .lean<{ _id: Types.ObjectId }[]>()
      .exec();
    return new Set(rows.map((row) => String(row._id)));
  }

  /**
   * Codes for a KNOWN set of ids, in one query — for the screens that print a code beside a row
   * whose vehicle they hold only by id.
   *
   * Deliberately not paginated and deliberately not `isDeleted`-filtered. The ids come from rows
   * the caller is already reading, so there is no list to bound; and a reading taken on a car that
   * has since been scrapped still belongs to that car, so its code stays readable rather than
   * turning into a dash the day the registry entry goes.
   */
  /**
   * Take the car's accident-transfer lock for the rest of `session`'s transaction.
   *
   * Two clerks taking from one car at the same moment would each read its whole remaining and
   * each be allowed to take it. Writing to the car FIRST makes the second transaction conflict
   * with the first and re-run after it commits — reading the remaining the first one left. The
   * native driver, deliberately: this is a lock, not an edit, so the car's `__v` and `updatedAt`
   * stay as they are and no DTO ever carries the counter.
   */
  async lockForAccidentTransfer(id: string, session: ClientSession): Promise<void> {
    await this.model.collection.updateOne(
      { _id: new Types.ObjectId(id) },
      { $inc: { accidentTransferSeq: 1 } },
      { session },
    );
  }

  async codesByIds(ids: readonly string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await this.model
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } })
      .select({ code: 1 })
      .lean<{ _id: Types.ObjectId; code: string }[]>()
      .exec();
    return new Map(rows.map((row) => [String(row._id), row.code]));
  }

  /**
   * `codesByIds` with what else NAMES a car: its plate and its type — for a screen that lists a car
   * whose code names nothing («0», «00» … typed by hand for a car with no code yet) by its plate.
   * One lookup a page, like `codesByIds`; a deleted car still answers.
   */
  async namesByIds(
    ids: readonly string[],
  ): Promise<Map<string, { code: string; plateNumber: string; typeId: string }>> {
    if (ids.length === 0) return new Map();
    const rows = await this.model
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } })
      .select({ code: 1, plateNumber: 1, typeId: 1 })
      .lean<
        { _id: Types.ObjectId; code: string; plateNumber?: string; typeId?: Types.ObjectId }[]
      >()
      .exec();
    return new Map(
      rows.map((row) => [
        String(row._id),
        { code: row.code, plateNumber: row.plateNumber ?? '', typeId: String(row.typeId ?? '') },
      ]),
    );
  }

  /**
   * `codesByIds` for the LIVE cars only (not soft-deleted, any status) — for a list that offers
   * cars to act on, where a deleted car would be offered and then refused (its `getById` is 404).
   * History keeps reading `codesByIds`, which a deleted car still answers.
   */
  async liveCodesByIds(ids: readonly string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await this.model
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) }, isDeleted: false })
      .select({ code: 1 })
      .lean<{ _id: Types.ObjectId; code: string }[]>()
      .exec();
    return new Map(rows.map((row) => [String(row._id), row.code]));
  }

  /**
   * «ضيف عمود فى الجدول ب نوع التشغيل» — the car's «التشغيل», for the visits on one page.
   *
   * The same one-lookup-per-page shape as `codesByIds`: a workshop visit does not carry its car's
   * operation (it is a fact about the CAR, and it changes when the car is reassigned), so the
   * maintenance register reads it here for exactly the cars it is showing. A car with no operation
   * on file maps to `null`, which the column prints as a dash.
   */
  async operationIdsByIds(ids: readonly string[]): Promise<Map<string, string | null>> {
    if (ids.length === 0) return new Map();
    const rows = await this.model
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } })
      .select({ operationId: 1 })
      .lean<{ _id: Types.ObjectId; operationId?: Types.ObjectId | null }[]>()
      .exec();
    return new Map(
      rows.map((row) => [
        String(row._id),
        row.operationId == null ? null : String(row.operationId),
      ]),
    );
  }

  /**
   * «عاوز الفرع اللى العربيه متعينه عليه مش الفرع اللى فيه الصيانه» — the car's «الفرع», for the
   * rows on one page (the visits of «الصيانة», the readings of «العدادات») and for the one car of a
   * single answer (a visit, a recorded or a corrected reading): the same one-lookup shape as
   * `operationIdsByIds`, deleted cars included (a scrapped car's rows are still history, and its
   * branch is still the one `idsInBranches` files them under). A car with no branch on file maps to
   * `null`.
   */
  async branchIdsByIds(ids: readonly string[]): Promise<Map<string, string | null>> {
    if (ids.length === 0) return new Map();
    const rows = await this.model
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } })
      .select({ branchId: 1 })
      .lean<{ _id: Types.ObjectId; branchId?: Types.ObjectId | null }[]>()
      .exec();
    return new Map(
      rows.map((row) => [String(row._id), row.branchId == null ? null : String(row.branchId)]),
    );
  }

  /**
   * «التامين اللى فى شاشه السيارات» — the cars' insurers, for the dealership bills on one page: the
   * same one-lookup shape as `operationIdsByIds`. A car with no insurer maps to `null`.
   */
  async insuranceCompanyIdsByIds(ids: readonly string[]): Promise<Map<string, string | null>> {
    if (ids.length === 0) return new Map();
    const rows = await this.model
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } })
      .select({ insuranceCompanyId: 1 })
      .lean<{ _id: Types.ObjectId; insuranceCompanyId?: Types.ObjectId | null }[]>()
      .exec();
    return new Map(
      rows.map((row) => [
        String(row._id),
        row.insuranceCompanyId == null ? null : String(row.insuranceCompanyId),
      ]),
    );
  }

  /**
   * «انا اقدر اعمل فلتر ب نوع التشغيل» — every car, deleted ones included, whose operation is one
   * of these.
   *
   * `distinct` and not a page: `list()` clamps to MAX_PAGE_SIZE, and an operation like «نقل اموال»
   * holds about a hundred cars — a page would silently drop the visits of every car past it.
   * Deleted cars are INCLUDED because their visits are still history the register shows.
   */
  /** The ids of every vehicle registered to one of these branches — «الفرع» on the workshop register. */
  async idsInBranches(branchIds: readonly string[]): Promise<string[]> {
    if (branchIds.length === 0) return [];
    const ids = await this.model
      .distinct('_id', { branchId: { $in: branchIds.map((id) => new Types.ObjectId(id)) } })
      .exec();
    return ids.map((id) => String(id));
  }

  async idsWithOperations(operationIds: readonly string[]): Promise<string[]> {
    if (operationIds.length === 0) return [];
    const ids = await this.model
      .distinct('_id', { operationId: { $in: operationIds.map((id) => new Types.ObjectId(id)) } })
      .exec();
    return ids.map((id) => String(id));
  }

  /**
   * «النوع» on the period screens — every car, deleted ones included, whose type is one of these.
   *
   * The twin of `idsWithOperations`, for the same reasons: a `distinct` rather than a page, and the
   * deleted cars kept, because their visits, accidents and receipts are still history the screens
   * show. An empty list asks nothing and answers nothing; the caller decides what that means.
   */
  async idsWithTypes(typeIds: readonly string[]): Promise<string[]> {
    if (typeIds.length === 0) return [];
    const ids = await this.model
      .distinct('_id', { typeId: { $in: typeIds.map((id) => new Types.ObjectId(id)) } })
      .exec();
    return ids.map((id) => String(id));
  }

  // ── The fleet dashboard's reads (P1-03) ────────────────────────────────────────────────────
  //
  // Each one counts through the SAME base filter the registry list applies — soft delete and the
  // reader's `scopeSelector(ctx, 'fleetVehicle.view')` — so a figure equals the list its link
  // opens, under the same grant, by construction. None of them spells a filter of its own: the
  // list's `vehicleListFilter` is called where a bar control is involved.

  /** T2.1/T2.2 — the registry's three statuses in the reader's scope, in one `$group`. */
  async statusCounts(
    scope: ScopeSelector,
  ): Promise<{ active: number; outOfService: number; disposed: number }> {
    const counts = await this.countByStatus({}, scope);
    return {
      active: counts['active'] ?? 0,
      outOfService: counts['outOfService'] ?? 0,
      disposed: counts['disposed'] ?? 0,
    };
  }

  /**
   * T2.2 — the cars out of service and why, in the fleet's code order. The reason is printed as
   * the clerk wrote it (free text, never grouped); a legacy row without one reads `null`.
   */
  async outOfServiceList(
    scope: ScopeSelector,
  ): Promise<{ vehicleId: string; code: string; reason: string | null }[]> {
    const rows = await this.model
      .find(this.baseFilter(scope, { status: 'outOfService' }))
      .select({ code: 1, statusReason: 1 })
      .lean<{ _id: Types.ObjectId; code: string; statusReason?: string | null }[]>()
      .exec();
    return rows
      .map((row) => ({
        vehicleId: String(row._id),
        code: row.code,
        reason: row.statusReason ?? null,
      }))
      .sort(
        (a, b) =>
          compareFleetVehicleCodes(a.code, b.code) || a.vehicleId.localeCompare(b.vehicleId),
      );
  }

  /**
   * How many cars the registry LIST would show for these bar controls — its `totalItems`, without
   * the page. The list's own `vehicleListFilter` and base filter, so the count and the link agree
   * for every control the bar has, the licence-expiry bounds included.
   */
  async countListed(query: Partial<ListFleetVehiclesQuery>, scope: ScopeSelector): Promise<number> {
    return this.count(vehicleListFilter(query), scope);
  }

  /**
   * T4.4 — the active cars whose licence runs out on or before `toYmd` (the expired included), the
   * longest-expired first, at most `limit` of them; `total` is how many there are in all, so the
   * card can say «+N». The day's bound is `calendarDayBounds` — the last instant of `toYmd` — the
   * same `$lte` the list's `licenseExpiresBefore` gets from the page.
   */
  async nearestLicences(
    scope: ScopeSelector,
    toYmd: string,
    limit: number,
  ): Promise<{
    rows: {
      vehicleId: string;
      code: string;
      expiresAt: string;
      /** The car's make («مرسيدس اسيليو 915»), by id — the caller names it. */
      typeId: string | null;
      /** «فئة الرخصة», by id — the caller names it; `null` when none was entered. */
      licenseClassId: string | null;
    }[];
    total: number;
  }> {
    const filter = this.baseFilter(scope, {
      status: 'active',
      licenseExpiresAt: { $lte: calendarDayBounds(toYmd, toYmd).before },
    });
    const [rows, total] = await Promise.all([
      // `limit(0)` is «no limit» to Mongo, so a request for no rows is answered without asking.
      limit <= 0
        ? Promise.resolve([])
        : this.model
            .find(filter)
            .select({ code: 1, licenseExpiresAt: 1, typeId: 1, licenseClassId: 1 })
            .sort({ licenseExpiresAt: 1, _id: 1 })
            .limit(limit)
            .lean<
              {
                _id: Types.ObjectId;
                code: string;
                licenseExpiresAt: Date;
                typeId?: Types.ObjectId | null;
                licenseClassId?: Types.ObjectId | null;
              }[]
            >()
            .exec(),
      this.model.countDocuments(filter).exec(),
    ]);
    return {
      rows: rows.map((row) => ({
        vehicleId: String(row._id),
        code: row.code,
        expiresAt: row.licenseExpiresAt.toISOString(),
        typeId: row.typeId == null ? null : String(row.typeId),
        licenseClassId: row.licenseClassId == null ? null : String(row.licenseClassId),
      })),
      total,
    };
  }

  /**
   * «التراخيص المستحقة للتجديد — 12 شهرًا», the cars' columns: the ACTIVE cars `scope` reads whose
   * licence runs out in each month from `fromMonth` to `toMonth` ('YYYY-MM', both included) — ONE
   * aggregate through `ix_license_sweep`, grouped by the expiry's UTC month, the very window the
   * registry's `licenseExpiryMonths` asks for (`fleetMonthWindow`), so a column's count is its link's
   * `totalItems`. Only the months that hold a car come back; the caller fills the rest with zeros.
   */
  async licenceMonthCounts(
    scope: ScopeSelector,
    fromMonth: string,
    toMonth: string,
  ): Promise<Map<string, number>> {
    const first = fleetMonthWindow(fromMonth);
    const last = fleetMonthWindow(toMonth);
    if (first === null || last === null || first.from > last.before) return new Map();
    const rows = await this.model
      .aggregate<{ _id: string; count: number }>([
        {
          $match: this.baseFilter(scope, {
            status: 'active',
            licenseExpiresAt: { $gte: first.from, $lte: last.before },
          }),
        },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m', date: '$licenseExpiresAt', timezone: 'UTC' } },
            count: { $sum: 1 },
          },
        },
      ])
      .exec();
    return new Map(rows.map((row) => [row._id, row.count]));
  }

  /**
   * T3.1 — active cars per (type, branch), the distribution table in one pass. Moved here from the
   * old dashboard repository, now through the registry's base filter: a branch-scoped reader sees
   * the cells the list shows them, and an `own` grant means what it means on the list. A car with
   * no branch (a legacy row) comes back under `branchId: null` — the «بلا فرع» column — rather
   * than vanishing from its row's total. The cells are split by the car's OPERATION too (`null` = a
   * car with none), so the same pass also gives each branch its cars by operation kind («نقل
   * الأموال» / «ATM» / «أخرى»); Σ over the operations of one (type, branch) is that cell.
   */
  async activeByTypeAndBranch(scope: ScopeSelector): Promise<
    {
      typeId: string;
      branchId: string | null;
      operationId: string | null;
      count: number;
    }[]
  > {
    const rows = await this.model
      .aggregate<{
        _id: {
          typeId: Types.ObjectId;
          branchId: Types.ObjectId | null;
          operationId: Types.ObjectId | null;
        };
        count: number;
      }>([
        { $match: this.baseFilter(scope, { status: 'active' }) },
        {
          $group: {
            _id: {
              typeId: '$typeId',
              branchId: { $ifNull: ['$branchId', null] },
              operationId: { $ifNull: ['$operationId', null] },
            },
            count: { $sum: 1 },
          },
        },
      ])
      .exec();
    return rows.map((row) => ({
      typeId: String(row._id.typeId),
      branchId: row._id.branchId === null ? null : String(row._id.branchId),
      operationId: row._id.operationId === null ? null : String(row._id.operationId),
      count: row.count,
    }));
  }

  /**
   * Every ACTIVE live car the maintenance alarm projects (FR-3) — its id, code, make and branch,
   * nothing else — in ONE read. The branch is the car's «الفرع» today, which the alarms board names
   * and filters (owner 2026-12-08: «عاوز الفرع اللى العربيه متعينه عليه»).
   *
   * It used to page through `list()` a hundred cars at a time: one round trip per page, each with a
   * `countDocuments` beside it that nobody read, and every field of every car carried across to use
   * three. Unpaged on purpose — the projection is the whole active fleet by definition, a few hundred
   * rows of four fields. In `list()`'s own default order (newest first, `_id` closing a tie), so the
   * projection's rows come back in the order they always have.
   */
  async activeForAlarm(): Promise<
    {
      _id: Types.ObjectId;
      code: string;
      typeId: Types.ObjectId;
      branchId?: Types.ObjectId | null;
    }[]
  > {
    return this.model
      .find(this.baseFilter(undefined, { status: 'active' }))
      .select({ code: 1, typeId: 1, branchId: 1 })
      .sort({ createdAt: -1, _id: -1 })
      .lean<
        {
          _id: Types.ObjectId;
          code: string;
          typeId: Types.ObjectId;
          branchId?: Types.ObjectId | null;
        }[]
      >()
      .exec();
  }

  /**
   * The ids of every vehicle whose CODE contains `term`, case-insensitively.
   *
   * The screens that file paperwork against a car — accidents, maintenance — store the car by id
   * and show it by code, so a reader typing "21" is asking a question this collection has to
   * answer before the other one can be filtered at all.
   *
   * Deliberately unpaginated: the answer is a filter, not a page, and truncating it would quietly
   * hide rows whose vehicle happened to sort late. Deliberately not `isDeleted`-filtered, for the
   * same reason `codesByIds` is not: an accident recorded against a car that has since been
   * scrapped is still that car's file, and a code search that stopped finding it the day the
   * registry entry went would be losing history, not tidying it.
   *
   * An empty result is a real answer — no vehicle carries that code — and callers must narrow to
   * NOTHING on it rather than dropping the filter.
   */
  async idsByCodeSearch(term: string): Promise<string[]> {
    const rows = await this.model
      .find(vehicleIdentifierFilter('code', term))
      .select({ _id: 1 })
      .lean<{ _id: Types.ObjectId }[]>()
      .exec();
    return rows.map((row) => String(row._id));
  }

  /**
   * The ids of the vehicles carrying EXACTLY these codes — the vehicle-code picker's question.
   *
   * The exact sibling of `idsByCodeSearch`, and unpaginated, not `isDeleted`-filtered and honest
   * about emptiness for the same three reasons spelled out there. Exact because a ticked checkbox
   * names one car and cannot mean "and everything containing it": that is what `search` is for.
   */
  /**
   * The ids of the ACTIVE vehicles a plain filter matches — the dashboard's bridge from a branch
   * to the collections that reach a branch only through their vehicle (visits, accidents).
   *
   * Deliberately narrow: it takes a filter fragment and answers ids, so the caller composes the
   * scope and this stays the one place that knows a vehicle is `isDeleted: false`.
   */
  async idsMatching(filter: Record<string, unknown>): Promise<Types.ObjectId[]> {
    const rows = await this.model
      .find({ isDeleted: false, ...filter }, { _id: 1 })
      .lean<{ _id: Types.ObjectId }[]>()
      .exec();
    return rows.map((row) => row._id);
  }

  /**
   * Every vehicle's code → id, in one read — the go-live imports' join, which brings twenty
   * thousand legacy rows across by the car code each one names. Deleted cars included, for the
   * reason `idsByCodes` gives: their history is still their history.
   */
  async codeIndex(): Promise<Map<string, string>> {
    const rows = await this.model
      .find({})
      .select({ code: 1 })
      .lean<{ _id: Types.ObjectId; code: string }[]>()
      .exec();
    return new Map(rows.map((row) => [row.code, String(row._id)]));
  }

  /**
   * How many of these ids are registry cars today (not soft-deleted, any status) — the count a
   * registry screen shows for the same filter. The set itself keeps its deleted cars for the
   * history figures; only this display count leaves them out.
   */
  async countLive(ids: readonly string[]): Promise<number> {
    if (ids.length === 0) return 0;
    return this.model.countDocuments({ _id: { $in: [...ids] }, isDeleted: false }).exec();
  }

  /** Inside a dashboard read the same codes are looked up once (`vehicle-filter-memo.ts`). */
  async idsByCodes(codes: readonly string[]): Promise<string[]> {
    if (codes.length === 0) return [];
    return memoisedVehicleIds('codes', codes, (asked) => this.readIdsByCodes(asked));
  }

  private async readIdsByCodes(codes: readonly string[]): Promise<string[]> {
    const rows = await this.model
      // «كورولا 1» is the stored «كورولا 1 » and «mg 2» the stored «MG 2» — `vehicle-code-match.ts`.
      .find({ code: anyVehicleCode(codes) })
      .select({ _id: 1 })
      .lean<{ _id: Types.ObjectId }[]>()
      .exec();
    return rows.map((row) => String(row._id));
  }

  /**
   * The ids of the LIVE cars (not soft-deleted) carrying these codes — the odometer and
   * maintenance registers' code filter, which has always left a deleted car out. Unpaginated: a
   * page sized to the number of codes would cut a code that two stored spellings answer.
   */
  async liveIdsByCodes(codes: readonly string[]): Promise<string[]> {
    if (codes.length === 0) return [];
    const rows = await this.model
      .find({ isDeleted: false, code: anyVehicleCode(codes) })
      .select({ _id: 1 })
      .lean<{ _id: Types.ObjectId }[]>()
      .exec();
    return rows.map((row) => String(row._id));
  }
}

/**
 * The screen-shaped vehicle filter (plan D9/D10) as the screens' own queries carry it: every key
 * optional and `undefined` meaning «not asked». Structurally the vehicle set's `VehicleFilter`, so
 * either one is accepted wherever this is.
 */
export interface VehicleFilterQuery {
  vehicleCodes?: readonly string[] | undefined;
  typeIds?: readonly string[] | undefined;
  operationIds?: readonly string[] | undefined;
  branchIds?: readonly string[] | undefined;
}

/** The set half of the filter — types, operations, branches — with the keys nobody asked left off. */
export const vehicleSetPart = (
  query: VehicleFilterQuery,
): {
  typeIds?: readonly string[];
  operationIds?: readonly string[];
  branchIds?: readonly string[];
} => ({
  ...(query.typeIds === undefined ? {} : { typeIds: query.typeIds }),
  ...(query.operationIds === undefined ? {} : { operationIds: query.operationIds }),
  ...(query.branchIds === undefined ? {} : { branchIds: query.branchIds }),
});

/**
 * The cars TWO narrowings agree on — a screen's own code resolution and the vehicle set's
 * `typeIds ∩ operationIds ∩ branchIds` (plan D10). `undefined` is «not asked» and narrows nothing,
 * so it gives way to the other side; `[]` is a real answer (no car) and stays empty. The order of
 * the first list is kept, so a caller that sorted it keeps its sort.
 */
export const intersectVehicleIds = (
  first: readonly string[] | undefined,
  second: readonly string[] | undefined,
): string[] | undefined => {
  if (first === undefined) return second === undefined ? undefined : [...second];
  if (second === undefined) return [...first];
  const keep = new Set(second);
  return first.filter((id) => keep.has(id));
};

const escaped = (term: string): RegExp =>
  new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

/** Substring search over the four physical identifiers at once (design §2.1 list page). */
export const vehicleSearchFilter = (term: string): QueryFilter<FleetVehicleDoc> => {
  const rx = escaped(term);
  return {
    $or: [{ code: rx }, { plateNumber: rx }, { chassisNumber: rx }, { motorNumber: rx }],
  };
};

/**
 * ONE identifier, narrowed. The per-column filters are ANDed by the caller, which is what makes
 * "plate 123 AND chassis ABC" answerable — `vehicleSearchFilter` can only ever answer "either".
 */
export const vehicleIdentifierFilter = (
  field: 'code' | 'plateNumber' | 'chassisNumber' | 'motorNumber',
  term: string,
): QueryFilter<FleetVehicleDoc> => ({ [field]: escaped(term) }) as QueryFilter<FleetVehicleDoc>;

/**
 * THE WHOLE REGISTRY FILTER, as one pure function — every control on the bar, in one place.
 *
 * Pure so it can be read and tested without a database: what a filter MEANS is a decision, and
 * the decisions here are the ones that are easy to get quietly wrong — «several makes» has to OR
 * inside itself and AND with «several classes», and «nothing ticked» has to mean no filter at
 * all rather than an empty `$in` that matches no car in the fleet.
 *
 * SEVERAL VALUES PER REFERENCE FILTER — «اى فلتر ف الحركه زياده عن اتنين اختار ما بينهم اعملى
 * multi selection». One ticked value is a one-element `$in`, which is the same query the old
 * equality was, so every link saved before the multi-select answers exactly as it did.
 */
export const vehicleListFilter = (
  query: Pick<
    ListFleetVehiclesQuery,
    | 'status'
    | 'typeId'
    | 'branchId'
    | 'licenseClassId'
    | 'operationId'
    | 'insuranceCompanyId'
    | 'vehicleCodes'
    | 'code'
    | 'plateNumber'
    | 'chassisNumber'
    | 'motorNumber'
    | 'licenseExpiresFrom'
    | 'licenseExpiresBefore'
    | 'licenseExpiryMonths'
    | 'search'
  >,
): QueryFilter<FleetVehicleDoc> => {
  const clauses: QueryFilter<FleetVehicleDoc>[] = [];
  // The status is a word, the other five are ids — same shape, different cast.
  if (query.status !== undefined) clauses.push({ status: { $in: [...query.status] } });
  for (const [values, field] of [
    [query.typeId, 'typeId'],
    [query.branchId, 'branchId'],
    [query.licenseClassId, 'licenseClassId'],
    [query.operationId, 'operationId'],
    [query.insuranceCompanyId, 'insuranceCompanyId'],
  ] as const) {
    if (values === undefined) continue;
    clauses.push({ [field]: { $in: values.map((id) => new Types.ObjectId(id)) } });
  }
  // The vehicle-code picker: the cars named EXACTLY, ORed. Exact where `search` is substring,
  // because a checkbox can only mean the code it ticks — exact up to whitespace and Latin case
  // (`anyVehicleCode`), so a picked «فورتشنر 2» is the stored «فورتشنر 2 ». A code no car carries
  // matches nothing — the honest answer to a pick the registry does not have.
  if (query.vehicleCodes !== undefined) clauses.push({ code: anyVehicleCode(query.vehicleCodes) });
  // Per-identifier narrowing, ANDed with everything else — see `vehicleIdentifierFilter`.
  for (const [value, field] of [
    [query.code, 'code'],
    [query.plateNumber, 'plateNumber'],
    [query.chassisNumber, 'chassisNumber'],
    [query.motorNumber, 'motorNumber'],
  ] as const) {
    if (value !== undefined) clauses.push(vehicleIdentifierFilter(field, value));
  }
  // The licence-expiry window: a month the screen asks for is both bounds, each one alone works.
  if (query.licenseExpiresFrom !== undefined || query.licenseExpiresBefore !== undefined) {
    clauses.push({
      licenseExpiresAt: {
        ...(query.licenseExpiresFrom === undefined ? {} : { $gte: query.licenseExpiresFrom }),
        ...(query.licenseExpiresBefore === undefined ? {} : { $lte: query.licenseExpiresBefore }),
      },
    });
  }
  // Several months — «أختار أكتر من شهر»: the licence runs out in ANY of them.
  if (query.licenseExpiryMonths !== undefined) {
    const windows = query.licenseExpiryMonths
      .map(fleetMonthWindow)
      .filter((window) => window !== null);
    clauses.push({
      $or: windows.map((window) => ({
        licenseExpiresAt: { $gte: window.from, $lte: window.before },
      })),
    });
  }
  if (query.search !== undefined) clauses.push(vehicleSearchFilter(query.search));
  return clauses.length === 0 ? {} : { $and: clauses };
};

export const fleetVehicleRepository = new FleetVehicleRepository();
