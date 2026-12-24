// «شبكة أجهزة البصمة» — copying a person with their fingerprints from one branch to another, against
// a real mongo, through the branch servers' own reports.
//
// What a unit test cannot see: the old branch must send the person the move asked for (another id
// ends the move, nothing sealed or sent); a seal that fails ends the move instead of leaving it
// «exporting» for good, and never fails the server's report; the happy path still seals the person
// to the transfer and hands it to the new branch's server only; and the expiry sweep closes a
// command a branch server took and never finished, and a move still open after 24 hours. And a
// branch server stays with the link account that reports for it, until that account can no longer
// report: then a link account that reports for no other server may take it over («run Setup again»
// with a new account), audited.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import { IT_FP_AGENT, ItFpAgentReportSchema, type ItFpAgentResult } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { env } from '../../src/infrastructure/config/env';
import { cryptoService } from '../../src/platform/crypto/crypto.service';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { ConflictError } from '../../src/shared/errors';
import { type AuthContext, type ScopeSelector } from '../../src/shared/types';
import { itFingerprintFleetService as fleet } from '../../src/modules/it/fingerprint-fleet';
import {
  ItFpCommandModel,
  ItFpServerModel,
  ItFpTransferModel,
} from '../../src/modules/it/fingerprint-fleet/fleet.model';

let replset: MongoMemoryReplSet | undefined;

const resolveMongoUri = async (): Promise<string> => {
  if (process.env['MONGO_TEST_URI'] !== undefined) return process.env['MONGO_TEST_URI'];
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  return replset.getUri();
};

const OLD = '1f0c6a52-7b1e-4c55-9a43-6d2b8e0f4a11';
const NEW = '9b3e2d41-0c6f-4e8a-b7d5-3a1c9f6e2b22';
const PERSON = '4821';
const TEMPLATE = 'U2FtZWggTmFiaWwgZmluZ2VycHJpbnQ=';

const ctxOf = (userId: string): AuthContext => ({
  userId,
  sessionId: 'fp-transfer',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'en',
  permissions: { 'itFingerprint.agent': 'organization', 'itFingerprint.transfer': 'organization' },
  permissionVersion: 1,
  isPrivileged: false,
});
const oldAgent = ctxOf(String(new Types.ObjectId()));
const newAgent = ctxOf(String(new Types.ObjectId()));
const itUser = ctxOf(String(new Types.ObjectId()));
const everywhere: ScopeSelector = {
  scope: 'organization',
  userId: itUser.userId,
  branchId: null,
  departmentId: null,
  sectionId: null,
};

/** One branch server's report: its one machine, and the outcomes it carries. */
const report = (serverId: string, name: string, results: ItFpAgentResult[] = []) =>
  ItFpAgentReportSchema.parse({
    serverId,
    serverName: name,
    version: '1.1.0',
    connectorOnline: true,
    reportedAt: new Date().toISOString(),
    machines: [
      {
        key: `${serverId}:1`,
        configId: 1,
        name: `K40 - ${name}`,
        ip: '192.168.10.20',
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
        people: 1,
        admins: [],
        peopleHash: 'h1',
      },
    ],
    results,
  });

const exported = (commandId: string, userId: string): ItFpAgentResult => ({
  commandId,
  status: 'succeeded',
  message: null,
  result: {
    payload: {
      fpVersion: 10,
      person: { userId, name: 'Sameh Nabil' },
      fingers: [{ fid: 6, valid: 1, template: TEMPLATE }],
    },
  },
});

/** A fresh move of the person, and the export command the old branch is asked to run. */
const startMove = async (): Promise<{ transferId: string; exportId: string }> => {
  const t = await fleet.transfer(
    itUser,
    { fromMachineKey: `${OLD}:1`, toMachineKey: `${NEW}:1`, userId: PERSON },
    everywhere,
  );
  const doc = await ItFpTransferModel.findById(t.id).lean().exec();
  return { transferId: t.id, exportId: String(doc?.exportCommandId) };
};

