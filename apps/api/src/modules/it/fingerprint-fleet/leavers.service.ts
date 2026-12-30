// IT › Fingerprint machines › Leavers check — people on the machines who no longer work here.
//
// «A page where I run the leavers check myself any time, review the people it finds, remove them
// from the fingerprint machines with one click, and an automatic mode I can switch on or off»
// (owner, 2026-12-08). The rules that decide a row are in `leaver-match.ts`, pure and tested on
// their own; this file reads the facts, calls those rules, and acts on what a person decided.
//
// THREE THINGS THIS FILE REFUSES TO DO, each because of something seen in the real data.
//
//   1. IT NEVER STORES THE LIST. `scan()` rebuilds it from the machines' own people lists,
//      `hr_employees` and the attendance enrolments, every time the button is pressed. All three
//      move on their own — an exit is corrected, a leaver is rehired, a branch syncs — and a saved
//      list would be a fourth version of the facts, stale the moment it was written, and it is
//      what somebody would tick. Employee 100313 was rehired at 13:07 on the day the owner
//      reviewed his list, while he was still on it.
//
//   2. IT NEVER TRUSTS ECMS'S ENROLMENT HISTORY ABOUT WHO IS ON A MACHINE. 150 enrolments point at
//      one device for people the machine itself no longer holds. The machine's list is the truth
//      about the machine; the enrolment is only the truth about WHO an id is.
//
//   3. IT NEVER DELETES WITHOUT A BACKUP. Every removal reads the person's fingerprints off the
//      machine with `export_person` and seals them here first. No backup, no deletion — so a
//      rehire is put back with `import_person` instead of standing at the door while somebody
//      registers their fingers again. The backups are kept indefinitely, by the owner's
//      instruction: «keep fingerprint backups forever no expiry don't delete them automatically».
//
// AND THE SERVER CHECKS AGAIN AT THE PRESS. The page disables a checkbox and says why, which is
// courtesy; `remove()` runs the same rules over freshly read facts before it writes anything, and
// `advance()` runs them a third time at the moment the command is actually made — which is the one
// that matters, because a removal queued on Friday for a branch that returns on Monday is acted on
// three days after anybody looked at it.
import { Types } from 'mongoose';
import {
  IT_FP_CHECK_ROWS_MAX,
  IT_FP_LEAVER_GRACE_DAYS_DEFAULT,
  IT_FP_LEAVER_RUN_LIMIT_DEFAULT,
  IT_FP_PEOPLE_STALE_HOURS,
  IT_FP_REMOVAL_ACTIVE_STATUSES,
  IT_FP_REMOVAL_FINAL_STATUSES,
  IT_FP_REMOVAL_OPEN_STATUSES,
  itFpNobodyThere,
  itFpNoConnection,
  itFpNotInTime,
  itFpPutBackByAdmin,
  itFpPutBackFrom,
  itFpTookNobodyOff,
  itFpRemovalReason,
  itFpRemovalsAtOnce,
  itFpUnreachable,
  normalizeDeviceCode,
  type ItFpAgentResult,
  type ItFpCheckDto,
  type ItFpCheckMachineDto,
  type ItFpCheckSkippedDto,
  type ItFpLeaverBlockerDto,
  type ItFpLeaverEmployeeDto,
  type ItFpLeaverGroup,
  type ItFpLeaverPolicyDto,
  type ItFpLeaverRowDto,
  type ItFpMachineQueueDto,
  type ItFpMatchedByDto,
  type ItFpNameGuessDto,
  type ItFpRemovalDto,
  type ItFpRemovalOutcomeDto,
  type ItFpRemovalStatus,
  type ItFpRemovalsDto,
  type ItFpRemovalsLiveDto,
  type ItFpRemovalsLiveQuery,
  type ItFpRemovalsQuery,
  type ItFpRemovalsRetryDto,
  type ItFpRemovalsStoppedDto,
  type ItFpRetrySkip,
  type ItFpSweepReportDto,
  type RemoveItFpLeavers,
  type RetryItFpRemovals,
  type StopItFpRemovals,
  type UpdateItFpLeaverPolicy,
} from '@ecms/contracts';
import { logger } from '../../../infrastructure/logging/logger';
import { auditService } from '../../../platform/audit';
import { cryptoService } from '../../../platform/crypto/crypto.service';
import { BusinessRuleError, NotFoundError } from '../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../shared/types';
// HR's own surfaces (ADR-003): the device registry, the enrolment map, the punches, the
// quarantined rows an unlinked id leaves behind, and the employee registry.
import { AttendanceDeviceModel } from '../../hr/attendance/devices';
import { AttendanceEnrollmentModel } from '../../hr/attendance/enrollments';
import { AttendancePunchModel } from '../../hr/attendance/punches';
import { AttendanceQuarantineModel } from '../../hr/attendance/quarantine';
import { employeeRepository } from '../../hr/employee-management/employees';
import { collectionReady } from '../mobile-lines/ensure-collection';
import {
  ItFpCommandModel,
  ItFpLeaverPolicyModel,
  ItFpMachineModel,
  ItFpRemovalModel,
  ItFpServerModel,
  type ItFpCommandDoc,
  type ItFpLeaverPolicyDoc,
  type ItFpMachineDoc,
  type ItFpPersonSub,
  type ItFpRemovalDoc,
  type ItFpServerDoc,
} from './fleet.model';
import {
  actorName,
  branchFilter,
  branchNames,
  branchRef,
  endedUnheard,
  isOnline,
  OPEN_STATUSES,
  visibleBranches,
} from './fleet-shared';
import {
  graceEndsAt,
  inSelectAll,
  judgeMachinePerson,
  leaverBlockers,
  leaverGroup,
  leaverTags,
  machineIdAsEmployeeCode,
  mayRemoveAutomatically,
  nameLeads,
  type ItFpEmployeeFacts,
  type ItFpLeaverVerdict,
  type ItFpMachineFacts,
  type ItFpScanFacts,
} from './leaver-match';
import { isTheirOwn, MISSES_MAX, PACE_SAMPLE, PROBE_MS, queuePause, REMOVAL_STUCK_MS, RETRY_MS, secondsLeft, standsStill } from './removal-queue';

const STALE_MS = IT_FP_PEOPLE_STALE_HOURS * 3_600_000;
const OPEN: readonly string[] = IT_FP_REMOVAL_OPEN_STATUSES;
const FINAL: readonly string[] = IT_FP_REMOVAL_FINAL_STATUSES;
const ACTIVE: readonly string[] = IT_FP_REMOVAL_ACTIVE_STATUSES;
/** The ones that took somebody off: one that found its person off already never asked for a deletion. */
const TOOK_SOMEBODY = { status: 'done', $or: [{ deleteCommandId: { $ne: null } }, { backupAt: { $ne: null } }] };
const latest = (...at: (Date | null | undefined)[]): Date | null =>
  at.reduce<Date | null>((had, d) => (d != null && (had === null || d > had) ? d : had), null);
/** An employee's code as a machine may send it: it stores a number, so a leading zero is dropped. */
const badgeForms = (code: string | null): string[] => (code === null ? [] : [...new Set([code, code.replace(/^0+/, '')])]);
/** The branch server said how a command ended. One ECMS gave up on may still be carried out there. */
const ANSWERED: readonly string[] = ['succeeded', 'failed'];
/** Over without having taken anybody off, as far as ECMS was told. */
const ENDED_HERE: readonly string[] = ['cancelled', 'failed', 'skipped'];
/**
 * Neither refused by the machine nor dropped before it was asked: this deletion may have been
 * carried out. A branch server that restarted can carry out the same one twice and answer once.
 */
const mayHaveDeleted = (c: Pick<ItFpCommandDoc, 'status' | 'message' | 'handedAgain'>): boolean =>
  c.status !== 'failed' || c.handedAgain === true || itFpUnreachable(c.message) || itFpNobodyThere(c.message);
/** Two presses at the same moment: `ux_open_removal` let one through and refused the other. */
const refusedAsSecond = (err: unknown): boolean => (err as { code?: unknown } | null)?.code === 11000;
/** Handing out a server's removals takes well under this; a process that died half way lets go after it. */
const LEASE_MS = 60_000;
/** The most people one hand-out looks at, so a branch server's report is never kept waiting. */
const STEPS_PER_DRAIN = 60;
/** A command a removal names and nobody wrote in this long never will be. */
const NEVER_WRITTEN_MS = 5 * 60_000;
/** A finished run stays on the page this long. */
const RUN_SHOWN_MS = 24 * 3_600_000;
/** Fingerprints saved longer ago than this are not what a person is deleted on again. */
const BACKUP_GOOD_MS = 24 * 3_600_000;
/** How long after a removal ended the machine's list may still say that it went through. */
const SETTLE_MS = 30 * 24 * 3_600_000;
/** A branch server writes its own local time, and its clock may be off: as much as this. */
const BRANCH_CLOCK_MS = 4 * 3_600_000;
/** Somebody in progress when «Stop» was pressed has this long to be asked for the rest. */
const STOP_FINISH_MS = 15 * 60_000;
const STOPPED = 'Stopped by hand before its turn: this person stays on the machine.';
/** «Stop» lets whoever is in progress finish, not go on days later when a branch or a machine is back. */
const stoppedLongAgo = (r: Pick<ItFpRemovalDoc, 'stopAskedAt'>, now: Date): boolean =>
  r.stopAskedAt != null && now.getTime() - r.stopAskedAt.getTime() > STOP_FINISH_MS;
/** Changes are read again this far back: one written a moment ago may only now be visible. */
const LIVE_OVERLAP_MS = 5_000;

const ensure = {
  removals: collectionReady(ItFpRemovalModel),
  policy: collectionReady(ItFpLeaverPolicyModel),
};

const removalRef = (id: string) => ({ moduleId: 'it', entityType: 'fingerprintRemoval', entityId: id });
const policyRef = () => ({ moduleId: 'it', entityType: 'fingerprintLeaverPolicy', entityId: 'organization' });
/** The seal is bound to THIS removal: a backup opened for another one will not decrypt. */
const backupContext = (removalId: string) => `it_fp_removals:${removalId}:backup`;

/** The removals of whoever this text is part of: their id on the machine, their name or their code. */
const personFilter = (search: string): Record<string, unknown> => {
  const part = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  return { $or: [{ userId: part }, { personName: part }, { employeeCode: part }] };
};

export const rowKeyOf = (machineKey: string, personId: string): string => `${machineKey}|${personId}`;

/** What a removal's `export_person` must look like before it is sealed and counted as a backup. */
interface BackupPayload {
  fpVersion: number;
  person: { userId: string; name?: string | null };
  fingers: { fid: number; template: string }[];
}

export const isBackupPayload = (p: unknown): p is BackupPayload => {
  if (typeof p !== 'object' || p === null) return false;
  const x = p as Partial<BackupPayload>;
  return (
    typeof x.fpVersion === 'number' &&
    typeof x.person?.userId === 'string' &&
    /^[1-9][0-9]{0,8}$/.test(x.person.userId) &&
    (x.person.name == null || (typeof x.person.name === 'string' && x.person.name.length <= 80)) &&
    Array.isArray(x.fingers) &&
    x.fingers.length <= 10 &&
    x.fingers.every(
      (f) =>
        Number.isInteger(f?.fid) && f.fid >= 0 && f.fid <= 9 && typeof f.template === 'string' && f.template.length < 20_000,
    )
  );
};

/**
 * When ECMS last READ this machine's people list.
 *
 * `peopleAt` is the real answer and is written by `PUT /agent/people`. It is missing on every
 * machine that was last read before this field existed, and a branch server only sends the list
 * when its hash CHANGES — so waiting for the field to fill itself would make every quiet machine
 * look «never synced» indefinitely. The fallback is therefore the moment the list was in fact
 * current: that machine's last sync. A machine whose list was never stored at all has no answer,
 * and that one really is never-synced.
 */
export const peopleReadAt = (
  m: Pick<ItFpMachineDoc, 'peopleAt' | 'storedPeopleHash' | 'lastSync' | 'createdAt'>,
): Date | null => {
  if (m.peopleAt != null) return m.peopleAt;
  if (m.storedPeopleHash === null || m.storedPeopleHash === undefined) return null;
  const at = m.lastSync?.at ?? null;
  // A stored list with no sync time: we know it exists and not when it was read, so it is dated as
  // early as it possibly could be. That reads as stale and asks for a sync, which is the honest ask.
  return at === null ? (m.createdAt ?? null) : new Date(at);
};

/**
 * Everyone the machine holds, with adminness taken from the live `admins` list.
 *
 * `people` is only refreshed when its hash changes, while `admins` rides every report — so a
 * person made an admin an hour ago is still `admin: false` in `people`. Reading the two together
 * is what stops the check offering to delete an admin whose row has not caught up.
 */
export const machinePeople = (m: Pick<ItFpMachineDoc, 'people' | 'admins'>): ItFpPersonSub[] => {
  const adminIds = new Set((m.admins ?? []).map((a) => a.id));
  const out = new Map<string, ItFpPersonSub>();
  for (const p of m.people ?? []) out.set(p.id, { ...p, admin: p.admin || adminIds.has(p.id) });
  for (const a of m.admins ?? []) if (!out.has(a.id)) out.set(a.id, { ...a, admin: true });
  return [...out.values()];
};

type EmployeeFactsRow = {
  _id: Types.ObjectId;
  code: string;
  status: string;
  branchId?: Types.ObjectId | null;
  exit?: { type: string; effectiveDate: Date } | null;
  personal?: { fullNameAr?: string; fullNameEn?: string | null; nationalId?: string | null };
};

const factsOf = (e: EmployeeFactsRow): ItFpEmployeeFacts => ({
  id: String(e._id),
  code: e.code,
  status: e.status,
  nationalId: e.personal?.nationalId ?? null,
  exit: e.exit == null ? null : { type: e.exit.type, effectiveDate: e.exit.effectiveDate ?? null },
});

/**
 * One scanned row: the DTO the page gets, and the facts the rules were given to produce it.
 *
 * Both halves travel together for one reason — `remove()` and the nightly sweep must judge a row
 * by exactly what `check()` judged it by. A second implementation of «may this person go?» reading
 * the DTO back would be a copy of the rules that drifts, and the day it drifted somebody would be
 * deleted off a door. So there is one scan, and three callers of it.
 */
interface ScanRow {
  row: ItFpLeaverRowDto;
  /** An admin let the automatic mode have them again after putting them back, and nobody has asked since. */
  autoCleared: boolean;
  verdict: ItFpLeaverVerdict;
  person: ItFpPersonSub;
  machine: ItFpMachineDoc;
  machineFacts: ItFpMachineFacts;
  scans: ItFpScanFacts;
}

interface ScanResult {
  rows: ScanRow[];
  dto: ItFpCheckDto;
  policy: ItFpLeaverPolicyDto;
  now: Date;
}

/**
 * The facts a removal row is written from. Deliberately not a `ScanRow`: the exit event has to
 * write one before the employee document has even been saved, so it has no scan to draw on, and
 * both writers must produce the same row.
 */
interface RemovalTarget {
  machineKey: string;
  machineName: string;
  serverId: string;
  branchId: Types.ObjectId | null;
  personId: string;
  personName: string | null;
  employeeId: string | null;
  employeeCode: string | null;
  matchedBy: ItFpMatchedByDto | null;
  serverOnline: boolean;
}

/** The few facts a refusal message prints. A removal row can produce one; so can a scanned row. */
interface BlockedPerson {
  personId: string;
  personName: string | null;
  machineName: string;
  employeeCode: string | null;
  employeeStatus: string | null;
  lastScanAt: string | null;
}

const blockedFromRow = (row: ItFpLeaverRowDto): BlockedPerson => ({
  personId: row.personId,
  personName: row.personName,
  machineName: row.machineName,
  employeeCode: row.employee?.code ?? null,
  employeeStatus: row.employee?.status ?? null,
  lastScanAt: row.lastScanAt,
});

const targetOf = (hit: ScanRow): RemovalTarget => ({
  machineKey: hit.row.machineKey,
  machineName: hit.row.machineName,
  serverId: hit.machine.serverId,
  branchId: hit.machine.branchId,
  personId: hit.row.personId,
  personName: hit.row.personName,
  employeeId: hit.row.employee?.id ?? null,
  employeeCode: hit.row.employee?.code ?? null,
  matchedBy: hit.row.matchedBy,
  serverOnline: hit.row.serverOnline,
});

class ItFpLeaversService {
  // ── The check ─────────────────────────────────────────────────────────────────────────────

  /** Rebuild the list, now, for the branches this reader can see. Nothing is written. */
  async check(scope: ScopeSelector): Promise<ItFpCheckDto> {
    return (await this.scan(visibleBranches(scope))).dto;
  }

