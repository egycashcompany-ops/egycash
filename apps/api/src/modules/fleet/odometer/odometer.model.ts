// The odometer log (fleet design §2.5, FR-2). The model's central invariant is CONTINUITY: one
// physical reading closes the previous period and opens the next, so `inReading` of entry k is
// identically `outReading` of entry k+1. `km` is stored but SERVER-DERIVED — persisted only
// because it is pure arithmetic over two immutable-once-validated fields on the same row, and
// recomputed by the service on every write that touches either.
import { Schema, model, type Types } from 'mongoose';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface FleetOdometerLogDoc extends BaseDocFields {
  /**
   * `null` ONLY on a reading brought across from the old book for a car the registry never had.
   * «احنا بنبقى محتاجين الداتا دى نرجع ليها»: the row is kept, the car is not invented, and
   * `vehicleCode` carries the code the book wrote. Every write path that takes a reading from a
   * person still requires a vehicle; nothing here relaxes that.
   */
  vehicleId: Types.ObjectId | null;
  /** The old book's car code, set only where `vehicleId` is null. */
  vehicleCode: string | null;
  date: Date;
  /**
   * `null` = A DAY RECORDED WITH NO READING. «لا اما يسيبو فاضى ويدله انذار ان العربيه دى المفروض
   * تدخل الرقم عشان احسب الصيانه». A day that was missed between two readings can be recorded for
   * who drove and what happened, without a counter nobody wrote down — and such a row is NOT A
   * LINK IN THE CHAIN. It closes nothing, opens nothing, hands nothing on, and `ON_THE_CHAIN` in
   * the repository keeps it out of every question the chain is asked. `odometer.service.record`
   * is the one place that decides a reading may be left out at all.
   */
  outReading: number | null;
  /** null = the vehicle's OPEN period; closed by the next recorded reading. */
  inReading: number | null;
  km: number | null;
  driver1EmployeeId: Types.ObjectId | null;
  driver2EmployeeId: Types.ObjectId | null;
  /**
   * The driver's NAME as the old book wrote it, kept only where HR has no employee for the
   * spelling — a driver who was there and has gone. Set only where the employee id is null.
   */
  driver1Name: string | null;
  driver2Name: string | null;
  notes: string | null;
}

