import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import { FLEET_UNKNOWN_DRIVER_NAME, type Paginated } from '@ecms/contracts';
import { BaseRepository, type ListParams } from '../../../shared/base/base.repository';
import { VEHICLE_CODE_SORT } from '../vehicles/vehicle.repository';
import { byVehicleOrBookCode } from '../odometer/odometer.repository';
import { bookRefFilter, groupByKey, type BookRef } from '../go-live/book-ref';
import {
  FleetGrievanceModel,
  FleetViolationModel,
  type FleetGrievanceDoc,
  type FleetViolationDoc,
} from './violation.model';

/**
 * A space as `isUnknownFleetDriver` reads one — its `trim()` strips every Unicode space, the
 * no-break space among them — in the database too, whose `\s` is ASCII only. The class
 * `vehicles/vehicle-code-match.ts` spells for the same reason, copied rather than shared (it is
 * that file's own): `\s` for ASCII; `\v` for the line and paragraph separators U+2028 / U+2029
 * (the database refuses them written as `\u` escapes, and in JavaScript `\v` is the vertical tab,
 * already in `\s`); every other Unicode space as the character itself.
 */
const SPACE = '[\\s\\v\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000\ufeff]';

/**
 * «مجهول» with any spacing round it, or an empty name — `isUnknownFleetDriver`'s rule, in Mongo:
 * « مجهول» written with a no-break space is «مجهول» to the register's filter as it is to the
 * dashboard (D42).
 */
const UNKNOWN_DRIVER_NAME_PATTERN = new RegExp(
  `^${SPACE}*(${FLEET_UNKNOWN_DRIVER_NAME})?${SPACE}*$`,
  'u',
);

/**
 * «مجهول»: no employee, and the book's word for it or no name at all — `isUnknownFleetDriver`'s
 * rule, in Mongo. ONE clause for the register's filter, the narrow list (R3) and the naming write
 * (B3), so the three can never disagree on which fine is unknown. «اسم غير مربوط» (a name the old
 * book wrote that HR has no employee for) is NOT unknown.
 */
export const unknownDriverClause = (): QueryFilter<FleetViolationDoc> =>
  ({
    driverEmployeeId: null,
    $or: [{ driverName: null }, { driverName: UNKNOWN_DRIVER_NAME_PATTERN }],
  }) as QueryFilter<FleetViolationDoc>;

/** Per-vehicle sums for one year — the aggregate half of the FR-9 rollup. */
export interface ViolationYearSums {
  /** `null` for rows kept from the old book on a car the registry never had — `vehicleCode` names it. */
  vehicleId: string | null;
  vehicleCode: string | null;
  /** The year the row belongs to: a statement row's own, a driver row's from its date. */
  year: number;
  vehicleCount: number;
  vehicleAmount: number;
  driverCount: number;
  driverAmount: number;
  /**
   * The part of each half still owed — the four above minus what has been ticked.
   *
   * The figures above are what the year CAME TO and stay put when a row is settled; these are
   * what is still outstanding, and they are what the board's footer adds up. Two answers because
   * the screen asks two questions at once.
   */
  outstandingVehicleAmount: number;
  outstandingDriverAmount: number;
  /** The same pair as counts — what the printed sheet's table reports. */
  outstandingVehicleCount: number;
  outstandingDriverCount: number;
  /** Documents in the group, and how many of them are ticked — the board's group tick reads these. */
  rowCount: number;
  collectedCount: number;
}

class FleetViolationRepository extends BaseRepository<FleetViolationDoc> {
  constructor() {
    super(FleetViolationModel, {});
  }

  /**
   * Several rows in ONE insert, inside the caller's transaction.
   *
   * `create` one at a time would be several round trips and — worse — several separate writes:
   * the drivers' bar files a vehicle's fines as one act, so they land together or not at all.
   * Stamps `createdBy`/`updatedBy` exactly as `create` does; the model's own defaults fill the
   * rest, so a row written here is indistinguishable from one written singly.
   */
  async createMany(
    rows: readonly Partial<FleetViolationDoc>[],
    meta: { by: string | null; session?: ClientSession },
  ): Promise<FleetViolationDoc[]> {
    const by = meta.by === null ? null : new Types.ObjectId(meta.by);
    const docs = await FleetViolationModel.create(
      rows.map((row) => ({ ...row, createdBy: by, updatedBy: by })),
      { session: meta.session ?? null, ordered: true },
    );
    return docs.map((doc) => doc.toObject() as FleetViolationDoc);
  }

  /**
   * How many rows of each SHAPE the old book already has on one vehicle — the go-live import's
   * check before writing. A count per key rather than a set, because the old statement
   * legitimately holds two identical rows for one car (two «رسوم خدمة» entries of the same value
   * in one year), and a set would let a take-over write the second one twice.
   *
   * ONLY THE BOOK'S OWN ROWS — `fromOldBook: true` — deleted ones included, as `bookRefFilter`
   * explains. «امسح من ecms كل المخالفات لحد يوم 23 … وكل اللى فى الملف ضيفه»: the reload
   * soft-deletes everything recorded here up to 23 September and writes the book again. Counted
   * without this clause, the rows it had just deleted — the first import's, carrying the very same
   * facts — would read as «already there» and not one row of the file would come back; and a fine
   * somebody typed on the screen that happens to match a book row would stand in for it, painted
   * the normal colour, while the book's own row was never written.
   */
  async existingByKey(
    ref: BookRef,
    keyOf: (row: FleetViolationDoc) => string,
  ): Promise<Map<string, FleetViolationDoc[]>> {
    const rows = await this.model
      .find({ ...bookRefFilter<FleetViolationDoc>(ref), fromOldBook: true })
      .lean<FleetViolationDoc[]>()
      .exec();
    return groupByKey(rows, keyOf);
  }

