// SEC-2b — «نموذج اقارب طالب الترخيص», end to end (design §4.1).
//
// §4.1 says this is the most data-protection-sensitive thing in the module, and names five rules.
// Four of them are only true if the ROUTES behave, which is what this file is for:
//
//   · A GRANT OF ITS OWN (point 2). `securityEmployee.view` opens a guard's security file; it must
//     not open his sisters' husbands' identity-card numbers. The first test below is a clerk who
//     holds the whole employee register and gets a 403 here;
//   · MASKED BY DEFAULT (point 3), on every national ID on the form — the relatives' and the
//     husbands' alike — and unmasked only by `licenceRelatives.viewSensitive`;
//   · THE PAPER DEMANDS THE SENSITIVE KEY. It prints every number in full, so producing one has to
//     ask for the key that unmasks them, or the print route becomes the way to read what the
//     screen would not show you;
//   · THE AUDIT TRAIL CARRIES A COUNT, NEVER THE DATA (point 5). The one test here that reads the
//     audit collection is checking that the family is NOT in it.
//
// And one that is not about routes at all: a refile OVERWRITES (point 4), because «deleted as soon
// as a renewal's newer form replaces it» is implemented as the unique index on the collection
// rather than as a cleanup job that might not run.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { type SecurityLicenceRelativesDto } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { branchService, departmentService } from '../../src/platform/organization';
import {
  EmployeeModel,
  type EmployeeDoc,
} from '../../src/modules/hr/employee-management/employees/employee.model';
import { SecurityLicenceRelativesModel } from '../../src/modules/security/licence-relatives';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { authService } from '../../src/platform/auth';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';

const PASSWORD = 'Str0ng#Pass!';
const ACTOR = new Types.ObjectId().toString();

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
/** `view` + `edit`, masked — the ordinary clerk. */
let clerkToken: string;
/** The same, plus `viewSensitive` — the one who may print. */
let sensitiveToken: string;
/** The whole employee register and nothing of this form — §4.1 point 2's case. */
let registerOnlyToken: string;
/** `view` + `edit` + `viewSensitive`, but only over the other branch. */
let elsewhereToken: string;
let BRANCH = new Types.ObjectId();
let OTHER = new Types.ObjectId();
let DEPARTMENT = new Types.ObjectId();

const GUARD = new Types.ObjectId();

/** Synthetic throughout — fourteen digits that are shaped like a card and are nobody's. */
const BROTHER_ID = '29001011234567';
const SISTER_ID = '29502021234567';
const HUSBAND_ID = '29203031234567';

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const auth = (bearer: string): [string, string] => ['Authorization', `Bearer ${bearer}`];

