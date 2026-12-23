// «القطاعات والخطوط» — docs/12-planning/atm-crew-lists.md, over real HTTP, real RBAC, a real database
// and real transactions:
//   · L-1, L-2 «اعدل او اضيف او الغى تفعيل قطاع او اتجاه او النوع … اعمل قطاع واضيف جوا القطاع كذا خط»;
//   · L-3 «كل واحد وفرعه» and «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية» — a branch-scoped
//     manager changes his branch's sectors and lines and nothing else (CL-8);
//   · CL-5 — a rename goes with the standing rows and the days from today on, never a past day's;
//   · L-5 «دا كله خاص بتشغيلة الatm» — stopping an ATM type leaves the cash-transfer one alone;
//   · the boot step (§4.1): the copy keeps each `_id`, and a linked branch's days move to its board.
//
// Every name, van and id is invented; this file boots its own database.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import mongoose, { Types } from 'mongoose';
import {
  ErrorCodes,
  SettingKeys,
  addDaysYmd,
  cairoYmd,
  platformPermissions,
  type AddAtmCrewLinesResultDto,
  type AtmCrewBoardDto,
  type AtmCrewListsDto,
  type AtmCrewListsSectorDto,
  type AtmCrewTypeDto,
  type OperationsShiftTypeDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { atmPermissions } from '../../src/modules/atm/atm.module';
import { operationsPermissions } from '../../src/modules/operations/operations.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { AtmCrewAssignmentModel } from '../../src/modules/atm/crew/crew-assignment.model';
import { AtmCrewDayModel } from '../../src/modules/atm/crew/crew-day.model';
import { AtmStandingCrewModel } from '../../src/modules/atm/standing-crew/standing-crew.model';
import { AtmCrewLineModel } from '../../src/modules/atm/crew-lists/crew-line.model';
import { AtmCrewSectorModel } from '../../src/modules/atm/crew-lists/crew-sector.model';
import { AtmCrewTypeModel } from '../../src/modules/atm/crew-lists/crew-type.model';
import { importAtmCrewLists } from '../../src/modules/atm/crew-lists/crew-lists.import';
import { migrateAtmCrewLists } from '../../src/modules/atm/crew-lists/crew-lists.migration';
import { FleetVehicleModel } from '../../src/modules/fleet/vehicles/vehicle.model';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId = '';
let admin = '';
/** Branch-scoped in A: `manage`; and `view` alone. */
let aManager = '';
let aViewer = '';
let noKey = '';
/** A and B; L is linked to A, as October to Mohandessin. */
let A = '';
let B = '';
let L = '';

const TODAY = cairoYmd(new Date());
const oid = (id: string) => new Types.ObjectId(id);

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-atm-crew-lists-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const errorOf = (res: request.Response) =>
  (res.body as { error: { code: string; details?: { field?: string; code: string }[] } }).error;

const call = (
  method: 'get' | 'post' | 'put' | 'patch',
  path: string,
  as: string | null = admin,
  body?: object,
) => {
  let req = request(app)[method](`/api/v1${path}`);
  if (as !== null) req = req.set('Authorization', `Bearer ${as}`);
  return body === undefined ? req : req.send(body);
};
const LISTS = '/atm/crew-lists';
const okay = async <T>(pending: request.Test, status = 200): Promise<T> => {
  const res = await pending;
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return data<T>(res);
};
const page = (as = admin) => okay<AtmCrewListsDto>(call('get', LISTS, as));
const sectorOf = async (id: string): Promise<AtmCrewListsSectorDto> => {
  const found = (await page()).sectors.find((sector) => sector.id === id);
  if (found === undefined) throw new Error('the sector is on the page');
  return found;
};
const mkSector = (name: string, lines?: string[], branchId = A, as = admin) =>
  okay<AtmCrewListsSectorDto>(
    call('post', `${LISTS}/sectors`, as, {
      branchId,
      name,
      ...(lines === undefined ? {} : { lines }),
    }),
    201,
  );
/** An active van of Fleet's, in the branch. */
const van = async (branchId: string, code: string): Promise<string> => {
  const { insertedId } = await FleetVehicleModel.collection.insertOne({
    code,
    plateNumber: `س ص ${code.slice(-1)}`,
    chassisNumber: `${code}-CH`,
    motorNumber: `${code}-MO`,
    typeId: new Types.ObjectId(),
    operationId: new Types.ObjectId(),
    branchId: oid(branchId),
    isActive: true,
    isDeleted: false,
    __v: 0,
  } as never);
  return String(insertedId);
};

const names = (sector: AtmCrewListsSectorDto) => sector.lines.map((line) => line.name);

const mkUser = async (email: string, branchId: string | null): Promise<string> => {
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
const login = async (email: string): Promise<string> =>
  (
    await okay<{ accessToken: string }>(
      request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD }),
    )
  ).accessToken;
