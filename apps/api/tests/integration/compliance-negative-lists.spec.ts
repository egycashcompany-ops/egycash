// Compliance and Risks — the negative lists over real HTTP, real RBAC and a real database
// (docs/12-planning/compliance-negative-lists-design.md §9).
//
// What a mocked spec cannot see is the owner's own rule: «الجدول مش أى حد هيشوفه فقط المسموح لهم مثل
// الملف بالظبط», and of those people «مش عايزهم يضيفوا ولا يعدلوا ولا يحذفوا يشوفوا فقط ويفلتروا
// ويطبعوا». So a person on the folder's list reads the whole of it, its filters and its print, and is
// refused every write; the responsible person alone writes; anyone else meets no folder at all.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  SettingKeys,
  platformPermissions,
  type ComplianceEntryDto,
  type ComplianceEntryOptionsDto,
  type ComplianceFolderDto,
  type ComplianceImportReportDto,
  type CompliancePrintDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { compliancePermissions } from '../../src/modules/compliance/compliance.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { ComplianceFolderModel } from '../../src/modules/compliance/folders/folder.model';
import { settleFolderTables } from '../../src/modules/compliance/folders/table-migration';
import { ComplianceEntryModel } from '../../src/modules/compliance/negative-lists/entry.model';
import { complianceEntryRepository } from '../../src/modules/compliance/negative-lists/entry.repository';
import { UserModel } from '../../src/platform/users/user.model';
import { settingsService } from '../../src/platform/settings';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;

