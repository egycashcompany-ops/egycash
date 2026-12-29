// Reporting lines on the org chart, against a real database and over HTTP (P-ORG-4 PR 1, ADR-047):
// setting a line, what it refuses, what the preview says, the manager on a profile, and the one-time
// grant. The rule of who answers to whom is proved case by case in `reporting-tree.spec.ts`; here it
// is that the chart, the employees and the logins reach it, and that the write keeps its promises.
//
// Every person, job and department below is invented.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { Types } from 'mongoose';
import { type Express } from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HrEmployeeEvents,
  HrReportingSettingKeys,
  SettingKeys,
  platformPermissions,
  type ClearPersonalLinesDto,
  type EmployeeActionDto,
  type EmployeeDto,
  type JobTitleDto,
  type LeaveRequestDto,
  type LeaveTypeDto,
  type OrgChartDto,
  type ManagerReportsDto,
  type OrgChartJobPlaceDto,
  type ReportingPreviewDto,
  type ReportingStateDto,
  type ReturningReportsDto,
  type StatusOfficerDayDto,
  type StatusOfficerLeaveResultDto,
  type StatusOfficerLeaveTypeDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { emit } from '../../src/platform/kernel/event-bus';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { RoleModel, type RoleDoc } from '../../src/platform/rbac/role.model';
import { RoleAssignmentModel } from '../../src/platform/rbac/role-assignment.model';
import { userService } from '../../src/platform/users';
import { UserModel } from '../../src/platform/users/user.model';
import { settingsService } from '../../src/platform/settings';
import {
  branchService,
  departmentCatalogService,
  DepartmentModel,
  JobPlaceModel,
  jobTitleService,
  sectionCatalogService,
  SectionModel,
} from '../../src/platform/organization';
import { JobTitleModel } from '../../src/platform/organization/job-titles/job-title.model';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import {
  applyImportedExit,
  applyImportedUpdate,
  employeeService,
} from '../../src/modules/hr/employee-management/employees';
import { employeeActionService } from '../../src/modules/hr/employee-management/employee-actions';
import { EmployeeActionModel } from '../../src/modules/hr/employee-management/employee-actions/employee-action.model';
import {
  HR_REPORTING_LINE_GRANTS_MARK,
  copyHrReportingLineGrants,
} from '../../src/modules/hr/go-live/reporting-line-grants';
import {
  STATUS_OFFICER_ROLE,
  syncOfficerGrants,
} from '../../src/modules/hr/attendance/status-officers';
import { StatusOfficerGroupModel } from '../../src/modules/hr/attendance/status-officers/group.model';
import { AttendanceRegularizationModel } from '../../src/modules/hr/attendance/regularizations/regularization.model';
import { LeaveRequestModel } from '../../src/modules/hr/leave-management/leave-requests/leave-request.model';
import { resolveUserIds } from '../../src/modules/hr/notification-rules/rule-bridge';
import { materializeReviews } from '../../src/modules/hr/performance/cycles/cycle-materializer';
import { type PerformanceCycleDoc } from '../../src/modules/hr/performance/cycles/performance-cycle.model';
import { PerformanceReviewModel } from '../../src/modules/hr/performance/reviews/performance-review.model';
import { cairoToday, leaveYearOf } from '../../src/modules/hr/shared/business-date';
import { HrGoLiveRunModel } from '../../src/modules/hr/go-live/go-live-run.model';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
const KEY = 'jobTitle.manageReporting';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId: string;
let adminToken: string;
let adminCtx: AuthContext;
/** Holds the new key and nothing else, on an employee file: the HR head of the company below. */
let hrHeadToken: string;
let hrHeadUserId: string;
let branchHolderToken: string; // the key, at branch scope
let chartReaderToken: string; // department.view only

