// HR / Recruitment — the people who applied before ECMS: their sheet is checked, filed once, and
// answered from when somebody applies again. Also the same answer for people ECMS itself rejected,
// with the stage that rejected them. Runs against an in-memory Mongo replica set (MONGO_TEST_URI
// overrides). Every name is invented.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import {
  platformPermissions,
  SettingKeys,
  type ApplicantDto,
  type ApplicationHistoryDto,
  type ApplicationHistorySummaryDto,
  type ImportedApplicationDto,
  type InterviewStageDto,
  type PastApplicationDto,
  type PastApplicationsImportPreviewDto,
  type PastApplicationsImportResultDto,
  type ScreeningDto,
  type SystemApplicationDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { PastApplicationModel } from '../../src/modules/hr/recruitment/past-applications/past-application.model';
import { type AuthContext } from '../../src/shared/types';
import { mutated } from './helpers/workflow-envelope';
import { nextNationalId } from './helpers/national-id';
import {
  buildPastApplicantsSheet,
  type PastApplicantLine,
} from './helpers/past-applicants-workbook';

const PASSWORD = 'Str0ng#Pass!';
const BASE = '/api/v1/hr/past-applications';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken: string;
let readerToken: string; // applicant.view only, one branch
let branchId: string;
let sourceId: string;
let phones = 0;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-past-applications-test-${Date.now()}`;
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
const send = (path: string, file: Buffer, token = adminToken) =>
  request(app)
    .post(`${BASE}${path}`)
    .set('Authorization', `Bearer ${token}`)
    .attach('file', file, 'past.xlsx');

const nextPhone = (): string => `0100000${String(phones++).padStart(4, '0')}`;

const register = async (
  fullNameAr: string,
  over: { nationalId?: string; placement?: object } = {},
): Promise<ApplicantDto> => {
  const { nationalId = nextNationalId(), ...rest } = over;
  const res = await post('/api/v1/hr/applicants', {
    sourceId,
    intakeChannel: 'internal',
    identity: { nationalId, fullNameAr, nationality: 'Egyptian' },
    contact: { primaryPhone: nextPhone() },
    ...rest,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return mutated<ApplicantDto>(res);
};

const decideScreening = async (
  applicantId: string,
  body: { outcome: 'accepted' | 'rejected'; reason?: string },
): Promise<void> => {
  const screening = mutated<ScreeningDto>(await post('/api/v1/hr/screenings', { applicantId }));
  const res = await post(`/api/v1/hr/screenings/${screening.id}/decide`, {
    ...body,
    version: screening.version,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

const history = async (applicantId: string, token = adminToken): Promise<ApplicationHistoryDto> =>
  data<ApplicationHistoryDto>(await get(`${BASE}/applicants/${applicantId}`, token));
const importedOf = async (applicantId: string): Promise<ImportedApplicationDto[]> =>
  (await history(applicantId)).items.filter((i) => i.source === 'imported');
const systemOf = async (applicantId: string): Promise<SystemApplicationDto[]> =>
  (await history(applicantId)).items.filter((i) => i.source === 'system');
const summary = async (applicantId: string): Promise<ApplicationHistorySummaryDto | undefined> =>
  data<ApplicationHistorySummaryDto[]>(
    await get(`${BASE}/summaries?applicantIds=${applicantId}`),
  )[0];

const REJECTED: PastApplicantLine = {
  name: 'سامي فؤاد نبيل رشدي',
  job: 'سائق',
  site: 'المهندسين',
  first: 'لائق',
  face: 'لائق',
  security: 'مرفوض',
  notes: 'ملاحظة',
  untitled: 'تكملة',
};
const LINES: PastApplicantLine[] = [
  REJECTED,
  {
    name: 'رامي عبد الله شكري منير',
    job: 'حارس',
    site: 'طنطا',
    first: 'لائق',
    medical: 'لأئق',
    hiring: 'تم التعيين',
  },
  { name: 'نادر صبري وجيه حليم', job: 'حارس', site: 'المهندسين', first: 'لائق', hidden: true },
  { name: 'نادر صبري وجيه حليم', job: 'حارس', site: 'المهندسين', first: 'لائق' },
  { job: 'حارس', site: 'طنطا' },
  { name: 'كريم لطفي فوزي عادل', job: 'سائق', site: 'طنطا', driving: 'يعاد الاختبار' },
];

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

  branchId = data<{ id: string }>(
    await post('/api/v1/platform/branches', {
      code: 'PA-1',
      name: { ar: 'المهندسين', en: 'Mohandessin' },
    }),
    201,
  ).id;
  const role = await rbacService.createRole(
    { name: { en: 'Reader', ar: 'قارئ' }, permissionKeys: ['applicant.view'] },
    adminId,
  );
  const readerId = await mkUser('reader@ecms.local', branchId);
  await rbacService.ensureAssignment(readerId, String(role._id), 'branch');
  readerToken = await login('reader@ecms.local');

  const sources = data<{ id: string; key: string }[]>(
    await get('/api/v1/hr/applicant-sources?pageSize=50'),
  );
  sourceId = sources.find((s) => s.key === 'internalHr')?.id ?? '';
}, 600_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

describe('the sheet, checked before anything is written', () => {
  it('says what it holds and who in it is already an applicant, with their stage', async () => {
    const applicant = await register('سامى فؤاد نبيل رشدى عطية');
    const preview = data<PastApplicationsImportPreviewDto>(
      await send('/import/preview', await buildPastApplicantsSheet(LINES)),
    );

    expect(preview).toMatchObject({
      people: 4,
      repeatedLines: 1,
      namelessLines: 1,
      added: 4,
      updated: 0,
      unchanged: 0,
      outcomes: { rejected: 1, hired: 1, readyToHire: 0, notHired: 2 },
      unknownResults: [{ phase: 'drivingTest', text: 'يعاد الاختبار', count: 1 }],
      unknownSites: [{ site: 'طنطا', count: 2 }],
      matchesTotal: 1,
    });
    expect(preview.rejectedAt.securityCheck).toBe(1);
    expect(preview.matches[0]).toMatchObject({
      row: 2,
      matchedBy: 'firstNames',
      rejectedAt: 'securityCheck',
      applicant: { id: applicant.id, status: 'new', stage: { kind: 'screening' } },
    });
    expect(await PastApplicationModel.countDocuments()).toBe(0);
  });

  it('refuses a file that is not a workbook, and one with no name column', async () => {
    const notExcel = await send('/import/preview', Buffer.from('name,job'));
    expect(notExcel.status).toBe(422);
    const noNames = await send(
      '/import/preview',
      await buildPastApplicantsSheet(LINES, ['رقم', 'الوظيفة']),
    );
    expect(noNames.status).toBe(422);
    expect(JSON.stringify(noNames.body)).toContain('MISSING_HEADER');
  });
});

describe('the upload', () => {
  it('files each person once, however many times the same file is uploaded', async () => {
    const file = await buildPastApplicantsSheet(LINES);
    const first = data<PastApplicationsImportResultDto>(await send('/import', file));
    expect(first).toEqual({ people: 4, added: 4, updated: 0, unchanged: 0 });
    const second = data<PastApplicationsImportResultDto>(await send('/import', file));
    expect(second).toEqual({ people: 4, added: 0, updated: 0, unchanged: 4 });
    expect(await PastApplicationModel.countDocuments()).toBe(4);
  });

  it('updates a line corrected in the sheet instead of adding it again', async () => {
    const corrected = LINES.map((l) => (l === REJECTED ? { ...l, medical: 'مرفوض' } : l));
    const file = await buildPastApplicantsSheet(corrected);
    const result = data<PastApplicationsImportResultDto>(await send('/import', file));
    expect(result).toEqual({ people: 4, added: 0, updated: 1, unchanged: 3 });
    expect(await PastApplicationModel.countDocuments()).toBe(4);
  });

  it('leaves the counts in the audit trail and nobody’s name', async () => {
    const entries = await AuditLogModel.find({ 'entityRef.entityType': 'pastApplication' }).lean();
    expect(entries.length).toBeGreaterThan(0);
    expect(JSON.stringify(entries)).not.toContain('سامي');
  });

  it('is for the holder of its own key', async () => {
    const file = await buildPastApplicantsSheet(LINES);
    expect((await send('/import/preview', file, readerToken)).status).toBe(403);
    expect((await send('/import', file, readerToken)).status).toBe(403);
  });
});

describe('the list', () => {
  it('finds by a name spelled another way, by result and by the phase that refused', async () => {
    const names = async (query: string): Promise<string[]> =>
      data<PastApplicationDto[]>(await get(`${BASE}?${query}`)).map((r) => r.fullName);
    expect(await names(`search=${encodeURIComponent('عبدالله شكرى')}`)).toEqual([
      'رامي عبد الله شكري منير',
    ]);
    expect(await names('outcome=rejected&rejectedAt=securityCheck')).toEqual([REJECTED.name]);
    expect(await names('rejectedAt=faceInterview')).toEqual([]);
  });

  it('keeps the note that ran into the untitled column', async () => {
    const [row] = data<PastApplicationDto[]>(await get(`${BASE}?outcome=rejected`));
    expect(row?.notes).toBe('ملاحظة — تكملة');
  });

  it('shows a branch reader the rows of their own branch', async () => {
    const rows = data<PastApplicationDto[]>(await get(BASE, readerToken));
    expect(rows.map((r) => r.site)).toEqual(['المهندسين', 'المهندسين']);
  });
});

describe('the day the sheet was examined', () => {
  const sendOn = (path: string, file: Buffer, examinedOn: string) =>
    request(app)
      .post(`${BASE}${path}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .field('examinedOn', examinedOn)
      .attach('file', file, 'past.xlsx');

  it('is put on everybody in the file, and can be searched by', async () => {
    const file = await buildPastApplicantsSheet(LINES);
    const result = data<PastApplicationsImportResultDto>(
      await sendOn('/import', file, '2026-01-01'),
    );
    expect(result).toMatchObject({ people: 4, added: 0, updated: 4 });
    const rows = data<PastApplicationDto[]>(
      await get(`${BASE}?examinedFrom=2026-01-01&examinedTo=2026-01-01`),
    );
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.examinedOn === '2026-01-01' && r.fileName === 'past.xlsx')).toBe(
      true,
    );
    expect(data<PastApplicationDto[]>(await get(`${BASE}?examinedFrom=2026-01-02`))).toEqual([]);
  });

  it('leaves the file alone when uploaded again with the same day', async () => {
    const file = await buildPastApplicantsSheet(LINES);
    const again = data<PastApplicationsImportResultDto>(
      await sendOn('/import', file, '2026-01-01'),
    );
    expect(again).toMatchObject({ added: 0, updated: 0, unchanged: 4 });
  });

  it('is refused when it is not a day, or has not come yet', async () => {
    const file = await buildPastApplicantsSheet(LINES);
    expect((await sendOn('/import/preview', file, '2026-02-30')).status).toBe(400);
    expect((await sendOn('/import/preview', file, '2999-01-01')).status).toBe(400);
  });
});

