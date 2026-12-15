// SEC-5 — the two gate logs, end to end (design §3.3, §3.4, §5.4).
//
// What is worth a running process here is the SHAPE the owner's two decisions rest on: one row
// opened and closed, never two that something pairs up afterwards. Both of his answers of
// 2026-11-30 are only true if that holds:
//
//   · «من بالداخل الآن» is the OPEN visits. Not a flag, not a count somebody maintains — so a
//     visitor who was logged out cannot still be inside, by construction;
//   · «تحت الإصلاح» is the OPEN movements whose exit reason was `repair` (§9 Q5). No state for
//     anybody to forget, and no way for a machine to read as under repair while the log says it
//     never left. The test for that walks a machine out and back and watches the figure move on
//     its own.
//
// And the things a gate book has to refuse, because a guard at two in the morning will try them:
// closing a visit twice, a visitor leaving before they arrived, an exit with no reason, and
// returning a machine that never went out.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { type SecurityEquipmentMovementDto, type SecurityVisitorVisitDto } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { branchService, departmentService } from '../../src/platform/organization';
import {
  EmployeeModel,
  type EmployeeDoc,
} from '../../src/modules/hr/employee-management/employees/employee.model';
import {
  SecurityVisitorVisitModel,
  sweepExpiredVisitorVisits,
} from '../../src/modules/security/gate-log';
import { authService } from '../../src/platform/auth';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';

const PASSWORD = 'Str0ng#Pass!';
const ACTOR = new Types.ObjectId().toString();

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
/** Every gate-log key, company-wide. */
let token: string;
/** The same keys, over the other branch only. */
let elsewhereToken: string;
/** Reads but never writes. */
let readerToken: string;
let BRANCH = new Types.ObjectId();
let OTHER = new Types.ObjectId();
let DEPARTMENT = new Types.ObjectId();
const GUARD = new Types.ObjectId();

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const meta = <T>(res: request.Response): { data: T; meta: unknown } => res.body as never;
const auth = (bearer: string): [string, string] => ['Authorization', `Bearer ${bearer}`];

const employee = (id: Types.ObjectId, number: string, nameAr: string) => ({
  _id: id,
  employeeNumber: number,
  code: `01000${number}`,
  status: 'active',
  personal: {
    fullNameAr: nameAr,
    searchName: nameAr,
    nationality: 'Egyptian',
    nationalId: `2900411123456${number.slice(-1)}`,
    contact: { primaryPhone: '01000000000', email: null },
  },
  employment: {
    jobTitleId: new Types.ObjectId(),
    departmentId: DEPARTMENT,
    sectionId: null,
    branchId: BRANCH,
    startDate: new Date('2024-01-01T00:00:00.000Z'),
    salary: null,
    employmentType: 'fullTime',
    probationMonths: 3,
  },
  officer: null,
  branchId: BRANCH,
  departmentId: DEPARTMENT,
  sectionId: null,
  userId: null,
  exit: null,
  hiredAt: new Date('2024-01-01T00:00:00.000Z'),
  employmentPeriods: [
    { hiredAt: new Date('2024-01-01T00:00:00.000Z'), exitedAt: null, exitType: null },
  ],
});

const clerk = async (
  email: string,
  keys: string[],
  scope: 'organization' | 'branch' = 'organization',
  homeBranch: Types.ObjectId | null = null,
): Promise<string> => {
  const role = await rbacService.createRole(
    { name: { en: email, ar: email }, permissionKeys: keys },
    ACTOR,
  );
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'ع', en: 'O' },
      lastName: { ar: 'ع', en: 'P' },
      locale: 'en',
      organization: {
        branchId: homeBranch === null ? null : String(homeBranch),
        departmentId: null,
        sectionId: null,
        jobTitleId: null,
      },
    },
    null,
  );
  const userId = String(user._id);
  await userService.setPassword(userId, PASSWORD, 'passwordReset');
  await userService.forceActivate(userId);
  await rbacService.ensureAssignment(userId, String(role._id), scope);
  return authService.signAccessToken(userId, new Types.ObjectId().toString(), 0);
};

