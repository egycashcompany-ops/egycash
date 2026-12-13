// The odometer page's per-car reads, against a real mongod (owner, 2026-12-13):
//   «فهرس جديد على {vehicleId, date}، فيبقى العدّ والبحث بالعربية مباشر من غير ما يفتح السجلات»;
//   «القراءة السابقة تتجاب بطلب صغير لكل عربية (آخر قراءة بس، limit 1)، بدل ما يقرا كل التاريخ القديم».
//
// Atlas's profiler had every refresh of /fleet/odometer reading the whole log: `latestReadings`
// 24,435 documents to keep 101 rows, `lowerBoundsAt` 17,744 for 99 cars, each a `$group` over every
// car's history. Each is now a top-1 (or a count) per car over the live chain's own indexes. Proved
// here:
//
//   1. THE ANSWERS DID NOT MOVE. The pipelines they replaced are kept below, verbatim, as the
//      reference, and both are asked the same questions on randomised registers — ties on the
//      reading and on the day, deleted rows, days recorded without a reading, closing readings
//      missing, below or above the opening one, rows of cars nobody asks about and of the old
//      book's cars with no registry id, times of day on the cut, a car asked twice, ids with no
//      rows, the empty question — for both cuts of the bound and both kinds of `since`.
//   2. EACH CAR COSTS ITS FIRST KEY. On a register of 110 cars × 260 days, every command the new
//      reads send is caught on the wire and explained: the documents examined are the rows
//      returned (the bounds and the count none at all), through the three `ix_live_*` indexes.
//   3. THE PAGE'S PATH. The alarm projection the odometer page reads, and the page itself, send
//      none of the old shapes and read no car's history.
//   4. The timings, old against new and against a `findOne` per car, are PRINTED, not asserted:
//      they belong to the machine; the counts belong to the code.
//
// Every row is written straight into the collection — a plan depends on how many rows there are,
// not on how they got there. Codes, plates and ids are synthetic.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose, { Types, type PipelineStage } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { FleetOdometerLogModel } from '../../src/modules/fleet/odometer/odometer.model';
import {
  fleetOdometerRepository,
  type ChainBound,
  type LatestReading,
} from '../../src/modules/fleet/odometer/odometer.repository';
import { fleetOdometerService } from '../../src/modules/fleet/odometer/odometer.service';
import { computeAlarms } from '../../src/modules/fleet/maintenance/maintenance-alarm';
import { FleetVehicleModel } from '../../src/modules/fleet/vehicles/vehicle.model';
import { FleetVehicleTypeModel } from '../../src/modules/fleet/vehicle-types/vehicle-type.model';
import { FleetCatalogItemModel } from '../../src/modules/fleet/catalogs/catalog-item.model';
import { FleetMaintenanceVisitModel } from '../../src/modules/fleet/maintenance/maintenance.model';

let replSet: MongoMemoryReplSet | null = null;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-fleet-odometer-per-car-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const DAY = 86_400_000;
const HOUR = 3_600_000;
const logs = () => FleetOdometerLogModel.collection;

// ── THE REFERENCE: the pipelines the per-car reads replaced, as they were shipped ──────────────

const EFFECTIVE_READING = {
  $max: ['$outReading', { $ifNull: ['$inReading', '$outReading'] }],
} as const;
const ON_THE_CHAIN = { outReading: { $ne: null } } as const;
const dayAfter = (on: Date): Date => {
  const end = new Date(on);
  end.setUTCHours(0, 0, 0, 0);
  end.setUTCDate(end.getUTCDate() + 1);
  return end;
};
const dayOf = (on: Date): Date => {
  const start = new Date(on);
  start.setUTCHours(0, 0, 0, 0);
  return start;
};

type Pair = { vehicleId: string; on: Date };
type SincePair = { vehicleId: string; since: Date | null };

