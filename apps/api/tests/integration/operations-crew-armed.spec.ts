// SEC-4b — «سلاح» on the crew roster is READ from the Security register (ADR-042).
//
// The unit spec beside `armed.ts` pins the rule over a fake seam. This file is the other half of
// it: the two modules in one running process, over real HTTP and a real database, with the
// registration the Security module makes at boot and no fake anywhere. It is the only test that
// can fail if that registration is dropped — and dropping it is the one change that would quietly
// disarm every crew member on the board.
//
// Three things are asserted, in the order they would break:
//
//   · a licence FILED in Security shows the holder as armed in Operations, with no tick anywhere
//     in between — and an expired one does not;
//   · the roster answers for a member Operations has NO requirements row for. That is the whole
//     reason the flag sits on the member and not inside the block: 254 licences against 14 rows
//     in the live data, so a flag that waited for a row would have shown almost nobody;
//   · the endpoint REFUSES `hasWeapon` (400, strict), and a save of the other flags does not
//     blank the frozen copy on the stored row. SEC-4c removes that copy; until then a rollback to
//     SEC-4 needs no database rollback, which is only true if nothing wipes it meanwhile.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  OperationsSettingKeys,
  type OperationsCrewDirectoryDto,
  type OperationsCrewMemberDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import {
  getPractisingLicenceFacts,
  getPractisingLicenceFactsBatch,
} from '../../src/platform/directory';
import { branchService, departmentService, jobTitleService } from '../../src/platform/organization';
import { settingsService } from '../../src/platform/settings';
import { type AuthContext } from '../../src/shared/types';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { OperationsCrewRequirementsModel } from '../../src/modules/operations/crew/crew-requirements.model';
import { authService } from '../../src/platform/auth';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';

const PASSWORD = 'Str0ng#Pass!';
const ACTOR = new Types.ObjectId().toString();
/** Filled in `beforeAll`: the roster is drawn from a REAL crew department, as the board draws it. */
let BRANCH = new Types.ObjectId();
let DEPARTMENT = new Types.ObjectId();
/**
 * §18 (docs/12-planning/atm-crew-board.md): the roster offers only a cash-transfer crew job title,
 * so the guards hold one — the owner's «أخصائي نقل أموال» (its code invented).
 */
let CREW_TITLE = new Types.ObjectId();

/** Four guards: one licensed, one whose licence lapsed, one with none, one whose cycle expired. */
const LICENSED = new Types.ObjectId();
const LAPSED = new Types.ObjectId();
const UNARMED = new Types.ObjectId();
const EXPIRED = new Types.ObjectId();

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let token: string;

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const auth = (): [string, string] => ['Authorization', `Bearer ${token}`];

const employee = (id: Types.ObjectId, number: string, nameAr: string) => ({
  _id: id,
  employeeNumber: number,
  code: `01000${number}`,
  status: 'active',
  personal: {
    fullNameAr: nameAr,
    searchName: nameAr,
    nationality: 'Egyptian',
    nationalId: `2900314123456${number.slice(-1)}`,
    contact: { primaryPhone: '01000000000', email: null },
  },
  employment: {
    jobTitleId: CREW_TITLE,
    departmentId: DEPARTMENT,
    sectionId: null,
    branchId: BRANCH,
    startDate: new Date('2024-01-01T00:00:00.000Z'),
    salary: null,
    employmentType: 'fullTime',
    probationMonths: 3,
  },
  officer: null,
  branchId: BRANCH,
  departmentId: DEPARTMENT,
  sectionId: null,
  userId: null,
  exit: null,
  hiredAt: new Date('2024-01-01T00:00:00.000Z'),
  employmentPeriods: [
    { hiredAt: new Date('2024-01-01T00:00:00.000Z'), exitedAt: null, exitType: null },
  ],
});

/**
 * The roster as the board and «كشف طاقم العمليات» read it, by employee id — `/directory`, which is
 * the org chart with the flags on it, not the paginated list of flag ROWS.
 */
