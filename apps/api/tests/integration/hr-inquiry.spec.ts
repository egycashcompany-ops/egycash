// «استعلام عن أشخاص» — one search over applicants, employees and past applicants, and one person's story.
// What each key and each branch lets a reader see, and what joins two records into one person.
// Runs against an in-memory Mongo replica set (MONGO_TEST_URI overrides). Every name is invented.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import {
  platformPermissions,
  SettingKeys,
  type ApplicantDto,
  type ApplicationStageDto,
  type EvaluationDto,
  type InquiryListRowDto,
  type InquiryNoteDto,
  type InquiryPersonDto,
  type InquirySummaryDto,
  type InterviewDto,
  type PastApplicationDto,
  type ScreeningDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';
import { mutated } from './helpers/workflow-envelope';
import { nextNationalId } from './helpers/national-id';
import { buildPastApplicantsSheet } from './helpers/past-applicants-workbook';

const PASSWORD = 'Str0ng#Pass!';
const BASE = '/api/v1/hr/inquiry';
const PAST = '/api/v1/hr/past-applications';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken: string;
let sourceId: string;
let panelId: string;
let panelToken: string;
let phones = 0;
let employeeSeq = 0;
const place = { here: '', away: '' };
const token = { reader: '', keyless: '', pageOnly: '', noEmployees: '', wideListNarrowPage: '' };
/** Who the whole file is about. */
const people = { rejected: '', hired: '', employee: '', awayEmployee: '', awayApplicant: '' };
const hiredNationalId = nextNationalId();

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-inquiry-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const mkUser = async (email: string, branch: string | null): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId: branch, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
  await userService.forceActivate(String(user._id));
  return String(user._id);
};

const login = async (email: string): Promise<string> => {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};

const data = <T>(res: request.Response, status = 200): T => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return (res.body as { data: T }).data;
};
const get = (path: string, token = adminToken) =>
  request(app).get(path).set('Authorization', `Bearer ${token}`);
const post = (path: string, body: object, token = adminToken) =>
  request(app).post(path).set('Authorization', `Bearer ${token}`).send(body);
const nextPhone = (): string => `0100000${String(phones++).padStart(4, '0')}`;

