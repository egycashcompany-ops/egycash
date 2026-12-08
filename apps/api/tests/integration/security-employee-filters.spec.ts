// «بيانات الموظفين»'s filters, end to end (SEC-1b, the owner's 2026-12-08 asks).
//
// Every one of these is a claim about a QUERY, which is why they need a database:
//
//   · A LIST IS ORed WITHIN ITSELF AND ANDed WITH THE OTHERS. «المهندسين أو طنطا» and «بكالوريوس»
//     means the graduates of either branch — not everybody in either, and not the graduates
//     everywhere. Get the combination wrong and the table is plausible and wrong.
//   · A COMPANY DEPARTMENT IS EVERY BRANCH COPY OF IT. «الصراف الآلى» is a separate record in each
//     branch, so one pick on screen is several ids on the wire; a filter that sent one of them
//     would quietly answer about one branch.
//   · A FILTER NOBODY MATCHES ANSWERS «NOBODY», never «everybody». The screen sends a sentinel id
//     for a remembered department that has since closed, and the register must return an empty
//     page rather than dropping the filter — the second reads as the screen ignoring the reader.
//   · THE OPTIONS ARE WHAT THE REGISTER HOLDS, UNDER THE READER'S OWN SCOPE. A branch manager is
//     not offered another branch's departments, and nobody is offered a qualification no employee
//     has.
//   · THE SEARCH NEVER MATCHES THE NATIONAL ID. It is masked on this screen for everybody without
//     `viewSensitive`; a search that matched it would hand back the digits a prefix at a time.
//     Pinned here because it is a property somebody could «improve» away in one line.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { type SecurityEmployeeDto, type SecurityEmployeeFilterOptionsDto } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { branchService } from '../../src/platform/organization';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { authService } from '../../src/platform/auth';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';

const URL = '/api/v1/security/employees';
const PASSWORD = 'Str0ng#Pass!';
const ACTOR = new Types.ObjectId().toString();
/**
 * The reserved synthetic shape (`scripts/check-secrets.mjs`): born 1990-01-01, a governorate code
 * the validator knows, serial `000S`. Never a number copied from a sheet — this file searches for
 * it, and a real one in a test is a real one in the history.
 */
const NATIONAL_ID = '29001010100001';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
/** Reads the whole company. */
let token: string;
/** Reads the second branch only — its home branch. */
let branchToken: string;

let MOHANDESSIN = new Types.ObjectId();
let TANTA = new Types.ObjectId();
/** «الصراف الآلى», as it exists in each of the two branches — one company department, two rows. */
const ATM_MOH = new Types.ObjectId();
const ATM_TANTA = new Types.ObjectId();
/** «نقل الأموال», in the first branch only. */
const TRANSPORT_MOH = new Types.ObjectId();
const JOB_SPECIALIST = new Types.ObjectId();
const JOB_DRIVER = new Types.ObjectId();

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const auth = (bearer: string): [string, string] => ['Authorization', `Bearer ${bearer}`];

const list = (bearer: string, query: Record<string, unknown> = {}) =>
  request(app)
    .get(URL)
    .query({ page: 1, pageSize: 50, ...query })
    .set(...auth(bearer));

/** The codes a filtered page returns, sorted — what every assertion below compares. */
const codes = async (bearer: string, query: Record<string, unknown> = {}): Promise<string[]> => {
  const res = await list(bearer, query);
  expect(res.status).toBe(200);
  return data<SecurityEmployeeDto[]>(res)
    .map((row) => row.code)
    .sort();
};

