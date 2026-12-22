// «المخالفات» for a reader who is not organization-wide, and «حدد السائق», against a real mongo
// (owner, 2026-12-14 B1–B4 and 2026-12-21 R2–R4):
//
// «مخالفات السائقين المجهول بس او اللى كان مجهول وهو عدله وميقدرش يعمل اى اكشن غير انه يغير اسمه
// السواق من مجهول لاى اسم».
//
//   the list      an organization-wide reader is unchanged. Anyone else — `fleetViolation.view` at a
//                 branch or a department copy (its whole branch, A6), or `fleetViolation.nameDriver`
//                 alone — sees the «مجهول» drivers' fines on his branch's cars and the ones he named;
//   the rest      every other violations route is company-wide: 403 below organization scope;
//   the naming    «مجهول» → a driver of the CAR's branch, once: 404 outside the reach and on a
//                 company row, 409 once named, 400 DRIVER_OUTSIDE_BRANCH for another branch's
//                 driver; old-book and collected fines too; audited under the namer;
//   the choices   the drivers of the car's branch only;
//   a full edit   that changes the driver forgets who named it.
//
// The world is helpers/fleet-confinement-world.ts, on its own database. Invented values only.
import request from 'supertest';
import { Types } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ErrorCodes,
  FLEET_VIOLATION_DRIVER_OUTSIDE_BRANCH,
  type FleetViolationDriverChoiceDto,
  type FleetViolationDto,
} from '@ecms/contracts';
import { getCache } from '../../src/infrastructure/redis/cache';
import { authService } from '../../src/platform/auth';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { FleetViolationModel } from '../../src/modules/fleet/violations/violation.model';
import {
  PASSWORD,
  buildConfinementWorld,
  closeConfinementWorld,
  data,
  failureOf,
  rowsOf,
  versionOf,
  type ConfinementWorld,
} from './helpers/fleet-confinement-world';

let w: ConfinementWorld;
/**
 * Three readers placed in branch A, each holding `fleetViolation.nameDriver` at branch scope:
 * `nameOnly` holds nothing else; `ownView` also holds the view at `own` scope, which reaches no
 * branch; `headOffice` also holds the view organization-wide (a full reader).
 */
const extraTokens: Record<'nameOnly' | 'ownView' | 'headOffice', string> = {
  nameOnly: '',
  ownView: '',
  headOffice: '',
};
const ids: Record<'branch' | 'mixed' | 'nameOnly', string> = {
  branch: '',
  mixed: '',
  nameOnly: '',
};

const idOf = async (email: string): Promise<string> => {
  const user = await userService.findByEmail(email);
  expect(user, email).not.toBeNull();
  return String(user?._id);
};

beforeAll(async () => {
  w = await buildConfinementWorld();
  ids.branch = await idOf('confinement-branch@ecms.local');
  ids.mixed = await idOf('confinement-mixed@ecms.local');
  const adminId = await idOf('confinement-admin@ecms.local');

  const inBranchA = async (email: string): Promise<string> => {
    const { user } = await userService.create(
      {
        email,
        firstName: { ar: 'م', en: 'T' },
        lastName: { ar: 'م', en: 'T' },
        locale: 'en',
        organization: {
          branchId: w.A.branchId,
          departmentId: null,
          sectionId: null,
          jobTitleId: null,
        },
      },
      null,
    );
    const id = String(user._id);
    await userService.setPassword(id, PASSWORD, 'passwordReset');
    await userService.forceActivate(id);
    return id;
  };
  const role = await rbacService.createRole(
    {
      name: { en: 'Unknown fines namer', ar: 'محدد سائقي المخالفات' },
      permissionKeys: ['fleetViolation.nameDriver'],
    },
    adminId,
  );
  const viewRole = await rbacService.createRole(
    {
      name: { en: 'Violations reader', ar: 'قارئ المخالفات' },
      permissionKeys: ['fleetViolation.view'],
    },
    adminId,
  );
  const tokenOf = (id: string) =>
    authService.signAccessToken(id, new Types.ObjectId().toString(), 0);

  ids.nameOnly = await inBranchA('confinement-name-only@ecms.local');
  await rbacService.ensureAssignment(ids.nameOnly, String(role._id), 'branch');
  extraTokens.nameOnly = tokenOf(ids.nameOnly);

  const ownView = await inBranchA('confinement-own-view@ecms.local');
  await rbacService.ensureAssignment(ownView, String(viewRole._id), 'own');
  await rbacService.ensureAssignment(ownView, String(role._id), 'branch');
  extraTokens.ownView = tokenOf(ownView);

  const headOffice = await inBranchA('confinement-head-office@ecms.local');
  await rbacService.ensureAssignment(headOffice, String(viewRole._id), 'organization');
  await rbacService.ensureAssignment(headOffice, String(role._id), 'branch');
  extraTokens.headOffice = tokenOf(headOffice);
}, 300_000);

