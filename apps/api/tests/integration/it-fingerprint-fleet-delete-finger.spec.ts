// «شبكة أجهزة البصمة» — deleting a person's fingerprint from a machine, the person kept (branch server
// 1.1.3+, `delete_finger`). Against a real mongo and the real HTTP stack; the branch server's side is
// its own report, as in it-fingerprint-fleet-transfer.spec.ts. Sample names and addresses only.
//
//   - the person must be on the machine as of its last sync; an admin may lose a fingerprint too
//     (the branch server refuses an admin's last one when the admin has no PIN or card);
//   - finger 3 and finger 6 are two requests, «all» a third; the same finger again is the same one;
//   - it needs itFingerprint.manage;
//   - the branch server gets the kind, the person and the finger (none for all), and its answer
//     keeps which fingers went and which are left — nothing else it might send.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  ItFpAgentReportSchema,
  SettingKeys,
  platformPermissions,
  type ItFpAgentAnswerDto,
  type ItFpAgentResult,
  type ItFpCommandDto,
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
import { AuditLogModel } from '../../src/platform/audit/audit.model';

const PASSWORD = 'Str0ng#Pass!';
const SERVER = '7e2b9c14-3d5a-4f6e-9b1c-2a8d0e4f6c55';
const KEY = `${SERVER}:1`;
const PERSON = '4821';
const ADMIN = '1';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let managerToken: string;
let operatorToken: string;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-fp-delete-finger-test-${Date.now()}`;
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
  sessionId: 'fp-delete-finger',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'en',
  permissions: { 'itFingerprint.agent': 'organization' },
  permissionVersion: 1,
  isPrivileged: false,
};

/** The branch server's report: its one machine, with its admin, and the outcomes it carries. */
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
          name: 'K40 - Front door',
          ip: '10.0.0.31',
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
          people: 2,
          admins: [{ id: ADMIN, name: 'Sample admin', admin: true }],
          peopleHash: 'h1',
        },
      ],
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
const message = (res: request.Response): string =>
  (res.body as { error: { message: string } }).error.message;

const deleteFinger = (userId: string, finger?: number, token = managerToken): request.Test =>
  request(app)
    .post('/api/v1/it/fingerprint-fleet/commands')
    .set('Authorization', `Bearer ${token}`)
    .send({
      kind: 'delete_finger',
      machineKey: KEY,
      userId,
      ...(finger === undefined ? {} : { params: { finger } }),
    });

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...itPermissions].map((p) => p.key),
  );
  const adminId = await mkUser('fp-delfinger-admin@ecms.local');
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
  const role = async (en: string, permissionKeys: string[]): Promise<string> =>
    String((await rbacService.createRole({ name: { en, ar: en }, permissionKeys }, adminId))._id);
  const manager = await role('Fingerprint manager', ['itFingerprint.view', 'itFingerprint.manage']);
  const operator = await role('Fingerprint operator', [
    'itFingerprint.view',
    'itFingerprint.operate',
  ]);
  const managerId = await mkUser('fp-delfinger-manager@ecms.local');
  await rbacService.ensureAssignment(managerId, manager, 'organization');
  managerToken = await login('fp-delfinger-manager@ecms.local');
  const operatorId = await mkUser('fp-delfinger-operator@ecms.local');
  await rbacService.ensureAssignment(operatorId, operator, 'organization');
  operatorToken = await login('fp-delfinger-operator@ecms.local');

  await report();
  await fleet.people(agent, {
    serverId: SERVER,
    machineKey: KEY,
    peopleHash: 'h1',
    people: [
      { id: ADMIN, name: 'Sample admin', admin: true },
      { id: PERSON, name: 'Sample person', admin: false },
    ],
  });
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('«Delete fingerprint» — who and what', () => {
  it('refuses a person who is not on the machine as of its last sync', async () => {
    const res = await deleteFinger('99', 3);
    expect(res.status, JSON.stringify(res.body)).toBe(422);
    expect(message(res)).toBe('ID 99 is not on K40 - Front door (as of its last sync).');
    expect(await ItFpCommandModel.countDocuments({ kind: 'delete_finger' }).exec()).toBe(0);
  });

  it('needs itFingerprint.manage: Sync alone (operate) is not enough', async () => {
    const res = await deleteFinger(PERSON, 3, operatorToken);
    expect(res.status, JSON.stringify(res.body)).toBe(403);
  });

  it('refuses a finger outside 0–9', async () => {
    expect((await deleteFinger(PERSON, 10)).status).toBe(400);
  });

  it('takes an admin too — the branch server decides about an admin’s last fingerprint', async () => {
    const res = await deleteFinger(ADMIN, 6);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(data<ItFpCommandDto>(res)).toMatchObject({
      kind: 'delete_finger',
      userId: ADMIN,
      personName: 'Sample admin',
      status: 'waiting',
    });
  });
});

describe('«Delete fingerprint» — one request per finger', () => {
  it('finger 3 and finger 6 are two commands; all fingers a third; the same one again is the same', async () => {
    const three = await deleteFinger(PERSON, 3);
    const six = await deleteFinger(PERSON, 6);
    const all = await deleteFinger(PERSON);
    for (const r of [three, six, all]) expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(new Set([three, six, all].map((r) => data<ItFpCommandDto>(r).id)).size).toBe(3);

    const threeAgain = await deleteFinger(PERSON, 3);
    expect(threeAgain.status).toBe(200);
    expect(data<ItFpCommandDto>(threeAgain).id).toBe(data<ItFpCommandDto>(three).id);
    const allAgain = await deleteFinger(PERSON);
    expect(allAgain.status).toBe(200);
    expect(data<ItFpCommandDto>(allAgain).id).toBe(data<ItFpCommandDto>(all).id);
    expect(
      await ItFpCommandModel.countDocuments({ kind: 'delete_finger', userId: PERSON }).exec(),
    ).toBe(3);
  });

  it('registering finger 3 and finger 6 are two requests too', async () => {
    const enrol = (finger: number) =>
      request(app)
        .post('/api/v1/it/fingerprint-fleet/commands')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ kind: 'enroll_finger', machineKey: KEY, userId: PERSON, params: { finger } });
    const three = await enrol(3);
    const six = await enrol(6);
    expect([three.status, six.status]).toEqual([201, 201]);
    expect(data<ItFpCommandDto>(six).id).not.toBe(data<ItFpCommandDto>(three).id);
    expect((await enrol(3)).status).toBe(200);
  });
});

describe('«Delete fingerprint» — what it carries', () => {
  it('stores, hands on and audits its finger only, whatever else a request sends', async () => {
    const res = await request(app)
      .post('/api/v1/it/fingerprint-fleet/commands')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        kind: 'delete_finger',
        machineKey: KEY,
        userId: '4821',
        params: { finger: 8, name: 'Other name', admin: true },
      });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const id = data<ItFpCommandDto>(res).id;
    expect((await ItFpCommandModel.findById(id).lean().exec())?.params).toEqual({ finger: 8 });
    const audit = await AuditLogModel.findOne({
      'entityRef.entityType': 'fingerprintCommand',
      'entityRef.entityId': id,
      action: 'create',
    })
      .lean()
      .exec();
    expect(audit?.changes).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'params', new: '{"finger":8}' })]),
    );
    // Out of the way of the next test, which counts what the branch server is handed.
    await ItFpCommandModel.updateOne({ _id: id }, { $set: { status: 'cancelled' } }).exec();
  });
});

describe('«Delete fingerprint» — on the branch server', () => {
  it('hands it the person and the finger (none for all), and keeps only which fingers went and which are left', async () => {
    const answer = await report();
    const mine = answer.commands.filter((c) => c.kind === 'delete_finger' && c.userId === PERSON);
    expect(mine.map((c) => c.params ?? null)).toEqual(
      expect.arrayContaining([{ finger: 3 }, { finger: 6 }, null]),
    );
    expect(mine).toHaveLength(3);

    const three = mine.find((c) => c.params?.finger === 3);
    await report([
      {
        commandId: three?.id ?? '',
        status: 'succeeded',
        message: null,
        result: {
          fingers: [3],
          left: [6, 7],
          backup: 'backup-4821-20261201.json',
          templates: [{ fid: 3, template: 'U2FtcGxl' }],
        },
      },
    ]);
    const done = await ItFpCommandModel.findById(three?.id).lean().exec();
    expect(done?.status).toBe('succeeded');
    expect(done?.result).toEqual({
      fingers: [3],
      left: [6, 7],
      backup: 'backup-4821-20261201.json',
    });

    // The branch server's own refusal, as it says it.
    const six = mine.find((c) => c.params?.finger === 6);
    await report([
      {
        commandId: six?.id ?? '',
        status: 'failed',
        message: 'Finger 6 of 4821 has no fingerprint.',
      },
    ]);
    const refused = await ItFpCommandModel.findById(six?.id).lean().exec();
    expect(refused).toMatchObject({
      status: 'failed',
      message: 'Finger 6 of 4821 has no fingerprint.',
    });
  });
});
