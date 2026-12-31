// Stage 5 — HR / Recruitment: Employee Creation integration suite. Boots the HR manifest and
// drives an applicant through the full pipeline (register → screening accepted → both
// interviews passed → offer sent → offer accepted), then exercises Employee Creation: the
// accepted-offer gate, reading employment terms exclusively from the immutable accepted
// snapshot, the unique employee number, preserved references (applicant / requisition /
// offer), the hiring date, duplicate-hire prevention, notification, and audit.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import {
  platformPermissions,
  SettingKeys,
  type ApplicantDto,
  type EmployeeDto,
  type InterviewDto,
  type JobOfferDto,
  type JobRequisitionDto,
  type ScreeningDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { jobRequisitionService } from '../../src/modules/hr/recruitment/job-requisitions';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';
import { mutated } from './helpers/workflow-envelope';
import { nextNationalId } from './helpers/national-id';

const PASSWORD = 'Str0ng#Pass!';
// EVERY ORG REFERENT HERE IS REAL, and the requisition most of all. A requisition validates its
// own placement, and the only one an applicant may name is one that was raised, approved at both
// steps and is still open (D-REQ-13) — so the reference this suite claims to preserve has to be
// earned rather than invented. All four are filled in `beforeAll`.
let JOB_TITLE_ID = '';
let DEPARTMENT_ID = '';
let BRANCH_ID = ''; // real branch created in beforeAll (employee code is BranchCode-based)
let REQUISITION_ID = '';
const FUTURE_VALID = '2027-03-01T00:00:00.000Z';
const START_DATE = '2027-04-01T00:00:00.000Z';
const HIRING_DATE = '2027-03-15T00:00:00.000Z';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken: string;
let aliceToken: string;
let interviewerId: string; // interview panel + the offers' hiring manager
let interviewerToken: string;
let requesterToken: string; // raises the requisition; may not decide it
let phoneCounter = 40_000_000;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-employee-test-${Date.now()}`;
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

const idByKey = async (path: string, key: string): Promise<string> => {
  const res = await request(app).get(`/api/v1/hr/${path}`).query({ pageSize: 50 }).set('Authorization', `Bearer ${adminToken}`);
  const found = (res.body as { data: { id: string; key: string }[] }).data.find((s) => s.key === key);
  if (found === undefined) throw new Error(`${path}/${key} not seeded`);
  return found.id;
};

/** With a requisition, or without one — ADR-016 keeps both legal, and this suite drives both. */
const registerApplicant = async (jobRequisitionId?: string): Promise<ApplicantDto> => {
  const sourceId = await idByKey('applicant-sources', 'internalHr');
  const res = await request(app)
    .post('/api/v1/hr/applicants')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      ...(jobRequisitionId === undefined ? {} : { jobRequisitionId }),
      sourceId,
      intakeChannel: 'internal',
      identity: { nationalId: nextNationalId(), fullNameAr: 'أحمد محمد', nationality: 'Egyptian' },
      contact: { primaryPhone: nextPhone() },
    });
  expect(res.status).toBe(201);
  // Every recruitment step below answers with the workflow envelope (I6); Stage 5's own employee
  // endpoints are unchanged, so only the recruitment calls unwrap.
  return mutated<ApplicantDto>(res);
};

const acceptScreening = async (applicantId: string): Promise<void> => {
  const screening = mutated<ScreeningDto>(
    await request(app).post('/api/v1/hr/screenings').set('Authorization', `Bearer ${adminToken}`).send({ applicantId }),
  );
  const decided = await request(app)
    .post(`/api/v1/hr/screenings/${screening.id}/decide`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ outcome: 'accepted', version: screening.version });
  expect(decided.status).toBe(200);
};

const passStage = async (applicantId: string, stageKey: string): Promise<void> => {
  const stageId = await idByKey('interview-stages', stageKey);
  const interview = mutated<InterviewDto>(
    await request(app)
      .post('/api/v1/hr/interviews')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ applicantId, stageId, scheduledAt: FUTURE_VALID, interviewerIds: [interviewerId] }),
  );
  const submitted = await request(app)
    .post(`/api/v1/hr/interviews/${interview.id}/evaluations`)
    .set('Authorization', `Bearer ${interviewerToken}`)
    .send({ recommendation: 'recommend', version: interview.version });
  expect(submitted.status).toBe(200);
  const decided = await request(app)
    .post(`/api/v1/hr/interviews/${interview.id}/decide`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ outcome: 'passed', version: mutated<InterviewDto>(submitted).version });
  expect(decided.status).toBe(200);
};

/** Explicitly move the applicant to the Job Offer stage (offer eligibility is never automatic). */
const moveToOffer = async (applicantId: string): Promise<void> => {
  const current = await request(app)
    .get(`/api/v1/hr/applicants/${applicantId}`)
    .set('Authorization', `Bearer ${adminToken}`);
  const moved = await request(app)
    .post(`/api/v1/hr/applicants/${applicantId}/move-to-offer`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ version: (current.body.data as ApplicantDto).version }); // a read
  expect(moved.status).toBe(200);
};

const offerReadyApplicant = async (jobRequisitionId?: string): Promise<ApplicantDto> => {
  const applicant = await registerApplicant(jobRequisitionId);
  await acceptScreening(applicant.id);
  await passStage(applicant.id, 'firstInterview');
  await passStage(applicant.id, 'secondInterview');
  await moveToOffer(applicant.id);
  return applicant;
};

const offerTerms = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  jobTitleId: JOB_TITLE_ID,
  departmentId: DEPARTMENT_ID,
  branchId: BRANCH_ID,
  managerId: interviewerId,
  employmentType: 'fullTime',
  salary: { amount: 15000, currency: 'EGP' },
  allowances: [{ name: 'transport', amount: 1000, currency: 'EGP' }],
  benefits: ['medical insurance'],
  probationMonths: 3,
  startDate: START_DATE,
  validUntil: FUTURE_VALID,
  ...over,
});

const draftFor = async (applicantId: string, termsOver: Record<string, unknown> = {}): Promise<JobOfferDto> => {
  const res = await request(app)
    .post('/api/v1/hr/job-offers')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ applicantId, terms: offerTerms(termsOver) });
  expect(res.status).toBe(201);
  return mutated<JobOfferDto>(res);
};

/** Drive an offer to Accepted, returning the accepted offer DTO. */
const acceptedOffer = async (applicantId: string, termsOver: Record<string, unknown> = {}): Promise<JobOfferDto> => {
  let offer = await draftFor(applicantId, termsOver);
  const sent = await request(app)
    .post(`/api/v1/hr/job-offers/${offer.id}/send`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ version: offer.version });
  expect(sent.status).toBe(200);
  offer = mutated<JobOfferDto>(sent);
  const accepted = await request(app)
    .post(`/api/v1/hr/job-offers/${offer.id}/accept`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ version: offer.version });
  expect(accepted.status).toBe(200);
  return mutated<JobOfferDto>(accepted);
};

/**
 * Raise a requisition and walk it all the way to `open` — the only state that accepts an applicant.
 *
 * The requester is a SEPARATE user on purpose. Nobody decides their own requisition whatever they
 * hold (D-REQ-11), so an admin who raised it could not then approve it; the admin here approves
 * both steps, standing in at step one on the `jobRequisition.approve` key that is the documented
 * escape for a department whose manager cannot act.
 */
const openRequisition = async (): Promise<string> => {
  const raised = await request(app)
    .post('/api/v1/hr/job-requisitions')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      jobTitleId: JOB_TITLE_ID,
      departmentId: DEPARTMENT_ID,
      branchId: BRANCH_ID,
      quantity: 1,
      reason: 'the branch needs one more',
    });
  expect(raised.status, JSON.stringify(raised.body)).toBe(201);
  let dto = (raised.body as { data: JobRequisitionDto }).data;

  const submitted = await request(app)
    .post(`/api/v1/hr/job-requisitions/${dto.id}/submit`)
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({ version: dto.version });
  expect(submitted.status, JSON.stringify(submitted.body)).toBe(200);
  dto = (submitted.body as { data: JobRequisitionDto }).data;

  for (const step of ['manager', 'hr'] as const) {
    const decided = await request(app)
      .post(`/api/v1/hr/job-requisitions/${dto.id}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ verdict: 'approve', version: dto.version });
    expect(decided.status, `${step}: ${JSON.stringify(decided.body)}`).toBe(200);
    dto = (decided.body as { data: JobRequisitionDto }).data;
  }
  expect(dto.status).toBe('open');
  return dto.id;
};

