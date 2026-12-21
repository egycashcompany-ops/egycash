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
import { FLEET_ORG_WIDE_SCREENS } from '@ecms/contracts';
import { getCache } from '../../src/infrastructure/redis/cache';
import { syncNavigationCatalog } from '../../src/seed-navigation';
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

type Actor = 'org' | 'branch' | 'dept' | 'deptRole' | 'mixed';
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
  const rows =
    (payload as { rows?: unknown; items?: unknown } | null)?.rows ??
    (payload as { items?: unknown } | null)?.items;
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
  /** What may differ between the readers on the same row (a flag the reader's reach decides). */
  normalise?: (body: unknown) => unknown;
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
    // The notice on A's car naming B's driver offers B's licence scan to a reader of B's drivers
    // only — its own case below; the rows are otherwise the same.
    normalise: (body) => {
      const page = body as { data: { id: string }[] };
      return {
        ...page,
        data: page.data.map((row) =>
          row.id === w.crossNoticeId
            ? { ...row, driverLicense: '—', driverLicenseOnFile: '—' }
            : row,
        ),
      };
    },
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
    // R2, R4 (2026-12-21): a reader who is not organization-wide sees the «مجهول» drivers' fines on
    // his branch's cars only — the one row per side every reader here may see. The rest of the
    // ledger, and the rows he named, are held in fleet-violation-naming.spec.ts. «الفرع» is not
    // compared: the head office with a filter still sees the whole ledger of that branch.
    route: 'GET /fleet/violations',
    path: '/fleet/violations',
    markers: (s) => [s.unknownViolationId],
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
    route: 'GET /fleet/driver-extras/summary',
    path: '/fleet/driver-extras/summary',
    query: PERIOD,
    markers: (s) => [s.employeeId],
  },
  {
    // The cars with money left to give only («السيارات اللى المبلغ المتبقى بالموجب بس»): the
    // spare car's file is in deficit, so it is in nobody's list.
    route: 'GET /fleet/accidents/car-balances',
    path: '/fleet/accidents/car-balances',
    markers: (s) => [s.vehicleId],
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

const at =
  (path: string, query: Query = {}) =>
  (actor: Actor) =>
    get(actor, path, query);
const RECORDS: RecordCase[] = [
  {
    route: 'GET /fleet/accidents/transfers',
    request: (actor, s) => at('/fleet/accidents/transfers', { vehicleId: s.vehicleId })(actor),
  },
  {
    route: 'GET /fleet/dealership/:id',
    request: (actor, s) => at(`/fleet/dealership/${s.dealershipId}`)(actor),
  },
  {
    route: 'GET /fleet/dealership/:id/image',
    request: (actor, s) => at(`/fleet/dealership/${s.dealershipId}/image`)(actor),
  },
  {
    route: 'GET /fleet/drivers/:id',
    request: (actor, s) => at(`/fleet/drivers/${s.driverProfileId}`)(actor),
  },
  {
    route: 'GET /fleet/drivers/:id/license-image',
    request: (actor, s) => at(`/fleet/drivers/${s.driverProfileId}/license-image`)(actor),
  },
  {
    route: 'GET /fleet/fuel-cards/:id',
    request: (actor, s) => at(`/fleet/fuel-cards/${s.fuelCardId}`)(actor),
  },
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
      at('/fleet/maintenance/odometer-bracket', { vehicleId: s.vehicleId, on: '2026-12-10' })(
        actor,
      ),
  },
  {
    route: 'GET /fleet/notices/:id',
    request: (actor, s) => at(`/fleet/notices/${s.noticeId}`)(actor),
  },
  {
    route: 'GET /fleet/notices/:id/images/:kind',
    request: (actor, s) => at(`/fleet/notices/${s.noticeId}/images/notice`)(actor),
  },
  {
    route: 'GET /fleet/odometer/bracket',
    request: (actor, s) =>
      at('/fleet/odometer/bracket', { vehicleId: s.vehicleId, on: '2026-12-10' })(actor),
  },
  {
    route: 'GET /fleet/odometer/expected',
    request: (actor, s) => at('/fleet/odometer/expected', { vehicleId: s.vehicleId })(actor),
  },
  {
    route: 'GET /fleet/receipts/:id',
    request: (actor, s) => at(`/fleet/receipts/${s.receiptId}`)(actor),
  },
  {
    route: 'GET /fleet/receipts/:id/image',
    request: (actor, s) => at(`/fleet/receipts/${s.receiptId}/image`)(actor),
  },
  {
    // «حدد السائق»'s list: the drivers of the fine's car's branch (B3).
    route: 'GET /fleet/violations/:id/driver-choices',
    request: (actor, s) => at(`/fleet/violations/${s.unknownViolationId}/driver-choices`)(actor),
  },
];