  /**
   * The reload's sweep: every LIVE violation recorded on this system before `cutoff`, soft-deleted
   * in one write — «امسح من ecms كل المخالفات لحد يوم 23».
   *
   * Soft, never `deleteMany`: «الداتا اللى ممسوحه متظهرش للمستخدم تبقى فى الداتا بيز فقط». Each
   * row goes off every board and out of every total and stays in the collection, exactly the state
   * a person's delete leaves — except `deletedBy`, which stays `null` because nobody pressed
   * anything: a boot did this, and naming a person would put work against them they never did.
   * `__v` moves, so a form somebody still had open on one of these rows is refused as stale
   * rather than resurrecting it.
   */
  async softDeleteRecordedBefore(cutoff: Date, at: Date): Promise<number> {
    const result = await this.model
      .updateMany(violationsRecordedBefore(cutoff), {
        $set: { isDeleted: true, deletedAt: at, deletedBy: null },
        $inc: { __v: 1 },
      })
      .exec();
    return result.modifiedCount;
  }

  /**
   * The rows the sweep is about to take that somebody CHANGED on or after `cutoff` — a tick, a
   * carry, a corrected amount. They go with the rest, as the owner asked; the book's copy of each
   * comes back without that change, so the run names them for somebody to redo. Asked BEFORE the
   * sweep, because the sweep's own write moves `updatedAt`.
   */
  async recordedBeforeChangedSince(cutoff: Date): Promise<FleetViolationDoc[]> {
    return this.model
      .find({ ...violationsRecordedBefore(cutoff), updatedAt: { $gte: cutoff } })
      .lean<FleetViolationDoc[]>()
      .exec();
  }

  /**
   * Every row the sweep has deleted, on this attempt AND any earlier one — so a run taken over
   * after a lapsed lease still reports the whole sweep rather than the nothing it found left.
   *
   * Told apart by what only the sweep writes: recorded before the cutoff, deleted after it, and
   * by nobody. A person's delete names the person; the imports' rows that arrived deleted carry
   * the OLD system's date (or none), which is long before the cutoff.
   */
  async countSweptBefore(cutoff: Date): Promise<number> {
    return this.model
      .countDocuments({
        isDeleted: true,
        deletedBy: null,
        createdAt: { $lt: cutoff },
        deletedAt: { $gte: cutoff },
        fromOldBook: { $ne: true },
      })
      .exec();
  }

  /** Live rows recorded on this system from `cutoff` on — what the sweep leaves exactly as it is. */
  async countRecordedSince(cutoff: Date): Promise<number> {
    return this.model
      .countDocuments({ isDeleted: false, createdAt: { $gte: cutoff }, fromOldBook: { $ne: true } })
      .exec();
  }

  /**
   * «حدد السائق» (owner, 2026-12-14, B3): «مجهول» → this employee, once.
   *
   * The 409 is decided HERE, by the database at write time, not by an earlier read: the filter
   * matches only a live driver fine that is still unknown at this version. `null` when it is not —
   * named since, edited since, or gone. It writes the employee and the two naming fields and
   * nothing else: `driverName` stays as the book wrote it, and the money, the car, the dates and
   * `collected` are never touched (an old-book or collected fine can be named, B4).
   */
  async nameUnknownDriver(
    id: string,
    input: { driverEmployeeId: string; version: number; by: string; at: Date },
  ): Promise<FleetViolationDoc | null> {
    return this.model
      .findOneAndUpdate(
        {
          _id: new Types.ObjectId(id),
          isDeleted: false,
          kind: 'driver',
          __v: input.version,
          ...unknownDriverClause(),
        } as QueryFilter<FleetViolationDoc>,
        {
          $set: {
            driverEmployeeId: new Types.ObjectId(input.driverEmployeeId),
            driverNamedBy: new Types.ObjectId(input.by),
            driverNamedAt: input.at,
            updatedBy: new Types.ObjectId(input.by),
          },
          $inc: { __v: 1 },
        },
        { returnDocument: 'after' },
      )
      .lean<FleetViolationDoc>()
      .exec();
  }

  /** The go-live import's one repair on a fine already written: the driver's name, where it had none. */
  async setDriverName(id: Types.ObjectId, driverName: string): Promise<void> {
    await this.model.updateOne({ _id: id }, { $set: { driverName } }).exec();
  }

  async listViolations(
    params: ListParams<FleetViolationDoc>,
  ): Promise<Paginated<FleetViolationDoc>> {
    return this.list({
      ...params,
      sortableFields: ['year', 'date', 'createdAt', VEHICLE_CODE_SORT.key],
      sortDerived: [VEHICLE_CODE_SORT],
    });
  }

  /**
   * Two sums over EVERY live row `filter` finds — `GET /fleet/violations`' `meta`: every page,
   * never the one in hand, under the very filter the list was asked (its `kind` half, years, dates,
   * cars, drivers, «الحالة», …); with no `kind`, both halves.
   *
   *  · `total` — every row's amount, collected or not (`meta.totalAmount`, rev 1.35): the drivers'
   *    footer «إجمالي السائقين», which follows the filter — «ما انا عاوز كل حاجه تظهر على حسب
   *    الفلاتر اللى انا عاملها».
   *  · `outstanding` — the OWED part (`collected !== true`, a missing flag included, as the list's
   *    «غير محصّل» reads it) — `meta.outstandingAmount` (D03).
   *
   * ONE `$match` for both, so the two can never be taken over different rows; the owed half only
   * drops the collected ones from it. A statement row's `amount` is already its count × unit
   * value, so a row adds its amount as the rollup's `outstanding*Amount` does. Unrounded — the
   * caller rounds to the piastre.
   */
  async listAmounts(
    filter: QueryFilter<FleetViolationDoc>,
  ): Promise<{ total: number; outstanding: number }> {
    const [row] = await this.model
      .aggregate<{ total: number; outstanding: number }>([
        { $match: this.baseFilter(undefined, filter) },
        {
          $group: {
            _id: null,
            total: { $sum: '$amount' },
            outstanding: { $sum: { $cond: [{ $eq: ['$collected', true] }, 0, '$amount'] } },
          },
        },
      ])
      .exec();
    return { total: row?.total ?? 0, outstanding: row?.outstanding ?? 0 };
  }