const register = async (
  fullNameAr: string,
  branch: string,
  nationalId = nextNationalId(),
): Promise<ApplicantDto> => {
  const res = await post('/api/v1/hr/applicants', {
    sourceId,
    intakeChannel: 'internal',
    identity: { nationalId, fullNameAr, nationality: 'Egyptian' },
    contact: { primaryPhone: nextPhone() },
    placement: placements[branch],
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return mutated<ApplicantDto>(res);
};
const placements: Record<string, { jobTitleId: string; branchId: string; departmentId: string }> =
  {};

/** Through the screening and both interviews, to where the checks open together. */
const toTheChecks = async (fullNameAr: string): Promise<string> => {
  const { id } = await register(fullNameAr, place.away);
  const screening = mutated<ScreeningDto>(await post('/api/v1/hr/screenings', { applicantId: id }));
  data(
    await post(`/api/v1/hr/screenings/${screening.id}/decide`, {
      outcome: 'accepted',
      version: screening.version,
    }),
  );
  const rounds = data<{ id: string; key: string }[]>(
    await get('/api/v1/hr/interview-stages?pageSize=50'),
  );
  for (const key of ['firstInterview', 'secondInterview']) {
    const interview = mutated<InterviewDto>(
      await post('/api/v1/hr/interviews', {
        applicantId: id,
        stageId: rounds.find((round) => round.key === key)?.id,
        scheduledAt: '2027-03-01T00:00:00.000Z',
        interviewerIds: [panelId],
      }),
    );
    const heard = mutated<InterviewDto>(
      await post(
        `/api/v1/hr/interviews/${interview.id}/evaluations`,
        { recommendation: 'recommend', version: interview.version },
        panelToken,
      ),
    );
    data(
      await post(`/api/v1/hr/interviews/${interview.id}/decide`, {
        outcome: 'passed',
        version: heard.version,
      }),
    );
  }
  return id;
};
const openChecks = async (applicantId: string): Promise<EvaluationDto[]> =>
  data<EvaluationDto[]>(
    await get(`/api/v1/hr/evaluations?applicantId=${applicantId}&pageSize=20`),
  ).filter((check) => check.status === 'waiting');
const decide = async (
  { id, version }: EvaluationDto,
  decision: 'approved' | 'rejected',
): Promise<void> => {
  const res = await request(app)
    .patch(`/api/v1/hr/evaluations/${id}/decision`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ decision, version, ...(decision === 'rejected' ? { reason: 'سبب الرفض' } : {}) });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};
/** Where the list says they stand; the person's page has to say the same. */
const standsAt = async (applicantId: string): Promise<string | undefined> => {
  const said = (stage: ApplicationStageDto | null | undefined): string | undefined =>
    stage?.name?.ar ?? stage?.kind;
  const row = (await rows('group=applicants')).find((r) => r.id === applicantId);
  if (row?.group !== 'applicants') throw new Error('not in the list');
  const [application] = (await person('applicants', applicantId)).applications;
  expect(said(application?.stage)).toBe(said(row.stage));
  return said(row.stage);
};

const reject = async (applicantId: string, reason: string): Promise<void> => {
  const screening = mutated<ScreeningDto>(await post('/api/v1/hr/screenings', { applicantId }));
  data(
    await post(`/api/v1/hr/screenings/${screening.id}/decide`, {
      outcome: 'rejected',
      reason,
      version: screening.version,
    }),
  );
};

const employ = async (
  fullNameAr: string,
  branch: string,
  over: { applicantId?: string; nationalId?: string } = {},
): Promise<string> => {
  employeeSeq += 1;
  const at = placements[branch];
  if (at === undefined) throw new Error('no placement for this branch');
  const hiredAt = new Date('2026-02-01T00:00:00.000Z');
  const doc = await EmployeeModel.create({
    employeeNumber: String(8000 + employeeSeq),
    code: `INQ-${String(employeeSeq).padStart(3, '0')}`,
    status: 'active',
    applicantId: over.applicantId === undefined ? null : new Types.ObjectId(over.applicantId),
    personal: {
      fullNameAr,
      searchName: fullNameAr,
      nationality: 'Egyptian',
      nationalId: over.nationalId ?? null,
      contact: { primaryPhone: nextPhone(), email: null },
    },
    employment: {
      jobTitleId: at.jobTitleId,
      departmentId: at.departmentId,
      sectionId: null,
      branchId: at.branchId,
      startDate: hiredAt,
      salary: { amount: 7654, currency: 'EGP' },
      employmentType: 'fullTime',
      probationMonths: 3,
    },
    officer: null,
    branchId: at.branchId,
    departmentId: at.departmentId,
    sectionId: null,
    hiredAt,
  });
  return String(doc._id);
};

const rows = async (query: string, as = adminToken): Promise<InquiryListRowDto[]> =>
  data<InquiryListRowDto[]>(await get(`${BASE}?pageSize=100&${query}`, as));
const find = (text: string, as = adminToken): Promise<InquiryListRowDto[]> =>
  rows(`search=${encodeURIComponent(text)}`, as);
const summary = async (as = adminToken): Promise<InquirySummaryDto> =>
  data<InquirySummaryDto>(await get(`${BASE}/summary`, as));
const person = async (group: string, id: string, as = adminToken): Promise<InquiryPersonDto> =>
  data<InquiryPersonDto>(await get(`${BASE}/${group}/${id}`, as));

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions].map((p) => p.key),
  );
  const adminId = await mkUser('admin@ecms.local', null);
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
  adminToken = await login('admin@ecms.local');

  const create = async (path: string, body: object): Promise<string> =>
    data<{ id: string }>(await post(`/api/v1/platform/${path}`, body), 201).id;
  const jobTitleId = await create('job-titles', {
    code: 'JT-INQ',
    name: { ar: 'حارس', en: 'Guard' },
    jobGrade: 'G5',
  });
  place.here = await create('branches', {
    code: 'INQ-1',
    name: { ar: 'المهندسين', en: 'Mohandessin' },
  });
  place.away = await create('branches', { code: 'INQ-2', name: { ar: 'أسوان', en: 'Aswan' } });
  for (const [code, branch] of Object.entries({ 'DEP-1': place.here, 'DEP-2': place.away })) {
    placements[branch] = {
      jobTitleId,
      branchId: branch,
      departmentId: await create('departments', {
        code,
        name: { ar: code, en: code },
        branchId: branch,
      }),
    };
  }

  const reader = async (
    name: string,
    grants: Record<string, 'branch' | 'organization'>,
  ): Promise<string> => {
    const userId = await mkUser(`${name}@ecms.local`, place.here);
    for (const [key, scope] of Object.entries(grants)) {
      const role = await rbacService.createRole(
        { name: { en: `${name} ${key}`, ar: `${name} ${key}` }, permissionKeys: [key] },
        adminId,
      );
      await rbacService.ensureAssignment(userId, String(role._id), scope);
    }
    return login(`${name}@ecms.local`);
  };
  token.reader = await reader('reader', {
    'inquiry.view': 'branch',
    'applicant.view': 'branch',
    'employee.view': 'branch',
  });
  token.keyless = await reader('keyless', {
    'applicant.view': 'organization',
    'employee.view': 'organization',
  });
  token.pageOnly = await reader('page-only', { 'inquiry.view': 'organization' });
  token.noEmployees = await reader('no-employees', {
    'inquiry.view': 'organization',
    'applicant.view': 'organization',
  });
  token.wideListNarrowPage = await reader('narrow-page', {
    'inquiry.view': 'branch',
    'applicant.view': 'organization',
    'employee.view': 'organization',
  });

  const panel = await rbacService.createRole(
    {
      name: { en: 'Interviewer', ar: 'مُحاور' },
      permissionKeys: ['interview.view', 'interview.evaluate'],
    },
    adminId,
  );
  panelId = await mkUser('panel@ecms.local', null);
  await rbacService.ensureAssignment(panelId, String(panel._id), 'organization');
  panelToken = await login('panel@ecms.local');

  const sources = data<{ id: string; key: string }[]>(
    await get('/api/v1/hr/applicant-sources?pageSize=50'),
  );
  sourceId = sources.find((s) => s.key === 'internalHr')?.id ?? '';

  people.rejected = (await register('ماجد حسام طاهر فتحي', place.here)).id;
  await reject(people.rejected, 'سبب الرفض');
  people.awayApplicant = (await register('هاني جلال رفعت أمين', place.away)).id;
  people.hired = (await register('وائل زكي أنور ثابت', place.here, hiredNationalId)).id;
  people.employee = await employ('وائل زكي انور ثابت', place.here, { applicantId: people.hired });
  people.awayEmployee = await employ('حازم توفيق جمال صفوت', place.away);
  const sheet = await buildPastApplicantsSheet([
    { name: 'ماجد حسام طاهر فتحي', job: 'سائق', site: 'المهندسين', first: 'مرفوض' },
    { name: 'كريم لطفي فوزي عادل', job: 'سائق', site: 'أسوان', first: 'لائق' },
  ]);
  const filed = await request(app)
    .post(`${PAST}/import`)
    .set('Authorization', `Bearer ${adminToken}`)
    .attach('file', sheet, 'past.xlsx');
  expect(filed.status, JSON.stringify(filed.body)).toBe(200);
}, 600_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