  /**
   * The one computation behind the page, the press and the sweep. `visible` is null for the whole
   * fleet (an organization-wide reader, and the nightly sweep, which answers to nobody's scope).
   */
  private async scan(visible: string[] | null): Promise<ScanResult> {
    const now = new Date();
    await Promise.all([ensure.removals(), ensure.policy()]);
    const [all, names, policy] = await Promise.all([
      ItFpMachineModel.find(branchFilter<ItFpMachineDoc>('branchId', visible)).sort({ name: 1 }).lean<ItFpMachineDoc[]>().exec(),
      branchNames(),
      this.policy(),
    ]);
    const servers = await ItFpServerModel.find({ serverId: { $in: [...new Set(all.map((m) => m.serverId))] } })
      .lean<ItFpServerDoc[]>()
      .exec();
    const serverById = new Map(servers.map((s) => [s.serverId, s]));

    // 1. Which machines can be looked inside at all, and why the rest cannot.
    const skipped: ItFpCheckSkippedDto[] = [];
    const usable: { m: ItFpMachineDoc; people: ItFpPersonSub[]; readAt: Date }[] = [];
    for (const m of all) {
      const ref = { machineKey: m.key, machineName: m.name, branch: branchRef(names, m.branchId) };
      if (m.isGone) {
        skipped.push({ ...ref, reason: 'gone' });
        continue;
      }
      const readAt = peopleReadAt(m);
      if (readAt === null) {
        skipped.push({ ...ref, reason: 'neverSynced' });
        continue;
      }
      const people = machinePeople(m);
      if (people.length === 0) {
        skipped.push({ ...ref, reason: 'empty' });
        continue;
      }
      usable.push({ m, people, readAt });
    }

    // 2. Who each id is — the enrolment first, then the code rule.
    const deviceCodes = [
      ...new Set(usable.map((u) => u.m.deviceCode).filter((c): c is string => c !== null).map(normalizeDeviceCode)),
    ];
    const devices = await AttendanceDeviceModel.find({ code: { $in: deviceCodes }, isDeleted: false })
      .select({ code: 1 })
      .lean<{ _id: Types.ObjectId; code: string }[]>()
      .exec();
    const deviceIdByCode = new Map(devices.map((d) => [d.code, d._id]));
    const enrollments =
      devices.length === 0
        ? []
        : await AttendanceEnrollmentModel.find({ deviceId: { $in: devices.map((d) => d._id) } })
            .select({ deviceId: 1, enrollmentNo: 1, employeeId: 1 })
            .lean<{ deviceId: Types.ObjectId; enrollmentNo: string; employeeId: Types.ObjectId }[]>()
            .exec();
    /** `<deviceId>|<enrollmentNo>` → employee id. A STORED FACT, per device, never derived. */
    const enrolled = new Map(enrollments.map((e) => [`${String(e.deviceId)}|${e.enrollmentNo}`, String(e.employeeId)]));

    const padded = new Map<string, string>(); // machine person id → the code it would be
    for (const u of usable) {
      for (const p of u.people) {
        const code = machineIdAsEmployeeCode(p.id);
        if (code !== null) padded.set(p.id, code);
      }
    }
    // Soft-deleted rows INCLUDED: the question is whose finger this is, and a record HR removed is
    // still the answer. Leaving them out would turn a leaver into an «unknown» nobody may act on.
    const byCodeRows = (await employeeRepository.findByCodesAnyStateSystem([
      ...new Set(padded.values()),
    ])) as unknown as EmployeeFactsRow[];
    const byCode = new Map(byCodeRows.map((e) => [e.code, e]));
    const enrolledIds = [...new Set([...enrolled.values()])];
    // `findFactsByIdsSystem`, NOT `findIdentityFactsByIdsSystem`: that one's projection carries no
    // `status`, so every enrolment-matched person read back as «still employed» and silently left
    // the list. See the repository's own note.
    const enrolledRows =
      enrolledIds.length === 0
        ? []
        : ((await employeeRepository.findFactsByIdsSystem(enrolledIds)) as unknown as EmployeeFactsRow[]);
    const byId = new Map(enrolledRows.map((e) => [String(e._id), e]));

    const deviceOf = (m: ItFpMachineDoc): Types.ObjectId | null =>
      m.deviceCode === null ? null : (deviceIdByCode.get(normalizeDeviceCode(m.deviceCode)) ?? null);
    const matchOf = (m: ItFpMachineDoc, personId: string) => {
      const device = deviceOf(m);
      const byEnrollmentRow = device === null ? undefined : byId.get(enrolled.get(`${String(device)}|${personId}`) ?? '');
      return { byEnrollmentRow, byCodeRow: byCode.get(padded.get(personId) ?? '') };
    };

    // 3. «Is this person employed somewhere else?» — one query for every matched national id.
    const matchedNationalIds = new Set<string>();
    for (const u of usable) {
      for (const p of u.people) {
        const { byEnrollmentRow, byCodeRow } = matchOf(u.m, p.id);
        const e = byEnrollmentRow ?? byCodeRow;
        const nid = e?.personal?.nationalId ?? null;
        if (e !== undefined && e.status === 'exited' && nid !== null) matchedNationalIds.add(nid);
      }
    }
    const liveRows =
      matchedNationalIds.size === 0
        ? []
        : ((await employeeRepository.findLiveByNationalIdsSystem([...matchedNationalIds])) as unknown as EmployeeFactsRow[]);
    const liveByNationalId = new Map<string, EmployeeFactsRow>();
    for (const r of liveRows) {
      const nid = r.personal?.nationalId ?? null;
      if (nid !== null && !liveByNationalId.has(nid)) liveByNationalId.set(nid, r);
    }

    // 4. The verdicts. Only the rows that are LISTED go any further.
    type Draft = {
      u: (typeof usable)[number];
      person: ItFpPersonSub;
      verdict: ItFpLeaverVerdict;
      group: ItFpLeaverGroup;
      employee: EmployeeFactsRow | undefined;
    };
    const drafts: Draft[] = [];
    const perMachine = new Map<string, { leavers: number; recentExits: number; unknown: number }>();
    for (const u of usable) {
      perMachine.set(u.m.key, { leavers: 0, recentExits: 0, unknown: 0 });
      for (const person of u.people) {
        const { byEnrollmentRow, byCodeRow } = matchOf(u.m, person.id);
        const matched = byEnrollmentRow ?? byCodeRow;
        const nid = matched?.personal?.nationalId ?? null;
        const live = matched !== undefined && nid !== null ? (liveByNationalId.get(nid) ?? null) : null;
        const verdict = judgeMachinePerson({
          byEnrollment: byEnrollmentRow === undefined ? null : factsOf(byEnrollmentRow),
          byCode: byCodeRow === undefined ? null : factsOf(byCodeRow),
          // The live record must be a DIFFERENT row: the matched one is exited by definition here.
          liveElsewhere: live !== null && String(live._id) !== String(matched?._id) ? factsOf(live) : null,
        });
        const group = leaverGroup(verdict, now);
        if (group === null) continue;
        const counts = perMachine.get(u.m.key);
        if (counts !== undefined) {
          if (group === 'leaver') counts.leavers += 1;
          else if (group === 'recentExit') counts.recentExits += 1;
          else counts.unknown += 1;
        }
        drafts.push({ u, person, verdict, group, employee: matched });
      }
    }
    const truncated = drafts.length > IT_FP_CHECK_ROWS_MAX;
    const listed = truncated ? drafts.slice(0, IT_FP_CHECK_ROWS_MAX) : drafts;
    if (truncated) {
      logger.warn(
        { rows: drafts.length, cap: IT_FP_CHECK_ROWS_MAX },
        'fingerprint leavers check: more rows than the cap, the answer is truncated',
      );
    }

    // 5. The last scan of every listed row — the only evidence about TODAY rather than the file.
    const scansByRow = await this.lastScans(
      listed.map((d) => ({
        machineKey: d.u.m.key,
        deviceCode: d.u.m.deviceCode,
        personId: d.person.id,
        employeeId: d.employee === undefined ? null : String(d.employee._id),
        employeeCode: d.employee?.code ?? null,
      })),
    );

    // 6. A name as a lead on the unknowns — read only when there are unknowns to lead anywhere.
    const leadsByRow = await this.nameLeadsFor(listed.filter((d) => d.group === 'unknown'));

    // 7. The removals already asked for these rows.
    const removalsByRow = await this.removalsByRow(
      listed.map((d) => ({ machineKey: d.u.m.key, userId: d.person.id })),
      names,
    );

    const scanRows: ScanRow[] = listed.map((d) => {
      const key = rowKeyOf(d.u.m.key, d.person.id);
      const server = serverById.get(d.u.m.serverId);
      const machineFacts: ItFpMachineFacts = {
        serverOnline: isOnline(server, now.getTime()),
        enabled: d.u.m.enabled,
        peopleAt: d.u.readAt,
      };
      const scans = scansByRow.get(key) ?? { lastScanAt: null, lastScanOnMachineAt: null };
      const leads = leadsByRow.get(key) ?? [];
      const row: ItFpLeaverRowDto = {
        rowKey: key,
        group: d.group,
        machineKey: d.u.m.key,
        machineName: d.u.m.name,
        serverName: server?.name ?? '—',
        serverOnline: machineFacts.serverOnline,
        branch: branchRef(names, d.u.m.branchId),
        personId: d.person.id,
        personName: d.person.name,
        admin: d.person.admin,
        matchedBy: d.verdict.kind === 'unknown' ? null : (d.verdict.matchedBy as ItFpMatchedByDto),
        employee: d.employee === undefined ? null : this.employeeDto(d.employee, names, now),
        lastScanOnMachineAt: scans.lastScanOnMachineAt?.toISOString() ?? null,
        lastScanAt: scans.lastScanAt?.toISOString() ?? null,
        blockers: leaverBlockers({ verdict: d.verdict, person: d.person, machine: machineFacts, scans, now }),
        tags: leaverTags({ verdict: d.verdict, person: d.person, scans, nameLeadCount: leads.length, now }),
        nameGuesses: leads,
        peopleAt: d.u.readAt.toISOString(),
        removal: removalsByRow.get(key)?.removal ?? null,
        autoHold: removalsByRow.get(key)?.autoHold ?? null,
      };
      return { row, autoCleared: removalsByRow.get(key)?.autoCleared ?? false, verdict: d.verdict, person: d.person, machine: d.u.m, machineFacts, scans };
    });

    // The page shows the sections in this order, and each section in the order a person reads it:
    // the longest gone first, and the unknown ids by their number.
    const order: Record<ItFpLeaverGroup, number> = { leaver: 0, recentExit: 1, unknown: 2 };
    scanRows.sort(
      ({ row: a }, { row: b }) =>
        order[a.group] - order[b.group] ||
        (b.employee?.exitDate ?? '').localeCompare(a.employee?.exitDate ?? '') ||
        Number(a.personId) - Number(b.personId) ||
        a.machineName.localeCompare(b.machineName),
    );
    const rows = scanRows.map((s) => s.row);

    const exitYears = new Map<number, number>();
    for (const r of rows) {
      const year = r.employee?.exitDate == null ? null : Number(r.employee.exitDate.slice(0, 4));
      if (year !== null && Number.isFinite(year)) exitYears.set(year, (exitYears.get(year) ?? 0) + 1);
    }
    const machines: ItFpCheckMachineDto[] = usable.map((u) => {
      const counts = perMachine.get(u.m.key) ?? { leavers: 0, recentExits: 0, unknown: 0 };
      return {
        machineKey: u.m.key,
        machineName: u.m.name,
        branch: branchRef(names, u.m.branchId),
        serverOnline: isOnline(serverById.get(u.m.serverId), now.getTime()),
        people: u.people.length,
        ...counts,
        peopleAt: u.readAt.toISOString(),
        lastSyncAt: u.m.lastSync?.at ?? null,
        stale: now.getTime() - u.readAt.getTime() > STALE_MS,
      };
    });

    const dto: ItFpCheckDto = {
      rows,
      totals: {
        leavers: rows.filter((r) => r.group === 'leaver').length,
        recentExits: rows.filter((r) => r.group === 'recentExit').length,
        unknown: rows.filter((r) => r.group === 'unknown').length,
        unknownScanning: rows.filter((r) => r.tags.includes('scanningNow')).length,
        testEntries: rows.filter((r) => r.tags.includes('testEntry')).length,
        ready: rows.filter((r) => inSelectAll(r.group, r.blockers)).length,
        blocked: rows.filter((r) => r.blockers.length > 0).length,
        machines: new Set(rows.map((r) => r.machineKey)).size,
        branches: new Set(rows.map((r) => r.branch.id ?? `server:${r.serverName}`)).size,
        byEnrollment: rows.filter((r) => r.matchedBy === 'enrollment').length,
        byCode: rows.filter((r) => r.matchedBy === 'code').length,
      },
      exitYears: [...exitYears.entries()].map(([year, count]) => ({ year, count })).sort((a, b) => b.year - a.year),
      machines,
      skipped,
      truncated,
      checkedAt: now.toISOString(),
      policy,
    };
    return { rows: scanRows, dto, policy, now };
  }

  private employeeDto(
    e: EmployeeFactsRow,
    names: Map<string, { ar: string; en: string }>,
    now: Date,
  ): ItFpLeaverEmployeeDto {
    const exitDate = e.exit?.effectiveDate ?? null;
    return {
      id: String(e._id),
      code: e.code,
      name: { ar: e.personal?.fullNameAr ?? '', en: e.personal?.fullNameEn ?? null },
      branch: branchRef(names, e.branchId ?? null),
      status: e.status,
      exitType: e.exit?.type ?? null,
      exitDate: exitDate === null ? null : exitDate.toISOString().slice(0, 10),
      daysSinceExit: exitDate === null ? null : Math.floor((now.getTime() - exitDate.getTime()) / 86_400_000),
      nationalIdKnown: (e.personal?.nationalId ?? null) !== null,
    };
  }

  /**
   * The last scan behind each listed row, two ways: anywhere, and on this machine.
   *
   * A MATCHED person is read from the punches by employee id, which is exact. BESIDE THAT, every
   * id is looked for in the quarantine, where the import leaves a scan HR cannot place: an UNKNOWN
   * id has no employee (101889 and 101261 were found walking in daily with no ECMS record at all),
   * and somebody matched by code only, or whose link HR took off, scans every morning without one
   * punch to show for it, on this machine or under their own code on another. Both reads are bounded
   * by the ids actually listed, not by the machines' whole people lists.
   */
  private async lastScans(
    rows: { machineKey: string; deviceCode: string | null; personId: string; employeeId: string | null; employeeCode: string | null }[],
  ): Promise<Map<string, ItFpScanFacts>> {
    const out = new Map<string, ItFpScanFacts>();
    const employeeIds = [...new Set(rows.map((r) => r.employeeId).filter((id): id is string => id !== null))];
    const deviceCodes = [...new Set(rows.map((r) => r.deviceCode).filter((c): c is string => c !== null))];
    // A device code is stored on a punch as the import sent it, so the same code can differ in
    // case between the two collections. Every spelling of it is asked for rather than assumed.
    const codeForms = [...new Set(deviceCodes.flatMap((c) => [c, c.toUpperCase(), c.toLowerCase(), normalizeDeviceCode(c)]))];

    // Both reads ride `ix_employee_at` ({employeeId, at}) and never touch a document: the index
    // carries the only two fields the group needs, so this is an index scan over the listed
    // people's punches rather than a collection walk.
    const anywhere =
      employeeIds.length === 0
        ? []
        : await AttendancePunchModel.aggregate<{ _id: Types.ObjectId; at: Date }>([
            { $match: { employeeId: { $in: employeeIds.map((id) => new Types.ObjectId(id)) } } },
            { $group: { _id: '$employeeId', at: { $max: '$at' } } },
          ]).exec();
    const anywhereBy = new Map(anywhere.map((r) => [String(r._id), r.at]));

    const onDevice =
      employeeIds.length === 0 || codeForms.length === 0
        ? []
        : await AttendancePunchModel.aggregate<{ _id: { e: Types.ObjectId; d: string }; at: Date }>([
            {
              $match: {
                employeeId: { $in: employeeIds.map((id) => new Types.ObjectId(id)) },
                deviceId: { $in: codeForms },
              },
            },
            { $group: { _id: { e: '$employeeId', d: '$deviceId' }, at: { $max: '$at' } } },
          ]).exec();
    const onDeviceBy = new Map<string, Date>();
    for (const r of onDevice) {
      const key = `${String(r._id.e)}|${normalizeDeviceCode(r._id.d)}`;
      const have = onDeviceBy.get(key);
      if (have === undefined || r.at > have) onDeviceBy.set(key, r.at);
    }

    // On every device there is, not only on the machines being read: checked again alone, right
    // before the deletion, a person must be told by the same scans the whole check saw. Named one
    // by one, they let the read ride `ix_device_enrollment_status`.
    const quarantined =
      rows.length === 0
        ? []
        : await AttendanceQuarantineModel.aggregate<{ _id: { n: string; d: string }; at: Date }>([
            {
              $match: {
                deviceId: { $in: await AttendanceQuarantineModel.distinct('deviceId').exec() },
                enrollmentNo: { $in: [...new Set(rows.flatMap((r) => [r.personId, ...badgeForms(r.employeeCode)]))] },
              },
            },
            // One stamped by a clock that runs ahead is held too, and nobody scanned after ECMS saw it.
            { $group: { _id: { n: '$enrollmentNo', d: '$deviceId' }, at: { $max: { $min: ['$at', '$firstSeenAt'] } } } },
          ]).exec();
    const quarantinedBy = new Map<string, Date>();
    const quarantinedAnywhere = new Map<string, Date>();
    for (const r of quarantined) {
      const onThis = `${r._id.n}|${normalizeDeviceCode(r._id.d)}`;
      const had = quarantinedBy.get(onThis);
      if (had === undefined || r.at > had) quarantinedBy.set(onThis, r.at);
      const ever = quarantinedAnywhere.get(r._id.n);
      if (ever === undefined || r.at > ever) quarantinedAnywhere.set(r._id.n, r.at);
    }

    for (const r of rows) {
      const code = r.deviceCode === null ? null : normalizeDeviceCode(r.deviceCode);
      const onMachine =
        code === null
          ? null
          : latest(r.employeeId === null ? undefined : onDeviceBy.get(`${r.employeeId}|${code}`), quarantinedBy.get(`${r.personId}|${code}`));
      // Their own code, or an id nobody has claimed, is looked for on every machine. An id HR gave
      // them on this one alone can be somebody else's on another.
      const theirs = r.employeeCode === null ? [r.personId] : badgeForms(r.employeeCode);
      out.set(rowKeyOf(r.machineKey, r.personId), {
        lastScanAt: latest(
          r.employeeId === null ? undefined : anywhereBy.get(r.employeeId),
          ...theirs.map((id) => quarantinedAnywhere.get(id)),
          onMachine,
        ),
        lastScanOnMachineAt: onMachine,
      });
    }
    return out;
  }

