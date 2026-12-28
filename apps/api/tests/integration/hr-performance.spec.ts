// The performance reviews list, over real HTTP and a real database.
//
// «هنخلي كل الفلترز multi زي checkbox كدا اقدر اختار اكتر من حاجه»: the reviews screen's status takes
// several values, one comma list, ORed. The status was a union of one value or an array, and the
// comma list the screen sends answered 400 — so the claim is made where only HTTP can make it.
//
// The filter's reviews are written through the model: the list reads their `status`, and opening them
// through a cycle would tie that claim to the materialization rules it is not about.
//
// And the evaluator a review names: with no key at all they are told, find it, and submit it; nobody
// else can.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import {
  HrPerformanceTemplates,
  SettingKeys,
  platformPermissions,
  type PerformanceCycleDto,
  type PerformanceCycleOpenResultDto,
  type PerformanceReviewDto,
  type PerformanceReviewStatus,
  type PerformanceReviewToWriteDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { getCache } from '../../src/infrastructure/redis/cache';
import { type AuthContext } from '../../src/shared/types';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { UserModel } from '../../src/platform/users/user.model';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { PerformanceReviewModel } from '../../src/modules/hr/performance/reviews/performance-review.model';

const PASSWORD = 'Str0ng#Pass!';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken = '';

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-performance-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;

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

const login = async (identifier: string): Promise<string> => {
  await getCache().delByPrefix('rl:');
  const res = await request(app).post('/api/v1/auth/login').send({ identifier, password: PASSWORD });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};

