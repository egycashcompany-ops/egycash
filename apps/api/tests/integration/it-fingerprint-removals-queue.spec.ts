// IT › Fingerprint machines › Leavers check — the removal queue, against a slow fake branch server.
//
// SAMPLE DATA ONLY. Every person, code and name below is invented for this file.
//
// About 500 people were removed at once from two machines (2026-12-24) and most of them failed:
// one command per person was made on the spot, and the branch program gave up on whatever had
// waited more than two minutes. This file runs that day again, with a clock that is moved by hand:
//   - 500 people on one machine all finish, never more than ten at once, and nothing expires
//   - a 1.1.3 branch server that drops what waited two minutes finishes them three at a time
//   - a branch, or a machine, that goes away half way loses nobody and removes nobody twice
//   - rehired while waiting, a backup that fails, Retry all failed, Stop
//   - remove → put back → remove → put back, and the automatic mode leaves a person put back alone
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import {
  ItFpAgentReportSchema,
  itFpRemovalReason,
  type ItFpAgentCommandDto,
  type ItFpAgentResult,
  type ItFpMachineQueueDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { type AuthContext, type ScopeSelector } from '../../src/shared/types';
import {
  itFingerprintFleetService as fleet,
  itFpLeaversService as leavers,
} from '../../src/modules/it/fingerprint-fleet';
import {
  ItFpCommandModel,
  ItFpLeaverPolicyModel,
  ItFpMachineModel,
  ItFpRemovalModel,
  ItFpServerModel,
} from '../../src/modules/it/fingerprint-fleet/fleet.model';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import {
  AttendanceDeviceModel,
  type AttendanceDeviceDoc,
} from '../../src/modules/hr/attendance/devices';
import { AttendanceEnrollmentModel } from '../../src/modules/hr/attendance/enrollments';
import { AttendanceQuarantineModel } from '../../src/modules/hr/attendance/quarantine';

let replset: MongoMemoryReplSet | undefined;

const resolveMongoUri = async (): Promise<string> => {
  if (process.env['MONGO_TEST_URI'] !== undefined) return process.env['MONGO_TEST_URI'];
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  return replset.getUri();
};

const SRV = '5b0f2c71-3d84-4c19-9a67-1e8c4f7b2d90';
const KEY = `${SRV}:1`;
const DEVICE = 'SAMPLE-QUEUE-1';
const BRANCH = new Types.ObjectId();
const SECOND = 1000;
const MINUTE = 60 * SECOND;

const ctxOf = (perms: Record<string, 'organization'>): AuthContext => ({
  userId: String(new Types.ObjectId()),
  sessionId: 'fp-removals-queue-spec',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'en',
  permissions: perms,
  permissionVersion: 1,
  isPrivileged: false,
});
const agent = ctxOf({ 'itFingerprint.agent': 'organization' });
const owner = ctxOf({
  'itFingerprint.view': 'organization',
  'itFingerprint.manage': 'organization',
});
const everywhere: ScopeSelector = {
  scope: 'organization',
  userId: owner.userId,
  branchId: null,
  departmentId: null,
  sectionId: null,
};

/** What the branch program up to 1.1.3 says about a request it dropped unread. */
const DROPPED =
  'The connector did not pick this up. Check that it is running (and updated to version 0.4 or later).';

/**
 * A branch server with one machine: one person at a time, a few seconds each, on the test's clock.
 *
 * It holds the people itself, so «deleted» means gone from here, and it counts what it was asked,
 * so «nobody is removed twice» is a number rather than a hope.
 */
class FakeBranch {
  readonly people = new Map<string, string>();
  readonly deleted = new Map<string, number>();
  readonly read = new Map<string, number>();
  /** Read as «the machine refuses this one». */
  readonly refuses = new Set<string>();
  dropped = 0;
  mostHeld = 0;
  unreachable = false;
  connectorOnline = true;
  enabled = true;
  /** The light of the live connection, as the branch server reports it. */
  live: { state: string; message: string | null; at: string } | null = null;
  /** Its reports do not name the machine. */
  leftOut = false;
  /** The line drops as ECMS answers: what was in those answers never got there. */
  lost: ItFpAgentCommandDto[] | null = null;
  /** What it says of one request, when that is not what the machine did. */
  says: ((c: ItFpAgentCommandDto, did: ItFpAgentResult) => ItFpAgentResult) | null = null;
  private held: { command: ItFpAgentCommandDto; at: number }[] = [];
  private readonly seen = new Set<string>();
  private outbox: ItFpAgentResult[] = [];
  private freeAt = 0;
  private version_ = 0;

  constructor(
    readonly version: string,
    private readonly stepMs: number,
    /** Up to 1.1.3: whatever waited longer than this is dropped unread, and nothing is confirmed. */
    private readonly dropAfterMs: number | null,
  ) {}

  hold(people: Map<string, string>): void {
    for (const [id, name] of people) this.people.set(id, name);
    this.version_ += 1;
  }

  /** The machine is busy with something else (a long sync) until then. */
  busyFor(ms: number): void {
    this.freeAt = Date.now() + ms;
  }

  /** Work through what it holds, up to now. */
  work(): void {
    const now = Date.now();
    for (;;) {
      const next = this.held[0];
      if (next === undefined) return;
      const start = Math.max(this.freeAt, next.at);
      if (this.dropAfterMs !== null && start - next.at > this.dropAfterMs) {
        if (next.at + this.dropAfterMs > now) return;
        this.held.shift();
        this.dropped += 1;
        this.outbox.push({
          commandId: next.command.id,
          status: 'failed',
          message: DROPPED,
          result: null,
        });
        continue;
      }
      if (start + this.stepMs > now) return;
      this.held.shift();
      this.freeAt = start + this.stepMs;
      const did = this.answer(next.command);
      this.outbox.push(this.says?.(next.command, did) ?? did);
    }
  }

  private answer(c: ItFpAgentCommandDto): ItFpAgentResult {
    const id = c.userId as string;
    const fails = (message: string): ItFpAgentResult => ({
      commandId: c.id,
      status: 'failed',
      message,
      result: null,
    });
    if (this.unreachable) return fails('Could not reach 192.168.50.20:4370');
    if (this.refuses.has(id)) return fails('The machine refused to give this person');
    const name = this.people.get(id);
    if (c.kind === 'export_person') {
      this.read.set(id, (this.read.get(id) ?? 0) + 1);
      return {
        commandId: c.id,
        status: 'succeeded',
        message: null,
        result: {
          payload: {
            fpVersion: 10,
            person: { userId: id, name: name ?? null },
            // Different every time it is read, so a second backup can be told from the first.
            fingers: [{ fid: 0, valid: 1, template: `sample-${id}-read-${this.read.get(id)}` }],
          },
        },
      };
    }
    if (c.kind === 'delete_person') {
      if (name === undefined) return fails('Nobody with that ID on the machine');
      this.people.delete(id);
      this.version_ += 1;
      this.deleted.set(id, (this.deleted.get(id) ?? 0) + 1);
    }
    if (c.kind === 'import_person') {
      this.people.set(id, (c.payload as { person: { name: string } }).person.name);
      this.version_ += 1;
    }
    return { commandId: c.id, status: 'succeeded', message: null, result: null };
  }

  async report(): Promise<void> {
    this.work();
    const results = this.outbox.splice(0, 50);
    const answer = await fleet.report(
      agent,
      ItFpAgentReportSchema.parse({
        serverId: SRV,
        serverName: 'Sample queue branch',
        version: this.version,
        connectorOnline: this.connectorOnline,
        reportedAt: new Date().toISOString(),
        machines: (this.leftOut ? [] : [KEY]).map((key) => ({
          key,
          configId: 1,
          name: 'K40 - sample queue',
          ip: '192.168.50.20',
          port: 4370,
          role: 'attendance',
          enabled: this.enabled,
          serial: null,
          deviceCode: DEVICE,
          model: 'K40',
          firmware: null,
          fpVersion: 10,
          lastSeenAt: null,
          lastSync: null,
          lastScanAt: null,
          live: this.live,
          capacity: null,
          people: this.people.size,
          admins: [],
          peopleHash: `list-${this.version_}`,
        })),
        results,
      }),
    );
    if (this.lost !== null) {
      this.lost.push(...answer.commands);
      return;
    }
    const confirms: ItFpAgentResult[] = [];
    for (const command of answer.commands) {
      if (this.seen.has(command.id)) continue;
      this.seen.add(command.id);
      this.held.push({ command, at: Date.now() });
      if (this.dropAfterMs === null)
        confirms.push({ commandId: command.id, status: 'queued', message: null, result: null });
    }
    // The new version confirms what it took, on its next report.
    this.outbox.push(...confirms);
    this.mostHeld = Math.max(this.mostHeld, this.held.length);
    if (answer.wantPeople.includes(KEY)) await this.sendPeople();
  }

  async sendPeople(): Promise<void> {
    await fleet.people(agent, {
      serverId: SRV,
      machineKey: KEY,
      peopleHash: `list-${this.version_}`,
      people: [...this.people].map(([id, name]) => ({ id, name, admin: false })),
    });
  }
}

const pass = (ms: number): void => {
  vi.setSystemTime(Date.now() + ms);
};

/** `n` leavers with files of their own, and what the machine holds of them. */
const mkLeavers = async (n: number): Promise<Map<string, string>> => {
  const exitedAt = new Date(Date.now() - 120 * 86_400_000);
  const hiredAt = new Date(Date.now() - 900 * 86_400_000);
  const people = new Map<string, string>();
  const docs = Array.from({ length: n }, (_, i) => {
    const code = String(2_000_001 + i);
    const nameAr = `موظف تجارب ${i + 1}`.replace('تجارب', 'نموذج');
    people.set(code, nameAr);
    return {
      employeeNumber: String(20_000 + i),
      code,
      status: 'exited',
      personal: {
        fullNameAr: nameAr,
        fullNameEn: null,
        searchName: nameAr,
        nationality: 'Egyptian',
        nationalId: null,
        birthDate: new Date('1990-01-01T00:00:00.000Z'),
        contact: { primaryPhone: '01000000000', email: null },
      },
      employment: {
        jobTitleId: new Types.ObjectId(),
        departmentId: new Types.ObjectId(),
        sectionId: null,
        branchId: BRANCH,
        startDate: hiredAt,
        salary: null,
        employmentType: 'fullTime',
        probationMonths: 3,
      },
      officer: null,
      branchId: BRANCH,
      departmentId: new Types.ObjectId(),
      sectionId: null,
      userId: null,
      origin: 'recruitment',
      exit: { type: 'resignation', reason: null, effectiveDate: exitedAt, eligibleForRehire: true },
      hiredAt,
      employmentPeriods: [{ hiredAt, exitedAt, exitType: 'resignation' }],
    };
  });
  await EmployeeModel.insertMany(docs);
  return people;
};

const rehire = (code: string): Promise<unknown> =>
  EmployeeModel.updateOne({ code }, { $set: { status: 'active', exit: null } }).exec();

/** A branch server reporting, its machine holding `n` leavers. */
const branchWith = async (
  n: number,
  {
    version = '1.1.4',
    stepMs = 3 * SECOND,
    dropAfterMs = null,
  }: { version?: string; stepMs?: number; dropAfterMs?: number | null } = {},
): Promise<FakeBranch> => {
  const branch = new FakeBranch(version, stepMs, dropAfterMs);
  branch.hold(await mkLeavers(n));
  await branch.report();
  await ItFpMachineModel.updateOne({ key: KEY }, { $set: { branchId: BRANCH } }).exec();
  return branch;
};

const press = (ids: readonly string[]) =>
  leavers.remove(
    owner,
    {
      items: ids.map((userId) => ({ machineKey: KEY, userId })),
      confirmCount: ids.length,
      queueOffline: true,
      confirmUnknown: false,
    },
    everywhere,
  );

const count = (status: string) => ItFpRemovalModel.countDocuments({ status }).exec();
const onTheirWay = () =>
  ItFpRemovalModel.countDocuments({
    status: { $in: ['waiting', 'backingUp', 'commanded'] },
  }).exec();
/** People past ECMS's own queue: being read, being deleted, or between the two. */
const inProgress = () =>
  ItFpRemovalModel.countDocuments({
    $or: [
      { status: { $in: ['backingUp', 'commanded'] } },
      { status: 'waiting', startedAt: { $ne: null } },
    ],
  }).exec();
const queue = async (): Promise<ItFpMachineQueueDto | undefined> =>
  (await leavers.live({}, everywhere)).machines.find((m) => m.machineKey === KEY);

/** The branch server reports on its own beat until nothing is on its way; answers with the most at once. */
const untilDone = async (
  branch: FakeBranch,
  { beat = 15 * SECOND, atMost = 600 } = {},
): Promise<number> => {
  let most = 0;
  for (let i = 0; i < atMost; i += 1) {
    most = Math.max(most, await inProgress());
    if ((await onTheirWay()) === 0) return most;
    pass(beat);
    await branch.report();
  }
  throw new Error(`still on their way after ${atMost} reports: ${await onTheirWay()}`);
};

const timedOut = (c: ItFpAgentCommandDto): ItFpAgentResult => ({
  commandId: c.id,
  status: 'failed',
  message: 'timed out',
  result: null,
});

const removalsOf = (userId: string) =>
  ItFpRemovalModel.find({ userId }).sort({ createdAt: 1 }).lean().exec();
const rowOf = async (userId: string) =>
  (await leavers.check(everywhere)).rows.find((r) => r.personId === userId);

/** Put a removed person back, and let the machine take them. */
const putBack = async (branch: FakeBranch, removalId: string): Promise<void> => {
  await branch.report();
  await leavers.restore(owner, removalId, everywhere);
  await branch.report();
  pass(MINUTE);
  await branch.report();
};
/** A scan HR could not place: held under the id the machine sent, with no employee on it. */
const scanNobodyPlaced = (
  enrollmentNo: string,
  deviceId = DEVICE,
  at = new Date(),
): Promise<unknown> =>
  AttendanceQuarantineModel.create({
    batchId: 'sample',
    deviceId,
    enrollmentNo,
    at,
    reason: `unmapped enrollmentNo ${enrollmentNo}`,
    firstSeenAt: new Date(),
  });
const switchOn = () =>
  leavers.setPolicy(owner, {
    enabled: true,
    graceDays: 3,
    runLimit: 20,
    dryRun: false,
    branchIds: [String(BRANCH)],
  });

const START = Date.now();

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  await AttendanceDeviceModel.create([
    { code: DEVICE, name: 'Sample queue gate', branchId: BRANCH, active: true },
  ] as unknown as Partial<AttendanceDeviceDoc>[]);
});