const persona = async (tag: string, keys: string[], branchId: string) => {
  const email = `atm-cl-${tag}@ecms.local`;
  const id = await mkUser(email, branchId);
  const role = await rbacService.createRole(
    { name: { en: `CL ${tag}`, ar: `CL ${tag}` }, permissionKeys: keys },
    adminId,
  );
  await rbacService.ensureAssignment(id, String(role._id), 'branch');
  return login(email);
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...operationsPermissions, ...atmPermissions].map((p) => p.key),
  );
  adminId = await mkUser('atm-cl-admin@ecms.local', null);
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
  } as Parameters<typeof settingsService.set>[1]);
  admin = await login('atm-cl-admin@ecms.local');
  const branch = async (code: string, ar: string) =>
    (
      await okay<{ id: string }>(
        call('post', '/platform/branches', admin, { code, name: { ar, en: `SYN ${code}` } }),
        201,
      )
    ).id;
  A = await branch('71', 'فرع قوائم أ');
  B = await branch('72', 'فرع قوائم ب');
  L = await branch('73', 'فرع قوائم ل');
  aManager = await persona(
    'manager',
    ['atmCrewLists.view', 'atmCrewLists.manage', 'atmCrew.view'],
    A,
  );
  aViewer = await persona('viewer', ['atmCrewLists.view'], A);
  noKey = await persona('nokey', ['atmCrew.view', 'atmCrew.plan'], A);
}, 300_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('who reads and changes what (CL-8)', () => {
  let ofA: AtmCrewListsSectorDto;
  let ofB: AtmCrewListsSectorDto;
  let shared = '';
  let type: AtmCrewTypeDto;

  beforeAll(async () => {
    ofA = await mkSector('قطاع نطاق أ', ['خط نطاق 1']);
    ofB = await mkSector('قطاع نطاق ب', ['خط نطاق 2'], B);
    shared = String(
      (
        await AtmCrewSectorModel.create({
          branchId: null,
          name: 'قطاع مشترك',
          nameEn: null,
          sortOrder: 900,
        })
      )._id,
    );
    type = (await page()).types[0]!;
  });

  it('401 without a session, 403 without the grant; a reader changes nothing', async () => {
    expect((await call('get', LISTS, null)).status).toBe(401);
    expect((await call('get', LISTS, noKey)).status).toBe(403);
    for (const as of [noKey, aViewer]) {
      const res = await call('post', `${LISTS}/sectors`, as, { branchId: A, name: 'قطاع مرفوض' });
      expect(res.status).toBe(403);
    }
  });

  it('a branch’s people see their branch’s sectors and those no branch owns; the company sees all', async () => {
    const own = await page(aViewer);
    expect(own.branches.map((b) => [b.id, b.canManage])).toEqual([[A, false]]);
    expect(own.canManageCompany).toBe(false);
    const ids = own.sectors.map((sector) => sector.id);
    expect(ids).toContain(ofA.id);
    expect(ids).toContain(shared);
    expect(ids).not.toContain(ofB.id);
    const managed = await page(aManager);
    expect(managed.branches.map((b) => [b.id, b.canManage])).toEqual([[A, true]]);
    const all = await page();
    expect(all.canManageCompany).toBe(true);
    expect(all.sectors.map((sector) => sector.id)).toEqual(
      expect.arrayContaining([ofA.id, ofB.id, shared]),
    );
  });

  it('a branch’s manager changes his branch’s — never another’s, the shared ones, or a type', async () => {
    const mine = await mkSector('قطاع المدير', undefined, A, aManager);
    await okay(
      call('post', `${LISTS}/sectors/${mine.id}/lines`, aManager, { names: ['خط المدير'] }),
      201,
    );

    const elsewhere = await call('post', `${LISTS}/sectors`, aManager, {
      branchId: B,
      name: 'قطاع آخر',
    });
    expect(elsewhere.status).toBe(400);
    expect(errorOf(elsewhere).details?.[0]).toMatchObject({
      field: 'body.branchId',
      code: 'OUT_OF_REACH',
    });
    // Another branch's sector is not there for him, whatever he asks of it.
    const lineB = ofB.lines[0]!.id;
    for (const res of [
      await call('patch', `${LISTS}/sectors/${ofB.id}`, aManager, { name: 'اسم', version: 0 }),
      await call('post', `${LISTS}/sectors/${ofB.id}/lines`, aManager, { names: ['خط'] }),
      await call('patch', `${LISTS}/lines/${lineB}`, aManager, { isActive: false, version: 0 }),
      await call('put', `${LISTS}/sectors/${ofB.id}/lines/order`, aManager, { ids: [lineB] }),
    ]) {
      expect(res.status).toBe(404);
    }
    for (const res of [
      await call('put', `${LISTS}/sectors/order`, aManager, { ids: [mine.id, ofB.id] }),
      await call('patch', `${LISTS}/sectors/${shared}`, aManager, { branchId: A, version: 0 }),
      await call('post', `${LISTS}/types`, aManager, { name: 'نوع مرفوض' }),
      await call('patch', `${LISTS}/types/${type.id}`, aManager, { isActive: false, version: 0 }),
      await call('put', `${LISTS}/types/order`, aManager, { ids: [type.id] }),
    ]) {
      expect(res.status).toBe(403);
    }
    // He cannot send his own sector to a branch he does not reach.
    const away = await call('patch', `${LISTS}/sectors/${mine.id}`, aManager, {
      branchId: B,
      version: 0,
    });
    expect(away.status).toBe(400);
    expect((await sectorOf(ofB.id)).name).toBe('قطاع نطاق ب');
    expect((await sectorOf(mine.id)).branchId).toBe(A);
  });
});

