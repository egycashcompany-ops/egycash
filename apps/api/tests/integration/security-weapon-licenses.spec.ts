// «رخص السلاح» over real HTTP with real RBAC, and the ADR-042 seam end to end (SEC-3).
//
// What the unit specs cannot see, because they mock what they test through:
//
//   · the manifest registers the collection and mounts the router where it says;
//   · the four keys are four keys — a reader cannot write and a writer cannot delete;
//   · the HALVES rule refuses at the edge, with 400, because a field that does not apply is a
//     malformed request and not a business-rule violation (API Standards: «400 validation ·
//     422 business-rule violation»); the LEAVER rule refuses with 422, because that one is a fact
//     about a person; and the EXPIRY is on neither half's list — both carry it, which is the one
//     place the live data corrected the owner's sheet (123 personal licences hold an expiry);
//   · AND THE POINT OF THE WHOLE SLICE: `employee.weaponLicenseExpiry` on a contract template now
//     prints what the SECURITY register holds, not what the employee record still says. The guard
//     below is planted with 2020-01-01 on `officer.weaponLicense` and 2027-06-30 in the register,
//     and the contract has to print 2027. If that assertion ever flips, the data moved back into
//     HR's aggregate and ADR-042 was undone.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { type SecurityWeaponLicenseDto } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { employeeRepository } from '../../src/modules/hr/employee-management/employees';
import { resolveContractVariables } from '../../src/modules/hr/contracts/contracts/contract-variables';
import { getWeaponLicenceFacts } from '../../src/platform/directory';
import { authService } from '../../src/platform/auth';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';

const URL = '/api/v1/security/weapon-licenses';
const PASSWORD = 'Str0ng#Pass!';
const ACTOR = new Types.ObjectId().toString();

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let readerToken: string;
let clerkToken: string;
let strangerToken: string;
const GUARD = new Types.ObjectId();
const LEAVER = new Types.ObjectId();
const BRANCH = new Types.ObjectId();

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const auth = (token: string): [string, string] => ['Authorization', `Bearer ${token}`];

