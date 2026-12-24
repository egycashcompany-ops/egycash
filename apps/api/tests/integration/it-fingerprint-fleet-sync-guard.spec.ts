// «شبكة أجهزة البصمة» — «مزامنة» pressed again and again. Each sync makes the branch server read the
// whole machine (about a minute for 68k records), so presses in a row must never pile up there:
//
//   - a press while that machine's sync is still open answers with the open one (200), nothing new
//     queued — also when the presses arrive at the same moment;
//   - a press within IT_FP_COOLDOWN_SECONDS of the last one ending is refused (429, IT_FP_COOLDOWN,
//     Retry-After), saying how long to wait;
//   - «ضبط الساعة» folds and cools down the same way, on its own;
//   - the machine says where its sync is (`syncRequest`), so a refreshed page keeps the button off.
//
// Against a real mongo and the real HTTP stack: the branch server's side is its own report, as in
// it-fingerprint-fleet-transfer.spec.ts. Machine addresses are sample ones (10.0.0.x).
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  ErrorCodes,
  IT_FP_COOLDOWN_SECONDS,
  ItFpAgentReportSchema,
  SettingKeys,
  platformPermissions,
  type ItFpAgentResult,
  type ItFpCommandDto,
  type ItFpFleetDto,
  type ItFpMachineDetailDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { itPermissions } from '../../src/modules/it/it.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';
import { itFingerprintFleetService as fleet } from '../../src/modules/it/fingerprint-fleet';
import { ItFpCommandModel } from '../../src/modules/it/fingerprint-fleet/fleet.model';
import { OPEN_STATUSES } from '../../src/modules/it/fingerprint-fleet/fleet-shared';