  violationFilter(query: {
    kind?: string | undefined;
    vehicleId?: string | undefined;
    /**
     * What the vehicle-code picker resolved to — see `accident.repository`, which draws the same
     * line for the same reason. `[]` is a real answer (codes no car carries) and narrows to
     * NOTHING; it is never dropped, or an impossible search would return every violation.
     */
    vehicleIds?: readonly string[] | undefined;
    /** The typed codes, for rows kept from the old book on a car the registry never had. */
    vehicleCodes?: readonly string[] | undefined;
    /**
     * The reader's cars (A1): a fine belongs to the car it was committed on — `homeVehicleId` when
     * it was carried onto another car's statement, else `vehicleId`. `[]` narrows to nothing; a row
     * on no car is never inside a list.
     */
    placedOn?: readonly string[] | undefined;
    /** Several drivers, ORed. `[]` narrows to nothing, exactly as `vehicleIds` does. */
    driverEmployeeId?: readonly string[] | undefined;
    /** «مجهول» — ORed with `driverEmployeeId`: the fines no employee is named on. */
    unknownDriver?: 'true' | 'false' | undefined;
    /** The EXACT filed amount. `0` is a real answer, so this is checked against `undefined`. */
    amount?: number | undefined;
    /** Which catalog kinds of violation, ORed. `[]` narrows to nothing, as `vehicleIds` does. */
    violationTypeId?: readonly string[] | undefined;
    /** Settled or not. `false` is a real answer, so this is checked against `undefined`. */
    collected?: boolean | undefined;
    /** The years asked about, ORed (`yearsClause`). */
    year?: readonly number[] | undefined;
    /**
     * The FINE's day from this instant on (`$gte`) — the first instant of a calendar day, so a whole
     * day: an old-book row may be stored off midnight. A statement row has no day (`date: null`), so
     * a bounded question lists driver rows only — `$gte`/`$lte` never match null.
     */
    dateFrom?: Date | undefined;
    /** …up to this instant (`$lte`) — the LAST instant of a calendar day, the whole day again. */
    dateBefore?: Date | undefined;
    /**
     * A NARROW reader's user id (owner, 2026-12-21, R2–R4): only the drivers' fines still «مجهول»,
     * or the ones THIS user named. Set by the service, never read from the client's query. ANDed
     * with every other clause, so a client filter can only narrow it further.
     */
    narrowFor?: string | undefined;
  }): QueryFilter<FleetViolationDoc> {
    const clauses: QueryFilter<FleetViolationDoc>[] = [];
    if (query.kind !== undefined) clauses.push({ kind: query.kind } as QueryFilter<FleetViolationDoc>);
    if (query.vehicleId !== undefined) {
      clauses.push({ vehicleId: new Types.ObjectId(query.vehicleId) });
    }
    if (query.vehicleIds !== undefined) {
      clauses.push(byVehicleOrBookCode(query.vehicleIds, query.vehicleCodes));
    }
    if (query.placedOn !== undefined) {
      const ids = query.placedOn.map((id) => new Types.ObjectId(id));
      clauses.push({
        $or: [{ homeVehicleId: { $in: ids } }, { homeVehicleId: null, vehicleId: { $in: ids } }],
      } as QueryFilter<FleetViolationDoc>);
    }
    const unknown = query.unknownDriver === 'true';
    if (query.driverEmployeeId !== undefined || unknown) {
      const drivers: QueryFilter<FleetViolationDoc>[] = [];
      if (query.driverEmployeeId !== undefined) {
        drivers.push({
          driverEmployeeId: { $in: query.driverEmployeeId.map((id) => new Types.ObjectId(id)) },
        });
      }
      // «مجهول»: no employee, and the book's word for it or no name at all — the same rule as
      // `isUnknownFleetDriver`, so the filter finds what the print leaves out.
      if (unknown) drivers.push(unknownDriverClause());
      clauses.push(
        drivers.length === 1 ? (drivers[0] as QueryFilter<FleetViolationDoc>) : { $or: drivers },
      );
    }
    if (query.amount !== undefined) clauses.push({ amount: query.amount });
    // «غير محصّل» is `$ne: true`, as the rollup and the dashboard's year digest count it: a row
    // whose flag is missing has not been collected either.
    if (query.collected !== undefined) {
      clauses.push(query.collected ? { collected: true } : { collected: { $ne: true } });
    }
    if (query.violationTypeId !== undefined) {
      clauses.push({
        violationTypeId: { $in: query.violationTypeId.map((id) => new Types.ObjectId(id)) },
      });
    }
    if (query.year !== undefined) {
      // The year filter means the same thing for BOTH shapes: vehicle rows carry it stored,
      // driver rows carry it as the year of their event date (§2.9 — no synthesized dates).
      clauses.push(FleetViolationRepository.yearsClause(query.year));
    }
    // The fine's DAY — the register's «من / إلى» and the dashboard's period. Its own date, never
    // `filedYear`: a fine carried onto another year's statement still happened on the day it did,
    // and the drivers' board lists it there. A day is the DRIVERS' shape's alone: a statement row
    // carries a year, so a bounded question names the shape too rather than trusting every
    // statement's `date` to be null.
    if (query.dateFrom !== undefined || query.dateBefore !== undefined) {
      clauses.push({ kind: 'driver' });
    }
    if (query.dateFrom !== undefined) clauses.push({ date: { $gte: query.dateFrom } });
    if (query.dateBefore !== undefined) clauses.push({ date: { $lte: query.dateBefore } });
    // The narrow reader (R3): the drivers' half only, and of it the «مجهول» fines and his own.
    if (query.narrowFor !== undefined) {
      clauses.push({ kind: 'driver' });
      clauses.push({
        $or: [unknownDriverClause(), { driverNamedBy: new Types.ObjectId(query.narrowFor) }],
      } as QueryFilter<FleetViolationDoc>);
    }
    return clauses.length === 0 ? {} : { $and: clauses };
  }

