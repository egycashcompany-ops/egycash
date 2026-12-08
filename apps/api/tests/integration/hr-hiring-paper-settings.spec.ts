// «بيانات الشركة في أوراق التعيين» (A29) over HTTP, against a running server and a real mongo.
//
// The company's facts the hiring papers print — who represents it in the contract and its head
// office, the establishment's insurance number and address, the insured basic wage, the payroll bank
// — are one settings row HR keeps, never text in the code. What only a server can prove:
//
//   1. WHO. Reading is `contractTemplate.manage` at any scope; changing it is that grant
//      company-wide; nothing else reaches it.
//   2. ONE ROW, VERSIONED. The first save creates it, a racing first save and a stale save are
//      refused (409), every save is audited, and figures are stored Latin.
//   3. WHAT THE PAPERS PRINT. The contract, form 1 and the bank letter print the saved facts; a
//      contract without its first party is not generated; a fact is never typed for one person.
//
// Every person and value here is invented.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import {
  HrContractSettingKeys,
  SettingKeys,
  platformPermissions,
  type ContractDto,
  type ContractPreviewDto,
  type EmployeeDto,
  type EmployeePapersDto,
  type HiringPackDto,
  type HiringPaperSettingsDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { ContractTemplateModel } from '../../src/modules/hr/contracts/contract-templates/contract-template.model';
import { syncHiringTemplates } from '../../src/modules/hr/contracts/hiring-templates';
import { HiringPaperSettingsModel } from '../../src/modules/hr/contracts/paper-settings/hiring-paper-settings.model';
import { organizationService } from '../../src/platform/organization';
import { rbacService } from '../../src/platform/rbac';
import { settingsService } from '../../src/platform/settings';
import { userService } from '../../src/platform/users';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';
import { HIRING_PAPER_SETTINGS_PATH, INVENTED_PAPER_FACTS } from './helpers/hiring-paper-facts';
import { nextNationalId } from './helpers/national-id';

const PASSWORD = 'Str0ng#Pass!';
const CONTRACT = 'egycash.hiring.contract';
const FORM_ONE = 'egycash.hiring.insurance-form-1';
const BANK_LETTER = 'egycash.hiring.bank-letter';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId = '';
let adminToken = '';
/** `contractTemplate.manage` at one branch: reads the facts, changes nothing. */
let branchToken = '';
/** `contract.view` only: no template grant. */
let viewerToken = '';
let BRANCH_ID = '';
let DEPARTMENT_ID = '';
let JOB_TITLE_ID = '';
let phone = 0;

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const errorOf = (
  res: request.Response,
): { code: string; message: string; details?: { field?: string; code: string }[] } =>
  (
    res.body as {
      error: { code: string; message: string; details?: { field?: string; code: string }[] };
    }
  ).error;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-paper-settings-${String(Date.now())}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const mkUser = async (email: string, branchId: string | null = null): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
  await userService.forceActivate(String(user._id));
  return String(user._id);
};

const login = async (email: string): Promise<string> => {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(res.status, `login ${email}`).toBe(200);
  return data<{ accessToken: string }>(res).accessToken;
};

const accountWith = async (
  email: string,
  keys: string[],
  scope: 'organization' | 'branch' = 'organization',
  branchId: string | null = null,
): Promise<string> => {
  const role = await rbacService.createRole(
    { name: { en: `Role ${email}`, ar: `دور ${email}` }, permissionKeys: keys },
    adminId,
  );
  const userId = await mkUser(email, branchId);
  await rbacService.ensureAssignment(userId, String(role._id), scope);
  return login(email);
};

const read = (token = adminToken) =>
  request(app).get(HIRING_PAPER_SETTINGS_PATH).set('Authorization', `Bearer ${token}`);
const save = (body: Record<string, unknown>, token = adminToken) =>
  request(app).put(HIRING_PAPER_SETTINGS_PATH).set('Authorization', `Bearer ${token}`).send(body);