/**
 * The requisition once its listener has caught up.
 *
 * `hr.applicant.hired` fans out in-process and is NOT awaited by the request that caused it, so the
 * fill lands a moment after the response. Polling is what makes this a real assertion instead of a
 * race — a subscription that never runs still fails the test, it just fails five seconds later.
 *
 * The wait is on the STATUS, not on the count: `recordFill` inserts the link row and only then
 * moves the status, so waiting on the count would race the very write we came to read.
 */
const requisitionAfterHire = async (id: string): Promise<{ status: string; filled: number }> => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const doc = await jobRequisitionService.getById(id);
    if (doc.status === 'filled') {
      return { status: doc.status, filled: await jobRequisitionService.filledCount(id) };
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`the hire never reached requisition ${id}`);
};

const createEmployee = (jobOfferId: string, hiringDate?: string) =>
  request(app)
    .post('/api/v1/hr/employees')
    .set('Authorization', `Bearer ${adminToken}`)
    .send(hiringDate === undefined ? { jobOfferId } : { jobOfferId, hiringDate });

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions].map((p) => p.key),
  );
  const adminId = await mkUser('admin@ecms.local');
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
  const branchRes = await request(app)
    .post('/api/v1/platform/branches')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: '001', name: { ar: 'الرئيسي', en: 'HQ' } });
  BRANCH_ID = (branchRes.body as { data: { id: string } }).data.id;

  const departmentRes = await request(app)
    .post('/api/v1/platform/departments')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: 'DEP-EMP', name: { ar: 'التشغيل', en: 'Operations' }, branchId: BRANCH_ID });
  DEPARTMENT_ID = (departmentRes.body as { data: { id: string } }).data.id;
  const titleRes = await request(app)
    .post('/api/v1/platform/job-titles')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: 'JT-EMP', name: { ar: 'سائق', en: 'Driver' }, jobGrade: 'G5' });
  JOB_TITLE_ID = (titleRes.body as { data: { id: string } }).data.id;

  // The requester holds the raising keys and nothing else: the approvals below have to come from
  // somewhere other than the person who asked, or the two-step gate proves nothing.
  const requesterRole = await rbacService.createRole(
    {
      name: { en: 'Requisition requester', ar: 'مقدم طلب التوظيف' },
      permissionKeys: ['jobRequisition.view', 'jobRequisition.create'],
    },
    adminId,
  );
  const requesterId = await mkUser('requester@ecms.local');
  await rbacService.ensureAssignment(requesterId, String(requesterRole._id), 'organization');

  aliceToken = await login('alice@ecms.local');
  interviewerToken = await login('interviewer@ecms.local');
  requesterToken = await login('requester@ecms.local');
  REQUISITION_ID = await openRequisition();
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

