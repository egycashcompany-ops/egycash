// «تسجيل البصمات» — HR's registration page over the fingerprint machines, against a real mongo and the
// real HTTP stack. The owner's rules (2026-12-22), held by the server and not by what the page shows:
//
//   - someone given the role at one branch sees and reaches that branch's machines only;
//   - they can add a person and register a finger, and nothing else: no delete, no admin, no settings,
//     and none of IT's own fingerprint routes;
//   - they cannot become a machine admin by registering a finger under an admin's ID;
//   - after registering, they can carry the fingerprints to their branch's other machines, and never
//     onto an admin's ID or somebody else's;
//   - what they read carries no address, serial or admin list.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  ItFpAgentReportSchema,
  type HrFpMachineDto,
  type HrFpPersonDto,
  type HrFpRequestDto,
  type HrFpTransferDto,
  type HrFpTransferTargetsDto,
  type ItFpAgentCommandDto,
  type ItFpAgentResult,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { HR_FINGERPRINT_REGISTRAR_ROLE_KEY } from '../../src/modules/hr/hr.seed';
import { rbacService } from '../../src/platform/rbac';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { BranchModel } from '../../src/platform/organization/branches/branch.model';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';
import { itFingerprintFleetService as fleet } from '../../src/modules/it/fingerprint-fleet';
import {
  ItFpCommandModel,
  ItFpTransferModel,
} from '../../src/modules/it/fingerprint-fleet/fleet.model';

const PASSWORD = 'Str0ng#Pass!';
const BASE = '/api/v1/it/fingerprint-registration';
const IT = '/api/v1/it/fingerprint-fleet';
const A = new Types.ObjectId();
const B = new Types.ObjectId();
const SERVER_A = '7e2b9c14-3d5a-4f6e-9b1c-2a8d0e4f6ca1';
const SERVER_B = '7e2b9c14-3d5a-4f6e-9b1c-2a8d0e4f6cb2';
const KEY_A = `${SERVER_A}:1`;
const KEY_B = `${SERVER_B}:1`;
const ADMIN = '1';
const PERSON = '4821';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let branchToken: string;
let companyToken: string;
let nobodyToken: string;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-fp-registration-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const agent: AuthContext = {
  userId: String(new Types.ObjectId()),
  sessionId: 'hr-fp-registration',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'en',
  permissions: { 'itFingerprint.agent': 'organization' },
  permissionVersion: 1,
  isPrivileged: false,
};

/** One report of a branch server: its machine 1, and any others given with who holds PERSON's ID there. */
const report = async (
  serverId: string,
  serverName: string,
  others: {
    n: number;
    holder: string | null;
    admin?: boolean;
    fpVersion?: number;
    enabled?: boolean;
  }[] = [],
  results: ItFpAgentResult[] = [],
): Promise<ItFpAgentCommandDto[]> => {
  const list = [{ n: 1, holder: 'Sample person' }, ...others];
  const { commands } = await fleet.report(
    agent,
    ItFpAgentReportSchema.parse({
      serverId,
      serverName,
      version: '1.1.3',
      connectorOnline: true,
      reportedAt: new Date().toISOString(),
      machines: list.map((x) => ({
        key: `${serverId}:${String(x.n)}`,
        configId: x.n,
        name: x.n === 1 ? `Door of ${serverName}` : `Machine ${String(x.n)}`,
        ip: '10.0.0.31',
        port: 4370,
        role: 'attendance',
        enabled: x.enabled ?? true,
        serial: 'SERIAL-1',
        deviceCode: null,
        model: 'K40',
        firmware: null,
        fpVersion: x.fpVersion ?? 10,
        lastSeenAt: null,
        lastSync: null,
        lastScanAt: null,
        live: null,
        capacity: null,
        people: 2,
        admins: [{ id: ADMIN, name: 'Sample admin', admin: true }],
        peopleHash: 'h1',
      })),
      results,
    }),
  );
  for (const x of list) {
    await fleet.people(agent, {
      serverId,
      machineKey: `${serverId}:${String(x.n)}`,
      peopleHash: 'h1',
      people: [
        { id: ADMIN, name: 'Sample admin', admin: true },
        ...(x.holder === null ? [] : [{ id: PERSON, name: x.holder, admin: x.admin ?? false }]),
      ],
    });
  }
  return commands;
};

const mkUser = async (email: string, branchId: Types.ObjectId | null): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: {
        branchId: branchId === null ? null : String(branchId),
        departmentId: null,
        sectionId: null,
        jobTitleId: null,
      },
    },
    null,
  );
  await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
  await userService.forceActivate(String(user._id));
  return String(user._id);
};