describe('who may open it', () => {
  it('is the holder of its own key', async () => {
    expect((await request(app).get(BASE)).status).toBe(401);
    for (const path of ['', '/summary', `/applicants/${people.rejected}`]) {
      expect((await get(`${BASE}${path}`, token.keyless)).status).toBe(403);
    }
  });

  it('shows nothing to somebody who holds the page and none of its groups', async () => {
    expect(await summary(token.pageOnly)).toEqual({
      all: 0,
      applicants: null,
      employees: null,
      past: null,
    });
    expect(await rows('', token.pageOnly)).toEqual([]);
    expect((await get(`${BASE}/applicants/${people.rejected}`, token.pageOnly)).status).toBe(404);
  });

  it('leaves employees out without their key, even through the application they came from', async () => {
    expect((await summary(token.noEmployees)).employees).toBeNull();
    expect((await rows('', token.noEmployees)).some((r) => r.group === 'employees')).toBe(false);
    expect((await get(`${BASE}/employees/${people.employee}`, token.noEmployees)).status).toBe(404);
    expect((await person('applicants', people.hired, token.noEmployees)).employees).toEqual([]);
  });
});

describe('a branch reader', () => {
  it.each(['reader', 'wideListNarrowPage'] as const)(
    'sees their own branch only (%s)',
    async (as) => {
      const seen = await rows('', token[as]);
      expect(seen.map((r) => r.id)).toEqual(
        expect.arrayContaining([people.rejected, people.employee]),
      );
      expect(seen.map((r) => r.id)).not.toContain(people.awayApplicant);
      expect(seen.map((r) => r.id)).not.toContain(people.awayEmployee);
      expect(seen.filter((r) => r.group === 'past')).toHaveLength(1);
      expect(await summary(token[as])).toMatchObject({
        applicants: { total: 2 },
        employees: { total: 1 },
        past: { total: 1 },
      });
      const away = [`/applicants/${people.awayApplicant}`, `/employees/${people.awayEmployee}`];
      for (const path of away) expect((await get(`${BASE}${path}`, token[as])).status).toBe(404);
      expect(await find('حازم', token[as])).toEqual([]);
    },
  );
});

