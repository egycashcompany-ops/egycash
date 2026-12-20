// «شاشات الحركة تظهر الداتا على حسب الفرع بتاعه بس» — the READ half of the branch matrix
// (fleet-module-design.md, «Every Fleet screen by the reader's branch», A1–A6, A8).
//
// For every GET route the rule confines that main did not, over the world in
// helpers/fleet-confinement-world.ts:
//   a list / board    the org-wide reader sees both branches; the branch reader A's rows and none of
//                     B's; the department-copy reader B's and none of A's (A6: the whole branch,
//                     though B's driver sits in another department); and where the screen has «الفرع»
//                     the branch reader gets exactly what the org-wide reader gets filtered to A,
//                     and a filter outside his reach is an empty page (A3);
//   a summary         the branch reader's figures ARE the org-wide reader's filtered to A — and differ
//                     from the whole company's, so the rule has something to remove;
//   one record        A's answers, B's is a 404 whose body is a missing id's, byte for byte (A3);
//   the top bar       an org-wide reader narrowed to A sees A's rows only (A4).
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getCache } from '../../src/infrastructure/redis/cache';
import {
  NEWLY_CONFINED_ROUTES,
  buildConfinementWorld,
  closeConfinementWorld,
  failureOf,
  stringsIn,
  type ConfinementWorld,
  type SideFixtures,
} from './helpers/fleet-confinement-world';

let w: ConfinementWorld;

beforeAll(async () => {
  w = await buildConfinementWorld();
}, 300_000);

