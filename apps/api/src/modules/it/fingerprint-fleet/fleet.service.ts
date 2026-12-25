// IT › Fingerprint machines — the branch servers' reports in, the dashboard's actions out.
// The protocol and the safety rules are described once, in
// packages/contracts/src/modules/it-fingerprint-fleet.ts.
import { Types, type QueryFilter } from 'mongoose';
import {
  ErrorCodes,
  IT_FP_AGENT,
  IT_FP_COMMAND_EXPIRE_MINUTES,
  IT_FP_COOLDOWN_SECONDS,
  IT_FP_PAYLOAD_TTL_HOURS,
  IT_FP_RECORDS_FRESH_SECONDS,
  normalizeDeviceCode,
  type CreateItFpCommand,
  type CreateItFpMachine,
  type CreateItFpTransfer,
  type ItFpAgentRecords,
  type ItFpBranchSource,
  type ItFpCommandParams,
  type ItFpMachineDetailDto,
  type ItFpRecordsDto,
  type ItFpServerDto,
  type ItFpSyncRequestDto,
  type ItFpActivityQuery,
  type ItFpAgentAnswerDto,
  type ItFpAgentCommandDto,
  type ItFpAgentPeople,
  type ItFpAgentReport,
  type ItFpAgentResult,
  type ItFpCommandDto,
  type ItFpCommandKind,
  type ItFpCommandStatus,
  type ItFpFleetDto,
  type ItFpMachineDto,
  type ItFpPersonHitDto,
  type ItFpTransferDto,
  type UpdateItFpSchedule,
} from '@ecms/contracts';
import { logger } from '../../../infrastructure/logging/logger';
import { auditService } from '../../../platform/audit';
import { cryptoService } from '../../../platform/crypto/crypto.service';
import { rbacService } from '../../../platform/rbac';
import { userService } from '../../../platform/users';
import { BusinessRuleError, ConflictError, NotFoundError, RateLimitedError } from '../../../shared/errors';
import { keyReachesBranch, type AuthContext, type ScopeSelector } from '../../../shared/types';
// HR's device registry, through its public surface (ADR-003).
import { AttendanceDeviceModel, attendanceDeviceService } from '../../hr/attendance/devices';
import { collectionReady } from '../mobile-lines/ensure-collection';
import {
  ONLINE_MS,
  OPEN_STATUSES,
  actorName,
  branchFilter,
  branchNames,
  branchRef,
  canSee,
  commandRef,
  endedUnheard,
  isFinal,
  isOnline,
  mostCommonBranch,
  oid,
  visibleBranches,
} from './fleet-shared';
import {
  ItFpCommandModel,
  ItFpMachineModel,
  ItFpRecordsModel,
  ItFpServerModel,
  ItFpTransferModel,
  type ItFpCommandDoc,
  type ItFpMachineDoc,
  type ItFpRecordsDoc,
  type ItFpServerDoc,
  type ItFpTransferDoc,
} from './fleet.model';
import { itFpLeaversService } from './leavers.service';
import { GONE_MS, REMOVAL_STUCK_MS } from './removal-queue';

const EXPIRE_MS = IT_FP_COMMAND_EXPIRE_MINUTES * 60_000;
const PAYLOAD_TTL_MS = IT_FP_PAYLOAD_TTL_HOURS * 3_600_000;
/**
 * A command a branch server took (queued, running) and never finished — its PC restarted mid-run —
 * is closed after this, so the machine can be asked again; a real sync or export ends in minutes.
 */
const STUCK_MS = 2 * 3_600_000;
/** A removal's command answered nothing for this long, by a machine that answered nothing either. */
const SILENT_MS = 30 * 60_000;
/** Made and still here after this, its branch server has gone quiet: it is taken back unasked. */
const NOT_HANDED_MS = 2 * 60_000;
/** The most commands one answer hands over. */
const HAND_OVER_MAX = 20;
/** How long one open dashboard keeps the servers it shows reporting quickly. */
const WATCH_MS = 2 * 60_000;
const RECORDS_FRESH_MS = IT_FP_RECORDS_FRESH_SECONDS * 1000;
/** A Records tab that stopped asking (closed) stops costing the branch server anything after this. */
const RECORDS_ASK_MS = 60_000;
/** Kept copies of a machine's day of records. */
const RECORDS_KEEP_MS = 7 * 24 * 3_600_000;
const COOLDOWN_MS = IT_FP_COOLDOWN_SECONDS * 1000;
/** The kinds that act on the machine itself, never on a person on it. */
const MACHINE_ONLY_KINDS: readonly string[] = ['sync', 'set_time', 'update_machine', 'remove_machine'];
/** The kinds that name one finger (`params.finger`): a different finger is a different request. */
const FINGER_KINDS: readonly string[] = ['enroll_finger', 'delete_finger'];

/**
 * What a «delete fingerprint» outcome keeps: the finger numbers deleted and left, and the branch
 * server's word for its backup when that is a short name. Fingerprints are never stored on a
 * command, so anything else it sends (a backup's content, should one ever come) is dropped.
 */
export const deleteFingerResult = (raw: Record<string, unknown>): Record<string, unknown> => {
  const fingers = (v: unknown): number[] | undefined =>
    Array.isArray(v) && v.length <= 10 && v.every((f) => Number.isInteger(f) && (f as number) >= 0 && (f as number) <= 9) ? (v as number[]) : undefined;
  const backup = raw['backup'];
  const kept: Record<string, unknown> = {};
  const deleted = fingers(raw['fingers']);
  const left = fingers(raw['left']);
  if (deleted !== undefined) kept['fingers'] = deleted;
  if (left !== undefined) kept['left'] = left;
  if (typeof backup === 'boolean' || (typeof backup === 'string' && backup.length <= 200)) kept['backup'] = backup;
  return kept;
};

const ensure = {
  servers: collectionReady(ItFpServerModel),
  machines: collectionReady(ItFpMachineModel),
  commands: collectionReady(ItFpCommandModel),
  transfers: collectionReady(ItFpTransferModel),
  records: collectionReady(ItFpRecordsModel),
};

/** The write a unique index refused: the same thing is already there. */
const isDuplicateKey = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000;

const transferRef = (id: string) => ({ moduleId: 'it', entityType: 'fingerprintTransfer', entityId: id });
const payloadContext = (transferId: string) => `it_fp_transfers:${transferId}:payload`;



/** «put the zip there and run it … appears with the branch name»: the ECMS branch named like the server. */
const branchNamed = (names: Map<string, { ar: string; en: string }>, serverName: string): Types.ObjectId | null => {
  const norm = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ').replace(/^(branch|فرع)\s+|\s+(branch)$/g, '');
  const want = norm(serverName);
  if (!want) return null;
  for (const [id, n] of names) if ([n.en, n.ar].some((x) => x && norm(x) === want)) return new Types.ObjectId(id);
  return null;
};

/** The comm key «same as» choices: a server's own machines, by their Settings id. */
const configIdOf = (key: string): number => Number(key.split(':')[1] ?? 0);

const toServerDto = (
  s: ItFpServerDoc,
  names: Map<string, { ar: string; en: string }>,
  machines: Pick<ItFpMachineDoc, 'key' | 'name' | 'serverId'>[],
): ItFpServerDto => {
  const own = machines.filter((m) => m.serverId === s.serverId);
  return {
    serverId: s.serverId,
    name: s.name,
    version: s.version,
    online: isOnline(s),
    connectorOnline: s.connectorOnline,
    lastReportAt: s.lastReportAt.toISOString(),
    firstReportAt: (s.createdAt ?? s.lastReportAt).toISOString(),
    branch: branchRef(names, s.branchId),
    branchSource: (s.branchSource as ItFpBranchSource) ?? null,
    machines: own.length,
    machineChoices: own.map((m) => ({ configId: configIdOf(m.key), name: m.name })).filter((c) => c.configId > 0),
    schedule: s.schedule ?? null,
  };
};

const toMachineDto = (
  m: ItFpMachineDoc,
  s: ItFpServerDoc | undefined,
  names: Map<string, { ar: string; en: string }>,
  busy: number,
  syncRequest: ItFpSyncRequestDto | null,
): ItFpMachineDto => ({
  key: m.key,
  serverId: m.serverId,
  serverName: s?.name ?? '—',
  serverOnline: isOnline(s),
  branch: branchRef(names, m.branchId),
  name: m.name,
  ip: m.ip,
  port: m.port,
  role: m.role,
  enabled: m.enabled,
  serial: m.serial,
  deviceCode: m.deviceCode,
  registered: m.registered,
  model: m.model,
  firmware: m.firmware,
  fpVersion: m.fpVersion,
  lastSync: m.lastSync,
  lastScanAt: m.lastScanAt,
  live: m.live,
  capacity: m.capacity,
  clock: m.clock ?? null,
  people: m.peopleCount,
  admins: m.admins,
  lastReportAt: m.lastReportAt.toISOString(),
  busy,
  syncRequest,
});

const toSyncRequest = (c: Pick<ItFpCommandDoc, '_id' | 'status' | 'message' | 'createdAt' | 'finishedAt'>): ItFpSyncRequestDto => ({
  id: String(c._id),
  status: c.status as ItFpCommandStatus,
  message: c.message,
  createdAt: c.createdAt.toISOString(),
  finishedAt: c.finishedAt?.toISOString() ?? null,
});

/**
 * Each machine's latest «Sync now» asked in the last two hours — open, or how it ended — so a page
 * opened (or refreshed) in the middle of one shows where it is and keeps its button off. Two hours:
 * a sync the branch server took and never finished is closed then (STUCK_MS).
 */
const latestSyncs = async (keys: string[], now: Date): Promise<Map<string, ItFpSyncRequestDto>> => {
  if (keys.length === 0) return new Map();
  const rows = await ItFpCommandModel.aggregate<{ _id: string; c: ItFpCommandDoc }>([
    { $match: { machineKey: { $in: keys }, kind: 'sync', createdAt: { $gt: new Date(now.getTime() - STUCK_MS) } } },
    { $sort: { machineKey: 1, createdAt: -1, _id: -1 } },
    { $group: { _id: '$machineKey', c: { $first: '$$ROOT' } } },
  ]).exec();
  return new Map(rows.map((r) => [r._id, toSyncRequest(r.c)]));
};

