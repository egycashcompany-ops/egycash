// The workforce importer, end to end, against a real database and a real workbook.
//
// The parsing and planning are covered exhaustively by unit tests (`src/workforce-import/*.spec.ts`,
// 81 cases). This suite covers the half those cannot reach: what actually lands in the registry.
// The claims it makes are the ones the whole exercise turns on —
//
//   • the employee code that comes out is the code the company put in, byte for byte;
//   • no login is created and nothing is sent to anybody;
//   • a person who left and came back is ONE employee with two periods, not two employees;
//   • the insurance wages never become pay;
//   • a dry run writes nothing at all;
//   • a second run imports nobody twice.
//
// The workbook is BUILT here rather than committed, so the fixture states its own shape: the
// two-row Master header, the duplicated `جهة الحصول`/`تاريخ المؤهل` columns, and the Resignation
// sheet's one-row header are all reproduced, because those are what the reader has to survive.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { subscribe } from '../../src/platform/kernel/event-bus';
import { moduleManifests } from '../../src/modules';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { employeeRepository } from '../../src/modules/hr/employee-management/employees';
import { securityWeaponLicenseRepository } from '../../src/modules/security/weapon-licenses';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { jobTitleService } from '../../src/platform/organization';
import { ALL_IMPORT_ACTIONS, runImport, type ImportAction } from '../../src/workforce-import/run';
import { nextEmployeeNumber } from '../../src/modules/hr/employee-management/employees/employee-sequence';
import { applicantService } from '../../src/modules/hr/recruitment/applicants';
import { resolveNationalIdCardCategoryId } from '../../src/modules/hr/recruitment/applicants/national-id-card.files';
import { EMPLOYEE_NATIONAL_ID_CARD_ENTITY_TYPE, type RegisterApplicant } from '@ecms/contracts';
import { ScreeningModel } from '../../src/modules/hr/recruitment/screening/screening.model';
import { JobOfferModel } from '../../src/modules/hr/recruitment/job-offers/job-offer.model';
import { fileService } from '../../src/platform/files';
import { type AuthContext, type ScopeSelector } from '../../src/shared/types';
import { AttendancePunchModel } from '../../src/modules/hr/attendance/punches';
import { nextNationalId } from './helpers/national-id';

let replSet: MongoMemoryReplSet | null = null;
let dir = '';
let adminId = '';

/** Master's real column order, row 2. Row 1 carries the merged band titles. */
const MASTER_HEADERS = [
  '#', 'code', 'الاسم', 'Name', 'تاريخ التعيين', 'الموقع', 'Location', 'الإدارة', 'Department',
  'القسم', 'Section', 'الوظيفة', 'Title', 'c1', 'تاريخ الميلاد', 'السن', 'الرقم القومى',
  'تاريخ الانتهاء', 'تاريخ انتهاء ترخيص القيادة', 'محافظة الميلاد', 'محافظة السكن', 'العنوان',
  'رقم الهاتف', 'رقم هاتف الطوارئ', 'الحالة الاجتماعية', 'الديانة', 'c2', 'المؤهل الدراسي',
  'القسم \\ الشعبة', 'جهة الحصول', 'تاريخ المؤهل', 'مؤهلات اخرى', 'جهة الحصول', 'تاريخ المؤهل',
  'c3', 'الموقف من التجنيد', 'تاريخ التحديث', 'ظابط احتياط', 'c4', 'الرقم التاميني', 'المهنة',
  'كود المهنة', 'الاجر الشامل', 'اجر الاشتراك', 'الاجر الأساسي', 'حصة الشركة', 'حصة العامل', 'c5',
  'رخصة السلاح', 'تاريخ انتهاء رخصة السلاح', 'الرتبة', 'مزاولة المهنة',
  'تاريخ الاحالة للمعاش للظباط', 'c 6', 'حافز', 'خبرة سابقة',
];

/** Resignation = Master minus the leading `#`, plus the five exit columns. */
const RESIGNATION_HEADERS = [
  ...MASTER_HEADERS.slice(1),
  'سبب الإستبعاد', 'تاريخ الإستبعاد', 'الحالة التأمينية', 'حالة إخلاء الطرف', 'ملاحظات',
];

interface Person {
  code: string;
  nationalId: string;
  name: string;
  hired: Date;
  site: string;
  exit?: { reason: string; date: Date };
  /** Cells this person's row states differently — how the update tests vary one field at a time. */
  over?: Record<string, Cell>;
}

type Cell = string | number | Date | null;

/** Fill a row by header name, so the fixture reads as data rather than as column arithmetic. */
const fill = (
  headers: string[],
  values: Record<string, Cell>,
  dupes: Record<number, Cell> = {},
): Cell[] => {
  const row: Cell[] = headers.map((h) => values[h] ?? null);
  for (const [index, value] of Object.entries(dupes)) row[Number(index)] = value;
  return row;
};

const personRow = (headers: string[], p: Person): Cell[] =>
  fill(
    headers,
    {
      '#': 1,
      code: p.code,
      الاسم: p.name,
      'تاريخ التعيين': p.hired,
      الموقع: p.site,
      الإدارة: 'الصراف الالى',
      القسم: 'التشغيل',
      الوظيفة: 'اخصائى صراف الى',
      'الرقم القومى': p.nationalId,
      'رقم الهاتف': '01000000123',
      'الحالة الاجتماعية': 'متزوج',
      'المؤهل الدراسي': 'بكالوريوس تجاره',
      'الموقف من التجنيد': 'ادى الخدمه',
      'الرقم التاميني': '17987259',
      المهنة: 'اخصائي',
      'كود المهنة': '110510',
      'الاجر الشامل': 12600,
      'اجر الاشتراك': 12600,
      // The bracket. It must never become the employee's salary.
      'الاجر الأساسي': 2370,
      'حصة الشركة': 2362.5,
      'حصة العامل': 1386,
      'رخصة السلاح': 'شركة',
      الرتبة: 'عميد',
      'ظابط احتياط': 1,
      'مؤهلات اخرى': 'ماجستير اداره اعمال',
      ...(p.exit === undefined
        ? {}
        : { 'سبب الإستبعاد': p.exit.reason, 'تاريخ الإستبعاد': p.exit.date }),
      ...p.over,
    },
    // The duplicated headers, addressed by INDEX because that is the only way to tell them apart —
    // which is the whole point of the reader binding by occurrence.
    headers === MASTER_HEADERS
      ? { 29: 'جامعة القاهره', 30: 2004, 32: 'جامعة اسكندرية', 33: 2015 }
      : { 28: 'جامعة القاهره', 29: 2004, 31: 'جامعة اسكندرية', 32: 2015 },
  );

const writeWorkbook = async (path: string, master: Person[], resignation: Person[]): Promise<void> => {
  const wb = new ExcelJS.Workbook();
  const m = wb.addWorksheet('Master');
  m.addRow(MASTER_HEADERS.map(() => null)); // row 1: the merged band titles
  m.addRow(MASTER_HEADERS);
  for (const p of master) m.addRow(personRow(MASTER_HEADERS, p));
  const r = wb.addWorksheet('Resignation');
  r.addRow(RESIGNATION_HEADERS);
  for (const p of resignation) r.addRow(personRow(RESIGNATION_HEADERS, p));
  await wb.xlsx.writeFile(path);
};

/** Move the day somebody was entered in the system, which a test cannot wait for. */
const enteredOn = async (code: string, iso: string): Promise<void> => {
  await EmployeeModel.collection.updateOne({ code }, { $set: { createdAt: new Date(iso) } });
};

/** The house pattern: an external Mongo when one is offered, otherwise an in-memory replica set. */
const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-workforce-import-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

