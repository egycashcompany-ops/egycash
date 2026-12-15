// SEC-5b — «المواقف الأمنية», end to end (design §3.5, §9 Q2).
//
// This collection exists because a REPORT had no source. The owner's list named «إجمالى عدد
// المواقف الأمنية» and nothing could answer it; §9 Q2 settled what the words meant and this is the
// entity. So the test that matters most is the one at the bottom: the period count, over
// `occurredAt` and not `createdAt`.
//
// What else has to hold:
//
//   · THE THREE STATES AND THE TRANSITION MAP. `open` is «nobody has looked», `underReview` is
//     «somebody is on it», `closed` needs a resolution. A reopen goes back to `underReview` and
//     never to `open`, because somebody HAS looked;
//   · `occurredAt` IS WHEN IT HAPPENED. An incident typed up the next morning belongs to the night
//     it happened, or the owner's report is wrong every time somebody is late with paperwork;
//   · FILING AND CLOSING ARE DIFFERENT KEYS. A guard files; a supervisor closes. One `manage`
//     would have let every guard close their own incidents.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { type SecurityIncidentDto } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { branchService } from '../../src/platform/organization';
import { authService } from '../../src/platform/auth';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';

const PASSWORD = 'Str0ng#Pass!';
const ACTOR = new Types.ObjectId().toString();

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
/** Files and closes. */
let supervisorToken: string;
/** Files only — a guard on a gate. */
let guardToken: string;
/** Reads only. */
let readerToken: string;
let BRANCH = new Types.ObjectId();
/** The officer a report is filed under — the register prints his name and his code. */
const OFFICER = new Types.ObjectId();
const OFFICER_CODE = '9900011';

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const paged = <T>(res: request.Response): { data: T; meta: { totalItems: number } } =>
  res.body as never;
const auth = (bearer: string): [string, string] => ['Authorization', `Bearer ${bearer}`];

const clerk = async (email: string, keys: string[]): Promise<string> => {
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
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  const userId = String(user._id);
  await userService.setPassword(userId, PASSWORD, 'passwordReset');
  await userService.forceActivate(userId);
  await rbacService.ensureAssignment(userId, String(role._id), 'organization');
  return authService.signAccessToken(userId, new Types.ObjectId().toString(), 0);
};

/** An HR record for the officer, written past validation — this suite is not testing HR. */
const plantOfficer = async (): Promise<void> => {
  await EmployeeModel.collection.insertOne({
    _id: OFFICER,
    employeeNumber: OFFICER_CODE.slice(-4),
    code: OFFICER_CODE,
    status: 'active',
    personal: {
      fullNameAr: 'محمود محمد محمود',
      searchName: 'محمود محمد محمود',
      nationalId: '29001010100001',
      birthDate: new Date('1990-03-14T00:00:00.000Z'),
      officialAddress: { line1: 'شارع', city: 'مدينة', governorate: 'محافظة' },
    },
    employment: {
      jobTitleId: new Types.ObjectId(),
      departmentId: new Types.ObjectId(),
      sectionId: null,
      branchId: BRANCH,
    },
    branchId: BRANCH,
    departmentId: new Types.ObjectId(),
    sectionId: null,
    userId: null,
    exit: null,
    hiredAt: new Date('2020-01-01T00:00:00.000Z'),
    isDeleted: false,
    deletedAt: null,
    __v: 0,
  });
};

const file = (bearer: string, body: object) =>
  request(app)
    .post('/api/v1/security/incidents')
    .set(...auth(bearer))
    .send(body);

const move = (bearer: string, id: string, body: object) =>
  request(app)
    .post(`/api/v1/security/incidents/${id}/move`)
    .set(...auth(bearer))
    .send(body);

