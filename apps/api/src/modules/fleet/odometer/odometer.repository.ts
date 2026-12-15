import { Types, type ClientSession, type QueryFilter, type PipelineStage } from 'mongoose';
import { ymdOf, ymdToUtcDate, type FleetOdometerSummaryDto, type Paginated } from '@ecms/contracts';
import { BaseRepository, type ListParams } from '../../../shared/base/base.repository';
import { FleetOdometerLogModel, type FleetOdometerLogDoc } from './odometer.model';
import { FleetVehicleModel } from '../vehicles/vehicle.model';
import { VEHICLE_CODE_SORT } from '../vehicles/vehicle.repository';
import { anyVehicleCode } from '../vehicles/vehicle-code-match';
import { driverNameSorts } from '../fleet-sort-keys';
import { bookRefFilter, groupByKey, type BookRef } from '../go-live/book-ref';
import { KM_ROW_KIND_EXPR, type KmRow } from './km-rules';

export interface LatestReading {
  vehicleId: string;
  /**
   * The vehicle's latest known reading — `max(outReading, inReading ?? outReading)` of the row with
   * the HIGHEST OPENING reading (عداد الخروج), the later day and then the later insert first among
   * rows that share it (see `latestReadings`). The same row the FR-2 floor is taken from.
   */
  reading: number;
  date: Date;
  /**
   * The log row `reading` came from — the very row the `$first` below picked, so a screen can mark
   * the reading the alarm measured rather than work out a «latest row» of its own.
   */
  logId: string;
  /**
   * The NEWEST-dated row's effective reading and its day (C6). Equal to `reading`/`date` on a
   * healthy chain; different only when the highest opening reading is not the newest — a typo, or
   * a reading typed on the wrong car — which the alarm card says in so many words.
   */
  newest: ChainBound;
}

/**
 * A row's EFFECTIVE reading: how far the car had got by the end of that row — the closing reading
 * of a closed period, the opening one of an open period. The per-row gap reads the same figure off
 * a document (`rowReading` in `service-gap.ts`), so the alarm's latest reading and a row's gap are
 * the same number on the same row. It is what `latestReadings` REPORTS for the row it picks — never
 * what it picks the row by (see there).
 */
const EFFECTIVE_READING = {
  $max: ['$outReading', { $ifNull: ['$inReading', '$outReading'] }],
} as const;

/** One end of the bracket: a reading and the date it was taken on. */
export interface ChainBound {
  reading: number;
  date: Date;
}

/**
 * The chain's order, as a TOTAL order.
 *
 * `outReading` alone does not order the chain: FR-2 refuses a new reading BELOW the floor and
 * accepts one equal to it, so two rows can legitimately share a value. MongoDB's sort is not
 * stable, so at that point "the latest reading" — and the DATE that travels with it — became
 * whichever row the server happened to return. `_id` is monotonic per insert, so it settles the
 * tie the way the chain was actually written, and every date-bounded question that picks "the
 * highest OPENING reading" uses this same order rather than a private one.
 *
 * The car's LATEST reading (`latestReadings`) ranks by the same opening reading, with the row's
 * DAY between it and `_id`: a tie on the opening reading is ordinary (a parked day, then the next
 * day opening where it stood), and there the later day is the one that counts.
 */
const NEWEST_FIRST = { outReading: -1, _id: -1 } as const;

/**
 * A row that IS A LINK IN THE CHAIN.
 *
 * A day recorded with no reading (`outReading: null`, see `odometer.model.ts`) is a record of who
 * drove, not a measurement — it must never come back as a bound, a predecessor, a neighbour, a
 * chain head or a latest reading. Every question the chain is asked carries this clause, and
 * missing one is silent and wrong in the expensive direction: MongoDB sorts `null` BELOW `0`, so
 * an unfiltered day-row would win `sort({ outReading: 1 })` and become an upper bound of nothing,
 * refusing every legitimate reading after it.
 */
const ON_THE_CHAIN = { outReading: { $ne: null } } as const;

/**
 * How many cars one command asks about when each car is its own question (`perCar`). A pipeline
 * holds at most 1,000 stages and each car is one; the fleet is a hundred or two, so it is one
 * command — a few hundred more cars would still be.
 */
const CARS_PER_COMMAND = 500;

/**
 * A car asked for a bound twice is cut at the LATER day: «before either day» is before the later.
 */
const latest = (held: Date, next: Date): Date => (next > held ? next : held);

/**
 * A car asked for its days twice counts from the EARLIER day — and from the start if either says
 * so.
 */
const earliestOrAll = (held: Date | null, next: Date | null): Date | null =>
  held === null || next === null ? null : next < held ? next : held;

/**
 * «One of these cars»: by registry id, or — for a row kept from the old book on a car the
 * registry never had — by the code the book wrote. Shared by every register that keeps such rows.
 * An empty id list with no codes still narrows to NOTHING, as the callers' comments promise.
 *
 * The book's code is matched as the registry's is (`anyVehicleCode`): «كورولا 1» finds a row the
 * book wrote «كورولا 1 » or «كورولا  1», and «mg 2» one it wrote «MG 2».
 */