afterAll(async () => {
  await closeConfinementWorld();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

type Actor = 'org' | 'branch' | 'dept' | 'deptRole' | 'mixed' | keyof typeof extraTokens;
type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

const as = (actor: Actor, method: Method, path: string, body?: object): request.Test => {
  const token =
    actor === 'nameOnly' || actor === 'ownView' || actor === 'headOffice'
      ? extraTokens[actor]
      : w.tokens[actor];
  const req = request(w.app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
  return body === undefined ? req : req.send(body);
};

/** Every row the actor's list answers (one page of 100 is the whole world). */
const listed = async (
  actor: Actor,
  query: Record<string, string | number> = {},
): Promise<FleetViolationDto[]> => {
  const res = await as(actor, 'get', '/fleet/violations').query({ pageSize: 100, ...query });
  expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
  return data<FleetViolationDto[]>(res);
};
const listedIds = async (actor: Actor, query: Record<string, string | number> = {}) =>
  new Set((await listed(actor, query)).map((row) => row.id));

/** A new «مجهول» driver fine on `vehicleId`, filed by the administrator. */
const unknownFine = async (vehicleId: string, amount = 10): Promise<string> => {
  const res = await w.asAdmin('post', '/fleet/violations/driver', {
    vehicleId,
    date: '2026-12-10',
    driverEmployeeId: null,
    violationTypeId: w.refs.driverViolationTypeId,
    amount,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<{ id: string }>(res).id;
};

const version = (id: string) => versionOf(FleetViolationModel, id);
const name = async (actor: Actor, id: string, driverEmployeeId: string, at?: number) =>
  as(actor, 'patch', `/fleet/violations/${id}/driver`, {
    driverEmployeeId,
    version: at ?? (await version(id)),
  });
const stored = async (id: string) => {
  const row = await FleetViolationModel.findById(id).lean().exec();
  expect(row, id).not.toBeNull();
  return row as NonNullable<typeof row>;
};

const waitFor = async (predicate: () => Promise<boolean>, ms = 2000): Promise<void> => {
  const deadline = Date.now() + ms;
  while (!(await predicate()) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

// ── The list ─────────────────────────────────────────────────────────────────────────────────────

describe('the organization-wide reader is unchanged', () => {
  it('lists the whole ledger of both branches, with nothing named by him', async () => {
    const rows = await listed('org');
    const seen = new Set(rows.map((row) => row.id));
    for (const id of [
      w.A.vehicleViolationId,
      w.A.driverViolationId,
      w.A.unknownViolationId,
      w.B.vehicleViolationId,
      w.B.driverViolationId,
      w.B.unknownViolationId,
      w.carriedFineId,
    ]) {
      expect(seen.has(id), id).toBe(true);
    }
    for (const row of rows) {
      expect(row.driverNamedBy).toBeNull();
      expect(row.driverNamedAt).toBeNull();
      expect(row.namedByMe).toBe(false);
      expect(row.namedDriver).toBeNull();
    }
    // The top bar on A: A's whole ledger, statements and named fines included.
    const narrowed = await as('org', 'get', '/fleet/violations')
      .query({ pageSize: 100 })
      .set('X-Active-Branch', w.A.branchId);
    expect(new Set(data<FleetViolationDto[]>(narrowed).map((row) => row.id))).toEqual(
      new Set([w.A.vehicleViolationId, w.A.driverViolationId, w.A.unknownViolationId]),
    );
  });
});

describe('a reader who is not organization-wide sees the «مجهول» fines of his cars only', () => {
  it('the branch reader: his branch’s «مجهول» fine — no statement, no named fine, nothing of B', async () => {
    expect(await listedIds('branch')).toEqual(new Set([w.A.unknownViolationId]));
    // Whatever he asks: the statements' half is empty, another branch's «الفرع» is empty.
    expect(await listedIds('branch', { kind: 'vehicle' })).toEqual(new Set());
    expect(await listedIds('branch', { branchIds: w.B.branchId })).toEqual(new Set());
    expect(await listedIds('branch', { kind: 'driver' })).toEqual(
      new Set([w.A.unknownViolationId]),
    );
  });

  it('a department grant is its whole branch (A6): B’s «مجهول» fine, not the carried named one', async () => {
    for (const actor of ['dept', 'deptRole'] as const) {
      expect(await listedIds(actor), actor).toEqual(new Set([w.B.unknownViolationId]));
    }
    // A branch role at home beside the copy: both branches' «مجهول» fines.
    expect(await listedIds('mixed')).toEqual(
      new Set([w.A.unknownViolationId, w.B.unknownViolationId]),
    );
  });

  it('`fleetViolation.nameDriver` alone opens the list, over that key’s reach', async () => {
    expect(await listedIds('nameOnly')).toEqual(new Set([w.A.unknownViolationId]));
  });

  it('a view at `own` scope reaches no branch, so the list is the nameDriver key’s', async () => {
    expect(await listedIds('ownView')).toEqual(new Set([w.A.unknownViolationId]));
    expect(await listedIds('ownView', { kind: 'vehicle' })).toEqual(new Set());
  });
});

describe('«حدد السائق» is marked only on the rows the naming route accepts (B1, B5)', () => {
  const marked = async (actor: Actor): Promise<Set<string>> =>
    new Set((await listed(actor)).filter((row) => row.canNameDriver).map((row) => row.id));

  it('an organization-wide namer: every «مجهول» fine on a car of a branch', async () => {
    expect(await marked('org')).toEqual(new Set([w.A.unknownViolationId, w.B.unknownViolationId]));
  });

  it('a full reader whose nameDriver is a branch: the whole ledger, marked on that branch only', async () => {
    const seen = await listedIds('headOffice');
    expect(seen.has(w.B.vehicleViolationId), 'the full ledger').toBe(true);
    expect(seen.has(w.B.unknownViolationId)).toBe(true);
    expect(await marked('headOffice')).toEqual(new Set([w.A.unknownViolationId]));
    // The route agrees: B's fine is outside his nameDriver reach.
    const res = await as(
      'headOffice',
      'get',
      `/fleet/violations/${w.B.unknownViolationId}/driver-choices`,
    );
    expect(res.status).toBe(404);
  });

  it('a narrow reader: the «مجهول» rows of his own list', async () => {
    expect(await marked('branch')).toEqual(new Set([w.A.unknownViolationId]));
    expect(await marked('ownView')).toEqual(new Set([w.A.unknownViolationId]));
    expect(await marked('dept')).toEqual(new Set([w.B.unknownViolationId]));
  });
});

// ── Every other route ────────────────────────────────────────────────────────────────────────────

describe('every other violations route is company-wide: 403 below organization scope', () => {
  const OTHER: { route: string; send: (actor: Actor) => Promise<request.Response> }[] = [
    {
      route: 'GET /fleet/violations/rollup',
      send: async (actor) => as(actor, 'get', '/fleet/violations/rollup').query({ year: 2026 }),
    },
    {
      route: 'POST /fleet/violations/vehicle',
      send: async (actor) =>
        as(actor, 'post', '/fleet/violations/vehicle', {
          vehicleId: w.A.vehicleId,
          year: 2026,
          violationTypeId: w.refs.companyViolationTypeId,
          count: 1,
          unitValue: 100,
        }),
    },
    {
      route: 'POST /fleet/violations/driver',
      send: async (actor) =>
        as(actor, 'post', '/fleet/violations/driver', {
          vehicleId: w.A.vehicleId,
          date: '2026-12-11',
          driverEmployeeId: null,
          violationTypeId: w.refs.driverViolationTypeId,
          amount: 10,
        }),
    },
    {
      route: 'POST /fleet/violations/driver/batch',
      send: async (actor) =>
        as(actor, 'post', '/fleet/violations/driver/batch', {
          vehicleId: w.A.vehicleId,
          rows: [
            {
              date: '2026-12-11',
              driverEmployeeId: w.A.employeeId,
              violationTypeId: w.refs.driverViolationTypeId,
              amount: 10,
            },
          ],
        }),
    },
    {
      route: 'PATCH /fleet/violations/move',
      send: async (actor) =>
        as(actor, 'patch', '/fleet/violations/move', {
          ids: [w.A.unknownViolationId],
          vehicleId: w.A.spareVehicleId,
          filedYear: 2026,
        }),
    },
    {
      route: 'PATCH /fleet/violations/collected',
      send: async (actor) =>
        as(actor, 'patch', '/fleet/violations/collected', {
          vehicleId: w.A.vehicleId,
          year: 2026,
          collected: true,
        }),
    },
    {
      route: 'PATCH /fleet/violations/:id/collected',
      send: async (actor) =>
        as(actor, 'patch', `/fleet/violations/${w.A.unknownViolationId}/collected`, {
          collected: true,
          version: await version(w.A.unknownViolationId),
        }),
    },
    {
      route: 'PUT /fleet/violations/grievance',
      send: async (actor) =>
        as(actor, 'put', '/fleet/violations/grievance', {
          vehicleId: w.A.vehicleId,
          year: 2026,
          totalBeforeGrievance: 500,
        }),
    },
    {
      route: 'PATCH /fleet/violations/:id',
      send: async (actor) =>
        as(actor, 'patch', `/fleet/violations/${w.A.unknownViolationId}`, {
          amount: 99,
          version: await version(w.A.unknownViolationId),
        }),
    },
    {
      route: 'DELETE /fleet/violations/:id',
      send: async (actor) => as(actor, 'delete', `/fleet/violations/${w.A.unknownViolationId}`),
    },
  ];

  it('lists the ten routes', () => {
    expect(OTHER).toHaveLength(10);
  });

  for (const c of OTHER) {
    it(c.route, async () => {
      const before = await rowsOf(FleetViolationModel);
      // Aimed at the branch's OWN «مجهول» fine and car: the scope refuses, not the reach.
      for (const actor of ['branch', 'dept', 'deptRole', 'mixed', 'nameOnly'] as const) {
        const res = await c.send(actor);
        expect(res.status, `${actor}: ${JSON.stringify(res.body).slice(0, 200)}`).toBe(403);
      }
      expect(await rowsOf(FleetViolationModel), 'nothing written').toEqual(before);
    });
  }
});

// ── «حدد السائق» ─────────────────────────────────────────────────────────────────────────────────

describe('the choices are the drivers of the fine’s car’s branch', () => {
  it('A’s fine offers A’s drivers; B’s fine B’s, the one in another department too (A6)', async () => {
    const choices = async (actor: Actor, id: string) => {
      const res = await as(actor, 'get', `/fleet/violations/${id}/driver-choices`);
      expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
      return data<FleetViolationDriverChoiceDto[]>(res);
    };
    const ofA = await choices('branch', w.A.unknownViolationId);
    expect(new Set(ofA.map((c) => c.employeeId))).toEqual(
      new Set([w.A.employeeId, w.A.bareEmployeeId]),
    );
    for (const choice of ofA) {
      expect(choice.fullNameAr).not.toBe('');
      expect(choice.code).not.toBe('');
      expect(choice.exited).toBe(false);
    }
    expect(await choices('nameOnly', w.A.unknownViolationId)).toEqual(ofA);
    // The head office asking about A's fine gets A's drivers too — never the company's.
    expect(await choices('org', w.A.unknownViolationId)).toEqual(ofA);
    const ofB = await choices('dept', w.B.unknownViolationId);
    expect(new Set(ofB.map((c) => c.employeeId))).toEqual(
      new Set([w.B.employeeId, w.B.bareEmployeeId]),
    );
  });

  it('404 outside the reach and on a company row, like a missing id', async () => {
    const choices = (actor: Actor, id: string) =>
      as(actor, 'get', `/fleet/violations/${id}/driver-choices`);
    const missing = await choices('branch', new Types.ObjectId().toString());
    expect(missing.status).toBe(404);
    for (const id of [w.B.unknownViolationId, w.A.vehicleViolationId, w.carriedFineId]) {
      const res = await choices('branch', id);
      expect(res.status, id).toBe(404);
      expect(failureOf(res)).toEqual(failureOf(missing));
    }
    expect((await choices('dept', w.A.unknownViolationId)).status).toBe(404);
  });
});

describe('naming the driver of a «مجهول» fine', () => {
  it('404 outside the branch, on a company row and on a missing id — and nothing written', async () => {
    const before = await rowsOf(FleetViolationModel);
    const missing = await name('branch', new Types.ObjectId().toString(), w.A.employeeId, 0);
    expect(missing.status).toBe(404);
    const refusals = [
      await name('branch', w.B.unknownViolationId, w.B.employeeId),
      await name('branch', w.A.vehicleViolationId, w.A.employeeId),
      await name('nameOnly', w.B.unknownViolationId, w.B.employeeId),
      await name('dept', w.A.unknownViolationId, w.A.employeeId),
    ];
    for (const res of refusals) {
      expect(res.status, JSON.stringify(res.body).slice(0, 200)).toBe(404);
      expect(failureOf(res)).toEqual(failureOf(missing));
    }
    expect(await rowsOf(FleetViolationModel)).toEqual(before);
  });

  it('400 DRIVER_OUTSIDE_BRANCH for a driver of another branch or no driver at all', async () => {
    const before = await rowsOf(FleetViolationModel);
    for (const driver of [w.B.employeeId, new Types.ObjectId().toString()]) {
      const res = await name('branch', w.A.unknownViolationId, driver);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        error: {
          code: ErrorCodes.VALIDATION_FAILED,
          details: [
            { field: 'body.driverEmployeeId', code: FLEET_VIOLATION_DRIVER_OUTSIDE_BRANCH },
          ],
        },
      });
    }
    expect(await rowsOf(FleetViolationModel)).toEqual(before);
  });

  it('names it once: stored, shown to him as his, audited under him', async () => {
    const id = w.A.unknownViolationId;
    const res = await name('branch', id, w.A.employeeId);
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
    const dto = data<FleetViolationDto>(res);
    expect(dto.driverEmployeeId).toBe(w.A.employeeId);
    expect(dto.driverNamedBy).toBe(ids.branch);
    expect(dto.driverNamedAt).not.toBeNull();
    expect(dto.namedByMe).toBe(true);
    expect(dto.namedDriver?.fullNameAr).toBeTruthy();

    const row = await stored(id);
    expect(String(row.driverEmployeeId)).toBe(w.A.employeeId);
    expect(String(row.driverNamedBy)).toBe(ids.branch);
    expect(row.driverNamedAt).toBeInstanceOf(Date);

    // Still on his list — the one he named — with the driver's name for a reader of no drivers.
    const mine = (await listed('branch')).find((r) => r.id === id);
    expect(mine?.namedByMe).toBe(true);
    expect(mine?.namedDriver).toEqual(dto.namedDriver);
    // The head office sees who named it; it is not "his".
    const theirs = (await listed('org')).find((r) => r.id === id);
    expect(theirs?.driverNamedBy).toBe(ids.branch);
    expect(theirs?.namedByMe).toBe(false);
    expect(theirs?.namedDriver).toBeNull();
    // Another namer of the same branch no longer sees it: it is not «مجهول», and not his.
    expect((await listedIds('nameOnly')).has(id)).toBe(false);

    const trail = () =>
      AuditLogModel.find({
        'entityRef.moduleId': 'fleet',
        'entityRef.entityType': 'violation',
        'entityRef.entityId': id,
        action: 'update',
      })
        .lean()
        .exec();
    await waitFor(async () => (await trail()).length > 0);
    const [entry] = await trail();
    expect(String(entry?.actor.userId)).toBe(ids.branch);
    expect(entry?.changes.map((change) => change.field)).toEqual(
      expect.arrayContaining(['driverEmployeeId', 'driverNamedBy', 'driverNamedAt']),
    );
  });

  it('409 once named — again, by anyone, or at an old version', async () => {
    const before = await rowsOf(FleetViolationModel);
    for (const res of [
      await name('branch', w.A.unknownViolationId, w.A.bareEmployeeId),
      await name('mixed', w.A.unknownViolationId, w.A.bareEmployeeId),
      // Named when it was filed: never «مجهول».
      await name('branch', w.A.driverViolationId, w.A.bareEmployeeId),
    ]) {
      expect(res.status, JSON.stringify(res.body).slice(0, 200)).toBe(409);
      expect((res.body as { error: { code: string } }).error.code).toBe(ErrorCodes.STALE_DOCUMENT);
    }
    expect(await rowsOf(FleetViolationModel)).toEqual(before);

    const fresh = await unknownFine(w.A.vehicleId);
    const stale = await name('branch', fresh, w.A.employeeId, (await version(fresh)) + 1);
    expect(stale.status).toBe(409);
    expect((await stored(fresh)).driverEmployeeId).toBeNull();
  });

  it('a fine another user named is not on his list', async () => {
    const id = await unknownFine(w.A.vehicleId);
    expect((await listedIds('branch')).has(id)).toBe(true);
    expect((await name('mixed', id, w.A.bareEmployeeId)).status).toBe(200);
    expect((await listedIds('branch')).has(id)).toBe(false);
    expect((await listedIds('mixed')).has(id)).toBe(true);
  });

  it('a department grant names its whole branch’s drivers (A6)', async () => {
    const id = await unknownFine(w.B.vehicleId);
    expect((await name('deptRole', id, w.A.employeeId)).status).toBe(400);
    // B's second driver sits in «التشغيل», not «الحركة»: still B's.
    const res = await name('dept', id, w.B.bareEmployeeId);
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
    expect(data<FleetViolationDto>(res).namedByMe).toBe(true);
  });

  it('a fine carried onto another branch’s statement is named by the branch it was committed in (A1)', async () => {
    const id = await unknownFine(w.B.vehicleId, 12);
    const moved = await w.asAdmin('patch', '/fleet/violations/move', {
      ids: [id],
      vehicleId: w.A.vehicleId,
      filedYear: 2026,
    });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect((await listedIds('branch')).has(id)).toBe(false);
    expect((await listedIds('dept')).has(id)).toBe(true);
    expect((await name('branch', id, w.A.employeeId)).status).toBe(404);
    expect((await name('dept', id, w.A.employeeId)).status).toBe(400);
    expect((await name('dept', id, w.B.employeeId)).status).toBe(200);
  });

  it('`fleetViolation.nameDriver` alone names, and sees it as his', async () => {
    const id = await unknownFine(w.A.vehicleId);
    const res = await name('nameOnly', id, w.A.employeeId);
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
    expect(String((await stored(id)).driverNamedBy)).toBe(ids.nameOnly);
    const mine = (await listed('nameOnly')).find((r) => r.id === id);
    expect(mine?.namedByMe).toBe(true);
    expect((await listedIds('branch')).has(id)).toBe(false);
  });

  it('an old-book fine and a collected fine can be named (B4)', async () => {
    const old = await unknownFine(w.A.vehicleId);
    await FleetViolationModel.updateOne(
      { _id: new Types.ObjectId(old) },
      { $set: { fromOldBook: true } },
    ).exec();
    expect((await listedIds('branch')).has(old)).toBe(true);
    expect((await name('branch', old, w.A.employeeId)).status).toBe(200);
    expect((await stored(old)).fromOldBook).toBe(true);

    const paid = await unknownFine(w.A.vehicleId);
    const ticked = await w.asAdmin('patch', `/fleet/violations/${paid}/collected`, {
      collected: true,
      version: await version(paid),
    });
    expect(ticked.status, JSON.stringify(ticked.body)).toBe(200);
    expect((await name('branch', paid, w.A.bareEmployeeId)).status).toBe(200);
    const row = await stored(paid);
    expect(row.collected).toBe(true);
    expect(String(row.driverEmployeeId)).toBe(w.A.bareEmployeeId);
  });
});

// ── The full edit ────────────────────────────────────────────────────────────────────────────────

describe('a full edit that changes the driver forgets who named it (B2)', () => {
  it('kept when the edit leaves the driver; cleared when it changes him or sets «مجهول»', async () => {
    const id = await unknownFine(w.A.vehicleId);
    expect((await name('branch', id, w.A.employeeId)).status).toBe(200);

    const amount = await w.asAdmin('patch', `/fleet/violations/${id}`, {
      amount: 11,
      version: await version(id),
    });
    expect(amount.status, JSON.stringify(amount.body)).toBe(200);
    expect(String((await stored(id)).driverNamedBy)).toBe(ids.branch);
    const same = await w.asAdmin('patch', `/fleet/violations/${id}`, {
      driverEmployeeId: w.A.employeeId,
      version: await version(id),
    });
    expect(same.status, JSON.stringify(same.body)).toBe(200);
    expect(String((await stored(id)).driverNamedBy)).toBe(ids.branch);

    const other = await w.asAdmin('patch', `/fleet/violations/${id}`, {
      driverEmployeeId: w.A.bareEmployeeId,
      version: await version(id),
    });
    expect(other.status, JSON.stringify(other.body)).toBe(200);
    expect(data<FleetViolationDto>(other).driverNamedBy).toBeNull();
    const row = await stored(id);
    expect(row.driverNamedBy).toBeNull();
    expect(row.driverNamedAt).toBeNull();
    // No longer his, not «مجهول»: off his list.
    expect((await listedIds('branch')).has(id)).toBe(false);

    // Back to «مجهول» by the head office: on the branch's list again, and namable again.
    const again = await unknownFine(w.A.vehicleId);
    expect((await name('branch', again, w.A.employeeId)).status).toBe(200);
    const cleared = await w.asAdmin('patch', `/fleet/violations/${again}`, {
      driverEmployeeId: null,
      version: await version(again),
    });
    expect(cleared.status, JSON.stringify(cleared.body)).toBe(200);
    expect((await stored(again)).driverNamedBy).toBeNull();
    expect((await listedIds('branch')).has(again)).toBe(true);
    expect((await name('branch', again, w.A.bareEmployeeId)).status).toBe(200);
  });
});
