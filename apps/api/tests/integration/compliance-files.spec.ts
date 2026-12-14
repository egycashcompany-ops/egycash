// Compliance and Risks — the files page over real HTTP, real RBAC and a real database
// (docs/12-planning/compliance-files-design.md §12).
//
// What a mocked spec cannot see: a folder shown to the people on its list and to nobody else, a
// person outside it answered 404 as if it did not exist; the reader's key given by the module with
// the first folder shared and taken back with the last; only PDF, Word and Excel kept, by name AND
// by content, under the 20 MB limit; a reader who may open and download and do nothing else; every
// opening and download counted, and the responsible person's report of who has seen what, when.
// And since folders name EMPLOYEES: one with no login may be named, and sees the folder once HR
// links a login to them; a folder saved when lists named logins is moved to their employees.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  SettingKeys,
  platformPermissions,
  type ComplianceDocumentDto,
  type ComplianceFolderDto,
  type CompliancePersonDto,
  type CompliancePreviewDto,
  type ComplianceSeenReportDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { compliancePermissions } from '../../src/modules/compliance/compliance.module';
import { COMPLIANCE_READER_ROLE } from '../../src/modules/compliance/compliance-roles';
import { rbacService } from '../../src/platform/rbac';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { RoleAssignmentModel } from '../../src/platform/rbac/role-assignment.model';
import { userService } from '../../src/platform/users';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { JobTitleModel } from '../../src/platform/organization/job-titles/job-title.model';
import { employeeService } from '../../src/modules/hr/employee-management/employees/employee.service';
import { ComplianceFolderModel } from '../../src/modules/compliance/folders/folder.model';
import { ComplianceAccessModel } from '../../src/modules/compliance/access-log/access.model';
import { migrateViewersToEmployees } from '../../src/modules/compliance/folders/viewer-migration';
import { UserModel } from '../../src/platform/users/user.model';
import { settingsService } from '../../src/platform/settings';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;

const resolveMongoUri = async (): Promise<string> => {
  const dbName = `ecms-compliance-test-${Date.now()}`;
  const external = process.env.MONGO_TEST_URI;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const code = (res: request.Response): string =>
  (res.body as { error?: { code: string } }).error?.code ?? '';

/**
 * A person: an account, signed in — an employee's login, with the HR record behind it, unless
 * `employee` is false.
 */
interface Person {
  id: string;
  employeeId: string;
  email: string;
  token: string;
}

let hrSeq = 0;

/** The HR record of an employee — with the login linked to it, or none yet. */
const hrEmployee = async (
  who: string,
  userId: string | null,
  status: 'active' | 'exited' = 'active',
): Promise<string> => {
  hrSeq += 1;
  const hiredAt = new Date('2024-01-01T00:00:00.000Z');
  const exited = status === 'exited';
  const fullNameAr = `موظف الالتزام ${who}`;
  const [doc] = await EmployeeModel.create([
    {
      employeeNumber: String(7000 + hrSeq),
      code: `CMP-${String(hrSeq).padStart(3, '0')}`,
      status,
      personal: {
        fullNameAr,
        searchName: fullNameAr,
        nationality: 'Egyptian',
        nationalId: null,
        contact: { primaryPhone: '01000000000', email: null },
      },
      employment: {
        jobTitleId: new Types.ObjectId(),
        departmentId: new Types.ObjectId(),
        sectionId: null,
        branchId: new Types.ObjectId(),
        startDate: hiredAt,
        salary: null,
        employmentType: 'fullTime',
        probationMonths: 3,
      },
      officer: null,
      branchId: new Types.ObjectId(),
      departmentId: new Types.ObjectId(),
      sectionId: null,
      userId: userId === null ? null : new Types.ObjectId(userId),
      exit: exited
        ? { type: 'resignation', reason: null, effectiveDate: hiredAt, eligibleForRehire: true }
        : null,
      hiredAt,
      employmentPeriods: [
        { hiredAt, exitedAt: exited ? hiredAt : null, exitType: exited ? 'resignation' : null },
      ],
    },
  ]);
  return String((doc as { _id: Types.ObjectId })._id);
};

let adminId = '';
const mkAccount = async (email: string): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'موظف', en: 'Staff' },
      lastName: { ar: email.split('@')[0] ?? 'x', en: email.split('@')[0] ?? 'x' },
      locale: 'ar',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
  await userService.forceActivate(String(user._id));
  return String(user._id);
};

/** An account and, for an employee, the HR record it is linked to (ADR-017: both halves). */
const mkUser = async (
  email: string,
  employee: boolean,
): Promise<{ id: string; employeeId: string }> => {
  const id = await mkAccount(email);
  if (!employee) return { id, employeeId: '' };
  const employeeId = await hrEmployee(email.split('@')[0] ?? 'x', id);
  await UserModel.updateOne({ _id: id }, { $set: { employeeId: new Types.ObjectId(employeeId) } });
  return { id, employeeId };
};

const login = async (email: string): Promise<string> => {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};