let cairo: string;
let alex: string;
/** A branch nobody works in until a test sends somebody there. */
let tanta: string;
type Job = 'manager' | 'head' | 'tech';
type Name = 'المدير' | 'الرئيس' | 'فني ١' | 'فني ٢' | 'فني ٣' | 'رئيس آخر' | 'رئيس آخر ٢';
/** job → its box (place id) */
const box = {} as Record<Job, string>;
const jobId = {} as Record<Job, string>;
/** person → employee id */
const person = {} as Record<Name, string>;
let itEntry: string;
let supportEntry: string;
let networkEntry: string;
/** branch → its own row of the department, and of the support section */
const itRow = new Map<string, Types.ObjectId>();
const supportRow = new Map<string, Types.ObjectId>();
const rowIn = (rows: ReadonlyMap<string, Types.ObjectId>, branchId: string): Types.ObjectId => {
  const row = rows.get(branchId);
  if (row === undefined) throw new Error(`no row in ${branchId}`);
  return row;
};

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-reporting-lines-test-${Date.now()}`;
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

const withRole = async (
  email: string,
  keys: string[],
  scope: 'organization' | 'branch' = 'organization',
): Promise<{ userId: string; token: string }> => {
  const role = await rbacService.createRole(
    { name: { en: `Role ${email}`, ar: `دور ${email}` }, permissionKeys: keys },
    adminId,
  );
  const userId = await mkUser(email);
  if (scope === 'branch') {
    await UserModel.updateOne(
      { _id: userId },
      { $set: { 'organization.branchId': new Types.ObjectId(cairo) } },
    ).exec();
  }
  await rbacService.ensureAssignment(userId, String(role._id), scope);
  return { userId, token: await login(email) };
};

const call = (method: 'get' | 'post' | 'put' | 'patch', path: string, token: string) =>
  request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const errorCode = (res: request.Response): string =>
  (res.body as { error?: { code?: string } }).error?.code ?? '';

let seq = 0;
const nextCode = (prefix: string): string => `${prefix}${String(++seq).padStart(4, '0')}`;

const mkEmployee = async (
  name: Name,
  job: Job,
  branchId: string,
  options: { section?: boolean; userId?: string } = {},
): Promise<void> => {
  const code = nextCode('RL');
  const departmentId = rowIn(itRow, branchId);
  const sectionId = options.section === false ? null : rowIn(supportRow, branchId);
  const hiredAt = new Date('2024-01-01T00:00:00.000Z');
  const [doc] = await EmployeeModel.create([
    {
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
        jobTitleId: new Types.ObjectId(jobId[job]),
        departmentId,
        sectionId,
        branchId: new Types.ObjectId(branchId),
        startDate: hiredAt,
        salary: null,
        employmentType: 'fullTime',
        probationMonths: 3,
      },
      officer: null,
      branchId: new Types.ObjectId(branchId),
      departmentId,
      sectionId,
      userId: options.userId === undefined ? null : new Types.ObjectId(options.userId),
      exit: null,
      hiredAt,
      employmentPeriods: [{ hiredAt, exitedAt: null, exitType: null }],
    },
  ]);
  const id = String((doc as { _id: Types.ObjectId })._id);
  if (options.userId !== undefined) {
    await UserModel.updateOne(
      { _id: options.userId },
      { $set: { employeeId: new Types.ObjectId(id) } },
    ).exec();
  }
  person[name] = id;
};

const line = (
  above: string | undefined | (string | undefined)[],
  over: { isTop?: boolean; exceptions?: object[]; basedOn?: number } = {},
) => ({ toPlaceIds: [above].flat(), isTop: false, exceptions: [], basedOn: 0, ...over });

const setLine = (job: Job, body: object, token = adminToken) =>
  call('put', `/hr/reporting-lines/${box[job]}`, token).send(body);
const preview = (job: Job, body: object, token = adminToken) =>
  call('post', '/hr/reporting-lines/preview', token).send({ placeId: box[job], ...body });
const profile = async (name: Name): Promise<EmployeeDto['reporting']> => {
  const res = await call('get', `/hr/employees/${person[name]}`, adminToken);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<EmployeeDto>(res).reporting;
};
/** Records a personnel action on somebody, as their file does. */
const act = async (
  name: Name,
  group: 'employment' | 'exit',
  body: object,
  token = adminToken,
): Promise<request.Response> => {
  const read = await call('get', `/hr/employees/${person[name]}`, adminToken);
  return call('post', `/hr/employees/${person[name]}/actions/${group}`, token).send({
    ...body,
    version: data<EmployeeDto>(read).version,
  });
};
const namesIn = (res: request.Response, locale: 'ar' | 'en'): string[] =>
  (res.body as { error: { details: { code: string; message: string }[] } }).error.details
    .filter((detail) => detail.code === `job.${locale}`)
    .map((detail) => detail.message);
const placeIn = (chart: OrgChartDto, job: Job): OrgChartJobPlaceDto | undefined =>
  chart.jobs.flatMap((entry) => entry.places).find((place) => place.id === box[job]);

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions].map((permission) => permission.key),
  );
  adminId = await mkUser('lines-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  adminCtx = {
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
  await settingsService.set(adminCtx, {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login('lines-admin@ecms.local');

  const mkBranch = async (ar: string, en: string): Promise<string> =>
    String((await branchService.create({ code: nextCode('B'), name: { ar, en } }, adminId))._id);
  cairo = await mkBranch('القاهرة', 'Cairo');
  alex = await mkBranch('الإسكندرية', 'Alexandria');
  tanta = await mkBranch('طنطا', 'Tanta');

  // One company department in both branches, with two sections; support has a row in each branch.
  const it = await departmentCatalogService.create(
    { code: nextCode('DC-'), name: { ar: 'تكنولوجيا المعلومات', en: 'IT' } },
    adminId,
  );
  itEntry = String(it._id);
  const mkSection = async (ar: string, en: string): Promise<Types.ObjectId> =>
    (
      await sectionCatalogService.create(
        { code: nextCode('SC-'), name: { ar, en }, departmentCatalogId: itEntry },
        adminId,
      )
    )._id as Types.ObjectId;
  const support = await mkSection('الدعم الفني', 'Support');
  const network = await mkSection('الشبكات', 'Network');
  supportEntry = String(support);
  networkEntry = String(network);
  for (const branchId of [cairo, alex]) {
    const departmentRow = new Types.ObjectId();
    itRow.set(branchId, departmentRow);
    await DepartmentModel.create({
      _id: departmentRow,
      branchId: new Types.ObjectId(branchId),
      code: nextCode('D-'),
      name: { ar: 'تكنولوجيا المعلومات', en: 'IT' },
      catalogId: it._id,
      status: 'active',
      path: `${branchId}/${String(departmentRow)}`,
    });
    for (const [entry, name] of [
      [support, { ar: 'الدعم الفني', en: 'Support' }],
      [network, { ar: 'الشبكات', en: 'Network' }],
    ] as const) {
      const _id = new Types.ObjectId();
      if (entry === support) supportRow.set(branchId, _id);
      await SectionModel.create({
        _id,
        branchId: new Types.ObjectId(branchId),
        departmentId: departmentRow,
        code: nextCode('S-'),
        name,
        catalogId: entry,
        status: 'active',
        path: `${branchId}/${String(departmentRow)}/${String(_id)}`,
      });
    }
  }

  const holder = await withRole('lines-head@ecms.local', [KEY]);
  hrHeadToken = holder.token;
  hrHeadUserId = holder.userId;
  branchHolderToken = (await withRole('lines-branch@ecms.local', [KEY], 'branch')).token;
  chartReaderToken = (await withRole('lines-reader@ecms.local', ['department.view'])).token;
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

/**
 * Three boxes and five people, fresh for each test: the IT manager (Cairo, no account), the support
 * head (Cairo, an account — and the key), two technicians in Cairo and one in Alexandria.
 */
beforeEach(async () => {
  await Promise.all([
    JobPlaceModel.deleteMany({}),
    EmployeeModel.collection.deleteMany({}),
    EmployeeActionModel.collection.deleteMany({}),
  ]);
  const mkJob = async (key: Job, ar: string, sectionCatalogId: string | null): Promise<void> => {
    const job = await jobTitleService.create(
      {
        code: nextCode('J-'),
        name: { ar, en: key },
        jobGrade: 'G1',
        places: [{ structure: 'branches', departmentCatalogId: itEntry, sectionCatalogId }],
      },
      adminId,
    );
    jobId[key] = String(job._id);
    const place = await JobPlaceModel.findOne({ jobTitleId: job._id, isDeleted: false }).lean();
    box[key] = String(place?._id);
  };
  await mkJob('manager', 'مدير تكنولوجيا المعلومات', null);
  await mkJob('head', 'رئيس قسم الدعم الفني', supportEntry);
  await mkJob('tech', 'فني دعم', supportEntry);
  await mkEmployee('المدير', 'manager', cairo, { section: false });
  await mkEmployee('الرئيس', 'head', cairo, { userId: hrHeadUserId });
  await mkEmployee('فني ١', 'tech', cairo);
  await mkEmployee('فني ٢', 'tech', cairo);
  await mkEmployee('فني ٣', 'tech', alex);
});

describe('PUT /hr/reporting-lines/:placeId', () => {
  it('sets a line, answers the fresh chart with it named, and audits the job', async () => {
    const res = await setLine(
      'tech',
      line(box.head, { exceptions: [{ branchId: alex, toPlaceIds: [box.manager] }] }),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const saved = placeIn(data<OrgChartDto>(res), 'tech')?.reporting;
    expect(saved).toMatchObject({
      isTop: false,
      version: 1,
      targets: [
        { placeId: box.head, job: { en: 'head' }, section: { en: 'Support' }, shown: true },
      ],
      exceptions: [
        { branchId: alex, branch: { en: 'Alexandria' }, targets: [{ placeId: box.manager }] },
      ],
    });
    // Everybody who reads the chart reads the line.
    const read = await call('get', '/platform/org-chart', chartReaderToken);
    expect(placeIn(data<OrgChartDto>(read), 'tech')?.reporting).toEqual(saved);

    const audit = await AuditLogModel.findOne({
      'entityRef.entityId': jobId.tech,
      action: 'update',
    })
      .sort({ _id: -1 })
      .lean();
    expect(audit?.changes).toMatchObject([
      // Which of the job's boxes: a title in two sections has two lines.
      { field: 'place', new: 'تكنولوجيا المعلومات › الدعم الفني' },
      {
        field: 'reportsTo',
        old: [],
        new: [
          'رئيس قسم الدعم الفني — تكنولوجيا المعلومات › الدعم الفني',
          'الإسكندرية: مدير تكنولوجيا المعلومات — تكنولوجيا المعلومات',
        ],
      },
    ]);
  });

  it('takes several jobs above, for everybody and in one branch', async () => {
    const several = [box.head, box.manager];
    const res = await setLine(
      'tech',
      line(several, { exceptions: [{ branchId: alex, toPlaceIds: several }] }),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const saved = placeIn(data<OrgChartDto>(res), 'tech')?.reporting;
    expect(saved?.targets.map((target) => target.placeId)).toEqual(several);
    expect(saved?.exceptions[0]?.targets.map((target) => target.placeId)).toEqual(several);
    const audit = await AuditLogModel.findOne({ 'entityRef.entityId': jobId.tech })
      .sort({ _id: -1 })
      .lean();
    expect(audit?.changes?.[1]?.new).toEqual([
      'رئيس قسم الدعم الفني — تكنولوجيا المعلومات › الدعم الفني',
      'مدير تكنولوجيا المعلومات — تكنولوجيا المعلومات',
      'الإسكندرية: رئيس قسم الدعم الفني — تكنولوجيا المعلومات › الدعم الفني',
      'الإسكندرية: مدير تكنولوجيا المعلومات — تكنولوجيا المعلومات',
    ]);
    // The first stays where a release before this one reads it.
    expect(await JobPlaceModel.findById(box.tech).lean()).toMatchObject({
      reporting: { toPlaceId: new Types.ObjectId(box.head) },
    });
    // The same jobs in another order are the same line.
    const same = await setLine(
      'tech',
      line([box.manager, box.head], {
        basedOn: 1,
        exceptions: [{ branchId: alex, toPlaceIds: several }],
      }),
    );
    expect(placeIn(data<OrgChartDto>(same), 'tech')?.reporting?.version).toBe(1);
    // A circle through the second is a circle.
    expect(errorCode(await setLine('manager', line(box.tech)))).toBe('REPORTING_LOOP');
  });

  it('reads a line saved when it could name one job only', async () => {
    await JobPlaceModel.collection.updateOne(
      { _id: new Types.ObjectId(box.tech) },
      {
        $set: {
          reporting: {
            toPlaceId: new Types.ObjectId(box.head),
            isTop: false,
            exceptions: [
              { branchId: new Types.ObjectId(alex), toPlaceId: new Types.ObjectId(box.manager) },
            ],
            version: 1,
          },
        },
      },
    );
    expect((await profile('فني ١'))?.managers.named.map((manager) => manager.name)).toEqual([
      'الرئيس',
    ]);
    expect((await profile('فني ٣'))?.managers.named.map((manager) => manager.name)).toEqual([
      'المدير',
    ]);
    const added = await setLine('tech', line([box.head, box.manager], { basedOn: 1 }));
    expect(added.status, JSON.stringify(added.body)).toBe(200);
  });

  it('refuses a form opened before somebody else’s save, and saves the same line without a trace', async () => {
    expect((await setLine('tech', line(box.head))).status).toBe(200);
    const stale = await setLine('tech', line(box.manager));
    expect(stale.status).toBe(409);
    expect(errorCode(stale)).toBe('STALE_DOCUMENT');

    const audits = await AuditLogModel.countDocuments({ 'entityRef.entityId': jobId.tech });
    const same = await setLine('tech', line(box.head, { basedOn: 1 }));
    expect(placeIn(data<OrgChartDto>(same), 'tech')?.reporting?.version).toBe(1);
    expect(await AuditLogModel.countDocuments({ 'entityRef.entityId': jobId.tech })).toBe(audits);
  });

  it('refuses a circle, one closed in a single branch included, and names the jobs on it', async () => {
    expect((await setLine('tech', line(box.head))).status).toBe(200);
    expect((await setLine('head', line(box.manager))).status).toBe(200);
    const loop = await setLine('manager', line(box.tech));
    expect(loop.status).toBe(422);
    expect(errorCode(loop)).toBe('REPORTING_LOOP');
    // Each job in both languages: the screen shows the reader's.
    expect(namesIn(loop, 'ar')).toEqual([
      'مدير تكنولوجيا المعلومات',
      'فني دعم',
      'رئيس قسم الدعم الفني',
    ]);
    expect(namesIn(loop, 'en')).toEqual(['manager', 'tech', 'head']);
    const inAlex = await setLine(
      'manager',
      line([], { exceptions: [{ branchId: alex, toPlaceIds: [box.tech] }] }),
    );
    expect(errorCode(inAlex)).toBe('REPORTING_LOOP');
  });

  it('refuses the box itself, a box that is gone, and a branch named twice', async () => {
    for (const body of [
      line(box.tech),
      line(String(new Types.ObjectId())),
      line([], {
        exceptions: [
          { branchId: alex, toPlaceIds: [box.head] },
          { branchId: alex, toPlaceIds: [box.manager] },
        ],
      }),
      line(box.head, { isTop: true }),
    ]) {
      const res = await setLine('tech', body);
      expect(res.status).toBe(422);
      expect(errorCode(res)).toBe('REPORTING_TARGET_INVALID');
    }
  });

  it('needs the key, at organization scope', async () => {
    for (const token of [chartReaderToken, branchHolderToken]) {
      expect((await setLine('tech', line(box.head), token)).status).toBe(403);
      expect((await preview('tech', line(box.head), token)).status).toBe(403);
      expect((await call('get', '/hr/reporting-lines/state', token)).status).toBe(403);
    }
    // The key opens the chart by itself, and lets its holder set a line between other people.
    expect((await call('get', '/platform/org-chart', hrHeadToken)).status).toBe(200);
    expect((await setLine('tech', line(box.manager), hrHeadToken)).status).toBe(200);
  });

  it('does not let its holder make themselves a manager, directly or through a vacant job', async () => {
    const own = await setLine('tech', line(box.head), hrHeadToken);
    expect(own.status).toBe(403);
    expect(errorCode(own)).toBe('REPORTING_SELF_APPOINTMENT');
    expect(errorCode(await preview('tech', line(box.head), hrHeadToken))).toBe(
      'REPORTING_SELF_APPOINTMENT',
    );

    // The manager has no account, so what reaches that job goes up — to the head, if it answered to
    // them. Somebody else sets that line; the holder then may not put people under it.
    expect((await setLine('manager', line(box.head))).status).toBe(200);
    const through = await setLine('tech', line(box.manager), hrHeadToken);
    expect(errorCode(through)).toBe('REPORTING_SELF_APPOINTMENT');
    expect(await JobPlaceModel.findById(box.tech).lean()).toMatchObject({ reporting: null });
  });
});

describe('a box and the save of its job', () => {
  const saveJob = async (key: Job, places: object[]) => {
    const job = data<JobTitleDto>(
      await call('get', `/platform/job-titles/${jobId[key]}`, adminToken),
    );
    return call('patch', `/platform/job-titles/${jobId[key]}`, adminToken).send({
      version: job.version,
      places,
    });
  };
  const at = (sectionCatalogId: string | null) => ({
    structure: 'branches',
    departmentCatalogId: itEntry,
    sectionCatalogId,
  });

  it('keeps its line, and the lines to it, when the job moves inside the department', async () => {
    await setLine('tech', line(box.head));
    await setLine('head', line(box.manager));
    expect((await saveJob('head', [at(networkEntry)])).status).toBe(200);
    const chart = data<OrgChartDto>(await call('get', '/platform/org-chart', adminToken));
    expect(placeIn(chart, 'head')).toMatchObject({
      sectionCatalogId: networkEntry,
      reporting: { targets: [{ placeId: box.manager }] },
    });
    expect(placeIn(chart, 'tech')?.reporting?.targets[0]).toMatchObject({
      placeId: box.head,
      section: { en: 'Network' },
    });
  });

  it('is not removed while other jobs answer to it', async () => {
    await setLine('tech', line(box.head));
    const removed = await saveJob('head', []);
    expect(removed.status).toBe(422);
    expect(errorCode(removed)).toBe('JOB_PLACE_HAS_REPORTS');
    expect(namesIn(removed, 'ar')).toEqual(['فني دعم']);
    // A stopped job is not on the chart, and its line still holds: it is named, and marked.
    await JobTitleModel.updateOne({ _id: jobId.tech }, { $set: { status: 'inactive' } }).exec();
    expect(namesIn(await saveJob('head', []), 'en')).toEqual(['tech (stopped)']);
    await JobTitleModel.updateOne({ _id: jobId.tech }, { $set: { status: 'active' } }).exec();
    expect(await JobPlaceModel.countDocuments({ _id: box.head, isDeleted: false })).toBe(1);

    // However it is named: the second of several, or one of a branch's several.
    const second = [box.manager, box.head];
    await setLine('tech', line(second, { basedOn: 1 }));
    expect(errorCode(await saveJob('head', []))).toBe('JOB_PLACE_HAS_REPORTS');
    const inAlex = { exceptions: [{ branchId: alex, toPlaceIds: second }] };
    await setLine('tech', line([], { basedOn: 2, ...inAlex }));
    expect(errorCode(await saveJob('head', []))).toBe('JOB_PLACE_HAS_REPORTS');

    expect((await setLine('tech', line(box.manager, { basedOn: 3 }))).status).toBe(200);
    expect((await saveJob('head', [])).status).toBe(200);
  });
});

describe('changes made in the same instant', () => {
  it('cannot close a circle between them', async () => {
    const [down, up] = await Promise.all([
      setLine('tech', line(box.head)),
      setLine('head', line(box.tech)),
    ]);
    expect([down.status, up.status].sort()).toEqual([200, 422]);
    expect(errorCode(down.status === 422 ? down : up)).toBe('REPORTING_LOOP');
  });

  it('cannot leave a line to a box that is being removed', async () => {
    const job = data<JobTitleDto>(
      await call('get', `/platform/job-titles/${jobId.head}`, adminToken),
    );
    const [set, removed] = await Promise.all([
      setLine('tech', line(box.head)),
      call('patch', `/platform/job-titles/${jobId.head}`, adminToken).send({
        version: job.version,
        places: [],
      }),
    ]);
    expect([set.status, removed.status].sort()).toEqual([200, 422]);
    const live = await JobPlaceModel.countDocuments({ _id: box.head, isDeleted: false });
    const named = await JobPlaceModel.countDocuments({
      isDeleted: false,
      'reporting.toPlaceId': new Types.ObjectId(box.head),
    });
    expect(live).toBe(named);
  });
});

describe('making oneself a manager without setting a line', () => {
  it('is refused when a job is dragged to the section its editor holds it in', async () => {
    // The head's job is placed under Network; its editor holds it, and works in Support.
    const editor = await withRole('lines-editor@ecms.local', ['jobTitle.view', 'jobTitle.edit']);
    await JobPlaceModel.updateOne(
      { _id: box.head },
      { $set: { sectionCatalogId: new Types.ObjectId(networkEntry) } },
    ).exec();
    await mkEmployee('المدير', 'head', cairo, { userId: editor.userId });
    expect((await setLine('tech', line(box.head))).status).toBe(200);
    const job = data<JobTitleDto>(
      await call('get', `/platform/job-titles/${jobId.head}`, adminToken),
    );
    const drag = (token: string) =>
      call('patch', `/platform/job-titles/${jobId.head}`, token).send({
        version: job.version,
        places: [
          { structure: 'branches', departmentCatalogId: itEntry, sectionCatalogId: supportEntry },
        ],
      });
    const own = await drag(editor.token);
    expect(own.status, JSON.stringify(own.body)).toBe(403);
    expect(errorCode(own)).toBe('REPORTING_SELF_APPOINTMENT');
    // Somebody else may.
    expect((await drag(adminToken)).status).toBe(200);
  });
});

describe('an employee in a section the company list does not know', () => {
  it('is not taken for the holder of another section’s box', async () => {
    expect((await setLine('tech', line(box.head))).status).toBe(200);
    // A second head in Alexandria, whose own section row was removed since.
    await mkEmployee('المدير', 'head', alex);
    await EmployeeModel.updateOne(
      { _id: person['المدير'] },
      { $set: { sectionId: new Types.ObjectId() } },
    ).exec();
    expect(await profile('المدير')).toMatchObject({ source: 'none', gap: 'notOnChart' });
    // The technician in Alexandria answers to the one head there is.
    expect((await profile('فني ٣'))?.managers.named.map((manager) => manager.name)).toEqual([
      'الرئيس',
    ]);
  });
});

describe('POST /hr/reporting-lines/preview', () => {
  it('groups the box’s people by branch and manager, and says who receives the requests', async () => {
    await setLine('head', line(box.manager));
    const res = await preview(
      'tech',
      line(box.head, { exceptions: [{ branchId: alex, toPlaceIds: [box.manager] }] }),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const dto = data<ReportingPreviewDto>(res);
    expect(dto).toMatchObject({ employeeCount: 3, personalCount: 0 });
    expect(dto.groups).toMatchObject([
      {
        branch: { en: 'Alexandria' },
        employeeCount: 1,
        gap: null,
        managers: { count: 1, named: [{ name: 'المدير', branch: { en: 'Cairo' } }] },
        // Nobody above can sign in: HR.
        handledBy: { count: 0, named: [] },
      },
      {
        branch: { en: 'Cairo' },
        employeeCount: 2,
        gap: null,
        managers: { count: 1, named: [{ name: 'الرئيس', jobTitle: { en: 'head' } }] },
        handledBy: null,
      },
    ]);
    // Nothing was saved.
    expect(await JobPlaceModel.findById(box.tech).lean()).toMatchObject({ reporting: null });
  });

  it('says which of the jobs above are vacant', async () => {
    const said = async (above: (string | undefined)[]) =>
      data<ReportingPreviewDto>(await preview('tech', line(above))).groups.map((group) => ({
        gap: group.gap,
        managers: group.managers.named.map((manager) => manager.name),
        vacant: group.vacantJobs.map((job) => job.placeId),
      }));
    const both = [box.head, box.manager];
    const everywhere = <T>(answer: T): T[] => [answer, answer];
    expect(await said(both)).toEqual(
      everywhere({ gap: null, managers: ['المدير', 'الرئيس'], vacant: [] }),
    );
    await EmployeeModel.updateOne({ _id: person['الرئيس'] }, { $set: { status: 'exited' } }).exec();
    expect(await said(both)).toEqual(
      everywhere({ gap: null, managers: ['المدير'], vacant: [box.head] }),
    );
    expect(await said([box.head])).toEqual(
      everywhere({ gap: 'vacant', managers: [], vacant: [box.head] }),
    );
  });

  it('refuses what the save refuses', async () => {
    expect(errorCode(await preview('tech', line(box.tech)))).toBe('REPORTING_TARGET_INVALID');
    expect(errorCode(await preview('tech', line(box.head, { basedOn: 4 })))).toBe('STALE_DOCUMENT');
  });
});

describe('the manager on a profile', () => {
  it('is empty until a line is set, then names the people in the job above', async () => {
    expect(await profile('فني ١')).toEqual({
      source: 'none',
      gap: 'noLine',
      superiorJobs: [],
      managers: { count: 0, named: [] },
      handledBy: null,
    });
    await setLine('tech', line(box.head));
    // The head of the only branch that has one serves Alexandria too.
    for (const name of ['فني ١', 'فني ٣'] as const) {
      expect(await profile(name)).toMatchObject({
        source: 'chart',
        gap: null,
        superiorJobs: [{ placeId: box.head, job: { ar: 'رئيس قسم الدعم الفني' } }],
        managers: { count: 1, named: [{ employeeId: person['الرئيس'], name: 'الرئيس' }] },
      });
    }
  });

  it('is on the employee’s own profile, and null once they have left', async () => {
    await setLine('head', line(box.manager));
    const mine = await call('get', '/hr/employees/me', hrHeadToken);
    expect(mine.status).toBe(200);
    expect(data<EmployeeDto>(mine).reporting?.managers.named[0]?.name).toBe('المدير');
    await EmployeeModel.updateOne({ _id: person['فني ١'] }, { $set: { status: 'exited' } }).exec();
    expect(await profile('فني ١')).toBeNull();
  });
});

describe('GET /hr/reporting-lines/state', () => {
  it('counts the boxes with no line and the people with no manager, the top aside', async () => {
    const state = async (): Promise<ReportingStateDto> =>
      data(await call('get', '/hr/reporting-lines/state', adminToken));
    expect(await state()).toEqual({
      active: false,
      boxesWithoutLine: 3,
      employeesWithoutManager: 5,
      employeesToHr: 5,
    });
    await setLine('tech', line(box.head));
    await setLine('manager', line([], { isTop: true }));
    expect(await state()).toEqual({
      active: false,
      boxesWithoutLine: 1,
      employeesWithoutManager: 1,
      employeesToHr: 1,
    });
    // A manager who cannot act is still a manager, and their people's requests reach HR.
    await EmployeeModel.updateOne(
      { _id: person['الرئيس'] },
      { $set: { status: 'suspended' } },
    ).exec();
    expect(await state()).toMatchObject({ employeesWithoutManager: 1, employeesToHr: 4 });
  });
});

// ── A manager moves or leaves (§4.5) ────────────────────────────────────────

describe('what happens to a manager’s people', () => {
  const managersOf = async (name: Name): Promise<string[]> =>
    ((await profile(name))?.managers.named ?? []).map((manager) => manager.name);
  const leave = { type: 'resignation', eligibleForRehire: true };
  const TECHS = ['فني ١', 'فني ٢', 'فني ٣'] as const;

  beforeEach(async () => {
    expect((await setLine('tech', line(box.head))).status).toBe(200);
    expect((await setLine('head', line(box.manager))).status).toBe(200);
  });

  it('names them, the shared ones apart, and who else holds the job', async () => {
    await mkEmployee('رئيس آخر', 'head', alex);
    const res = await call(
      'get',
      `/hr/reporting-lines/employees/${person['الرئيس']}/reports`,
      adminToken,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    // The new head works in Alexandria, so the one there is theirs now.
    const dto = data<ManagerReportsDto>(res);
    expect(dto.asked.map((report) => report.name)).toEqual(['فني ١', 'فني ٢']);
    expect(dto).toMatchObject({ sharedCount: 0, otherHolders: [{ name: 'رئيس آخر' }] });
    // Left to the chart, one branch holds the job, and its head answers for them too.
    expect(dto.ifVacant).toMatchObject({
      managers: { count: 1, named: [{ name: 'رئيس آخر' }] },
      receivers: { count: 0 },
      toHrCount: 0,
    });
    expect(
      (
        await call(
          'get',
          `/hr/reporting-lines/employees/${person['الرئيس']}/reports`,
          chartReaderToken,
        )
      ).status,
    ).toBe(403);
  });

  const reports = async (name: Name, query = ''): Promise<ManagerReportsDto> => {
    const path = `/hr/reporting-lines/employees/${person[name]}/reports${query}`;
    const res = await call('get', path, adminToken);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<ManagerReportsDto>(res);
  };

  it('says who receives their requests while the job is vacant', async () => {
    // The IT manager has no account, and nobody stands above.
    expect((await reports('الرئيس')).ifVacant).toMatchObject({
      managers: { count: 0 },
      receivers: { count: 0 },
      toHrCount: 3,
    });
    const above = await withRole('lines-above@ecms.local', []);
    await UserModel.updateOne(
      { _id: above.userId },
      { $set: { employeeId: new Types.ObjectId(person['المدير']) } },
    ).exec();
    expect((await reports('الرئيس')).ifVacant).toMatchObject({
      receivers: { count: 1, named: [{ name: 'المدير' }] },
      toHrCount: 0,
    });
    // The lines route nothing yet, and the dialog must not promise that they do.
    expect((await reports('الرئيس')).isInUse).toBe(false);
    // No question, no names: other holders of the job are listed only to be chosen.
    expect(await reports('فني ١')).toMatchObject({ asked: [], otherHolders: [] });
  });

  it('asks about the people a colleague elsewhere can no longer answer for', async () => {
    await mkEmployee('رئيس آخر', 'head', cairo);
    const move = { type: 'operatingBranchChange', operatingBranchId: tanta };
    // Both heads in Cairo answer for Alexandria; with one in Tanta the job is in two branches.
    const dto = await reports('الرئيس', `?${new URLSearchParams(move).toString()}`);
    expect(dto.asked.map((report) => report.name)).toEqual(['فني ٣']);
    expect(dto.sharedCount).toBe(2);
    expect(errorCode(await act('الرئيس', 'employment', move))).toBe('REPORTS_DECISION_REQUIRED');
    const res = await act('الرئيس', 'employment', {
      ...move,
      reports: { toEmployeeId: person['رئيس آخر'] },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(await managersOf('فني ٣')).toEqual(['رئيس آخر']);
    expect(await managersOf('فني ١')).toEqual(['رئيس آخر']);
  });

  it('counts the people other managers lose when the job comes to a second branch', async () => {
    await EmployeeModel.updateOne(
      { _id: person['فني ٢'] },
      { $set: { operatingBranchId: new Types.ObjectId(tanta) } },
    ).exec();
    const dto = await reports('فني ٢', `?type=promotion&jobTitleId=${jobId.head}`);
    expect(dto).toMatchObject({ asked: [], elsewhereCount: 1 });
  });

  it('leaves alone the people the new job gives back', async () => {
    // The head leaves a deputy in charge, by name; then the deputy, with somebody of their own, is
    // promoted into the job.
    await mkEmployee('رئيس آخر', 'manager', cairo);
    await mkEmployee('رئيس آخر ٢', 'tech', alex);
    await act('رئيس آخر ٢', 'employment', {
      type: 'managerChange',
      managerEmployeeId: person['رئيس آخر'],
    });
    const left = await act('الرئيس', 'exit', {
      ...leave,
      reports: { toEmployeeId: person['رئيس آخر'] },
    });
    expect(left.status, JSON.stringify(left.body)).toBe(201);
    // The one of their own holds a job the head does not manage.
    await EmployeeModel.updateOne(
      { _id: person['رئيس آخر ٢'] },
      { $set: { 'employment.jobTitleId': new Types.ObjectId(jobId.manager) } },
    ).exec();
    const dto = await reports('رئيس آخر', `?type=promotion&jobTitleId=${jobId.head}`);
    expect(dto.asked.map((report) => report.name)).toEqual(['رئيس آخر ٢']);
    expect(dto.keptCount).toBe(3);
    const up = await act('رئيس آخر', 'employment', {
      type: 'promotion',
      jobTitleId: jobId.head,
      reports: { toEmployeeId: person['المدير'] },
    });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect(data<EmployeeActionDto>(up).changes).toContainEqual({
      field: 'directReports',
      from: '1',
      to: expect.stringMatching(/^employee /) as unknown,
    });
    for (const name of TECHS) {
      expect(await profile(name)).toMatchObject({
        source: 'chart',
        managers: { named: [{ name: 'رئيس آخر' }] },
      });
    }
    expect(await managersOf('رئيس آخر ٢')).toEqual(['المدير']);
  });

  it('keeps them with a manager who moves while suspended', async () => {
    await EmployeeModel.updateOne(
      { _id: person['الرئيس'] },
      { $set: { status: 'suspended' } },
    ).exec();
    const res = await act('الرئيس', 'employment', {
      type: 'promotion',
      jobTitleId: jobId.manager,
      reports: { follow: true },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    for (const name of TECHS) expect(await managersOf(name)).toEqual(['الرئيس']);
  });

  it('refuses an answer that gives them to its author through somebody with no account', async () => {
    // Nobody stands above the head, so the vacancy itself gives them to nobody.
    expect((await setLine('head', line([], { isTop: true, basedOn: 1 }))).status).toBe(200);
    const officer = await withRole('lines-clerk@ecms.local', [
      'employee.view',
      'employee.manageActions',
      'employee.exit',
    ]);
    await mkEmployee('رئيس آخر', 'manager', cairo, { userId: officer.userId });
    await mkEmployee('رئيس آخر ٢', 'tech', alex);
    await act('رئيس آخر ٢', 'employment', {
      type: 'managerChange',
      managerEmployeeId: person['رئيس آخر'],
    });
    const exit = { ...leave, reports: { toEmployeeId: person['رئيس آخر ٢'] } };
    expect(errorCode(await act('الرئيس', 'exit', exit, officer.token))).toBe(
      'REPORTING_SELF_APPOINTMENT',
    );
    const vacant = { ...leave, reports: { leaveVacant: true }, effectiveDate: '2099-01-01' };
    expect((await act('الرئيس', 'exit', vacant, officer.token)).status).toBe(201);
  });

  it('judges the answer without the line of the one who moves, which the move ends', async () => {
    // A technician given to the head by name, with somebody of their own, moves above the head.
    await mkEmployee('رئيس آخر', 'manager', alex);
    for (const [name, manager] of [
      ['فني ١', 'الرئيس'],
      ['رئيس آخر', 'فني ١'],
    ] as const) {
      const named = { type: 'managerChange', managerEmployeeId: person[manager] };
      expect((await act(name, 'employment', named)).status).toBe(201);
    }
    const up = await act('فني ١', 'employment', {
      type: 'transfer',
      sectionId: null,
      jobTitleId: jobId.manager,
      reports: { toEmployeeId: person['الرئيس'] },
    });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect(await managersOf('رئيس آخر')).toEqual(['الرئيس']);
  });

  it('does not end a line that kept somebody from its author, when the manager could keep them', async () => {
    // The technicians' job answers to both jobs, and the officer holds the upper one.
    const officer = await withRole('lines-upper@ecms.local', [
      'employee.view',
      'employee.manageActions',
    ]);
    await EmployeeModel.updateOne(
      { _id: person['المدير'] },
      { $set: { userId: new Types.ObjectId(officer.userId) } },
    ).exec();
    await UserModel.updateOne(
      { _id: officer.userId },
      { $set: { employeeId: new Types.ObjectId(person['المدير']) } },
    ).exec();
    expect((await setLine('tech', line([box.head, box.manager], { basedOn: 1 }))).status).toBe(200);
    // One who can act: with no account, the requests would climb to the officer whatever is answered.
    const deputy = await withRole('lines-deputy@ecms.local', []);
    await mkEmployee('رئيس آخر', 'manager', cairo, { userId: deputy.userId });
    await act('فني ١', 'employment', {
      type: 'managerChange',
      managerEmployeeId: person['رئيس آخر'],
    });
    const promote = (reports: object): Promise<request.Response> =>
      act(
        'رئيس آخر',
        'employment',
        { type: 'promotion', jobTitleId: jobId.head, ...reports },
        officer.token,
      );
    // Not theirs alone any more in the new job, so it is asked.
    expect(errorCode(await promote({}))).toBe('REPORTS_DECISION_REQUIRED');
    expect(errorCode(await promote({ reports: { leaveVacant: true } }))).toBe(
      'REPORTING_SELF_APPOINTMENT',
    );
    expect((await promote({ reports: { follow: true } })).status).toBe(201);
    expect(await managersOf('فني ١')).toEqual(['رئيس آخر']);
  });

  it('makes a form opened before the hand-over stale', async () => {
    const read = await call('get', `/hr/employees/${person['فني ١']}`, adminToken);
    const { version } = data<EmployeeDto>(read);
    await act('الرئيس', 'exit', { ...leave, reports: { toEmployeeId: person['المدير'] } });
    const late = await call(
      'post',
      `/hr/employees/${person['فني ١']}/actions/employment`,
      adminToken,
    ).send({ type: 'managerChange', managerEmployeeId: null, version });
    expect(late.status, JSON.stringify(late.body)).toBe(409);
    expect(await managersOf('فني ١')).toEqual(['المدير']);
  });

  it('is left to the request that recorded an action for today, not to the scheduler', async () => {
    const scheduled = await act('الرئيس', 'exit', {
      ...leave,
      effectiveDate: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      reports: { leaveVacant: true },
    });
    const _id = new Types.ObjectId(data<EmployeeActionDto>(scheduled).id);
    const actions = EmployeeActionModel.collection;
    await actions.updateOne({ _id }, { $set: { effectiveDate: new Date(Date.now() - 1_000) } });
    expect(await employeeActionService.applyDueScheduled()).toBe(0);
    // Ten minutes on, its request is over whatever became of it.
    await actions.updateOne({ _id }, { $set: { createdAt: new Date(Date.now() - 600_000) } });
    expect(await employeeActionService.applyDueScheduled()).toBe(1);
  });

  it('leaves no file naming a leaver the roster lists', async () => {
    await EmployeeModel.updateOne(
      { _id: person['فني ١'] },
      { $set: { 'employment.managerId': new Types.ObjectId(hrHeadUserId) } },
    ).exec();
    const exit = { type: 'resignation', effectiveDate: new Date(), reason: null } as const;
    expect(await applyImportedExit(person['الرئيس'], exit, adminId)).toBe(true);
    const file = await EmployeeModel.findById(person['فني ١']).lean();
    expect(file?.employment.managerId).toBeNull();
  });

  it('is asked of a promotion, a transfer, a change of operating branch and an exit', async () => {
    const asked = [
      await act('الرئيس', 'employment', { type: 'promotion', jobTitleId: jobId.manager }),
      await act('الرئيس', 'employment', { type: 'transfer', sectionId: null }),
      await act('الرئيس', 'employment', { type: 'operatingBranchChange', operatingBranchId: alex }),
      await act('الرئيس', 'exit', leave),
    ];
    for (const [index, res] of asked.entries()) {
      // Losing the section leaves the head in the title's only box: nothing to ask.
      if (index === 1) {
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        continue;
      }
      expect(res.status, String(index)).toBe(422);
      expect(errorCode(res), String(index)).toBe('REPORTS_DECISION_REQUIRED');
    }
    // Nobody under the technician, and nothing asked.
    const quiet = await act('فني ١', 'employment', { type: 'promotion', jobTitleId: jobId.head });
    expect(quiet.status, JSON.stringify(quiet.body)).toBe(201);
  });

  it('«تنتقل معه»: they answer to the same person in the new job, by name', async () => {
    const res = await act('الرئيس', 'employment', {
      type: 'promotion',
      jobTitleId: jobId.manager,
      reports: { follow: true },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(data<EmployeeActionDto>(res).changes).toContainEqual({
      field: 'directReports',
      from: '3',
      to: 'follow',
    });
    for (const name of TECHS) {
      expect(await profile(name)).toMatchObject({
        source: 'personal',
        managers: { named: [{ name: 'الرئيس', jobTitle: { en: 'manager' } }] },
      });
    }
    const audit = await AuditLogModel.findOne({
      'entityRef.entityId': person['فني ١'],
      'changes.field': 'employment.personalManagerId',
    }).lean();
    expect(audit?.changes).toHaveLength(1);
  });

  it('another employee takes them, with or without an account', async () => {
    await mkEmployee('رئيس آخر', 'head', alex);
    const res = await act('الرئيس', 'exit', {
      ...leave,
      reports: { toEmployeeId: person['رئيس آخر'] },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    // The chart gives the new head to everybody by itself now, so no line is written for them.
    expect(await managersOf('فني ١')).toEqual(['رئيس آخر']);
    expect((await profile('فني ١'))?.source).toBe('chart');
  });

  it('«شاغرًا»: the chart answers, and a line that named the manager ends', async () => {
    await act('فني ٣', 'employment', {
      type: 'managerChange',
      managerEmployeeId: person['الرئيس'],
    });
    expect((await profile('فني ٣'))?.source).toBe('personal');
    const res = await act('الرئيس', 'exit', { ...leave, reports: { leaveVacant: true } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    for (const name of TECHS) {
      expect(await profile(name)).toMatchObject({ source: 'chart', gap: 'vacant' });
    }
  });

  it('refuses an answer that cannot stand', async () => {
    const answer = async (reports: object, token?: string): Promise<string> =>
      errorCode(
        await act(
          'الرئيس',
          'employment',
          { type: 'promotion', jobTitleId: jobId.manager, reports },
          token,
        ),
      );
    // Themselves by name.
    expect(await answer({ toEmployeeId: person['الرئيس'] })).toBe('BUSINESS_RULE_VIOLATION');
    // Somebody who has left.
    await EmployeeModel.updateOne({ _id: person['فني ٢'] }, { $set: { status: 'exited' } }).exec();
    expect(await answer({ toEmployeeId: person['فني ٢'] })).toBe('REPORTING_MANAGER_NOT_SERVING');
    // Whoever records it: nobody makes themselves a manager.
    const officer = await withRole('lines-officer@ecms.local', [
      'employee.view',
      'employee.manageActions',
      'employee.exit',
    ]);
    await mkEmployee('المدير', 'manager', cairo, { section: false, userId: officer.userId });
    expect(await answer({ toEmployeeId: person['المدير'] }, officer.token)).toBe(
      'REPORTING_SELF_APPOINTMENT',
    );
    // On an exit nobody can follow.
    const followed = await act('الرئيس', 'exit', { ...leave, reports: { follow: true } });
    expect(followed.status).toBe(400);
  });

  it('leaves no file naming a manager who has left, and records what the file said', async () => {
    // The chart gives this one to the head; the file, by which requests are sent, to the manager.
    const leaver = await mkUser('lines-leaver@ecms.local');
    await EmployeeModel.updateOne(
      { _id: person['المدير'] },
      { $set: { userId: new Types.ObjectId(leaver) } },
    ).exec();
    await EmployeeModel.updateOne(
      { _id: person['فني ١'] },
      { $set: { 'employment.managerId': new Types.ObjectId(leaver) } },
    ).exec();
    const code = (await EmployeeModel.findById(person['المدير']).lean())?.code;

    // Only the head is asked about: the technician has a manager on the chart.
    const res = await act('المدير', 'exit', { ...leave, reports: { leaveVacant: true } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(data<EmployeeActionDto>(res).changes).toContainEqual({
      field: 'directReports',
      from: '1',
      to: 'vacant',
    });
    const file = await EmployeeModel.findById(person['فني ١']).lean();
    expect(file?.employment.managerId).toBeNull();
    const audit = await AuditLogModel.findOne({
      'entityRef.entityId': person['فني ١'],
      'changes.field': 'employment.managerId',
    }).lean();
    expect(audit?.changes).toEqual([
      expect.objectContaining({ field: 'employment.managerId', old: code, new: null }),
    ]);
    expect(await managersOf('فني ١')).toEqual(['الرئيس']);
  });

  it('is asked of a change of title off the chart too', async () => {
    // The head's title in a section it has no box in: off the chart, a manager by name.
    await EmployeeModel.updateOne(
      { _id: person['فني ١'] },
      { $set: { sectionId: new Types.ObjectId() } },
    ).exec();
    await EmployeeModel.updateOne(
      { _id: person['فني ٢'] },
      { $set: { 'employment.personalManagerId': new Types.ObjectId(person['فني ١']) } },
    ).exec();
    const res = await act('فني ١', 'employment', { type: 'promotion', jobTitleId: jobId.head });
    expect(errorCode(res), JSON.stringify(res.body)).toBe('REPORTS_DECISION_REQUIRED');
  });

  it('is read by whoever may record the exit, where they may record it', async () => {
    const moves = await rbacService.createRole(
      { name: { en: 'Moves', ar: 'حركات' }, permissionKeys: ['employee.manageActions'] },
      adminId,
    );
    // Moves in their own branch only, exits in the whole company.
    const officer = await withRole('lines-exits@ecms.local', ['employee.exit']);
    await rbacService.ensureAssignment(officer.userId, String(moves._id), 'branch');
    await UserModel.updateOne(
      { _id: officer.userId },
      { $set: { 'organization.branchId': new Types.ObjectId(alex) } },
    ).exec();
    const token = await login('lines-exits@ecms.local');
    const read = (name: Name, by: string) =>
      call('get', `/hr/reporting-lines/employees/${person[name]}/reports`, by);
    expect((await read('الرئيس', token)).status).toBe(200);
    const branchOnly = await withRole(
      'lines-moves@ecms.local',
      ['employee.manageActions'],
      'branch',
    );
    expect((await read('الرئيس', branchOnly.token)).status).toBe(200);
    expect((await read('فني ٣', branchOnly.token)).status).toBe(404);
  });

  it('is worked out again on the day a dated action applies', async () => {
    await mkEmployee('رئيس آخر', 'head', alex);
    await mkEmployee('رئيس آخر ٢', 'head', cairo);
    await EmployeeModel.updateOne(
      { _id: person['رئيس آخر ٢'] },
      { $set: { status: 'exited' } },
    ).exec();
    const inDays = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString();
    const scheduled = await act('الرئيس', 'exit', {
      ...leave,
      effectiveDate: inDays(3),
      reports: { toEmployeeId: person['رئيس آخر'] },
    });
    expect(scheduled.status, JSON.stringify(scheduled.body)).toBe(201);
    expect(data<EmployeeActionDto>(scheduled).status).toBe('scheduled');
    expect(await managersOf('فني ١')).toEqual(['الرئيس']);

    // The one named leaves before the day: the exit still applies, and the job is vacant.
    await EmployeeModel.updateOne(
      { _id: person['رئيس آخر'] },
      { $set: { status: 'exited' } },
    ).exec();
    expect(await employeeActionService.applyDueScheduled(new Date(inDays(4)))).toBe(1);
    expect(await profile('فني ١')).toMatchObject({ source: 'chart', gap: 'vacant' });
  });
});

describe('a job filled again', () => {
  const TECHS = ['فني ١', 'فني ٢', 'فني ٣'] as const;
  const returning = (name: Name, token = adminToken) =>
    call('get', `/hr/reporting-lines/employees/${person[name]}/returning`, token);
  const asked = async (name: Name): Promise<{ people: string[]; managers: string[] }> => {
    const res = await returning(name);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const { people, managers } = data<ReturningReportsDto>(res);
    return {
      people: people.map((entry) => entry.name),
      managers: managers.named.map((entry) => entry.name),
    };
  };
  const answer = (name: Name, back: unknown, token = adminToken) =>
    call('post', `/hr/reporting-lines/employees/${person[name]}/returning`, token).send({ back });
  const managerOf = async (name: Name): Promise<string[]> =>
    ((await profile(name))?.managers.named ?? []).map((manager) => manager.name);
  const NOBODY = { people: [], managers: [] };
  const AWAY = { people: [...TECHS], managers: ['المدير'] };

  /** The head leaves, their people go to the IT manager, and somebody else takes the job. */
  beforeEach(async () => {
    await NotificationModel.deleteMany({}).exec();
    expect((await setLine('tech', line(box.head))).status).toBe(200);
    expect((await setLine('head', line(box.manager))).status).toBe(200);
    const left = await act('الرئيس', 'exit', {
      type: 'resignation',
      eligibleForRehire: true,
      reports: { toEmployeeId: person['المدير'] },
    });
    expect(left.status, JSON.stringify(left.body)).toBe(201);
    for (const name of TECHS) expect(await managerOf(name)).toEqual(['المدير']);
  });
  /** «ترقية» of somebody from outside the box into the head's job. */
  const fill = async (branchId = cairo): Promise<void> => {
    await mkEmployee('رئيس آخر', 'manager', branchId, { section: true });
    const res = await act('رئيس آخر', 'employment', {
      type: 'promotion',
      jobTitleId: jobId.head,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
  };

  it('asks whether its people come back, of whoever holds it, and tells HR once', async () => {
    const told = () =>
      NotificationModel.find({
        'entityRef.entityId': person['رئيس آخر'],
        recipientUserId: new Types.ObjectId(adminId),
        templateKey: 'hr.employeeReportsMayReturn',
      }).lean();
    expect(await asked('المدير')).toEqual(NOBODY);
    await fill();
    expect(await asked('رئيس آخر')).toEqual(AWAY);
    await vi.waitFor(async () => expect(await told()).toHaveLength(1), { timeout: 5_000 });
    expect(JSON.stringify((await told())[0])).toContain(': 3');
    // Whatever happens next while the question stands says nothing new.
    await emit(HrEmployeeEvents.EmployeeRosterApplied, { actorId: adminId });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await told()).toHaveLength(1);
  });

  it('«نعم»: the chart answers for them again, and each has it in their trail', async () => {
    await fill();
    const res = await answer('رئيس آخر', true);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<{ count: number }>(res)).toEqual({ count: 3 });
    for (const name of TECHS) {
      expect(await profile(name)).toMatchObject({
        source: 'chart',
        managers: { named: [{ name: 'رئيس آخر' }] },
      });
    }
    expect(await asked('رئيس آخر')).toEqual(NOBODY);
    const trail = await AuditLogModel.findOne({
      'entityRef.entityId': person['فني ١'],
      'changes.field': 'employment.personalManagerId',
    })
      .sort({ _id: -1 })
      .lean();
    expect(trail?.changes[0]).toMatchObject({ new: null });
    // Answered already, by somebody else on the same page.
    expect(data<{ count: number }>(await answer('رئيس آخر', true))).toEqual({ count: 0 });
  });

  it('«لا»: they stay where they are, and nobody is asked again', async () => {
    await fill();
    expect(data<{ count: number }>(await answer('رئيس آخر', false))).toEqual({ count: 3 });
    expect(await asked('رئيس آخر')).toEqual(NOBODY);
    for (const name of TECHS) expect(await managerOf(name)).toEqual(['المدير']);
  });

  it('remembers the job through another hand-over, and forgets it with the line', async () => {
    // The one they were given to leaves too, and hands them on.
    await mkEmployee('رئيس آخر ٢', 'tech', alex);
    const next = await act('المدير', 'exit', {
      type: 'resignation',
      eligibleForRehire: true,
      reports: { toEmployeeId: person['رئيس آخر ٢'] },
    });
    expect(next.status, JSON.stringify(next.body)).toBe(201);
    // One is given a manager of their own meanwhile.
    const own = await act('فني ٢', 'employment', {
      type: 'managerChange',
      managerEmployeeId: person['رئيس آخر ٢'],
    });
    expect(own.status, JSON.stringify(own.body)).toBe(201);
    await fill();
    expect(await asked('رئيس آخر')).toEqual({
      people: ['فني ١', 'فني ٣'],
      managers: ['رئيس آخر ٢'],
    });
  });

  it('asks nobody in another branch, nor for people who followed their manager', async () => {
    await fill(alex);
    expect(await asked('رئيس آخر')).toEqual(NOBODY);
    // The new head moves up and takes the ones they have: that was the answer, for good.
    await mkEmployee('رئيس آخر ٢', 'tech', alex);
    const up = await act('رئيس آخر', 'employment', {
      type: 'promotion',
      jobTitleId: jobId.manager,
      reports: { follow: true },
    });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const again = await act('رئيس آخر ٢', 'employment', {
      type: 'promotion',
      jobTitleId: jobId.head,
    });
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(await asked('رئيس آخر ٢')).toEqual(NOBODY);
  });

  it('needs the personnel actions’ key, and refuses the one it would make a manager', async () => {
    await fill();
    expect((await returning('رئيس آخر', chartReaderToken)).status).toBe(403);
    expect((await answer('رئيس آخر', true, chartReaderToken)).status).toBe(403);
    expect((await answer('رئيس آخر', 'yes')).status).toBe(400);
    const newHead = await withRole('lines-new-head@ecms.local', ['employee.manageActions']);
    await EmployeeModel.updateOne(
      { _id: person['رئيس آخر'] },
      { $set: { userId: new Types.ObjectId(newHead.userId) } },
    ).exec();
    const own = await answer('رئيس آخر', true, newHead.token);
    expect(own.status).toBe(403);
    expect(errorCode(own)).toBe('REPORTING_SELF_APPOINTMENT');
    expect((await asked('رئيس آخر')).people).toHaveLength(3);
  });
});

describe('«تغيير المدير» and «تبعية خاصة»', () => {
  const change = async (
    name: Name,
    body: object,
    token = adminToken,
  ): Promise<request.Response> => {
    const read = await call('get', `/hr/employees/${person[name]}`, adminToken);
    return call('post', `/hr/employees/${person[name]}/actions/employment`, token).send({
      ...body,
      version: data<EmployeeDto>(read).version,
    });
  };
  const named = (name: Name | null) => ({
    type: 'managerChange',
    managerEmployeeId: name === null ? null : person[name],
  });

  beforeEach(async () => {
    expect((await setLine('tech', line(box.head))).status).toBe(200);
  });

  it('names one employee over the chart, account or not, and null goes back to it', async () => {
    const set = await change('فني ١', named('المدير'));
    expect(set.status, JSON.stringify(set.body)).toBe(201);
    expect(await profile('فني ١')).toMatchObject({
      source: 'personal',
      managers: { named: [{ name: 'المدير' }] },
    });
    expect((await change('فني ١', named(null))).status).toBe(201);
    expect(await profile('فني ١')).toMatchObject({
      source: 'chart',
      managers: { named: [{ name: 'الرئيس' }] },
    });
  });

  it('still reads a manager named by login, and keeps the file’s manager in step', async () => {
    const res = await change('فني ١', { type: 'managerChange', managerId: hrHeadUserId });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect((await profile('فني ١'))?.source).toBe('personal');
    const read = await call('get', `/hr/employees/${person['فني ١']}`, adminToken);
    expect(data<EmployeeDto>(read).employment.managerId).toBe(hrHeadUserId);
  });

  it('refuses a circle, oneself, and both names at once', async () => {
    expect((await change('الرئيس', named('فني ١'))).status).toBe(422);
    expect((await change('فني ١', named('فني ١'))).status).toBe(422);
    expect((await change('فني ١', { ...named('المدير'), managerId: hrHeadUserId })).status).toBe(
      422,
    );
    expect((await change('فني ١', { type: 'managerChange' })).status).toBe(422);
  });

  it('does not let whoever records it become the manager, by name or by going back', async () => {
    const officer = await withRole('lines-hr@ecms.local', [
      'employee.view',
      'employee.manageActions',
      KEY,
    ]);
    await mkEmployee('رئيس آخر', 'head', cairo, { userId: officer.userId });
    await EmployeeModel.updateOne({ _id: person['الرئيس'] }, { $set: { status: 'exited' } }).exec();
    // Named by a transfer, which names a login.
    const transfer = await change(
      'المدير',
      { type: 'transfer', jobTitleId: jobId.tech, managerId: officer.userId },
      officer.token,
    );
    expect(errorCode(transfer), JSON.stringify(transfer.body)).toBe('REPORTING_SELF_APPOINTMENT');
    // Somebody else took this technician from them: ending that is not theirs to do.
    expect((await change('فني ١', named('المدير'))).status).toBe(201);
    expect(errorCode(await change('فني ١', named(null), officer.token))).toBe(
      'REPORTING_SELF_APPOINTMENT',
    );
    const clear = `/hr/reporting-lines/${box.tech}/clear-personal`;
    expect(errorCode(await call('post', clear, officer.token))).toBe('REPORTING_SELF_APPOINTMENT');
    expect((await profile('فني ١'))?.source).toBe('personal');
    expect((await change('فني ١', named(null))).status).toBe(201);
  });

  it('ends when the employee moves, by an action or by the roster', async () => {
    await change('فني ١', named('المدير'));
    const moved = await change('فني ١', { type: 'promotion', jobTitleId: jobId.head });
    expect(moved.status, JSON.stringify(moved.body)).toBe(201);
    expect((await profile('فني ١'))?.source).not.toBe('personal');

    await change('فني ٢', named('المدير'));
    await applyImportedUpdate(person['فني ٢'], { 'personal.fullNameAr': 'فني ٢' }, adminId);
    expect((await profile('فني ٢'))?.source).toBe('personal');
    await applyImportedUpdate(
      person['فني ٢'],
      { 'employment.jobTitleId': new Types.ObjectId(jobId.head) },
      adminId,
    );
    expect((await profile('فني ٢'))?.source).not.toBe('personal');

    // A file naming somebody else keeps them, and the trail says which line ended.
    const roster = { 'employment.jobTitleId': new Types.ObjectId(jobId.head) };
    await change('فني ٣', named('المدير'));
    await EmployeeModel.updateOne(
      { _id: person['فني ٣'] },
      { $set: { 'employment.managerId': new Types.ObjectId(hrHeadUserId) } },
    ).exec();
    await applyImportedUpdate(person['فني ٣'], roster, adminId);
    const kept = await EmployeeModel.findById(person['فني ٣']).lean();
    expect(kept?.employment).toMatchObject({ personalManagerId: null });
    expect(String(kept?.employment.managerId)).toBe(hrHeadUserId);
    const audit = await AuditLogModel.findOne({
      'entityRef.entityId': person['فني ٣'],
      'changes.new': 'workforce-import',
    }).lean();
    expect(audit?.changes.map((entry) => entry.field)).toEqual([
      'source',
      'employment.personalManagerId',
    ]);
  });

  it('is counted in the preview, and the people of a box go back to the chart together', async () => {
    await change('فني ١', named('المدير'));
    await change('فني ٢', named('المدير'));
    const before = data<ReportingPreviewDto>(await preview('tech', line(box.head, { basedOn: 1 })));
    expect(before).toMatchObject({ employeeCount: 3, personalCount: 2 });
    const res = await call('post', `/hr/reporting-lines/${box.tech}/clear-personal`, adminToken);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<ClearPersonalLinesDto>(res)).toEqual({ cleared: 2 });
    expect((await profile('فني ١'))?.source).toBe('chart');
    expect(
      (await call('post', `/hr/reporting-lines/${box.tech}/clear-personal`, chartReaderToken))
        .status,
    ).toBe(403);
  });
});

describe('requests while the lines are in use', () => {
  const use = (value: boolean): Promise<unknown> =>
    settingsService.set(adminCtx, {
      key: HrReportingSettingKeys.LinesActive,
      scope: 'organization',
      value,
    });
  /** The technician asks for a leave that is the manager's to approve and off every balance. */
  let techLogin: { userId: string; token: string };
  let managerLogin: { userId: string; token: string };
  let asksFor: string;

  beforeAll(async () => {
    techLogin = await withRole('lines-tech@ecms.local', ['leave.request']);
    managerLogin = await withRole('lines-manager@ecms.local', []);
    // An exit recorded above closed the head's account, as an exit does.
    await UserModel.updateOne({ _id: hrHeadUserId }, { $set: { status: 'active' } }).exec();
    hrHeadToken = await login('lines-head@ecms.local');
    const types = data<LeaveTypeDto[]>(await call('get', '/hr/leave-types', adminToken));
    asksFor = types.find((type) => type.code === 'EXAMS')?.id ?? '';
    expect(asksFor, types.map((type) => type.code).join()).not.toBe('');
  });

  beforeEach(async () => {
    await Promise.all([
      LeaveRequestModel.collection.deleteMany({}),
      AttendanceRegularizationModel.collection.deleteMany({}),
    ]);
    for (const [name, { userId }] of [
      ['فني ١', techLogin],
      ['المدير', managerLogin],
    ] as const) {
      await EmployeeModel.updateOne(
        { _id: person[name] },
        { $set: { userId: new Types.ObjectId(userId) } },
      ).exec();
      await UserModel.updateOne(
        { _id: userId },
        { $set: { employeeId: new Types.ObjectId(person[name]) } },
      ).exec();
    }
    expect((await setLine('tech', line(box.head))).status).toBe(200);
    expect((await setLine('head', line(box.manager))).status).toBe(200);
    await use(true);
  });
  afterEach(async () => {
    await use(false);
  });

  const inDays = (days: number): string =>
    new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const ask = async (): Promise<LeaveRequestDto> => {
    const res = await call('post', '/hr/leave-requests', techLogin.token).send({
      typeId: asksFor,
      startDate: inDays(40),
      endDate: inDays(44),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return data<LeaveRequestDto>(res);
  };
  const waiting = async (token: string): Promise<string[]> =>
    data<LeaveRequestDto[]>(await call('get', '/hr/leave-requests/pending-approvals', token)).map(
      (entry) => entry.id,
    );
  const suspend = (name: Name): Promise<unknown> =>
    EmployeeModel.updateOne({ _id: person[name] }, { $set: { status: 'suspended' } }).exec();

  it('sends a leave to the manager on the chart, who decides it and nobody else does', async () => {
    const asked = await ask();
    expect(asked.status).toBe('pendingManager');
    expect(await waiting(hrHeadToken)).toEqual([asked.id]);
    expect(await waiting(managerLogin.token)).toEqual([]);

    const approve = (token: string): Promise<request.Response> =>
      call('post', `/hr/leave-requests/${asked.id}/approve`, token).send({
        version: asked.version,
      });
    expect((await approve(managerLogin.token)).status).toBe(403);
    const approved = await approve(hrHeadToken);
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
  });

  it('passes it up a level when the manager cannot act, and to HR when nobody above can', async () => {
    await suspend('الرئيس');
    const up = await ask();
    expect(up.status).toBe('pendingManager');
    expect(await waiting(managerLogin.token)).toEqual([up.id]);
    expect(await profile('فني ١')).toMatchObject({
      managers: { named: [{ name: 'الرئيس' }] },
      handledBy: { count: 1, named: [{ name: 'المدير' }] },
    });

    await LeaveRequestModel.collection.deleteMany({});
    await suspend('المدير');
    expect((await ask()).status).toBe('pendingHr');
    expect((await profile('فني ١'))?.handledBy).toEqual({ count: 0, named: [] });
  });

  it('is either’s to decide when two hold the job above, and both are told', async () => {
    const other = await withRole('lines-second-head@ecms.local', []);
    await mkEmployee('رئيس آخر', 'head', cairo, { userId: other.userId });
    const asked = await ask();
    expect(await waiting(hrHeadToken)).toEqual([asked.id]);
    expect(await waiting(other.token)).toEqual([asked.id]);
    const told = await NotificationModel.find({ 'entityRef.entityId': asked.id }).lean();
    expect([...new Set(told.map((entry) => String(entry.recipientUserId)))].sort()).toEqual(
      [hrHeadUserId, other.userId].sort(),
    );
    const approved = await call('post', `/hr/leave-requests/${asked.id}/approve`, other.token).send(
      {
        version: asked.version,
      },
    );
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(await waiting(hrHeadToken)).toEqual([]);
  });

  it('is either’s to decide when the job answers to two jobs, and goes up only from both', async () => {
    expect((await setLine('tech', line([box.head, box.manager], { basedOn: 1 }))).status).toBe(200);
    const asked = await ask();
    expect(asked.status).toBe('pendingManager');
    expect(await waiting(hrHeadToken)).toEqual([asked.id]);
    expect(await waiting(managerLogin.token)).toEqual([asked.id]);
    // One of them away: the other still has it, and nobody else is asked.
    await suspend('الرئيس');
    expect(await waiting(managerLogin.token)).toEqual([asked.id]);
    const approved = await call(
      'post',
      `/hr/leave-requests/${asked.id}/approve`,
      managerLogin.token,
    ).send({ version: asked.version });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);

    await LeaveRequestModel.collection.deleteMany({});
    await suspend('المدير');
    expect((await ask()).status).toBe('pendingHr');
  });

  it('asks who manages them NOW, not who did when it was filed', async () => {
    const asked = await ask();
    expect((await setLine('tech', line(box.manager, { basedOn: 1 }))).status).toBe(200);
    expect(await waiting(hrHeadToken)).toEqual([]);
    expect(await waiting(managerLogin.token)).toEqual([asked.id]);
  });

  it('sends a punch correction the same way', async () => {
    const { _id } = await AttendanceRegularizationModel.create({
      employeeId: new Types.ObjectId(person['فني ١']),
      workDate: new Date(`${inDays(-1)}T00:00:00.000Z`),
      proposedInAt: new Date(`${inDays(-1)}T06:00:00.000Z`),
      proposedOutAt: new Date(`${inDays(-1)}T14:00:00.000Z`),
      reason: 'نسيت البصمة',
      status: 'pendingManager',
      direct: false,
      branchId: new Types.ObjectId(cairo),
      clientRequestId: null,
      createdBy: new Types.ObjectId(techLogin.userId),
      updatedBy: new Types.ObjectId(techLogin.userId),
    });
    const queue = async (token: string): Promise<string[]> =>
      data<{ id: string }[]>(
        await call('get', '/hr/attendance/regularizations/pending-decisions', token),
      ).map((entry) => entry.id);
    expect(await queue(hrHeadToken)).toEqual([String(_id)]);
    expect(await queue(managerLogin.token)).toEqual([]);

    // HR was not told while it was the manager's: it is told once the manager has approved.
    const toldHr = () =>
      NotificationModel.countDocuments({
        'entityRef.entityId': String(_id),
        recipientUserId: new Types.ObjectId(adminId),
        templateKey: 'hr.attendance.regularizationSubmitted',
      }).exec();
    expect(await toldHr()).toBe(0);
    const decided = await call(
      'post',
      `/hr/attendance/regularizations/${String(_id)}/decide`,
      hrHeadToken,
    ).send({ verdict: 'approve', version: 0 });
    expect(decided.status, JSON.stringify(decided.body)).toBe(200);
    expect(data<{ status: string }>(decided).status).toBe('pendingHr');
    expect(await toldHr()).toBe(1);
  });

  it('says nothing to a manager about HR’s own correction of a day', async () => {
    const res = await call('post', '/hr/attendance/regularizations', adminToken).send({
      employeeId: person['فني ١'],
      workDate: inDays(-1),
      proposedInAt: `${inDays(-1)}T06:00:00.000Z`,
      proposedOutAt: `${inDays(-1)}T14:00:00.000Z`,
      reason: 'تعطل الجهاز',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const { id, status } = data<{ id: string; status: string }>(res);
    expect(status).toBe('approved');
    const told = await NotificationModel.find({ 'entityRef.entityId': id }).lean();
    expect(told.map((entry) => entry.templateKey)).toEqual(['hr.attendance.regularizationDecided']);
  });

  it('leaves outside people out: they manage nobody and answer to nobody', async () => {
    await mkEmployee('رئيس آخر', 'head', alex);
    await EmployeeModel.updateOne(
      { _id: person['رئيس آخر'] },
      { $set: { origin: 'external' } },
    ).exec();
    expect(await profile('فني ٣')).toMatchObject({ managers: { named: [{ name: 'الرئيس' }] } });
    expect(await profile('رئيس آخر')).toBeNull();
  });

  it('asks HR to act on a probation that ends, and only tells the manager', async () => {
    await EmployeeModel.updateOne(
      { _id: person['فني ١'] },
      {
        $set: {
          status: 'probation',
          probation: {
            startDate: new Date(`${inDays(-80)}T00:00:00.000Z`),
            endDate: new Date(`${inDays(3)}T00:00:00.000Z`),
            extendedTo: null,
            confirmedAt: null,
            confirmedBy: null,
          },
        },
      },
    ).exec();
    // The task looks every morning, and says it once.
    expect(await employeeService.remindEndingProbations()).toBe(1);
    expect(await employeeService.remindEndingProbations()).toBe(1);
    const told = await NotificationModel.find({
      'entityRef.entityId': person['فني ١'],
      templateKey: /^hr\.employeeProbationEnding/,
    }).lean();
    const sent = told.map((entry) => [
      String(entry.recipientUserId),
      entry.templateKey,
      entry.entityRef.entityType,
    ]);
    expect(sent.filter(([userId]) => userId === adminId)).toEqual([
      [adminId, 'hr.employeeProbationEnding', 'employee'],
    ]);
    expect(told[0]?.body.ar).toContain(` ${inDays(3)}`);
    expect(told[0]?.body.ar).not.toContain('T00:00');
    expect(sent.filter(([userId]) => userId === hrHeadUserId)).toEqual([
      // The employee's own page would refuse them.
      [hrHeadUserId, 'hr.employeeProbationEndingForManager', 'employeeNews'],
    ]);
  });

  it('lists the people under a manager by the chart, on every screen that asks', async () => {
    const listed = await call(
      'get',
      `/hr/employees?managerId=${hrHeadUserId}&employed=true`,
      adminToken,
    );
    expect(
      data<EmployeeDto[]>(listed)
        .map((employee) => employee.id)
        .sort(),
    ).toEqual([person['فني ١'], person['فني ٢'], person['فني ٣']].sort());
    const under = await call('get', `/hr/employees/${person['الرئيس']}/subordinates`, adminToken);
    expect(data<EmployeeDto[]>(under)).toHaveLength(3);
    const audience = await call('post', '/hr/announcements/preview', adminToken).send({
      audience: { kind: 'filter', filter: { managerIds: [hrHeadUserId] } },
    });
    expect(audience.status, JSON.stringify(audience.body)).toBe(200);
    expect(data<{ matched: number }>(audience).matched).toBe(3);
  });

  it('tells the manager a rule names, and gives a review to an employee', async () => {
    const told = await resolveUserIds(
      { kind: 'subject', path: 'employeeId', includeManager: true },
      { employeeId: person['فني ١'] },
    );
    expect(told.sort()).toEqual([techLogin.userId, hrHeadUserId].sort());

    const cycle = {
      _id: new Types.ObjectId(),
      name: { ar: 'دورة', en: 'Round' },
      scopeKind: 'everyone',
      scopeBranchIds: [],
      scopeDepartmentIds: [],
    } as unknown as PerformanceCycleDoc;
    const opened = await materializeReviews(cycle, adminId);
    // The manager at the top has nobody above, and the department names no manager.
    expect(opened).toMatchObject({ matched: 5, unassigned: 1 });
    const review = await PerformanceReviewModel.findOne({
      cycleId: cycle._id,
      employeeId: new Types.ObjectId(person['فني ١']),
    }).lean();
    expect(String(review?.evaluatorId)).toBe(person['الرئيس']);
    expect(review?.evaluatorName).toBe('الرئيس');
  });

  it('goes by the file alone while the lines are not in use, as it always did', async () => {
    await use(false);
    expect((await profile('فني ١'))?.handledBy).toBeNull();
    expect(
      data<ReportingStateDto>(await call('get', '/hr/reporting-lines/state', adminToken)).active,
    ).toBe(false);
    // The chart names a manager; the file names nobody.
    expect((await ask()).status).toBe('pendingHr');

    await LeaveRequestModel.collection.deleteMany({});
    await EmployeeModel.updateOne(
      { _id: person['فني ١'] },
      { $set: { 'employment.managerId': new Types.ObjectId(managerLogin.userId) } },
    ).exec();
    // A suspended manager still receives, as before.
    await suspend('المدير');
    const asked = await ask();
    expect(asked.status).toBe('pendingManager');
    expect(await waiting(managerLogin.token)).toEqual([asked.id]);
    expect(await waiting(hrHeadToken)).toEqual([]);
  });

  describe('on the absences page', () => {
    const DAYS = '/hr/attendance/status-officers';
    /** The people whose unsettled days a login's page lists, by name; a refusal is nobody. */
    const settles = async (token: string): Promise<Name[]> => {
      const res = await call('get', `${DAYS}/my-days?pageSize=100`, token);
      if (res.status === 403) return [];
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const names = data<StatusOfficerDayDto[]>(res).map((day) => day.employeeName as Name);
      return [...new Set(names)].sort();
    };
    /** A day of theirs an answer takes effect on at once. */
    const recentDay = async (token: string, name: Name): Promise<StatusOfficerDayDto> => {
      const days = data<StatusOfficerDayDto[]>(
        await call('get', `${DAYS}/my-days?pageSize=100`, token),
      );
      const day = days.find((row) => row.employeeId === person[name] && !row.landsPendingHr);
      if (day === undefined) throw new Error(`no recent day of ${name}`);
      return day;
    };
    const record = (token: string, name: Name, workDate: string, body: object) =>
      call('post', `${DAYS}/decisions`, token).send({
        employeeId: person[name],
        workDate,
        reason: 'لم يسجل بصمته',
        ...body,
      });
    const holdsPageKey = async (userId: string): Promise<boolean> => {
      const role = await RoleModel.findOne({ key: STATUS_OFFICER_ROLE.key }).lean().orFail();
      return (
        (await RoleAssignmentModel.exists({
          userId: new Types.ObjectId(userId),
          roleId: role._id,
          isDeleted: false,
        })) !== null
      );
    };
    /** A change is followed by an event, delivered a moment after it. */
    const keyBecomes = (userId: string, held: boolean): Promise<void> =>
      vi.waitFor(async () => expect(await holdsPageKey(userId)).toBe(held), { timeout: 5_000 });
    const comesToSettle = (token: string, names: Name[]): Promise<void> =>
      vi.waitFor(async () => expect(await settles(token)).toEqual(names), { timeout: 5_000 });
    const newGroup = async (body: object): Promise<void> => {
      const res = await call('post', `${DAYS}/groups`, adminToken).send({
        name: 'استثناء',
        filter: {},
        includeEmployeeIds: [person['فني ١']],
        ...body,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
    };

    beforeEach(async () => {
      await StatusOfficerGroupModel.deleteMany({}).exec();
      await syncOfficerGrants();
    });
    afterAll(async () => {
      await StatusOfficerGroupModel.deleteMany({}).exec();
    });

    it('gives a manager the days of the people under them, and nobody else’s', async () => {
      expect(await settles(hrHeadToken)).toEqual(['فني ١', 'فني ٢', 'فني ٣']);
      expect(await settles(managerLogin.token)).toEqual(['الرئيس']);
      const { date } = await recentDay(hrHeadToken, 'فني ١');
      const byOther = await record(managerLogin.token, 'فني ١', date, { outcome: 'absent' });
      expect(errorCode(byOther)).toBe('STATUS_OFFICER_NOT_COVERED');
      const own = await record(hrHeadToken, 'الرئيس', date, { outcome: 'absent' });
      expect(errorCode(own)).toBe('STATUS_OFFICER_OWN_DAY');
      const res = await record(hrHeadToken, 'فني ١', date, { outcome: 'absent' });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const again = await record(hrHeadToken, 'فني ١', date, { outcome: 'rest' });
      expect(errorCode(again)).toBe('STATUS_OFFICER_DAY_SETTLED');
    });

    it('goes up a level while the manager cannot act', async () => {
      await suspend('الرئيس');
      expect(await settles(managerLogin.token)).toEqual(['الرئيس', 'فني ١', 'فني ٢', 'فني ٣']);
      expect(await settles(hrHeadToken)).toEqual([]);
    });

    it('starts and stops with the lines, under the chart’s own key', async () => {
      const put = (active: unknown, token: string) =>
        call('put', '/hr/reporting-lines/state', token).send({ active });
      expect((await put(false, chartReaderToken)).status).toBe(403);
      expect((await put(false, branchHolderToken)).status).toBe(403);
      expect((await put('yes', hrHeadToken)).status).toBe(400);
      expect(await holdsPageKey(hrHeadUserId)).toBe(true);

      const stopped = await put(false, hrHeadToken);
      expect(stopped.status, JSON.stringify(stopped.body)).toBe(200);
      expect(data<ReportingStateDto>(stopped)).toMatchObject({ active: false });
      await keyBecomes(hrHeadUserId, false);
      await keyBecomes(managerLogin.userId, false);
      expect(await settles(hrHeadToken)).toEqual([]);

      // Whoever holds the chart's key and no settings key starts it again.
      const started = await put(true, hrHeadToken);
      expect(started.status, JSON.stringify(started.body)).toBe(200);
      expect(data<ReportingStateDto>(started)).toMatchObject({ active: true });
      await comesToSettle(hrHeadToken, ['فني ١', 'فني ٢', 'فني ٣']);
    });

    it('gives the page to whoever comes to manage somebody, and takes it from whoever stops', async () => {
      expect(await holdsPageKey(techLogin.userId)).toBe(false);
      // One line on the chart: the technicians answer to the IT manager, and the head to nobody.
      expect((await setLine('tech', line(box.manager, { basedOn: 1 }))).status).toBe(200);
      await keyBecomes(hrHeadUserId, false);
      expect((await setLine('tech', line(box.head, { basedOn: 2 }))).status).toBe(200);
      await keyBecomes(hrHeadUserId, true);
      // A technician promoted to the head's job.
      const promoted = await act('فني ١', 'employment', {
        type: 'promotion',
        jobTitleId: jobId.head,
      });
      expect(promoted.status, JSON.stringify(promoted.body)).toBe(201);
      await comesToSettle(techLogin.token, ['فني ٢', 'فني ٣']);
    });

    it('follows a roster, which moves people with no action of their own', async () => {
      const roster = { 'employment.jobTitleId': new Types.ObjectId(jobId.head) };
      await applyImportedUpdate(person['فني ١'], roster, adminId);
      expect(await holdsPageKey(techLogin.userId)).toBe(false);
      await emit(HrEmployeeEvents.EmployeeRosterApplied, { actorId: adminId });
      await keyBecomes(techLogin.userId, true);
    });

    it('follows people given back to the chart, by their box or to the job they left', async () => {
      const toManager = { type: 'managerChange', managerEmployeeId: person['المدير'] };
      for (const name of ['فني ١', 'فني ٢', 'فني ٣'] as const) {
        expect((await act(name, 'employment', toManager)).status).toBe(201);
      }
      await keyBecomes(hrHeadUserId, false);
      const back = await call('post', `/hr/reporting-lines/${box.tech}/clear-personal`, adminToken);
      expect(data<ClearPersonalLinesDto>(back)).toEqual({ cleared: 3 });
      await comesToSettle(hrHeadToken, ['فني ١', 'فني ٢', 'فني ٣']);

      // The head moves up and leaves them to the IT manager; a technician takes the job.
      const up = await act('الرئيس', 'employment', {
        type: 'promotion',
        jobTitleId: jobId.manager,
        reports: { toEmployeeId: person['المدير'] },
      });
      expect(up.status, JSON.stringify(up.body)).toBe(201);
      await act('فني ١', 'employment', { type: 'promotion', jobTitleId: jobId.head });
      expect(await settles(techLogin.token)).toEqual([]);
      const yes = await call(
        'post',
        `/hr/reporting-lines/employees/${person['فني ١']}/returning`,
        adminToken,
      ).send({ back: true });
      expect(data<{ count: number }>(yes)).toEqual({ count: 2 });
      await comesToSettle(techLogin.token, ['فني ٢', 'فني ٣']);
    });

    it('leaves a member to the group that covers them, unless it has nobody to act', async () => {
      await newGroup({ officerJobTitleIds: [jobId.manager] });
      expect(await settles(managerLogin.token)).toEqual(['الرئيس', 'فني ١']);
      expect(await settles(hrHeadToken)).toEqual(['فني ٢', 'فني ٣']);
      // The one the group names cannot act: the chart answers again, for the member too.
      await suspend('المدير');
      expect(await settles(hrHeadToken)).toEqual(['فني ١', 'فني ٢', 'فني ٣']);
    });

    describe('«إجازة»', () => {
      const YEAR = leaveYearOf(cairoToday());
      let regular: string;

      beforeEach(async () => {
        const types = data<LeaveTypeDto[]>(await call('get', '/hr/leave-types', adminToken));
        const idOf = (code: string): string => types.find((type) => type.code === code)?.id ?? '';
        regular = idOf('REGULAR');
        // The direct window may reach into the leave year before this one.
        for (const year of [YEAR - 1, YEAR]) {
          const res = await call(
            'post',
            `/hr/employees/${person['فني ١']}/leave-balances/adjust`,
            adminToken,
          ).send({ typeId: idOf('ANNUAL'), year, days: 10, reason: 'رصيد للاختبار' });
          expect(res.status, JSON.stringify(res.body)).toBe(200);
        }
      });
      const recordLeave = async (
        token: string,
      ): Promise<{ day: StatusOfficerDayDto; result: StatusOfficerLeaveResultDto }> => {
        const day = await recentDay(token, 'فني ١');
        const offered = await call(
          'get',
          `${DAYS}/my-days/${person['فني ١']}/leave-types?date=${day.date}`,
          token,
        );
        expect(data<StatusOfficerLeaveTypeDto[]>(offered).map((type) => type.id)).toContain(
          regular,
        );
        const res = await record(token, 'فني ١', day.date, {
          outcome: 'leave',
          leaveTypeId: regular,
        });
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        return { day, result: data<StatusOfficerLeaveResultDto>(res) };
      };
      const leaveById = async (id: string): Promise<LeaveRequestDto> =>
        data<LeaveRequestDto>(await call('get', `/hr/leave-requests/${id}`, adminToken));
      const listed = async (token: string, date: string): Promise<boolean> =>
        data<StatusOfficerDayDto[]>(await call('get', `${DAYS}/my-days?pageSize=100`, token)).some(
          (row) => row.employeeId === person['فني ١'] && row.date === date,
        );

      it('recorded by the manager waits for HR, who approves it', async () => {
        const { day, result } = await recordLeave(hrHeadToken);
        expect(day.leaveNeedsHr).toBe(true);
        expect(result.awaitsHr).toBe(true);
        const asked = await leaveById(result.leaveRequestId);
        expect(asked).toMatchObject({ status: 'pendingHr', recordedBy: 'manager' });
        expect(asked.approvals).toEqual([
          expect.objectContaining({ step: 'manager', decision: 'approved' }),
        ]);
        // Out of the manager's page while it waits, and on HR's list.
        expect(await listed(hrHeadToken, day.date)).toBe(false);
        expect(await waiting(adminToken)).toEqual([asked.id]);
        const told = await NotificationModel.find({ 'entityRef.entityId': asked.id }).lean();
        expect(told.map((entry) => String(entry.recipientUserId))).toContain(adminId);

        const approved = await call(
          'post',
          `/hr/leave-requests/${asked.id}/approve`,
          adminToken,
        ).send({ version: asked.version });
        expect(approved.status, JSON.stringify(approved.body)).toBe(200);
        expect((await leaveById(asked.id)).approvals.map((step) => step.step)).toEqual([
          'manager',
          'hr',
        ]);
        expect(await listed(hrHeadToken, day.date)).toBe(false);
      });

      it('comes back to the manager’s page when HR refuses it', async () => {
        const { day, result } = await recordLeave(hrHeadToken);
        const asked = await leaveById(result.leaveRequestId);
        const refused = await call(
          'post',
          `/hr/leave-requests/${asked.id}/reject`,
          adminToken,
        ).send({ version: asked.version, comment: 'بدون طلب' });
        expect(refused.status, JSON.stringify(refused.body)).toBe(200);
        expect(await listed(hrHeadToken, day.date)).toBe(true);
      });

      it('recorded by a group’s officer is final, as it was', async () => {
        await newGroup({ officerJobTitleIds: [jobId.manager] });
        const { day, result } = await recordLeave(managerLogin.token);
        expect(day.leaveNeedsHr).toBe(false);
        expect(result.awaitsHr).toBe(false);
        expect(await leaveById(result.leaveRequestId)).toMatchObject({
          recordedBy: 'statusOfficer',
          approvals: [expect.objectContaining({ step: 'officer' })],
        });
        expect(await waiting(adminToken)).toEqual([]);
      });
    });

    it('hands a member’s leave requests to the group only when it covers leave', async () => {
      await newGroup({ officerJobTitleIds: [jobId.manager] });
      const before = await ask();
      expect(await waiting(hrHeadToken)).toEqual([before.id]);
      expect(await waiting(managerLogin.token)).toEqual([]);

      await LeaveRequestModel.collection.deleteMany({});
      await StatusOfficerGroupModel.deleteMany({}).exec();
      await newGroup({ officerJobTitleIds: [jobId.manager], coversLeave: true });
      const asked = await ask();
      expect(asked.status).toBe('pendingManager');
      expect(await waiting(managerLogin.token)).toEqual([asked.id]);
      expect(await waiting(hrHeadToken)).toEqual([]);
      const told = await NotificationModel.find({ 'entityRef.entityId': asked.id }).lean();
      expect([...new Set(told.map((entry) => String(entry.recipientUserId)))]).toEqual([
        managerLogin.userId,
      ]);
      const approve = (token: string) =>
        call('post', `/hr/leave-requests/${asked.id}/approve`, token).send({
          version: asked.version,
        });
      expect((await approve(hrHeadToken)).status).toBe(403);
      const approved = await approve(managerLogin.token);
      expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    });

    it('takes a request HR hands over, though it was filed before the group (leave design §18)', async () => {
      const filed = await ask();
      // As it stands when nobody decided for the employee on the day they filed it.
      await LeaveRequestModel.updateOne(
        { _id: filed.id },
        { $set: { status: 'pendingHr' } },
      ).exec();
      await newGroup({ officerJobTitleIds: [jobId.manager], coversLeave: true });
      expect(await waiting(managerLogin.token)).toEqual([]);

      const read = await call('get', `/hr/leave-requests/${filed.id}`, adminToken);
      const names = (read.body.data as LeaveRequestDto).viewer?.handsTo;
      expect(names).toHaveLength(1);
      const handed = await call(
        'post',
        `/hr/leave-requests/${filed.id}/hand-to-manager`,
        adminToken,
      ).send({ version: filed.version });
      expect(handed.status, JSON.stringify(handed.body)).toBe(200);
      expect(handed.body.data).toMatchObject({ status: 'pendingManager' });
      // To the group's officer, who stands in for the manager the lines name.
      expect(await waiting(managerLogin.token)).toEqual([filed.id]);
      expect(await waiting(hrHeadToken)).toEqual([]);
    });
  });
});

describe('the one-time grant', () => {
  it('gives the key to every role that names the status officers, once', async () => {
    const role = async (en: string, permissionKeys: string[]): Promise<string> =>
      String(
        (await rbacService.createRole({ name: { en, ar: `دور ${en}` }, permissionKeys }, adminId))
          ._id,
      );
    const officers = await role('Officers', ['attendance.manageStatusOfficers']);
    const arranger = await role('Arranger', ['jobTitle.edit']);
    const keysOf = async (id: string): Promise<string[]> =>
      [...((await RoleModel.findById(id).lean<RoleDoc>().exec())?.permissionKeys ?? [])].sort();

    const run = await copyHrReportingLineGrants();
    expect(run).toMatchObject({ status: 'done', roles: [{ id: officers, added: [KEY] }] });
    expect(await keysOf(officers)).toEqual(['attendance.manageStatusOfficers', KEY]);
    expect(await keysOf(arranger)).toEqual(['jobTitle.edit']);
    expect(await HrGoLiveRunModel.countDocuments({ key: HR_REPORTING_LINE_GRANTS_MARK })).toBe(1);

    // A key an administrator removes afterwards stays removed.
    await RoleModel.updateOne({ _id: officers }, { $pull: { permissionKeys: KEY } }).exec();
    expect(await copyHrReportingLineGrants()).toEqual({ status: 'alreadyDone' });
    expect(await keysOf(officers)).toEqual(['attendance.manageStatusOfficers']);
  });
});