describe('somebody off the old sheet applies again', () => {
  it('is said to be possible until HR answers, and certain after', async () => {
    const applicant = await register('سامي فؤاد نبيل رشدي');
    const [found] = await importedOf(applicant.id);
    expect(found).toMatchObject({
      matchedBy: 'fullName',
      certain: false,
      record: { outcome: 'rejected', rejectedAt: 'securityCheck' },
    });
    expect(await summary(applicant.id)).toMatchObject({ certain: false, rejected: 'possible' });

    const recordId = found?.record.id ?? '';
    const answer = { applicantId: applicant.id, samePerson: true };
    expect((await post(`${BASE}/${recordId}/decision`, answer, readerToken)).status).toBe(403);
    data(await post(`${BASE}/${recordId}/decision`, answer));
    expect((await importedOf(applicant.id))[0]).toMatchObject({
      matchedBy: 'confirmed',
      certain: true,
    });
    expect(await summary(applicant.id)).toMatchObject({ certain: true, rejected: 'certain' });

    // Uploading the sheet once more does not lose the answer.
    data(await send('/import', await buildPastApplicantsSheet(LINES)));
    expect((await importedOf(applicant.id))[0]?.certain).toBe(true);
  });

  it('drops a row HR says is somebody else, and takes the answer back', async () => {
    const applicant = await register('كريم لطفي فوزي عادل');
    const recordId = (await importedOf(applicant.id))[0]?.record.id ?? '';
    const decide = (samePerson: boolean | null) =>
      post(`${BASE}/${recordId}/decision`, { applicantId: applicant.id, samePerson });
    data(await decide(false));
    expect(await importedOf(applicant.id)).toEqual([]);
    expect(await summary(applicant.id)).toBeUndefined();
    data(await decide(null));
    expect(await importedOf(applicant.id)).toHaveLength(1);
  });

  it('says nothing about somebody who never applied', async () => {
    const applicant = await register('وائل زكي أنور ثابت');
    expect((await history(applicant.id)).items).toEqual([]);
    expect(await summary(applicant.id)).toBeUndefined();
  });
});