export const byVehicleOrBookCode = <T>(
  vehicleIds: readonly string[],
  vehicleCodes: readonly string[] | undefined,
): QueryFilter<T> => {
  const ids = { vehicleId: { $in: vehicleIds.map((id) => new Types.ObjectId(id)) } };
  if (vehicleCodes === undefined || vehicleCodes.length === 0) return ids as QueryFilter<T>;
  return { $or: [ids, { vehicleCode: anyVehicleCode(vehicleCodes) }] } as QueryFilter<T>;
};

class FleetOdometerRepository extends BaseRepository<FleetOdometerLogDoc> {
  constructor() {
    super(FleetOdometerLogModel, {});
  }

  async findOpen(vehicleId: string, session?: ClientSession): Promise<FleetOdometerLogDoc | null> {
    return this.model
      .findOne({
        vehicleId: new Types.ObjectId(vehicleId),
        inReading: null,
        isDeleted: false,
        ...ON_THE_CHAIN,
      })
      .session(session ?? null)
      .lean<FleetOdometerLogDoc>()
      .exec();
  }

  /** How a row is told from another for the go-live import: the car, the day, the opening reading. */
  rowKey(date: Date, outReading: number): string {
    return `${date.toISOString()}|${outReading}`;
  }

  /**
   * Every live row for one car — by registry id, or by the old book's code for a car the registry
   * never had — grouped by key: what the go-live import checks before writing, so a run taken
   * over after a lapsed lease skips the rows the first attempt already wrote, and what it fills
   * a driver's NAME into where an earlier run left the driver empty.
   */
  async existingByKey(ref: BookRef): Promise<Map<string, FleetOdometerLogDoc[]>> {
    const rows = await this.model
      .find({ ...bookRefFilter<FleetOdometerLogDoc>(ref), ...ON_THE_CHAIN })
      .lean<FleetOdometerLogDoc[]>()
      .exec();
    // Every row the book ever wrote carries an opening reading, so a day recorded with no reading
    // on the new screen is not one of them and is left out of the question entirely.
    return groupByKey(rows, (row) => this.rowKey(row.date, row.outReading as number));
  }

  /**
   * The go-live import's second repair on a row already written: the closing reading the BOOK
   * never gave, re-filled from the row that now follows it, so a row inserted between two the
   * last run wrote leaves the chain meeting. Only ever called for a row nobody has touched since
   * the import created it — see `applyOdometerImport`.
   */
  async setClosing(id: Types.ObjectId, inReading: number, km: number): Promise<void> {
    await this.model.updateOne({ _id: id }, { $set: { inReading, km } }).exec();
  }

  /**
   * The go-live import's third repair: a row IT wrote deleted only because the car's one open
   * period was already taken, brought back now that it is not. Nobody has touched the row since
   * the import created it — see `applyOdometerImport` — so putting it back is putting back what
   * the book said, not overruling anyone.
   */
  async restore(id: Types.ObjectId, inReading: number | null, km: number | null): Promise<void> {
    await this.model
      .updateOne(
        { _id: id },
        { $set: { isDeleted: false, deletedAt: null, deletedBy: null, inReading, km } },
      )
      .exec();
  }

  /** The go-live import's one repair on a row already written: the driver's name, where it had none. */
  async setDriverNames(
    id: Types.ObjectId,
    names: { driver1Name?: string; driver2Name?: string },
  ): Promise<void> {
    await this.model.updateOne({ _id: id }, { $set: names }).exec();
  }

  /**
   * Several rows in ONE insert — the go-live import's write, one call per vehicle rather than
   * one per reading. Stamps `createdBy`/`updatedBy` exactly as `create` does, so a row written
   * here is indistinguishable from one recorded on the screen. Ordered, so a failure names the
   * first row that could not be written and leaves the rows before it in place for the take-over
   * to find.
   */
  async createMany(
    rows: readonly Partial<FleetOdometerLogDoc>[],
    meta: { by: string | null; session?: ClientSession },
  ): Promise<FleetOdometerLogDoc[]> {
    const by = meta.by === null ? null : new Types.ObjectId(meta.by);
    const docs = await FleetOdometerLogModel.create(
      rows.map((row) => ({ ...row, createdBy: by, updatedBy: by })),
      { session: meta.session ?? null, ordered: true },
    );
    return docs.map((doc) => doc.toObject() as FleetOdometerLogDoc);
  }

