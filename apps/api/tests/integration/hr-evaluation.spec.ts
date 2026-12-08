// Evaluation phases (post-interview checks) integration suite. Boots the HR manifest and exercises
// the evaluation-phase engine: the seeded phase catalog, opening an applicant's evaluation, file
// attach/remove, the approve/reject decision (reason gate), the reject → applicant-leaves-pipeline
// hook, decision editability, and the admin-configurable (extensible) catalog.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import {
  platformPermissions,
  SettingKeys,
  type ApplicantDto,
  type EvaluationDto,
  type RecruitmentStageCountsDto,
  type RecruitmentTimelineEntryDto,
  type ReturnToStagePreviewDto,
  type EvaluationPhaseDto,
  type InterviewDto,
  type ScreeningDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { migrateRecruitmentWorkflow } from '../../src/modules/hr/recruitment/recruitment.migration';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';
import { actionEnabled, bulkEnvelope, counter, envelope, mutated } from './helpers/workflow-envelope';
import { nextNationalId } from './helpers/national-id';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken: string;
let aliceToken: string;
let interviewerId: string;
/** The super-admin's own user id — needed to skip them off a panel `/start` seated them on. */
let adminId: string;
let interviewerToken: string;
let phoneCounter = 60_000_000;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-eval-test-${Date.now()}`;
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
  const found = (res.body as { data: { id: string; key: string }[] }).data.find((s) => s.key === 'internalHr');
  if (found === undefined) throw new Error('internalHr source not seeded');
  return found.id;
};

const registerApplicant = async (): Promise<ApplicantDto> => {
  const res = await request(app)
    .post('/api/v1/hr/applicants')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      sourceId: await sourceId(),
      intakeChannel: 'internal',
      identity: { nationalId: nextNationalId(), fullNameAr: 'أحمد محمد', nationality: 'Egyptian' },
      contact: { primaryPhone: nextPhone() },
    });
  expect(res.status).toBe(201);
  return mutated<ApplicantDto>(res);
};

const phases = async (): Promise<EvaluationPhaseDto[]> => {
  const res = await request(app)
    .get('/api/v1/hr/evaluation-phases')
    .query({ pageSize: 50 })
    .set('Authorization', `Bearer ${adminToken}`);
  expect(res.status).toBe(200);
  return (res.body as { data: EvaluationPhaseDto[] }).data;
};

const phaseByKey = async (key: string): Promise<EvaluationPhaseDto> => {
  const found = (await phases()).find((p) => p.key === key);
  if (found === undefined) throw new Error(`phase ${key} not seeded`);
  return found;
};

const open = (applicantId: string, phaseId: string) =>
  request(app)
    .post('/api/v1/hr/evaluations')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ applicantId, phaseId });

const decide = (id: string, body: Record<string, unknown>) =>
  request(app).patch(`/api/v1/hr/evaluations/${id}/decision`).set('Authorization', `Bearer ${adminToken}`).send(body);

const applicantStatus = async (id: string): Promise<string> => {
  const res = await request(app).get(`/api/v1/hr/applicants/${id}`).set('Authorization', `Bearer ${adminToken}`);
  return (res.body.data as ApplicantDto).status; // a read — unchanged by I6
};

const stageId = async (key: string): Promise<string> => {
  const res = await request(app).get('/api/v1/hr/interview-stages').query({ pageSize: 50 }).set('Authorization', `Bearer ${adminToken}`);
  const found = (res.body as { data: { id: string; key: string }[] }).data.find((s) => s.key === key);
  if (found === undefined) throw new Error(`stage ${key} not seeded`);
  return found.id;
};

const passStage = async (applicantId: string, key: string): Promise<void> => {
  const interview = mutated<InterviewDto>(
    await request(app)
      .post('/api/v1/hr/interviews')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ applicantId, stageId: await stageId(key), scheduledAt: '2027-03-01T00:00:00.000Z', interviewerIds: [interviewerId] }),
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

/** An applicant who has cleared screening + both interview rounds — eligible for evaluations. */
const readyApplicant = async (): Promise<ApplicantDto> => {
  const applicant = await registerApplicant();
  const screening = mutated<ScreeningDto>(
    await request(app).post('/api/v1/hr/screenings').set('Authorization', `Bearer ${adminToken}`).send({ applicantId: applicant.id }),
  );
  await request(app)
    .post(`/api/v1/hr/screenings/${screening.id}/decide`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ outcome: 'accepted', version: screening.version });
  await passStage(applicant.id, 'firstInterview');
  await passStage(applicant.id, 'secondInterview');
  return applicant;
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
  await mkUser('alice@ecms.local');

  const panelRole = await rbacService.createRole(
    { name: { en: 'Interviewer', ar: 'مُحاور' }, permissionKeys: ['interview.view', 'interview.evaluate'] },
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
  await settingsService.set(ctx, { key: SettingKeys.TotpEnforcedForPrivileged, scope: 'organization', value: false });

  adminToken = await login('admin@ecms.local');
  aliceToken = await login('alice@ecms.local');
  interviewerToken = await login('interviewer@ecms.local');
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

describe('evaluation phases — seeded catalog & permissions', () => {
  it('seeds Security Check / Medical Examination / Driving Test in order', async () => {
    const list = await phases();
    const keys = list.map((p) => p.key);
    expect(keys).toEqual(expect.arrayContaining(['securityCheck', 'medicalExam', 'drivingTest']));
    const security = list.find((p) => p.key === 'securityCheck');
    const driving = list.find((p) => p.key === 'drivingTest');
    expect(security?.order).toBe(1);
    expect(driving?.driversOnly).toBe(true);
  });

  it('denies a user without evaluation.view', async () => {
    const denied = await request(app).get('/api/v1/hr/evaluations').set('Authorization', `Bearer ${aliceToken}`);
    expect(denied.status).toBe(403);
  });
});

describe('evaluations — appointments (RW9)', () => {
  it('books and clears the visit on a phase that schedules one', async () => {
    const applicant = await readyApplicant();
    const medical = await phaseByKey('medicalExam');
    const evaluation = mutated<EvaluationDto>(await open(applicant.id, medical.id));

    const booked = await request(app)
      .patch(`/api/v1/hr/evaluations/${evaluation.id}/appointment`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ appointmentAt: '2027-05-01T09:00:00.000Z', version: evaluation.version });
    expect(booked.status).toBe(200);
    const bookedBody = envelope<EvaluationDto>(booked);
    expect(bookedBody.data.appointmentAt).toBe('2027-05-01T09:00:00.000Z');
    // I6 — booking a visit does not MOVE the phase, so the state is unchanged; but RW9 does put
    // the booking on the candidate's history, and the envelope carries that entry rather than
    // making the client re-read the timeline to see the visit it just booked.
    expect(bookedBody.workflow.stage?.kind).toBe('evaluation');
    expect(bookedBody.workflow.status).toBe('waiting');
    expect(bookedBody.timeline.produced.map((e) => e.type)).toEqual(['note']);
    expect(bookedBody.timeline.produced[0]?.note).toContain('2027-05-01T09:00:00.000Z');
    expect(counter(bookedBody.counters, `evaluation:${medical.id}`)).toBeDefined();

    const cleared = await request(app)
      .patch(`/api/v1/hr/evaluations/${evaluation.id}/appointment`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ appointmentAt: null, version: bookedBody.data.version });
    expect(cleared.status).toBe(200);
    expect(mutated<EvaluationDto>(cleared).appointmentAt).toBeNull();
  });

  it('refuses an appointment on a phase that does not schedule one', async () => {
    const applicant = await readyApplicant();
    const security = await phaseByKey('securityCheck');
    const evaluation = mutated<EvaluationDto>(await open(applicant.id, security.id));

    const res = await request(app)
      .patch(`/api/v1/hr/evaluations/${evaluation.id}/appointment`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ appointmentAt: '2027-05-01T09:00:00.000Z', version: evaluation.version });
    expect(res.status).toBe(422);
  });
});

describe('evaluations — open, files, decision', () => {
  it('opens a waiting evaluation (idempotent) and attaches then removes a file', async () => {
    const applicant = await readyApplicant();
    const phase = await phaseByKey('securityCheck');

    const opened = await open(applicant.id, phase.id);
    expect(opened.status).toBe(201);
    const openedBody = envelope<EvaluationDto>(opened);
    const evaluation = openedBody.data;
    expect(evaluation.status).toBe('waiting');
    expect(evaluation.files).toHaveLength(0);
    // I6/I10 — capability lives in `availableActions`: the phase is waiting, so it can be decided.
    expect(openedBody.workflow.applicantId).toBe(applicant.id);
    expect(actionEnabled(openedBody.workflow, 'approve')).toBe(true);
    expect(actionEnabled(openedBody.workflow, 'reject')).toBe(true);
    expect(counter(openedBody.counters, `evaluation:${phase.id}`)).toBeDefined();

    // Idempotent: opening the same (applicant, phase) returns the same record.
    const again = await open(applicant.id, phase.id);
    expect(mutated<EvaluationDto>(again).id).toBe(evaluation.id);

    const uploaded = await request(app)
      .post(`/api/v1/hr/evaluations/${evaluation.id}/files`)
      .set('Authorization', `Bearer ${adminToken}`)
      .field('version', String(evaluation.version))
      .attach('file', Buffer.from('%PDF-1.4 security clearance'), {
        filename: 'clearance.pdf',
        contentType: 'application/pdf',
      });
    expect(uploaded.status).toBe(201);
    // Multipart attach and JSON detach both answer with the envelope — one contract, no exceptions.
    const withFile = mutated<EvaluationDto>(uploaded);
    expect(withFile.files).toHaveLength(1);

    const removed = await request(app)
      .delete(`/api/v1/hr/evaluations/${evaluation.id}/files/${withFile.files[0]!.fileId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: withFile.version });
    expect(removed.status).toBe(200);
    const removedBody = envelope<EvaluationDto>(removed);
    expect(removedBody.data.files).toHaveLength(0);
    expect(removedBody.workflow.status).toBe('waiting');
    expect(removedBody.timeline.produced).toEqual([]);
  });

  it('requires a reason to reject, removes the applicant from the pipeline, and stays editable', async () => {
    const applicant = await readyApplicant();
    // securityCheck is the first phase (no prior-phase gate); the reject behavior is what's asserted.
    const phase = await phaseByKey('securityCheck');
    const evaluation = mutated<EvaluationDto>(await open(applicant.id, phase.id));

    // Missing reason → request-schema validation failure (400).
    expect((await decide(evaluation.id, { decision: 'rejected', version: evaluation.version })).status).toBe(400);

    const rejected = await decide(evaluation.id, { decision: 'rejected', reason: 'failed medical', version: evaluation.version });
    expect(rejected.status).toBe(200);
    const rejectedBody = envelope<EvaluationDto>(rejected);
    expect(rejectedBody.data.status).toBe('rejected');
    // I6 — the decision and the departure it caused arrive together, in one response.
    expect(rejectedBody.workflow.applicantStatus).toBe('rejected');
    expect(rejectedBody.workflow.stage).toBeNull();
    expect(rejectedBody.timeline.produced.map((e) => e.type)).toEqual(
      expect.arrayContaining(['evaluationDecided', 'rejected']),
    );
    expect(counter(rejectedBody.counters, `evaluation:${phase.id}`)).toBeDefined();
    // Reject removes the applicant from the active pipeline.
    expect(await applicantStatus(applicant.id)).toBe('rejected');

    // The decision is editable: correcting to approved re-decides the same record. A correction
    // always carries its reason (the rulebook refuses it otherwise).
    const corrected = await decide(evaluation.id, {
      decision: 'approved',
      reason: 'medical report was misread',
      version: rejectedBody.data.version,
    });
    expect(corrected.status).toBe(200);
    const correctedBody = envelope<EvaluationDto>(corrected);
    expect(correctedBody.data.status).toBe('approved');
    expect(correctedBody.timeline.produced.map((e) => e.type)).toContain('evaluationDecided');
  });
});