/** Enough of a PNG to be told as one. */
const png = (seed: number): Buffer =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from([seed, 1, 2, 3]),
  ]);
const attach = async (path: string, bytes: Buffer): Promise<void> => {
  const res = await request(app)
    .post(path)
    .set('Authorization', `Bearer ${adminToken}`)
    .attach('file', bytes, { filename: 'face.png', contentType: 'image/png' });
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
};
const photoIn = async (query: string, id: string, as = adminToken) =>
  (await rows(query, as)).find((r) => r.id === id)?.photo;

describe('the photo', () => {
  const application = { from: 'application' };

  it('is nobody’s until somebody files one', async () => {
    expect(await photoIn('', people.employee)).toBeNull();
    expect((await person('employees', people.employee)).photo).toBeNull();
  });

  it('is the portrait they applied with, on the employee they became too', async () => {
    await attach(`/api/v1/hr/applicant-documents/${people.hired}/card/portrait`, png(1));
    expect(await photoIn('group=applicants', people.hired)).toMatchObject(application);
    expect(await photoIn('group=employees', people.employee)).toMatchObject(application);
    expect((await person('employees', people.employee)).photo).toMatchObject(application);
    // The rest of the card is a document, not a face.
    await attach(`/api/v1/hr/applicant-documents/${people.rejected}/card/front`, png(2));
    expect(await photoIn('group=applicants', people.rejected)).toBeNull();
  });

  it('is the one on the employee’s profile once there is one', async () => {
    await attach(`/api/v1/hr/employees/${people.employee}/photo`, png(3));
    const profile = { from: 'employee', employeeId: people.employee };
    expect(await photoIn('group=employees', people.employee)).toMatchObject(profile);
    expect(await photoIn('group=applicants', people.hired)).toMatchObject(profile);
    expect((await person('applicants', people.hired)).photo).toMatchObject(profile);
  });

  it('falls back to the portrait for a reader with no key to employees', async () => {
    expect(await photoIn('', people.hired, token.noEmployees)).toMatchObject(application);
  });

  it('is not named to a reader who cannot see the application it is on', async () => {
    const moved = await employ('نبيل شوقي راغب حليم', place.here, {
      applicantId: people.awayApplicant,
    });
    await attach(`/api/v1/hr/applicant-documents/${people.awayApplicant}/card/portrait`, png(4));
    expect(await photoIn('', moved)).toMatchObject(application);
    expect(await photoIn('', moved, token.reader)).toBeNull();
    expect((await person('employees', moved, token.reader)).photo).toBeNull();
    await EmployeeModel.deleteOne({ _id: new Types.ObjectId(moved) });
  });
});

describe('the list', () => {
  it('shows somebody hired once, as the employee, and as an applicant when asked', async () => {
    const all = await rows('');
    expect(all.map((r) => r.id)).toContain(people.employee);
    expect(all.map((r) => r.id)).not.toContain(people.hired);
    expect((await rows('group=applicants')).map((r) => r.id)).toContain(people.hired);
  });

  it('opens on people of every group, and counts them as it lists them', async () => {
    const all = await rows('');
    expect(new Set(all.slice(0, 3).map((r) => r.group)).size).toBe(3);
    expect((await summary()).all).toBe(all.length);
  });

  it('gives every row once across pages', async () => {
    const all = await rows('');
    const paged: string[] = [];
    for (let page = 1; page <= all.length; page += 1) {
      const res = await get(`${BASE}?pageSize=1&page=${page}`);
      expect((res.body as { meta: { totalItems: number } }).meta.totalItems).toBe(all.length);
      paged.push(...data<InquiryListRowDto[]>(res).map((r) => r.id));
    }
    expect(paged).toEqual(all.map((r) => r.id));
  });

  it('filters by a state of a group, and refuses a state on its own', async () => {
    expect((await rows('group=applicants&state=rejected')).map((r) => r.id)).toEqual([
      people.rejected,
    ]);
    expect(await rows('group=employees&state=exited')).toEqual([]);
    expect((await get(`${BASE}?state=rejected`)).status).toBe(400);
  });

  it('says the stage that rejected them', async () => {
    const [row] = await rows('group=applicants&state=rejected');
    expect(row).toMatchObject({ status: 'rejected', stage: { kind: 'screening' } });
  });
});