/** A file answer is the bytes (200) or the redirect to them (302). */
const SERVED = [200, 302];

/** The driver lookup every Fleet screen names people from — its own case below (A5). */
const PEOPLE = 'GET /fleet/people';

describe('the read matrix covers every newly confined read', () => {
  it('lists each GET route of the plan exactly once', () => {
    const covered = [...BOARDS, ...SUMMARIES, ...RECORDS].map((c) => c.route).concat(PEOPLE);
    expect(new Set(covered).size, 'a route listed twice').toBe(covered.length);
    expect([...covered].sort()).toEqual(
      NEWLY_CONFINED_ROUTES.filter((r) => r.startsWith('GET ')).sort(),
    );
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

      for (const id of [...a, ...b, ...orgOnly])
        expect(org.has(id), `org-wide reader sees ${id}`).toBe(true);
      for (const id of a) expect(branch.has(id), `branch reader sees A's ${id}`).toBe(true);
      for (const id of [...b, ...orgOnly])
        expect(branch.has(id), `branch reader sees ${id}`).toBe(false);
      for (const id of b) expect(dept.has(id), `department-copy reader sees B's ${id}`).toBe(true);
      for (const id of [...a, ...orgOnly])
        expect(dept.has(id), `department-copy reader sees ${id}`).toBe(false);

      // A6 — the same copy through a department-scope ROLE reaches the same branch; a branch role
      // at home beside the copy reaches both (the merge keeps `branch`, the copy's branch stays).
      const deptRole = await seen('deptRole');
      for (const id of b)
        expect(deptRole.has(id), `department-role reader sees B's ${id}`).toBe(true);
      for (const id of [...a, ...orgOnly])
        expect(deptRole.has(id), `department-role reader sees ${id}`).toBe(false);
      const mixed = await seen('mixed');
      for (const id of [...a, ...b])
        expect(mixed.has(id), `branch+copy reader sees ${id}`).toBe(true);
      for (const id of orgOnly) expect(mixed.has(id), `branch+copy reader sees ${id}`).toBe(false);

      // A4 — the top bar narrows the org-wide reader the same way.
      const narrowed = await seen('org', {}, w.A.branchId);
      for (const id of a) expect(narrowed.has(id)).toBe(true);
      for (const id of [...b, ...orgOnly])
        expect(narrowed.has(id), `top bar A shows ${id}`).toBe(false);

      if (c.sameAsFilter === true) {
        const same = c.normalise ?? ((body: unknown) => body);
        const filtered = await okBody(get('org', c.path, { ...c.query, branchIds: w.A.branchId }));
        expect(same(await okBody(get('branch', c.path, c.query)))).toEqual(same(filtered));
        // A filter outside the reader's reach is an empty page, never the other branch (A3).
        expect(
          rowsOf(await okBody(get('branch', c.path, { ...c.query, branchIds: w.B.branchId }))),
        ).toEqual([]);
        expect(
          rowsOf(await okBody(get('dept', c.path, { ...c.query, branchIds: w.A.branchId }))),
        ).toEqual([]);
      }
    });
  }
});

describe("a summary counts the reader's branch: the org-wide figures filtered to it", () => {
  for (const c of SUMMARIES) {
    it(c.route, async () => {
      const figures = (actor: Actor, query: Query = {}) =>
        okBody(get(actor, c.path, { ...c.query, ...query }));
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
      expect(failureOf(res)).toEqual(
        failureOf(await get(actor, `/fleet/fuel-cards/${w.MISSING.fuelCardId}`)),
      );
    }
  });
});

