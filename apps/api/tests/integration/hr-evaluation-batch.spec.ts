// Evaluation batch integration suite (RW8/RW8b/RW8c). Boots the HR manifest and exercises the
// group form of the external checks: drafting from the phase's waiting queue, membership rules,
// issue (which freezes membership and queues the package), returning results, deciding items
// through the underlying evaluation record, void, close and cancel.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import {
  maskNationalId,
  nationalIdCardTag,
  platformPermissions,
  SettingKeys,
  type BatchManualEntryActivityDto,
  type BatchMissingCardsDto,
  type AuditAction,
  type ApplicantDto,
  type BatchCandidateDto,
  type EvaluationBatchDto,
  type EvaluationBatchSummaryDto,
  type EvaluationDto,
  type EvaluationPhaseDto,
  type InterviewDto,
  type ScreeningDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { buildEvaluationBatchPackage } from '../../src/modules/hr/recruitment/evaluation-batches';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { applicantService } from '../../src/modules/hr/recruitment/applicants';
import { settingsService } from '../../src/platform/settings';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';
import { bulkEnvelope, counter, envelope, mutated } from './helpers/workflow-envelope';
import { nextNationalId } from './helpers/national-id';
import { generatedJpeg } from './helpers/generated-jpeg';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { fileService } from '../../src/platform/files';
import { resolveNationalIdCardCategoryId } from '../../src/modules/hr/recruitment/applicants/national-id-card.files';
import {
  resetNationalIdOcrProvider,
  setNationalIdOcrProvider,
} from '../../src/modules/hr/recruitment/applicants/national-id-ocr';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken: string;
let medicToken: string;
let interviewerId: string;
/** The super-admin's own id — `/interviews/start` seats the caller, who then has to be skipped. */
let adminId: string;
let interviewerToken: string;
let phoneCounter = 70_000_000;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-batch-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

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
  expect(res.status).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};

const nextPhone = (): string => `010${String(phoneCounter++).padStart(8, '0')}`;

const sourceId = async (): Promise<string> => {
  const res = await request(app)
    .get('/api/v1/hr/applicant-sources')
    .query({ pageSize: 50 })
    .set('Authorization', `Bearer ${adminToken}`);
  const found = (res.body as { data: { id: string; key: string }[] }).data.find(
    (s) => s.key === 'internalHr',
  );
  if (found === undefined) throw new Error('internalHr source not seeded');
  return found.id;
};

const phaseByKey = async (key: string): Promise<EvaluationPhaseDto> => {
  const res = await request(app)
    .get('/api/v1/hr/evaluation-phases')
    .query({ pageSize: 50 })
    .set('Authorization', `Bearer ${adminToken}`);
  const found = (res.body as { data: EvaluationPhaseDto[] }).data.find((p) => p.key === key);
  if (found === undefined) throw new Error(`phase ${key} not seeded`);
  return found;
};

const stageId = async (key: string): Promise<string> => {
  const res = await request(app)
    .get('/api/v1/hr/interview-stages')
    .query({ pageSize: 50 })
    .set('Authorization', `Bearer ${adminToken}`);
  const found = (res.body as { data: { id: string; key: string }[] }).data.find(
    (s) => s.key === key,
  );
  if (found === undefined) throw new Error(`stage ${key} not seeded`);
  return found.id;
};

const passStage = async (applicantId: string, key: string): Promise<void> => {
  const interview = mutated<InterviewDto>(
    await request(app)
      .post('/api/v1/hr/interviews')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        applicantId,
        stageId: await stageId(key),
        scheduledAt: '2027-03-01T00:00:00.000Z',
        interviewerIds: [interviewerId],
      }),
  );
  const submitted = await request(app)
    .post(`/api/v1/hr/interviews/${interview.id}/evaluations`)
    .set('Authorization', `Bearer ${interviewerToken}`)
    .send({ recommendation: 'recommend', version: interview.version });
  await request(app)
    .post(`/api/v1/hr/interviews/${interview.id}/decide`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ outcome: 'passed', version: mutated<InterviewDto>(submitted).version });
};

/** An applicant who has cleared screening + both interview rounds — sitting in the phase queues. */
const readyApplicant = async (identity: { motherName?: string } = {}): Promise<ApplicantDto> => {
  const registered = await request(app)
    .post('/api/v1/hr/applicants')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      sourceId: await sourceId(),
      intakeChannel: 'internal',
      identity: {
        nationalId: nextNationalId(),
        fullNameAr: 'أحمد محمد',
        nationality: 'Egyptian',
        ...identity,
      },
      contact: { primaryPhone: nextPhone() },
    });
  expect(registered.status).toBe(201);
  const applicant = mutated<ApplicantDto>(registered);
  const screening = mutated<ScreeningDto>(
    await request(app)
      .post('/api/v1/hr/screenings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ applicantId: applicant.id }),
  );
  await request(app)
    .post(`/api/v1/hr/screenings/${screening.id}/decide`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ outcome: 'accepted', version: screening.version });
  await passStage(applicant.id, 'firstInterview');
  await passStage(applicant.id, 'secondInterview');
  return applicant;
};

// I6 — batch-LEVEL acts (create, add/remove members, issue, upload results, close, cancel) span
// many candidates, so there is no single workflow state to report and they keep the plain response.
// The per-CANDIDATE acts below (decide/void an item) do carry the envelope.
const createBatch = async (applicantIds: string[], title = 'دفعة'): Promise<EvaluationBatchDto> => {
  const phase = await phaseByKey('securityCheck');
  const res = await request(app)
    .post('/api/v1/hr/evaluation-batches')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ phaseId: phase.id, title, applicantIds });
  expect(res.status).toBe(201);
  return res.body.data as EvaluationBatchDto;
};

const issue = async (batch: EvaluationBatchDto): Promise<EvaluationBatchDto> => {
  const res = await request(app)
    .post(`/api/v1/hr/evaluation-batches/${batch.id}/issue`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ version: batch.version });
  expect(res.status).toBe(200);
  return res.body.data as EvaluationBatchDto;
};

/**
 * The batch once no package build is still running.
 *
 * `ready` seen twice, a beat apart, is the cheap proof that nothing is in flight: a build announces
 * itself by writing `building` before it does any work, so a second quiet read cannot follow one.
 * `failed` is terminal and returned at once — the assertion should say what failed, not time out.
 */
const settledPackage = async (id: string): Promise<EvaluationBatchDto> => {
  let last = await getBatch(id);
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (last.package.status === 'failed') return last;
    if (last.package.status === 'ready') {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const again = await getBatch(id);
      if (again.package.status === 'ready') return again;
      last = again;
      continue;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    last = await getBatch(id);
  }
  throw new Error(`batch ${id} never settled — package.status is ${last.package.status}`);
};