const person = async (who: string, keys: string[] = [], employee = true): Promise<Person> => {
  const email = `compliance-${who}@ecms.local`;
  const { id, employeeId } = await mkUser(email, employee);
  if (keys.length > 0) {
    const role = await rbacService.createRole(
      { name: { en: `Compliance ${who}`, ar: `الالتزام ${who}` }, permissionKeys: keys },
      adminId,
    );
    await rbacService.ensureAssignment(id, String(role._id), 'organization');
  }
  return { id, employeeId, email, token: await login(email) };
};

/** Sign in again — a grant changed under the last session. */
const refresh = async (who: Person): Promise<Person> => ({ ...who, token: await login(who.email) });

const api = (who: Person) => {
  const as = (req: request.Test): request.Test => req.set('Authorization', `Bearer ${who.token}`);
  const base = '/api/v1/compliance';
  return {
    get: (path: string) => as(request(app).get(`${base}${path}`)),
    post: (path: string, body: Record<string, unknown>) =>
      as(request(app).post(`${base}${path}`)).send(body),
    patch: (path: string, body: Record<string, unknown>) =>
      as(request(app).patch(`${base}${path}`)).send(body),
    delete: (path: string) => as(request(app).delete(`${base}${path}`)),
    upload: (
      path: string,
      file: { buffer: Buffer; filename: string; contentType: string },
      fields: Record<string, string> = {},
    ) => {
      let req = as(request(app).post(`${base}${path}`));
      for (const [name, value] of Object.entries(fields)) req = req.field(name, value);
      return req.attach('file', file.buffer, {
        filename: file.filename,
        contentType: file.contentType,
      });
    },
    platform: (path: string) => as(request(app).get(`/api/v1/platform${path}`)),
  };
};

// ── Files a person would really upload ─────────────────────────────────────

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'latin1');
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const docx = async (): Promise<Buffer> => {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types/>');
  zip.file(
    'word/document.xml',
    '<?xml version="1.0"?><w:document xmlns:w="w"><w:body>' +
      '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>سياسة مكافحة غسل الأموال</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t xml:space="preserve">يلتزم كل موظف </w:t></w:r><w:r><w:t>بالإبلاغ.</w:t></w:r></w:p>' +
      '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>البند</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>الحد</w:t></w:r></w:p></w:tc></w:tr>' +
      '<w:tr><w:tc><w:p><w:r><w:t>نقدي</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>100000</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
      '</w:body></w:document>',
  );
  return zip.generateAsync({ type: 'nodebuffer' });
};

const xlsx = async (): Promise<Buffer> => {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types/>');
  zip.file(
    'xl/workbook.xml',
    '<workbook xmlns:r="r"><sheets><sheet name="المخاطر" sheetId="1" r:id="rId1"/>' +
      '<sheet name="مخفي" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>',
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
  );
  zip.file(
    'xl/sharedStrings.xml',
    '<sst><si><t>الخطر</t></si><si><t>الدرجة</t></si><si><t>احتيال</t></si></sst>',
  );
  zip.file(
    'xl/worksheets/sheet1.xml',
    '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>4.5</v></c></row></sheetData></worksheet>',
  );
  zip.file('xl/worksheets/sheet2.xml', '<worksheet><sheetData/></worksheet>');
  return zip.generateAsync({ type: 'nodebuffer' });
};

const PDF_TYPE = 'application/pdf';
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// ── The world ───────────────────────────────────────────────────────────────

let manager: Person;
let readerA: Person;
let readerB: Person;
let stranger: Person;
let customer: Person;
/** Employed, with no login yet. */
let newcomerEmployeeId: string;
/** Has left the company. */
let leaverEmployeeId: string;

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...compliancePermissions].map((p) => p.key),
  );
  adminId = await mkAccount('compliance-admin@ecms.local');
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

  manager = await person('manager', ['complianceFile.manage', 'complianceFile.view']);
  readerA = await person('reader-a');
  readerB = await person('reader-b');
  stranger = await person('stranger', ['complianceFile.view']);
  customer = await person('customer', [], false);
  newcomerEmployeeId = await hrEmployee('newcomer', null);
  leaverEmployeeId = await hrEmployee('leaver', null, 'exited');
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

const readerRoleHeldBy = async (userId: string): Promise<boolean> => {
  const role = await RoleModel.findOne({ key: COMPLIANCE_READER_ROLE.key }).lean().exec();
  if (role === null) return false;
  return (
    (await RoleAssignmentModel.exists({
      userId: new Types.ObjectId(userId),
      roleId: role._id,
      scope: 'own',
      isDeleted: false,
    }).exec()) !== null
  );
};

let folder: ComplianceFolderDto;

describe('the seed', () => {
  it('seeds the responsible person’s role and the reader’s', async () => {
    const roles = await RoleModel.find({
      key: { $in: ['compliance-files-manager', 'compliance-files-reader'] },
    })
      .lean()
      .exec();
    expect(roles.map((role) => [role.key, [...role.permissionKeys].sort()]).sort()).toEqual([
      ['compliance-files-manager', ['complianceFile.manage', 'complianceFile.view']],
      ['compliance-files-reader', ['complianceFile.view']],
    ]);
  });
});

