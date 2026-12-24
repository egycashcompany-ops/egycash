// IT › Fingerprint machines › Leavers check — against a real mongo, through the branch servers'
// own reports and the real HR collections.
//
// SAMPLE DATA ONLY. Every person, code, national id and name below is invented for this file.
//
// What a unit test cannot see, and this file therefore tests:
//   - the check is rebuilt from the machines' people lists, and a leaver matched by enrolment keeps
//     the status its file holds (the projection defect: it read back «employed» and vanished)
//   - every person-side refusal, asserted on the ANSWER and on nothing being written
//   - no backup, no delete: a failed export, and an export of the wrong person
//   - the happy path seals the fingers here and the template appears in nothing readable
//   - a removal outlives its commands: an offline branch keeps it waiting, an expiry parks it
//   - the re-check at the moment of acting — rehired over a weekend, acted on on Monday
//   - restore puts the person back and the backup is still kept afterwards
//   - the switch is off by default, the grace period, the rehire cancel, the safety limit
//   - the dry run writes nothing, and «run now» stays a dry run even with dryRun off in the policy
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import {
  ItFpAgentReportSchema,
  itFpRemovalReason,
  IT_FP_LEAVER_GRACE_DAYS_DEFAULT,
  IT_FP_LEAVER_RUN_LIMIT_DEFAULT,
  RemoveItFpLeaversSchema,
  type ItFpAgentResult,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { env } from '../../src/infrastructure/config/env';
import { cryptoService } from '../../src/platform/crypto/crypto.service';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { type AuthContext, type ScopeSelector } from '../../src/shared/types';
import { itFingerprintFleetService as fleet } from '../../src/modules/it/fingerprint-fleet';
import { itFpLeaversService as leavers } from '../../src/modules/it/fingerprint-fleet';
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
import {
  AttendanceEnrollmentModel,
  type AttendanceEnrollmentDoc,
} from '../../src/modules/hr/attendance/enrollments';
import {
  AttendancePunchModel,
  type AttendancePunchDoc,
} from '../../src/modules/hr/attendance/punches';

let replset: MongoMemoryReplSet | undefined;

const resolveMongoUri = async (): Promise<string> => {
  if (process.env['MONGO_TEST_URI'] !== undefined) return process.env['MONGO_TEST_URI'];
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  return replset.getUri();
};

const SRV = '7c1d9e30-5a42-4b16-8f93-2e0b7d4c6a55';
const FAR = '31b8c4a6-9d27-4f50-a1e8-6c3f2b9d7e11';
const KEY = `${SRV}:1`;
const FAR_KEY = `${FAR}:1`;
const DEVICE = 'SAMPLE-K40-1';
const FAR_DEVICE = 'SAMPLE-K40-2';
const BRANCH = new Types.ObjectId();
const FAR_BRANCH = new Types.ObjectId();
const TEMPLATE = 'U0FNUExFLWZpbmdlci10ZW1wbGF0ZS1ub3QtYS1yZWFsLXBlcnNvbg==';

const ctxOf = (perms: Record<string, 'organization'>): AuthContext => ({
  userId: String(new Types.ObjectId()),
  sessionId: 'fp-leavers-spec',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'en',
  permissions: perms,
  permissionVersion: 1,
  isPrivileged: false,
});
const agent = ctxOf({ 'itFingerprint.agent': 'organization' });
const farAgent = ctxOf({ 'itFingerprint.agent': 'organization' });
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

/** A machine as its branch server reports it. */
const machine = (serverId: string, deviceCode: string, people: number) => ({
  key: `${serverId}:1`,
  configId: 1,
  name: `K40 - sample ${deviceCode}`,
  ip: '192.168.50.20',
  port: 4370,
  role: 'attendance' as const,
  enabled: true,
  serial: null,
  deviceCode,
  model: 'K40',
  firmware: null,
  fpVersion: 10,
  lastSeenAt: null,
  lastSync: null,
  lastScanAt: null,
  live: null,
  capacity: null,
  people,
  admins: [] as string[],
  peopleHash: 'h1',
});

const report = (serverId: string, deviceCode: string, results: ItFpAgentResult[] = [], people = 3) =>
  ItFpAgentReportSchema.parse({
    serverId,
    serverName: `Sample branch ${deviceCode}`,
    version: '1.1.0',
    connectorOnline: true,
    reportedAt: new Date().toISOString(),
    machines: [machine(serverId, deviceCode, people)],
    results,
  });

interface Person {
  id: string;
  name: string;
  admin?: boolean;
}

/** Hand the machine's own list of people to ECMS, which is the only truth about who is on it. */
const sendPeople = async (
  who: AuthContext,
  serverId: string,
  people: Person[],
  hash = 'h1',
): Promise<void> => {
  await fleet.people(who, {
    serverId,
    machineKey: `${serverId}:1`,
    peopleHash: hash,
    people: people.map((p) => ({ id: p.id, name: p.name, admin: p.admin === true })),
  });
};

interface Hr {
  code: string;
  nameAr: string;
  status?: 'active' | 'probation' | 'exited' | 'onLeave' | 'suspended';
  exitDays?: number | null;
  nationalId?: string | null;
  branchId?: Types.ObjectId;
  deleted?: boolean;
}

/**
 * The real clock, never a fixed date: the service under test reads the real one, so a pinned day
 * turns «in three days» into the past once the calendar passes it.
 */
const NOW = new Date();
const ago = (days: number): Date => new Date(NOW.getTime() - days * 86_400_000);

let seq = 0;
/** One sample employee file. Nothing here belongs to a real person. */
const mkEmployee = async (hr: Hr): Promise<Types.ObjectId> => {
  seq += 1;
  const hiredAt = ago(900);
  const exited = hr.status === 'exited';
  const exitedAt = hr.exitDays === undefined || hr.exitDays === null ? ago(120) : ago(hr.exitDays);
  const branchId = hr.branchId ?? BRANCH;
  const [doc] = await EmployeeModel.create([
    {
      employeeNumber: String(7000 + seq),
      code: hr.code,
      status: hr.status ?? 'active',
      personal: {
        fullNameAr: hr.nameAr,
        fullNameEn: null,
        searchName: hr.nameAr,
        nationality: 'Egyptian',
        nationalId: hr.nationalId ?? null,
        birthDate: new Date('1990-01-01T00:00:00.000Z'),
        contact: { primaryPhone: '01000000000', email: null },
      },
      employment: {
        jobTitleId: new Types.ObjectId(),
        departmentId: new Types.ObjectId(),
        sectionId: null,
        branchId,
        startDate: hiredAt,
        salary: null,
        employmentType: 'fullTime',
        probationMonths: 3,
      },
      officer: null,
      branchId,
      departmentId: new Types.ObjectId(),
      sectionId: null,
      userId: null,
      origin: 'recruitment',
      exit: exited
        ? { type: 'resignation', reason: null, effectiveDate: exitedAt, eligibleForRehire: true }
        : null,
      hiredAt,
      employmentPeriods: [
        { hiredAt, exitedAt: exited ? exitedAt : null, exitType: exited ? 'resignation' : null },
      ],
      ...(hr.deleted === true ? { deletedAt: ago(10), deletedBy: new Types.ObjectId() } : {}),
    },
  ]);
  return (doc as { _id: Types.ObjectId })._id;
};

/**
 * The stored fact that an id on a device IS this employee. The enrolment points at the DEVICE
 * DOCUMENT, while a punch carries the device's code as a string — two different shapes for the
 * same machine, so the fixture resolves the code the way the service does.
 */
const enrol = async (employeeId: Types.ObjectId, enrollmentNo: string, code = DEVICE) => {
  const device = await AttendanceDeviceModel.findOne({ code }).select({ _id: 1 }).lean().exec();
  // Cast: `source` is not an enrolment path, so mongoose 9's typed `create` refuses the row; it was
  // always dropped on write, and stays so.
  await AttendanceEnrollmentModel.create([
    { employeeId, deviceId: device?._id, enrollmentNo, source: 'import' },
  ] as unknown as Partial<AttendanceEnrollmentDoc>[]);
};

const punch = async (employeeId: Types.ObjectId, at: Date, deviceId = DEVICE) => {
  // Cast for the same reason: `enrollmentNo` is not a punch path.
  await AttendancePunchModel.create([
    { employeeId, deviceId, at, direction: 'unknown', source: 'device', enrollmentNo: null },
  ] as unknown as Partial<AttendancePunchDoc>[]);
};

const rowOf = async (personId: string, machineKey = KEY) => {
  const check = await leavers.check(everywhere);
  return check.rows.find((r) => r.machineKey === machineKey && r.personId === personId);
};

const exported = (commandId: string, userId: string, fingers = 1): ItFpAgentResult => ({
  commandId,
  status: 'succeeded',
  message: null,
  result: {
    payload: {
      fpVersion: 10,
      person: { userId, name: 'sample person' },
      fingers: Array.from({ length: fingers }, (_, i) => ({ fid: i, valid: 1, template: TEMPLATE })),
    },
  },
});

const failed = (commandId: string, message: string): ItFpAgentResult => ({
  commandId,
  status: 'failed',
  message,
  result: null,
});

const succeeded = (commandId: string): ItFpAgentResult => ({
  commandId,
  status: 'succeeded',
  message: null,
  result: null,
});

/** The commands waiting for a branch server, by kind. */
const commandsFor = async (removalId: string, kind: string) =>
  ItFpCommandModel.find({ removalId: new Types.ObjectId(removalId), kind }).lean().exec();

const removalOf = (id: string) => ItFpRemovalModel.findById(id).lean().exec();

/** Make a branch look offline: its last report older than the online window. */
const goesQuiet = async (serverId: string): Promise<void> => {
  const long = { $set: { lastReportAt: new Date(Date.now() - 3_600_000) } };
  await ItFpMachineModel.collection.updateOne({ key: `${serverId}:1` }, long);
  await ItFpServerModel.collection.updateOne({ serverId }, long);
};

/**
 * A command asked this long ago, and handed over then if it was handed over at all. `createdAt` is
 * immutable through mongoose under `timestamps: true`, so this writes through the driver.
 */
const askedAgo = async (commandId: unknown, ms: number): Promise<void> => {
  const _id = new Types.ObjectId(String(commandId));
  const at = new Date(Date.now() - ms);
  await ItFpCommandModel.collection.updateOne({ _id }, { $set: { createdAt: at, updatedAt: at } });
  await ItFpCommandModel.collection.updateOne({ _id, sentAt: { $ne: null } }, { $set: { sentAt: at } });
};

/** Both branch servers report, so the fleet knows their machines; then their people lists. */
const bothOnline = async (): Promise<void> => {
  await fleet.report(agent, report(SRV, DEVICE));
  await fleet.report(farAgent, report(FAR, FAR_DEVICE));
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  // Cast: `active` is not a schema path (the field is `isActive`), so mongoose 9's typed `create`
  // refuses it; it was always dropped on write, and stays so.
  await AttendanceDeviceModel.create([
    { code: DEVICE, name: 'Sample gate 1', branchId: BRANCH, active: true },
    { code: FAR_DEVICE, name: 'Sample gate 2', branchId: FAR_BRANCH, active: true },
  ] as unknown as Partial<AttendanceDeviceDoc>[]);
  await bothOnline();
  // Both machines are filed under a branch, which is what the per-branch switch acts on.
  await ItFpMachineModel.updateOne({ key: KEY }, { $set: { branchId: BRANCH } }).exec();
  await ItFpMachineModel.updateOne({ key: FAR_KEY }, { $set: { branchId: FAR_BRANCH } }).exec();
});