  /**
   * SEVERAL years at once, ORed — «اى فلتر ف الحركه زياده عن اتنين اختار ما بينهم».
   *
   * One clause per year rather than a range, because the two shapes answer «which year am I in?»
   * differently and only the per-year clause can ask both: a statement row stores the year, a
   * driver row implies it through its event date. The years a reader ticks need not be adjacent
   * either — «٢٠٢٤ و٢٠٢٦» is a perfectly ordinary comparison — so a `$gte`/`$lt` span would
   * quietly widen the question to include the year between them.
   */
  private static yearsClause(years: readonly number[]): QueryFilter<FleetViolationDoc> {
    return { $or: violationYearBranches(years) };
  }

  /**
   * The §2.9 annual rollup's aggregate half: per-vehicle sums of both shapes for one year.
   * `vehicleCount` sums the statement rows' `count` (a row saying 5 × 100 IS five violations);
   * `driverCount` counts events. Derived at query time — nothing here is ever stored.
   */
  /**
   * Tick or untick EVERY row of one (vehicle, year) — the statement and the drivers' fines alike.
   *
   * ONE TICK SETTLES THE WHOLE GROUP — «عاوز لما اعمل علامه صح على عربيه يعملى صح برضو على كل
   * السواقيين اللى موجودين على نفس العربيه اللى عملت عليها صح».
   *
   * It was scoped to the statement rows for a while, so that the drivers' fines had to be ticked
   * one at a time on the board below. That is the clerk's own account of the work: closing a car
   * for a year closes what the car owes and what its drivers owe on it together, and asking for
   * the same decision twice is asking them to remember the second half.
   *
   * WHICH driver fines is not a question this can answer with a date range alone: a fine carried
   * onto this year's statement belongs to it however old it is, and one carried AWAY from it does
   * not, whatever its date says. `violationYearBranches` holds that rule, and using it here is
   * what keeps the tick reaching exactly the rows the group's own figures are summed from.
   *
   * One statement rather than a loop of per-row writes: the board's tick is a single decision about
   * a single group, and a partial failure halfway through a loop would leave a group in exactly the
   * mixed state the tick exists to resolve.
   */
  async setCollectedForYear(vehicleId: string, year: number, collected: boolean): Promise<number> {
    const result = await this.model.updateMany(
      {
        isDeleted: false,
        vehicleId: new Types.ObjectId(vehicleId),
        // EVERY ROW IN THE BLOCK — the statement rows AND the drivers' fines sitting on the same
        // car in the same year. `violationYearBranches` is what decides which year a driver's fine
        // belongs to, and it is the SAME helper the board's own figures are grouped by, so the
        // tick can never reach a row the group does not show or miss one it does.
        $or: violationYearBranches([year]),
      },
      { $set: { collected } },
    );
    return result.modifiedCount;
  }

  /**
   * CARRY SEVERAL DRIVER FINES ONTO ONE CAR'S STATEMENT — one write, inside the caller's
   * transaction.
   *
   * `kind: 'driver'` is in the filter and not merely in the service's guard: a statement row
   * stores its own year, and setting `filedYear` on one would leave two answers to the same
   * question with nothing to say which wins. Ids that name a statement row simply do not match,
   * and the service compares what it asked to move with what moved.
   *
   * `null` puts them back under their own dates, which is what makes the gesture undoable.
   */
  async fileUnder(
    ids: readonly string[],
    vehicleId: string,
    filedYear: number,
    meta: { by: string | null; session?: ClientSession },
  ): Promise<number> {
    if (ids.length === 0) return 0;
    const result = await this.model.updateMany(
      {
        _id: { $in: ids.map((id) => new Types.ObjectId(id)) },
        isDeleted: false,
        kind: 'driver',
      },
      // AN AGGREGATION PIPELINE, not a plain `$set`, because one of these values is computed from
      // the row's own current state: `homeVehicleId` takes the car the fine is leaving, and only
      // when it is not already set. `$ifNull` says that in one atomic write; reading each row
      // first and writing it back would race with a second clerk dragging the same fine.
      [
        {
          $set: {
            // KEEP THE FIRST HOME. A fine carried 150 → 151 and then 151 → 152 goes back to 150,
            // not to 151: home is where it started, not where it last stopped. Without this guard
            // the second carry would overwrite 150 with 151 and the way back would stop halfway.
            homeVehicleId: { $ifNull: ['$homeVehicleId', '$vehicleId'] },
            vehicleId: new Types.ObjectId(vehicleId),
            filedYear,
            updatedBy: meta.by === null ? null : new Types.ObjectId(meta.by),
            __v: { $add: ['$__v', 1] },
          },
        },
      ],
      // OMITTED rather than passed as undefined — `exactOptionalPropertyTypes` draws that
      // distinction and mongoose's update options take a session or no key at all. And
      // `updatePipeline`, which mongoose 9 asks for by name before it sends a pipeline.
      meta.session === undefined
        ? { updatePipeline: true }
        : { session: meta.session, updatePipeline: true },
    );
    return result.modifiedCount;
  }

