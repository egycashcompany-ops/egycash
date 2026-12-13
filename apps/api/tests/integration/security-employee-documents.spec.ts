// SEC-4 — «مستندات الموظف» read and filed through the platform seam (design §2.2, owner's D2).
//
// The unit-level pieces are small; what is worth a running process is the SEAM, and this file is
// the only test that exercises it the way the product does: two modules in one process, over real
// HTTP and a real database, with HR's boot-time registration and no fake anywhere. It is the only
// test that fails if that registration is ever dropped — and dropping it would leave the
// attachments screen answering «this deployment has no hiring documents» for everybody.
//
// What is asserted, in the order it would break:
//
//   · THE PAPERS ARE HR'S. A document filed from the SECURITY route is readable on HR's own
//     endpoint, as the same row with the same file version. There is no second store (D2), and
//     the only way to be sure of that is to read both doors onto one;
//   · THE SCREEN ANSWERS «ما الناقص». A row exists for every type the job collects, filed or
//     not — including for somebody HR has opened no set for at all, which is most of the
//     workforce;
//   · HR'S INVARIANTS SURVIVE THE CROSSING, with their statuses intact: a filled slot is a 409, a
//     set HR has closed is a 422, an unknown type key is a 400. A seam that flattened another
//     module's refusals into a 500 would be the failure worth fearing;
//   · THE BRANCH IS THIS MODULE'S OWN RULE. A clerk whose grant does not reach the branch HR
//     places the person in is refused — on the read as well as the write.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { type SecurityEmployeeDocumentsDto } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { getEmployeeDocuments, hasEmployeeDocumentsProvider } from '../../src/platform/directory';
import { branchService, departmentService } from '../../src/platform/organization';
import {
  EmployeeModel,
  type EmployeeDoc,
} from '../../src/modules/hr/employee-management/employees/employee.model';
import { hiringDocumentTypeService } from '../../src/modules/hr/recruitment/hiring-documents';
import { authService } from '../../src/platform/auth';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';

const PASSWORD = 'Str0ng#Pass!';
const ACTOR = new Types.ObjectId().toString();

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
/** A clerk whose security grants reach the WHOLE company. */
let token: string;
/** The same grants, but only over the other branch — the refusal case. */
let elsewhereToken: string;
let BRANCH = new Types.ObjectId();
let OTHER = new Types.ObjectId();
let DEPARTMENT = new Types.ObjectId();

/** Two guards in the same branch: one HR has a set for, one HR has never opened one for. */
const FILED = new Types.ObjectId();
const FRESH = new Types.ObjectId();

const PDF = Buffer.from('%PDF-1.4\nsecurity test\n%%EOF\n');

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const auth = (bearer = token): [string, string] => ['Authorization', `Bearer ${bearer}`];

const employee = (id: Types.ObjectId, number: string, nameAr: string, branch: Types.ObjectId) => ({
  _id: id,
  employeeNumber: number,
  code: `01000${number}`,
  status: 'active',
  personal: {
    fullNameAr: nameAr,
    searchName: nameAr,
    nationality: 'Egyptian',
    nationalId: `2900314123457${number.slice(-1)}`,
    contact: { primaryPhone: '01000000000', email: null },
  },
  employment: {
    jobTitleId: new Types.ObjectId(),
    departmentId: DEPARTMENT,
    sectionId: null,
    branchId: branch,
    startDate: new Date('2024-01-01T00:00:00.000Z'),
    salary: null,
    employmentType: 'fullTime',
    probationMonths: 3,
  },
  officer: null,
  branchId: branch,
  departmentId: DEPARTMENT,
  sectionId: null,
  userId: null,
  exit: null,
  hiredAt: new Date('2024-01-01T00:00:00.000Z'),
  employmentPeriods: [
    { hiredAt: new Date('2024-01-01T00:00:00.000Z'), exitedAt: null, exitType: null },
  ],
});

const papersOf = async (employeeId: Types.ObjectId, bearer = token): Promise<request.Response> =>
  request(app)
    .get(`/api/v1/security/employee-documents/${employeeId.toString()}`)
    .set(...auth(bearer));