const employee = (id: Types.ObjectId, number: string, nameAr: string, branch: Types.ObjectId) => ({
  _id: id,
  employeeNumber: number,
  code: `01000${number}`,
  status: 'active',
  personal: {
    fullNameAr: nameAr,
    searchName: nameAr,
    nationality: 'Egyptian',
    nationalId: '29004111234567',
    placeOfBirth: 'الجيزة',
    maritalStatus: 'married',
    birthDate: new Date('1990-04-11T00:00:00.000Z'),
    officialAddress: { line1: 'المهندسين', city: 'الجيزة' },
    currentAddress: { line1: 'بولاق الدكرور', city: 'الجيزة' },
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

const FORM = {
  father: {
    name: 'محمد محمود أحمد علي',
    birth: '1958 القليوبية',
    job: 'متوفى',
    residence: null,
    deceased: true,
  },
  brothers: [
    {
      name: 'أحمد محمد محمود أحمد',
      nationalId: BROTHER_ID,
      job: 'محاسب',
      residence: 'الدقي',
      deceased: false,
    },
  ],
  sisters: [
    {
      name: 'فاطمة محمد محمود أحمد',
      nationalId: SISTER_ID,
      husbandName: 'خالد سعيد إبراهيم حسن',
      husbandNationalId: HUSBAND_ID,
      husbandJob: 'مهندس',
      residence: 'إمبابة',
      deceased: false,
    },
  ],
};

const get = (bearer: string, employeeId = GUARD) =>
  request(app)
    .get(`/api/v1/security/licence-relatives/${employeeId.toString()}`)
    .set(...auth(bearer));

const save = (bearer: string, body: object, employeeId = GUARD) =>
  request(app)
    .put(`/api/v1/security/licence-relatives/${employeeId.toString()}`)
    .set(...auth(bearer))
    .send(body);

const print = (bearer: string, employeeId = GUARD) =>
  request(app)
    .get(`/api/v1/security/licence-relatives/${employeeId.toString()}/print`)
    .set(...auth(bearer));

const clerk = async (
  email: string,
  keys: string[],
  scope: 'organization' | 'branch' = 'organization',
  homeBranch: Types.ObjectId | null = null,
): Promise<string> => {
  const role = await rbacService.createRole(
    { name: { en: email, ar: email }, permissionKeys: keys },
    ACTOR,
  );
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'ع', en: 'O' },
      lastName: { ar: 'ع', en: 'P' },
      locale: 'en',
      organization: {
        branchId: homeBranch === null ? null : String(homeBranch),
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

  BRANCH = (
    await branchService.create(
      { code: 'REL', name: { ar: 'فرع المهندسين', en: 'Mohandessin' } },
      ACTOR,
    )
  )._id as Types.ObjectId;
  OTHER = (
    await branchService.create({ code: 'REL2', name: { ar: 'فرع أكتوبر', en: 'October' } }, ACTOR)
  )._id as Types.ObjectId;
  DEPARTMENT = (
    await departmentService.create(
      { code: 'REL-SEC', name: { ar: 'الأمن', en: 'Security' }, branchId: String(BRANCH) },
      ACTOR,
    )
  )._id as Types.ObjectId;

  await EmployeeModel.create([employee(GUARD, '0051', 'محمود محمد محمود أحمد', BRANCH)] as Partial<EmployeeDoc>[]);

  clerkToken = await clerk('rel-clerk@ecms.local', [
    'licenceRelatives.view',
    'licenceRelatives.edit',
  ]);
  sensitiveToken = await clerk('rel-sensitive@ecms.local', [
    'licenceRelatives.view',
    'licenceRelatives.edit',
    'licenceRelatives.viewSensitive',
  ]);
  // Everything the employee register opens, and nothing of this form. §4.1 point 2's whole case.
  registerOnlyToken = await clerk('rel-register@ecms.local', [
    'securityEmployee.view',
    'securityEmployee.viewSensitive',
    'securityEmployee.export',
    'professionalLicence.view',
    'weaponLicense.view',
  ]);
  elsewhereToken = await clerk(
    'rel-elsewhere@ecms.local',
    ['licenceRelatives.view', 'licenceRelatives.edit', 'licenceRelatives.viewSensitive'],
    'branch',
    OTHER,
  );
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('a grant of its own (§4.1 point 2)', () => {
  it('refuses the whole employee register — holding a guard’s file is not holding his family', async () => {
    expect((await get(registerOnlyToken)).status).toBe(403);
    expect((await save(registerOnlyToken, FORM)).status).toBe(403);
    expect((await print(registerOnlyToken)).status).toBe(403);
  });

  it('refuses a clerk whose grant does not reach the branch HR places him in', async () => {
    expect((await get(elsewhereToken)).status).toBe(403);
    expect((await save(elsewhereToken, FORM)).status).toBe(403);
  });
});

describe('GET — the form, and his own row read from HR', () => {
  it('answers an EMPTY form for a guard nobody has filled one for, with his seven cells on it', async () => {
    const res = await get(sensitiveToken);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const dto = data<SecurityLicenceRelativesDto>(res);
    expect(dto.form.brothers).toEqual([]);
    expect(dto.form.father).toBeNull();
    // Read from HR, not stored here — his name, both addresses, his birth and place, his status.
    expect(dto.applicant.fullNameAr).toBe('محمود محمد محمود أحمد');
    expect(dto.applicant.residence).toBe('المهندسين، الجيزة');
    expect(dto.applicant.currentResidence).toBe('بولاق الدكرور، الجيزة');
    expect(dto.applicant.birth).toContain('1990-04-11');
    expect(dto.applicant.birth).toContain('الجيزة');
    expect(dto.applicant.maritalStatus).toBe('married');
    expect(dto.applicant.nationalId).toBe('29004111234567');
  });

  it('masks HIS national ID for a clerk without the sensitive key', async () => {
    const dto = data<SecurityLicenceRelativesDto>(await get(clerkToken));
    expect(dto.applicant.nationalId).toBe('290*******4567');
    expect(dto.applicant.nationalIdUnmasked).toBe(false);
  });
});

describe('PUT — filing the form', () => {
  it('stores it, and answers MASKED even to the holder of the sensitive key', async () => {
    const res = await save(sensitiveToken, FORM);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const dto = data<SecurityLicenceRelativesDto>(res);
    // A save is not a read: answering a POST with fourteen unmasked numbers would put them in a
    // response nobody asked to see.
    expect(dto.nationalIdsUnmasked).toBe(false);
    expect(dto.form.brothers[0]?.nationalId).toBe('290*******4567');
    expect(dto.form.sisters[0]?.husbandNationalId).toBe('292*******4567');
    // What is NOT masked: the names, and the deceased mark the form's own note asks for.
    expect(dto.form.father?.name).toBe('محمد محمود أحمد علي');
    expect(dto.form.father?.deceased).toBe(true);
  });

  it('masks every ID on the GET for a clerk, and unmasks every one for the sensitive key', async () => {
    const masked = data<SecurityLicenceRelativesDto>(await get(clerkToken));
    expect(masked.form.brothers[0]?.nationalId).toBe('290*******4567');
    expect(masked.form.sisters[0]?.nationalId).toBe('295*******4567');
    expect(masked.form.sisters[0]?.husbandNationalId).toBe('292*******4567');

    const full = data<SecurityLicenceRelativesDto>(await get(sensitiveToken));
    expect(full.nationalIdsUnmasked).toBe(true);
    expect(full.form.brothers[0]?.nationalId).toBe(BROTHER_ID);
    expect(full.form.sisters[0]?.nationalId).toBe(SISTER_ID);
    expect(full.form.sisters[0]?.husbandNationalId).toBe(HUSBAND_ID);
  });

  it('OVERWRITES on a refile — one live row per employee (§4.1 point 4)', async () => {
    const second = await save(sensitiveToken, {
      ...FORM,
      brothers: [
        { name: 'أخ آخر تمامًا', nationalId: null, job: null, residence: null, deceased: false },
      ],
    });
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    const rows = await SecurityLicenceRelativesModel.find({
      employeeId: GUARD,
      isDeleted: false,
    }).lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.brothers).toHaveLength(1);
    expect(rows[0]?.brothers[0]?.name).toBe('أخ آخر تمامًا');
  });

  it('refuses a stale save — 409, so one clerk cannot delete the other’s half', async () => {
    // Two desks can have one guard's form open: it is long, it is filled over days from what a
    // family can tell you, and a save that silently won the race would wipe what the other typed.
    const held = data<SecurityLicenceRelativesDto>(await get(sensitiveToken));
    const first = await save(sensitiveToken, { ...FORM, version: held.version });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    // The second desk still holds the version it opened with.
    const second = await save(sensitiveToken, { ...FORM, version: held.version });
    expect(second.status, JSON.stringify(second.body)).toBe(409);
    expect(JSON.stringify(second.body)).toContain('STALE_DOCUMENT');
  });

  it('accepts a save that carries the version it read', async () => {
    const held = data<SecurityLicenceRelativesDto>(await get(sensitiveToken));
    const res = await save(sensitiveToken, { ...FORM, version: held.version });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    // And the version MOVED, so the next save has to carry the new one.
    expect(data<SecurityLicenceRelativesDto>(res).version).toBe(held.version + 1);
  });

  it('refuses a national ID that is not fourteen digits — 400', async () => {
    const res = await save(sensitiveToken, {
      ...FORM,
      brothers: [{ name: 'أخ', nationalId: '0100', job: null, residence: null, deceased: false }],
    });
    expect(res.status).toBe(400);
  });

  it('accepts a row with NO national ID — «وكذا كتابة المتوفيين إن وجد»', async () => {
    const res = await save(sensitiveToken, {
      ...FORM,
      paternalUncles: [
        { name: 'عم متوفى', nationalId: null, job: null, residence: null, deceased: true },
      ],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const dto = data<SecurityLicenceRelativesDto>(res);
    expect(dto.form.paternalUncles[0]?.nationalId).toBeNull();
    expect(dto.form.paternalUncles[0]?.deceased).toBe(true);
  });
});

describe('the audit trail carries a count, never the family (§4.1 point 5)', () => {
  it('records that a form was saved, with no name and no number in it', async () => {
    await save(sensitiveToken, FORM);
    const rows = await AuditLogModel.find({
      'entityRef.moduleId': 'security',
      'entityRef.entityType': 'securityLicenceRelatives',
    })
      .lean()
      .exec();
    expect(rows.length).toBeGreaterThan(0);
    const trail = JSON.stringify(rows);
    // The one thing the trail may say about the contents: how many people were named.
    expect(trail).toContain('named');
    // And the things it must not. These are in the form that was just saved.
    for (const secret of [
      BROTHER_ID,
      SISTER_ID,
      HUSBAND_ID,
      'فاطمة محمد محمود أحمد',
      'خالد سعيد إبراهيم حسن',
      'محمد محمود أحمد علي',
    ]) {
      expect(trail, secret).not.toContain(secret);
    }
  });
});

describe('GET /print — the paper', () => {
  it('refuses a clerk who may READ the form but does not hold the sensitive key', async () => {
    // Otherwise the paper is the way to read what the screen masked.
    expect((await print(clerkToken)).status).toBe(403);
  });

  it('prints his layout, with every number in full, for the holder of the key', async () => {
    const res = await print(sensitiveToken);
    expect(res.status, res.text.slice(0, 200)).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.text).toContain('نموذج اقارب طالب الترخيص بمزاولة المهنه');
    expect(res.text).toContain('محمود محمد محمود أحمد');
    expect(res.text).toContain(BROTHER_ID);
    expect(res.text).toContain(HUSBAND_ID);
    expect(res.text).toContain('(إقـــرار )');
  });

  it('records the printing as its own audited act', async () => {
    await print(sensitiveToken);
    const rows = await AuditLogModel.find({
      'entityRef.entityType': 'securityLicenceRelatives',
      action: 'relativesFormPrinted',
    })
      .lean()
      .exec();
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain(BROTHER_ID);
  });

  it('answers 404 for a guard no form has been filled for', async () => {
    const nobody = new Types.ObjectId();
    await EmployeeModel.create([employee(nobody, '0052', 'سامح فؤاد إبراهيم', BRANCH)] as Partial<EmployeeDoc>[]);
    expect((await print(sensitiveToken, nobody)).status).toBe(404);
  });
});