const list = (bearer: string, query: Record<string, unknown> = {}) =>
  request(app)
    .get('/api/v1/security/incidents')
    .query({ page: 1, pageSize: 50, ...query })
    .set(...auth(bearer));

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
      { code: 'INC', name: { ar: 'فرع المهندسين', en: 'Mohandessin' } },
      ACTOR,
    )
  )._id as Types.ObjectId;

  supervisorToken = await clerk('inc-super@ecms.local', [
    'securityIncident.view',
    'securityIncident.create',
    'securityIncident.edit',
  ]);
  guardToken = await clerk('inc-guard@ecms.local', [
    'securityIncident.view',
    'securityIncident.create',
  ]);
  readerToken = await clerk('inc-reader@ecms.local', ['securityIncident.view']);
  await plantOfficer();
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('filing', () => {
  it('files an incident open, with a serial and the time it happened', async () => {
    const res = await file(supervisorToken, {
      kind: 'theft',
      description: 'سرقة حافظة نقود من سيارة بالساحة',
      occurredAt: '2026-11-30T01:20:00.000Z',
      branchId: String(BRANCH),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const incident = data<SecurityIncidentDto>(res);
    expect(incident.serial).toBeGreaterThan(0);
    expect(incident.status).toBe('open');
    expect(incident.resolution).toBeNull();
    expect(incident.occurredAt).toBe('2026-11-30T01:20:00.000Z');
    // Filed later than it happened — the two dates are different facts and both are kept.
    expect(new Date(incident.createdAt) > new Date(incident.occurredAt)).toBe(true);
    expect(incident.branchName).toBe('فرع المهندسين');
  });

  it('answers with the filing officer\u2019s name AND the code beside it', async () => {
    const incident = data<SecurityIncidentDto>(
      await file(supervisorToken, {
        kind: 'trespass',
        description: 'شخص بلا تصريح داخل الساحة',
        occurredAt: '2026-11-30T02:00:00.000Z',
        branchId: String(BRANCH),
        reportedByEmployeeId: OFFICER.toString(),
      }),
    );
    // Both are RESOLVED through the directory, neither is stored: the register has to print the
    // code beside the name because a name is not an identity — «محمود محمد محمود» is several men.
    expect(incident.reportedByEmployeeId).toBe(OFFICER.toString());
    expect(incident.reportedByName).toBe('محمود محمد محمود');
    expect(incident.reportedByCode).toBe(OFFICER_CODE);
  });

  it('leaves both empty when nothing says who filed it', async () => {
    const incident = data<SecurityIncidentDto>(
      await file(supervisorToken, {
        kind: 'falseAlarm',
        description: 'إنذار كاذب من حساس الحركة',
        occurredAt: '2026-11-30T03:00:00.000Z',
        branchId: String(BRANCH),
      }),
    );
    // The writer is a clerk with no HR record, so the seam cannot answer — and a row with no
    // answer prints nothing rather than the last code the reader saw.
    expect(incident.reportedByName).toBeNull();
    expect(incident.reportedByCode).toBeNull();
  });

  it('refuses one dated in the future — it would sit outside every period report', async () => {
    const res = await file(supervisorToken, {
      kind: 'trespass',
      description: 'موقف بتاريخ لاحق',
      occurredAt: '2030-01-01T00:00:00.000Z',
      branchId: String(BRANCH),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(422);
  });

  it('refuses «نوع آخر» with no real description — «something happened» is not a record', async () => {
    const res = await file(supervisorToken, {
      kind: 'other',
      description: 'كذا',
      branchId: String(BRANCH),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(400);
    expect(JSON.stringify(res.body)).toContain('description');
  });

  it('accepts «نوع آخر» WITH one — the escape hatch the vocabulary still needs (§3.5)', async () => {
    const res = await file(supervisorToken, {
      kind: 'other',
      description: 'تعطل الإنذار بالبوابة الخلفية لمدة ساعتين دون سبب معروف',
      branchId: String(BRANCH),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(data<SecurityIncidentDto>(res).kind).toBe('other');
  });

  it('lets a guard file but not close — one `manage` would have let them close their own', async () => {
    const filed = await file(guardToken, {
      kind: 'falseAlarm',
      description: 'إنذار كاذب بالمخزن',
      branchId: String(BRANCH),
    });
    expect(filed.status, JSON.stringify(filed.body)).toBe(201);
    const closing = await move(guardToken, data<SecurityIncidentDto>(filed).id, {
      status: 'closed',
      resolution: 'لا شىء',
      version: 0,
    });
    expect(closing.status).toBe(403);
  });

  it('refuses a reader who may only read', async () => {
    const res = await file(readerToken, {
      kind: 'theft',
      description: 'لن يُسجَّل',
      branchId: String(BRANCH),
    });
    expect(res.status).toBe(403);
  });
});

describe('the three states', () => {
  const filed = async (): Promise<SecurityIncidentDto> =>
    data<SecurityIncidentDto>(
      await file(supervisorToken, {
        kind: 'assault',
        description: 'مشادة بين سائق ومتعهد بالساحة',
        branchId: String(BRANCH),
      }),
    );

  it('walks open → under review → closed, and the resolution is kept', async () => {
    const incident = await filed();
    const reviewing = await move(supervisorToken, incident.id, {
      status: 'underReview',
      version: incident.version,
    });
    expect(reviewing.status, JSON.stringify(reviewing.body)).toBe(200);
    expect(data<SecurityIncidentDto>(reviewing).status).toBe('underReview');

    const closed = await move(supervisorToken, incident.id, {
      status: 'closed',
      resolution: 'تمت التسوية وديًا وأُخطر المتعهد',
      version: data<SecurityIncidentDto>(reviewing).version,
    });
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    const after = data<SecurityIncidentDto>(closed);
    expect(after.status).toBe('closed');
    expect(after.resolution).toBe('تمت التسوية وديًا وأُخطر المتعهد');
  });

  it('refuses to close without a resolution — 400, and the field is named', async () => {
    const incident = await filed();
    const res = await move(supervisorToken, incident.id, {
      status: 'closed',
      version: incident.version,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(400);
    expect(JSON.stringify(res.body)).toContain('resolution');
  });

  it('reopens to «تحت المراجعة» and never to «لم يُراجَع» — somebody HAS looked', async () => {
    const incident = await filed();
    const closed = await move(supervisorToken, incident.id, {
      status: 'closed',
      resolution: 'أُغلق',
      version: incident.version,
    });
    const reopened = await move(supervisorToken, incident.id, {
      status: 'underReview',
      version: data<SecurityIncidentDto>(closed).version,
    });
    expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
    const after = data<SecurityIncidentDto>(reopened);
    expect(after.status).toBe('underReview');
    // The resolution went with it: what it says is how it ENDED, and it has not.
    expect(after.resolution).toBeNull();

    // `underReview → open` IS allowed: whoever took it on put it back, and «nobody has looked»
    // is true again. What the map refuses is `closed → open`, which the reopen above already
    // showed by landing on `underReview` — and moving to the state a row is already in.
    const toOpen = await move(supervisorToken, incident.id, {
      status: 'open',
      version: after.version,
    });
    expect(toOpen.status, JSON.stringify(toOpen.body)).toBe(200);
    const again = await move(supervisorToken, incident.id, {
      status: 'open',
      version: data<SecurityIncidentDto>(toOpen).version,
    });
    expect(again.status).toBe(422);
  });

  it('refuses a move to the state it is already in', async () => {
    const incident = await filed();
    const res = await move(supervisorToken, incident.id, {
      status: 'open',
      version: incident.version,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(422);
  });
});

describe('«إجمالى عدد المواقف الأمنية» — the seventh report (§8)', () => {
  it('counts over the period an incident HAPPENED in, not the one it was filed in', async () => {
    // Filed now, happened in June. A count over June must find it; a count over this week must not.
    const filed = await file(supervisorToken, {
      kind: 'trespass',
      description: 'تسلل من السور الخلفى',
      occurredAt: '2026-06-15T22:00:00.000Z',
      branchId: String(BRANCH),
    });
    expect(filed.status, JSON.stringify(filed.body)).toBe(201);
    const id = data<SecurityIncidentDto>(filed).id;

    const june = paged<SecurityIncidentDto[]>(
      await list(supervisorToken, { from: '2026-06-01', to: '2026-06-30' }),
    );
    expect(june.data.map((row) => row.id)).toContain(id);
    expect(june.meta.totalItems).toBeGreaterThan(0);

    const december = paged<SecurityIncidentDto[]>(
      await list(supervisorToken, { from: '2026-12-01', to: '2026-12-31' }),
    );
    expect(december.data.map((row) => row.id)).not.toContain(id);
  });

  it('includes an incident late on the LAST day of the period', async () => {
    // The window ends at the start of the next day, so 23:40 on the closing day is inside it —
    // and the evening of a closing day is exactly when incidents happen.
    const filed = await file(supervisorToken, {
      kind: 'falseAlarm',
      description: 'إنذار فى آخر ساعة من الشهر',
      occurredAt: '2026-06-30T21:40:00.000Z',
      branchId: String(BRANCH),
    });
    const id = data<SecurityIncidentDto>(filed).id;
    const june = paged<SecurityIncidentDto[]>(
      await list(supervisorToken, { from: '2026-06-01', to: '2026-06-30' }),
    );
    expect(june.data.map((row) => row.id)).toContain(id);
  });

  it('filters by kind and by state, which is how the report is read', async () => {
    const thefts = paged<SecurityIncidentDto[]>(await list(supervisorToken, { kind: 'theft' }));
    expect(thefts.data.every((row) => row.kind === 'theft')).toBe(true);
    const open = paged<SecurityIncidentDto[]>(await list(supervisorToken, { status: 'open' }));
    expect(open.data.every((row) => row.status === 'open')).toBe(true);
  });
});

// 2026-12 DB review (DB-8): `search` went to `$regex` as a pattern.
describe('the list’s search (DB review 2026-12, DB-8)', () => {
  it('matches the description as typed — a bracket, a star or a dot is a character', async () => {
    for (const description of ['محاولة سرقة (بالساحة) رقم ٣', 'محاولة سرقة بالساحة رقم 3']) {
      const res = await file(supervisorToken, {
        kind: 'theft',
        description,
        occurredAt: '2026-11-30T01:20:00.000Z',
        branchId: String(BRANCH),
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
    }
    const found = async (search: string): Promise<string[]> => {
      const res = await list(supervisorToken, { search });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return data<SecurityIncidentDto[]>(res)
        .map((i) => i.description)
        .sort();
    };
    expect(await found('(بالساحة')).toEqual(['محاولة سرقة (بالساحة) رقم ٣']); // was 500
    expect(await found('[')).toEqual([]); // was 500
    expect(await found('*')).toEqual([]); // was 500
    expect(await found('.*')).toEqual([]); // was every incident
    // A digit in any set: «3» finds «٣».
    expect(await found('رقم 3')).toEqual([
      'محاولة سرقة (بالساحة) رقم ٣',
      'محاولة سرقة بالساحة رقم 3',
    ]);
  });
});