  /**
   * Put carried fines BACK: onto the car each came from, under its own date again.
   *
   * The way out of a drop, and the reason `homeVehicleId` exists. It takes no target car — every
   * row names its own, which is what makes this an undo rather than a second move to a guess.
   *
   * `$ifNull` on the way home covers the rows carried BEFORE this field existed: they have no
   * home recorded, so they stay where they are rather than being sent to `null` and falling off
   * every car's board. The backfill script is what gives those rows their home back.
   */
  async fileBackHome(
    ids: readonly string[],
    meta: { by: string | null; session?: ClientSession },
  ): Promise<number> {
    if (ids.length === 0) return 0;
    const result = await this.model.updateMany(
      {
        _id: { $in: ids.map((id) => new Types.ObjectId(id)) },
        isDeleted: false,
        kind: 'driver',
      },
      [
        {
          $set: {
            vehicleId: { $ifNull: ['$homeVehicleId', '$vehicleId'] },
            filedYear: null,
            homeVehicleId: null,
            updatedBy: meta.by === null ? null : new Types.ObjectId(meta.by),
            __v: { $add: ['$__v', 1] },
          },
        },
      ],
      meta.session === undefined
        ? { updatePipeline: true }
        : { session: meta.session, updatePipeline: true },
    );
    return result.modifiedCount;
  }