const roster = async (): Promise<Map<string, OperationsCrewMemberDto>> => {
  const res = await request(app)
    .get('/api/v1/operations/crew-board/directory')
    .set(...auth());
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return new Map(
    data<OperationsCrewDirectoryDto>(res).members.map((member) => [member.employeeId, member]),
  );
};

const fileLicence = (employeeId: Types.ObjectId, expiresAt: string | null) =>
  request(app)
    .post('/api/v1/security/weapon-licenses')
    .set(...auth())
    .send({
      employeeId: employeeId.toString(),
      ownership: 'company',
      kind: 'secured',
      ...(expiresAt === null ? {} : { expiresAt }),
    });

// ── The practising licence «مزاولة المهنة» (SEC-4b, the licence half) ───────────────────────────

/** Walk a licence cycle to «صادرة», recording which licence the station issued. */
const issueLicence = async (
  employeeId: Types.ObjectId,
  kind: 'secured' | 'temporary',
  expiresAt: string | null,
): Promise<void> => {
  const opened = await request(app)
    .post('/api/v1/security/professional-licences')
    .set(...auth())
    .send({ employeeId: employeeId.toString() });
  expect(opened.status, JSON.stringify(opened.body)).toBe(201);
  const id = data<{ id: string }>(opened).id;

  for (const step of ['documentsGenerated', 'filedWithStation', 'underCriminalCheck', 'issued']) {
    const at = await request(app)
      .get(`/api/v1/security/professional-licences/${id}`)
      .set(...auth());
    const moved = await request(app)
      .post(`/api/v1/security/professional-licences/${id}/move`)
      .set(...auth())
      .send({ status: step, version: data<{ version: number }>(at).version });
    expect(moved.status, `${step}: ${JSON.stringify(moved.body)}`).toBe(200);
  }

  const at = await request(app)
    .get(`/api/v1/security/professional-licences/${id}`)
    .set(...auth());
  const patched = await request(app)
    .patch(`/api/v1/security/professional-licences/${id}`)
    .set(...auth())
    .send({
      kind,
      version: data<{ version: number }>(at).version,
      ...(expiresAt === null ? {} : { expiresAt }),
    });
  expect(patched.status, JSON.stringify(patched.body)).toBe(200);
};

