// The odometer register's DRIVER filter, against a real mongod (owner, 2026-12-13: «أيوه ضيف فهارس
// السائقين»).
//
// «Which days did this person drive?» is one `$or` over both shift slots (`logFilter`), asked by the
// register's page and its total, by «إجمالي الكيلومترات», and by the driver's profile, which walks
// the driver's whole history page by page. Neither slot had an index, so every one of those read
// the register in `ix_list_date` order and opened each live row to look at its drivers. Atlas's
// Performance Advisor named the two slots; `ix_live_driver1_date` and `ix_live_driver2_date` are
// them, shaped by the reads below. Proved here, on a register of 100 cars × 250 days with 80
// drivers who change cars and swap shifts:
//
//   1. THE ANSWERS DID NOT MOVE — every page, total and km figure is the same before and after.
//   2. BEFORE, the plans as production ran them: `ix_list_date`, and a FETCH of every live row the
//      window holds for each total.
//   3. THE BUILDERS. The deploy's sync reports exactly these two missing on the register, the Fleet
//      boot builder builds them by name, and the sync then finds nothing missing and no drift.
//   4. AFTER: a page reads its own rows through the two indexes merged in order (`SORT_MERGE`, no
//      SORT); a total is counted from the keys (no FETCH, no document); «إجمالي الكيلومترات» opens
//      only the driver's own rows. The register WITHOUT a driver never even considers them.
//   5. The timings and the write cost — two more keys per row written — are PRINTED, not asserted:
//      they belong to the machine; the documents and the plans belong to the code.
//
// Every row is written straight into the collection — a plan depends on how many rows there are,
// not on how they got there. Cars, drivers and ids are synthetic; no driver has a name.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  FleetOdometerSummaryQuerySchema,
  ListFleetOdometerQuerySchema,
  MAX_PAGE_SIZE,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { FleetOdometerLogModel } from '../../src/modules/fleet/odometer/odometer.model';
import { fleetOdometerRepository } from '../../src/modules/fleet/odometer/odometer.repository';
import { fleetOdometerService } from '../../src/modules/fleet/odometer/odometer.service';
import { migrateFleetIndexes } from '../../src/modules/fleet/fleet-indexes';
import { syncDeclaredIndexes } from '../../src/shared/base/index-sync';
import { indexBuildPlan } from '../../src/shared/base/index-plan';
import {
  commandsOn,
  explainAggregate,
  explainFind,
  summarize,
  type PlanSummary,
  type SentCommand,
} from './helpers/explain-plan';

let replSet: MongoMemoryReplSet | null = null;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-fleet-odometer-drivers-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const COLLECTION = 'fleet_odometer_logs';
const DRIVER_INDEXES = ['ix_live_driver1_date', 'ix_live_driver2_date'] as const;
const logs = () => FleetOdometerLogModel.collection;

const DAY = 86_400_000;
const CARS = 100;
const DAYS = 250;
const DRIVERS = 80;
const PAGE = 25;
const FIRST_DAY = Date.UTC(2026, 3, 1);
/** The month the screen is most often asked about: the last 30 days of the register. */
const MONTH_FROM = new Date(FIRST_DAY + (DAYS - 30) * DAY);
const MONTH_TO = new Date(FIRST_DAY + (DAYS - 1) * DAY);

/** mulberry32 — the register is the same on every run, so its counts are too. */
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