/** What the branch server receives for a command's extras (the dashboard's machineName is its name). */
const agentParams = (c: ItFpCommandDoc): ItFpCommandParams | null => {
  if (c.params === null) return null;
  const p = c.params as Record<string, unknown> & { machineName?: string };
  const { machineName, ...rest } = p;
  return (c.kind === 'update_machine' ? { ...rest, ...(machineName === undefined ? {} : { name: machineName }) } : rest) as ItFpCommandParams;
};

// ── DTOs ────────────────────────────────────────────────────────────────────────────────────

const toCommandDto = (c: ItFpCommandDoc, names: Map<string, { ar: string; en: string }>): ItFpCommandDto => ({
  id: String(c._id),
  kind: c.kind as ItFpCommandKind,
  machineKey: c.machineKey,
  machineName: c.machineName,
  branch: branchRef(names, c.branchId),
  userId: c.userId,
  personName: c.personName,
  status: c.status as ItFpCommandStatus,
  step: c.step,
  message: c.message,
  result: c.result,
  transferId: c.transferId === null ? null : String(c.transferId),
  requestedBy: { id: c.createdBy === null ? '' : String(c.createdBy), name: c.requestedByName },
  createdAt: c.createdAt.toISOString(),
  finishedAt: c.finishedAt?.toISOString() ?? null,
});

const toTransferDto = (t: ItFpTransferDoc, names: Map<string, { ar: string; en: string }>): ItFpTransferDto => ({
  id: String(t._id),
  userId: t.userId,
  personName: t.personName,
  from: { machineKey: t.fromMachineKey, machineName: t.fromMachineName, branch: branchRef(names, t.fromBranchId) },
  to: { machineKey: t.toMachineKey, machineName: t.toMachineName, branch: branchRef(names, t.toBranchId) },
  status: t.status as ItFpTransferDto['status'],
  message: t.message,
  fingers: t.fingers,
  requestedBy: { id: t.createdBy === null ? '' : String(t.createdBy), name: t.requestedByName },
  createdAt: t.createdAt.toISOString(),
  finishedAt: t.finishedAt?.toISOString() ?? null,
});

// ── The import payload ──────────────────────────────────────────────────────────────────────

interface ExportPayload {
  fpVersion: number;
  person: { userId: string; name?: string | null };
  fingers: { fid: number; template: string }[];
}

/** What the branch server's export must look like before it is sealed and sent anywhere. */
export const isExportPayload = (p: unknown): p is ExportPayload => {
  if (typeof p !== 'object' || p === null) return false;
  const x = p as Partial<ExportPayload>;
  return (
    typeof x.fpVersion === 'number' &&
    typeof x.person?.userId === 'string' &&
    /^[1-9][0-9]{0,8}$/.test(x.person.userId) &&
    (x.person.name == null || (typeof x.person.name === 'string' && x.person.name.length <= 80)) &&
    Array.isArray(x.fingers) &&
    x.fingers.length <= 10 &&
    x.fingers.every((f) => Number.isInteger(f?.fid) && f.fid >= 0 && f.fid <= 9 && typeof f.template === 'string' && f.template.length < 20_000)
  );
};

class ItFingerprintFleetService {
  // ── Agent ───────────────────────────────────────────────────────────────────────────────

  /**
   * The server row, refusing a server id that another link account already reports for — unless
   * that account can no longer report (see `claimLapsed`): then this one takes the server over, and
   * the change is audited. «Run Setup again» with a new link account works once the old one is
   * switched off or loses the grant; a claim held by an account still able to report is never taken.
   */
  private async claimServer(ctx: AuthContext, serverId: string): Promise<ItFpServerDoc | null> {
    const server = await ItFpServerModel.findOne({ serverId }).lean<ItFpServerDoc>().exec();
    if (server?.reportedByUserId != null && String(server.reportedByUserId) !== ctx.userId) {
      const previous = String(server.reportedByUserId);
      if (!(await this.claimLapsed(previous)) || !(await this.mayTakeOver(ctx, server))) {
        throw new ConflictError('this branch server reports with another ECMS account');
      }
      const by = new Types.ObjectId(ctx.userId);
      const moved = await ItFpServerModel.updateOne(
        { _id: server._id, reportedByUserId: server.reportedByUserId },
        { $set: { reportedByUserId: by, updatedBy: by } },
      ).exec();
      // Another report took it over a moment ago: only one of them may carry on.
      if (moved.modifiedCount === 0) throw new ConflictError('this branch server reports with another ECMS account');
      await auditService.record({
        entityRef: { moduleId: 'it', entityType: 'fingerprintServer', entityId: String(server._id) },
        action: 'update',
        changes: [{ field: 'reportedByUserId', old: previous, new: ctx.userId }],
      });
      return { ...server, reportedByUserId: by };
    }
    return server;
  }

  /**
   * Whether this link account may stand in for a lapsed one: it reports for no other branch server
   * (another branch's link account never draws this one's commands, or the fingerprints a move
   * hands it, to itself), and its grant reaches the server's branch when the server has one.
   */
  private async mayTakeOver(ctx: AuthContext, server: ItFpServerDoc): Promise<boolean> {
    const elsewhere = await ItFpServerModel.exists({ reportedByUserId: new Types.ObjectId(ctx.userId), serverId: { $ne: server.serverId } }).exec();
    if (elsewhere !== null) return false;
    const branch = server.branchOverride ?? server.branchId;
    return branch === null || keyReachesBranch(ctx, IT_FP_AGENT, String(branch));
  }

  /**
   * Whether the account that claimed a server can no longer report for it: deleted, not active
   * (suspended, archived), or no longer holding `itFingerprint.agent`. Only then may another link
   * account take the server over — otherwise one branch's commands, and the fingerprints a move
   * hands it, could be drawn to another account.
   */
  private async claimLapsed(userId: string): Promise<boolean> {
    const user = await userService.findByIdSystem(userId);
    if (user === null || user.status !== 'active') return true;
    const held = await rbacService.getEffectivePermissions(userId, user.security.permissionVersion);
    return held.permissions[IT_FP_AGENT] === undefined;
  }

  /**
   * «press Setup … and the machine is on ECMS, no need for me to set up anything»: a machine HR has
   * not registered yet is registered here, under its branch server's branch, exactly as HR would in
   * HR › Attendance › Devices — through the same service, so the branch is checked, the code is
   * normalized and the change is audited (as the branch's link account). Only a MISSING code is
   * added: an existing registration is never changed or moved. The HR-desk machine (enrol only) is
   * left out — it takes no attendance. A failure here never stops the report; the next one retries.
   */
  private async registerDevice(
    ctx: AuthContext,
    code: string,
    name: string,
    branchId: Types.ObjectId,
    serverName: string,
  ): Promise<{ branchId: Types.ObjectId } | null> {
    try {
      const doc = await attendanceDeviceService.create(ctx, {
        code,
        name: name.slice(0, 200),
        branchId: String(branchId),
        note: `Added automatically by the branch server «${serverName}» (IT › Fingerprint machines).`.slice(0, 500),
      });
      return { branchId: doc.branchId };
    } catch (e) {
      // Another report registered it a moment ago: use that registration.
      if (e instanceof ConflictError) {
        return AttendanceDeviceModel.findOne({ code: normalizeDeviceCode(code), isDeleted: false })
          .select({ branchId: 1 })
          .lean<{ branchId: Types.ObjectId }>()
          .exec();
      }
      return null;
    }
  }

  /** The branch most of a server's attendance machines are registered under in HR (null when none is). */
  private async branchOfMachines(report: ItFpAgentReport): Promise<Types.ObjectId | null> {
    const codes = report.machines
      .filter((m) => m.key.startsWith(`${report.serverId}:`) && m.role === 'attendance' && m.deviceCode !== null)
      .map((m) => normalizeDeviceCode(m.deviceCode as string));
    if (!codes.length) return null;
    const devices = await AttendanceDeviceModel.find({ code: { $in: codes }, isDeleted: false })
      .select({ code: 1, branchId: 1 })
      .lean<{ code: string; branchId: Types.ObjectId | null }[]>()
      .exec();
    // In the order the branch server reported its machines, so a tie always goes the same way.
    const byCode = new Map(devices.map((d) => [d.code, d.branchId == null ? null : String(d.branchId)]));
    const best = mostCommonBranch(codes.map((c) => byCode.get(c) ?? null));
    return best === null ? null : new Types.ObjectId(best);
  }