afterAll(async () => {
  await disconnectMongo();
  await replset?.stop();
});

/** Nothing on record, and the clock back where it started. */
const startAgain = async (): Promise<void> => {
  vi.setSystemTime(START);
  await Promise.all([
    EmployeeModel.deleteMany({}).exec(),
    ItFpRemovalModel.deleteMany({}).exec(),
    ItFpCommandModel.deleteMany({}).exec(),
    ItFpMachineModel.deleteMany({}).exec(),
    ItFpServerModel.deleteMany({}).exec(),
    ItFpLeaverPolicyModel.deleteMany({}).exec(),
    AuditLogModel.deleteMany({}).exec(),
    AttendanceEnrollmentModel.deleteMany({}).exec(),
    AttendanceQuarantineModel.deleteMany({}).exec(),
  ]);
};
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  await startAgain();
});
afterEach(async () => {
  vi.useRealTimers();
  // Whatever a test left written on a removal, the page has a sentence for it in both languages.
  const said = await ItFpRemovalModel.distinct('message', {}).exec();
  expect(said.filter((m) => itFpRemovalReason(m) === null)).toEqual([]);
});

describe('a few people per machine at once, the rest wait in ECMS', () => {
  it('500 people on one slow machine all finish, never more than ten at once, and none expires', async () => {
    const branch = await branchWith(500);
    const ids = [...branch.people.keys()];

    const first = await press(ids);
    expect(first.filter((o) => o.outcome === 'queued')).toHaveLength(500);
    expect(await queue()).toMatchObject({
      waiting: 490,
      inProgress: 10,
      removed: 0,
      failed: 0,
      atOnce: 10,
    });
    // Pressing again queues nobody again.
    const again = await press(ids);
    expect(new Set(again.map((o) => o.reason))).toEqual(
      new Set(['This removal was already asked for.']),
    );
    expect(await ItFpRemovalModel.countDocuments({}).exec()).toBe(500);

    const most = await untilDone(branch);

    expect(Date.now() - START).toBeGreaterThan(45 * MINUTE); // far past every timeout there is
    expect(most).toBe(10);
    expect(branch.mostHeld).toBeLessThanOrEqual(10);
    expect(await count('done')).toBe(500);
    expect(branch.people.size).toBe(0);
    expect([...branch.deleted.values()].every((n) => n === 1)).toBe(true);
    expect(await ItFpCommandModel.countDocuments({ status: 'expired' }).exec()).toBe(0);
    expect(await ItFpRemovalModel.countDocuments({ attempts: { $gt: 0 } }).exec()).toBe(0);
    expect(await ItFpRemovalModel.countDocuments({ backup: null }).exec()).toBe(0);
    expect(await queue()).toMatchObject({
      waiting: 0,
      inProgress: 0,
      removed: 500,
      failed: 0,
      secondsLeft: null,
    });
  }, 240_000);

  it('a 1.1.3 branch server that drops what waited two minutes finishes them three at a time', async () => {
    const branch = await branchWith(40, {
      version: '1.1.3',
      stepMs: 9 * SECOND,
      dropAfterMs: 2 * MINUTE,
    });
    await press([...branch.people.keys()]);
    expect(await queue()).toMatchObject({
      waiting: 37,
      inProgress: 3,
      atOnce: 3,
      serverVersion: '1.1.3',
    });

    expect(await untilDone(branch)).toBe(3);
    expect(branch.dropped).toBe(0);
    expect(await count('done')).toBe(40);
  });

  it('what a busy 1.1.3 branch server drops all the same goes back in the queue, and finishes', async () => {
    const branch = await branchWith(12, {
      version: '1.1.3',
      stepMs: 9 * SECOND,
      dropAfterMs: 2 * MINUTE,
    });
    branch.busyFor(10 * MINUTE); // a long sync has the machine
    await press([...branch.people.keys()]);

    await untilDone(branch);
    expect(branch.dropped).toBeGreaterThan(0);
    expect(await count('failed')).toBe(0);
    expect(await count('done')).toBe(12);
    expect([...branch.deleted.values()].every((n) => n === 1)).toBe(true);
  });

  it('says how far each machine is, and how long is left, from what is stored', async () => {
    const branch = await branchWith(40);
    await press([...branch.people.keys()]);
    expect((await queue())?.secondsLeft).toBeNull(); // nothing finished yet to judge by
    for (let i = 0; i < 12; i += 1) {
      pass(15 * SECOND);
      await branch.report();
    }
    const q = await queue();
    expect(q).toMatchObject({ failed: 0, paused: null, finishedAt: null });
    expect((q?.waiting ?? 0) + (q?.inProgress ?? 0) + (q?.removed ?? 0)).toBe(40);
    // Two steps of three seconds a person.
    const each = (q?.secondsLeft ?? 0) / ((q?.waiting ?? 0) + (q?.inProgress ?? 0));
    expect(each).toBeGreaterThan(3);
    expect(each).toBeLessThan(12);
  });

  it('sends an open page only what changed since it last asked', async () => {
    const branch = await branchWith(30);
    await press([...branch.people.keys()]);
    const { at } = await leavers.live({}, everywhere);
    pass(MINUTE);
    const quiet = await leavers.live({ since: new Date(Date.now()).toISOString() }, everywhere);
    expect(quiet.changed).toHaveLength(0);
    // Handed over, read, deleted.
    for (let i = 0; i < 3; i += 1) {
      await branch.report();
      pass(MINUTE);
    }
    const { changed } = await leavers.live({ since: at }, everywhere);
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.some((r) => r.status === 'done')).toBe(true);
    expect(JSON.stringify(changed)).not.toContain('sample-'); // no fingerprint ever leaves
  });
});

