// «القادة والأخصائيون» — docs/12-planning/atm-crew-board.md §9, §12.4 (cases 20–21), over real HTTP,
// real RBAC and a real HR roster:
//   · B3 «وعاوز شاشة اقدر احدد برضو هو اخصائى ولا قائد» — every ATM person of the branch with «قائد»
//     or «أخصائي»; a press saves at once, audited; nobody outside the branch's crew is set; the branch
//     is checked on the server; a role change edits no saved crew row;
//   · R-5 — the people are the leader list's: the departments ticked on the existing card «موظفو
//     الصراف الآلي — قائمة القائد» (`atm.maintenanceLeaderDepartmentIds`), or none ticked the
//     departments named for ATM; the card and the leader pickers answer as they always did;
//   · §27 «عاوز اضيف بعد الاسم nice name اقدر اعمل سيرش به … فى الatm كله» — the nickname, saved by the
//     role's rules and answered by every list the ATM screens search a person in.
//
// Synthetic data only: invented branches, departments, people and vans. This file boots its own
// database.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  ErrorCodes,
  SettingKeys,
  addDaysYmd,
  branchTopicRoom,
  cairoYmd,
  platformPermissions,
  type AtmCrewBoardDto,
  type AtmCrewRolePersonDto,
  type AtmCrewRolesDto,
  type AtmLeaderDepartmentsDto,
  type AtmLeaderOptionDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { atmPermissions } from '../../src/modules/atm/atm.module';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { emitToRoom } from '../../src/infrastructure/realtime/socket-server';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { AtmCrewAssignmentModel } from '../../src/modules/atm/crew/crew-assignment.model';
import { AtmCrewNicknameModel } from '../../src/modules/atm/crew-roles/crew-nickname.model';
import { atmCrewNicknameRepository } from '../../src/modules/atm/crew-roles/crew-nickname.repository';
import { AtmCrewRoleModel } from '../../src/modules/atm/crew-roles/crew-role.model';
import { type AuthContext } from '../../src/shared/types';

// The publisher's ONE output seam is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId = '';
let adminToken = '';
const DAY = addDaysYmd(cairoYmd(new Date()), 30);

let A = '';
let B = '';
let atmDeptA = '';
let atmDeptB = '';
let techDeptA = '';
let jobTitleId = '';
let atmA1 = '';
let atmA2 = '';
let atmB1 = '';
let techA1 = '';
const token = { org: '', aPlanner: '', aViewer: '', viewOrgPlanB: '' };

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-atm-crew-roles-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const errorOf = (res: request.Response) =>
  (
    res.body as {
      error: { code: string; details?: { field?: string; code: string; message: string }[] };
    }
  ).error;

const mkUser = async (email: string, branchId: string | null = null): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
  await userService.forceActivate(String(user._id));
  return String(user._id);
};

const login = async (email: string): Promise<string> => {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<{ accessToken: string }>(res).accessToken;
};

const role = async (name: string, permissionKeys: string[]): Promise<string> =>
  String(
    (await rbacService.createRole({ name: { en: name, ar: name }, permissionKeys }, adminId))._id,
  );