describe('evaluation phases — extensible catalog', () => {
  it('lets an admin add a new phase and rejects an active order clash', async () => {
    const created = await request(app)
      .post('/api/v1/hr/evaluation-phases')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ key: 'referenceCheck', name: { en: 'Reference Check', ar: 'التحقق من المراجع' }, order: 9 });
    expect(created.status).toBe(201);
    expect((created.body.data as EvaluationPhaseDto).order).toBe(9);

    const clash = await request(app)
      .post('/api/v1/hr/evaluation-phases')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ key: 'another', name: { en: 'Another', ar: 'أخرى' }, order: 1 });
    expect(clash.status).toBe(409);
  });
});

describe('evaluations — bulk approve/reject (RW10/RW17/I4)', () => {
  const bulk = (body: Record<string, unknown>, token = adminToken) =>
    request(app)
      .post('/api/v1/hr/evaluations/bulk')
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  it('approves a phase queue and reports one result per id', async () => {
    const phase = await phaseByKey('securityCheck');
    const a = mutated<EvaluationDto>(await open((await readyApplicant()).id, phase.id));
    const b = mutated<EvaluationDto>(await open((await readyApplicant()).id, phase.id));

    const res = await bulk({ action: 'approve', ids: [a.id, b.id], phaseId: phase.id });
    expect(res.status).toBe(200);
    const result = bulkEnvelope(res);
    expect(result.requested).toBe(2);
    expect(result.succeeded).toBe(2);
    expect(result.failed).toBe(0);
    // I6/RW17 — one entry per record that moved, plus the phase counter the queue redraws from.
    expect(result.timeline.produced.map((e) => e.type)).toEqual(['evaluationDecided', 'evaluationDecided']);
    expect(counter(result.counters, `evaluation:${phase.id}`)).toBeDefined();

    const after = await request(app)
      .get(`/api/v1/hr/evaluations/${a.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect((after.body.data as EvaluationDto).status).toBe('approved');
  });

  it('refuses a selection that spans another phase, per id', async () => {
    const security = await phaseByKey('securityCheck');
    const driving = await phaseByKey('drivingTest');
    const mine = mutated<EvaluationDto>(await open((await readyApplicant()).id, security.id));
    const other = mutated<EvaluationDto>(await open((await readyApplicant()).id, driving.id));

    const res = await bulk({ action: 'approve', ids: [mine.id, other.id], phaseId: security.id });
    expect(res.status).toBe(200);
    const result = bulkEnvelope(res);
    expect(result.succeeded).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.results.find((r) => r.id === other.id)?.ok).toBe(false);
    // Only the in-phase record moved, so only it wrote history.
    expect(result.timeline.produced.map((e) => e.type)).toEqual(['evaluationDecided']);
  });

  it('requires a reason to reject, and rejects the applicants when given one', async () => {
    const phase = await phaseByKey('securityCheck');
    const applicant = await readyApplicant();
    const evaluation = mutated<EvaluationDto>(await open(applicant.id, phase.id));

    expect((await bulk({ action: 'reject', ids: [evaluation.id], phaseId: phase.id })).status).toBe(400);

    const res = await bulk({
      action: 'reject',
      ids: [evaluation.id],
      phaseId: phase.id,
      reason: 'security clearance denied',
    });
    expect(res.status).toBe(200);
    const result = bulkEnvelope(res);
    expect(result.succeeded).toBe(1);
    expect(result.timeline.produced.map((e) => e.type)).toEqual(
      expect.arrayContaining(['evaluationDecided', 'rejected']),
    );
    expect(counter(result.counters, 'applicants')).toBeDefined();
    expect(await applicantStatus(applicant.id)).toBe('rejected');
  });

  it('needs the manage permission', async () => {
    const phase = await phaseByKey('securityCheck');
    const evaluation = mutated<EvaluationDto>(await open((await readyApplicant()).id, phase.id));
    const res = await bulk({ action: 'approve', ids: [evaluation.id], phaseId: phase.id }, aliceToken);
    expect(res.status).toBe(403);
  });
});

describe('recruitment — aggregated stage counters (RW15/I3)', () => {
  const counts = async (token = adminToken): Promise<RecruitmentStageCountsDto> => {
    const res = await request(app)
      .get('/api/v1/hr/recruitment/stage-counts')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    return res.body.data as RecruitmentStageCountsDto;
  };

  const stageByKey = (dto: RecruitmentStageCountsDto, key: string) =>
    dto.stages.find((s) => s.key === key);

  it('returns every stage once, in display order, with a generation timestamp', async () => {
    const dto = await counts();
    expect(new Date(dto.generatedAt).getTime()).not.toBeNaN();
    expect(dto.stages.map((s) => s.order)).toEqual(dto.stages.map((_, i) => i));

    const keys = dto.stages.map((s) => s.key);
    expect(keys).toContain('applicants');
    expect(keys).toContain('screening');
    expect(keys).toContain('jobOffers');
    expect(keys).toContain('employeesReady');
    expect(new Set(keys).size).toBe(keys.length);

    // The two catalog-driven kinds get one entry per active stage / phase.
    const phaseList = await phases();
    for (const phase of phaseList.filter((p) => p.active)) {
      expect(keys).toContain(`evaluation:${phase.id}`);
    }
    const evaluation = stageByKey(dto, `evaluation:${(await phaseByKey('securityCheck')).id}`);
    expect(evaluation?.kind).toBe('evaluation');
    expect(evaluation?.refId).toBe((await phaseByKey('securityCheck')).id);
    expect(evaluation?.name?.en).toBe((await phaseByKey('securityCheck')).name.en);
  });

  it('counts the waiting bucket, and moves an applicant between buckets on a decision', async () => {
    const phase = await phaseByKey('securityCheck');
    const key = `evaluation:${phase.id}`;
    const before = stageByKey(await counts(), key);

    const evaluation = mutated<EvaluationDto>(await open((await readyApplicant()).id, phase.id));
    const opened = stageByKey(await counts(), key);
    expect(opened?.count).toBe((before?.count ?? 0) + 1);
    expect(opened?.buckets.waiting).toBe(opened?.count);

    await decide(evaluation.id, { decision: 'approved', version: evaluation.version });
    const decided = stageByKey(await counts(), key);
    // The record left `waiting` for `approved` — the navigation number drops, the tab badge rises.
    expect(decided?.count).toBe(before?.count ?? 0);
    expect(decided?.buckets.approved).toBe((opened?.buckets.approved ?? 0) + 1);
  });

  it('omits stages the caller cannot view rather than reporting them as zero', async () => {
    const dto = await counts(aliceToken); // no HR permissions at all
    expect(dto.stages).toEqual([]);
  });
});

describe('recruitment — boot migration (I8, idempotent)', () => {
  // Only the seeded three — an earlier test in this file adds an admin-created phase.
  const SEEDED = ['securityCheck', 'drivingTest', 'medicalExam'];

  const phaseShape = async () =>
    (await phases())
      .filter((p) => p.active && SEEDED.includes(p.key))
      .map((p) => ({ key: p.key, order: p.order, kind: p.kind, resource: p.permissionResource }));

  it('leaves the seeded catalog in business order, with Medical last', async () => {
    expect(await phaseShape()).toEqual([
      { key: 'securityCheck', order: 1, kind: 'batch', resource: 'securityCheck' },
      { key: 'drivingTest', order: 2, kind: 'batch', resource: 'drivingTest' },
      { key: 'medicalExam', order: 3, kind: 'individual', resource: 'medicalCheck' },
    ]);
  });

  it('is a no-op when re-run — the reorder never fires twice', async () => {
    const before = await phaseShape();
    await migrateRecruitmentWorkflow();
    await migrateRecruitmentWorkflow();
    expect(await phaseShape()).toEqual(before);
  });

  it('leaves live records untouched on a second run', async () => {
    const phase = await phaseByKey('securityCheck');
    const evaluation = mutated<EvaluationDto>(await open((await readyApplicant()).id, phase.id));
    await migrateRecruitmentWorkflow();

    const after = await request(app)
      .get(`/api/v1/hr/evaluations/${evaluation.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(after.status).toBe(200);
    const dto = after.body.data as EvaluationDto;
    expect(dto.status).toBe('waiting');
    expect(dto.version).toBe(evaluation.version);
  });
});

describe('recruitment — return to an earlier stage (RW13/A8)', () => {
  const preview = (applicantId: string, kind: string, refId?: string) =>
    request(app)
      .get(`/api/v1/hr/applicants/${applicantId}/return-to-stage/preview`)
      .query(refId === undefined ? { kind } : { kind, refId })
      .set('Authorization', `Bearer ${adminToken}`);

  const returnTo = (
    applicantId: string,
    target: Record<string, unknown>,
    body: Record<string, unknown>,
    token = adminToken,
  ) =>
    request(app)
      .post(`/api/v1/hr/applicants/${applicantId}/return-to-stage`)
      .set('Authorization', `Bearer ${token}`)
      .send({ target, ...body });

  const applicantVersion = async (id: string): Promise<number> => {
    const res = await request(app)
      .get(`/api/v1/hr/applicants/${id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    return (res.body.data as ApplicantDto).version;
  };

  const evaluationsOf = async (
    applicantId: string,
    includeSuperseded = false,
  ): Promise<EvaluationDto[]> => {
    const res = await request(app)
      .get('/api/v1/hr/evaluations')
      .query({ applicantId, pageSize: 50, ...(includeSuperseded ? { includeSuperseded: true } : {}) })
      .set('Authorization', `Bearer ${adminToken}`);
    return res.body.data as EvaluationDto[];
  };

  it('previews the consequences without changing anything', async () => {
    const applicant = await readyApplicant();
    const phase = await phaseByKey('securityCheck');
    const evaluation = mutated<EvaluationDto>(await open(applicant.id, phase.id));
    const stage1 = await stageId('firstInterview');

    const res = await preview(applicant.id, 'interview', stage1);
    expect(res.status).toBe(200);
    const dto = res.body.data as ReturnToStagePreviewDto;
    expect(dto.target.refId).toBe(stage1);
    expect(dto.newAttempt).toBeGreaterThan(1);
    expect(dto.supersedes.map((s) => s.entityId)).toContain(evaluation.id);

    // Nothing moved.
    const after = await request(app)
      .get(`/api/v1/hr/evaluations/${evaluation.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect((after.body.data as EvaluationDto).status).toBe('waiting');
  });

  it('supersedes forward records without deleting them and opens the next attempt', async () => {
    const applicant = await readyApplicant();
    const phase = await phaseByKey('securityCheck');
    const evaluation = mutated<EvaluationDto>(await open(applicant.id, phase.id));
    await decide(evaluation.id, { decision: 'approved', version: evaluation.version });
    const stage1 = await stageId('firstInterview');

    const res = await returnTo(
      applicant.id,
      { kind: 'interview', refId: stage1 },
      { reason: 'the wrong candidate was interviewed', version: await applicantVersion(applicant.id) },
    );
    expect(res.status).toBe(200);
    // RW13 changes the most at once, so it is exactly the action a client must not have to
    // re-query to understand: the plan, the resulting state and the history all arrive together.
    const returned = envelope<{ newAttempt: number; superseded: { entityId: string }[] }>(res);
    const body = returned.data;
    expect(body.newAttempt).toBeGreaterThan(1);
    expect(body.superseded.map((s) => s.entityId)).toContain(evaluation.id);
    expect(returned.workflow.applicantId).toBe(applicant.id);
    expect(returned.workflow.stage?.kind).toBe('interview');
    expect(returned.workflow.status).toBe('waiting');
    expect(returned.workflow.attempt).toBe(body.newAttempt);
    expect(returned.timeline.produced.map((e) => e.type)).toContain('returnedToStage');
    expect(counter(returned.counters, `evaluation:${phase.id}`)).toBeDefined();

    // The decided evaluation still exists, with its decision intact — only the marker was added.
    const kept = await request(app)
      .get(`/api/v1/hr/evaluations/${evaluation.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(kept.status).toBe(200);
    expect((kept.body.data as EvaluationDto).status).toBe('approved');

    // The interview stage re-opened: a fresh waiting round on attempt 2.
    const rounds = await request(app)
      .get('/api/v1/hr/interviews')
      .query({ applicantId: applicant.id, stageId: stage1, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    const waiting = (rounds.body.data as InterviewDto[]).filter((i) => i.status === 'waiting');
    expect(waiting).toHaveLength(1);

    // The superseded approval no longer counts: the candidate is back in the interviews, so the
    // evaluation phase refuses to open until they clear them again. The retired record is still
    // listed — superseded, never deleted.
    expect((await open(applicant.id, phase.id)).status).toBe(422);
    // ARCHIVED, not deleted: the retired attempt is gone from the queue's own list — a superseded
    // decision must not count as passed anywhere — and is still there when the archive is asked for.
    expect((await evaluationsOf(applicant.id)).map((e) => e.id)).not.toContain(evaluation.id);
    expect((await evaluationsOf(applicant.id, true)).map((e) => e.id)).toContain(evaluation.id);
  });

  it('makes the retired attempt read-only for ORDINARY writes too, not just transitions (I1)', async () => {
    const applicant = await readyApplicant();
    const phase = await phaseByKey('securityCheck');
    const evaluation = mutated<EvaluationDto>(await open(applicant.id, phase.id));
    const stage1 = await stageId('firstInterview');

    const returned = await returnTo(
      applicant.id,
      { kind: 'interview', refId: stage1 },
      { reason: 'panel asked for a re-run', version: await applicantVersion(applicant.id) },
    );
    expect(returned.status).toBe(200);

    // Reads are untouched: the retired record stays fully visible, which is the whole point of
    // superseding rather than deleting.
    const read = await request(app)
      .get(`/api/v1/hr/evaluations/${evaluation.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(read.status).toBe(200);
    const retired = read.body.data as EvaluationDto;

    // A recommendation is ordinary domain data — no status, no attempt, nothing the engine owns —
    // so I13's field guard would let it through. I1 is what stops it: the row itself is history.
    const write = await request(app)
      .patch(`/api/v1/hr/evaluations/${evaluation.id}/recommendation`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ recommendedPlacement: null, recommendationNote: 'still worth a look', version: retired.version });
    expect(write.status, JSON.stringify(write.body)).toBe(422);
    // And it says WHY — a caller retrying with a fresher version would get nowhere.
    expect(JSON.stringify(write.body)).toMatch(/superseded/);

    // Nothing was written.
    const after = await request(app)
      .get(`/api/v1/hr/evaluations/${evaluation.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect((after.body.data as EvaluationDto).recommendationNote).toBe(retired.recommendationNote);
    expect((after.body.data as EvaluationDto).version).toBe(retired.version);
  });

  // The owner's own scenario, end to end: «الفحص الأمني» back to «المقابلة الثانية», interviewed
  // again, and forward. A return that strands the candidate in a stage they cannot leave would be
  // worse than no return at all, so the test does not stop at the supersede markers.
  it('sends a candidate at the security check back to the second interview, and they move forward again', async () => {
    const applicant = await readyApplicant();
    const phase = await phaseByKey('securityCheck');
    const check = mutated<EvaluationDto>(await open(applicant.id, phase.id));
    const stage2 = await stageId('secondInterview');
    const before = await request(app)
      .get(`/api/v1/hr/applicants/${applicant.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const placementBefore = (before.body.data as ApplicantDto).placement;

    const res = await returnTo(
      applicant.id,
      { kind: 'interview', refId: stage2 },
      { reason: 'طلبت اللجنة إعادة المقابلة الثانية', version: await applicantVersion(applicant.id) },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);

    // The second round re-opened on a fresh attempt, and the check is retired but still there.
    const rounds = await request(app)
      .get('/api/v1/hr/interviews')
      .query({ applicantId: applicant.id, stageId: stage2, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect((rounds.body.data as InterviewDto[]).filter((i) => i.status === 'waiting')).toHaveLength(1);
    const retired = await request(app)
      .get(`/api/v1/hr/evaluations/${check.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(retired.status).toBe(200);

    // FORWARD AGAIN. The round the return re-opened is WAITING, so it is started in place —
    // `POST /interviews` would be asking for a second round the candidate does not need.
    const startRes = await request(app)
      .post('/api/v1/hr/interviews/start')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ applicantId: applicant.id, stageId: stage2, interviewerIds: [interviewerId] });
    expect(startRes.status).toBe(201);
    const started = mutated<InterviewDto>(startRes);

    const submitted = mutated<InterviewDto>(
      await request(app)
        .post(`/api/v1/hr/interviews/${started.id}/evaluations`)
        .set('Authorization', `Bearer ${interviewerToken}`)
        .send({ recommendation: 'recommend', version: started.version }),
    );
    // `/start` always seats the caller too, so the admin is on this panel and has nothing to say;
    // skipping is the sanctioned way past «every interviewer must submit or be skipped».
    const skipped = await request(app)
      .post(`/api/v1/hr/interviews/${started.id}/panel/skip`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ interviewerId: adminId, reason: 'لم يحضر', version: submitted.version });
    expect(skipped.status, JSON.stringify(skipped.body)).toBe(200);

    const passed = await request(app)
      .post(`/api/v1/hr/interviews/${started.id}/decide`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ outcome: 'passed', version: mutated<InterviewDto>(skipped).version });
    expect(passed.status, JSON.stringify(passed.body)).toBe(200);
    // …and the security check opens again, on its own next attempt.
    const again = await open(applicant.id, phase.id);
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    // One LIVE record for the phase, and the retired one still in the archive beside it.
    const live = (await evaluationsOf(applicant.id)).filter((e) => e.phaseId === phase.id);
    expect(live).toHaveLength(1);
    expect(live[0]?.id).not.toBe(check.id);
    expect(live[0]?.supersededAt).toBeNull();
    const archived = (await evaluationsOf(applicant.id, true)).filter((e) => e.phaseId === phase.id);
    expect(archived).toHaveLength(2);

    // The job and branch are the candidate's, not the stage's: a return never touches them.
    const after = await request(app)
      .get(`/api/v1/hr/applicants/${applicant.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect((after.body.data as ApplicantDto).placement).toEqual(placementBefore);
  });

  it('writes the return on the timeline with the reason, the target and who did it', async () => {
    const applicant = await readyApplicant();
    const phase = await phaseByKey('securityCheck');
    await open(applicant.id, phase.id);
    const stage2 = await stageId('secondInterview');
    const reason = 'المستندات غير مكتملة — إعادة للمقابلة الثانية';

    expect(
      (await returnTo(
        applicant.id,
        { kind: 'interview', refId: stage2 },
        { reason, version: await applicantVersion(applicant.id) },
      )).status,
    ).toBe(200);

    const timeline = await request(app)
      .get(`/api/v1/hr/applicants/${applicant.id}/timeline`)
      .query({ limit: 200 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(timeline.status).toBe(200);
    const entry = (
      timeline.body.data as { type: string; reason: string | null; actorKind: string }[]
    ).find((e) => e.type === 'returnedToStage');
    expect(entry, 'the return is not on the candidate’s history').toBeDefined();
    // The reason is the whole point of asking for one: a return with no «why» is unreviewable.
    expect(entry?.reason).toBe(reason);
    // A person did this, and history names them — not «system».
    expect(entry?.actorKind).toBe('user');
  });

  // THE BUG THIS FILE MISSED. Sending a candidate at «الفحص الأمني» back to «المقابلة الأولى» left
  // the first interview's OWN earlier attempt live: the stage page kept showing it, wearing
  // «انتقل المتقدم إلى مرحلة تالية، وهذه المرحلة سجل للقراءة فقط» and its old «مقبول», while the
  // fresh attempt sat behind it unseen. Returning someone to a stage means they do it AGAIN, so
  // the attempt they already have there is history like everything in front of it.
  it('leaves nothing live AT the target stage either — the old attempt is history too', async () => {
    const applicant = await readyApplicant();
    const phase = await phaseByKey('securityCheck');
    const check = mutated<EvaluationDto>(await open(applicant.id, phase.id));
    const stage1 = await stageId('firstInterview');
    const stage2 = await stageId('secondInterview');

    expect(
      (await returnTo(
        applicant.id,
        { kind: 'interview', refId: stage1 },
        { reason: 'إعادة المقابلة الأولى', version: await applicantVersion(applicant.id) },
      )).status,
    ).toBe(200);

    // The target: exactly ONE live record, and it is the fresh attempt — not the old «مقبول».
    const live = async (stage: string): Promise<InterviewDto[]> => {
      const res = await request(app)
        .get('/api/v1/hr/interviews')
        .query({ applicantId: applicant.id, stageId: stage, pageSize: 50 })
        .set('Authorization', `Bearer ${adminToken}`);
      return res.body.data as InterviewDto[];
    };
    const atTarget = await live(stage1);
    expect(atTarget).toHaveLength(1);
    expect(atTarget[0]?.status).toBe('waiting');
    expect(atTarget[0]?.outcome).toBe('pending');
    expect(atTarget[0]?.attempt).toBeGreaterThan(1);

    // After the target: nothing live at all — the second round and the check are both retired.
    expect(await live(stage2)).toHaveLength(0);
    const evaluations = await request(app)
      .get('/api/v1/hr/evaluations')
      .query({ applicantId: applicant.id, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect((evaluations.body.data as EvaluationDto[]).map((e) => e.id)).not.toContain(check.id);

    // The workflow state agrees: the candidate stands at the first interview, and no record at or
    // after it reads as passed. This is what the stage bar draws its ticks from.
    const state = await request(app)
      .get(`/api/v1/hr/applicants/${applicant.id}/workflow-state`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(state.status).toBe(200);
    const workflow = state.body.data as {
      stage: { key: string } | null;
      stageRecords: { key: string; passed: boolean }[];
    };
    expect(workflow.stage?.key).toBe(`interview:${stage1}`);
    const forward = workflow.stageRecords.filter((r) => r.key !== 'screening');
    expect(forward.some((r) => r.passed)).toBe(false);

    // The retired attempts are still readable — archived, never deleted.
    const all = await request(app)
      .get('/api/v1/hr/interviews')
      .query({ applicantId: applicant.id, includeSuperseded: true, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    const retired = (all.body.data as InterviewDto[]).filter((i) => i.supersededAt !== null);
    expect(retired.length).toBeGreaterThanOrEqual(2);
  });

  // «متقدّم» — the very start. The owner could not get a candidate back to a freshly-registered
  // state: the earliest target offered was «الفرز المبدئي», and the screening they had already
  // passed still read «مقبول» afterwards. Both of those were the two bugs above, not a missing
  // target: the screening's own record was the one the return refused to retire, and the queue
  // read it anyway. With those fixed, the earliest target IS the fresh start.
  it('returns a candidate to the very start — screening pending again, nothing passed, papers intact', async () => {
    const applicant = await readyApplicant();
    const phase = await phaseByKey('securityCheck');
    await open(applicant.id, phase.id);
    const before = await request(app)
      .get(`/api/v1/hr/applicants/${applicant.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const was = before.body.data as ApplicantDto;

    const ret = await returnTo(
      applicant.id,
      { kind: 'screening' },
      { reason: 'يبدأ من جديد', version: await applicantVersion(applicant.id) },
    );
    expect(ret.status).toBe(200);

    // Screening is open again, pending, on a fresh attempt — and it is the ONLY live one.
    const screenings = await request(app)
      .get('/api/v1/hr/screenings')
      .query({ applicantId: applicant.id, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    const live = screenings.body.data as ScreeningDto[];
    expect(live).toHaveLength(1);
    expect(live[0]?.status).toBe('waiting');
    expect(live[0]?.attempt).toBeGreaterThan(1);

    // Nothing anywhere reads as passed: not an interview, not a check.
    const state = await request(app)
      .get(`/api/v1/hr/applicants/${applicant.id}/workflow-state`)
      .set('Authorization', `Bearer ${adminToken}`);
    const workflow = state.body.data as {
      stage: { kind: string } | null;
      stageRecords: { passed: boolean }[];
    };
    expect(workflow.stage?.kind).toBe('screening');
    expect(workflow.stageRecords.some((r) => r.passed)).toBe(false);

    // The person is untouched — this undoes decisions, never the candidate's own record.
    const after = (
      await request(app)
        .get(`/api/v1/hr/applicants/${applicant.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
    ).body.data as ApplicantDto;
    expect(after.fullNameAr).toBe(was.fullNameAr);
    expect(after.birthDate).toBe(was.birthDate);
    expect(after.nationality).toBe(was.nationality);
    expect(after.attachmentCount).toBe(was.attachmentCount);
    // Job and branch stay by the owner's ruling: a return undoes stages, not the placement.
    expect(after.placement).toEqual(was.placement);
  });

  it('refuses a target that is not behind the applicant', async () => {
    // A newly registered applicant stands AT screening, so screening is not behind them and
    // there is nothing to undo.
    const applicant = await registerApplicant();
    const res = await returnTo(
      applicant.id,
      { kind: 'screening' },
      { reason: 'nothing to undo', version: await applicantVersion(applicant.id) },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(422);
  });

  it('requires a reason and the returnToStage permission', async () => {
    const applicant = await readyApplicant();
    const stage1 = await stageId('firstInterview');
    const version = await applicantVersion(applicant.id);

    expect((await returnTo(applicant.id, { kind: 'interview', refId: stage1 }, { version })).status).toBe(400);
    const denied = await returnTo(
      applicant.id,
      { kind: 'interview', refId: stage1 },
      { reason: 'no rights', version },
      aliceToken,
    );
    expect(denied.status).toBe(403);
  });
});

describe('recruitment — persisted waiting queues (I11)', () => {
  const stageRows = async (path: string, query: Record<string, unknown>) => {
    const res = await request(app)
      .get(path)
      .query({ ...query, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    return res.body.data as { id: string; status: string }[];
  };

  it('opens the screening row at registration, not on first use', async () => {
    const applicant = await registerApplicant();
    const rows = await stageRows('/api/v1/hr/screenings', { applicantId: applicant.id });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe('waiting');
  });

  it('opens the first interview round when screening is accepted', async () => {
    const applicant = await registerApplicant();
    const screening = mutated<ScreeningDto>(
      await request(app)
        .post('/api/v1/hr/screenings')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ applicantId: applicant.id }),
    );
    expect(await stageRows('/api/v1/hr/interviews', { applicantId: applicant.id })).toHaveLength(0);

    await request(app)
      .post(`/api/v1/hr/screenings/${screening.id}/decide`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ outcome: 'accepted', version: screening.version });

    const rounds = await stageRows('/api/v1/hr/interviews', { applicantId: applicant.id });
    expect(rounds).toHaveLength(1);
    expect(rounds[0]?.status).toBe('waiting');
  });

  it('opens every applicable evaluation phase once the interviews are cleared', async () => {
    const applicant = await readyApplicant();
    const rows = await stageRows('/api/v1/hr/evaluations', { applicantId: applicant.id });
    // securityCheck + medicalExam apply to everyone; drivingTest only to drivers.
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.every((r) => r.status === 'waiting')).toBe(true);
    const keys = (
      await request(app)
        .get('/api/v1/hr/evaluations')
        .query({ applicantId: applicant.id, pageSize: 50 })
        .set('Authorization', `Bearer ${adminToken}`)
    ).body.data as EvaluationDto[];
    expect(keys.map((e) => e.phaseKey)).toContain('securityCheck');
    expect(keys.map((e) => e.phaseKey)).not.toContain('drivingTest');
  });

  it('counts the waiting rows in the aggregated counters', async () => {
    const applicant = await registerApplicant();
    const res = await request(app)
      .get('/api/v1/hr/recruitment/stage-counts')
      .set('Authorization', `Bearer ${adminToken}`);
    const screening = (res.body.data as RecruitmentStageCountsDto).stages.find(
      (s) => s.key === 'screening',
    );
    expect(screening?.count).toBeGreaterThan(0);
    expect((await stageRows('/api/v1/hr/screenings', { applicantId: applicant.id }))[0]?.status).toBe(
      'waiting',
    );
  });
});

describe('recruitment — candidate timeline (RW14/I5)', () => {
  const timelineOf = async (
    applicantId: string,
    query: Record<string, unknown> = {},
  ): Promise<RecruitmentTimelineEntryDto[]> => {
    const res = await request(app)
      .get(`/api/v1/hr/applicants/${applicantId}/timeline`)
      .query(query)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    return res.body.data as RecruitmentTimelineEntryDto[];
  };

  it('records the workflow events a candidate produces, newest first', async () => {
    const applicant = await readyApplicant();
    const entries = await timelineOf(applicant.id);
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.map((e) => e.type)).toContain('screeningDecided');
    expect(entries.map((e) => e.type)).toContain('interviewCompleted');
    // Newest first, and every entry carries its own immutable id.
    const times = entries.map((e) => new Date(e.at).getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect(new Set(entries.map((e) => e.eventId)).size).toBe(entries.length);
  });

  it('filters by entry type', async () => {
    const applicant = await readyApplicant();
    const decided = await timelineOf(applicant.id, { type: 'screeningDecided' });
    expect(decided.length).toBeGreaterThan(0);
    expect(decided.every((e) => e.type === 'screeningDecided')).toBe(true);
  });

  it('appends a user-authored note and needs the edit permission', async () => {
    const applicant = await registerApplicant();
    const denied = await request(app)
      .post(`/api/v1/hr/applicants/${applicant.id}/timeline/notes`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ note: 'no rights' });
    expect(denied.status).toBe(403);

    const res = await request(app)
      .post(`/api/v1/hr/applicants/${applicant.id}/timeline/notes`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ note: 'called the candidate, no answer' });
    expect(JSON.stringify(res.body)).toContain('success');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    // A note is history, not a workflow move: it answers with the entry it wrote, which is already
    // everything the client needs to append it (I6 changes the ACTION endpoints, not this one).
    expect((res.body.data as RecruitmentTimelineEntryDto).type).toBe('note');

    const notes = await timelineOf(applicant.id, { type: 'note' });
    expect(notes.map((e) => e.note)).toContain('called the candidate, no answer');
  });

  it('keeps the entries of a superseded attempt, flagged rather than removed', async () => {
    const applicant = await readyApplicant();
    const before = await timelineOf(applicant.id);
    const stage1 = await stageId('firstInterview');

    const version = (
      (
        await request(app)
          .get(`/api/v1/hr/applicants/${applicant.id}`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).body.data as ApplicantDto
    ).version;
    const returned = await request(app)
      .post(`/api/v1/hr/applicants/${applicant.id}/return-to-stage`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ target: { kind: 'interview', refId: stage1 }, reason: 'panel error', version });
    expect(returned.status).toBe(200);

    const after = await timelineOf(applicant.id);
    // Nothing was removed, and the return itself is on the record with its reason.
    expect(after.length).toBeGreaterThanOrEqual(before.length);
    const ret = after.find((e) => e.type === 'returnedToStage');
    expect(ret?.reason).toBe('panel error');
  });
});

/**
 * Queue filters on a phase page: free-text search and the branch. Both are applied by the SERVER —
 * a phase queue that filtered in the browser would page over unmatched rows, and its totals would
 * stop agreeing with the counters the navigation badge reads.
 *
 * `search` was declared in the contract before anything implemented it, so a client could send it
 * and silently get an unfiltered list. These pin it shut.
 */
describe('evaluations — queue filters (search, branch)', () => {
  const BRANCH_A = '64b1f0dddddddddddddddddd';
  const BRANCH_B = '64b1f0eeeeeeeeeeeeeeeeee';

  /** Register with a name + branch this test can address, walk to the phase, and open it. */
  const openFor = async (fullNameAr: string, branchId: string): Promise<EvaluationDto> => {
    const created = await request(app)
      .post('/api/v1/hr/applicants')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sourceId: await sourceId(),
        intakeChannel: 'internal',
        branchId,
        identity: { nationalId: nextNationalId(), fullNameAr, nationality: 'Egyptian' },
        contact: { primaryPhone: nextPhone() },
      });
    expect(created.status).toBe(201);
    const applicant = mutated<ApplicantDto>(created);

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

    const phase = await phaseByKey('securityCheck');
    const res = await open(applicant.id, phase.id);
    expect([200, 201]).toContain(res.status);
    return mutated<EvaluationDto>(res);
  };

  const list = (query: Record<string, string | number>) =>
    request(app)
      .get('/api/v1/hr/evaluations')
      .query({ pageSize: 100, ...query })
      .set('Authorization', `Bearer ${adminToken}`);

  const codesIn = (res: { body: unknown }): string[] =>
    ((res.body as { data: { applicantCode: string }[] }).data ?? []).map((e) => e.applicantCode);

  let nadia: EvaluationDto;
  let tarek: EvaluationDto;

  beforeAll(async () => {
    nadia = await openFor('نادية حسن', BRANCH_A);
    tarek = await openFor('طارق منصور', BRANCH_B);
  }, 60_000);

  it('searches by applicant code', async () => {
    const codes = codesIn(await list({ search: nadia.applicantCode }));
    expect(codes).toContain(nadia.applicantCode);
    expect(codes).not.toContain(tarek.applicantCode);
  });

  it('searches by applicant name, partially', async () => {
    const codes = codesIn(await list({ search: 'نادية' }));
    expect(codes).toContain(nadia.applicantCode);
    expect(codes).not.toContain(tarek.applicantCode);
  });

  it('treats a regex metacharacter as a literal, not as a pattern', async () => {
    const res = await list({ search: '.' });
    expect(res.status).toBe(200);
    expect(codesIn(res)).toHaveLength(0);
  });

  it('filters by branch', async () => {
    const a = codesIn(await list({ branchId: BRANCH_A }));
    expect(a).toContain(nadia.applicantCode);
    expect(a).not.toContain(tarek.applicantCode);
  });

  it('composes search with the phase and status the page already owns', async () => {
    const phase = await phaseByKey('securityCheck');
    const res = await list({ phaseId: phase.id, status: 'waiting', search: nadia.applicantCode });
    expect(res.status).toBe(200);
    const body = res.body as { data: { applicantCode: string }[]; meta: { totalItems: number } };
    expect(body.data.map((e) => e.applicantCode)).toEqual([nadia.applicantCode]);
    // The FILTERED total — a pager reporting the phase's whole backlog would lie.
    expect(body.meta.totalItems).toBe(1);
  });

  it('a search matching nobody returns an empty page, not everything', async () => {
    const res = await list({ search: 'no-such-candidate-anywhere' });
    expect(res.status).toBe(200);
    expect((res.body as { data: unknown[] }).data).toHaveLength(0);
  });
});

// «هنخلي كل الفلترز multi»: the queue's status takes several values; a tab's one value still parses.
describe('the evaluations queue filters by several statuses', () => {
  it('answers each status asked about, and only those', async () => {
    const list = (status: string) =>
      request(app).get('/api/v1/hr/evaluations').query({ status, pageSize: 100 }).set('Authorization', `Bearer ${adminToken}`);
    const both = await list('approved,rejected');
    expect(both.status, JSON.stringify(both.body)).toBe(200);
    for (const row of (both.body as { data: { status: string }[] }).data) {
      expect(['approved', 'rejected']).toContain(row.status);
    }
    expect((await list('waiting')).status).toBe(200);
    expect((await list('waiting,nonsense')).status).toBe(400);
  });
});