const resolveMongoUri = async (): Promise<string> => {
  const dbName = `ecms-compliance-lists-test-${Date.now()}`;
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
      employeeNumber: String(7400 + hrSeq),
      code: `CNL-${String(hrSeq).padStart(3, '0')}`,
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
  const email = `compliance-lists-${who}@ecms.local`;
  const { id, employeeId } = await mkUser(email, employee);
  if (keys.length > 0) {
    const role = await rbacService.createRole(
      {
        name: { en: `Compliance lists ${who}`, ar: `قوائم الالتزام ${who}` },
        permissionKeys: keys,
      },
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

// ── Workbooks a person would really upload ─────────────────────────────────

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const PERSON_HEADINGS = ['الاسم ', 'الرقم القومي', 'الجنسية', 'رقم القضية', 'تاريخ النشر'];
type PersonLine = [name: string, id: string, nationality: string, caseNo: string, day: string];

const workbook = async (persons: PersonLine[], entities: string[][] = []): Promise<Buffer> => {
  const zip = new JSZip();
  const sheets: [string, string[][]][] = [
    ['الإرهابيين', [PERSON_HEADINGS, ...persons]],
    ...(entities.length === 0
      ? []
      : ([['الكيانات', [['عنوان'], ['مسلسل', 'اسم الكيان', 'الدولة'], ...entities]]] as [
          string,
          string[][],
        ][])),
  ];
  zip.file('[Content_Types].xml', '<Types/>');
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns:r="r"><sheets>${sheets
      .map(([name], i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
      .join('')}</sheets></workbook>`,
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<Relationships>${sheets
      .map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`)
      .join('')}</Relationships>`,
  );
  sheets.forEach(([, rows], i) => {
    const xml = rows
      .map(
        (cells, r) =>
          `<row r="${r + 1}">${cells
            .map(
              (text, c) =>
                `<c r="${String.fromCharCode(65 + c)}${r + 1}" t="inlineStr"><is><t>${text}</t></is></c>`,
            )
            .join('')}</row>`,
      )
      .join('');
    zip.file(
      `xl/worksheets/sheet${i + 1}.xml`,
      `<worksheet><sheetData>${xml}</sheetData></worksheet>`,
    );
  });
  return zip.generateAsync({ type: 'nodebuffer' });
};

const upload = async (
  who: Person,
  buffer: Buffer,
  fields: Record<string, string> = {},
): Promise<request.Response> =>
  api(who).upload(
    `/folders/${folder.id}/entries/import`,
    { buffer, filename: 'القوائم.xlsx', contentType: XLSX_TYPE },
    fields,
  );

// ── The world ───────────────────────────────────────────────────────────────

let manager: Person;
let readerA: Person;
let readerB: Person;
/** Holds the page's key and is on no folder's list. */
let stranger: Person;
let folder: ComplianceFolderDto;

const entries = async (who: Person, query = 'list=persons'): Promise<ComplianceEntryDto[]> => {
  const res = await api(who).get(`/folders/${folder.id}/entries?${query}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<ComplianceEntryDto[]>(res);
};
const names = (rows: readonly ComplianceEntryDto[]): (string | null | undefined)[] =>
  rows.map((row) => row.values.name);

const enter = async (
  who: Person,
  values: Record<string, string>,
  list = 'persons',
): Promise<request.Response> => api(who).post(`/folders/${folder.id}/entries`, { list, values });

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...compliancePermissions].map((p) => p.key),
  );
  adminId = await mkAccount('compliance-lists-admin@ecms.local');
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
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('a folder that opens on its table', () => {
  it('is the owner’s folder from the first boot, and stays as the form then leaves it', async () => {
    const made = data<ComplianceFolderDto>(
      await api(manager).post('/folders', {
        name: 'القوائم السلبية',
        viewerEmployeeIds: [readerA.employeeId, readerB.employeeId],
      }),
    );
    const other = data<ComplianceFolderDto>(
      await api(manager).post('/folders', { name: 'سياسات' }),
    );
    expect(made.table).toBeNull();
    // As both were saved before a folder could have a table.
    await ComplianceFolderModel.collection.updateMany({}, { $unset: { table: '' } });
    await settleFolderTables();
    folder = data<ComplianceFolderDto>(await api(manager).get(`/folders/${made.id}`));
    expect(folder.table).toBe('negativeLists');
    expect(folder.tableRows).toBe(0);
    expect(data<ComplianceFolderDto>(await api(manager).get(`/folders/${other.id}`)).table).toBe(
      null,
    );
    // Its files are where they were: the folder itself answers as before.
    expect((await api(manager).get(`/folders/${made.id}/documents`)).status).toBe(200);
    expect((await api(manager).get(`/folders/${other.id}/entries?list=persons`)).status).toBe(404);

    const off = data<ComplianceFolderDto>(
      await api(manager).patch(`/folders/${made.id}`, { table: null, version: folder.version }),
    );
    await settleFolderTables();
    const still = data<ComplianceFolderDto>(await api(manager).get(`/folders/${made.id}`));
    expect(still.table).toBeNull();
    folder = data<ComplianceFolderDto>(
      await api(manager).patch(`/folders/${made.id}`, {
        table: 'negativeLists',
        version: off.version,
      }),
    );
    expect(folder.table).toBe('negativeLists');
    readerA = await refresh(readerA);
    readerB = await refresh(readerB);
  });

  it('opens for the people it is shared with and for nobody else', async () => {
    expect(await entries(readerA)).toEqual([]);
    expect(await entries(readerB)).toEqual([]);
    for (const path of [
      'entries?list=persons',
      'entries/options?list=persons',
      'entries/print?list=persons',
    ]) {
      expect((await api(stranger).get(`/folders/${folder.id}/${path}`)).status, path).toBe(404);
    }
    expect((await enter(stranger, { name: 'اسم' })).status).toBe(403);
    expect((await upload(stranger, await workbook([]))).status).toBe(403);
    // A reader is told the folder opens on a table, and not whom else it is shared with.
    const seen = data<ComplianceFolderDto>(await api(readerA).get(`/folders/${folder.id}`));
    expect(seen).toMatchObject({ table: 'negativeLists', tableRows: null, viewers: [] });
  });
});

let ahmed: ComplianceEntryDto;
let basem: ComplianceEntryDto;

const AHMED = {
  name: 'أحمد تجريبي',
  nationalId: '29001010100001',
  caseNo: '1 لسنة 2020',
  nationality: 'مصري',
  publishedOn: '1/2/2020\nمد القرار\n3/4/2023',
};

describe('rows entered in the form', () => {
  it('are read, filtered and printed by everyone the folder is shared with', async () => {
    const made = await enter(manager, AHMED);
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    ahmed = data<ComplianceEntryDto>(made);
    basem = data<ComplianceEntryDto>(
      await enter(manager, { name: 'باسم', caseNo: '2 لسنة 2021', nationality: 'سوري' }),
    );
    expect((await enter(manager, { name: 'جمال', caseNo: '3 لسنة 2022' })).status).toBe(201);

    const all = await entries(manager);
    expect(names(all)).toEqual(['أحمد تجريبي', 'باسم', 'جمال']);
    for (const reader of [readerA, readerB]) {
      // The same rows, to the last cell; nothing says who entered one.
      expect(await entries(reader)).toEqual(all);
      expect(JSON.stringify(all)).not.toContain('ownerEmployeeId');
      expect(names(await entries(reader, 'list=persons&search=باسم'))).toEqual(['باسم']);
      expect(names(await entries(reader, 'list=persons&nationality=مصري'))).toEqual([
        'أحمد تجريبي',
      ]);
      const options = data<ComplianceEntryOptionsDto>(
        await api(reader).get(`/folders/${folder.id}/entries/options?list=persons`),
      );
      expect(options.choices.caseNo.map((choice) => choice.label)).toEqual([
        '1 لسنة 2020',
        '2 لسنة 2021',
        '3 لسنة 2022',
      ]);
      const printed = data<CompliancePrintDto>(
        await api(reader).get(`/folders/${folder.id}/entries/print?list=persons&search=لسنة 2021`),
      );
      expect(printed.total).toBe(1);
      expect(names(printed.items)).toEqual(['باسم']);
      const one = await api(reader).get(`/folders/${folder.id}/entries/${ahmed.id}`);
      expect(data<ComplianceEntryDto>(one)).toEqual(all[0]);
    }
    expect((await api(stranger).get(`/folders/${folder.id}/entries/${ahmed.id}`)).status).toBe(404);
  });

  it('are entered, changed, uploaded and taken out by the responsible person alone', async () => {
    const before = await entries(manager);
    const path = `/folders/${folder.id}/entries/${ahmed.id}`;
    const line: PersonLine = ['دخيل', '', '', '9 لسنة 2024', ''];
    for (const who of [readerA, readerB, stranger]) {
      const refused = [
        await enter(who, { name: 'دخيل' }),
        await api(who).patch(path, { values: { alias: 'x' }, version: ahmed.version }),
        await api(who).delete(`${path}?version=${ahmed.version}`),
        await upload(who, await workbook([line])),
        await upload(who, await workbook([line]), { apply: 'true' }),
        await upload(who, await workbook([line]), { apply: 'true', removeMissing: 'true' }),
      ];
      expect(refused.map((res) => res.status)).toEqual([403, 403, 403, 403, 403, 403]);
    }
    expect(await entries(manager)).toEqual(before);
  });

  it('are refused twice, with no name, or in a column the list has not', async () => {
    const again = await enter(manager, {
      name: 'احمد  تجريبى',
      nationalId: '٢٩٠٠١٠١٠١٠٠٠٠١',
      caseNo: '1 لسنة 2020',
    });
    expect(again.status).toBe(409);
    expect(code(again)).toBe('COMPLIANCE_ENTRY_DUPLICATE');
    const refused = await enter(manager, { caseNo: '1', country: 'مصر', publishedOn: 'قريبا' });
    expect(refused.status).toBe(400);
    expect(
      (refused.body as { error: { details: { field: string; code: string }[] } }).error.details,
    ).toEqual([
      expect.objectContaining({ field: 'values.country', code: 'notInList' }),
      expect.objectContaining({ field: 'values.name', code: 'required' }),
      expect.objectContaining({ field: 'values.publishedOn', code: 'noDay' }),
    ]);
  });

  it('are changed under the version seen, the other cells kept', async () => {
    const path = `/folders/${folder.id}/entries/${ahmed.id}`;
    const stale = await api(manager).patch(path, { values: { alias: 'x' }, version: 7 });
    expect(stale.status).toBe(409);
    const res = await api(manager).patch(path, {
      values: { alias: 'أبو تجربة', nationality: null },
      version: ahmed.version,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    ahmed = data<ComplianceEntryDto>(res);
    expect(ahmed.values).toMatchObject({
      name: 'أحمد تجريبي',
      alias: 'أبو تجربة',
      nationality: null,
      caseNo: '1 لسنة 2020',
    });
    // Changed into another row of the list: refused.
    const twin = await api(manager).patch(path, {
      values: { name: 'باسم', nationalId: null, caseNo: '2 لسنة 2021' },
      version: ahmed.version,
    });
    expect(code(twin)).toBe('COMPLIANCE_ENTRY_DUPLICATE');
    // Everyone reads the correction.
    expect((await entries(readerA))[0]).toEqual(ahmed);
  });

  it('leave the list for everyone when they are taken out, and free their name', async () => {
    const path = `/folders/${folder.id}/entries/${ahmed.id}?version=${ahmed.version}`;
    expect((await api(manager).delete(path)).status).toBe(204);
    expect(names(await entries(readerA))).toEqual(['باسم', 'جمال']);
    expect((await enter(manager, AHMED)).status).toBe(201);
  });

  it('are rows of the list like any other when a person entered them on its first day', async () => {
    // The table's first day let the folder's people enter rows, each under its writer.
    await ComplianceEntryModel.updateOne(
      { _id: new Types.ObjectId(basem.id) },
      { $set: { ownerEmployeeId: new Types.ObjectId(readerB.employeeId) } },
    );
    expect(names(await entries(readerA))).toEqual(['أحمد تجريبي', 'باسم', 'جمال']);
    // Entered again it is a duplicate, and a workbook finds it: neither writes it a second time.
    expect(code(await enter(manager, { name: 'باسم', caseNo: '2 لسنة 2021' }))).toBe(
      'COMPLIANCE_ENTRY_DUPLICATE',
    );
    const found = await upload(manager, await workbook([['باسم', '', 'سوري', '2 لسنة 2021', '']]));
    expect(data<ComplianceImportReportDto>(found).lists[0]).toMatchObject({
      added: 0,
      unchanged: 1,
      missing: 2,
    });
    const changed = await api(manager).patch(`/folders/${folder.id}/entries/${basem.id}`, {
      values: { passport: 'A1' },
      version: basem.version,
    });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
  });
});

describe('a workbook', () => {
  const persons: PersonLine[] = [
    ['سمير', '**********0002', 'مصري', '4 لسنة 2018', '26/4/2018'],
    ['شريف', '2900**********', 'سوري', '4 لسنة 2018', '26/4/2018'],
    ['', '1', '', '', ''],
  ];

  it('shows what it would write, and writes nothing until asked', async () => {
    const res = await upload(manager, await workbook(persons, [['1', 'كيان تجريبي', 'مصر']]));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const report = data<ComplianceImportReportDto>(res);
    expect(report.mode).toBe('preview');
    expect(report.lists).toEqual([
      expect.objectContaining({
        list: 'persons',
        rows: 3,
        added: 2,
        updated: 0,
        leftOut: 1,
        // The three entered in the form.
        missing: 3,
      }),
      expect.objectContaining({ list: 'entities', added: 1, missing: 0 }),
    ]);
    expect(report.problems).toEqual([{ sheet: 'الإرهابيين', row: 4, problem: 'noName' }]);
    expect(await ComplianceEntryModel.countDocuments({ list: 'entities' })).toBe(0);
  });

  it('writes its rows once however often it is sent, and one line in the trail', async () => {
    const buffer = await workbook(persons, [['1', 'كيان تجريبي', 'مصر']]);
    const before = await AuditLogModel.countDocuments({ 'entityRef.moduleId': 'compliance' });
    const first = data<ComplianceImportReportDto>(await upload(manager, buffer, { apply: 'true' }));
    expect(first.lists.map((line) => [line.added, line.updated, line.unchanged])).toEqual([
      [2, 0, 0],
      [1, 0, 0],
    ]);
    expect(await AuditLogModel.countDocuments({ 'entityRef.moduleId': 'compliance' })).toBe(
      before + 1,
    );
    const second = data<ComplianceImportReportDto>(
      await upload(manager, buffer, { apply: 'true' }),
    );
    expect(second.lists.map((line) => [line.added, line.updated, line.unchanged])).toEqual([
      [0, 0, 2],
      [0, 0, 1],
    ]);
    // The people it is shared with read all of it.
    expect(names(await entries(readerA))).toEqual(['أحمد تجريبي', 'باسم', 'جمال', 'سمير', 'شريف']);
    expect(names(await entries(readerA, 'list=entities'))).toEqual(['كيان تجريبي']);
  });

  it('corrects the rows it finds, and takes out the ones it no longer has only when asked', async () => {
    const newer = await workbook([
      ['سمير', '**********0002', 'سوداني', '4 لسنة 2018', ''],
      ['أحمد تجريبي', '29001010100001', '', '1 لسنة 2020', ''],
    ]);
    const kept = data<ComplianceImportReportDto>(await upload(manager, newer, { apply: 'true' }));
    expect(kept.lists).toEqual([
      expect.objectContaining({ list: 'persons', updated: 1, unchanged: 1, missing: 3 }),
    ]);
    const samir = (await entries(manager)).find((row) => row.values.name === 'سمير');
    // The empty date in the workbook left the one the table had.
    expect(samir?.values).toMatchObject({ nationality: 'سوداني', publishedOn: '26/4/2018' });

    const cleared = data<ComplianceImportReportDto>(
      await upload(manager, newer, { apply: 'true', removeMissing: 'true' }),
    );
    expect(cleared.lists[0]).toMatchObject({ unchanged: 2, missing: 3 });
    expect(names(await entries(readerA))).toEqual(['أحمد تجريبي', 'سمير']);
    // A list the workbook does not hold is untouched.
    expect(await entries(manager, 'list=entities')).toHaveLength(1);
  });

  it('writes every other row when one is headed by a dash', async () => {
    const res = await upload(
      manager,
      await workbook([
        ['-', '-', '-', '-', '-'],
        ['طارق', '**********0003', 'مصري', '5 لسنة 2019', '1/1/2019 - 2/3/2024'],
      ]),
      { apply: 'true' },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<ComplianceImportReportDto>(res).lists[0]).toMatchObject({ added: 1, leftOut: 1 });
    expect((await enter(manager, { name: '-' })).status).toBe(400);
    expect(names(await entries(manager, 'list=persons&from=2024-03-02&to=2024-03-02'))).toEqual([
      'طارق',
    ]);
    expect(await entries(manager, 'list=persons&from=2019-02-03&to=2019-02-03')).toEqual([]);
  });

  it('takes out no row that somebody changed while it was being compared', async () => {
    const buffer = await workbook([
      ['سمير', '**********0002', 'سوداني', '4 لسنة 2018', ''],
      ['أحمد تجريبي', '29001010100001', '', '1 لسنة 2020', ''],
      ['طارق', '**********0003', 'مصري', '5 لسنة 2019', ''],
    ]);
    expect((await enter(manager, { name: 'نادر' })).status).toBe(201);
    expect((await enter(manager, { name: 'هاني' })).status).toBe(201);
    const read = complianceEntryRepository.storedRows.bind(complianceEntryRepository);
    const compared = vi
      .spyOn(complianceEntryRepository, 'storedRows')
      .mockImplementationOnce(async (filter) => {
        const rows = await read(filter);
        await ComplianceEntryModel.updateOne(
          { 'values.name': 'نادر', isDeleted: false },
          { $set: { 'values.alias': 'كُتب الآن' }, $inc: { __v: 1 } },
        );
        return rows;
      });
    const res = await upload(manager, buffer, { apply: 'true', removeMissing: 'true' });
    compared.mockRestore();
    expect(data<ComplianceImportReportDto>(res).lists[0]).toMatchObject({ missing: 1 });
    expect(names(await entries(manager))).toEqual(['أحمد تجريبي', 'سمير', 'طارق', 'نادر']);
  });

  it('stops where it is when the folder’s table is turned off meanwhile', async () => {
    const lines = Array.from({ length: 700 }, (_, n): PersonLine => [
      `مرفوع ${n + 1}`,
      '',
      '',
      '6 لسنة 2020',
      '',
    ]);
    const before = data<ComplianceFolderDto>(await api(manager).get(`/folders/${folder.id}`));
    const write = complianceEntryRepository.createManyUnordered.bind(complianceEntryRepository);
    const first = vi
      .spyOn(complianceEntryRepository, 'createManyUnordered')
      .mockImplementationOnce(async (...args) => {
        const written = await write(...args);
        const off = await api(manager).patch(`/folders/${folder.id}`, {
          table: null,
          version: before.version,
        });
        expect(off.status, JSON.stringify(off.body)).toBe(200);
        return written;
      });
    const res = await upload(manager, await workbook(lines), { apply: 'true' });
    first.mockRestore();
    expect(res.status).toBe(404);
    expect(
      await ComplianceEntryModel.countDocuments({ 'values.name': /^مرفوع/, isDeleted: false }),
    ).toBe(500);
    // The trail says what was written, of an upload that stopped too.
    const line = await AuditLogModel.findOne({ 'entityRef.moduleId': 'compliance' })
      .sort({ _id: -1 })
      .lean();
    expect(JSON.stringify(line)).toContain('"added":500');

    const now = data<ComplianceFolderDto>(await api(manager).get(`/folders/${folder.id}`));
    folder = data<ComplianceFolderDto>(
      await api(manager).patch(`/folders/${folder.id}`, {
        table: 'negativeLists',
        version: now.version,
      }),
    );
    await ComplianceEntryModel.deleteMany({ 'values.name': /^(مرفوع|طارق|نادر)/ });
  });

  it('is read a page at a time in its order, never sorted whole', async () => {
    const plan = JSON.stringify(
      await ComplianceEntryModel.find({
        folderId: new Types.ObjectId(folder.id),
        list: 'persons',
        isDeleted: false,
      })
        .sort({ nameKey: 1, _id: 1 })
        .limit(25)
        .explain('queryPlanner'),
    );
    expect(plan).toContain('ix_list_name');
    expect(plan.slice(plan.indexOf('winningPlan'), plan.indexOf('rejectedPlans'))).not.toContain(
      '"SORT"',
    );
  });

  it('is refused when it holds none of the lists, or is not an .xlsx', async () => {
    const zip = await JSZip.loadAsync(await workbook([]));
    zip.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData/></worksheet>');
    const none = await upload(manager, await zip.generateAsync({ type: 'nodebuffer' }));
    expect(none.status).toBe(422);
    expect(code(none)).toBe('COMPLIANCE_IMPORT_UNREADABLE');
    const pdf = await api(manager).upload(`/folders/${folder.id}/entries/import`, {
      buffer: Buffer.from('%PDF-1.4'),
      filename: 'x.pdf',
      contentType: 'application/pdf',
    });
    expect(code(pdf)).toBe('FILE_TYPE_NOT_ALLOWED');
  });
});

describe('the filters', () => {
  it('find a name in any spelling and order, a day inside the row, and a hidden number', async () => {
    const find = async (query: string) => names(await entries(manager, `list=persons&${query}`));
    expect(await find('search=تجريبى احمد')).toEqual(['أحمد تجريبي']);
    // Published 1/2/2020 and extended 3/4/2023: found by either, and not by a year between.
    expect(await find('from=2023-01-01&to=2023-12-31')).toEqual(['أحمد تجريبي']);
    expect(await find('from=2021-01-01&to=2021-12-31')).toEqual([]);
    expect(await find('search=29001010100002')).toEqual(['سمير']);
    expect(await find('search=29001010100001')).toEqual(['أحمد تجريبي']);
    expect(await find('nationality=سوداني')).toEqual(['سمير']);
  });

  it('order by the day, and print what they find', async () => {
    const byDay = await entries(manager, 'list=persons&sortBy=day&sortDir=desc&from=1900-01-01');
    expect(names(byDay)[0]).toBe('أحمد تجريبي');
    const printed = data<CompliancePrintDto>(
      await api(manager).get(`/folders/${folder.id}/entries/print?list=persons&search=سمير`),
    );
    expect(printed.total).toBe(1);
    expect(names(printed.items)).toEqual(['سمير']);
  });
});

describe('leaving', () => {
  it('a person taken off the list no longer opens it', async () => {
    const now = data<ComplianceFolderDto>(await api(manager).get(`/folders/${folder.id}`));
    folder = data<ComplianceFolderDto>(
      await api(manager).patch(`/folders/${folder.id}`, {
        viewerEmployeeIds: [readerA.employeeId],
        version: now.version,
      }),
    );
    expect([403, 404]).toContain(
      (await api(readerB).get(`/folders/${folder.id}/entries?list=persons`)).status,
    );
    expect(names(await entries(readerA))).toEqual(['أحمد تجريبي', 'سمير']);
  });

  it('a folder deleted takes its table’s rows with it, and the trail says how many', async () => {
    const now = data<ComplianceFolderDto>(await api(manager).get(`/folders/${folder.id}`));
    expect(now.tableRows).toBeGreaterThan(0);
    const res = await api(manager).delete(`/folders/${folder.id}?version=${now.version}`);
    expect(res.status).toBe(204);
    expect(
      await ComplianceEntryModel.countDocuments({
        folderId: new Types.ObjectId(folder.id),
        isDeleted: false,
      }),
    ).toBe(0);
    const line = await AuditLogModel.findOne({
      'entityRef.entityId': folder.id,
      action: 'delete',
    }).lean();
    expect(line?.changes).toEqual(
      expect.arrayContaining([{ field: 'rows', old: now.tableRows, new: null }]),
    );
  });
});