// ── «/fleet/people»: names for everyone, personal facts inside the reach (A5) ─────────────────

interface Person {
  employeeId: string;
  fullNameAr: string;
  branchId: string | null;
  phone: string | null;
  address: string | null;
  governorate: string | null;
  hiredAt: string | null;
}

describe(`${PEOPLE} — another branch's driver keeps his name; his facts stay in his branch (A5)`, () => {
  const people = async (actor: Actor, active?: string): Promise<Map<string, Person>> => {
    const body = await okBody(get(actor, '/fleet/people', {}, active));
    return new Map((body as { data: Person[] }).data.map((p) => [p.employeeId, p]));
  };
  const facts = (p: Person | undefined) => [p?.phone, p?.hiredAt];

  it('lists every driver by name and branch, and sends phone / hire date for the reach only', async () => {
    const org = await people('org');
    const ids = [w.A.employeeId, w.A.bareEmployeeId, w.B.employeeId, w.B.bareEmployeeId];
    for (const id of ids) {
      expect(org.get(id)?.fullNameAr, `org-wide reader names ${id}`).toBeTruthy();
      expect(facts(org.get(id)).every((f) => f !== null)).toBe(true);
    }

    // The branch reader: A's drivers whole, B's by name and branch only — the browser offers
    // his pickers the drivers whose `branchId` he reaches, and still names a B driver on a row.
    const branch = await people('branch');
    for (const id of [w.A.employeeId, w.A.bareEmployeeId]) {
      expect(branch.get(id)?.branchId).toBe(w.A.branchId);
      expect(
        facts(branch.get(id)).every((f) => f !== null),
        `A's ${id} has his facts`,
      ).toBe(true);
    }
    for (const id of [w.B.employeeId, w.B.bareEmployeeId]) {
      const other = branch.get(id);
      expect(other?.fullNameAr, `B's ${id} keeps his name`).toBe(org.get(id)?.fullNameAr);
      expect(other?.branchId, 'and his branch, for the pickers to filter on').toBe(w.B.branchId);
      expect([other?.phone, other?.address, other?.governorate, other?.hiredAt]).toEqual([
        null,
        null,
        null,
        null,
      ]);
    }

    // The department-copy reader: the mirror image (A6 — the whole of B).
    const dept = await people('dept');
    expect(facts(dept.get(w.B.bareEmployeeId)).every((f) => f !== null)).toBe(true);
    expect(facts(dept.get(w.A.employeeId))).toEqual([null, null]);

    // The top bar narrows the org-wide reader's facts the same way (A4).
    const narrowed = await people('org', w.A.branchId);
    expect(facts(narrowed.get(w.A.employeeId)).every((f) => f !== null)).toBe(true);
    expect(facts(narrowed.get(w.B.employeeId))).toEqual([null, null]);
  });
});

// ── A notice's «من السجل» licence follows the registry's branch rule ─────────────────────────

describe("a notice on A's car naming B's driver does not lend B's licence scan", () => {
  type Notice = { driverLicense: string | null; driverLicenseOnFile: boolean };
  const notice = async (actor: Actor): Promise<Notice> =>
    (
      (await okBody(get(actor, `/fleet/notices/${w.crossNoticeId}`))) as {
        data: Notice;
      }
    ).data;

  it('offers the registry copy to a reader of B’s drivers only', async () => {
    const org = await notice('org');
    expect(org.driverLicenseOnFile).toBe(true);
    expect(org.driverLicense).toBe('registry');
    expect(SERVED, 'the org-wide reader opens the registry scan through the notice').toContain(
      (await get('org', `/fleet/notices/${w.crossNoticeId}/images/driverLicense`)).status,
    );

    // The branch reader reads the notice (A's car) but not B's driver registry.
    const branch = await notice('branch');
    expect(branch.driverLicenseOnFile).toBe(false);
    expect(branch.driverLicense).not.toBe('registry');
    const scan = await get('branch', `/fleet/notices/${w.crossNoticeId}/images/driverLicense`);
    expect(scan.status, 'B’s scan is not served through A’s notice').toBe(404);

    // A reader of both branches (branch role in A + the copy in B) is offered it.
    expect((await notice('mixed')).driverLicense).toBe('registry');
  });
});