const PASSWORD = 'Str0ng#Pass!';
const SERVER = '3c7d2a90-5e1b-4f2a-8c6d-0b9e4f1a7c33';
const ONE = `${SERVER}:1`;
const TWO = `${SERVER}:2`;

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let operatorToken: string;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-fp-sync-guard-test-${Date.now()}`;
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
  sessionId: 'fp-sync-guard',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'en',
  permissions: { 'itFingerprint.agent': 'organization' },
  permissionVersion: 1,
  isPrivileged: false,
};

const machine = (configId: number, ip: string) => ({
  key: `${SERVER}:${configId}`,
  configId,
  name: `K40 - door ${configId}`,
  ip,
  port: 4370,
  role: 'attendance' as const,
  enabled: true,
  serial: null,
  deviceCode: null,
  model: 'K40',
  firmware: null,
  fpVersion: 10,
  lastSeenAt: null,
  lastSync: null,
  lastScanAt: null,
  live: null,
  capacity: null,
  people: 0,
  admins: [],
  peopleHash: '',
});

/** The branch server's report: its two machines, and the outcomes it carries. */
const report = (results: ItFpAgentResult[] = []) =>
  fleet.report(
    agent,
    ItFpAgentReportSchema.parse({
      serverId: SERVER,
      serverName: 'Sample branch',
      version: '1.1.3',
      connectorOnline: true,
      reportedAt: new Date().toISOString(),
      machines: [machine(1, '10.0.0.21'), machine(2, '10.0.0.22')],
      results,
    }),
  );

const mkUser = async (email: string): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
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
const failure = (res: request.Response) =>
  (
    res.body as {
      error: {
        code: string;
        message: string;
        details?: { field?: string; code: string; message: string }[];
      };
    }
  ).error;

const press = (kind: 'sync' | 'set_time', machineKey: string): request.Test =>
  request(app)
    .post('/api/v1/it/fingerprint-fleet/commands')
    .set('Authorization', `Bearer ${operatorToken}`)
    .send({ kind, machineKey });

const openOf = (kind: string, machineKey: string) =>
  ItFpCommandModel.countDocuments({
    kind,
    machineKey,
    status: { $in: ['waiting', 'sent', 'queued', 'running'] },
  }).exec();
const allOf = (kind: string, machineKey: string) =>
  ItFpCommandModel.countDocuments({ kind, machineKey }).exec();

const machineDetail = async (key: string): Promise<ItFpMachineDetailDto> => {
  const res = await request(app)
    .get(`/api/v1/it/fingerprint-fleet/machines/${encodeURIComponent(key)}`)
    .set('Authorization', `Bearer ${operatorToken}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<ItFpMachineDetailDto>(res);
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...itPermissions].map((p) => p.key),
  );
  const adminId = await mkUser('fp-guard-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  await settingsService.set(
    {
      userId: adminId,
      sessionId: 'seed',
      branchId: null,
      departmentId: null,
      sectionId: null,
      locale: 'en',
      permissions: { 'setting.edit': 'organization' },
      permissionVersion: 1,
      isPrivileged: true,
    },
    { key: SettingKeys.TotpEnforcedForPrivileged, scope: 'organization', value: false },
  );
  const operatorRole = await rbacService.createRole(
    {
      name: { en: 'Fingerprint operator', ar: 'مشغّل البصمة' },
      permissionKeys: ['itFingerprint.view', 'itFingerprint.operate'],
    },
    adminId,
  );
  const operatorId = await mkUser('fp-guard-operator@ecms.local');
  await rbacService.ensureAssignment(operatorId, String(operatorRole._id), 'organization');
  operatorToken = await login('fp-guard-operator@ecms.local');

  await report();
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('«Sync now» pressed again while that sync is open', () => {
  it('two quick presses give one command: the second answers with the first (200)', async () => {
    const first = await press('sync', ONE);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const again = await press('sync', ONE);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(data<ItFpCommandDto>(again).id).toBe(data<ItFpCommandDto>(first).id);
    expect(await openOf('sync', ONE)).toBe(1);
  });

  it('still answers with the open one once the branch server has it (sent, then running)', async () => {
    const open = await ItFpCommandModel.findOne({ kind: 'sync', machineKey: ONE }).lean().exec();
    await report(); // hands the sync to the branch server: «sent»
    expect((await press('sync', ONE)).status).toBe(200);
    await report([{ commandId: String(open?._id), status: 'running', message: null }]);
    const pressed = await press('sync', ONE);
    expect(pressed.status).toBe(200);
    expect(data<ItFpCommandDto>(pressed).id).toBe(String(open?._id));
    expect(await allOf('sync', ONE)).toBe(1);
  });

  it('a person ID sent with Sync gets nobody past the fold: the machine is still asked once', async () => {
    const open = await ItFpCommandModel.findOne({ kind: 'sync', machineKey: ONE }).lean().exec();
    const withPerson = await request(app)
      .post('/api/v1/it/fingerprint-fleet/commands')
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ kind: 'sync', machineKey: ONE, userId: '7' });
    expect(withPerson.status, JSON.stringify(withPerson.body)).toBe(200);
    expect(data<ItFpCommandDto>(withPerson).id).toBe(String(open?._id));
    expect(await allOf('sync', ONE)).toBe(1);
  });

  it('presses at the same moment give one command too, and only one press created it', async () => {
    const answers = await Promise.all([press('sync', TWO), press('sync', TWO), press('sync', TWO)]);
    for (const a of answers) expect([200, 201], JSON.stringify(a.body)).toContain(a.status);
    expect(answers.filter((a) => a.status === 201)).toHaveLength(1);
    expect(new Set(answers.map((a) => data<ItFpCommandDto>(a).id)).size).toBe(1);
    expect(await allOf('sync', TWO)).toBe(1);
  });

  it('the same, when the press that began first is the last one written', async () => {
    // The first press stalls on its way to the database, and a second one is written and answered
    // meanwhile. What is open is read before either write, so only the write itself can tell.
    const commands = ItFpCommandModel.collection;
    const insertOne = commands.insertOne.bind(commands);
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    let stalled = (): void => undefined;
    const reached = new Promise<void>((resolve) => (stalled = resolve));
    const spy = vi.spyOn(commands, 'insertOne').mockImplementationOnce(async (...args) => {
      stalled();
      await held;
      return insertOne(...args);
    });
    try {
      const began = press('set_time', TWO).then((res) => res);
      await reached;
      const written = await press('set_time', TWO);
      expect(written.status, JSON.stringify(written.body)).toBe(201);
      release();
      const late = await began;
      expect(late.status, JSON.stringify(late.body)).toBe(200);
      expect(data<ItFpCommandDto>(late).id).toBe(data<ItFpCommandDto>(written).id);
      expect(await allOf('set_time', TWO)).toBe(1);
    } finally {
      release();
      spy.mockRestore();
      // The clock's own tests, below, start from a machine nobody has asked.
      await ItFpCommandModel.deleteMany({ kind: 'set_time', machineKey: TWO }).exec();
    }
  });

  it('the database holds one open command per request, for every status that counts as open', async () => {
    const indexes = await ItFpCommandModel.collection.indexes();
    const one = indexes.find((i) => i.name === 'ux_open_command');
    expect(one).toMatchObject({ unique: true, key: { openKey: 1 } });
    expect(one?.partialFilterExpression).toEqual({
      openKey: { $type: 'string' },
      status: { $in: OPEN_STATUSES },
    });
  });

  it('the same, when the presses meet inside ECMS: one is written, the others are answered with it', async () => {
    // Called side by side in one process, every press reads «nothing open» before any of them
    // writes — the race the unique index is for.
    const operator: AuthContext = {
      ...agent,
      userId: String(new Types.ObjectId()),
      permissions: { 'itFingerprint.operate': 'organization' },
    };
    const everywhere = {
      scope: 'organization' as const,
      userId: operator.userId,
      branchId: null,
      departmentId: null,
      sectionId: null,
    };
    const answers = await Promise.all(
      Array.from({ length: 5 }, () =>
        fleet.command(operator, { kind: 'set_time', machineKey: ONE }, everywhere),
      ),
    );
    expect(new Set(answers.map((a) => a.command.id)).size).toBe(1);
    expect(answers.filter((a) => !a.existing)).toHaveLength(1);
    expect(await allOf('set_time', ONE)).toBe(1);
    await report([{ commandId: answers[0]?.command.id ?? '', status: 'succeeded', message: null }]);
  });
});