  /**
   * Employees an unknown person's NAME could mean.
   *
   * Read once, for every unknown row together, and only when there is at least one — the names are
   * folded in memory because the rule (hamza, ta-marbuta and the alef variants as one letter,
   * spaces dropped, the machine's name as a PREFIX of the file's) is not an expression the
   * database can index.
   */
  private async nameLeadsFor(
    unknowns: { u: { m: ItFpMachineDoc }; person: ItFpPersonSub }[],
  ): Promise<Map<string, ItFpNameGuessDto[]>> {
    const out = new Map<string, ItFpNameGuessDto[]>();
    const named = unknowns.filter((d) => (d.person.name ?? '').trim() !== '');
    if (named.length === 0) return out;
    const staff = (await employeeRepository.listNamesForMatchSystem()) as unknown as EmployeeFactsRow[];
    const index = staff.map((e) => ({
      employeeId: String(e._id),
      code: e.code,
      status: e.status,
      nameAr: e.personal?.fullNameAr ?? '',
      nameEn: e.personal?.fullNameEn ?? null,
    }));
    for (const d of named) {
      const hits = nameLeads(d.person.name, index).slice(0, 5);
      if (hits.length === 0) continue;
      out.set(
        rowKeyOf(d.u.m.key, d.person.id),
        hits.map((h) => ({ employeeId: h.employeeId, code: h.code, name: h.nameAr || (h.nameEn ?? ''), status: h.status })),
      );
    }
    return out;
  }

  /**
   * What was already asked for each of these rows: the newest removal, one on its way before any
   * other, and whether an admin put the person back on purpose (which stops the automatic mode).
   */
  private async removalsByRow(
    rows: { machineKey: string; userId: string }[],
    names: Map<string, { ar: string; en: string }>,
  ): Promise<Map<string, Pick<ItFpLeaverRowDto, 'removal' | 'autoHold'> & Pick<ScanRow, 'autoCleared'>>> {
    const out = new Map<string, Pick<ItFpLeaverRowDto, 'removal' | 'autoHold'> & Pick<ScanRow, 'autoCleared'>>();
    if (rows.length === 0) return out;
    // Two `$in`s rather than an `$or` of up to five thousand pairs: the wide `$or` is what a
    // planner gives up on, and the cross-product it admits (a person listed on another machine) is
    // thrown away by the exact row-key check below, which costs nothing.
    const wanted = new Set(rows.map((r) => rowKeyOf(r.machineKey, r.userId)));
    const docs = await ItFpRemovalModel.find({
      machineKey: { $in: [...new Set(rows.map((r) => r.machineKey))] },
      userId: { $in: [...new Set(rows.map((r) => r.userId))] },
    })
      .select({ backup: 0 })
      .sort({ createdAt: -1 })
      .lean<ItFpRemovalDoc[]>()
      .exec();
    const wentThrough = new Map<string, ItFpRemovalDto[]>();
    for (const d of docs) {
      const key = rowKeyOf(d.machineKey, d.userId);
      if (!wanted.has(key)) continue;
      const dto = this.removalDto(d, names);
      const have = out.get(key) ?? { removal: null, autoHold: null, autoCleared: false };
      // Newest first, and an OPEN one always wins: a finished attempt from last month must not
      // hide the removal that is on its way right now.
      if (have.removal === null || (FINAL.includes(have.removal.status) && OPEN.includes(d.status))) have.removal = dto;
      // One that found them off the machine already gives way to the one that took them off.
      else if (itFpTookNobodyOff(have.removal) && d.status === 'done') have.removal = dto;
      if (d.status === 'done') wentThrough.set(key, [...(wentThrough.get(key) ?? []), dto]);
      out.set(key, have);
    }
    // The ones that WENT THROUGH say whether they are back on purpose. One that failed or was
    // stopped since then took nobody off, so it changes nothing about that.
    for (const [key, did] of wentThrough) {
      const from = itFpPutBackFrom(did);
      const have = out.get(key);
      if (from === null || have === undefined || have.removal === null) continue;
      const cleared = from.autoSkipClearedAt;
      have.autoHold = this.holdOf(from);
      have.autoCleared =
        cleared !== null && FINAL.includes(have.removal.status) && (from.id === have.removal.id || cleared > have.removal.createdAt);
    }
    return out;
  }

  private holdOf(r: ItFpRemovalDto): ItFpLeaverRowDto['autoHold'] {
    if (!itFpPutBackByAdmin(r)) return null;
    const last = r.restoredAt === null ? r.earlierRestores.at(-1) : { at: r.restoredAt, by: r.restoredBy };
    return { removalId: r.id, at: last?.at ?? null, by: last?.by?.name ?? null };
  }

  private removalDto(d: ItFpRemovalDoc, names: Map<string, { ar: string; en: string }>): ItFpRemovalDto {
    return {
      id: String(d._id),
      machineKey: d.machineKey,
      machineName: d.machineName,
      branch: branchRef(names, d.branchId),
      userId: d.userId,
      personName: d.personName,
      employeeId: d.employeeId === null ? null : String(d.employeeId),
      employeeCode: d.employeeCode,
      matchedBy: d.matchedBy === null ? null : (d.matchedBy as ItFpMatchedByDto),
      status: d.status as ItFpRemovalStatus,
      source: d.source === 'auto' ? 'auto' : 'manual',
      message: d.message,
      reason: itFpRemovalReason(d.message),
      detail: d.detail ?? null,
      attempts: d.attempts,
      startedAt: d.startedAt?.toISOString() ?? null,
      dueAt: d.dueAt?.toISOString() ?? null,
      backupAt: d.backupAt?.toISOString() ?? null,
      backupFingers: d.backupFingers,
      requestedBy: { id: d.createdBy === null ? '' : String(d.createdBy), name: d.requestedByName },
      restoredAt: d.restoredAt?.toISOString() ?? null,
      restoredBy:
        d.restoredAt === null
          ? null
          : { id: d.restoredByUserId === null ? '' : String(d.restoredByUserId), name: d.restoredByName },
      restoring: d.status === 'done' && d.restoreCommandId !== null && d.restoredAt === null,
      earlierRestores: (d.earlierRestores ?? []).map((x) => ({
        at: x.at.toISOString(),
        by: { id: x.userId === null ? '' : String(x.userId), name: x.name },
      })),
      autoSkipClearedAt: d.autoSkipClearedAt?.toISOString() ?? null,
      autoSkipClearedBy:
        d.autoSkipClearedAt == null
          ? null
          : { id: d.autoSkipClearedByUserId === null ? '' : String(d.autoSkipClearedByUserId), name: d.autoSkipClearedByName },
      createdAt: d.createdAt.toISOString(),
      finishedAt: d.finishedAt?.toISOString() ?? null,
    };
  }

  // ── The automatic mode's policy ───────────────────────────────────────────────────────────

  /** The policy as it stands. It SHIPS OFF: nothing here turns it on by itself. */
  async policy(): Promise<ItFpLeaverPolicyDto> {
    await ensure.policy();
    const doc = await ItFpLeaverPolicyModel.findOne({ scope: 'organization' }).lean<ItFpLeaverPolicyDoc>().exec();
    if (doc === null) {
      return {
        enabled: false,
        graceDays: IT_FP_LEAVER_GRACE_DAYS_DEFAULT,
        runLimit: IT_FP_LEAVER_RUN_LIMIT_DEFAULT,
        dryRun: false,
        branchIds: [],
        updatedAt: null,
        updatedBy: null,
      };
    }
    return {
      enabled: doc.enabled,
      graceDays: doc.graceDays,
      runLimit: doc.runLimit,
      dryRun: doc.dryRun,
      branchIds: (doc.branchIds ?? []).map(String),
      updatedAt: doc.updatedAt?.toISOString() ?? null,
      updatedBy: { id: doc.updatedBy === null ? '' : String(doc.updatedBy), name: doc.updatedByName },
    };
  }

  /**
   * Change the policy. Audited field by field, because «who turned this on, and when» is the first
   * question anybody will ask the day it removes somebody it should not have.
   */
  async setPolicy(ctx: AuthContext, input: UpdateItFpLeaverPolicy): Promise<ItFpLeaverPolicyDto> {
    await ensure.policy();
    const before = await this.policy();
    const by = new Types.ObjectId(ctx.userId);
    await ItFpLeaverPolicyModel.updateOne(
      { scope: 'organization' },
      {
        $set: {
          enabled: input.enabled,
          graceDays: input.graceDays,
          runLimit: input.runLimit,
          dryRun: input.dryRun,
          branchIds: input.branchIds.map((b) => new Types.ObjectId(b)),
          updatedByName: actorName(ctx),
          updatedBy: by,
        },
        $setOnInsert: { createdBy: by, scope: 'organization' },
      },
      { upsert: true },
    ).exec();
    const after = await this.policy();
    const changes = (
      [
        ['enabled', String(before.enabled), String(after.enabled)],
        ['graceDays', String(before.graceDays), String(after.graceDays)],
        ['runLimit', String(before.runLimit), String(after.runLimit)],
        ['dryRun', String(before.dryRun), String(after.dryRun)],
        ['branchIds', before.branchIds.join(','), after.branchIds.join(',')],
      ] as const
    )
      .filter(([, old, now]) => old !== now)
      .map(([field, old, now]) => ({ field, old, new: now }));
    if (changes.length > 0) {
      await auditService.record({ entityRef: policyRef(), action: 'settingChanged', changes });
    }
    return after;
  }

  // ── Removing, by hand ─────────────────────────────────────────────────────────────────────

  /**
   * «Remove selected.» One item is one person on one machine.
   *
   * THE LIST IS RE-READ HERE, from the database, before anything is written — the same `scan()`
   * the page called, run again at this moment. So the rules are applied to the facts as they are
   * now, not as they were when the page loaded: a person rehired in the meantime, made an admin in
   * the meantime, or who scanned this morning is reported back as skipped and nothing is written
   * for them. A request that never saw the page at all meets exactly the same wall.
   *
   * Every accepted item becomes a removal row that WAITS ITS TURN; its machine is given a few at a
   * time (`drain`). What it is asked for first is an `export_person`, the BACKUP, not the deletion,
   * which is made only once the fingerprints are sealed here.
   *
   * A removal that is over never stops a new one: a person put back, or found on the machine again,
   * is removed again with a removal and a backup of its own, and the earlier ones stay as they are.
   */
  async remove(ctx: AuthContext, input: RemoveItFpLeavers, scope: ScopeSelector): Promise<ItFpRemovalOutcomeDto[]> {
    if (!cryptoService.available()) {
      throw new BusinessRuleError(
        'Removing a leaver keeps a copy of their fingerprints first, and that needs ECMS encryption to be set up (PLATFORM_ENCRYPTION_KEYS). Ask the ECMS administrator.',
      );
    }
    const scanned = await this.scan(visibleBranches(scope));
    const byKey = new Map(scanned.rows.map((s) => [s.row.rowKey, s]));
    const names = await branchNames();
    const out: ItFpRemovalOutcomeDto[] = [];
    const now = scanned.now;
    /** The machines somebody was really queued at. A press that is refused touches nobody's progress. */
    const machines = new Set<string>();
    for (const item of input.items) {
      const at = { machineKey: item.machineKey, userId: item.userId };
      const refuse = (reason: string, blocker: ItFpLeaverBlockerDto | null = null): void => {
        out.push({ ...at, outcome: 'refused', removal: null, reason, blocker });
      };
      const hit = byKey.get(rowKeyOf(item.machineKey, item.userId));
      if (hit === undefined) {
        refuse(
          'This person is not on the check any more — the list has changed since it was read, or they are not on that machine.',
        );
        continue;
      }
      const row = hit.row;
      // Already on its way: the press is answered with the removal that exists, and the machine is
      // asked once. The same fold `command()` applies to an identical open command.
      if (row.removal !== null && ACTIVE.includes(row.removal.status)) {
        if (await this.unstop(row.removal.id)) {
          out.push({ ...at, outcome: 'queued', removal: row.removal, reason: 'This removal was already asked for.', blocker: null });
          continue;
        }
        // It ended while this press was reading: a new one, unless it took them off.
      }
      // `row.blockers` IS the re-check: it was computed moments ago, in this call, from this read.
      const blocker = row.blockers[0];
      if (blocker !== undefined) {
        refuse(this.blockerReason(blocker, blockedFromRow(row)), blocker);
        continue;
      }
      if (row.group === 'unknown' && !input.confirmUnknown) {
        refuse('Nobody has said who this person is. An unknown person is removed one at a time, with its own confirmation.');
        continue;
      }
      if (!row.serverOnline && !input.queueOffline) {
        refuse('The branch server is offline. Turn on «wait for the branch» to queue this instead.');
        continue;
      }
      try {
        // Planned by the automatic mode, or skipped in it: a person asking now is the later
        // decision. The plan ends, on the record, and gives its place to this removal.
        if (row.removal !== null && OPEN.includes(row.removal.status)) await this.giveWay(row.removal.id, now);
        if (!machines.has(item.machineKey)) {
          machines.add(item.machineKey);
          await this.startRuns([item.machineKey], now);
        }
        const removal = await this.open(targetOf(hit), 'manual', null, now, {
          userId: ctx.userId,
          name: actorName(ctx),
        });
        out.push({ ...at, outcome: 'queued', removal: this.removalDto(removal, names), reason: null, blocker: null });
      } catch (err) {
        // Two presses at the same moment: the open-removal index refused the second, and the first
        // one is the answer. Anything else is reported on the row rather than failing the press.
        const existing = await ItFpRemovalModel.findOne({ machineKey: item.machineKey, userId: item.userId, status: { $in: [...OPEN] } })
          .select({ backup: 0 })
          .lean<ItFpRemovalDoc>()
          .exec();
        if (existing !== null) {
          await this.unstop(String(existing._id));
          out.push({ ...at, outcome: 'queued', removal: this.removalDto(existing, names), reason: 'This removal was already asked for.', blocker: null });
        } else {
          logger.error(
            { machineKey: item.machineKey, error: err instanceof Error ? err.name : 'unknown' },
            'fingerprint leavers: queueing a removal failed',
          );
          refuse('This removal could not be queued. Try again.');
        }
      }
    }
    await this.startNow([...machines]);
    return this.asTheyAre(out, names);
  }

  /** The removals of a press as they are after the first ones started. */
  private async asTheyAre(
    out: ItFpRemovalOutcomeDto[],
    names: Map<string, { ar: string; en: string }>,
  ): Promise<ItFpRemovalOutcomeDto[]> {
    const ids = out.flatMap((o) => (o.removal === null ? [] : [new Types.ObjectId(o.removal.id)]));
    if (ids.length === 0) return out;
    const docs = await ItFpRemovalModel.find({ _id: { $in: ids } }).select({ backup: 0 }).lean<ItFpRemovalDoc[]>().exec();
    const byId = new Map(docs.map((d) => [String(d._id), this.removalDto(d, names)]));
    return out.map((o) => (o.removal === null ? o : { ...o, removal: byId.get(o.removal.id) ?? o.removal }));
  }

  /**
   * Asked for again while the try «Stop» let finish is still out: the later press is the one that
   * counts. False when that removal was stopped or failed meanwhile, and so answers nobody.
   */
  private async unstop(id: string): Promise<boolean> {
    const _id = new Types.ObjectId(id);
    const kept = await ItFpRemovalModel.updateOne({ _id, status: { $in: [...ACTIVE] } }, { $set: { stopAskedAt: null } }).exec();
    if (kept.matchedCount > 0) return true;
    return (await ItFpRemovalModel.exists({ _id, status: 'done' }).exec()) !== null;
  }

  /** A planned or skipped removal ends because somebody asked for the person by hand. */
  private async giveWay(id: string, now: Date): Promise<void> {
    const doc = await ItFpRemovalModel.findOne({ _id: new Types.ObjectId(id), status: { $in: ['scheduled', 'pendingApproval', 'skipped'] } })
      .select({ backup: 0 })
      .lean<ItFpRemovalDoc>()
      .exec();
    if (doc === null) return;
    await this.close(doc, 'cancelled', 'Asked for by hand instead.', now, { byHand: true });
    // The new one is in the run about to start. This one is not a person stopped in it.
    await ItFpRemovalModel.updateOne({ _id: doc._id, status: 'cancelled' }, { $set: { queuedAt: null } }).exec();
  }

  /** Why a row cannot go, in the words the person who pressed the button needs. */
  private blockerReason(blocker: ItFpLeaverBlockerDto, about: BlockedPerson): string {
    switch (blocker) {
      case 'admin':
        return `${about.personName ?? about.personId} is an admin on ${about.machineName}. Remove the admin role first.`;
      case 'employedNow':
        return `${about.employeeCode ?? about.personId} works here now${about.employeeStatus === null ? '' : ` (${about.employeeStatus})`} — the exit was undone or corrected.`;
      case 'liveRecord':
        return 'The same national ID holds a record that has not ended: this person was rehired or moved to another code.';
      case 'recentScan':
        return `This person scanned on ${about.lastScanAt?.slice(0, 10) ?? 'a recent day'} — inside the last 14 days, so they are still coming in.`;
      case 'machineOff':
        return `${about.machineName} is turned off on its branch server. Turn it on first.`;
      case 'neverSynced':
        return `${about.machineName} has never been synced, so its list of people cannot be trusted. Sync it first.`;
    }
  }