const transferOf = (id: string) => ItFpTransferModel.findById(id).lean().exec();

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  await fleet.report(oldAgent, report(OLD, 'Old branch'));
  await fleet.report(newAgent, report(NEW, 'New branch'));
  await fleet.people(oldAgent, {
    serverId: OLD,
    machineKey: `${OLD}:1`,
    peopleHash: 'h1',
    people: [{ id: PERSON, name: 'Sameh Nabil', admin: false }],
  });
});

afterAll(async () => {
  await disconnectMongo();
  await replset?.stop();
});

describe('moving a person between branches', () => {
  it('ends the move when the old branch sends somebody else, sealing and sending nothing', async () => {
    const { transferId, exportId } = await startMove();
    await fleet.report(oldAgent, report(OLD, 'Old branch', [exported(exportId, '1')]));

    const t = await transferOf(transferId);
    expect(t).toMatchObject({ status: 'failed', payload: null, importCommandId: null });
    expect(t?.message).toMatch(/different person/u);
    expect(
      await ItFpCommandModel.countDocuments({ transferId: t?._id as Types.ObjectId, kind: 'import_person' }),
    ).toBe(0);
  });

  it('ends the move when the person cannot be sealed, and the report still answers', async () => {
    const { transferId, exportId } = await startMove();
    const settings = env as unknown as { PLATFORM_ENCRYPTION_ACTIVE_KEY: string };
    const active = settings.PLATFORM_ENCRYPTION_ACTIVE_KEY;
    try {
      settings.PLATFORM_ENCRYPTION_ACTIVE_KEY = 'no-such-key';
      cryptoService.resetKeyRing();
      const answer = await fleet.report(
        oldAgent,
        report(OLD, 'Old branch', [exported(exportId, PERSON)]),
      );
      expect(answer).toHaveProperty('commands');
    } finally {
      settings.PLATFORM_ENCRYPTION_ACTIVE_KEY = active;
      cryptoService.resetKeyRing();
    }
    const t = await transferOf(transferId);
    expect(t).toMatchObject({ status: 'failed', payload: null });
    expect(t?.message).toMatch(/could not be prepared/u);
  });

  it('seals the person to the move and hands it to the new branch only', async () => {
    const { transferId, exportId } = await startMove();
    await fleet.report(oldAgent, report(OLD, 'Old branch', [exported(exportId, PERSON)]));

    const t = await transferOf(transferId);
    expect(t).toMatchObject({ status: 'importing', fingers: 1 });
    expect(JSON.stringify(t?.payload)).not.toContain(TEMPLATE);
    const exportCommand = await ItFpCommandModel.findById(exportId).lean().exec();
    expect(JSON.stringify(exportCommand)).not.toContain(TEMPLATE);

    const toOld = await fleet.report(oldAgent, report(OLD, 'Old branch'));
    expect(toOld.commands.some((c) => c.kind === 'import_person')).toBe(false);
    const toNew = await fleet.report(newAgent, report(NEW, 'New branch'));
    const handed = toNew.commands.find((c) => c.kind === 'import_person');
    expect(handed?.payload).toMatchObject({
      person: { userId: PERSON },
      fingers: [{ template: TEMPLATE }],
    });

    // The new machine has the person: the move is done and nothing is held any longer.
    await fleet.report(
      newAgent,
      report(NEW, 'New branch', [
        { commandId: handed!.id, status: 'succeeded', message: null, result: { updated: false } },
      ]),
    );
    expect(await transferOf(transferId)).toMatchObject({
      status: 'done',
      payload: null,
      payloadExpiresAt: null,
    });
  });
});