describe('where an applicant stands', () => {
  const SECURITY = 'الفحص الأمني';
  const MEDICAL = 'الكشف الطبي';
  /** Somebody waiting for the security check and the medical one. */
  const atBothChecks = async (
    name: string,
  ): Promise<{ id: string; security: EvaluationDto; medical: EvaluationDto }> => {
    const id = await toTheChecks(name);
    const checks = await openChecks(id);
    const security = checks.find((check) => check.phaseName.ar === SECURITY);
    const medical = checks.find((check) => check.phaseName.ar === MEDICAL);
    if (security === undefined || medical === undefined)
      throw new Error('both checks open together');
    return { id, security, medical };
  };

  it('is the security check, then the medical one, then the offer', async () => {
    const { id, security, medical } = await atBothChecks('رامي نبيل شوقي حمدي');
    expect(await standsAt(id)).toBe(SECURITY);
    await decide(security, 'approved');
    expect(await standsAt(id)).toBe(MEDICAL);
    await decide(medical, 'approved');
    expect(await standsAt(id)).toBe('jobOffer');
  }, 60_000);

  it('is the check still open when the other was passed first, or refused them', async () => {
    const { id, security, medical } = await atBothChecks('شريف وجدي كمال نصر');
    await decide(medical, 'approved');
    expect(await standsAt(id)).toBe(SECURITY);
    await decide(security, 'rejected');
    expect(await standsAt(id)).toBe(SECURITY);
  }, 60_000);

  it('is the check still open when they withdrew', async () => {
    const { id, security } = await atBothChecks('أيمن صبحي رشاد عوض');
    await decide(security, 'approved');
    const applicant = data<ApplicantDto>(await get(`/api/v1/hr/applicants/${id}`));
    const gone = await post(`/api/v1/hr/applicants/${id}/withdraw`, {
      reason: 'سبب الانسحاب',
      version: applicant.version,
    });
    expect(gone.status, JSON.stringify(gone.body)).toBe(200);
    expect(await standsAt(id)).toBe(MEDICAL);
  }, 60_000);
});

describe('the search', () => {
  it('finds one name across the groups', async () => {
    expect((await find('ماجد فتحى')).map((r) => r.group)).toEqual(['applicants', 'past']);
  });

  it('finds an employee by code, and by the national ID they applied with, whole only', async () => {
    expect((await find('INQ-001')).map((r) => r.id)).toEqual([people.employee]);
    expect((await find(hiredNationalId)).map((r) => r.id)).toEqual([people.employee]);
    expect(await find(hiredNationalId.slice(0, 13))).toEqual([]);
  });

  it('counts what it found', async () => {
    const found = data<InquirySummaryDto>(
      await get(`${BASE}/summary?search=${encodeURIComponent('ماجد')}`),
    );
    expect(found).toMatchObject({
      all: 2,
      applicants: { total: 1, states: { rejected: 1 } },
      employees: { total: 0 },
      past: { total: 1 },
    });
  });
});