beforeAll(async () => {
  // The URI is PASSED, not set on `process.env`: the env module parses once at import time, so a
  // late assignment reaches nothing and the boot falls back to localhost. That is what turned this
  // suite red on its first CI run.
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  dir = await mkdtemp(join(tmpdir(), 'workforce-import-'));
  const admin = await userService.create(
    {
      email: 'import-admin@ecms.local',
      firstName: { ar: 'م', en: 'A' },
      lastName: { ar: 'م', en: 'A' },
      locale: 'en',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  adminId = String(admin.user._id);
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
  if (dir !== '') await rm(dir, { recursive: true, force: true });
});

describe('the workforce importer', () => {
  it('imports the company’s own employee codes, byte for byte, with nothing sent to anybody', async () => {
    const file = join(dir, 'basic.xlsx');
    const nid = nextNationalId();
    await writeWorkbook(
      file,
      [{ code: '9910004', nationalId: nid, name: 'جمال احمد محمد', hired: new Date('2020-01-05T00:00:00.000Z'), site: 'المهندسين' }],
      [],
    );

    const dry = await runImport({ file, apply: new Set<never>(), actorId: adminId });
    expect(dry.mode).toBe('dry-run');
    expect(dry.counts.people).toBe(1);
    // A dry run must leave the database exactly as it found it.
    expect(await employeeRepository.findByCodeSystem('9910004')).toBeNull();

    const report = await runImport({ file, apply: new Set(ALL_IMPORT_ACTIONS), actorId: adminId });
    expect(report.counts.imported).toBe(1);
    expect(report.counts.failed).toBe(0);

    const employee = await employeeRepository.findByCodeSystem('9910004');
    expect(employee).not.toBeNull();
    // THE claim: `991` + `0004`, exactly as it is printed on their contract.
    expect(employee?.code).toBe('9910004');
    expect(employee?.employeeNumber).toBe('0004');
    // No account, so no WhatsApp message and no email. This is the assertion that stands between
    // an import and ~1,670 real people receiving a password they never asked for.
    expect(employee?.userId).toBeNull();
    expect(employee?.status).toBe('active');
    expect(employee?.origin).toBe('direct');
  }, 240_000);

  it('keeps the insurance file, and never lets its wages become pay', async () => {
    const employee = await employeeRepository.findByCodeSystem('9910004');
    expect(employee?.insurance?.insuranceNumber).toBe('17987259');
    expect(employee?.insurance?.basicWage).toBe(2370);
    expect(employee?.insurance?.employerShare).toBe(2362.5);
    // The statutory bracket did NOT become a salary — the separation the whole model exists for.
    expect(employee?.employment.salary).toBeNull();
  });

  it('keeps the officer profile, including the rank the military status folded away', async () => {
    const employee = await employeeRepository.findByCodeSystem('9910004');
    expect(employee?.officer?.rank).toBe('عميد');
    expect(employee?.officer?.reserveOfficer).toBe(true);
    // `ظابط` mapped to "served"; the rank itself survives here rather than being lost to the fold.
    expect(employee?.personal.military?.status).toBe('completed');
    // AND NOT the weapon licence: from SEC-3b the import writes it to the Security register
    // instead of this field (ADR-042). The next test is where it actually landed.
    expect(employee?.officer?.weaponLicense ?? null).toBeNull();
  });

  it('files «رخصة السلاح» in the SECURITY register, not on the employee', async () => {
    const employee = await employeeRepository.findByCodeSystem('9910004');
    const held = await securityWeaponLicenseRepository.listByEmployeesSystem([
      String(employee?._id),
    ]);
    const licences = held.get(String(employee?._id)) ?? [];

    // The workbook says «شركة» for this person, which is a company-held licence.
    expect(licences).toHaveLength(1);
    expect(licences[0]?.ownership).toBe('company');
    expect(licences[0]?.employeeCode).toBe('9910004');
  });

  /**
   * The duplicate-header trap, proven at the far end. Both `جهة الحصول` columns are filled with
   * different values; reading by header alone keeps the SECOND, so the primary qualification's
   * institution would silently become the postgraduate one's.
   */
  it('reads the FIRST of each duplicated column into the primary qualification', async () => {
    const employee = await employeeRepository.findByCodeSystem('9910004');
    expect(employee?.personal.education?.institution).toBe('جامعة القاهره');
    expect(employee?.personal.education?.graduationYear).toBe(2004);
    // And the second qualification is kept rather than dropped — `education` holds only one.
    expect(employee?.personal.certifications.join(' ')).toContain('ماجستير اداره اعمال');
    expect(employee?.personal.certifications.join(' ')).toContain('جامعة اسكندرية');
  });

  it('is idempotent — a second run over the same file changes nothing', async () => {
    const file = join(dir, 'basic.xlsx');
    const again = await runImport({ file, apply: new Set(ALL_IMPORT_ACTIONS), actorId: adminId });
    expect(again.counts.imported).toBe(0);
    // Not merely "not imported again": read, compared field by field, and found identical. An
    // update run that reported changes here would be churning the record on every upload.
    expect(again.counts.unchanged).toBe(1);
    expect(again.counts.updated).toBe(0);
    expect(again.counts.failed).toBe(0);
    expect(again.updates).toEqual([]);
  }, 240_000);

  /**
   * The rehire case, and the reason identity is the national ID rather than the code: this person
   * left branch 991 and came back under a code from branch 995. Joined on the code they would be
   * two people; joined on the national ID they are one, with two periods behind them.
   */
  it('makes a rehire ONE employee with two periods, under their current code', async () => {
    const file = join(dir, 'rehire.xlsx');
    const nid = nextNationalId();
    await writeWorkbook(
      file,
      [{ code: '9952001', nationalId: nid, name: 'عمر رضا', hired: new Date('2023-06-01T00:00:00.000Z'), site: 'الاسكندرية' }],
      [
        {
          code: '9910226',
          nationalId: nid,
          name: 'عمر رضا',
          hired: new Date('2018-03-01T00:00:00.000Z'),
          site: 'المهندسين',
          exit: { reason: 'استقالة', date: new Date('2021-02-28T00:00:00.000Z') },
        },
      ],
    );

    const report = await runImport({ file, apply: new Set(ALL_IMPORT_ACTIONS), actorId: adminId });
    expect(report.counts.people).toBe(1);
    expect(report.counts.imported).toBe(1);

    // The old code belongs to nobody: it was the same person, not a second one.
    expect(await employeeRepository.findByCodeSystem('9910226')).toBeNull();
    const employee = await employeeRepository.findByCodeSystem('9952001');
    expect(employee).not.toBeNull();
    expect(employee?.status).toBe('active');
    expect(employee?.employmentPeriods).toHaveLength(2);
    expect(employee?.employmentPeriods[0]?.exitType).toBe('resignation');
    expect(employee?.employmentPeriods[0]?.exitedAt?.toISOString()).toBe('2021-02-28T00:00:00.000Z');
    // The open period is the one they are serving now, and they carry no exit.
    expect(employee?.employmentPeriods[1]?.exitedAt).toBeNull();
    expect(employee?.exit).toBeNull();
  }, 240_000);

  it('imports somebody who left as exited, under their last exit', async () => {
    const file = join(dir, 'exited.xlsx');
    await writeWorkbook(file, [], [
      {
        code: '9930857',
        nationalId: nextNationalId(),
        name: 'مصطفى عبد الباسط',
        hired: new Date('2019-01-01T00:00:00.000Z'),
        site: 'اسيوط',
        exit: { reason: 'انقطاع', date: new Date('2022-09-30T00:00:00.000Z') },
      },
    ]);

    const report = await runImport({ file, apply: new Set(ALL_IMPORT_ACTIONS), actorId: adminId });
    expect(report.counts.imported).toBe(1);

    const employee = await employeeRepository.findByCodeSystem('9930857');
    expect(employee?.status).toBe('exited');
    // `انقطاع` is absconding — the company ended it, so a termination rather than a resignation.
    expect(employee?.exit?.type).toBe('termination');
    expect(employee?.exit?.effectiveDate.toISOString()).toBe('2022-09-30T00:00:00.000Z');
    // Nobody recorded a rehire decision in 2022, so none is invented; the company decides later.
    expect(employee?.exit?.eligibleForRehire).toBe(true);
    expect(employee?.employmentPeriods).toHaveLength(1);
    expect(employee?.employmentPeriods[0]?.exitedAt).not.toBeNull();
  }, 240_000);

  /**
   * The counter has to end up past everything the import used, or the next real hire is allocated
   * `0001` and collides with an imported employee on `ux_code` — an import that looked fine and
   * hiring that breaks the following week.
   */
  it('raises the global counter past every imported number', async () => {
    const file = join(dir, 'high.xlsx');
    await writeWorkbook(
      file,
      [{ code: '9912717', nationalId: nextNationalId(), name: 'سعيد فتحي', hired: new Date('2021-05-01T00:00:00.000Z'), site: 'المهندسين' }],
      [],
    );
    await runImport({ file, apply: new Set(ALL_IMPORT_ACTIONS), actorId: adminId });
    expect(Number(await nextEmployeeNumber())).toBeGreaterThan(2717);
  }, 240_000);

  /**
   * And it only ever raises. A second import whose highest number is LOWER must not wind the
   * counter back — that would hand out a number somebody already holds, which is the one thing a
   * sequence must never do.
   */
  it('never winds the counter backwards on a later, lower import', async () => {
    const before = Number(await nextEmployeeNumber());
    const file = join(dir, 'low.xlsx');
    await writeWorkbook(
      file,
      [{ code: '9910007', nationalId: nextNationalId(), name: 'هالة سمير', hired: new Date('2022-02-01T00:00:00.000Z'), site: 'المهندسين' }],
      [],
    );
    await runImport({ file, apply: new Set(ALL_IMPORT_ACTIONS), actorId: adminId });
    expect(Number(await nextEmployeeNumber())).toBeGreaterThan(before);
  }, 240_000);

  /**
   * The catalogue read, proven against a real database.
   *
   * With more than one page of job titles on file, a person whose title sits past the hundredth
   * used to fail: the resolver could not see it, created a second copy, minted its code from the
   * hundred it could see, and hit the unique index. The unit test pins the paging; only this can
   * show the write surviving it.
   */
  it('places somebody whose job title sits past the first page of the catalogue', async () => {
    const scope = {
      scope: 'organization' as const,
      userId: adminId,
      branchId: null,
      departmentId: null,
      sectionId: null,
    };
    const before = (await jobTitleService.list({ page: 1, pageSize: 1, sortDir: 'asc' }, scope)).meta.totalItems;
    // Push the catalogue past one page, so the title this person needs cannot be on the first.
    for (let i = before; i <= 105; i += 1) {
      await jobTitleService.create(
        { code: `JT-PAGE-${i}`, name: { ar: `وظيفة ${i}`, en: `Job ${i}` }, jobGrade: 'G1' },
        adminId,
      );
    }
    const titleName = 'وظيفة 105';

    const file = join(dir, 'past-a-page.xlsx');
    await writeWorkbook(
      file,
      [
        {
          code: '9910310',
          nationalId: nextNationalId(),
          name: 'ياسر منير',
          hired: new Date('2023-01-02T00:00:00.000Z'),
          site: 'المهندسين',
          over: { الوظيفة: titleName },
        },
      ],
      [],
    );
    const report = await runImport({ file, apply: new Set(ALL_IMPORT_ACTIONS), actorId: adminId });
    expect(report.counts.failed).toBe(0);
    expect(report.counts.imported).toBe(1);
    // Matched the title that already existed rather than minting a second copy of it.
    expect(report.counts.jobTitlesCreated).toBe(0);
    expect(await employeeRepository.findByCodeSystem('9910310')).not.toBeNull();
  }, 240_000);

  it('refuses the workbook when a sheet is missing rather than importing half of it', async () => {
    const file = join(dir, 'broken.xlsx');
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Master').addRow(['nothing', 'like', 'the', 'real', 'thing']);
    await wb.xlsx.writeFile(file);
    await expect(runImport({ file, apply: new Set<never>(), actorId: adminId })).rejects.toThrow(
      /does not have the expected layout/u,
    );
  }, 240_000);
});

/**
 * Re-uploading the roster to bring the registry up to date.
 *
 * The property every one of these turns on: THE FILE CAN ONLY ADD OR CORRECT, NEVER ERASE. HR fills
 * gaps in the system by hand — an address typed into a profile, a second phone somebody phoned in —
 * and a monthly roster export carries none of that back. If a blank cell overwrote, each upload
 * would quietly undo a month of that work while reporting nothing.
 */
describe('re-uploading the roster updates what changed and nothing else', () => {
  /**
   * EACH TEST GETS ITS OWN EMPLOYEE, and that is not fastidiousness — it is what the first version
   * of this suite got wrong. Sharing one person made every test depend on the one before it: the
   * fixture writes a value into every column, so a file uploaded to check one field silently
   * reverted whatever the previous test had changed, and two tests failed for a reason that had
   * nothing to do with what they were testing.
   */
  let nextCode = 100060;
  const freshPerson = (over?: Record<string, Cell>): Person => ({
    code: `0${String((nextCode += 1))}`,
    nationalId: nextNationalId(),
    name: 'سامي فؤاد',
    hired: new Date('2021-03-01T00:00:00.000Z'),
    site: 'المهندسين',
    ...(over === undefined ? {} : { over }),
  });

  const upload = async (name: string, people: Person[], write = true) => {
    const file = join(dir, name);
    await writeWorkbook(file, people, []);
    return runImport({ file, apply: new Set(write ? ALL_IMPORT_ACTIONS : []), actorId: adminId });
  };

  /** Create somebody, then hand back a file-builder that restates them with one thing changed. */
  const seed = async (name: string): Promise<{ person: Person; restate: (over?: Record<string, Cell>) => Person }> => {
    const person = freshPerson();
    const created = await upload(`${name}-create.xlsx`, [person]);
    expect(created.counts.imported).toBe(1);
    return {
      person,
      restate: (over) => ({ ...person, ...(over === undefined ? {} : { over }) }),
    };
  };

  it('updates a phone the file states differently, and says whose and which field', async () => {
    const { person, restate } = await seed('phone');
    const report = await upload('phone.xlsx', [restate({ 'رقم الهاتف': '01099887766' })]);
    expect(report.counts.updated).toBe(1);
    expect(report.counts.imported).toBe(0);
    expect(report.updates[0]?.code).toBe(person.code);
    expect(report.updates[0]?.changes.map((c) => c.path)).toEqual(['personal.contact.primaryPhone']);

    const after = await employeeRepository.findByCodeSystem(person.code);
    expect(after?.personal.contact.primaryPhone).toBe('01099887766');
  }, 240_000);

  /** THE ONE THAT MATTERS. Everything else here is in service of it. */
  it('leaves a field the system holds and the file leaves blank completely alone', async () => {
    const { person, restate } = await seed('blank');
    const before = await employeeRepository.findByCodeSystem(person.code);
    expect(before?.personal.education?.institution).toBe('جامعة القاهره');

    // A file with the education and insurance columns emptied — the exact shape of the partial
    // export an HR team actually sends round.
    const report = await upload('blank.xlsx', [
      restate({ 'المؤهل الدراسي': null, 'مؤهلات اخرى': null, 'الرقم التاميني': null, 'الاجر الشامل': null }),
    ]);

    const after = await employeeRepository.findByCodeSystem(person.code);
    expect(after?.personal.education?.institution).toBe('جامعة القاهره');
    expect(after?.personal.education?.graduationYear).toBe(2004);
    expect(after?.insurance?.insuranceNumber).toBe('17987259');
    expect(after?.insurance?.grossWage).toBe(12600);
    expect(report.counts.updated).toBe(0);
    expect(report.counts.unchanged).toBe(1);
  }, 240_000);

  /** The reason the button exists: the file is the roster, so where somebody sits moves with it. */
  it('moves somebody to the department the file now puts them in', async () => {
    const { person, restate } = await seed('move');
    const report = await upload('move.xlsx', [restate({ الإدارة: 'الامن', القسم: null })]);
    expect(report.counts.updated).toBe(1);
    const paths = report.updates[0]?.changes.map((c) => c.path) ?? [];
    // Both the employment block and the top-level mirror the list reads — one without the other
    // and the profile and the list would disagree about where the person works.
    expect(paths).toContain('employment.departmentId');
    expect(paths).toContain('departmentId');

    const after = await employeeRepository.findByCodeSystem(person.code);
    expect(String(after?.departmentId)).toBe(String(after?.employment.departmentId));
    // The section went with it: the file places them in a department that names none.
    expect(after?.sectionId).toBeNull();
  }, 240_000);

  it('writes nothing at all in preview mode, but reports the same change it would make', async () => {
    const { person, restate } = await seed('preview');
    const preview = await upload('preview.xlsx', [restate({ الديانة: 'مسيحي' })], false);
    expect(preview.mode).toBe('dry-run');
    expect(preview.counts.updated).toBe(1);
    expect(preview.updates[0]?.changes.map((c) => c.path)).toEqual(['personal.religion']);

    const after = await employeeRepository.findByCodeSystem(person.code);
    expect(after?.personal.religion).not.toBe('مسيحي');
  }, 240_000);

  /** Re-identifying a human being is not something a spreadsheet cell gets to do silently. */
  it('refuses a National ID that disagrees with the one on file, and names the person', async () => {
    const { person, restate } = await seed('nid');
    const report = await upload('nid.xlsx', [restate({ 'الرقم القومى': nextNationalId() })]);
    expect(
      report.refused.some((r) => r.code === person.code && r.path === 'personal.nationalId'),
    ).toBe(true);

    const after = await employeeRepository.findByCodeSystem(person.code);
    expect(after?.personal.nationalId).toBe(person.nationalId);
  }, 240_000);

  it('adds somebody new in the same run that updates everybody else', async () => {
    const { person, restate } = await seed('mixed');
    const newcomer = freshPerson();
    const report = await upload('mixed.xlsx', [restate({ الديانة: 'مسلم' }), newcomer]);
    expect(report.counts.imported).toBe(1);
    expect(report.counts.updated).toBe(1);
    expect(report.additions.map((a) => a.code)).toEqual([newcomer.code]);
    expect(report.additions[0]?.serving).toBe(true);
    expect(await employeeRepository.findByCodeSystem(newcomer.code)).not.toBeNull();
    expect((await employeeRepository.findByCodeSystem(person.code))?.personal.religion).toBe('مسلم');
  }, 240_000);

  /** Somebody the file has nothing to say about is none of the file's business. */
  it('leaves an employee who is not in the file untouched', async () => {
    const { person } = await seed('absent');
    const before = await employeeRepository.findByCodeSystem(person.code);

    await upload('absent.xlsx', [freshPerson()]);

    const after = await employeeRepository.findByCodeSystem(person.code);
    expect(after?.personal.contact.primaryPhone).toBe(before?.personal.contact.primaryPhone);
    // Not merely equal-looking: the document was never written at all.
    expect(String(after?.updatedAt)).toBe(String(before?.updatedAt));
  }, 240_000);
});

/**
 * The Resignation sheet acting on somebody who is already in the registry — and the fact that each
 * kind of write is agreed to separately.
 *
 * The exit is the one that has to be right: it changes a person's status, closes their employment,
 * and is what payroll and settlement read. It must happen when the file says so, must not happen
 * when the operator did not ask for it, and must never rewrite the hire date on the way past.
 */
describe('recording that a leaver has left, and only what was agreed to', () => {
  let nextCode = 100090;
  const freshPerson = (over?: Record<string, Cell>): Person => ({
    code: `0${String((nextCode += 1))}`,
    nationalId: nextNationalId(),
    name: 'هشام لطفي',
    hired: new Date('2019-04-01T00:00:00.000Z'),
    site: 'المهندسين',
    ...(over === undefined ? {} : { over }),
  });

  const run = async (
    name: string,
    master: Person[],
    resignation: Person[],
    apply: readonly ImportAction[],
  ) => {
    const file = join(dir, name);
    await writeWorkbook(file, master, resignation);
    return runImport({ file, apply: new Set(apply), actorId: adminId });
  };

  /** Create somebody who is serving, then hand back the row that says they resigned. */
  const seedServing = async (name: string) => {
    const person = freshPerson();
    const created = await run(`${name}-create.xlsx`, [person], [], ALL_IMPORT_ACTIONS);
    expect(created.counts.imported).toBe(1);
    // On duty here while that employment was running: entered in the system before they left.
    await enteredOn(person.code, '2025-01-01');
    const leaver: Person = {
      ...person,
      exit: { reason: 'استقالة', date: new Date('2025-08-31T00:00:00.000Z') },
    };
    return { person, leaver };
  };

  /**
   * Two thirds of the workbook is the Resignation sheet, so most people it ADDS are already gone.
   * The report has to say so: called "a new employee" with nothing beside it, a reader goes looking
   * for them on a list that hides exited people by default and concludes they were never added.
   * That is exactly what happened with the first three the go-live could not import.
   */
  it('marks somebody added straight from the Resignation sheet as a leaver, not a new colleague', async () => {
    const person = freshPerson();
    const leaver: Person = {
      ...person,
      exit: { reason: 'استقالة', date: new Date('2021-02-28T00:00:00.000Z') },
    };
    const report = await run('added-leaver.xlsx', [], [leaver], ALL_IMPORT_ACTIONS);
    expect(report.counts.imported).toBe(1);
    expect(report.additions[0]?.code).toBe(person.code);
    expect(report.additions[0]?.serving).toBe(false);

    // And that is what the registry holds — added, and exited.
    const after = await employeeRepository.findByCodeSystem(person.code);
    expect(after).not.toBeNull();
    expect(after?.status).toBe('exited');
  }, 240_000);

  /**
   * ADDING IS TWO DECISIONS. «73 + (…) بس أكتبهم فى رقمين مختلفين»: a newcomer on duty and a person
   * who joined and left before anybody entered them are two numbers on the screen and two switches,
   * and each switch must write only its own kind. The counts are the whole truth either way —
   * `imported` is everybody new, `importedExited` the part of it from the Resignation sheet.
   */
  it('adds the newcomers on duty, and not the new leavers, when only that was agreed to', async () => {
    const newcomer = freshPerson();
    const gone = freshPerson();
    const leaver: Person = {
      ...gone,
      exit: { reason: 'استقالة', date: new Date('2026-09-15T00:00:00.000Z') },
    };

    const report = await run('add-on-duty-only.xlsx', [newcomer], [leaver], ['added']);
    expect(report.counts.imported).toBe(2);
    expect(report.counts.importedExited).toBe(1);

    const added = await employeeRepository.findByCodeSystem(newcomer.code);
    expect(added).not.toBeNull();
    expect(added?.status).not.toBe('exited');
    expect(await employeeRepository.findByCodeSystem(gone.code)).toBeNull();
  }, 240_000);

  it('adds the new leavers, and not the newcomers on duty, when only that was agreed to', async () => {
    const newcomer = freshPerson();
    const gone = freshPerson();
    const leaver: Person = {
      ...gone,
      exit: { reason: 'استقالة', date: new Date('2026-09-15T00:00:00.000Z') },
    };

    const report = await run('add-leavers-only.xlsx', [newcomer], [leaver], ['addedExited']);
    expect(report.counts.importedExited).toBe(1);

    expect(await employeeRepository.findByCodeSystem(newcomer.code)).toBeNull();
    expect((await employeeRepository.findByCodeSystem(gone.code))?.status).toBe('exited');
  }, 240_000);

  /**
   * «واللي تم إخلاء طرفهم مفروض 60». Every leaver in the file is counted, including the ones whose
   * exit is already on file — this upload records nothing for them, and the screen says so rather
   * than letting the Resignation sheet and the cards disagree without explanation.
   */
  it('counts a leaver whose exit is already on file, and records nothing new for them', async () => {
    const { leaver } = await seedServing('already-gone');
    await run('already-gone-a.xlsx', [], [leaver], ['exited']);

    const again = await run('already-gone-b.xlsx', [], [leaver], []);
    expect(again.counts.exited).toBe(1); // a leaver in the file
    expect(again.counts.exits).toBe(0); // nothing left to record
    expect(again.counts.alreadyExited).toBe(1);
    expect(again.counts.importedExited).toBe(0);
  }, 240_000);

  it('counts a leaver the registry still has on the books, and says when they left', async () => {
    const { person, leaver } = await seedServing('exit-count');
    const preview = await run('exit-count.xlsx', [], [leaver], []);
    expect(preview.counts.exits).toBe(1);
    expect(preview.exits[0]?.code).toBe(person.code);
    expect(preview.exits[0]?.effectiveDate).toBe('2025-08-31');

    // A preview writes nothing, exits included.
    expect((await employeeRepository.findByCodeSystem(person.code))?.status).not.toBe('exited');
  }, 240_000);

  it('records the exit when that is what was agreed to', async () => {
    const { person, leaver } = await seedServing('exit-apply');
    const report = await run('exit-apply.xlsx', [], [leaver], ['exited']);
    expect(report.counts.exits).toBe(1);

    const after = await employeeRepository.findByCodeSystem(person.code);
    expect(after?.status).toBe('exited');
    expect(after?.exit?.effectiveDate?.toISOString().slice(0, 10)).toBe('2025-08-31');
    // The open period was CLOSED, not appended to — one spell, now ended.
    expect(after?.employmentPeriods).toHaveLength(1);
    expect(after?.employmentPeriods[0]?.exitedAt?.toISOString().slice(0, 10)).toBe('2025-08-31');
    // And the hire date is the registry's, untouched by the sheet.
    expect(after?.hiredAt.toISOString().slice(0, 10)).toBe('2019-04-01');
  }, 240_000);

  /**
   * A leaver's last row can name a section the system never had. Only the people being written have
   * their units created: the leaver gets a real section, the newcomer nobody agreed to gets none.
   */
  it('records an exit whose row names a new section, and creates nothing for people left out', async () => {
    const { person, leaver } = await seedServing('exit-new-section');
    const newcomer = freshPerson({ القسم: 'قسم لم يُوافَق عليه' });
    const gone = { ...leaver, over: { القسم: 'قسم الخزائن الجديد' } };

    const report = await run('exit-new-section.xlsx', [newcomer], [gone], ['exited']);
    expect(report.rejected).toEqual([]);
    expect(report.counts).toMatchObject({ exits: 1, failed: 0, sectionsCreated: 1 });

    const after = await employeeRepository.findByCodeSystem(person.code);
    expect(after?.status).toBe('exited');
    expect(String(after?.employment.sectionId)).toMatch(/^[0-9a-f]{24}$/);
  }, 240_000);

  /** THE POINT OF THE TOGGLES: a group nobody selected is reported and not written. */
  it('leaves the exit alone when only additions were agreed to', async () => {
    const { person, leaver } = await seedServing('exit-unpicked');
    const report = await run('exit-unpicked.xlsx', [], [leaver], ['added']);
    expect(report.counts.exits).toBe(1);
    expect((await employeeRepository.findByCodeSystem(person.code))?.status).not.toBe('exited');
  }, 240_000);

  it('is idempotent — a second run finds nobody left to exit', async () => {
    const { leaver } = await seedServing('exit-twice');
    await run('exit-twice-a.xlsx', [], [leaver], ['exited']);
    const again = await run('exit-twice-b.xlsx', [], [leaver], ['exited']);
    expect(again.counts.exits).toBe(0);
  }, 240_000);

  /** Bringing somebody back is a decision with a date, a job and an eligibility check behind it. */
  it('refuses to un-exit somebody the file has gone back to listing as serving', async () => {
    const { person, leaver } = await seedServing('exit-rehire');
    await run('exit-rehire-a.xlsx', [], [leaver], ['exited']);

    const report = await run('exit-rehire-b.xlsx', [person], [], ALL_IMPORT_ACTIONS);
    expect(report.refused.some((r) => r.code === person.code && r.path === 'status')).toBe(true);
    expect((await employeeRepository.findByCodeSystem(person.code))?.status).toBe('exited');
  }, 240_000);

  it('updates nobody when updates were not agreed to', async () => {
    const person = freshPerson();
    await run('pick-create.xlsx', [person], [], ALL_IMPORT_ACTIONS);
    const changed = { ...person, over: { 'رقم الهاتف': '01055443322' } };

    const report = await run('pick-skip.xlsx', [changed], [], ['added']);
    expect(report.counts.updated).toBe(1);
    expect((await employeeRepository.findByCodeSystem(person.code))?.personal.contact.primaryPhone).toBe(
      '01000000123',
    );

    // And writes them once it is.
    await run('pick-do.xlsx', [changed], [], ['updated']);
    expect((await employeeRepository.findByCodeSystem(person.code))?.personal.contact.primaryPhone).toBe(
      '01055443322',
    );
  }, 240_000);

  /**
   * The company's first employee was inserted by hand with `insurance: null`. A dotted `$set` into
   * null is a MongoDB ERROR — the write fails for that person — so the block has to be written
   * whole. Proven here rather than only in the unit test, because the unit test cannot see MongoDB
   * refuse the write.
   */
  it('gives an employee with no insurance file a whole block rather than failing the write', async () => {
    const person = freshPerson();
    await run('block-create.xlsx', [person], [], ALL_IMPORT_ACTIONS);
    await EmployeeModel.collection.updateOne(
      { code: person.code },
      { $set: { insurance: null, officer: null } },
    );

    const report = await run('block-fill.xlsx', [person], [], ['updated']);
    expect(report.counts.failed).toBe(0);
    const after = await employeeRepository.findByCodeSystem(person.code);
    expect(after?.insurance?.insuranceNumber).toBe('17987259');
    // Complete, not a fragment: the fields the sheet did not carry are present and null.
    expect(after?.insurance).toHaveProperty('occupationCode');
  }, 240_000);
});

/**
 * «الأسماء دى لموظفين مشيوا .. فى منهم رجع وفى لأ .. ولو كانوا رجعوا طبعاً مش هينهي خدمتهم .. هيتضاف بس فى
 * الـ History بتاعهم .. ولو مشيوا خالص مرجعوش هيتضافوا انهم مشيوا». A list of everybody who ever left, uploaded
 * over a registry where some of them are at work: it used to end the service of every one of those.
 */
describe('somebody the file says left, who may have come back', () => {
  let nextCode = 9940000;
  const freshPerson = (hired: string): Person => ({
    code: String((nextCode += 1)),
    nationalId: nextNationalId(),
    name: 'هشام لطفي',
    hired: new Date(`${hired}T00:00:00.000Z`),
    site: 'المهندسين',
  });
  /** The row of an employment that ended. */
  const left = (person: Person, hired: string, exited: string, over?: Partial<Person>): Person => ({
    ...person,
    hired: new Date(`${hired}T00:00:00.000Z`),
    exit: { reason: 'استقالة', date: new Date(`${exited}T00:00:00.000Z`) },
    // What an old row says of somebody's phone and job is what they were then.
    over: { 'رقم الهاتف': '01000000999', الوظيفة: 'سائق', 'رخصة السلاح': 'شخصي' },
    ...over,
  });

  const run = async (
    name: string,
    master: Person[],
    resignation: Person[],
    apply: readonly ImportAction[],
  ) => {
    const file = join(dir, name);
    await writeWorkbook(file, master, resignation);
    return runImport({ file, apply: new Set(apply), actorId: adminId });
  };
  /** On duty since `hired`, and in the system since `entered`. */
  const onDuty = async (name: string, hired: string, entered = '2026-10-01') => {
    const person = freshPerson(hired);
    const created = await run(`${name}-create.xlsx`, [person], [], ['added']);
    expect(created.counts.imported).toBe(1);
    await enteredOn(person.code, entered);
    return person;
  };
  const recordOf = async (code: string) => {
    const doc = await EmployeeModel.collection.findOne({ code });
    if (doc === null) throw new Error(`no ${code}`);
    return doc;
  };
  const periodsOf = async (code: string) =>
    (
      (await recordOf(code))['employmentPeriods'] as {
        hiredAt: Date;
        exitedAt: Date | null;
        exitType: string | null;
      }[]
    ).map((p) => [
      p.hiredAt.toISOString().slice(0, 10),
      p.exitedAt?.toISOString().slice(0, 10) ?? null,
      p.exitType,
    ]);

  const licencesOf = async (code: string) => {
    const id = String((await recordOf(code))._id);
    const held = await securityWeaponLicenseRepository.listByEmployeesSystem([id]);
    return (held.get(id) ?? []).map((licence) => licence.ownership);
  };

  it('adds the old employment of somebody who came back, and touches nothing else about them', async () => {
    const person = await onDuty('came-back', '2024-02-01');
    const before = await recordOf(person.code);
    const file = [left(person, '2019-01-01', '2021-02-28')];

    const preview = await run('came-back-a.xlsx', [], file, []);
    expect(preview.counts).toMatchObject({ history: 1, exits: 0, updated: 0, failed: 0 });
    expect(preview.history).toEqual([
      {
        code: person.code,
        name: person.name,
        serving: true,
        periods: [{ from: '2019-01-01', to: '2021-02-28' }],
      },
    ]);
    expect(await recordOf(person.code)).toEqual(before);

    // EVERY switch on, the way the window opens: their service must not end on any of them.
    const applied = await run('came-back-b.xlsx', [], file, ALL_IMPORT_ACTIONS);
    expect(applied.counts).toMatchObject({ history: 1, exits: 0, updated: 0, failed: 0 });

    const after = await recordOf(person.code);
    expect(await periodsOf(person.code)).toEqual([
      ['2019-01-01', '2021-02-28', 'resignation'],
      ['2024-02-01', null, null],
    ]);
    const rest = ({ employmentPeriods, updatedAt, updatedBy, ...doc }: Record<string, unknown>) => {
      void [employmentPeriods, updatedAt, updatedBy];
      return doc;
    };
    expect(rest(after)).toEqual(rest(before));

    // The licence on the old row is not one they carry today: theirs is still the company's alone.
    expect(await licencesOf(person.code)).toEqual(['company']);
  }, 240_000);

  it('files no licence off a row that is not about today, whoever its code belongs to now', async () => {
    const person = await onDuty('old-licence', '2024-02-01');
    const holder = await onDuty('old-licence-holder', '2024-02-01');
    const gone = freshPerson('2019-01-01');
    const report = await run(
      'old-licence.xlsx',
      [],
      [
        // Refused before it is anybody's: the reason is blank.
        left(person, '2019-01-01', '2021-02-28', {
          exit: { reason: '', date: new Date('2021-02-28T00:00:00.000Z') },
        }),
        // An employment before their last, under a code somebody else has now.
        left(gone, '2015-01-01', '2016-12-31', { code: holder.code }),
        left(gone, '2019-01-01', '2021-02-28'),
      ],
      ALL_IMPORT_ACTIONS,
    );
    expect(report.counts).toMatchObject({ importedExited: 1, exits: 0, history: 0 });
    expect(report.rejected).toHaveLength(1);
    expect(await licencesOf(person.code)).toEqual(['company']);
    expect(await licencesOf(holder.code)).toEqual(['company']);
    // The last row of whoever is added is still about them.
    expect(await licencesOf(gone.code)).toEqual(['personal']);
  }, 240_000);

  it('is idempotent — the same file again finds the history already there', async () => {
    const person = await onDuty('came-back-twice', '2024-02-01');
    const file = [left(person, '2019-01-01', '2021-02-28')];
    await run('came-back-twice-a.xlsx', [], file, ['history']);

    const again = await run('came-back-twice-b.xlsx', [], file, ALL_IMPORT_ACTIONS);
    expect(again.counts).toMatchObject({
      history: 0,
      exits: 0,
      updated: 0,
      unchanged: 1,
      alreadyExited: 1,
    });
    expect(await periodsOf(person.code)).toHaveLength(2);
  }, 240_000);

  it('writes no history when that was not agreed to', async () => {
    const person = await onDuty('history-unpicked', '2024-02-01');
    const file = [left(person, '2019-01-01', '2021-02-28')];
    const report = await run('history-unpicked.xlsx', [], file, [
      'addedExited',
      'exited',
      'updated',
    ]);
    expect(report.counts.history).toBe(1);
    expect(await periodsOf(person.code)).toEqual([['2024-02-01', null, null]]);
  }, 240_000);

  it('finds somebody who came back under a new code by their National ID, and keeps that code', async () => {
    const person = await onDuty('new-code', '2024-02-01');
    const old = freshPerson('2019-01-01');
    const file = [
      left(person, '2015-03-01', '2016-06-30', { code: old.code }),
      left(person, '2019-01-01', '2021-02-28', { code: old.code }),
    ];
    const report = await run('new-code.xlsx', [], file, ALL_IMPORT_ACTIONS);
    expect(report.counts).toMatchObject({ people: 1, history: 1, imported: 0, failed: 0 });
    expect(report.history[0]?.code).toBe(person.code);

    expect(await employeeRepository.findByCodeSystem(old.code)).toBeNull();
    expect((await recordOf(person.code))['status']).toBe('active');
    expect(await periodsOf(person.code)).toEqual([
      ['2015-03-01', '2016-06-30', 'resignation'],
      ['2019-01-01', '2021-02-28', 'resignation'],
      ['2024-02-01', null, null],
    ]);
  }, 240_000);

  it('keeps the current employment of a record that has no periods yet', async () => {
    const person = await onDuty('no-periods', '2024-02-01');
    await EmployeeModel.collection.updateOne(
      { code: person.code },
      { $set: { employmentPeriods: [] } },
    );
    await run('no-periods.xlsx', [], [left(person, '2019-01-01', '2021-02-28')], ['history']);
    expect(await periodsOf(person.code)).toEqual([
      ['2019-01-01', '2021-02-28', 'resignation'],
      ['2024-02-01', null, null],
    ]);
  }, 240_000);

  it('records that somebody left who never came back, and the employment before that one', async () => {
    const person = await onDuty('left-for-good', '2022-05-01');
    const file = [
      left(person, '2019-01-01', '2021-02-28'),
      left(person, '2022-05-01', '2026-11-15'),
    ];
    const report = await run('left-for-good.xlsx', [], file, ALL_IMPORT_ACTIONS);
    expect(report.counts).toMatchObject({ exits: 1, history: 0, failed: 0 });
    const after = await recordOf(person.code);
    expect(after['status']).toBe('exited');
    expect(await periodsOf(person.code)).toEqual([
      ['2019-01-01', '2021-02-28', 'resignation'],
      ['2022-05-01', '2026-11-15', 'resignation'],
    ]);
  }, 240_000);

  it('never ends the service of somebody entered here after the day the file says they left', async () => {
    const person = await onDuty('unsettled', '2019-01-01');
    const before = await recordOf(person.code);
    const report = await run(
      'unsettled.xlsx',
      [],
      [left(person, '2019-01-01', '2021-02-28')],
      ALL_IMPORT_ACTIONS,
    );
    expect(report.counts).toMatchObject({ exits: 0, history: 0, updated: 0, failed: 1 });
    expect(report.rejected[0]?.reason.ar).toContain(person.name);
    expect(report.rejected[0]?.reason.ar).toContain('28/02/2021');
    expect(await recordOf(person.code)).toEqual(before);
  }, 240_000);

  it('never ends the service of somebody who has scanned since the day the file says they left', async () => {
    const person = await onDuty('scanned', '2019-01-01');
    const { _id } = await recordOf(person.code);
    const scan = async (iso: string) =>
      AttendancePunchModel.create({ employeeId: _id, at: new Date(iso), source: 'device' });
    const file = [left(person, '2019-01-01', '2026-11-15')];

    // The morning after is a night shift going home.
    await scan('2026-11-16T05:00:00.000Z');
    expect((await run('scanned-a.xlsx', [], file, [])).counts.exits).toBe(1);

    await scan('2026-11-20T06:00:00.000Z');
    const report = await run('scanned-b.xlsx', [], file, ALL_IMPORT_ACTIONS);
    expect(report.counts).toMatchObject({ exits: 0, failed: 1 });
    expect(report.rejected[0]?.reason.ar).toContain('20/11/2026');
    expect((await recordOf(person.code))['status']).toBe('active');
  }, 240_000);

  it('never ends the service of somebody on duty under another code, or of whoever holds the code now', async () => {
    const recoded = await onDuty('recoded', '2019-01-01');
    const holder = await onDuty('holder', '2019-01-01');
    const stranger = freshPerson('2019-01-01');
    const report = await run(
      'other-codes.xlsx',
      [],
      [
        left(recoded, '2019-01-01', '2026-11-15', { code: freshPerson('2019-01-01').code }),
        left(stranger, '2019-01-01', '2026-11-15', { code: holder.code }),
      ],
      ALL_IMPORT_ACTIONS,
    );
    expect(report.counts).toMatchObject({ exits: 0, imported: 0, failed: 2 });
    const reasons = report.rejected.map((r) => r.reason.ar).join('\n');
    expect(reasons).toContain(recoded.code);
    expect(reasons).toContain(`الكود ${holder.code} مسجَّل في النظام لشخص آخر`);
    for (const { code } of [recoded, holder]) {
      expect((await recordOf(code))['status']).toBe('active');
      expect(await periodsOf(code)).toEqual([['2019-01-01', null, null]]);
    }
  }, 240_000);

  it('never ends a service on an exit that has not come yet', async () => {
    const person = await onDuty('not-yet', '2019-01-01');
    const before = await recordOf(person.code);
    const next = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
    const file = [
      left(person, '2019-01-01', next),
      left(freshPerson('2019-01-01'), '2019-01-01', next),
    ];
    const report = await run('not-yet.xlsx', [], file, ALL_IMPORT_ACTIONS);
    expect(report.counts).toMatchObject({ exits: 0, importedExited: 0, failed: 2 });
    expect(report.rejected[0]?.reason.ar).toContain('لم يأتِ بعد');
    expect(await recordOf(person.code)).toEqual(before);
  }, 240_000);

  it('never ends the second of two employments on a late date for the first', async () => {
    const person = await onDuty('late-date', '2026-11-20');
    const on = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
    await EmployeeModel.collection.updateOne(
      { code: person.code },
      {
        $set: {
          employmentPeriods: [
            { hiredAt: on('2019-01-01'), exitedAt: on('2026-11-10'), exitType: 'resignation' },
            { hiredAt: on('2026-11-20'), exitedAt: null, exitType: null },
          ],
        },
      },
    );
    const before = await recordOf(person.code);
    const file = [left(person, '2019-01-01', '2026-11-25')];
    const report = await run('late-date.xlsx', [], file, ALL_IMPORT_ACTIONS);
    expect(report.counts).toMatchObject({ exits: 0, history: 0, failed: 1 });
    for (const date of ['10/11/2026', '20/11/2026', '25/11/2026']) {
      expect(report.rejected[0]?.reason.ar).toContain(date);
    }
    expect(await recordOf(person.code)).toEqual(before);
  }, 240_000);

  it('goes by a code alone only when the name on it is the same', async () => {
    const holder = await onDuty('no-id', '2022-01-01');
    const before = await recordOf(holder.code);
    const row = left(holder, '2022-01-01', '2026-11-15', { nationalId: '' });

    const other = { ...row, name: 'منير فوزي' };
    const report = await run('no-id-other.xlsx', [], [other], ALL_IMPORT_ACTIONS);
    expect(report.counts).toMatchObject({ exits: 0, failed: 1 });
    expect(report.rejected[0]?.reason.ar).toContain(`باسم «${holder.name}»`);
    expect(await recordOf(holder.code)).toEqual(before);

    // Written another way, it is still their name.
    const same = { ...row, name: 'هشام  لطفى' };
    expect((await run('no-id-same.xlsx', [], [same], [])).counts.exits).toBe(1);
  }, 240_000);

  it('makes a new section once, for all of its people read at the same time', async () => {
    const people = Array.from({ length: 10 }, () =>
      left(freshPerson('2019-01-01'), '2019-01-01', '2021-02-28', {
        over: { الإدارة: 'إدارة قديمة', القسم: 'قسم قديم', الوظيفة: 'وظيفة قديمة' },
      }),
    );
    const report = await run('one-section.xlsx', [], people, ['addedExited']);
    expect(report.rejected).toEqual([]);
    expect(report.counts).toMatchObject({
      importedExited: 10,
      departmentsCreated: 1,
      sectionsCreated: 1,
      jobTitlesCreated: 1,
    });
    // In the file's order, whoever was written first.
    expect(report.additions.map((a) => a.code)).toEqual(people.map((p) => p.code));
  }, 240_000);

  it('gives a code two people claim to the first of them, and names it to the second', async () => {
    const first = freshPerson('2019-01-01');
    const second = { ...freshPerson('2019-01-01'), code: first.code };
    const file = [first, second].map((p) => left(p, '2019-01-01', '2021-02-28'));
    // The preview says what the apply will do, with nobody on record yet.
    for (const actions of [[], ['addedExited']] as const) {
      const report = await run('one-code.xlsx', [], file, actions);
      expect(report.counts).toMatchObject({ importedExited: 1, failed: 1 });
      expect(report.rejected[0]?.reason.ar).toContain(`الكود ${first.code} وارد في الملف لشخص آخر`);
    }
    const kept = (await recordOf(first.code))['personal'] as { nationalId: string };
    expect(kept.nationalId).toBe(first.nationalId);
  }, 240_000);

  it('adds an earlier employment of somebody already gone, and leaves their exit as it is', async () => {
    const person = freshPerson('2022-05-01');
    await run('gone-a.xlsx', [], [left(person, '2022-05-01', '2024-03-31')], ['addedExited']);
    const before = await recordOf(person.code);
    const report = await run(
      'gone-b.xlsx',
      [],
      [left(person, '2019-01-01', '2021-02-28')],
      ALL_IMPORT_ACTIONS,
    );
    expect(report.counts).toMatchObject({ history: 1, updated: 0, failed: 0 });
    expect(report.history[0]?.serving).toBe(false);

    const after = await recordOf(person.code);
    expect(after['exit']).toEqual(before['exit']);
    expect(after['hiredAt']).toEqual(before['hiredAt']);
    expect(await periodsOf(person.code)).toEqual([
      ['2019-01-01', '2021-02-28', 'resignation'],
      ['2022-05-01', '2024-03-31', 'resignation'],
    ]);
  }, 240_000);

  it('makes a later employment of somebody already gone the one they left last', async () => {
    const person = freshPerson('2019-01-01');
    await run('gone-later-a.xlsx', [], [left(person, '2019-01-01', '2021-02-28')], ['addedExited']);
    await EmployeeModel.collection.updateOne(
      { code: person.code },
      { $set: { 'exit.eligibleForRehire': false } },
    );
    const file = [left(person, '2022-05-01', '2024-03-31')];
    const report = await run('gone-later-b.xlsx', [], file, ['history']);
    expect(report.counts.history).toBe(1);

    const after = await recordOf(person.code);
    expect(after['status']).toBe('exited');
    expect((after['hiredAt'] as Date).toISOString().slice(0, 10)).toBe('2022-05-01');
    const exit = after['exit'] as { effectiveDate: Date; eligibleForRehire: boolean };
    expect(exit.effectiveDate.toISOString().slice(0, 10)).toBe('2024-03-31');
    // Whoever decided they are not to be rehired decided it about the person.
    expect(exit.eligibleForRehire).toBe(false);

    // The older of the two rows says nothing about them any more.
    const old = await run(
      'gone-later-c.xlsx',
      [],
      [left(person, '2019-01-01', '2021-02-28')],
      ALL_IMPORT_ACTIONS,
    );
    expect(old.counts).toMatchObject({ history: 0, updated: 0, unchanged: 1, alreadyExited: 1 });
  }, 240_000);
});

/**
 * «باجى أضيف الناس دى بيطلعلى مشاكل ليهم .. منهم ناس أصلاً فى دورة التوظيف .. عايزك تعديهم وتعينهم
 * ببياناتهم». The company hired them, gave them codes and put them in its own workbook while their
 * recruitment files stayed open, and every upload refused them after previewing them as new.
 */
describe('hiring somebody whose recruitment file is still open', () => {
  let nextCode = 990200;
  let nextPhone = 200;
  const everywhere: ScopeSelector = {
    scope: 'organization',
    userId: '',
    branchId: null,
    departmentId: null,
    sectionId: null,
  };
  const hr = (): AuthContext => ({
    userId: adminId,
    sessionId: 'test',
    branchId: null,
    departmentId: null,
    sectionId: null,
    locale: 'ar',
    permissions: {},
    permissionVersion: 0,
    isPrivileged: true,
  });

  const freshPerson = (over?: Record<string, Cell>): Person => ({
    code: `9${String((nextCode += 1))}`,
    nationalId: nextNationalId(),
    name: 'سامح رجب فؤاد',
    hired: new Date('2026-11-01T00:00:00.000Z'),
    site: 'المهندسين',
    ...(over === undefined ? {} : { over }),
  });

  /** The person's open recruitment file, knowing things the workbook may leave blank. */
  const apply = async (person: Person) =>
    applicantService.register(hr(), {
      intakeChannel: 'internal',
      identity: {
        nationalId: person.nationalId,
        fullNameAr: 'سامح رجب',
        fullNameEn: 'Sameh Ragab',
        nationality: 'Egyptian',
        religion: 'مسلم',
      },
      contact: {
        primaryPhone: `01000000${String((nextPhone += 1))}`,
        email: `candidate-${String(nextPhone)}@example.com`,
      },
      experience: [{ employer: 'شركة سابقة', position: 'سائق' }],
    } as unknown as RegisterApplicant);

  const run = async (
    name: string,
    master: Person[],
    actions: readonly ImportAction[],
    resignation: Person[] = [],
  ) => {
    const file = join(dir, name);
    await writeWorkbook(file, master, resignation);
    return runImport({ file, apply: new Set(actions), actorId: adminId });
  };

  it('previews them under their own number, naming the file, and writes nothing', async () => {
    const person = freshPerson();
    const applicant = await apply(person);
    const report = await run('pipeline-preview.xlsx', [person, freshPerson()], []);

    expect(report.counts.fromRecruitment).toBe(1);
    expect(report.recruitmentHires).toEqual([
      // The two names differ, and the ID alone matched them: the preview shows the file's.
      {
        code: person.code,
        name: person.name,
        applicantCode: applicant.code,
        applicantName: applicant.fullNameAr,
      },
    ]);
    // Not among the plain newcomers, and nobody is refused.
    expect(report.counts.imported).toBe(1);
    expect(report.counts.failed).toBe(0);
    expect(await employeeRepository.findByCodeSystem(person.code)).toBeNull();
    expect((await applicantService.findByIdSystem(String(applicant._id)))?.status).toBe('new');
  }, 240_000);

  it('leaves them alone when only the newcomers were agreed to', async () => {
    const person = freshPerson();
    const applicant = await apply(person);
    const report = await run('pipeline-not-agreed.xlsx', [person], ['added']);

    expect(report.counts.fromRecruitment).toBe(1);
    expect(await employeeRepository.findByCodeSystem(person.code)).toBeNull();
    expect((await applicantService.findByIdSystem(String(applicant._id)))?.status).toBe('new');
  }, 240_000);

  it('hires them with the workbook’s data, fills its blanks, and closes the file as hired', async () => {
    const person = freshPerson({ 'رقم الهاتف': null });
    const applicant = await apply(person);
    const id = String(applicant._id);
    expect(await ScreeningModel.countDocuments({ applicantId: applicant._id, status: 'waiting' })).toBe(1);
    const card = await fileService.upload(
      hr(),
      {
        moduleId: 'hr',
        entityType: 'applicant',
        entityId: id,
        categoryId: await resolveNationalIdCardCategoryId(),
        visibility: 'private',
        tags: ['front'],
      } as unknown as Parameters<typeof fileService.upload>[1],
      { originalName: 'card.png', mime: 'image/png', size: 8, buffer: Buffer.from('89504e470d0a1a0a', 'hex') },
    );

    const report = await run('pipeline-hire.xlsx', [person], ['fromRecruitment']);
    expect(report.rejected).toEqual([]);
    expect(report.counts.fromRecruitment).toBe(1);

    const employee = await employeeRepository.findByCodeSystem(person.code);
    // The workbook's: its code, its name, its start date, its marital status.
    expect(employee?.personal.fullNameAr).toBe(person.name);
    expect(employee?.hiredAt.toISOString()).toBe(person.hired.toISOString());
    expect(employee?.personal.maritalStatus).toBe('married');
    expect(employee?.status).toBe('active');
    // Blank in the workbook, so the recruitment file answers.
    expect(employee?.personal.contact.primaryPhone).toBe(applicant.contact.primaryPhone);
    expect(employee?.personal.contact.email).toBe(applicant.contact.email);
    expect(employee?.personal.fullNameEn).toBe('Sameh Ragab');
    expect(employee?.personal.searchName).toContain('Sameh Ragab'.toLowerCase());
    expect(employee?.personal.experience[0]?.employer).toBe('شركة سابقة');
    // A hire like any other: linked, and the pipeline closed behind them.
    expect(employee?.origin).toBe('recruitment');
    expect(String(employee?.applicantId)).toBe(id);
    expect(employee?.applicantCode).toBe(applicant.code);
    expect((await applicantService.findByIdSystem(id))?.status).toBe('hired');
    expect(await ScreeningModel.countDocuments({ applicantId: applicant._id, status: 'waiting' })).toBe(0);
    const cards = await fileService.list(
      {
        moduleId: 'hr',
        entityType: EMPLOYEE_NATIONAL_ID_CARD_ENTITY_TYPE,
        entityId: String(employee?._id),
        page: 1,
        pageSize: 5,
        sortDir: 'asc',
      },
      everywhere,
      { ...hr(), permissions: { 'employee.view': 'organization' } },
    );
    expect(cards.items.map((f) => f.checksum)).toEqual([card.checksum]);
    // And still an import: no account, so nobody is texted anything.
    expect(employee?.userId).toBeNull();

    const again = await run('pipeline-hire-again.xlsx', [person], ALL_IMPORT_ACTIONS);
    expect(again.counts.fromRecruitment).toBe(0);
    expect(again.counts.unchanged).toBe(1);
  }, 240_000);

  it('announces each hire once, however many are hired together', async () => {
    const heard: string[] = [];
    subscribe('hr.applicant.hired', 'test.hired-once', (event) => {
      heard.push(String((event.payload as { applicantId: string }).applicantId));
    });
    const people = Array.from({ length: 8 }, () => freshPerson());
    const ids: string[] = [];
    for (const person of people) ids.push(String((await apply(person))._id));

    const report = await run('pipeline-together.xlsx', people, ['fromRecruitment']);
    expect(report.rejected).toEqual([]);
    expect(report.counts.fromRecruitment).toBe(8);
    expect(heard.filter((id) => ids.includes(id)).sort()).toEqual([...ids].sort());
  }, 240_000);

  it('takes the pay from an accepted offer, and marks the offer used', async () => {
    // The workbook's one allowance does not wipe out the ones the offer agreed.
    const person = freshPerson({ حافز: 300 });
    const applicant = await apply(person);
    const colleague = await employeeRepository.findByCodeSystem('9910004');
    if (colleague === null) throw new Error('the colleague this offer copies is missing');
    const terms = {
      jobTitleId: colleague.employment.jobTitleId,
      departmentId: colleague.departmentId,
      branchId: colleague.branchId,
      employmentType: 'fullTime' as const,
      salary: { amount: 9000, currency: 'EGP' },
      allowances: [{ name: 'بدل انتقال', amount: 500, currency: 'EGP' }],
      benefits: ['تأمين طبي'],
      probationMonths: 3,
      startDate: person.hired,
      validUntil: new Date('2027-01-01T00:00:00.000Z'),
    };
    const offer = await JobOfferModel.create({
      code: 'JO-2026-990001',
      applicantId: applicant._id,
      applicantCode: applicant.code,
      applicantName: applicant.fullNameAr,
      status: 'accepted',
      terms,
      acceptedSnapshot: { revisionNumber: 1, terms, acceptedAt: new Date() },
    });

    const report = await run('pipeline-offer.xlsx', [person], ['fromRecruitment']);
    expect(report.rejected).toEqual([]);
    const employee = await employeeRepository.findByCodeSystem(person.code);
    expect(employee?.employment.salary).toMatchObject({ amount: 9000, currency: 'EGP' });
    expect(employee?.employment.allowances.map((a) => [a.name, a.amount])).toEqual([
      ['حافز', 300],
      ['بدل انتقال', 500],
    ]);
    expect(employee?.employment.benefits).toEqual(['تأمين طبي']);
    expect(employee?.offerCode).toBe('JO-2026-990001');
    const used = await JobOfferModel.findById(offer._id);
    expect(String(used?.hiredEmployeeId)).toBe(String(employee?._id));
  }, 240_000);

  /** Somebody who left and applied again is a candidate; the workbook only says they are gone. */
  it('never hires somebody the workbook lists as a leaver, and says which file is open', async () => {
    const person = freshPerson();
    const applicant = await apply(person);
    const leaver: Person = {
      ...person,
      exit: { reason: 'استقالة', date: new Date('2026-12-01T00:00:00.000Z') },
    };
    for (const actions of [[], ALL_IMPORT_ACTIONS] as const) {
      const report = await run('pipeline-leaver.xlsx', [], actions, [leaver]);
      expect(report.counts.imported + report.counts.fromRecruitment).toBe(0);
      expect(report.rejected[0]?.reason.ar).toContain(applicant.code);
    }
    expect(await employeeRepository.findByCodeSystem(person.code)).toBeNull();
    expect((await applicantService.findByIdSystem(String(applicant._id)))?.status).toBe('new');
  }, 240_000);

  it('says in the PREVIEW who cannot be added, in Arabic, instead of counting them as new', async () => {
    const valid = nextNationalId();
    const mistyped: Person = { ...freshPerson(), nationalId: `${valid.slice(0, 3)}13${valid.slice(5)}` };
    const employed = await employeeRepository.findByCodeSystem('9910004');
    const secondCode: Person = { ...freshPerson(), nationalId: String(employed?.personal.nationalId) };

    const report = await run('preview-problems.xlsx', [mistyped, secondCode], []);
    expect(report.counts.imported).toBe(0);
    expect(report.counts.failed).toBe(2);
    const reasonOf = (code: string) => report.rejected.find((r) => r.code === code)?.reason.ar;
    expect(reasonOf(mistyped.code)).toContain('الرقم القومي غير صحيح');
    expect(reasonOf(secondCode.code)).toContain('9910004');
  }, 240_000);
});