describe('«Sync now» pressed right after a sync ended', () => {
  it('inside the cooldown, it is refused with 429 and how long to wait — nothing is queued', async () => {
    const open = await ItFpCommandModel.findOne({ kind: 'sync', machineKey: ONE }).lean().exec();
    await report([
      { commandId: String(open?._id), status: 'succeeded', message: null, result: { users: 0 } },
    ]);
    const refused = await press('sync', ONE);
    expect(refused.status, JSON.stringify(refused.body)).toBe(429);
    const error = failure(refused);
    expect(error.code).toBe(ErrorCodes.IT_FP_COOLDOWN);
    expect(error.message).toMatch(/^This machine just synced\. Try again in \d+ seconds?\.$/);
    const wait = Number(refused.headers['retry-after']);
    expect(wait).toBeGreaterThanOrEqual(1);
    expect(wait).toBeLessThanOrEqual(IT_FP_COOLDOWN_SECONDS);
    expect(error.details).toEqual([{ field: 'sync', code: 'succeeded', message: String(wait) }]);
    expect(await allOf('sync', ONE)).toBe(1);
  });

  it('after a failed sync it says the sync failed, and waits the same', async () => {
    const open = await ItFpCommandModel.findOne({ kind: 'sync', machineKey: TWO }).lean().exec();
    await report([
      { commandId: String(open?._id), status: 'failed', message: 'Could not reach 10.0.0.22:4370' },
    ]);
    const refused = await press('sync', TWO);
    expect(refused.status).toBe(429);
    expect(failure(refused).message).toMatch(
      /^This machine’s sync just failed\. Try again in \d+ seconds?\.$/,
    );
    expect(failure(refused).details?.[0]?.code).toBe('failed');
  });

  it('once the cooldown has passed, a press queues a new sync (201)', async () => {
    await ItFpCommandModel.updateOne(
      { kind: 'sync', machineKey: ONE },
      { $set: { finishedAt: new Date(Date.now() - (IT_FP_COOLDOWN_SECONDS + 1) * 1000) } },
    ).exec();
    const next = await press('sync', ONE);
    expect(next.status, JSON.stringify(next.body)).toBe(201);
    expect(await allOf('sync', ONE)).toBe(2);
  });
});