describe('a branch or a machine that goes away', () => {
  it('a branch that goes offline half way goes on when it is back, and nobody is removed twice', async () => {
    const branch = await branchWith(60);
    await press([...branch.people.keys()]);
    while ((await count('done')) < 25) {
      pass(15 * SECOND);
      await branch.report();
    }

    // The line is cut for three hours. The branch finishes what it had; ECMS's own sweep runs on.
    for (let i = 0; i < 18; i += 1) {
      pass(10 * MINUTE);
      branch.work();
      await fleet.expire();
    }
    const away = await queue();
    expect(away?.paused).toMatchObject({ reason: 'branchOffline' });
    expect(away).toMatchObject({ failed: 0, secondsLeft: null });
    expect(await onTheirWay()).toBe(60 - (await count('done')));

    await branch.report();
    await untilDone(branch);
    expect(await count('done')).toBe(60);
    expect(await count('failed')).toBe(0);
    expect(branch.people.size).toBe(0);
    expect([...branch.deleted.values()].every((n) => n === 1)).toBe(true);
  });

  it('a branch PC that restarted and forgot what it had is asked again', async () => {
    const branch = await branchWith(20);
    await press([...branch.people.keys()]);
    pass(3 * SECOND);
    await branch.report(); // it has confirmed ten of them
    const forgetful = new FakeBranch('1.1.4', 3 * SECOND, null);
    forgetful.hold(branch.people);
    pass(5 * MINUTE);
    await forgetful.report();
    await untilDone(forgetful);
    expect(await count('done')).toBe(20);
    expect(await count('failed')).toBe(0);
  });

  it('a machine that does not answer pauses its own queue, fails nobody, and goes on by itself', async () => {
    const branch = await branchWith(30);
    await press([...branch.people.keys()]);
    while ((await count('done')) < 8) {
      pass(15 * SECOND);
      await branch.report();
    }
    branch.unreachable = true;
    pass(MINUTE);
    await branch.report();
    const doneThen = await count('done');
    let most = 0;
    for (let i = 0; i < 80; i += 1) {
      pass(15 * SECOND);
      await branch.report();
      most = Math.max(most, await inProgress());
    }
    expect((await queue())?.paused).toMatchObject({
      reason: 'machineOffline',
      detail: 'Could not reach 192.168.50.20:4370',
    });
    expect(most).toBeLessThanOrEqual(1); // one person is tried now and then, not everybody
    expect(await count('failed')).toBe(0);
    expect(await count('done')).toBe(doneThen);

    branch.unreachable = false;
    await untilDone(branch);
    expect(await count('done')).toBe(30);
    expect([...branch.deleted.values()].every((n) => n === 1)).toBe(true);
  });

  it('a machine turned off on its branch server waits, and goes on when it is turned on', async () => {
    const branch = await branchWith(5);
    branch.enabled = false;
    const ids = [...branch.people.keys()];
    await press(ids);
    pass(15 * SECOND);
    branch.unreachable = true;
    await branch.report();
    expect(await queue()).toMatchObject({ failed: 0, paused: { reason: 'machineOff' } });
    branch.unreachable = false;
    branch.enabled = true;
    await untilDone(branch);
    expect(await count('done')).toBe(5);
  });

  it('one person the machine never answers about fails alone, after a few tries', async () => {
    for (const others of [14, 2]) {
      await startAgain();
      const branch = await branchWith(others + 1);
      const [stuck, ...rest] = [...branch.people.keys()] as [string, ...string[]];
      branch.says = (c, did) => (c.userId === stuck ? timedOut(c) : did);
      await press([stuck, ...rest]);
      // The others are answered while this one is not: it is the person, not the machine. Left
      // alone in the queue they are not asked for for ever.
      await untilDone(branch, { atMost: 120 });
      expect(await count('done')).toBe(others);
      expect(branch.people.has(stuck)).toBe(true);
      expect((await removalsOf(stuck))[0]).toMatchObject({ status: 'failed', backup: null });
    }
  });

  it('a machine that answers nobody fails nobody, however green its live light', async () => {
    const green = () => ({ state: 'listening', message: null, at: new Date().toISOString() });
    const lights: [people: number, (i: number, b: FakeBranch) => void][] = [
      // Never noticed that the machine went away.
      [3, () => undefined],
      // Came up once, after the first failure.
      [12, (i, b) => void (i === 3 && (b.live = green()))],
      // Up one minute in every ten.
      [
        12,
        (i, b) => {
          if (i % 40 === 0) b.live = green();
          if (i % 40 === 4) b.live = { ...green(), state: 'reconnecting' };
        },
      ],
    ];
    for (const [people, light] of lights) {
      await startAgain();
      const branch = await branchWith(people);
      branch.live = green();
      pass(MINUTE);
      await press([...branch.people.keys()]);
      branch.unreachable = true;
      for (let i = 0; i < 250; i += 1) {
        light(i, branch);
        pass(15 * SECOND);
        await branch.report();
      }
      expect(await count('failed')).toBe(0);
      expect((await queue())?.paused).toMatchObject({ reason: 'machineOffline' });
      branch.unreachable = false;
      await untilDone(branch);
      expect(await count('done')).toBe(people);
    }
  }, 120_000);

  it('a machine left out of a report waits; left out for good, its people fail and say so', async () => {
    const branch = await branchWith(20);
    await press([...branch.people.keys()]);
    pass(5 * SECOND);
    branch.leftOut = true;
    await branch.report();
    pass(5 * SECOND);
    await branch.report();
    expect(await count('failed')).toBe(0);
    expect((await queue())?.paused).toMatchObject({ reason: 'machineOffline' });
    branch.leftOut = false;
    while ((await count('done')) < 5) {
      pass(15 * SECOND);
      await branch.report();
    }

    // Its branch server goes on reporting, and never names it again.
    branch.leftOut = true;
    for (let i = 0; i < 125; i += 1) {
      await branch.report();
      pass(30 * SECOND);
    }
    expect(await onTheirWay()).toBe(0);
    expect(await ItFpRemovalModel.distinct('message', { status: 'failed' }).exec()).toEqual([
      'The machine is no longer reported by its branch server.',
    ]);
  });

  it('a branch back with its machine turned off stops nobody', async () => {
    const branch = await branchWith(8, {
      version: '1.1.3',
      stepMs: 9 * SECOND,
      dropAfterMs: 2 * MINUTE,
    });
    await press([...branch.people.keys()]);
    await branch.report(); // handed over, and this version confirms nothing
    const back = new FakeBranch('1.1.3', 9 * SECOND, 2 * MINUTE);
    back.hold(branch.people);
    back.enabled = false;
    pass(3 * MINUTE);
    await back.report();
    expect(await count('cancelled')).toBe(0);
    expect(await queue()).toMatchObject({
      waiting: 8,
      inProgress: 0,
      paused: { reason: 'machineOff' },
    });
    back.enabled = true;
    await untilDone(back);
    expect(await count('done')).toBe(8);
  });

  it('a deletion whose answer was lost is done, and its person can be put back', async () => {
    for (const listIsLate of [false, true]) {
      await startAgain();
      const branch = await branchWith(3);
      const ids = [...branch.people.keys()] as [string, string, string];
      let lied = false;
      branch.says = (c, did) => {
        if (c.kind !== 'delete_person' || c.userId !== ids[1] || lied) return did;
        lied = true;
        return timedOut(c);
      };
      // The machine's new list does not reach ECMS: it is asked again, and says nobody is there.
      if (listIsLate) branch.sendPeople = () => Promise.resolve();
      await press(ids);
      await untilDone(branch);
      const [r] = await removalsOf(ids[1]);
      expect(r).toMatchObject({ status: 'done', backupFingers: 1 });
      expect(r?.message).toMatch(/^Already off the machine/u);
      expect(branch.deleted.get(ids[1])).toBe(1);
      await leavers.restore(owner, String(r?._id), everywhere);
      await branch.report();
      pass(MINUTE);
      await branch.report();
      expect(branch.people.has(ids[1])).toBe(true);
    }
  });

  it('a hand-out slower than its turn stops, and the next one takes over', async () => {
    const branch = await branchWith(30);
    const inside = leavers as unknown as { advance: (...a: unknown[]) => Promise<boolean> };
    const step = inside.advance.bind(leavers);
    let n = 0;
    const slow = vi.spyOn(inside, 'advance').mockImplementation(async (...a) => {
      n += 1;
      if (n === 6) {
        pass(61 * SECOND);
        await branch.report();
      }
      return step(...a);
    });
    await press([...branch.people.keys()]);
    slow.mockRestore();
    // The one it was in the middle of, and nobody after them.
    expect(await inProgress()).toBeLessThanOrEqual(11);
    await untilDone(branch);
    expect(await count('done')).toBe(30);
    expect([...branch.deleted.values()].every((x) => x === 1)).toBe(true);
  });
});