describe('sectors and their lines (L-1, L-2)', () => {
  it('made with a pasted list: in its order, a repeat skipped and said, audited', async () => {
    const sector = await mkSector('قطاع لصق', ['خط أول', 'خط ثان']);
    const added = await okay<AddAtmCrewLinesResultDto>(
      call('post', `${LISTS}/sectors/${sector.id}/lines`, admin, {
        names: ['خط ثالث', 'أول', ' خط   ثالث ', 'خط رابع'],
      }),
      201,
    );
    expect(added).toEqual({ added: ['خط ثالث', 'خط رابع'], skipped: ['أول', 'خط ثالث'] });
    const read = await sectorOf(sector.id);
    expect(names(read)).toEqual(['خط أول', 'خط ثان', 'خط ثالث', 'خط رابع']);
    const audits = await AuditLogModel.find({
      'entityRef.moduleId': 'atm',
      'entityRef.entityId': { $in: [sector.id, ...read.lines.map((line) => line.id)] },
    })
      .lean<{ entityRef: { entityType: string }; action: string }[]>()
      .exec();
    expect(audits.filter((a) => a.entityRef.entityType === 'crewSector')).toHaveLength(1);
    expect(audits.filter((a) => a.entityRef.entityType === 'crewLine')).toHaveLength(4);
  });

  it('a taken name is 409, in its own branch and sector only; a stale version is 409', async () => {
    const one = await mkSector('قطاع مكرر', ['خط س']);
    const again = await call('post', `${LISTS}/sectors`, admin, { branchId: A, name: 'قطاع مكرر' });
    expect(again.status).toBe(409);
    expect(errorOf(again).code).toBe(ErrorCodes.DUPLICATE);
    // A failed make leaves nothing behind, and another branch may use the name.
    await mkSector('قطاع مكرر', ['خط س'], B);
    await okay(call('post', `${LISTS}/sectors/${one.id}/lines`, admin, { names: ['خط ص'] }), 201);
    const [first] = (await sectorOf(one.id)).lines;
    const clash = await call('patch', `${LISTS}/lines/${first?.id}`, admin, {
      name: 'ص',
      version: 0,
    });
    expect(clash.status).toBe(409);
    expect(errorOf(clash).code).toBe(ErrorCodes.DUPLICATE);
    await okay(call('patch', `${LISTS}/sectors/${one.id}`, admin, { nameEn: 'SYN', version: 0 }));
    const stale = await call('patch', `${LISTS}/sectors/${one.id}`, admin, {
      isActive: false,
      version: 0,
    });
    expect(stale.status).toBe(409);
    expect(errorOf(stale).code).toBe(ErrorCodes.STALE_DOCUMENT);
  });

  it('orders the sectors named among themselves, and a sector’s lines', async () => {
    const [x, y, z] = [
      await mkSector('قطاع ترتيب 1'),
      await mkSector('قطاع ترتيب 2', ['خط 1', 'خط 2', 'خط 3']),
      await mkSector('قطاع ترتيب 3'),
    ];
    const placeOf = async () =>
      (await page()).sectors
        .map((sector) => sector.id)
        .filter((id) => [x.id, y.id, z.id].includes(id));
    const others = async () =>
      (await page()).sectors
        .map((sector) => sector.id)
        .filter((id) => ![x.id, y.id, z.id].includes(id));
    const before = await others();
    expect(
      (await call('put', `${LISTS}/sectors/order`, admin, { ids: [z.id, x.id, y.id] })).status,
    ).toBe(204);
    expect(await placeOf()).toEqual([z.id, x.id, y.id]);
    expect(await others()).toEqual(before);

    const ids = y.lines.map((line) => line.id);
    const reversed = [...ids].reverse();
    expect(
      (await call('put', `${LISTS}/sectors/${y.id}/lines/order`, admin, { ids: reversed })).status,
    ).toBe(204);
    expect(names(await sectorOf(y.id))).toEqual(['خط 3', 'خط 2', 'خط 1']);
    // Sent by a page that has not seen every line: those it names share their places, the rest stay.
    const order = (some: string[]) =>
      call('put', `${LISTS}/sectors/${y.id}/lines/order`, admin, { ids: some });
    expect((await order(ids.slice(0, 2))).status).toBe(204);
    expect(names(await sectorOf(y.id))).toEqual(['خط 3', 'خط 1', 'خط 2']);
    expect((await order([ids[0]!, String(new Types.ObjectId())])).status).toBe(409);
  });

  it('CL-4 — a sector no branch owns takes no line until it has a branch', async () => {
    const loose = String(
      (await AtmCrewSectorModel.create({ branchId: null, name: 'قطاع قديم', sortOrder: 901 }))._id,
    );
    const refused = await call('post', `${LISTS}/sectors/${loose}/lines`, admin, {
      names: ['خط قديم'],
    });
    expect(refused.status).toBe(422);
    expect(errorOf(refused).code).toBe(ErrorCodes.ATM_CREW_SECTOR_NEEDS_BRANCH);
    const given = await okay<AtmCrewListsSectorDto>(
      call('patch', `${LISTS}/sectors/${loose}`, admin, { branchId: B, version: 0 }),
    );
    expect(given.branchId).toBe(B);
    await okay(call('post', `${LISTS}/sectors/${loose}/lines`, admin, { names: ['خط قديم'] }), 201);
  });
});

