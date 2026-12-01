// «شبكة أجهزة البصمة» update 2 — which branch a branch server is filed under, against a real mongo.
//
// What a unit test cannot see: a server nobody filed takes the branch HR registered its machines
// under, a tie goes to the machine the server reported first, and that guess files the server for
// the dashboard without registering any new machine in HR. «Link to branch» reaches a server nobody
// filed for a branch-scoped manager who sees one of its machines — and files it only when every
// placed machine on it is theirs; adding a machine or changing sync times on it stays theirs only
// once it is filed under their branch.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import { ItFpAgentReportSchema } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { BranchModel } from '../../src/platform/organization/branches/branch.model';
import {
  AttendanceDeviceModel,
  attendanceDeviceService,
} from '../../src/modules/hr/attendance/devices';
import { itFingerprintFleetService as fleet } from '../../src/modules/it/fingerprint-fleet';
import {
  ItFpMachineModel,
  ItFpServerModel,
} from '../../src/modules/it/fingerprint-fleet/fleet.model';
import { BusinessRuleError, NotFoundError } from '../../src/shared/errors';
import { type AuthContext, type ScopeSelector } from '../../src/shared/types';

let replset: MongoMemoryReplSet | undefined;

const resolveMongoUri = async (): Promise<string> => {
  if (process.env['MONGO_TEST_URI'] !== undefined) return process.env['MONGO_TEST_URI'];
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  return replset.getUri();
};

const A = new Types.ObjectId();
const B = new Types.ObjectId();

const ctxOf = (
  permissions: Record<string, 'organization' | 'branch'>,
  branchId: string | null = null,
): AuthContext => ({
  userId: String(new Types.ObjectId()),
  sessionId: 'fp-branches',
  branchId,
  departmentId: null,
  sectionId: null,
  locale: 'en',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
});
const agent = ctxOf({ 'itFingerprint.agent': 'organization' });
const hr = ctxOf({ 'attendanceDevice.manage': 'organization' });
const scopeOf = (scope: 'organization' | 'branch', branchId: string | null): ScopeSelector => ({
  scope,
  userId: 'reader',
  branchId,
  departmentId: null,
  sectionId: null,
});
const managerOf = (branch: Types.ObjectId) => ({
  ctx: ctxOf({ 'itFingerprint.manage': 'branch' }, String(branch)),
  scope: scopeOf('branch', String(branch)),
});
const everyone = {
  ctx: ctxOf({ 'itFingerprint.manage': 'organization' }),
  scope: scopeOf('organization', null),
};

/** One branch server's report: its machines as [configId, deviceCode], in the order it lists them. */
const report = (serverId: string, machines: [number, string | null][]) =>
  ItFpAgentReportSchema.parse({
    serverId,
    serverName: 'Branch PC',
    version: '1.1.0',
    connectorOnline: true,
    reportedAt: new Date().toISOString(),
    machines: machines.map(([id, code]) => ({
      key: `${serverId}:${id}`,
      configId: id,
      name: `Machine ${id}`,
      ip: `10.0.0.${id}`,
      port: 4370,
      role: 'attendance',
      enabled: true,
      serial: code,
      deviceCode: code,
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
      peopleHash: `h${id}`,
    })),
    results: [],
    schedule: { times: ['09:30'], onReconnect: true, live: true },
  });

const serverOf = (serverId: string) => ItFpServerModel.findOne({ serverId }).lean().exec();

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  for (const [_id, code, en] of [
    [A, '010', 'Branch A'],
    [B, '020', 'Branch B'],
  ] as const) {
    await BranchModel.create({
      _id,
      path: String(_id),
      code,
      name: { en, ar: en },
      status: 'active',
    });
  }
  await attendanceDeviceService.create(hr, {
    code: 'DEVA1',
    name: 'A one',
    branchId: String(A),
  });
  await attendanceDeviceService.create(hr, {
    code: 'DEVA2',
    name: 'A two',
    branchId: String(A),
  });
  await attendanceDeviceService.create(hr, {
    code: 'DEVB1',
    name: 'B one',
    branchId: String(B),
  });
});

afterAll(async () => {
  await disconnectMongo();
  await replset?.stop();
});