  /**
   * Chain neighbours of an entry — the row dated just before it and the row dated just after it
   * (correction and delete flows, §4.3).
   *
   * BY DATE, in the same (date, _id) order `findPriorByDate` splices a new reading by, so the row a
   * correction rewrites is the row `record()` would have closed. It used to be by READING, which is
   * the same thing only while the book has no typo in it: car 219 carries 118,722 on 29–30 July
   * where 85,482 → 85,543 was meant, and reading order made the car's OPEN period of 29 September
   * the «previous» row of that July day — so correcting the typo could close today's open period
   * on a figure from July. A day is the one thing about a row nobody mistypes into the next car.
   *
   * Several rows on one day keep the order they were written in (`_id`), as `findPriorByDate` does.
   */
  async findNeighbors(
    entry: FleetOdometerLogDoc,
    session?: ClientSession,
  ): Promise<{ prev: FleetOdometerLogDoc | null; next: FleetOdometerLogDoc | null }> {
    const base = { vehicleId: entry.vehicleId, isDeleted: false, ...ON_THE_CHAIN };
    // Strictly-earlier / strictly-later WOULD skip a row on the same day, leaving two rows of one
    // day with no relationship in either direction — so the comparison falls back to `_id`.
    const lower = {
      $or: [{ date: { $lt: entry.date } }, { date: entry.date, _id: { $lt: entry._id } }],
    };
    const higher = {
      $or: [{ date: { $gt: entry.date } }, { date: entry.date, _id: { $gt: entry._id } }],
    };
    const prevRow = () =>
      this.model
        .findOne({ ...base, ...lower })
        .sort({ date: -1, _id: -1 })
        .session(session ?? null)
        .lean<FleetOdometerLogDoc>()
        .exec();
    const nextRow = () =>
      this.model
        .findOne({ ...base, ...higher })
        .sort({ date: 1, _id: 1 })
        .session(session ?? null)
        .lean<FleetOdometerLogDoc>()
        .exec();
    // Inside a transaction, one after the other — the reason is on `chainBounds`.
    const [prev, next] =
      session === undefined
        ? await Promise.all([prevRow(), nextRow()])
        : [await prevRow(), await nextRow()];
    return { prev, next };
  }

  /**
   * The row a reading taken on `on` would FOLLOW in the chain: the latest-dated entry on or before
   * that day, newest insert first among several on the same day.
   *
   * BY DATE, AND DELIBERATELY NOT BY READING. Reading order is the chain's order only while the
   * two agree, and they can tie: FR-2 accepts a reading equal to the one before it (a car that did
   * not move), so three equal readings order by `_id` — by the order somebody typed them — and a
   * day entered late would splice itself in after a day that comes later in the calendar. The
   * chain would then hold its open period in the middle of its own history.
   *
   * Splicing by date cannot break the model's invariant. The new row takes over whatever this row
   * was closing with, so `inReading` of entry k is still `outReading` of entry k+1 wherever the
   * new row lands — that holds for any choice of predecessor, which is what makes it safe to
   * choose the one that is also correct.
   *
   * `null` = nothing on or before that day, which makes the new reading the chain's head.
   */
  async findPriorByDate(
    vehicleId: string,
    on: Date,
    session?: ClientSession,
  ): Promise<FleetOdometerLogDoc | null> {
    return this.model
      .findOne({
        vehicleId: new Types.ObjectId(vehicleId),
        isDeleted: false,
        ...ON_THE_CHAIN,
        date: { $lt: FleetOdometerRepository.dayAfter(on) },
      })
      .sort({ date: -1, _id: -1 })
      .session(session ?? null)
      .lean<FleetOdometerLogDoc>()
      .exec();
  }

  /**
   * A day this vehicle already has on record WITHOUT a reading. The only thing that stops the
   * same empty day being logged twice — no unique index can, because the row is deliberately not
   * a measurement and two of them are indistinguishable.
   */
  async findDayWithoutReading(
    vehicleId: string,
    on: Date,
    session?: ClientSession,
  ): Promise<FleetOdometerLogDoc | null> {
    return this.model
      .findOne({
        vehicleId: new Types.ObjectId(vehicleId),
        isDeleted: false,
        outReading: null,
        date: {
          $gte: FleetOdometerRepository.dayOf(on),
          $lt: FleetOdometerRepository.dayAfter(on),
        },
      })
      .session(session ?? null)
      .lean<FleetOdometerLogDoc>()
      .exec();
  }

  /** The chain's earliest-dated entry — the row a new head has to hand its reading on to. */
  async findChainHead(
    vehicleId: string,
    session?: ClientSession,
  ): Promise<FleetOdometerLogDoc | null> {
    return this.model
      .findOne({ vehicleId: new Types.ObjectId(vehicleId), isDeleted: false, ...ON_THE_CHAIN })
      .sort({ date: 1, _id: 1 })
      .session(session ?? null)
      .lean<FleetOdometerLogDoc>()
      .exec();
  }