afterAll(async () => {
  await disconnectMongo();
  await replset?.stop();
});

beforeEach(async () => {
  await Promise.all([
    EmployeeModel.deleteMany({}).exec(),
    AttendanceEnrollmentModel.deleteMany({}).exec(),
    AttendancePunchModel.deleteMany({}).exec(),
    ItFpRemovalModel.deleteMany({}).exec(),
    ItFpCommandModel.deleteMany({}).exec(),
    ItFpLeaverPolicyModel.deleteMany({}).exec(),
    AuditLogModel.deleteMany({}).exec(),
  ]);
  await bothOnline();
});

afterEach(async () => {
  // Whatever a test left written on a removal, the page has a sentence for it in both languages.
  const said = await ItFpRemovalModel.distinct('message', { message: { $ne: null } }).exec();
  expect(said.filter((m) => itFpRemovalReason(m) === null)).toEqual([]);
});

describe('the check is rebuilt from the machines, every time', () => {
  it('matches by enrolment and keeps the status the file holds', async () => {
    // The defect this asserts: the projection the first build read had no `status`, so every
    // enrolment-matched leaver read back as «employed» and silently left the list.
    const left = await mkEmployee({ code: '1009001', nameAr: 'سامي عبد الله', status: 'exited', exitDays: 200 });
    await enrol(left, '4821');
    await sendPeople(agent, SRV, [{ id: '4821', name: 'سامي عبد الله' }]);

    const row = await rowOf('4821');
    expect(row).toMatchObject({ group: 'leaver', matchedBy: 'enrollment', blockers: [] });
    expect(row?.employee).toMatchObject({ code: '1009001', status: 'exited' });
  });

  it('names the person an id is mapped to now, not the one HR unmapped it from', async () => {
    // The enrolment read takes every state, soft-deleted rows included, keyed last-wins, and relies
    // on the order the collection gives it: the unmapped row was written first. A non-partial
    // `{ deviceId, isDeleted, … }` index would serve that read live rows first and hand the id
    // back to the person it was taken from (`ix_device_list` is partial for this reason).
    const before = await mkEmployee({ code: '1009041', nameAr: 'موظف سابق', status: 'active' });
    const now = await mkEmployee({
      code: '1009042',
      nameAr: 'موظف حالي',
      status: 'exited',
      exitDays: 200,
    });
    await enrol(before, '4841');
    await AttendanceEnrollmentModel.updateOne(
      { employeeId: before },
      { $set: { isDeleted: true, deletedAt: new Date() } },
    ).exec();
    await enrol(now, '4841');
    await sendPeople(agent, SRV, [{ id: '4841', name: 'موظف حالي' }]);

    const row = await rowOf('4841');
    expect(row).toMatchObject({ group: 'leaver', matchedBy: 'enrollment' });
    expect(row?.employee).toMatchObject({ code: '1009042' });
  });

  it('matches by the pad-to-7 code rule when no enrolment says otherwise', async () => {
    await mkEmployee({ code: '1009002', nameAr: 'هاني مرسي', status: 'exited', exitDays: 150 });
    await sendPeople(agent, SRV, [{ id: '1009002', name: 'هاني مرسي' }]);

    const row = await rowOf('1009002');
    expect(row).toMatchObject({ group: 'leaver', matchedBy: 'code' });
  });

  it('finds the file of a soft-deleted employee rather than calling the person unknown', async () => {
    await mkEmployee({ code: '1009003', nameAr: 'وليد صابر', status: 'exited', exitDays: 90, deleted: true });
    await sendPeople(agent, SRV, [{ id: '1009003', name: 'وليد صابر' }]);

    expect(await rowOf('1009003')).toMatchObject({ group: 'leaver', matchedBy: 'code' });
  });

  it('separates a recent exit from a leaver, and never puts it in select-all', async () => {
    await mkEmployee({ code: '1009004', nameAr: 'كريم فتحي', status: 'exited', exitDays: 5 });
    await sendPeople(agent, SRV, [{ id: '1009004', name: 'كريم فتحي' }]);

    const check = await leavers.check(everywhere);
    const row = check.rows.find((r) => r.personId === '1009004');
    expect(row).toMatchObject({ group: 'recentExit' });
    expect(row?.tags).toContain('leftRecently');
    expect(check.totals.recentExits).toBe(1);
    expect(check.totals.leavers).toBe(0);
  });

  it('tags an unknown id, says it is scanning now, and offers a name match', async () => {
    // A real person with no ECMS record of their own; their name leads to a file that starts the
    // same way. The guess is a lead for a human to read, never a match the machine acts on.
    await mkEmployee({ code: '1009005', nameAr: 'عامل نظافة محمود', status: 'active' });
    await sendPeople(agent, SRV, [{ id: '77231', name: 'عامل نظافة' }]);

    const row = await rowOf('77231');
    expect(row).toMatchObject({ group: 'unknown', matchedBy: null, employee: null });
    expect(row?.tags).toContain('neverScanned');
    expect(row?.tags).toContain('possibleNameMatch');
    expect(row?.nameGuesses.map((g) => g.code)).toContain('1009005');
  });

  it('tags a test entry, and still protects 99999 because the machine calls it an admin', async () => {
    await sendPeople(agent, SRV, [
      { id: '4242', name: 'TEST' },
      { id: '99999', name: 'Test Admin', admin: true },
    ]);

    const test = await rowOf('4242');
    expect(test?.tags).toContain('testEntry');
    const admin = await rowOf('99999');
    expect(admin?.tags).toContain('testEntry');
    expect(admin?.blockers).toContain('admin');
    expect(admin?.admin).toBe(true);
  });

  it('says which machines it could not look inside, instead of leaving them out silently', async () => {
    await sendPeople(agent, SRV, [{ id: '1009006', name: 'سمير لطفي' }]);
    // The far machine has reported, so it exists; nobody has ever sent its people list.
    const check = await leavers.check(everywhere);
    expect(check.skipped.find((s) => s.machineKey === FAR_KEY)).toMatchObject({
      reason: 'neverSynced',
    });
    expect(check.rows.every((r) => r.machineKey === KEY)).toBe(true);
  });

  it('reports each machine’s own read time, which is what the stale warning reads', async () => {
    await sendPeople(agent, SRV, [{ id: '1009007', name: 'عادل حسين' }]);
    const check = await leavers.check(everywhere);
    const m = check.machines.find((x) => x.machineKey === KEY);
    expect(m?.peopleAt).not.toBeNull();
    expect(m?.stale).toBe(false);
    expect(new Date(check.checkedAt).getTime()).toBeGreaterThan(0);
  });
});

