// SEC-2a — the professional-licence packet's four letters, over real HTTP and a real database.
//
// The thing this file is really here to prove is the SECOND GRANT. A letter prints fourteen
// unmasked digits for every person it names, so `/security/licence-letters` demands
// `securityEmployee.viewSensitive` on top of its own `generate` — otherwise producing a letter
// would be the way to read a national ID the register itself masks. A clerk who may generate but
// may not see the column is refused, and that is asserted before anything else.
//
// After that: the four facts come from the directory seams and nowhere else; the rows are frozen
// at generation, so a letter filed last week still says what it said; «م» follows the order the
// clerk listed people in; and a gap in HR's record does not refuse the letter, it is reported.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { type SecurityLicenceLetterDto } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import {
  EmployeeModel,
  type EmployeeDoc,
} from '../../src/modules/hr/employee-management/employees/employee.model';
import { branchService, departmentService, jobTitleService } from '../../src/platform/organization';
import { authService } from '../../src/platform/auth';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';

const PASSWORD = 'Str0ng#Pass!';
const ACTOR = new Types.ObjectId().toString();

const GUARD = new Types.ObjectId();
const SECOND = new Types.ObjectId();
const THIRD = new Types.ObjectId();
const GAPPY = new Types.ObjectId();
const LEAVER = new Types.ObjectId();
const OTHER_BRANCH_GUARD = new Types.ObjectId();

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let branchId = new Types.ObjectId();
let otherBranchId = new Types.ObjectId();
let departmentId = new Types.ObjectId();
let jobTitleId = new Types.ObjectId();

/** Tokens: the full clerk, one without the sensitive grant, one who may only read. */
let fullToken = '';
let noSensitiveToken = '';
let readerToken = '';
/** A clerk whose grants reach ONE branch only. */
let branchClerkToken = '';

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;

const employee = (
  id: Types.ObjectId,
  code: string,
  nameAr: string,
  over: {
    nationalId?: string | null;
    address?: boolean;
    status?: string;
    branch?: Types.ObjectId;
  } = {},
) => ({
  _id: id,
  employeeNumber: code.slice(-4),
  code,
  status: over.status ?? 'active',
  personal: {
    fullNameAr: nameAr,
    searchName: nameAr,
    nationality: 'Egyptian',
    // Born 1990-01-01 in Dakahlia (12); with a code ending «00SK» it is the reserved synthetic shape.
    nationalId: over.nationalId === undefined ? `2900101120${code.slice(-4)}` : over.nationalId,
    contact: { primaryPhone: '01000000000', email: null },
    ...(over.address === false
      ? {}
      : {
          officialAddress: {
            line1: '12 شارع أحمد عرابي',
            city: 'العجوزة',
            governorate: 'الجيزة',
          },
        }),
  },
  employment: {
    jobTitleId,
    departmentId,
    sectionId: null,
    branchId: over.branch ?? branchId,
    startDate: new Date('2024-01-01T00:00:00.000Z'),
    salary: null,
    employmentType: 'fullTime',
    probationMonths: 3,
  },
  officer: null,
  branchId: over.branch ?? branchId,
  departmentId,
  sectionId: null,
  userId: null,
  exit: null,
  hiredAt: new Date('2024-01-01T00:00:00.000Z'),
  employmentPeriods: [
    { hiredAt: new Date('2024-01-01T00:00:00.000Z'), exitedAt: null, exitType: null },
  ],
});