describe('every rule holds while they wait', () => {
  it('somebody rehired while waiting is skipped, with the reason', async () => {
    const branch = await branchWith(25);
    const ids = [...branch.people.keys()];
    await press(ids);
    const back = ids[20] as string;
    await rehire(back);
    await untilDone(branch);
    const [r] = await removalsOf(back);
    expect(r).toMatchObject({ status: 'cancelled', backup: null });
    expect(r?.message).toMatch(/works here now/u);
    expect(branch.people.has(back)).toBe(true);
    expect(branch.read.has(back)).toBe(false);
    expect(await count('done')).toBe(24);
    expect(await queue()).toMatchObject({ removed: 24, stopped: 1, failed: 0 });
  });

  it('somebody rehired after the backup and before the deletion is not deleted', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    await press([id]);
    await branch.report();
    pass(4 * SECOND);
    branch.work(); // read, and the answer not sent yet
    await rehire(id);
    await untilDone(branch);
    const [r] = await removalsOf(id);
    expect(r).toMatchObject({ status: 'cancelled' });
    expect(r?.backup).not.toBeNull();
    expect(branch.people.has(id)).toBe(true);
    expect(await ItFpCommandModel.countDocuments({ kind: 'delete_person' }).exec()).toBe(0);
  });

  it('a deletion already asked for when its person is rehired is not handed over', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    await press([id]); // the read is asked for at once, and not handed over yet
    const file = await EmployeeModel.findOne({ code: id }).select({ _id: 1 }).lean().exec();
    await rehire(id);
    await leavers.onEmployeeRehired({ employeeId: String(file?._id), code: id });
    await branch.report();
    pass(MINUTE);
    await branch.report();
    expect(branch.read.size).toBe(0);
    expect((await ItFpCommandModel.find({}).lean().exec()).map((c) => c.status)).toEqual([
      'cancelled',
    ]);
    expect(await count('cancelled')).toBe(1);
  });

  it('a deletion made before its branch went quiet is checked again before it is handed over', async () => {
    const branch = await branchWith(2);
    const [id, other] = [...branch.people.keys()] as [string, string];
    await press([id]);
    await branch.report();
    pass(4 * SECOND);
    // Somebody else's press is handing out as the fingerprints arrive, and makes the deletion.
    await ItFpServerModel.updateOne(
      { serverId: SRV },
      { $set: { drainingUntil: new Date(Date.now() + SECOND) } },
    ).exec();
    await branch.report();
    pass(2 * SECOND);
    await press([other]);
    const waiting = { userId: id, kind: 'delete_person', status: 'waiting' };
    expect(await ItFpCommandModel.countDocuments(waiting).exec()).toBe(1);
    pass(10 * SECOND);
    await rehire(id); // the exit corrected, which announces nothing
    pass(80 * SECOND);
    await branch.report();
    pass(20 * SECOND);
    await branch.report();
    expect(branch.people.has(id)).toBe(true);
    expect((await removalsOf(id))[0]).toMatchObject({ status: 'cancelled' });
  });

  it('a press on another branch’s machine touches nothing there, its progress included', async () => {
    const branch = await branchWith(5);
    await press([...branch.people.keys()].slice(0, 4));
    await untilDone(branch);
    const before = await queue();
    expect(before).toMatchObject({ removed: 4 });
    pass(MINUTE);
    const elsewhere: ScopeSelector = {
      ...everywhere,
      scope: 'branch',
      branchId: String(new Types.ObjectId()),
    };
    const [left] = [...branch.people.keys()] as [string];
    const [out] = await leavers.remove(
      owner,
      {
        items: [{ machineKey: KEY, userId: left }],
        confirmCount: 1,
        queueOffline: true,
        confirmUnknown: false,
      },
      elsewhere,
    );
    expect(out).toMatchObject({ outcome: 'refused' });
    expect(await queue()).toEqual(before);
  });

  it('a backup is not deleted by hand under a removal that is being tried again', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    branch.says = (c, did) =>
      c.kind === 'delete_person'
        ? { ...did, status: 'failed', message: 'The machine refused' }
        : did;
    await press([id]);
    await untilDone(branch);
    const [r] = await removalsOf(id);
    expect(r).toMatchObject({ status: 'failed', backupFingers: 1 });
    // Tried again between the look at the row and the write.
    const inside = leavers as unknown as { mine: (...a: unknown[]) => Promise<unknown> };
    const look = inside.mine.bind(leavers);
    const between = vi.spyOn(inside, 'mine').mockImplementationOnce(async (...a) => {
      const row = await look(...a);
      await leavers.retry(owner, String(r?._id), everywhere);
      return row;
    });
    await expect(leavers.deleteBackup(owner, String(r?._id), everywhere)).rejects.toThrow(
      /still on its way/u,
    );
    between.mockRestore();
    expect((await removalsOf(id))[0]).toMatchObject({ backupFingers: 1 });
  });

  it('a deletion that went through after it was stopped is written down as it happened', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    await press([id]);
    await branch.report();
    pass(4 * SECOND);
    await branch.report(); // read, and the deletion handed over
    expect((await removalsOf(id))[0]).toMatchObject({ status: 'commanded' });
    const file = await EmployeeModel.findOne({ code: id }).select({ _id: 1 }).lean().exec();
    await leavers.onEmployeeRehired({ employeeId: String(file?._id), code: id });
    pass(MINUTE);
    await branch.report();
    expect(branch.people.has(id)).toBe(false);
    const [r] = await removalsOf(id);
    expect(r).toMatchObject({ status: 'done' });
    expect(r?.message).toMatch(/^This was stopped, but/u);
    // So they can be put straight back.
    await leavers.restore(owner, String(r?._id), everywhere);
    await branch.report();
    pass(MINUTE);
    await branch.report();
    expect(branch.people.has(id)).toBe(true);
  });

  it('a backup that fails leaves that person on the machine, and the others go on', async () => {
    const branch = await branchWith(30);
    const ids = [...branch.people.keys()];
    const bad = ids[4] as string;
    branch.refuses.add(bad);
    await press(ids);
    await untilDone(branch);
    expect(await count('done')).toBe(29);
    expect(await count('failed')).toBe(1);
    expect(branch.people.has(bad)).toBe(true);
    expect(branch.deleted.has(bad)).toBe(false);
    expect((await removalsOf(bad))[0]).toMatchObject({
      status: 'failed',
      detail: 'The machine refused to give this person',
      backup: null,
    });
  });
});

describe('Retry all failed, and Stop', () => {
  /** What production holds today: finished rows with the branch program's words, and no new field. */
  const asOnTheDay = async (ids: readonly string[]): Promise<string[]> => {
    await press(ids);
    await ItFpCommandModel.deleteMany({}).exec();
    await ItFpRemovalModel.collection.updateMany(
      { userId: { $in: [...ids] } },
      {
        $set: {
          status: 'failed',
          message: `Reading the fingerprints off the machine failed, so nothing was deleted: ${DROPPED}.`,
          finishedAt: new Date(),
          exportCommandId: null,
        },
        $unset: {
          queuedAt: '',
          startedAt: '',
          misses: '',
          detail: '',
          earlierRestores: '',
          autoSkipClearedAt: '',
        },
      },
    );
    await ItFpMachineModel.collection.updateOne({ key: KEY }, { $unset: { removalsSince: '' } });
    return (
      await ItFpRemovalModel.find({ userId: { $in: [...ids] } })
        .select({ _id: 1 })
        .lean()
        .exec()
    ).map((r) => String(r._id));
  };

  it('says how many will go and why the others will not, then queues them through the same checks', async () => {
    const branch = await branchWith(20);
    const ids = [...branch.people.keys()];
    const failed = await asOnTheDay(ids);
    await rehire(ids[0] as string); // back at work: no longer on the check
    branch.people.delete(ids[1] as string); // taken off at the branch meanwhile
    branch.hold(new Map());
    await branch.report();
    await ItFpMachineModel.updateOne(
      { key: KEY, 'people.id': String(ids[2]) },
      { $set: { 'people.$.admin': true } },
    ).exec();

    const preview = await leavers.retryFailed(owner, { ids: failed, preview: true }, everywhere);
    expect(preview.ids).toHaveLength(17);
    expect(preview.skipped).toEqual([
      { reason: 'notListed', count: 2 },
      { reason: 'admin', count: 1 },
    ]);
    expect(await count('failed')).toBe(20); // nothing is written by asking

    const started = await leavers.retryFailed(
      owner,
      { ids: preview.ids, preview: false },
      everywhere,
    );
    expect(started.ids).toHaveLength(17);
    expect(await queue()).toMatchObject({ waiting: 7, inProgress: 10, failed: 0 });
    // Pressed twice, queued once.
    const twice = await leavers.retryFailed(
      owner,
      { ids: preview.ids, preview: false },
      everywhere,
    );
    expect(twice).toEqual({ ids: [], skipped: [{ reason: 'notFailed', count: 17 }] });

    await untilDone(branch);
    expect(await count('done')).toBe(17);
    expect([...branch.deleted.values()].every((n) => n === 1)).toBe(true);
    expect(branch.people.has(ids[2] as string)).toBe(true);
  });

  it('a failed removal is not tried again over a later one of the same person', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    const [old] = await asOnTheDay([id]);
    pass(MINUTE);
    await press([id]);
    await untilDone(branch);
    const [, later] = await removalsOf(id);
    await leavers.restore(owner, String(later?._id), everywhere);
    await branch.report();
    pass(MINUTE);
    await branch.report();
    expect(
      await leavers.retryFailed(owner, { ids: [String(old)], preview: false }, everywhere),
    ).toEqual({
      ids: [],
      skipped: [{ reason: 'superseded', count: 1 }],
    });
    await expect(leavers.retry(owner, String(old), everywhere)).rejects.toThrow(/later removal/u);
    expect(branch.people.has(id)).toBe(true);
  });

  it('goes on past somebody who was asked for afresh in the same moment', async () => {
    const branch = await branchWith(4);
    const ids = [...branch.people.keys()] as [string, string, string, string];
    for (const id of ids) branch.refuses.add(id);
    await press(ids);
    await untilDone(branch);
    const failed = (await ItFpRemovalModel.find({}).lean().exec()).map((r) => String(r._id));
    const inside = leavers as unknown as { scan: (...a: unknown[]) => Promise<unknown> };
    const look = inside.scan.bind(leavers);
    const between = vi.spyOn(inside, 'scan').mockImplementationOnce(async (...a) => {
      const seen = await look(...a);
      pass(SECOND);
      await press([ids[1]]);
      return seen;
    });
    const again = await leavers.retryFailed(owner, { ids: failed, preview: false }, everywhere);
    between.mockRestore();
    expect(again.ids).toHaveLength(3);
    expect(again.skipped).toEqual([{ reason: 'superseded', count: 1 }]);
    expect(await onTheirWay()).toBe(4);
  });

  it('Stop leaves the ones not started on the machine, and the ones in progress finish', async () => {
    const branch = await branchWith(50);
    const ids = [...branch.people.keys()];
    await press(ids);
    pass(15 * SECOND);
    await branch.report();
    const going = await inProgress();
    const stopped = await leavers.stop(owner, { machineKeys: [KEY] }, everywhere);
    expect(stopped.finishing).toBe(going);
    expect(stopped.stopped).toBe(50 - going - (await count('done')));

    await untilDone(branch);
    expect(await count('cancelled')).toBe(stopped.stopped);
    expect(await count('done')).toBe(50 - stopped.stopped);
    expect(branch.people.size).toBe(stopped.stopped);
    expect(await queue()).toMatchObject({ stopped: stopped.stopped, waiting: 0, inProgress: 0 });

    // Nothing is locked by it: the same people can be removed again.
    await press([...branch.people.keys()]);
    await untilDone(branch);
    expect(branch.people.size).toBe(0);
  });
});