  /**
   * The latest — and the newest — reading per vehicle in one command: the alarm engine's read
   * (§4.4), and the record dialog's «الخادم يتوقع» (`expectedReading`).
   *
   * RANKED BY عداد الخروج (`outReading`), THEN BY DAY, THEN BY INSERT — the order the FR-2 guard
   * (`chainBounds`, `NEWEST_FIRST`) takes its floor in, so the hint and the guard name one row —
   * and the row's EFFECTIVE reading, `max(out, in ?? out)`, is what is REPORTED for it.
   *
   * WHY NOT RANK BY THE EFFECTIVE READING (PR #639, reverted here). The old book's rows do not
   * always chain — a row's عداد الدخول can sit above the next row's عداد الخروج (see
   * `correction-rules.ts`), and the go-live import keeps them as the book wrote them — and a
   * closing reading can carry a typo or a test figure. Ranked by `max(out, in)`, such an OLD row's
   * closing reading became the car's latest reading: car 255 read 128,457 and the dialog said
   * «الخادم يتوقع 1,008,500 كم أو أكثر», dated months back, with a negative km preview, and the
   * alarm measured from that figure too. An opening reading is the one the chain is guarded by, so
   * a bad closing reading on an old row can no longer win.
   *
   * WHY THE DAY BEFORE `_id` (batch 3, step 0). «لو ماشية 150 … وكتبت بعد كده دخول بتاع تاني يوم
   * 200 … بيكتب لي كيلومتر 50 وما بيضيفش 50 دي على فرق الصيانة». A parked day (150 → 150) and the
   * next day (150 → 200) share the top opening reading. By `_id` alone, whichever was WRITTEN last
   * won — and when that was the parked day, the car read 150 and the day's 50 km never reached
   * «فارق عداد الصيانة». By day, the later day wins whatever order they were typed in, and its
   * closing reading — 200 — is the one reported. `_id` settles two rows of one day, so the answer is
   * a total order.
   *
   * `newest` is the same figure for the newest-dated row — the latest day, then the later insert —
   * as the register lists it first.
   *
   * ONE ROW PER CAR, NEVER THE CAR'S HISTORY (owner, 2026-12-13: «آخر قراءة بس، limit 1»). This was
   * one `$group` over every live row of every asked car — the whole fleet's history sorted in
   * memory to keep a hundred rows, on every refresh of the odometer page. Each answer is the FIRST
   * row of the car in one order, so it is asked as exactly that: a `$sort` the index already holds,
   * and a `$group` that keeps only `$first` — which the database answers by reading each car's
   * first key and stepping to the next car (a distinct scan), one key per car. The two orders are
   * two indexes, `ix_live_vehicle_reading` and `ix_live_vehicle_date`, so the two questions are two
   * scans in one command. Each reports the effective reading of the row it picks — `$first` of the
   * expression over that row's own fields: the same figure, from the same row, as a pass that
   * computed it before sorting.
   *
   * ONE SNAPSHOT FOR BOTH SCANS (review, 2026-12-13). The old single `$group` filled `reading` and
   * `newest` from one stream of rows; two scans at the default read concern are two moments, and a
   * reading saved between them came back as `newest` while `reading` was still the row before it —
   * a healthy car shown «أعلى قراءة ليست أحدث قراءة» for that refresh, and measured from the stale
   * figure. So the command reads at `snapshot`: both scans, and any `getMore` past the first batch,
   * see the register at one point in time. The deployment is a replica set (ADR-005), and nothing
   * here runs in a session, so the read concern is the command's own. At one snapshot the two scans
   * find the same cars; the fallback below (a car's own row as its newest) is only a guard.
   */
  async latestReadings(vehicleIds: readonly string[]): Promise<Map<string, LatestReading>> {
    if (vehicleIds.length === 0) return new Map();
    const live = {
      vehicleId: { $in: vehicleIds.map((id) => new Types.ObjectId(id)) },
      isDeleted: false,
      ...ON_THE_CHAIN,
    };
    // The same `$first` on the same total order for every field, so the id is the row the reading
    // and the date were taken from. `inReading` never sits below `outReading` on a stored row, but
    // the max is taken anyway: the answer reports how far the picked row got, whatever a row holds.
    const firstRow = {
      _id: '$vehicleId',
      logId: { $first: '$_id' },
      date: { $first: '$date' },
      reading: { $first: EFFECTIVE_READING },
    };
    const rows = await this.model
      .aggregate<{
        _id: Types.ObjectId;
        kind: 'latest' | 'newest';
        logId: Types.ObjectId;
        date: Date;
        reading: number;
      }>([
        { $match: live },
        // By the opening reading — never by the effective one: an old row's closing reading must not
        // win.
        { $sort: { vehicleId: 1, outReading: -1, date: -1, _id: -1 } },
        { $group: firstRow },
        { $set: { kind: 'latest' } },
        {
          $unionWith: {
            coll: this.model.collection.name,
            pipeline: [
              { $match: live },
              { $sort: { vehicleId: 1, date: -1, _id: -1 } },
              { $group: firstRow },
              { $set: { kind: 'newest' } },
            ],
          },
        },
      ])
      .readConcern('snapshot');
    const newest = new Map(
      rows.flatMap((row) => (row.kind === 'newest' ? [[String(row._id), row] as const] : [])),
    );
    return new Map(
      rows.flatMap((row) => {
        if (row.kind !== 'latest') return [];
        const id = String(row._id);
        const last = newest.get(id) ?? row;
        return [
          [
            id,
            {
              vehicleId: id,
              reading: row.reading,
              date: row.date,
              logId: String(row.logId),
              newest: { reading: last.reading, date: last.date },
            },
          ] as const,
        ];
      }),
    );
  }

  /**
   * Midnight UTC of the day AFTER `on` — the exclusive end of the day `on` names.
   *
   * Both a visit date and a reading date arrive as `<input type="date">` → midnight UTC, so a
   * bare `$lte` would already cover them; the next midnight is used for the same reason
   * `logFilter`'s `to` bound is, so a reading stamped with a TIME on that day still counts as
   * that day rather than falling through to the following one and reading as "later".
   */
  private static dayAfter(on: Date): Date {
    const end = new Date(on);
    end.setUTCHours(0, 0, 0, 0);
    end.setUTCDate(end.getUTCDate() + 1);
    return end;
  }

  /** Midnight UTC of the day `on` names — the inclusive start of it, the pair to `dayAfter`. */
  private static dayOf(on: Date): Date {
    const start = new Date(on);
    start.setUTCHours(0, 0, 0, 0);
    return start;
  }

