// SEC-2 — the professional-licence register, over real HTTP and a real database.
//
// What this file is here to prove, in the order it matters:
//
//   1. THE FILE OPENS ITSELF ON APPOINTMENT (§5.1). The module subscribes to `hr.employee.created`
//      and nothing else; a guard hired today has an empty cycle in `notStarted` without anybody
//      pressing anything. Asserted by emitting the real event through the real bus, so the
//      manifest's wiring is what is tested rather than a direct call to the service.
//   2. THE CHAIN HOLDS. Forward one step at a time, a refusal only from the two steps the station
//      holds, one step back as a correction, and 422 for anything else — the whole of «موقف
//      إستخراج الرخصة» (§9 Q3).
//   3. A REFUSAL AND A CORRECTION SAY WHY. Both are 400 without a reason.
//   4. ONE LIVE CYCLE PER PERSON, so «فين رخصة فلان؟» has one answer — and a new cycle once the
//      old one ended.
//   5. «منتهية» IS DERIVED. A licence whose expiry is behind today reads as expired without
//      anything having run.
//   6. SEC-2a's LETTERS FILE THEMSELVES against the cycle they were produced for.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { type SecurityProfessionalLicenceDto } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { emit } from '../../src/platform/kernel/event-bus';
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
const HIRED = new Types.ObjectId();
const LEAVER = new Types.ObjectId();
const OTHER_BRANCH = new Types.ObjectId();
const LAPSED = new Types.ObjectId();

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let branchId = new Types.ObjectId();
let otherBranchId = new Types.ObjectId();
let departmentId = new Types.ObjectId();
let jobTitleId = new Types.ObjectId();

let clerk = '';
let reader = '';
let branchClerk = '';
let letterClerk = '';

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const auth = (token: string): [string, string] => ['Authorization', `Bearer ${token}`];