const OLD = {
  latestReadingsPipeline: (vehicleIds: readonly string[]): PipelineStage[] => [
    {
      $match: {
        vehicleId: { $in: vehicleIds.map((id) => new Types.ObjectId(id)) },
        isDeleted: false,
        ...ON_THE_CHAIN,
      },
    },
    { $project: { vehicleId: 1, date: 1, outReading: 1, top: EFFECTIVE_READING } },
    { $sort: { vehicleId: 1, outReading: -1, date: -1, _id: -1 } },
    {
      $group: {
        _id: '$vehicleId',
        reading: { $first: '$top' },
        date: { $first: '$date' },
        logId: { $first: '$_id' },
        newest: { $max: { date: '$date', logId: '$_id', reading: '$top' } },
      },
    },
  ],
  async latestReadings(vehicleIds: readonly string[]): Promise<Map<string, LatestReading>> {
    if (vehicleIds.length === 0) return new Map();
    const rows = await FleetOdometerLogModel.aggregate<{
      _id: Types.ObjectId;
      reading: number;
      date: Date;
      logId: Types.ObjectId;
      newest: { date: Date; logId: Types.ObjectId; reading: number };
    }>(OLD.latestReadingsPipeline(vehicleIds));
    return new Map(
      rows.map((row) => [
        String(row._id),
        {
          vehicleId: String(row._id),
          reading: row.reading,
          date: row.date,
          logId: String(row.logId),
          newest: { reading: row.newest.reading, date: row.newest.date },
        },
      ]),
    );
  },
  lowerBoundsPipeline: (pairs: readonly Pair[], includeDay: boolean): PipelineStage[] => [
    {
      $match: {
        isDeleted: false,
        ...ON_THE_CHAIN,
        $or: pairs.map((pair) => ({
          vehicleId: new Types.ObjectId(pair.vehicleId),
          date: { $lt: includeDay ? dayAfter(pair.on) : dayOf(pair.on) },
        })),
      },
    },
    { $sort: { vehicleId: 1, outReading: -1, _id: -1 } },
    {
      $group: {
        _id: '$vehicleId',
        outReading: { $first: '$outReading' },
        date: { $first: '$date' },
      },
    },
  ],
  async lowerBoundsAt(
    pairs: readonly Pair[],
    { includeDay = true }: { includeDay?: boolean } = {},
  ): Promise<Map<string, ChainBound>> {
    if (pairs.length === 0) return new Map();
    const rows = await FleetOdometerLogModel.aggregate<{
      _id: Types.ObjectId;
      outReading: number;
      date: Date;
    }>(OLD.lowerBoundsPipeline(pairs, includeDay));
    return new Map(
      rows.map((row) => [String(row._id), { reading: row.outReading, date: row.date }]),
    );
  },
  daysWithoutReadingPipeline: (pairs: readonly SincePair[]): PipelineStage[] => [
    {
      $match: {
        isDeleted: false,
        outReading: null,
        $or: pairs.map((pair) =>
          pair.since === null
            ? { vehicleId: new Types.ObjectId(pair.vehicleId) }
            : { vehicleId: new Types.ObjectId(pair.vehicleId), date: { $gte: pair.since } },
        ),
      },
    },
    { $group: { _id: '$vehicleId', days: { $sum: 1 } } },
  ],
  async daysWithoutReadingSince(pairs: readonly SincePair[]): Promise<Map<string, number>> {
    if (pairs.length === 0) return new Map();
    const rows = await FleetOdometerLogModel.aggregate<{ _id: Types.ObjectId; days: number }>(
      OLD.daysWithoutReadingPipeline(pairs),
    );
    return new Map(rows.map((row) => [String(row._id), row.days]));
  },
};

/** A map as a list ordered by key — what two answers are compared as, whatever order they came in. */
const entries = <V>(map: ReadonlyMap<string, V>): [string, V][] =>
  [...map.entries()].sort(([a], [b]) => a.localeCompare(b));

// ── the wire: every command a read sends, explained by the server ──────────────────────────────

interface Seen {
  name: string;
  command: Record<string, unknown>;
}

/** Every command the app's client sends to `fleet_odometer_logs` while `run` is in flight. */
const caught = async <T>(run: () => Promise<T>): Promise<{ result: T; seen: Seen[] }> => {
  const client = mongoose.connection.getClient();
  const seen: Seen[] = [];
  const listener = (event: { commandName: string; command: Record<string, unknown> }) => {
    if (event.command[event.commandName] !== 'fleet_odometer_logs') return;
    seen.push({ name: event.commandName, command: event.command });
  };
  client.on('commandStarted', listener);
  try {
    return { result: await run(), seen };
  } finally {
    client.off('commandStarted', listener);
  }
};

interface Cost {
  keys: number;
  docs: number;
  indexes: Set<string>;
  stages: Set<string>;
}

/**
 * What the server did for one explained command: keys and documents examined, summed over every
 * query in it (a `$unionWith` branch is a query of its own), and the indexes and stages of the
 * WINNING plans only — a rejected plan is not what ran.
 */
const costOf = (explain: unknown): Cost => {
  const cost: Cost = { keys: 0, docs: 0, indexes: new Set(), stages: new Set() };
  const walk = (node: unknown, winning: boolean): void => {
    if (Array.isArray(node)) {
      for (const item of node) walk(item, winning);
      return;
    }
    if (node === null || typeof node !== 'object') return;
    const record = node as Record<string, unknown>;
    const stats = record['executionStats'] as Record<string, unknown> | undefined;
    if (typeof stats?.['totalKeysExamined'] === 'number') {
      cost.keys += stats['totalKeysExamined'];
      cost.docs += Number(stats['totalDocsExamined']);
    }
    if (winning && typeof record['stage'] === 'string') cost.stages.add(record['stage']);
    if (winning && typeof record['indexName'] === 'string') cost.indexes.add(record['indexName']);
    for (const [key, value] of Object.entries(record)) {
      if (key === 'rejectedPlans' || key === 'allPlansExecution') continue;
      walk(value, winning || key === 'winningPlan' || key === 'executionStages');
    }
  };
  walk(explain, false);
  return cost;
};

/** A caught command, stripped of what only the wire needs, explained with its execution. */
const explained = async (seen: Seen): Promise<Cost> => {
  const command = Object.fromEntries(
    Object.entries(seen.command).filter(
      ([key]) =>
        !key.startsWith('$') &&
        !['lsid', 'txnNumber', 'readConcern', 'writeConcern', 'cursor'].includes(key),
    ),
  );
  if (seen.name === 'aggregate') command['cursor'] = {};
  const db = mongoose.connection.db;
  if (db === undefined) throw new Error('no database');
  return costOf(await db.command({ explain: command, verbosity: 'executionStats' }));
};

/** Every command `run` sends, explained — and the total. */
const costs = async (run: () => Promise<unknown>): Promise<{ each: Cost[]; total: Cost }> => {
  const { seen } = await caught(run);
  const each = await Promise.all(
    seen.filter((s) => s.name === 'aggregate' || s.name === 'find').map(explained),
  );
  const total: Cost = { keys: 0, docs: 0, indexes: new Set(), stages: new Set() };
  for (const cost of each) {
    total.keys += cost.keys;
    total.docs += cost.docs;
    for (const name of cost.indexes) total.indexes.add(name);
    for (const stage of cost.stages) total.stages.add(stage);
  }
  return { each, total };
};