/** Open a cycle and leave it at the station — a packet in progress holds no licence. */
const fileWithStation = async (employeeId: Types.ObjectId): Promise<void> => {
  const opened = await request(app)
    .post('/api/v1/security/professional-licences')
    .set(...auth())
    .send({ employeeId: employeeId.toString() });
  expect(opened.status, JSON.stringify(opened.body)).toBe(201);
  const id = data<{ id: string }>(opened).id;
  for (const step of ['documentsGenerated', 'filedWithStation']) {
    const at = await request(app)
      .get(`/api/v1/security/professional-licences/${id}`)
      .set(...auth());
    const moved = await request(app)
      .post(`/api/v1/security/professional-licences/${id}/move`)
      .set(...auth())
      .send({ status: step, version: data<{ version: number }>(at).version });
    expect(moved.status, step).toBe(200);
  }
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

  // A real branch and a real department, because the roster is «whoever is in the crew
  // departments» — not «whoever has a flags row». Planting the three guards in a department the
  // setting names is what lets this file assert the case that matters: a licensed man with NO
  // requirements row at all.
  const branch = await branchService.create(
    { code: 'ARM', name: { ar: 'فرع المهندسين', en: 'Mohandessin' } },
    ACTOR,
  );
  BRANCH = branch._id as Types.ObjectId;
  const department = await departmentService.create(
    {
      code: 'ARM-CASH',
      name: { ar: 'نقل الأموال', en: 'Cash transfer' },
      branchId: String(BRANCH),
    },
    ACTOR,
  );
  DEPARTMENT = department._id as Types.ObjectId;
  CREW_TITLE = (
    await jobTitleService.create(
      {
        code: 'ARM-CREW',
        name: { ar: 'أخصائي نقل أموال', en: 'SYN Cash specialist' },
        jobGrade: 'G1',
      },
      ACTOR,
    )
  )._id as Types.ObjectId;

  await EmployeeModel.create([
    employee(LICENSED, '0031', 'محمود محمد محمود'),
    employee(LAPSED, '0032', 'سامح فؤاد إبراهيم'),
    employee(UNARMED, '0033', 'كريم عادل سعيد'),
    employee(EXPIRED, '0034', 'هاني صلاح عبد الله'),
  ]);

  const role = await rbacService.createRole(
    {
      name: { en: 'Crew planner with the weapon register', ar: 'مخطط الطاقم وأمين سجل السلاح' },
      permissionKeys: [
        'operationsCrew.view',
        'operationsCrew.plan',
        'weaponLicense.view',
        'weaponLicense.create',
        'professionalLicence.view',
        'professionalLicence.create',
        'professionalLicence.edit',
      ],
    },
    ACTOR,
  );
  const { user } = await userService.create(
    {
      email: 'crew-armed@ecms.local',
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
  token = authService.signAccessToken(userId, new Types.ObjectId().toString(), 0);

  // «نقل الأموال» is the crew department, saved as the card saves it.
  const ctx: AuthContext = {
    userId: ACTOR,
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
    key: OperationsSettingKeys.CrewDepartmentIds,
    scope: 'organization',
    value: [String(DEPARTMENT)],
  });
}, 120_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('GET /operations/crew-board/directory — «سلاح» comes from the Security register', () => {
  it('shows nobody armed before a licence exists', async () => {
    const before = await roster();
    for (const id of [LICENSED, LAPSED, UNARMED]) {
      expect(before.get(id.toString())?.hasWeapon, id.toString()).toBe(false);
    }
  });

  it('arms a member the moment a licence is FILED — no tick in Operations in between', async () => {
    // Filed in the Security module, through its own endpoint, with its own grant. Operations is
    // never written to: the only thing that changed is the register.
    expect((await fileLicence(LICENSED, '2099-12-31')).status).toBe(201);
    expect((await fileLicence(LAPSED, '2020-01-01')).status).toBe(201);

    const after = await roster();
    expect(after.get(LICENSED.toString())?.hasWeapon).toBe(true);
    // A licence past its expiry arms nobody — the tick comes off by itself, which a checkbox
    // somebody had to remember to clear never did.
    expect(after.get(LAPSED.toString())?.hasWeapon).toBe(false);
    expect(after.get(UNARMED.toString())?.hasWeapon).toBe(false);
  });

  it('answers for a member Operations has no requirements row for at all', async () => {
    const after = await roster();
    const member = after.get(LICENSED.toString());
    // No row — nothing has ever been ticked for him — and the weapon is still true. The live data
    // is 254 licences against 14 rows, so this is the normal case, not the edge one.
    expect(member?.requirements).toBeNull();
    expect(member?.hasWeapon).toBe(true);
  });
});

describe('PUT /operations/crew-board/requirements/:employeeId — the flag is frozen', () => {
  const url = (id: Types.ObjectId) => `/api/v1/operations/crew-board/requirements/${id.toString()}`;
  const flags = {
    isCaptain: true,
    isSpecialist: false,
    hasSignature: true,
    isOpsAdmin: false,
    isNewJoiner: false,
    isAssignedSpecialTask: false,
    isPriority: false,
    notes: null,
  };

  it('refuses a request that still carries hasWeapon (400, field named)', async () => {
    const res = await request(app)
      .put(url(LICENSED))
      .set(...auth())
      .send({ ...flags, hasWeapon: false });

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('hasWeapon');
  });

  it('saves the other flags, and leaves the register’s answer alone', async () => {
    expect(
      (
        await request(app)
          .put(url(LICENSED))
          .set(...auth())
          .send(flags)
      ).status,
    ).toBe(200);

    const after = await roster();
    expect(after.get(LICENSED.toString())?.requirements).toMatchObject({
      isCaptain: true,
      hasSignature: true,
    });
    // A row now exists, and the weapon is still the register's answer rather than the row's.
    expect(after.get(LICENSED.toString())?.hasWeapon).toBe(true);
  });

  it('does not blank the frozen copy on a stored row — SEC-4c removes it, nothing before that', async () => {
    // Planted as a row written before SEC-4b, when Operations still recorded the flag by hand.
    await OperationsCrewRequirementsModel.updateOne(
      { employeeId: UNARMED },
      {
        $set: {
          employeeId: UNARMED,
          // All three columns Operations used to record by hand (SEC-4b).
          hasWeapon: true,
          hasLicense: true,
          isCaptain: false,
          isSpecialist: false,
          hasSignature: false,
          hasTemporaryLicense: false,
          isOpsAdmin: false,
          isNewJoiner: false,
          isAssignedSpecialTask: false,
          isPriority: false,
          notes: null,
        },
      },
      { upsert: true },
    );

    // An unrelated edit — the captain flag — through the endpoint that no longer takes a weapon.
    expect(
      (
        await request(app)
          .put(url(UNARMED))
          .set(...auth())
          .send(flags)
      ).status,
    ).toBe(200);

    const stored = await OperationsCrewRequirementsModel.findOne({ employeeId: UNARMED }).lean();
    // The regression this test exists for: the write must not carry a weapon of its own, because
    // `false` from an input that no longer has the field would erase a value SEC-4c still has to
    // find. Operations shows the register's answer either way, which is `false` for this man.
    expect(stored?.hasWeapon).toBe(true);
    expect(stored?.hasLicense).toBe(true);
    expect((await roster()).get(UNARMED.toString())?.hasWeapon).toBe(false);
  });
});

describe('GET /operations/crew-board/directory — «مزاولة المهنة» comes from the same register', () => {
  it('shows nobody licensed before a cycle is issued', async () => {
    const before = await roster();
    for (const id of [LICENSED, LAPSED, UNARMED, EXPIRED]) {
      expect(before.get(id.toString())?.hasLicense, id.toString()).toBe(false);
      expect(before.get(id.toString())?.hasTemporaryLicense, id.toString()).toBe(false);
    }
  });

  it('ticks «مزاولة المهنة» when the station issues the full licence', async () => {
    await issueLicence(LICENSED, 'secured', '2099-12-31');
    const after = await roster();
    expect(after.get(LICENSED.toString())).toMatchObject({
      hasLicense: true,
      hasTemporaryLicense: false,
    });
  });

  it('ticks «مزاولة مؤقتة» for the temporary one, and never both', async () => {
    await issueLicence(LAPSED, 'temporary', '2099-12-31');
    const after = await roster();
    expect(after.get(LAPSED.toString())).toMatchObject({
      hasLicense: false,
      hasTemporaryLicense: true,
    });
  });

  it('ticks nothing while the packet is still at the station', async () => {
    // A cycle at «مقدَّمة للقسم» is a packet a police station is holding, not a licence.
    await fileWithStation(UNARMED);
    const after = await roster();
    expect(after.get(UNARMED.toString())).toMatchObject({
      hasLicense: false,
      hasTemporaryLicense: false,
    });
  });

  it('takes the tick off by itself once the licence has lapsed', async () => {
    // The whole point of reading the register: nobody has to come back and untick anything. This
    // is also the only test that runs the expiry through a REAL stored Date — the register keeps a
    // Date, the seam hands over a Cairo `ymd` string, and the comparison is made on that string.
    await issueLicence(EXPIRED, 'secured', '2026-11-30');
    const after = await roster();
    expect(after.get(EXPIRED.toString())).toMatchObject({
      hasLicense: false,
      hasTemporaryLicense: false,
    });
  });

  it('answers «nothing to say» for an id that is not an id, rather than throwing', async () => {
    // A consumer calling the seam with a code, or with a trimmed id, must get the fail-closed
    // answer and not an exception out of the driver — which is why the seam reads through the
    // batch query and not through the one that builds an ObjectId unchecked.
    await expect(getPractisingLicenceFacts('not-an-object-id')).resolves.toBeNull();
    await expect(getPractisingLicenceFactsBatch(['not-an-object-id'])).resolves.toEqual(new Map());
  });
});