describe('what can never be ticked, and why each row says so', () => {
  it('refuses a machine admin', async () => {
    const e = await mkEmployee({ code: '1009010', nameAr: 'فؤاد رمزي', status: 'exited', exitDays: 300 });
    await enrol(e, '1009010');
    await sendPeople(agent, SRV, [{ id: '1009010', name: 'فؤاد رمزي', admin: true }]);

    expect((await rowOf('1009010'))?.blockers).toContain('admin');
  });

  it('refuses anyone who scanned inside the quiet window', async () => {
    const e = await mkEmployee({ code: '1009011', nameAr: 'شريف جمال', status: 'exited', exitDays: 60 });
    await enrol(e, '1009011');
    await punch(e, ago(3));
    await sendPeople(agent, SRV, [{ id: '1009011', name: 'شريف جمال' }]);

    const row = await rowOf('1009011');
    expect(row?.blockers).toContain('recentScan');
    // «Scanned after the exit date» is the tag that makes this readable: the exit may be the thing
    // that is wrong, not the person. `scanningNow` is deliberately an unknowns-only tag — the
    // owner's card counts unknown ids that are scanning, and a leaver's recent scan is already a
    // blocker in its own right.
    expect(row?.tags).toContain('scannedAfterExit');
    expect(row?.tags).not.toContain('scanningNow');
  });

  it('does not list somebody whose file says they work here, in any of the four live statuses', async () => {
    // Not listed-and-blocked: NOT LISTED. A current employee on a fingerprint machine is where
    // they belong, and putting them on the page as a row with a reason would teach the owner to
    // read past reasons. `employedNow` exists for the other direction — a row that was a leaver
    // when the page drew it and is not one by the time the button is pressed.
    for (const status of ['active', 'probation', 'onLeave', 'suspended'] as const) {
      await EmployeeModel.deleteMany({}).exec();
      await AttendanceEnrollmentModel.deleteMany({}).exec();
      const e = await mkEmployee({ code: '1009012', nameAr: 'مجدي راشد', status });
      await enrol(e, '1009012');
      await sendPeople(agent, SRV, [{ id: '1009012', name: 'مجدي راشد' }]);

      expect(await rowOf('1009012'), status).toBeUndefined();
    }
  });

  it('does not list a leaver whose national id holds another record that has not ended', async () => {
    // A rehire under a new code, which is how a rehire actually arrives: the old file stays
    // `exited` for good, so only the national id tells you the person is back at work.
    const nid = '29001011200001';
    const old = await mkEmployee({
      code: '1009013',
      nameAr: 'إيهاب نصر',
      status: 'exited',
      exitDays: 40,
      nationalId: nid,
    });
    await mkEmployee({ code: '1009014', nameAr: 'إيهاب نصر', status: 'probation', nationalId: nid });
    await enrol(old, '1009013');
    await sendPeople(agent, SRV, [{ id: '1009013', name: 'إيهاب نصر' }]);

    expect(await rowOf('1009013')).toBeUndefined();
  });

  it('counts only unblocked leavers as what select-all would queue', async () => {
    const clean = await mkEmployee({ code: '1009015', nameAr: 'طارق سليم', status: 'exited', exitDays: 70 });
    const noisy = await mkEmployee({ code: '1009016', nameAr: 'باسم زكي', status: 'exited', exitDays: 70 });
    await enrol(clean, '1009015');
    await enrol(noisy, '1009016');
    await punch(noisy, ago(2));
    await mkEmployee({ code: '1009017', nameAr: 'منير وجيه', status: 'exited', exitDays: 4 });
    await sendPeople(agent, SRV, [
      { id: '1009015', name: 'طارق سليم' },
      { id: '1009016', name: 'باسم زكي' },
      { id: '1009017', name: 'منير وجيه' },
      { id: '55512', name: 'لا يعرفه أحد' },
    ]);

    const check = await leavers.check(everywhere);
    expect(check.totals).toMatchObject({ leavers: 2, recentExits: 1, unknown: 1, ready: 1 });
  });
});

describe('removing by hand: the server checks again before it writes anything', () => {
  /** A clean leaver on the near machine, ready to be removed. */
  const aLeaver = async (code = '1009020', name = 'رفعت أنور'): Promise<Types.ObjectId> => {
    const e = await mkEmployee({ code, nameAr: name, status: 'exited', exitDays: 80 });
    await enrol(e, code);
    await sendPeople(agent, SRV, [{ id: code, name }]);
    return e;
  };

  const press = async (userId: string, extra: Record<string, unknown> = {}) =>
    leavers.remove(
      owner,
      { items: [{ machineKey: KEY, userId }], confirmCount: 1, queueOffline: true, confirmUnknown: false, ...extra },
      everywhere,
    );

  it('refuses a machine admin, and writes nothing', async () => {
    const code = '1009021';
    const e = await mkEmployee({ code, nameAr: 'نبيل راغب', status: 'exited', exitDays: 80 });
    await enrol(e, code);
    await sendPeople(agent, SRV, [{ id: code, name: 'نبيل راغب', admin: true }]);

    const [out] = await press(code);
    expect(out).toMatchObject({ outcome: 'refused', blocker: 'admin' });
    expect(out?.reason).toMatch(/admin/iu);
    expect(await ItFpRemovalModel.countDocuments({})).toBe(0);
    expect(await ItFpCommandModel.countDocuments({ kind: 'export_person' })).toBe(0);
  });

  it('refuses somebody who scanned inside the quiet window', async () => {
    const code = '1009022';
    const e = await mkEmployee({ code, nameAr: 'سعد توفيق', status: 'exited', exitDays: 80 });
    await enrol(e, code);
    await punch(e, ago(1));
    await sendPeople(agent, SRV, [{ id: code, name: 'سعد توفيق' }]);

    const [out] = await press(code);
    expect(out).toMatchObject({ outcome: 'refused', blocker: 'recentScan' });
    expect(await ItFpRemovalModel.countDocuments({})).toBe(0);
  });

  it('refuses a rehire that happened between the check and the press', async () => {
    const nid = '29001011200001';
    const e = await mkEmployee({
      code: '1009023',
      nameAr: 'حسن مختار',
      status: 'exited',
      exitDays: 50,
      nationalId: nid,
    });
    await enrol(e, '1009023');
    await sendPeople(agent, SRV, [{ id: '1009023', name: 'حسن مختار' }]);
    expect(await rowOf('1009023')).toBeDefined(); // a leaver, listed and tickable
    // …and now the same person is taken on again under a new code, as a real rehire arrives.
    await mkEmployee({ code: '1009024', nameAr: 'حسن مختار', status: 'probation', nationalId: nid });

    const [out] = await press('1009023');
    // Refused because the re-scan no longer lists the row at all: a person with a live record is
    // not a leaver, so there is nothing to tick. `liveRecord` is the reason recorded when the
    // rehire lands on a removal already queued — the offline-branch test below.
    expect(out).toMatchObject({ outcome: 'refused', removal: null });
    expect(out?.reason).toMatch(/not on the check any more/iu);
    expect(await ItFpRemovalModel.countDocuments({})).toBe(0);
  });

  it('refuses somebody the machine no longer holds', async () => {
    const code = '1009025';
    const e = await mkEmployee({ code, nameAr: 'يسري داود', status: 'exited', exitDays: 80 });
    await enrol(e, code);
    await sendPeople(agent, SRV, [{ id: code, name: 'يسري داود' }]);
    // Somebody removed them at the terminal between the check and the press.
    await sendPeople(agent, SRV, [{ id: '1009026', name: 'شخص آخر' }], 'h2');

    const [out] = await press(code);
    expect(out).toMatchObject({ outcome: 'refused' });
    expect(out?.reason).toMatch(/not on the check any more/iu);
    expect(await ItFpRemovalModel.countDocuments({})).toBe(0);
  });

  it('refuses an unknown person unless the extra confirmation is given', async () => {
    await sendPeople(agent, SRV, [{ id: '66120', name: 'بدون سجل' }]);

    const [no] = await press('66120');
    expect(no).toMatchObject({ outcome: 'refused' });
    expect(await ItFpRemovalModel.countDocuments({})).toBe(0);

    const [yes] = await press('66120', { confirmUnknown: true });
    expect(yes).toMatchObject({ outcome: 'queued' });
  });

  it('asks the machine for the fingerprints FIRST, and deletes nobody until they are kept', async () => {
    await aLeaver();
    const [out] = await press('1009020');
    expect(out).toMatchObject({ outcome: 'queued' });
    const id = String(out?.removal?.id);

    // One command, and it is the export. Nothing has been asked to delete anybody.
    expect(await commandsFor(id, 'export_person')).toHaveLength(1);
    expect(await commandsFor(id, 'delete_person')).toHaveLength(0);
    expect(await removalOf(id)).toMatchObject({ status: 'backingUp', backup: null, backupAt: null });
  });

  it('does not delete when the export fails, and says so', async () => {
    await aLeaver();
    const [out] = await press('1009020');
    const id = String(out?.removal?.id);
    const [cmd] = await commandsFor(id, 'export_person');

    await fleet.report(agent, report(SRV, DEVICE, [failed(String(cmd?._id), 'device refused')]));

    expect(await removalOf(id)).toMatchObject({ status: 'failed', backup: null, backupAt: null });
    expect(await commandsFor(id, 'delete_person')).toHaveLength(0);
  });

  it('does not delete when the machine sends somebody else’s fingerprints', async () => {
    await aLeaver();
    const [out] = await press('1009020');
    const id = String(out?.removal?.id);
    const [cmd] = await commandsFor(id, 'export_person');

    await fleet.report(agent, report(SRV, DEVICE, [exported(String(cmd?._id), '7777')]));

    const r = await removalOf(id);
    expect(r).toMatchObject({ status: 'failed', backup: null, backupAt: null });
    expect(r?.message).toMatch(/different person/iu);
    expect(await commandsFor(id, 'delete_person')).toHaveLength(0);
  });

  it('does not delete when the fingerprints cannot be sealed, and the report still answers', async () => {
    await aLeaver();
    const [out] = await press('1009020');
    const id = String(out?.removal?.id);
    const [cmd] = await commandsFor(id, 'export_person');

    const settings = env as unknown as { PLATFORM_ENCRYPTION_ACTIVE_KEY: string };
    const active = settings.PLATFORM_ENCRYPTION_ACTIVE_KEY;
    try {
      settings.PLATFORM_ENCRYPTION_ACTIVE_KEY = 'no-such-key';
      cryptoService.resetKeyRing();
      const answer = await fleet.report(agent, report(SRV, DEVICE, [exported(String(cmd?._id), '1009020')]));
      expect(answer).toHaveProperty('commands');
    } finally {
      settings.PLATFORM_ENCRYPTION_ACTIVE_KEY = active;
      cryptoService.resetKeyRing();
    }

    expect(await removalOf(id)).toMatchObject({ status: 'failed', backup: null, backupAt: null });
    expect(await commandsFor(id, 'delete_person')).toHaveLength(0);
  });

  it('keeps the fingerprints sealed here, then deletes the person, and never deletes a punch', async () => {
    const e = await aLeaver();
    await punch(e, ago(200)); // an old punch: evidence, and it must survive the removal
    const before = await AttendancePunchModel.countDocuments({ employeeId: e }).exec();

    const [out] = await press('1009020');
    const id = String(out?.removal?.id);
    const [exportCmd] = await commandsFor(id, 'export_person');
    await fleet.report(agent, report(SRV, DEVICE, [exported(String(exportCmd?._id), '1009020', 2)]));

    const kept = await removalOf(id);
    expect(kept).toMatchObject({ status: 'commanded', backupFingers: 2 });
    expect(kept?.backupAt).not.toBeNull();
    expect(kept?.backup).not.toBeNull();
    // The template is sealed: it is in nothing a reader can read.
    expect(JSON.stringify(kept?.backup)).not.toContain(TEMPLATE);
    const cmdRows = await ItFpCommandModel.find({ removalId: new Types.ObjectId(id) }).lean().exec();
    expect(JSON.stringify(cmdRows)).not.toContain(TEMPLATE);
    const rowDto = await rowOf('1009020');
    expect(JSON.stringify(rowDto)).not.toContain(TEMPLATE);

    // Only now is the machine asked to delete the person.
    const [del] = await commandsFor(id, 'delete_person');
    expect(del).toBeDefined();
    await fleet.report(agent, report(SRV, DEVICE, [succeeded(String(del?._id))]));
    const done = await removalOf(id);
    expect(done).toMatchObject({ status: 'done', backupFingers: 2 });
    // «Keep backups forever, no expiry»: the removal is finished and the fingerprints are still here.
    expect(done?.backup).not.toBeNull();

    expect(await AttendancePunchModel.countDocuments({ employeeId: e }).exec()).toBe(before);
    expect(await EmployeeModel.countDocuments({ _id: e }).exec()).toBe(1);
  });

  it('needs the typed count to agree with what was ticked, before the request is even read', async () => {
    // The gate is on the request, not inside the service: a body whose typed number disagrees with
    // the people ticked never reaches a machine at all.
    const wrong = RemoveItFpLeaversSchema.safeParse({
      items: [{ machineKey: KEY, userId: '1009020' }],
      confirmCount: 4,
    });
    expect(wrong.success).toBe(false);
    if (!wrong.success) {
      expect(wrong.error.issues[0]?.path).toEqual(['confirmCount']);
    }
    const right = RemoveItFpLeaversSchema.safeParse({
      items: [{ machineKey: KEY, userId: '1009020' }],
      confirmCount: 1,
    });
    expect(right.success).toBe(true);
  });
});