/** The median wall time of `run`, after one warm-up. */
const timed = async (run: () => Promise<unknown>, rounds = 7): Promise<number> => {
  await run();
  const times: number[] = [];
  for (let i = 0; i < rounds; i += 1) {
    const started = performance.now();
    await run();
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  return times[Math.floor(times.length / 2)] as number;
};

// ── randomised registers ───────────────────────────────────────────────────────────────────────

/** mulberry32 — a register that fails is re-run from its seed. */
const random = (seed: number) => {
  let state = seed;
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number): number => Math.floor(next() * n);
  return { next, int, pick: <T>(items: readonly T[]): T => items[int(items.length)] as T };
};

const legacy = {
  vehicleCode: null,
  km: null,
  driver1EmployeeId: null,
  driver2EmployeeId: null,
  driver1Name: null,
  driver2Name: null,
  notes: null,
  deletedAt: null,
  deletedBy: null,
  createdBy: null,
  updatedBy: null,
  schemaVersion: 1,
  __v: 0,
};

/**
 * One register of `cars` cars — some with nothing at all, the rest with up to 40 rows over 25 days
 * drawn so that everything the reads must break ties on happens: the same opening reading on
 * several rows, several rows on one day, a closing reading missing, null or below the opening one,
 * deleted rows, days without a reading. The rows are written in a shuffled order, so `_id` (the
 * insert) says nothing about the day. Each car keeps at most one live open period, as
 * `ux_open_period` requires.
 */
const seedRegister = async (seed: number, cars: readonly Types.ObjectId[]): Promise<Date> => {
  const r = random(seed);
  const start = Date.UTC(2026, 9, 1);
  const rows: Record<string, unknown>[] = [];
  const row = (vehicleId: Types.ObjectId | null, open: { used: boolean }) => {
    const date = new Date(start + r.int(25) * DAY + (r.next() < 0.3 ? r.int(24) * HOUR : 0));
    const outReading = r.next() < 0.12 ? null : 1000 + 10 * r.int(12) + (r.next() < 0.1 ? 0.5 : 0);
    const isDeleted = r.next() < 0.15;
    let inReading: number | null | undefined =
      outReading === null || r.next() < 0.3 ? null : outReading + 10 * (r.int(6) - 1);
    if (inReading !== null && r.next() < 0.05) inReading = undefined; // written without the field
    // One live open period per car — a missing closing reading counts as one, as in the index.
    const opens = !isDeleted && outReading !== null && inReading == null;
    if (opens && open.used && vehicleId !== null) inReading = outReading + 20;
    else if (opens) open.used = true;
    const doc: Record<string, unknown> = {
      ...legacy,
      vehicleId,
      date,
      outReading,
      isDeleted,
    };
    if (inReading !== undefined) doc['inReading'] = inReading;
    return doc;
  };
  for (const [i, vehicleId] of cars.entries()) {
    const open = { used: false };
    const count = i % 7 === 0 ? 0 : r.int(41);
    for (let k = 0; k < count; k += 1) rows.push(row(vehicleId, open));
  }
  // A car nobody asks about, and the old book's rows for a car the registry never had.
  const stranger = { used: false };
  const other = new Types.ObjectId();
  for (let k = 0; k < 15; k += 1) rows.push(row(other, stranger));
  for (let k = 0; k < 10; k += 1) rows.push({ ...row(null, { used: false }), vehicleCode: 'BK-1' });
  for (let i = rows.length - 1; i > 0; i -= 1) {
    const j = r.int(i + 1);
    [rows[i], rows[j]] = [rows[j] as Record<string, unknown>, rows[i] as Record<string, unknown>];
  }
  for (const doc of rows) doc['_id'] = new Types.ObjectId();
  await logs().deleteMany({});
  if (rows.length > 0) await logs().insertMany(rows);
  return new Date(start);
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  // The schema's indexes, built as the boot builder builds them (`autoIndex` races the inserts).
  await FleetOdometerLogModel.syncIndexes();
}, 120_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('the three live chain indexes exist as declared', () => {
  it('ix_live_vehicle_reading, ix_live_vehicle_chain, ix_live_vehicle_date — partial on live rows', async () => {
    const indexes = await logs().indexes();
    const byName = new Map(indexes.map((index) => [index.name, index]));
    expect(byName.get('ix_live_vehicle_reading')?.key).toEqual({
      vehicleId: 1,
      outReading: -1,
      date: -1,
      _id: -1,
    });
    expect(byName.get('ix_live_vehicle_chain')?.key).toEqual({
      vehicleId: 1,
      outReading: -1,
      _id: -1,
      date: 1,
    });
    expect(byName.get('ix_live_vehicle_date')?.key).toEqual({
      vehicleId: 1,
      date: -1,
      _id: -1,
      outReading: 1,
    });
    for (const name of [
      'ix_live_vehicle_reading',
      'ix_live_vehicle_chain',
      'ix_live_vehicle_date',
    ]) {
      expect(byName.get(name)?.partialFilterExpression, name).toEqual({ isDeleted: false });
    }
  });
});

