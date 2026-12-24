// «لوحة تشغيلة الصراف الآلي» on a day nobody saved — the standing crew projected onto it
// (docs/12-planning/atm-crew-board.md §22.6, §22.12 S14.3, cases P1–P12), over real HTTP, real RBAC,
// a real database and real transactions:
//   · ST-alone «يظهر لوحده زي الحركة» — an unsaved day shows the standing crew by itself, computed on
//     each read and never written; a saved day speaks as stored, even emptied (SC-8, SC-9);
//   · ST-colour «يحفظ اللون كمان» — the row's colour comes with it; no pair token (SC-2, SC-3);
//   · ST-off «تظهر بطاقمها» — a van Fleet did not roster is brought on with its crew (SC-11);
//   · ST-past «الطاقم الثابت بعلامة» — a past unsaved day shows it too, read-only (SC-10);
//   · SC-12 / SC-14 — what the day's facts refuse is left off and said, so the first save of the
//     projection as the web sends it is an ordinary save that goes through.
//
// Synthetic data only: invented branches, departments, people, vans, plates and codes (ATM-T01 …).
// Every day is RELATIVE, one per case, and this file boots its own database.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  ErrorCodes,
  SettingKeys,
  addDaysYmd,
  cairoYmd,
  platformPermissions,
  type AtmCrewBoardDto,
  type AtmCrewListsDto,
  type AtmCrewPlanResultDto,
  type AtmCrewProjectedRowDto,
  type AtmCrewRoleChoice,
  type AtmCrewStandingDto,
  type AtmStandingOrdinal,
  type FleetVehicleDto,
  type FleetVehicleTypeDto,
  type OperationsShiftTypeDto,
  type SaveAtmCrewRow,
  type SaveAtmStandingRow,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { atmPermissions } from '../../src/modules/atm/atm.module';
import { operationsPermissions } from '../../src/modules/operations/operations.module';
import { fleetPermissions } from '../../src/modules/fleet/fleet.module';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { AtmCrewAssignmentModel } from '../../src/modules/atm/crew/crew-assignment.model';
import { AtmStandingCrewModel } from '../../src/modules/atm/standing-crew/standing-crew.model';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { AttendanceDayModel } from '../../src/modules/hr/attendance';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId = '';
let adminToken = '';
let orgToken = '';

const shift = (days: number): string => addDaysYmd(cairoYmd(new Date()), days);
const at = (date: string) => new Date(`${date}T00:00:00.000Z`);
// One day per case, so no case meets another's rows. Fleet rosters T01 on the ROSTER_DAYS only.
const TOMORROW = shift(1); // P1, P2 — Fleet rosters nobody
const D_FIRST = shift(61); // P3
const D_EMPTIED = shift(62); // P4, P5
const D_FOLLOWS = shift(63); // P5
const D_RACE = shift(64); // P6
const D_FACTS = shift(65); // P7
const D_TAKEN = shift(66); // P8
const D_LINKED = shift(67); // P10
const D_NONE = shift(68); // P11
const D_DIRECTIONS = shift(69); // P12
const D_LINES = shift(71); // P13
const D_LOAD = shift(72); // P14
const D_SECOND = shift(73); // P16, P17
const D_THIRD = shift(74); // P17
const PAST = shift(-2); // P9
const ROSTER_DAYS = [D_FIRST, D_EMPTIED, D_FOLLOWS, D_RACE, D_FACTS, D_TAKEN, D_DIRECTIONS, D_LOAD];

let A = '';
let B = '';
let L = '';
let atmDeptA = '';
let atmDeptB = '';
let jobTitleId = '';
let typeId = '';
let atmOp = '';

let t01 = ''; // ATM-T01 — A, on the roster of the ROSTER_DAYS
let t03 = ''; // ATM-T03 — A, never rostered
let t04 = ''; // ATM-T04 — A, never rostered
let t05 = ''; // ATM-T05 — B
let t06 = ''; // ATM-T06 — L (linked to A on the rest of /atm)

let leaderA = '';
let specA1 = '';
let specA2 = '';
let specA3 = '';
let reserveA = ''; // a specialist, made a reserve in P7
let absentA = ''; // absent on D_FACTS
let moverA = ''; // moves to B in P7
let specL = '';
let sectorOn = '';
let typeOn = '';

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-atm-crew-board-standing-test-${Date.now()}`;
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
  (res.body as { error: { code: string; details?: { field?: string; code: string }[] } }).error;

const orgCtx = (): AuthContext => ({
  userId: adminId,
  sessionId: 'seed',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'en',
  permissions: { 'setting.edit': 'organization' },
  permissionVersion: 1,
  isPrivileged: true,
});

const mkUser = async (email: string): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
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

const post = async (path: string, body: object): Promise<string> => {
  const res = await request(app)
    .post(`/api/v1${path}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send(body);
  expect(res.status, `${path} ${JSON.stringify(res.body)}`).toBe(201);
  return data<{ id: string }>(res).id;
};