const employee = (
  id: Types.ObjectId,
  code: string,
  nameAr: string,
  over: { status?: string; branch?: Types.ObjectId } = {},
) => ({
  _id: id,
  employeeNumber: code.slice(-4),
  code,
  status: over.status ?? 'active',
  personal: {
    fullNameAr: nameAr,
    searchName: nameAr,
    nationality: 'Egyptian',
    nationalId: `2900101120${code.slice(-4)}`,
    contact: { primaryPhone: '01000000000', email: null },
    officialAddress: { line1: '12 شارع أحمد عرابي', city: 'العجوزة', governorate: 'الجيزة' },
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

const openCycle = (token: string, employeeId: Types.ObjectId) =>
  request(app)
    .post('/api/v1/security/professional-licences')
    .set(...auth(token))
    .send({ employeeId: employeeId.toString() });

const move = (token: string, id: string, status: string, body: Record<string, unknown> = {}) =>
  request(app)
    .post(`/api/v1/security/professional-licences/${id}/move`)
    .set(...auth(token))
    .send({ status, ...body });

const current = async (token: string, employeeId: Types.ObjectId) => {
  const res = await request(app)
    .get(`/api/v1/security/professional-licences/by-employee/${employeeId.toString()}`)
    .set(...auth(token));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<SecurityProfessionalLicenceDto[]>(res);
};

/** Walk a cycle to a step, returning it as stored. */
const walkTo = async (id: string, target: string): Promise<SecurityProfessionalLicenceDto> => {
  const chain = ['documentsGenerated', 'filedWithStation', 'underCriminalCheck', 'issued'];
  let last: SecurityProfessionalLicenceDto | null = null;
  for (const step of chain) {
    const at = await request(app)
      .get(`/api/v1/security/professional-licences/${id}`)
      .set(...auth(clerk));
    const res = await move(clerk, id, step, {
      version: data<SecurityProfessionalLicenceDto>(at).version,
    });
    expect(res.status, `${step}: ${JSON.stringify(res.body)}`).toBe(200);
    last = data<SecurityProfessionalLicenceDto>(res);
    if (step === target) break;
  }
  return last as SecurityProfessionalLicenceDto;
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

  const branch = await branchService.create(
    { code: 'PRL', name: { ar: 'فرع المهندسين', en: 'Mohandessin' } },
    ACTOR,
  );
  branchId = branch._id as Types.ObjectId;
  const other = await branchService.create(
    { code: 'PRL2', name: { ar: 'فرع طنطا', en: 'Tanta' } },
    ACTOR,
  );
  otherBranchId = other._id as Types.ObjectId;
  const department = await departmentService.create(
    { code: 'PRL-SEC', name: { ar: 'الأمن', en: 'Security' }, branchId: String(branchId) },
    ACTOR,
  );
  departmentId = department._id as Types.ObjectId;
  const seat = await jobTitleService.create(
    { code: 'PRL-GUARD', name: { ar: 'حارس أمن', en: 'Security guard' }, jobGrade: 'G1' },
    ACTOR,
  );
  jobTitleId = seat._id as Types.ObjectId;

  await EmployeeModel.create([
    employee(GUARD, '9910041', 'محمود محمد محمود'),
    employee(HIRED, '9910042', 'سامح فؤاد إبراهيم'),
    employee(LEAVER, '9910043', 'طارق حسن', { status: 'exited' }),
    employee(OTHER_BRANCH, '9910044', 'وجدي سليمان', { branch: otherBranchId }),
    employee(LAPSED, '9910045', 'كريم عادل سعيد'),
  ] as Partial<EmployeeDoc>[]);

  clerk = await mkUser('prl-clerk@ecms.local', [
    'professionalLicence.view',
    'professionalLicence.create',
    'professionalLicence.edit',
  ]);
  reader = await mkUser('prl-reader@ecms.local', ['professionalLicence.view']);
  branchClerk = await mkUser(
    'prl-branch@ecms.local',
    ['professionalLicence.view', 'professionalLicence.create', 'professionalLicence.edit'],
    'branch',
  );
  letterClerk = await mkUser('prl-letters@ecms.local', [
    'professionalLicence.view',
    'securityLicenceLetter.view',
    'securityLicenceLetter.generate',
    'securityEmployee.viewSensitive',
  ]);
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('the file opens itself on appointment (§5.1)', () => {
  it('opens an empty cycle in «لم يبدأ» when HR says somebody was hired', async () => {
    // The REAL event through the REAL bus: what is under test is the manifest's subscription.
    await emit('hr.employee.created', { employeeId: HIRED.toString(), code: '9910042' });

    const cycles = await current(reader, HIRED);
    expect(cycles).toHaveLength(1);
    expect(cycles[0]).toMatchObject({
      status: 'notStarted',
      kind: null,
      expiresAt: null,
      documents: [],
      expired: false,
    });
    // No weapon licence is assumed, and nothing else is filled in — «بعد تعيين الموظف على طول».
    expect(cycles[0]?.policeStation).toBeNull();
  });

  it('opens nothing a second time — the same event twice is one cycle', async () => {
    await emit('hr.employee.created', { employeeId: HIRED.toString(), code: '9910042' });
    expect(await current(reader, HIRED)).toHaveLength(1);
  });
});

describe('who may open and move a cycle', () => {
  it('refuses a reader (403), and takes the clerk (201)', async () => {
    expect((await openCycle(reader, GUARD)).status).toBe(403);
    expect((await openCycle(clerk, GUARD)).status).toBe(201);
  });

  it('refuses a branch clerk for somebody in another branch (403)', async () => {
    expect((await openCycle(branchClerk, OTHER_BRANCH)).status).toBe(403);
  });

  it('refuses a cycle for somebody who has left (422)', async () => {
    expect((await openCycle(clerk, LEAVER)).status).toBe(422);
  });

  it('refuses an id HR does not know (400, field named)', async () => {
    const res = await openCycle(clerk, new Types.ObjectId());
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('employeeId');
  });
});

describe('one live cycle per person', () => {
  it('refuses a second while the first is still running (422)', async () => {
    const res = await openCycle(clerk, GUARD);
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body)).toContain('in progress');
  });

  it('takes a new one once the station has refused the old (201)', async () => {
    const [cycle] = await current(clerk, GUARD);
    const filed = await walkTo(cycle?.id as string, 'filedWithStation');
    const refused = await move(clerk, filed.id, 'rejected', {
      version: filed.version,
      reason: 'الفحص الجنائى أظهر معلومات مسجلة',
    });
    expect(refused.status, JSON.stringify(refused.body)).toBe(200);

    expect((await openCycle(clerk, GUARD)).status).toBe(201);
    // Both cycles survive — the refused attempt is the history the register exists to keep.
    const cycles = await current(clerk, GUARD);
    expect(cycles).toHaveLength(2);
    expect(cycles.map((row) => row.status)).toEqual(['notStarted', 'rejected']);
  });
});

describe('the chain (§5.2)', () => {
  let id = '';

  beforeAll(async () => {
    const res = await openCycle(clerk, LAPSED);
    expect(res.status).toBe(201);
    id = data<SecurityProfessionalLicenceDto>(res).id;
  });

  it('refuses a skipped step (422) — a licence is not issued before it was filed', async () => {
    const at = data<SecurityProfessionalLicenceDto>(
      await request(app)
        .get(`/api/v1/security/professional-licences/${id}`)
        .set(...auth(clerk)),
    );
    const res = await move(clerk, id, 'issued', { version: at.version });
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body)).toContain('cannot move');
  });

  it('refuses a refusal before the station has it (422)', async () => {
    const at = data<SecurityProfessionalLicenceDto>(
      await request(app)
        .get(`/api/v1/security/professional-licences/${id}`)
        .set(...auth(clerk)),
    );
    const res = await move(clerk, id, 'rejected', { version: at.version, reason: 'لا' });
    expect(res.status).toBe(422);
  });

  it('walks forward one step at a time, to «صادرة»', async () => {
    const issued = await walkTo(id, 'issued');
    expect(issued.status).toBe('issued');
  });

  it('corrects one step back, and demands a reason for it (400 without)', async () => {
    const at = data<SecurityProfessionalLicenceDto>(
      await request(app)
        .get(`/api/v1/security/professional-licences/${id}`)
        .set(...auth(clerk)),
    );
    const bare = await move(clerk, id, 'underCriminalCheck', { version: at.version });
    expect(bare.status).toBe(400);
    expect(JSON.stringify(bare.body)).toContain('reason');

    const withReason = await move(clerk, id, 'underCriminalCheck', {
      version: at.version,
      reason: 'سُجِّلت بالخطأ',
    });
    expect(withReason.status, JSON.stringify(withReason.body)).toBe(200);
    expect(data<SecurityProfessionalLicenceDto>(withReason).status).toBe('underCriminalCheck');
  });

  it('refuses a stale version (409) — two clerks on one row', async () => {
    const res = await move(clerk, id, 'issued', { version: 0 });
    expect(res.status).toBe(409);
  });
});

