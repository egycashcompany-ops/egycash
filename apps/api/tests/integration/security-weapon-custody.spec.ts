// «عهدة السلاح», end to end (SEC-7).
//
// Every one of these is a claim about the register that a unit test cannot make, because each
// needs the collection, its unique index, or both:
//
//   · THE SERIAL IS THE IDENTITY. Entering the same number twice is refused — once by the service
//     so the clerk gets a sentence, and once by the index so a race cannot slip past it.
//   · THE HOLDER IS DERIVED, never stored. There is no `holderId` anywhere: `state` and `holder`
//     are read off the one handover with no return, so the register cannot disagree with the
//     history beside it.
//   · A WEAPON CANNOT BE IN TWO HANDS. Handing over one that is already out is refused, rather
//     than silently closing a custody nobody ended.
//   · A RETURN KEEPS THE ENTRY. The history is the whole reason custody is an array, so taking a
//     weapon back must close an entry and never remove one.
//   · THE DAY COMES FROM THE REQUEST. A handover dated 2021, entered today, stays dated 2021 —
//     the register's first real input is a five-year-old sheet.
//   · WITHDRAWING FREES THE SERIAL, which is the only way a mistyped one can be corrected, since
//     the serial itself is not editable.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { type SecurityWeaponDetailDto, type SecurityWeaponDto } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { branchService } from '../../src/platform/organization';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { SecurityWeaponModel } from '../../src/modules/security/weapon-custody/weapon.model';
import { authService } from '../../src/platform/auth';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';

const URL = '/api/v1/security/weapons';
const PASSWORD = 'Str0ng#Pass!';
const ACTOR = new Types.ObjectId().toString();
/** The reserved synthetic shape (`scripts/check-secrets.mjs`) — never a number off a sheet. */
const NATIONAL_ID = '29001010100001';
/** Invented serials. A real weapon number never reaches this repository. */
const SERIAL_A = 'TEST-9001';
const SERIAL_B = 'TEST-9002';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
/** Every key the register has. */
let token: string;
/** `weapon.view` alone — may read, may not move anything. */
let readerToken: string;

let BRANCH = new Types.ObjectId();
const GUARD_A = new Types.ObjectId();
const GUARD_B = new Types.ObjectId();
const LEAVER = new Types.ObjectId();

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const auth = (bearer: string): [string, string] => ['Authorization', `Bearer ${bearer}`];