describe('a removal outlives its commands', () => {
  /** A leaver on the FAR machine, whose branch server we can let go quiet. */
  const farLeaver = async (code = '1009030', name = 'عصام بدوي'): Promise<Types.ObjectId> => {
    const e = await mkEmployee({ code, nameAr: name, status: 'exited', exitDays: 95, branchId: FAR_BRANCH });
    await enrol(e, code, FAR_DEVICE);
    await sendPeople(farAgent, FAR, [{ id: code, name }]);
    return e;
  };

  const pressFar = async (userId: string, queueOffline = true) =>
    leavers.remove(
      owner,
      { items: [{ machineKey: FAR_KEY, userId }], confirmCount: 1, queueOffline, confirmUnknown: false },
      everywhere,
    );

  it('keeps waiting while the branch is offline, and asks the machine when it reports again', async () => {
    await farLeaver();
    await goesQuiet(FAR);

    const [out] = await pressFar('1009030');
    expect(out).toMatchObject({ outcome: 'queued' });
    const id = String(out?.removal?.id);
    expect(await removalOf(id)).toMatchObject({ status: 'waiting' });
    expect(await commandsFor(id, 'export_person')).toHaveLength(0);

    // The branch comes back, and the removal it never heard about is acted on now.
    await fleet.report(farAgent, report(FAR, FAR_DEVICE));
    expect(await removalOf(id)).toMatchObject({ status: 'backingUp' });
    expect(await commandsFor(id, 'export_person')).toHaveLength(1);
  });

  it('refuses the offline rows instead when the press was meant for right now', async () => {
    await farLeaver();
    await goesQuiet(FAR);

    const [out] = await pressFar('1009030', false);
    expect(out).toMatchObject({ outcome: 'refused', removal: null });
    expect(out?.reason).toMatch(/offline/iu);
    expect(await ItFpRemovalModel.countDocuments({})).toBe(0);
  });

  it('checks the rules again at the moment of acting, not only at the press', async () => {
    // The case the owner hit for real: queued while the branch is down, the person is taken on
    // again before it comes back, and nobody looks at the row in between.
    const nid = '29001011200001';
    const e = await mkEmployee({
      code: '1009031',
      nameAr: 'أيمن سرور',
      status: 'exited',
      exitDays: 60,
      nationalId: nid,
      branchId: FAR_BRANCH,
    });
    await enrol(e, '1009031', FAR_DEVICE);
    await sendPeople(farAgent, FAR, [{ id: '1009031', name: 'أيمن سرور' }]);
    await goesQuiet(FAR);

    const [out] = await pressFar('1009031');
    const id = String(out?.removal?.id);
    expect(await removalOf(id)).toMatchObject({ status: 'waiting' });

    // Rehired over the weekend, under a new code, as it really happens.
    await mkEmployee({ code: '1009032', nameAr: 'أيمن سرور', status: 'probation', nationalId: nid });

    await fleet.report(farAgent, report(FAR, FAR_DEVICE));
    const r = await removalOf(id);
    // Cancelled rather than failed: nothing broke, the rules said no — and a failed row would
    // offer «Try again» beside a person who is back at work.
    expect(r).toMatchObject({ status: 'cancelled' });
    expect(r?.message).toMatch(/not ended|rehired|moved/iu);
    expect(await commandsFor(id, 'export_person')).toHaveLength(0);
    expect(await commandsFor(id, 'delete_person')).toHaveLength(0);
  });

  it('puts a removal back in the queue when the branch never confirmed its command', async () => {
    await farLeaver();
    const [out] = await pressFar('1009030');
    const id = String(out?.removal?.id);
    await fleet.report(farAgent, report(FAR, FAR_DEVICE)); // handed over
    const [cmd] = await commandsFor(id, 'export_person');
    expect(cmd?.status).toBe('sent');

    await askedAgo(cmd?._id, 60 * 60_000);
    await fleet.expire();

    const r = await removalOf(id);
    expect(r?.status).toBe('waiting');
    expect(r?.attempts).toBeGreaterThan(0);
  });

  it('counts from when its command was handed over, not from when it was made', async () => {
    await farLeaver();
    const [out] = await pressFar('1009030');
    const id = String(out?.removal?.id);
    const [cmd] = await commandsFor(id, 'export_person');
    await askedAgo(cmd?._id, 60_000);
    await fleet.report(farAgent, report(FAR, FAR_DEVICE)); // handed over now
    await ItFpCommandModel.collection.updateOne(
      { _id: new Types.ObjectId(String(cmd?._id)) },
      { $set: { createdAt: new Date(Date.now() - 60 * 60_000) } },
    );
    await fleet.expire();
    expect(await removalOf(id)).toMatchObject({ status: 'backingUp', attempts: 0 });
  });

  it('takes back a command its branch went quiet before, and counts nothing for it', async () => {
    await farLeaver();
    const [out] = await pressFar('1009030');
    const id = String(out?.removal?.id);
    const [cmd] = await commandsFor(id, 'export_person');
    expect(cmd?.status).toBe('waiting');
    await askedAgo(cmd?._id, 16 * 60_000);
    await fleet.expire();
    expect(await removalOf(id)).toMatchObject({ status: 'waiting', attempts: 0, startedAt: null });
    // Back: every rule is read again, and it is asked for again.
    await fleet.report(farAgent, report(FAR, FAR_DEVICE));
    expect(await removalOf(id)).toMatchObject({ status: 'backingUp' });
    expect((await commandsFor(id, 'export_person')).map((c) => c.status).sort()).toEqual(['cancelled', 'sent']);
  });

  it('waits again when its machine is taken off the dashboard, and is made again if that comes back', async () => {
    await farLeaver();
    const [out] = await pressFar('1009030');
    const id = String(out?.removal?.id);
    await fleet.report(farAgent, report(FAR, FAR_DEVICE)); // handed over
    expect(await removalOf(id)).toMatchObject({ status: 'backingUp' });

    await goesQuiet(FAR);
    await fleet.forgetMachine(owner, FAR_KEY, everywhere);
    const [cancelled] = await commandsFor(id, 'export_person');
    expect(cancelled?.status).toBe('cancelled');
    expect(await removalOf(id)).toMatchObject({ status: 'waiting', attempts: 1 });

    // Its branch server reports the machine again: the fingerprints are asked for again.
    await fleet.report(farAgent, report(FAR, FAR_DEVICE));
    expect(await removalOf(id)).toMatchObject({ status: 'backingUp' });
    const exports = await commandsFor(id, 'export_person');
    expect(exports.map((c) => c.status).sort()).toEqual(['cancelled', 'sent']);
  });

  it('keeps the fingerprints it had read when the machine goes before the deletion is done', async () => {
    await farLeaver();
    const [out] = await pressFar('1009030');
    const id = String(out?.removal?.id);
    const [exp] = await commandsFor(id, 'export_person');
    await fleet.report(
      farAgent,
      report(FAR, FAR_DEVICE, [exported(String(exp?._id), '1009030', 2)]),
    );
    expect(await removalOf(id)).toMatchObject({ status: 'commanded', backupFingers: 2 });

    await goesQuiet(FAR);
    await fleet.forgetMachine(owner, FAR_KEY, everywhere);
    expect(await removalOf(id)).toMatchObject({ status: 'waiting', backupFingers: 2 });

    // Only the deletion is made again: what was read off the machine is still held.
    await fleet.report(farAgent, report(FAR, FAR_DEVICE));
    expect(await removalOf(id)).toMatchObject({ status: 'commanded' });
    expect(await commandsFor(id, 'export_person')).toHaveLength(1);
    expect(await commandsFor(id, 'delete_person')).toHaveLength(2);
  });

  it('fails when the branch server comes back without the machine that was taken off', async () => {
    await farLeaver();
    const [out] = await pressFar('1009030');
    const id = String(out?.removal?.id);
    await goesQuiet(FAR);
    await fleet.forgetMachine(owner, FAR_KEY, everywhere);

    await fleet.report(farAgent, { ...report(FAR, FAR_DEVICE), machines: [] });
    const r = await removalOf(id);
    expect(r).toMatchObject({ status: 'failed' });
    expect(r?.message).toMatch(/no longer reported/u);
  });

  it('the sweep releases one whose command ended long ago without telling it, and no other', async () => {
    const e = await mkEmployee({ code: '1009033', nameAr: 'رامي فؤاد', status: 'exited', exitDays: 95 });
    await enrol(e, '1009033');
    await sendPeople(agent, SRV, [{ id: '1009033', name: 'رامي فؤاد' }]);
    await farLeaver();
    const [lost] = await pressFar('1009030');
    const [open] = await leavers.remove(
      owner,
      { items: [{ machineKey: KEY, userId: '1009033' }], confirmCount: 1, queueOffline: true, confirmUnknown: false },
      everywhere,
    );
    const lostId = String(lost?.removal?.id);
    const openId = String(open?.removal?.id);
    const [cmd] = await commandsFor(lostId, 'export_person');
    const ended = (at: Date) =>
      ItFpCommandModel.updateOne(
        { _id: String(cmd?._id) },
        { $set: { status: 'cancelled', finishedAt: at } },
      ).exec();

    // Ended this moment: whoever ended it is still telling the removal.
    await ended(new Date());
    await fleet.expire();
    expect(await removalOf(lostId)).toMatchObject({ status: 'backingUp', attempts: 0 });

    await ended(new Date(Date.now() - 3_600_000));
    await fleet.expire();
    expect(await removalOf(lostId)).toMatchObject({ status: 'waiting', attempts: 1 });
    expect(await removalOf(openId)).toMatchObject({ status: 'backingUp', attempts: 0 });
  });

  it.each([
    ['succeeded', null, 'done', /Removed from the machine/u],
    ['failed', 'The machine refused', 'failed', /The machine refused/u],
  ] as const)(
    'the sweep gives a removal the outcome «%s» its deletion ended with and never told it',
    async (status, message, becomes, says) => {
      await farLeaver();
      const [out] = await pressFar('1009030');
      const id = String(out?.removal?.id);
      const [exp] = await commandsFor(id, 'export_person');
      await fleet.report(
        farAgent,
        report(FAR, FAR_DEVICE, [exported(String(exp?._id), '1009030')]),
      );
      // The process stopped here: the command says how it ended, the removal does not.
      const [del] = await commandsFor(id, 'delete_person');
      await ItFpCommandModel.updateOne(
        { _id: String(del?._id) },
        { $set: { status, message, finishedAt: new Date(Date.now() - 3_600_000) } },
      ).exec();
      expect(await removalOf(id)).toMatchObject({ status: 'commanded' });

      await fleet.expire();
      const r = await removalOf(id);
      expect(r).toMatchObject({ status: becomes, backupFingers: 1 });
      expect(r?.message).toMatch(says);
    },
  );

  it('the sweep asks for the fingerprints again when they arrived and were never kept', async () => {
    await farLeaver();
    const [out] = await pressFar('1009030');
    const id = String(out?.removal?.id);
    const [exp] = await commandsFor(id, 'export_person');
    await ItFpCommandModel.updateOne(
      { _id: String(exp?._id) },
      { $set: { status: 'succeeded', finishedAt: new Date(Date.now() - 3_600_000) } },
    ).exec();
    await fleet.expire();
    expect(await removalOf(id)).toMatchObject({ status: 'waiting', backup: null });
    await fleet.report(farAgent, report(FAR, FAR_DEVICE));
    expect(await commandsFor(id, 'export_person')).toHaveLength(2);
    expect(await commandsFor(id, 'delete_person')).toHaveLength(0);
  });

  it('an older command that is lost does not move a removal waiting on a newer one', async () => {
    await farLeaver();
    const [out] = await pressFar('1009030');
    const id = String(out?.removal?.id);
    const [first] = await commandsFor(id, 'export_person');
    await fleet.report(farAgent, report(FAR, FAR_DEVICE)); // handed over
    await askedAgo(first?._id, 16 * 60_000);
    await fleet.expire();
    await fleet.report(farAgent, report(FAR, FAR_DEVICE));
    const again = await removalOf(id);
    expect(again).toMatchObject({ status: 'backingUp', attempts: 1 });
    expect(String(again?.exportCommandId)).not.toBe(String(first?._id));

    await ItFpCommandModel.updateOne(
      { _id: String(first?._id) },
      { $set: { status: 'sent' } },
    ).exec();
    await fleet.expire();
    expect(await removalOf(id)).toMatchObject({ status: 'backingUp', attempts: 1 });
  });

  describe('when the id belongs to somebody else by the time the removal is carried out', () => {
    /** A removal asked while the branch is offline, so it waits. */
    const askOffline = async (personId: string, confirmUnknown: boolean): Promise<string> => {
      await sendPeople(farAgent, FAR, [{ id: personId, name: 'صاحب الرقم' }]);
      await goesQuiet(FAR);
      const [out] = await leavers.remove(
        owner,
        {
          items: [{ machineKey: FAR_KEY, userId: personId }],
          confirmCount: 1,
          queueOffline: true,
          confirmUnknown,
        },
        everywhere,
      );
      expect(out).toMatchObject({ outcome: 'queued' });
      return String(out?.removal?.id);
    };
    /** Its branch server is back: nothing is asked of the machine, and the row says whose id it is. */
    const expectCancelled = async (id: string, nowBelongsTo: string): Promise<void> => {
      await fleet.report(farAgent, report(FAR, FAR_DEVICE));
      const r = await removalOf(id);
      expect(r).toMatchObject({ status: 'cancelled' });
      expect(r?.message).toContain(`now belongs to ${nowBelongsTo}`);
      expect(await commandsFor(id, 'export_person')).toHaveLength(0);
      expect(await commandsFor(id, 'delete_person')).toHaveLength(0);
    };
    /** HR takes a wrong link off, as its service does: the row stays, soft-deleted. */
    const unlink = async (employeeId: Types.ObjectId): Promise<void> => {
      await AttendanceEnrollmentModel.updateOne(
        { employeeId },
        { $set: { isDeleted: true } },
      ).exec();
    };

    it.each([
      ['an employee, by the code rule', '1009034', 'active', false],
      ['an employee, by an enrolment on that machine', '4830', 'active', true],
      ['somebody who left, by the code rule', '1009034', 'exited', false],
    ] as const)('an unknown id that is now %s', async (_whose, personId, status, enrolled) => {
      const id = await askOffline(personId, true);
      const e = await mkEmployee({ code: '1009034', nameAr: 'حسام لطفي', status });
      if (enrolled) await enrol(e, personId, FAR_DEVICE);
      await expectCancelled(id, '1009034');
    });

    it('an unknown id HR linked to the wrong person first, then to the right one', async () => {
      const id = await askOffline('4830', true);
      const wrong = await mkEmployee({ code: '1009035', nameAr: 'موظف سابق', status: 'exited' });
      await enrol(wrong, '4830', FAR_DEVICE);
      await unlink(wrong);
      const right = await mkEmployee({ code: '1009036', nameAr: 'موظف حالي', status: 'active' });
      await enrol(right, '4830', FAR_DEVICE);
      await expectCancelled(id, '1009036');
    });

    it('a leaver’s id HR has since linked to somebody who works here', async () => {
      const left = await mkEmployee({ code: '1009037', nameAr: 'موظف سابق', status: 'exited' });
      await enrol(left, '4831', FAR_DEVICE);
      const id = await askOffline('4831', false);
      expect(await removalOf(id)).toMatchObject({ employeeCode: '1009037' });
      await unlink(left);
      const right = await mkEmployee({ code: '1009038', nameAr: 'موظف حالي', status: 'active' });
      await enrol(right, '4831', FAR_DEVICE);
      await expectCancelled(id, '1009038');
    });

    it.each([
      ['an unknown id nobody has claimed', false],
      ['a leaver’s id whose link was only taken off', true],
    ])('goes on for %s', async (_whose, known) => {
      let left: Types.ObjectId | null = null;
      if (known) {
        left = await mkEmployee({ code: '1009037', nameAr: 'موظف سابق', status: 'exited' });
        await enrol(left, '4831', FAR_DEVICE);
      }
      const id = await askOffline('4831', !known);
      if (left !== null) await unlink(left);
      await fleet.report(farAgent, report(FAR, FAR_DEVICE));
      expect(await removalOf(id)).toMatchObject({ status: 'backingUp' });
    });
  });
});