describe('1 · the per-car reads answer exactly what the fleet-wide pipelines answered', () => {
  const SEEDS = Array.from({ length: 30 }, (_, i) => 1009 + i * 7919);

  it.each(SEEDS)(
    'register %i — latest, newest, both bounds, the days without a reading',
    async (seed) => {
      const cars = Array.from({ length: 24 }, () => new Types.ObjectId());
      const start = await seedRegister(seed, cars);
      const r = random(seed ^ 0x5bd1e995);
      const ids = cars.map(String);
      const absent = [String(new Types.ObjectId()), String(new Types.ObjectId())];

      // The latest reading: every car, a subset, a car twice, and ids with no rows at all.
      for (const asked of [
        ids,
        ids.filter(() => r.next() < 0.5),
        [ids[1] as string, ids[1] as string, ...absent],
        absent,
        [],
      ]) {
        expect(entries(await fleetOdometerRepository.latestReadings(asked))).toEqual(
          entries(await OLD.latestReadings(asked)),
        );
      }

      // The bound: a day per car — midnight or a time of day, inside the register or beyond either
      // end — a car asked twice on different days, and cars with no rows.
      const on = (): Date =>
        new Date(start.getTime() + (r.int(31) - 3) * DAY + (r.next() < 0.4 ? r.int(24) * HOUR : 0));
      const pairs: Pair[] = [
        ...ids.filter(() => r.next() < 0.8).map((vehicleId) => ({ vehicleId, on: on() })),
        { vehicleId: ids[3] as string, on: on() },
        { vehicleId: ids[3] as string, on: on() },
        ...absent.map((vehicleId) => ({ vehicleId, on: on() })),
      ];
      for (const includeDay of [true, false]) {
        expect(entries(await fleetOdometerRepository.lowerBoundsAt(pairs, { includeDay }))).toEqual(
          entries(await OLD.lowerBoundsAt(pairs, { includeDay })),
        );
      }
      expect(entries(await fleetOdometerRepository.lowerBoundsAt(pairs))).toEqual(
        entries(await OLD.lowerBoundsAt(pairs)),
      );
      expect((await fleetOdometerRepository.lowerBoundsAt([])).size).toBe(0);

      // The days without a reading: from a day, or from the start (`null`); a car asked twice with
      // a day and with `null`, another with two days.
      const since = (): Date | null => (r.next() < 0.3 ? null : on());
      const sincePairs: SincePair[] = [
        ...ids.map((vehicleId) => ({ vehicleId, since: since() })),
        { vehicleId: ids[2] as string, since: null },
        { vehicleId: ids[4] as string, since: on() },
        ...absent.map((vehicleId) => ({ vehicleId, since: since() })),
      ];
      expect(entries(await fleetOdometerRepository.daysWithoutReadingSince(sincePairs))).toEqual(
        entries(await OLD.daysWithoutReadingSince(sincePairs)),
      );
      expect((await fleetOdometerRepository.daysWithoutReadingSince([])).size).toBe(0);
    },
  );

  it('the registers above are not trivially equal — they hold every case the reads break ties on', async () => {
    // A guard on the generator, so a change to it cannot quietly drain the comparison above.
    const cars = Array.from({ length: 24 }, () => new Types.ObjectId());
    await seedRegister(SEEDS[0] as number, cars);
    const live = { vehicleId: { $in: cars }, isDeleted: false };
    const [tieOnReading] = await logs()
      .aggregate([
        { $match: { ...live, outReading: { $ne: null } } },
        { $group: { _id: { v: '$vehicleId', r: '$outReading' }, n: { $sum: 1 } } },
        { $match: { n: { $gt: 1 } } },
        { $count: 'n' },
      ])
      .toArray();
    const [tieOnDay] = await logs()
      .aggregate([
        { $match: live },
        { $group: { _id: { v: '$vehicleId', d: '$date' }, n: { $sum: 1 } } },
        { $match: { n: { $gt: 1 } } },
        { $count: 'n' },
      ])
      .toArray();
    expect(Number(tieOnReading?.['n'])).toBeGreaterThan(5);
    expect(Number(tieOnDay?.['n'])).toBeGreaterThan(5);
    expect(
      await logs().countDocuments({ vehicleId: { $in: cars }, isDeleted: true }),
    ).toBeGreaterThan(5);
    expect(
      await logs().countDocuments({ vehicleId: { $in: cars }, outReading: null }),
    ).toBeGreaterThan(5);
    expect(
      await logs().countDocuments({ vehicleId: { $in: cars }, inReading: { $exists: false } }),
    ).toBeGreaterThan(0);
    expect(
      await logs().countDocuments({
        vehicleId: { $in: cars },
        $expr: { $lt: ['$inReading', '$outReading'] },
        inReading: { $ne: null },
      }),
    ).toBeGreaterThan(5);
  });
});

// ── a fleet's register: 110 cars × 260 days ────────────────────────────────────────────────────

const CARS = 110;
const DAYS = 260;
const FIRST_DAY = Date.UTC(2026, 2, 1);

interface Fleet {
  ids: string[];
  /** Each car's service day — the day its bound is asked at, and its days without a reading from. */
  service: Map<string, Date>;
}

/**
 * A register as the screen keeps it: one row a day per car, each opening where the one before
 * closed, the last one open. Parked days (the same reading twice — a tie), a second row on some
 * days, days recorded without a reading, deleted rows, and a typo — an old row with a reading far
 * above its neighbours — on some cars, as the go-live book left them. Every car has a service day
 * 20–120 days back. And the registry and the workshop the alarm projection reads with them.
 */