let users = 0;
const clerk = async (
  keys: string[],
  scope: 'organization' | 'branch' = 'organization',
  homeBranch: Types.ObjectId | null = null,
): Promise<string> => {
  users += 1;
  const email = `filters${String(users)}@ecms.local`;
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

const plant = async (
  code: string,
  branch: Types.ObjectId,
  department: Types.ObjectId,
  jobTitleId: Types.ObjectId,
  education: string,
  military: string,
  // One per person, varying only the governorate code, and all inside the reserved shape.
  nationalId: string = `29001010${code.slice(-1)}00001`,
  hiredAt: Date = new Date('2024-01-01T00:00:00.000Z'),
): Promise<void> => {
  await EmployeeModel.collection.insertOne({
    _id: new Types.ObjectId(),
    employeeNumber: code.slice(-4),
    code,
    status: 'active',
    personal: {
      fullNameAr: `موظف ${code}`,
      searchName: `موظف ${code}`,
      nationalId,
      birthDate: new Date('1990-03-14T00:00:00.000Z'),
      education: { level: education },
      military: { status: military },
      officialAddress: { line1: 'شارع', city: 'مدينة', governorate: 'محافظة' },
    },
    employment: {
      jobTitleId,
      departmentId: department,
      sectionId: null,
      branchId: branch,
    },
    branchId: branch,
    departmentId: department,
    sectionId: null,
    userId: null,
    exit: null,
    hiredAt,
    isDeleted: false,
    deletedAt: null,
    __v: 0,
  });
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

  MOHANDESSIN = (
    await branchService.create({ code: 'FMO', name: { ar: 'المهندسين', en: 'Mohandessin' } }, ACTOR)
  )._id as Types.ObjectId;
  TANTA = (await branchService.create({ code: 'FTA', name: { ar: 'طنطا', en: 'Tanta' } }, ACTOR))
    ._id as Types.ObjectId;

  // Four people, arranged so that every combination below has exactly one honest answer.
  //   0100001  المهندسين · الصراف الآلى   · اخصائى · بكالوريوس · أدى الخدمة
  //   0100002  المهندسين · نقل الأموال    · سائق   · ثانوي     · معفى
  //   0100003  طنطا      · الصراف الآلى   · سائق   · بكالوريوس · مؤجل
  //   0100004  طنطا      · الصراف الآلى   · اخصائى · دبلوم     · أدى الخدمة
  await plant(
    '0100001',
    MOHANDESSIN,
    ATM_MOH,
    JOB_SPECIALIST,
    'bachelor',
    'completed',
    NATIONAL_ID,
    new Date('2019-03-01T00:00:00.000Z'),
  );
  await plant(
    '0100002',
    MOHANDESSIN,
    TRANSPORT_MOH,
    JOB_DRIVER,
    'secondary',
    'exempted',
    undefined,
    new Date('2021-07-15T00:00:00.000Z'),
  );
  await plant(
    '0100003',
    TANTA,
    ATM_TANTA,
    JOB_DRIVER,
    'bachelor',
    'postponed',
    undefined,
    new Date('2023-02-05T00:00:00.000Z'),
  );
  // STAMPED WITH A TIME, not midnight — a hire recorded without an explicit day is written with
  // the moment it was recorded, and this person is the one the inclusive end has to cover.
  await plant(
    '0100004',
    TANTA,
    ATM_TANTA,
    JOB_SPECIALIST,
    'diploma',
    'completed',
    undefined,
    new Date('2024-09-01T21:45:00.000Z'),
  );

  token = await clerk(['securityEmployee.view']);
  branchToken = await clerk(['securityEmployee.view'], 'branch', TANTA);
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('a list is ORed within itself', () => {
  it('returns the people of either branch', async () => {
    expect(await codes(token, { branchId: `${String(MOHANDESSIN)},${String(TANTA)}` })).toEqual([
      '0100001',
      '0100002',
      '0100003',
      '0100004',
    ]);
  });

  it('returns the holders of either qualification', async () => {
    expect(await codes(token, { educationLevel: 'secondary,diploma' })).toEqual([
      '0100002',
      '0100004',
    ]);
  });

  it('reads one value as a one-item list, so an older link still works', async () => {
    expect(await codes(token, { branchId: String(TANTA) })).toEqual(['0100003', '0100004']);
  });
});

describe('the filters are ANDed with each other', () => {
  it('asks the two questions together, not either of them', async () => {
    // Mohandessin has two people and three hold a bachelor's; the answer is the ONE who is both.
    expect(
      await codes(token, { branchId: String(MOHANDESSIN), educationLevel: 'bachelor' }),
    ).toEqual(['0100001']);
  });

  it('combines three lists down to one person', async () => {
    expect(
      await codes(token, {
        branchId: `${String(MOHANDESSIN)},${String(TANTA)}`,
        jobTitleId: String(JOB_DRIVER),
        militaryStatus: 'postponed',
      }),
    ).toEqual(['0100003']);
  });

  it('answers nobody when the combination holds nobody, rather than ignoring a filter', async () => {
    expect(await codes(token, { branchId: String(TANTA), educationLevel: 'secondary' })).toEqual(
      [],
    );
  });
});

describe('a company department is every branch copy of it', () => {
  it('returns both branches when both copies are sent', async () => {
    // What one tick on «الصراف الآلى» sends: the two ids the company department exists under.
    expect(await codes(token, { departmentId: `${String(ATM_MOH)},${String(ATM_TANTA)}` })).toEqual(
      ['0100001', '0100003', '0100004'],
    );
  });

  it('returns one branch when one copy is sent', async () => {
    expect(await codes(token, { departmentId: String(TRANSPORT_MOH) })).toEqual(['0100002']);
  });

  it('answers nobody for a department id nobody is in', async () => {
    // The screen's sentinel for a remembered department that has since closed. The alternative —
    // dropping the filter — would answer with the whole register and look like a bug.
    expect(await codes(token, { departmentId: '000000000000000000000000' })).toEqual([]);
  });
});

describe('the scope still decides, whatever the filter asks for', () => {
  it('shows a branch reader their own branch', async () => {
    expect(await codes(branchToken)).toEqual(['0100003', '0100004']);
  });

  it('never widens it — asking for another branch returns nothing', async () => {
    expect(await codes(branchToken, { branchId: String(MOHANDESSIN) })).toEqual([]);
  });
});

describe('the search', () => {
  it('matches the code and the name', async () => {
    expect(await codes(token, { search: '0100002' })).toEqual(['0100002']);
    expect(await codes(token, { search: 'موظف 0100003' })).toEqual(['0100003']);
  });

  it('never matches the national ID, in full or in part', async () => {
    // The column is masked for everybody without `viewSensitive`. A search that matched it would
    // let a reader confirm somebody's digits by trying prefixes, and the mask would be decoration.
    expect(await codes(token, { search: NATIONAL_ID })).toEqual([]);
    expect(await codes(token, { search: NATIONAL_ID.slice(0, 6) })).toEqual([]);
  });
});

describe('GET /security/employees/filter-options', () => {
  const options = async (bearer: string): Promise<SecurityEmployeeFilterOptionsDto> => {
    const res = await request(app)
      .get(`${URL}/filter-options`)
      .set(...auth(bearer));
    expect(res.status).toBe(200);
    return data<SecurityEmployeeFilterOptionsDto>(res);
  };

  it('offers only what the register holds', async () => {
    const held = await options(token);
    expect([...held.branchIds].sort()).toEqual([String(MOHANDESSIN), String(TANTA)].sort());
    expect([...held.departmentIds].sort()).toEqual(
      [String(ATM_MOH), String(ATM_TANTA), String(TRANSPORT_MOH)].sort(),
    );
    expect([...held.jobTitleIds].sort()).toEqual(
      [String(JOB_SPECIALIST), String(JOB_DRIVER)].sort(),
    );
    // The four people hold three of the eight qualifications and three of the five military
    // states. The ones nobody holds are not offered — a tick that empties the table is worse than
    // no tick.
    expect(held.educationLevels).toEqual(['secondary', 'diploma', 'bachelor']);
    expect(held.militaryStatuses).toEqual(['completed', 'exempted', 'postponed']);
  });

  it('keeps the two enum lists in their declared order, not alphabetical', async () => {
    // A qualification is a ladder: «ثانوي» then «دبلوم» then «بكالوريوس». Sorted by name it would
    // read «بكالوريوس» first, which is not how anybody scans a list of qualifications.
    const held = await options(token);
    expect(held.educationLevels).toEqual(['secondary', 'diploma', 'bachelor']);
  });

  it('answers a branch reader with their branch’s values alone', async () => {
    // The option list is a read of the register, so it obeys the same scope the register does —
    // otherwise it would be a census of the company offered to somebody who may not see it.
    const held = await options(branchToken);
    expect(held.branchIds).toEqual([String(TANTA)]);
    expect(held.departmentIds).toEqual([String(ATM_TANTA)]);
    expect(held.educationLevels).toEqual(['diploma', 'bachelor']);
    expect(held.militaryStatuses).toEqual(['completed', 'postponed']);
  });

  it('refuses a caller without the register’s read grant', async () => {
    const stranger = await clerk(['auditLog.view']);
    const res = await request(app)
      .get(`${URL}/filter-options`)
      .set(...auth(stranger));
    expect(res.status).toBe(403);
  });
});

/**
 * «تاريخ التعيين من / إلى» (SEC-1c). The register's one RANGE, and the only filter on the bar
 * whose arithmetic can be wrong in a way that still looks plausible.
 *
 * The four people were hired 2019-03-01, 2021-07-15, 2023-02-05 and — stamped with a TIME rather
 * than midnight — 2024-09-01 21:45.
 */
describe('the hire date is a range, both bounds inclusive', () => {
  it('reads «من» alone as «from this day onwards»', async () => {
    expect(await codes(token, { hiredFrom: '2023-01-01' })).toEqual(['0100003', '0100004']);
  });

  it('reads «إلى» alone as «up to this day»', async () => {
    expect(await codes(token, { hiredTo: '2021-12-31' })).toEqual(['0100001', '0100002']);
  });

  it('returns the people hired between the two days', async () => {
    expect(await codes(token, { hiredFrom: '2021-01-01', hiredTo: '2023-12-31' })).toEqual([
      '0100002',
      '0100003',
    ]);
  });

  it('includes somebody hired ON the first day', async () => {
    expect(await codes(token, { hiredFrom: '2019-03-01', hiredTo: '2019-03-01' })).toEqual([
      '0100001',
    ]);
  });

  /**
   * THE ONE THAT PINS THE ARITHMETIC. `hiredAt` is not reliably midnight, so an `$lte` on the end
   * day itself would drop everybody hired after midnight on it — and the last day of a range is
   * exactly the row a reader goes looking for. The clause runs to the START OF THE NEXT DAY.
   */
  it('includes somebody hired late in the evening of the last day', async () => {
    expect(await codes(token, { hiredFrom: '2024-09-01', hiredTo: '2024-09-01' })).toEqual([
      '0100004',
    ]);
  });

  it('is ANDed with the other filters, not ORed', async () => {
    // Two people were hired from 2021 on in Tanta's reach; only one of them is a driver.
    expect(
      await codes(token, { hiredFrom: '2021-01-01', branchId: String(TANTA) }),
    ).toEqual(['0100003', '0100004']);
    expect(
      await codes(token, {
        hiredFrom: '2021-01-01',
        branchId: String(TANTA),
        jobTitleId: String(JOB_DRIVER),
      }),
    ).toEqual(['0100003']);
  });

  it('answers «nobody» for a span nobody was hired in', async () => {
    // Never «everybody»: a range that matches no one must empty the table, exactly as a closed
    // department does. Dropping the filter would read as the screen ignoring the reader.
    expect(await codes(token, { hiredFrom: '2030-01-01' })).toEqual([]);
  });

  it('answers «nobody» for a range that runs backwards', async () => {
    // The screen's two boxes cap each other so this cannot be sent from the UI, but a typed URL
    // can. An impossible span is empty, not unfiltered.
    expect(await codes(token, { hiredFrom: '2024-01-01', hiredTo: '2020-01-01' })).toEqual([]);
  });

  it('prints on the row the very day the range bounds', async () => {
    // The column and the filter must agree about which day somebody was hired, including for the
    // one whose record carries a time. A reader checking the column against the range by eye is
    // the only person who can catch this, and they would be right to call a disagreement a bug.
    const res = await list(token, { hiredFrom: '2024-09-01', hiredTo: '2024-09-01' });
    expect(res.status).toBe(200);
    expect(data<SecurityEmployeeDto[]>(res)[0]?.hiredAt).toBe('2024-09-01');
  });

  it('refuses a day that is not a real date', async () => {
    const res = await list(token, { hiredFrom: '2024-13-45' });
    expect(res.status).toBe(400);
  });
});