  async report(ctx: AuthContext, report: ItFpAgentReport): Promise<ItFpAgentAnswerDto> {
    await Promise.all([ensure.servers(), ensure.machines(), ensure.commands(), ensure.transfers()]);
    const now = new Date();
    const previous = await this.claimServer(ctx, report.serverId);
    // The server's ECMS branch: picked on the dashboard, else the branch of the same name, else the
    // link account's own branch, else the branch HR registered its own machines under (so a server
    // and its machines are never split into two blocks just because nobody filed the server yet).
    const named = previous?.branchOverride == null ? branchNamed(await branchNames(), report.serverName) : null;
    const byMachines =
      previous?.branchOverride == null && named === null && oid(ctx.branchId) === null ? await this.branchOfMachines(report) : null;
    const [serverBranch, branchSource]: [Types.ObjectId | null, ItFpBranchSource] =
      previous?.branchOverride != null
        ? [previous.branchOverride, 'manual']
        : named !== null
          ? [named, 'name']
          : oid(ctx.branchId) !== null
            ? [oid(ctx.branchId), 'account']
            : byMachines !== null
              ? [byMachines, 'machines']
              : [null, null];
    const server = await ItFpServerModel.findOneAndUpdate(
      { serverId: report.serverId },
      {
        $set: {
          name: report.serverName,
          version: report.version,
          connectorOnline: report.connectorOnline,
          lastReportAt: now,
          reportedByUserId: new Types.ObjectId(ctx.userId),
          branchId: serverBranch,
          branchSource,
          updatedBy: new Types.ObjectId(ctx.userId),
          // An older branch server leaves its sync times out: keep what is known rather than forget it.
          ...(report.schedule == null ? {} : { schedule: report.schedule }),
        },
        $setOnInsert: { createdBy: new Types.ObjectId(ctx.userId) },
      },
      { upsert: true, returnDocument: 'after' },
    )
      .lean<ItFpServerDoc>()
      .exec();
    const wasAway = !isOnline(previous, now.getTime());

    // 1. The machines, each anchored to the branch HR's device registry gives its serial.
    const keys: string[] = [];
    for (const m of report.machines) {
      if (!m.key.startsWith(`${report.serverId}:`)) continue; // a key names its own server
      keys.push(m.key);
      let device =
        m.deviceCode === null
          ? null
          : await AttendanceDeviceModel.findOne({ code: normalizeDeviceCode(m.deviceCode), isDeleted: false })
              .select({ branchId: 1 })
              .lean<{ branchId: Types.ObjectId }>()
              .exec();
      // A branch guessed from the machines files the server for the dashboard only: HR registrations
      // follow a branch somebody chose (on the dashboard, by name, or by the link account).
      if (device === null && m.deviceCode !== null && serverBranch !== null && m.role === 'attendance' && branchSource !== 'machines') {
        device = await this.registerDevice(ctx, m.deviceCode, m.name, serverBranch, report.serverName);
      }
      await ItFpMachineModel.updateOne(
        { key: m.key },
        {
          $set: {
            serverId: report.serverId,
            branchId: device?.branchId ?? serverBranch,
            registered: device !== null,
            name: m.name,
            ip: m.ip,
            port: m.port,
            role: m.role,
            enabled: m.enabled,
            serial: m.serial,
            deviceCode: m.deviceCode,
            model: m.model,
            firmware: m.firmware,
            fpVersion: m.fpVersion,
            lastSync: m.lastSync,
            lastScanAt: m.lastScanAt,
            live: m.live,
            capacity: m.capacity,
            clock: m.clock ?? null,
            peopleCount: m.people,
            admins: m.admins,
            peopleHash: m.peopleHash,
            lastReportAt: now,
            isGone: false,
            goneAt: null,
            updatedBy: new Types.ObjectId(ctx.userId),
          },
          $setOnInsert: { createdBy: new Types.ObjectId(ctx.userId), people: [], storedPeopleHash: null },
        },
        { upsert: true },
      ).exec();
    }
    // A machine that was missing for less than an hour when its branch went quiet has been missing
    // no longer than that: the time nobody reported says nothing about the machine.
    if (wasAway && previous?.lastReportAt != null) {
      const quiet = now.getTime() - previous.lastReportAt.getTime();
      await ItFpMachineModel.updateMany(
        { serverId: report.serverId, isGone: true, goneAt: { $gt: new Date(previous.lastReportAt.getTime() - GONE_MS) } },
        [{ $set: { goneAt: { $add: ['$goneAt', quiet] } } }],
        { updatePipeline: true },
      ).exec();
    }
    await ItFpMachineModel.updateMany({ serverId: report.serverId, key: { $nin: keys }, isGone: false }, { $set: { isGone: true, goneAt: now } }).exec();

    // 2. The outcomes of earlier commands.
    for (const r of report.results) await this.applyResult(report.serverId, r, now);

    // 3. Commands nobody picked up in time are dropped; a sealed payload never outlives its TTL.
    await this.expire(now, report.serverId);

    // 3b. This server is up, so its machines get the next people of their removal queues, a few at
    // a time: the fingerprints read, or the person deleted. A removal OUTLIVES its commands (see
    // `leavers.service.ts`), which is the only way a branch that was off for the night does not
    // silently drop every deletion asked of it.
    await itFpLeaversService.drain(report.serverId, now);

    // 4. What this server has to do next: what it has not seen first, then what it never confirmed.
    const next = (status: string, limit: number): Promise<ItFpCommandDoc[]> =>
      ItFpCommandModel.find({ serverId: report.serverId, status }).sort({ createdAt: 1 }).limit(limit).lean<ItFpCommandDoc[]>().exec();
    const unseen = await next('waiting', HAND_OVER_MAX);
    const pending = [...unseen, ...(unseen.length < HAND_OVER_MAX ? await next('sent', HAND_OVER_MAX - unseen.length) : [])];
    const heldBack = await itFpLeaversService.notToHandOver(pending, now, wasAway);
    const commands: ItFpAgentCommandDto[] = [];
    for (const c of pending) {
      if (heldBack.has(String(c._id))) continue;
      const dto: ItFpAgentCommandDto = {
        id: String(c._id),
        kind: c.kind as ItFpCommandKind,
        machineKey: c.machineKey,
        userId: c.userId,
        params: agentParams(c),
        requestedBy: c.requestedByName,
      };
      if (c.kind === 'import_person') {
        // A move's payload lives on its transfer; a RESTORE's lives on its removal. Both are
        // sealed, both are opened by whoever owns them, and a failure to open is recorded there.
        const payload = c.removalId !== null ? await itFpLeaversService.openBackup(c) : await this.openPayload(c);
        if (payload === null) continue; // failed and recorded by whoever opened it
        dto.payload = payload;
      }
      commands.push(dto);
    }
    if (commands.length) {
      const again = pending.filter((c) => c.status === 'sent' && c.kind === 'delete_person' && !heldBack.has(String(c._id))).map((c) => c._id);
      if (again.length > 0) await ItFpCommandModel.updateMany({ _id: { $in: again } }, { $set: { handedAgain: true } }).exec();
      await ItFpCommandModel.updateMany(
        { _id: { $in: commands.map((c) => new Types.ObjectId(c.id)) }, status: 'waiting' },
        { $set: { status: 'sent', sentAt: now } },
      ).exec();
    }

    const machines = await ItFpMachineModel.find({ key: { $in: keys } })
      .select({ key: 1, peopleHash: 1, storedPeopleHash: 1 })
      .lean<Pick<ItFpMachineDoc, 'key' | 'peopleHash' | 'storedPeopleHash'>[]>()
      .exec();
    const open = await ItFpCommandModel.countDocuments({ serverId: report.serverId, status: { $in: OPEN_STATUSES } }).exec();
    const watched = server?.watchedUntil != null && server.watchedUntil > now;
    const wantRecords = (server?.recordRequests ?? [])
      .filter((r) => now.getTime() - new Date(r.at).getTime() < RECORDS_ASK_MS && keys.includes(r.machineKey))
      .slice(0, 3)
      .map((r) => ({ machineKey: r.machineKey, date: r.date }));
    return {
      commands,
      wantPeople: machines.filter((m) => m.peopleHash !== '' && m.peopleHash !== m.storedPeopleHash).map((m) => m.key),
      wantRecords,
      everySeconds: open > 0 || wantRecords.length > 0 ? 3 : watched ? 5 : 15,
    };
  }

  async people(ctx: AuthContext, body: ItFpAgentPeople): Promise<void> {
    const server = await this.claimServer(ctx, body.serverId);
    if (server === null || !body.machineKey.startsWith(`${body.serverId}:`)) throw new NotFoundError('unknown machine');
    const at = { key: body.machineKey, serverId: body.serverId };
    if (body.people.length === 0) {
      const m = await ItFpMachineModel.findOne(at).lean<ItFpMachineDoc>().exec();
      // Left as it was, and asked for again on the next report: its hash is still another one.
      if (m !== null && !(await itFpLeaversService.nobodyLeft(m, new Date()))) return;
    }
    const res = await ItFpMachineModel.updateOne(
      at,
      // `peopleAt` is this list's own timestamp. `updatedAt` cannot stand in for it: every report
      // touches the row, so it would say «seconds ago» about a list last read in March, and the
      // leavers check would trust a list that may name somebody no longer on the machine at all.
      { $set: { people: body.people, storedPeopleHash: body.peopleHash, peopleCount: body.people.length, peopleAt: new Date() } },
    ).exec();
    if (res.matchedCount === 0) throw new NotFoundError('unknown machine');
    await itFpLeaversService.settleStopped([body.machineKey], new Date());
  }

  /** One machine's scans of one day, sent because a machine page asked for them. */
  async records(ctx: AuthContext, body: ItFpAgentRecords): Promise<void> {
    await ensure.records();
    const server = await this.claimServer(ctx, body.serverId);
    if (server === null || !body.machineKey.startsWith(`${body.serverId}:`)) throw new NotFoundError('unknown machine');
    const m = await ItFpMachineModel.findOne({ key: body.machineKey, serverId: body.serverId }).select({ branchId: 1 }).lean<Pick<ItFpMachineDoc, 'branchId'>>().exec();
    if (m === null) throw new NotFoundError('unknown machine');
    const now = new Date();
    await ItFpRecordsModel.updateOne(
      { machineKey: body.machineKey, date: body.date },
      {
        $set: { serverId: body.serverId, branchId: m.branchId, records: body.records, truncated: body.truncated, receivedAt: now },
        $setOnInsert: { createdBy: new Types.ObjectId(ctx.userId) },
      },
      { upsert: true },
    ).exec();
    await ItFpServerModel.updateOne({ serverId: body.serverId }, { $pull: { recordRequests: { machineKey: body.machineKey, date: body.date } } }).exec();
  }