let users = 0;
const clerk = async (keys: string[]): Promise<string> => {
  users += 1;
  const email = `weapons${String(users)}@ecms.local`;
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

const plant = async (id: Types.ObjectId, code: string, status: string): Promise<void> => {
  await EmployeeModel.collection.insertOne({
    _id: id,
    employeeNumber: code.slice(-4),
    code,
    status,
    personal: {
      fullNameAr: `موظف ${code}`,
      searchName: `موظف ${code}`,
      nationalId: NATIONAL_ID,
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

/** Enter a weapon and return its row. */
const enter = async (serial: string, model = 'مسدس اختبار طرز 1'): Promise<SecurityWeaponDto> => {
  const res = await request(app)
    .post(URL)
    .set(...auth(token))
    .send({ serial, model, branchId: String(BRANCH) });
  expect(res.status).toBe(201);
  return data<SecurityWeaponDto>(res);
};

const show = async (id: string): Promise<SecurityWeaponDetailDto> => {
  const res = await request(app)
    .get(`${URL}/${id}`)
    .set(...auth(token));
  expect(res.status).toBe(200);
  return data<SecurityWeaponDetailDto>(res);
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
    await branchService.create({ code: 'WPN', name: { ar: 'المهندسين', en: 'Mohandessin' } }, ACTOR)
  )._id as Types.ObjectId;

  await plant(GUARD_A, '9900001', 'active');
  await plant(GUARD_B, '9900002', 'active');
  await plant(LEAVER, '9900003', 'exited');

  token = await clerk([
    'weapon.view',
    'weapon.create',
    'weapon.edit',
    'weapon.delete',
    'weapon.handover',
  ]);
  readerToken = await clerk(['weapon.view']);
  // The index is built lazily by Mongoose; the duplicate test depends on it existing.
  await SecurityWeaponModel.syncIndexes();
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('the serial is the weapon’s identity', () => {
  it('refuses a second weapon with the same number', async () => {
    await enter(SERIAL_A);
    const again = await request(app)
      .post(URL)
      .set(...auth(token))
      .send({ serial: SERIAL_A, model: 'مسدس اختبار طرز 2' });
    // 422: the request is well formed, the company's register already holds that number.
    expect(again.status).toBe(422);
  });

  it('refuses it at the INDEX too, not only in the service', async () => {
    // The service's check cannot close the race between two clerks typing the same number. The
    // partial unique index can, and this is what proves it is actually there.
    await expect(
      SecurityWeaponModel.collection.insertOne({
        serial: SERIAL_A,
        model: 'مسدس اختبار طرز 3',
        branchId: null,
        notes: null,
        handovers: [],
        isDeleted: false,
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        __v: 0,
      }),
    ).rejects.toThrow(/duplicate key/i);
  });

  it('does not let the number be edited', async () => {
    const weapon = await enter('TEST-9010');
    const res = await request(app)
      .patch(`${URL}/${weapon.id}`)
      .set(...auth(token))
      .send({ serial: 'TEST-9011', version: weapon.version });
    // `.strict()` on the update schema: an unknown key is refused rather than ignored, so nobody
    // believes they renamed a weapon.
    expect(res.status).toBe(400);
  });
});

describe('custody is derived from the history', () => {
  it('starts in the safe, with nobody holding it', async () => {
    const weapon = await enter('TEST-9020');
    expect(weapon.state).toBe('free');
    expect(weapon.holder).toBeNull();
    expect(weapon.handoverCount).toBe(0);
  });

  it('reads the holder off the open handover', async () => {
    const weapon = await enter('TEST-9021');
    const res = await request(app)
      .post(`${URL}/${weapon.id}/handover`)
      .set(...auth(token))
      .send({ employeeId: String(GUARD_A), at: '2021-12-29', version: weapon.version });
    expect(res.status).toBe(200);
    const held = data<SecurityWeaponDto>(res);
    expect(held.state).toBe('held');
    expect(held.holder?.employeeCode).toBe('9900001');
    expect(held.holder?.employeeNameAr).toBe('موظف 9900001');
  });

  it('keeps the day the handover HAPPENED, not the day it was typed', async () => {
    // The register's first real input is a sheet dated 29/12/2021 entered in 2026. A stamped
    // «today» would turn every historical handover into this morning's.
    const weapon = await enter('TEST-9022');
    const res = await request(app)
      .post(`${URL}/${weapon.id}/handover`)
      .set(...auth(token))
      .send({ employeeId: String(GUARD_A), at: '2021-12-29', version: weapon.version });
    expect(data<SecurityWeaponDto>(res).holder?.since).toBe('2021-12-29');
  });

  it('refuses to hand over a weapon somebody already has', async () => {
    const weapon = await enter('TEST-9023');
    const first = await request(app)
      .post(`${URL}/${weapon.id}/handover`)
      .set(...auth(token))
      .send({ employeeId: String(GUARD_A), at: '2024-01-01', version: weapon.version });
    expect(first.status).toBe(200);
    const second = await request(app)
      .post(`${URL}/${weapon.id}/handover`)
      .set(...auth(token))
      .send({
        employeeId: String(GUARD_B),
        at: '2024-02-01',
        version: data<SecurityWeaponDto>(first).version,
      });
    // One object cannot be in two hands, and closing the first custody silently would record a
    // return that nobody performed.
    expect(second.status).toBe(422);
  });

  it('refuses to hand one to somebody who has left', async () => {
    const weapon = await enter('TEST-9024');
    const res = await request(app)
      .post(`${URL}/${weapon.id}/handover`)
      .set(...auth(token))
      .send({ employeeId: String(LEAVER), at: '2024-01-01', version: weapon.version });
    expect(res.status).toBe(422);
  });

  it('refuses an employee the directory does not know', async () => {
    const weapon = await enter('TEST-9025');
    const res = await request(app)
      .post(`${URL}/${weapon.id}/handover`)
      .set(...auth(token))
      .send({
        employeeId: new Types.ObjectId().toString(),
        at: '2024-01-01',
        version: weapon.version,
      });
    // 400, not 422: nothing about the company's rules was broken — the request names nobody.
    expect(res.status).toBe(400);
  });
});

describe('a return closes the entry and keeps it', () => {
  it('puts the weapon back in the safe without losing who had it', async () => {
    const weapon = await enter('TEST-9030');
    const out = await request(app)
      .post(`${URL}/${weapon.id}/handover`)
      .set(...auth(token))
      .send({ employeeId: String(GUARD_A), at: '2021-12-29', version: weapon.version });
    const back = await request(app)
      .post(`${URL}/${weapon.id}/return`)
      .set(...auth(token))
      .send({ at: '2024-06-01', version: data<SecurityWeaponDto>(out).version });
    expect(back.status).toBe(200);
    const free = data<SecurityWeaponDto>(back);
    expect(free.state).toBe('free');
    expect(free.holder).toBeNull();
    // THE ENTRY SURVIVES — this is the whole reason custody is a history and not a field.
    expect(free.handoverCount).toBe(1);
    const detail = await show(weapon.id);
    expect(detail.handovers).toHaveLength(1);
    expect(detail.handovers[0]?.employeeCode).toBe('9900001');
    expect(detail.handovers[0]?.at).toBe('2021-12-29');
    expect(detail.handovers[0]?.returnedAt).toBe('2024-06-01');
  });

  it('lets the next man take it, and keeps both spans', async () => {
    const weapon = await enter('TEST-9031');
    const out = await request(app)
      .post(`${URL}/${weapon.id}/handover`)
      .set(...auth(token))
      .send({ employeeId: String(GUARD_A), at: '2022-01-01', version: weapon.version });
    const back = await request(app)
      .post(`${URL}/${weapon.id}/return`)
      .set(...auth(token))
      .send({ at: '2023-01-01', version: data<SecurityWeaponDto>(out).version });
    const again = await request(app)
      .post(`${URL}/${weapon.id}/handover`)
      .set(...auth(token))
      .send({
        employeeId: String(GUARD_B),
        at: '2023-02-01',
        version: data<SecurityWeaponDto>(back).version,
      });
    expect(again.status).toBe(200);
    const now = data<SecurityWeaponDto>(again);
    expect(now.holder?.employeeCode).toBe('9900002');
    expect(now.handoverCount).toBe(2);
  });

  it('refuses a return earlier than the handover', async () => {
    // One of the two dates is wrong and only a human knows which, so it is refused rather than
    // clamped into something that reads as a fact.
    const weapon = await enter('TEST-9032');
    const out = await request(app)
      .post(`${URL}/${weapon.id}/handover`)
      .set(...auth(token))
      .send({ employeeId: String(GUARD_A), at: '2024-05-01', version: weapon.version });
    const back = await request(app)
      .post(`${URL}/${weapon.id}/return`)
      .set(...auth(token))
      .send({ at: '2024-04-01', version: data<SecurityWeaponDto>(out).version });
    expect(back.status).toBe(422);
  });

  it('refuses a return for a weapon nobody has', async () => {
    const weapon = await enter('TEST-9033');
    const res = await request(app)
      .post(`${URL}/${weapon.id}/return`)
      .set(...auth(token))
      .send({ at: '2024-01-01', version: weapon.version });
    expect(res.status).toBe(422);
  });
});

describe('the register answers the questions it is for', () => {
  it('filters by state', async () => {
    const res = await request(app)
      .get(URL)
      .query({ page: 1, pageSize: 100, state: 'held' })
      .set(...auth(token));
    expect(res.status).toBe(200);
    for (const row of data<SecurityWeaponDto[]>(res)) expect(row.holder).not.toBeNull();
  });

  it('finds a weapon by part of its number', async () => {
    await enter('TEST-FINDME-1');
    const res = await request(app)
      .get(URL)
      .query({ page: 1, pageSize: 50, search: 'FINDME' })
      .set(...auth(token));
    expect(res.status).toBe(200);
    expect(data<SecurityWeaponDto[]>(res).map((r) => r.serial)).toContain('TEST-FINDME-1');
  });

  it('answers «فلان ماسك إيه؟»', async () => {
    const res = await request(app)
      .get(URL)
      .query({ page: 1, pageSize: 50, holderEmployeeId: String(GUARD_B) })
      .set(...auth(token));
    expect(res.status).toBe(200);
    const rows = data<SecurityWeaponDto[]>(res);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.holder?.employeeId).toBe(String(GUARD_B));
  });

  it('offers only the models the register actually holds', async () => {
    const res = await request(app)
      .get(`${URL}/filter-options`)
      .set(...auth(token));
    expect(res.status).toBe(200);
    const held = data<{ models: string[]; branchIds: string[] }>(res);
    expect(held.models).toContain('مسدس اختبار طرز 1');
    expect(held.models).not.toContain('مسدس اختبار طرز 2');
  });
});

describe('withdrawing', () => {
  it('refuses while somebody is holding it', async () => {
    const weapon = await enter('TEST-9040');
    await request(app)
      .post(`${URL}/${weapon.id}/handover`)
      .set(...auth(token))
      .send({ employeeId: String(GUARD_A), at: '2024-01-01', version: weapon.version });
    const res = await request(app)
      .delete(`${URL}/${weapon.id}`)
      .set(...auth(token));
    // A weapon out with a man is not a row to tidy away: withdrawing it would lose the only
    // record of who has it.
    expect(res.status).toBe(422);
  });

  it('frees the serial, so a mistyped one can be entered again', async () => {
    const weapon = await enter(SERIAL_B);
    const gone = await request(app)
      .delete(`${URL}/${weapon.id}`)
      .set(...auth(token));
    expect(gone.status).toBe(204);
    // The unique index is PARTIAL over the live rows, which is the only way the serial — not
    // editable by design — can ever be corrected.
    const again = await enter(SERIAL_B);
    expect(again.serial).toBe(SERIAL_B);
  });
});

describe('the keys are separate', () => {
  it('lets `weapon.view` read but not hand anything over', async () => {
    const list = await request(app)
      .get(URL)
      .query({ page: 1, pageSize: 10 })
      .set(...auth(readerToken));
    expect(list.status).toBe(200);
    const weapon = await enter('TEST-9050');
    const res = await request(app)
      .post(`${URL}/${weapon.id}/handover`)
      .set(...auth(readerToken))
      .send({ employeeId: String(GUARD_A), at: '2024-01-01', version: weapon.version });
    // `weapon.handover` is its own key: tidying the register and moving a weapon are different
    // acts, and a company must be able to grant one without the other.
    expect(res.status).toBe(403);
  });

  it('refuses a caller with no weapon key at all', async () => {
    const stranger = await clerk(['auditLog.view']);
    const res = await request(app)
      .get(URL)
      .query({ page: 1, pageSize: 10 })
      .set(...auth(stranger));
    expect(res.status).toBe(403);
  });
});