const blank = {
  vehicleCode: null,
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

interface SeededRow {
  date: Date;
  driver1EmployeeId: Types.ObjectId | null;
  driver2EmployeeId: Types.ObjectId | null;
  isDeleted: boolean;
}

/**
 * One row a day per car. Each car has a crew — a first driver, and a second on most cars — that
 * changes now and then, and on some days the two swap shifts, so a driver sits in BOTH slots over
 * his history. Some days were recorded without a reading, some rows name nobody (the old book's
 * drivers HR never had), some were deleted; the last row of each car is its open period.
 */
const seedRegister = async (): Promise<SeededRow[]> => {
  const r = random(20_261_213);
  const drivers = Array.from({ length: DRIVERS }, () => new Types.ObjectId());
  const crew = (): [Types.ObjectId, Types.ObjectId | null] => [
    r.pick(drivers),
    r.next() < 0.7 ? r.pick(drivers) : null,
  ];
  const rows: Record<string, unknown>[] = [];
  for (let car = 0; car < CARS; car += 1) {
    const vehicleId = new Types.ObjectId();
    let pair = crew();
    let reading = 10_000 + r.int(50_000);
    for (let d = 0; d < DAYS; d += 1) {
      if (r.next() < 0.03) pair = crew();
      const open = d === DAYS - 1;
      const noReading = !open && r.next() < 0.03;
      const nobody = r.next() < 0.04;
      const swapped = pair[1] !== null && r.next() < 0.06;
      const [driver1, driver2] = nobody ? [null, null] : swapped ? [pair[1], pair[0]] : pair;
      const km = 20 + r.int(180);
      const isDeleted = !open && r.next() < 0.03;
      rows.push({
        ...blank,
        vehicleId,
        date: new Date(FIRST_DAY + d * DAY),
        outReading: noReading ? null : reading,
        inReading: noReading || open ? null : reading + km,
        km: noReading || open ? null : km,
        driver1EmployeeId: driver1,
        driver2EmployeeId: driver2,
        isDeleted,
        ...(isDeleted ? { deletedAt: new Date(FIRST_DAY + d * DAY) } : {}),
      });
      if (!noReading) reading += km;
    }
  }
  // Written in a shuffled order, so `_id` (the insert) says nothing about the day.
  for (let i = rows.length - 1; i > 0; i -= 1) {
    const j = r.int(i + 1);
    [rows[i], rows[j]] = [rows[j] as Record<string, unknown>, rows[i] as Record<string, unknown>];
  }
  for (const doc of rows) doc['_id'] = new Types.ObjectId();
  for (let at = 0; at < rows.length; at += 5_000) {
    await logs().insertMany(rows.slice(at, at + 5_000));
  }
  return rows as unknown as SeededRow[];
};

// ── the reads, as the screens send them ────────────────────────────────────────────────────────

/** A list request as it arrives over HTTP — lists comma-joined, parsed by the route's own schema. */
const listQuery = (wire: Record<string, string>) => ListFleetOdometerQuerySchema.parse(wire);
const summaryQuery = (wire: Record<string, string>) => FleetOdometerSummaryQuerySchema.parse(wire);
const ymd = (date: Date): string => date.toISOString().slice(0, 10);

interface Read {
  name: string;
  run: () => Promise<unknown>;
}

/** The driver's profile: «سجل العدادات» walks every page of his readings, 100 at a time. */
const profileWalk = async (driver: string): Promise<unknown[]> => {
  const page = (n: number) =>
    fleetOdometerService.list(
      listQuery({
        driverEmployeeIds: driver,
        page: String(n),
        pageSize: String(MAX_PAGE_SIZE),
        sortBy: 'date',
        sortDir: 'desc',
      }),
    );
  const first = await page(1);
  const rest = await Promise.all(
    Array.from({ length: first.meta.totalPages - 1 }, (_, i) => page(i + 2)),
  );
  return [first, ...rest].flatMap((p) => p.items.map((item) => String(item._id)));
};

const readsFor = (driver: string, three: string): Read[] => {
  const page =
    (extra: Record<string, string> = {}) =>
    () =>
      fleetOdometerService.list(
        listQuery({
          driverEmployeeIds: driver,
          page: '1',
          pageSize: String(PAGE),
          sortBy: 'date',
          sortDir: 'desc',
          sort: 'date:desc',
          ...extra,
        }),
      );
  const month = { from: ymd(MONTH_FROM), to: ymd(MONTH_TO) };
  return [
    { name: 'page 1, newest first (+ its total)', run: page() },
    { name: 'page 1, oldest first (+ its total)', run: page({ sortDir: 'asc', sort: 'date:asc' }) },
    { name: 'page 4 (+ its total)', run: page({ page: '4' }) },
    { name: 'three drivers, page 1 (+ total)', run: page({ driverEmployeeIds: three }) },
    { name: 'his month, page 1 (+ its total)', run: page(month) },
    {
      name: '«إجمالي الكيلومترات», whole history',
      run: () => fleetOdometerService.summary(summaryQuery({ driverEmployeeIds: driver })),
    },
    {
      name: '«إجمالي الكيلومترات», his month',
      run: () =>
        fleetOdometerService.summary(summaryQuery({ driverEmployeeIds: driver, ...month })),
    },
    { name: 'his profile — every page, 100 at a time', run: () => profileWalk(driver) },
  ];
};

/** The answer a read gives, as compared before and after: the rows' ids, totals and figures. */
const answerOf = (result: unknown): unknown =>
  JSON.parse(
    JSON.stringify(result, (_key, value: unknown) =>
      value instanceof Types.ObjectId ? String(value) : value,
    ),
  ) as unknown;

type Kind = 'page' | 'total' | 'summary';

interface Explained {
  kind: Kind;
  plan: PlanSummary;
}

/** A caught command that carries the driver clause, and what kind of read it is. */
const kindOf = (sent: SentCommand): Kind | null => {
  const body = JSON.stringify(sent.command['filter'] ?? sent.command['pipeline'] ?? null);
  if (!body.includes('driver1EmployeeId')) return null;
  if (sent.commandName === 'find') return 'page';
  if (sent.commandName !== 'aggregate') return null;
  // `countDocuments` is an aggregate of `$match` and a `$group` with `_id: 1` that only counts.
  return body.includes('"$group":{"_id":1') ? 'total' : 'summary';
};

/** Every command a read sends with the driver clause in it, explained as it was sent. */
const explainedReads = async (read: Read): Promise<Explained[]> => {
  const sent = await commandsOn(COLLECTION, read.run);
  const out: Explained[] = [];
  for (const command of sent) {
    const kind = kindOf(command);
    if (kind === null) continue;
    const plan =
      command.commandName === 'find'
        ? await explainFind(logs(), command)
        : await explainAggregate(logs(), command);
    out.push({ kind, plan });
  }
  return out;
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

interface Measured {
  answer: unknown;
  explained: Explained[];
  docs: number;
  keys: number;
  ms: number;
}

const measure = async (reads: readonly Read[]): Promise<Map<string, Measured>> => {
  const out = new Map<string, Measured>();
  for (const read of reads) {
    const explained = await explainedReads(read);
    out.set(read.name, {
      answer: answerOf(await read.run()),
      explained,
      docs: explained.reduce((sum, e) => sum + e.plan.docsExamined, 0),
      keys: explained.reduce((sum, e) => sum + e.plan.keysExamined, 0),
      ms: await timed(read.run),
    });
  }
  return out;
};

interface WriteCost {
  /** Median µs per row, one `insertOne` per row — the register's own write: a reading, a round trip. */
  single: number;
  /** Median µs per row of one 2,000-row `insertMany` — where keeping the indexes is most of the work. */
  bulk: number;
}

/** A new car's rows, as the register writes them: every reading closed, so no open period. */
const newCarRows = (count: number, r: ReturnType<typeof random>) => {
  const vehicleId = new Types.ObjectId();
  return Array.from({ length: count }, (_, d) => ({
    ...blank,
    _id: new Types.ObjectId(),
    vehicleId,
    date: new Date(FIRST_DAY + (d % DAYS) * DAY),
    outReading: 1_000 + 100 * d,
    inReading: 1_100 + 100 * d,
    km: 100,
    driver1EmployeeId: new Types.ObjectId(),
    driver2EmployeeId: r.next() < 0.7 ? new Types.ObjectId() : null,
    isDeleted: false,
  }));
};

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] as number;
};