  /**
   * The two bounds a counter measured on `on` would have to sit between to be a point on this
   * vehicle's chain: the highest reading dated on or before that day, and the lowest dated after
   * it. Either may be absent, and an absent bound constrains nothing — a car whose first reading
   * comes after its service has no lower bound, one not read since has no upper bound.
   *
   * Two indexed look-ups rather than one aggregate, because the two questions are not symmetric.
   *
   * BOTH SIDES READ `outReading` ONLY, AND THAT IS THE WHOLE SUBTLETY. A row's `inReading` is not
   * a reading taken on that row's date — it is the SHARED reading that opens the next period, so
   * it was measured on the NEXT row's date. `latestReadings` is right to take `max(out, in)`,
   * because it asks "how far has this car got?" and has no date bound at all. Here the question
   * is bounded BY a date, and folding in `inReading` would import a future reading into the past:
   * a car read at 100,000 on the 1st and 400,000 on the 1st of next month has one row dated the
   * 1st carrying both numbers, and asking for the bracket mid-month must answer 100,000.
   *
   * Nothing is lost by dropping it. That shared reading belongs to the row that opens with it,
   * and that row is dated after the boundary — so the upper look-up finds the very same number.
   */
  async chainBounds(
    vehicleId: string,
    on: Date,
    session?: ClientSession,
  ): Promise<{ lower: ChainBound | null; upper: ChainBound | null }> {
    const end = FleetOdometerRepository.dayAfter(on);
    const base = { vehicleId: new Types.ObjectId(vehicleId), isDeleted: false, ...ON_THE_CHAIN };
    const lowerRow = () =>
      this.model
        .findOne({ ...base, date: { $lt: end } })
        .sort(NEWEST_FIRST)
        .session(session ?? null)
        .lean<FleetOdometerLogDoc>()
        .exec();
    const upperRow = () =>
      this.model
        .findOne({ ...base, date: { $gte: end } })
        .sort({ outReading: 1, _id: 1 })
        .session(session ?? null)
        .lean<FleetOdometerLogDoc>()
        .exec();
    // Inside a transaction, one after the other (see `readCustodyFundTerms`): the MongoDB driver 7
    // starts a transaction on its first REPLY, so two first reads sent together both try to start it
    // and the server refuses the second. Outside one, together as before.
    const [early, late] =
      session === undefined
        ? await Promise.all([lowerRow(), upperRow()])
        : [await lowerRow(), await upperRow()];
    // `ON_THE_CHAIN` is in `base`, so neither row can carry a null reading.
    return {
      lower: early === null ? null : { reading: early.outReading as number, date: early.date },
      upper: late === null ? null : { reading: late.outReading as number, date: late.date },
    };
  }

  /**
   * HOW MANY DAYS THIS CAR WAS DRIVEN WITH NOBODY WRITING THE COUNTER — per vehicle, each counted
   * from its OWN date, in one query for the whole fleet.
   *
   * «يدله انذار ان العربيه دى المفروض تدخل الرقم عشان احسب الصيانه». A day recorded with no
   * reading is on no chain, so it moves no figure the alarm computes — which is exactly why the
   * alarm has to say it is there. «Since the last service» is the window that matters: days
   * before it are already behind the baseline and cannot be part of the distance since.
   *
   * `since: null` counts every such day the car has, for a car with no baseline to count from.
   *
   * COUNTED FROM THE INDEX (owner, 2026-12-13: «العدّ … مباشر من غير ما يفتح السجلات»). Each car is
   * its own count — its live rows with no reading, from its own day on — which is one stretch of
   * `ix_live_vehicle_reading` (the car, then `null`, then the day), so no row is read to count it.
   * It was one `$or` of a branch per car, planned branch by branch on every refresh.
   *
   * THE PRICE, MEASURED (review, 2026-12-13). Only a count is answered from the key alone (a
   * `COUNT_SCAN`); a count per car is one `$unionWith` branch per car, and each branch costs its own
   * parse and plan. On 100 cars × 250 days (mongod 8.0.4) this read opens 0 rows in ~28 ms, where
   * the one `$or` on the same indexes opens the 268 rows it counts in ~6 ms (7.0.24: ~9 ms against
   * ~4 ms and 536 rows). This is the one per-car read that got slower; it runs beside the bounds, and
   * the page as a whole reads far less. Which of the two to keep is the owner's call.
   */
  async daysWithoutReadingSince(
    pairs: readonly { vehicleId: string; since: Date | null }[],
  ): Promise<Map<string, number>> {
    if (pairs.length === 0) return new Map();
    const rows = await this.perCar<{ vehicleId: Types.ObjectId; days: number }>(
      FleetOdometerRepository.perVehicle(pairs, (pair) => pair.since, earliestOrAll).map(
        ([vehicleId, since]) => [
          {
            $match: {
              vehicleId,
              isDeleted: false,
              outReading: null,
              ...(since === null ? {} : { date: { $gte: since } }),
            },
          },
          { $count: 'days' },
          { $set: { vehicleId: { $literal: vehicleId } } },
        ],
      ),
    );
    return new Map(rows.map((row) => [String(row.vehicleId), row.days]));
  }