describe('a line renamed (CL-5)', () => {
  it('its standing rows and days from today on follow; a past day keeps its name; an open page still saves', async () => {
    const sector = await mkSector('قطاع إعادة تسمية', ['خط قبل', 'خط جار']);
    const other = await mkSector('قطاع جار', ['خط قبل']);
    const row = async (date: string, sectorId: string, direction: string, branchId = A) =>
      String(
        (
          await AtmCrewAssignmentModel.create({
            branchId: oid(branchId),
            date,
            sectorId: oid(sectorId),
            direction,
            plannedTime: '07:00',
          })
        )._id,
      );
    const past = await row(addDaysYmd(TODAY, -1), sector.id, 'خط قبل');
    const today = await row(TODAY, sector.id, 'خط قبل');
    const typed = await row(TODAY, sector.id, 'قبل'); // typed before the sector had lines
    const beside = await row(TODAY, sector.id, 'خط جار');
    const elsewhere = await row(TODAY, other.id, 'خط قبل');
    const standingOn = async (branchId: string, code: string) =>
      AtmStandingCrewModel.create({
        vehicleId: oid(await van(branchId, code)),
        vanSlot: 'main',
        sectorId: oid(sector.id),
        direction: 'خط قبل',
      });
    const standing = await standingOn(A, 'ATM-R5');
    // Another branch's rows on the sector — planned while every branch was offered it.
    const ofB = await row(TODAY, sector.id, 'خط قبل', B);
    const standingOfB = await standingOn(B, 'ATM-R6');
    const board = () =>
      okay<AtmCrewBoardDto>(call('get', `/atm/crew-board?date=${TODAY}&branchId=${A}`));
    const open = await board();

    const line = sector.lines[0]!;
    const renamed = await okay<{ name: string; version: number }>(
      call('patch', `${LISTS}/lines/${line.id}`, admin, { name: 'خط بعد', version: line.version }),
    );
    expect(renamed.name).toBe('خط بعد');
    const directionOf = async (id: string) =>
      (await AtmCrewAssignmentModel.findById(id).lean().exec())?.direction;
    expect(await directionOf(today)).toBe('خط بعد');
    expect(await directionOf(typed)).toBe('خط بعد');
    expect(await directionOf(past)).toBe('خط قبل');
    expect(await directionOf(beside)).toBe('خط جار');
    expect(await directionOf(elsewhere)).toBe('خط قبل');
    const after = await AtmStandingCrewModel.findById(standing._id).lean().exec();
    expect(after?.direction).toBe('خط بعد');
    expect(after?.__v).toBe(standing.__v);
    // B's stay as B planned them: A's manager reaches none of them.
    expect(await directionOf(ofB)).toBe('خط قبل');
    expect((await AtmStandingCrewModel.findById(standingOfB._id).lean().exec())?.direction).toBe(
      'خط قبل',
    );

    // The page read before the rename: its own rows as it drew them, and a new one on the old name.
    const body = {
      branchId: A,
      date: TODAY,
      version: open.version,
      filedAs: open.filedAs,
      rows: [
        ...open.vehiclelessRows.map(({ createdAt: _createdAt, ...rest }) => rest),
        {
          vehicleId: null,
          shift: 'morning',
          sectorId: sector.id,
          direction: 'خط قبل',
          plannedTime: '09:00',
          shiftTypeId: null,
          rowColour: null,
          leaderEmployeeId: null,
          specialist1EmployeeId: null,
          specialist2EmployeeId: null,
        },
      ],
    };
    const saved = await okay<AtmCrewBoardDto & { changedCount: number }>(
      call('post', '/atm/crew-board', admin, body),
    );
    expect(saved.changedCount).toBe(1);
    expect(
      saved.vehiclelessRows
        .filter((r) => r.sectorId === sector.id)
        .map((r) => r.direction)
        .sort(),
    ).toEqual(['خط بعد', 'خط بعد', 'خط بعد', 'خط جار']);

    // A row a save in flight put back on the old name is caught by the next rename.
    const missed = await row(TODAY, sector.id, 'خط قبل');
    const again = await okay<{ name: string }>(
      call('patch', `${LISTS}/lines/${line.id}`, admin, {
        name: 'خط بعدها',
        version: renamed.version,
      }),
    );
    expect(again.name).toBe('خط بعدها');
    expect(await directionOf(missed)).toBe('خط بعدها');
    expect(await directionOf(today)).toBe('خط بعدها');

    // The old name taken by a new line means the new line.
    await okay(
      call('post', `${LISTS}/sectors/${sector.id}/lines`, admin, { names: ['خط قبل'] }),
      201,
    );
    expect((await AtmCrewLineModel.findById(line.id).lean().exec())?.formerKeys).toEqual(['بعد']);
    await AtmStandingCrewModel.deleteMany({ sectorId: oid(sector.id) }).exec();
  });
});