describe('putting somebody back, and the fingerprints we keep for it', () => {
  /** A finished removal, with the person's fingerprints kept. */
  const removed = async (code = '1009040', name = 'جلال عثمان'): Promise<string> => {
    const e = await mkEmployee({ code, nameAr: name, status: 'exited', exitDays: 100 });
    await enrol(e, code);
    await sendPeople(agent, SRV, [{ id: code, name }]);
    const [out] = await leavers.remove(
      owner,
      { items: [{ machineKey: KEY, userId: code }], confirmCount: 1, queueOffline: true, confirmUnknown: false },
      everywhere,
    );
    const id = String(out?.removal?.id);
    const [exp] = await commandsFor(id, 'export_person');
    await fleet.report(agent, report(SRV, DEVICE, [exported(String(exp?._id), code, 3)]));
    const [del] = await commandsFor(id, 'delete_person');
    await fleet.report(agent, report(SRV, DEVICE, [succeeded(String(del?._id))]));
    await sendPeople(agent, SRV, [], 'h-empty'); // the machine no longer holds them
    return id;
  };

  it('hands the kept fingerprints to the machine, and keeps them afterwards', async () => {
    const id = await removed();
    await leavers.restore(owner, id, everywhere);

    const [imp] = await commandsFor(id, 'import_person');
    expect(imp).toBeDefined();
    // The branch server is the only reader of the template, and only through its own command.
    const handed = await fleet.report(agent, report(SRV, DEVICE));
    const cmd = handed.commands.find((c) => c.kind === 'import_person');
    expect(cmd?.payload).toMatchObject({ person: { userId: '1009040' } });
    expect(JSON.stringify(cmd?.payload)).toContain(TEMPLATE);

    await fleet.report(agent, report(SRV, DEVICE, [succeeded(String(imp?._id))]));
    const r = await removalOf(id);
    expect(r?.restoredAt).not.toBeNull();
    expect(r?.backup).not.toBeNull(); // kept, not consumed
  });

  /** The restore's own command, just asked. */
  const askRestore = async (id: string) => {
    await leavers.restore(owner, id, everywhere);
    const asked = (await removalOf(id))?.restoreCommandId;
    expect(asked).not.toBeNull();
    return String(asked);
  };
  /** Not put back, not being put back, and the fingerprints still here: it can be asked again. */
  const expectAskable = async (id: string): Promise<void> => {
    const r = await removalOf(id);
    expect(r).toMatchObject({ status: 'done', restoreCommandId: null, restoredAt: null });
    expect(r?.backup).not.toBeNull();
    expect(r?.message).toMatch(/ask again/iu);
  };

  it.each([
    ['nobody picked up', null, 16 * 60_000],
    ['the branch server took and never finished', 'running' as const, 121 * 60_000],
  ])('a restore %s can be asked again', async (_what, word, age) => {
    const id = await removed();
    const first = await askRestore(id);
    if (word !== null) {
      await fleet.report(
        agent,
        report(SRV, DEVICE, [{ commandId: first, status: word, message: null }]),
      );
    }
    await expect(leavers.restore(owner, id, everywhere)).rejects.toThrow(/already being put back/u);

    await askedAgo(first, age);
    await fleet.expire();
    await expectAskable(id);
    const audit = await AuditLogModel.find({ 'entityRef.entityId': id, action: 'restore' })
      .lean()
      .exec();
    expect(audit.flatMap((a) => a.changes).filter((c) => c.field === 'restored')).toEqual([
      expect.objectContaining({ new: 'not confirmed' }),
    ]);

    const second = await askRestore(id);
    expect(second).not.toBe(first);
    await fleet.report(agent, report(SRV, DEVICE, [succeeded(second)]));
    expect((await removalOf(id))?.restoredAt).not.toBeNull();
  });

  it('a restore can be asked again after its machine was taken off the dashboard and came back', async () => {
    const id = await removed();
    await askRestore(id);
    await goesQuiet(SRV);
    await fleet.forgetMachine(owner, KEY, everywhere);
    await expectAskable(id);

    await fleet.report(agent, report(SRV, DEVICE));
    await askRestore(id);
  });

  it('the sweep releases a restore whose command ended long ago without telling it', async () => {
    const id = await removed();
    const first = await askRestore(id);
    await ItFpCommandModel.updateOne(
      { _id: first },
      { $set: { status: 'expired', finishedAt: new Date(Date.now() - 3_600_000) } },
    ).exec();
    await fleet.expire();
    await expectAskable(id);
  });

  it('the sweep records a restore that went through and never said so', async () => {
    const id = await removed();
    const first = await askRestore(id);
    const at = new Date(Date.now() - 3_600_000);
    await ItFpCommandModel.updateOne(
      { _id: first },
      { $set: { status: 'succeeded', finishedAt: at } },
    ).exec();
    await fleet.expire();
    const r = await removalOf(id);
    expect(r?.restoredAt).toEqual(at);
    expect(r?.message).toMatch(/Put back on the machine/u);
  });

  it('a lost restore whose fingerprints were deleted meanwhile does not offer another', async () => {
    const id = await removed();
    const first = await askRestore(id);
    await leavers.deleteBackup(owner, id, everywhere);
    await askedAgo(first, 16 * 60_000);
    await fleet.expire();
    const r = await removalOf(id);
    expect(r).toMatchObject({ status: 'done', restoreCommandId: null, restoredAt: null });
    expect(r?.message).toMatch(/can no longer be put back/u);
  });

  it('a restore that failed unheard, its fingerprints deleted since, keeps saying they are gone', async () => {
    const id = await removed();
    const first = await askRestore(id);
    await leavers.deleteBackup(owner, id, everywhere);
    await ItFpCommandModel.updateOne(
      { _id: first },
      {
        $set: {
          status: 'failed',
          message: 'Could not reach the machine',
          finishedAt: new Date(Date.now() - 3_600_000),
        },
      },
    ).exec();
    await fleet.expire();
    const r = await removalOf(id);
    expect(r).toMatchObject({ status: 'done', restoreCommandId: null, restoredAt: null });
    expect(r?.message).toMatch(/can no longer be put back/u);
  });

  it('a restore whose fingerprints were deleted before it was picked up ends there', async () => {
    const id = await removed();
    const first = await askRestore(id);
    await leavers.deleteBackup(owner, id, everywhere);
    const handed = await fleet.report(agent, report(SRV, DEVICE));
    expect(handed.commands.some((c) => c.id === first)).toBe(false);
    const r = await removalOf(id);
    expect(r).toMatchObject({ status: 'done', restoreCommandId: null, restoredAt: null });
    expect(r?.message).toMatch(/can no longer be put back/u);
  });

  it('an older restore that is lost does not take back the one asked after it', async () => {
    const id = await removed();
    const first = await askRestore(id);
    // The first one's outcome is a failure, so a second is asked; the first is then lost again.
    await fleet.report(agent, report(SRV, DEVICE, [failed(first, 'Could not reach the machine')]));
    const second = await askRestore(id);
    await ItFpCommandModel.updateOne({ _id: first }, { $set: { status: 'sent' } }).exec();
    await askedAgo(first, 16 * 60_000);
    await fleet.expire();
    expect(String((await removalOf(id))?.restoreCommandId)).toBe(second);
  });

  it('deletes the kept fingerprints only when somebody asks, and records who', async () => {
    const id = await removed('1009041', 'فتحي عبد ربه');
    const after = await leavers.deleteBackup(owner, id, everywhere);
    expect(after.backupFingers).toBeNull();

    const r = await removalOf(id);
    expect(r?.backup).toBeNull();
    expect(r?.backupAt).toBeNull();
    const audit = await AuditLogModel.find({ 'entityRef.id': id }).lean().exec();
    expect(audit.some((a) => a.action === 'delete')).toBe(true);

    // And there is nothing left to put back with.
    await expect(leavers.restore(owner, id, everywhere)).rejects.toThrow();
  });

  it('shows the removal in the history with who asked for it', async () => {
    const id = await removed('1009042', 'صلاح نجيب');
    const list = await leavers.removals({ status: 'done', limit: 20 }, everywhere);
    const row = list.removals.find((r) => r.id === id);
    expect(row).toMatchObject({ status: 'done', source: 'manual', backupFingers: 3 });
    expect(row?.requestedBy?.id).toBe(owner.userId);
  });
});