describe('folders', () => {
  it('are made by the responsible person, shared with the people named', async () => {
    const res = await api(manager).post('/folders', {
      name: 'سياسات مكافحة غسل الأموال',
      viewerEmployeeIds: [readerA.employeeId],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    folder = data<ComplianceFolderDto>(res);
    expect(folder.viewers).toEqual([
      expect.objectContaining({
        employeeId: readerA.employeeId,
        hasActiveAccount: true,
        isEmployed: true,
      }),
    ]);
    expect(folder.documentCount).toBe(0);
    expect(folder.hasCover).toBe(false);
  });

  it('give the reader the page key with the first folder shared', async () => {
    expect(await readerRoleHeldBy(readerA.id)).toBe(true);
    expect(await readerRoleHeldBy(readerB.id)).toBe(false);
    readerA = await refresh(readerA);
    const res = await api(readerA).get('/folders');
    expect(res.status).toBe(200);
    const shelf = data<ComplianceFolderDto[]>(res);
    expect(shelf.map((f) => f.id)).toEqual([folder.id]);
    // A reader is told the folder is theirs, never who else has it.
    expect(shelf[0]?.viewers).toEqual([]);
  });

  it('are invisible to a person not on the list — even one who holds the page key', async () => {
    expect(data<ComplianceFolderDto[]>(await api(stranger).get('/folders'))).toEqual([]);
    expect((await api(stranger).get(`/folders/${folder.id}`)).status).toBe(404);
    expect((await api(stranger).get(`/folders/${folder.id}/documents`)).status).toBe(404);
    // No key at all: the page is not theirs.
    expect((await api(readerB).get('/folders')).status).toBe(403);
  });

  it('refuse a second folder of the same name, spelled differently', async () => {
    const res = await api(manager).post('/folders', { name: 'سياسات  مكافحة غسل الاموال' });
    expect(res.status).toBe(409);
    expect(code(res)).toBe('COMPLIANCE_FOLDER_NAME_TAKEN');
  });

  it('are shared only with employees who work for the company', async () => {
    for (const refused of [customer.id, leaverEmployeeId]) {
      const res = await api(manager).patch(`/folders/${folder.id}`, {
        viewerEmployeeIds: [readerA.employeeId, refused],
        version: folder.version,
      });
      expect(res.status).toBe(422);
      expect(code(res)).toBe('COMPLIANCE_VIEWER_INVALID');
    }
  });

  it('may be renamed and shared further, under the version seen', async () => {
    const stale = await api(manager).patch(`/folders/${folder.id}`, {
      name: 'x',
      version: folder.version + 5,
    });
    expect(stale.status).toBe(409);
    const res = await api(manager).patch(`/folders/${folder.id}`, {
      name: 'سياسات غسل الأموال',
      viewerEmployeeIds: [readerA.employeeId, readerB.employeeId],
      version: folder.version,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    folder = data<ComplianceFolderDto>(res);
    expect(folder.name).toBe('سياسات غسل الأموال');
    expect(folder.viewers.map((v) => v.employeeId).sort()).toEqual(
      [readerA.employeeId, readerB.employeeId].sort(),
    );
    expect(await readerRoleHeldBy(readerB.id)).toBe(true);
    readerB = await refresh(readerB);
  });

  it('cannot be written by a reader', async () => {
    expect((await api(readerA).post('/folders', { name: 'خاص' })).status).toBe(403);
    expect(
      (await api(readerA).patch(`/folders/${folder.id}`, { name: 'ب', version: folder.version }))
        .status,
    ).toBe(403);
    expect(
      (await api(readerA).delete(`/folders/${folder.id}?version=${folder.version}`)).status,
    ).toBe(403);
    expect((await api(readerA).get('/people')).status).toBe(403);
  });

  it('wear a picture the responsible person puts on, which every reader sees', async () => {
    const res = await api(manager).upload(
      `/folders/${folder.id}/cover`,
      { buffer: PNG, filename: 'cover.png', contentType: 'image/png' },
      { version: String(folder.version) },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    folder = data<ComplianceFolderDto>(res);
    expect(folder.hasCover).toBe(true);
    const cover = await api(readerA).get(`/folders/${folder.id}/cover`);
    expect(cover.status).toBe(200);
    expect(cover.headers['content-type']).toContain('image/png');
    expect((await api(stranger).get(`/folders/${folder.id}/cover`)).status).toBe(404);

    const notAPicture = await api(manager).upload(
      `/folders/${folder.id}/cover`,
      { buffer: PDF, filename: 'cover.png', contentType: 'image/png' },
      { version: String(folder.version) },
    );
    expect(notAPicture.status).toBe(422);
  });
});

let pdfDoc: ComplianceDocumentDto;
let wordDoc: ComplianceDocumentDto;

describe('files', () => {
  it('take PDF, Word and Excel', async () => {
    const pdf = await api(manager).upload(`/folders/${folder.id}/documents`, {
      buffer: PDF,
      filename: 'دليل الالتزام.pdf',
      contentType: PDF_TYPE,
    });
    expect(pdf.status, JSON.stringify(pdf.body)).toBe(201);
    pdfDoc = data<ComplianceDocumentDto>(pdf);
    expect(pdfDoc.name).toBe('دليل الالتزام');
    expect(pdfDoc.kind).toBe('pdf');

    // A browser that sends a Word file as `octet-stream` is not turned away: the name decides.
    const word = await api(manager).upload(
      `/folders/${folder.id}/documents`,
      { buffer: await docx(), filename: 'policy.docx', contentType: 'application/octet-stream' },
      { name: 'السياسة العامة' },
    );
    expect(word.status, JSON.stringify(word.body)).toBe(201);
    wordDoc = data<ComplianceDocumentDto>(word);
    expect(wordDoc).toMatchObject({ name: 'السياسة العامة', kind: 'word', mime: DOCX_TYPE });

    const excel = await api(manager).upload(`/folders/${folder.id}/documents`, {
      buffer: await xlsx(),
      filename: 'risks.xlsx',
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    expect(excel.status, JSON.stringify(excel.body)).toBe(201);
  });

  it('refuse anything else, and anything that is not what its name says', async () => {
    const text = await api(manager).upload(`/folders/${folder.id}/documents`, {
      buffer: Buffer.from('hello'),
      filename: 'notes.txt',
      contentType: 'text/plain',
    });
    expect(text.status).toBe(422);
    expect(code(text)).toBe('FILE_TYPE_NOT_ALLOWED');
    const renamed = await api(manager).upload(`/folders/${folder.id}/documents`, {
      buffer: PNG,
      filename: 'scan.pdf',
      contentType: PDF_TYPE,
    });
    expect(renamed.status).toBe(422);
    expect(code(renamed)).toBe('COMPLIANCE_FILE_CONTENT_MISMATCH');
  });

  it('refuse a file over 20 MB', async () => {
    const big = Buffer.concat([PDF, Buffer.alloc(21 * 1024 * 1024)]);
    const res = await api(manager).upload(`/folders/${folder.id}/documents`, {
      buffer: big,
      filename: 'big.pdf',
      contentType: PDF_TYPE,
    });
    expect(res.status).toBe(422);
    expect(code(res)).toBe('FILE_TOO_LARGE');
  });

  it('are listed to a reader without the seen line, and to the manager with it', async () => {
    const asReader = data<ComplianceDocumentDto[]>(
      await api(readerA).get(`/folders/${folder.id}/documents`),
    );
    expect(asReader).toHaveLength(3);
    expect(asReader.every((doc) => doc.seen === null)).toBe(true);
    const asManager = data<ComplianceDocumentDto[]>(
      await api(manager).get(`/folders/${folder.id}/documents`),
    );
    expect(asManager.every((doc) => doc.seen?.sharedWith === 2 && doc.seen.seenBy === 0)).toBe(
      true,
    );
    const shelf = data<ComplianceFolderDto[]>(await api(readerA).get('/folders'));
    expect(shelf[0]?.documentCount).toBe(3);
    expect(shelf[0]?.lastUploadedAt).not.toBeNull();
  });

  it('may be renamed by the responsible person and by nobody else', async () => {
    expect(
      (await api(readerA).patch(`/documents/${pdfDoc.id}`, { name: 'x', version: pdfDoc.version }))
        .status,
    ).toBe(403);
    const res = await api(manager).patch(`/documents/${pdfDoc.id}`, {
      name: 'دليل الالتزام 2026',
      version: pdfDoc.version,
    });
    expect(res.status).toBe(200);
    pdfDoc = data<ComplianceDocumentDto>(res);
    expect(pdfDoc.name).toBe('دليل الالتزام 2026');
    expect(
      (await api(readerA).delete(`/documents/${pdfDoc.id}?version=${pdfDoc.version}`)).status,
    ).toBe(403);
  });
});

describe('opening, downloading and the seen report', () => {
  it('lets a reader view and download, and counts each', async () => {
    const view = await api(readerA).get(`/documents/${pdfDoc.id}/content?mode=view`);
    expect(view.status).toBe(200);
    expect(view.headers['content-disposition']).toMatch(/^inline/);
    expect(
      Buffer.from(view.body as Buffer)
        .subarray(0, 5)
        .toString('latin1'),
    ).toBe('%PDF-');
    await api(readerA).get(`/documents/${pdfDoc.id}/content?mode=view`);
    const download = await api(readerA).get(`/documents/${pdfDoc.id}/content?mode=download`);
    expect(download.status).toBe(200);
    expect(download.headers['content-disposition']).toMatch(/^attachment/);
    expect(download.headers['content-disposition']).toContain(
      encodeURIComponent('دليل الالتزام.pdf'),
    );
  });

  it('reads a Word file into the page, counted as one opening', async () => {
    const res = await api(readerB).get(`/documents/${wordDoc.id}/preview`);
    expect(res.status).toBe(200);
    expect(data<CompliancePreviewDto>(res)).toEqual({
      kind: 'document',
      truncated: false,
      blocks: [
        { type: 'heading', text: 'سياسة مكافحة غسل الأموال' },
        { type: 'paragraph', text: 'يلتزم كل موظف بالإبلاغ.' },
        {
          type: 'table',
          rows: [
            ['البند', 'الحد'],
            ['نقدي', '100000'],
          ],
        },
      ],
    });
  });

  it('does not count a file it could not show as seen', async () => {
    const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]);
    const old = await api(manager).upload(`/folders/${folder.id}/documents`, {
      buffer: OLE,
      filename: 'older.doc',
      contentType: 'application/msword',
    });
    expect(old.status, JSON.stringify(old.body)).toBe(201);
    const doc = data<ComplianceDocumentDto>(old);
    const preview = await api(readerB).get(`/documents/${doc.id}/preview`);
    expect(data<CompliancePreviewDto>(preview)).toEqual({ kind: 'unavailable' });
    const report = data<ComplianceSeenReportDto>(
      await api(manager).get(`/documents/${doc.id}/views`),
    );
    expect(report.viewers.every((row) => !row.seen)).toBe(true);
    // A password-protected .docx is a compound file too, and is kept.
    const locked = await api(manager).upload(`/folders/${folder.id}/documents`, {
      buffer: OLE,
      filename: 'protected.docx',
      contentType: DOCX_TYPE,
    });
    expect(locked.status).toBe(201);
    for (const made of [doc, data<ComplianceDocumentDto>(locked)]) {
      expect(
        (await api(manager).delete(`/documents/${made.id}?version=${made.version}`)).status,
      ).toBe(204);
    }
  });

  it('answers a hidden file and a missing one alike', async () => {
    const hidden = await api(stranger).get(`/documents/${pdfDoc.id}/content`);
    const missing = await api(stranger).get(
      `/documents/${new Types.ObjectId().toHexString()}/content`,
    );
    expect([hidden.status, missing.status]).toEqual([404, 404]);
    expect((hidden.body as { error: { message: string } }).error.message).toBe(
      (missing.body as { error: { message: string } }).error.message,
    );
  });

  it('does not count the responsible person’s own openings', async () => {
    expect((await api(manager).get(`/documents/${pdfDoc.id}/content`)).status).toBe(200);
  });

  it('keeps a stranger out of a file as out of its folder', async () => {
    expect((await api(stranger).get(`/documents/${pdfDoc.id}/content`)).status).toBe(404);
    expect((await api(stranger).get(`/documents/${pdfDoc.id}/preview`)).status).toBe(404);
  });

  it('keeps the platform’s own download path shut to a reader', async () => {
    const docs = await api(manager).get(`/folders/${folder.id}/documents`);
    expect(docs.status).toBe(200);
    const { ComplianceDocumentModel } =
      await import('../../src/modules/compliance/documents/document.model');
    const stored = await ComplianceDocumentModel.findById(pdfDoc.id).lean().exec();
    const res = await api(readerA).platform(`/files/${String(stored?.fileId)}/download`);
    expect([403, 404]).toContain(res.status);
  });

  it('tells the responsible person who has seen a file, how many times and when', async () => {
    expect((await api(readerA).get(`/documents/${pdfDoc.id}/views`)).status).toBe(403);
    const res = await api(manager).get(`/documents/${pdfDoc.id}/views`);
    expect(res.status).toBe(200);
    const report = data<ComplianceSeenReportDto>(res);
    // Who has not seen it comes first.
    expect(report.viewers.map((row) => [row.person.employeeId, row.seen])).toEqual([
      [readerB.employeeId, false],
      [readerA.employeeId, true],
    ]);
    const a = report.viewers[1];
    expect(a).toMatchObject({ viewCount: 2, downloadCount: 1 });
    expect(a?.events.map((event) => event.action)).toEqual(['download', 'view', 'view']);
    expect(a?.firstAt).not.toBeNull();
    expect(Date.parse(a?.lastAt ?? '')).toBeGreaterThanOrEqual(Date.parse(a?.firstAt ?? ''));
    expect(report.former).toEqual([]);

    const word = data<ComplianceSeenReportDto>(
      await api(manager).get(`/documents/${wordDoc.id}/views`),
    );
    expect(word.viewers.find((row) => row.person.employeeId === readerB.employeeId)).toMatchObject({
      seen: true,
      viewCount: 1,
      downloadCount: 0,
    });

    const listed = data<ComplianceDocumentDto[]>(
      await api(manager).get(`/folders/${folder.id}/documents`),
    );
    expect(listed.find((doc) => doc.id === pdfDoc.id)?.seen).toEqual({ seenBy: 1, sharedWith: 2 });
  });
});

describe('taking a person off', () => {
  it('closes the folder to them, takes the page key back, and keeps their history apart', async () => {
    const res = await api(manager).patch(`/folders/${folder.id}`, {
      viewerEmployeeIds: [readerB.employeeId],
      version: folder.version,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    folder = data<ComplianceFolderDto>(res);
    expect(await readerRoleHeldBy(readerA.id)).toBe(false);
    readerA = await refresh(readerA);
    expect((await api(readerA).get('/folders')).status).toBe(403);

    const report = data<ComplianceSeenReportDto>(
      await api(manager).get(`/documents/${pdfDoc.id}/views`),
    );
    expect(report.viewers.map((row) => row.person.employeeId)).toEqual([readerB.employeeId]);
    expect(report.former.map((row) => [row.person.employeeId, row.viewCount])).toEqual([
      [readerA.employeeId, 2],
    ]);
  });

  it('records each write in the trail', async () => {
    const rows = await AuditLogModel.find({
      'entityRef.moduleId': 'compliance',
      'entityRef.entityType': 'folder',
      'entityRef.entityId': folder.id,
    })
      .lean()
      .exec();
    expect(rows.map((row) => row.action)).toEqual(expect.arrayContaining(['create', 'update']));
  });
});

describe('deleting', () => {
  it('a file takes it out of the folder for everyone', async () => {
    const res = await api(manager).delete(`/documents/${wordDoc.id}?version=${wordDoc.version}`);
    expect(res.status).toBe(204);
    expect((await api(readerB).get(`/documents/${wordDoc.id}/content`)).status).toBe(404);
  });

  it('a folder takes its files with it and closes the page to people on no other list', async () => {
    expect(
      (await api(manager).delete(`/folders/${folder.id}?version=${folder.version + 3}`)).status,
    ).toBe(409);
    const res = await api(manager).delete(`/folders/${folder.id}?version=${folder.version}`);
    expect(res.status).toBe(204);
    expect((await api(manager).get(`/folders/${folder.id}`)).status).toBe(404);
    expect((await api(manager).get(`/documents/${pdfDoc.id}/content`)).status).toBe(404);
    expect(await readerRoleHeldBy(readerB.id)).toBe(false);
  });
});

describe('the people picker', () => {
  it('offers every employed employee, each marked with whether they can sign in', async () => {
    const res = await api(manager).get('/people?search=CMP&pageSize=100');
    expect(res.status).toBe(200);
    const people = data<CompliancePersonDto[]>(res);
    const byId = new Map(people.map((p) => [p.employeeId, p]));
    expect(byId.get(readerA.employeeId)).toMatchObject({
      hasActiveAccount: true,
      isEmployed: true,
    });
    expect(byId.get(newcomerEmployeeId)).toMatchObject({
      hasActiveAccount: false,
      isEmployed: true,
      name: 'موظف الالتزام newcomer',
    });
    expect(byId.get(newcomerEmployeeId)?.code).toMatch(/^CMP-/);
    // Somebody who has left is not offered; a login that is nobody's employee is no employee.
    expect(byId.has(leaverEmployeeId)).toBe(false);
    expect(people.map((p) => p.employeeId)).not.toContain(customer.id);
  });

  it('is the responsible person’s alone', async () => {
    expect((await api(readerB).get('/people')).status).toBe(403);
  });

  it('names each person’s job title as the catalogue has it — a retired one included', async () => {
    // «عايز أزود المسمي الوظيفى لكل أسم بيظهر».
    const [current, retired] = await JobTitleModel.create([
      { code: 'CMP-AUDIT', name: { ar: 'مراجع داخلي', en: 'Internal auditor' }, jobGrade: 'G3' },
      {
        code: 'CMP-OLD',
        name: { ar: 'مسؤول التزام', en: 'Compliance officer' },
        jobGrade: 'G4',
        isDeleted: true,
        deletedAt: new Date(),
      },
    ]);
    const titled = await hrEmployee('titled', null);
    const retiredHolder = await hrEmployee('retired-title', null);
    await EmployeeModel.updateOne(
      { _id: new Types.ObjectId(titled) },
      { $set: { 'employment.jobTitleId': current?._id } },
    );
    await EmployeeModel.updateOne(
      { _id: new Types.ObjectId(retiredHolder) },
      { $set: { 'employment.jobTitleId': retired?._id } },
    );

    const people = data<CompliancePersonDto[]>(
      await api(manager).get('/people?search=CMP&pageSize=100'),
    );
    const byId = new Map(people.map((p) => [p.employeeId, p]));
    expect(byId.get(titled)?.jobTitle).toEqual({ ar: 'مراجع داخلي', en: 'Internal auditor' });
    // Retired from the catalogue since: still the title HR placed them in.
    expect(byId.get(retiredHolder)?.jobTitle).toEqual({
      ar: 'مسؤول التزام',
      en: 'Compliance officer',
    });
    // A title the catalogue does not hold is none on file.
    expect(byId.get(newcomerEmployeeId)?.jobTitle).toBeNull();

    // A folder's list names them the same way.
    const created = await api(manager).post('/folders', {
      name: 'مهام المراجعة الداخلية',
      viewerEmployeeIds: [titled],
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const folder = data<ComplianceFolderDto>(created);
    expect(folder.viewers[0]?.jobTitle).toEqual({ ar: 'مراجع داخلي', en: 'Internal auditor' });
    const read = data<ComplianceFolderDto>(await api(manager).get(`/folders/${folder.id}`));
    expect(read.viewers[0]?.jobTitle).toEqual({ ar: 'مراجع داخلي', en: 'Internal auditor' });
    expect(
      (await api(manager).delete(`/folders/${folder.id}?version=${folder.version}`)).status,
    ).toBe(204);
  });
});

describe('an employee with no login yet', () => {
  let shared: ComplianceFolderDto;

  it('may be named, and is shown as having no active account', async () => {
    const res = await api(manager).post('/folders', {
      name: 'لوائح الامتثال',
      viewerEmployeeIds: [newcomerEmployeeId],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    shared = data<ComplianceFolderDto>(res);
    expect(shared.viewers).toEqual([
      expect.objectContaining({ employeeId: newcomerEmployeeId, hasActiveAccount: false }),
    ]);
  });

  it('sees the folder once HR links a login to them, with nobody saving it again', async () => {
    const email = 'compliance-newcomer@ecms.local';
    const userId = await mkAccount(email);
    const hrCtx: AuthContext = {
      userId: adminId,
      sessionId: 'hr',
      branchId: null,
      departmentId: null,
      sectionId: null,
      locale: 'ar',
      permissions: {},
      permissionVersion: 1,
      isPrivileged: true,
    };
    const everywhere = {
      scope: 'organization' as const,
      userId: adminId,
      branchId: null,
      departmentId: null,
      sectionId: null,
    };
    await employeeService.linkUser(hrCtx, newcomerEmployeeId, userId, everywhere, everywhere);
    // The grant follows the link's event, delivered in-process a moment after it.
    for (let tries = 0; tries < 50 && !(await readerRoleHeldBy(userId)); tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(await readerRoleHeldBy(userId)).toBe(true);
    const newcomer: Person = {
      id: userId,
      employeeId: newcomerEmployeeId,
      email,
      token: await login(email),
    };
    const shelf = data<ComplianceFolderDto[]>(await api(newcomer).get('/folders'));
    expect(shelf.map((f) => f.id)).toEqual([shared.id]);
    const again = data<ComplianceFolderDto>(await api(manager).get(`/folders/${shared.id}`));
    expect(again.viewers[0]).toMatchObject({ hasActiveAccount: true });

    // Unlinked again: the login is nobody's employee, and the role goes with the event — not at
    // the next boot. The folder still names the employee, for whichever login HR links next.
    await employeeService.unlinkUser(hrCtx, newcomerEmployeeId, everywhere, everywhere);
    for (let tries = 0; tries < 50 && (await readerRoleHeldBy(userId)); tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(await readerRoleHeldBy(userId)).toBe(false);
    const after = data<ComplianceFolderDto>(await api(manager).get(`/folders/${shared.id}`));
    expect(after.viewers.map((viewer) => viewer.employeeId)).toEqual([newcomerEmployeeId]);
    expect(after.viewers[0]).toMatchObject({ hasActiveAccount: false });
  });
});

describe('a login HR creates for someone already on a list', () => {
  it('holds the role before it is activated, and sees the folder once the person activates it', async () => {
    // «لما الشخص يفعل حسابه أو يتم إنشاء حساب ليه»: HR creates the login (invited, a setup link), and
    // the person activates it themselves.
    const pendingEmployeeId = await hrEmployee('pending', null);
    // The fixture files employees under a department no org tree holds; a login placed there is
    // refused, so this one is filed under no department.
    await EmployeeModel.updateOne({ _id: pendingEmployeeId }, { $set: { departmentId: null } });
    const res = await api(manager).post('/folders', {
      name: 'تعليمات المراجعة',
      viewerEmployeeIds: [pendingEmployeeId],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const folder = data<ComplianceFolderDto>(res);

    const hrCtx: AuthContext = {
      userId: adminId,
      sessionId: 'hr',
      branchId: null,
      departmentId: null,
      sectionId: null,
      locale: 'ar',
      permissions: {},
      permissionVersion: 1,
      isPrivileged: true,
    };
    const everywhere = {
      scope: 'organization' as const,
      userId: adminId,
      branchId: null,
      departmentId: null,
      sectionId: null,
    };
    const email = 'compliance-pending@ecms.local';
    const { user, activationToken } = await employeeService.createLogin(
      hrCtx,
      pendingEmployeeId,
      { email, firstName: { ar: 'م', en: 'P' }, lastName: { ar: 'م', en: 'P' }, locale: 'ar' },
      everywhere,
    );
    const userId = String(user._id);
    for (let tries = 0; tries < 50 && !(await readerRoleHeldBy(userId)); tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(await readerRoleHeldBy(userId)).toBe(true);
    // Still shown as having no active account: it cannot sign in until activated.
    const named = data<ComplianceFolderDto>(await api(manager).get(`/folders/${folder.id}`));
    expect(named.viewers[0]).toMatchObject({ hasActiveAccount: false });

    const activated = await request(app)
      .post('/api/v1/auth/activate')
      .send({ token: activationToken, password: PASSWORD });
    expect(activated.status, JSON.stringify(activated.body)).toBe(204);
    const pending: Person = {
      id: userId,
      employeeId: pendingEmployeeId,
      email,
      token: await login(email),
    };
    const shelf = data<ComplianceFolderDto[]>(await api(pending).get('/folders'));
    expect(shelf.map((f) => f.id)).toEqual([folder.id]);
    const after = data<ComplianceFolderDto>(await api(manager).get(`/folders/${folder.id}`));
    expect(after.viewers[0]).toMatchObject({ hasActiveAccount: true });
  });
});

describe('somebody on a list who has left', () => {
  it('opens nothing, even with their login switched back on', async () => {
    const leaving = await person('leaving');
    const res = await api(manager).post('/folders', {
      name: 'سياسة الهدايا',
      viewerEmployeeIds: [leaving.employeeId],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const folder = data<ComplianceFolderDto>(res);
    expect(
      data<ComplianceFolderDto[]>(await api(leaving).get('/folders')).map((f) => f.id),
    ).toEqual([folder.id]);

    // Left the company; the login stays active (as an administrator switching it back on leaves it).
    await EmployeeModel.updateOne(
      { _id: new Types.ObjectId(leaving.employeeId) },
      { $set: { status: 'exited' } },
    );
    expect(data<ComplianceFolderDto[]>(await api(leaving).get('/folders'))).toEqual([]);
    expect((await api(leaving).get(`/folders/${folder.id}`)).status).toBe(404);
    // Still on the list, marked as having left, until the responsible person takes them off.
    const kept = data<ComplianceFolderDto>(await api(manager).get(`/folders/${folder.id}`));
    expect(kept.viewers[0]).toMatchObject({ employeeId: leaving.employeeId, isEmployed: false });
  });
});

describe('a folder saved when lists named logins', () => {
  it('is moved to the employees those logins belong to, with its openings', async () => {
    const oldId = new Types.ObjectId();
    await ComplianceFolderModel.collection.insertOne({
      _id: oldId,
      name: 'مجلد قديم',
      nameKey: 'مجلد قديم',
      cover: null,
      viewerUserIds: [new Types.ObjectId(readerA.id), new Types.ObjectId(customer.id)],
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      createdBy: null,
      updatedBy: null,
      schemaVersion: 1,
      __v: 0,
    });
    const openingId = new Types.ObjectId();
    await ComplianceAccessModel.collection.insertOne({
      _id: openingId,
      documentId: new Types.ObjectId(),
      folderId: oldId,
      userId: new Types.ObjectId(readerA.id),
      action: 'view',
      at: new Date(),
      isDeleted: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      schemaVersion: 1,
      __v: 0,
    });

    // The index the old field had, as a database from before the change holds it.
    await ComplianceFolderModel.collection.createIndex(
      { viewerUserIds: 1, isDeleted: 1 },
      { name: 'ix_viewer' },
    );
    expect((await ComplianceFolderModel.collection.indexes()).map((i) => i.name)).toContain(
      'ix_viewer',
    );

    // Not moved yet (a boot that failed part-way, or the previous deployment writing while this one
    // boots): the shelf still answers, the folder shared with nobody until it is moved.
    const before = data<ComplianceFolderDto[]>(await api(manager).get('/folders'));
    expect(before.find((folder) => folder.id === String(oldId))?.viewers).toEqual([]);

    // A move that fails part-way says so, and the seed leaves the grants alone that boot.
    const failing = vi
      .spyOn(ComplianceFolderModel.collection, 'updateOne')
      .mockRejectedValueOnce(new Error('not primary'));
    try {
      expect(await migrateViewersToEmployees()).toBe(false);
    } finally {
      failing.mockRestore();
    }
    expect(await migrateViewersToEmployees()).toBe(true);
    expect(await migrateViewersToEmployees()).toBe(true); // idempotent

    const moved = await ComplianceFolderModel.collection.findOne({ _id: oldId });
    expect(moved?.viewerUserIds).toBeUndefined();
    // The customer's login is nobody's employee, so it is no longer on the list.
    expect((moved?.viewerEmployeeIds as Types.ObjectId[]).map(String)).toEqual([
      readerA.employeeId,
    ]);
    const opening = await ComplianceAccessModel.collection.findOne({ _id: openingId });
    expect(String(opening?.employeeId)).toBe(readerA.employeeId);
    const indexes = await ComplianceFolderModel.collection.indexes();
    expect(indexes.map((index) => index.name)).not.toContain('ix_viewer');
  });
});