// ── The owner's production report (2026-12-20), pinned ─────────────────────────────────────────

describe('«ببقى عامل اسيوط مثلا بيجيب باقى الفروع» — «السائقون» and «المخالفات» show one branch', () => {
  // «السائقون» lists the drivers of every branch with the top bar on one branch; «المخالفات» every
  // branch's fines — while «السيارات» showed that branch's cars only. A one-branch reader has no
  // top bar at all and must see his branch only, automatically. Since R4 (2026-12-21) «المخالفات»
  // shows him less than the head office narrowed to his branch: the «مجهول» fines only, so its
  // rows are not compared with the top bar's (`sameRows: false`).
  const ids = async (actor: Actor, path: string, query: Query = {}, active?: string) =>
    stringsIn(await okBody(get(actor, path, query, active)));

  const SCREENS = [
    {
      name: '«السائقون» GET /fleet/drivers',
      path: '/fleet/drivers',
      query: {},
      of: (s: SideFixtures) => [s.employeeId, s.bareEmployeeId, s.driverProfileId],
      ofB: (): string[] => [],
      sameRows: true,
    },
    {
      name: '«المخالفات» GET /fleet/violations',
      path: '/fleet/violations',
      query: {},
      of: (s: SideFixtures) => [s.unknownViolationId],
      ofB: (): string[] => [],
      sameRows: false,
    },
  ];

  for (const screen of SCREENS) {
    it(`${screen.name}: the one-branch reader and the top bar narrow alike`, async () => {
      const a = screen.of(w.A);
      const b = [...screen.of(w.B), ...screen.ofB()];
      const shows = (seen: Set<string>, mine: string[], theirs: string[], who: string) => {
        for (const id of mine) expect(seen.has(id), `${who} sees ${id}`).toBe(true);
        for (const id of theirs) expect(seen.has(id), `${who} must not see ${id}`).toBe(false);
      };
      const whole = await ids('org', screen.path, screen.query);
      shows(whole, [...a, ...b], [], '«الشركة كلها»');
      // A one-branch account: his branch, with no picker and no filter.
      shows(await ids('branch', screen.path, screen.query), a, b, 'the one-branch reader');
      // The head office with the top bar on A, then on B.
      shows(await ids('org', screen.path, screen.query, w.A.branchId), a, b, 'top bar on A');
      shows(await ids('org', screen.path, screen.query, w.B.branchId), b, a, 'top bar on B');
      // The same rows as the one-branch reader of that branch — not a superset of them.
      if (screen.sameRows) {
        expect(rowsOf(await okBody(get('org', screen.path, screen.query, w.A.branchId)))).toEqual(
          rowsOf(await okBody(get('branch', screen.path, screen.query))),
        );
      }
    });
  }
});

// ── «إجمالي السائقين» counts the reader's branch only (rev 1.35's sums under the branch rule) ───