/**
 * The write cost, A against B on the same register: rounds with and without the two indexes, the
 * order alternating so neither side always runs warm, each round a car's 200 rows written one by one
 * and 2,000 more in one `insertMany`, removed again afterwards. The two are dropped and rebuilt
 * between rounds; the register ends with them.
 */
const writeCost = async (): Promise<{ without: WriteCost; with: WriteCost }> => {
  const r = random(0x0d0);
  const declared = indexBuildPlan(FleetOdometerLogModel.schema.indexes()).filter((entry) =>
    (DRIVER_INDEXES as readonly unknown[]).includes(entry.options['name']),
  );
  const state = async (present: boolean) => {
    const names = new Set((await logs().indexes()).map((index) => index.name));
    for (const entry of declared) {
      const name = String(entry.options['name']);
      if (present && !names.has(name)) {
        await logs().createIndex(entry.keys as never, entry.options as never);
      }
      if (!present && names.has(name)) await logs().dropIndex(name);
    }
  };
  const samples = {
    without: { single: [] as number[], bulk: [] as number[] },
    with: { single: [] as number[], bulk: [] as number[] },
  };
  for (let round = 0; round < 6; round += 1) {
    for (const present of round % 2 === 0 ? [false, true] : [true, false]) {
      await state(present);
      const side = samples[present ? 'with' : 'without'];
      const one = newCarRows(200, r);
      let started = performance.now();
      for (const doc of one) await logs().insertOne(doc);
      side.single.push(((performance.now() - started) * 1000) / one.length);
      const many = newCarRows(2_000, r);
      started = performance.now();
      await logs().insertMany(many);
      side.bulk.push(((performance.now() - started) * 1000) / many.length);
      await logs().deleteMany({ vehicleId: { $in: [one[0]?.vehicleId, many[0]?.vehicleId] } });
    }
  }
  await state(true);
  return {
    without: { single: median(samples.without.single), bulk: median(samples.without.bulk) },
    with: { single: median(samples.with.single), bulk: median(samples.with.bulk) },
  };
};