  /**
   * A person command the machine finished, written into the stored people list at once. The next list
   * the branch server sends still replaces all of it, so this never outlives what the machine holds.
   */
  private async applyPersonChange(cmd: ItFpCommandDoc): Promise<void> {
    const id = cmd.userId as string;
    const key = { key: cmd.machineKey };
    const name = typeof cmd.params?.name === 'string' ? cmd.params.name : null;
    switch (cmd.kind) {
      case 'delete_person': {
        const res = await ItFpMachineModel.updateOne(
          { ...key, 'people.id': id },
          { $pull: { people: { id }, admins: { id } }, $inc: { peopleCount: -1 } },
        ).exec();
        // Not in the stored list (it was never sent): still off the admins and the count.
        if (res.matchedCount === 0) await ItFpMachineModel.updateOne(key, { $pull: { admins: { id } } }).exec();
        return;
      }
      // Put back, or copied from another branch: on the machine now, so on its list now. Its list
      // can hash to what it was before they were taken off, and then it is never sent again.
      case 'import_person':
      case 'add_person': {
        const person = { id, name: name ?? cmd.personName, admin: cmd.params?.admin === true };
        const res = await ItFpMachineModel.updateOne(
          { ...key, 'people.id': { $ne: id } },
          { $push: { people: person }, $inc: { peopleCount: 1 } },
        ).exec();
        if (res.modifiedCount > 0 && person.admin) await ItFpMachineModel.updateOne(key, { $push: { admins: person } }).exec();
        return;
      }
      case 'rename_person':
        if (name === null) return;
        await ItFpMachineModel.updateOne({ ...key, 'people.id': id }, { $set: { 'people.$.name': name } }).exec();
        await ItFpMachineModel.updateOne({ ...key, 'admins.id': id }, { $set: { 'admins.$.name': name } }).exec();
        return;
      case 'make_admin':
      case 'remove_admin': {
        const admin = cmd.kind === 'make_admin';
        await ItFpMachineModel.updateOne({ ...key, 'people.id': id }, { $set: { 'people.$.admin': admin } }).exec();
        if (admin) {
          const m = await ItFpMachineModel.findOne({ ...key, 'admins.id': { $ne: id } }).select({ people: { $elemMatch: { id } } }).lean<Pick<ItFpMachineDoc, 'people'>>().exec();
          const p = m?.people?.[0];
          if (m !== null) await ItFpMachineModel.updateOne({ ...key, 'admins.id': { $ne: id } }, { $push: { admins: { id, name: p?.name ?? cmd.personName, admin: true } } }).exec();
        } else {
          await ItFpMachineModel.updateOne(key, { $pull: { admins: { id } } }).exec();
        }
        return;
      }
      default:
    }
  }

  private async applyResult(serverId: string, r: ItFpAgentResult, now: Date): Promise<void> {
    const cmd = await ItFpCommandModel.findOne({ _id: new Types.ObjectId(r.commandId), serverId }).lean<ItFpCommandDoc>().exec();
    if (cmd === null) return;
    const final = isFinal(r.status);
    // ECMS gave up on this one, and the branch server did it all the same. For a removal that is a
    // person taken off a machine, so it is written down; nothing else is changed by a late word.
    const late = cmd.removalId !== null && ['expired', 'cancelled'].includes(cmd.status) && ['succeeded', 'failed'].includes(r.status);
    if (isFinal(cmd.status) && !late) return;
    // Fingerprints are never stored on a command: an export's payload goes into its transfer, sealed,
    // and a deleted fingerprint's outcome keeps only which fingers went and which are left.
    const { payload, ...rest } = r.result ?? {};
    const result = cmd.kind === 'delete_finger' ? deleteFingerResult(rest) : rest;
    await ItFpCommandModel.updateOne(
      // Two reports can overlap: a word of progress that lands behind the outcome never opens the
      // command again. By then another press may hold its place (`ux_open_command`).
      { _id: cmd._id, ...(final ? {} : { status: { $in: OPEN_STATUSES } }) },
      {
        $set: {
          status: r.status,
          step: r.step ?? null,
          message: r.message ?? null,
          result: r.result == null ? cmd.result : result,
          // Its server has it, so it was handed over: what times out is counted from there.
          ...(cmd.sentAt === null ? { sentAt: now } : {}),
          ...(final ? { finishedAt: now } : {}),
        },
      },
    ).exec();
    // The branch server took the machine off: it leaves the dashboard now, not on the next report.
    if (cmd.kind === 'remove_machine' && r.status === 'succeeded') {
      await ItFpMachineModel.updateOne({ key: cmd.machineKey }, { $set: { isGone: true, goneAt: null } }).exec();
    }
    // «if I removed someone it kept on the list»: the stored people list only changed when the branch
    // server sent a whole new list, which it does when its own hash changes — sometimes minutes later,
    // sometimes not until its next full read. The machine has said it is done, so the list follows now.
    if (r.status === 'succeeded' && cmd.userId !== null) await this.applyPersonChange(cmd);
    if (final) {
      await auditService.record({
        entityRef: commandRef(String(cmd._id)),
        action: 'statusChange',
        changes: [{ field: 'status', old: cmd.status, new: r.status }],
        actor: { userId: null, ip: null, userAgent: null },
      });
    }
    // A leavers-check command: its outcome moves the REMOVAL on — the backup sealed and the
    // deletion made, or the removal failed with the branch server's own words.
    if (cmd.removalId !== null) {
      await itFpLeaversService.applyCommandResult(cmd, r, payload, now);
      return;
    }
    if (cmd.transferId === null) return;
    const transfer = await ItFpTransferModel.findById(cmd.transferId).lean<ItFpTransferDoc>().exec();
    if (transfer === null || transfer.status === 'done' || transfer.status === 'failed') return;

    if (cmd.kind === 'export_person' && final) {
      if (r.status !== 'succeeded' || !isExportPayload(payload)) {
        await this.failTransfer(transfer, r.status === 'succeeded' ? 'The old branch sent the person incomplete. Nothing was copied.' : (r.message ?? 'Reading the person at the old branch failed.'), now);
        return;
      }
      // The old branch sends the person the move asked for, never somebody else.
      if (payload.person.userId !== transfer.userId) {
        await this.failTransfer(transfer, 'The old branch sent a different person. Nothing was copied.', now);
        return;
      }
      try {
        await this.startImport(transfer, payload, now);
      } catch (err) {
        // The export is already recorded as done, so a seal or a write failing here ends the move
        // rather than leaving it «exporting» for good. Only the error's name is logged: a message
        // could quote the person's data.
        logger.error({ transferId: String(transfer._id), error: err instanceof Error ? err.name : 'unknown' }, 'fingerprint transfer: preparing the import failed');
        await this.failTransfer(transfer, 'The copy could not be prepared for the new branch. Nothing was copied.', now);
      }
    }
    if (cmd.kind === 'import_person' && final) {
      if (r.status === 'succeeded') await this.completeTransfer(transfer, result.updated === true, now);
      else await this.failTransfer(transfer, r.message ?? 'The new branch could not write the person.', now);
    }
  }

  /** The export arrived: seal it to this transfer and queue the import at the new branch. */
  private async startImport(transfer: ItFpTransferDoc, payload: ExportPayload, now: Date): Promise<void> {
    const target = await ItFpMachineModel.findOne({ key: transfer.toMachineKey }).lean<ItFpMachineDoc>().exec();
    if (target === null || target.isGone) {
      await this.failTransfer(transfer, 'The new machine is no longer reported by its branch server.', now);
      return;
    }
    if (target.fpVersion !== null && target.fpVersion !== payload.fpVersion && payload.fingers.length > 0) {
      await this.failTransfer(transfer, `The machines use different fingerprint algorithms (${payload.fpVersion}.0 and ${target.fpVersion}.0). The person has to register at the new branch.`, now);
      return;
    }
    const sealed = cryptoService.seal(JSON.stringify(payload), payloadContext(String(transfer._id)));
    const imported = await ItFpCommandModel.create({
      kind: 'import_person',
      machineKey: target.key,
      serverId: target.serverId,
      branchId: target.branchId,
      machineName: target.name,
      userId: transfer.userId,
      personName: payload.person.name?.trim() || transfer.personName,
      status: 'waiting',
      transferId: transfer._id,
      requestedByName: transfer.requestedByName,
      createdBy: transfer.createdBy,
    });
    await ItFpTransferModel.updateOne(
      { _id: transfer._id },
      {
        $set: {
          status: 'importing',
          payload: sealed,
          payloadExpiresAt: new Date(now.getTime() + PAYLOAD_TTL_MS),
          fingers: payload.fingers.length,
          personName: payload.person.name?.trim() || transfer.personName,
          importCommandId: imported._id,
          message: `Read at the old branch (${payload.fingers.length} fingerprint(s)). Waiting for the new branch.`,
        },
      },
    ).exec();
  }

  private async openPayload(c: ItFpCommandDoc): Promise<unknown> {
    const transfer = c.transferId === null ? null : await ItFpTransferModel.findById(c.transferId).lean<ItFpTransferDoc>().exec();
    if (transfer?.payload == null) {
      await ItFpCommandModel.updateOne(
        { _id: c._id },
        { $set: { status: 'failed', message: 'The person to copy is no longer held (older than 24 hours, or already used). Start the move again.', finishedAt: new Date() } },
      ).exec();
      if (transfer !== null) await this.failTransfer(transfer, 'The person to copy expired before the new branch picked it up.', new Date());
      return null;
    }
    try {
      return JSON.parse(cryptoService.open(transfer.payload, payloadContext(String(transfer._id)))) as unknown;
    } catch (err) {
      // A key retired or a payload damaged fails this one move, never the server's whole report.
      // Only the error's name is logged: a parse message could quote the person's data.
      logger.error({ transferId: String(transfer._id), error: err instanceof Error ? err.name : 'unknown' }, 'fingerprint transfer: opening the sealed person failed');
      await ItFpCommandModel.updateOne(
        { _id: c._id },
        { $set: { status: 'failed', message: 'The person to copy could not be opened. Start the move again.', finishedAt: new Date() } },
      ).exec();
      await this.failTransfer(transfer, 'The person to copy could not be opened for the new branch.', new Date());
      return null;
    }
  }

  /** The person is on the new machine. */
  private completeTransfer(transfer: ItFpTransferDoc, updated: boolean, now: Date): Promise<void> {
    return this.closeTransfer(transfer, 'done', updated ? 'Already on the new machine: fingerprints updated.' : 'Copied.', now);
  }