describe('employees — permissions & accepted-offer gate', () => {
  it('denies a user without employee permissions', async () => {
    const denied = await request(app).get('/api/v1/hr/employees').set('Authorization', `Bearer ${aliceToken}`);
    expect(denied.status).toBe(403);
  });

  it('refuses to create an employee from a non-accepted (draft) offer', async () => {
    const applicant = await offerReadyApplicant();
    const draft = await draftFor(applicant.id);
    const res = await createEmployee(draft.id);
    expect(res.status).toBe(422);
  });

  it('refuses to create an employee from an unknown offer', async () => {
    const res = await createEmployee('64b1f0dddddddddddddddd01');
    expect(res.status).toBe(422);
  });
});

describe('employees — creation from the accepted offer snapshot', () => {
  it('hires from an accepted offer: employee number, references, copied terms, hiring date', async () => {
    // THE ONE APPLICANT IN THIS SUITE WHO CAME FROM A REQUISITION. Everyone else is a direct
    // applicant (ADR-016), which is why this is also where the requisition reference is asserted.
    const applicant = await offerReadyApplicant(REQUISITION_ID);
    // Accept an offer whose package sets salary 20000 — this is what the snapshot freezes.
    const offer = await acceptedOffer(applicant.id, { salary: { amount: 20000, currency: 'EGP' } });
    expect(offer.acceptedSnapshot?.revisionNumber).toBe(1);

    const res = await createEmployee(offer.id, HIRING_DATE);
    expect(res.status).toBe(201);
    const emp = res.body.data as EmployeeDto;

    // Permanent Global Employee Number (four digits, widening past 9999) + the Employee Code
    // composed once at hire as <BranchCodeAtHire><employeeNumber> (ADR-017).
    expect(emp.employeeNumber).toMatch(/^\d{4,}$/);
    expect(emp.code).toBe(`001${emp.employeeNumber}`);
    // Probation-first entry (D1) — the offer's 3 probation months put the hire in probation.
    expect(emp.status).toBe('probation');
    expect(emp.origin).toBe('recruitment');
    expect(emp.probation?.confirmedAt).toBeNull();
    expect(emp.employmentPeriods).toHaveLength(1);
    expect(emp.hiredAt).toBe(new Date(HIRING_DATE).toISOString());

    // Preserved references.
    expect(emp.applicantId).toBe(applicant.id);
    expect(emp.jobRequisitionId).toBe(REQUISITION_ID);
    expect(emp.jobOfferId).toBe(offer.id);
    expect(emp.offerCode).toBe(offer.code);

    // …and the requisition heard about it. This is the only place the whole chain runs for real —
    // requisition opened → applicant registered against it → hired → `hr.applicant.hired` →
    // one fill row → the requisition's own state (D-REQ-13). It asked for one person and got one.
    const requisition = await requisitionAfterHire(REQUISITION_ID);
    expect(requisition.filled).toBe(1);
    expect(requisition.status).toBe('filled');

    // Employment terms copied from the accepted snapshot (not defaults).
    expect(emp.acceptedOfferRevision).toBe(offer.acceptedSnapshot?.revisionNumber);
    expect(emp.employment.salary?.amount).toBe(20000);
    expect(emp.employment.employmentType).toBe('fullTime');
    expect(emp.employment.benefits).toEqual(['medical insurance']);
    expect(emp.employment.startDate).toBe(new Date(START_DATE).toISOString());

    // A hiring notification reached the reporting manager.
    const inbox = await request(app).get('/api/v1/platform/notifications').set('Authorization', `Bearer ${interviewerToken}`);
    expect((inbox.body as { data: unknown[] }).data.length).toBeGreaterThanOrEqual(1);

    // Creation is audited.
    const audit = await request(app)
      .get('/api/v1/platform/audit-logs')
      .query({ entityType: 'employee', pageSize: 5 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect((audit.body as { data: { action: string }[] }).data.some((r) => r.action === 'create')).toBe(true);
  });

  it('defaults the hiring date to now when omitted', async () => {
    const applicant = await offerReadyApplicant();
    const offer = await acceptedOffer(applicant.id);
    const before = Date.now();
    const res = await createEmployee(offer.id);
    expect(res.status).toBe(201);
    const hiredAt = new Date((res.body.data as EmployeeDto).hiredAt).getTime();
    expect(hiredAt).toBeGreaterThanOrEqual(before - 1000);
  });

  it('prevents a duplicate employee from the same accepted offer', async () => {
    const applicant = await offerReadyApplicant();
    const offer = await acceptedOffer(applicant.id);
    expect((await createEmployee(offer.id)).status).toBe(201);
    expect((await createEmployee(offer.id)).status).toBe(409);
  });

  it('lists and finds the employee by employee number', async () => {
    const applicant = await offerReadyApplicant();
    const offer = await acceptedOffer(applicant.id);
    const emp = (await createEmployee(offer.id)).body.data as EmployeeDto;
    const found = await request(app)
      .get('/api/v1/hr/employees')
      .query({ search: emp.code, pageSize: 20 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(found.status).toBe(200);
    expect((found.body as { data: EmployeeDto[] }).data.map((e) => e.code)).toContain(emp.code);
  });

  // «هنخلي كل الفلترز multi زي checkbox كدا اقدر اختار اكتر من حاجه»: status, origin and the ID card
  // take several values — one comma list each, ORed — as the placement filters already did.
  it('filters by several statuses, origins and ID card states at once', async () => {
    const applicant = await offerReadyApplicant();
    const offer = await acceptedOffer(applicant.id);
    const emp = (await createEmployee(offer.id)).body.data as EmployeeDto;
    const codes = async (query: Record<string, string>): Promise<string[]> => {
      const res = await request(app)
        .get('/api/v1/hr/employees')
        .query({ search: emp.code, pageSize: 20, ...query })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return (res.body as { data: EmployeeDto[] }).data.map((e) => e.code);
    };

    expect(await codes({ status: `exited,${emp.status}` })).toContain(emp.code);
    expect(await codes({ status: 'exited,suspended' })).not.toContain(emp.code);
    expect(await codes({ origin: 'external,recruitment' })).toContain(emp.code);
    expect(await codes({ origin: 'external,direct' })).not.toContain(emp.code);
    expect(await codes({ idCard: 'received,never' })).toContain(emp.code);
    expect(await codes({ idCard: 'received,awaiting' })).not.toContain(emp.code);
    // One value is still one value.
    expect(await codes({ status: emp.status })).toContain(emp.code);
  });

  /** Several company departments expand to every branch copy of each — past the default cap of 50. */
  it('takes the branch copies of several departments at once', async () => {
    const many = Array.from({ length: 60 }, (_, i) => `64b1f0cccccccccccccc${String(i).padStart(4, '0')}`).join(',');
    const res = await request(app)
      .get('/api/v1/hr/employees')
      .query({ departmentId: many, sectionId: many, pageSize: 5 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });
});

describe('platform identity (ADR-017) — branch code, global sequence, login account', () => {
  const hire = async (): Promise<EmployeeDto> => {
    const applicant = await offerReadyApplicant();
    const offer = await acceptedOffer(applicant.id);
    return (await createEmployee(offer.id)).body.data as EmployeeDto;
  };

  it('assigns a permanent Global Employee Number from a single GLOBAL counter; code = branch + number', async () => {
    const first = await hire();
    const second = await hire();
    // Global Employee Number is 4+ digits and strictly increases (never repeats). Strict increase
    // from ONE counter is what makes it unique — `employeeNumber` carries no unique index.
    expect(first.employeeNumber).toMatch(/^\d{4,}$/);
    expect(second.employeeNumber).toMatch(/^\d{4,}$/);
    expect(Number(second.employeeNumber)).toBeGreaterThan(Number(first.employeeNumber));
    // The code is the HIRING branch's code prefixed onto the permanent number, composed once here.
    expect(first.code).toBe(`001${first.employeeNumber}`);
    expect(second.code).toBe(`001${second.employeeNumber}`);
  });

  it('auto-provisions the login at hire (username = the code) awaiting its setup link (§14)', async () => {
    const emp = await hire();
    // The account exists the moment the employee does (auth design D1) — no manual step.
    expect(emp.userId).not.toBeNull();
    const userId = String(emp.userId);

    const account = await request(app)
      .get(`/api/v1/platform/users/${userId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(account.status).toBe(200);
    const user = account.body.data as {
      username: string | null;
      employeeId: string | null;
      status: string;
      mustChangePassword: boolean;
      setupLinkPending: boolean;
    };
    expect(user.username).toBe(emp.code.toLowerCase()); // defaulted to the Employee Code
    expect(user.employeeId).toBe(emp.id);
    expect(user.status).toBe('invited'); // §14: no password exists until the employee sets one
    expect(user.setupLinkPending).toBe(true); // the one-time setup link is outstanding
    expect(user.mustChangePassword).toBe(false); // the gate is dormant in the link model

    // The manual escape hatch (D7) refuses a second account for the same employee.
    const dup = await request(app)
      .post(`/api/v1/hr/employees/${emp.id}/login`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: `dup-${emp.code}@ecms.local`, firstName: { ar: 'x', en: 'x' }, lastName: { ar: 'y', en: 'y' } });
    expect(dup.status).toBe(409);

    // A not-yet-activated account cannot sign in with ANY password.
    const early = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: emp.code, password: PASSWORD });
    expect(early.status).toBe(401);

    // Establish the password the way activation would (link contract lives in
    // auth-lifecycle.spec), then the employee signs in BY EMPLOYEE CODE:
    await userService.setPassword(userId, PASSWORD, 'passwordReset');
    await userService.forceActivate(userId);
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: emp.code, password: PASSWORD });
    expect(login.status).toBe(200);
    expect((login.body.data as { mustChangePassword: boolean }).mustChangePassword).toBe(false);
  });

  /**
   * «عايزك تعمل إمكانية تغيير كود الموظف» — ADR-017, amended 2026-11-01. The SYSTEM still never
   * re-derives a code; a person holding `employee.changeCode` may change one by hand, with a reason.
   * The permanent number does not move, and the sign-in name — issued as the code — follows it.
   */
  it('changes an employee code by hand; refuses a taken, an unchanged or a malformed code', async () => {
    const emp = await hire();
    const other = await hire();
    const change = (body: Record<string, unknown>) =>
      request(app)
        .patch(`/api/v1/hr/employees/${emp.id}/code`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(body);
    const newCode = `099${emp.employeeNumber}`;

    // Held by another record — `ux_code` is unique across every state. DUPLICATE is the code the
    // dialog reads, and no `username` detail: it is a CODE another employee holds.
    const held = await change({ code: other.code, reason: 'تصحيح', version: emp.version });
    expect(held.status).toBe(409);
    expect((held.body as { error: { code: string; details?: unknown } }).error.code).toBe('DUPLICATE');
    expect((held.body as { error: { details?: unknown } }).error.details ?? []).toEqual([]);
    // The code the employee already has.
    expect((await change({ code: emp.code, reason: 'تصحيح', version: emp.version })).status).toBe(422);
    // Not the company's shape, and no reason.
    expect((await change({ code: 'ABC123', reason: 'تصحيح', version: emp.version })).status).toBe(400);
    expect((await change({ code: newCode, reason: '', version: emp.version })).status).toBe(400);

    const res = await change({ code: newCode, reason: 'تصحيح كود الفرع', version: emp.version });
    expect(res.status).toBe(200);
    const changed = res.body.data as EmployeeDto;
    expect(changed.code).toBe(newCode);
    expect(changed.employeeNumber).toBe(emp.employeeNumber);
    expect((res.body.meta as { loginUsernameChanged: boolean }).loginUsernameChanged).toBe(true);

    const account = await request(app)
      .get(`/api/v1/platform/users/${String(emp.userId)}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect((account.body.data as { username: string | null }).username).toBe(newCode);
  });

  /**
   * A code no employee holds can still be an ACCOUNT's sign-in name. The change is refused whole —
   * the employee would otherwise sign in under a name somebody else has — and says that it is the
   * sign-in name, so the dialog does not tell HR another employee holds the code.
   */
  it('refuses a code another account signs in with, and says it is the sign-in name', async () => {
    const emp = await hire();
    const signIn = `099${emp.employeeNumber}`;
    await userService.create(
      {
        email: `holder-${emp.employeeNumber}@ecms.local`,
        firstName: { ar: 'م', en: 'T' },
        lastName: { ar: 'م', en: 'T' },
        locale: 'en',
        organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
      },
      null,
      { username: signIn },
    );

    const res = await request(app)
      .patch(`/api/v1/hr/employees/${emp.id}/code`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: signIn, reason: 'تصحيح', version: emp.version });

    expect(res.status).toBe(409);
    const error = (res.body as { error: { code: string; details?: { field?: string }[] } }).error;
    expect(error.code).toBe('DUPLICATE');
    expect(error.details?.map((d) => d.field)).toEqual(['username']);
    const after = await request(app)
      .get(`/api/v1/hr/employees/${emp.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect((after.body.data as EmployeeDto).code).toBe(emp.code);
  });

  /**
   * «عايز الـ Sort بتاع كود الموظف يعتمد آخر ٤ أرقام بس .. يعني Ignore 010 وهكذا فى الـ Sort
   * فقط». Three codes whose prefixes run the OPPOSITE way to their numbers: sorted as text they come
   * out 010…, 050…, 090…; sorted by the number after the prefix they come out 9701, 9702, 9703.
   */
  it('sorts the list by the number after the branch prefix, not by the prefix', async () => {
    const codes = ['0909701', '0509702', '0109703'];
    for (const code of codes) {
      const emp = await hire();
      const res = await request(app)
        .patch(`/api/v1/hr/employees/${emp.id}/code`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ code, reason: 'ترتيب', version: emp.version });
      expect(res.status).toBe(200);
    }
    const listed = async (dir: 'asc' | 'desc'): Promise<string[]> => {
      const res = await request(app)
        .get('/api/v1/hr/employees')
        .query({ search: '970', sortBy: 'code', sortDir: dir, pageSize: 50 })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      // Only these three: the search also reads names and applicant codes, and this asserts order.
      return (res.body.data as EmployeeDto[]).map((e) => e.code).filter((c) => codes.includes(c));
    };
    expect(await listed('asc')).toEqual(['0909701', '0509702', '0109703']);
    expect(await listed('desc')).toEqual(['0109703', '0509702', '0909701']);
  });

  it('lets a super-admin correct an otherwise-immutable branch code, but forbids ordinary editors', async () => {
    const branch = await request(app)
      .post('/api/v1/platform/branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'BR-TMP-9', name: { ar: 'مؤقت', en: 'Temp' } });
    expect(branch.status).toBe(201);
    const branchId = (branch.body as { data: { id: string; version: number } }).data.id;
    const version = (branch.body as { data: { version: number } }).data.version;

    // A super-admin (privileged) may change it.
    const ok = await request(app)
      .patch(`/api/v1/platform/branches/${branchId}/code`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'BR-TMP-8', version });
    expect(ok.status).toBe(200);
    expect((ok.body as { data: { code: string } }).data.code).toBe('BR-TMP-8');
  });

  /**
   * «عايزك تسمحلى أغير كود الفرع» — ADR-017, amended 2026-11-03. The correction is no longer
   * super-admin only: it is its own key, `branch.changeCode`. Editing a branch does not carry it.
   */
  it('lets a holder of branch.changeCode correct a branch code; branch.edit alone is refused', async () => {
    const by = String((await userService.findByEmail('admin@ecms.local'))?._id);
    const holding = async (email: string, keys: string[]): Promise<string> => {
      const role = await rbacService.createRole({ name: { en: email, ar: email }, permissionKeys: keys }, by);
      await rbacService.ensureAssignment(await mkUser(email), String(role._id), 'organization');
      return login(email);
    };
    const coder = await holding('branch-coder@ecms.local', ['branch.view', 'branch.changeCode']);
    const editor = await holding('branch-editor@ecms.local', ['branch.view', 'branch.edit']);

    const created = await request(app)
      .post('/api/v1/platform/branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'BR-TMP-7', name: { ar: 'مؤقت ٧', en: 'Temp 7' } });
    expect(created.status).toBe(201);
    const { id, version } = (created.body as { data: { id: string; version: number } }).data;
    const recode = (token: string, code: string) =>
      request(app)
        .patch(`/api/v1/platform/branches/${id}/code`)
        .set('Authorization', `Bearer ${token}`)
        .send({ code, version });

    expect((await recode(editor, '097')).status).toBe(403);
    // Another branch's code is refused — `001` is the suite's own branch.
    expect((await recode(coder, '001')).status).toBe(409);
    const ok = await recode(coder, '097');
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((ok.body as { data: { code: string } }).data.code).toBe('097');
    // Registration now reads that branch off a code beginning 097.
    const check = await request(app)
      .get('/api/v1/hr/employees/code-check')
      .query({ code: '0979001' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect((check.body.data as { branchId: string | null }).branchId).toBe(id);
  });
});

/**
 * «عند تسجيل الموظف … أول حاجة قبل الاسم الكامل تبقي كود الموظف». HR types the code; its first three
 * digits name the hiring branch, and its NUMBER may not be held by anybody under any prefix —
 * «مينفعش أكتب نفس الكود حتى لو لفرع تاني». The screen states the last code issued, and reads the
 * department a job title's people sit in off the employees already placed.
 */
describe('direct registration with a typed code', () => {
  const register = (
    over: Record<string, unknown> = {},
    placement: { branchId: string; departmentId: string } = { branchId: BRANCH_ID, departmentId: DEPARTMENT_ID },
  ) =>
    request(app)
      .post('/api/v1/hr/employees/direct')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        personal: {
          identity: { fullNameAr: 'موظف بكود مكتوب', nationalId: nextNationalId(), nationality: 'Egyptian' },
          contact: { primaryPhone: nextPhone() },
          experience: [],
          drivingLicenses: [],
          certifications: [],
          references: [],
        },
        employment: {
          jobTitleId: JOB_TITLE_ID,
          ...placement,
          employmentType: 'fullTime',
          probationMonths: 0,
          startDate: START_DATE,
        },
        ...over,
      });
  const asAdmin = (path: string) => request(app).get(path).set('Authorization', `Bearer ${adminToken}`);

  it('issues the code as typed, and the next composed code lands above it', async () => {
    const typed = await register({ code: '0018801', insurance: { insuranceNumber: '012345678' } });
    expect(typed.status, JSON.stringify(typed.body)).toBe(201);
    const emp = typed.body.data as EmployeeDto;
    // «الرقم التأميني», as «تسجيل موظف» sends it when typed.
    expect(emp.insurance?.insuranceNumber).toBe('012345678');
    expect(emp.code).toBe('0018801');
    expect(emp.employeeNumber).toBe('8801');

    // Without a code the counter composes one — and it was raised past the typed number.
    const composed = (await register()).body.data as EmployeeDto;
    expect(Number(composed.employeeNumber)).toBeGreaterThan(8801);
    expect(composed.code).toBe(`001${composed.employeeNumber}`);
  });

  it('refuses a number already held under ANOTHER branch prefix, and a prefix that is not the branch', async () => {
    // A second branch, coded 002, with a department of its own.
    const branch = await request(app)
      .post('/api/v1/platform/branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: '002', name: { ar: 'الفرع الثاني', en: 'Second' } });
    expect(branch.status).toBe(201);
    const secondBranch = (branch.body as { data: { id: string } }).data.id;
    const dept = await request(app)
      .post('/api/v1/platform/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'DEP-002', name: { ar: 'إدارة الفرع الثاني', en: 'Second ops' }, branchId: secondBranch });
    expect(dept.status).toBe(201);
    const second = { branchId: secondBranch, departmentId: (dept.body as { data: { id: string } }).data.id };

    const held = (await register({ code: '0018811' })).body.data as EmployeeDto;
    // Same number under the other branch's own prefix: the number is the employee's, not the branch's.
    const again = await register({ code: '0028811' }, second);
    expect(again.status, JSON.stringify(again.body)).toBe(409);
    // A free number under the right prefix is fine there.
    expect((await register({ code: '0028812' }, second)).status).toBe(201);
    // The prefix must be the hiring branch's code: 002 is not branch 001.
    expect((await register({ code: '0028813' })).status).toBe(422);
    // Not the company's shape.
    expect((await register({ code: '12' })).status).toBe(400);

    // The check the screen runs while typing says the same, without refusing anything.
    const check = await asAdmin('/api/v1/hr/employees/code-check').query({ code: '0028811' });
    expect(check.status).toBe(200);
    expect(check.body.data).toEqual({ code: '0028811', branchId: secondBranch, takenBy: held.code });
    const free = await asAdmin('/api/v1/hr/employees/code-check').query({ code: '0018899' });
    expect(free.body.data).toEqual({ code: '0018899', branchId: BRANCH_ID, takenBy: null });
    const nowhere = await asAdmin('/api/v1/hr/employees/code-check').query({ code: '7778899' });
    expect(nowhere.body.data).toEqual({ code: '7778899', branchId: null, takenBy: null });
  });

  it('states the code holding the highest number, whatever its prefix', async () => {
    await register({ code: '0019990' });
    const last = await asAdmin('/api/v1/hr/employees/last-code');
    expect(last.status).toBe(200);
    expect((last.body.data as { code: string | null }).code).toBe('0019990');
  });

  it('reads where a job title\'s people sit in the branch off the employees there', async () => {
    const res = await asAdmin('/api/v1/hr/employees/job-title-placements').query({ branchId: BRANCH_ID });
    expect(res.status).toBe(200);
    const rows = res.body.data as { jobTitleId: string; departmentId: string; sectionId: string | null; employees: number }[];
    const driver = rows.find((r) => r.jobTitleId === JOB_TITLE_ID);
    expect(driver?.departmentId).toBe(DEPARTMENT_ID);
    expect(driver?.employees).toBeGreaterThan(0);
  });
});

describe('employees — lifecycle (probation-first + the deprecated status alias)', () => {
  const hire = async (): Promise<EmployeeDto> => {
    const applicant = await offerReadyApplicant();
    const offer = await acceptedOffer(applicant.id);
    return (await createEmployee(offer.id)).body.data as EmployeeDto;
  };
  const changeStatus = (id: string, body: Record<string, unknown>, token = adminToken) =>
    request(app).patch(`/api/v1/hr/employees/${id}/status`).set('Authorization', `Bearer ${token}`).send(body);
  const employmentAction = (id: string, body: Record<string, unknown>) =>
    request(app)
      .post(`/api/v1/hr/employees/${id}/actions/employment`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
  const reread = async (id: string): Promise<EmployeeDto> =>
    (await request(app).get(`/api/v1/hr/employees/${id}`).set('Authorization', `Bearer ${adminToken}`)).body
      .data as EmployeeDto;
  /** Probation-confirm the fresh hire so status-based flows start from `active`. */
  const hireActive = async (): Promise<EmployeeDto> => {
    const emp = await hire();
    const confirmed = await employmentAction(emp.id, { type: 'probationConfirm', version: emp.version });
    expect(confirmed.status).toBe(201);
    return reread(emp.id);
  };

  it('records the hire as the first status-history entry and as the hire action (seq 1)', async () => {
    const emp = await hire();
    expect(emp.statusHistory).toHaveLength(1);
    expect(emp.statusHistory[0]).toMatchObject({ from: null, to: 'probation' });
    const actions = await request(app)
      .get(`/api/v1/hr/employees/${emp.id}/actions`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(actions.status).toBe(200);
    const rows = (actions.body as { data: { type: string; seq: number; status: string }[] }).data;
    expect(rows.some((a) => a.type === 'hire' && a.seq === 1 && a.status === 'applied')).toBe(true);
  });

  it('confirms probation → active; probation cannot be re-entered from active', async () => {
    const emp = await hireActive();
    expect(emp.status).toBe('active');
    expect(emp.probation?.confirmedAt).not.toBeNull();
    const again = await employmentAction(emp.id, { type: 'probationConfirm', version: emp.version });
    expect(again.status).toBe(422);
  });

  it('moves active → onLeave → active through the alias, audited as a personnel action', async () => {
    const emp = await hireActive();
    const onLeave = await changeStatus(emp.id, { status: 'onLeave', version: emp.version });
    expect(onLeave.status).toBe(200);
    const afterLeave = onLeave.body.data as EmployeeDto;
    expect(afterLeave.status).toBe('onLeave');

    const back = await changeStatus(emp.id, { status: 'active', version: afterLeave.version });
    expect(back.status).toBe(200);
    expect((back.body.data as EmployeeDto).status).toBe('active');

    const audit = await request(app)
      .get('/api/v1/platform/audit-logs')
      .query({ entityType: 'employee', pageSize: 20 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect((audit.body as { data: { action: string }[] }).data.some((r) => r.action === 'personnelAction')).toBe(
      true,
    );
  });

  it('returns to PROBATION (not active) after a suspension during an unconfirmed probation', async () => {
    const emp = await hire(); // still in probation
    const suspended = await changeStatus(emp.id, { status: 'suspended', reason: 'inquiry', version: emp.version });
    expect(suspended.status).toBe(200);
    expect((suspended.body.data as EmployeeDto).status).toBe('suspended');
    const back = await changeStatus(emp.id, {
      status: 'active',
      version: (suspended.body.data as EmployeeDto).version,
    });
    expect(back.status).toBe(200);
    // Base-status rule (frozen design F4): probation was never confirmed.
    expect((back.body.data as EmployeeDto).status).toBe('probation');
  });

  it('requires a reason to suspend; the alias refuses exits (typed exit endpoint instead)', async () => {
    const emp = await hireActive();
    expect((await changeStatus(emp.id, { status: 'suspended', version: emp.version })).status).toBe(400);
    expect(
      (await changeStatus(emp.id, { status: 'exited', reason: 'x', version: emp.version })).status,
    ).toBe(422);
    // The removed legacy value is no longer a valid status at all.
    expect(
      (await changeStatus(emp.id, { status: 'terminated', reason: 'x', version: emp.version })).status,
    ).toBe(400);
  });

  it('rejects a no-op and an illegal transition', async () => {
    const emp = await hireActive();
    // "Return to active" while already active is meaningless.
    expect((await changeStatus(emp.id, { status: 'active', version: emp.version })).status).toBe(422);
    // suspended → onLeave is illegal (must reinstate first).
    const suspended = (await changeStatus(emp.id, { status: 'suspended', reason: 'x', version: emp.version }))
      .body.data as EmployeeDto;
    expect((await changeStatus(emp.id, { status: 'onLeave', version: suspended.version })).status).toBe(422);
  });

  it('enforces optimistic concurrency (stale version → 409)', async () => {
    const emp = await hireActive();
    expect((await changeStatus(emp.id, { status: 'onLeave', version: emp.version })).status).toBe(200);
    expect((await changeStatus(emp.id, { status: 'active', version: emp.version })).status).toBe(409);
  });

  it('denies a user without employee.changeStatus', async () => {
    const emp = await hire();
    const denied = await changeStatus(emp.id, { status: 'onLeave', version: emp.version }, aliceToken);
    expect(denied.status).toBe(403);
  });
});
