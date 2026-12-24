// The leavers check's progress, «Stop» and «Retry all failed» over HTTP: who may call them, what
// they refuse, and that they do it. The rules of the queue itself are in
// it-fingerprint-removals-queue.spec.ts. MADE-UP PEOPLE AND MACHINES ONLY.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  ItFpAgentReportSchema,
  type ItFpAgentAnswerDto,
  type ItFpAgentResult,
  type ItFpRemovalsLiveDto,
  type ItFpRemovalsRetryDto,
  type ItFpRemovalsStoppedDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import {
  buildRemovalIndexes,
  itFingerprintFleetService as fleet,
} from '../../src/modules/it/fingerprint-fleet';
import { ItFpRemovalModel } from '../../src/modules/it/fingerprint-fleet/fleet.model';

const PASSWORD = 'Str0ng#Pass!';
const SERVER = '3f6d1a20-8b4c-4e7d-a915-6c0b2e8f7d31';
const KEY = `${SERVER}:1`;
const CODES = ['990001', '990002', '990003', '990004', '990005'];
const DAY = 86_400_000;

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let manager: string;
let viewer: string;

const agent: AuthContext = {
  userId: String(new Types.ObjectId()),
  sessionId: 'fp-removals-routes',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'en',
  permissions: { 'itFingerprint.agent': 'organization' },
  permissionVersion: 1,
  isPrivileged: false,
};

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-fp-removals-routes-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

/** A 1.1.3 branch server's report, so three people at a time. */
const report = (results: ItFpAgentResult[] = []): Promise<ItFpAgentAnswerDto> =>
  fleet.report(
    agent,
    ItFpAgentReportSchema.parse({
      serverId: SERVER,
      serverName: 'Sample branch',
      version: '1.1.3',
      connectorOnline: true,
      reportedAt: new Date().toISOString(),
      machines: [
        {
          key: KEY,
          configId: 1,
          name: 'K40 - Sample gate',
          ip: '10.0.0.41',
          port: 4370,
          role: 'attendance',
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
          people: CODES.length,
          admins: [],
          peopleHash: 'h1',
        },
      ],
      results,
    }),
  );

const mkLeaver = (code: string): Record<string, unknown> => {
  const hiredAt = new Date(Date.now() - 900 * DAY);
  const exitedAt = new Date(Date.now() - 120 * DAY);
  return {
    employeeNumber: code,
    code,
    status: 'exited',
    personal: {
      fullNameAr: `موظف نموذج ${code}`,
      fullNameEn: null,
      searchName: `موظف نموذج ${code}`,
      nationality: 'Egyptian',
      nationalId: null,
      birthDate: new Date('1990-01-01T00:00:00.000Z'),
      contact: { primaryPhone: '01000000000', email: null },
    },
    employment: {
      jobTitleId: new Types.ObjectId(),
      departmentId: new Types.ObjectId(),
      sectionId: null,
      branchId: new Types.ObjectId(),
      startDate: hiredAt,
      salary: null,
      employmentType: 'fullTime',
      probationMonths: 3,
    },
    officer: null,
    branchId: new Types.ObjectId(),
    departmentId: new Types.ObjectId(),
    sectionId: null,
    userId: null,
    origin: 'recruitment',
    exit: { type: 'resignation', reason: null, effectiveDate: exitedAt, eligibleForRehire: true },
    hiredAt,
    employmentPeriods: [{ hiredAt, exitedAt, exitType: 'resignation' }],
  };
};