describe('ATM’s own types (L-5, L-7)', () => {
  it('begun as the cash-transfer list under its own ids; stopping one here leaves theirs', async () => {
    const cash = await okay<OperationsShiftTypeDto[]>(
      call('get', '/operations/shift-types?page=1&pageSize=100'),
    );
    const own = (await page()).types;
    expect(own.map((type) => [type.id, type.name, type.colour])).toEqual(
      cash.map((type) => [type.id, type.name, type.colour]),
    );
    const type = own[0]!;
    // `version: 0` — a copied type can be edited.
    const stopped = await okay<AtmCrewTypeDto>(
      call('patch', `${LISTS}/types/${type.id}`, admin, { isActive: false, version: 0 }),
    );
    expect(stopped.isActive).toBe(false);
    const after = await okay<OperationsShiftTypeDto[]>(
      call('get', '/operations/shift-types?page=1&pageSize=100'),
    );
    expect(after.find((t) => t.id === type.id)?.isActive).toBe(true);
    const made = await okay<AtmCrewTypeDto>(
      call('post', `${LISTS}/types`, admin, { name: 'نوع صراف', colour: 'rose' }),
      201,
    );
    const ids = (await page()).types.map((t) => t.id);
    expect(ids.at(-1)).toBe(made.id);
    expect(
      (await call('put', `${LISTS}/types/order`, admin, { ids: [made.id, ...ids.slice(0, -1)] }))
        .status,
    ).toBe(204);
    expect((await page()).types[0]?.id).toBe(made.id);
  });
});