  private failTransfer(transfer: ItFpTransferDoc, message: string, now: Date): Promise<void> {
    return this.closeTransfer(transfer, 'failed', message, now);
  }

  /** End a move, one way or the other: nothing is held for it any longer. */
  private async closeTransfer(transfer: ItFpTransferDoc, status: 'done' | 'failed', message: string, now: Date): Promise<void> {
    await ItFpTransferModel.updateOne(
      { _id: transfer._id },
      { $set: { status, message, payload: null, payloadExpiresAt: null, finishedAt: now } },
    ).exec();
    await auditService.record({
      entityRef: transferRef(String(transfer._id)),
      action: 'statusChange',
      changes: [{ field: 'status', old: transfer.status, new: status }],
      actor: { userId: null, ip: null, userAgent: null },
    });
  }

  /**
   * Drop commands no server picked up, close the ones a server took and never finished, and end
   * every move past its TTL — its payload with it. Also run by the sweep.
   *
   * A person waiting in a removal queue is not a command and never ends here. Only what a branch
   * server was handed can time out, and then the person goes back to waiting.
   */
  async expire(now = new Date(), serverId?: string): Promise<void> {
    const onServer = serverId === undefined ? {} : { serverId };
    const before = (ms: number) => ({ $lt: new Date(now.getTime() - ms) });
    const handed = { ...onServer, removalId: { $ne: null } };
    const removal = { ...handed, kind: { $ne: 'import_person' } };
    // A restore somebody is waiting for is not kept for a branch that may be back tomorrow.
    const restore = { ...handed, kind: 'import_person' };
    const taken = { $in: ['queued', 'running'] };
    const stale = await ItFpCommandModel.find({
      $or: [
        { ...onServer, removalId: null, status: { $in: ['waiting', 'sent'] }, createdAt: before(EXPIRE_MS) },
        { ...onServer, removalId: null, status: taken, createdAt: before(STUCK_MS) },
        { ...handed, status: 'sent', sentAt: before(EXPIRE_MS) },
        { ...removal, status: taken, sentAt: before(REMOVAL_STUCK_MS) },
        { ...removal, status: taken, updatedAt: before(SILENT_MS) },
        { ...removal, status: 'waiting', createdAt: before(NOT_HANDED_MS) },
        { ...restore, status: 'waiting', createdAt: before(EXPIRE_MS) },
        { ...restore, status: taken, sentAt: before(STUCK_MS) },
      ],
    })
      .lean<ItFpCommandDoc[]>()
      .exec();
    // A machine still working through its queue has not forgotten the one it said nothing about.
    const answering = new Set(
      await ItFpMachineModel.distinct('key', {
        key: { $in: [...new Set(stale.map((c) => c.machineKey))] },
        removalsAnsweredAt: { $gte: new Date(now.getTime() - SILENT_MS) },
      }).exec(),
    );
    for (const c of stale) {
      const ofRemoval = c.removalId !== null && c.kind !== 'import_person';
      const wasTaken = c.status === 'queued' || c.status === 'running';
      const longAgo = c.sentAt !== null && now.getTime() - c.sentAt.getTime() > REMOVAL_STUCK_MS;
      if (ofRemoval && wasTaken && !longAgo && answering.has(c.machineKey)) continue;
      const neverHanded = ofRemoval && c.status === 'waiting';
      const message = neverHanded
        ? 'Taken back: the branch server went quiet before this was handed over. The person is still in the queue.'
        : wasTaken
          ? 'The branch server took this but never reported the end (restarted?). Check the machine and ask again.'
          : 'The branch server did not pick this up (offline?). Nothing was changed.';
      const closed = await ItFpCommandModel.updateOne(
        { _id: c._id, status: c.status },
        { $set: { status: neverHanded ? 'cancelled' : 'expired', message, finishedAt: now } },
      ).exec();
      // The branch server reported its end a moment ago: the command, and its move, are its own now.
      if (closed.modifiedCount === 0) continue;
      await this.commandLost(c, 'A branch server did not pick up its part of the move in time.', now);
    }
    const old = await ItFpTransferModel.find({ payload: { $ne: null }, payloadExpiresAt: { $lt: now } }).lean<ItFpTransferDoc[]>().exec();
    for (const t of old) await this.failTransfer(t, 'Held for 24 hours without reaching the new machine, so it was deleted.', now);
    // A move still open after the same 24 hours, with nothing held (its export never came back),
    // ends too: otherwise it answers every new attempt to copy that person to that machine.
    const overdue = await ItFpTransferModel.find({
      status: { $in: ['exporting', 'importing'] },
      createdAt: { $lt: new Date(now.getTime() - PAYLOAD_TTL_MS) },
    })
      .lean<ItFpTransferDoc[]>()
      .exec();
    for (const t of overdue) await this.failTransfer(t, 'The move did not finish within 24 hours, so it was ended. Start it again.', now);
    if (serverId === undefined) {
      await ItFpRecordsModel.deleteMany({ receivedAt: { $lt: new Date(now.getTime() - RECORDS_KEEP_MS) } }).exec();
      await this.endLostMoves(now);
      await itFpLeaversService.releaseLost(now);
    }
  }

  /**
   * End the moves still waiting on a command that ended without telling them (`endedUnheard`), with
   * the outcome the branch server reported when there is one. An export that succeeded is not one:
   * the person it read is never kept on the command, so there is nothing to go on with.
   */
  private async endLostMoves(now: Date): Promise<void> {
    const open = await ItFpTransferModel.find({ status: { $in: ['exporting', 'importing'] } }).select({ payload: 0 }).lean<ItFpTransferDoc[]>().exec();
    if (open.length === 0) return;
    const waitedOn = (t: ItFpTransferDoc) => (t.status === 'exporting' ? t.exportCommandId : t.importCommandId);
    const ended = new Map((await endedUnheard(open.map(waitedOn), now)).map((c) => [String(c._id), c]));
    for (const t of open) {
      const c = ended.get(String(waitedOn(t)));
      if (c === undefined) continue;
      if (c.status === 'succeeded' && t.status === 'importing') await this.completeTransfer(t, c.result?.updated === true, c.finishedAt ?? now);
      else {
        const reason = c.status === 'failed' ? c.message : null;
        await this.failTransfer(t, reason ?? 'The move stopped without an outcome, so it was ended. Check the new machine, then start it again.', now);
      }
    }
  }

  /**
   * ECMS ended this command itself, with no outcome from its branch server (it expired, or its
   * machine was taken off the dashboard). Whatever it was made for is told, or it would go on
   * waiting for an outcome that never comes: a move ends, and says why; a removal is NOT lost, it
   * waits for its branch server again; a restore can be asked again.
   */
  private async commandLost(c: ItFpCommandDoc, moveMessage: string, now: Date): Promise<void> {
    if (c.transferId !== null) {
      const t = await ItFpTransferModel.findById(c.transferId).lean<ItFpTransferDoc>().exec();
      if (t !== null && t.status !== 'done' && t.status !== 'failed') await this.failTransfer(t, moveMessage, now);
    }
    if (c.removalId !== null) await itFpLeaversService.onCommandLost(c, c.sentAt !== null);
  }

  // ── Dashboard: reads ──────────────────────────────────────────────────────────────────────

  async fleet(scope: ScopeSelector, transfersAvailable: boolean): Promise<ItFpFleetDto> {
    const now = new Date();
    const visible = visibleBranches(scope);
    const [machines, names] = await Promise.all([
      ItFpMachineModel.find({ isGone: false, ...branchFilter<ItFpMachineDoc>('branchId', visible) })
        .select({ people: 0 })
        .sort({ serverId: 1, name: 1 })
        .lean<ItFpMachineDoc[]>()
        .exec(),
      branchNames(),
    ]);
    // Every server in reach, including one that has just been installed and has no machine yet.
    const servers = await ItFpServerModel.find({
      $or: [{ serverId: { $in: [...new Set(machines.map((m) => m.serverId))] } }, branchFilter<ItFpServerDoc>('branchId', visible)],
    })
      .sort({ name: 1 })
      .lean<ItFpServerDoc[]>()
      .exec();
    const serverIds = servers.map((s) => s.serverId);
    // Someone is looking: these servers report every few seconds for the next two minutes.
    if (serverIds.length) {
      await ItFpServerModel.updateMany({ serverId: { $in: serverIds } }, { $set: { watchedUntil: new Date(now.getTime() + WATCH_MS) } }).exec();
    }
    const busy = new Map<string, number>(
      (
        await ItFpCommandModel.aggregate<{ _id: string; n: number }>([
          { $match: { machineKey: { $in: machines.map((m) => m.key) }, status: { $in: OPEN_STATUSES } } },
          { $group: { _id: '$machineKey', n: { $sum: 1 } } },
        ]).exec()
      ).map((b) => [b._id, b.n]),
    );
    const syncs = await latestSyncs(machines.map((m) => m.key), now);
    const byId = new Map(servers.map((s) => [s.serverId, s]));
    const online = (s: ItFpServerDoc | undefined) => isOnline(s, now.getTime());
    const machineDtos: ItFpMachineDto[] = machines.map((m) => toMachineDto(m, byId.get(m.serverId), names, busy.get(m.key) ?? 0, syncs.get(m.key) ?? null));
    return {
      servers: servers.map((s) => toServerDto(s, names, machines)),
      machines: machineDtos,
      totals: {
        branches: new Set(machineDtos.map((m) => m.branch.id ?? `server:${m.serverId}`)).size,
        servers: servers.length,
        serversOnline: servers.filter(online).length,
        machines: machineDtos.length,
        machinesLive: machineDtos.filter((m) => m.serverOnline && m.live?.state === 'listening').length,
        people: machineDtos.reduce((n, m) => n + m.people, 0),
        admins: machineDtos.reduce((n, m) => n + m.admins.length, 0),
      },
      transfersAvailable,
      generatedAt: now.toISOString(),
    };
  }