const getBatch = async (id: string): Promise<EvaluationBatchDto> => {
  const res = await request(app)
    .get(`/api/v1/hr/evaluation-batches/${id}`)
    .set('Authorization', `Bearer ${adminToken}`);
  expect(res.status).toBe(200);
  return res.body.data as EvaluationBatchDto;
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions].map((p) => p.key),
  );
  adminId = await mkUser('admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');

  // RW7 — a company doctor sees the medical phase only; the security batch must stay closed to them.
  const medicRole = await rbacService.createRole(
    {
      name: { en: 'Doctor', ar: 'طبيب' },
      permissionKeys: ['medicalCheck.view', 'medicalCheck.manage'],
    },
    adminId,
  );
  const medicId = await mkUser('doctor@ecms.local');
  await rbacService.ensureAssignment(medicId, String(medicRole._id), 'organization');

  const panelRole = await rbacService.createRole(
    {
      name: { en: 'Interviewer', ar: 'مُحاور' },
      permissionKeys: ['interview.view', 'interview.evaluate'],
    },
    adminId,
  );
  interviewerId = await mkUser('interviewer@ecms.local');
  await rbacService.ensureAssignment(interviewerId, String(panelRole._id), 'organization');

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
  medicToken = await login('doctor@ecms.local');
  interviewerToken = await login('interviewer@ecms.local');
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

describe('batch candidates', () => {
  it('lists applicants waiting at the phase and drops the ones already batched', async () => {
    const applicant = await readyApplicant();
    const phase = await phaseByKey('securityCheck');

    const before = await request(app)
      .get('/api/v1/hr/evaluation-batches/candidates')
      .query({ phaseId: phase.id })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(before.status).toBe(200);
    const pool = before.body.data as BatchCandidateDto[];
    expect(pool.map((c) => c.applicantId)).toContain(applicant.id);

    await createBatch([applicant.id]);

    const after = await request(app)
      .get('/api/v1/hr/evaluation-batches/candidates')
      .query({ phaseId: phase.id })
      .set('Authorization', `Bearer ${adminToken}`);
    expect((after.body.data as BatchCandidateDto[]).map((c) => c.applicantId)).not.toContain(
      applicant.id,
    );
  });

  it('lists the newest applicant first, and only the days asked for', async () => {
    const older = await readyApplicant();
    const newer = await readyApplicant();
    const phase = await phaseByKey('securityCheck');
    const candidates = async (query: Record<string, string | number>): Promise<string[]> => {
      const res = await request(app)
        .get('/api/v1/hr/evaluation-batches/candidates')
        .query({ phaseId: phase.id, limit: 500, ...query })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      return (res.body.data as BatchCandidateDto[]).map((c) => c.applicantId);
    };

    const all = await candidates({});
    expect(all.indexOf(newer.id)).toBeGreaterThanOrEqual(0);
    expect(all.indexOf(newer.id)).toBeLessThan(all.indexOf(older.id));

    // A range that holds now keeps both; a range that ended a year ago or starts tomorrow has none.
    const hour = 60 * 60 * 1000;
    const now = await candidates({
      createdFrom: new Date(Date.now() - hour).toISOString(),
      createdTo: new Date(Date.now() + hour).toISOString(),
    });
    expect(now).toEqual(expect.arrayContaining([older.id, newer.id]));
    expect(
      await candidates({ createdTo: new Date(Date.now() - 365 * 24 * hour).toISOString() }),
    ).not.toContain(newer.id);
    expect(
      await candidates({ createdFrom: new Date(Date.now() + 24 * hour).toISOString() }),
    ).toEqual([]);
  });

  it('refuses a phase the caller cannot manage (RW7)', async () => {
    const phase = await phaseByKey('securityCheck');
    const denied = await request(app)
      .get('/api/v1/hr/evaluation-batches/candidates')
      .query({ phaseId: phase.id })
      .set('Authorization', `Bearer ${medicToken}`);
    expect(denied.status).toBe(403);
  });
});

describe('drafting a batch', () => {
  it('allocates a SEC code, opens each evaluation and stamps the batch on it', async () => {
    const applicant = await readyApplicant();
    const batch = await createBatch([applicant.id], 'دفعة يوليو');

    expect(batch.code).toMatch(/^SEC-\d{4}-\d{6}$/);
    expect(batch.status).toBe('draft');
    expect(batch.counts).toMatchObject({
      total: 1,
      pending: 1,
      approved: 0,
      rejected: 0,
      voided: 0,
    });
    const item = batch.items[0]!;
    expect(item.applicantId).toBe(applicant.id);
    // I1 — the item drives the applicant's ordinary evaluation record, it does not replace it.
    const evaluation = await request(app)
      .get(`/api/v1/hr/evaluations/${item.evaluationId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(evaluation.status).toBe(200);
    expect((evaluation.body.data as EvaluationDto).batchCode).toBe(batch.code);
    expect((evaluation.body.data as EvaluationDto).status).toBe('waiting');
  });

  it('never lists a national id unmasked', async () => {
    const applicant = await readyApplicant();
    const batch = await createBatch([applicant.id]);
    const masked = batch.items[0]!.nationalIdMasked;
    expect(masked === null || masked.includes('*')).toBe(true);
  });

  it('refuses an individual phase — Medical Check is never batched (RW9)', async () => {
    const applicant = await readyApplicant();
    const medical = await phaseByKey('medicalExam');
    const res = await request(app)
      .post('/api/v1/hr/evaluation-batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ phaseId: medical.id, applicantIds: [applicant.id] });
    expect(res.status).toBe(422);
  });

  it('refuses a selection where nobody is eligible', async () => {
    const applicant = await readyApplicant();
    await createBatch([applicant.id]);
    const phase = await phaseByKey('securityCheck');
    // The same applicant is already held by an open batch of this phase.
    const again = await request(app)
      .post('/api/v1/hr/evaluation-batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ phaseId: phase.id, applicantIds: [applicant.id] });
    expect(again.status).toBe(422);
  });

  it('adds and removes members while the batch is a draft', async () => {
    const [a, b] = [await readyApplicant(), await readyApplicant()];
    const batch = await createBatch([a.id]);

    const added = await request(app)
      .post(`/api/v1/hr/evaluation-batches/${batch.id}/items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ applicantIds: [b.id], version: batch.version });
    expect(added.status).toBe(200);
    expect((added.body.data as EvaluationBatchDto).counts.total).toBe(2);

    const removed = await request(app)
      .delete(`/api/v1/hr/evaluation-batches/${batch.id}/items/${b.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: (added.body.data as EvaluationBatchDto).version });
    expect(removed.status).toBe(200);
    expect((removed.body.data as EvaluationBatchDto).counts.total).toBe(1);
  });
});

describe('issuing a batch', () => {
  it('freezes membership, stamps sentAt and queues the package', async () => {
    const applicant = await readyApplicant();
    const other = await readyApplicant();
    const issued = await issue(await createBatch([applicant.id]));

    expect(issued.status).toBe('issued');
    expect(issued.issuedAt).not.toBeNull();
    expect(issued.sentAt).not.toBeNull();
    expect(issued.package.status).toBe('queued');

    const late = await request(app)
      .post(`/api/v1/hr/evaluation-batches/${issued.id}/items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ applicantIds: [other.id], version: issued.version });
    expect(late.status).toBe(422);

    const removal = await request(app)
      .delete(`/api/v1/hr/evaluation-batches/${issued.id}/items/${applicant.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: issued.version });
    expect(removal.status).toBe(422);
  });

  it('refuses to issue an empty draft', async () => {
    const applicant = await readyApplicant();
    const batch = await createBatch([applicant.id]);
    const emptied = await request(app)
      .delete(`/api/v1/hr/evaluation-batches/${batch.id}/items/${applicant.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: batch.version });
    const res = await request(app)
      .post(`/api/v1/hr/evaluation-batches/${batch.id}/issue`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: (emptied.body.data as EvaluationBatchDto).version });
    expect(res.status).toBe(422);
  });

  it('builds a package the batch can still use when the PDF driver is disabled (RW8b)', async () => {
    const applicant = await readyApplicant();
    const issued = await issue(await createBatch([applicant.id]));

    // The worker job runs inline here — in production it is dispatched from the outbox.
    await buildEvaluationBatchPackage(issued.id);

    // TWO builds run for this batch, and only one of them is the line above: issuing emits a
    // RELIABLE event, and under test `enqueue` executes handlers inline while `nudgeOutboxRelay`
    // does not await them — so the outbox's own build is a floating promise racing this test.
    // Either order ends at `ready`; what differs is WHEN. Reading straight after the awaited call
    // can catch the other build's opening `package.status = 'building'` write, which is a fact
    // about the test's timing and not about the package. So wait for the batch to go quiet.
    const built = await settledPackage(issued.id);
    expect(built.package.status).toBe('ready');
    // There is no ZIP any more (owner, 2026-12-17). No CHROMIUM_PATH in CI: the missing PDF is reported.
    expect(built.package.archiveFileId).toBeNull();
    expect(built.package.archiveFileIds).toEqual([]);
    if (built.package.listPdfFileId === null) expect(built.package.error).not.toBeNull();
  });
});