const seedFleet = async (): Promise<Fleet> => {
  const r = random(424_242);
  await logs().deleteMany({});
  const typeId = (
    await FleetVehicleTypeModel.create({
      name: { ar: 'نوع العدادات', en: 'Odometer type' },
      maintenanceIntervalKm: 10_000,
    })
  )._id as Types.ObjectId;
  const workTypeId = (
    await FleetCatalogItemModel.create({
      kind: 'workType',
      name: { ar: 'صيانة العدادات', en: 'Odometer service' },
      countsForAlarm: true,
    })
  )._id as Types.ObjectId;
  const workshopId = (
    await FleetCatalogItemModel.create({
      kind: 'workshop',
      name: { ar: 'ورشة العدادات', en: 'Odometer workshop' },
    })
  )._id as Types.ObjectId;
  const vehicles = await FleetVehicleModel.insertMany(
    Array.from({ length: CARS }, (_, i) => ({
      code: `PC-${String(i + 1).padStart(3, '0')}`,
      typeId,
      plateNumber: `TEST ${i + 1}`,
      chassisNumber: `TEST-CH-${i + 1}`,
      motorNumber: `TEST-MO-${i + 1}`,
      joinedAt: new Date(Date.UTC(2025, 0, 1)),
      licenseExpiresAt: new Date(Date.UTC(2028, 0, 1)),
      branchId: new Types.ObjectId(),
      status: 'active',
    })),
  );
  const ids = vehicles.map((vehicle) => String(vehicle._id));
  const service = new Map<string, Date>();
  const rows: Record<string, unknown>[] = [];
  const visits: Record<string, unknown>[] = [];
  for (const vehicle of vehicles) {
    const vehicleId = vehicle._id as Types.ObjectId;
    const chain: { date: Date; outReading: number }[] = [];
    let reading = 10_000 + r.int(50_000);
    for (let d = 0; d < DAYS; d += 1) {
      const date = new Date(FIRST_DAY + d * DAY);
      if (r.next() < 0.03) {
        rows.push({
          ...legacy,
          vehicleId,
          date,
          outReading: null,
          inReading: null,
          isDeleted: false,
        });
        continue;
      }
      chain.push({ date, outReading: reading });
      if (r.next() < 0.02) chain.push({ date, outReading: reading }); // a second row that day
      reading += r.next() < 0.15 ? 0 : 20 + r.int(180); // a parked day is a tie on the reading
    }
    if (r.next() < 0.2) {
      const at = r.int(chain.length - 40);
      (chain[at] as { outReading: number }).outReading += 900_000; // a typo the book carried over
    }
    chain.forEach((link, k) => {
      const next = chain[k + 1];
      rows.push({
        ...legacy,
        vehicleId,
        date: link.date,
        outReading: link.outReading,
        inReading: next === undefined ? null : next.outReading,
        km: next === undefined ? null : next.outReading - link.outReading,
        isDeleted: false,
      });
    });
    // Deleted rows: copies of real days that somebody removed, never the open period.
    for (let k = 0; k < 6; k += 1) {
      const link = chain[r.int(chain.length - 1)] as { date: Date; outReading: number };
      rows.push({
        ...legacy,
        vehicleId,
        date: link.date,
        outReading: link.outReading + 5,
        inReading: link.outReading + 50,
        isDeleted: true,
      });
    }
    const outDate = new Date(FIRST_DAY + (DAYS - 20 - r.int(100)) * DAY);
    service.set(String(vehicleId), outDate);
    const counter =
      chain.find((link) => link.date.getTime() >= outDate.getTime())?.outReading ?? 10_000;
    const counted = r.next() < 0.9;
    visits.push({
      vehicleId,
      inDate: new Date(outDate.getTime() - DAY),
      outDate,
      workshopId,
      workTypeId,
      odometerAtService: counted ? counter : null,
      exitOdometer: counted && r.next() < 0.8 ? counter + 3 : null,
      isDeleted: false,
      schemaVersion: 1,
    });
  }
  for (const doc of rows) doc['_id'] = new Types.ObjectId();
  await logs().insertMany(rows);
  await FleetMaintenanceVisitModel.collection.insertMany(visits);
  return { ids, service };
};

