// «بيانات الموظف الرئيسية» over real HTTP with real RBAC (SEC-1).
//
// What the unit spec cannot see, because it mocks the seam it is testing through: that the module
// manifest actually registers, that the route is mounted where the manifest says, that RBAC gates
// it, and — the point of the whole slice — that HR's registration on the identity-facts seam
// really answers with the four facts the register prints. A mocked lookup proves the mapping; only
// this proves the wiring.
//
// The national ID is the reason this file exists at all. `securityEmployee.view` opens the page
// and shows `290*******4567`; `securityEmployee.viewSensitive` is a SECOND grant, and only it
// prints fourteen digits (Security Architecture §3). If those two ever collapse into one, this
// spec is what says so.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { type SecurityEmployeeDto } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { authService } from '../../src/platform/auth';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';

const URL = '/api/v1/security/employees';
const PASSWORD = 'Str0ng#Pass!';
const ACTOR = new Types.ObjectId().toString();
const NATIONAL_ID = '29003141234567';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let viewerToken: string;
let sensitiveToken: string;
let strangerToken: string;
const EMPLOYEE = new Types.ObjectId();

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const auth = (token: string): [string, string] => ['Authorization', `Bearer ${token}`];

let users = 0;
/** A user holding exactly `permissionKeys` at organization scope, and a token signed for them. */
const tokenWith = async (permissionKeys: string[]): Promise<string> => {
  users += 1;
  const role = await rbacService.createRole(
    { name: { en: `Security role ${users}`, ar: `دور الأمن ${users}` }, permissionKeys },
    ACTOR,
  );
  const { user } = await userService.create(
    {
      email: `security-${users}@ecms.local`,
      firstName: { ar: 'م', en: 'S' },
      lastName: { ar: 'م', en: 'S' },
      locale: 'en',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  const userId = String(user._id);
  await userService.setPassword(userId, PASSWORD, 'passwordReset');
  await userService.forceActivate(userId);
  await rbacService.ensureAssignment(userId, String(role._id), 'organization');
  return authService.signAccessToken(userId, new Types.ObjectId().toString(), 0);
};

/** One guard, written as HR stores one — with the four facts the security register prints. */
const plantGuard = async (): Promise<void> => {
  const department = new Types.ObjectId();
  const branch = new Types.ObjectId();
  await EmployeeModel.collection.insertOne({
    _id: EMPLOYEE,
    employeeNumber: '0026',
    code: '9910026',
    status: 'active',
    personal: {
      fullNameAr: 'محمد أحمد على',
      nationalId: NATIONAL_ID,
      birthDate: new Date('1990-03-14T00:00:00.000Z'),
      education: { level: 'bachelor' },
      military: { status: 'completed' },
      officialAddress: { line1: 'شارع أحمد عرابى', city: 'العجوزة', governorate: 'الجيزة' },
    },
    employment: {
      jobTitleId: new Types.ObjectId(),
      departmentId: department,
      sectionId: null,
      branchId: branch,
    },
    branchId: branch,
    departmentId: department,
    sectionId: null,
    userId: null,
    exit: null,
    hiredAt: new Date('2024-01-01T00:00:00.000Z'),
    isDeleted: false,
    deletedAt: null,
    __v: 0,
  });
};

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
  await plantGuard();
  viewerToken = await tokenWith(['securityEmployee.view']);
  sensitiveToken = await tokenWith(['securityEmployee.view', 'securityEmployee.viewSensitive']);
  strangerToken = await tokenWith(['auditLog.view']);
}, 120_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('GET /security/employees — the security register', () => {
  it('is refused without the grant, and unauthenticated', async () => {
    expect((await request(app).get(URL).set(...auth(strangerToken))).status).toBe(403);
    expect((await request(app).get(URL)).status).toBe(401);
  });

  it('masks the national ID for a reader who holds only view', async () => {
    const res = await request(app).get(URL).set(...auth(viewerToken));

    expect(res.status).toBe(200);
    const rows = data<SecurityEmployeeDto[]>(res);
    const guard = rows.find((row) => row.code === '9910026');
    expect(guard?.nationalId).toBe('290*******4567');
    expect(guard?.nationalIdUnmasked).toBe(false);
  });

  it('prints the four identity facts HR registered on the seam', async () => {
    const res = await request(app).get(URL).set(...auth(sensitiveToken));

    const guard = data<SecurityEmployeeDto[]>(res).find((row) => row.code === '9910026');
    // The whole point of the §2.1 seam extension: these three travel with the national ID.
    expect(guard?.nationalId).toBe(NATIONAL_ID);
    expect(guard?.nationalIdUnmasked).toBe(true);
    expect(guard?.birthDate).toBe('1990-03-14');
    expect(guard?.educationLevel).toBe('bachelor');
    expect(guard?.militaryStatus).toBe('completed');
    // And the roster facts the directory already carried.
    expect(guard?.fullNameAr).toBe('محمد أحمد على');
    expect(guard?.address).toBe('شارع أحمد عرابى، العجوزة');
  });

  // 400, not 422: the query is malformed, and a malformed request is not a business-rule
  // violation (API Standards §: «400 validation · 422 business-rule violation»).
  it('refuses an unknown query key rather than ignoring it', async () => {
    const res = await request(app)
      .get(`${URL}?nationalId=29003141234567`)
      .set(...auth(viewerToken));

    expect(res.status).toBe(400);
  });
});

describe('GET /security/employees/:employeeId — one security file', () => {
  it('returns the person, masked according to the reader’s grant', async () => {
    const masked = await request(app)
      .get(`${URL}/${EMPLOYEE.toString()}`)
      .set(...auth(viewerToken));
    const full = await request(app)
      .get(`${URL}/${EMPLOYEE.toString()}`)
      .set(...auth(sensitiveToken));

    expect(data<SecurityEmployeeDto>(masked).nationalId).toBe('290*******4567');
    expect(data<SecurityEmployeeDto>(full).nationalId).toBe(NATIONAL_ID);
  });

  it('404s for somebody who is not an employee', async () => {
    const res = await request(app)
      .get(`${URL}/${new Types.ObjectId().toString()}`)
      .set(...auth(viewerToken));

    expect(res.status).toBe(404);
  });

  it('400s on an id that is not an ObjectId', async () => {
    const res = await request(app)
      .get(`${URL}/not-an-id`)
      .set(...auth(viewerToken));

    expect(res.status).toBe(400);
  });
});