describe('the automatic mode', () => {
  const turnOn = async (over: Record<string, unknown> = {}) =>
    leavers.setPolicy(owner, {
      enabled: true,
      graceDays: IT_FP_LEAVER_GRACE_DAYS_DEFAULT,
      runLimit: IT_FP_LEAVER_RUN_LIMIT_DEFAULT,
      dryRun: false,
      branchIds: [String(BRANCH)],
      ...over,
    } as never);

  /** `n` clean leavers on the near machine, every one of them removable. */
  const manyLeavers = async (n: number, exitDays = 90): Promise<void> => {
    const people: Person[] = [];
    for (let i = 0; i < n; i += 1) {
      const code = `100950${String(i).padStart(2, '0')}`;
      const name = `موظف سابق ${i}`;
      const e = await mkEmployee({ code, nameAr: name, status: 'exited', exitDays });
      await enrol(e, code);
      people.push({ id: code, name });
    }
    await sendPeople(agent, SRV, people, `h-${n}-${exitDays}`);
  };

  it('is off by default, and nothing in the module turns it on', async () => {
    const p = await leavers.policy();
    expect(p).toMatchObject({
      enabled: false,
      dryRun: false,
      graceDays: IT_FP_LEAVER_GRACE_DAYS_DEFAULT,
      runLimit: IT_FP_LEAVER_RUN_LIMIT_DEFAULT,
      branchIds: [],
      updatedBy: null,
    });
    expect(await ItFpLeaverPolicyModel.countDocuments({})).toBe(0);

    await manyLeavers(2);
    const run = await leavers.sweep(new Date());
    expect(run).toMatchObject({ enabled: false, scheduled: 0, queued: 0 });
    expect(await ItFpRemovalModel.countDocuments({})).toBe(0);
  });

  it('records who changed the switch, and when', async () => {
    await turnOn();
    const p = await leavers.policy();
    expect(p.enabled).toBe(true);
    expect(p.updatedBy?.id).toBe(owner.userId);
    expect(p.updatedAt).not.toBeNull();

    const audit = await AuditLogModel.find({ action: 'settingChanged' }).lean().exec();
    expect(audit.some((a) => JSON.stringify(a.changes).includes('enabled'))).toBe(true);
  });

  it('acts nowhere while no branch is ticked, even switched on', async () => {
    await manyLeavers(3);
    await turnOn({ branchIds: [] });

    const run = await leavers.sweep(new Date());
    expect(run).toMatchObject({ enabled: true, branches: 0, queued: 0, scheduled: 0 });
    expect(await ItFpRemovalModel.countDocuments({})).toBe(0);
  });

  it('leaves another branch alone when only one is ticked', async () => {
    await manyLeavers(2);
    const far = await mkEmployee({
      code: '1009560',
      nameAr: 'زميل في فرع آخر',
      status: 'exited',
      exitDays: 90,
      branchId: FAR_BRANCH,
    });
    await enrol(far, '1009560', FAR_DEVICE);
    await sendPeople(farAgent, FAR, [{ id: '1009560', name: 'زميل في فرع آخر' }], 'h-far');
    await turnOn({ branchIds: [String(BRANCH)] });

    await leavers.sweep(new Date());
    expect(await ItFpRemovalModel.countDocuments({ machineKey: FAR_KEY })).toBe(0);
    expect(await ItFpRemovalModel.countDocuments({ machineKey: KEY })).toBe(2);
  });

  it('never touches an unknown person, a test entry, an admin or a recent scan', async () => {
    const scanned = await mkEmployee({ code: '1009570', nameAr: 'من يبصم الآن', status: 'exited', exitDays: 90 });
    await enrol(scanned, '1009570');
    await punch(scanned, ago(2));
    const adminLeaver = await mkEmployee({ code: '1009571', nameAr: 'مسؤول سابق', status: 'exited', exitDays: 90 });
    await enrol(adminLeaver, '1009571');
    await sendPeople(
      agent,
      SRV,
      [
        { id: '1009570', name: 'من يبصم الآن' },
        { id: '1009571', name: 'مسؤول سابق', admin: true },
        { id: '88412', name: 'لا سجل له' },
        { id: '4343', name: 'TEST 2' },
      ],
      'h-protected',
    );
    await turnOn();

    const run = await leavers.sweep(new Date());
    expect(run).toMatchObject({ queued: 0, scheduled: 0 });
    expect(await ItFpRemovalModel.countDocuments({})).toBe(0);
  });

  it('waits out the grace period, then acts', async () => {
    // One day after the exit, with a three-day grace: not yet.
    await manyLeavers(1, 1);
    await turnOn({ graceDays: 3 });
    expect(await leavers.sweep(new Date())).toMatchObject({ queued: 0 });
    expect(await ItFpRemovalModel.countDocuments({})).toBe(0);

    // Four days after the exit: now.
    await EmployeeModel.deleteMany({}).exec();
    await AttendanceEnrollmentModel.deleteMany({}).exec();
    await manyLeavers(1, 4);
    expect((await leavers.sweep(new Date())).queued).toBe(1);
    expect(await ItFpRemovalModel.countDocuments({})).toBe(1);
  });

  it('removes nobody at all when one run would take more than the limit', async () => {
    await manyLeavers(4);
    await turnOn({ runLimit: 3 });

    const run = await leavers.sweep(new Date());
    expect(run).toMatchObject({ considered: 4, queued: 0, parked: 4 });
    // All four are on the dashboard waiting for a person, and no machine was asked anything.
    expect(await ItFpRemovalModel.countDocuments({ status: 'pendingApproval' })).toBe(4);
    expect(await ItFpCommandModel.countDocuments({ kind: 'export_person' })).toBe(0);

    // Approving one is what starts it, person by person.
    const parked = await ItFpRemovalModel.find({ status: 'pendingApproval' }).lean().exec();
    await leavers.approve(owner, String(parked[0]?._id), everywhere);
    expect(await commandsFor(String(parked[0]?._id), 'export_person')).toHaveLength(1);
  });

  it('a dry run works out the list and writes nothing', async () => {
    await manyLeavers(3);
    await turnOn({ dryRun: true });

    const run = await leavers.sweep(new Date());
    expect(run).toMatchObject({ enabled: true, dryRun: true, considered: 3, queued: 0, scheduled: 0, parked: 0 });
    expect(await ItFpRemovalModel.countDocuments({})).toBe(0);
    expect(await ItFpCommandModel.countDocuments({ kind: 'export_person' })).toBe(0);
    expect(await ItFpCommandModel.countDocuments({ kind: 'delete_person' })).toBe(0);
  });

  it('«run now» stays a dry run even with dry run switched OFF in the policy', async () => {
    // The whole point of the button: the server decides it is dry, not the request. A browser
    // cannot turn it into a real removal by sending a flag, because there is no flag to send.
    await manyLeavers(3);
    await turnOn({ dryRun: false });

    const run = await leavers.sweep(new Date(), { dryRunOnly: true });
    expect(run).toMatchObject({ dryRun: true, considered: 3, queued: 0, parked: 0 });
    expect(await ItFpRemovalModel.countDocuments({})).toBe(0);
    expect(await ItFpCommandModel.countDocuments({})).toBe(0);
  });

  it('«run now» reports what it would do before the switch is ever turned on', async () => {
    // «I'll use this for the first week»: the branches are ticked, the switch is still off, and the
    // button answers what the nightly run would do — which is the only way to judge it in advance.
    await manyLeavers(2);
    await turnOn({ enabled: false });

    const run = await leavers.sweep(new Date(), { dryRunOnly: true });
    expect(run).toMatchObject({ enabled: false, dryRun: true, considered: 2, queued: 0, parked: 0 });
    expect(await ItFpRemovalModel.countDocuments({})).toBe(0);
    expect(await ItFpCommandModel.countDocuments({})).toBe(0);

    // And with no branch ticked it is in scope nowhere, so there is nothing to consider.
    await turnOn({ enabled: false, branchIds: [] });
    expect(await leavers.sweep(new Date(), { dryRunOnly: true })).toMatchObject({
      branches: 0,
      considered: 0,
    });
  });
});

