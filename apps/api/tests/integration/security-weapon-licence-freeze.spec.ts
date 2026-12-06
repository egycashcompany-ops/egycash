// SEC-3b — HR's weapon-licence field is frozen (ADR-042, the *migrate* step).
//
// Two rules, and the second is the one that would lose data quietly:
//
//   · HR'S OFFICER ENDPOINT NO LONGER ACCEPTS THE FIELD. The schema is `.strict()`, so a client
//     still sending `weaponLicense` gets a 400 naming it, rather than a write that disagrees with
//     the Security register.
//   · AND AN UNRELATED OFFICER EDIT MUST NOT WIPE IT. `updateOfficer` replaces the officer block
//     WHOLE. With the field gone from the input, reading it from there would write null — so
//     somebody correcting a rank would silently erase the stored licence, and the ADR-042 backfill
//     would then have nothing left to migrate. It is carried over from the stored record instead,
//     and this spec is what says so.
//
// The field is frozen, not removed: SEC-3c removes it. Until then it is still on the document, so
// a rollback to SEC-3 needs no database rollback.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { type EmployeeDto } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { employeeRepository } from '../../src/modules/hr/employee-management/employees';
import { authService } from '../../src/platform/auth';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';

const PASSWORD = 'Str0ng#Pass!';
const ACTOR = new Types.ObjectId().toString();
const GUARD = new Types.ObjectId();
const BRANCH = new Types.ObjectId();

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let token: string;

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const auth = (): [string, string] => ['Authorization', `Bearer ${token}`];
const url = () => `/api/v1/hr/employees/${GUARD.toString()}/officer`;

/** The officer block as it stands before each test — fetched so the version is current. */
const current = async () => {
  const employee = await employeeRepository.findById(GUARD.toString());
  if (employee === null) throw new Error('the planted guard is missing');
  return employee;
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

  // Through the MODEL, not `collection.insertOne`: a raw insert skips every schema default and
  // the timestamps, and the employee mapper reads optional dates with a `null` check that
  // `undefined` walks straight past.
  await EmployeeModel.create([
    {
      _id: GUARD,
      employeeNumber: '0026',
      code: '9910026',
      status: 'active',
      personal: {
        fullNameAr: 'محمد أحمد على',
        searchName: 'محمد احمد على',
        nationality: 'Egyptian',
        nationalId: '29003141234567',
        contact: { primaryPhone: '01000000000', email: null },
      },
      employment: {
        jobTitleId: new Types.ObjectId(),
        departmentId: new Types.ObjectId(),
        sectionId: null,
        branchId: BRANCH,
        startDate: new Date('2024-01-01T00:00:00.000Z'),
        salary: null,
        employmentType: 'fullTime',
        probationMonths: 3,
      },
      // THE FROZEN FIELD, with a value on it — which is the whole point of this file.
      officer: {
        reserveOfficer: true,
        rank: 'عميد',
        weaponLicense: { type: 'company', expiry: new Date('2027-06-30T00:00:00.000Z') },
        professionPractice: true,
        retirementDate: null,
      },
      branchId: BRANCH,
      departmentId: new Types.ObjectId(),
      sectionId: null,
      userId: null,
      exit: null,
      hiredAt: new Date('2024-01-01T00:00:00.000Z'),
      employmentPeriods: [
        { hiredAt: new Date('2024-01-01T00:00:00.000Z'), exitedAt: null, exitType: null },
      ],
    },
  ]);

  const role = await rbacService.createRole(
    {
      name: { en: 'HR officer editor', ar: 'محرر بيانات الضباط' },
      permissionKeys: ['employee.view', 'employee.viewOfficer', 'employee.manageOfficer'],
    },
    ACTOR,
  );
  const { user } = await userService.create(
    {
      email: 'officer-freeze@ecms.local',
      firstName: { ar: 'م', en: 'H' },
      lastName: { ar: 'م', en: 'R' },
      locale: 'en',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  const userId = String(user._id);
  await userService.setPassword(userId, PASSWORD, 'passwordReset');
  await userService.forceActivate(userId);
  await rbacService.ensureAssignment(userId, String(role._id), 'organization');
  token = authService.signAccessToken(userId, new Types.ObjectId().toString(), 0);
}, 120_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('PATCH /hr/employees/:id/officer — the weapon licence is frozen', () => {
  it('refuses a request that still carries weaponLicense (400, field named)', async () => {
    const before = await current();
    const res = await request(app)
      .patch(url())
      .set(...auth())
      .send({
        reserveOfficer: true,
        rank: 'عميد',
        professionPractice: true,
        weaponLicense: { type: 'personal' },
        version: before.__v,
      });

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('weaponLicense');
  });

  it('KEEPS the stored licence when an unrelated officer field is edited', async () => {
    const before = await current();
    expect(before.officer?.weaponLicense?.type).toBe('company');

    const res = await request(app)
      .patch(url())
      .set(...auth())
      .send({
        reserveOfficer: true,
        // The only change: the rank.
        rank: 'لواء',
        professionPractice: true,
        version: before.__v,
      });

    expect(res.status).toBe(200);
    const after = await current();
    expect(after.officer?.rank).toBe('لواء');
    // The regression this file exists for. Taking the licence from the input — which no longer
    // carries one — would write null here and lose it for good.
    expect(after.officer?.weaponLicense?.type).toBe('company');
    expect(after.officer?.weaponLicense?.expiry?.toISOString().slice(0, 10)).toBe('2027-06-30');
  });

  it('still SHOWS the frozen value, so nobody thinks it was deleted', async () => {
    const res = await request(app)
      .get(`/api/v1/hr/employees/${GUARD.toString()}`)
      .set(...auth());

    expect(res.status).toBe(200);
    // Read-only, pointing at the Security register — the officer card says where it lives now.
    expect(data<EmployeeDto>(res).officer?.weaponLicense?.type).toBe('company');
  });
});