/** Save over whatever is saved, with the version just read. */
const saveFacts = async (facts: Record<string, string>): Promise<HiringPaperSettingsDto> => {
  const { version } = data<HiringPaperSettingsDto>(await read());
  const res = await save({
    ...INVENTED_PAPER_FACTS,
    ...facts,
    ...(version === null ? {} : { version }),
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<HiringPaperSettingsDto>(res);
};
/** The eight facts of a read, as a save sends them. */
const valuesOfDto = (dto: HiringPaperSettingsDto): Record<string, string> =>
  Object.fromEntries(
    Object.keys(INVENTED_PAPER_FACTS).map((key) => [
      key,
      dto[key as keyof typeof INVENTED_PAPER_FACTS],
    ]),
  );
const settingsAudits = () =>
  mongoose.connection
    .collection('audit_logs')
    .find({ 'entityRef.entityType': 'hiringPaperSettings' })
    .sort({ at: 1, _id: 1 })
    .toArray();

const employee = async (): Promise<EmployeeDto> => {
  const res = await request(app)
    .post('/api/v1/hr/employees/direct')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      personal: {
        identity: {
          fullNameAr: 'موظف التجربة',
          nationalId: nextNationalId(),
          nationality: 'Egyptian',
        },
        contact: { primaryPhone: `0100000${String(phone++).padStart(4, '0')}` },
        experience: [],
        drivingLicenses: [],
        certifications: [],
        references: [],
      },
      employment: {
        jobTitleId: JOB_TITLE_ID,
        departmentId: DEPARTMENT_ID,
        branchId: BRANCH_ID,
        employmentType: 'fullTime',
        probationMonths: 0,
        startDate: '2026-11-15T00:00:00.000Z',
      },
      entryStatus: 'active',
    });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<EmployeeDto>(res);
};
const pack = async (employeeId: string): Promise<HiringPackDto> => {
  const res = await request(app)
    .post('/api/v1/hr/contracts/hiring-pack')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ employeeId });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<HiringPackDto>(res);
};
const ownerContract = async () => {
  const row = await ContractTemplateModel.findOne({ key: CONTRACT, status: 'published' }).lean();
  expect(row).not.toBeNull();
  return row!;
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions].map((p) => p.key),
  );
  adminId = await mkUser('paper-settings-admin@ecms.local');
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
  await settingsService.set(ctx, {
    key: HrContractSettingKeys.RequireApproval,
    scope: 'organization',
    value: false,
  });
  await organizationService.ensure({ name: { ar: 'شركة التجربة', en: 'Sample Co' } });
  adminToken = await login('paper-settings-admin@ecms.local');

  const branch = await request(app)
    .post('/api/v1/platform/branches')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: '001', name: { ar: 'الرئيسي', en: 'HQ' } });
  BRANCH_ID = data<{ id: string }>(branch).id;
  const department = await request(app)
    .post('/api/v1/platform/departments')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ branchId: BRANCH_ID, code: 'DEP-PS-1', name: { ar: 'العمليات', en: 'Ops' } });
  DEPARTMENT_ID = data<{ id: string }>(department).id;
  const title = await request(app)
    .post('/api/v1/platform/job-titles')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: 'JT-PS-1', name: { ar: 'صراف', en: 'Cashier' }, jobGrade: 'G5' });
  JOB_TITLE_ID = data<{ id: string }>(title).id;

  branchToken = await accountWith(
    'paper-settings-branch@ecms.local',
    ['contractTemplate.manage'],
    'branch',
    BRANCH_ID,
  );
  viewerToken = await accountWith('paper-settings-viewer@ecms.local', ['contract.view']);

  // The owner's papers, as the api's boot writes them.
  await syncHiringTemplates();
}, 300_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

describe('the HR manifest', () => {
  it('declares the collection', () => {
    const hr = moduleManifests.find((manifest) => manifest.id === 'hr');
    expect(hr?.collections).toContain('hr_hiring_paper_settings');
  });
});