const login = async (email: string): Promise<string> => {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const read = (path: string, token = branchToken): request.Test =>
  request(app).get(path).set('Authorization', `Bearer ${token}`);
const send = (body: object, token = branchToken): request.Test =>
  request(app).post(`${BASE}/requests`).set('Authorization', `Bearer ${token}`).send(body);
const people = (key: string): string => `${BASE}/machines/${encodeURIComponent(key)}/people`;

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  for (const [_id, code, en] of [
    [A, '910', 'Sample North'],
    [B, '920', 'Sample South'],
  ] as const) {
    await BranchModel.create({
      _id,
      path: String(_id),
      code,
      name: { en, ar: en },
      status: 'active',
    });
  }
  const role = await RoleModel.findOne({ key: HR_FINGERPRINT_REGISTRAR_ROLE_KEY }).lean().exec();
  const roleId = String(role?._id);
  await rbacService.ensureAssignment(await mkUser('fp-reg-branch@ecms.local', A), roleId, 'branch');
  await rbacService.ensureAssignment(
    await mkUser('fp-reg-company@ecms.local', null),
    roleId,
    'organization',
  );
  await mkUser('fp-reg-nobody@ecms.local', A);
  branchToken = await login('fp-reg-branch@ecms.local');
  companyToken = await login('fp-reg-company@ecms.local');
  nobodyToken = await login('fp-reg-nobody@ecms.local');
  await report(SERVER_A, 'Sample North');
  await report(SERVER_B, 'Sample South');
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('the role', () => {
  it('holds the registration key and nothing else', async () => {
    const role = await RoleModel.findOne({ key: HR_FINGERPRINT_REGISTRAR_ROLE_KEY }).lean().exec();
    expect(role?.permissionKeys).toEqual(['attendanceFingerprint.register']);
  });

  it('is needed: a login without it is refused everywhere', async () => {
    for (const path of [`${BASE}/machines`, `${BASE}/requests`, people(KEY_A)])
      expect((await read(path, nobodyToken)).status, path).toBe(403);
    expect(
      (
        await send(
          { kind: 'enroll_finger', machineKey: KEY_A, userId: PERSON, params: { finger: 6 } },
          nobodyToken,
        )
      ).status,
    ).toBe(403);
  });
});

describe('one branch only', () => {
  it('lists the branch’s machines, and every branch’s for a company-wide grant', async () => {
    expect(data<HrFpMachineDto[]>(await read(`${BASE}/machines`)).map((m) => m.key)).toEqual([
      KEY_A,
    ]);
    expect(
      data<HrFpMachineDto[]>(await read(`${BASE}/machines`, companyToken))
        .map((m) => m.key)
        .sort(),
    ).toEqual([KEY_A, KEY_B].sort());
  });

  it('answers 404 for another branch’s machine, to a read and to a registration, and queues nothing', async () => {
    expect((await read(people(KEY_B))).status).toBe(404);
    expect(
      (
        await send({
          kind: 'add_person',
          machineKey: KEY_B,
          userId: '700',
          params: { name: 'Sample' },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await send({
          kind: 'enroll_finger',
          machineKey: KEY_B,
          userId: PERSON,
          params: { finger: 6 },
        })
      ).status,
    ).toBe(404);
    expect(await ItFpCommandModel.countDocuments({ machineKey: KEY_B }).exec()).toBe(0);
  });

  it('keeps the branch when the branch switcher names another one', async () => {
    const res = await read(`${BASE}/machines`).set('X-Branch-Id', String(B));
    expect(data<HrFpMachineDto[]>(res).map((m) => m.key)).toEqual([KEY_A]);
  });

  it('does not show another branch’s registration, in the list or by its id', async () => {
    const made = await send(
      { kind: 'enroll_finger', machineKey: KEY_B, userId: PERSON, params: { finger: 2 } },
      companyToken,
    );
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const { id } = data<HrFpRequestDto>(made);
    expect((await read(`${BASE}/requests/${id}`)).status).toBe(404);
    expect(data<HrFpRequestDto[]>(await read(`${BASE}/requests`)).map((r) => r.id)).not.toContain(
      id,
    );
  });
});

describe('registration only', () => {
  it('adds a person, never as an admin, and registers their finger', async () => {
    const added = await send({
      kind: 'add_person',
      machineKey: KEY_A,
      userId: '555',
      params: { name: 'New person' },
    });
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    const stored = await ItFpCommandModel.findById(data<HrFpRequestDto>(added).id).lean().exec();
    expect(stored?.params).toEqual({ name: 'New person', admin: false });
    const finger = await send({
      kind: 'enroll_finger',
      machineKey: KEY_A,
      userId: '555',
      params: { finger: 6 },
    });
    expect(finger.status, JSON.stringify(finger.body)).toBe(201);
    expect(data<HrFpRequestDto>(finger)).toMatchObject({
      kind: 'enroll_finger',
      userId: '555',
      finger: 6,
      status: 'waiting',
    });
  });

  it('names a person added a moment ago, before the machine’s new list has arrived', async () => {
    const added = data<HrFpRequestDto>(
      await send({
        kind: 'add_person',
        machineKey: KEY_A,
        userId: '557',
        params: { name: 'Just added' },
      }),
    );
    await ItFpCommandModel.updateOne({ _id: added.id }, { $set: { status: 'succeeded' } }).exec();
    const finger = data<HrFpRequestDto>(
      await send({
        kind: 'enroll_finger',
        machineKey: KEY_A,
        userId: '557',
        params: { finger: 6 },
      }),
    );
    expect(finger.personName).toBe('Just added');
    expect(data<HrFpRequestDto>(await read(`${BASE}/requests/${finger.id}`)).personName).toBe(
      'Just added',
    );
    expect(
      data<HrFpRequestDto[]>(await read(`${BASE}/requests`)).find((r) => r.id === finger.id)
        ?.personName,
    ).toBe('Just added');
  });

  it('refuses an admin flag, and every other kind of action', async () => {
    const before = await ItFpCommandModel.countDocuments({}).exec();
    expect(
      (
        await send({
          kind: 'add_person',
          machineKey: KEY_A,
          userId: '556',
          params: { name: 'X', admin: true },
        })
      ).status,
    ).toBe(400);
    for (const kind of [
      'delete_person',
      'delete_finger',
      'make_admin',
      'remove_admin',
      'rename_person',
      'update_machine',
      'remove_machine',
      'sync',
      'set_time',
    ])
      expect(
        (await send({ kind, machineKey: KEY_A, userId: PERSON, params: { name: 'X' } })).status,
        kind,
      ).toBe(400);
    expect(await ItFpCommandModel.countDocuments({}).exec()).toBe(before);
  });

  it('refuses a finger under an admin’s ID, or under someone being made one', async () => {
    expect(
      (
        await send({
          kind: 'enroll_finger',
          machineKey: KEY_A,
          userId: ADMIN,
          params: { finger: 6 },
        })
      ).status,
    ).toBe(422);
    await fleet.command(
      { ...agent, permissions: { 'itFingerprint.manage': 'organization' } },
      { kind: 'make_admin', machineKey: KEY_A, userId: PERSON },
      {
        scope: 'organization',
        userId: agent.userId,
        branchId: null,
        departmentId: null,
        sectionId: null,
      },
    );
    expect(
      (
        await send({
          kind: 'enroll_finger',
          machineKey: KEY_A,
          userId: PERSON,
          params: { finger: 6 },
        })
      ).status,
    ).toBe(422);
  });

  it('opens none of IT’s fingerprint routes', async () => {
    for (const path of [
      '/machines',
      `/machines/${encodeURIComponent(KEY_A)}`,
      '/people?search=sample',
      '/activity',
      '/leavers',
      '/removals',
    ])
      expect((await read(`${IT}${path}`)).status, path).toBe(403);
    const auth = `Bearer ${branchToken}`;
    expect(
      (
        await request(app)
          .post(`${IT}/commands`)
          .set('Authorization', auth)
          .send({ kind: 'delete_person', machineKey: KEY_A, userId: PERSON })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .delete(`${IT}/machines/${encodeURIComponent(KEY_A)}`)
          .set('Authorization', auth)
      ).status,
    ).toBe(403);
  });

  it('sends the page no address, serial or admin list, and marks an admin as locked', async () => {
    const machines = await read(`${BASE}/machines`);
    expect(Object.keys(data<HrFpMachineDto[]>(machines)[0] ?? {}).sort()).toEqual(
      ['branch', 'busy', 'key', 'name', 'people', 'role', 'serverName', 'state'].sort(),
    );
    expect(JSON.stringify(machines.body)).not.toMatch(/10\.0\.0\.31|SERIAL-1|Sample admin/);
    const listed = data<HrFpPersonDto[]>(await read(people(KEY_A)));
    expect(listed.find((p) => p.id === ADMIN)?.locked).toBe(true);
    expect(listed.find((p) => p.id === PERSON)?.locked).toBe(false);
  });
});

describe('transferring after a registration', () => {
  const at = (n: number): string => `${SERVER_A}:${String(n)}`;
  const others = [
    { n: 2, holder: null },
    { n: 3, holder: 'Sample person', admin: true },
    { n: 4, holder: 'Somebody Else' },
    { n: 5, holder: null, fpVersion: 9 },
    { n: 6, holder: null, enabled: false },
    { n: 7, holder: ' sample PERSON ' },
  ];
  const move = (
    toMachineKey: string,
    userId = PERSON,
    fromMachineKey = KEY_A,
    token = branchToken,
  ): request.Test =>
    request(app)
      .post(`${BASE}/transfers`)
      .set('Authorization', `Bearer ${token}`)
      .send({ fromMachineKey, toMachineKey, userId });
  const targets = (from: string, token = branchToken): request.Test =>
    read(
      `${BASE}/transfers/targets?fromMachineKey=${encodeURIComponent(from)}&userId=${PERSON}`,
      token,
    );

  beforeAll(async () => {
    // The admin asked for in an earlier test is over; PERSON is an ordinary person again.
    await ItFpCommandModel.deleteMany({}).exec();
    await report(SERVER_A, 'Sample North', others);
  });

  it('offers the branch’s other machines only, each with why it cannot be used', async () => {
    const res = data<HrFpTransferTargetsDto>(await targets(KEY_A));
    expect(res.available).toBe(true);
    expect(Object.fromEntries(res.targets.map((m) => [m.key, m.block]))).toEqual({
      [at(2)]: null,
      [at(3)]: 'admin',
      [at(4)]: 'otherPerson',
      [at(5)]: 'algorithm',
      [at(6)]: 'off',
      [at(7)]: null,
    });
    expect(res.targets.find((m) => m.key === at(7))?.has).toBe(true);
    expect((await targets(KEY_B)).status).toBe(404);
    expect((await targets(KEY_A, nobodyToken)).status).toBe(403);
  });

  it('refuses the same machines when asked directly, another branch’s, and an admin’s ID; nothing is queued', async () => {
    for (const n of [3, 4, 5, 6]) expect((await move(at(n))).status, String(n)).toBe(422);
    expect((await move(KEY_B)).status).toBe(404);
    expect((await move(at(2), PERSON, KEY_B)).status).toBe(404);
    expect((await move(at(2), ADMIN)).status).toBe(422);
    expect((await move(at(2), '99999')).status).toBe(422);
    expect((await move(at(2), PERSON, KEY_A, nobodyToken)).status).toBe(403);
    expect(await ItFpTransferModel.countDocuments({}).exec()).toBe(0);
  });

  it('carries the fingerprints across, sealed on the way and wiped after', async () => {
    const made = await move(at(2));
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const { id } = data<HrFpTransferDto>(made);
    const [exported] = await report(SERVER_A, 'Sample North', others);
    expect(exported).toMatchObject({ kind: 'export_person', machineKey: KEY_A, userId: PERSON });
    const template = Buffer.from('sample-template').toString('base64');
    const [imported] = await report(SERVER_A, 'Sample North', others, [
      {
        commandId: exported?.id ?? '',
        status: 'succeeded',
        result: {
          payload: {
            fpVersion: 10,
            person: { userId: PERSON, name: 'Sample person' },
            fingers: [{ fid: 6, template }],
          },
        },
      },
    ]);
    expect(imported).toMatchObject({ kind: 'import_person', machineKey: at(2), userId: PERSON });
    const held = await ItFpTransferModel.findById(id).lean().exec();
    expect(held?.payload).not.toBeNull();
    expect(JSON.stringify(held)).not.toContain(template);
    await report(SERVER_A, 'Sample North', others, [
      { commandId: imported?.id ?? '', status: 'succeeded', result: {} },
    ]);
    expect((await ItFpTransferModel.findById(id).lean().exec())?.payload).toBeNull();
    const listed = await read(`${BASE}/transfers`);
    expect(data<HrFpTransferDto[]>(listed)[0]).toMatchObject({
      id,
      status: 'done',
      toMachineKey: at(2),
    });
    expect(JSON.stringify(listed.body)).not.toMatch(/payload|template/);
  });

  it('does not list a transfer that leaves the branch', async () => {
    const out = await move(KEY_B, PERSON, KEY_A, companyToken);
    expect(out.status, JSON.stringify(out.body)).toBe(201);
    const { id } = data<HrFpTransferDto>(out);
    expect(data<HrFpTransferDto[]>(await read(`${BASE}/transfers`)).map((x) => x.id)).not.toContain(
      id,
    );
    expect(
      data<HrFpTransferDto[]>(await read(`${BASE}/transfers`, companyToken)).map((x) => x.id),
    ).toContain(id);
  });
});