describe('a machine taken off the dashboard in the middle of a move', () => {
  /** «Delete machine» takes it off the dashboard alone only while its branch server is offline. */
  const forget = async (serverId: string): Promise<void> => {
    await ItFpServerModel.collection.updateOne(
      { serverId },
      { $set: { lastReportAt: new Date(Date.now() - 3_600_000) } },
    );
    await fleet.forgetMachine(itUser, `${serverId}:1`, everywhere);
  };

  // Both machines are back, and nothing is open, for the cases after this one.
  afterEach(async () => {
    await fleet.report(oldAgent, report(OLD, 'Old branch'));
    await fleet.report(newAgent, report(NEW, 'New branch'));
    await fleet.expire(new Date(Date.now() + 3 * 3_600_000));
  });

  it('ends the move with the old machine, and the person can be moved again once it is back', async () => {
    const { transferId, exportId } = await startMove();
    await forget(OLD);
    expect((await ItFpCommandModel.findById(exportId).lean().exec())?.status).toBe('cancelled');
    const t = await transferOf(transferId);
    expect(t).toMatchObject({ status: 'failed', payload: null });
    expect(t?.message).toMatch(/taken off the dashboard/u);

    await fleet.report(oldAgent, report(OLD, 'Old branch'));
    const again = await startMove();
    expect(again.transferId).not.toBe(transferId);
  });

  it('ends the move with the new machine, and holds the person’s fingerprints no longer', async () => {
    const { transferId, exportId } = await startMove();
    await fleet.report(oldAgent, report(OLD, 'Old branch', [exported(exportId, PERSON)]));
    const importing = await transferOf(transferId);
    expect(importing).toMatchObject({ status: 'importing' });
    expect(importing?.payload).not.toBeNull();

    await forget(NEW);
    expect(await transferOf(transferId)).toMatchObject({
      status: 'failed',
      payload: null,
      payloadExpiresAt: null,
    });
  });
});

describe('the expiry sweep', () => {
  it('closes a command a branch server took and never finished, so the machine can be asked again', async () => {
    const { transferId, exportId } = await startMove();
    await fleet.report(
      oldAgent,
      report(OLD, 'Old branch', [{ commandId: exportId, status: 'running', message: null }]),
    );
    expect((await ItFpCommandModel.findById(exportId).lean().exec())?.status).toBe('running');

    await fleet.expire(new Date(Date.now() + 3 * 3_600_000));

    expect((await ItFpCommandModel.findById(exportId).lean().exec())?.status).toBe('expired');
    expect((await transferOf(transferId))?.status).toBe('failed');
  });

  it.each(['exporting', 'importing'] as const)(
    'ends a move left «%s» by a command that ended long ago without telling it',
    async (status) => {
      const { transferId, exportId } = await startMove();
      if (status === 'importing') {
        await fleet.report(oldAgent, report(OLD, 'Old branch', [exported(exportId, PERSON)]));
      }
      const t = await transferOf(transferId);
      expect(t?.status).toBe(status);
      const ended = (at: Date) =>
        ItFpCommandModel.updateOne(
          { _id: String(status === 'importing' ? t?.importCommandId : exportId) },
          { $set: { status: 'cancelled', finishedAt: at } },
        ).exec();

      // Ended this moment: whoever ended it is still telling the move.
      await ended(new Date());
      await fleet.expire();
      expect((await transferOf(transferId))?.status).toBe(status);

      await ended(new Date(Date.now() - 3_600_000));
      await fleet.expire();
      const after = await transferOf(transferId);
      expect(after).toMatchObject({ status: 'failed', payload: null, payloadExpiresAt: null });
      expect(after?.message).toMatch(/start it again/iu);
    },
  );

  it.each([
    ['succeeded', null, 'done', /Copied/u],
    ['failed', 'The machine is full', 'failed', /The machine is full/u],
  ] as const)(
    'gives a move the outcome «%s» its copy ended with and never told it',
    async (status, message, becomes, says) => {
      const { transferId, exportId } = await startMove();
      await fleet.report(oldAgent, report(OLD, 'Old branch', [exported(exportId, PERSON)]));
      const t = await transferOf(transferId);
      expect(t?.status).toBe('importing');
      await ItFpCommandModel.updateOne(
        { _id: String(t?.importCommandId) },
        { $set: { status, message, finishedAt: new Date(Date.now() - 3_600_000) } },
      ).exec();

      await fleet.expire();
      const after = await transferOf(transferId);
      expect(after).toMatchObject({ status: becomes, payload: null, payloadExpiresAt: null });
      expect(after?.message).toMatch(says);
    },
  );

  it('ends a move still open after 24 hours, with nothing held', async () => {
    const { transferId, exportId } = await startMove();
    // A move left «exporting» with its export already closed — what a failed seal left behind
    // before this sweep existed: no open command would ever end it.
    await ItFpCommandModel.updateOne({ _id: exportId }, { $set: { status: 'succeeded' } }).exec();
    expect(await transferOf(transferId)).toMatchObject({ status: 'exporting', payload: null });

    await fleet.expire(new Date(Date.now() + 25 * 3_600_000));

    const t = await transferOf(transferId);
    expect(t?.status).toBe('failed');
    expect(t?.message).toMatch(/within 24 hours/u);
  });
});