describe('the exit and rehire events', () => {
  /** As `employee-action.service` emits it: the date travels date-only, beside the id. */
  const exitedPayload = (code: string, employeeId: string, date = ago(0)) => ({
    employeeId,
    code,
    exitType: 'resignation',
    effectiveDate: date.toISOString().slice(0, 10),
  });

  it('puts the person on the pending list to be removed after the grace period', async () => {
    const code = '1009600';
    const e = await mkEmployee({ code, nameAr: 'منتهي الخدمة اليوم', status: 'exited', exitDays: 0 });
    await enrol(e, code);
    await sendPeople(agent, SRV, [{ id: code, name: 'منتهي الخدمة اليوم' }], 'h-exit');
    await leavers.setPolicy(owner, {
      enabled: true,
      graceDays: 3,
      runLimit: IT_FP_LEAVER_RUN_LIMIT_DEFAULT,
      dryRun: false,
      branchIds: [String(BRANCH)],
    } as never);

    await leavers.onEmployeeExited(exitedPayload(code, String(e)));

    const r = await ItFpRemovalModel.findOne({ userId: code }).lean().exec();
    expect(r).toMatchObject({ status: 'scheduled', source: 'auto' });
    expect(r?.dueAt).not.toBeNull();
    expect(r?.dueAt?.getTime()).toBeGreaterThan(Date.now());
    // Scheduled, not sent: no machine has been asked anything yet.
    expect(await ItFpCommandModel.countDocuments({})).toBe(0);
  });

  it('does nothing on an exit while the switch is off', async () => {
    const code = '1009601';
    const e = await mkEmployee({ code, nameAr: 'منتهي الخدمة', status: 'exited', exitDays: 0 });
    await enrol(e, code);
    await sendPeople(agent, SRV, [{ id: code, name: 'منتهي الخدمة' }], 'h-exit2');

    await leavers.onEmployeeExited(exitedPayload(code, String(e)));
    expect(await ItFpRemovalModel.countDocuments({})).toBe(0);
  });

  it('cancels the scheduled removal when the person is rehired', async () => {
    const code = '1009602';
    const e = await mkEmployee({ code, nameAr: 'عائد إلى العمل', status: 'exited', exitDays: 0 });
    await enrol(e, code);
    await sendPeople(agent, SRV, [{ id: code, name: 'عائد إلى العمل' }], 'h-exit3');
    await leavers.setPolicy(owner, {
      enabled: true,
      graceDays: 3,
      runLimit: IT_FP_LEAVER_RUN_LIMIT_DEFAULT,
      dryRun: false,
      branchIds: [String(BRANCH)],
    } as never);
    await leavers.onEmployeeExited(exitedPayload(code, String(e)));

    await EmployeeModel.updateOne({ _id: e }, { $set: { status: 'probation', exit: null } }).exec();
    await leavers.onEmployeeRehired({ employeeId: String(e), code });

    const r = await ItFpRemovalModel.findOne({ userId: code }).lean().exec();
    expect(r).toMatchObject({ status: 'cancelled' });
    expect(r?.message).toMatch(/rehired/iu);
    expect(await ItFpCommandModel.countDocuments({})).toBe(0);
  });

  it('keeps a skipped person skipped until the skip is undone', async () => {
    const code = '1009603';
    const e = await mkEmployee({ code, nameAr: 'مؤجل', status: 'exited', exitDays: 0 });
    await enrol(e, code);
    await sendPeople(agent, SRV, [{ id: code, name: 'مؤجل' }], 'h-exit4');
    await leavers.setPolicy(owner, {
      enabled: true,
      graceDays: 0,
      runLimit: IT_FP_LEAVER_RUN_LIMIT_DEFAULT,
      dryRun: false,
      branchIds: [String(BRANCH)],
    } as never);
    await leavers.onEmployeeExited(exitedPayload(code, String(e)));
    const row = await ItFpRemovalModel.findOne({ userId: code }).lean().exec();
    const id = String(row?._id);

    await leavers.skip(owner, id, true, everywhere);
    expect(await removalOf(id)).toMatchObject({ status: 'skipped' });

    // Every later run leaves them alone, and the nightly sweep does not open a second row.
    await leavers.sweep(new Date());
    await leavers.sweep(new Date());
    expect(await removalOf(id)).toMatchObject({ status: 'skipped' });
    expect(await ItFpRemovalModel.countDocuments({ userId: code })).toBe(1);
    expect(await ItFpCommandModel.countDocuments({})).toBe(0);

    // Undoing the skip puts them back in the queue, and only then is the machine asked.
    await leavers.skip(owner, id, false, everywhere);
    const back = await removalOf(id);
    expect(['scheduled', 'waiting', 'backingUp']).toContain(back?.status);
  });
});