describe('put back, and removed again', () => {
  it('remove, put back, remove, put back: two removals, two backups, four steps in the history', async () => {
    const branch = await branchWith(3);
    const [id] = [...branch.people.keys()] as [string];

    await press([id]);
    await untilDone(branch);
    expect(branch.people.has(id)).toBe(false);
    const [first] = await removalsOf(id);
    await putBack(branch, String(first?._id));
    expect(branch.people.has(id)).toBe(true);

    // On the machine, whatever the history says: nothing on the row stops them being removed.
    const row = await rowOf(id);
    expect(row).toMatchObject({ blockers: [], removal: { status: 'done', restoring: false } });
    expect(row?.removal?.restoredAt).not.toBeNull();

    pass(MINUTE);
    const [again] = await press([id]);
    expect(again).toMatchObject({ outcome: 'queued', reason: null });
    expect(again?.removal?.id).not.toBe(String(first?._id));
    await untilDone(branch);
    expect(branch.people.has(id)).toBe(false);
    const [, second] = await removalsOf(id);
    // The first one keeps its own backup, so only the later one can put them back.
    await expect(leavers.restore(owner, String(first?._id), everywhere)).rejects.toThrow(
      /removed again after this/u,
    );
    await putBack(branch, String(second?._id));
    expect(branch.people.has(id)).toBe(true);

    const { removals } = await leavers.removals({ phase: 'history', limit: 50 }, everywhere);
    const steps = removals
      .filter((r) => r.userId === id)
      .flatMap((r) => [
        { at: r.finishedAt, what: 'removed' },
        { at: r.restoredAt, what: 'put back' },
      ])
      .sort((a, b) => String(a.at).localeCompare(String(b.at)));
    expect(steps.map((s) => s.what)).toEqual(['removed', 'put back', 'removed', 'put back']);
    expect(steps.every((s) => s.at !== null)).toBe(true);
    const [a, b] = await removalsOf(id);
    expect(a?.backup).not.toBeNull();
    expect(b?.backup).not.toBeNull();
    expect(JSON.stringify(a?.backup)).not.toBe(JSON.stringify(b?.backup));
    expect(branch.read.get(id)).toBe(2);
    expect(branch.deleted.get(id)).toBe(2);
  });

  it('finds one person’s removals past the newest ones a page is given', async () => {
    const branch = await branchWith(12);
    const ids = [...branch.people.keys()];
    await press(ids);
    await untilDone(branch);
    const newest = await leavers.removals({ phase: 'history', limit: 3 }, everywhere);
    const id = ids.find((x) => !newest.removals.some((r) => r.userId === x)) ?? '';
    expect(newest.removals).toHaveLength(3);
    expect(newest.totals).toMatchObject({ done: 12, cancelled: 0 });

    const find = async (search: string) =>
      (await leavers.removals({ search, limit: 50 }, everywhere)).removals.map((r) => r.userId);
    expect(await find(id)).toEqual([id]);
    expect(await find(newest.removals[0]?.personName ?? '-')).toContain(newest.removals[0]?.userId);
    // What is typed is text, never a pattern.
    expect(await find('.*')).toEqual([]);
  });

  it('a second restore of the same removal keeps the first on record', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    await press([id]);
    await untilDone(branch);
    const [r] = await removalsOf(id);
    await putBack(branch, String(r?._id));
    const firstTime = (await removalsOf(id))[0]?.restoredAt;
    branch.people.delete(id); // somebody took them off at the machine itself
    await putBack(branch, String(r?._id));
    const [after] = await removalsOf(id);
    expect(after?.earlierRestores.map((x) => x.at)).toEqual([firstTime]);
    expect(after?.restoredAt).not.toEqual(firstTime);
  });

  it('nobody is put back on a machine that is still taking them off', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    await press([id]);
    await untilDone(branch);
    const [first] = await removalsOf(id);
    await putBack(branch, String(first?._id));
    pass(10 * SECOND);
    await press([id]);
    await expect(leavers.restore(owner, String(first?._id), everywhere)).rejects.toThrow(
      /being removed/u,
    );
  });

  it('a row put back before this version is free again, with no change to what is stored', async () => {
    const branch = await branchWith(2);
    const [id] = [...branch.people.keys()] as [string];
    await press([id]);
    await untilDone(branch);
    const [r] = await removalsOf(id);
    await putBack(branch, String(r?._id));
    // As the live database holds it: none of the fields this version adds.
    await ItFpRemovalModel.collection.updateMany(
      {},
      {
        $unset: {
          queuedAt: '',
          startedAt: '',
          misses: '',
          detail: '',
          earlierRestores: '',
          autoSkipClearedAt: '',
          autoSkipClearedByUserId: '',
          autoSkipClearedByName: '',
        },
      },
    );
    const row = await rowOf(id);
    expect(row).toMatchObject({
      blockers: [],
      removal: { status: 'done' },
      autoHold: { removalId: String(r?._id) },
    });
    pass(MINUTE);
    await press([id]);
    await untilDone(branch);
    expect(branch.people.has(id)).toBe(false);
    expect(await removalsOf(id)).toHaveLength(2);
  });

  it('the automatic mode leaves a person put back alone until it is cleared, or they are removed by hand', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    await press([id]);
    await untilDone(branch);
    const [r] = await removalsOf(id);
    await putBack(branch, String(r?._id));
    await switchOn();

    expect(await rowOf(id)).toMatchObject({ autoHold: { removalId: String(r?._id) } });
    expect(await leavers.sweep(new Date())).toMatchObject({ considered: 0, queued: 0 });
    // Nor does an exit recorded again schedule them.
    const file = await EmployeeModel.findOne({ code: id }).select({ _id: 1 }).lean().exec();
    await leavers.onEmployeeExited({
      employeeId: String(file?._id),
      code: id,
      exitType: 'resignation',
      effectiveDate: new Date().toISOString().slice(0, 10),
    });
    expect(await removalsOf(id)).toHaveLength(1);

    // Cleared by an admin: looked at like anybody else, with a removal and a backup of its own.
    await leavers.skip(owner, String(r?._id), false, everywhere);
    expect(await rowOf(id)).toMatchObject({ autoHold: null });
    pass(MINUTE);
    expect(await leavers.sweep(new Date())).toMatchObject({ considered: 1, queued: 1 });
    await untilDone(branch);
    expect(branch.people.has(id)).toBe(false);
    expect((await removalsOf(id)).map((x) => x.source)).toEqual(['manual', 'auto']);
  });

  it('a corrected leaving date moves the end of the grace period of whoever still waits it out', async () => {
    const branch = await branchWith(2);
    const [id, queued] = [...branch.people.keys()] as [string, string];
    await switchOn();
    const file = await EmployeeModel.findOne({ code: id }).select({ _id: 1 }).lean().exec();
    const day = (daysAgo: number): string =>
      new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
    await leavers.onEmployeeExited({
      employeeId: String(file?._id),
      code: id,
      exitType: 'resignation',
      effectiveDate: day(1),
    });
    await press([queued]);
    const dueOn = async (userId: string): Promise<(string | undefined)[]> =>
      (await removalsOf(userId)).map((r) => r.dueAt?.toISOString().slice(0, 10));
    expect(await dueOn(id)).toEqual([day(1 - 3)]);

    // The file may hold the hour the exit was recorded at; the grace period counts days.
    await EmployeeModel.updateOne(
      { code: id },
      { $set: { 'exit.effectiveDate': new Date(`${day(0)}T13:20:00.000Z`) } },
    ).exec();
    await leavers.onExitCorrected(String(file?._id));
    expect(await dueOn(id)).toEqual([day(-3)]);
    // One asked for by hand waits for nothing.
    const asked = await EmployeeModel.findOne({ code: queued }).select({ _id: 1 }).lean().exec();
    await leavers.onExitCorrected(String(asked?._id));
    expect(await dueOn(queued)).toEqual([undefined]);
  });

  it('clearing the skip counts after a later removal by hand that came to nothing', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    await press([id]);
    await untilDone(branch);
    const [r] = await removalsOf(id);
    await putBack(branch, String(r?._id));
    await switchOn();
    pass(MINUTE);
    await press([id]);
    await leavers.stop(owner, { machineKeys: [KEY] }, everywhere);
    expect(await rowOf(id)).toMatchObject({
      removal: { status: 'cancelled' },
      autoHold: { removalId: String(r?._id) },
    });
    expect(await leavers.sweep(new Date())).toMatchObject({ considered: 0 });

    pass(MINUTE);
    await leavers.skip(owner, String(r?._id), false, everywhere);
    expect(await rowOf(id)).toMatchObject({ autoHold: null });
    expect(await leavers.sweep(new Date())).toMatchObject({ considered: 1, queued: 1 });
  });

  it('a press that found them off the machine already does not take the hold away', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    // Somebody else is on the machine too: a list with nobody on it would prove nothing.
    branch.hold(new Map([['7', 'زائر نموذج']]));
    await branch.report();
    await press([id]);
    await branch.report();
    pass(4 * SECOND);
    await branch.report();
    pass(4 * SECOND);
    // The second press has read the machine's list when the deletion's outcome lands.
    const inside = leavers as unknown as { removalsByRow: (...a: unknown[]) => Promise<unknown> };
    const look = inside.removalsByRow.bind(leavers);
    const between = vi.spyOn(inside, 'removalsByRow').mockImplementationOnce(async (...a) => {
      await branch.report();
      return look(...a);
    });
    await press([id]);
    between.mockRestore();
    const [first, second] = await removalsOf(id);
    expect(first).toMatchObject({ status: 'done', backupFingers: 1 });
    expect(second).toMatchObject({ status: 'done', backupFingers: null });

    await putBack(branch, String(first?._id));
    await switchOn();
    expect(await rowOf(id)).toMatchObject({
      removal: { id: String(first?._id) },
      autoHold: { removalId: String(first?._id) },
    });
    const file = await EmployeeModel.findOne({ code: id }).select({ _id: 1 }).lean().exec();
    await leavers.onEmployeeExited({
      employeeId: String(file?._id),
      code: id,
      exitType: 'resignation',
      effectiveDate: new Date(Date.now() - 86_400_000 * 30).toISOString().slice(0, 10),
    });
    pass(MINUTE);
    expect(await leavers.sweep(new Date())).toMatchObject({ queued: 0 });
    expect(await removalsOf(id)).toHaveLength(2);
  });

  it('an automatic removal skipped in the queue goes on when the skip is undone', async () => {
    const branch = await branchWith(15);
    await switchOn();
    await leavers.sweep(new Date());
    const last = await ItFpRemovalModel.findOne({ status: 'waiting', startedAt: null })
      .sort({ _id: -1 })
      .lean()
      .exec();
    await leavers.skip(owner, String(last?._id), true, everywhere);
    await untilDone(branch);
    expect(await count('done')).toBe(14);
    await leavers.skip(owner, String(last?._id), false, everywhere);
    pass(MINUTE);
    await branch.report();
    await leavers.sweep(new Date());
    await untilDone(branch);
    expect(await count('done')).toBe(15);
  });

  it('a removal the automatic mode had planned ends when an admin has put the person back', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    await press([id]);
    await untilDone(branch);
    const [r] = await removalsOf(id);
    await putBack(branch, String(r?._id));
    await switchOn();
    pass(MINUTE);
    // Planned before this version knew about people put back.
    await ItFpRemovalModel.create({
      machineKey: KEY,
      serverId: SRV,
      branchId: BRANCH,
      machineName: 'K40 - sample queue',
      userId: id,
      personName: null,
      employeeCode: id,
      matchedBy: 'code',
      status: 'scheduled',
      source: 'auto',
      dueAt: new Date(Date.now() - MINUTE),
    });
    expect(await leavers.sweep(new Date())).toMatchObject({ queued: 0, cancelled: 1 });
    const [, planned] = await removalsOf(id);
    expect(planned?.message).toMatch(/An admin put this person back/u);
    expect(branch.people.has(id)).toBe(true);
  });

  it('a person skipped in the automatic mode is removed by hand all the same, and the skip stays on record', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    const planned = await ItFpRemovalModel.create({
      machineKey: KEY,
      serverId: SRV,
      branchId: BRANCH,
      machineName: 'K40 - sample queue',
      userId: id,
      personName: null,
      employeeCode: id,
      matchedBy: 'code',
      status: 'skipped',
      source: 'auto',
      message: 'Skipped by hand: this person stays on the machine until the skip is undone.',
    });
    pass(MINUTE);
    const [out] = await press([id]);
    expect(out).toMatchObject({ outcome: 'queued', reason: null });
    await untilDone(branch);
    expect((await removalsOf(id)).map((x) => [x.status, x.message])).toEqual([
      ['cancelled', 'Asked for by hand instead.'],
      ['done', expect.stringMatching(/^Removed from the machine/u)],
    ]);
    expect(String((await removalsOf(id))[0]?._id)).toBe(String(planned._id));
  });
});