afterAll(async () => {
  await closeConfinementWorld();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

type Actor = 'org' | 'branch' | 'dept';
type Query = Record<string, string | number>;

const get = (actor: Actor, path: string, query: Query = {}, activeBranch?: string) => {
  const req = request(w.app)
    .get(`/api/v1${path}`)
    .query(query)
    .set('Authorization', `Bearer ${w.tokens[actor]}`);
  return activeBranch === undefined ? req : req.set('X-Active-Branch', activeBranch);
};

const okBody = async (res: request.Test | Promise<request.Response>): Promise<unknown> => {
  const done = await res;
  expect(done.status, JSON.stringify(done.body).slice(0, 400)).toBe(200);
  return done.body;
};

/** The rows of a page or a plain array answer. */
const rowsOf = (body: unknown): unknown[] => {
  const payload = (body as { data: unknown }).data;
  if (Array.isArray(payload)) return payload;
  const rows = (payload as { rows?: unknown; items?: unknown } | null)?.rows ?? (payload as { items?: unknown } | null)?.items;
  return Array.isArray(rows) ? rows : [];
};

const PERIOD = { from: '2026-12-01', to: '2026-12-31' };

interface BoardCase {
  route: string;
  path: string;
  query?: Query;
  /** Strings each side's rows carry — a row's id, a car's or a driver's. */
  markers: (side: SideFixtures) => string[];
  /** «الفرع» on the screen: the confined answer IS the org-wide one filtered to the branch. */
  sameAsFilter?: boolean;
  /** Extra strings only an org-wide reader may see (A2). */
  orgOnly?: () => string[];
  /** Strings that belong to B though they sit on A's rows (A1). */
  ofB?: () => string[];
}

const BOARDS: BoardCase[] = [
  {
    route: 'GET /fleet/accidents',
    path: '/fleet/accidents',
    markers: (s) => [s.accidentId, s.transferAccidentId],
    sameAsFilter: true,
  },
  {
    route: 'GET /fleet/dealership',
    path: '/fleet/dealership',
    markers: (s) => [s.dealershipId],
    sameAsFilter: true,
  },
  {
    route: 'GET /fleet/fuel-cards',
    path: '/fleet/fuel-cards',
    markers: (s) => [s.fuelCardId, s.pendingFuelCardId],
    sameAsFilter: true,
    orgOnly: () => [w.carlessFuelCardId],
  },
  {
    route: 'GET /fleet/maintenance',
    path: '/fleet/maintenance',
    markers: (s) => [s.maintenanceId],
    sameAsFilter: true,
  },
  {
    route: 'GET /fleet/notices',
    path: '/fleet/notices',
    markers: (s) => [s.noticeId],
    sameAsFilter: true,
  },
  {
    route: 'GET /fleet/odometer',
    path: '/fleet/odometer',
    markers: (s) => [s.odometerId],
    sameAsFilter: true,
  },
  {
    route: 'GET /fleet/receipts',
    path: '/fleet/receipts',
    markers: (s) => [s.receiptId],
    sameAsFilter: true,
  },
  {
    // A fine belongs to the car it was committed on (A1): the carried fine is B's though it sits on
    // A's statement — so «الفرع» (the statement's car) is not the rule here and is not compared.
    route: 'GET /fleet/violations',
    path: '/fleet/violations',
    markers: (s) => [s.vehicleViolationId, s.driverViolationId],
    ofB: () => [w.carriedFineId],
  },
  {
    route: 'GET /fleet/availability',
    path: '/fleet/availability',
    markers: (s) => [s.availabilityId],
  },
  {
    route: 'GET /fleet/driver-extras',
    path: '/fleet/driver-extras',
    markers: (s) => [s.driverExtraId],
  },
  {
    route: 'GET /fleet/drivers',
    path: '/fleet/drivers',
    markers: (s) => [s.employeeId, s.bareEmployeeId],
  },
  {
    route: 'GET /fleet/people',
    path: '/fleet/people',
    markers: (s) => [s.employeeId, s.bareEmployeeId],
  },
  {
    route: 'GET /fleet/driver-extras/summary',
    path: '/fleet/driver-extras/summary',
    query: PERIOD,
    markers: (s) => [s.employeeId],
  },
  {
    route: 'GET /fleet/accidents/car-balances',
    path: '/fleet/accidents/car-balances',
    markers: (s) => [s.vehicleId, s.spareVehicleId],
  },
  {
    route: 'GET /fleet/maintenance/alarms',
    path: '/fleet/maintenance/alarms',
    markers: (s) => [s.vehicleId, s.spareVehicleId],
  },
  {
    route: 'GET /fleet/odometer/alarms',
    path: '/fleet/odometer/alarms',
    markers: (s) => [s.vehicleId, s.spareVehicleId],
  },
  {
    route: 'GET /fleet/odometer/latest-readings',
    path: '/fleet/odometer/latest-readings',
    markers: (s) => [s.vehicleId],
  },
  {
    route: 'GET /fleet/violations/rollup',
    path: '/fleet/violations/rollup',
    query: { year: 2026 },
    markers: (s) => [s.vehicleId],
    sameAsFilter: true,
  },
];

/** Figures with no ids in them: equal to the org-wide reader's filtered to the branch. */
const SUMMARIES: { route: string; path: string; query?: Query }[] = [
  { route: 'GET /fleet/accidents/summary', path: '/fleet/accidents/summary' },
  { route: 'GET /fleet/dealership/summary', path: '/fleet/dealership/summary' },
  { route: 'GET /fleet/fuel-cards/summary', path: '/fleet/fuel-cards/summary' },
  { route: 'GET /fleet/notices/summary', path: '/fleet/notices/summary' },
  { route: 'GET /fleet/odometer/summary', path: '/fleet/odometer/summary' },
  { route: 'GET /fleet/receipts/summary', path: '/fleet/receipts/summary' },
];

interface RecordCase {
  route: string;
  /** The request for one side's record (or `MISSING`'s, which nothing has). */
  request: (actor: Actor, side: SideFixtures) => request.Test;
}

const at = (path: string, query: Query = {}) => (actor: Actor) => get(actor, path, query);
const RECORDS: RecordCase[] = [
  {
    route: 'GET /fleet/accidents/transfers',
    request: (actor, s) => at('/fleet/accidents/transfers', { vehicleId: s.vehicleId })(actor),
  },
  { route: 'GET /fleet/dealership/:id', request: (actor, s) => at(`/fleet/dealership/${s.dealershipId}`)(actor) },
  {
    route: 'GET /fleet/dealership/:id/image',
    request: (actor, s) => at(`/fleet/dealership/${s.dealershipId}/image`)(actor),
  },
  { route: 'GET /fleet/drivers/:id', request: (actor, s) => at(`/fleet/drivers/${s.driverProfileId}`)(actor) },
  {
    route: 'GET /fleet/drivers/:id/license-image',
    request: (actor, s) => at(`/fleet/drivers/${s.driverProfileId}/license-image`)(actor),
  },
  { route: 'GET /fleet/fuel-cards/:id', request: (actor, s) => at(`/fleet/fuel-cards/${s.fuelCardId}`)(actor) },
  {
    route: 'GET /fleet/fuel-cards/:id/image',
    request: (actor, s) => at(`/fleet/fuel-cards/${s.fuelCardId}/image`)(actor),
  },
  {
    route: 'GET /fleet/fuel-cards/:id/image/thumb',
    request: (actor, s) => at(`/fleet/fuel-cards/${s.fuelCardId}/image/thumb`)(actor),
  },
  {
    route: 'GET /fleet/fuel-cards/:id/password',
    request: (actor, s) => at(`/fleet/fuel-cards/${s.fuelCardId}/password`)(actor),
  },
  {
    route: 'GET /fleet/fuel-cards/movements',
    request: (actor, s) => at('/fleet/fuel-cards/movements', { cardId: s.fuelCardId })(actor),
  },
  {
    route: 'GET /fleet/maintenance/odometer-bracket',
    request: (actor, s) =>
      at('/fleet/maintenance/odometer-bracket', { vehicleId: s.vehicleId, on: '2026-12-10' })(actor),
  },
  { route: 'GET /fleet/notices/:id', request: (actor, s) => at(`/fleet/notices/${s.noticeId}`)(actor) },
  {
    route: 'GET /fleet/notices/:id/images/:kind',
    request: (actor, s) => at(`/fleet/notices/${s.noticeId}/images/notice`)(actor),
  },
  {
    route: 'GET /fleet/odometer/bracket',
    request: (actor, s) => at('/fleet/odometer/bracket', { vehicleId: s.vehicleId, on: '2026-12-10' })(actor),
  },
  {
    route: 'GET /fleet/odometer/expected',
    request: (actor, s) => at('/fleet/odometer/expected', { vehicleId: s.vehicleId })(actor),
  },
  { route: 'GET /fleet/receipts/:id', request: (actor, s) => at(`/fleet/receipts/${s.receiptId}`)(actor) },
  {
    route: 'GET /fleet/receipts/:id/image',
    request: (actor, s) => at(`/fleet/receipts/${s.receiptId}/image`)(actor),
  },
];

/** A file answer is the bytes (200) or the redirect to them (302). */
const SERVED = [200, 302];

describe('the read matrix covers every newly confined read', () => {
  it('lists each GET route of the plan exactly once', () => {
    const covered = [...BOARDS, ...SUMMARIES, ...RECORDS].map((c) => c.route);
    expect(new Set(covered).size, 'a route listed twice').toBe(covered.length);
    expect([...covered].sort()).toEqual(NEWLY_CONFINED_ROUTES.filter((r) => r.startsWith('GET ')).sort());
  });
});

describe('a board shows the reader his branch, and nothing of another', () => {
  for (const c of BOARDS) {
    it(c.route, async () => {
      const seen = async (actor: Actor, query: Query = {}, active?: string) =>
        stringsIn(await okBody(get(actor, c.path, { ...c.query, ...query }, active)));
      const org = await seen('org');
      const branch = await seen('branch');
      const dept = await seen('dept');
      const a = c.markers(w.A);
      const b = [...c.markers(w.B), ...(c.ofB?.() ?? [])];
      const orgOnly = c.orgOnly?.() ?? [];

      for (const id of [...a, ...b, ...orgOnly]) expect(org.has(id), `org-wide reader sees ${id}`).toBe(true);
      for (const id of a) expect(branch.has(id), `branch reader sees A's ${id}`).toBe(true);
      for (const id of [...b, ...orgOnly]) expect(branch.has(id), `branch reader sees ${id}`).toBe(false);
      for (const id of b) expect(dept.has(id), `department-copy reader sees B's ${id}`).toBe(true);
      for (const id of [...a, ...orgOnly]) expect(dept.has(id), `department-copy reader sees ${id}`).toBe(false);

      // A4 — the top bar narrows the org-wide reader the same way.
      const narrowed = await seen('org', {}, w.A.branchId);
      for (const id of a) expect(narrowed.has(id)).toBe(true);
      for (const id of [...b, ...orgOnly]) expect(narrowed.has(id), `top bar A shows ${id}`).toBe(false);

      if (c.sameAsFilter === true) {
        const filtered = await okBody(get('org', c.path, { ...c.query, branchIds: w.A.branchId }));
        expect(await okBody(get('branch', c.path, c.query))).toEqual(filtered);
        // A filter outside the reader's reach is an empty page, never the other branch (A3).
        expect(rowsOf(await okBody(get('branch', c.path, { ...c.query, branchIds: w.B.branchId })))).toEqual([]);
        expect(rowsOf(await okBody(get('dept', c.path, { ...c.query, branchIds: w.A.branchId })))).toEqual([]);
      }
    });
  }
});

describe("a summary counts the reader's branch: the org-wide figures filtered to it", () => {
  for (const c of SUMMARIES) {
    it(c.route, async () => {
      const figures = (actor: Actor, query: Query = {}) => okBody(get(actor, c.path, { ...c.query, ...query }));
      const ofA = await figures('org', { branchIds: w.A.branchId });
      const ofB = await figures('org', { branchIds: w.B.branchId });
      const whole = await figures('org');
      expect(whole, 'B has figures to remove').not.toEqual(ofA);
      expect(await figures('branch')).toEqual(ofA);
      expect(await figures('dept')).toEqual(ofB);
      expect(await figures('org', {})).toEqual(whole);
      // A filter outside the reach counts nothing — the same nothing for both readers.
      const nothing = await figures('branch', { branchIds: w.B.branchId });
      expect(nothing).not.toEqual(ofA);
      expect(await figures('dept', { branchIds: w.A.branchId })).toEqual(nothing);
    });
  }
});

describe("one record: A's answers, B's is a 404 that reads like a missing id", () => {
  for (const c of RECORDS) {
    it(c.route, async () => {
      expect(SERVED).toContain((await c.request('branch', w.A)).status);
      expect(SERVED).toContain((await c.request('dept', w.B)).status);
      expect(SERVED).toContain((await c.request('org', w.B)).status);

      const missingForBranch = await c.request('branch', w.MISSING);
      expect(missingForBranch.status).toBe(404);
      const hidden = await c.request('branch', w.B);
      expect(hidden.status, JSON.stringify(hidden.body)).toBe(404);
      expect(failureOf(hidden)).toEqual(failureOf(missingForBranch));

      const missingForDept = await c.request('dept', w.MISSING);
      const hiddenFromDept = await c.request('dept', w.A);
      expect(hiddenFromDept.status, JSON.stringify(hiddenFromDept.body)).toBe(404);
      expect(failureOf(hiddenFromDept)).toEqual(failureOf(missingForDept));
    });
  }

  it('a fuel card on no car is an org-wide reader’s only (A2)', async () => {
    const path = `/fleet/fuel-cards/${w.carlessFuelCardId}`;
    expect((await get('org', path)).status).toBe(200);
    for (const actor of ['branch', 'dept'] as const) {
      const res = await get(actor, path);
      expect(res.status).toBe(404);
      expect(failureOf(res)).toEqual(failureOf(await get(actor, `/fleet/fuel-cards/${w.MISSING.fuelCardId}`)));
    }
  });
});