let nid = 0;
let phone = 66_000_000;
const mkEmployee = async (fullNameAr: string, branchId: string, departmentId: string) => {
  nid += 1;
  phone += 1;
  const res = await request(app)
    .post('/api/v1/hr/employees/direct')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      personal: {
        identity: {
          fullNameAr,
          nationalId: `290010101${String(80_000 + nid).padStart(5, '0')}`,
          nationality: 'Egyptian',
        },
        contact: { primaryPhone: `011${String(phone).padStart(8, '0')}` },
        experience: [],
        drivingLicenses: [],
        certifications: [],
        references: [],
      },
      employment: {
        jobTitleId,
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

let plates = 0;
const mkVehicle = async (code: string, branchId: string) => {
  plates += 1;
  const res = await request(app)
    .post('/api/v1/fleet/vehicles')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      code,
      typeId,
      plateNumber: `ص ج ${plates}`,
      chassisNumber: `${code}-CH`,
      motorNumber: `${code}-MO`,
      joinedAt: '2024-01-01T00:00:00.000Z',
      licenseExpiresAt: '2027-01-01T00:00:00.000Z',
      branchId,
      operationId: atmOp,
    });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<FleetVehicleDto>(res).id;
};

const call = (
  method: 'get' | 'post' | 'put' | 'patch',
  path: string,
  as: string,
  body?: object,
) => {
  const req = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${as}`);
  return body === undefined ? req : req.send(body);
};

const board = async (date: string | null, branchId = A): Promise<AtmCrewBoardDto> => {
  const query = date === null ? `branchId=${branchId}` : `date=${date}&branchId=${branchId}`;
  const res = await call('get', `/atm/crew-board?${query}`, orgToken);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AtmCrewBoardDto>(res);
};

/** The projection as the web sends it on «حفظ»: every projected row a new row — no id, no token. */
const asSent = (rows: readonly AtmCrewProjectedRowDto[]): SaveAtmCrewRow[] =>
  rows.map((r) => ({
    vehicleId: r.vehicleId,
    shift: r.shift,
    sectorId: r.sectorId,
    direction: r.direction,
    plannedTime: r.plannedTime,
    shiftTypeId: r.shiftTypeId,
    rowColour: r.rowColour,
    leaderEmployeeId: r.leaderEmployeeId,
    specialist1EmployeeId: r.specialist1EmployeeId,
    specialist2EmployeeId: r.specialist2EmployeeId,
  }));

const saveDay = (read: AtmCrewBoardDto, rows: SaveAtmCrewRow[]) =>
  call('post', '/atm/crew-board', orgToken, {
    branchId: read.branch.id,
    date: read.date,
    version: read.version,
    filedAs: read.filedAs,
    rows,
  });

const sRow = (vehicleId: string, over: Partial<SaveAtmStandingRow> = {}): SaveAtmStandingRow => ({
  vehicleId,
  shift: 'morning',
  sectorId: null,
  direction: null,
  plannedTime: null,
  shiftTypeId: null,
  rowColour: null,
  leaderEmployeeId: null,
  specialist1EmployeeId: null,
  specialist2EmployeeId: null,
  ...over,
});

/** A's standing page, saved whole (every row new). */
const setStanding = async (
  rows: SaveAtmStandingRow[],
  branchId = A,
  ordinal: AtmStandingOrdinal = 'first',
) => {
  const read = await call(
    'get',
    `/atm/standing-crew?branchId=${branchId}&ordinal=${ordinal}`,
    orgToken,
  );
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const page = data<{
    version: number;
    filedAs: string[];
    vans: { vehicleId: string }[];
    rowsStamp: string;
  }>(read);
  const res = await call('post', '/atm/standing-crew', orgToken, {
    branchId,
    ordinal,
    version: page.version,
    filedAs: page.filedAs,
    vehicleIds: page.vans.map((van) => van.vehicleId),
    rowsStamp: page.rowsStamp,
    rows,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

const setRole = async (employeeId: string, roleName: AtmCrewRoleChoice, branchId = A) => {
  const res = await call('put', `/atm/crew-roles/${employeeId}`, orgToken, {
    branchId,
    role: roleName,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

const oid = (id: string) => new Types.ObjectId(id);

/** P1's standing crew: a van's two rows, its colours, and a «صباحي ومسائي» row of an off-roster van. */
const BASE = (): SaveAtmStandingRow[] => [
  sRow(t01, {
    sectorId: sectorOn,
    direction: 'المعادي',
    plannedTime: '07:00',
    shiftTypeId: typeOn,
    rowColour: 'sky',
    leaderEmployeeId: leaderA,
    specialist1EmployeeId: specA1,
  }),
  sRow(t01, { shift: 'evening', specialist2EmployeeId: specA2, rowColour: 'violet' }),
  sRow(t03, { shift: 'both', leaderEmployeeId: specA3, rowColour: 'none' }),
];

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [
      ...platformPermissions,
      ...hrPermissions,
      ...fleetPermissions,
      ...operationsPermissions,
      ...atmPermissions,
    ].map((p) => p.key),
  );
  adminId = await mkUser('atm-cbs-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  await settingsService.set(orgCtx(), {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login('atm-cbs-admin@ecms.local');

  A = await post('/platform/branches', { code: '83', name: { ar: 'فرع جدول أ', en: 'SYN CBS A' } });
  B = await post('/platform/branches', { code: '84', name: { ar: 'فرع جدول ب', en: 'SYN CBS B' } });
  L = await post('/platform/branches', { code: '85', name: { ar: 'فرع جدول ل', en: 'SYN CBS L' } });
  const atmCatalog = await post('/platform/department-catalog', {
    code: 'CBS-ATM',
    name: { ar: 'الصراف الآلي', en: 'ATM' },
  });
  atmDeptA = await post('/platform/departments', {
    code: 'CBS-ATM-A',
    branchId: A,
    catalogId: atmCatalog,
  });
  atmDeptB = await post('/platform/departments', {
    code: 'CBS-ATM-B',
    branchId: B,
    catalogId: atmCatalog,
  });
  const atmDeptL = await post('/platform/departments', {
    code: 'CBS-ATM-L',
    branchId: L,
    catalogId: atmCatalog,
  });
  jobTitleId = await post('/platform/job-titles', {
    code: 'CBS-ATM-TECH',
    name: { ar: 'فني صراف جدول', en: 'SYN CBS Technician' },
    jobGrade: 'G1',
  });

  const type = await call('post', '/fleet/vehicle-types', adminToken, {
    name: { ar: 'فان جدول', en: 'SYN CBS Van' },
    maintenanceIntervalKm: 10_000,
  });
  expect(type.status).toBe(201);
  typeId = data<FleetVehicleTypeDto>(type).id;
  atmOp = await post('/fleet/catalog-items', { kind: 'operation', name: { ar: 'ATM', en: 'ATM' } });
  t01 = await mkVehicle('ATM-T01', A);
  t03 = await mkVehicle('ATM-T03', A);
  t04 = await mkVehicle('ATM-T04', A);
  t05 = await mkVehicle('ATM-T05', B);
  t06 = await mkVehicle('ATM-T06', L);
  for (const date of ROSTER_DAYS) {
    const roster = await call('post', '/fleet/roster', adminToken, {
      date,
      rows: [{ vehicleId: t01, notes: 'cbs' }],
    });
    expect(roster.status, JSON.stringify(roster.body)).toBe(200);
  }

  leaderA = await mkEmployee('قائد جدول تجريبي', A, atmDeptA);
  specA1 = await mkEmployee('أخصائي جدول أول', A, atmDeptA);
  specA2 = await mkEmployee('أخصائي جدول ثان', A, atmDeptA);
  specA3 = await mkEmployee('أخصائي جدول ثالث', A, atmDeptA);
  reserveA = await mkEmployee('أخصائي جدول احتياطي', A, atmDeptA);
  absentA = await mkEmployee('أخصائي جدول غائب', A, atmDeptA);
  moverA = await mkEmployee('أخصائي جدول منقول', A, atmDeptA);
  specL = await mkEmployee('أخصائي جدول لامي', L, atmDeptL);
  await AttendanceDayModel.create({
    employeeId: oid(absentA),
    workDate: at(D_FACTS),
    status: 'absent',
    branchId: oid(A),
    computedAt: new Date(),
  });

  sectorOn = await post('/atm/crew-lists/sectors', { branchId: A, name: 'قطاع جدول شمال' });
  const types = await call('get', '/operations/shift-types?page=1&pageSize=100', adminToken);
  typeOn = data<OperationsShiftTypeDto[]>(types).filter((t) => t.isActive)[0]?.id ?? '';
  expect(typeOn).not.toBe('');
  await post('/operations/areas', { name: 'المعادي' });

  const putLinks = await call('put', '/atm/branch-links', adminToken, {
    links: [{ branchId: L, actsAsBranchId: A }],
  });
  expect(putLinks.status, JSON.stringify(putLinks.body)).toBe(200);

  const orgId = await mkUser('atm-cbs-org@ecms.local');
  const both = String(
    (
      await rbacService.createRole(
        {
          name: { en: 'CBS org', ar: 'CBS org' },
          permissionKeys: ['atmCrew.view', 'atmCrew.plan'],
        },
        adminId,
      )
    )._id,
  );
  await rbacService.ensureAssignment(orgId, both, 'organization');
  orgToken = await login('atm-cbs-org@ecms.local');

  await setRole(leaderA, 'leader');
  for (const id of [specA1, specA2, specA3, reserveA, absentA, moverA]) {
    await setRole(id, 'specialist');
  }
  await setRole(specL, 'specialist', L);
}, 300_000);

beforeEach(async () => {
  await getCache().delByPrefix('rl:atm-standing-crew-save:');
  await getCache().delByPrefix('rl:atm-crew-board-save:');
});

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('an unsaved day shows the standing crew (SC-9)', () => {
  it('P1 — tomorrow, unsaved: the projection is the standing rows, their colour included, no pair token, version 0', async () => {
    await setStanding(BASE());
    const day = await board(null);
    expect(day.date).toBe(TOMORROW);
    expect(day.version).toBe(0);
    expect(day.projection?.rows).toEqual([
      {
        vehicleId: t01,
        shift: 'morning',
        sectorId: sectorOn,
        direction: 'المعادي',
        plannedTime: '07:00',
        shiftTypeId: typeOn,
        rowColour: 'sky',
        leaderEmployeeId: leaderA,
        specialist1EmployeeId: specA1,
        specialist2EmployeeId: null,
      },
      {
        vehicleId: t01,
        shift: 'evening',
        sectorId: null,
        direction: null,
        plannedTime: null,
        shiftTypeId: null,
        rowColour: 'violet',
        leaderEmployeeId: null,
        specialist1EmployeeId: null,
        specialist2EmployeeId: specA2,
      },
      {
        vehicleId: t03,
        shift: 'both',
        sectorId: null,
        direction: null,
        plannedTime: null,
        shiftTypeId: null,
        rowColour: 'none',
        leaderEmployeeId: specA3,
        specialist1EmployeeId: null,
        specialist2EmployeeId: null,
      },
    ]);
    expect(day.projection?.leftOff).toEqual([]);
    // Computed, never written.
    expect(await AtmCrewAssignmentModel.countDocuments({ date: TOMORROW })).toBe(0);
  });

  it('P2 — Fleet has not rostered the day: the standing vans arrive as off-roster vans, no longer free', async () => {
    const day = await board(TOMORROW);
    expect(day.vans.map((v) => [v.vehicleCode, v.onRoster, v.isAtmVan, v.main, v.evening])).toEqual(
      [
        ['ATM-T01', false, true, null, null],
        ['ATM-T03', false, true, null, null],
      ],
    );
    expect(day.freeVans.map((v) => v.vehicleCode)).toEqual(['ATM-T04']);
  });

  it('P3 — the first save of the projection as the web sends it is 200, writes every row; the next read is saved', async () => {
    const read = await board(D_FIRST);
    expect(read.vans.map((v) => [v.vehicleCode, v.onRoster])).toEqual([
      ['ATM-T01', true],
      ['ATM-T03', false],
    ]);
    const res = await saveDay(read, asSent(read.projection?.rows ?? []));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const saved = data<AtmCrewPlanResultDto>(res);
    expect(saved.changedCount).toBe(3);
    expect(saved.projection).toBeNull();
    const after = await board(D_FIRST);
    expect(after.projection).toBeNull();
    expect(after.version).toBe(1);
    expect(after.vans.find((v) => v.vehicleId === t01)?.main).toMatchObject({
      rowColour: 'sky',
      leaderEmployeeId: leaderA,
    });
    expect(after.vans.find((v) => v.vehicleId === t01)?.evening?.rowColour).toBe('violet');
  });

  it('P4 — a save that empties the day: projection null, the board stays empty though the standing crew is unchanged', async () => {
    const read = await board(D_EMPTIED);
    expect(read.projection).not.toBeNull();
    const res = await saveDay(read, []);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<AtmCrewPlanResultDto>(res).changedCount).toBe(0);
    const after = await board(D_EMPTIED);
    expect(after.projection).toBeNull();
    expect(after.version).toBe(1);
    expect(after.vans.map((v) => [v.vehicleCode, v.main, v.evening])).toEqual([
      ['ATM-T01', null, null],
    ]);
    expect(await AtmStandingCrewModel.countDocuments({ isDeleted: false })).toBe(3);
  });

  it('P5 — a standing save leaves a saved day as stored and changes another unsaved day', async () => {
    const before = await board(D_FOLLOWS);
    expect(before.projection?.rows[0]?.plannedTime).toBe('07:00');
    const next = BASE();
    next[0] = { ...next[0]!, plannedTime: '07:30' };
    await setStanding(next);
    expect((await board(D_EMPTIED)).projection).toBeNull();
    expect((await board(D_EMPTIED)).vans.every((v) => v.main === null)).toBe(true);
    expect((await board(D_FOLLOWS)).projection?.rows[0]?.plannedTime).toBe('07:30');
    await setStanding(BASE());
  });

  it('P6 — two first saves from version 0: the second is 409 ATM_CREW_PLAN_STALE', async () => {
    const read = await board(D_RACE);
    expect(read.projection?.rows.length).toBe(3);
    const first = await saveDay(read, asSent(read.projection?.rows ?? []));
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const second = await saveDay(read, asSent(read.projection?.rows ?? []));
    expect(second.status).toBe(409);
    expect(errorOf(second).code).toBe(ErrorCodes.ATM_CREW_PLAN_STALE);
  });
});

describe('the day’s facts cut the projection (SC-12)', () => {
  it('P7 — a person absent that day, a reserve stored in «أخصائي 1», a person who left the branch: left off; the save is 200', async () => {
    await setStanding([
      sRow(t01, {
        leaderEmployeeId: leaderA,
        specialist1EmployeeId: reserveA,
        specialist2EmployeeId: moverA,
      }),
      sRow(t01, { shift: 'evening', specialist1EmployeeId: absentA }),
    ]);
    await setRole(reserveA, 'reserve');
    await EmployeeModel.collection.updateOne(
      { _id: oid(moverA) },
      { $set: { branchId: oid(B), departmentId: oid(atmDeptB) } },
    );
    try {
      const read = await board(D_FACTS);
      expect(
        read.projection?.leftOff.map((e) => [e.vanSlot, e.shift, e.what, e.code, e.employeeId]),
      ).toEqual([
        ['main', 'morning', 'specialist1EmployeeId', 'RESERVE_SLOT', reserveA],
        ['main', 'morning', 'specialist2EmployeeId', 'NOT_CREW', moverA],
        ['evening', 'evening', 'specialist1EmployeeId', 'ABSENT', absentA],
      ]);
      expect(read.people.find((p) => p.employeeId === moverA)?.inCrew).toBe(false);
      expect(read.projection?.rows.map((r) => r.leaderEmployeeId)).toEqual([leaderA, null]);
      const res = await saveDay(read, asSent(read.projection?.rows ?? []));
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    } finally {
      await setRole(reserveA, 'specialist');
      await EmployeeModel.collection.updateOne(
        { _id: oid(moverA) },
        { $set: { branchId: oid(A), departmentId: oid(atmDeptA) } },
      );
    }
  });

  it('P8 — another branch’s saved row on the van slot: left off TAKEN, and the save is 200', async () => {
    await setStanding(BASE());
    await AtmCrewAssignmentModel.create({
      branchId: oid(B),
      date: D_TAKEN,
      vehicleId: oid(t01),
      shift: 'morning',
      vanSlot: 'main',
    });
    const read = await board(D_TAKEN);
    expect(read.projection?.leftOff).toEqual([
      {
        vehicleId: t01,
        vehicleCode: 'ATM-T01',
        vanSlot: 'main',
        shift: 'morning',
        what: 'row',
        code: 'TAKEN',
        employeeId: null,
      },
    ]);
    expect(read.projection?.rows.map((r) => [r.vehicleId, r.shift])).toEqual([
      [t01, 'evening'],
      [t03, 'both'],
    ]);
    const res = await saveDay(read, asSent(read.projection?.rows ?? []));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('P9 — a past unsaved day shows the projection, past and not planned (ST-past)', async () => {
    const day = await board(PAST);
    expect(day.past).toBe(true);
    expect(day.canPlan).toBe(false);
    expect(day.projection?.rows.map((r) => r.vehicleId)).toEqual([t01, t01, t03]);
  });

  it('P10 — «أكتوبر لوحده»: a linked branch’s standing rows project onto its own board, not A’s', async () => {
    await setStanding([sRow(t06, { specialist1EmployeeId: specL })], L);
    try {
      const own = await board(D_LINKED, L);
      expect(own.projection?.rows.map((r) => r.vehicleId)).toEqual([t06]);
      expect(own.projection?.leftOff).toEqual([]);
      expect(own.vans.map((v) => v.vehicleCode)).toEqual(['ATM-T06']);
      const onA = await board(D_LINKED);
      expect(onA.projection?.rows.map((r) => r.vehicleId)).toEqual([t01, t01, t03]);
      expect(onA.vans.map((v) => v.vehicleCode)).toEqual(['ATM-T01', 'ATM-T03']);
    } finally {
      await setStanding([], L);
    }
  });

  it('P11 — a branch with no standing row: projection null, the rows as before', async () => {
    const day = await board(D_NONE, B);
    expect(day.projection).toBeNull();
    expect(day.vans).toEqual([]);
    expect(day.freeVans.map((v) => v.vehicleId)).toEqual([t05]);
  });

  it('P12 — directions: an area respelled, a hand-typed one as stored, one the save refuses left off; the save is 200', async () => {
    await setStanding([]);
    await AtmStandingCrewModel.create([
      { vehicleId: oid(t01), shift: 'morning', vanSlot: 'main', direction: 'المعادى' },
      { vehicleId: oid(t03), shift: 'morning', vanSlot: 'main', direction: 'طريق تجريبي' },
      {
        vehicleId: oid(t04),
        shift: 'morning',
        vanSlot: 'main',
        direction: 'س'.repeat(81),
        plannedTime: '06:00',
      },
    ]);
    try {
      const read = await board(D_DIRECTIONS);
      expect(read.projection?.rows.map((r) => [r.vehicleId, r.direction])).toEqual([
        [t01, 'المعادي'],
        [t03, 'طريق تجريبي'],
        [t04, null],
      ]);
      expect(read.projection?.leftOff).toEqual([
        expect.objectContaining({ vehicleId: t04, what: 'direction', code: 'TOO_BIG' }),
      ]);
      const res = await saveDay(read, asSent(read.projection?.rows ?? []));
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    } finally {
      await setStanding(BASE());
    }
  });

  it('P13 — a sector with lines: the line by its name, whatever it was typed as; one that is none, a stopped one and a sector gone left off; the save is 200', async () => {
    const sector = async (name: string, lines: string[], branchId = A) =>
      post('/atm/crew-lists/sectors', { branchId, name, lines });
    const lined = await sector('قطاع خطوط', ['خط تجريبي 1', 'خط تجريبي 2']);
    const gone = await sector('قطاع انتقل', ['خط راحل']);
    await setStanding([]);
    await AtmStandingCrewModel.create(
      (
        [
          [t01, 'main', lined, 'تجريبى 1'],
          [t01, 'evening', lined, 'كلام مكتوب'],
          [t03, 'main', lined, 'خط تجريبي 2'],
          [t04, 'main', gone, 'خط راحل'],
        ] as const
      ).map(([vehicleId, vanSlot, sectorId, direction]) => ({
        vehicleId: oid(vehicleId),
        shift: vanSlot === 'main' ? ('morning' as const) : ('evening' as const),
        vanSlot,
        sectorId: oid(sectorId),
        direction,
        plannedTime: '06:00',
      })),
    );
    const page = await call('get', '/atm/crew-lists', adminToken);
    const lists = data<AtmCrewListsDto>(page).sectors;
    const second = lists.find((s) => s.id === lined)?.lines[1];
    for (const [path, body] of [
      [`lines/${second?.id}`, { isActive: false, version: 0 }],
      [`sectors/${gone}`, { branchId: B, version: 0 }],
    ] as const) {
      const res = await call('patch', `/atm/crew-lists/${path}`, adminToken, body);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
    try {
      const read = await board(D_LINES);
      expect(read.projection?.rows.map((r) => [r.vehicleId, r.sectorId, r.direction])).toEqual([
        [t01, lined, 'خط تجريبي 1'],
        [t01, lined, null],
        [t03, lined, null],
        [t04, null, null],
      ]);
      expect(read.projection?.leftOff.map((e) => [e.vehicleId, e.what, e.code])).toEqual([
        [t01, 'direction', 'NOT_A_LINE'],
        [t03, 'direction', 'NOT_ACTIVE'],
        [t04, 'sectorId', 'NOT_ACTIVE'],
        [t04, 'direction', 'NOT_ACTIVE'],
      ]);
      expect(read.sectors.find((s) => s.id === lined)?.lines.map((l) => l.isActive)).toEqual([
        true,
        false,
      ]);
      // Another branch's sector is not offered here, and no row of the day holds it.
      expect(read.sectors.map((s) => s.id)).not.toContain(gone);
      const res = await saveDay(read, asSent(read.projection?.rows ?? []));
      expect(res.status, JSON.stringify(res.body)).toBe(200);

      // Newly written on a saved day: only an active line of the row's sector.
      const saved = data<AtmCrewBoardDto>(res);
      const refused = await saveDay(saved, [
        { ...sRow(t01, { sectorId: lined, direction: 'خط تجريبي 1' }) },
        { ...sRow(t03, { sectorId: lined, direction: 'خط تجريبي 2' }) },
        { ...sRow(t04, { sectorId: lined, direction: 'خط غير موجود' }) },
      ]);
      expect(refused.status).toBe(422);
      expect(errorOf(refused)).toMatchObject({
        code: ErrorCodes.ATM_CREW_DIRECTION_NOT_A_LINE,
        details: [
          { field: 'body.rows.1.direction', code: 'NOT_ACTIVE' },
          { field: 'body.rows.2.direction', code: 'NOT_A_LINE' },
        ],
      });
    } finally {
      await setStanding(BASE());
    }
  });
});

// The owner, 2026-12-23: «عاوز زرار ادوس عليه يحمل الطاقم الثابت تلققائى فى اليومى».
describe('`GET /atm/crew-board/standing` — the standing crew for the button', () => {
  const standingFor = (
    date: string,
    branchId: string,
    as = orgToken,
    ordinal: AtmStandingOrdinal | null = null,
  ) =>
    call(
      'get',
      `/atm/crew-board/standing?date=${date}&branchId=${branchId}${ordinal === null ? '' : `&ordinal=${ordinal}`}`,
      as,
    );

  it('P14 — a day saved, even emptied, is answered the same projection an unsaved day shows; nothing is written', async () => {
    await setStanding(BASE());
    const unsaved = await board(D_LOAD);
    const before = data<AtmCrewStandingDto>(await standingFor(D_LOAD, A));
    expect(before.projection).toEqual(unsaved.projection);
    expect(before.vans).toEqual(unsaved.vans);

    const res = await saveDay(unsaved, []);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await board(D_LOAD)).projection).toBeNull();
    const rows = await AtmCrewAssignmentModel.countDocuments({ date: D_LOAD });
    const after = await standingFor(D_LOAD, A);
    expect(after.status, JSON.stringify(after.body)).toBe(200);
    expect(data<AtmCrewStandingDto>(after)).toEqual(before);
    expect(
      before.vans.map((van) => [van.vehicleCode, van.onRoster, van.main, van.evening]),
    ).toEqual([
      ['ATM-T01', true, null, null],
      ['ATM-T03', false, null, null],
    ]);
    // Everybody the standing rows seat, and nobody else of the crew.
    const seats = new Set(
      (before.projection?.rows ?? []).flatMap((row) =>
        [row.leaderEmployeeId, row.specialist1EmployeeId, row.specialist2EmployeeId].filter(
          (id) => id !== null,
        ),
      ),
    );
    expect(new Set(before.people.map((person) => person.employeeId))).toEqual(seats);
    expect(await AtmCrewAssignmentModel.countDocuments({ date: D_LOAD })).toBe(rows);
    expect((await board(D_LOAD)).version).toBe(1);
  });

  it('P15 — the read rule: the day and the branch are named, a branch out of reach is refused, nothing standing is null', async () => {
    expect((await standingFor(D_LOAD, A, '')).status).toBe(401);
    expect((await call('get', `/atm/crew-board/standing?branchId=${A}`, orgToken)).status).toBe(
      400,
    );
    expect((await call('get', `/atm/crew-board/standing?date=${D_LOAD}`, orgToken)).status).toBe(
      400,
    );
    const none = await standingFor(D_LOAD, B);
    expect(none.status, JSON.stringify(none.body)).toBe(200);
    expect(data<AtmCrewStandingDto>(none)).toEqual({
      date: D_LOAD,
      ordinal: 'first',
      projection: null,
      other: [],
      vans: [],
      people: [],
    });
    const nowhere = await standingFor(D_LOAD, new Types.ObjectId().toString());
    expect(nowhere.status).toBe(400);
  });

  // The owner, 2026-12-24: «فى شاشة اليومى يبقى فيه تحميل طقم ثابت واحد او اتنين» (§26).
  it('P16 — either of the two is asked for by name, with the other beside it; the day shows the first by itself', async () => {
    await setStanding(BASE());
    await setStanding(
      [
        sRow(t01, { plannedTime: '09:00', leaderEmployeeId: specA3 }),
        // Away that day (D_FACTS): left off, whichever crew it is.
        sRow(t04, { plannedTime: '09:30', specialist1EmployeeId: absentA }),
      ],
      A,
      'second',
    );
    const first = data<AtmCrewStandingDto>(await standingFor(D_FACTS, A, orgToken, 'first'));
    const second = data<AtmCrewStandingDto>(await standingFor(D_FACTS, A, orgToken, 'second'));
    expect([first.ordinal, second.ordinal]).toEqual(['first', 'second']);
    expect(second.projection?.rows.map((row) => [row.vehicleId, row.plannedTime])).toEqual([
      [t01, '09:00'],
      [t04, '09:30'],
    ]);
    expect(second.projection?.leftOff).toMatchObject([
      { vehicleId: t04, what: 'specialist1EmployeeId', code: 'ABSENT', employeeId: absentA },
    ]);
    // Each comes with the other's rows as that day allows them, and with the vans of both.
    expect(second.other).toEqual(first.projection?.rows);
    expect(first.other).toEqual(second.projection?.rows);
    for (const answer of [first, second]) {
      expect(answer.vans.map((van) => van.vehicleCode)).toEqual(['ATM-T01', 'ATM-T03', 'ATM-T04']);
    }
    // The people are those of the crew asked for.
    expect(new Set(second.people.map((person) => person.employeeId))).toEqual(
      new Set([specA3, absentA]),
    );
    // Asked without a name it is the first; the board still shows the first alone.
    expect(data<AtmCrewStandingDto>(await standingFor(D_FACTS, A))).toEqual(first);
    expect(
      (
        await call(
          'get',
          `/atm/crew-board/standing?date=${D_FACTS}&branchId=${A}&ordinal=1`,
          orgToken,
        )
      ).status,
    ).toBe(400);

    // The second alone is standing: an unsaved day shows nothing by itself, and it can be loaded.
    await setStanding([]);
    expect((await board(D_SECOND)).projection).toBeNull();
    const alone = data<AtmCrewStandingDto>(await standingFor(D_SECOND, A, orgToken, 'second'));
    expect(alone.projection?.rows).toHaveLength(2);
    expect(alone.other).toEqual([]);
    // Nothing of the crew asked for: the other is not answered, so nothing gives way to nothing.
    expect(data<AtmCrewStandingDto>(await standingFor(D_SECOND, A))).toMatchObject({
      projection: null,
      other: [],
    });
    await setStanding([], A, 'second');
    await setStanding(BASE());
  });

  it('P17 — «ليس ضمن التشغيلة»: off the board’s people, left off the standing crew and named, refused newly seated; a saved seat stays', async () => {
    await setStanding(BASE());
    const unsaved = await board(D_SECOND);
    const saved = await saveDay(unsaved, [sRow(t04, { leaderEmployeeId: specA3 })]);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    await setRole(specA3, 'notInCrew');
    try {
      // Seated on the saved day: named, not of the crew.
      const day = await board(D_SECOND);
      expect(day.people.find((one) => one.employeeId === specA3)).toMatchObject({
        inCrew: false,
        role: 'specialist',
      });
      const row = day.vans.find((van) => van.vehicleId === t04)?.main;
      const kept = await saveDay(day, [
        sRow(t04, { id: row?.id, leaderEmployeeId: specA3, plannedTime: '07:45' }),
      ]);
      expect(kept.status, JSON.stringify(kept.body)).toBe(200);
      const placed = await saveDay(data<AtmCrewBoardDto>(kept), [
        sRow(t03, { leaderEmployeeId: specA3 }),
      ]);
      expect(placed.status).toBe(422);
      expect(JSON.stringify(placed.body)).toContain('NOT_CREW');
      // A standing seat of theirs is left off a day never saved, and said.
      const other = await board(D_THIRD);
      expect(other.projection?.leftOff).toMatchObject([
        { vehicleId: t03, what: 'leaderEmployeeId', code: 'NOT_CREW', employeeId: specA3 },
      ]);
    } finally {
      await setRole(specA3, 'specialist');
    }
  });
});