  /**
   * Write the removal. It asks nothing of the machine: the queue does that, a few people at a time.
   *
   * `dueAt` set means the automatic mode is waiting out a grace period: the row is `scheduled` and
   * joins the queue when the sweep says so. `dueAt` null means it joins the queue now.
   */
  private async open(
    target: RemovalTarget,
    source: 'manual' | 'auto',
    dueAt: Date | null,
    now: Date,
    by: { userId: string | null; name: string | null },
  ): Promise<ItFpRemovalDoc> {
    await ensure.removals();
    const row = target;
    const userId = by.userId === null ? null : new Types.ObjectId(by.userId);
    const created = await ItFpRemovalModel.create({
      machineKey: row.machineKey,
      serverId: row.serverId,
      branchId: row.branchId,
      machineName: row.machineName,
      userId: row.personId,
      personName: row.personName,
      employeeId: row.employeeId === null ? null : new Types.ObjectId(row.employeeId),
      employeeCode: row.employeeCode,
      matchedBy: row.matchedBy,
      status: dueAt !== null ? 'scheduled' : 'waiting',
      source,
      dueAt,
      message:
        dueAt !== null
          ? 'Waiting for the grace period after the exit date to pass.'
          : row.serverOnline
            ? 'Waiting for its turn.'
            : 'Waiting for the branch server to come back.',
      queuedAt: dueAt === null ? now : null,
      attempts: 0,
      requestedByName: by.name,
      createdBy: userId,
      updatedBy: userId,
    });
    await auditService.record({
      entityRef: removalRef(String(created._id)),
      action: 'create',
      changes: [
        { field: 'machine', old: null, new: `${row.machineName} (${row.machineKey})` },
        { field: 'personId', old: null, new: row.personId },
        { field: 'employeeCode', old: null, new: row.employeeCode ?? 'unknown person' },
        { field: 'matchedBy', old: null, new: row.matchedBy ?? 'none' },
        { field: 'source', old: null, new: source },
        ...(dueAt === null ? [] : [{ field: 'dueAt', old: null, new: dueAt.toISOString() }]),
      ],
      ...(by.userId === null ? { actor: { userId: null, ip: null, userAgent: null } } : {}),
    });
    return created.toObject() as ItFpRemovalDoc;
  }

  // ── The queue ─────────────────────────────────────────────────────────────────────────────
  //
  // ECMS KEEPS THE QUEUE, THE BRANCH SERVER GETS A FEW PEOPLE AT A TIME (`removal-queue.ts` says
  // why). A removal waits here for as long as it takes: nothing about it expires until the machine
  // has been asked, and then only what was asked does. `drain` is the one place a machine is asked
  // for anything, and at most `itFpRemovalsAtOnce` people per machine are past it at any moment.

  /** These machines' queues start from empty: their progress counts from here. */
  private async startRuns(machineKeys: readonly string[], now: Date): Promise<void> {
    const busy = new Set(
      await ItFpRemovalModel.distinct('machineKey', { machineKey: { $in: [...machineKeys] }, status: { $in: [...ACTIVE] } }).exec(),
    );
    const idle = machineKeys.filter((k) => !busy.has(k));
    if (idle.length > 0) await ItFpMachineModel.updateMany({ key: { $in: idle } }, { $set: { removalsSince: now } }).exec();
  }

  /**
   * Start the first ones now rather than on the branch's next report: somebody pressed a button
   * and is watching the row. A branch that is away starts when it is back.
   */
  private async startNow(machineKeys: readonly string[]): Promise<void> {
    const serverIds = await ItFpMachineModel.distinct('serverId', { key: { $in: [...machineKeys] } }).exec();
    for (const serverId of serverIds) await this.drain(serverId, new Date());
  }

  /**
   * Give each of this branch server's machines the people it has room for.
   *
   * Called from every report, and after every press. A branch that was off for the night loses
   * nothing by it: its removals waited here and go on now.
   *
   * One at a time per server (`drainingUntil`): two reports can overlap, and both would count the
   * same free places. The one that finds it taken leaves it to the other.
   */
  async drain(serverId: string, now: Date): Promise<void> {
    try {
      await ensure.removals();
      if ((await ItFpRemovalModel.exists({ serverId, status: 'waiting' }).exec()) === null) return;
      const taken = new Date(Date.now() + LEASE_MS);
      const server = await ItFpServerModel.findOneAndUpdate(
        { serverId, $or: [{ drainingUntil: null }, { drainingUntil: { $lt: new Date() } }] },
        { $set: { drainingUntil: taken } },
        { returnDocument: 'after' },
      )
        .lean<ItFpServerDoc>()
        .exec();
      if (server === null) return;
      try {
        if (isOnline(server, now.getTime())) await this.fillMachines(server, now, taken);
      } finally {
        await ItFpServerModel.updateOne({ serverId, drainingUntil: taken }, { $set: { drainingUntil: null } }).exec();
      }
    } catch (err) {
      // A branch server's report must never fail because of the removal queue: the machines, the
      // outcomes and the next commands all still have to go through. The next report retries.
      logger.error(
        { serverId, error: err instanceof Error ? err.name : 'unknown' },
        'fingerprint leavers: draining the queue failed',
      );
    }
  }