describe('the dates, and «منتهية» derived (§9 Q3)', () => {
  it('reads a licence whose expiry is behind today as expired, with no status for it', async () => {
    const [cycle] = await current(clerk, LAPSED);
    const patched = await request(app)
      .patch(`/api/v1/security/professional-licences/${cycle?.id as string}`)
      .set(...auth(clerk))
      .send({
        kind: 'temporary',
        issuedAt: '2025-01-01',
        expiresAt: '2025-12-31',
        policeStation: 'قسم شرطة العجوزة',
        version: cycle?.version,
      });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    const dto = data<SecurityProfessionalLicenceDto>(patched);
    expect(dto.expired).toBe(true);
    // Nothing on the row says "expired" — the status is still where the chain left it.
    expect(dto.status).not.toBe('expired');
    expect(dto.kind).toBe('temporary');
    expect(dto.expiresAt).toBe('2025-12-31');
  });

  it('refuses an instant where a Cairo day belongs (400)', async () => {
    const [cycle] = await current(clerk, LAPSED);
    const res = await request(app)
      .patch(`/api/v1/security/professional-licences/${cycle?.id as string}`)
      .set(...auth(clerk))
      .send({ expiresAt: '2027-06-30T00:00:00.000Z', version: cycle?.version });
    expect(res.status).toBe(400);
  });
});

describe('SEC-2a’s letters file themselves against the cycle', () => {
  it('puts a produced letter on the live cycle of everybody it names', async () => {
    const before = await current(letterClerk, HIRED);
    expect(before[0]?.documents).toEqual([]);

    const letter = await request(app)
      .post('/api/v1/security/licence-letters')
      .set(...auth(letterClerk))
      .send({ kind: 'companyRequestSigned', employeeIds: [HIRED.toString()] });
    expect(letter.status, JSON.stringify(letter.body)).toBe(201);

    const after = await current(letterClerk, HIRED);
    expect(after[0]?.documents).toHaveLength(1);
    expect(after[0]?.documents[0]).toMatchObject({ kind: 'companyRequestSigned' });
  });

  it('files the same letter once, however many times the register is read', async () => {
    const after = await current(letterClerk, HIRED);
    expect(after[0]?.documents).toHaveLength(1);
  });
});

describe('the register', () => {
  it('narrows by stage, and a reader may read it', async () => {
    const res = await request(app)
      .get('/api/v1/security/professional-licences?status=notStarted&pageSize=50')
      .set(...auth(reader));
    expect(res.status).toBe(200);
    const rows = data<SecurityProfessionalLicenceDto[]>(res);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.status === 'notStarted')).toBe(true);
    // The holder's name is resolved for the page, never stored on the row (ADR-003).
    expect(rows.every((row) => row.employeeNameAr !== null)).toBe(true);
  });

  it('answers the renewal queue — what lapses on or before a day', async () => {
    const res = await request(app)
      .get('/api/v1/security/professional-licences?expiringBefore=2026-01-01&pageSize=50')
      .set(...auth(reader));
    expect(res.status).toBe(200);
    const rows = data<SecurityProfessionalLicenceDto[]>(res);
    expect(rows.every((row) => row.expiresAt !== null && row.expiresAt <= '2026-01-01')).toBe(true);
    expect(rows.some((row) => row.employeeCode === '9910045')).toBe(true);
  });
});