describe('a person', () => {
  it('has the phase, the reason, the day and who decided it', async () => {
    const { applications } = await person('applicants', people.rejected);
    expect(applications).toHaveLength(1);
    expect(applications[0]).toMatchObject({
      steps: [{ stage: { kind: 'screening' }, result: 'rejected', reason: 'سبب الرفض' }],
      stage: { kind: 'screening' },
      ending: { reason: 'سبب الرفض' },
    });
    expect(applications[0]?.steps[0]?.at).not.toBeNull();
    expect(applications[0]?.ending?.by).not.toBeNull();
  });

  it('is one story from the employee or from the application', async () => {
    for (const [group, id] of [
      ['employees', people.employee],
      ['applicants', people.hired],
    ] as const) {
      const story = await person(group, id);
      expect(story.employees.map((e) => e.id)).toEqual([people.employee]);
      expect(story.applications.map((a) => a.applicant.id)).toEqual([people.hired]);
    }
  });

  it('never shows a salary without its key, nor a national ID in full', async () => {
    const res = await get(`${BASE}/employees/${people.employee}`, token.reader);
    const text = JSON.stringify(data(res));
    expect(text).not.toContain('7654');
    expect(text).not.toContain(hiredNationalId);
    expect(JSON.stringify(await person('employees', people.employee))).toContain('7654');
  });

  it('joins an old record only once HR has said it is them', async () => {
    const before = await person('applicants', people.rejected);
    expect(before).toMatchObject({ past: [], unconfirmedPast: 1 });
    const [record] = data<PastApplicationDto[]>(
      await get(`${PAST}?search=${encodeURIComponent('ماجد حسام')}`),
    );
    const recordId = record?.id ?? '';
    expect((await person('past', recordId)).applications).toEqual([]);

    data(await post(`${BASE}/past/${recordId}/notes`, { text: 'من الكشف القديم' }), 201);
    const oldNote = expect.arrayContaining([expect.objectContaining({ text: 'من الكشف القديم' })]);
    expect(before.notes).toEqual([]);

    const answer = (samePerson: boolean) =>
      post(`${PAST}/${recordId}/decision`, { applicantId: people.rejected, samePerson });
    data(await answer(true));
    const after = await person('applicants', people.rejected);
    // What was written on the old record is on the person, and on their row.
    expect(after.notes).toEqual(oldNote);
    const row = (await rows('group=applicants')).find((r) => r.id === people.rejected);
    expect(row?.notes.latest).toEqual(oldNote);
    expect(after.past.map((p) => p.id)).toEqual([recordId]);
    expect(after.unconfirmedPast).toBe(0);
    await attach(`/api/v1/hr/applicant-documents/${people.rejected}/card/portrait`, png(5));
    expect(await photoIn('group=past', recordId)).toMatchObject({ from: 'application' });
    expect((await person('past', recordId)).applications.map((a) => a.applicant.id)).toEqual([
      people.rejected,
    ]);

    data(await answer(false));
    expect(await photoIn('group=past', recordId)).toBeNull();
    expect(await person('applicants', people.rejected)).toMatchObject({
      past: [],
      unconfirmedPast: 0,
      notes: [],
    });
    expect((await person('past', recordId)).notes).toEqual(oldNote);
  });

  it('is not found when the id is nobody’s, and refused when it is no id', async () => {
    expect((await get(`${BASE}/employees/${String(new Types.ObjectId())}`)).status).toBe(404);
    expect((await get(`${BASE}/employees/nobody`)).status).toBe(400);
    expect((await get(`${BASE}/visitors/${people.employee}`)).status).toBe(400);
  });
});