describe('somebody ECMS rejected applies again', () => {
  it('shows the rejection, its stage and its reason on the new application', async () => {
    const nationalId = nextNationalId();
    const first = await register('ماجد حسام طاهر فتحي', { nationalId });
    await decideScreening(first.id, { outcome: 'rejected', reason: 'سبب الرفض' });
    const second = await register('ماجد حسام طاهر', { nationalId });

    expect(await systemOf(second.id)).toMatchObject([
      {
        applicantId: first.id,
        matchedBy: 'nationalId',
        certain: true,
        earlier: true,
        status: 'rejected',
        stage: { kind: 'screening' },
        reason: 'سبب الرفض',
        decidedBy: { ar: expect.any(String) as unknown, en: expect.any(String) as unknown },
      },
    ]);
    expect(await summary(second.id)).toMatchObject({
      count: 1,
      certain: true,
      rejected: 'certain',
    });
    // The first file says they came back, and is not itself marked «applied before».
    expect((await systemOf(first.id))[0]?.earlier).toBe(false);
    expect(await summary(first.id)).toBeUndefined();
  });

  it('names the interview round that rejected them', async () => {
    const nationalId = nextNationalId();
    const first = await register('هاني جلال رفعت أمين', { nationalId });
    await decideScreening(first.id, { outcome: 'accepted' });
    const stages = data<InterviewStageDto[]>(await get('/api/v1/hr/interview-stages'));
    const round = [...stages].sort((a, b) => a.order - b.order)[0];
    data(
      await post('/api/v1/hr/interviews/bulk/quick-decide', {
        applicantIds: [first.id],
        stageId: round?.id,
        outcome: 'failed',
      }),
    );
    const second = await register('هاني جلال رفعت أمين', { nationalId });
    expect((await systemOf(second.id))[0]).toMatchObject({
      status: 'rejected',
      stage: { kind: 'interview', name: round?.name },
    });
  });

  it('carries HR’s answer about the old sheet to the next application', async () => {
    const nationalId = nextNationalId();
    const first = await register('نادر صبري وجيه حليم', { nationalId });
    const recordId = (await importedOf(first.id))[0]?.record.id ?? '';
    data(await post(`${BASE}/${recordId}/decision`, { applicantId: first.id, samePerson: true }));
    await decideScreening(first.id, { outcome: 'rejected', reason: 'سبب' });
    const second = await register('نادر صبري وجيه', { nationalId });
    expect(await importedOf(second.id)).toMatchObject([{ matchedBy: 'confirmed', certain: true }]);
  });

  it('tells a branch reader of the rejection elsewhere without linking a file they cannot open', async () => {
    const create = async (path: string, body: object): Promise<string> =>
      data<{ id: string }>(await post(`/api/v1/platform/${path}`, body), 201).id;
    const other = await create('branches', { code: 'PA-2', name: { ar: 'أسوان', en: 'Aswan' } });
    const jobTitleId = await create('job-titles', {
      code: 'JT-PA',
      name: { ar: 'حارس', en: 'Guard' },
      jobGrade: 'G5',
    });
    const placementIn = async (code: string, branch: string): Promise<object> => ({
      jobTitleId,
      branchId: branch,
      departmentId: await create('departments', {
        code,
        name: { ar: code, en: code },
        branchId: branch,
      }),
    });

    const nationalId = nextNationalId();
    const name = 'بهاء مدحت سعيد لبيب';
    const away = await placementIn('DEP-PA-2', other);
    const first = await register(name, { nationalId, placement: away });
    await decideScreening(first.id, { outcome: 'rejected', reason: 'سبب' });
    const here = await placementIn('DEP-PA-1', branchId);
    const second = await register(name, { nationalId, placement: here });

    const [seen] = (await history(second.id, readerToken)).items;
    expect(seen).toMatchObject({ source: 'system', applicantId: null, status: 'rejected' });
    expect((await get(`${BASE}/applicants/${first.id}`, readerToken)).status).toBe(404);
  });
});