/** Each index's size on disk — after a checkpoint, so an index grown by inserts is counted whole. */
const indexSizes = async (): Promise<Record<string, number>> => {
  await FleetOdometerLogModel.db.db?.admin().command({ fsync: 1 });
  const [stats] = await logs()
    .aggregate<{ storageStats: { indexSizes: Record<string, number> } }>([
      { $collStats: { storageStats: {} } },
    ])
    .toArray();
  return stats?.storageStats.indexSizes ?? {};
};

// ── the run: before, the builders, after ───────────────────────────────────────────────────────

let rows: SeededRow[] = [];
let driver = '';
let three = '';
let before = new Map<string, Measured>();
let after = new Map<string, Measured>();
let reportBefore: Awaited<ReturnType<typeof syncDeclaredIndexes>>;
let reportAfter: Awaited<ReturnType<typeof syncDeclaredIndexes>>;
let built: Awaited<ReturnType<typeof migrateFleetIndexes>>;
let liveIndexes: Awaited<ReturnType<ReturnType<typeof logs>['indexes']>> = [];
let writes: { without: WriteCost; with: WriteCost } = {
  without: { single: 0, bulk: 0 },
  with: { single: 0, bulk: 0 },
};
let sizes: Record<string, number> = {};
let version = '';

/** The rows that name the driver in either slot — live, and inside the window when one is given. */
const hisRows = (window?: { from: Date; to: Date }): SeededRow[] =>
  rows.filter(
    (row) =>
      !row.isDeleted &&
      (String(row.driver1EmployeeId) === driver || String(row.driver2EmployeeId) === driver) &&
      (window === undefined || (row.date >= window.from && row.date <= window.to)),
  );
const liveRows = (window?: { from: Date; to: Date }): number =>
  rows.filter(
    (row) =>
      !row.isDeleted &&
      (window === undefined || (row.date >= window.from && row.date <= window.to)),
  ).length;
const MONTH = { from: MONTH_FROM, to: MONTH_TO };

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  const db = FleetOdometerLogModel.db.db;
  if (db === undefined) throw new Error('no database');
  version = String((await db.admin().command({ buildInfo: 1 }))['version']);
  // The register as production has it today: every index it declares but the two this change
  // adds. (`autoIndex` is on in a test boot, so they are built first and then taken away.)
  await FleetOdometerLogModel.init();
  await FleetOdometerLogModel.syncIndexes();
  for (const name of DRIVER_INDEXES) await logs().dropIndex(name);

  rows = await seedRegister();

  // The driver asked about: a middling one — not the busiest — who has driven this month, sat in
  // both slots, and has deleted rows the register must not count. Two more for the three-driver
  // question.
  const stats = new Map<
    string,
    { whole: number; month: number; slots: Set<number>; deleted: number }
  >();
  for (const row of rows) {
    for (const [slot, id] of [
      [1, row.driver1EmployeeId],
      [2, row.driver2EmployeeId],
    ] as const) {
      if (id === null) continue;
      const entry = stats.get(String(id)) ?? { whole: 0, month: 0, slots: new Set(), deleted: 0 };
      if (row.isDeleted) entry.deleted += 1;
      else {
        entry.whole += 1;
        entry.slots.add(slot);
        if (row.date >= MONTH_FROM && row.date <= MONTH_TO) entry.month += 1;
      }
      stats.set(String(id), entry);
    }
  }
  const candidates = [...stats.entries()]
    .filter(([, s]) => s.month >= PAGE && s.slots.size === 2 && s.deleted > 0)
    .sort(([a, x], [b, y]) => x.whole - y.whole || a.localeCompare(b));
  const middle = Math.floor(candidates.length / 2);
  driver = candidates[middle]?.[0] ?? '';
  three = [driver, candidates[0]?.[0], candidates[candidates.length - 1]?.[0]].join(',');

  const reads = readsFor(driver, three);
  before = await measure(reads);

  // How production gets them: the deploy's sync (report) names what is missing, the Fleet boot
  // builder builds by name, and the sync then finds the register as declared.
  reportBefore = await syncDeclaredIndexes('report', [FleetOdometerLogModel as never]);
  built = await migrateFleetIndexes();
  reportAfter = await syncDeclaredIndexes('report', [FleetOdometerLogModel as never]);
  liveIndexes = await logs().indexes();

  after = await measure(reads);
  sizes = await indexSizes();
  writes = await writeCost();
}, 600_000);