const odometerSchema = new Schema<FleetOdometerLogDoc>(
  {
    vehicleId: { type: Schema.Types.ObjectId, default: null },
    vehicleCode: { type: String, default: null },
    date: { type: Date, required: true },
    outReading: { type: Number, default: null, min: 0 },
    inReading: { type: Number, default: null },
    km: { type: Number, default: null },
    driver1EmployeeId: { type: Schema.Types.ObjectId, default: null },
    driver2EmployeeId: { type: Schema.Types.ObjectId, default: null },
    driver1Name: { type: String, default: null },
    driver2Name: { type: String, default: null },
    notes: { type: String, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// AT MOST ONE open period per vehicle — the database's own statement of the continuity flow.
// A concurrent double-record cannot create two open periods; the second write fails here.
//
// Among rows that HAVE a vehicle: a reading kept from the old book for a car the registry never
// had (`vehicleId: null`) is not on any chain, and two such cars' open tails would otherwise
// collide on the one value `null`. `fleet.migration.ts` drops the earlier shape of this index so
// the builder can rebuild it with this filter.
//
// And among rows that ARE readings: a day recorded with no reading carries `inReading: null` too,
// because it closes nothing — it would otherwise read as a second open period and the car's real
// open one would be refused. «Open» means «a reading waiting to be closed», so the filter says
// so: a row with no opening reading is not one.
odometerSchema.index(
  { vehicleId: 1 },
  {
    unique: true,
    name: 'ux_open_period',
    partialFilterExpression: {
      isDeleted: false,
      inReading: null,
      vehicleId: { $type: 'objectId' },
      outReading: { $type: 'number' },
    },
  },
);
// Readings kept by the old book's code, for the code filter and the screen's code column.
odometerSchema.index({ vehicleCode: 1, date: -1 }, { name: 'ix_code_date', sparse: true });
// The chain is ordered by reading (monotonic, FR-2), which is what neighbor lookups walk.
odometerSchema.index({ vehicleId: 1, outReading: -1 }, { name: 'ix_vehicle_reading' });
odometerSchema.index({ vehicleId: 1, date: -1 }, { name: 'ix_vehicle_date' });
// The period reads (fleet dashboard R-07, R-14, R-15) ask by DAY across the whole fleet — «which rows
// fall in these days», «which cars were read since that day» — so the date leads here; every index
// above leads with the car, which answers those only by walking each car's whole history.
odometerSchema.index({ date: -1 }, { name: 'ix_date' });
// The REGISTER's own order (`GET /fleet/odometer`): live rows, the newest day first, and `_id` after
// it — the tie-break `BaseRepository.list` appends to every sort. `ix_date` answers the day but not
// the tie-break or the soft delete, so every page was a top-k sort in memory and every total read
// each row to look at `isDeleted`. In this order the page comes off the index already sorted and
// the total is counted from the index alone; `sortDir=asc` walks it backwards.
odometerSchema.index({ isDeleted: 1, date: -1, _id: -1 }, { name: 'ix_list_date' });
// The chain's TOTAL order per car — the opening reading, then the insert (`NEWEST_FIRST` in the
// repository) — which the FR-2 bracket (`chainBounds`) sorts by, and the alarm's bounds did until
// `ix_live_vehicle_chain` below carried the day in the key too. `ix_vehicle_reading` stops at the
// reading, so the `_id` that settles a tie forced a blocking sort over every row asked; with it in
// the key the rows arrive in order. A NEW name rather than a widened `ix_vehicle_reading`: the boot
// builder builds by name, so an existing name declared with other keys would be skipped as present
// and never rebuilt — and reported as drift on every deploy.
odometerSchema.index({ vehicleId: 1, outReading: -1, _id: -1 }, { name: 'ix_vehicle_chain' });

// ── Each car's ONE row, without reading its history (owner, 2026-12-13) ──────────────────────
//
// «فهرس جديد على {vehicleId, date}، فيبقى العدّ والبحث بالعربية مباشر من غير ما يفتح السجلات» and
// «القراءة السابقة تتجاب بطلب صغير لكل عربية (آخر قراءة بس، limit 1)». The alarm projection asks
// four questions of every active car on every refresh of the odometer page — its latest reading,
// its newest row, the highest reading before a service day, and its days recorded without a
// reading — and each was ONE `$group` over the whole fleet's history: 24k rows read to keep a
// hundred. Each is now a top-1 per car (`odometer.repository.ts`), and a top-1 is only one key when
// the index hands the car's rows over in exactly that question's order, with every condition in
// the key:
//   • LIVE ROWS ONLY (partial on `isDeleted: false`): every chain question asks for live rows, so a
//     deleted row is not in the index to be stepped over, and the smaller index is the whole cost;
//   • the TIE-BREAK in the key — `date` and then `_id` — because MongoDB's sort is not stable and a
//     tie settled in memory is a sort over every row that ties;
//   • `outReading` in every key, so «on the chain» (`ON_THE_CHAIN`: a reading, not a day recorded
//     without one) is answered by the index — a car's first key is its answer, never a row fetched
//     only to be thrown away.
// Three orders, so three indexes: no single key holds the reading order, the day order and the
// bound's order at once, and each question walks exactly one of them. NEW NAMES, for the reason
// `ix_vehicle_chain` gives above: the three indexes they widen stay as they were built.
const LIVE = { partialFilterExpression: { isDeleted: false } };
// The car's LATEST reading as `latestReadings` ranks it — the highest opening reading, then the
// later day, then the later insert — so its first key IS the answer, one key per car in a single
// distinct scan of the fleet. The `[null]` stretch of the same key is the car's days recorded
// without a reading, by day: `daysWithoutReadingSince` counts them from the keys alone.
odometerSchema.index(
  { vehicleId: 1, outReading: -1, date: -1, _id: -1 },
  { name: 'ix_live_vehicle_reading', ...LIVE },
);
// The LOWER BOUND before a day (`lowerBoundsAt`, `chainBounds`): the highest opening reading dated
// before it, the later insert first — `NEWEST_FIRST` behind the car. The day closes the key, so the
// rows dated on or after it are passed over in the index and the answer is read off the key itself.
odometerSchema.index(
  { vehicleId: 1, outReading: -1, _id: -1, date: 1 },
  { name: 'ix_live_vehicle_chain', ...LIVE },
);
// {vehicleId, date} — the car's NEWEST row, the latest day and then the later insert (the alarm's
// «آخر قراءة», C6), and its latest chain date (R-07). `ix_vehicle_date` stops at the day, so two
// rows of one day were a sort over the car's whole history.
odometerSchema.index(
  { vehicleId: 1, date: -1, _id: -1, outReading: 1 },
  { name: 'ix_live_vehicle_date', ...LIVE },
);

// ── «Which days did this person drive?» — the register's driver filter (owner, 2026-12-13) ─────
//
// «أيوه ضيف فهارس السائقين». The driver filter (`logFilter`) is ONE question asked of EITHER slot —
// `$or: [{ driver1EmployeeId: { $in } }, { driver2EmployeeId: { $in } }]` — on the register's page,
// its total, its «إجمالي الكيلومترات» and the driver's own profile (its whole history, page by
// page). With no index on either slot the planner walked `ix_list_date` from the newest day and
// opened every live row to look at its drivers: a page of one driver read ~1,000 rows to keep 25,
// and its total read every row of the window — the whole register when no dates were given. An
// `$or` is indexed only when EVERY branch is, so the two slots are two indexes, one per branch.
//   • THE PAGE'S ORDER IN THE KEY — the driver, then `date: -1` and the `_id` tie-break, the order
//     `BaseRepository.list` asks for the screen's opening `date:desc` (`sortDir=asc` walks it
//     backwards). Each branch hands its rows over already sorted and the server merges the two
//     (`SORT_MERGE`, a stream per driver per slot): a page reads its own 25 rows and sorts nothing
//     in memory. A date window bounds the day in the key.
//   • LIVE ROWS ONLY (partial on `isDeleted: false`), as `ix_live_vehicle_*` above: the register
//     never lists a deleted row.
//   • `isDeleted` CLOSES THE KEY, although every entry holds `false`. The soft delete is asked
//     beside the `$or`, not inside it, and the planner only moves a clause into each branch when
//     that branch's index has the field. Left out, `isDeleted: false` stayed above the two scans
//     and every row of the total was opened to read a field the index already guaranteed; in the
//     key, the total is counted from the keys alone. At the END of the key, not the start: an index
//     that leads with the soft delete is a candidate for every live query on this collection, and
//     this one is meant for nothing but a driver.
// A NEW name each — no index on either slot ever existed, so the boot builder and the deploy's
// sync build them as missing. The price: two more keys per row written, on a collection that gains
// a row per car per day. Proved — plans, documents, timings, the write cost — in
// `tests/integration/fleet-odometer-driver-indexes.spec.ts`.
odometerSchema.index(
  { driver1EmployeeId: 1, date: -1, _id: -1, isDeleted: 1 },
  { name: 'ix_live_driver1_date', ...LIVE },
);
odometerSchema.index(
  { driver2EmployeeId: 1, date: -1, _id: -1, isDeleted: 1 },
  { name: 'ix_live_driver2_date', ...LIVE },
);

export const FleetOdometerLogModel = model<FleetOdometerLogDoc>(
  'FleetOdometerLog',
  odometerSchema,
  'fleet_odometer_logs',
);