describe('somebody still coming in is never deleted', () => {
  it('a scan HR could not place counts, for a person matched by their code too', async () => {
    const branch = await branchWith(2);
    const [seen, gone] = [...branch.people.keys()] as [string, string];
    await scanNobodyPlaced(seen);
    pass(24 * 60 * MINUTE);
    await branch.report();
    expect((await rowOf(seen))?.blockers).toEqual(['recentScan']);
    expect((await rowOf(gone))?.blockers).toEqual([]);
    // By hand, and by itself at night.
    expect((await press([seen]))[0]?.outcome).not.toBe('queued');
    await switchOn();
    expect(await leavers.sweep(new Date())).toMatchObject({ considered: 1, queued: 1 });
    await untilDone(branch);
    expect([...branch.people.keys()]).toEqual([seen]);
  });

  it('an old scan stamped by a clock that ran years ahead does not keep them on for good', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    await scanNobodyPlaced(id, DEVICE, new Date('2099-01-01T00:00:00.000Z'));
    expect((await rowOf(id))?.blockers).toEqual(['recentScan']);
    pass(30 * 24 * 60 * MINUTE);
    await branch.report();
    expect((await rowOf(id))?.blockers).toEqual([]);
  });

  it('an ID HR gave them on this machine only is not looked for on the others', async () => {
    const branch = await branchWith(1);
    const [code] = [...branch.people.keys()] as [string];
    const emp = await EmployeeModel.findOne({ code }).lean().exec();
    const device = await AttendanceDeviceModel.findOne({ code: DEVICE }).lean().exec();
    if (emp === null || device === null) throw new Error('the sample person or gate is missing');
    await AttendanceEnrollmentModel.create({
      deviceId: device._id,
      employeeId: emp._id,
      enrollmentNo: '12',
    });
    branch.people.delete(code);
    branch.hold(new Map([['12', 'موظف نموذج']]));
    await branch.report();
    await scanNobodyPlaced('12', 'SAMPLE-OTHER-GATE');
    expect(await rowOf('12')).toMatchObject({ matchedBy: 'enrollment', blockers: [] });
    await scanNobodyPlaced('12');
    expect((await rowOf('12'))?.blockers).toEqual(['recentScan']);
  });

  it('one enrolled here under another ID, coming in elsewhere under their own code, stays', async () => {
    const branch = await branchWith(1);
    const [code] = [...branch.people.keys()] as [string];
    const emp = await EmployeeModel.findOne({ code }).lean().exec();
    const device = await AttendanceDeviceModel.findOne({ code: DEVICE }).lean().exec();
    if (emp === null || device === null) throw new Error('the sample person or gate is missing');
    await AttendanceEnrollmentModel.create({
      deviceId: device._id,
      employeeId: emp._id,
      enrollmentNo: '12',
    });
    branch.people.delete(code);
    branch.hold(new Map([['12', 'موظف نموذج']]));
    await branch.report();
    await scanNobodyPlaced(code, 'SAMPLE-OTHER-GATE');
    expect(await rowOf('12')).toMatchObject({ matchedBy: 'enrollment', blockers: ['recentScan'] });
    expect((await press(['12']))[0]?.outcome).not.toBe('queued');
  });

  it('one who comes in between the backup and the deletion stays, whatever machine they used', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    await press([id]);
    await branch.report();
    await scanNobodyPlaced(id, 'SAMPLE-OTHER-GATE');
    pass(5 * SECOND);
    await branch.report();
    expect((await removalsOf(id))[0]).toMatchObject({ status: 'cancelled', backupFingers: 1 });
    expect(branch.people.has(id)).toBe(true);
  });

  it('a deletion handed over once more is checked once more', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    await press([id]);
    await branch.report();
    pass(5 * SECOND);
    branch.lost = [];
    await branch.report();
    expect(branch.lost.map((c) => c.kind)).toEqual(['delete_person']);
    await scanNobodyPlaced(id);
    pass(15 * SECOND);
    await branch.report();
    expect(branch.lost).toHaveLength(1);
    expect((await removalsOf(id))[0]?.message).toMatch(/^This person scanned on /u);
  });

  it('a retry days later reads the fingerprints they have now, and keeps the first ones', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    branch.says = (c, did) =>
      c.kind === 'delete_person'
        ? { commandId: c.id, status: 'failed', message: 'The machine refused', result: null }
        : did;
    const name = branch.people.get(id) as string;
    await press([id]);
    await untilDone(branch);
    const [first] = await removalsOf(id);
    expect(first).toMatchObject({ status: 'failed', backupFingers: 1 });
    // Worked here again meanwhile, on new fingerprints, and left again.
    pass(90 * 24 * 60 * MINUTE);
    branch.says = null;
    branch.hold(new Map([[id, name]]));
    await branch.report();
    await leavers.retryFailed(owner, { ids: [String(first?._id)], preview: false }, everywhere);
    await untilDone(branch);
    expect(branch.people.has(id)).toBe(false);
    expect(branch.read.get(id)).toBe(2);
    expect((await removalsOf(id)).map((r) => [r.status, r.backupFingers])).toEqual([
      ['failed', 1],
      ['done', 1],
    ]);
  });
});