  private async visibleMachine(key: string, scope: ScopeSelector): Promise<ItFpMachineDoc> {
    const m = await ItFpMachineModel.findOne({ key, isGone: false }).lean<ItFpMachineDoc>().exec();
    if (m === null || !canSee(m.branchId, visibleBranches(scope))) throw new NotFoundError('machine not found');
    return m;
  }

  /** One machine, for its own page. Keeps its server reporting quickly while the page is open. */
  async machine(key: string, scope: ScopeSelector, transfersAvailable: boolean): Promise<ItFpMachineDetailDto> {
    const m = await this.visibleMachine(key, scope);
    const now = new Date();
    const [server, names, siblings, busy, syncs] = await Promise.all([
      ItFpServerModel.findOneAndUpdate({ serverId: m.serverId }, { $set: { watchedUntil: new Date(now.getTime() + WATCH_MS) } }, { returnDocument: 'after' }).lean<ItFpServerDoc>().exec(),
      branchNames(),
      ItFpMachineModel.find({ serverId: m.serverId, isGone: false }).select({ key: 1, name: 1, serverId: 1 }).lean<Pick<ItFpMachineDoc, 'key' | 'name' | 'serverId'>[]>().exec(),
      ItFpCommandModel.countDocuments({ machineKey: m.key, status: { $in: OPEN_STATUSES } }).exec(),
      latestSyncs([m.key], now),
    ]);
    if (server === null) throw new NotFoundError('machine not found');
    return { machine: toMachineDto(m, server, names, busy, syncs.get(m.key) ?? null), server: toServerDto(server, names, siblings), transfersAvailable };
  }

  /**
   * «the records that is displaying is only for this machine»: that machine's scans of one day, as
   * its branch server last sent them. Older than half a minute, the server is asked for a fresh copy
   * (on its next report, every 3 s while asked) and the page shows what is here meanwhile.
   */
  async machineRecords(key: string, date: string, scope: ScopeSelector): Promise<ItFpRecordsDto> {
    await ensure.records();
    const m = await this.visibleMachine(key, scope);
    const now = new Date();
    const doc = await ItFpRecordsModel.findOne({ machineKey: m.key, date }).lean<ItFpRecordsDoc>().exec();
    const fresh = doc !== null && now.getTime() - doc.receivedAt.getTime() < RECORDS_FRESH_MS;
    if (!fresh) {
      await ItFpServerModel.updateOne({ serverId: m.serverId }, { $pull: { recordRequests: { machineKey: m.key, date } } }).exec();
      await ItFpServerModel.updateOne(
        { serverId: m.serverId },
        { $push: { recordRequests: { $each: [{ machineKey: m.key, date, at: now }], $slice: -10 } }, $set: { watchedUntil: new Date(now.getTime() + WATCH_MS) } },
      ).exec();
    }
    return {
      machineKey: m.key,
      date,
      records: doc?.records ?? [],
      truncated: doc?.truncated ?? false,
      receivedAt: doc?.receivedAt.toISOString() ?? null,
      pending: !fresh,
    };
  }

  async machinePeople(key: string, search: string | undefined, scope: ScopeSelector): Promise<ItFpPersonHitDto[]> {
    const m = await this.visibleMachine(key, scope);
    const [names, server] = await Promise.all([branchNames(), ItFpServerModel.findOne({ serverId: m.serverId }).lean<ItFpServerDoc>().exec()]);
    const q = (search ?? '').trim().toLowerCase();
    return m.people
      .filter((p) => q === '' || p.id.startsWith(q) || (p.name ?? '').toLowerCase().includes(q))
      .slice(0, 1000)
      .map((p) => ({ ...p, machineKey: m.key, machineName: m.name, serverName: server?.name ?? '—', branch: branchRef(names, m.branchId), fpVersion: m.fpVersion }));
  }

  /** «search for him»: one person, by ID or name, on every machine the reader can see. */
  async searchPeople(search: string, scope: ScopeSelector): Promise<ItFpPersonHitDto[]> {
    const visible = visibleBranches(scope);
    const q = search.trim();
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = /^\d+$/.test(q) ? { id: { $regex: `^${escaped}` } } : { name: { $regex: escaped, $options: 'i' } };
    const rows = await ItFpMachineModel.aggregate<{
      key: string;
      name: string;
      serverId: string;
      branchId: Types.ObjectId | null;
      fpVersion: number | null;
      hits: { id: string; name: string | null; admin: boolean }[];
    }>([
      { $match: { isGone: false, ...branchFilter('branchId', visible), people: { $elemMatch: match } } },
      {
        $project: {
          key: 1,
          name: 1,
          serverId: 1,
          branchId: 1,
          fpVersion: 1,
          hits: {
            $slice: [
              {
                $filter: {
                  input: '$people',
                  as: 'p',
                  cond: /^\d+$/.test(q)
                    ? { $eq: [{ $indexOfBytes: ['$$p.id', q] }, 0] }
                    : { $regexMatch: { input: { $ifNull: ['$$p.name', ''] }, regex: escaped, options: 'i' } },
                },
              },
              50,
            ],
          },
        },
      },
      { $limit: 100 },
    ]).exec();
    const [names, servers] = await Promise.all([
      branchNames(),
      ItFpServerModel.find({ serverId: { $in: [...new Set(rows.map((r) => r.serverId))] } }).lean<ItFpServerDoc[]>().exec(),
    ]);
    const serverName = new Map(servers.map((s) => [s.serverId, s.name]));
    return rows
      .flatMap((r) =>
        r.hits.map((p) => ({ ...p, machineKey: r.key, machineName: r.name, serverName: serverName.get(r.serverId) ?? '—', branch: branchRef(names, r.branchId), fpVersion: r.fpVersion })),
      )
      .slice(0, 200);
  }

  async activity(query: ItFpActivityQuery, scope: ScopeSelector): Promise<{ commands: ItFpCommandDto[]; transfers: ItFpTransferDto[] }> {
    const visible = visibleBranches(scope);
    const names = await branchNames();
    const commands = await ItFpCommandModel.find({
      ...branchFilter<ItFpCommandDoc>('branchId', visible),
      ...(query.machineKey === undefined ? {} : { machineKey: query.machineKey }),
    })
      .sort({ createdAt: -1 })
      .limit(query.limit)
      .lean<ItFpCommandDoc[]>()
      .exec();
    const transferFilter: QueryFilter<ItFpTransferDoc> =
      visible === null
        ? {}
        : { $or: [branchFilter<ItFpTransferDoc>('fromBranchId', visible), branchFilter<ItFpTransferDoc>('toBranchId', visible)] };
    const transfers = await ItFpTransferModel.find({
      ...transferFilter,
      ...(query.machineKey === undefined ? {} : { $and: [{ $or: [{ fromMachineKey: query.machineKey }, { toMachineKey: query.machineKey }] }] }),
    })
      .select({ payload: 0 })
      .sort({ createdAt: -1 })
      .limit(Math.min(query.limit, 30))
      .lean<ItFpTransferDoc[]>()
      .exec();
    return { commands: commands.map((c) => toCommandDto(c, names)), transfers: transfers.map((t) => toTransferDto(t, names)) };
  }

  // ── Dashboard: actions ────────────────────────────────────────────────────────────────────

  private async onlineServer(m: ItFpMachineDoc): Promise<ItFpServerDoc> {
    const s = await ItFpServerModel.findOne({ serverId: m.serverId }).lean<ItFpServerDoc>().exec();
    if (s === null || Date.now() - s.lastReportAt.getTime() >= ONLINE_MS) {
      throw new BusinessRuleError(`The branch server of ${m.name} is offline, so the machine can't be reached right now.`);
    }
    return s;
  }

  /**
   * «Sync now» and «Set clock» again, only `IT_FP_COOLDOWN_SECONDS` after the last one on this machine
   * ended (done or failed: either way the branch server just spent its time on the machine). Refused
   * with the seconds left; nothing is written.
   */
  private async coolDown(m: ItFpMachineDoc, kind: 'sync' | 'set_time', now: Date): Promise<void> {
    const last = await ItFpCommandModel.findOne({
      machineKey: m.key,
      kind,
      status: { $in: ['succeeded', 'failed'] },
      finishedAt: { $gt: new Date(now.getTime() - COOLDOWN_MS) },
      // Bounds the read to the machine's recent commands (ix_machine_recent): none older finishes now.
      createdAt: { $gt: new Date(now.getTime() - STUCK_MS - COOLDOWN_MS) },
    })
      .sort({ finishedAt: -1 })
      .select({ status: 1, finishedAt: 1 })
      .lean<Pick<ItFpCommandDoc, 'status' | 'finishedAt'>>()
      .exec();
    if (last?.finishedAt == null) return;
    const seconds = Math.max(1, Math.ceil((last.finishedAt.getTime() + COOLDOWN_MS - now.getTime()) / 1000));
    const wait = `Try again in ${seconds} second${seconds === 1 ? '' : 's'}.`;
    const failed = last.status === 'failed';
    const what =
      kind === 'set_time'
        ? failed
          ? 'Setting this machine’s clock just failed.'
          : 'This machine’s clock was just set.'
        : failed
          ? 'This machine’s sync just failed.'
          : 'This machine just synced.';
    throw new RateLimitedError(seconds, `${what} ${wait}`, {
      code: ErrorCodes.IT_FP_COOLDOWN,
      details: [{ field: kind, code: last.status, message: String(seconds) }],
    });
  }