  /**
   * The LOWER bound for many vehicles at once, each against its OWN date — the alarm projection's
   * read, three times per projection (an exit counter, an entry counter, a visit with neither). One
   * pair per vehicle per call: the answer is keyed by the car.
   *
   * Only the lower side: the projection already holds each vehicle's latest reading, which is the
   * tightest upper bound available to it without a second pass.
   *
   * `includeDay: false` cuts BEFORE the day `on` names instead of after it — the readings the chain
   * held before that day, none of that day's own. The alarm judges a workshop counter that way
   * (R4): the register keeps no time of day, so a reading dated on the service day may well have
   * been taken after the counter was. The default keeps the day, as the bracket always has.
   *
   * ONE ROW PER CAR — «القراءة السابقة تتجاب بطلب صغير لكل عربية (آخر قراءة بس، limit 1)» (owner,
   * 2026-12-13). It was one `$or` of a branch per car feeding a `$sort` and a `$group`: every live
   * row each car had before its day was read, sorted in memory and thrown away but one — 17,744
   * rows for 99 cars on the page's every refresh. Each car is now asked for its first row in the
   * chain's own order (`NEWEST_FIRST`) before its own day, `$limit: 1`, which
   * `ix_live_vehicle_chain` hands over with the day in the key: the rows dated on or after it are
   * passed over in the index, and the answer is read off the key itself. A car asked twice is cut
   * at the later of its days, as the one `$or` answered for it.
   */
  async lowerBoundsAt(
    pairs: readonly { vehicleId: string; on: Date }[],
    { includeDay = true }: { includeDay?: boolean } = {},
  ): Promise<Map<string, ChainBound>> {
    if (pairs.length === 0) return new Map();
    const cut = (on: Date): Date =>
      includeDay ? FleetOdometerRepository.dayAfter(on) : FleetOdometerRepository.dayOf(on);
    const rows = await this.perCar<{ vehicleId: Types.ObjectId; outReading: number; date: Date }>(
      FleetOdometerRepository.perVehicle(pairs, (pair) => cut(pair.on), latest).map(
        ([vehicleId, before]) => [
          { $match: { vehicleId, isDeleted: false, ...ON_THE_CHAIN, date: { $lt: before } } },
          { $sort: NEWEST_FIRST },
          { $limit: 1 },
          { $project: { _id: 0, vehicleId: 1, outReading: 1, date: 1 } },
        ],
      ),
    );
    // The opening reading only, for the reason spelled out on `chainBounds` — the closing one was
    // measured on the NEXT row's date and does not belong to a bound cut at this one.
    return new Map(
      rows.map((row) => [String(row.vehicleId), { reading: row.outReading, date: row.date }]),
    );
  }

  /**
   * Each asked car ONCE, with the one day its question is cut at: `merge` folds the days asked of a
   * car more than once into the day the old `$or` of one branch per pair amounted to.
   */
  private static perVehicle<P extends { vehicleId: string }, D>(
    pairs: readonly P[],
    askedDay: (pair: P) => D,
    merge: (held: D, next: D) => D,
  ): [Types.ObjectId, D][] {
    const cars = new Map<string, [Types.ObjectId, D]>();
    for (const pair of pairs) {
      const vehicleId = new Types.ObjectId(pair.vehicleId);
      const held = cars.get(String(vehicleId));
      const day = askedDay(pair);
      cars.set(String(vehicleId), [vehicleId, held === undefined ? day : merge(held[1], day)]);
    }
    return [...cars.values()];
  }

  /**
   * MANY SMALL QUESTIONS, ONE ROUND TRIP — one per car, each a top-1 or a count over that car's own
   * stretch of an index.
   *
   * A question cut at the car's OWN day cannot share one index scan with another car's, and as one
   * `$or` it became one `$sort`+`$group` over every row before every car's day. Asked one by one
   * from here it would be a round trip per car, a hundred on every refresh. So the first car's
   * question is the pipeline and every other car's joins it through `$unionWith`: one command, each
   * question still planned and limited on its own — and planned once, the rest taking the cached
   * plan.
   *
   * A pipeline holds at most 1,000 stages, so a command asks at most `CARS_PER_COMMAND` cars; a
   * larger fleet is asked in several commands at once.
   */
  private async perCar<T>(
    questions: readonly PipelineStage.UnionWithPipelineStage[][],
  ): Promise<T[]> {
    const commands: PipelineStage[][] = [];
    for (let at = 0; at < questions.length; at += CARS_PER_COMMAND) {
      const [first = [], ...rest] = questions.slice(at, at + CARS_PER_COMMAND);
      commands.push([
        ...first,
        ...rest.map((pipeline) => ({ $unionWith: { coll: this.model.collection.name, pipeline } })),
      ]);
    }
    const answers = await Promise.all(
      commands.map((pipeline) => this.model.aggregate<T>(pipeline)),
    );
    return answers.flat();
  }