describe('a deletion nobody answered about, and Stop', () => {
  /** Taken off the machine, and the answer lost on the way: the branch server says «timed out». */
  const offUnanswered = async (): Promise<[FakeBranch, string]> => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    branch.says = (c, did) => (c.kind === 'delete_person' ? timedOut(c) : did);
    vi.spyOn(branch, 'sendPeople').mockResolvedValue();
    await press([id]);
    for (let i = 0; i < 3; i += 1) {
      await branch.report();
      pass(4 * SECOND);
    }
    expect(branch.people.has(id)).toBe(false);
    return [branch, id];
  };

  it('stopped after it went through all the same: they can still be put back', async () => {
    const [branch, id] = await offUnanswered();
    await leavers.stop(owner, { machineKeys: [KEY] }, everywhere);
    vi.restoreAllMocks();
    pass(15 * SECOND);
    await branch.report();
    const [r] = await removalsOf(id);
    expect(r).toMatchObject({ status: 'done', backupFingers: 1 });
    expect(r?.message).toMatch(/^This was stopped, but/u);
    await putBack(branch, String(r?._id));
    expect(branch.people.has(id)).toBe(true);
  });

  it('rehired after it went through all the same: they can still be put back', async () => {
    const [branch, id] = await offUnanswered();
    const emp = await EmployeeModel.findOne({ code: id }).lean().exec();
    await rehire(id);
    await leavers.onEmployeeRehired({ employeeId: String(emp?._id), code: id });
    vi.restoreAllMocks();
    pass(15 * SECOND);
    await branch.report();
    expect((await removalsOf(id))[0]).toMatchObject({ status: 'done', backupFingers: 1 });
  });

  it('one the machine refused, and somebody took off by hand later, was not removed by it', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    const refused = (c: ItFpAgentCommandDto): ItFpAgentResult => ({
      commandId: c.id,
      status: 'failed',
      message: 'The machine refused',
      result: null,
    });
    const name = branch.people.get(id) as string;
    branch.says = (c, did) => (c.kind === 'delete_person' ? refused(c) : did);
    await press([id]);
    await untilDone(branch);
    branch.hold(new Map([[id, name]]));
    await branch.report();
    branch.people.delete(id);
    branch.hold(new Map());
    await branch.report();
    expect((await removalsOf(id))[0]?.status).toBe('failed');
  });

  it('the fingerprints are not deleted while the branch server may still delete the person', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    await press([id]);
    await branch.report();
    pass(5 * SECOND);
    await branch.report();
    branch.busyFor(10 * MINUTE);
    const [r] = await removalsOf(id);
    expect(r?.status).toBe('commanded');
    const emp = await EmployeeModel.findOne({ code: id }).lean().exec();
    await leavers.onEmployeeRehired({ employeeId: String(emp?._id), code: id });
    await expect(leavers.deleteBackup(owner, String(r?._id), everywhere)).rejects.toThrow(
      /nobody knows yet whether it did/u,
    );
    expect((await removalsOf(id))[0]?.backupFingers).toBe(1);
  });

  it('Stop is remembered: one whose try comes to nothing is not asked for again', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    branch.unreachable = true;
    await press([id]);
    await branch.report();
    expect(await leavers.stop(owner, { machineKeys: [KEY] }, everywhere)).toEqual({
      stopped: 0,
      finishing: 1,
    });
    pass(5 * SECOND);
    await branch.report();
    branch.unreachable = false;
    for (let i = 0; i < 20; i += 1) {
      pass(MINUTE);
      await branch.report();
    }
    expect((await removalsOf(id))[0]?.status).toBe('cancelled');
    expect(branch.people.has(id)).toBe(true);
    // Asked for afresh, it is an ordinary removal.
    await press([id]);
    await untilDone(branch);
    expect(branch.people.has(id)).toBe(false);
  });

  it('asked again, rehired meanwhile, and the second try finds nobody: they can still be put back', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    let first = true;
    branch.says = (c, did) => {
      if (c.kind !== 'delete_person' || !first) return did;
      first = false;
      return timedOut(c);
    };
    vi.spyOn(branch, 'sendPeople').mockResolvedValue();
    await press([id]);
    for (let i = 0; i < 3; i += 1) {
      await branch.report();
      pass(4 * SECOND);
    }
    pass(2 * MINUTE);
    await branch.report();
    expect((await removalsOf(id))[0]?.status).toBe('commanded');
    const emp = await EmployeeModel.findOne({ code: id }).lean().exec();
    await rehire(id);
    await leavers.onEmployeeRehired({ employeeId: String(emp?._id), code: id });
    pass(4 * SECOND);
    await branch.report();
    expect((await removalsOf(id))[0]?.status).toBe('cancelled');
    vi.restoreAllMocks();
    pass(MINUTE);
    await branch.report();
    const [r] = await removalsOf(id);
    expect(r).toMatchObject({ status: 'done', backupFingers: 1 });
    await putBack(branch, String(r?._id));
    expect(branch.people.has(id)).toBe(true);
  });

  it('the only copy is kept until the machine’s list says whether the deletion went through', async () => {
    const [branch, id] = await offUnanswered();
    await leavers.stop(owner, { machineKeys: [KEY] }, everywhere);
    const [r] = await removalsOf(id);
    expect(r?.status).toBe('cancelled');
    const drop = (): Promise<unknown> => leavers.deleteBackup(owner, String(r?._id), everywhere);
    await expect(drop()).rejects.toThrow(/nobody knows yet whether it did/u);
    // The branch goes off for a day before its list ever came: still nobody knows.
    pass(24 * 60 * MINUTE);
    await expect(drop()).rejects.toThrow(/nobody knows yet whether it did/u);
    vi.restoreAllMocks();
    await branch.report();
    expect((await removalsOf(id))[0]).toMatchObject({ status: 'done', backupFingers: 1 });
  });

  it('a branch back days after Stop deletes nobody who was in progress', async () => {
    const branch = await branchWith(2);
    const ids = [...branch.people.keys()];
    // The deletion of one was handed over and never got there; the other's fingerprints are being read.
    await press(ids);
    await branch.report();
    pass(4 * SECOND);
    branch.lost = [];
    await branch.report();
    expect(branch.lost.map((c) => c.kind)).toEqual(['delete_person']);
    branch.lost = null;
    expect(await leavers.stop(owner, { machineKeys: [KEY] }, everywhere)).toMatchObject({
      finishing: 2,
    });
    pass(3 * 24 * 60 * MINUTE);
    for (let i = 0; i < 10; i += 1) {
      await branch.report();
      pass(MINUTE);
    }
    expect(await onTheirWay()).toBe(0);
    expect([...branch.people.keys()].sort()).toEqual([...ids].sort());
    expect([...branch.read.values()]).toEqual([1, 1]);
  });

  it('somebody asked for again after Stop is removed, whatever the try that was out comes to', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    branch.unreachable = true;
    await press([id]);
    await branch.report();
    await leavers.stop(owner, { machineKeys: [KEY] }, everywhere);
    pass(SECOND);
    expect((await press([id]))[0]?.outcome).toBe('queued');
    pass(5 * SECOND);
    await branch.report();
    branch.unreachable = false;
    await untilDone(branch);
    expect(branch.people.has(id)).toBe(false);
    expect(await removalsOf(id)).toHaveLength(1);
  });

  it('a report in the middle of Stop starts nobody', async () => {
    const branch = await branchWith(12);
    await press([...branch.people.keys()]);
    await branch.report();
    pass(35 * SECOND);
    await branch.report();
    pass(35 * SECOND);
    const waiting = (await ItFpRemovalModel.find({ status: 'waiting' }).lean().exec()).map(
      (r) => r.userId,
    );
    expect(waiting.length).toBeGreaterThan(0);
    const write = ItFpRemovalModel.updateMany.bind(ItFpRemovalModel);
    vi.spyOn(ItFpRemovalModel, 'updateMany').mockImplementationOnce(((
      ...a: Parameters<typeof write>
    ) => {
      const q = write(...a);
      const exec = q.exec.bind(q);
      q.exec = (async () => {
        const said = await exec();
        await branch.report();
        return said;
      }) as typeof q.exec;
      return q;
    }) as typeof write);
    expect(await leavers.stop(owner, { machineKeys: [KEY] }, everywhere)).toMatchObject({
      stopped: waiting.length,
    });
    vi.restoreAllMocks();
    await untilDone(branch);
    expect([...branch.people.keys()].sort()).toEqual([...waiting].sort());
  });

  /** A list with nobody on it, from a branch server that read nothing. */
  const readNothing = (): Promise<void> =>
    fleet.people(agent, { serverId: SRV, machineKey: KEY, peopleHash: 'read-nothing', people: [] });

  it('an empty list closes nobody: the machine is asked about each one', async () => {
    const branch = await branchWith(12);
    await press([...branch.people.keys()]);
    await branch.report();
    pass(35 * SECOND);
    await branch.report();
    // Their deletions are out, and the machine goes away with its people on it.
    branch.unreachable = true;
    const list = vi.spyOn(branch, 'sendPeople').mockImplementation(readNothing);
    await readNothing();
    for (let i = 0; i < 20; i += 1) {
      pass(35 * SECOND);
      await branch.report();
    }
    expect(await queue()).toMatchObject({ removed: 0, failed: 0 });
    expect(await onTheirWay()).toBe(12);
    branch.unreachable = false;
    await untilDone(branch);
    expect(branch.people.size).toBe(0);
    expect(await queue()).toMatchObject({ removed: 12, failed: 0 });
    expect([...branch.deleted.values()]).toEqual(Array(12).fill(1));
    list.mockRestore();
  });

  it('an empty list turns nobody who was stopped into «removed»', async () => {
    const branch = await branchWith(2);
    const [id] = [...branch.people.keys()] as [string];
    branch.says = (c, did) => {
      if (c.kind !== 'delete_person') return did;
      branch.hold(new Map([[id, 'موظف نموذج']]));
      return timedOut(c);
    };
    await press([id]);
    for (let i = 0; i < 3; i += 1) {
      await branch.report();
      pass(4 * SECOND);
    }
    await leavers.stop(owner, { machineKeys: [KEY] }, everywhere);
    await readNothing();
    expect((await removalsOf(id))[0]?.status).toBe('cancelled');
    expect(await rowOf(id)).toMatchObject({ blockers: [] });
  });

  it('a second try that was dropped, refused or never sent does not hide a first one that worked', async () => {
    const seconds: ((c: ItFpAgentCommandDto) => ItFpAgentResult)[] = [
      (c) => ({ commandId: c.id, status: 'failed', message: DROPPED, result: null }),
      (c) => ({ commandId: c.id, status: 'failed', message: 'The machine is busy', result: null }),
    ];
    const branch = await branchWith(3);
    const ids = [...branch.people.keys()];
    const list = vi.spyOn(branch, 'sendPeople').mockResolvedValue();
    const tries = new Map<string, number>();
    branch.says = (c, did) => {
      if (c.kind !== 'delete_person') return did;
      const n = (tries.get(c.userId as string) ?? 0) + 1;
      tries.set(c.userId as string, n);
      const second = seconds[ids.indexOf(c.userId as string)];
      return n === 1 || second === undefined ? timedOut(c) : second(c);
    };
    await press(ids);
    for (let i = 0; i < 8; i += 1) {
      await branch.report();
      pass(4 * SECOND);
    }
    expect(branch.people.size).toBe(0);
    // Asked one at a time while the machine looks away.
    const twice = (): boolean => ids.slice(0, 2).every((id) => (tries.get(id) ?? 0) > 1);
    for (let i = 0; i < 60 && !twice(); i += 1) {
      pass(20 * SECOND);
      await branch.report();
    }
    expect(twice()).toBe(true);
    await leavers.stop(owner, { machineKeys: [KEY] }, everywhere);
    for (let i = 0; i < 5; i += 1) {
      pass(4 * SECOND);
      await branch.report();
    }
    expect(await onTheirWay()).toBe(0);
    for (const id of ids.slice(0, 2)) {
      const [r] = await removalsOf(id);
      expect(['cancelled', 'failed']).toContain(r?.status);
      await expect(leavers.deleteBackup(owner, String(r?._id), everywhere)).rejects.toThrow(
        /nobody knows yet whether it did/u,
      );
    }
    // Somebody new is on it, so the next list is not an empty one.
    list.mockRestore();
    branch.hold(new Map([['7', 'زائر نموذج']]));
    await branch.report();
    for (const id of ids)
      expect((await removalsOf(id))[0]).toMatchObject({ status: 'done', backupFingers: 1 });
  });

  it('a branch server that restarted, forgot the deletion it did and was refused the second time', async () => {
    const branch = await branchWith(2);
    const [id] = [...branch.people.keys()] as [string];
    vi.spyOn(branch, 'sendPeople').mockResolvedValue();
    await press([id]);
    await branch.report();
    pass(4 * SECOND);
    // Handed over and carried out, and the branch PC restarts before it says so.
    branch.lost = [];
    await branch.report();
    expect(branch.lost.map((c) => c.kind)).toEqual(['delete_person']);
    branch.people.delete(id);
    branch.lost = null;
    branch.says = (c) => ({
      commandId: c.id,
      status: 'failed',
      message: 'The machine is busy',
      result: null,
    });
    for (let i = 0; i < 3; i += 1) {
      pass(4 * SECOND);
      await branch.report();
    }
    const [r] = await removalsOf(id);
    expect(r?.status).toBe('failed');
    await expect(leavers.deleteBackup(owner, String(r?._id), everywhere)).rejects.toThrow(
      /nobody knows yet whether it did/u,
    );
    vi.restoreAllMocks();
    branch.hold(new Map());
    await branch.report();
    expect((await removalsOf(id))[0]).toMatchObject({ status: 'done', backupFingers: 1 });
  });

  it('skipped after it went through all the same: they can still be put back', async () => {
    const [branch, id] = await offUnanswered();
    const [r] = await removalsOf(id);
    expect(r?.status).toBe('waiting');
    await leavers.skip(owner, String(r?._id), true, everywhere);
    vi.restoreAllMocks();
    pass(15 * SECOND);
    await branch.report();
    expect((await removalsOf(id))[0]).toMatchObject({ status: 'done', backupFingers: 1 });
    await putBack(branch, String(r?._id));
    expect(branch.people.has(id)).toBe(true);
  });

  it('the reports of a branch that cannot read its machine do not free the only copy', async () => {
    const [branch, id] = await offUnanswered();
    await leavers.stop(owner, { machineKeys: [KEY] }, everywhere);
    const [r] = await removalsOf(id);
    // It goes on repeating the last list it read, from before the deletion.
    const m = await ItFpMachineModel.findOne({ key: KEY }).lean().exec();
    for (let i = 0; i < 8; i += 1) {
      pass(60 * MINUTE);
      await branch.report();
      await ItFpMachineModel.updateOne(
        { key: KEY },
        { $set: { peopleHash: m?.storedPeopleHash } },
      ).exec();
    }
    await expect(leavers.deleteBackup(owner, String(r?._id), everywhere)).rejects.toThrow(
      /nobody knows yet whether it did/u,
    );
    vi.restoreAllMocks();
    await branch.report();
    expect((await removalsOf(id))[0]).toMatchObject({ status: 'done', backupFingers: 1 });
  });

  it('asked for again just as «Stop» ends them: a new removal, not an answer about the old one', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    branch.unreachable = true;
    await press([id]);
    await branch.report();
    await leavers.stop(owner, { machineKeys: [KEY] }, everywhere);
    pass(5 * SECOND);
    // The press has read the check when the report that ends the stopped one lands.
    const inside = leavers as unknown as { unstop: (id: string) => Promise<boolean> };
    const unstop = inside.unstop.bind(leavers);
    vi.spyOn(inside, 'unstop').mockImplementationOnce(async (removal) => {
      await branch.report();
      return unstop(removal);
    });
    expect((await press([id]))[0]?.outcome).toBe('queued');
    vi.restoreAllMocks();
    branch.unreachable = false;
    await untilDone(branch);
    expect(branch.people.has(id)).toBe(false);
    expect((await removalsOf(id)).map((r) => r.status)).toEqual(['cancelled', 'done']);
  });

  it('Stop reaches one whose branch server took it and never said how it ended', async () => {
    const branch = await branchWith(1);
    await press([...branch.people.keys()]);
    branch.busyFor(100_000 * MINUTE);
    await branch.report();
    branch.connectorOnline = false;
    await branch.report();
    await leavers.stop(owner, { machineKeys: [KEY] }, everywhere);
    for (let i = 0; i < 100; i += 1) {
      pass(5 * MINUTE);
      await branch.report();
    }
    expect(await onTheirWay()).toBe(0);
    expect(await ItFpCommandModel.countDocuments({})).toBe(1);
  });

  it('a run stopped just now stays on the page, however old it is', async () => {
    const branch = await branchWith(12);
    pass(10 * MINUTE);
    await press([...branch.people.keys()]);
    pass(48 * 60 * MINUTE);
    await leavers.stop(owner, { machineKeys: [KEY] }, everywhere);
    expect(await queue()).toMatchObject({ waiting: 0, stopped: 12 });
  });

  it('people skipped out of the automatic queue are not «stopped» in the run that removes them', async () => {
    const branch = await branchWith(2);
    await switchOn();
    pass(10 * MINUTE);
    await leavers.sweep(new Date());
    for (const r of await ItFpRemovalModel.find({ status: 'waiting' }).lean().exec())
      await leavers.skip(owner, String(r._id), true, everywhere);
    pass(60 * MINUTE);
    await branch.report();
    await press([...branch.people.keys()]);
    expect(await queue()).toMatchObject({ inProgress: 2, stopped: 0 });
  });
});