// Owner, 2026-12-17: «if i edit the name of someone the name of tables still holding the previous name».
describe("an applicant's name corrected on the file", () => {
  it('reaches the open batch holding them, and leaves a closed one as it was printed', async () => {
    const applicant = await readyApplicant();
    const draft = await createBatch([applicant.id]);
    const before = draft.items[0]!.applicantName;

    const current = await request(app)
      .get(`/api/v1/hr/applicants/${applicant.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const renamed = await request(app)
      .patch(`/api/v1/hr/applicants/${applicant.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullNameAr: 'محمد أحمد علي حسن',
        version: (current.body.data as ApplicantDto).version,
      });
    expect(renamed.status, JSON.stringify(renamed.body)).toBe(200);

    // The follow runs on the applicant's event; give it a moment to land.
    let name = before;
    for (let attempt = 0; attempt < 50 && name === before; attempt += 1) {
      name = (await getBatch(draft.id)).items[0]!.applicantName;
      if (name === before) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(name).toBe('محمد أحمد علي حسن');
  });
});

describe("the security form's mother's name", () => {
  const getApplicant = async (id: string): Promise<ApplicantDto> => {
    const res = await request(app)
      .get(`/api/v1/hr/applicants/${id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    return res.body.data as ApplicantDto;
  };

  const setMotherName = (batch: EvaluationBatchDto, applicantId: string, motherName: string) =>
    request(app)
      .patch(`/api/v1/hr/evaluation-batches/${batch.id}/items/${applicantId}/mother-name`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ motherName, version: batch.version });

  it("starts from the applicant's own value", async () => {
    const applicant = await readyApplicant({ motherName: 'فاطمة علي حسن' });
    const batch = await createBatch([applicant.id]);
    expect(batch.items[0]!.motherName).toBe('فاطمة علي حسن');
  });

  it('is entered on this record only — the applicant file is not changed', async () => {
    const applicant = await readyApplicant();
    const batch = await createBatch([applicant.id]);
    expect(batch.items[0]!.motherName).toBeNull();

    const res = await setMotherName(batch, applicant.id, '  سعاد محمود  ');
    expect(res.status).toBe(200);
    expect((res.body.data as EvaluationBatchDto).items[0]!.motherName).toBe('سعاد محمود');
    expect((await getApplicant(applicant.id)).motherName).toBeNull();
  });

  it('refuses a blank name, a member not in the batch, and a closed batch', async () => {
    const [member, stranger] = [await readyApplicant(), await readyApplicant()];
    const batch = await createBatch([member.id]);
    expect((await setMotherName(batch, member.id, ' ')).status).toBe(400);
    expect((await setMotherName(batch, stranger.id, 'سعاد محمود')).status).toBe(404);

    const issued = await issue(batch);
    const approved = await request(app)
      .patch(`/api/v1/hr/evaluation-batches/${issued.id}/items/${member.id}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ result: 'approved', version: issued.version });
    expect(approved.status).toBe(200);
    const closed = await request(app)
      .post(`/api/v1/hr/evaluation-batches/${issued.id}/close`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: mutated<EvaluationBatchDto>(approved).version });
    expect(closed.status).toBe(200);
    expect(
      (await setMotherName(closed.body.data as EvaluationBatchDto, member.id, 'سعاد محمود')).status,
    ).toBe(422);
  });

  it('fills a blank from the applicant at issue, and never replaces one typed on the record', async () => {
    const [late, typed] = [await readyApplicant(), await readyApplicant()];
    const draft = await createBatch([late.id, typed.id]);
    const typedRes = await setMotherName(draft, typed.id, 'منى السيد');
    expect(typedRes.status).toBe(200);
    const withTyped = typedRes.body.data as EvaluationBatchDto;

    // Both applicant files get a mother's name only AFTER the members joined the batch.
    for (const id of [late.id, typed.id]) {
      const current = await getApplicant(id);
      const updated = await request(app)
        .patch(`/api/v1/hr/applicants/${id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ motherName: 'هدى إبراهيم', version: current.version });
      expect(updated.status).toBe(200);
    }

    const issued = await issue(await getBatch(withTyped.id));
    const byId = new Map(issued.items.map((i) => [i.applicantId, i.motherName]));
    expect(byId.get(late.id)).toBe('هدى إبراهيم');
    expect(byId.get(typed.id)).toBe('منى السيد');
  });

  it('queues the package again when corrected after issue, so the printed list carries it', async () => {
    const applicant = await readyApplicant({ motherName: 'فاطمة علي حسن' });
    const issued = await issue(await createBatch([applicant.id]));
    await buildEvaluationBatchPackage(issued.id);
    const built = await settledPackage(issued.id);
    expect(built.package.status).toBe('ready');

    const res = await setMotherName(built, applicant.id, 'فاطمة علي حسين');
    expect(res.status).toBe(200);
    const corrected = res.body.data as EvaluationBatchDto;
    expect(corrected.items[0]!.motherName).toBe('فاطمة علي حسين');
    expect(corrected.package.status).toBe('queued');
    // As above: the worker job runs inline here, racing the outbox's own build of the same batch.
    await buildEvaluationBatchPackage(issued.id);
    expect((await settledPackage(issued.id)).package.status).toBe('ready');
    expect((await getApplicant(applicant.id)).motherName).toBe('فاطمة علي حسن');
  });
});

describe('returning results and deciding items (RW8c)', () => {
  it('stamps returnedAt on the first upload and attributes a per-applicant document', async () => {
    const applicant = await readyApplicant();
    const issued = await issue(await createBatch([applicant.id]));

    const uploaded = await request(app)
      .post(`/api/v1/hr/evaluation-batches/${issued.id}/results`)
      .set('Authorization', `Bearer ${adminToken}`)
      .field('version', String(issued.version))
      .field('applicantId', applicant.id)
      .attach('file', Buffer.from('%PDF-1.4 clearance'), {
        filename: 'clearance.pdf',
        contentType: 'application/pdf',
      });
    expect(uploaded.status).toBe(201);
    const withResult = uploaded.body.data as EvaluationBatchDto;
    expect(withResult.returnedAt).not.toBeNull();
    expect(withResult.returnedDocuments).toHaveLength(1);
    expect(withResult.items[0]!.resultFileId).not.toBeNull();
  });

  it('decides the item THROUGH the evaluation record (I1)', async () => {
    const applicant = await readyApplicant();
    const issued = await issue(await createBatch([applicant.id]));
    const evaluationId = issued.items[0]!.evaluationId;

    const decided = await request(app)
      .patch(`/api/v1/hr/evaluation-batches/${issued.id}/items/${applicant.id}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ result: 'approved', version: issued.version });
    expect(decided.status).toBe(200);
    // I6 — deciding an ITEM names one candidate, so this act carries the full envelope even though
    // its `data` is the batch: the state reported is the candidate the decision was about.
    const body = envelope<EvaluationBatchDto>(decided);
    const after = body.data;
    expect(after.items[0]!.result).toBe('approved');
    expect(after.counts).toMatchObject({ pending: 0, approved: 1 });
    expect(body.workflow.applicantId).toBe(applicant.id);
    expect(body.workflow.applicantStatus).toBe('new');
    expect(body.timeline.produced.map((e) => e.type)).toContain('evaluationDecided');
    expect(
      counter(body.counters, `evaluation:${(await phaseByKey('securityCheck')).id}`),
    ).toBeDefined();

    const evaluation = await request(app)
      .get(`/api/v1/hr/evaluations/${evaluationId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect((evaluation.body.data as EvaluationDto).status).toBe('approved');
  });

  it('requires a reason to reject, and a rejection removes the applicant from the pipeline', async () => {
    const applicant = await readyApplicant();
    const issued = await issue(await createBatch([applicant.id]));

    const noReason = await request(app)
      .patch(`/api/v1/hr/evaluation-batches/${issued.id}/items/${applicant.id}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ result: 'rejected', version: issued.version });
    // The reason gate lives in the schema, so a missing one is a validation failure, not a
    // business-rule refusal.
    expect(noReason.status).toBe(400);

    const rejected = await request(app)
      .patch(`/api/v1/hr/evaluation-batches/${issued.id}/items/${applicant.id}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ result: 'rejected', reason: 'تحريات سلبية', version: issued.version });
    expect(rejected.status).toBe(200);
    // I6 — the departure is in the SAME response: no follow-up request can disagree with it.
    const body = envelope<EvaluationBatchDto>(rejected);
    expect(body.workflow.applicantId).toBe(applicant.id);
    expect(body.workflow.applicantStatus).toBe('rejected');
    expect(body.workflow.stage).toBeNull();
    expect(body.timeline.produced.map((e) => e.type)).toEqual(
      expect.arrayContaining(['evaluationDecided', 'rejected']),
    );

    const profile = await request(app)
      .get(`/api/v1/hr/applicants/${applicant.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect((profile.body.data as ApplicantDto).status).toBe('rejected');
  });

  it('voids an item without deleting it, and a voided item can no longer be decided', async () => {
    const applicant = await readyApplicant();
    const issued = await issue(await createBatch([applicant.id]));

    const voided = await request(app)
      .post(`/api/v1/hr/evaluation-batches/${issued.id}/items/${applicant.id}/void`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'انسحب المرشح', version: issued.version });
    expect(voided.status).toBe(200);
    const voidedBody = envelope<EvaluationBatchDto>(voided);
    const after = voidedBody.data;
    // Voiding names one candidate too, so it answers with that candidate's state (I6).
    expect(voidedBody.workflow.applicantId).toBe(applicant.id);
    // Nothing is removed, ever — the item stays with its reason.
    expect(after.items).toHaveLength(1);
    expect(after.items[0]!.result).toBe('voided');
    expect(after.items[0]!.reason).toBe('انسحب المرشح');
    expect(after.counts).toMatchObject({ total: 1, voided: 1, pending: 0 });

    const late = await request(app)
      .patch(`/api/v1/hr/evaluation-batches/${issued.id}/items/${applicant.id}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ result: 'approved', version: after.version });
    expect(late.status).toBe(422);
  });

  /** The roster upload hires from any stage; a cancelled check can be neither decided nor closed around. */
  it('takes somebody off an open batch when they are hired, and the batch can then close', async () => {
    const [hired, stays] = [await readyApplicant(), await readyApplicant()];
    const issued = await issue(await createBatch([hired.id, stays.id]));

    await applicantService.raiseLifecycleEvent(
      { userId: adminId } as unknown as AuthContext,
      hired.id,
      'hire',
      'hired as 9990001',
    );

    await vi.waitFor(
      async () =>
        expect((await getBatch(issued.id)).counts).toMatchObject({ total: 2, voided: 1, pending: 1 }),
      { timeout: 5_000 },
    );
    const batch = await getBatch(issued.id);
    const itemOf = (id: string) => batch.items.find((item) => item.applicantId === id);
    expect(itemOf(hired.id)).toMatchObject({ result: 'voided', reason: 'تم التعيين' });
    expect(itemOf(stays.id)?.result).toBe('pending');

    const decided = await request(app)
      .patch(`/api/v1/hr/evaluation-batches/${issued.id}/items/${stays.id}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ result: 'approved', version: batch.version });
    expect(decided.status).toBe(200);
    const closed = await request(app)
      .post(`/api/v1/hr/evaluation-batches/${issued.id}/close`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: envelope<EvaluationBatchDto>(decided).data.version });
    expect(closed.status).toBe(200);
  });

  /** Rejected at another check and accepted after all: the batch that is out still takes their result. */
  it('keeps somebody who left and came back decidable in the batch they went out in', async () => {
    const applicant = await readyApplicant();
    const issued = await issue(await createBatch([applicant.id]));
    const sent = issued.items[0]!.evaluationId;
    const checks = async (): Promise<EvaluationDto[]> => {
      const res = await request(app)
        .get(`/api/v1/hr/evaluations?applicantId=${applicant.id}&pageSize=50`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      return res.body.data as EvaluationDto[];
    };
    const decide = async (id: string, decision: string): Promise<void> => {
      const { version } = (await checks()).find((e) => e.id === id)!;
      const res = await request(app)
        .patch(`/api/v1/hr/evaluations/${id}/decision`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ decision, reason: 'سبب', version });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    };
    const medical = (await checks()).find((e) => e.phaseKey === 'medicalExam')!;
    await decide(medical.id, 'rejected');
    expect((await checks()).find((e) => e.id === sent)?.status).toBe('cancelled');
    await decide(medical.id, 'approved');

    const again = (await checks()).find((e) => e.phaseKey === 'securityCheck' && e.attempt === 2)!;
    expect(again).toMatchObject({ status: 'waiting', batchId: issued.id, batchCode: issued.code });
    const batch = await getBatch(issued.id);
    expect(batch.items.map((i) => [i.evaluationId, i.result])).toEqual([[again.id, 'pending']]);
    const decided = await request(app)
      .patch(`/api/v1/hr/evaluation-batches/${issued.id}/items/${applicant.id}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ result: 'approved', version: batch.version });
    expect(decided.status, JSON.stringify(decided.body)).toBe(200);
    expect((await checks()).find((e) => e.id === again.id)?.status).toBe('approved');
  });

  it('bulk approves a selection and reports partial success per item', async () => {
    const [a, b] = [await readyApplicant(), await readyApplicant()];
    const issued = await issue(await createBatch([a.id, b.id]));

    const res = await request(app)
      .post(`/api/v1/hr/evaluation-batches/${issued.id}/items/bulk`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'approve', ids: [a.id, b.id, '64b1f0aaaaaaaaaaaaaaaaab'] });
    expect(res.status).toBe(200);
    const result = bulkEnvelope(res);
    expect(result.requested).toBe(3);
    expect(result.succeeded).toBe(2);
    expect(result.failed).toBe(1);
    // I6/RW17 — the batch spans candidates, so it reports the entries it wrote and the counters
    // rather than a single workflow state.
    expect(result.timeline.produced.map((e) => e.type)).toEqual([
      'evaluationDecided',
      'evaluationDecided',
    ]);
    expect(
      counter(result.counters, `evaluation:${(await phaseByKey('securityCheck')).id}`),
    ).toBeDefined();

    expect((await getBatch(issued.id)).counts).toMatchObject({ approved: 2, pending: 0 });
  });
});

describe('closing and cancelling', () => {
  it('refuses to close while an item is still pending, then closes once every item is decided', async () => {
    const applicant = await readyApplicant();
    const issued = await issue(await createBatch([applicant.id]));

    const early = await request(app)
      .post(`/api/v1/hr/evaluation-batches/${issued.id}/close`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: issued.version });
    expect(early.status).toBe(422);

    const decided = await request(app)
      .patch(`/api/v1/hr/evaluation-batches/${issued.id}/items/${applicant.id}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ result: 'approved', version: issued.version });

    const closed = await request(app)
      .post(`/api/v1/hr/evaluation-batches/${issued.id}/close`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: mutated<EvaluationBatchDto>(decided).version });
    expect(closed.status).toBe(200);
    // Closing is a batch-LEVEL act — no single candidate, so no envelope (see the note above).
    expect((closed.body.data as EvaluationBatchDto).status).toBe('closed');
  });

  it('cancels with a reason, keeps the record, and returns the candidate to the queue', async () => {
    const applicant = await readyApplicant();
    const phase = await phaseByKey('securityCheck');
    const batch = await createBatch([applicant.id]);

    const cancelled = await request(app)
      .post(`/api/v1/hr/evaluation-batches/${batch.id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'أُلغيت الجولة', version: batch.version });
    expect(cancelled.status).toBe(200);
    expect((cancelled.body.data as EvaluationBatchDto).status).toBe('cancelled');
    expect((cancelled.body.data as EvaluationBatchDto).cancelledReason).toBe('أُلغيت الجولة');

    // A cancelled batch is kept forever, and its members are selectable again.
    const list = await request(app)
      .get('/api/v1/hr/evaluation-batches')
      .query({ pageSize: 100, status: 'cancelled' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect((list.body.data as EvaluationBatchSummaryDto[]).map((b) => b.id)).toContain(batch.id);

    const pool = await request(app)
      .get('/api/v1/hr/evaluation-batches/candidates')
      .query({ phaseId: phase.id })
      .set('Authorization', `Bearer ${adminToken}`);
    expect((pool.body.data as BatchCandidateDto[]).map((c) => c.applicantId)).toContain(
      applicant.id,
    );
  });

  it('a closed batch can no longer be changed', async () => {
    const applicant = await readyApplicant();
    const issued = await issue(await createBatch([applicant.id]));
    const decided = await request(app)
      .patch(`/api/v1/hr/evaluation-batches/${issued.id}/items/${applicant.id}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ result: 'approved', version: issued.version });
    const closed = (
      await request(app)
        .post(`/api/v1/hr/evaluation-batches/${issued.id}/close`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ version: mutated<EvaluationBatchDto>(decided).version })
    ).body.data as EvaluationBatchDto;

    const res = await request(app)
      .post(`/api/v1/hr/evaluation-batches/${closed.id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'متأخر', version: closed.version });
    expect(res.status).toBe(422);
  });
});

describe('batch list and access', () => {
  it('lists batches and hides the security phase from a caller who only sees medical (RW7)', async () => {
    const applicant = await readyApplicant();
    const batch = await createBatch([applicant.id]);

    const mine = await request(app)
      .get('/api/v1/hr/evaluation-batches')
      .query({ pageSize: 100 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(mine.status).toBe(200);
    expect((mine.body.data as EvaluationBatchSummaryDto[]).map((b) => b.id)).toContain(batch.id);

    const denied = await request(app)
      .get(`/api/v1/hr/evaluation-batches/${batch.id}`)
      .set('Authorization', `Bearer ${medicToken}`);
    expect(denied.status).toBe(403);
  });

  it('keeps another phase out of an UNFILTERED list — one collection, per-phase sight', async () => {
    const applicant = await readyApplicant();
    const batch = await createBatch([applicant.id]);

    const theirs = await request(app)
      .get('/api/v1/hr/evaluation-batches')
      .query({ pageSize: 100 })
      .set('Authorization', `Bearer ${medicToken}`);
    expect(theirs.status).toBe(200);
    expect((theirs.body.data as EvaluationBatchSummaryDto[]).map((b) => b.id)).not.toContain(
      batch.id,
    );
  });

  it('refuses a phase filter the caller cannot view', async () => {
    const phase = await phaseByKey('securityCheck');
    const denied = await request(app)
      .get('/api/v1/hr/evaluation-batches')
      .query({ phaseId: phase.id })
      .set('Authorization', `Bearer ${medicToken}`);
    expect(denied.status).toBe(403);
  });
});

// A candidate sent back to an earlier stage was still sitting in the batch they had been sent out
// in. The evaluation behind the item is superseded by the return — correctly, that is history —
// but the ITEM is live operational data: it kept `pending`, so the batch counted a candidate who
// was no longer at this phase, the printed list still carried them, and «every item must be
// decided or voided» blocked the batch from ever closing on someone nobody could decide.
//
// Voiding is the mechanism the batch already has for exactly this («candidate withdrew, sent in
// error…»): the item is retired, never removed, and the package filters voided items out.
describe('a candidate sent back to an earlier stage leaves the batch they were sent out in', () => {
  const returnToSecondInterview = async (applicantId: string, reason: string) => {
    const read = await request(app)
      .get(`/api/v1/hr/applicants/${applicantId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const version = (read.body.data as ApplicantDto).version;
    const stage2 = await stageId('secondInterview');
    return request(app)
      .post(`/api/v1/hr/applicants/${applicantId}/return-to-stage`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ target: { kind: 'interview', refId: stage2 }, reason, version });
  };

  it('voids their item in a DRAFT batch and corrects the counts', async () => {
    const applicant = await readyApplicant();
    const batch = await createBatch([applicant.id], 'دفعة الإرجاع');
    expect(batch.counts.pending).toBe(1);

    const res = await returnToSecondInterview(applicant.id, 'أُعيد إلى المقابلة الثانية');
    expect(res.status, JSON.stringify(res.body)).toBe(200);

    const after = await getBatch(batch.id);
    const item = after.items.find((i) => i.applicantId === applicant.id);
    // Retired, not removed: the row stays, with the reason on it.
    expect(item).toBeDefined();
    expect(item?.result).toBe('voided');
    expect(after.counts.pending).toBe(0);
    expect(after.counts.voided).toBe(1);
    expect(after.counts.total).toBe(1);
  });

  it('asks the issued batch’s printed list to be rebuilt without them', async () => {
    // WHAT THIS ASSERTS, precisely: the return marks the issued package for a rebuild inside its
    // own commit. Running the build is the worker's job — the same handler the issue and retry
    // paths use, and covered by their tests — so this does not wait for chromium; it checks that
    // the return asked, and that the builder will have a list to make without this candidate.
    const applicant = await readyApplicant();
    const issued = await issue(await createBatch([applicant.id], 'دفعة تُعاد طباعتها'));

    expect((await returnToSecondInterview(applicant.id, 'أُعيد — تُعاد الطباعة')).status).toBe(200);

    const after = await getBatch(issued.id);
    expect(after.items.find((i) => i.applicantId === applicant.id)?.result).toBe('voided');
    // Queued for a build, with any earlier failure cleared — and the builder skips voided items,
    // so the list it produces has nobody on it. The list that went out stays in Files as it was.
    expect(after.package.status).toBe('queued');
    expect(after.package.error).toBeNull();
  }, 30_000);

  it('lets them come forward again and go out in a NEW batch', async () => {
    const applicant = await readyApplicant();
    const first = await createBatch([applicant.id], 'الدفعة الأولى');

    expect((await returnToSecondInterview(applicant.id, 'أُعيد قبل الفحص')).status).toBe(200);

    // Forward again: the re-opened second round is started, submitted and passed…
    const stage2 = await stageId('secondInterview');
    const started = mutated<InterviewDto>(
      await request(app)
        .post('/api/v1/hr/interviews/start')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ applicantId: applicant.id, stageId: stage2, interviewerIds: [interviewerId] }),
    );
    const submitted = mutated<InterviewDto>(
      await request(app)
        .post(`/api/v1/hr/interviews/${started.id}/evaluations`)
        .set('Authorization', `Bearer ${interviewerToken}`)
        .send({ recommendation: 'recommend', version: started.version }),
    );
    const skipped = await request(app)
      .post(`/api/v1/hr/interviews/${started.id}/panel/skip`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ interviewerId: adminId, reason: 'لم يحضر', version: submitted.version });
    const passed = await request(app)
      .post(`/api/v1/hr/interviews/${started.id}/decide`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ outcome: 'passed', version: mutated<InterviewDto>(skipped).version });
    expect(passed.status, JSON.stringify(passed.body)).toBe(200);

    // …and they can be sent out again. This is what the void BUYS: membership is exclusive, so a
    // live item in the old batch would have refused the new one with «already in an open batch».
    const second = await createBatch([applicant.id], 'الدفعة الثانية');
    expect(second.id).not.toBe(first.id);
    expect(second.counts.pending).toBe(1);
  });

  it('leaves a CLOSED batch exactly as it was — that one is history', async () => {
    const applicant = await readyApplicant();
    const issued = await issue(await createBatch([applicant.id], 'دفعة مغلقة'));
    const decided = await request(app)
      .patch(`/api/v1/hr/evaluation-batches/${issued.id}/items/${applicant.id}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ result: 'approved', version: issued.version });
    const closed = await request(app)
      .post(`/api/v1/hr/evaluation-batches/${issued.id}/close`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: mutated<EvaluationBatchDto>(decided).version });
    expect(closed.status).toBe(200);

    const res = await returnToSecondInterview(applicant.id, 'أُعيد بعد إغلاق الدفعة');
    expect(res.status, JSON.stringify(res.body)).toBe(200);

    // The examiner's approval stands. A closed batch is a record of what was checked and decided,
    // and a later return does not reach back into it.
    const after = await getBatch(issued.id);
    expect(after.status).toBe('closed');
    expect(after.items.find((i) => i.applicantId === applicant.id)?.result).toBe('approved');
    expect(after.counts.approved).toBe(1);
    expect(after.counts.voided).toBe(0);
  });

  it('voids their item in an ISSUED batch too — the list already went out, the count must not lie', async () => {
    const applicant = await readyApplicant();
    const draft = await createBatch([applicant.id], 'دفعة صادرة');
    const issued = await issue(draft);
    expect(issued.status).toBe('issued');

    const res = await returnToSecondInterview(applicant.id, 'أُعيد بعد الإصدار');
    expect(res.status, JSON.stringify(res.body)).toBe(200);

    const after = await getBatch(draft.id);
    expect(after.items.find((i) => i.applicantId === applicant.id)?.result).toBe('voided');
    expect(after.counts.pending).toBe(0);
    expect(after.counts.voided).toBe(1);
  });
});

/**
 * «إضافة شخص للكشف» — a person put on ONE security-check list by hand. Two keys of their own:
 * `securityCheck.addToList` on top of managing the batch, and `securityCheck.viewIdCard` on top of
 * seeing it, for that person's card. Every add, removal and card view is its own audit act, with
 * the national ID masked.
 */
describe('a person added by hand to a security-check list', () => {
  /** Manages and sees security batches (and applicants) — but holds neither of the list's keys. */
  let officerToken = '';
  /** The same, plus `securityCheck.addToList`. */
  let keeperToken = '';
  let keeperId = '';
  /** Sees security batches, plus `securityCheck.viewIdCard`. */
  let viewerToken = '';
  let viewerId = '';

  const AUDIT_ACTS: AuditAction[] = [
    'batchManualEntryAdded',
    'batchManualEntryRemoved',
    'batchManualEntryCardViewed',
  ];

  beforeAll(async () => {
    const role = async (en: string, permissionKeys: string[], email: string): Promise<string> => {
      const created = await rbacService.createRole(
        { name: { en, ar: en }, permissionKeys },
        adminId,
      );
      const userId = await mkUser(email);
      await rbacService.ensureAssignment(userId, String(created._id), 'organization');
      return userId;
    };
    const manage = ['securityCheck.view', 'securityCheck.manageBatch', 'applicant.view'];
    await role('Security officer', manage, 'officer@ecms.local');
    keeperId = await role(
      'List keeper',
      [...manage, 'securityCheck.addToList'],
      'keeper@ecms.local',
    );
    viewerId = await role(
      'Card viewer',
      ['securityCheck.view', 'securityCheck.viewIdCard'],
      'viewer@ecms.local',
    );
    officerToken = await login('officer@ecms.local');
    keeperToken = await login('keeper@ecms.local');
    viewerToken = await login('viewer@ecms.local');
  });

  const add = (batch: EvaluationBatchDto, nationalId: string, token: string) =>
    request(app)
      .post(`/api/v1/hr/evaluation-batches/${batch.id}/manual-entries`)
      .set('Authorization', `Bearer ${token}`)
      .field('name', 'محمود سيد أحمد علي')
      .field('position', 'سائق')
      .field('nationalId', nationalId)
      .field('address', 'شارع النيل، العجوزة، الجيزة')
      .field('motherName', 'فاطمة حسن')
      .field('version', String(batch.version))
      .attach('file', generatedJpeg(1600, 1000, `card-${nationalId}`), {
        filename: 'card.jpg',
        contentType: 'image/jpeg',
      });

  const remove = (batch: EvaluationBatchDto, entryId: string, token: string) =>
    request(app)
      .delete(`/api/v1/hr/evaluation-batches/${batch.id}/manual-entries/${entryId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ version: batch.version });

  const openCard = (fileId: string, token: string) =>
    request(app)
      .get(`/api/v1/hr/recruitment-files/${fileId}/content`)
      .set('Authorization', `Bearer ${token}`);

  /** The batch's list acts in the trail, waiting a moment for the audit write to land. */
  const listAudit = async (batchId: string, count: number) => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const rows = await AuditLogModel.find({
        'entityRef.moduleId': 'hr',
        'entityRef.entityType': 'evaluationBatch',
        'entityRef.entityId': batchId,
        action: { $in: AUDIT_ACTS },
      })
        .sort({ at: 1 })
        .lean()
        .exec();
      if (rows.length >= count) return rows;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`fewer than ${count} list acts in the trail of ${batchId}`);
  };

  const fieldOf = (row: { changes: { field: string; new: unknown }[] }, field: string): unknown =>
    row.changes.find((c) => c.field === field)?.new;

  // Owner, 2026-12-17: «put the correction for the photo beside this national id card uploading».
  it('corrects a picked card photo through the reader and saves nothing', async () => {
    const batch = await createBatch([(await readyApplicant()).id], 'كشف يدوي — تصحيح الصورة');
    const cutPhoto = (answer: 'found' | 'notFound' | 'unavailable') =>
      request(app)
        .post(`/api/v1/hr/evaluation-batches/${batch.id}/manual-entries/card-cut`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', generatedJpeg(1600, 1000, `cut-${answer}`), {
          filename: 'card.jpg',
          contentType: 'image/jpeg',
        });

    // No reader wired: said so, never an error.
    const none = await cutPhoto('unavailable');
    expect(none.status, JSON.stringify(none.body)).toBe(200);
    expect(none.body.data).toEqual({ status: 'unavailable' });

    const corrected = Buffer.from('corrected-card-jpeg');
    let found = true;
    setNationalIdOcrProvider({
      id: 'fake-reader',
      available: true,
      extract: () => Promise.resolve({}),
      cutCard: () =>
        Promise.resolve(
          found
            ? { status: 'found', image: corrected, side: 'front', turned: 90, corners: [[0, 0], [1, 0], [1, 1], [0, 1]], notWhole: false }
            : { status: 'notFound' },
        ),
    });
    try {
      const res = await cutPhoto('found');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.data).toMatchObject({ status: 'found', side: 'front', notWhole: false });
      expect(Buffer.from(res.body.data.imageBase64 as string, 'base64').equals(corrected)).toBe(true);
      found = false;
      expect((await cutPhoto('notFound')).body.data).toEqual({ status: 'notFound' });
    } finally {
      resetNationalIdOcrProvider();
    }
    // Nothing was added to the list.
    expect((await getBatch(batch.id)).manualEntries).toHaveLength(0);
  });

  // Owner, 2026-12-17: «i dont need anything is must … he can put the data or not».
  it('takes a person with only a name — every other field optional — but not an empty row', async () => {
    const batch = await createBatch([(await readyApplicant()).id], 'كشف يدوي — اختياري');
    const onlyName = await request(app)
      .post(`/api/v1/hr/evaluation-batches/${batch.id}/manual-entries`)
      .set('Authorization', `Bearer ${adminToken}`)
      .field('name', 'اسم فقط')
      .field('nationalId', '')
      .field('version', String(batch.version));
    expect(onlyName.status, JSON.stringify(onlyName.body)).toBe(201);
    const [entry] = (onlyName.body.data as EvaluationBatchDto).manualEntries;
    expect(entry).toMatchObject({
      name: 'اسم فقط',
      position: null,
      nationalIdMasked: '',
      address: '',
      motherName: '',
      cardFileId: null,
    });

    const after = onlyName.body.data as EvaluationBatchDto;
    const empty = await request(app)
      .post(`/api/v1/hr/evaluation-batches/${batch.id}/manual-entries`)
      .set('Authorization', `Bearer ${adminToken}`)
      .field('version', String(after.version));
    expect(empty.status, JSON.stringify(empty.body)).toBe(400);
    expect((await getBatch(batch.id)).manualEntries).toHaveLength(1);
  });

  // Owner, 2026-12-17: «a super admin only could bring it back from صادرة … not appearing to any hr».
  it('returns an issued batch to draft for the Super Admin only, and never once a decision is in', async () => {
    const reopen = (batch: EvaluationBatchDto, token: string) =>
      request(app)
        .post(`/api/v1/hr/evaluation-batches/${batch.id}/reopen`)
        .set('Authorization', `Bearer ${token}`)
        .send({ version: batch.version });

    const [first, second] = [await readyApplicant(), await readyApplicant()];
    const draft = await createBatch([first.id, second.id], 'كشف — إرجاع إلى مسودة');
    expect((await reopen(draft, adminToken)).status).toBe(422);

    const issued = await issue(draft);
    // Whoever manages the batch is not enough.
    expect((await reopen(issued, officerToken)).status).toBe(403);
    expect((await getBatch(issued.id)).status).toBe('issued');

    const back = await reopen(issued, adminToken);
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    const reopened = back.body.data as EvaluationBatchDto;
    expect(reopened).toMatchObject({ status: 'draft', issuedAt: null, sentAt: null });
    expect(reopened.items).toHaveLength(2);

    // Issued again, and a member decided: the results came back against THIS issue.
    const again = await issue(reopened);
    const decided = await request(app)
      .patch(`/api/v1/hr/evaluation-batches/${again.id}/items/${first.id}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ result: 'approved', version: again.version });
    expect(decided.status).toBe(200);
    const refused = await reopen(mutated<EvaluationBatchDto>(decided), adminToken);
    expect(refused.status, JSON.stringify(refused.body)).toBe(422);
    expect((await getBatch(again.id)).status).toBe('issued');
  });

  it('refuses adding or removing without securityCheck.addToList, even to whoever manages the batch (403)', async () => {
    const batch = await createBatch([(await readyApplicant()).id], 'كشف يدوي — بلا صلاحية');
    const nationalId = nextNationalId();

    const refused = await add(batch, nationalId, officerToken);
    expect(refused.status, JSON.stringify(refused.body)).toBe(403);
    expect((await getBatch(batch.id)).manualEntries).toEqual([]);

    const added = await add(batch, nationalId, adminToken);
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    const withEntry = added.body.data as EvaluationBatchDto;
    const entryId = withEntry.manualEntries[0]?.id ?? '';

    const notRemoved = await remove(withEntry, entryId, officerToken);
    expect(notRemoved.status, JSON.stringify(notRemoved.body)).toBe(403);
    expect((await getBatch(batch.id)).manualEntries.map((e) => e.id)).toEqual([entryId]);

    // Nor «السجل»: the batch is theirs to see, the list's activity is not.
    const activity = await request(app)
      .get(`/api/v1/hr/evaluation-batches/${batch.id}/manual-entries/activity`)
      .set('Authorization', `Bearer ${officerToken}`);
    expect(activity.status).toBe(403);
  });

  it('with the key, adds and removes — one audit act of its own each, the national ID masked', async () => {
    const batch = await createBatch([(await readyApplicant()).id], 'كشف يدوي — إضافة وحذف');
    const nationalId = nextNationalId();

    const added = await add(batch, nationalId, keeperToken);
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    const withEntry = added.body.data as EvaluationBatchDto;
    const [entry] = withEntry.manualEntries;
    expect(entry).toMatchObject({
      name: 'محمود سيد أحمد علي',
      nationalIdMasked: maskNationalId(nationalId),
    });
    expect(entry?.cardFileId).not.toBeNull();

    const removed = await remove(withEntry, entry?.id ?? '', keeperToken);
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    expect((removed.body.data as EvaluationBatchDto).manualEntries).toEqual([]);

    const rows = await listAudit(batch.id, 2);
    expect(rows.map((row) => row.action)).toEqual([
      'batchManualEntryAdded',
      'batchManualEntryRemoved',
    ]);
    for (const row of rows) {
      expect(fieldOf(row, 'batchCode')).toBe(batch.code);
      expect(fieldOf(row, 'entryId')).toBe(entry?.id);
      expect(fieldOf(row, 'name')).toBe('محمود سيد أحمد علي');
      expect(fieldOf(row, 'nationalIdMasked')).toBe(maskNationalId(nationalId));
      expect(String(row.actor.userId)).toBe(keeperId);
    }
    // The whole number is nowhere in the batch's trail.
    const everything = await AuditLogModel.find({ 'entityRef.entityId': batch.id }).lean().exec();
    expect(JSON.stringify(everything)).not.toContain(nationalId);

    // «السجل» for the keeper: newest first.
    const activity = await request(app)
      .get(`/api/v1/hr/evaluation-batches/${batch.id}/manual-entries/activity`)
      .set('Authorization', `Bearer ${keeperToken}`);
    expect(activity.status, JSON.stringify(activity.body)).toBe(200);
    const acts = activity.body.data as BatchManualEntryActivityDto[];
    expect(acts.map((a) => a.act)).toEqual(['removed', 'added']);
    expect(acts[0]).toMatchObject({
      entryId: entry?.id,
      nationalIdMasked: maskNationalId(nationalId),
    });
    expect(JSON.stringify(acts)).not.toContain(nationalId);
  });

  it('opens a hand-added card only with securityCheck.viewIdCard — an applicant card is unaffected; each view audited', async () => {
    const applicant = await readyApplicant();
    const batch = await createBatch([applicant.id], 'كشف يدوي — البطاقة');
    const nationalId = nextNationalId();
    const added = await add(batch, nationalId, keeperToken);
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    const withEntry = added.body.data as EvaluationBatchDto;
    const cardFileId = withEntry.manualEntries[0]?.cardFileId ?? '';

    // Sees the batch, but not the card: the file does not exist for them.
    expect((await openCard(cardFileId, officerToken)).status).toBe(404);
    const shown = await openCard(cardFileId, viewerToken);
    expect(shown.status).toBe(200);
    expect(shown.headers['content-type']).toContain('image/jpeg');

    // An applicant's own card, filed under the applicant, opens as it always did.
    const ctx: AuthContext = {
      userId: adminId,
      sessionId: 'seed',
      branchId: null,
      departmentId: null,
      sectionId: null,
      locale: 'en',
      permissions: { 'file.create': 'organization' },
      permissionVersion: 1,
      isPrivileged: true,
    };
    const applicantCard = await fileService.upload(
      ctx,
      {
        moduleId: 'hr',
        entityType: 'applicant',
        entityId: applicant.id,
        categoryId: await resolveNationalIdCardCategoryId(),
        displayName: 'applicant card',
        visibility: 'private',
        tags: [],
      },
      {
        originalName: 'front.jpg',
        mime: 'image/jpeg',
        size: 64,
        buffer: generatedJpeg(1600, 1000, 'applicant'),
      },
    );
    expect((await openCard(String(applicantCard._id), officerToken)).status).toBe(200);

    // Taken off the list, the person's card stays behind the key.
    const removed = await remove(withEntry, withEntry.manualEntries[0]?.id ?? '', keeperToken);
    expect(removed.status).toBe(200);
    expect((await openCard(cardFileId, officerToken)).status).toBe(404);
    expect((await openCard(cardFileId, viewerToken)).status).toBe(200);

    const rows = await listAudit(batch.id, 4);
    const views = rows.filter((row) => row.action === 'batchManualEntryCardViewed');
    expect(views).toHaveLength(2);
    expect(views.every((row) => String(row.actor.userId) === viewerId)).toBe(true);
    expect(fieldOf(views[0] as never, 'nationalIdMasked')).toBe(maskNationalId(nationalId));
    expect(fieldOf(views[0] as never, 'name')).toBe('محمود سيد أحمد علي');
    // A view after the removal still names the entry it was.
    expect(fieldOf(views[1] as never, 'entryId')).toBe(withEntry.manualEntries[0]?.id);
    expect(JSON.stringify(rows)).not.toContain(nationalId);
  });
});

describe('«بيانات ناقصة» names the members with no ID card on file', () => {
  const missing = (batchId: string, token = adminToken) =>
    request(app)
      .get(`/api/v1/hr/evaluation-batches/${batchId}/missing-cards`)
      .set('Authorization', `Bearer ${token}`);

  /** A made-up card image filed on the applicant, as the folder files one. */
  const fileCard = async (applicantId: string, tags: string[]): Promise<void> => {
    const ctx: AuthContext = {
      userId: adminId,
      sessionId: 'seed',
      branchId: null,
      departmentId: null,
      sectionId: null,
      locale: 'en',
      permissions: { 'file.create': 'organization' },
      permissionVersion: 1,
      isPrivileged: true,
    };
    await fileService.upload(
      ctx,
      {
        moduleId: 'hr',
        entityType: 'applicant',
        entityId: applicantId,
        categoryId: await resolveNationalIdCardCategoryId(),
        displayName: 'made-up card',
        visibility: 'private',
        tags,
      },
      {
        originalName: 'card.jpg',
        mime: 'image/jpeg',
        size: 64,
        buffer: generatedJpeg(1600, 1000, `card-${applicantId}`),
      },
    );
  };

  it('lists who has no card front — a back alone is not one — and drops them once one is filed', async () => {
    const tagged = await readyApplicant();
    const filedBeforeSides = await readyApplicant();
    const backOnly = await readyApplicant();
    const nothing = await readyApplicant();
    await fileCard(tagged.id, [nationalIdCardTag('front')]);
    // Filed before the two sides were told apart: an untagged image in the ID-card category.
    await fileCard(filedBeforeSides.id, []);
    await fileCard(backOnly.id, [nationalIdCardTag('back')]);
    const batch = await createBatch([tagged.id, filedBeforeSides.id, backOnly.id, nothing.id]);

    const first = await missing(batch.id);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect([...(first.body.data as BatchMissingCardsDto).applicantIds].sort()).toEqual(
      [backOnly.id, nothing.id].sort(),
    );

    await fileCard(nothing.id, [nationalIdCardTag('front')]);
    const after = await missing(batch.id);
    expect((after.body.data as BatchMissingCardsDto).applicantIds).toEqual([backOnly.id]);
  });

  it('leaves out a member taken off the batch, and answers only whoever may see it', async () => {
    const kept = await readyApplicant();
    const voided = await readyApplicant();
    const issued = await issue(await createBatch([kept.id, voided.id]));
    const off = await request(app)
      .post(`/api/v1/hr/evaluation-batches/${issued.id}/items/${voided.id}/void`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'سُحب من الكشف', version: issued.version });
    expect(off.status, JSON.stringify(off.body)).toBe(200);

    expect(((await missing(issued.id)).body.data as BatchMissingCardsDto).applicantIds).toEqual([
      kept.id,
    ]);
    expect([403, 404]).toContain((await missing(issued.id, medicToken)).status);
  });
});