const CYCLE = new Types.ObjectId();
let seq = 0;
/** A review in `status`. The list reads its status; the rest is what the row must carry. */
const mkReview = async (status: PerformanceReviewStatus): Promise<string> => {
  seq += 1;
  const doc = await PerformanceReviewModel.create({
    cycleId: CYCLE,
    cycleName: { ar: 'تقييم ٢٠٢٦', en: 'Review 2026' },
    employeeId: new Types.ObjectId(),
    employeeCode: `EG-${String(5000 + seq)}`,
    employeeName: 'موظف',
    status,
  });
  return String(doc._id);
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions].map((p) => p.key),
  );
  const adminId = await mkUser('performance-admin@ecms.local');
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
  adminToken = await login('performance-admin@ecms.local');
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('the reviews list filters by several statuses', () => {
  it('answers each status asked about, and only those; one value still works', async () => {
    const draft = await mkReview('draft');
    const submitted = await mkReview('submitted');
    const excused = await mkReview('excused');
    const list = async (status: string): Promise<PerformanceReviewDto[]> => {
      const res = await request(app)
        .get('/api/v1/hr/performance/reviews')
        .query({ status, cycleId: String(CYCLE), pageSize: 100 })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return data<PerformanceReviewDto[]>(res);
    };

    const both = await list('draft,submitted');
    expect(both.map((r) => r.id).sort()).toEqual([draft, submitted].sort());

    const one = await list('excused');
    expect(one.map((r) => r.id)).toEqual([excused]);

    const bad = await request(app)
      .get('/api/v1/hr/performance/reviews')
      .query({ status: 'draft,nonsense' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(bad.status).toBe(400);
  });
});

describe('the evaluator a review names', () => {
  const branch = new Types.ObjectId();
  const call = (method: 'get' | 'post' | 'patch', path: string, token: string) =>
    request(app)[method](`/api/v1/hr/performance${path}`).set('Authorization', `Bearer ${token}`);

  /** An employee of one branch, with a login that holds no permission unless `login` is false. */
  const mkEmployee = async (
    name: string,
    {
      managerId = null,
      login: hasLogin = true,
    }: { managerId?: string | null; login?: boolean } = {},
  ): Promise<{ id: string; userId: string; email: string }> => {
    seq += 1;
    const code = `EG-${String(7000 + seq)}`;
    const email = `performance-${String(seq)}@ecms.local`;
    const userId = await mkUser(email);
    const hiredAt = new Date('2024-01-01T00:00:00.000Z');
    const department = new Types.ObjectId();
    const doc = await EmployeeModel.create({
      employeeNumber: code,
      code,
      status: 'active',
      personal: {
        fullNameAr: name,
        searchName: name,
        nationality: 'Egyptian',
        nationalId: null,
        contact: { primaryPhone: '01000000000', email: null },
      },
      employment: {
        jobTitleId: new Types.ObjectId(),
        departmentId: department,
        sectionId: null,
        branchId: branch,
        managerId: managerId === null ? null : new Types.ObjectId(managerId),
        startDate: hiredAt,
        salary: null,
        employmentType: 'fullTime',
        probationMonths: 3,
      },
      officer: null,
      branchId: branch,
      departmentId: department,
      sectionId: null,
      userId: new Types.ObjectId(userId),
      exit: null,
      hiredAt,
      employmentPeriods: [{ hiredAt, exitedAt: null, exitType: null }],
    });
    await UserModel.updateOne(
      { _id: userId },
      { $set: { employeeId: doc._id, ...(hasLogin ? {} : { status: 'suspended' }) } },
    ).exec();
    return { id: String(doc._id), userId, email };
  };

  const toldOf = (userId: string, template: string) =>
    NotificationModel.find({ recipientUserId: userId, templateKey: template }).lean().exec();

  const answer = {
    rating: 9,
    strengths: 'يلتزم بالمواعيد دائمًا',
    improvements: 'توثيق العمل اليومي',
  };

  it('is told, finds it and submits it with no key; nobody else can', async () => {
    const head = await mkEmployee('رئيس');
    const away = await mkEmployee('رئيس موقوف', { login: false });
    const first = await mkEmployee('فني أول', { managerId: head.userId });
    const second = await mkEmployee('فني ثان', { managerId: head.userId });
    await mkEmployee('فني ثالث', { managerId: away.userId });
    const headToken = await login(head.email);
    const otherToken = await login(first.email);

    const created = await call('post', '/cycles', adminToken).send({
      name: { ar: 'تقييم أول', en: 'First round' },
      periodStart: '2026-01-01',
      periodEnd: '2026-06-30',
      scope: { kind: 'filter', branchIds: [String(branch)] },
      scale: { min: 1, max: 10 },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const cycle = data<PerformanceCycleDto>(created);
    const opened = await call('post', `/cycles/${cycle.id}/open`, adminToken).send({
      version: cycle.version,
    });
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    // The two heads have no manager; the third technician's is suspended, and could not write it.
    expect(data<{ result: PerformanceCycleOpenResultDto }>(opened).result).toMatchObject({
      matched: 5,
      created: 5,
      unassigned: 2,
      withoutLogin: 1,
    });

    // One notice for the round, however many reviews, and none to the evaluator who cannot sign in.
    const { ReviewsToWrite, ReviewReturned } = HrPerformanceTemplates;
    await vi.waitFor(async () => expect(await toldOf(head.userId, ReviewsToWrite)).toHaveLength(1));
    expect((await toldOf(head.userId, ReviewsToWrite))[0]).toMatchObject({
      data: { cycleAr: 'تقييم أول', count: '2' },
      entityRef: { entityType: 'performanceReviewsToWrite' },
    });
    expect(await toldOf(away.userId, ReviewsToWrite)).toHaveLength(0);

    // The key-less login is refused the queue and the review, and is given its own list.
    expect((await call('get', '/reviews', headToken)).status).toBe(403);
    const mine = await call('get', '/reviews/to-write', headToken);
    expect(mine.status, JSON.stringify(mine.body)).toBe(200);
    const list = data<PerformanceReviewToWriteDto[]>(mine);
    expect(list.map((r) => r.employeeId).sort()).toEqual([first.id, second.id].sort());
    expect(list[0]?.scale).toEqual({ min: 1, max: 10 });
    expect(data(await call('get', '/reviews/to-write', otherToken))).toEqual([]);

    // Another employee is refused before the review says anything about itself: 403, never its state.
    const review = list[0] as PerformanceReviewToWriteDto;
    const submit = (token: string, version = review.version) =>
      call('post', `/reviews/${review.id}/submit`, token).send({ ...answer, version });
    expect((await submit(otherToken)).status).toBe(403);
    // Every key there is does not make somebody the evaluator.
    expect((await submit(adminToken)).status).toBe(403);
    const sent = await submit(headToken);
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    expect(data<PerformanceReviewDto>(sent)).toMatchObject({ status: 'submitted', rating: 9 });
    const refused = await submit(otherToken);
    expect(refused.status).toBe(403);
    expect(JSON.stringify(refused.body)).not.toContain('submitted');
    expect(data<unknown[]>(await call('get', '/reviews/to-write', headToken))).toHaveLength(1);

    // Sent back: on the list again with its reason, which the notice does not carry.
    const back = await call('post', `/reviews/${review.id}/return`, adminToken).send({
      reason: 'اذكر مثالًا واحدًا',
      version: data<PerformanceReviewDto>(sent).version,
    });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    const again = data<PerformanceReviewToWriteDto[]>(
      await call('get', '/reviews/to-write', headToken),
    ).find((r) => r.id === review.id);
    expect(again?.returnedReason).toBe('اذكر مثالًا واحدًا');
    const returned = await toldOf(head.userId, ReviewReturned);
    expect(returned).toHaveLength(1);
    expect(JSON.stringify(returned)).not.toContain('اذكر');
  });

  it('is told of a review given to them by hand, and the one it was taken from has it no more', async () => {
    const head = await mkEmployee('رئيس آخر');
    const person = await mkEmployee('موظف', { managerId: head.userId });
    const deputy = await mkEmployee('نائب');
    const created = await call('post', '/cycles', adminToken).send({
      name: { ar: 'تقييم ثان', en: 'Second round' },
      periodStart: '2026-07-01',
      periodEnd: '2026-12-31',
      scope: { kind: 'filter', branchIds: [String(branch)] },
    });
    const cycle = data<PerformanceCycleDto>(created);
    await call('post', `/cycles/${cycle.id}/open`, adminToken).send({ version: cycle.version });
    const toWrite = async (email: string): Promise<PerformanceReviewToWriteDto[]> =>
      data(await call('get', '/reviews/to-write', await login(email)));
    const [review] = await toWrite(head.email);
    expect(review?.employeeId).toBe(person.id);

    const assigned = await call('patch', `/reviews/${review?.id ?? ''}/evaluator`, adminToken).send(
      {
        evaluatorId: deputy.id,
        version: review?.version,
      },
    );
    expect(assigned.status, JSON.stringify(assigned.body)).toBe(200);
    expect(await toldOf(deputy.userId, HrPerformanceTemplates.ReviewsToWrite)).toHaveLength(1);
    expect((await toWrite(deputy.email)).map((r) => r.employeeId)).toEqual([person.id]);
    expect(await toWrite(head.email)).toEqual([]);
  });
});