describe('a branch server nobody filed', () => {
  it('takes the branch HR registered most of its machines under, and registers nothing new in HR', async () => {
    const S = '6f1c2b3a-4d5e-4f60-8a71-b2c3d4e5f601';
    await fleet.report(
      agent,
      report(S, [
        [1, 'DEVB1'],
        [2, 'DEVA1'],
        [3, 'DEVA2'],
        [4, 'NEWONE'],
      ]),
    );
    expect(await serverOf(S)).toMatchObject({ branchId: A, branchSource: 'machines' });
    // The new machine is left for HR to register: a guess never writes HR's registry.
    expect(await AttendanceDeviceModel.countDocuments({ code: 'NEWONE' })).toBe(0);
  });

  it('breaks a tie in the order the branch server reported its machines', async () => {
    const first = '6f1c2b3a-4d5e-4f60-8a71-b2c3d4e5f602';
    const second = '6f1c2b3a-4d5e-4f60-8a71-b2c3d4e5f603';
    await fleet.report(
      agent,
      report(first, [
        [1, 'DEVB1'],
        [2, 'DEVA1'],
      ]),
    );
    await fleet.report(
      agent,
      report(second, [
        [1, 'DEVA1'],
        [2, 'DEVB1'],
      ]),
    );
    expect((await serverOf(first))?.branchId).toEqual(B);
    expect((await serverOf(second))?.branchId).toEqual(A);
  });
});

describe('«Link to branch» for a branch-scoped manager', () => {
  /** A server left unfiled (as one that has not reported since update 2), machines placed by HR. */
  const unfiled = async (serverId: string, machines: [number, string | null][]): Promise<void> => {
    await fleet.report(agent, report(serverId, machines));
    await ItFpServerModel.updateOne(
      { serverId },
      { $set: { branchId: null, branchSource: null } },
    ).exec();
  };

  it('files it under their branch when every placed machine on it is theirs', async () => {
    const S = '6f1c2b3a-4d5e-4f60-8a71-b2c3d4e5f604';
    await unfiled(S, [
      [1, 'DEVA1'],
      [2, null],
    ]);
    const a = managerOf(A);
    await fleet.assignBranch(a.ctx, S, String(A), a.scope);
    expect(await serverOf(S)).toMatchObject({
      branchId: A,
      branchOverride: A,
      branchSource: 'manual',
    });
    expect(
      (
        await ItFpMachineModel.findOne({ key: `${S}:2` })
          .lean()
          .exec()
      )?.branchId,
    ).toEqual(A);
  });

  it('never files a server that also has another branch’s machines — someone who sees every branch does', async () => {
    const S = '6f1c2b3a-4d5e-4f60-8a71-b2c3d4e5f605';
    await unfiled(S, [
      [1, 'DEVA1'],
      [2, 'DEVA2'],
      [3, 'DEVB1'],
    ]);
    const b = managerOf(B);
    await expect(fleet.assignBranch(b.ctx, S, String(B), b.scope)).rejects.toBeInstanceOf(
      BusinessRuleError,
    );
    const a = managerOf(A);
    await expect(fleet.assignBranch(a.ctx, S, String(A), a.scope)).rejects.toBeInstanceOf(
      BusinessRuleError,
    );
    expect((await serverOf(S))?.branchId).toBeNull();
    await fleet.assignBranch(everyone.ctx, S, String(A), everyone.scope);
    expect((await serverOf(S))?.branchId).toEqual(A);
  });

  it('opens only «Link to branch» on a server nobody filed — not adding machines or sync times', async () => {
    const S = '6f1c2b3a-4d5e-4f60-8a71-b2c3d4e5f606';
    await unfiled(S, [[1, 'DEVA1']]);
    const a = managerOf(A);
    await expect(
      fleet.addMachine(
        a.ctx,
        {
          serverId: S,
          name: 'New',
          ip: '10.0.0.9',
          port: 4370,
          role: 'attendance',
          commKeyFrom: null,
        },
        a.scope,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      fleet.setSchedule(a.ctx, S, { times: ['10:00'], onReconnect: true, live: true }, a.scope),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