afterAll(async () => {
  const of = (measured: Measured | undefined, kind: Kind, field: 'docsExamined' | 'keysExamined') =>
    (measured?.explained ?? [])
      .filter((e) => e.kind === kind)
      .reduce((sum, e) => sum + e.plan[field], 0);
  const lines = [...before.keys()].map((name) => {
    const was = before.get(name);
    const now = after.get(name);
    const kinds = (['page', 'total', 'summary'] as const).filter((kind) =>
      (now?.explained ?? []).some((e) => e.kind === kind),
    );
    const parts = kinds.map(
      (kind) =>
        `${kind} ${of(was, kind, 'docsExamined')} → ${of(now, kind, 'docsExamined')} docs` +
        ` (${of(was, kind, 'keysExamined')} → ${of(now, kind, 'keysExamined')} keys)`,
    );
    return `${name.padEnd(42)} ${parts.join(', ')}; ${was?.ms.toFixed(1) ?? '-'} → ${now?.ms.toFixed(1) ?? '-'} ms`;
  });
  const total = Object.values(sizes).reduce((sum, size) => sum + size, 0);
  const added = DRIVER_INDEXES.map((name) => sizes[name] ?? 0);
  const kib = (bytes: number) => `${(bytes / 1024).toFixed(0)} KiB`;
  // Reported, not asserted: the timings belong to the machine, the counts to the code.
  // eslint-disable-next-line no-restricted-syntax
  console.log(
    `odometer driver filter — mongod ${version}, ${rows.length} rows (${liveRows()} live); the driver's live rows ${hisRows().length}, this month ${hisRows(MONTH).length}\n  ` +
      `${lines.join('\n  ')}\n  ` +
      `write, µs per row without → with the two: one insert per row ${writes.without.single.toFixed(0)} → ${writes.with.single.toFixed(0)}, ` +
      `a 2,000-row insertMany ${writes.without.bulk.toFixed(1)} → ${writes.with.bulk.toFixed(1)}\n  ` +
      `size: the two indexes ${added.map(kib).join(' + ')} of ${kib(total)} of the register's indexes (${Object.keys(sizes).length} indexes)`,
  );
  await disconnectMongo();
  await replSet?.stop();
});

// ── what the register holds ────────────────────────────────────────────────────────────────────

describe('the register asked about', () => {
  it('is a fleet’s register, and the driver is an ordinary one who sat in both slots', () => {
    expect(rows).toHaveLength(CARS * DAYS);
    expect(driver).not.toBe('');
    expect(three.split(',')).toHaveLength(3);
    const his = hisRows();
    // A share of the register a page has to dig through when nothing hands his rows over.
    expect(his.length).toBeGreaterThan(4 * MAX_PAGE_SIZE);
    expect(his.length).toBeLessThan(liveRows() / 20);
    expect(hisRows(MONTH).length).toBeGreaterThanOrEqual(PAGE);
    expect(his.some((row) => String(row.driver1EmployeeId) === driver)).toBe(true);
    expect(his.some((row) => String(row.driver2EmployeeId) === driver)).toBe(true);
    expect(
      rows.some(
        (row) =>
          row.isDeleted &&
          (String(row.driver1EmployeeId) === driver || String(row.driver2EmployeeId) === driver),
      ),
      'deleted rows of his that no total may count',
    ).toBe(true);
  });
});

// ── 1 · the answers ────────────────────────────────────────────────────────────────────────────