describe('GET and PUT /hr/contract-templates/hiring-paper-settings', () => {
  it('reads every fact blank before anybody saved, and names the papers that print them', async () => {
    const res = await read();
    expect(res.status).toBe(200);
    const dto = data<HiringPaperSettingsDto>(res);
    expect(dto).toMatchObject({
      headOfficeAddress: '',
      signatoryName: '',
      insuranceNumber: '',
      version: null,
      canEdit: true,
      updatedAt: null,
    });
    expect(dto.usedBy.map((paper) => paper.key).sort()).toEqual(
      [BANK_LETTER, CONTRACT, FORM_ONE].sort(),
    );
    expect(dto.usedBy.every((paper) => paper.usesSettings)).toBe(true);
  });

  it('lets one of two racing first saves through, and refuses the other as stale', async () => {
    const [a, b] = await Promise.all([save(INVENTED_PAPER_FACTS), save(INVENTED_PAPER_FACTS)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(errorOf(a.status === 409 ? a : b).code).toBe('STALE_DOCUMENT');
    expect(await HiringPaperSettingsModel.countDocuments()).toBe(1);
    const audits = await settingsAudits();
    expect(audits).toHaveLength(1);
    expect(audits[0]?.action).toBe('create');
    const saved = data<HiringPaperSettingsDto>(await read());
    expect(saved).toMatchObject({ ...INVENTED_PAPER_FACTS, version: 0 });
    expect(saved.updatedAt).not.toBeNull();
  });

  it('refuses a save without a version once the row exists, and a stale version', async () => {
    const without = await save(INVENTED_PAPER_FACTS);
    expect(without.status).toBe(409);
    expect(errorOf(without).code).toBe('STALE_DOCUMENT');
    const { version } = data<HiringPaperSettingsDto>(await read());
    const ok = await save({ ...INVENTED_PAPER_FACTS, payrollBankName: 'بنك العينة', version });
    expect(ok.status).toBe(200);
    expect(data<HiringPaperSettingsDto>(ok).version).toBe((version ?? 0) + 1);
    const stale = await save({ ...INVENTED_PAPER_FACTS, version });
    expect(stale.status).toBe(409);
    const audits = await settingsAudits();
    expect(audits.at(-1)?.action).toBe('update');
    expect(audits.at(-1)?.changes).toEqual([
      { field: 'payrollBankName', old: INVENTED_PAPER_FACTS.payrollBankName, new: 'بنك العينة' },
    ]);
  });

  it('shows the facts to the grant at a branch, read-only, and to nobody without it', async () => {
    const branch = await read(branchToken);
    expect(branch.status).toBe(200);
    expect(data<HiringPaperSettingsDto>(branch).canEdit).toBe(false);
    const { version } = data<HiringPaperSettingsDto>(branch);
    expect((await save({ ...INVENTED_PAPER_FACTS, version }, branchToken)).status).toBe(403);
    expect((await read(viewerToken)).status).toBe(403);
    expect((await save({ ...INVENTED_PAPER_FACTS, version }, viewerToken)).status).toBe(403);
  });

  it("stores Arabic-Indic figures as Latin, and keeps the form's boxes", async () => {
    const saved = await saveFacts({ insuranceNumber: '٠٠٠٠٠٠٥', insuredBasicWage: '٠٠٠٦' });
    expect(saved).toMatchObject({ insuranceNumber: '0000005', insuredBasicWage: '0006' });
    const { version } = saved;
    expect(
      (await save({ ...INVENTED_PAPER_FACTS, insuranceNumber: '00000012', version })).status,
    ).toBe(400);
    expect((await save({ ...INVENTED_PAPER_FACTS, insuredBasicWage: '006', version })).status).toBe(
      400,
    );
    expect((await save({ ...INVENTED_PAPER_FACTS, extra: 'x', version })).status).toBe(400);
    await saveFacts({});
  });

  it('keeps markup, braces and entities out of a text fact — it goes into the paper as it is', async () => {
    const { version } = data<HiringPaperSettingsDto>(await read());
    for (const value of ['شارع <b>التجربة', '{{employee.fullName}}', 'بنك &amp; العينة']) {
      const res = await save({ ...INVENTED_PAPER_FACTS, headOfficeAddress: value, version });
      expect(res.status, value).toBe(400);
    }
  });

  it('writes nothing for a save that changes nothing — no new version, no audit entry', async () => {
    const before = data<HiringPaperSettingsDto>(await read());
    const audits = (await settingsAudits()).length;
    const same = await save({
      ...valuesOfDto(before),
      signatoryName: ` ${before.signatoryName} `,
      version: before.version,
    });
    expect(same.status, JSON.stringify(same.body)).toBe(200);
    expect(data<HiringPaperSettingsDto>(same).version).toBe(before.version);
    expect(data<HiringPaperSettingsDto>(same).updatedAt).toBe(before.updatedAt);
    expect((await settingsAudits()).length).toBe(audits);
    // A stale version is still refused, changed or not.
    const stale = await save({ ...valuesOfDto(before), version: (before.version ?? 0) + 1 });
    expect(stale.status).toBe(409);
  });

  it('names apart a paper still at its previous text — the copy of the facts was held', async () => {
    // Form 1 as an earlier release wrote it, untouched since: the boot has not revised it yet.
    const old = { header: '<h3>قديم</h3>', body: '<p>{{employee.fullName}}</p>', footer: '' };
    const row = await ContractTemplateModel.findOne({ key: FORM_ONE }).lean();
    await ContractTemplateModel.updateOne(
      { key: FORM_ONE },
      {
        $set: { sections: old, placeholders: ['employee.fullName'] },
        $unset: { paperRevision: 1 },
      },
    );
    const usedBy = data<HiringPaperSettingsDto>(await read()).usedBy;
    expect(usedBy.find((paper) => paper.key === FORM_ONE)).toMatchObject({
      held: true,
      usesSettings: false,
    });
    expect(usedBy.find((paper) => paper.key === CONTRACT)).toMatchObject({ held: false });
    // The next boot revises it: it prints the facts, and is held no more.
    expect((await syncHiringTemplates()).revised).toEqual([FORM_ONE]);
    expect(
      data<HiringPaperSettingsDto>(await read()).usedBy.find((paper) => paper.key === FORM_ONE),
    ).toMatchObject({ held: false, usesSettings: true });
    expect((await ContractTemplateModel.findOne({ key: FORM_ONE }).lean())?.paperRevision).toBe(
      row?.paperRevision,
    );
  });
});

describe('what the papers print', () => {
  it('prints the saved facts on the contract, form 1 and the bank letter', async () => {
    await saveFacts({});
    const set = await pack((await employee()).id);
    expect(set.contractNote).toBeNull();
    expect(set.html).toContain(`الكائن مقرها ${INVENTED_PAPER_FACTS.headOfficeAddress}، ويمثلها`);
    expect(set.html).toContain(
      `ويمثلها قانوناً السيد ${INVENTED_PAPER_FACTS.legalRepresentativeName} رئيس مجلس الإدارة`,
    );
    expect(set.html).toContain(
      `السيد ${INVENTED_PAPER_FACTS.signatoryName} بصفته المدير العام للشركة`,
    );
    // Form 1 writes them in Arabic figures, one digit a box.
    expect(set.html).toContain(
      '<span class="at f1-est"><span class="cells c7"><i>٠</i><i>٠</i><i>٠</i><i>٠</i><i>٠</i><i>٠</i><i>٢</i></span></span>',
    );
    expect(set.html).toContain(
      '<span class="at f1-wage"><span class="cells c4"><i>٠</i><i>٠</i><i>٠</i><i>٣</i></span></span>',
    );
    expect(set.html).toContain('<span class="at f2-ins">٠٠٠٠٠٠٢</span>');
    expect(set.html).toContain('<span class="at f2-addr">١٢ شارع العينة، المدينة</span>');
    expect(set.html).toContain(`<b>السادة ${INVENTED_PAPER_FACTS.payrollBankName} فرع / `);
    expect(set.html).toContain(`ربط الحساب بكود الشركة (${INVENTED_PAPER_FACTS.payrollBankCode})`);
    expect(set.html).not.toContain('{{');
  });

  it('refuses to generate a contract without its first party, and still prints the forms', async () => {
    await saveFacts({ signatoryName: '', payrollBankName: '' });
    const person = await employee();
    const template = await ownerContract();
    const preview = await request(app)
      .post('/api/v1/hr/contracts/preview')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        employeeId: person.id,
        templateId: String(template._id),
        startDate: '2026-11-15',
        endDate: '2027-11-14',
      });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(data<ContractPreviewDto>(preview).issues).toEqual([
      expect.objectContaining({ placeholder: 'company.signatoryName', source: 'company' }),
    ]);

    const draft = await request(app)
      .post('/api/v1/hr/contracts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        employeeId: person.id,
        typeId: String(template.contractTypeId),
        templateId: String(template._id),
        startDate: '2026-11-15',
        endDate: '2027-11-14',
      });
    expect(draft.status, JSON.stringify(draft.body)).toBe(201);
    const made = data<ContractDto>(draft);
    const generated = await request(app)
      .post(`/api/v1/hr/contracts/${made.id}/generate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: made.version });
    expect(generated.status).toBe(422);
    expect(errorOf(generated).code).toBe('CONTRACT_VARIABLES_MISSING');
    expect(errorOf(generated).message).toContain('company.signatoryName');
    // Each empty value in the details, so the client can say where it is filled: this one on the card.
    expect(errorOf(generated).details).toEqual([
      expect.objectContaining({ field: 'company.signatoryName', code: 'COMPANY_FACT_MISSING' }),
    ]);

    // The printed set: no contract, the forms printed — the bank letter's bank a dotted line — and
    // the note sends HR to the company's facts, not to the employee's record.
    const set = await pack((await employee()).id);
    expect(set.contractNote).toBe('missingCompanyFacts');
    expect(set.documents.map((d) => d.key)).toEqual(
      expect.arrayContaining([FORM_ONE, BANK_LETTER]),
    );
    expect(set.html).toContain('<b>السادة <span class="blank">&nbsp;</span> فرع / ');
    await saveFacts({});
  });

  it("never offers a company fact for typing on the employee's tab, and ignores one typed", async () => {
    await saveFacts({});
    const person = await employee();
    const tab = async () => {
      const res = await request(app)
        .get(`/api/v1/hr/contracts/employee-papers/${person.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return data<EmployeePapersDto>(res);
    };
    const before = await tab();
    expect(before.values.some((v) => v.key.startsWith('company.'))).toBe(false);
    const typed = await request(app)
      .patch(`/api/v1/hr/contracts/employee-papers/${person.id}/values`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        overrides: [{ key: 'company.signatoryName', value: 'اسم مكتوب لموظف' }],
        version: before.valuesVersion,
      });
    expect(typed.status, JSON.stringify(typed.body)).toBe(200);
    expect(data<EmployeePapersDto>(typed).values.some((v) => v.key.startsWith('company.'))).toBe(
      false,
    );
    const preview = await request(app)
      .post(`/api/v1/hr/contracts/employee-papers/${person.id}/preview`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ key: CONTRACT });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    const html = data<{ html: string }>(preview).html;
    expect(html).toContain(INVENTED_PAPER_FACTS.signatoryName);
    expect(html).not.toContain('اسم مكتوب لموظف');
  });

  it('keeps no company fact among the overrides a draft stores — created or edited', async () => {
    await saveFacts({});
    const person = await employee();
    const template = await ownerContract();
    const typed = [
      { key: 'company.signatoryName', value: 'اسم مكتوب لموظف' },
      { key: 'company.name', value: 'شركة مكتوبة لموظف' },
      { key: 'employee.fullName', value: 'اسم العقد التجريبي' },
    ];
    const created = await request(app)
      .post('/api/v1/hr/contracts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        employeeId: person.id,
        typeId: String(template.contractTypeId),
        templateId: String(template._id),
        startDate: '2026-11-15',
        endDate: '2027-11-14',
        overrides: typed,
      });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const draft = data<ContractDto>(created);
    expect(draft.overrides).toEqual({ 'employee.fullName': 'اسم العقد التجريبي' });
    const edited = await request(app)
      .patch(`/api/v1/hr/contracts/${draft.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ overrides: typed, version: draft.version });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect(data<ContractDto>(edited).overrides).toEqual({
      'employee.fullName': 'اسم العقد التجريبي',
    });
  });

  it("says so when a paper's text was edited and no longer prints the facts", async () => {
    const letter = await ContractTemplateModel.findOne({
      key: BANK_LETTER,
      status: 'published',
    }).lean();
    const edit = await request(app)
      .patch(`/api/v1/hr/contract-templates/${String(letter?._id)}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sections: {
          header: letter?.sections.header ?? '',
          body: '<p>خطاب بنك {{employee.fullName}}</p>',
          footer: '',
        },
        version: letter?.__v ?? 0,
      });
    expect(edit.status, JSON.stringify(edit.body)).toBe(200);
    const draft = data<{ id: string; version: number }>(edit);
    const published = await request(app)
      .post(`/api/v1/hr/contract-templates/${draft.id}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: draft.version });
    expect(published.status, JSON.stringify(published.body)).toBe(200);
    const usedBy = data<HiringPaperSettingsDto>(await read()).usedBy;
    expect(usedBy.find((paper) => paper.key === BANK_LETTER)).toMatchObject({
      usesSettings: false,
    });
    expect(usedBy.find((paper) => paper.key === CONTRACT)).toMatchObject({ usesSettings: true });
  });
});