  /** The fines named, as they stand — what the move audits against and checks the shape of. */
  async findByIds(ids: readonly string[], session?: ClientSession): Promise<FleetViolationDoc[]> {
    if (ids.length === 0) return [];
    return this.model
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) }, isDeleted: false })
      .session(session ?? null)
      .lean<FleetViolationDoc[]>()
      .exec();
  }

  /**
   * R-24 — the drivers' fines still OWED in one year, grouped by whom they are on.
   *
   * THE ROLLUP'S OWN QUESTION, NARROWED: the same live rows, the same year rule
   * (`violationYearBranches`, `filedYear` first) and the same vehicle scope `yearSums` is asked
   * with, kept to `kind: 'driver'` and not collected — exactly what `outstandingDriverAmount` sums.
   * So the groups add up to the drivers' outstanding total of the rollup, to the piastre.
   *
   * Money and count together, as the rollup keeps them: «مجهول ٣ · ٤٥٠ ج.م» is one statement.
   *
   * `year: undefined` is EVERY year — `yearSums(undefined, …)`'s own answer, the board's whole
   * history — which is what the dashboard's «مخالفات قائمة» splits. The attributed group also says
   * how many DIFFERENT employees its fines are on («سائقون معروفون»: a count, no names, no order).
   */
  async driverFineGroups(
    year: number | undefined,
    scope?: {
      vehicleIds?: readonly string[] | undefined;
      vehicleCodes?: readonly string[] | undefined;
    },
  ): Promise<DriverFineGroup[]> {
    const clauses: QueryFilter<FleetViolationDoc>[] = [
      { kind: 'driver' },
      // `$ne: true` and not `false`: the rollup's `$not: ['$collected']` counts a row whose flag
      // is missing as owed, and so must this.
      { collected: { $ne: true } },
    ];
    if (year !== undefined) clauses.push(FleetViolationRepository.yearsClause([year]));
    if (scope?.vehicleIds !== undefined) {
      clauses.push(byVehicleOrBookCode(scope.vehicleIds, scope.vehicleCodes));
    }
    const attributed = { $ne: [{ $ifNull: ['$driverEmployeeId', null] }, null] };
    const rows = await this.model
      .aggregate<{
        _id: { attributed: boolean; driverName: string | null };
        amount: number;
        count: number;
        drivers: unknown[];
      }>([
        { $match: { isDeleted: false, $and: clauses } },
        {
          $group: {
            _id: {
              attributed,
              driverName: { $cond: [attributed, null, { $ifNull: ['$driverName', null] }] },
            },
            amount: { $sum: '$amount' },
            count: { $sum: 1 },
            // The distinct employees — `null` on every unattributed group, counted there as none.
            drivers: { $addToSet: '$driverEmployeeId' },
          },
        },
      ])
      .exec();
    return rows.map((row) => ({
      attributed: row._id.attributed,
      driverName: row._id.driverName ?? null,
      amount: row.amount,
      count: row.count,
      drivers: row._id.attributed ? (row.drivers ?? []).filter((id) => id != null).length : 0,
    }));
  }

  /**
   * «مخالفات السائقين في الفترة» — ONE aggregate over the drivers' fines `filter` names (the
   * register's own `violationFilter`, bounded by the fine's day): how many and how much, of them
   * the ones still OWED (`collected` not true — a missing tick is owed, as everywhere) and the ones
   * collected, as they stand now, and the same two figures per catalog type.
   *
   * `kind: 'driver'` is asked here as well as by the caller: a company statement carries a year and
   * no day, and is never a period's — even under «هذه السنة».
   */
  async periodDigest(filter: QueryFilter<FleetViolationDoc>): Promise<ViolationPeriodSums> {
    const owed = { $ne: ['$collected', true] };
    const [facets] = await this.model
      .aggregate<{
        totals: {
          count: number;
          amount: number;
          owedCount: number;
          owedAmount: number;
          collectedCount: number;
          collectedAmount: number;
        }[];
        byType: { _id: Types.ObjectId; count: number; amount: number }[];
      }>([
        { $match: { isDeleted: false, $and: [{ kind: 'driver' }, filter] } },
        {
          $facet: {
            totals: [
              {
                $group: {
                  _id: null,
                  count: { $sum: 1 },
                  amount: { $sum: '$amount' },
                  owedCount: { $sum: { $cond: [owed, 1, 0] } },
                  owedAmount: { $sum: { $cond: [owed, '$amount', 0] } },
                  collectedCount: { $sum: { $cond: [owed, 0, 1] } },
                  collectedAmount: { $sum: { $cond: [owed, 0, '$amount'] } },
                },
              },
            ],
            byType: [
              {
                $group: {
                  _id: '$violationTypeId',
                  count: { $sum: 1 },
                  amount: { $sum: '$amount' },
                },
              },
            ],
          },
        },
      ])
      .exec();
    const totals = facets?.totals[0];
    return {
      count: totals?.count ?? 0,
      amount: totals?.amount ?? 0,
      owed: { count: totals?.owedCount ?? 0, amount: totals?.owedAmount ?? 0 },
      collected: { count: totals?.collectedCount ?? 0, amount: totals?.collectedAmount ?? 0 },
      byType: (facets?.byType ?? []).map((row) => ({
        violationTypeId: String(row._id),
        count: row.count,
        amount: row.amount,
      })),
    };
  }

  async yearSums(
    years: readonly number[] | undefined,
    /**
     * WHICH CARS, if any. `vehicleIds: undefined` means every car; `[]` means the codes the
     * reader typed matched none of the registry's, which narrows to nothing but the old book's
     * own rows — `byVehicleOrBookCode` keeps those reachable by the code the book wrote.
     */
    scope?: {
      vehicleIds?: readonly string[] | undefined;
      vehicleCodes?: readonly string[] | undefined;
    },
  ): Promise<ViolationYearSums[]> {
    /*
     * ONE CLAUSE EACH, UNDER `$and` — never merged into one object.
     *
     * Both narrowings speak `$or`: the years ask each shape its own way, and the cars ask the
     * registry's ids OR the old book's codes. Written as two keys on one object the second would
     * overwrite the first, and the board would answer for every year the moment a car was picked
     * — a filter silently widening, which is the failure this whole endpoint has just had.
     */
    const clauses: QueryFilter<FleetViolationDoc>[] = [];
    // No years asked for means EVERY year — the board is read as a history, and «all of them»
    // is the answer an absent clause gives, not an empty `$or` that would match nothing.
    if (years !== undefined && years.length > 0) {
      clauses.push(FleetViolationRepository.yearsClause(years));
    }
    if (scope?.vehicleIds !== undefined) {
      clauses.push(byVehicleOrBookCode(scope.vehicleIds, scope.vehicleCodes));
    }
    const match: QueryFilter<FleetViolationDoc> = {
      isDeleted: false,
      ...(clauses.length === 0 ? {} : { $and: clauses }),
    };
    const rows = await this.model.aggregate<{
      _id: { vehicleId: Types.ObjectId | null; vehicleCode: string | null; year: number };
      vehicleCount: number;
      vehicleAmount: number;
      driverCount: number;
      driverAmount: number;
      outstandingVehicleAmount: number;
      outstandingDriverAmount: number;
      outstandingVehicleCount: number;
      outstandingDriverCount: number;
      rowCount: number;
      collectedCount: number;
    }>([
      { $match: match },
      {
        $group: {
          // The two shapes carry their year differently — a statement row stores it, a driver row
          // implies it through the event date — so the grouping key derives one from the other.
          // UTC, the same boundary `yearClause` filters on, so narrowing and grouping agree.
          _id: {
            vehicleId: '$vehicleId',
            // The old book's code, for rows whose car the registry never had — so two such cars
            // are two groups and not one group keyed on the value `null`.
            vehicleCode: { $ifNull: ['$vehicleCode', null] },
            // WHICH BLOCK THIS ROW IS COUNTED IN, in the order the answer is owed: the year it was
            // carried onto, else a statement row's own stored year, else the year a driver's event
            // date falls in. The same order `violationYearBranches` narrows by — a row that
            // filtered into one block and grouped under another would go missing from both.
            year: {
              $ifNull: [
                '$filedYear',
                { $ifNull: ['$year', { $year: { date: '$date', timezone: 'UTC' } }] },
              ],
            },
          },
          // WHAT THE YEAR ACTUALLY HOLDS — collected or not. «عاوز لما اعمل على عربيه صح كل
          // الارقام بتاعت العربيه تفضل موجوده متتحولش ل صفر».
          //
          // These four used to drop a row the moment it was ticked, so settling a car turned its
          // whole line to zeroes and the reader lost the figures they had just agreed. A tick is
          // a statement about PAYMENT, not a delete: the line keeps saying what the year came to,
          // and the green tint is what says it is paid.
          //
          // The outstanding balance did not go away — it moved to `outstanding*` below, which is
          // what the board's footer adds up. Two sets of figures because the screen asks two
          // questions at once: what is this car's year, and how much is still owed across the
          // board. It is the drivers' half's own behaviour, which the owner pointed at: «المبلغ
          // موجود عادى 400 او 700 ... بس الخلفية خضرا والاجمالى بتاع السواقيين بينقص».
          //
          // MONEY AND COUNTS MOVE TOGETHER, deliberately: they sit in the same table row, so a
          // count that excluded what the amount included would print «٣ مخالفات · ٠٫٠٠ ج.م» — a
          // line that contradicts itself.
          vehicleCount: {
            $sum: { $cond: [{ $eq: ['$kind', 'vehicle'] }, { $ifNull: ['$count', 0] }, 0] },
          },
          vehicleAmount: {
            $sum: { $cond: [{ $eq: ['$kind', 'vehicle'] }, '$amount', 0] },
          },
          driverCount: {
            $sum: { $cond: [{ $eq: ['$kind', 'driver'] }, 1, 0] },
          },
          driverAmount: {
            $sum: { $cond: [{ $eq: ['$kind', 'driver'] }, '$amount', 0] },
          },
          // …AND WHAT IS STILL OWED, which is what the footer adds up: «الاجماليات بتاعت الجدول
          // العربيه اللى خلصت تتطرح من الجدول». Summed per ROW rather than per group, so a car
          // half-settled contributes the half it still owes — the same arithmetic the drivers'
          // board does in hand, and the reason its total moves the moment one fine is ticked.
          //
          // Computed here, beside the figures it is the complement of, rather than subtracted on
          // the client: a footer that derived it from a rounded column would drift from the rows.
          //
          // The exclusion is a $cond INSIDE the group, never a `collected: false` in the $match.
          // Matching would take the settled rows out of `rowCount`/`collectedCount` too, and those
          // two are what the board's three-state tick, its green tint and the «الحالة» filter are
          // computed from — a fully-collected group would stop reporting that it is collected.
          outstandingVehicleAmount: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ['$kind', 'vehicle'] }, { $not: ['$collected'] }] },
                '$amount',
                0,
              ],
            },
          },
          // The COUNTS of the same two, for the signed sheet's table. Counted the same way the
          // full figures are — a statement row carries `count` fines, a driver row is one.
          outstandingVehicleCount: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ['$kind', 'vehicle'] }, { $not: ['$collected'] }] },
                { $ifNull: ['$count', 0] },
                0,
              ],
            },
          },
          outstandingDriverCount: {
            $sum: {
              $cond: [{ $and: [{ $eq: ['$kind', 'driver'] }, { $not: ['$collected'] }] }, 1, 0],
            },
          },
          outstandingDriverAmount: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ['$kind', 'driver'] }, { $not: ['$collected'] }] },
                '$amount',
                0,
              ],
            },
          },
          // ROWS, not fines: a statement row of «×5» is one row that is collected or not, so the
          // group's tick counts documents rather than the `count` on them — and it counts them
          // whether they are collected or not, because «٣ من ٥ محصَّلة» is exactly the question
          // these two answer.
          //
          // EVERY ROW IN THE GROUP. These two are what the board's tick sets, what its colour is
          // read from and what the «الحالة» filter sorts on, so they must count exactly what that
          // tick reaches — and it reaches the whole block now, the statement rows and the drivers'
          // fines on the same car and year alike. Counting less would leave a fully settled group
          // reporting «بعضها» for ever; counting more would leave one that can never turn green.
          rowCount: { $sum: 1 },
          collectedCount: { $sum: { $cond: ['$collected', 1, 0] } },
        },
      },
    ]);
    return rows.map((row) => ({
      vehicleId: row._id.vehicleId == null ? null : String(row._id.vehicleId),
      vehicleCode: row._id.vehicleCode ?? null,
      year: row._id.year,
      vehicleCount: row.vehicleCount,
      vehicleAmount: row.vehicleAmount,
      driverCount: row.driverCount,
      driverAmount: row.driverAmount,
      outstandingVehicleAmount: row.outstandingVehicleAmount,
      outstandingDriverAmount: row.outstandingDriverAmount,
      outstandingVehicleCount: row.outstandingVehicleCount,
      outstandingDriverCount: row.outstandingDriverCount,
      rowCount: row.rowCount,
      collectedCount: row.collectedCount,
    }));
  }
}