const file = (employeeId: Types.ObjectId, typeKey: string, bearer = token): request.Test =>
  request(app)
    .post(`/api/v1/security/employee-documents/${employeeId.toString()}`)
    .set(...auth(bearer))
    .field('typeKey', typeKey)
    .attach('file', PDF, { filename: `${typeKey}.pdf`, contentType: 'application/pdf' });

const clerk = async (
  email: string,
  keys: string[],
  scope: 'organization' | 'branch',
  branchId: Types.ObjectId | null,
): Promise<string> => {
  const role = await rbacService.createRole(
    { name: { en: `Role ${email}`, ar: `دور ${email}` }, permissionKeys: keys },
    ACTOR,
  );
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'ع', en: 'O' },
      lastName: { ar: 'ع', en: 'P' },
      locale: 'en',
      organization: {
        branchId: branchId === null ? null : String(branchId),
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
  // Branch scope is the user's HOME branch (`ensureAssignment` writes no branch of its own), which
  // is how every other spec in this module builds a branch-scoped clerk.
  await rbacService.ensureAssignment(userId, String(role._id), scope);
  return authService.signAccessToken(userId, new Types.ObjectId().toString(), 0);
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
    { code: 'DOC', name: { ar: 'فرع المهندسين', en: 'Mohandessin' } },
    ACTOR,
  );
  BRANCH = branch._id as Types.ObjectId;
  const other = await branchService.create(
    { code: 'DOC2', name: { ar: 'فرع أكتوبر', en: 'October' } },
    ACTOR,
  );
  OTHER = other._id as Types.ObjectId;
  const department = await departmentService.create(
    {
      code: 'DOC-SEC',
      name: { ar: 'الأمن', en: 'Security' },
      branchId: String(BRANCH),
    },
    ACTOR,
  );
  DEPARTMENT = department._id as Types.ObjectId;

  await EmployeeModel.create([
    employee(FILED, '0041', 'محمود محمد محمود', BRANCH),
    employee(FRESH, '0042', 'سامح فؤاد إبراهيم', BRANCH),
  ] as Partial<EmployeeDoc>[]);

  // Two paper types the hiring seed does not define, so this file does not depend on which rows
  // that seed happens to have written: one required, one not.
  await hiringDocumentTypeService.ensure({
    key: 'securityClearance',
    name: { en: 'Security clearance', ar: 'الموافقة الأمنية' },
    required: true,
  });
  await hiringDocumentTypeService.ensure({
    key: 'extraPhotographs',
    name: { en: 'Extra photographs', ar: 'صور إضافية' },
    required: false,
  });

  token = await clerk(
    'docs-all@ecms.local',
    ['employeeDocument.view', 'employeeDocument.upload', 'hiringDocuments.view'],
    'organization',
    null,
  );
  elsewhereToken = await clerk(
    'docs-other@ecms.local',
    ['employeeDocument.view', 'employeeDocument.upload'],
    'branch',
    OTHER,
  );
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('the seam is registered at boot', () => {
  it('has a provider at all — the one thing dropping HR’s registration would break', () => {
    expect(hasEmployeeDocumentsProvider()).toBe(true);
  });

  it('answers through the platform, not only through the route', async () => {
    const set = await getEmployeeDocuments(FRESH.toString());
    expect(set).not.toBeNull();
    expect(set?.items.map((item) => item.typeKey)).toContain('securityClearance');
  });
});

describe('GET /security/employee-documents/:employeeId — «ما الناقص»', () => {
  it('lists a row per type the job collects, for somebody HR has opened NO set for', async () => {
    const res = await papersOf(FRESH);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const set = data<SecurityEmployeeDocumentsDto>(res);
    // The whole point: no set, and still the answer to «ما الناقص».
    expect(set.setId).toBeNull();
    expect(set.completed).toBe(false);
    expect(set.employeeCode).toBe('010000042');
    const clearance = set.documents.find((row) => row.typeKey === 'securityClearance');
    expect(clearance?.required).toBe(true);
    expect(clearance?.file).toBeNull();
    expect(set.documents.find((row) => row.typeKey === 'extraPhotographs')?.required).toBe(false);
  });

  it('refuses a clerk whose grant does not reach the branch HR places them in', async () => {
    const res = await papersOf(FILED, elsewhereToken);
    expect(res.status).toBe(403);
  });

  it('answers 400 for an id that names nobody', async () => {
    const res = await papersOf(new Types.ObjectId());
    expect(res.status).toBe(400);
  });
});