  /**
   * A dashboard action on one machine. `existing` = the same action was already on its way, and this
   * is that one (the press is answered with it, nothing new is queued).
   */
  async command(ctx: AuthContext, input: CreateItFpCommand, scope: ScopeSelector): Promise<{ command: ItFpCommandDto; existing: boolean }> {
    await ensure.commands();
    const m = await this.visibleMachine(input.machineKey, scope);
    await this.onlineServer(m);
    // A machine that is turned off can still be turned back on from here.
    if (!m.enabled && input.kind !== 'update_machine' && input.kind !== 'remove_machine') throw new BusinessRuleError(`${m.name} is turned off on its branch server.`);
    if (input.kind === 'sync' && m.role === 'enroll') throw new BusinessRuleError(`${m.name} is the enrol-only machine (HR desk): it is never synced.`);
    let personName: string | null = null;
    const p = input.params ?? {};
    if (input.kind === 'add_person') {
      if (m.people.some((x) => x.id === input.userId) || m.admins.some((x) => x.id === input.userId)) {
        throw new BusinessRuleError(`ID ${input.userId} is already on ${m.name}. Pick another ID, or rename that person.`);
      }
      personName = p.name ?? null;
    } else if (input.kind === 'enroll_finger') {
      const person = m.people.find((x) => x.id === input.userId) ?? m.admins.find((x) => x.id === input.userId);
      // Just added from here: not in the people list until the machine reports it, a few seconds later.
      const justAdded =
        person === undefined &&
        (await ItFpCommandModel.exists({ machineKey: m.key, kind: 'add_person', userId: input.userId, status: { $in: [...OPEN_STATUSES, 'succeeded'] } } as QueryFilter<ItFpCommandDoc>).exec()) !== null;
      if (person === undefined && !justAdded) throw new BusinessRuleError(`ID ${input.userId} is not on ${m.name}. Add the person first.`);
      personName = person?.name ?? null;
    } else if (input.kind === 'rename_person') {
      const person = m.people.find((x) => x.id === input.userId) ?? m.admins.find((x) => x.id === input.userId);
      if (person === undefined) throw new BusinessRuleError(`ID ${input.userId} is not on ${m.name} (as of its last sync).`);
      personName = p.name ?? null;
    } else if (input.kind === 'delete_finger') {
      // On the machine as of its last sync, as for deleting the person. An admin may lose a
      // fingerprint too: the branch server refuses the last one of an admin with no PIN or card.
      const person = m.people.find((x) => x.id === input.userId) ?? m.admins.find((x) => x.id === input.userId);
      if (person === undefined) throw new BusinessRuleError(`ID ${input.userId} is not on ${m.name} (as of its last sync).`);
      personName = person.name;
    } else if (input.kind === 'update_machine') {
      const ip = p.ip ?? m.ip;
      const port = p.port ?? m.port;
      if ((ip !== m.ip || port !== m.port) && (await ItFpMachineModel.exists({ serverId: m.serverId, key: { $ne: m.key }, ip, port, isGone: false }).exec()) !== null) {
        throw new BusinessRuleError(`Another machine on this branch server already uses ${ip}:${port}.`);
      }
    } else if (input.kind !== 'sync' && input.kind !== 'set_time' && input.kind !== 'remove_machine') {
      const person = m.people.find((p) => p.id === input.userId) ?? m.admins.find((p) => p.id === input.userId);
      if (person === undefined) throw new BusinessRuleError(`ID ${input.userId} is not on ${m.name} (as of its last sync).`);
      if (input.kind === 'make_admin' && person.admin) throw new BusinessRuleError(`ID ${input.userId} is already an admin on ${m.name}.`);
      if (input.kind === 'remove_admin' && !person.admin) throw new BusinessRuleError(`ID ${input.userId} is not an admin on ${m.name}.`);
      if (input.kind === 'remove_admin' && m.admins.length <= 1) throw new BusinessRuleError(`This is the only admin on ${m.name}. Make someone else admin first, so the machine's menu stays reachable.`);
      if (input.kind === 'delete_person' && person.admin) throw new BusinessRuleError(`ID ${input.userId} is an admin on ${m.name}. Remove the admin role first.`);
      personName = person.name;
    }
    // The same action already on its way is the same request: answer with it. (Machine settings
    // differ each time, so they are never folded together.) A machine's own action names nobody: a
    // person ID sent with it is dropped, so it can neither slip past the fold nor be stored.
    const userId = MACHINE_ONLY_KINDS.includes(input.kind) ? null : (input.userId ?? null);
    // Deleting finger 3 and then finger 6 are two requests (none = all of them, a third). The other
    // kinds name no finger, so they are matched without one, whatever finger a request sends.
    const finger = FINGER_KINDS.includes(input.kind) ? (input.params?.finger ?? null) : undefined;
    // A fingerprint's deletion carries its finger only (none: all of them).
    const params = input.kind === 'delete_finger' ? (finger == null ? null : { finger }) : (input.params ?? null);
    const folds = input.kind !== 'update_machine';
    const sameOpen: QueryFilter<ItFpCommandDoc> = {
      machineKey: m.key,
      kind: input.kind,
      userId,
      ...(finger === undefined ? {} : { 'params.finger': finger }),
      status: { $in: OPEN_STATUSES },
    };
    const names = await branchNames();
    const draft = {
      kind: input.kind,
      machineKey: m.key,
      serverId: m.serverId,
      branchId: m.branchId,
      machineName: m.name,
      userId,
      personName,
      params,
      status: 'waiting',
      requestedByName: actorName(ctx),
      createdBy: new Types.ObjectId(ctx.userId),
      updatedBy: new Types.ObjectId(ctx.userId),
      // The request `sameOpen` looks for, as the one string `ux_open_command` allows open once.
      ...(folds ? { openKey: JSON.stringify([input.kind, m.key, userId, ...(finger === undefined ? [] : [finger])]) } : {}),
    };
    // Two presses at the same moment both find nothing open here. The database takes the first one
    // written and refuses the other, which comes round again and is answered with it — so the machine
    // is asked once. Once more after that only if the first one ended in between.
    let created: ItFpCommandDoc | null = null;
    for (let tries = 1; created === null; tries += 1) {
      const same = folds ? await ItFpCommandModel.findOne(sameOpen).sort({ createdAt: 1, _id: 1 }).lean<ItFpCommandDoc>().exec() : null;
      if (same !== null) return { command: toCommandDto(same, names), existing: true };
      if (input.kind === 'sync' || input.kind === 'set_time') await this.coolDown(m, input.kind, new Date());
      try {
        created = (await ItFpCommandModel.create(draft)).toObject() as ItFpCommandDoc;
      } catch (error) {
        if (!isDuplicateKey(error) || tries >= 3) throw error;
      }
    }
    await auditService.record({
      entityRef: commandRef(String(created._id)),
      action: 'create',
      changes: [
        { field: 'kind', old: null, new: input.kind },
        { field: 'machine', old: null, new: `${m.name} (${m.ip})` },
        ...(userId === null ? [] : [{ field: 'personId', old: null, new: userId }]),
        // What the command carries, as its branch server will be handed it.
        ...(params === null ? [] : [{ field: 'params', old: null, new: JSON.stringify(params) }]),
      ],
    });
    return { command: toCommandDto(created, names), existing: false };
  }

  /**
   * Take a machine off the dashboard when its branch server cannot be asked (it is offline): ECMS
   * forgets it. If that server reports the machine again later, it comes back — the branch is the
   * truth. While the server is online, «Delete machine» goes through the server instead.
   */
  async forgetMachine(ctx: AuthContext, key: string, scope: ScopeSelector): Promise<void> {
    const m = await this.visibleMachine(key, scope);
    const server = await ItFpServerModel.findOne({ serverId: m.serverId }).lean<ItFpServerDoc>().exec();
    if (isOnline(server)) {
      throw new BusinessRuleError(`The branch server of ${m.name} is online: delete the machine through it, so it is removed there too.`);
    }
    await ItFpMachineModel.updateOne({ key: m.key }, { $set: { isGone: true, goneAt: null, updatedBy: new Types.ObjectId(ctx.userId) } }).exec();
    const now = new Date();
    const unclaimed = { status: { $in: ['waiting', 'sent'] } };
    const asked = await ItFpCommandModel.find({ machineKey: m.key, ...unclaimed }).lean<ItFpCommandDoc[]>().exec();
    for (const c of asked) {
      const closed = await ItFpCommandModel.updateOne(
        { _id: c._id, ...unclaimed },
        { $set: { status: 'cancelled', message: 'The machine was removed from the dashboard.', finishedAt: now } },
      ).exec();
      if (closed.modifiedCount === 0) continue;
      await this.commandLost(c, `${m.name} was taken off the dashboard before the move was done. Start it again.`, now);
    }
    await auditService.record({
      entityRef: { moduleId: 'it', entityType: 'fingerprintMachine', entityId: String(m._id) },
      action: 'delete',
      changes: [{ field: 'machine', old: `${m.name} (${m.ip})`, new: null }],
    });
  }

  /**
   * A branch server within the reader's reach. With `forLink`, also a server not filed under any
   * branch yet when one of its machines is in their reach — so they can file it with «Link to
   * branch» (assignBranch decides whether they may); never for adding machines or sync times.
   */
  private async visibleServer(serverId: string, scope: ScopeSelector, forLink = false): Promise<ItFpServerDoc> {
    const s = await ItFpServerModel.findOne({ serverId }).lean<ItFpServerDoc>().exec();
    if (s === null) throw new NotFoundError('branch server not found');
    const visible = visibleBranches(scope);
    if (canSee(s.branchId, visible)) return s;
    // A server not filed under any branch yet is reachable by whoever can see one of its machines (the
    // list shows it to them the same way), so they can file it with «Link to branch».
    if (forLink && s.branchId === null && visible !== null && visible.length > 0) {
      const mine = await ItFpMachineModel.exists({ serverId, isGone: false, branchId: { $in: visible.map((b) => new Types.ObjectId(b)) } });
      if (mine !== null) return s;
    }
    throw new NotFoundError('branch server not found');
  }