/**
 * The drivers' fines still owed in a year, cut by WHO they are on (R-24) — one group per name for
 * the fines no employee is named on, one group for every attributed fine. The caller sorts the
 * names into «مجهول» and «اسم غير مربوط» with the contract's own `isUnknownFleetDriver`.
 */
export interface DriverFineGroup {
  /** An employee is named on these fines. */
  attributed: boolean;
  /** The book's name, for an unattributed group; `null` for the attributed one or no name. */
  driverName: string | null;
  amount: number;
  count: number;
  /** The distinct employees the attributed group's fines are on; 0 on an unattributed group. */
  drivers: number;
}

/** The period's drivers' fines as the aggregate sums them — money unrounded, names unread. */
export interface ViolationPeriodSums {
  count: number;
  amount: number;
  owed: { count: number; amount: number };
  collected: { count: number; amount: number };
  byType: { violationTypeId: string; count: number; amount: number }[];
}

class FleetGrievanceRepository extends BaseRepository<FleetGrievanceDoc> {
  constructor() {
    super(FleetGrievanceModel, {});
  }

  async findByVehicleAndYear(vehicleId: string, year: number): Promise<FleetGrievanceDoc | null> {
    return this.model
      .findOne({ vehicleId: new Types.ObjectId(vehicleId), year, isDeleted: false })
      .lean<FleetGrievanceDoc>()
      .exec();
  }

  /**
   * The reload's sweep of the grievance figures — see `grievancesRecordedBefore` for which, and
   * `FleetViolationRepository.softDeleteRecordedBefore` for why it is soft and names nobody.
   *
   * It frees `ux_vehicle_year` (partial on `isDeleted: false`) for the book's figure to be
   * written again beside the fines it belongs to.
   */
  async softDeleteRecordedBefore(cutoff: Date, at: Date): Promise<number> {
    const result = await this.model
      .updateMany(grievancesRecordedBefore(cutoff), {
        $set: { isDeleted: true, deletedAt: at, deletedBy: null },
        $inc: { __v: 1 },
      })
      .exec();
    return result.modifiedCount;
  }

  /** Every figure the sweep has deleted, on any attempt — the same test as the fines' count. */
  async countSweptBefore(cutoff: Date): Promise<number> {
    return this.model
      .countDocuments({
        isDeleted: true,
        deletedBy: null,
        createdAt: { $lt: cutoff },
        deletedAt: { $gte: cutoff },
      })
      .exec();
  }