describe('POST /security/employee-documents/:employeeId — filing one missing paper', () => {
  it('files it, opens HR’s set on the way, and shows it on the row at once', async () => {
    const res = await file(FILED, 'securityClearance');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const set = data<SecurityEmployeeDocumentsDto>(res);
    // The set HR had never opened exists now — filing the first paper opened it.
    expect(set.setId).not.toBeNull();
    const row = set.documents.find((item) => item.typeKey === 'securityClearance');
    expect(row?.file?.fileName).toBe('securityClearance.pdf');
    expect(row?.file?.fileVersion).toBe(1);
  });

  it('is the SAME document on HR’s own endpoint — one store, two doors (D2)', async () => {
    const mine = data<SecurityEmployeeDocumentsDto>(await papersOf(FILED));
    const hr = await request(app)
      .get('/api/v1/hr/hiring-documents')
      .query({ page: 1, pageSize: 50 })
      .set(...auth());
    expect(hr.status, JSON.stringify(hr.body)).toBe(200);
    const rows = (hr.body as { data: { employeeId: string; documents: unknown[] }[] }).data;
    const theirs = rows.find((row) => row.employeeId === FILED.toString());
    expect(theirs).toBeDefined();
    expect(theirs?.documents).toHaveLength(1);
    // Same file, same version — not a copy of it.
    const filed = mine.documents.find((row) => row.typeKey === 'securityClearance');
    const hrDoc = (theirs?.documents as { typeKey: string; fileId: string }[])[0];
    expect(hrDoc?.typeKey).toBe('securityClearance');
    expect(hrDoc?.fileId).toBe(filed?.file?.fileId);
  });

  it('refuses a second paper for a slot already filled — 409, HR’s own rule', async () => {
    const res = await file(FILED, 'securityClearance');
    expect(res.status, JSON.stringify(res.body)).toBe(409);
  });

  it('refuses an unknown type key — 400, and the field is named', async () => {
    const res = await file(FRESH, 'noSuchPaper');
    expect(res.status, JSON.stringify(res.body)).toBe(400);
    expect(JSON.stringify(res.body)).toContain('typeKey');
  });

  it('refuses a clerk whose grant does not reach the branch', async () => {
    const res = await file(FILED, 'extraPhotographs', elsewhereToken);
    expect(res.status).toBe(403);
  });

  it('refuses the upload once HR has closed the set — 422, not a 500', async () => {
    // Fill what is outstanding, then let HR declare the set complete through its OWN endpoint.
    const before = data<SecurityEmployeeDocumentsDto>(await papersOf(FILED));
    for (const row of before.documents) {
      if (row.file === null && row.required) {
        const filed = await file(FILED, row.typeKey);
        expect(filed.status, row.typeKey).toBe(200);
      }
    }
    const admin = await clerk(
      'docs-hr@ecms.local',
      ['hiringDocuments.view', 'hiringDocuments.complete', 'employeeDocument.upload'],
      'organization',
      null,
    );
    const list = await request(app)
      .get('/api/v1/hr/hiring-documents')
      .query({ page: 1, pageSize: 50 })
      .set(...auth(admin));
    const rows = (list.body as { data: { id: string; employeeId: string; version: number }[] })
      .data;
    const set = rows.find((row) => row.employeeId === FILED.toString());
    expect(set).toBeDefined();
    const completed = await request(app)
      .post(`/api/v1/hr/hiring-documents/${set?.id ?? ''}/complete`)
      .set(...auth(admin))
      .send({ version: set?.version ?? 0 });
    expect(completed.status, JSON.stringify(completed.body)).toBe(200);

    // Now the one assertion this whole block exists for.
    const refused = await file(FILED, 'extraPhotographs');
    expect(refused.status, JSON.stringify(refused.body)).toBe(422);

    // And the screen can SEE that it is closed, which is why the button is not drawn.
    const after = data<SecurityEmployeeDocumentsDto>(await papersOf(FILED));
    expect(after.completed).toBe(true);
  });
});