  /** «adding machine»: a machine joins a branch server that already reports. The comm key stays there. */
  async addMachine(ctx: AuthContext, input: CreateItFpMachine, scope: ScopeSelector): Promise<ItFpCommandDto> {
    await ensure.commands();
    const s = await this.visibleServer(input.serverId, scope);
    if (!isOnline(s)) throw new BusinessRuleError(`The branch server ${s.name} is offline, so nothing can be added to it right now.`);
    const siblings = await ItFpMachineModel.find({ serverId: s.serverId, isGone: false }).select({ key: 1, name: 1, ip: 1, port: 1 }).lean<ItFpMachineDoc[]>().exec();
    if (siblings.some((m) => m.ip === input.ip && m.port === input.port)) throw new BusinessRuleError(`${s.name} already has a machine at ${input.ip}:${input.port}.`);
    if (input.commKeyFrom !== null && !siblings.some((m) => configIdOf(m.key) === input.commKeyFrom)) {
      throw new BusinessRuleError('Pick a machine of the same branch server to take the comm key from.');
    }
    const open = await ItFpCommandModel.findOne({ serverId: s.serverId, kind: 'add_machine', status: { $in: OPEN_STATUSES }, 'params.ip': input.ip, 'params.port': input.port })
      .lean<ItFpCommandDoc>()
      .exec();
    const names = await branchNames();
    if (open !== null) return toCommandDto(open, names);
    const by = new Types.ObjectId(ctx.userId);
    const created = await ItFpCommandModel.create({
      kind: 'add_machine',
      machineKey: `${s.serverId}:new`,
      serverId: s.serverId,
      branchId: s.branchId,
      machineName: input.name,
      userId: null,
      personName: null,
      params: { name: input.name, ip: input.ip, port: input.port, role: input.role, commKeyFrom: input.commKeyFrom },
      status: 'waiting',
      requestedByName: actorName(ctx),
      createdBy: by,
      updatedBy: by,
    });
    await auditService.record({
      entityRef: commandRef(String(created._id)),
      action: 'create',
      changes: [
        { field: 'kind', old: null, new: 'add_machine' },
        { field: 'server', old: null, new: s.name },
        { field: 'machine', old: null, new: `${input.name} (${input.ip}:${input.port})` },
      ],
    });
    return toCommandDto(created.toObject() as ItFpCommandDoc, names);
  }

  /**
   * «make modifications about the sync time that this branch put»: new automatic-sync times for a
   * branch server, carried out by that server on its next report (its connector takes them at once).
   */
  async setSchedule(ctx: AuthContext, serverId: string, input: UpdateItFpSchedule, scope: ScopeSelector): Promise<ItFpCommandDto> {
    await ensure.commands();
    const s = await this.visibleServer(serverId, scope);
    if (!isOnline(s)) throw new BusinessRuleError(`The branch server ${s.name} is offline, so its sync times can't be changed right now.`);
    if (s.schedule == null) {
      throw new BusinessRuleError(`${s.name} runs an older version that can't take sync times from ECMS. It gets the new version with the next automatic update.`);
    }
    const schedule = { times: [...input.times].sort(), onReconnect: input.onReconnect, live: input.live };
    const describe = (x: { times: string[]; onReconnect: boolean; live: boolean }) =>
      `${x.times.join(', ') || '—'}${x.onReconnect ? ' + on reconnect' : ''}${x.live ? ' + live' : ''}`;
    const by = new Types.ObjectId(ctx.userId);
    const created = await ItFpCommandModel.create({
      kind: 'set_schedule',
      machineKey: `${s.serverId}:new`,
      serverId: s.serverId,
      branchId: s.branchId,
      machineName: s.name,
      userId: null,
      personName: null,
      params: { schedule },
      status: 'waiting',
      requestedByName: actorName(ctx),
      createdBy: by,
      updatedBy: by,
    });
    await auditService.record({
      entityRef: commandRef(String(created._id)),
      action: 'create',
      changes: [
        { field: 'kind', old: null, new: 'set_schedule' },
        { field: 'server', old: null, new: s.name },
        { field: 'schedule', old: describe(s.schedule), new: describe(schedule) },
      ],
    });
    return toCommandDto(created.toObject() as ItFpCommandDoc, await branchNames());
  }

  /** File a branch server under an ECMS branch (null = automatic again: by its name, else its account). */
  async assignBranch(ctx: AuthContext, serverId: string, branchId: string | null, scope: ScopeSelector): Promise<ItFpServerDto> {
    const s = await this.visibleServer(serverId, scope, true);
    const names = await branchNames();
    if (branchId !== null && !names.has(branchId)) throw new NotFoundError('branch not found');
    const visible = visibleBranches(scope);
    if (branchId !== null && visible !== null && !visible.includes(branchId)) throw new NotFoundError('branch not found');
    // A reader who reaches an unfiled server through one of its machines files it only when every
    // machine on it that has a branch is in their reach: one branch's manager never draws another
    // branch's machines (their people, their HR registrations) into their own.
    if (s.branchId === null && visible !== null) {
      const mine = visible.filter(Types.ObjectId.isValid).map((b) => new Types.ObjectId(b));
      const elsewhere = await ItFpMachineModel.exists({ serverId, isGone: false, branchId: { $ne: null, $nin: mine } }).exec();
      if (elsewhere !== null) {
        throw new BusinessRuleError('This branch server also has machines of another branch. Someone who can see every branch has to link it.');
      }
    }
    const override = oid(branchId);
    const automatic = branchNamed(names, s.name);
    const [next, source]: [Types.ObjectId | null, ItFpBranchSource] =
      override !== null ? [override, 'manual'] : automatic !== null ? [automatic, 'name'] : [s.branchSource === 'account' ? s.branchId : null, s.branchSource === 'account' ? 'account' : null];
    await ItFpServerModel.updateOne(
      { serverId },
      { $set: { branchOverride: override, branchId: next, branchSource: source, updatedBy: new Types.ObjectId(ctx.userId) } },
    ).exec();
    // Machines HR has registered keep the branch of their registration; the others follow the server.
    await ItFpMachineModel.updateMany({ serverId, registered: false }, { $set: { branchId: next } }).exec();
    await auditService.record({
      entityRef: { moduleId: 'it', entityType: 'fingerprintServer', entityId: String(s._id) },
      action: 'update',
      changes: [{ field: 'branchId', old: s.branchId === null ? null : String(s.branchId), new: next === null ? null : String(next) }],
    });
    const fresh = await ItFpServerModel.findOne({ serverId }).lean<ItFpServerDoc>().exec();
    const machines = await ItFpMachineModel.find({ serverId, isGone: false }).select({ key: 1, name: 1, serverId: 1 }).lean<ItFpMachineDoc[]>().exec();
    return toServerDto(fresh ?? s, names, machines);
  }

  /**
   * «an employee moved to another branch … copy his data from this machine to the other machine».
   * Both machines must be in the reader's reach under the transfer grant, use the same fingerprint
   * algorithm, and have their servers online; the person must be on the old machine.
   */
  async transfer(ctx: AuthContext, input: CreateItFpTransfer, scope: ScopeSelector): Promise<ItFpTransferDto> {
    await Promise.all([ensure.commands(), ensure.transfers()]);
    if (!cryptoService.available()) {
      throw new BusinessRuleError('Moving fingerprints needs ECMS encryption to be set up (PLATFORM_ENCRYPTION_KEYS). Ask the ECMS administrator.');
    }
    const [from, to] = await Promise.all([this.visibleMachine(input.fromMachineKey, scope), this.visibleMachine(input.toMachineKey, scope)]);
    await Promise.all([this.onlineServer(from), this.onlineServer(to)]);
    if (!to.enabled) throw new BusinessRuleError(`${to.name} is turned off on its branch server.`);
    if (from.fpVersion === null || to.fpVersion === null) {
      throw new BusinessRuleError('The fingerprint algorithm of one of the machines is not known yet. Sync both machines once, then try again.');
    }
    if (from.fpVersion !== to.fpVersion) {
      throw new BusinessRuleError(`The machines use different fingerprint algorithms (${from.name}: ${from.fpVersion}.0, ${to.name}: ${to.fpVersion}.0). Fingerprints don't work across versions: the person has to register on the new machine.`);
    }
    const person = from.people.find((p) => p.id === input.userId);
    if (person === undefined) throw new BusinessRuleError(`ID ${input.userId} is not on ${from.name} (as of its last sync).`);
    const open = await ItFpTransferModel.findOne({
      userId: input.userId,
      toMachineKey: to.key,
      status: { $in: ['exporting', 'importing'] },
    })
      .select({ payload: 0 })
      .lean<ItFpTransferDoc>()
      .exec();
    const names = await branchNames();
    if (open !== null) return toTransferDto(open, names);

    const by = new Types.ObjectId(ctx.userId);
    const transfer = await ItFpTransferModel.create({
      userId: input.userId,
      personName: person.name,
      fromMachineKey: from.key,
      fromMachineName: from.name,
      fromBranchId: from.branchId,
      toMachineKey: to.key,
      toMachineName: to.name,
      toBranchId: to.branchId,
      status: 'exporting',
      message: 'Reading the person at the old branch…',
      requestedByName: actorName(ctx),
      createdBy: by,
      updatedBy: by,
    });
    const exported = await ItFpCommandModel.create({
      kind: 'export_person',
      machineKey: from.key,
      serverId: from.serverId,
      branchId: from.branchId,
      machineName: from.name,
      userId: input.userId,
      personName: person.name,
      status: 'waiting',
      transferId: transfer._id,
      requestedByName: actorName(ctx),
      createdBy: by,
      updatedBy: by,
    });
    await ItFpTransferModel.updateOne({ _id: transfer._id }, { $set: { exportCommandId: exported._id } }).exec();
    await auditService.record({
      entityRef: transferRef(String(transfer._id)),
      action: 'create',
      changes: [
        { field: 'personId', old: null, new: input.userId },
        { field: 'from', old: null, new: `${from.name} (${from.ip})` },
        { field: 'to', old: null, new: `${to.name} (${to.ip})` },
      ],
    });
    const fresh = await ItFpTransferModel.findById(transfer._id).select({ payload: 0 }).lean<ItFpTransferDoc>().exec();
    return toTransferDto(fresh ?? (transfer.toObject() as ItFpTransferDoc), names);
  }
}

// Moved to `fleet-shared.ts` when the leavers check arrived; still reachable here, where the
// dashboard's own spec and its callers have always looked for them.
export { visibleBranches, mostCommonBranch };

export const itFingerprintFleetService = new ItFingerprintFleetService();