  /**
   * Figures recorded before `cutoff` that somebody set again on or after it — the ones the sweep
   * LEAVES. Durable: nothing the reload does touches them, so a take-over finds the same list.
   */
  async recordedBeforeChangedSince(cutoff: Date): Promise<FleetGrievanceDoc[]> {
    return this.model
      .find({ isDeleted: false, createdAt: { $lt: cutoff }, updatedAt: { $gte: cutoff } })
      .lean<FleetGrievanceDoc[]>()
      .exec();
  }

  /** The grievances of SEVERAL years, ORed — the rollup's other half, narrowed the same way. */
  async forYears(
    years: readonly number[] | undefined,
    vehicleIds?: readonly string[] | undefined,
  ): Promise<FleetGrievanceDoc[]> {
    const filter: QueryFilter<FleetGrievanceDoc> = {
      isDeleted: false,
      // Nothing ticked is every year, exactly as it is for the sums beside it.
      ...(years === undefined || years.length === 0 ? {} : { year: { $in: [...years] } }),
    };
    // A grievance is a figure about a car the REGISTRY has — it carries no book code — so an
    // empty list is an honest "none of them", not a filter to drop.
    if (vehicleIds !== undefined) {
      filter.vehicleId = { $in: vehicleIds.map((id) => new Types.ObjectId(id)) };
    }
    return this.model.find(filter).lean<FleetGrievanceDoc[]>().exec();
  }
}

/**
 * The `$or` branches that mean «this row belongs to one of these years».
 *
 * TWO BRANCHES PER YEAR, because the collection holds two shapes and they answer «which year?»
 * differently: a vehicle statement row STORES the year, a driver event row implies it through its
 * date. A single date range would miss every statement row; a single `year` equality would miss
 * every driver row.
 *
 * One branch pair PER YEAR rather than one widened range, because the years a reader ticks need
 * not be adjacent — «٢٠٢٤ و٢٠٢٦» is an ordinary comparison, and a `$gte`/`$lt` span across it
 * would silently include the year between them.
 *
 * A MOVED ROW ANSWERS WITH `filedYear` AND WITH NOTHING ELSE. A driver's fine carried onto another
 * year's statement belongs to THAT year and must stop belonging to its date's — so the date branch
 * is guarded by `filedYear: null` rather than simply joined by a third. Left additive, a fine moved
 * from 2025 into 2026 would match both years at once, and «٢٠٢٤ و٢٠٢٦» — the very comparison this
 * helper exists for — would count it twice and sum its money twice.
 *
 * Exported for its own test: it is pure, and it is where a multi-year filter goes wrong quietly.
 */
export const violationYearBranches = (years: readonly number[]): QueryFilter<FleetViolationDoc>[] =>
  years.flatMap((year) => [
    { kind: 'vehicle', year } as QueryFilter<FleetViolationDoc>,
    // Carried onto this year's statement, whatever day it happened on.
    { kind: 'driver', filedYear: year } as QueryFilter<FleetViolationDoc>,
    // …and the ordinary case: nobody moved it, so its own date says which year it is in.
    {
      kind: 'driver',
      filedYear: null,
      date: { $gte: new Date(Date.UTC(year, 0, 1)), $lt: new Date(Date.UTC(year + 1, 0, 1)) },
    } as QueryFilter<FleetViolationDoc>,
  ]);

/**
 * WHICH FINES THE RELOAD'S SWEEP TAKES — «امسح من ecms كل المخالفات لحد يوم 23 يعنى من يوم 24
 * البدايه».
 *
 * RECORDED, not dated: `createdAt`, the moment the row was written on this system, and never the
 * fine's own `date` or `year`. The owner's line is about what was ENTERED here up to 23 September
 * — the first import's rows and whatever was typed beside them — and a fine typed on the 25th for
 * something that happened in March is exactly the kind of row that must stay.
 *
 * Live rows only: a row already deleted, by a person or by the old book, is left as it lies.
 *
 * NEVER A ROW OF THE BOOK ITSELF (`fromOldBook`). The reload writes those after the cutoff, so the
 * date alone would already spare them; this says it outright, so that a take-over after a lapsed
 * lease can never sweep up the rows the first attempt had just written, whatever the clock says.
 *
 * Exported and pure for its test — a filter is where a sweep goes wrong quietly.
 */
export const violationsRecordedBefore = (cutoff: Date): QueryFilter<FleetViolationDoc> => ({
  isDeleted: false,
  createdAt: { $lt: cutoff },
  fromOldBook: { $ne: true },
});

/**
 * WHICH GRIEVANCE FIGURES THE SWEEP TAKES: live, recorded before the cutoff, AND not set again
 * since.
 *
 * The owner named the fines; the figures go with them because the book carries its own, and a
 * figure left standing would keep the book's from being written back (one per vehicle and year).
 * But a figure is ONE row that a person edits in place — `setGrievance` updates it rather than
 * writing a new one — so its `createdAt` says when the first import wrote it, not when its current
 * value was entered. A figure somebody set on the 25th is work done from the 24th on, which the
 * owner said stays as it is; so it is left, and the book's figure for that year is then reported
 * beside it (`grievancesKept`) instead of written over it.
 */
export const grievancesRecordedBefore = (cutoff: Date): QueryFilter<FleetGrievanceDoc> => ({
  isDeleted: false,
  createdAt: { $lt: cutoff },
  updatedAt: { $lt: cutoff },
});

export const fleetViolationRepository = new FleetViolationRepository();
export const fleetGrievanceRepository = new FleetGrievanceRepository();