describe('1 · every answer is the same before and after', () => {
  it.each(readsFor('', '').map((read) => read.name))('%s', (name) => {
    const was = before.get(name);
    const now = after.get(name);
    expect(was).toBeDefined();
    expect(now?.answer).toEqual(was?.answer);
  });

  it('and the answers are the driver’s own rows — every live one, in either slot, never a deleted one', () => {
    const walk = after.get('his profile — every page, 100 at a time')?.answer as string[];
    const ids = new Set(walk);
    expect(ids.size).toBe(walk.length);
    // The answer holds exactly the live rows that name him — the seeded rows carry their ids.
    expect(walk.length).toBe(hisRows().length);
  });
});

// ── 2 · before ─────────────────────────────────────────────────────────────────────────────────

describe('2 · before: the register read in day order, every row opened to look at its drivers', () => {
  it('a page walks `ix_list_date` and opens rows by the hundred to keep 25', () => {
    const page = before
      .get('page 1, newest first (+ its total)')
      ?.explained.find((e) => e.kind === 'page');
    expect(page?.plan.indexes).toEqual(['ix_list_date']);
    expect(page?.plan.docsExamined).toBeGreaterThan(10 * PAGE);
  });

  it('a total opens every live row of its window — the whole register when no dates are given', () => {
    const whole = before
      .get('page 1, newest first (+ its total)')
      ?.explained.find((e) => e.kind === 'total');
    const month = before
      .get('his month, page 1 (+ its total)')
      ?.explained.find((e) => e.kind === 'total');
    expect(whole?.plan.docsExamined).toBe(liveRows());
    expect(month?.plan.docsExamined).toBe(liveRows(MONTH));
    const km = before.get('«إجمالي الكيلومترات», whole history')?.explained[0];
    expect(km?.plan.docsExamined).toBe(liveRows());
  });
});

// ── 3 · how production gets them ───────────────────────────────────────────────────────────────

describe('3 · the deploy sync and the Fleet boot builder build exactly these two, by name', () => {
  it('the sync reports the two missing on the register, and nothing drifted or conflicting', () => {
    const missing = reportBefore.missing
      .filter((m) => m.collection === COLLECTION)
      .map((m) => m.index)
      .sort();
    expect(missing).toEqual([...DRIVER_INDEXES].sort());
    expect(reportBefore.drifted).toEqual([]);
    expect(reportBefore.conflicts).toEqual([]);
  });

  it('the boot builder builds them, and fails nothing on the register', () => {
    expect(built.built).toBeGreaterThanOrEqual(DRIVER_INDEXES.length);
    expect(built.failed.filter((f) => f.collection === COLLECTION)).toEqual([]);
    for (const name of DRIVER_INDEXES) {
      const index = liveIndexes.find((i) => i.name === name);
      expect(index?.partialFilterExpression, name).toEqual({ isDeleted: false });
      expect(index?.unique, name).not.toBe(true);
    }
    expect(liveIndexes.find((i) => i.name === 'ix_live_driver1_date')?.key).toEqual({
      driver1EmployeeId: 1,
      date: -1,
      _id: -1,
      isDeleted: 1,
    });
    expect(liveIndexes.find((i) => i.name === 'ix_live_driver2_date')?.key).toEqual({
      driver2EmployeeId: 1,
      date: -1,
      _id: -1,
      isDeleted: 1,
    });
  });

  it('afterwards the sync finds the register exactly as declared', () => {
    expect(reportAfter.missing.filter((m) => m.collection === COLLECTION)).toEqual([]);
    expect(reportAfter.drifted).toEqual([]);
    expect(reportAfter.conflicts).toEqual([]);
  });
});

// ── 4 · after ──────────────────────────────────────────────────────────────────────────────────

const both = [...DRIVER_INDEXES].sort();