  async listLogs(params: ListParams<FleetOdometerLogDoc>): Promise<Paginated<FleetOdometerLogDoc>> {
    // The keys this register publishes beyond its own stored columns: the car's code, the two
    // shift drivers' names — «تفصل الصباحى عن المسائى كل واحد فى عمود» — and whichever per-vehicle
    // maintenance figure the reader actually asked for, which the service computes and hands down.
    // Each one is a key AND its derivation, declared together so a published column cannot end up
    // with nothing to sort by: `sortableFields` is built FROM the list.
    const derived = [
      VEHICLE_CODE_SORT,
      ...driverNameSorts([
        ['driver1Name', 'driver1EmployeeId'],
        ['driver2Name', 'driver2EmployeeId'],
      ]),
      ...(params.sortDerived ?? []),
    ];
    return this.list({
      ...params,
      sortableFields: ['date', 'outReading', 'createdAt', ...derived.map((entry) => entry.key)],
      sortDerived: derived,
    });
  }

  /**
   * The list filter.
   *
   * `vehicleIds` arrives already RESOLVED by the service — from codes, from an alarm-level
   * narrowing, or from both intersected — because both of those need collections this repository
   * does not own. An EMPTY array is a real answer meaning "nothing matched", and it must produce
   * an empty page rather than an unfiltered one, so it is passed to `$in` as-is.
   */
  logFilter(query: {
    vehicleId?: string | undefined;
    vehicleIds?: readonly string[] | undefined;
    /**
     * The codes the reader typed, as typed — matched against the code a row kept from the old
     * book carries when its car is not in the registry, so «كوستر» finds its readings too. Only
     * the service knows whether the ids were narrowed by something else (an alarm level) that
     * such a row cannot satisfy, so it passes these only when they may stand on their own.
     */
    vehicleCodes?: readonly string[] | undefined;
    driverEmployeeIds?: readonly string[] | undefined;
    /** Part of the reading's own note. */
    notes?: string | undefined;
    from?: Date | undefined;
    to?: Date | undefined;
  }): QueryFilter<FleetOdometerLogDoc> {
    const clauses: QueryFilter<FleetOdometerLogDoc>[] = [];
    if (query.vehicleId !== undefined) {
      clauses.push({ vehicleId: new Types.ObjectId(query.vehicleId) });
    }
    if (query.vehicleIds !== undefined) {
      clauses.push(byVehicleOrBookCode(query.vehicleIds, query.vehicleCodes));
    }
    if (query.driverEmployeeIds !== undefined) {
      // EITHER slot. "Which days did this person drive?" is one question, and answering it only
      // for the morning shift would silently drop half the days they actually worked. Each branch
      // has its own index (`ix_live_driver1_date`, `ix_live_driver2_date`): an `$or` is indexed
      // only when every branch is, so a third slot needs a third index.
      const ids = query.driverEmployeeIds.map((id) => new Types.ObjectId(id));
      clauses.push({
        $or: [{ driver1EmployeeId: { $in: ids } }, { driver2EmployeeId: { $in: ids } }],
      });
    }
    // ESCAPED, so `.` and `*` are the characters the reader typed rather than a pattern they did
    // not write — a search box is not a regex console, and an unescaped `.*` would match every
    // row in the register. A reading with no note simply does not match: `null` is not a
    // substring. The same matching the accidents file and the workshop visit already use.
    if (query.notes !== undefined) {
      clauses.push({ notes: new RegExp(query.notes.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') });
    }
    if (query.from !== undefined) clauses.push({ date: { $gte: query.from } });
    if (query.to !== undefined) {
      // The WHOLE of that day. `to` arrives as a date and reads as one — "up to the 18th" — but
      // `$lte` against a bare date is midnight, so a reading stored with any time on the 18th
      // fell outside it. That also made the single-day case (from = to) match only readings
      // saved at exactly 00:00. Compared against the next midnight instead, so the bound covers
      // the day it names without depending on how precisely the reading was stamped.
      const dayAfter = new Date(query.to);
      dayAfter.setUTCHours(0, 0, 0, 0);
      dayAfter.setUTCDate(dayAfter.getUTCDate() + 1);
      clauses.push({ date: { $lt: dayAfter } });
    }
    return clauses.length === 0 ? {} : { $and: clauses };
  }

  // ── The period reads (fleet dashboard plan R-07, R-14, R-15) ────────────────────────────────

  /** A `logFilter` as the register reads it: live rows only, as `listLogs` adds through the base. */
  private static live(filter: QueryFilter<FleetOdometerLogDoc>): QueryFilter<FleetOdometerLogDoc> {
    return Object.keys(filter).length === 0
      ? { isDeleted: false }
      : { $and: [{ isDeleted: false }, filter] };
  }

  /**
   * R-14 — the register's total: ONE `$group` over exactly the rows `listLogs` pages through for the
   * same filter, so «إجمالي الكيلومترات» is the km column of every matching row, added up — valid
   * rows only, the negative ones counted apart as «قراءات تحتاج مراجعة» (`km-rules.ts`).
   */
  async summaryOf(filter: QueryFilter<FleetOdometerLogDoc>): Promise<FleetOdometerSummaryDto> {
    const count = (when: unknown) => ({ $sum: { $cond: [when, 1, 0] } });
    const [row] = await this.model.aggregate<FleetOdometerSummaryDto>([
      { $match: FleetOdometerRepository.live(filter) },
      {
        $group: {
          _id: null,
          km: { $sum: { $cond: [KM_ROW_KIND_EXPR.valid, '$km', 0] } },
          validRows: count(KM_ROW_KIND_EXPR.valid),
          invalidRows: count(KM_ROW_KIND_EXPR.invalid),
          openRows: count(KM_ROW_KIND_EXPR.open),
        },
      },
      { $project: { _id: 0, km: 1, validRows: 1, invalidRows: 1, openRows: 1 } },
    ]);
    return row ?? { km: 0, validRows: 0, invalidRows: 0, openRows: 0 };
  }

  /**
   * The rows a period's kilometres are read from — chain rows AND days recorded without a counter —
   * for a filter whose dates already name the window [from, to + 1]. No join and no look beyond the
   * window: a row's successor, when it makes the row single-day, is always inside it (R-15). Exposed
   * as a query so the plan behind it can be explained.
   */
  kmWindowQuery(filter: QueryFilter<FleetOdometerLogDoc>) {
    return this.model
      .find(FleetOdometerRepository.live(filter))
      .select({ vehicleId: 1, vehicleCode: 1, date: 1, outReading: 1, km: 1 });
  }

  async kmWindowRows(filter: QueryFilter<FleetOdometerLogDoc>): Promise<KmRow[]> {
    const rows = await this.kmWindowQuery(filter)
      .lean<
        Pick<
          FleetOdometerLogDoc,
          '_id' | 'vehicleId' | 'vehicleCode' | 'date' | 'outReading' | 'km'
        >[]
      >()
      .exec();
    return rows.map((row) => ({
      vehicleId: row.vehicleId === null ? null : String(row.vehicleId),
      vehicleCode: row.vehicleCode ?? null,
      date: ymdOf(row.date),
      outReading: row.outReading ?? null,
      km: row.km ?? null,
      order: String(row._id),
    }));
  }

  /**
   * R-07, step 1 — the cars that DO have a chain reading dated on or after `sinceYmd`: one read,
   * never a car's whole history.
   *
   * ORDERED BY THE DAY BEFORE IT IS GROUPED (review, 2026-12-13). A bare `$group` by the car is
   * answered by a distinct scan, and the planner picks the index for one by its key, not by what the
   * scan will cost: it took `ix_live_vehicle_reading`, where the day sits behind the reading, so a
   * car with no reading since the cutoff — exactly the car this digest exists to find — was walked
   * key by key through its whole live history (the whole index the morning after a holiday). The
   * `$sort` names `ix_live_vehicle_date` instead: each car's first key there is its newest chain
   * day, so the scan reads one key per car whether the car was read since or not.
   */
  readSincePipeline(vehicleIds: readonly string[], sinceYmd: string): PipelineStage[] {
    return [
      {
        $match: {
          vehicleId: { $in: vehicleIds.map((id) => new Types.ObjectId(id)) },
          isDeleted: false,
          ...ON_THE_CHAIN,
          date: { $gte: ymdToUtcDate(sinceYmd) },
        },
      },
      { $sort: { vehicleId: 1, date: -1 } },
      { $group: { _id: '$vehicleId', newest: { $first: '$date' } } },
    ];
  }

  async vehiclesReadSince(vehicleIds: readonly string[], sinceYmd: string): Promise<Set<string>> {
    if (vehicleIds.length === 0) return new Set();
    const rows = await this.model.aggregate<{ _id: Types.ObjectId }>(
      this.readSincePipeline(vehicleIds, sinceYmd),
    );
    return new Set(rows.map((row) => String(row._id)));
  }

  /**
   * R-07, step 2 — each car's latest chain-reading DATE (`MAX(date)` over its live rows that carry a
   * counter; a day recorded without one is not a reading), for the cars step 1 did not find. A car
   * absent from the answer has never been read at all.
   *
   * ONE row per car, whatever its history: the pipeline runs over the REGISTRY (one document per
   * asked id) and fetches each car's newest chain row with `$limit: 1` — through
   * `ix_live_vehicle_date`, whose key holds the day and «on the chain», so no row is opened.
   * After a holiday every active car can be unread; a `$sort`+`$group` over the log would then read
   * every car's whole history on every refresh.
   */
  latestChainDatesPipeline(vehicleIds: readonly string[]): PipelineStage[] {
    return [
      { $match: { _id: { $in: vehicleIds.map((id) => new Types.ObjectId(id)) } } },
      {
        $lookup: {
          from: this.model.collection.name,
          localField: '_id',
          foreignField: 'vehicleId',
          pipeline: [
            { $match: { isDeleted: false, ...ON_THE_CHAIN } },
            { $sort: { date: -1 } },
            { $limit: 1 },
            { $project: { _id: 0, date: 1 } },
          ],
          as: 'latest',
        },
      },
      { $unwind: '$latest' },
      { $project: { _id: 1, date: '$latest.date' } },
    ];
  }

  async latestChainDates(vehicleIds: readonly string[]): Promise<Map<string, string>> {
    if (vehicleIds.length === 0) return new Map();
    const rows = await FleetVehicleModel.aggregate<{ _id: Types.ObjectId; date: Date }>(
      this.latestChainDatesPipeline(vehicleIds),
    );
    return new Map(rows.map((row) => [String(row._id), ymdOf(row.date)]));
  }
}

export const fleetOdometerRepository = new FleetOdometerRepository();