const call = (
  method: 'get' | 'post' | 'put',
  path: string,
  as: string,
  body?: object,
): request.Test => {
  const req = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${as}`);
  return body === undefined ? req : req.send(body);
};
const post = async (path: string, body: object): Promise<string> => {
  const res = await call('post', path, adminToken, body);
  expect(res.status, `${path} ${JSON.stringify(res.body)}`).toBe(201);
  return data<{ id: string }>(res).id;
};

let nid = 0;
const mkEmployee = async (
  fullNameAr: string,
  branchId: string,
  departmentId: string,
  titleId: string = jobTitleId,
) => {
  nid += 1;
  const res = await call('post', '/hr/employees/direct', adminToken, {
    personal: {
      identity: {
        fullNameAr,
        nationalId: `290010101${String(70_000 + nid).padStart(5, '0')}`,
        nationality: 'Egyptian',
      },
      contact: { primaryPhone: `012${String(65_000_000 + nid).padStart(8, '0')}` },
      experience: [],
      drivingLicenses: [],
      certifications: [],
      references: [],
    },
    employment: {
      jobTitleId: titleId,
      departmentId,
      branchId,
      employmentType: 'fullTime',
      probationMonths: 0,
      startDate: '2026-07-01T00:00:00.000Z',
    },
    entryStatus: 'active',
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<{ id: string }>(res).id;
};

const roles = async (branchId: string, as = token.org): Promise<AtmCrewRolesDto> => {
  const res = await call('get', `/atm/crew-roles?branchId=${branchId}`, as);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AtmCrewRolesDto>(res);
};
const setRole = (employeeId: string, body: object, as = token.org) =>
  call('put', `/atm/crew-roles/${employeeId}`, as, body);
const setNickname = (employeeId: string, body: object, as = token.org) =>
  call('put', `/atm/crew-roles/${employeeId}/nickname`, as, body);
const board = async (branchId: string): Promise<AtmCrewBoardDto> => {
  const res = await call('get', `/atm/crew-board?date=${DAY}&branchId=${branchId}`, token.org);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AtmCrewBoardDto>(res);
};
const putLeaderDepartments = async (departmentIds: string[]) => {
  const res = await call('put', '/atm/leaders/departments', adminToken, { departmentIds });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AtmLeaderDepartmentsDto>(res);
};
const putCrewTitles = async (jobTitleIds: string[]) => {
  const res = await call('put', '/atm/crew-job-titles', adminToken, { jobTitleIds });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};
const leaderOptions = async (): Promise<AtmLeaderOptionDto[]> => {
  const res = await call('get', '/atm/leaders/options', adminToken);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AtmLeaderOptionDto[]>(res);
};
const roleAudits = async (
  entityId: string,
  count: number,
  entityType: 'crewRole' | 'crewNickname' = 'crewRole',
) => {
  const deadline = Date.now() + 3000;
  for (;;) {
    const entries = await AuditLogModel.find({
      'entityRef.moduleId': 'atm',
      'entityRef.entityType': entityType,
      'entityRef.entityId': entityId,
    })
      .sort({ at: 1 })
      .lean()
      .exec();
    if (entries.length >= count || Date.now() > deadline) return entries;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};
const ids = (list: { employeeId: string }[]) => list.map((p) => p.employeeId).sort();

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions, ...atmPermissions].map((p) => p.key),
  );
  adminId = await mkUser('atm-cr-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  const ctx: AuthContext = {
    userId: adminId,
    sessionId: 'seed',
    branchId: null,
    departmentId: null,
    sectionId: null,
    locale: 'en',
    permissions: { 'setting.edit': 'organization' },
    permissionVersion: 1,
    isPrivileged: true,
  };
  await settingsService.set(ctx, {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login('atm-cr-admin@ecms.local');

  A = await post('/platform/branches', {
    code: '86',
    name: { ar: 'فرع أدوار أ', en: 'SYN Roles A' },
  });
  B = await post('/platform/branches', {
    code: '87',
    name: { ar: 'فرع أدوار ب', en: 'SYN Roles B' },
  });
  atmDeptA = await post('/platform/departments', {
    code: 'CR-ATM-A',
    name: { ar: 'الصراف الآلي', en: 'ATM' },
    branchId: A,
  });
  atmDeptB = await post('/platform/departments', {
    code: 'CR-ATM-B',
    name: { ar: 'الصراف الآلي', en: 'ATM' },
    branchId: B,
  });
  techDeptA = await post('/platform/departments', {
    code: 'CR-TECH-A',
    name: { ar: 'فنيو الصيانة التجريبيون', en: 'SYN Technicians' },
    branchId: A,
  });
  jobTitleId = await post('/platform/job-titles', {
    code: 'CR-TECH',
    name: { ar: 'فني تجريبي', en: 'SYN Technician' },
    jobGrade: 'G1',
  });
  atmA1 = await mkEmployee('حازم تجريبي', A, atmDeptA);
  atmA2 = await mkEmployee('رامي تجريبي', A, atmDeptA);
  atmB1 = await mkEmployee('ماهر تجريبي', B, atmDeptB);
  techA1 = await mkEmployee('وائل تجريبي', A, techDeptA);

  const both = ['atmCrew.view', 'atmCrew.plan'];
  const orgId = await mkUser('atm-cr-org@ecms.local');
  await rbacService.ensureAssignment(orgId, await role('CR org planner', both), 'organization');
  token.org = await login('atm-cr-org@ecms.local');
  const aId = await mkUser('atm-cr-a@ecms.local', A);
  await rbacService.ensureAssignment(aId, await role('CR A planner', both), 'branch');
  token.aPlanner = await login('atm-cr-a@ecms.local');
  const viewerId = await mkUser('atm-cr-viewer@ecms.local', A);
  await rbacService.ensureAssignment(viewerId, await role('CR viewer', ['atmCrew.view']), 'branch');
  token.aViewer = await login('atm-cr-viewer@ecms.local');
  const mixedId = await mkUser('atm-cr-mixed@ecms.local', B);
  await rbacService.ensureAssignment(
    mixedId,
    await role('CR org viewer', ['atmCrew.view']),
    'organization',
  );
  await rbacService.ensureAssignment(
    mixedId,
    await role('CR B planner', ['atmCrew.plan']),
    'branch',
  );
  token.viewOrgPlanB = await login('atm-cr-mixed@ecms.local');
}, 300_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('«القادة والأخصائيون» (B3, D9)', () => {
  it('20 — lists the branch’s crew with roles; a press sets one, audited; the branch is the server’s', async () => {
    const listed = await roles(A);
    expect(listed.branch).toEqual({ id: A, name: { ar: 'فرع أدوار أ', en: 'SYN Roles A' } });
    expect(listed.canPlan).toBe(true);
    expect(listed.peopleSource).toBe('byName');
    expect(ids(listed.people)).toEqual([atmA1, atmA2].sort());
    expect(listed.people.every((p) => p.role === 'specialist' && !p.roleRecorded)).toBe(true);
    expect((await roles(A, token.aViewer)).canPlan).toBe(false);

    // A saved row seats atmA1 as a specialist; his role change must not touch it. Written straight
    // in: since §20 the board's save newly seats nobody whose role is not recorded, and he is held
    // before any role is set.
    await AtmCrewAssignmentModel.create({
      branchId: new Types.ObjectId(A),
      date: DAY,
      vehicleId: null,
      shift: 'morning',
      plannedTime: '07:00',
      specialist1EmployeeId: new Types.ObjectId(atmA1),
    });
    const [rowBefore] = await AtmCrewAssignmentModel.find({ date: DAY, isDeleted: false })
      .lean()
      .exec();

    const set = await setRole(atmA1, { branchId: A, role: 'leader' }, token.aPlanner);
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect(data<AtmCrewRolePersonDto>(set)).toMatchObject({
      employeeId: atmA1,
      fullNameAr: 'حازم تجريبي',
      role: 'leader',
      roleRecorded: true,
      jobTitle: { id: jobTitleId, name: { ar: 'فني تجريبي', en: 'SYN Technician' } },
    });
    const stored = await AtmCrewRoleModel.findOne({ employeeId: new Types.ObjectId(atmA1) })
      .lean()
      .exec();
    expect(stored).toMatchObject({ role: 'leader' });
    expect(String(stored?.branchId)).toBe(A);
    const back = await setRole(atmA1, { branchId: A, role: 'specialist' });
    expect(back.status).toBe(200);
    // Upserted: one row per person, its changes audited.
    expect(await AtmCrewRoleModel.countDocuments({ employeeId: new Types.ObjectId(atmA1) })).toBe(
      1,
    );
    const audits = await roleAudits(String(stored?._id), 2);
    expect(audits.map((a) => a.action)).toEqual(['create', 'update']);
    expect(audits[0]?.changes).toEqual(
      expect.arrayContaining([
        { field: 'employeeId', old: null, new: atmA1 },
        { field: 'role', old: null, new: 'leader' },
      ]),
    );
    expect(audits[1]?.changes).toEqual([{ field: 'role', old: 'leader', new: 'specialist' }]);
    expect((await roles(A)).people.find((p) => p.employeeId === atmA1)).toMatchObject({
      role: 'specialist',
      roleRecorded: true,
    });

    // The saved crew row is not touched by the role changes.
    const [rowAfter] = await AtmCrewAssignmentModel.find({ date: DAY, isDeleted: false })
      .lean()
      .exec();
    expect(rowAfter?.__v).toBe(rowBefore?.__v);
    expect(String(rowAfter?.specialist1EmployeeId)).toBe(atmA1);

    // Not of A's crew: B's person, and somebody of another department.
    for (const outsider of [atmB1, techA1]) {
      const res = await setRole(outsider, { branchId: A, role: 'leader' });
      expect(res.status).toBe(422);
      expect(errorOf(res).code).toBe(ErrorCodes.ATM_CREW_PERSON_REFUSED);
      expect(errorOf(res).details).toEqual([
        { field: 'params.employeeId', code: 'NOT_CREW', message: outsider },
      ]);
    }
    // B is not A's planner's to name; a viewer sets nothing.
    const outOfReach = await setRole(atmB1, { branchId: B, role: 'leader' }, token.aPlanner);
    expect(outOfReach.status).toBe(400);
    expect(errorOf(outOfReach).details).toEqual([
      expect.objectContaining({ field: 'body.branchId', code: 'OUT_OF_REACH' }),
    ]);
    expect((await setRole(atmA2, { branchId: A, role: 'leader' }, token.aViewer)).status).toBe(403);
    // Reads A, plans B only: A's roles are not his to set (the write rule on the body's branch).
    expect((await roles(A, token.viewOrgPlanB)).canPlan).toBe(false);
    expect((await setRole(atmA2, { branchId: A, role: 'leader' }, token.viewOrgPlanB)).status).toBe(
      403,
    );
    expect((await setRole(atmB1, { branchId: B, role: 'leader' }, token.viewOrgPlanB)).status).toBe(
      200,
    );
    expect((await setRole(atmB1, { branchId: B, role: 'specialist' })).status).toBe(200);
    expect((await call('get', `/atm/crew-roles?branchId=${B}`, token.aPlanner)).status).toBe(400);
  });

  it('21 — the leader list is the crew list: the card’s ticks choose both, the card answers as before', async () => {
    // None ticked: the departments named for ATM.
    const byName = await call('get', '/atm/leaders/departments', adminToken);
    expect(byName.status).toBe(200);
    expect(data<AtmLeaderDepartmentsDto>(byName)).toMatchObject({
      configuredIds: [],
      source: 'byName',
      employees: 3,
    });
    expect(ids(await leaderOptions())).toEqual([atmA1, atmA2, atmB1].sort());

    // A department ticked on the existing card: its people are the roles screen's and the board's.
    const card = await putLeaderDepartments([techDeptA]);
    expect(card).toMatchObject({ configuredIds: [techDeptA], source: 'configured', employees: 1 });
    expect(card.departments.find((d) => d.id === techDeptA)?.selected).toBe(true);
    expect(card.departments.find((d) => d.id === atmDeptA)?.selected).toBe(false);
    expect(ids(await leaderOptions())).toEqual([techA1]);
    const configured = await roles(A);
    expect(configured.peopleSource).toBe('configured');
    expect(ids(configured.people)).toEqual([techA1]);
    expect(ids((await board(A)).people.filter((p) => p.inCrew))).toEqual([techA1]);
    // A's tick is A's copy only: B has nobody now.
    expect((await roles(B)).people).toEqual([]);
    const set = await setRole(techA1, { branchId: A, role: 'leader' });
    expect(set.status).toBe(200);
    // Somebody no longer of the list is no longer set.
    expect((await setRole(atmA2, { branchId: A, role: 'leader' })).status).toBe(422);

    // `[]` returns both to the name rule.
    const reset = await putLeaderDepartments([]);
    expect(reset).toMatchObject({ configuredIds: [], source: 'byName', employees: 3 });
    expect(ids((await roles(A)).people)).toEqual([atmA1, atmA2].sort());
    expect(ids((await board(A)).people.filter((p) => p.inCrew))).toEqual([atmA1, atmA2].sort());
    expect(ids(await leaderOptions())).toEqual([atmA1, atmA2, atmB1].sort());
    // The pickers' order is unchanged: Arabic alphabetical, then code.
    expect((await leaderOptions()).map((o) => o.name)).toEqual([
      'حازم تجريبي',
      'رامي تجريبي',
      'ماهر تجريبي',
    ]);
  });
  // §21 (RT-4, RT-5): the owner, 2026-12-08 — «عاوز اى حد الوظيفة بتاعته فى الوظايف دى ما عدا مدير
  // القطاع يظهر فى شاشة». With titles ticked on «طاقم الصراف الآلي — الوظائف», the screen lists every
  // holder of one of them in the branch, whatever his department; an ATM-department person holding
  // none is not listed; `[]` returns to the departments.
  it('22 — titles ticked: the titled people of the branch, whatever their department', async () => {
    const crewTitle = await post('/platform/job-titles', {
      code: 'CR-CREW',
      name: { ar: 'وظيفة طاقم تجريبية', en: 'SYN crew title' },
      jobGrade: 'G1',
    });
    // A titled person in A's technicians' department (not ATM's), and one in B.
    const titledA = await mkEmployee('ناصر تجريبي', A, techDeptA, crewTitle);
    const titledB = await mkEmployee('فارس تجريبي', B, atmDeptB, crewTitle);

    await putCrewTitles([crewTitle.toUpperCase()]);
    try {
      const listed = await roles(A);
      expect(listed.peopleSource).toBe('jobTitles');
      // atmA1 and atmA2 are of A's ATM department but hold no ticked title.
      expect(ids(listed.people)).toEqual([titledA]);
      expect(ids((await roles(B)).people)).toEqual([titledB]);
      expect((await board(A)).peopleSource).toBe('jobTitles');
      expect(ids((await board(A)).people.filter((p) => p.inCrew))).toEqual([titledA]);

      // The titled person is set — the board lists him with his role; the untitled one is no
      // longer of the crew.
      expect((await setRole(titledA, { branchId: A, role: 'leader' })).status).toBe(200);
      expect((await board(A)).people.find((p) => p.employeeId === titledA)).toMatchObject({
        role: 'leader',
        roleRecorded: true,
        inCrew: true,
      });
      const refused = await setRole(atmA1, { branchId: A, role: 'leader' });
      expect(refused.status).toBe(422);
      expect(JSON.stringify(refused.body)).toContain('NOT_CREW');
      // Another branch's titled person is not A's.
      expect((await setRole(titledB, { branchId: A, role: 'leader' })).status).toBe(422);
    } finally {
      await putCrewTitles([]);
    }

    // `[]` → today's list.
    const today = await roles(A);
    expect(today.peopleSource).toBe('byName');
    expect(ids(today.people)).toEqual([atmA1, atmA2].sort());
  });
  // §21 (RT-6): «وانا احدد قائد ولا اخصائى ولا احتياطى» — the PUT records «احتياطي» as any role,
  // audited and signalled; the list answers it.
  it('23 — the PUT records a reserve, audited; the list and the board answer it', async () => {
    const res = await setRole(atmA2, { branchId: A, role: 'reserve' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<AtmCrewRolePersonDto>(res)).toMatchObject({ role: 'reserve', roleRecorded: true });
    expect((await roles(A)).people.find((p) => p.employeeId === atmA2)).toMatchObject({
      role: 'reserve',
      roleRecorded: true,
    });
    expect((await board(A)).people.find((p) => p.employeeId === atmA2)?.role).toBe('reserve');
    const stored = await AtmCrewRoleModel.findOne({ employeeId: new Types.ObjectId(atmA2) })
      .lean()
      .exec();
    expect(stored?.role).toBe('reserve');
    const audits = await roleAudits(String(stored?._id), 1);
    expect(audits.some((entry) => JSON.stringify(entry.changes ?? []).includes('reserve'))).toBe(
      true,
    );
    // Any other word is refused.
    expect((await setRole(atmA2, { branchId: A, role: 'captain' })).status).toBe(400);
    expect((await setRole(atmA2, { branchId: A, role: 'specialist' })).status).toBe(200);
  });

  // The owner, 2026-12-24: «عاوز يبقى فيه اوبشن رابع انه ليس ضمن التشغيله» (§26).
  it('24 — «ليس ضمن التشغيلة»: recorded and audited, listed here alone, and taken back by a press', async () => {
    const out = await setRole(atmA2, { branchId: A, role: 'notInCrew' });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(data<AtmCrewRolePersonDto>(out)).toMatchObject({
      role: 'notInCrew',
      roleRecorded: true,
    });
    // Pressed again, it writes nothing.
    expect((await setRole(atmA2, { branchId: A, role: 'notInCrew' })).status).toBe(200);
    const stored = await AtmCrewRoleModel.findOne({ employeeId: new Types.ObjectId(atmA2) })
      .lean()
      .exec();
    const outs = (await roleAudits(String(stored?._id), 1)).filter((entry) =>
      JSON.stringify(entry.changes ?? []).includes('notInCrew'),
    );
    expect(outs).toHaveLength(1);
    // Still on this page, or nobody could bring them back; off the board's people altogether.
    expect((await roles(A)).people.find((p) => p.employeeId === atmA2)?.role).toBe('notInCrew');
    const without = await board(A);
    expect(ids(without.people)).not.toContain(atmA2);
    expect(without.notInCrew).toBe(1);

    const back = await setRole(atmA2, { branchId: A, role: 'specialist' });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect((await board(A)).people.find((p) => p.employeeId === atmA2)).toMatchObject({
      inCrew: true,
      role: 'specialist',
      roleRecorded: true,
    });
  });

  // The owner, 2026-12-30: «عاوز اضيف بعد الاسم nice name اقدر اعمل سيرش به فى التشغيلة او الصيانات او
  // التغذية يعتبر فى الatm كله» (§27).
  it('25 — «اسم الشهرة»: saved tidied and audited, answered by every list, and taken back', async () => {
    const person = await mkEmployee('سامح تجريبي', A, atmDeptA);
    const employeeId = new Types.ObjectId(person);
    const listed = (await roles(A)).people.find((p) => p.employeeId === person);
    expect(listed).toMatchObject({ nickname: null, roleRecorded: false });
    // Nothing recorded, nothing to take back: no row.
    expect((await setNickname(person, { branchId: A, nickname: null })).status).toBe(200);
    expect(await AtmCrewNicknameModel.countDocuments({ employeeId })).toBe(0);

    const set = await setNickname(
      person,
      { branchId: A, nickname: '  أبو   تجربة ' },
      token.aPlanner,
    );
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    // A nickname sets no role.
    expect(data<AtmCrewRolePersonDto>(set)).toMatchObject({
      employeeId: person,
      fullNameAr: 'سامح تجريبي',
      nickname: 'أبو تجربة',
      roleRecorded: false,
    });
    const nicknameIn = (list: { employeeId: string; nickname: string | null }[]) =>
      list.find((one) => one.employeeId === person)?.nickname;
    expect(nicknameIn((await roles(A)).people)).toBe('أبو تجربة');
    expect(nicknameIn((await board(A)).people)).toBe('أبو تجربة');
    expect(nicknameIn(await leaderOptions())).toBe('أبو تجربة');
    // The name a maintenance or a feeding records is still HR's.
    expect((await leaderOptions()).find((o) => o.employeeId === person)?.name).toBe('سامح تجريبي');

    // Pressed again as it is, it writes nothing; two people may share one.
    expect((await setNickname(person, { branchId: A, nickname: 'أبو تجربة' })).status).toBe(200);
    expect((await setNickname(atmA1, { branchId: A, nickname: 'أبو تجربة' })).status).toBe(200);
    const taken = await setNickname(person, { branchId: A, nickname: '   ' });
    expect(taken.status).toBe(200);
    expect(data<AtmCrewRolePersonDto>(taken).nickname).toBeNull();
    expect(nicknameIn(await leaderOptions())).toBeNull();
    const rows = await AtmCrewNicknameModel.find({ employeeId }).lean().exec();
    expect(rows).toHaveLength(1);
    const audits = await roleAudits(String(rows[0]?._id), 2, 'crewNickname');
    expect(audits.map((entry) => [entry.action, entry.changes])).toEqual([
      [
        'create',
        expect.arrayContaining([
          { field: 'employeeId', old: null, new: person },
          { field: 'nickname', old: null, new: 'أبو تجربة' },
        ]),
      ],
      ['update', [{ field: 'nickname', old: 'أبو تجربة', new: null }]],
    ]);
  });

  it('26 — «اسم الشهرة»: the role’s own refusals — the crew, the branch, the permission, the text', async () => {
    const outsider = await setNickname(techA1, { branchId: A, nickname: 'تجربة' });
    expect(outsider.status).toBe(422);
    expect(errorOf(outsider).code).toBe(ErrorCodes.ATM_CREW_PERSON_REFUSED);
    expect(errorOf(outsider).details).toEqual([
      { field: 'params.employeeId', code: 'NOT_CREW', message: techA1 },
    ]);
    const body = { branchId: A, nickname: 'تجربة' };
    expect((await setNickname(atmA2, body, token.aViewer)).status).toBe(403);
    expect((await setNickname(atmA2, body, token.viewOrgPlanB)).status).toBe(403);
    expect(
      (await setNickname(atmB1, { branchId: B, nickname: 'تجربة' }, token.aPlanner)).status,
    ).toBe(400);
    expect((await setNickname(atmA2, { nickname: 'تجربة' })).status).toBe(400);
    expect((await setNickname(atmA2, { branchId: A, nickname: 'ن'.repeat(61) })).status).toBe(400);
    expect((await roles(A)).people.find((p) => p.employeeId === atmA2)?.nickname).toBeNull();
  });

  it('27 — «اسم الشهرة»: the branch’s own desks are told, on the topic that names the leader list', async () => {
    const emitted = vi.mocked(emitToRoom);
    emitted.mockClear();
    expect((await setNickname(atmA2, { branchId: A, nickname: 'تجربة' })).status).toBe(200);
    const rooms = emitted.mock.calls.map(([room]) => room);
    expect(rooms).toEqual(
      expect.arrayContaining([
        branchTopicRoom('atm.crewNickname', A),
        branchTopicRoom('atm.crewBoard', A),
      ]),
    );
    expect(rooms).not.toContain(branchTopicRoom('atm.crewNickname', B));
  });

  it('28 — «اسم الشهرة»: two desks name one person for the first time together — neither is refused, one row', async () => {
    // At the write itself, where the two meet: over HTTP they seldom overlap.
    for (let round = 0; round < 40; round += 1) {
      const employeeId = String(new Types.ObjectId());
      const names = ['تجربة أولى', 'تجربة ثانية'];
      const writes = await Promise.all(
        names.map((nickname) => atmCrewNicknameRepository.upsert(employeeId, nickname, A, adminId)),
      );
      const rows = await AtmCrewNicknameModel.find({ employeeId: new Types.ObjectId(employeeId) })
        .lean()
        .exec();
      expect(rows).toHaveLength(1);
      expect(names).toContain(rows[0]?.nickname);
      // One of them created the row, and the other changed what it wrote.
      expect(writes.map((write) => write.id)).toEqual(names.map(() => String(rows[0]?._id)));
      expect(writes.filter((write) => write.before === null)).toHaveLength(1);
    }
  });
});