describe('the applicants list, filtered by «قدّم من قبل»', () => {
  it('finds who applied before, who was rejected, and who only may be the same person', async () => {
    const nationalId = nextNationalId();
    const first = await register('عماد شوقي رأفت نصر', { nationalId });
    await decideScreening(first.id, { outcome: 'rejected', reason: 'سبب' });
    const back = await register('عماد شوقي رأفت', { nationalId });
    const hired = await register('رامي عبد الله شكري منير');
    const newcomer = await register('حازم توفيق جمال صفوت');

    const ids = async (filter: string): Promise<string[]> =>
      data<ApplicantDto[]>(
        await get(`/api/v1/hr/applicants?appliedBefore=${filter}&pageSize=100`),
      ).map((a) => a.id);
    const any = await ids('any');
    expect(any).toEqual(expect.arrayContaining([back.id, hired.id]));
    expect(any).not.toContain(first.id);
    expect(any).not.toContain(newcomer.id);

    const rejected = await ids('rejected');
    expect(rejected).toContain(back.id);
    expect(rejected).not.toContain(hired.id);

    const possible = await ids('possible');
    expect(possible).toContain(hired.id);
    expect(possible).not.toContain(back.id);

    expect((await get('/api/v1/hr/applicants?appliedBefore=maybe')).status).toBe(400);
  });
});