describe('a branch server and its link account', () => {
  it('stays with the account that reports for it, and moves only to a free link account once that one can no longer report', async () => {
    const SERVER = '5d2a7c90-3e4b-4f1a-8c6d-0b9e1f2a3c33';
    const adminId = String(new Types.ObjectId());
    const role = await rbacService.createRole(
      { name: { ar: 'ربط أجهزة البصمة', en: 'Fingerprint link' }, permissionKeys: [IT_FP_AGENT] },
      adminId,
    );
    const ROLE = String(role._id);
    /** A real, active link account holding `itFingerprint.agent` — as Setup signs in with. */
    const linkAccount = async (email: string): Promise<string> => {
      const { user } = await userService.create(
        {
          email,
          firstName: { ar: 'ربط', en: 'Link' },
          lastName: { ar: 'الفرع', en: 'Branch' },
          locale: 'en',
          organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
        },
        null,
      );
      const id = String(user._id);
      await userService.forceActivate(id);
      await rbacService.ensureAssignment(id, ROLE, 'organization');
      return id;
    };
    const setStatus = async (id: string, status: 'active' | 'suspended'): Promise<void> => {
      const now = await userService.findByIdSystem(id);
      await userService.changeStatus(id, { status, version: now?.__v ?? 0 }, adminId);
    };
    const reporter = async (): Promise<string> =>
      String((await ItFpServerModel.findOne({ serverId: SERVER }).lean().exec())?.reportedByUserId);
    const refused = (ctx: AuthContext) =>
      expect(fleet.report(ctx, report(SERVER, 'Link branch'))).rejects.toBeInstanceOf(
        ConflictError,
      );

    const firstId = await linkAccount('svc.fingerprint.first@ecms.local');
    const secondId = await linkAccount('svc.fingerprint.second@ecms.local');
    const first = ctxOf(firstId);
    const second = ctxOf(secondId);
    await fleet.report(first, report(SERVER, 'Link branch'));

    // The first account can still report: the server is never drawn away from it.
    await refused(second);

    // Its link role taken off, while the account itself stays active: it can no longer report.
    await rbacService.removeAssignment(firstId, ROLE, 'organization');
    // Another branch's link account — the old branch's, which reports for its own server — never
    // takes this one over, even now.
    await refused(oldAgent);
    // A free link account does, and the change is audited.
    await fleet.report(second, report(SERVER, 'Link branch'));
    expect(await reporter()).toBe(secondId);
    const server = await ItFpServerModel.findOne({ serverId: SERVER }).lean().exec();
    const moved = await AuditLogModel.findOne({
      'entityRef.entityType': 'fingerprintServer',
      'entityRef.entityId': String(server?._id),
      action: 'update',
    })
      .lean()
      .exec();
    expect(JSON.stringify(moved?.changes)).toContain(firstId);

    // The old account given its role back does not take it back while the new one can report…
    await rbacService.ensureAssignment(firstId, ROLE, 'organization');
    await refused(first);
    // …and does once the new one is switched off.
    await setStatus(secondId, 'suspended');
    await fleet.report(first, report(SERVER, 'Link branch'));
    expect(await reporter()).toBe(firstId);
  });
});