describe("«المخالفات»' two sums are taken over the page's own confined filter", () => {
  // `meta.totalAmount` (the drivers' footer, rev 1.35) and `meta.outstandingAmount` (D03) are summed
  // over EVERY row the filter finds — and that filter is the confined one, so a branch holder's
  // footer adds the rows he is shown only. A page of ONE, so the sums are plainly the filter's.
  // The world: per branch a statement of 1 × 200, a driver fine of 30 and a «مجهول» driver's fine
  // of 20, all owed; and a fine of 45 committed on B's car, carried onto A's statement — B's (A1).
  // Since R4 (2026-12-21) a reader who is not organization-wide is shown the «مجهول» fines only.
  type Sums = { totalAmount: number; outstandingAmount: number; totalItems: number };
  const sums = async (actor: Actor, query: Query = {}, active?: string): Promise<Sums> => {
    const body = (await okBody(
      get(actor, '/fleet/violations', { pageSize: 1, ...query }, active),
    )) as {
      meta: Sums;
    };
    const { totalAmount, outstandingAmount, totalItems } = body.meta;
    return { totalAmount, outstandingAmount, totalItems };
  };

  it('a branch holder sums his branch, the copy holder the other, the company both', async () => {
    expect(await sums('org')).toEqual({ totalAmount: 545, outstandingAmount: 545, totalItems: 7 });
    // A: the «مجهول» 20 only — never B's, never A's named fine or statement.
    expect(await sums('branch')).toEqual({
      totalAmount: 20,
      outstandingAmount: 20,
      totalItems: 1,
    });
    // B (A6, the department copy's whole branch): its «مجهول» 20 — the carried 45 is named.
    expect(await sums('dept')).toEqual({ totalAmount: 20, outstandingAmount: 20, totalItems: 1 });
    // The top bar narrows the head office to A's whole ledger: 200 + 30 + 20.
    expect(await sums('org', {}, w.A.branchId)).toEqual({
      totalAmount: 250,
      outstandingAmount: 250,
      totalItems: 3,
    });
  });

  it('the drivers\u2019 half, and a «الفرع» outside the reach, sum the same rows the page lists', async () => {
    const drivers = { kind: 'driver' };
    expect(await sums('org', drivers)).toEqual({
      totalAmount: 145,
      outstandingAmount: 145,
      totalItems: 5,
    });
    expect(await sums('branch', drivers)).toEqual({
      totalAmount: 20,
      outstandingAmount: 20,
      totalItems: 1,
    });
    expect(await sums('dept', drivers)).toEqual({
      totalAmount: 20,
      outstandingAmount: 20,
      totalItems: 1,
    });
    // Another branch's «الفرع» is an empty page, and empty sums (A3).
    expect(await sums('branch', { ...drivers, branchIds: w.B.branchId })).toEqual({
      totalAmount: 0,
      outstandingAmount: 0,
      totalItems: 0,
    });
  });
});

// ── The menu: the company-wide tools are listed to organization-wide holders only (A2) ────────

describe('the menu lists «العهدة», «مصروفات العهدة», «مصروفات التراخيص» and the reconcile to the company only', () => {
  // Every reader here holds every Fleet key; only the scope differs. The four rows' screens read
  // ORG_ONLY routes only (403 below organization scope), so a branch, department-copy, department-
  // role or mixed holder is not offered them — and keeps every other Fleet row, the same keys
  // opening «خصم الإيصالات», «شحن الكروت» and the boards as before.
  beforeAll(async () => {
    await syncNavigationCatalog();
  });

  const fleetMenu = async (actor: Actor, active?: string): Promise<string[]> => {
    const body = (await okBody(get(actor, '/platform/me/applications', {}, active))) as {
      data: {
        applications: { route: string }[];
        sections: { applications: { route: string }[] }[];
      }[];
    };
    return body.data
      .flatMap((g) => [...g.applications, ...g.sections.flatMap((s) => s.applications)])
      .map((a) => a.route)
      .filter((route) => route === '/fleet' || route.startsWith('/fleet/'));
  };
  const COMPANY_WIDE: readonly string[] = FLEET_ORG_WIDE_SCREENS;
  const EVERYONE = ['/fleet/vehicles', '/fleet/receipts', '/fleet/fuel-cards/charging'];

  it('the organization-wide holder gets the four rows, with the top bar set or not', async () => {
    expect([...COMPANY_WIDE].sort()).toEqual([
      '/fleet/custody',
      '/fleet/custody-expenses',
      '/fleet/fuel-cards/reconcile',
      '/fleet/license-expenses',
    ]);
    for (const active of [undefined, w.A.branchId]) {
      const menu = await fleetMenu('org', active);
      for (const route of [...COMPANY_WIDE, ...EVERYONE]) expect(menu, route).toContain(route);
    }
  });

  it('a branch, department-copy, department-role or mixed holder does not, and keeps the rest', async () => {
    const whole = await fleetMenu('org');
    for (const actor of ['branch', 'dept', 'deptRole', 'mixed'] as const) {
      const menu = await fleetMenu(actor);
      for (const route of COMPANY_WIDE) expect(menu, `${actor}: ${route}`).not.toContain(route);
      for (const route of EVERYONE) expect(menu, `${actor}: ${route}`).toContain(route);
      // Exactly the four rows fewer than the company's: nothing else is taken away.
      expect(menu, actor).toEqual(whole.filter((route) => !COMPANY_WIDE.includes(route)));
    }
  });
});