describe('what the server enforces itself, whatever the browser sends', () => {
  /** A removal on the far branch, finished, with the fingerprints kept. */
  const farRemoval = async (): Promise<string> => {
    const code = '1009700';
    const e = await mkEmployee({
      code,
      nameAr: 'في فرع بعيد',
      status: 'exited',
      exitDays: 120,
      branchId: FAR_BRANCH,
    });
    await enrol(e, code, FAR_DEVICE);
    await sendPeople(farAgent, FAR, [{ id: code, name: 'في فرع بعيد' }], 'h-far-rm');
    const [out] = await leavers.remove(
      owner,
      { items: [{ machineKey: FAR_KEY, userId: code }], confirmCount: 1, queueOffline: true, confirmUnknown: false },
      everywhere,
    );
    const id = String(out?.removal?.id);
    const [exp] = await commandsFor(id, 'export_person');
    await fleet.report(farAgent, report(FAR, FAR_DEVICE, [exported(String(exp?._id), code)]));
    const [del] = await commandsFor(id, 'delete_person');
    await fleet.report(farAgent, report(FAR, FAR_DEVICE, [succeeded(String(del?._id))]));
    return id;
  };

  /** Somebody who may see and manage, but only in the near branch. */
  const nearOnly: ScopeSelector = {
    scope: 'branch',
    userId: owner.userId,
    branchId: String(BRANCH),
    departmentId: null,
    sectionId: null,
  };

  it('keeps a branch’s removals out of another branch’s reach, not just off its screen', async () => {
    const id = await farRemoval();

    const seen = await leavers.removals({ limit: 50 }, nearOnly);
    expect(seen.removals.some((r) => r.id === id)).toBe(false);

    // And every acting route refuses it by id, which is what a hand-made request would send.
    await expect(leavers.restore(owner, id, nearOnly)).rejects.toThrow(/unknown removal/iu);
    await expect(leavers.skip(owner, id, true, nearOnly)).rejects.toThrow(/unknown removal/iu);
    await expect(leavers.deleteBackup(owner, id, nearOnly)).rejects.toThrow(/unknown removal/iu);
    await expect(leavers.retry(owner, id, nearOnly)).rejects.toThrow(/unknown removal/iu);

    // The far branch's fingerprints are still there: the refusals changed nothing.
    expect((await removalOf(id))?.backup).not.toBeNull();
  });

  it('only lists a near-branch check to a near-branch reader', async () => {
    await mkEmployee({ code: '1009710', nameAr: 'قريب', status: 'exited', exitDays: 90 });
    const far = await mkEmployee({
      code: '1009711',
      nameAr: 'بعيد',
      status: 'exited',
      exitDays: 90,
      branchId: FAR_BRANCH,
    });
    await enrol(far, '1009711', FAR_DEVICE);
    await sendPeople(agent, SRV, [{ id: '1009710', name: 'قريب' }], 'h-near-s');
    await sendPeople(farAgent, FAR, [{ id: '1009711', name: 'بعيد' }], 'h-far-s');

    const near = await leavers.check(nearOnly);
    expect(near.rows.map((r) => r.personId)).toEqual(['1009710']);
    const all = await leavers.check(everywhere);
    expect(all.rows.map((r) => r.personId).sort()).toEqual(['1009710', '1009711']);
  });

  it('never puts a fingerprint anywhere the browser reads', async () => {
    const id = await farRemoval();

    // The three shapes a browser is ever handed: the check's rows, the removals list, and one row.
    const check = await leavers.check(everywhere);
    const list = await leavers.removals({ limit: 50 }, everywhere);
    const one = await leavers.restore(owner, id, everywhere); // the row a button hands back
    for (const dto of [check, list, one]) {
      const json = JSON.stringify(dto);
      expect(json).not.toContain(TEMPLATE);
      expect(json).not.toContain('"backup"');
    }
    // It IS kept — in the collection, sealed, and nowhere else.
    const held = await ItFpRemovalModel.findById(id).lean().exec();
    expect(held?.backup).not.toBeNull();
    expect(JSON.stringify(held?.backup)).not.toContain(TEMPLATE);
  });
});