describe('the notes on a person', () => {
  const write = async (group: string, id: string, text: string, as = adminToken) =>
    data<InquiryNoteDto>(await post(`${BASE}/${group}/${id}/notes`, { text }, as), 201);
  const change = (noteId: string, body: object, as = adminToken) =>
    request(app).patch(`${BASE}/notes/${noteId}`).set('Authorization', `Bearer ${as}`).send(body);
  const drop = (noteId: string, as = adminToken) =>
    request(app).delete(`${BASE}/notes/${noteId}`).set('Authorization', `Bearer ${as}`);
  const texts = async (group: string, id: string, as = adminToken): Promise<string[]> =>
    (await person(group, id, as)).notes.map((n) => n.text);
  const rowNotes = async (query: string, id: string, as = adminToken) =>
    (await rows(query, as)).find((r) => r.id === id)?.notes;

  it('are none until one is written, then carry who wrote it and when', async () => {
    expect(await rowNotes('group=applicants', people.rejected)).toEqual({ count: 0, latest: [] });
    const note = await write('applicants', people.rejected, '  يفضّل العمل بالقرب من سكنه  ');
    expect(note).toMatchObject({
      text: 'يفضّل العمل بالقرب من سكنه',
      by: { ar: 'م م' },
      editedAt: null,
      mine: true,
    });
    expect((await person('applicants', people.rejected)).notes).toEqual([note]);
    expect(await rowNotes('group=applicants', people.rejected)).toEqual({
      count: 1,
      latest: [note],
    });
  });

  it('stay with an applicant once they are an employee, on the page and in the list', async () => {
    await write('applicants', people.hired, 'قبل التعيين');
    await write('employees', people.employee, 'بعد التعيين');
    const both = ['بعد التعيين', 'قبل التعيين'];
    expect(await texts('employees', people.employee)).toEqual(both);
    expect(await texts('applicants', people.hired)).toEqual(both);
    for (const [group, id] of [
      ['employees', people.employee],
      ['applicants', people.hired],
    ] as const) {
      const notes = await rowNotes(`group=${group}`, id);
      expect(notes?.latest.map((n) => n.text)).toEqual(both);
    }
    // Written on the employee's record: not for somebody with no key to employees.
    expect(await texts('applicants', people.hired, token.noEmployees)).toEqual(['قبل التعيين']);
    expect((await rowNotes('', people.hired, token.noEmployees))?.count).toBe(1);
  });

  it('follow the same national ID to a second application', async () => {
    const nationalId = nextNationalId();
    const first = await register('رامي نصر فهمي سعد', place.here, nationalId);
    await reject(first.id, 'سبب الرفض');
    await write('applicants', first.id, 'تقدّم من قبل');
    const second = await register('رامي نصر فهمي سعد', place.here, nationalId);
    expect((await rowNotes('group=applicants', second.id))?.count).toBe(1);
    expect(await texts('applicants', second.id)).toEqual(['تقدّم من قبل']);
  });

  it('are changed and deleted by their writer alone', async () => {
    const note = await write('applicants', people.rejected, 'كتبها القارئ', token.reader);
    expect((await change(note.id, { text: 'غيرها', version: note.version })).status).toBe(403);
    expect((await drop(note.id)).status).toBe(403);
    const seen = (await person('applicants', people.rejected)).notes.find((n) => n.id === note.id);
    expect(seen).toMatchObject({ mine: false, text: 'كتبها القارئ' });

    const edited = data<InquiryNoteDto>(
      await change(note.id, { text: 'عدّلها القارئ', version: note.version }, token.reader),
    );
    expect(edited).toMatchObject({ text: 'عدّلها القارئ', mine: true });
    expect(edited.editedAt).not.toBeNull();
    // Somebody holding the text as it was before cannot write over the newer one.
    expect(
      (await change(note.id, { text: 'قديم', version: note.version }, token.reader)).status,
    ).toBe(409);
    expect((await drop(note.id, token.reader)).status).toBe(204);
    expect(await texts('applicants', people.rejected)).not.toContain('عدّلها القارئ');
    expect((await drop(note.id, token.reader)).status).toBe(404);
  });

  it('are for whoever may open that person, and for nobody else', async () => {
    const away = await write('applicants', people.awayApplicant, 'فرع آخر');
    const path = `${BASE}/applicants/${people.awayApplicant}/notes`;
    expect((await post(path, { text: 'x' }, token.reader)).status).toBe(404);
    expect((await post(path, { text: 'x' }, token.pageOnly)).status).toBe(404);
    expect((await post(path, { text: 'x' }, token.keyless)).status).toBe(403);
    expect((await change(away.id, { text: 'x', version: 0 }, token.reader)).status).toBe(404);
    expect((await drop(away.id, token.reader)).status).toBe(404);
  });

  it('refuse an empty one and one too long', async () => {
    const path = `${BASE}/applicants/${people.rejected}/notes`;
    expect((await post(path, { text: '   ' })).status).toBe(400);
    expect((await post(path, { text: 'ا'.repeat(2001) })).status).toBe(400);
  });

  it('carry the newest three on a row, and how many there are', async () => {
    const id = await employ('فادي منصور لبيب جرجس', place.here);
    for (const text of ['1', '2', '3', '4']) await write('employees', id, text);
    const notes = await rowNotes('group=employees', id);
    expect(notes?.count).toBe(4);
    expect(notes?.latest.map((n) => n.text)).toEqual(['4', '3', '2']);
    await EmployeeModel.deleteOne({ _id: new Types.ObjectId(id) });
  });
});