  private async fillMachines(server: ItFpServerDoc, now: Date, until: Date): Promise<void> {
    const atOnce = itFpRemovalsAtOnce(server.version);
    const queues = await ItFpRemovalModel.aggregate<{ _id: string; asked: number; between: number; waiting: number }>([
      { $match: { serverId: server.serverId, status: { $in: [...ACTIVE] } } },
      {
        $group: {
          _id: '$machineKey',
          asked: { $sum: { $cond: [{ $eq: ['$status', 'waiting'] }, 0, 1] } },
          // Their fingerprints are saved and the deletion is owed: still in progress.
          between: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'waiting'] }, { $gt: ['$startedAt', null] }] }, 1, 0] } },
          waiting: { $sum: { $cond: [{ $eq: ['$status', 'waiting'] }, 1, 0] } },
        },
      },
      { $match: { waiting: { $gt: 0 } } },
    ]).exec();
    const facts = { online: true, connectorOnline: server.connectorOnline, lastReportAt: server.lastReportAt };
    let steps = STEPS_PER_DRAIN;
    for (const q of queues) {
      const m = await ItFpMachineModel.findOne({ key: q._id }).lean<ItFpMachineDoc>().exec();
      const pause = m === null ? null : queuePause(m, facts, now);
      let room = atOnce - q.asked;
      if (pause !== null) {
        // One person, and only when nobody is out: their outcome says whether the machine is back.
        if (!pause.probe || q.asked > 0) continue;
        room = 1;
        await ItFpMachineModel.updateOne({ key: q._id }, { $set: { removalsTryAt: new Date(now.getTime() + PROBE_MS) } }).exec();
      }
      // The ones whose fingerprints are saved go first, so a person is never left half way for the
      // sake of starting another.
      for (const startedAt of [{ $ne: null }, null]) {
        while (room > 0 && steps > 0) {
          const next = await ItFpRemovalModel.find({
            machineKey: q._id,
            status: 'waiting',
            startedAt,
            // Not at once: the machine may have done it all the same, and its new list says so.
            $or: [{ missedAt: null }, { missedAt: { $lte: new Date(now.getTime() - RETRY_MS) } }],
          })
            .select({ backup: 0 })
            .sort({ queuedAt: 1, _id: 1 })
            .limit(Math.min(room, steps))
            .lean<ItFpRemovalDoc[]>()
            .exec();
          if (next.length === 0) break;
          for (const r of next) {
            // Slower than its lease: somebody else is counting the same free places by now.
            if (Date.now() >= until.getTime()) return;
            steps -= 1;
            if (await this.advance(r, m, now)) room -= 1;
          }
        }
      }
    }
  }

  /**
   * Take one waiting removal its next step: read the fingerprints, or delete the person. False
   * when it ended here instead, and its place goes to the next one.
   */
  private async advance(r: ItFpRemovalDoc, m: ItFpMachineDoc | null, now: Date): Promise<boolean> {
    if (stoppedLongAgo(r, now)) {
      await this.stopNow(r, now);
      return false;
    }
    const person = await this.stillToGo(r, m, now);
    if (m === null || person === null) return false;
    const held = await ItFpRemovalModel.exists({ _id: r._id, backup: { $ne: null } }).exec();
    const step =
      held === null
        ? {
            kind: 'export_person',
            // «No backup, no delete» is in the write itself: only a removal that holds one can
            // become `commanded`.
            only: { backup: null },
            set: { status: 'backingUp', message: 'Reading the fingerprints off the machine before deleting.' },
            id: 'exportCommandId',
          }
        : {
            kind: 'delete_person',
            only: { backup: { $ne: null } },
            set: { status: 'commanded', message: 'The fingerprints are saved. Deleting the person from the machine.' },
            id: 'deleteCommandId',
          };
    // The removal is claimed FIRST, naming the command about to be made: «Stop», a rehire or a
    // second hand-out at this moment finds it taken, and never two commands for one step.
    const commandId = new Types.ObjectId();
    const claimed = await ItFpRemovalModel.updateOne(
      { _id: r._id, status: 'waiting', ...step.only },
      { $set: { ...step.set, [step.id]: commandId, startedAt: r.startedAt ?? now, detail: null } },
    ).exec();
    if (claimed.modifiedCount === 0) return false;
    try {
      await ItFpCommandModel.create({
        _id: commandId,
        kind: step.kind,
        machineKey: m.key,
        serverId: m.serverId,
        branchId: m.branchId,
        machineName: m.name,
        userId: r.userId,
        personName: person.name,
        status: 'waiting',
        removalId: r._id,
        requestedByName: r.requestedByName,
        createdBy: r.createdBy,
        updatedBy: r.createdBy,
      });
    } catch (err) {
      await ItFpRemovalModel.updateOne({ _id: r._id, [step.id]: commandId }, { $set: { status: 'waiting', startedAt: null } }).exec();
      throw err;
    }
    return true;
  }

  /**
   * The person this removal may still take off its machine, or null when it ended here.
   *
   * EVERY ONE OF THE RULES IS CHECKED AGAIN HERE, right before the fingerprints are read and right
   * before the person is deleted, and this is the check that matters most: a removal queued on
   * Friday for a branch that comes back on Monday is being acted on three days after anybody
   * looked at it. Rehired over the weekend, made an admin, scanned this morning: each of those
   * stops it, here, with the reason recorded on the row.
   */
  private async stillToGo(r: ItFpRemovalDoc, m: ItFpMachineDoc | null, now: Date): Promise<ItFpPersonSub | null> {
    if (m === null || m.isGone) {
      await this.close(r, 'failed', 'The machine is no longer reported by its branch server.', now);
      return null;
    }
    const person = machinePeople(m).find((p) => p.id === r.userId);
    if (person === undefined) {
      // Not on the machine any more — somebody took them off at the branch, or an earlier attempt
      // succeeded and its outcome never came back. Either way the work is done.
      await this.close(r, 'done', 'Already off the machine: there was nothing to delete.', now);
      return null;
    }
    const recheck = await this.recheckOne(r, m, person, now);
    if (recheck.missing) {
      await this.close(
        r,
        'failed',
        `The employee record this removal was matched to (${r.employeeCode ?? '—'}) no longer exists, so nothing was deleted. Run the check again.`,
        now,
      );
      return null;
    }
    if (recheck.nowBelongsTo !== null) {
      await this.close(
        r,
        'cancelled',
        `ID ${r.userId} ${r.employeeCode === null ? 'was nobody’s' : `belonged to ${r.employeeCode}`} when this was asked for, and now belongs to ${recheck.nowBelongsTo}, so it was stopped. Run the check again.`,
        now,
      );
      return null;
    }
    if (recheck.blocker !== null) {
      // CANCELLED, not failed, and the difference is a button. Nothing went wrong here: the rules
      // were read again at the moment of acting and said no — rehired over the weekend, made an
      // admin, scanned this morning. A `failed` row offers «Try again», and inviting a second
      // press on a person who has come back to work is the one thing this must not do. The row
      // carries the reason instead, and the removal stays closed until somebody asks afresh.
      await this.close(
        r,
        'cancelled',
        this.blockerReason(recheck.blocker, {
          personId: r.userId,
          personName: r.personName,
          machineName: m.name,
          employeeCode: r.employeeCode,
          employeeStatus: recheck.status,
          lastScanAt: recheck.lastScanAt?.toISOString() ?? null,
        }),
        now,
      );
      return null;
    }
    return person;
  }

  /**
   * Of the commands about to be handed to a branch server, the ones to hold back.
   *
   * A removal can end while its command waits: stopped, or its person rehired. That command is
   * cancelled here instead of being handed over.
   *
   * AND THE PERSON IS CHECKED AGAIN unless `advance` looked at them in this very report: a command
   * made before it waited for the branch, and so did one a branch that was away never confirmed. A
   * DELETION handed over once more is checked every time. Whatever changed meanwhile without an
   * event of its own (an exit corrected, an admin role, a scan) stops it here. A machine turned
   * off meanwhile stops nobody: its people wait again.
   */
  async notToHandOver(commands: readonly ItFpCommandDoc[], now: Date, wasAway: boolean): Promise<Set<string>> {
    const held = new Set<string>();
    const mine = commands.filter((c) => c.removalId !== null);
    if (mine.length === 0) return held;
    const removals = new Map(
      (
        await ItFpRemovalModel.find({ _id: { $in: mine.map((c) => c.removalId) } })
          .select({ backup: 0 })
          .lean<ItFpRemovalDoc[]>()
          .exec()
      ).map((r) => [String(r._id), r]),
    );
    for (const c of mine) {
      const r = removals.get(String(c.removalId));
      let wanted = r !== undefined && this.isCurrent(r, c) && (c.kind !== 'delete_person' || r.backupAt !== null);
      const again = c.status === 'sent' && !wasAway;
      const lookedAtBefore = again ? c.kind === 'delete_person' : c.status === 'sent' || c.createdAt < now;
      if (wanted && r !== undefined && !again && c.kind !== 'import_person' && stoppedLongAgo(r, now)) {
        await this.stopNow(r, now);
        wanted = false;
      }
      if (wanted && r !== undefined && lookedAtBefore && c.kind !== 'import_person') {
        const m = await ItFpMachineModel.findOne({ key: r.machineKey }).lean<ItFpMachineDoc>().exec();
        if (m !== null && standsStill(m, now)) {
          if (again) {
            // Its branch server may well have it already: not said twice, and not taken back.
            held.add(String(c._id));
            continue;
          }
          await this.onCommandLost(c, false, 'Waiting for its turn.');
          wanted = false;
        } else {
          wanted = (await this.stillToGo(r, m, now)) !== null;
        }
      }
      if (wanted) continue;
      held.add(String(c._id));
      await ItFpCommandModel.updateOne(
        { _id: c._id, status: { $in: ['waiting', 'sent'] } },
        { $set: { status: 'cancelled', message: 'No longer needed: the removal it was for is over.', finishedAt: now } },
      ).exec();
    }
    return held;
  }

  /** The command a removal is waiting on NOW. An earlier one says nothing about the one asked after it. */
  private isCurrent(r: ItFpRemovalDoc, c: Pick<ItFpCommandDoc, '_id' | 'kind'>): boolean {
    const id = String(c._id);
    if (c.kind === 'export_person') return r.status === 'backingUp' && String(r.exportCommandId) === id;
    if (c.kind === 'delete_person') return r.status === 'commanded' && String(r.deleteCommandId) === id;
    return r.status === 'done' && String(r.restoreCommandId) === id && r.restoredAt === null;
  }

  /** The machine answered a removal: whatever its queue was paused for is over. */
  private async machineAnswered(machineKey: string, now: Date): Promise<void> {
    await ItFpMachineModel.updateOne(
      { key: machineKey },
      { $set: { removalsAnsweredAt: now, removalsPausedAt: null, removalsPausedWhy: null, removalsTryAt: null } },
    ).exec();
  }

  /**
   * Nothing was asked of the machine: it did not answer its branch server, or the branch server
   * dropped the request unread. Nobody is failed for that. The person goes back in the queue.
   *
   * WHEN NOBODY ELSE WAS ANSWERED EITHER, the machine is what is away: its queue is paused, and
   * tried again with one person every two minutes. The person goes to the back of the queue, or
   * they would hold up everybody behind them; and when the trouble is theirs and not the machine's
   * (`isTheirOwn`), they fail after `MISSES_MAX` of those in a row.
   *
   * After «Stop» nobody goes back in the queue: this was the try they were allowed to finish.
   */
  private async notAsked(r: ItFpRemovalDoc, cmd: ItFpCommandDoc, said: string | null, now: Date): Promise<void> {
    if (r.stopAskedAt != null) return this.stopNow(r, now);
    const [m, server] = await Promise.all([
      ItFpMachineModel.findOne({ key: r.machineKey })
        .select({ removalsAnsweredAt: 1, removalsPausedAt: 1, live: 1 })
        .lean<Pick<ItFpMachineDoc, 'removalsAnsweredAt' | 'removalsPausedAt' | 'live'>>()
        .exec(),
      ItFpServerModel.findOne({ serverId: r.serverId }).select({ connectorOnline: 1 }).lean<Pick<ItFpServerDoc, 'connectorOnline'>>().exec(),
    ]);
    const late = itFpNotInTime(said);
    const answered = m?.removalsAnsweredAt ?? null;
    // After it was handed over, not at that moment: one report brings answers and takes commands.
    const others = answered !== null && answered > (cmd.sentAt ?? cmd.createdAt);
    const left = { machineKey: r.machineKey, status: { $in: [...ACTIVE] }, _id: { $ne: r._id } };
    const [count, passedOver] = await Promise.all([
      ItFpRemovalModel.countDocuments(left).exec(),
      ItFpRemovalModel.countDocuments({ ...left, misses: { $gt: 0 } }).exec(),
    ]);
    const theirOwn = isTheirOwn({
      answeredAt: answered,
      since: r.missedAt ?? cmd.sentAt ?? cmd.createdAt,
      misses: r.misses ?? 0,
      others: { count, untried: count - passedOver },
      live: m?.live ?? null,
      away: itFpNoConnection(said) || server?.connectorOnline === false,
    });
    const misses = (r.misses ?? 0) + (theirOwn ? 1 : 0);
    if (misses >= MISSES_MAX) {
      await this.close(
        r,
        'failed',
        late
          ? 'The branch server did not get to this in time. Nothing was deleted. Try again.'
          : cmd.kind === 'export_person'
            ? `Reading the fingerprints off the machine failed, so nothing was deleted: ${said ?? 'the machine did not answer'}.`
            : `The branch server could not delete this person from the machine: ${said ?? 'the machine did not answer'}.`,
        now,
        { detail: said },
      );
      return;
    }
    const back = await ItFpRemovalModel.updateOne(
      { _id: r._id, status: r.status },
      {
        $set: {
          status: 'waiting',
          startedAt: null,
          misses,
          missedAt: now,
          queuedAt: now,
          message: late
            ? 'The branch server did not get to this in time. It is still waiting, and will be tried again.'
            : 'The machine did not answer. It is still waiting, and goes on when the machine is back.',
          detail: said,
        },
      },
    ).exec();
    if (back.modifiedCount === 0 || others) return;
    await ItFpMachineModel.updateOne(
      { key: r.machineKey },
      {
        $set: {
          removalsPausedAt: m?.removalsPausedAt ?? now,
          removalsPausedWhy: said,
          removalsTryAt: new Date(now.getTime() + PROBE_MS),
        },
      },
    ).exec();
  }

  /**
   * The person-side rules, re-read for ONE removal at the moment it is about to be carried out.
   *
   * It goes back to `leaverBlockers` rather than re-stating the rules, so there is exactly one
   * definition of «may this person go?» in the system.
   *
   * Before them comes one question the check answers for free and a waiting removal must ask: is
   * the id still whose it was? HR may have registered an «unknown» person meanwhile, or linked the
   * id to somebody else, and carrying the removal out would take that person off the door. Whoever
   * it belongs to now, this removal was not asked about them (`nowBelongsTo`), so it ends.
   */
  private async recheckOne(
    r: ItFpRemovalDoc,
    m: ItFpMachineDoc,
    person: ItFpPersonSub,
    now: Date,
  ): Promise<{
    blocker: ItFpLeaverBlockerDto | null;
    status: string | null;
    lastScanAt: Date | null;
    missing: boolean;
    /** The code of the employee the id belongs to now, when that is not who it belonged to. */
    nowBelongsTo: string | null;
  }> {
    const stop = { blocker: null, status: null, lastScanAt: null, missing: false, nowBelongsTo: null };
    let verdict: ItFpLeaverVerdict = { kind: 'unknown' };
    let status: string | null = null;
    const owner = await this.ownerOf(m, r.userId);
    if (r.employeeCode === null) {
      if (owner !== null) return { ...stop, nowBelongsTo: owner.code };
    } else {
      const [emp] = (await employeeRepository.findByCodesAnyStateSystem([r.employeeCode])) as unknown as EmployeeFactsRow[];
      if (emp === undefined) {
        // The employee record is gone entirely. Nothing says this is still the right person, and
        // it is NOT one of the six blockers — borrowing one of those would put the wrong sentence
        // («never synced») on a row whose real trouble is that the file it named has vanished.
        return { ...stop, missing: true };
      }
      if (owner !== null && String(owner._id) !== String(emp._id)) return { ...stop, nowBelongsTo: owner.code };
      status = emp.status;
      const nid = emp.personal?.nationalId ?? null;
      const live =
        nid === null ? [] : ((await employeeRepository.findLiveByNationalIdsSystem([nid])) as unknown as EmployeeFactsRow[]);
      const elsewhere = live.find((x) => String(x._id) !== String(emp._id)) ?? null;
      const facts = factsOf(emp);
      verdict = judgeMachinePerson({
        byEnrollment: r.matchedBy === 'enrollment' ? facts : null,
        byCode: r.matchedBy === 'enrollment' ? null : facts,
        liveElsewhere: elsewhere === null ? null : factsOf(elsewhere),
      });
    }
    const found = await this.lastScans([
      {
        machineKey: m.key,
        deviceCode: m.deviceCode,
        personId: r.userId,
        employeeId: r.employeeId === null ? null : String(r.employeeId),
        employeeCode: r.employeeCode,
      },
    ]);
    const scans = found.get(rowKeyOf(m.key, r.userId)) ?? { lastScanAt: null, lastScanOnMachineAt: null };
    const blockers = leaverBlockers({
      verdict,
      person,
      machine: { serverOnline: true, enabled: m.enabled, peopleAt: peopleReadAt(m) },
      scans,
      now,
    });
    return { ...stop, blocker: blockers[0] ?? null, status, lastScanAt: scans.lastScanAt };
  }

  /**
   * The employee a machine's id belongs to today, or null while it is nobody's. It answers what the
   * check answers (`scan`): the enrolment on that machine first, then the code rule, and a link HR
   * took off still names its employee until another one is made.
   */
  private async ownerOf(m: ItFpMachineDoc, personId: string): Promise<EmployeeFactsRow | null> {
    const device =
      m.deviceCode === null
        ? null
        : await AttendanceDeviceModel.findOne({ code: normalizeDeviceCode(m.deviceCode), isDeleted: false })
            .select({ _id: 1 })
            .lean<{ _id: Types.ObjectId }>()
            .exec();
    const enrolled =
      device === null
        ? null
        : await AttendanceEnrollmentModel.findOne({ deviceId: device._id, enrollmentNo: personId })
            .sort({ isDeleted: 1, _id: -1 })
            .select({ employeeId: 1 })
            .lean<{ employeeId: Types.ObjectId }>()
            .exec();
    if (enrolled !== null) {
      const [emp] = (await employeeRepository.findFactsByIdsSystem([String(enrolled.employeeId)])) as unknown as EmployeeFactsRow[];
      if (emp !== undefined) return emp;
    }
    const code = machineIdAsEmployeeCode(personId);
    const [emp] = code === null ? [] : ((await employeeRepository.findByCodesAnyStateSystem([code])) as unknown as EmployeeFactsRow[]);
    return emp ?? null;
  }

  /** End a removal, one way or another, and record the change. */
  private async close(
    r: ItFpRemovalDoc,
    status: ItFpRemovalStatus,
    message: string,
    now: Date,
    more: { detail?: string | null; byHand?: boolean } = {},
  ): Promise<void> {
    const changed = await ItFpRemovalModel.updateOne(
      { _id: r._id, status: { $nin: [...FINAL] } },
      { $set: { status, message, detail: more.detail ?? null, finishedAt: now } },
    ).exec();
    if (changed.modifiedCount === 0) return;
    await auditService.record({
      entityRef: removalRef(String(r._id)),
      action: 'statusChange',
      changes: [
        { field: 'status', old: r.status, new: status },
        { field: 'message', old: null, new: message },
      ],
      ...(more.byHand === true ? {} : { actor: { userId: null, ip: null, userAgent: null } }),
    });
  }

  /**
   * The outcome of a removal's command, as its branch server reported it.
   *
   * `export_person` succeeding is the moment the backup exists: it is sealed to this removal and
   * the row goes back to `waiting`, which the SAME report then drains into the `delete_person`.
   * Anything else about the export ends the removal — no backup, no deletion, which is the rule —
   * unless the machine was never asked, which fails nobody (`notAsked`).
   *
   * IT CAN COME LATE, about a command ECMS had already given up on. What the machine did then
   * still happened, so a success is written down; a failure of an earlier command says nothing
   * about the one asked after it and is let go.
   */
  async applyCommandResult(cmd: ItFpCommandDoc, result: ItFpAgentResult, payload: unknown, now: Date): Promise<void> {
    if (cmd.removalId === null) return;
    const r = await ItFpRemovalModel.findById(cmd.removalId).select({ backup: 0 }).lean<ItFpRemovalDoc>().exec();
    if (r === null) return;
    if (!['succeeded', 'failed', 'cancelled', 'expired'].includes(result.status)) return;
    const said = result.message ?? null;
    const current = this.isCurrent(r, cmd);
    if (cmd.kind !== 'import_person') {
      if (result.status !== 'succeeded' && (itFpNotInTime(said) || itFpUnreachable(said))) {
        if (current) await this.notAsked(r, cmd, said, now);
        return;
      }
      await this.machineAnswered(r.machineKey, now);
    }

    if (cmd.kind === 'export_person') {
      if (result.status !== 'succeeded' || !isBackupPayload(payload)) {
        if (!current) return;
        if (result.status !== 'succeeded' && itFpNobodyThere(said)) {
          await this.close(r, 'done', 'Already off the machine: there was nothing to delete.', now, { detail: said });
          return;
        }
        await this.close(
          r,
          'failed',
          result.status === 'succeeded'
            ? 'The machine sent the person back incomplete, so nothing was deleted. The fingerprints are not saved.'
            : `Reading the fingerprints off the machine failed, so nothing was deleted${said === null ? '' : `: ${said}`}.`,
          now,
          { detail: said },
        );
        return;
      }
      if (payload.person.userId !== r.userId) {
        if (current) await this.close(r, 'failed', 'The machine sent a different person, so nothing was deleted.', now);
        return;
      }
      try {
        const sealed = cryptoService.seal(JSON.stringify(payload), backupContext(String(r._id)));
        // Kept by a removal still on its way and holding none, whichever of its reads this is.
        await ItFpRemovalModel.updateOne(
          { _id: r._id, status: { $in: ['waiting', 'backingUp'] }, backup: null },
          {
            $set: {
              backup: sealed,
              backupAt: now,
              backupFingers: payload.fingers.length,
              status: 'waiting',
              misses: 0,
              missedAt: null,
              message: `${payload.fingers.length} fingerprint(s) saved. Deleting the person from the machine.`,
              detail: null,
            },
          },
        ).exec();
      } catch (err) {
        // Only the error's NAME is logged: a message could quote the person's biometric data.
        logger.error({ removalId: String(r._id), error: err instanceof Error ? err.name : 'unknown' }, 'fingerprint leavers: sealing the backup failed');
        if (current) await this.close(r, 'failed', 'The fingerprints could not be saved, so nothing was deleted.', now);
      }
      return;
    }

    if (cmd.kind === 'delete_person') {
      if (result.status === 'succeeded') {
        if (FINAL.includes(r.status) && r.status !== 'done') await this.removedAnyway(r, now);
        else await this.close(r, 'done', 'Removed from the machine. The fingerprints are kept, so this person can be put back.', now);
      } else if (current && itFpNobodyThere(said)) {
        // An earlier try got through and its answer did not. They are off, with their fingerprints
        // kept: calling that a failure would refuse to put them back.
        await this.close(r, 'done', 'Already off the machine: there was nothing to delete.', now, { detail: said });
      } else if (current) {
        await this.close(r, 'failed', `The branch server could not delete this person from the machine${said === null ? '' : `: ${said}`}.`, now, { detail: said });
      }
      return;
    }

    if (cmd.kind === 'import_person') {
      // A restore. The removal itself stays `done` — it happened — and the restore's own outcome
      // goes beside it, so the history reads «removed on the 3rd, put back on the 11th».
      const ok = result.status === 'succeeded';
      // An earlier restore that failed says nothing about the one asked after it.
      if (!ok && !current) return;
      await ItFpRemovalModel.updateOne(
        { _id: r._id },
        {
          $set: ok
            ? { restoredAt: now, message: 'Put back on the machine from the saved fingerprints.', detail: null }
            : {
                restoreCommandId: null,
                // Fingerprints deleted by hand meanwhile: the row says so already, and that stays.
                ...(r.backupAt === null ? {} : { message: `Putting this person back on the machine failed${said === null ? '' : `: ${said}`}.`, detail: said }),
              },
        },
      ).exec();
      await auditService.record({
        entityRef: removalRef(String(r._id)),
        action: 'restore',
        changes: [{ field: 'restored', old: null, new: ok ? 'yes' : (result.message ?? 'failed') }],
        actor: { userId: null, ip: null, userAgent: null },
      });
    }
  }

  /**
   * Stopped or given up on here, after its branch server already had the deletion: the machine
   * took the person off all the same. The record says what happened, not what was meant, and the
   * fingerprints are there to put them back with.
   */
  private async removedAnyway(r: ItFpRemovalDoc, now: Date): Promise<void> {
    const message =
      r.status === 'failed'
        ? 'Removed from the machine. The fingerprints are kept, so this person can be put back.'
        : 'This was stopped, but the branch server had already removed the person from the machine. The fingerprints are kept, so this person can be put back.';
    const changed = await ItFpRemovalModel.updateOne(
      { _id: r._id, status: r.status },
      { $set: { status: 'done', message, detail: r.message, finishedAt: now } },
    ).exec();
    if (changed.modifiedCount === 0) return;
    await auditService.record({
      entityRef: removalRef(String(r._id)),
      action: 'statusChange',
      changes: [
        { field: 'status', old: r.status, new: 'done' },
        { field: 'message', old: r.message, new: message },
      ],
      actor: { userId: null, ip: null, userAgent: null },
    });
  }

  /**
   * A removal that ended here after its deletion was handed over may have taken its person off all
   * the same, and no answer will ever say so. The machine's own list does: they are not on it any
   * more. Asked whenever that list is read again, and whenever somebody is stopped or skipped.
   */
  async settleStopped(machineKeys: readonly string[], now: Date): Promise<void> {
    try {
      const ended = await ItFpRemovalModel.find({
        machineKey: { $in: [...machineKeys] },
        status: { $in: [...ENDED_HERE] },
        updatedAt: { $gte: new Date(now.getTime() - SETTLE_MS) },
        backupAt: { $ne: null },
      })
        .select({ backup: 0 })
        .lean<ItFpRemovalDoc[]>()
        .exec();
      if (ended.length === 0) return;
      const [machines, deletions] = await Promise.all([
        ItFpMachineModel.find({ key: { $in: [...new Set(ended.map((r) => r.machineKey))] } }).lean<ItFpMachineDoc[]>().exec(),
        this.deletionsOf(ended, now),
      ]);
      const listed = new Map(machines.map((m) => [m.key, new Set(machinePeople(m).map((p) => p.id))]));
      for (const r of ended) {
        // Never handed over, or refused every time: ECMS took nobody off.
        if (deletions.get(String(r._id))?.maybe !== true) continue;
        if (listed.get(r.machineKey)?.has(r.userId) !== false) continue;
        const later = await ItFpRemovalModel.exists({ machineKey: r.machineKey, userId: r.userId, createdAt: { $gt: r.createdAt }, ...TOOK_SOMEBODY }).exec();
        if (later === null) await this.removedAnyway(r, now);
      }
    } catch (err) {
      // It is asked again with the next list. What called it must not fail for it.
      logger.error({ error: err instanceof Error ? err.name : 'unknown' }, 'fingerprint leavers: settling the stopped removals failed');
    }
  }

  /**
   * What is known about the deletions a branch server was handed for these removals: ALL of them,
   * because a second try that was refused, dropped or never sent says nothing about the first.
   *
   * `out`: one may still be carried out. `maybe`: one may have been, with no answer that says so.
   */
  private async deletionsOf(
    removals: readonly Pick<ItFpRemovalDoc, '_id' | 'machineKey'>[],
    now: Date,
  ): Promise<Map<string, { out: boolean; maybe: boolean; lastAt: Date }>> {
    const asked = await ItFpCommandModel.find({
      machineKey: { $in: [...new Set(removals.map((r) => r.machineKey))] },
      removalId: { $in: removals.map((r) => r._id) },
      kind: 'delete_person',
      sentAt: { $ne: null },
    })
      .select({ removalId: 1, status: 1, message: 1, handedAgain: 1, sentAt: 1, finishedAt: 1 })
      .lean<Pick<ItFpCommandDoc, 'removalId' | 'status' | 'message' | 'handedAgain' | 'sentAt' | 'finishedAt'>[]>()
      .exec();
    const out = new Map<string, { out: boolean; maybe: boolean; lastAt: Date }>();
    for (const c of asked) {
      const sentAt = c.sentAt as Date;
      const had = out.get(String(c.removalId));
      out.set(String(c.removalId), {
        out: had?.out === true || (!ANSWERED.includes(c.status) && now.getTime() - sentAt.getTime() < REMOVAL_STUCK_MS),
        maybe: had?.maybe === true || mayHaveDeleted(c),
        lastAt: latest(had?.lastAt, sentAt, c.finishedAt) as Date,
      });
    }
    return out;
  }

  /**
   * Whether a list that names nobody is to be believed of a machine that had people on it.
   *
   * A branch server that read nothing sends the same list, so it proves nothing by itself: taken at
   * its word, it closes a whole queue as «already off the machine». It is believed when ECMS had asked
   * for each one of them since the last list, and was told that they are gone or never told how their
   * deletion ended. While removals are on their way the machine is asked about each person instead.
   */
  async nobodyLeft(m: ItFpMachineDoc, now: Date): Promise<boolean> {
    const had = machinePeople(m);
    if (had.length === 0) return true;
    if ((await ItFpRemovalModel.exists({ machineKey: m.key, status: { $in: [...ACTIVE] } }).exec()) !== null) return false;
    const listAt = peopleReadAt(m) ?? new Date(0);
    const asked = await ItFpCommandModel.find({
      machineKey: m.key,
      kind: { $in: ['export_person', 'delete_person'] },
      userId: { $in: had.map((p) => p.id) },
      sentAt: { $ne: null },
      $or: [{ sentAt: { $gt: listAt } }, { finishedAt: { $gt: listAt } }],
    })
      .select({ kind: 1, userId: 1, status: 1, message: 1, sentAt: 1 })
      .lean<Pick<ItFpCommandDoc, 'kind' | 'userId' | 'status' | 'message' | 'sentAt'>[]>()
      .exec();
    const gone = new Set(
      asked
        .filter(
          (c) =>
            itFpNobodyThere(c.message) ||
            (c.kind === 'delete_person' &&
              mayHaveDeleted(c) &&
              !itFpNoConnection(c.message) &&
              (ANSWERED.includes(c.status) || now.getTime() - (c.sentAt as Date).getTime() >= REMOVAL_STUCK_MS)),
        )
        .map((c) => c.userId),
    );
    return had.every((p) => gone.has(p.id));
  }

  /** «Stop» was pressed while this one was in progress, and its try came to nothing. */
  private async stopNow(r: ItFpRemovalDoc, now: Date): Promise<void> {
    await this.close(r, 'cancelled', STOPPED, now);
    await this.settleStopped([r.machineKey], now);
  }

  /**
   * ECMS ended a removal's command itself: nobody picked it up in time, its branch server never
   * said how it ended, or its machine was taken off the dashboard.
   *
   * The removal is NOT lost. It goes back to waiting with one more attempt on the clock, and is
   * made again the next time that server reports — which is the difference between this queue and
   * a command, and the whole reason the queue exists.
   *
   * Only the command a removal is waiting on NOW moves it: an earlier one lost late says nothing
   * about the one asked after it.
   *
   * `handed` false: it never left ECMS (the branch went quiet right after the press). Nothing was
   * lost, so nothing is counted; the person is checked and asked for again when the branch is back.
   */
  async onCommandLost(cmd: ItFpCommandDoc, handed = true, why = 'Waiting for the branch server to come back.'): Promise<void> {
    if (cmd.removalId === null) return;
    if (cmd.kind === 'import_person') {
      // A restore. Its removal is `done` and stays so; what ends is the restore, which would
      // otherwise read as under way for good and refuse every new one.
      const underWay = { _id: cmd.removalId, restoreCommandId: cmd._id, restoredAt: null };
      let released = await ItFpRemovalModel.updateOne(
        { ...underWay, backupAt: { $ne: null } },
        { $set: { restoreCommandId: null, message: 'The branch server did not confirm the restore. Check the machine and ask again.' } },
      ).exec();
      if (released.modifiedCount === 0) {
        // Its fingerprints were deleted by hand meanwhile: the row already says that this person
        // can no longer be put back, and that stays the last word.
        released = await ItFpRemovalModel.updateOne(underWay, { $set: { restoreCommandId: null } }).exec();
      }
      if (released.modifiedCount === 0) return;
      await auditService.record({
        entityRef: removalRef(String(cmd.removalId)),
        action: 'restore',
        changes: [{ field: 'restored', old: null, new: 'not confirmed' }],
        actor: { userId: null, ip: null, userAgent: null },
      });
      return;
    }
    const waitsOnIt = {
      _id: cmd.removalId,
      $or: [
        { status: 'backingUp', exportCommandId: cmd._id },
        { status: 'commanded', deleteCommandId: cmd._id },
      ],
    };
    const stopped = await ItFpRemovalModel.findOne({ ...waitsOnIt, stopAskedAt: { $ne: null } }).select({ backup: 0 }).lean<ItFpRemovalDoc>().exec();
    if (stopped !== null) return this.stopNow(stopped, new Date());
    await ItFpRemovalModel.updateOne(
      waitsOnIt,
      {
        $set: {
          status: 'waiting',
          startedAt: null,
          message: handed
            ? 'The branch server did not confirm this (offline?). It is still waiting.'
            : why,
        },
        $inc: { attempts: handed ? 1 : 0 },
      },
    ).exec();
  }

  /**
   * Let go the removals and restores still waiting on a command that ended without telling them
   * (`endedUnheard`). Run by the sweep every ten minutes.
   *
   * What the branch server did report is given to them now, all but the fingerprints of an export:
   * those are never kept on a command, so they are asked for again. Without an outcome a restore
   * can be asked again and a removal waits again, which means every rule is checked again before
   * anything is asked of the machine.
   */
  async releaseLost(now: Date): Promise<void> {
    const waitingOn = await ItFpRemovalModel.find({
      $or: [
        { status: { $in: ['backingUp', 'commanded'] } },
        { status: 'done', restoreCommandId: { $ne: null }, restoredAt: null },
      ],
    })
      .select({ status: 1, exportCommandId: 1, deleteCommandId: 1, restoreCommandId: 1, updatedAt: 1 })
      .lean<Pick<ItFpRemovalDoc, '_id' | 'status' | 'exportCommandId' | 'deleteCommandId' | 'restoreCommandId' | 'updatedAt'>[]>()
      .exec();
    const waitsOn = (r: (typeof waitingOn)[number]) =>
      r.status === 'backingUp' ? r.exportCommandId : r.status === 'commanded' ? r.deleteCommandId : r.restoreCommandId;
    const ids = waitingOn.map(waitsOn);
    if (ids.length === 0) return;
    // The removal is claimed before its command is written (`advance`, `restore`). A process that
    // stopped between the two left it waiting on a command that never was.
    const written = new Set((await ItFpCommandModel.distinct('_id', { _id: { $in: ids.filter((id) => id !== null) } }).exec()).map(String));
    for (const r of waitingOn) {
      if (written.has(String(waitsOn(r))) || now.getTime() - r.updatedAt.getTime() < NEVER_WRITTEN_MS) continue;
      await ItFpRemovalModel.updateOne(
        { _id: r._id, status: r.status },
        { $set: r.status === 'done' ? { restoreCommandId: null } : { status: 'waiting', startedAt: null } },
      ).exec();
    }
    const lost = await endedUnheard(ids, now);
    for (const c of lost) {
      const reported = c.status === 'failed' ? 'failed' : c.status === 'succeeded' && c.kind !== 'export_person' ? 'succeeded' : null;
      if (reported === null) await this.onCommandLost(c);
      else await this.applyCommandResult(c, { commandId: String(c._id), status: reported, message: c.message, result: null }, null, c.finishedAt ?? now);
    }
    if (lost.length > 0) logger.info({ released: lost.length }, 'fingerprint leavers: released what waited on an ended command');
  }

  /** The sealed fingerprints of a restore's `import_person`, opened for its branch server. */
  async openBackup(cmd: ItFpCommandDoc): Promise<unknown> {
    if (cmd.removalId === null) return null;
    const r = await ItFpRemovalModel.findById(cmd.removalId).lean<ItFpRemovalDoc>().exec();
    if (r?.backup == null) {
      await ItFpCommandModel.updateOne(
        { _id: cmd._id },
        { $set: { status: 'failed', message: 'The saved fingerprints are no longer held, so this person cannot be put back.', finishedAt: new Date() } },
      ).exec();
      // Deleted by hand meanwhile, and the row says so already: only the restore ends.
      await ItFpRemovalModel.updateOne({ _id: cmd.removalId, restoreCommandId: cmd._id }, { $set: { restoreCommandId: null } }).exec();
      return null;
    }
    try {
      return JSON.parse(cryptoService.open(r.backup, backupContext(String(r._id)))) as unknown;
    } catch (err) {
      // A key retired or a backup damaged fails this one restore, never the server's whole report.
      // Only the error's name is logged: a parse message could quote the person's biometric data.
      logger.error({ removalId: String(r._id), error: err instanceof Error ? err.name : 'unknown' }, 'fingerprint leavers: opening a backup failed');
      await ItFpCommandModel.updateOne(
        { _id: cmd._id },
        { $set: { status: 'failed', message: 'The saved fingerprints could not be opened.', finishedAt: new Date() } },
      ).exec();
      await ItFpRemovalModel.updateOne({ _id: r._id }, { $set: { restoreCommandId: null, message: 'The saved fingerprints could not be opened.' } }).exec();
      return null;
    }
  }

  // ── The queue and the history, as the page reads them ─────────────────────────────────────

  async removals(query: ItFpRemovalsQuery, scope: ScopeSelector): Promise<ItFpRemovalsDto> {
    await ensure.removals();
    const visible = visibleBranches(scope);
    const names = await branchNames();
    const phase =
      query.phase === 'open' ? { status: { $in: [...OPEN] } } : query.phase === 'history' ? { status: { $in: [...FINAL] } } : {};
    const docs = await ItFpRemovalModel.find({
      ...branchFilter<ItFpRemovalDoc>('branchId', visible),
      ...(query.machineKey === undefined ? {} : { machineKey: query.machineKey }),
      ...(query.status === undefined ? phase : { status: query.status }),
      ...(query.search === undefined || query.search === '' ? {} : personFilter(query.search)),
    })
      .select({ backup: 0 })
      .sort({ createdAt: -1 })
      .limit(query.limit)
      .lean<ItFpRemovalDoc[]>()
      .exec();
    const counts = await ItFpRemovalModel.aggregate<{ _id: string; n: number }>([
      { $match: branchFilter<ItFpRemovalDoc>('branchId', visible) },
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]).exec();
    const by = new Map(counts.map((c) => [c._id, c.n]));
    const n = (s: string) => by.get(s) ?? 0;
    return {
      removals: docs.map((d) => this.removalDto(d, names)),
      totals: {
        open: OPEN.reduce((sum, s) => sum + n(s), 0),
        waiting: n('waiting') + n('backingUp') + n('commanded'),
        failed: n('failed'),
        done: n('done'),
        skipped: n('skipped'),
        pendingApproval: n('pendingApproval'),
        cancelled: n('cancelled'),
      },
    };
  }

  /**
   * What an open page keeps asking: how far each machine is, and the removals that changed since
   * it last asked. Worked out from the stored rows on every read, so a refreshed page, or somebody
   * else's, shows the same.
   */
  async live(query: ItFpRemovalsLiveQuery, scope: ScopeSelector): Promise<ItFpRemovalsLiveDto> {
    await ensure.removals();
    const now = new Date();
    const visible = visibleBranches(scope);
    const [names, changed, machines] = await Promise.all([
      branchNames(),
      query.since === undefined
        ? []
        : ItFpRemovalModel.find({ ...branchFilter<ItFpRemovalDoc>('branchId', visible), updatedAt: { $gte: new Date(query.since) } })
            .select({ backup: 0 })
            .sort({ updatedAt: 1, _id: 1 })
            .limit(IT_FP_CHECK_ROWS_MAX)
            .lean<ItFpRemovalDoc[]>()
            .exec(),
      this.queues(visible, now),
    ]);
    // An answer that was cut goes on from where it stopped; a whole one from a little before now.
    const cut = changed.length === IT_FP_CHECK_ROWS_MAX ? changed.at(-1)?.updatedAt : undefined;
    return {
      machines,
      changed: changed.map((d) => this.removalDto(d, names)),
      at: (cut ?? new Date(now.getTime() - LIVE_OVERLAP_MS)).toISOString(),
    };
  }

  /** Every machine with a removal on its way, or whose last run finished within a day. */
  private async queues(visible: string[] | null, now: Date): Promise<ItFpMachineQueueDto[]> {
    const onItsWay = await ItFpRemovalModel.aggregate<{ _id: string; waiting: number; inProgress: number; first: Date }>([
      { $match: { ...branchFilter<ItFpRemovalDoc>('branchId', visible), status: { $in: [...ACTIVE] } } },
      {
        $group: {
          _id: '$machineKey',
          waiting: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'waiting'] }, { $lte: ['$startedAt', null] }] }, 1, 0] } },
          inProgress: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'waiting'] }, { $lte: ['$startedAt', null] }] }, 0, 1] } },
          first: { $min: '$createdAt' },
        },
      },
    ]).exec();
    const active = new Map(onItsWay.map((q) => [q._id, q]));
    // Only the machines with something to say: this is asked every few seconds by an open page.
    // `updatedAt` is there for its index; it is never before `finishedAt`.
    const shownSince = new Date(now.getTime() - RUN_SHOWN_MS);
    const lately = await ItFpRemovalModel.distinct('machineKey', {
      ...branchFilter<ItFpRemovalDoc>('branchId', visible),
      updatedAt: { $gte: shownSince },
      finishedAt: { $gte: shownSince },
    }).exec();
    const machines = await ItFpMachineModel.find({
      ...branchFilter<ItFpMachineDoc>('branchId', visible),
      $or: [{ key: { $in: [...active.keys()] } }, { key: { $in: lately }, isGone: false, removalsSince: { $ne: null } }],
    })
      .select({ people: 0, admins: 0 })
      .sort({ name: 1 })
      .lean<ItFpMachineDoc[]>()
      .exec();
    if (machines.length === 0) return [];
    const [servers, names] = await Promise.all([
      ItFpServerModel.find({ serverId: { $in: [...new Set(machines.map((m) => m.serverId))] } }).lean<ItFpServerDoc[]>().exec(),
      branchNames(),
    ]);
    const serverById = new Map(servers.map((s) => [s.serverId, s]));
    const out: ItFpMachineQueueDto[] = [];
    for (const m of machines) {
      const q = active.get(m.key);
      const since = m.removalsSince ?? q?.first ?? null;
      if (since === null) continue;
      const [over, last] = await Promise.all([
        ItFpRemovalModel.aggregate<{ _id: string; n: number; last: Date | null }>([
          // `queuedAt`: one that was only planned, and cancelled, was never part of the run. One
          // skipped out of the queue is, and has no end.
          {
            $match: {
              machineKey: m.key,
              $or: [
                { status: { $in: [...FINAL] }, finishedAt: { $gte: since }, queuedAt: { $ne: null } },
                { status: 'skipped', queuedAt: { $gte: since } },
              ],
            },
          },
          { $group: { _id: '$status', n: { $sum: 1 }, last: { $max: '$finishedAt' } } },
        ]).exec(),
        // The pace is the machine's: one stopped here, or found gone already, took none of its time.
        ItFpRemovalModel.find({ machineKey: m.key, finishedAt: { $gte: since }, status: { $in: ['done', 'failed'] }, exportCommandId: { $ne: null } })
          .select({ finishedAt: 1 })
          .sort({ finishedAt: -1 })
          .limit(PACE_SAMPLE)
          .lean<Pick<ItFpRemovalDoc, 'finishedAt'>[]>()
          .exec(),
      ]);
      const n = (status: string): number => over.find((o) => o._id === status)?.n ?? 0;
      const total = (q?.waiting ?? 0) + (q?.inProgress ?? 0);
      const finished = last.flatMap((r) => (r.finishedAt === null ? [] : [r.finishedAt]));
      // The run ended with the last of them, however it ended: «Stop» ends one too.
      const lastAt = latest(...over.map((o) => o.last));
      if (total === 0 && now.getTime() - (lastAt ?? since).getTime() > RUN_SHOWN_MS) continue;
      if (total === 0 && over.length === 0) continue;
      const server = serverById.get(m.serverId);
      const pause =
        total === 0
          ? null
          : queuePause(
              m,
              {
                online: isOnline(server, now.getTime()),
                connectorOnline: server?.connectorOnline ?? false,
                lastReportAt: server?.lastReportAt ?? null,
              },
              now,
            );
      out.push({
        machineKey: m.key,
        machineName: m.name,
        branch: branchRef(names, m.branchId),
        serverName: server?.name ?? '—',
        serverVersion: server?.version ?? null,
        atOnce: itFpRemovalsAtOnce(server?.version),
        waiting: q?.waiting ?? 0,
        inProgress: q?.inProgress ?? 0,
        removed: n('done'),
        failed: n('failed'),
        stopped: n('cancelled') + n('skipped'),
        startedAt: since.toISOString(),
        finishedAt: total === 0 ? (lastAt?.toISOString() ?? null) : null,
        paused: pause === null ? null : { reason: pause.reason, since: pause.since?.toISOString() ?? null, detail: pause.detail },
        secondsLeft: pause === null && total > 0 ? secondsLeft(finished, total) : null,
      });
    }
    return out;
  }

  private async mine(id: string, scope: ScopeSelector): Promise<ItFpRemovalDoc> {
    await ensure.removals();
    const r = await ItFpRemovalModel.findOne({
      _id: new Types.ObjectId(id),
      ...branchFilter<ItFpRemovalDoc>('branchId', visibleBranches(scope)),
    })
      .select({ backup: 0 })
      .lean<ItFpRemovalDoc>()
      .exec();
    if (r === null) throw new NotFoundError('unknown removal');
    return r;
  }

  /** What puts a failed removal back in its machine's queue, at the end, with a clean slate. */
  private queuedAgain(ctx: AuthContext, now: Date) {
    return {
      $set: {
        status: 'waiting',
        message: 'Queued again by hand.',
        detail: null,
        finishedAt: null,
        exportCommandId: null,
        deleteCommandId: null,
        queuedAt: now,
        startedAt: null,
        misses: 0,
        missedAt: null,
        stopAskedAt: null,
        updatedBy: new Types.ObjectId(ctx.userId),
      },
      $inc: { attempts: 1 },
    };
  }

  /**
   * One failed removal back into its queue, only if it is still failed: two people pressing at once
   * never queue it twice. Somebody who asked for the person afresh in the same moment was first,
   * and theirs is the one that counts (`superseded`).
   *
   * One whose fingerprints were saved more than a day ago stays as it is, with them, and a NEW
   * removal takes the person: they may have been rehired since, and registered other fingers.
   */
  private async queueAgain(ctx: AuthContext, r: ItFpRemovalDoc, now: Date): Promise<Types.ObjectId | 'notFailed' | 'superseded'> {
    try {
      if (r.backupAt !== null && now.getTime() - r.backupAt.getTime() > BACKUP_GOOD_MS) {
        const target: RemovalTarget = {
          machineKey: r.machineKey,
          machineName: r.machineName,
          serverId: r.serverId,
          branchId: r.branchId,
          personId: r.userId,
          personName: r.personName,
          employeeId: r.employeeId === null ? null : String(r.employeeId),
          employeeCode: r.employeeCode,
          matchedBy: r.matchedBy === null ? null : (r.matchedBy as ItFpMatchedByDto),
          serverOnline: true,
        };
        return (await this.open(target, 'manual', null, now, { userId: ctx.userId, name: actorName(ctx) }))._id;
      }
      const moved = await ItFpRemovalModel.updateOne({ _id: r._id, status: 'failed' }, this.queuedAgain(ctx, now)).exec();
      if (moved.modifiedCount === 0) return 'notFailed';
      await auditService.record({
        entityRef: removalRef(String(r._id)),
        action: 'statusChange',
        changes: [{ field: 'status', old: 'failed', new: 'waiting' }],
      });
      return r._id;
    } catch (err) {
      if (refusedAsSecond(err)) return 'superseded';
      throw err;
    }
  }

  /** Try a failed removal again: back into the queue, with one more attempt on the clock. */
  async retry(ctx: AuthContext, id: string, scope: ScopeSelector): Promise<ItFpRemovalDto> {
    const r = await this.mine(id, scope);
    if (r.status !== 'failed') throw new BusinessRuleError('Only a failed removal can be tried again.');
    // A later one says where this person stands: put back since, or on their way already.
    const later = await ItFpRemovalModel.exists({ machineKey: r.machineKey, userId: r.userId, createdAt: { $gt: r.createdAt } }).exec();
    if (later !== null) throw new BusinessRuleError('This person has a later removal on the same machine. Run the check again and use that one.');
    const now = new Date();
    await this.startRuns([r.machineKey], now);
    const moved = await this.queueAgain(ctx, r, now);
    if (moved === 'superseded') throw new BusinessRuleError('This person has a later removal on the same machine. Run the check again and use that one.');
    if (moved === 'notFailed') throw new BusinessRuleError('Only a failed removal can be tried again.');
    return this.read(String(moved));
  }

  /**
   * «Retry all failed»: the ones the page is showing.
   *
   * THE LIST IS RE-READ FIRST, as for a new removal: who is still on the machine, still gone from
   * the company, not an admin, not seen lately. The answer says how many go and why the others do
   * not, and with `preview` that is all it does. Those that go take the ordinary queue, and every
   * rule is checked again before anything is asked of the machine.
   */
  async retryFailed(ctx: AuthContext, input: RetryItFpRemovals, scope: ScopeSelector): Promise<ItFpRemovalsRetryDto> {
    await ensure.removals();
    const visible = visibleBranches(scope);
    const [scanned, docs] = await Promise.all([
      this.scan(visible),
      ItFpRemovalModel.find({ _id: { $in: input.ids.map((id) => new Types.ObjectId(id)) }, ...branchFilter<ItFpRemovalDoc>('branchId', visible) })
        .select({ backup: 0 })
        .lean<ItFpRemovalDoc[]>()
        .exec(),
    ]);
    const byKey = new Map(scanned.rows.map((s) => [s.row.rowKey, s.row]));
    const go: typeof docs = [];
    const left = new Map<ItFpRetrySkip, number>();
    const leave = (why: ItFpRetrySkip): void => void left.set(why, (left.get(why) ?? 0) + 1);
    for (const d of docs) {
      const row = byKey.get(rowKeyOf(d.machineKey, d.userId));
      if (d.status !== 'failed') leave('notFailed');
      else if (row === undefined) leave('notListed');
      else if (row.removal?.id !== String(d._id)) leave('superseded');
      else if (row.blockers[0] !== undefined) leave(row.blockers[0]);
      else go.push(d);
    }
    const answer = (ids: readonly { _id: Types.ObjectId }[]): ItFpRemovalsRetryDto => ({
      ids: ids.map((d) => String(d._id)),
      skipped: [...left].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    });
    if (input.preview || go.length === 0) return answer(go);

    const now = new Date();
    const machines = [...new Set(go.map((d) => d.machineKey))];
    await this.startRuns(machines, now);
    const queued: { _id: Types.ObjectId }[] = [];
    for (const d of go) {
      const moved = await this.queueAgain(ctx, d, now);
      if (moved === 'notFailed' || moved === 'superseded') leave(moved);
      else queued.push({ _id: moved });
    }
    await this.startNow(machines);
    return answer(queued);
  }

  /**
   * «Stop»: the people these machines have not been asked about yet stay on them. The ones in
   * progress finish: their request is with the branch server and cannot be taken back. It is
   * written on them all the same: if that request comes to nothing, they are not asked for again.
   */
  async stop(ctx: AuthContext, input: StopItFpRemovals, scope: ScopeSelector): Promise<ItFpRemovalsStoppedDto> {
    await ensure.removals();
    const on = { machineKey: { $in: input.machineKeys }, ...branchFilter<ItFpRemovalDoc>('branchId', visibleBranches(scope)) };
    const at = new Date();
    const by = new Types.ObjectId(ctx.userId);
    // In one write, so that no report hands anybody out half way through it; then whoever is in
    // progress, those who started a moment before it included. One whose fingerprints are saved and
    // whose deletion nobody was asked for yet is stopped with the waiting ones.
    const ended = { status: 'cancelled', message: STOPPED, finishedAt: at, updatedBy: by };
    await ItFpRemovalModel.updateMany({ ...on, status: 'waiting' }, { $set: { ...ended, detail: null } }).exec();
    await ItFpRemovalModel.updateMany({ ...on, status: { $in: [...ACTIVE] }, createdAt: { $lte: at } }, { $set: { stopAskedAt: at } }).exec();
    const stopped = await ItFpRemovalModel.find({ ...on, ...ended }).select({ _id: 1 }).lean<Pick<ItFpRemovalDoc, '_id'>[]>().exec();
    await auditService.recordMany(
      stopped.map(({ _id: id }) => ({
        entityRef: removalRef(String(id)),
        action: 'statusChange' as const,
        changes: [
          { field: 'status', old: 'waiting', new: 'cancelled' },
          { field: 'message', old: null, new: 'Stopped by hand before its turn.' },
        ],
      })),
    );
    await this.settleStopped(input.machineKeys, new Date());
    return { stopped: stopped.length, finishing: await ItFpRemovalModel.countDocuments({ ...on, status: { $in: [...ACTIVE] } }).exec() };
  }

  /**
   * «Skip this person» / undo it. A skipped person stays skipped until somebody undoes it — which
   * is why `skipped` is one of the OPEN statuses: it holds the person's place, so no sweep can
   * quietly queue them again behind the owner's back.
   *
   * A person an admin PUT BACK is skipped by that alone (`autoHold`). Off lets the automatic mode
   * have them again, on takes that back; the removal itself stays as it was.
   */
  async skip(ctx: AuthContext, id: string, on: boolean, scope: ScopeSelector): Promise<ItFpRemovalDto> {
    const r = await this.mine(id, scope);
    if (r.status === 'done') return this.holdAfterPutBack(ctx, r, on);
    if (on && (!['scheduled', 'pendingApproval', 'waiting'].includes(r.status) || r.startedAt != null)) {
      throw new BusinessRuleError('Only a removal that has not started can be skipped.');
    }
    if (!on && r.status !== 'skipped') throw new BusinessRuleError('This removal is not skipped.');
    const next: ItFpRemovalStatus = on ? 'skipped' : r.source === 'auto' ? 'scheduled' : 'waiting';
    const now = new Date();
    if (next === 'waiting') await this.startRuns([r.machineKey], now);
    const moved = await ItFpRemovalModel.updateOne(
      { _id: r._id, status: r.status, startedAt: null },
      {
        $set: {
          status: next,
          message: on ? 'Skipped by hand: this person stays on the machine until the skip is undone.' : 'Back in the queue.',
          ...(next === 'waiting' ? { queuedAt: now } : {}),
          // One the automatic mode had queued already has no date of its own: it goes on its next run.
          ...(next === 'scheduled' ? { dueAt: r.dueAt ?? now } : {}),
          updatedBy: new Types.ObjectId(ctx.userId),
        },
      },
    ).exec();
    // Its turn came while the page was open: the branch server has it now, and it finishes.
    if (moved.modifiedCount === 0) throw new BusinessRuleError('Only a removal that has not started can be skipped.');
    // An earlier try of it may have taken them off with nobody told.
    if (on) await this.settleStopped([r.machineKey], now);
    await auditService.record({
      entityRef: removalRef(id),
      action: 'update',
      changes: [{ field: 'status', old: r.status, new: next }],
    });
    return this.read(id);
  }

  /** Whether the automatic mode may have a person an admin put back. */
  private async holdAfterPutBack(ctx: AuthContext, r: ItFpRemovalDoc, on: boolean): Promise<ItFpRemovalDto> {
    const id = String(r._id);
    const before = this.removalDto(r, await branchNames());
    if (!itFpPutBackByAdmin({ ...before, autoSkipClearedAt: null })) {
      throw new BusinessRuleError(on ? 'Only a removal that has not started can be skipped.' : 'This removal is not skipped.');
    }
    await ItFpRemovalModel.updateOne(
      { _id: r._id },
      {
        $set: {
          autoSkipClearedAt: on ? null : new Date(),
          autoSkipClearedByUserId: on ? null : new Types.ObjectId(ctx.userId),
          autoSkipClearedByName: on ? null : actorName(ctx),
          updatedBy: new Types.ObjectId(ctx.userId),
        },
      },
    ).exec();
    await auditService.record({
      entityRef: removalRef(id),
      action: 'update',
      changes: [
        {
          field: 'automaticMode',
          old: before.autoSkipClearedAt === null ? 'leaves this person' : 'may remove this person',
          new: on ? 'leaves this person' : 'may remove this person',
        },
      ],
    });
    return this.read(id);
  }

  /** Let a run the safety limit parked go ahead, one person at a time. */
  async approve(ctx: AuthContext, id: string, scope: ScopeSelector): Promise<ItFpRemovalDto> {
    const r = await this.mine(id, scope);
    if (r.status !== 'pendingApproval') throw new BusinessRuleError('This removal is not waiting for approval.');
    const now = new Date();
    await this.startRuns([r.machineKey], now);
    await ItFpRemovalModel.updateOne(
      { _id: r._id, status: 'pendingApproval' },
      { $set: { status: 'waiting', queuedAt: now, message: 'Approved by hand.', updatedBy: new Types.ObjectId(ctx.userId) } },
    ).exec();
    await auditService.record({
      entityRef: removalRef(id),
      action: 'statusChange',
      changes: [{ field: 'status', old: 'pendingApproval', new: 'waiting' }],
    });
    await this.startNow([r.machineKey]);
    return this.read(id);
  }

  /**
   * Put the person back on the machine from the saved fingerprints — the rehire case.
   *
   * The backup is never opened here: it is handed to the branch server sealed, on its next report,
   * and opened at the moment it is given out (`openBackup`). It is not wiped afterwards, so the
   * same person can be put back a second time if it is needed, and the first time stays on record.
   *
   * A person removed AGAIN since is put back from that later removal, whose fingerprints are the
   * ones they had last; and nobody is put back on a machine that is still taking them off.
   */
  async restore(ctx: AuthContext, id: string, scope: ScopeSelector): Promise<ItFpRemovalDto> {
    if (!cryptoService.available()) {
      throw new BusinessRuleError('Putting a person back needs ECMS encryption to be set up (PLATFORM_ENCRYPTION_KEYS). Ask the ECMS administrator.');
    }
    const r = await this.mine(id, scope);
    if (r.status !== 'done') throw new BusinessRuleError('Only a removal that went through can be put back.');
    if (r.backupAt === null) throw new BusinessRuleError('No fingerprints were saved for this removal, so there is nothing to put back.');
    if (r.restoreCommandId !== null && r.restoredAt === null) {
      throw new BusinessRuleError('This person is already being put back on the machine.');
    }
    const m = await ItFpMachineModel.findOne({ key: r.machineKey }).lean<ItFpMachineDoc>().exec();
    if (m === null || m.isGone) throw new BusinessRuleError('That machine is no longer reported by its branch server.');
    if (!m.enabled) throw new BusinessRuleError(`${m.name} is turned off on its branch server.`);
    const server = await ItFpServerModel.findOne({ serverId: r.serverId }).lean<ItFpServerDoc>().exec();
    if (!isOnline(server)) {
      throw new BusinessRuleError(`The branch server of ${m.name} is offline, so the machine cannot be reached right now.`);
    }
    const others = { machineKey: r.machineKey, userId: r.userId, _id: { $ne: r._id } };
    const [leaving, asked, later] = await Promise.all([
      ItFpRemovalModel.exists({ ...others, status: { $in: [...ACTIVE] } }).exec(),
      ItFpCommandModel.exists({ machineKey: r.machineKey, userId: r.userId, kind: 'delete_person', status: { $in: [...OPEN_STATUSES] } }).exec(),
      ItFpRemovalModel.exists({ ...others, status: 'done', backupAt: { $ne: null }, createdAt: { $gt: r.createdAt } }).exec(),
    ]);
    if (leaving !== null || asked !== null) {
      throw new BusinessRuleError('This person is being removed from the machine right now. Stop that, or wait for it to finish.');
    }
    if (later !== null) {
      throw new BusinessRuleError('This person was removed again after this. Put them back from the later removal: it holds their last fingerprints.');
    }
    const by = new Types.ObjectId(ctx.userId);
    // The removal is claimed before the command is written, as in `advance`: two presses at once
    // never make two restores, and what was restored before stays on record.
    const importId = new Types.ObjectId();
    const claimed = await ItFpRemovalModel.updateOne(
      { _id: r._id, status: 'done', backupAt: { $ne: null }, restoreCommandId: r.restoreCommandId, restoredAt: r.restoredAt },
      {
        $set: {
          restoreCommandId: importId,
          restoredByUserId: by,
          restoredByName: actorName(ctx),
          restoredAt: null,
          autoSkipClearedAt: null,
          autoSkipClearedByUserId: null,
          autoSkipClearedByName: null,
          message: 'Putting this person back on the machine from the saved fingerprints.',
          detail: null,
          updatedBy: by,
        },
        ...(r.restoredAt === null
          ? {}
          : { $push: { earlierRestores: { at: r.restoredAt, userId: r.restoredByUserId, name: r.restoredByName } } }),
      },
    ).exec();
    if (claimed.modifiedCount === 0) throw new BusinessRuleError('This person is already being put back on the machine.');
    await ItFpCommandModel.create({
      _id: importId,
      kind: 'import_person',
      machineKey: m.key,
      serverId: m.serverId,
      branchId: m.branchId,
      machineName: m.name,
      userId: r.userId,
      personName: r.personName,
      status: 'waiting',
      removalId: r._id,
      requestedByName: actorName(ctx),
      createdBy: by,
      updatedBy: by,
    });
    await auditService.record({
      entityRef: removalRef(id),
      action: 'restore',
      changes: [
        { field: 'machine', old: null, new: `${m.name} (${m.key})` },
        { field: 'personId', old: null, new: r.userId },
      ],
    });
    return this.read(id);
  }

  /**
   * Delete the saved fingerprints of one removal.
   *
   * Nothing deletes a backup on its own — «keep fingerprint backups forever no expiry don't delete
   * them automatically». This is the one door, it is behind `itFingerprint.manage`, it is audited,
   * and it CANNOT BE UNDONE: the templates are gone and that person can no longer be put back from
   * here. The page says exactly that before it asks.
   */
  async deleteBackup(ctx: AuthContext, id: string, scope: ScopeSelector): Promise<ItFpRemovalDto> {
    const r = await this.mine(id, scope);
    if (r.backupAt === null) throw new BusinessRuleError('There are no saved fingerprints on this removal.');
    // The deletion that needs them is on its way: nobody is deleted without a copy to go back to.
    if (ACTIVE.includes(r.status)) throw new BusinessRuleError('This removal is still on its way. Wait for it to finish, or stop it first.');
    if (await this.mayBeOff(r, new Date())) {
      throw new BusinessRuleError(
        'The branch server was asked to delete this person and nobody knows yet whether it did. Keep the fingerprints until the machine’s list has been read again, and try later.',
      );
    }
    // Asked again in the write itself: somebody may be trying the same removal again right now.
    const dropped = await ItFpRemovalModel.updateOne(
      { _id: r._id, status: { $nin: [...ACTIVE] } },
      {
        $set: {
          backup: null,
          backupAt: null,
          backupFingers: null,
          message: 'The saved fingerprints were deleted by hand. This person can no longer be put back from here.',
          updatedBy: new Types.ObjectId(ctx.userId),
        },
      },
    ).exec();
    if (dropped.modifiedCount === 0) throw new BusinessRuleError('This removal is still on its way. Wait for it to finish, or stop it first.');
    await auditService.record({
      entityRef: removalRef(id),
      action: 'delete',
      changes: [{ field: 'backup', old: `${r.backupFingers ?? 0} fingerprint(s)`, new: 'deleted' }],
    });
    return this.read(id);
  }

  /**
   * Whether this person may be off the machine, or may still be taken off it, with nobody knowing:
   * these fingerprints are then the only copy there is.
   *
   * It is known once no deletion of theirs is with the branch server and the machine was read after
   * the last one; `settleStopped` has then written down whoever is off it. The branch server's
   * reports are no proof of that: it goes on repeating the last list it read. A machine that never
   * comes back does not keep them for good: `SETTLE_MS`.
   */
  private async mayBeOff(r: ItFpRemovalDoc, now: Date): Promise<boolean> {
    const asked = (await this.deletionsOf([r], now)).get(String(r._id));
    if (asked === undefined || now.getTime() - asked.lastAt.getTime() > SETTLE_MS) return false;
    if (asked.out) return true;
    if (r.status === 'done' || !asked.maybe) return false;
    const m = await ItFpMachineModel.findOne({ key: r.machineKey })
      .select({ peopleAt: 1, lastSync: 1, peopleHash: 1, storedPeopleHash: 1 })
      .lean<Pick<ItFpMachineDoc, 'peopleAt' | 'lastSync' | 'peopleHash' | 'storedPeopleHash'>>()
      .exec();
    if (m === null) return false;
    if (m.peopleHash !== m.storedPeopleHash) return true;
    const synced = m.lastSync?.status === 'succeeded' && m.lastSync.at !== null ? new Date(m.lastSync.at).getTime() - BRANCH_CLOCK_MS : 0;
    return Math.max(m.peopleAt?.getTime() ?? 0, synced || 0) <= asked.lastAt.getTime();
  }

  private async read(id: string): Promise<ItFpRemovalDto> {
    const [names, doc] = await Promise.all([
      branchNames(),
      ItFpRemovalModel.findById(id).select({ backup: 0 }).lean<ItFpRemovalDoc>().exec(),
    ]);
    if (doc === null) throw new NotFoundError('unknown removal');
    return this.removalDto(doc, names);
  }

  // ── The automatic mode ────────────────────────────────────────────────────────────────────
  //
  // Three ways in, and the same gate at the end of all of them.
  //
  //   `EmployeeExited`  schedules the person, due when the grace period ends. It schedules ONLY —
  //                     the event fires BEFORE the employee document is saved (the contract says
  //                     so, and says why), so nothing it writes may be acted on from the facts it
  //                     has. It is a reminder, and it is what fills the «will be removed on …»
  //                     list with a «skip this person» beside each row.
  //   the 02:00 sweep   re-reads everything through `scan()` and decides. It is the only place a
  //                     removal becomes automatic, and it is where the safety limit lives.
  //   `EmployeeRehired` cancels whatever is pending for that person, at once.
  //
  // A DRY RUN WRITES NOTHING. Not «writes less» — nothing: it computes the run, reports what it
  // would have done, and leaves every row exactly where it was. That is the only version of the
  // word with one meaning, and it is what makes «run a dry run now» a button with no consequences.

  /**
   * Somebody's service has ended: schedule them off the machines they are on, after the grace
   * period.
   *
   * Nothing is asked of any machine here. The row is `scheduled` with its due date, which is what
   * puts «will be removed on …» on the dashboard with a «skip this person» beside it — and the
   * sweep re-verifies every rule before it acts, by which time the exit is saved and visible.
   */
  async onEmployeeExited(payload: { employeeId: string; code: string; exitType: string; effectiveDate: string }): Promise<void> {
    const policy = await this.policy();
    if (!policy.enabled) return; // the switch is off: the sweep catches up the day it is turned on
    // `hr.employee.exited` carries the date DATE-ONLY («2026-12-09»), because the emit happens
    // before the employee document is saved and a re-read would give the state from before the
    // exit. A full timestamp is accepted too: a replay, an automation or a second producer sending
    // one must not make this handler a silent no-op — in this path «nothing happened» means a
    // leaver is never scheduled at all, and nobody would see it.
    const raw = payload.effectiveDate;
    const exitDate = /^\d{4}-\d{2}-\d{2}$/u.test(raw) ? new Date(`${raw}T00:00:00.000Z`) : new Date(raw);
    if (Number.isNaN(exitDate.getTime())) {
      logger.warn({ code: payload.code }, 'fingerprint leavers: an exit arrived with a date that cannot be read');
      return;
    }
    const dueAt = graceEndsAt(exitDate, policy.graceDays) ?? new Date();
    const allowed = new Set(policy.branchIds);
    const held = await this.machinesHolding(payload.employeeId, payload.code);
    for (const h of held) {
      const branch = h.machine.branchId === null ? null : String(h.machine.branchId);
      // Empty means NOWHERE: a branch has to be ticked before anything is scheduled off a door in it.
      if (branch === null || !allowed.has(branch)) continue;
      if (h.person.admin) continue; // an admin is never automatic: it is listed as needing a person
      const open = await ItFpRemovalModel.exists({ machineKey: h.machine.key, userId: h.person.id, status: { $in: [...OPEN] } }).exec();
      if (open !== null) continue;
      if (await this.putBackByAdmin(h.machine.key, h.person.id)) continue;
      try {
        await this.open(
          {
            machineKey: h.machine.key,
            machineName: h.machine.name,
            serverId: h.machine.serverId,
            branchId: h.machine.branchId,
            personId: h.person.id,
            personName: h.person.name,
            employeeId: payload.employeeId,
            employeeCode: payload.code,
            matchedBy: h.matchedBy,
            serverOnline: false,
          },
          'auto',
          dueAt,
          new Date(),
          { userId: null, name: null },
        );
      } catch (err) {
        // Another path scheduled the same person a moment ago (the open-removal index refused this
        // one). An exit must not fail because of the fingerprint machines, so it is logged only.
        logger.warn(
          { machineKey: h.machine.key, error: err instanceof Error ? err.name : 'unknown' },
          'fingerprint leavers: scheduling an exited employee did not write a row',
        );
      }
    }
  }

  /** An admin put this person back, and nothing took them off since (`autoHold`). */
  private async putBackByAdmin(machineKey: string, userId: string): Promise<boolean> {
    const did = await ItFpRemovalModel.find({ machineKey, userId, status: 'done' }).select({ backup: 0 }).lean<ItFpRemovalDoc[]>().exec();
    const from = itFpPutBackFrom(did.map((d) => this.removalDto(d, new Map())));
    return from !== null && itFpPutBackByAdmin(from);
  }

  /** Their leaving date was corrected: a removal still waiting out the grace period waits from the new one. */
  async onExitCorrected(employeeId: string): Promise<void> {
    const [employee] = (await employeeRepository.findFactsByIdsSystem([
      employeeId,
    ])) as unknown as EmployeeFactsRow[];
    if (employee?.exit == null) return;
    const { graceDays } = await this.policy();
    // The day itself, as `onEmployeeExited` counts it: the file may hold an hour with it.
    const lastDay = new Date(employee.exit.effectiveDate.toISOString().slice(0, 10));
    await ItFpRemovalModel.updateMany(
      { employeeId: new Types.ObjectId(employeeId), source: 'auto', status: 'scheduled' },
      { $set: { dueAt: graceEndsAt(lastDay, graceDays) } },
    ).exec();
  }

  /** Rehired: whatever is pending for that person comes off the queue now. */
  async onEmployeeRehired(payload: { employeeId: string; code: string }): Promise<void> {
    await ensure.removals();
    const pending = await ItFpRemovalModel.find({
      $or: [{ employeeId: new Types.ObjectId(payload.employeeId) }, { employeeCode: payload.code }],
      status: { $in: [...OPEN] },
    })
      .select({ backup: 0 })
      .lean<ItFpRemovalDoc[]>()
      .exec();
    for (const r of pending) {
      await this.close(r, 'cancelled', `Cancelled: ${payload.code} was rehired, so this person stays on the machine.`, new Date());
    }
    if (pending.length > 0) await this.settleStopped([...new Set(pending.map((r) => r.machineKey))], new Date());
  }

  /**
   * Which machines hold this employee, and under which id.
   *
   * Two ways, the same two as the check and in the same order: the stored enrolment for a device,
   * then the code rule. Used only by the exit event, which has one person to find rather than a
   * fleet to read.
   */
  private async machinesHolding(
    employeeId: string,
    code: string,
  ): Promise<{ machine: ItFpMachineDoc; person: ItFpPersonSub; matchedBy: ItFpMatchedByDto }[]> {
    const enrollments = await AttendanceEnrollmentModel.find({ employeeId: new Types.ObjectId(employeeId) })
      .select({ deviceId: 1, enrollmentNo: 1 })
      .lean<{ deviceId: Types.ObjectId; enrollmentNo: string }[]>()
      .exec();
    const devices =
      enrollments.length === 0
        ? []
        : await AttendanceDeviceModel.find({ _id: { $in: enrollments.map((e) => e.deviceId) } })
            .select({ code: 1 })
            .lean<{ _id: Types.ObjectId; code: string }[]>()
            .exec();
    const codeByDevice = new Map(devices.map((d) => [String(d._id), d.code]));
    /** device code → the enrolment number that device knows this person by. */
    const enrolledOn = new Map<string, string>();
    for (const e of enrollments) {
      const c = codeByDevice.get(String(e.deviceId));
      if (c !== undefined) enrolledOn.set(normalizeDeviceCode(c), e.enrollmentNo);
    }
    // The terminal stores the id as a number, so the code arrives with its leading zero dropped.
    const guessed = code.replace(/^0+/, '');
    const ids = [...new Set([...enrolledOn.values(), guessed].filter((v) => v !== ''))];
    if (ids.length === 0) return [];
    const machines = await ItFpMachineModel.find({ isGone: false, 'people.id': { $in: ids } })
      .lean<ItFpMachineDoc[]>()
      .exec();
    const out: { machine: ItFpMachineDoc; person: ItFpPersonSub; matchedBy: ItFpMatchedByDto }[] = [];
    for (const machine of machines) {
      const deviceCode = machine.deviceCode === null ? null : normalizeDeviceCode(machine.deviceCode);
      const enrolledId = deviceCode === null ? undefined : enrolledOn.get(deviceCode);
      const people = machinePeople(machine);
      // The enrolment decides where it exists; only then the guess, and only if the enrolment did
      // not already name a DIFFERENT id on this very machine.
      const person =
        (enrolledId === undefined ? undefined : people.find((p) => p.id === enrolledId)) ??
        (enrolledId === undefined ? people.find((p) => p.id === guessed) : undefined);
      if (person === undefined) continue;
      out.push({ machine, person, matchedBy: person.id === enrolledId ? 'enrollment' : 'code' });
    }
    return out;
  }

  /**
   * The nightly sweep — «a daily run (02:00) catches anything missed» — and the page's «run a dry
   * run now», which is the same computation with `dryRunOnly` forced on.
   *
   * Four things can come of a run, and three of them delete nobody:
   *
   *   · the switch is off          → nothing happens at all (a dry run still reports, so somebody
   *                                  can see what turning it on would do);
   *   · DRY RUN                    → the run is computed and REPORTED, and not one row is written
   *                                  or advanced. «Would have removed four» and nothing else;
   *   · more than the safety limit → NOBODY is removed and the whole run is parked under «waiting
   *                                  for approval», which is the owner's own brake: «if one run
   *                                  wants to remove more than N people (default 20), it removes
   *                                  nobody»;
   *   · otherwise                  → each one goes into the queue and takes the ordinary path:
   *                                  server-side re-check, fingerprints saved, then deleted.
   *
   * `dryRunOnly` is what the page's button sends, and it is forced by the HANDLER rather than
   * trusted from the body — see `IT_FP_DRY_RUN_ONLY_NOTE`. It also runs with the switch off, which
   * is the whole point of a rehearsal.
   */
  async sweep(now = new Date(), options: { dryRunOnly?: boolean } = {}): Promise<ItFpSweepReportDto> {
    const policy = await this.policy();
    const dryRunOnly = options.dryRunOnly === true;
    const dryRun = dryRunOnly || policy.dryRun;
    const report: ItFpSweepReportDto = {
      enabled: policy.enabled,
      dryRun,
      considered: 0,
      scheduled: 0,
      queued: 0,
      parked: 0,
      cancelled: 0,
      branches: policy.branchIds.length,
    };
    // The nightly run does nothing while the switch is off. A rehearsal still reports, because
    // «what would this do if I turned it on» is the question it exists to answer.
    if (!policy.enabled && !dryRunOnly) return report;

    const scanned = await this.scan(null);
    const allowed = new Set(policy.branchIds);
    const inScope = (s: ScanRow): boolean => {
      const b = s.machine.branchId === null ? null : String(s.machine.branchId);
      return b !== null && allowed.has(b);
    };
    const mayGo = (s: ScanRow, graceDays: number): boolean =>
      inScope(s) &&
      mayRemoveAutomatically({
        verdict: s.verdict,
        person: s.person,
        machine: s.machineFacts,
        scans: s.scans,
        graceDays,
        now: scanned.now,
      });

    // A scheduled row that has come due. Its grace was decided when it was written, and `dueAt` IS
    // that decision — so the rules are asked again with no grace, never a second time with one.
    const due = (s: ScanRow): boolean =>
      s.row.removal?.status === 'scheduled' && s.row.removal.dueAt !== null && new Date(s.row.removal.dueAt) <= now;

    // Put back by an admin on purpose: this mode leaves them there until somebody removes them by
    // hand or clears it. Cleared, they are looked at again like a person never asked for before.
    const held = (s: ScanRow): boolean => s.row.autoHold !== null;
    const neverAsked = (s: ScanRow): boolean => s.row.removal === null || s.autoCleared;

    const ready = scanned.rows.filter((s) => due(s) && !held(s) && mayGo(s, 0));
    const fresh = scanned.rows.filter((s) => neverAsked(s) && !held(s) && mayGo(s, policy.graceDays));
    report.considered = ready.length + fresh.length;
    report.scheduled = scanned.rows.filter((s) => s.row.removal?.status === 'scheduled').length;

    // A DRY RUN STOPS HERE, having written nothing and asked no machine anything.
    if (dryRun) {
      logger.info({ ...report, dryRunOnly }, 'fingerprint leavers sweep: dry run, nothing written');
      return report;
    }

    // A scheduled row that no longer qualifies comes off the list with the reason on it.
    report.cancelled = await this.cancelStale(scanned, now, (s) => due(s) && (held(s) || !mayGo(s, 0)));

    if (report.considered > policy.runLimit) {
      // Nobody goes. The whole run waits for a person — one unusually large night is exactly the
      // shape of a mistake somewhere upstream, and this is the brake the owner asked for.
      logger.warn(
        { considered: report.considered, limit: policy.runLimit },
        'fingerprint leavers sweep: over the safety limit, nobody was removed',
      );
      const park = `Waiting for approval: this run wanted ${report.considered} people, over the limit of ${policy.runLimit}.`;
      for (const s of fresh) {
        await this.parkFresh(s, now, park);
        report.parked += 1;
      }
      for (const s of ready) {
        await ItFpRemovalModel.updateOne(
          { _id: new Types.ObjectId(s.row.removal?.id), status: 'scheduled' },
          { $set: { status: 'pendingApproval', message: park } },
        ).exec();
        report.parked += 1;
      }
      return report;
    }

    const machines = [...new Set([...fresh, ...ready].map((s) => s.row.machineKey))];
    await this.startRuns(machines, now);
    for (const s of fresh) {
      try {
        await this.open(targetOf(s), 'auto', null, now, { userId: null, name: null });
        report.queued += 1;
      } catch (err) {
        logger.warn({ rowKey: s.row.rowKey, error: err instanceof Error ? err.name : 'unknown' }, 'fingerprint leavers sweep: could not queue one row');
      }
    }
    for (const s of ready) {
      const moved = await ItFpRemovalModel.updateOne(
        { _id: new Types.ObjectId(s.row.removal?.id), status: 'scheduled' },
        { $set: { status: 'waiting', queuedAt: now, message: 'The grace period has passed. Reading the fingerprints before deleting.' } },
      ).exec();
      if (moved.modifiedCount > 0) report.queued += 1;
    }
    await this.startNow(machines);
    return report;
  }

  /** Write a parked row for a candidate the safety limit caught before it had a removal of its own. */
  private async parkFresh(s: ScanRow, now: Date, message: string): Promise<void> {
    try {
      const created = await this.open(targetOf(s), 'auto', now, now, { userId: null, name: null });
      await ItFpRemovalModel.updateOne(
        { _id: created._id, status: 'scheduled' },
        { $set: { status: 'pendingApproval', message } },
      ).exec();
    } catch (err) {
      logger.warn({ rowKey: s.row.rowKey, error: err instanceof Error ? err.name : 'unknown' }, 'fingerprint leavers sweep: could not park a row');
    }
  }

  /**
   * Cancel the pending removals a run should no longer carry out.
   *
   * Two kinds: a row the scan still lists but something now blocks (`blocked` decides those), and
   * a row that has left the list entirely — the person was rehired, or somebody took them off the
   * machine at the branch. Only machines this scan could READ are judged for the second kind: a
   * branch whose server was down tonight must not have its queue emptied for being quiet.
   */
  private async cancelStale(scanned: ScanResult, now: Date, blocked: (s: ScanRow) => boolean): Promise<number> {
    const readable = new Set(scanned.dto.machines.map((m) => m.machineKey));
    const listed = new Set(scanned.rows.map((s) => s.row.rowKey));
    let n = 0;
    for (const s of scanned.rows.filter(blocked)) {
      const id = s.row.removal?.id;
      if (id === undefined) continue;
      const doc = await ItFpRemovalModel.findById(id).select({ backup: 0 }).lean<ItFpRemovalDoc>().exec();
      if (doc === null) continue;
      const why = s.row.blockers[0];
      await this.close(
        doc,
        'cancelled',
        why !== undefined
          ? this.blockerReason(why, blockedFromRow(s.row))
          : s.row.autoHold !== null
            ? 'An admin put this person back on the machine, so the automatic mode leaves them there.'
            : 'No longer due for automatic removal.',
        now,
      );
      n += 1;
    }
    const pending = await ItFpRemovalModel.find({ status: { $in: ['scheduled', 'pendingApproval'] }, source: 'auto' })
      .select({ backup: 0 })
      .lean<ItFpRemovalDoc[]>()
      .exec();
    for (const doc of pending) {
      const key = rowKeyOf(doc.machineKey, doc.userId);
      if (listed.has(key) || !readable.has(doc.machineKey)) continue;
      await this.close(doc, 'cancelled', 'Cancelled: this person is no longer on the leavers check for that machine.', now);
      n += 1;
    }
    return n;
  }
}

export const itFpLeaversService = new ItFpLeaversService();