describe('4 · after: each branch of the `$or` through its own index', () => {
  it.each([
    'page 1, newest first (+ its total)',
    'page 1, oldest first (+ its total)',
    'page 4 (+ its total)',
    'three drivers, page 1 (+ total)',
    'his month, page 1 (+ its total)',
  ])('%s — the page merges the two scans in order and opens only its own rows', (name) => {
    const page = after.get(name)?.explained.find((e) => e.kind === 'page');
    expect(page, 'the page carried the driver clause').toBeDefined();
    expect([...(page?.plan.indexes ?? [])].sort(), page?.plan.text).toEqual(both);
    expect(page?.plan.stages, page?.plan.text).toContain('SORT_MERGE');
    expect(page?.plan.sortsInMemory, page?.plan.text).toBe(false);
    // Its own rows only — a later page steps over the earlier ones in the keys, never in the rows.
    expect(page?.plan.docsExamined, page?.plan.text).toBeLessThanOrEqual(PAGE);
  });

  it.each([
    ['page 1, newest first (+ its total)', undefined],
    ['his month, page 1 (+ its total)', MONTH],
  ] as const)('%s — the total is counted from the keys: no document opened', (name, window) => {
    const total = after.get(name)?.explained.find((e) => e.kind === 'total');
    expect([...(total?.plan.indexes ?? [])].sort(), total?.plan.text).toEqual(both);
    expect(total?.plan.stages, total?.plan.text).not.toContain('FETCH');
    expect(total?.plan.docsExamined, total?.plan.text).toBe(0);
    // His rows' keys, and the one key that ends each branch's range.
    expect(total?.plan.keysExamined).toBeLessThanOrEqual(hisRows(window).length + 4);
  });

  it.each([
    ['«إجمالي الكيلومترات», whole history', undefined],
    ['«إجمالي الكيلومترات», his month', MONTH],
  ] as const)('%s — opens his rows and no one else’s', (name, window) => {
    const [km] = after.get(name)?.explained ?? [];
    expect([...(km?.plan.indexes ?? [])].sort(), km?.plan.text).toEqual(both);
    // The figure needs each row's km, so his rows are read — exactly those.
    expect(km?.plan.docsExamined).toBe(hisRows(window).length);
  });

  it('his profile reads each of his rows once, and counts each page’s total from the keys', () => {
    const walk = after.get('his profile — every page, 100 at a time');
    const pages = walk?.explained.filter((e) => e.kind === 'page') ?? [];
    const totals = walk?.explained.filter((e) => e.kind === 'total') ?? [];
    expect(pages).toHaveLength(Math.ceil(hisRows().length / MAX_PAGE_SIZE));
    expect(totals).toHaveLength(pages.length);
    expect(pages.reduce((sum, e) => sum + e.plan.docsExamined, 0)).toBe(hisRows().length);
    expect(totals.reduce((sum, e) => sum + e.plan.docsExamined, 0)).toBe(0);
    // Before: every page's total opened the whole register.
    const was = before.get('his profile — every page, 100 at a time');
    expect(was?.docs).toBeGreaterThan(pages.length * liveRows());
  });
});

describe('4b · the register without a driver never even considers them', () => {
  it('the plain page and its total stay on `ix_list_date`; the driver indexes are not candidates', async () => {
    const sent = await commandsOn(COLLECTION, () =>
      fleetOdometerService.list(
        listQuery({
          page: '1',
          pageSize: String(PAGE),
          sortBy: 'date',
          sortDir: 'desc',
          sort: 'date:desc',
        }),
      ),
    );
    const find = sent.find((s) => s.commandName === 'find');
    const count = sent.find(
      (s) =>
        s.commandName === 'aggregate' && JSON.stringify(s.command['pipeline']).includes('"_id":1'),
    );
    expect(find).toBeDefined();
    expect(count).toBeDefined();
    const page = await explainFind(logs(), find as SentCommand);
    const total = await explainAggregate(logs(), count as SentCommand);
    expect(page.indexes).toEqual(['ix_list_date']);
    expect(total.indexes).toEqual(['ix_list_date']);
    // Every plan the server weighed, the rejected ones included: an index that leads with a driver
    // slot is relevant only to a question about a driver.
    const { filter, sort, limit } = (find as SentCommand).command as {
      filter: Record<string, unknown>;
      sort: Record<string, 1 | -1>;
      limit: number;
    };
    const weighed = JSON.stringify(
      await logs().find(filter, { sort, limit }).explain('allPlansExecution'),
    );
    expect(weighed).not.toContain('ix_live_driver');
    // And the period window the dashboard reads keeps its own plan.
    const window = summarize(
      await fleetOdometerRepository
        .kmWindowQuery(fleetOdometerRepository.logFilter({ from: MONTH_FROM, to: MONTH_TO }))
        .explain('allPlansExecution'),
    );
    expect(window.indexes.some((name) => name.startsWith('ix_live_driver'))).toBe(false);
  });
});