let users = 0;
const tokenWith = async (permissionKeys: string[]): Promise<string> => {
  users += 1;
  const role = await rbacService.createRole(
    { name: { en: `Weapon role ${users}`, ar: `دور السلاح ${users}` }, permissionKeys },
    ACTOR,
  );
  const { user } = await userService.create(
    {
      email: `weapon-${users}@ecms.local`,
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

/**
 * Two people HR knows: a working guard and somebody who has left.
 *
 * The guard carries a STALE weapon licence on their employee record — the field SEC-3b freezes and
 * SEC-3c removes — so the contract-variable assertion can tell the two stores apart.
 */
const plantPeople = async (): Promise<void> => {
  const department = new Types.ObjectId();
  const common = {
    employeeNumber: '0026',
    personal: {
      fullNameAr: 'محمد أحمد على',
      nationality: 'Egyptian',
      nationalId: '29003141234567',
      birthDate: new Date('1990-03-14T00:00:00.000Z'),
      contact: { primaryPhone: '01000000000', email: null },
      maritalStatus: null,
      education: { level: 'bachelor' },
      military: { status: 'completed' },
      officialAddress: { line1: 'شارع أحمد عرابى', city: 'العجوزة', governorate: 'الجيزة' },
    },
    employment: {
      jobTitleId: new Types.ObjectId(),
      departmentId: department,
      sectionId: null,
      branchId: BRANCH,
      startDate: new Date('2024-01-01T00:00:00.000Z'),
      salary: null,
    },
    branchId: BRANCH,
    departmentId: department,
    sectionId: null,
    userId: null,
    exit: null,
    hiredAt: new Date('2024-01-01T00:00:00.000Z'),
    isDeleted: false,
    deletedAt: null,
    __v: 0,
  };
  await EmployeeModel.collection.insertMany([
    {
      ...common,
      _id: GUARD,
      code: '9910026',
      status: 'active',
      // THE OLD FIELD, deliberately disagreeing with the register (ADR-042's drift window).
      officer: {
        reserveOfficer: false,
        rank: null,
        weaponLicense: { type: 'company', expiry: new Date('2020-01-01T00:00:00.000Z') },
        professionPractice: true,
        retirementDate: null,
      },
    },
    { ...common, _id: LEAVER, code: '9910027', status: 'exited', employeeNumber: '0027' },
  ]);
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
  await plantPeople();
  readerToken = await tokenWith(['weaponLicense.view']);
  clerkToken = await tokenWith([
    'weaponLicense.view',
    'weaponLicense.create',
    'weaponLicense.edit',
    'weaponLicense.delete',
  ]);
  strangerToken = await tokenWith(['securityEmployee.view']);
}, 120_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

/** Files a company licence for the guard and returns it — the fixture most tests start from. */
const fileCompanyLicence = async (expiresAt = '2027-06-30'): Promise<SecurityWeaponLicenseDto> => {
  const res = await request(app)
    .post(URL)
    .set(...auth(clerkToken))
    .send({
      employeeId: GUARD.toString(),
      ownership: 'company',
      kind: 'secured',
      weaponRef: 'W-991',
      issuedAt: '2024-01-01',
      expiresAt,
    });
  expect(res.status).toBe(201);
  return data<SecurityWeaponLicenseDto>(res);
};

describe('the four keys are four keys', () => {
  it('refuses an unauthenticated read and a reader without the grant', async () => {
    expect((await request(app).get(URL)).status).toBe(401);
    expect(
      (
        await request(app)
          .get(URL)
          .set(...auth(strangerToken))
      ).status,
    ).toBe(403);
  });

  it('will not let a reader file a licence', async () => {
    const res = await request(app)
      .post(URL)
      .set(...auth(readerToken))
      .send({ employeeId: GUARD.toString(), ownership: 'personal' });

    expect(res.status).toBe(403);
  });

  it('will not let a reader delete one', async () => {
    const licence = await fileCompanyLicence();
    const res = await request(app)
      .delete(`${URL}/${licence.id}`)
      .set(...auth(readerToken));

    expect(res.status).toBe(403);
  });
});

describe('POST /security/weapon-licenses', () => {
  it('files a company licence and denormalizes the holder’s code', async () => {
    const licence = await fileCompanyLicence();

    expect(licence.employeeCode).toBe('9910026');
    expect(licence.employeeNameAr).toBe('محمد أحمد على');
    expect(licence.ownership).toBe('company');
    expect(licence.kind).toBe('secured');
    expect(licence.expiresAt).toBe('2027-06-30');
    // The personal half is absent, not false.
    expect(licence.militaryExemption).toBeNull();
    expect(licence.renewed).toBeNull();
  });

  it('ACCEPTS a personal licence carrying an expiry date — the expiry is both halves\u2019', async () => {
    // The owner's sheet prints the expiry under «عهدة الشركة» only, and an earlier draft refused
    // it here with a 400. The live employee records hold 123 personal licences WITH an expiry, 83
    // of them already past, and the owner confirmed a personal licence expires too. This is the
    // spec that stops the stricter reading coming back and taking 123 real dates with it.
    const res = await request(app)
      .post(URL)
      .set(...auth(clerkToken))
      .send({
        employeeId: GUARD.toString(),
        ownership: 'personal',
        expiresAt: '2027-06-30',
        militaryExemption: true,
      });

    expect(res.status).toBe(201);
    const licence = data<SecurityWeaponLicenseDto>(res);
    expect(licence.expiresAt).toBe('2027-06-30');
    expect(licence.militaryExemption).toBe(true);
    // The company-only half is still absent, which is what the halves rule is actually for.
    expect(licence.kind).toBeNull();
    // Null because none was SENT, not because this half may not carry one — see the next spec.
    expect(licence.issuedAt).toBeNull();
  });

  it('ACCEPTS a personal licence carrying an ISSUE date — the issue date is both halves\u2019', async () => {
    // The owner's «بيان كشف السلاح» prints the issue date under «عهدة الشركة» only, and an earlier
    // draft refused it here with a 400. Then his own sheets refused that reading: 33 of their 251
    // rows carry «إعفاء ق . م» — a personal-half fact — TOGETHER with «تاريخ الاصدار». Asked which
    // of the two to drop, he refused the question: «انا عاوزها زي مهي كدا دي مش اخطاء»
    // (2026-12-28). A licence is issued on a day whoever filed for it, and this spec is what stops
    // the stricter reading coming back and taking 33 real dates with it.
    const res = await request(app)
      .post(URL)
      .set(...auth(clerkToken))
      .send({
        employeeId: GUARD.toString(),
        ownership: 'personal',
        issuedAt: '2024-01-01',
        militaryExemption: true,
      });

    expect(res.status).toBe(201);
    const licence = data<SecurityWeaponLicenseDto>(res);
    expect(licence.issuedAt).toBe('2024-01-01');
    expect(licence.militaryExemption).toBe(true);
    // «مؤمنة/مؤقتة» is still company-only: the data never argued with that half of the rule.
    expect(licence.kind).toBeNull();
  });

  it('refuses a company licence carrying «إعفاء ق م» (400)', async () => {
    const res = await request(app)
      .post(URL)
      .set(...auth(clerkToken))
      .send({ employeeId: GUARD.toString(), ownership: 'company', militaryExemption: true });

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('militaryExemption');
  });

  it('refuses a licence for somebody who has left (422)', async () => {
    const res = await request(app)
      .post(URL)
      .set(...auth(clerkToken))
      .send({ employeeId: LEAVER.toString(), ownership: 'personal', militaryExemption: true });

    // 422: nothing is malformed. The company does not extract a licence for somebody who left.
    expect(res.status).toBe(422);
  });

  it('refuses an employee HR does not know (400)', async () => {
    const res = await request(app)
      .post(URL)
      .set(...auth(clerkToken))
      .send({ employeeId: new Types.ObjectId().toString(), ownership: 'personal' });

    expect(res.status).toBe(400);
  });

  it('files a personal licence with its own two fields and no date on file', async () => {
    const res = await request(app)
      .post(URL)
      .set(...auth(clerkToken))
      .send({
        employeeId: GUARD.toString(),
        ownership: 'personal',
        militaryExemption: true,
        renewed: false,
      });

    expect(res.status).toBe(201);
    const licence = data<SecurityWeaponLicenseDto>(res);
    expect(licence.militaryExemption).toBe(true);
    expect(licence.renewed).toBe(false);
    // Null because none was given, not because the half forbids it.
    expect(licence.expiresAt).toBeNull();
    expect(licence.kind).toBeNull();
  });
});

describe('PATCH /security/weapon-licenses/:id', () => {
  it('clears the company-only half on a correction and KEEPS the expiry', async () => {
    const filed = await fileCompanyLicence();
    const res = await request(app)
      .patch(`${URL}/${filed.id}`)
      .set(...auth(clerkToken))
      .send({
        ownership: 'personal',
        expiresAt: '2027-06-30',
        militaryExemption: true,
        version: filed.version,
      });

    expect(res.status).toBe(200);
    const corrected = data<SecurityWeaponLicenseDto>(res);
    expect(corrected.ownership).toBe('personal');
    // «مؤمنة/مؤقتة» means nothing on a personal licence, so it goes.
    expect(corrected.kind).toBeNull();
    // The issue date goes too, but for a different reason: a PATCH REPLACES the halves, and this
    // one sent none. The next spec is the proof that sending one keeps it.
    expect(corrected.issuedAt).toBeNull();
    expect(corrected.militaryExemption).toBe(true);
    // The expiry is both halves', so a correction does not throw away the date the sweep reads.
    expect(corrected.expiresAt).toBe('2027-06-30');
  });

  it('KEEPS an issue date sent with a correction to personal', async () => {
    // The owner's 33 rows again, arriving by correction rather than by creation: a company licence
    // re-filed as personal with «إعفاء ق . م» must be able to carry its «تاريخ الاصدار» across.
    const filed = await fileCompanyLicence();
    const res = await request(app)
      .patch(`${URL}/${filed.id}`)
      .set(...auth(clerkToken))
      .send({
        ownership: 'personal',
        issuedAt: '2024-01-01',
        militaryExemption: true,
        version: filed.version,
      });

    expect(res.status).toBe(200);
    const corrected = data<SecurityWeaponLicenseDto>(res);
    expect(corrected.ownership).toBe('personal');
    expect(corrected.issuedAt).toBe('2024-01-01');
    expect(corrected.militaryExemption).toBe(true);
    expect(corrected.kind).toBeNull();
  });

  it('refuses a stale version (409)', async () => {
    const filed = await fileCompanyLicence();
    const res = await request(app)
      .patch(`${URL}/${filed.id}`)
      .set(...auth(clerkToken))
      .send({ ownership: 'company', kind: 'temporary', version: filed.version + 7 });

    expect(res.status).toBe(409);
  });
});

describe('DELETE /security/weapon-licenses/:id', () => {
  it('takes the licence out of the register', async () => {
    const filed = await fileCompanyLicence();
    expect(
      (
        await request(app)
          .delete(`${URL}/${filed.id}`)
          .set(...auth(clerkToken))
      ).status,
    ).toBe(204);

    const after = await request(app)
      .get(`${URL}/${filed.id}`)
      .set(...auth(readerToken));
    expect(after.status).toBe(404);
  });
});

describe('GET /security/weapon-licenses', () => {
  it('finds a licence by the holder’s employee code', async () => {
    await fileCompanyLicence();
    const res = await request(app)
      .get(`${URL}?search=9910026`)
      .set(...auth(readerToken));

    expect(res.status).toBe(200);
    const rows = data<SecurityWeaponLicenseDto[]>(res);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.employeeCode === '9910026')).toBe(true);
  });

  it('lists one holder’s licences through /by-employee', async () => {
    await fileCompanyLicence();
    const res = await request(app)
      .get(`${URL}/by-employee/${GUARD.toString()}`)
      .set(...auth(readerToken));

    expect(res.status).toBe(200);
    expect(data<SecurityWeaponLicenseDto[]>(res).length).toBeGreaterThan(0);
  });

  it('refuses an unknown query key rather than ignoring it (400)', async () => {
    const res = await request(app)
      .get(`${URL}?ownedBy=company`)
      .set(...auth(readerToken));

    expect(res.status).toBe(400);
  });
});

describe('ADR-042 — the seam, and what a contract prints', () => {
  it('answers the live licence through the platform directory', async () => {
    await fileCompanyLicence('2028-12-31');
    const facts = await getWeaponLicenceFacts(GUARD.toString());

    // Proof that `registerWeaponLicenceSeam()` ran at module load: nothing in this file registered
    // it, and `platform/directory` knows nothing about Security.
    expect(facts?.expiresAt).toBe('2028-12-31');
    expect(facts?.ownership).toBe('company');
  });

  it('prints the SECURITY register’s expiry on a contract, not the employee record’s', async () => {
    await fileCompanyLicence('2028-12-31');
    const employee = await employeeRepository.findById(GUARD.toString());
    expect(employee).not.toBeNull();
    // The old field still says 2020 — and must not be what the document shows.
    expect(employee?.officer?.weaponLicense?.expiry?.getUTCFullYear()).toBe(2020);

    const { values } = await resolveContractVariables(['employee.weaponLicenseExpiry'], {
      employee: employee as NonNullable<typeof employee>,
      code: 'CT-0001',
      startDate: '2026-01-01',
      endDate: null,
      language: 'ar',
      overrides: {},
      overriddenBy: null,
    });

    // «تاريخ انتهاء رخصة السلاح», as the company's papers write a date.
    expect(values[0]?.value).toBe('31/12/2028');
  });

  it('prints nothing for somebody with no licence in the register', async () => {
    const employee = await employeeRepository.findById(LEAVER.toString());
    const { values } = await resolveContractVariables(['employee.weaponLicenseExpiry'], {
      employee: employee as NonNullable<typeof employee>,
      code: 'CT-0002',
      startDate: '2026-01-01',
      endDate: null,
      language: 'ar',
      overrides: {},
      overriddenBy: null,
    });

    // An empty line, never an invented date: the optional-variable report then says it was blank.
    expect(values[0]?.value).toBe('');
  });
});