describe('«Set clock» is guarded the same way, on its own', () => {
  it('folds while open, then cools down — and never waits on a sync', async () => {
    // Machine two's sync ended a moment ago (above): that holds back its sync, not its clock.
    const first = await press('set_time', TWO);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const again = await press('set_time', TWO);
    expect(again.status).toBe(200);
    expect(data<ItFpCommandDto>(again).id).toBe(data<ItFpCommandDto>(first).id);
    await report([
      { commandId: data<ItFpCommandDto>(first).id, status: 'succeeded', message: null },
    ]);
    const refused = await press('set_time', TWO);
    expect(refused.status).toBe(429);
    expect(failure(refused).message).toMatch(
      /^This machine’s clock was just set\. Try again in \d+ seconds?\.$/,
    );
    expect(failure(refused).details?.[0]).toMatchObject({ field: 'set_time', code: 'succeeded' });
  });

  it('after a failed clock set, says it failed — never that the clock was set', async () => {
    // The branch server's own failure, as its report would record it on the clock set just done.
    await ItFpCommandModel.updateOne(
      { kind: 'set_time', machineKey: TWO },
      { $set: { status: 'failed', message: 'Could not reach 10.0.0.22:4370' } },
    ).exec();
    const refused = await press('set_time', TWO);
    expect(refused.status).toBe(429);
    expect(failure(refused).message).toMatch(
      /^Setting this machine’s clock just failed\. Try again in \d+ seconds?\.$/,
    );
    expect(failure(refused).details?.[0]).toMatchObject({ field: 'set_time', code: 'failed' });
  });
});

describe('the machine says where its sync is', () => {
  it('on its own page and on the network: open, running, then how it ended', async () => {
    // The sync queued above, already handed to the branch server by the reports since.
    const open = await ItFpCommandModel.findOne({ kind: 'sync', machineKey: ONE })
      .sort({ createdAt: -1 })
      .lean()
      .exec();
    const id = String(open?._id);
    expect((await machineDetail(ONE)).machine.syncRequest).toMatchObject({
      id,
      status: 'sent',
      finishedAt: null,
    });

    await report([{ commandId: id, status: 'running', message: null }]);
    expect((await machineDetail(ONE)).machine.syncRequest).toMatchObject({ id, status: 'running' });
    const listed = await request(app)
      .get('/api/v1/it/fingerprint-fleet/machines')
      .set('Authorization', `Bearer ${operatorToken}`);
    const onNetwork = data<ItFpFleetDto>(listed).machines.find((m) => m.key === ONE);
    expect(onNetwork?.syncRequest).toMatchObject({ id, status: 'running' });
    expect(onNetwork?.busy).toBe(1);

    await report([{ commandId: id, status: 'failed', message: 'Could not reach 10.0.0.21:4370' }]);
    const ended = (await machineDetail(ONE)).machine;
    expect(ended.syncRequest).toMatchObject({
      id,
      status: 'failed',
      message: 'Could not reach 10.0.0.21:4370',
    });
    expect(ended.syncRequest?.finishedAt).not.toBeNull();
    expect(ended.busy).toBe(0);
  });
});

describe('a command that ended stays ended', () => {
  it('a word of progress that lands behind the outcome neither reopens it nor fails the report', async () => {
    const operator: AuthContext = {
      ...agent,
      userId: String(new Types.ObjectId()),
      permissions: { 'itFingerprint.manage': 'organization' },
    };
    const everywhere = {
      scope: 'organization' as const,
      userId: operator.userId,
      branchId: null,
      departmentId: null,
      sectionId: null,
    };
    // «Delete machine», refused by the branch server: a kind with no cooldown, so it can be pressed
    // again the moment it ended.
    const ask = () =>
      fleet.command(operator, { kind: 'remove_machine', machineKey: TWO }, everywhere);
    const statusOf = async (id: string) =>
      (await ItFpCommandModel.findById(id).lean().exec())?.status;

    const ended = (await ask()).command.id;
    // The «running» report has read the command open, and stalls on its way to write it.
    const commands = ItFpCommandModel.collection;
    const updateOne = commands.updateOne.bind(commands);
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    let stalled = (): void => undefined;
    const reached = new Promise<void>((resolve) => (stalled = resolve));
    const spy = vi.spyOn(commands, 'updateOne').mockImplementationOnce(async (...args) => {
      stalled();
      await held;
      return updateOne(...args);
    });
    try {
      const late = report([{ commandId: ended, status: 'running', message: null }]).then(
        () => 'taken',
        (error: unknown) => String(error),
      );
      await reached;
      // Meanwhile the outcome is recorded, and somebody presses again.
      await report([{ commandId: ended, status: 'failed', message: 'Could not reach 10.0.0.22' }]);
      expect(await statusOf(ended)).toBe('failed');
      const next = await ask();
      expect(next.existing).toBe(false);
      release();

      expect(await late).toBe('taken');
      expect(await statusOf(ended)).toBe('failed');
      expect(await openOf('remove_machine', TWO)).toBe(1);
      await report([{ commandId: next.command.id, status: 'failed', message: null }]);
    } finally {
      release();
      spy.mockRestore();
    }
  });
});