describe("2 · on a fleet's register, each car costs its first key", () => {
  let fleet: Fleet;
  const table: string[] = [];

  beforeAll(async () => {
    fleet = await seedFleet();
  }, 120_000);

  afterAll(() => {
    // Reported, not asserted: the timings belong to the machine, the counts to the code.
    // eslint-disable-next-line no-restricted-syntax
    console.log(
      `odometer per-car reads — ${CARS} cars × ${DAYS} days (${table.length} lines)\n  ${table.join('\n  ')}`,
    );
  });

  /** Every car asked at its own service day — the projection's question. */
  const pairsAt = (): Pair[] =>
    fleet.ids.map((vehicleId) => ({ vehicleId, on: fleet.service.get(vehicleId) as Date }));
  const sincePairs = (): SincePair[] =>
    fleet.ids.map((vehicleId, i) => ({
      vehicleId,
      since: i % 9 === 0 ? null : (fleet.service.get(vehicleId) as Date),
    }));

  /** `findOne` per car, eight at a time — the other way to ask a top-1 per car, timed beside it. */
  const eachCar = async <T>(
    ids: readonly string[],
    ask: (id: string) => Promise<T>,
  ): Promise<T[]> => {
    const out: T[] = [];
    let at = 0;
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        while (at < ids.length) {
          const i = at;
          at += 1;
          out[i] = await ask(ids[i] as string);
        }
      }),
    );
    return out;
  };

  it('latestReadings: two distinct scans, one key and one row per car per scan', async () => {
    const { ids } = fleet;
    expect(entries(await fleetOdometerRepository.latestReadings(ids))).toEqual(
      entries(await OLD.latestReadings(ids)),
    );
    const now = await costs(() => fleetOdometerRepository.latestReadings(ids));
    const before = costOf(
      await FleetOdometerLogModel.aggregate(OLD.latestReadingsPipeline(ids)).explain(
        'executionStats',
      ),
    );
    expect(now.each).toHaveLength(1);
    expect(now.total.stages.has('DISTINCT_SCAN')).toBe(true);
    expect([...now.total.indexes].sort()).toEqual([
      'ix_live_vehicle_date',
      'ix_live_vehicle_reading',
    ]);
    // One document per car per question — exactly the rows the answer holds — and its first key
    // (a distinct scan reads the key that ends a car's range as it steps to the next one).
    expect(now.total.docs).toBeLessThanOrEqual(2 * CARS);
    expect(now.total.keys).toBeLessThanOrEqual(2.2 * CARS);
    expect(before.docs, 'the old pipeline read every live chain row').toBeGreaterThan(CARS * 200);
    const perFind = () =>
      eachCar(ids, async (id) =>
        Promise.all([
          logs()
            .find({ vehicleId: new Types.ObjectId(id), isDeleted: false, ...ON_THE_CHAIN })
            .sort({ outReading: -1, date: -1, _id: -1 })
            .limit(1)
            .toArray(),
          logs()
            .find({ vehicleId: new Types.ObjectId(id), isDeleted: false, ...ON_THE_CHAIN })
            .sort({ date: -1, _id: -1 })
            .limit(1)
            .toArray(),
        ]),
      );
    table.push(
      `latestReadings      old ${before.keys} keys / ${before.docs} docs / ${(await timed(() => OLD.latestReadings(ids))).toFixed(1)} ms` +
        ` → new ${now.total.keys} keys / ${now.total.docs} docs / ${(await timed(() => fleetOdometerRepository.latestReadings(ids))).toFixed(1)} ms` +
        ` (findOne ×8: ${(await timed(perFind)).toFixed(1)} ms)`,
    );
  });

  it.each([true, false])(
    'lowerBoundsAt (includeDay %s): one covered top-1 per car, no document read',
    async (includeDay) => {
      const pairs = pairsAt();
      expect(entries(await fleetOdometerRepository.lowerBoundsAt(pairs, { includeDay }))).toEqual(
        entries(await OLD.lowerBoundsAt(pairs, { includeDay })),
      );
      const now = await costs(() => fleetOdometerRepository.lowerBoundsAt(pairs, { includeDay }));
      const before = costOf(
        await FleetOdometerLogModel.aggregate(OLD.lowerBoundsPipeline(pairs, includeDay)).explain(
          'executionStats',
        ),
      );
      expect(now.each).toHaveLength(1);
      // The bound is read off the key: no document is opened for it.
      expect(now.total.docs).toBeLessThanOrEqual(CARS);
      expect(now.total.indexes.has('ix_live_vehicle_chain')).toBe(true);
      for (const name of now.total.indexes) expect(name).toMatch(/^ix_live_vehicle_/);
      // Keys: each car's rows since its service day, stepped over in the index — never its history.
      const sinceService = await logs().countDocuments({
        isDeleted: false,
        $or: fleet.ids.map((id) => ({
          vehicleId: new Types.ObjectId(id),
          date: { $gte: fleet.service.get(id) as Date },
        })),
      });
      expect(now.total.keys).toBeLessThanOrEqual(sinceService + 2 * CARS);
      expect(before.docs, 'the old pipeline read every row before each car’s day').toBeGreaterThan(
        CARS * 100,
      );
      const perFind = () =>
        eachCar(fleet.ids, (id) =>
          logs()
            .find({
              vehicleId: new Types.ObjectId(id),
              isDeleted: false,
              ...ON_THE_CHAIN,
              date: {
                $lt: includeDay
                  ? dayAfter(fleet.service.get(id) as Date)
                  : dayOf(fleet.service.get(id) as Date),
              },
            })
            .sort({ outReading: -1, _id: -1 })
            .limit(1)
            .project({ _id: 0, outReading: 1, date: 1 })
            .toArray(),
        );
      table.push(
        `lowerBoundsAt (${includeDay ? 'day in ' : 'day out'}) old ${before.keys} keys / ${before.docs} docs / ${(await timed(() => OLD.lowerBoundsAt(pairs, { includeDay }))).toFixed(1)} ms` +
          ` → new ${now.total.keys} keys / ${now.total.docs} docs / ${(await timed(() => fleetOdometerRepository.lowerBoundsAt(pairs, { includeDay }))).toFixed(1)} ms` +
          ` (findOne ×8: ${(await timed(perFind)).toFixed(1)} ms)`,
      );
    },
  );

  it('daysWithoutReadingSince: one count per car, counted from the index', async () => {
    const pairs = sincePairs();
    expect(entries(await fleetOdometerRepository.daysWithoutReadingSince(pairs))).toEqual(
      entries(await OLD.daysWithoutReadingSince(pairs)),
    );
    const now = await costs(() => fleetOdometerRepository.daysWithoutReadingSince(pairs));
    const before = costOf(
      await FleetOdometerLogModel.aggregate(OLD.daysWithoutReadingPipeline(pairs)).explain(
        'executionStats',
      ),
    );
    expect(now.each).toHaveLength(1);
    expect(now.total.docs, '«من غير ما يفتح السجلات»').toBe(0);
    expect(now.total.indexes.has('ix_live_vehicle_reading')).toBe(true);
    for (const name of now.total.indexes) expect(name).toMatch(/^ix_live_vehicle_/);
    const counted = [...(await OLD.daysWithoutReadingSince(pairs)).values()].reduce(
      (a, b) => a + b,
      0,
    );
    // The counted keys themselves, and the ends of each car's two intervals (`null` is asked as
    // null-or-undefined) — never the car's other rows.
    expect(now.total.keys).toBeLessThanOrEqual(counted + 3 * CARS);
    table.push(
      `daysWithoutReading  old ${before.keys} keys / ${before.docs} docs / ${(await timed(() => OLD.daysWithoutReadingSince(pairs))).toFixed(1)} ms` +
        ` → new ${now.total.keys} keys / ${now.total.docs} docs / ${(await timed(() => fleetOdometerRepository.daysWithoutReadingSince(pairs))).toFixed(1)} ms`,
    );
  });

  it('the dashboard’s «بلا قراءة» steps ride the same index — one key per car', async () => {
    // R-07, step 1 (`vehiclesReadSince`): each car's newest chain day, by a distinct scan of
    // `ix_live_vehicle_date` — never the recent days' every row, and never a car's history. Asked
    // twice: ten days back, where every car has been read since, and after the register's last day,
    // where none has (the morning after a holiday) — the case the digest exists for. A bare `$group`
    // took `ix_live_vehicle_reading` there and walked every unread car's whole history (review,
    // 2026-12-13): the whole index when nobody had been read.
    const step1Cost = async (sinceDay: number) =>
      costOf(
        await FleetOdometerLogModel.aggregate(
          fleetOdometerRepository.readSincePipeline(
            fleet.ids,
            new Date(FIRST_DAY + sinceDay * DAY).toISOString().slice(0, 10),
          ),
        ).explain('executionStats'),
      );
    const step1 = await step1Cost(DAYS - 10);
    const unread = await step1Cost(DAYS + 5);
    for (const cost of [step1, unread]) {
      expect(cost.stages.has('DISTINCT_SCAN')).toBe(true);
      expect([...cost.indexes]).toEqual(['ix_live_vehicle_date']);
      expect(cost.docs).toBe(0);
      expect(cost.keys).toBeLessThanOrEqual(2.2 * CARS);
    }
    // …and the answers: every car read ten days back, none after the last day.
    const since = new Date(FIRST_DAY + (DAYS - 10) * DAY).toISOString().slice(0, 10);
    expect((await fleetOdometerRepository.vehiclesReadSince(fleet.ids, since)).size).toBe(CARS);
    const after = new Date(FIRST_DAY + (DAYS + 5) * DAY).toISOString().slice(0, 10);
    expect((await fleetOdometerRepository.vehiclesReadSince(fleet.ids, after)).size).toBe(0);
    // R-07, step 2 (`latestChainDates`): each car's newest chain day, read off the key.
    const step2 = await FleetVehicleModel.aggregate(
      fleetOdometerRepository.latestChainDatesPipeline(fleet.ids),
    ).explain('executionStats');
    const lookup = (step2 as { stages?: Record<string, unknown>[] }).stages?.find(
      (stage) => '$lookup' in stage,
    );
    expect(lookup?.['indexesUsed']).toEqual(['ix_live_vehicle_date']);
    expect(Number(lookup?.['totalDocsExamined'])).toBeLessThanOrEqual(CARS);
    table.push(
      `vehiclesReadSince   ${step1.keys} keys / ${step1.docs} docs (nobody read since: ${unread.keys} keys / ${unread.docs} docs); latestChainDates ${String(lookup?.['totalKeysExamined'])} keys / ${String(lookup?.['totalDocsExamined'])} docs`,
    );
  });

  it('a larger fleet is asked in several commands, never one past the pipeline’s limit', async () => {
    // 1,100 cars: three commands of at most 500 questions each, the answers joined.
    const many = [...fleet.ids, ...Array.from({ length: 990 }, () => String(new Types.ObjectId()))];
    const pairs = many.map((vehicleId) => ({ vehicleId, on: new Date(FIRST_DAY + 200 * DAY) }));
    const { seen, result } = await caught(() => fleetOdometerRepository.lowerBoundsAt(pairs));
    expect(seen.filter((s) => s.name === 'aggregate')).toHaveLength(3);
    expect(entries(result)).toEqual(entries(await OLD.lowerBoundsAt(pairs)));
  });

  // ── 3 · the page's path ──────────────────────────────────────────────────────────────────────

  it('3 · the alarm projection the page reads sends none of the old shapes and opens O(cars) rows', async () => {
    const projection = await costs(() => computeAlarms());
    // latest + newest (one row each per car); the bounds and the count open none.
    expect(projection.total.docs).toBeLessThanOrEqual(2 * CARS);
    const { seen } = await caught(() => computeAlarms());
    const shapes = JSON.stringify(seen.map((s) => s.command['pipeline'] ?? s.command['filter']));
    expect(shapes, 'no fleet-wide $or of a branch per car').not.toContain('"$or"');
    expect(shapes, 'no $max over (date, _id) in a $group').not.toContain('"logId":"$_id"');
    table.push(
      `computeAlarms (odometer log only): ${seen.length} commands, ${projection.total.keys} keys / ${projection.total.docs} docs` +
        ` — ${(await timed(() => computeAlarms(), 3)).toFixed(1)} ms in all`,
    );
  });

  it("3 · and the register's own page — its rows' gaps ask the same per-car bounds", async () => {
    const query = {
      page: 1,
      pageSize: 25,
      sortBy: 'date',
      sortDir: 'desc' as const,
      from: new Date(FIRST_DAY + (DAYS - 30) * DAY),
      to: new Date(FIRST_DAY + (DAYS - 1) * DAY),
    };
    const { seen } = await caught(() => fleetOdometerService.list(query));
    const shapes = JSON.stringify(seen.map((s) => s.command['pipeline'] ?? s.command['filter']));
    expect(shapes).not.toContain('"logId":"$_id"');
    for (const command of seen.filter((s) => s.name === 'aggregate')) {
      const cost = await explained(command);
      // Each aggregate the page sends is a per-car question: never a scan of a car's history.
      expect(cost.docs).toBeLessThanOrEqual(2 * CARS);
    }
  });
});