const visits = (bearer: string, query: Record<string, unknown> = {}) =>
  request(app)
    .get('/api/v1/security/visitor-visits')
    .query({ page: 1, pageSize: 50, ...query })
    .set(...auth(bearer));

const openVisit = (bearer: string, body: object) =>
  request(app)
    .post('/api/v1/security/visitor-visits')
    .set(...auth(bearer))
    .send(body);

const exitVisit = (bearer: string, id: string, body: object) =>
  request(app)
    .post(`/api/v1/security/visitor-visits/${id}/exit`)
    .set(...auth(bearer))
    .send(body);

const movements = (bearer: string, query: Record<string, unknown> = {}) =>
  request(app)
    .get('/api/v1/security/equipment-movements')
    .query({ page: 1, pageSize: 50, ...query })
    .set(...auth(bearer));

const openMovement = (bearer: string, body: object) =>
  request(app)
    .post('/api/v1/security/equipment-movements')
    .set(...auth(bearer))
    .send(body);

const returnMovement = (bearer: string, id: string, body: object) =>
  request(app)
    .post(`/api/v1/security/equipment-movements/${id}/return`)
    .set(...auth(bearer))
    .send(body);

beforeAll(async () => {
  let uri = process.env['MONGO_TEST_URI'];
  if (uri === undefined) {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    uri = replSet.getUri();
  }
  await bootPlatform({ mongoUri: uri, modules: moduleManifests });
  app = buildApp();

  BRANCH = (
    await branchService.create(
      { code: 'GAT', name: { ar: 'فرع المهندسين', en: 'Mohandessin' } },
      ACTOR,
    )
  )._id as Types.ObjectId;
  OTHER = (
    await branchService.create({ code: 'GAT2', name: { ar: 'فرع أكتوبر', en: 'October' } }, ACTOR)
  )._id as Types.ObjectId;
  DEPARTMENT = (
    await departmentService.create(
      { code: 'GAT-SEC', name: { ar: 'الأمن', en: 'Security' }, branchId: String(BRANCH) },
      ACTOR,
    )
  )._id as Types.ObjectId;
  await EmployeeModel.create([employee(GUARD, '0061', 'محمود محمد محمود')] as Partial<EmployeeDoc>[]);

  const all = [
    'visitorVisit.view',
    'visitorVisit.create',
    'visitorVisit.edit',
    'equipmentMovement.view',
    'equipmentMovement.create',
    'equipmentMovement.edit',
  ];
  token = await clerk('gate-all@ecms.local', all);
  elsewhereToken = await clerk('gate-other@ecms.local', all, 'branch', OTHER);
  readerToken = await clerk('gate-reader@ecms.local', [
    'visitorVisit.view',
    'equipmentMovement.view',
  ]);
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('«حركة الزوار» — one row, opened and closed (§5.4)', () => {
  it('opens a visit with a serial, today’s Cairo day and the guard who wrote it', async () => {
    const res = await openVisit(token, {
      visitorName: 'زائر من البنك الأهلي',
      reason: 'تسليم مستندات',
      departmentId: String(DEPARTMENT),
      cardHeld: true,
      guardEmployeeId: GUARD.toString(),
      branchId: String(BRANCH),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const visit = data<SecurityVisitorVisitDto>(res);
    expect(visit.serial).toBeGreaterThan(0);
    expect(visit.visitDate).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
    expect(visit.exitedAt).toBeNull();
    expect(visit.cardHeld).toBe(true);
    // The names are resolved for reading, not stored — and the code the gate book prints beside
    // the name comes from the same read, because a name is not an identity.
    expect(visit.guardName).toBe('محمود محمد محمود');
    expect(visit.guardCode).toBe('010000061');
    expect(visit.departmentName).toBe('الأمن');
  });

  it('numbers each branch’s book on its own', async () => {
    const first = data<SecurityVisitorVisitDto>(
      await openVisit(token, { visitorName: 'زائر أ', branchId: String(BRANCH) }),
    );
    const other = data<SecurityVisitorVisitDto>(
      await openVisit(token, { visitorName: 'زائر ب', branchId: String(OTHER) }),
    );
    // A new branch's book starts again rather than continuing the first one's numbering.
    expect(other.serial).toBeLessThan(first.serial);
  });

  it('answers «من بالداخل الآن» — the open rows, and nothing closed', async () => {
    const inside = meta<SecurityVisitorVisitDto[]>(await visits(token, { inside: true })).data;
    expect(inside.length).toBeGreaterThan(0);
    expect(inside.every((row) => row.exitedAt === null)).toBe(true);
  });

  it('closes the SAME row on the way out, and the visitor stops being inside', async () => {
    const opened = data<SecurityVisitorVisitDto>(
      await openVisit(token, { visitorName: 'زائر يخرج', branchId: String(BRANCH) }),
    );
    const closed = await exitVisit(token, opened.id, {
      cardHeld: false,
      version: opened.version,
    });
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    const after = data<SecurityVisitorVisitDto>(closed);
    expect(after.id).toBe(opened.id);
    expect(after.exitedAt).not.toBeNull();
    // The card came back, which is what «البطاقات المحتجزة» is about.
    expect(after.cardHeld).toBe(false);
    const inside = meta<SecurityVisitorVisitDto[]>(await visits(token, { inside: true })).data;
    expect(inside.map((row) => row.id)).not.toContain(opened.id);
  });

  it('refuses to close one twice — the first exit time is not overwritten', async () => {
    const opened = data<SecurityVisitorVisitDto>(
      await openVisit(token, { visitorName: 'زائر مرتين', branchId: String(BRANCH) }),
    );
    const first = await exitVisit(token, opened.id, { version: opened.version });
    expect(first.status).toBe(200);
    const again = await exitVisit(token, opened.id, {
      version: data<SecurityVisitorVisitDto>(first).version,
    });
    expect(again.status, JSON.stringify(again.body)).toBe(422);
  });

  it('refuses a visitor leaving before they arrived', async () => {
    const opened = data<SecurityVisitorVisitDto>(
      await openVisit(token, {
        visitorName: 'زائر بتوقيت خاطئ',
        enteredAt: '2026-11-30T12:00:00.000Z',
        branchId: String(BRANCH),
      }),
    );
    const res = await exitVisit(token, opened.id, {
      exitedAt: '2026-11-30T09:00:00.000Z',
      version: opened.version,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(422);
  });

  it('lists «البطاقات المحتجزة» — whose card has not come back', async () => {
    const held = meta<SecurityVisitorVisitDto[]>(await visits(token, { cardHeld: true })).data;
    expect(held.length).toBeGreaterThan(0);
    expect(held.every((row) => row.cardHeld)).toBe(true);
  });

  it('refuses a writer whose grant does not reach the branch', async () => {
    const res = await openVisit(elsewhereToken, {
      visitorName: 'زائر فرع آخر',
      branchId: String(BRANCH),
    });
    expect(res.status).toBe(403);
  });

  it('refuses a reader who may only read', async () => {
    const res = await openVisit(readerToken, { visitorName: 'زائر', branchId: String(BRANCH) });
    expect(res.status).toBe(403);
  });

  // 2026-12 DB review (DB-8): `search` went to `$regex` as a pattern.
  it('searches a visitor’s name as typed — a bracket, a star or a dot is a character', async () => {
    for (const visitorName of [
      'زائر (مقاول) ١',
      'زائر مقاول ٢',
      'SYN Visitor.One',
      'SYN VisitorXOne',
    ]) {
      const res = await openVisit(token, { visitorName, branchId: String(BRANCH) });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
    }
    const found = async (search: string): Promise<string[]> => {
      const res = await visits(token, { search });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return meta<SecurityVisitorVisitDto[]>(res)
        .data.map((v) => v.visitorName)
        .sort();
    };
    expect(await found('(مقاول')).toEqual(['زائر (مقاول) ١']); // was 500
    expect(await found('[')).toEqual([]); // was 500
    expect(await found('*')).toEqual([]); // was 500
    expect(await found('.*')).toEqual([]); // was every visit
    expect(await found('visitor.one')).toEqual(['SYN Visitor.One']); // was both
    expect(await found('(مقاول) 1')).toEqual(['زائر (مقاول) ١']); // a digit in any set
  });
});

describe('«حركة الأجهزة» — «تحت الإصلاح» is a query, not a state (§9 Q5)', () => {
  it('refuses an exit with no reason — the one report reads that field', async () => {
    const res = await openMovement(token, {
      equipmentName: 'ماكينة عد نقود',
      direction: 'out',
      branchId: String(BRANCH),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(400);
    expect(JSON.stringify(res.body)).toContain('exitReason');
  });

  it('refuses an exit reason on an ARRIVAL — the list is the vocabulary of leaving', async () => {
    const res = await openMovement(token, {
      equipmentName: 'ماكينة عد نقود',
      direction: 'in',
      exitReason: 'repair',
      branchId: String(BRANCH),
    });
    expect(res.status).toBe(400);
  });

  it('shows a machine under repair the moment it leaves, and stops the moment it is back', async () => {
    const before = meta<SecurityEquipmentMovementDto[]>(
      await movements(token, { out: true, exitReason: 'repair' }),
    ).data.length;

    const out = data<SecurityEquipmentMovementDto>(
      await openMovement(token, {
        equipmentName: 'ماكينة عد نقود رقم ٤',
        direction: 'out',
        exitReason: 'repair',
        reason: 'عطل في وحدة التغذية',
        authorizedBy: GUARD.toString(),
        responsibleEmployeeId: GUARD.toString(),
        branchId: String(BRANCH),
      }),
    );
    expect(out.returnedAt).toBeNull();
    expect(out.authorizedByName).toBe('محمود محمد محمود');
    expect(out.authorizedByCode).toBe('010000061');
    // Nobody was named as the guard on this movement, so there is no code to print either.
    expect(out.guardCode).toBeNull();

    // «تحت الإصلاح» moved on its own — nobody set a status.
    const underRepair = meta<SecurityEquipmentMovementDto[]>(
      await movements(token, { out: true, exitReason: 'repair' }),
    ).data;
    expect(underRepair.length).toBe(before + 1);
    expect(underRepair.map((row) => row.id)).toContain(out.id);

    const back = await returnMovement(token, out.id, { version: out.version });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(data<SecurityEquipmentMovementDto>(back).returnedAt).not.toBeNull();

    // And moved back, on the same row. There is no state anybody could have forgotten.
    const after = meta<SecurityEquipmentMovementDto[]>(
      await movements(token, { out: true, exitReason: 'repair' }),
    ).data;
    expect(after.length).toBe(before);
    expect(after.map((row) => row.id)).not.toContain(out.id);
  });

  it('keeps a transfer out of «تحت الإصلاح», though it is just as much out', async () => {
    const out = data<SecurityEquipmentMovementDto>(
      await openMovement(token, {
        equipmentName: 'جهاز كشف العملات',
        direction: 'out',
        exitReason: 'transfer',
        branchId: String(BRANCH),
      }),
    );
    const repair = meta<SecurityEquipmentMovementDto[]>(
      await movements(token, { out: true, exitReason: 'repair' }),
    ).data;
    expect(repair.map((row) => row.id)).not.toContain(out.id);
    const allOut = meta<SecurityEquipmentMovementDto[]>(await movements(token, { out: true })).data;
    expect(allOut.map((row) => row.id)).toContain(out.id);
  });

  it('refuses to return a machine that never went out', async () => {
    const arrival = data<SecurityEquipmentMovementDto>(
      await openMovement(token, {
        equipmentName: 'جهاز جديد',
        direction: 'in',
        reason: 'توريد',
        branchId: String(BRANCH),
      }),
    );
    const res = await returnMovement(token, arrival.id, { version: arrival.version });
    expect(res.status, JSON.stringify(res.body)).toBe(422);
  });

  it('refuses to return one twice', async () => {
    const out = data<SecurityEquipmentMovementDto>(
      await openMovement(token, {
        equipmentName: 'ماكينة تعود مرتين',
        direction: 'out',
        exitReason: 'repair',
        branchId: String(BRANCH),
      }),
    );
    const first = await returnMovement(token, out.id, { version: out.version });
    expect(first.status).toBe(200);
    const again = await returnMovement(token, out.id, {
      version: data<SecurityEquipmentMovementDto>(first).version,
    });
    expect(again.status).toBe(422);
  });

  // 2026-12 DB review (DB-8): `search` went to `$regex` as a pattern.
  it('searches the equipment’s name as typed, and a digit in any set', async () => {
    for (const equipmentName of ['شاشة (عرض) ٢٤ بوصة', 'شاشة عرض 24 بوصة']) {
      const res = await openMovement(token, {
        equipmentName,
        direction: 'in',
        reason: 'توريد',
        branchId: String(BRANCH),
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
    }
    const found = async (search: string): Promise<string[]> => {
      const res = await movements(token, { search });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return meta<SecurityEquipmentMovementDto[]>(res)
        .data.map((m) => m.equipmentName)
        .sort();
    };
    expect(await found('(عرض')).toEqual(['شاشة (عرض) ٢٤ بوصة']); // was 500
    expect(await found('[')).toEqual([]); // was 500
    expect(await found('*')).toEqual([]); // was 500
    expect(await found('.*')).toEqual([]); // was every movement
    // «24» finds «٢٤» as well as itself.
    expect(await found('24 بوصة')).toEqual(['شاشة (عرض) ٢٤ بوصة', 'شاشة عرض 24 بوصة']);
  });
});

describe('the visitor log’s year (§9 Q7)', () => {
  it('sweeps a visit older than a year and leaves the rest readable', async () => {
    const old = data<SecurityVisitorVisitDto>(
      await openVisit(token, { visitorName: 'زائر قديم', branchId: String(BRANCH) }),
    );
    // Age it past the cutoff, the way a year would.
    await SecurityVisitorVisitModel.updateOne(
      { _id: new Types.ObjectId(old.id) },
      { $set: { enteredAt: new Date('2024-01-01T00:00:00.000Z') } },
    ).exec();

    const { deleted } = await sweepExpiredVisitorVisits();
    expect(deleted).toBeGreaterThan(0);

    // Gone from every read, by id and by list.
    const one = await request(app)
      .get(`/api/v1/security/visitor-visits/${old.id}`)
      .set(...auth(token));
    expect(one.status).toBe(404);
    const page = meta<SecurityVisitorVisitDto[]>(await visits(token)).data;
    expect(page.map((row) => row.id)).not.toContain(old.id);
    // And the rest of the book is still there.
    expect(page.length).toBeGreaterThan(0);
  });

  it('is idempotent — a second run finds nothing to do', async () => {
    const { deleted } = await sweepExpiredVisitorVisits();
    expect(deleted).toBe(0);
  });

  it('does NOT sweep the equipment log — a machine out for a year is still out', async () => {
    const out = data<SecurityEquipmentMovementDto>(
      await openMovement(token, {
        equipmentName: 'ماكينة غائبة منذ سنتين',
        direction: 'out',
        exitReason: 'repair',
        branchId: String(BRANCH),
      }),
    );
    await sweepExpiredVisitorVisits();
    const still = meta<SecurityEquipmentMovementDto[]>(
      await movements(token, { out: true, exitReason: 'repair' }),
    ).data;
    expect(still.map((row) => row.id)).toContain(out.id);
  });
});