/** A signed-in user holding a role with these permissions, everywhere. */
const signedIn = async (email: string, permissionKeys: string[]): Promise<string> => {
  const by = String(new Types.ObjectId());
  const role = await rbacService.createRole({ name: { en: email, ar: email }, permissionKeys }, by);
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
  await rbacService.ensureAssignment(String(user._id), String(role._id), 'organization');
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const BASE = '/api/v1/it/fingerprint-fleet/removals';
const post = (path: string, body: object, token = manager): request.Test =>
  request(app).post(`${BASE}${path}`).set('Authorization', `Bearer ${token}`).send(body);
const live = (query = '', token = viewer): request.Test =>
  request(app).get(`${BASE}/live${query}`).set('Authorization', `Bearer ${token}`);

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  manager = await signedIn('fp-routes-manager@ecms.local', [
    'itFingerprint.view',
    'itFingerprint.manage',
  ]);
  viewer = await signedIn('fp-routes-viewer@ecms.local', ['itFingerprint.view']);
  await EmployeeModel.insertMany(CODES.map(mkLeaver));
  await report();
  await fleet.people(agent, {
    serverId: SERVER,
    machineKey: KEY,
    peopleHash: 'h1',
    people: CODES.map((id) => ({ id, name: `Sample ${id}`, admin: false })),
  });
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('who may call them, and with what', () => {
  it('nobody without signing in', async () => {
    expect((await request(app).get(`${BASE}/live`)).status).toBe(401);
    expect(
      (
        await request(app)
          .post(`${BASE}/stop`)
          .send({ machineKeys: [KEY] })
      ).status,
    ).toBe(401);
  });

  it('progress needs only view; Stop and Retry all need manage', async () => {
    expect((await live()).status).toBe(200);
    expect((await post('/stop', { machineKeys: [KEY] }, viewer)).status).toBe(403);
    const ids = [String(new Types.ObjectId())];
    // The count alone is refused as well: it is the first half of the same act.
    for (const preview of [true, false]) {
      expect((await post('/retry-failed', { ids, preview }, viewer)).status).toBe(403);
    }
  });

  it('refuses what does not say which machines, or which people', async () => {
    for (const body of [{}, { machineKeys: [] }, { machineKeys: [KEY], everything: true }]) {
      expect((await post('/stop', body)).status).toBe(400);
    }
    const id = String(new Types.ObjectId());
    for (const body of [{ ids: [id] }, { ids: [], preview: true }, { ids: ['x'], preview: true }]) {
      expect((await post('/retry-failed', body)).status).toBe(400);
    }
    expect((await live('?since=yesterday')).status).toBe(400);
  });
});

describe('what they do', () => {
  it('five people asked for: progress, one failure tried again, and Stop', async () => {
    const pressed = await post('', {
      items: CODES.map((userId) => ({ machineKey: KEY, userId })),
      confirmCount: CODES.length,
      queueOffline: true,
      confirmUnknown: true,
    });
    expect(pressed.status, JSON.stringify(pressed.body)).toBe(201);

    const asked = (await report()).commands.filter((c) => c.kind === 'export_person');
    expect(asked).toHaveLength(3);
    const before = data<ItFpRemovalsLiveDto>(await live());
    expect(before.machines).toHaveLength(1);
    expect(before.machines[0]).toMatchObject({ machineKey: KEY, waiting: 2, failed: 0 });

    // One backup fails: nobody is deleted for it, and it can be tried again.
    const failing = asked[0];
    if (failing === undefined) throw new Error('nothing was asked for');
    await report([
      { commandId: failing.id, status: 'failed', message: 'The machine refused', result: null },
    ]);
    const now = data<ItFpRemovalsLiveDto>(await live(`?since=${encodeURIComponent(before.at)}`));
    const failed = now.changed.filter((r) => r.status === 'failed');
    expect(failed).toHaveLength(1);
    expect(now.machines[0]).toMatchObject({ failed: 1 });

    const ids = failed.map((r) => r.id);
    const preview = await post('/retry-failed', { ids, preview: true });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(data<ItFpRemovalsRetryDto>(preview)).toEqual({ ids, skipped: [] });
    expect((await ItFpRemovalModel.findById(ids[0]).lean().exec())?.status).toBe('failed');
    expect(
      data<ItFpRemovalsRetryDto>(await post('/retry-failed', { ids, preview: false })),
    ).toEqual({ ids, skipped: [] });
    expect((await ItFpRemovalModel.findById(ids[0]).lean().exec())?.status).not.toBe('failed');

    const stop = await post('/stop', { machineKeys: [KEY] });
    expect(stop.status, JSON.stringify(stop.body)).toBe(200);
    expect(data<ItFpRemovalsStoppedDto>(stop)).toEqual({ stopped: 2, finishing: 3 });
  });
});

describe('the indexes the queue stands on', () => {
  it('are built at start-up even where nothing else builds them', async () => {
    const names = async (): Promise<string[]> =>
      (await ItFpRemovalModel.collection.listIndexes().toArray()).map((i) => String(i.name));
    for (const name of ['ux_open_removal', 'ix_machine_queue']) {
      await ItFpRemovalModel.collection.dropIndex(name);
      expect(await names()).not.toContain(name);
    }
    await buildRemovalIndexes();
    expect(await names()).toEqual(
      expect.arrayContaining([
        'ux_open_removal',
        'ix_machine_queue',
        'ix_person_newest',
        'ix_machine_finished',
        'ix_updated',
      ]),
    );
  });
});