describe('the last few of a run, and an absence nobody saw', () => {
  /** Two people left, both passed over once already while the machine answered for the others. */
  const twoLeft = async (): Promise<FakeBranch> => {
    const branch = await branchWith(20);
    branch.live = { state: 'listening', message: null, at: new Date().toISOString() };
    const ids = [...branch.people.keys()];
    const slow = new Set(ids.slice(0, 2));
    branch.says = (c, did) => (slow.has(c.userId as string) ? timedOut(c) : did);
    await press(ids);
    for (let i = 0; i < 60 && (await count('done')) < 18; i += 1) {
      pass(5 * SECOND);
      await branch.report();
    }
    branch.says = null;
    expect(await ItFpRemovalModel.countDocuments({ status: 'waiting', misses: { $gt: 0 } })).toBe(
      2,
    );
    return branch;
  };

  it('a machine unplugged with two people left fails neither, however green its light', async () => {
    const branch = await twoLeft();
    branch.unreachable = true;
    for (let i = 0; i < 120; i += 1) {
      pass(30 * SECOND);
      await branch.report();
    }
    expect(await count('failed')).toBe(0);
    branch.unreachable = false;
    await untilDone(branch);
    expect(await count('done')).toBe(20);
  });

  it('a connector that stopped with two people left fails neither', async () => {
    const branch = await twoLeft();
    branch.connectorOnline = false;
    branch.says = (c) => timedOut(c);
    for (let i = 0; i < 120; i += 1) {
      pass(30 * SECOND);
      await branch.report();
    }
    expect(await count('failed')).toBe(0);
    branch.connectorOnline = true;
    branch.says = null;
    await untilDone(branch);
    expect(await count('done')).toBe(20);
  });

  it('a machine missing from the last report before the branch went away is not gone for that', async () => {
    const branch = await branchWith(20);
    await press([...branch.people.keys()]);
    branch.leftOut = true;
    pass(15 * SECOND);
    await branch.report();
    pass(5 * 60 * MINUTE); // the branch is off, and nobody reports anything
    await branch.report();
    pass(15 * SECOND);
    await branch.report();
    expect(await count('failed')).toBe(0);
    branch.leftOut = false;
    await untilDone(branch);
    expect(await count('done')).toBe(20);
  });

  it('put back from an earlier removal, they are held from the automatic mode all the same', async () => {
    const branch = await branchWith(1);
    const [id] = [...branch.people.keys()] as [string];
    await press([id]);
    await untilDone(branch);
    const [a] = await removalsOf(id);
    pass(MINUTE);
    await putBack(branch, String(a?._id));
    pass(MINUTE);
    await press([id]);
    await untilDone(branch);
    const [, b] = await removalsOf(id);
    pass(MINUTE);
    // The later fingerprints are deleted by hand, so the first ones are what is left.
    await leavers.deleteBackup(owner, String(b?._id), everywhere);
    await putBack(branch, String(a?._id));
    expect(branch.people.has(id)).toBe(true);
    expect((await rowOf(id))?.autoHold?.removalId).toBe(String(a?._id));
    await switchOn();
    expect(await leavers.sweep(new Date())).toMatchObject({ queued: 0 });
    const emp = await EmployeeModel.findOne({ code: id }).lean().exec();
    await leavers.onEmployeeExited({
      employeeId: String(emp?._id),
      code: id,
      exitType: 'resignation',
      effectiveDate: new Date().toISOString().slice(0, 10),
    });
    expect(await removalsOf(id)).toHaveLength(2);
  });
});