// ── 4 · one snapshot ───────────────────────────────────────────────────────────────────────────

describe('4 · latestReadings reads both of its scans at one snapshot (review, 2026-12-13)', () => {
  // The old single `$group` took `reading` and `newest` from one stream of rows. The per-car read
  // is two scans in one command — the reading order, then the day order through `$unionWith`, the
  // second in a `getMore` once the answer passes the first batch — and at the default read concern
  // a reading saved between them came back as `newest` while `reading` was still the row before it:
  // a healthy car shown «أعلى قراءة ليست أحدث قراءة» for that refresh. Here every row written is its
  // car's newest day AND its highest reading, so on any one state of the register the two must name
  // the same row — while a writer keeps saving readings under the reads.
  it('asks at `snapshot`, and a reading saved mid-read never splits `reading` from `newest`', async () => {
    await logs().deleteMany({});
    const CARS_RACED = 150; // past the 101-row first batch, so the second scan runs in a getMore
    const cars = Array.from({ length: CARS_RACED }, () => new Types.ObjectId());
    const ids = cars.map(String);
    const start = Date.UTC(2026, 0, 1);
    const lastDay = new Map<string, number>(ids.map((id) => [id, 0]));
    const reading = (vehicleId: Types.ObjectId, day: number) => ({
      ...legacy,
      _id: new Types.ObjectId(),
      vehicleId,
      date: new Date(start + day * DAY),
      outReading: 1000 + 10 * day,
      inReading: 1000 + 10 * day,
      km: 0,
      isDeleted: false,
    });
    await logs().insertMany(cars.map((car) => reading(car, 0)));

    const { seen } = await caught(() => fleetOdometerRepository.latestReadings(ids));
    const sent = seen.find((s) => s.name === 'aggregate');
    expect(sent?.command['readConcern']).toMatchObject({ level: 'snapshot' });

    // The same two scans at the default read concern, beside it — printed, not asserted: whether
    // a write lands between them is up to the machine.
    const live = { vehicleId: { $in: cars }, isDeleted: false, ...ON_THE_CHAIN };
    const first = { _id: '$vehicleId', logId: { $first: '$_id' } };
    const unsnapped = () =>
      FleetOdometerLogModel.aggregate<{ _id: Types.ObjectId; logId: Types.ObjectId; k: string }>([
        { $match: live },
        { $sort: { vehicleId: 1, outReading: -1, date: -1, _id: -1 } },
        { $group: first },
        { $set: { k: 'latest' } },
        {
          $unionWith: {
            coll: 'fleet_odometer_logs',
            pipeline: [
              { $match: live },
              { $sort: { vehicleId: 1, date: -1, _id: -1 } },
              { $group: first },
              { $set: { k: 'newest' } },
            ],
          },
        },
      ]);

    let writing = true;
    const writer = (async () => {
      const r = random(0x51a9);
      while (writing) {
        const car = cars[r.int(cars.length)] as Types.ObjectId;
        const day = (lastDay.get(String(car)) as number) + 1;
        lastDay.set(String(car), day);
        await logs().insertOne(reading(car, day));
      }
    })();
    let reads = 0;
    let split = 0;
    let controlSplit = 0;
    const until = Date.now() + 2_000;
    try {
      while (Date.now() < until) {
        const [answer, control] = await Promise.all([
          fleetOdometerRepository.latestReadings(ids),
          unsnapped(),
        ]);
        reads += 1;
        for (const row of answer.values()) {
          if (
            row.reading !== row.newest.reading ||
            row.date.getTime() !== row.newest.date.getTime()
          ) {
            split += 1;
          }
        }
        const latest = new Map(
          control.filter((c) => c.k === 'latest').map((c) => [String(c._id), String(c.logId)]),
        );
        for (const c of control.filter((row) => row.k === 'newest')) {
          if (latest.get(String(c._id)) !== String(c.logId)) controlSplit += 1;
        }
      }
    } finally {
      writing = false;
      await writer;
    }
    // eslint-disable-next-line no-restricted-syntax
    console.log(
      `latestReadings under writes: ${reads} reads — snapshot ${split} split cars, default read concern ${controlSplit}`,
    );
    expect(reads).toBeGreaterThan(10);
    expect(split).toBe(0);
  });
});