const mkUser = async (
  email: string,
  permissionKeys: string[],
  scope: 'branch' | 'organization' = 'organization',
) => {
  const role = await rbacService.createRole(
    { name: { en: email, ar: email }, permissionKeys },
    ACTOR,
  );
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'ع', en: 'S' },
      lastName: { ar: 'ع', en: 'E' },
      locale: 'en',
      organization: {
        branchId: scope === 'organization' ? null : String(branchId),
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

const generate = (token: string, kind: string, employeeIds: Types.ObjectId[]) =>
  request(app)
    .post('/api/v1/security/licence-letters')
    .set('Authorization', `Bearer ${token}`)
    .send({ kind, employeeIds: employeeIds.map((id) => id.toString()) });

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

  const branch = await branchService.create(
    { code: 'LET', name: { ar: 'فرع المهندسين', en: 'Mohandessin' } },
    ACTOR,
  );
  branchId = branch._id as Types.ObjectId;
  const other = await branchService.create(
    { code: 'LET2', name: { ar: 'فرع طنطا', en: 'Tanta' } },
    ACTOR,
  );
  otherBranchId = other._id as Types.ObjectId;
  const department = await departmentService.create(
    { code: 'LET-SEC', name: { ar: 'الأمن', en: 'Security' }, branchId: String(branchId) },
    ACTOR,
  );
  departmentId = department._id as Types.ObjectId;

  // The seat's NAME is what a letter prints under «الوظيفــه», so it comes from the catalogue.
  const seat = await jobTitleService.create(
    { code: 'LET-GUARD', name: { ar: 'حارس أمن', en: 'Security guard' }, jobGrade: 'G1' },
    ACTOR,
  );
  jobTitleId = seat._id as Types.ObjectId;

  await EmployeeModel.create([
    employee(GUARD, '9910031', 'محمود محمد محمود'),
    employee(SECOND, '9910032', 'سامح فؤاد إبراهيم'),
    employee(THIRD, '9910033', 'كريم عادل سعيد'),
    // Nothing on file but a name: no national ID, no address.
    employee(GAPPY, '9910034', 'أيمن إسماعيل', { nationalId: null, address: false }),
    employee(LEAVER, '9910035', 'طارق حسن', { status: 'exited' }),
    employee(OTHER_BRANCH_GUARD, '9910036', 'وجدي سليمان', { branch: otherBranchId }),
  ] as Partial<EmployeeDoc>[]);

  fullToken = await mkUser('letters-full@ecms.local', [
    'securityLicenceLetter.view',
    'securityLicenceLetter.generate',
    'securityEmployee.viewSensitive',
  ]);
  noSensitiveToken = await mkUser('letters-nosens@ecms.local', [
    'securityLicenceLetter.view',
    'securityLicenceLetter.generate',
  ]);
  readerToken = await mkUser('letters-reader@ecms.local', ['securityLicenceLetter.view']);
  branchClerkToken = await mkUser(
    'letters-branch@ecms.local',
    [
      'securityLicenceLetter.view',
      'securityLicenceLetter.generate',
      'securityEmployee.viewSensitive',
    ],
    'branch',
  );
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('who may produce a letter', () => {
  it('refuses a clerk who may generate but may NOT see a national ID (403)', async () => {
    // The rule this file exists for. The letter prints the column; the column has a grant.
    const res = await generate(noSensitiveToken, 'companyRequestSigned', [GUARD]);
    expect(res.status).toBe(403);
  });

  it('refuses a reader who may only read the register (403)', async () => {
    expect((await generate(readerToken, 'companyRequestSigned', [GUARD])).status).toBe(403);
  });

  it('refuses a branch clerk naming somebody from another branch (403)', async () => {
    // Otherwise the letter would be the way around the register's own branch scope — and it is a
    // national ID at the end of it.
    expect(
      (await generate(branchClerkToken, 'companyRequestSigned', [OTHER_BRANCH_GUARD])).status,
    ).toBe(403);
    // Their own branch is fine.
    expect((await generate(branchClerkToken, 'companyRequestSigned', [GUARD])).status).toBe(201);
  });

  it('refuses an unauthenticated request (401)', async () => {
    const res = await request(app)
      .post('/api/v1/security/licence-letters')
      .send({ kind: 'companyRequest', employeeIds: [GUARD.toString()] });
    expect(res.status).toBe(401);
  });
});

describe('what it refuses about the people named', () => {
  it('400 for an id HR does not know, naming the field', async () => {
    const res = await generate(fullToken, 'companyRequestSigned', [new Types.ObjectId()]);
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('employeeIds');
  });

  it('422 for somebody who has left — that request should not be made', async () => {
    const res = await generate(fullToken, 'companyRequestSigned', [LEAVER]);
    expect(res.status).toBe(422);
  });

  it('400 for two people on a letter signed for one', async () => {
    expect((await generate(fullToken, 'stationReferral', [GUARD, SECOND])).status).toBe(400);
  });
});

describe('the letter it produces', () => {
  it('prints the four facts, read from the directory seams', async () => {
    const res = await generate(fullToken, 'companyRequestSigned', [GUARD]);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const letter = data<SecurityLicenceLetterDto>(res);
    expect(letter.rows).toHaveLength(1);
    expect(letter.rows[0]).toMatchObject({
      seq: 1,
      code: '9910031',
      fullNameAr: 'محمود محمد محمود',
      nationalId: '29001011200031',
      jobTitleAr: 'حارس أمن',
    });
    // The address as the screens print it: the official one, line and city.
    expect(letter.rows[0]?.address).toContain('شارع أحمد عرابي');
    expect(letter.incomplete).toEqual([]);
  });

  it('numbers «م» in the order the clerk listed them, not by code', async () => {
    const res = await generate(fullToken, 'companyRequest', [THIRD, GUARD, SECOND]);
    expect(res.status).toBe(201);
    const letter = data<SecurityLicenceLetterDto>(res);
    expect(letter.rows.map((row) => [row.seq, row.code])).toEqual([
      [1, '9910033'],
      [2, '9910031'],
      [3, '9910032'],
    ]);
  });

  it('names the gaps instead of refusing — a clerk can see what to go and fix', async () => {
    const res = await generate(fullToken, 'companyRequestSigned', [GAPPY]);
    expect(res.status).toBe(201);
    const letter = data<SecurityLicenceLetterDto>(res);
    expect(letter.rows[0]?.nationalId).toBeNull();
    expect(letter.incomplete).toEqual([
      { employeeId: GAPPY.toString(), missing: ['nationalId', 'address'] },
    ]);
  });

  it('serves the letter as a printable page — the export path with no PDF driver', async () => {
    const letter = data<SecurityLicenceLetterDto>(
      await generate(fullToken, 'criminalRecordCheck', [SECOND]),
    );
    const print = await request(app)
      .get(`/api/v1/security/licence-letters/${letter.id}/print`)
      .set('Authorization', `Bearer ${fullToken}`);
    expect(print.status).toBe(200);
    expect(print.text).toContain('<!doctype html>');
    expect(print.text).toContain('سامح فؤاد إبراهيم');
    expect(print.text).toContain('التسجيل الجنائي');
  });
});

describe('the register of what has been filed', () => {
  it('finds a batch sheet from ANY of the people it names', async () => {
    const letter = data<SecurityLicenceLetterDto>(
      await generate(fullToken, 'companyRequest', [GUARD, SECOND, THIRD]),
    );
    for (const person of [GUARD, SECOND, THIRD]) {
      const res = await request(app)
        .get(`/api/v1/security/licence-letters?employeeId=${person.toString()}`)
        .set('Authorization', `Bearer ${fullToken}`);
      expect(res.status).toBe(200);
      expect(
        data<SecurityLicenceLetterDto[]>(res).some((row) => row.id === letter.id),
        person.toString(),
      ).toBe(true);
    }
  });

  it('is readable by a clerk who may only read, and narrows by kind', async () => {
    const res = await request(app)
      .get('/api/v1/security/licence-letters?kind=criminalRecordCheck')
      .set('Authorization', `Bearer ${readerToken}`);
    expect(res.status).toBe(200);
    const rows = data<SecurityLicenceLetterDto[]>(res);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.kind === 'criminalRecordCheck')).toBe(true);
  });

  it('KEEPS what was printed when the person’s record changes afterwards', async () => {
    // The snapshot rule (`letter.model.ts`). A letter filed at a police station said what it
    // said; moving house next week does not edit the paper they hold.
    const letter = data<SecurityLicenceLetterDto>(
      await generate(fullToken, 'companyRequestSigned', [THIRD]),
    );
    const before = letter.rows[0]?.address;
    expect(before).toContain('شارع أحمد عرابي');

    await EmployeeModel.updateOne(
      { _id: THIRD },
      { $set: { 'personal.officialAddress.line1': '99 شارع آخر' } },
    );

    const again = await request(app)
      .get(`/api/v1/security/licence-letters/${letter.id}`)
      .set('Authorization', `Bearer ${fullToken}`);
    expect(again.status).toBe(200);
    expect(data<SecurityLicenceLetterDto>(again).rows[0]?.address).toBe(before);
    // And a NEW letter reads the new address — the freeze is of the paper, not of the person.
    const fresh = data<SecurityLicenceLetterDto>(
      await generate(fullToken, 'companyRequestSigned', [THIRD]),
    );
    expect(fresh.rows[0]?.address).toContain('99 شارع آخر');
  });
});