describe('the boot step (§4.1)', () => {
  it('copies the shared lists under their ids, once; a later cash type only when a row uses it; moves a linked branch’s days', async () => {
    await okay(
      call('put', '/atm/branch-links', admin, { links: [{ branchId: L, actsAsBranchId: A }] }),
    );
    const [ofL, ofA] = [await van(L, 'ATM-B1'), await van(A, 'ATM-B2')];
    const day = async (date: string, vehicleId: string | null) =>
      String(
        (
          await AtmCrewAssignmentModel.create({
            branchId: oid(A),
            date,
            vehicleId: vehicleId === null ? null : oid(vehicleId),
            vanSlot: vehicleId === null ? null : 'main',
            plannedTime: '08:00',
          })
        )._id,
      );
    const tomorrow = addDaysYmd(TODAY, 1);
    const rows = {
      past: await day(addDaysYmd(TODAY, -1), ofL),
      today: await day(TODAY, ofL),
      next: await day(tomorrow, ofL),
      ofA: await day(tomorrow, ofA),
      noVan: await day(tomorrow, null),
    };
    const branchOf = async (id: string) =>
      String((await AtmCrewAssignmentModel.findById(id).lean().exec())?.branchId);
    // Saved on the shared board with the linked branch's vans left without a crew; and one long past.
    const bare = addDaysYmd(TODAY, 3);
    for (const date of [addDaysYmd(TODAY, -5), bare]) {
      await AtmCrewDayModel.create({ branchId: oid(A), date, version: 4 });
    }
    const versionOn = async (date: string) =>
      (await okay<AtmCrewBoardDto>(call('get', `/atm/crew-board?date=${date}&branchId=${L}`)))
        .version;

    // The day before the release: no ATM list, the shared sectors as Operations kept them.
    await Promise.all([
      AtmCrewTypeModel.deleteMany({}).exec(),
      AtmCrewSectorModel.deleteMany({}).exec(),
      AtmCrewLineModel.deleteMany({}).exec(),
    ]);
    const source = mongoose.connection.collection('operations_sectors');
    await source.deleteMany({});
    const old = [
      { name: 'ب قديم', sortOrder: null, isActive: true },
      { name: 'أ قديم', sortOrder: null, isActive: false },
      { name: 'محذوف', sortOrder: 0, isActive: true, isDeleted: true },
    ].map((sector) => ({
      _id: new Types.ObjectId(),
      nameEn: null,
      isDeleted: false,
      createdAt: new Date('2026-12-02T08:00:00.000Z'),
      ...sector,
    }));
    await source.insertMany(old);

    await migrateAtmCrewLists();
    expect(await branchOf(rows.past)).toBe(A);
    expect(await branchOf(rows.today)).toBe(L);
    expect(await branchOf(rows.next)).toBe(L);
    expect(await branchOf(rows.ofA)).toBe(A);
    expect(await branchOf(rows.noVan)).toBe(A);
    // A day the shared board saved is a saved day of the linked branch's own, crewed or not.
    expect(await versionOn(bare)).toBe(1);
    expect(await versionOn(addDaysYmd(TODAY, -5))).toBe(0);
    expect(await versionOn(addDaysYmd(TODAY, 4))).toBe(0);
    const cash = await okay<OperationsShiftTypeDto[]>(
      call('get', '/operations/shift-types?page=1&pageSize=100'),
    );
    const first = await page();
    expect(first.types.map((type) => type.id)).toEqual(cash.map((type) => type.id));
    expect(first.sectors.map((s) => [s.id, s.name, s.branchId, s.isActive])).toEqual([
      [String(old[1]?._id), 'أ قديم', null, false],
      [String(old[0]?._id), 'ب قديم', null, true],
    ]);
    // A copied sector takes an edit, and an order on a list never arranged.
    await okay(
      call('patch', `${LISTS}/sectors/${String(old[0]?._id)}`, admin, { branchId: A, version: 0 }),
    );
    await call('put', `${LISTS}/sectors/order`, admin, {
      ids: old.slice(0, 2).map((s) => String(s._id)),
    });
    expect((await page()).sectors.map((s) => s.name)).toEqual(['ب قديم', 'أ قديم']);

    // The next boots: nothing moves, nothing is copied twice, a stop holds; a cash type added since is
    // not ATM's until a row uses it, and a sector an older release added arrives.
    const again = await day(tomorrow, await van(L, 'ATM-B3'));
    await okay(
      call('patch', `${LISTS}/types/${cash[0]?.id}`, admin, { isActive: false, version: 0 }),
    );
    const [unused, used] = [
      await okay<{ id: string }>(
        call('post', '/operations/shift-types', admin, { name: 'نوع نقل فقط' }),
        201,
      ),
      await okay<{ id: string }>(
        call('post', '/operations/shift-types', admin, { name: 'نوع مستخدم' }),
        201,
      ),
    ];
    await AtmCrewAssignmentModel.updateOne(
      { _id: oid(again) },
      { $set: { shiftTypeId: oid(used.id) } },
    ).exec();
    const late = { ...old[0]!, _id: new Types.ObjectId(), name: 'أضيف لاحقا' };
    await source.insertOne(late);
    await migrateAtmCrewLists();
    await migrateAtmCrewLists();
    expect(await branchOf(again)).toBe(A);
    const later = await page();
    expect(later.types.map((type) => type.id)).toEqual([...cash.map((t) => t.id), used.id]);
    expect(later.types.map((type) => type.id)).not.toContain(unused.id);
    expect(later.types[0]?.isActive).toBe(false);
    expect(later.sectors.map((s) => s.name)).toEqual(['ب قديم', 'أ قديم', 'أضيف لاحقا']);
    expect(later.sectors[0]?.branchId).toBe(A);
  });

  // §4.2 — the owner's sheets, from the private variable: all or none, once.
  it('loads the list a release carries: by the branch’s name, in its order, and never twice', async () => {
    const admins = vi.spyOn(userService, 'findByEmail').mockResolvedValue({
      _id: oid(adminId),
    } as never);
    const load = (list: unknown) => importAtmCrewLists(JSON.stringify(list));
    const mine = (dto: AtmCrewListsDto) =>
      dto.sectors
        .filter((sector) => sector.name.startsWith('حمولة'))
        .map((sector) => [sector.branchId, sector.name, names(sector)]);
    const first = { branch: 'قوائم أ', sector: 'حمولة ١', lines: ['خط س 1', ' خط  س 2 ', 'س 1'] };
    const second = { branch: 'فرع قوائم ب', sector: 'حمولة ٢', lines: ['26 يوليو'] };

    // Nothing at all: not a list, a branch that is not there beside one that is, no list.
    await importAtmCrewLists('[{');
    await load([{ ...first, note: 'x' }]);
    await load([first, { ...second, branch: 'فرع لا وجود له' }]);
    await importAtmCrewLists('');
    expect(mine(await page())).toEqual([]);

    await load([first, second]);
    const loaded = [
      [A, 'حمولة ١', ['خط س 1', 'خط س 2']],
      [B, 'حمولة ٢', ['26 يوليو']],
    ];
    expect(mine(await page())).toEqual(loaded);

    // The next boot, one sector renamed since: neither it nor anything new is written.
    const renamed = (await page()).sectors.find((sector) => sector.name === 'حمولة ٢')!;
    await okay(
      call('patch', `${LISTS}/sectors/${renamed.id}`, admin, { name: 'حمولة ثانية', version: 0 }),
    );
    await load([first, second, { ...second, sector: 'حمولة ٣' }]);
    expect(mine(await page())).toEqual([loaded[0], [B, 'حمولة ثانية', ['26 يوليو']]]);
    admins.mockRestore();
  });
});
