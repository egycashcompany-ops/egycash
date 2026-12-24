// IT › Fingerprint machines — what the branch servers report, and what the dashboard asks of them
// (packages/contracts/src/modules/it-fingerprint-fleet.ts has the whole picture).
//
// FOUR COLLECTIONS, three of them operational:
//   it_fp_servers   one row per branch server (its uuid), refreshed on every report
//   it_fp_machines  one row per machine (`<serverId>:<configId>`), refreshed on every report; the
//                   people list only when its hash changes (the server sends it when asked)
//   it_fp_commands  every action asked from the dashboard and its outcome — the trail of who did
//                   what to which machine, kept like any business record
//   it_fp_transfers one per move of a person between branches; its SEALED payload (the person's
//                   fingerprints) lives only until the new machine has it, 24 hours at most
//
// `branchId` on every row is the scope anchor: a branch-scoped reader sees their branches' machines
// and commands. A machine's branch is the one HR › Attendance › Devices gives its serial, else the
// reporting account's branch; a machine with neither is seen only organization-wide.
import { Schema, model, type Types } from 'mongoose';
import { type SealedValue } from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

// ── Servers ─────────────────────────────────────────────────────────────────────────────────

export interface ItFpServerDoc extends BaseDocFields {
  serverId: string;
  name: string;
  version: string | null;
  connectorOnline: boolean;
  lastReportAt: Date;
  /** The ECMS account that reports for it (the branch's link account). */
  reportedByUserId: Types.ObjectId | null;
  branchId: Types.ObjectId | null;
  /** Filed under this ECMS branch on the dashboard; wins over the name and the link account. */
  branchOverride: Types.ObjectId | null;
  /** How `branchId` was found: manual / name / account. */
  branchSource: string | null;
  /** Someone has the dashboard open: report every few seconds rather than every quarter minute. */
  watchedUntil: Date | null;
  /** A machine page is open on its Records tab: the days ECMS wants from this server. */
  recordRequests: { machineKey: string; date: string; at: Date }[];
  /** Its automatic syncs as it last reported them; null until a branch server new enough reports them. */
  schedule: { times: string[]; onReconnect: boolean; live: boolean } | null;
  /** Its removals are being handed out until this moment, so two reports never hand out the same slot. */
  drainingUntil: Date | null;
}

const serverSchema = new Schema<ItFpServerDoc>(
  {
    serverId: { type: String, required: true },
    name: { type: String, required: true },
    version: { type: String, default: null },
    connectorOnline: { type: Boolean, required: true, default: false },
    lastReportAt: { type: Date, required: true },
    reportedByUserId: { type: Schema.Types.ObjectId, default: null },
    branchId: { type: Schema.Types.ObjectId, default: null },
    branchOverride: { type: Schema.Types.ObjectId, default: null },
    branchSource: { type: String, default: null },
    watchedUntil: { type: Date, default: null },
    recordRequests: { type: [{ machineKey: String, date: String, at: Date, _id: false }], default: [] },
    schedule: { type: Schema.Types.Mixed, default: null },
    drainingUntil: { type: Date, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);
serverSchema.index({ serverId: 1 }, { unique: true, name: 'ux_server' });

export const ItFpServerModel = model<ItFpServerDoc>('ItFpServer', serverSchema, 'it_fp_servers');

// ── Machines ────────────────────────────────────────────────────────────────────────────────

export interface ItFpPersonSub {
  id: string;
  name: string | null;
  admin: boolean;
}

export interface ItFpMachineDoc extends BaseDocFields {
  key: string;
  serverId: string;
  branchId: Types.ObjectId | null;
  /** HR › Attendance › Devices has this machine's code (its scans are filed in ECMS). */
  registered: boolean;
  name: string;
  ip: string;
  port: number;
  role: 'attendance' | 'enroll';
  enabled: boolean;
  serial: string | null;
  deviceCode: string | null;
  model: string | null;
  firmware: string | null;
  fpVersion: number | null;
  lastSync: { status: string; at: string | null; message: string | null } | null;
  lastScanAt: string | null;
  live: { state: string; message: string | null; at: string } | null;
  capacity: {
    users: number;
    usersCap: number;
    fingers: number;
    fingersCap: number;
    records: number;
    recordsCap: number;
    at: string;
  } | null;
  /** Its clock against its branch server's at the last sync (+ = ahead); null = not known yet. */
  clock: { driftSeconds: number; at: string } | null;
  peopleCount: number;
  admins: ItFpPersonSub[];
  /** The hash the server reported, and the hash of the list stored below (the server sends it when they differ). */
  peopleHash: string;
  storedPeopleHash: string | null;
  people: ItFpPersonSub[];
  /**
   * When ECMS last READ this machine's people list. Null = never.
   *
   * `updatedAt` cannot answer this: every report touches the row, so it says «seconds ago» about a
   * machine whose people were last read in March. The leavers check needs the real answer — a list
   * older than a day is a list that may name somebody no longer on the machine at all.
   */
  peopleAt: Date | null;
  lastReportAt: Date;
  /** No longer in its server's report (removed from that server's Settings). */
  isGone: boolean;
  /**
   * When it was first left out of its server's report. Null = it is there, or somebody took it off:
   * a machine that is only missing for a moment keeps its removal queue.
   */
  goneAt?: Date | null;
  /**
   * Its removals (leavers check). `removalsSince`: when its queue last started from empty, which is
   * what its progress counts from. `removalsPausedAt` with the branch's words: the machine did not
   * answer, so the queue stands still and one person is tried at `removalsTryAt`.
   * `removalsAnsweredAt`: the last removal it answered, which outweighs a live connection that
   * reads as down.
   */
  removalsSince: Date | null;
  removalsPausedAt: Date | null;
  removalsPausedWhy: string | null;
  removalsTryAt: Date | null;
  removalsAnsweredAt: Date | null;
}

const personSchema = new Schema<ItFpPersonSub>(
  { id: { type: String, required: true }, name: { type: String, default: null }, admin: { type: Boolean, required: true } },
  { _id: false },
);

const machineSchema = new Schema<ItFpMachineDoc>(
  {
    key: { type: String, required: true },
    serverId: { type: String, required: true },
    branchId: { type: Schema.Types.ObjectId, default: null },
    registered: { type: Boolean, required: true, default: false },
    name: { type: String, required: true },
    ip: { type: String, required: true },
    port: { type: Number, required: true },
    role: { type: String, enum: ['attendance', 'enroll'], required: true },
    enabled: { type: Boolean, required: true },
    serial: { type: String, default: null },
    deviceCode: { type: String, default: null },
    model: { type: String, default: null },
    firmware: { type: String, default: null },
    fpVersion: { type: Number, default: null },
    lastSync: { type: Schema.Types.Mixed, default: null },
    lastScanAt: { type: String, default: null },
    live: { type: Schema.Types.Mixed, default: null },
    capacity: { type: Schema.Types.Mixed, default: null },
    clock: { type: Schema.Types.Mixed, default: null },
    peopleCount: { type: Number, required: true, default: 0 },
    admins: { type: [personSchema], default: [] },
    peopleHash: { type: String, required: true, default: '' },
    storedPeopleHash: { type: String, default: null },
    people: { type: [personSchema], default: [] },
    peopleAt: { type: Date, default: null },
    lastReportAt: { type: Date, required: true },
    isGone: { type: Boolean, required: true, default: false },
    goneAt: { type: Date, default: null },
    removalsSince: { type: Date, default: null },
    removalsPausedAt: { type: Date, default: null },
    removalsPausedWhy: { type: String, default: null },
    removalsTryAt: { type: Date, default: null },
    removalsAnsweredAt: { type: Date, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);
machineSchema.index({ key: 1 }, { unique: true, name: 'ux_key' });
machineSchema.index({ serverId: 1 }, { name: 'ix_server' });
machineSchema.index({ branchId: 1 }, { name: 'ix_branch' });
// «search for him»: one person ID across every machine.
machineSchema.index({ 'people.id': 1 }, { name: 'ix_people_id' });

export const ItFpMachineModel = model<ItFpMachineDoc>('ItFpMachine', machineSchema, 'it_fp_machines');

// ── Commands ────────────────────────────────────────────────────────────────────────────────

export interface ItFpCommandDoc extends BaseDocFields {
  kind: string;
  machineKey: string;
  serverId: string;
  branchId: Types.ObjectId | null;
  machineName: string;
  userId: string | null;
  personName: string | null;
  status: string;
  step: string | null;
  message: string | null;
  /** The server's outcome. Never holds fingerprints: an export's payload is sealed into its transfer. */
  result: Record<string, unknown> | null;
  transferId: Types.ObjectId | null;
  /** The leavers-check removal this command belongs to (its backup read, or its deletion). */
  removalId: Types.ObjectId | null;
  /** What the kind carries besides the person (name, role, finger, machine settings). Never a comm key. */
  params: Record<string, unknown> | null;
  requestedByName: string | null;
  /**
   * What a second press would ask again, in one string (`command()` writes it): one OPEN command may
   * hold it. Absent on the kinds that never fold, and on the commands ECMS makes for itself.
   */
  openKey?: string;
  sentAt: Date | null;
  /** Handed over more than once, so its answer may be about the second time only. */
  handedAgain?: boolean;
  finishedAt: Date | null;
}

const commandSchema = new Schema<ItFpCommandDoc>(
  {
    kind: { type: String, required: true },
    machineKey: { type: String, required: true },
    serverId: { type: String, required: true },
    branchId: { type: Schema.Types.ObjectId, default: null },
    machineName: { type: String, required: true },
    userId: { type: String, default: null },
    personName: { type: String, default: null },
    status: { type: String, required: true },
    step: { type: String, default: null },
    message: { type: String, default: null },
    result: { type: Schema.Types.Mixed, default: null },
    transferId: { type: Schema.Types.ObjectId, default: null },
    removalId: { type: Schema.Types.ObjectId, default: null },
    params: { type: Schema.Types.Mixed, default: null },
    requestedByName: { type: String, default: null },
    openKey: { type: String },
    sentAt: { type: Date, default: null },
    handedAgain: { type: Boolean },
    finishedAt: { type: Date, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);
// Two presses at the same moment both find nothing open: the second WRITE is what has to be refused.
// The statuses are `OPEN_STATUSES`, so a command that ended never blocks asking again.
commandSchema.index(
  { openKey: 1 },
  {
    unique: true,
    name: 'ux_open_command',
    partialFilterExpression: {
      openKey: { $type: 'string' },
      status: { $in: ['waiting', 'sent', 'queued', 'running'] },
    },
  },
);
commandSchema.index({ serverId: 1, status: 1 }, { name: 'ix_server_status' });
commandSchema.index({ machineKey: 1, createdAt: -1 }, { name: 'ix_machine_recent' });
commandSchema.index({ branchId: 1, createdAt: -1 }, { name: 'ix_branch_recent' });

export const ItFpCommandModel = model<ItFpCommandDoc>('ItFpCommand', commandSchema, 'it_fp_commands');

// ── Transfers ───────────────────────────────────────────────────────────────────────────────

export interface ItFpTransferDoc extends BaseDocFields {
  userId: string;
  personName: string | null;
  fromMachineKey: string;
  fromMachineName: string;
  fromBranchId: Types.ObjectId | null;
  toMachineKey: string;
  toMachineName: string;
  toBranchId: Types.ObjectId | null;
  status: string;
  message: string | null;
  fingers: number | null;
  exportCommandId: Types.ObjectId | null;
  importCommandId: Types.ObjectId | null;
  /** The person with their fingerprints, sealed to THIS transfer. Null before the export and after the import. */
  payload: SealedValue | null;
  payloadExpiresAt: Date | null;
  requestedByName: string | null;
  finishedAt: Date | null;
}

const transferSchema = new Schema<ItFpTransferDoc>(
  {
    userId: { type: String, required: true },
    personName: { type: String, default: null },
    fromMachineKey: { type: String, required: true },
    fromMachineName: { type: String, required: true },
    fromBranchId: { type: Schema.Types.ObjectId, default: null },
    toMachineKey: { type: String, required: true },
    toMachineName: { type: String, required: true },
    toBranchId: { type: Schema.Types.ObjectId, default: null },
    status: { type: String, required: true },
    message: { type: String, default: null },
    fingers: { type: Number, default: null },
    exportCommandId: { type: Schema.Types.ObjectId, default: null },
    importCommandId: { type: Schema.Types.ObjectId, default: null },
    payload: { type: Schema.Types.Mixed, default: null },
    payloadExpiresAt: { type: Date, default: null },
    requestedByName: { type: String, default: null },
    finishedAt: { type: Date, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);
transferSchema.index({ status: 1, payloadExpiresAt: 1 }, { name: 'ix_status_expiry' });
transferSchema.index({ fromBranchId: 1, toBranchId: 1, createdAt: -1 }, { name: 'ix_branches_recent' });

export const ItFpTransferModel = model<ItFpTransferDoc>('ItFpTransfer', transferSchema, 'it_fp_transfers');

// ── it_fp_records: one machine's scans of one day, as its branch server last sent them ──────────
//
// Asked for only while someone has that machine's Records tab open; a copy, not the attendance
// record (HR › Attendance holds that). Kept a week, then dropped by the expiry sweep.

export interface ItFpRecordSub {
  userId: string;
  name: string | null;
  at: string;
  punch: number;
  verify: number | null;
}

export interface ItFpRecordsDoc extends BaseDocFields {
  machineKey: string;
  serverId: string;
  branchId: Types.ObjectId | null;
  date: string;
  records: ItFpRecordSub[];
  truncated: boolean;
  receivedAt: Date;
}

const recordsSchema = new Schema<ItFpRecordsDoc>(
  {
    machineKey: { type: String, required: true },
    serverId: { type: String, required: true },
    branchId: { type: Schema.Types.ObjectId, default: null },
    date: { type: String, required: true },
    records: {
      type: [{ userId: String, name: { type: String, default: null }, at: String, punch: Number, verify: { type: Number, default: null }, _id: false }],
      default: [],
    },
    truncated: { type: Boolean, required: true, default: false },
    receivedAt: { type: Date, required: true },
    ...baseFields,
  },
  baseSchemaOptions,
);
recordsSchema.index({ machineKey: 1, date: 1 }, { unique: true, name: 'ux_machine_day' });
recordsSchema.index({ receivedAt: 1 }, { name: 'ix_received' });

export const ItFpRecordsModel = model<ItFpRecordsDoc>('ItFpRecords', recordsSchema, 'it_fp_records');

// ── Removals: the leavers check's act, and its backup ───────────────────────────────────────
//
// A removal OUTLIVES the commands that carry it out, and that is the whole reason it exists as a
// row of its own rather than as two commands in a row.
//
// A command nobody picks up in fifteen minutes expires. That is right for «Sync now» — the moment
// has passed — and wrong for taking a leaver off a door: a branch whose server is off for the
// night would quietly drop every removal asked of it, and nobody would know until that person
// walked in. So the removal waits here instead. Whenever its branch server is up, ECMS makes the
// command the removal is owed next and points `exportCommandId` / `deleteCommandId` at it; if that
// command expires, or its machine is taken off the dashboard, the removal goes back to `waiting`
// with one more `attempt` and is made again. It
// ends only when the machine says the person is gone, the branch server refuses it for a reason
// retrying cannot fix, or somebody cancels it.
//
// TWO STEPS, NEVER ONE. `export_person` reads the person's fingerprints off the machine and they
// are sealed into `backup` here (platform crypto, bound to this removal); only then is
// `delete_person` made. No backup, no deletion — so a rehire is put back with `import_person`
// instead of standing at the door while somebody registers their fingers again.
//
// The backup is KEPT INDEFINITELY — «keep fingerprint backups forever no expiry don't delete them
// automatically» (owner, 2026-12-08). Nothing in this module wipes one: not the expiry sweep, not
// the restore that used it. The only way it goes is `itFingerprint.manage` asking, and that is
// audited and cannot be undone. A transfer's payload is the opposite — wiped within 24 hours —
// because that one is in flight between two branches and this one is an archive the owner keeps.
//
// One row per person per machine while it is open, enforced by a partial unique index on the OPEN
// statuses: pressing delete twice, the nightly sweep meeting a removal a person already asked for,
// and a sweep meeting a person somebody has skipped are all one removal.

export interface ItFpRemovalDoc extends BaseDocFields {
  machineKey: string;
  serverId: string;
  branchId: Types.ObjectId | null;
  machineName: string;
  /** The person's id ON THE MACHINE — what `delete_person` names. */
  userId: string;
  personName: string | null;
  /** The employee this was matched to, as judged when it was asked. Null = an unknown person. */
  employeeId: Types.ObjectId | null;
  employeeCode: string | null;
  /** `enrollment` | `code` — how the match was made, kept so an audit can see what it trusted. */
  matchedBy: string | null;
  status: string;
  source: string;
  message: string | null;
  /** The branch server's own words, when `message` says it in others. */
  detail: string | null;
  attempts: number;
  /** Its place in the machine's queue: when it last joined it. Null = not queued yet, or before this. */
  queuedAt: Date | null;
  /** When the machine was first asked in this attempt. Null while it waits its turn: «Stop» may take it. */
  startedAt: Date | null;
  /** Times in a row it was tried for nothing while the machine answered others. After a few it fails. */
  misses: number;
  /** When it was last tried for nothing. */
  missedAt?: Date | null;
  /** «Stop» was pressed while it was in progress: it may finish, and is not asked for again. */
  stopAskedAt?: Date | null;
  /** Automatic only: the moment the grace period ends — «will be removed on …». */
  dueAt: Date | null;
  /** The `export_person` reading the fingerprints, then the `delete_person` removing the person. */
  exportCommandId: Types.ObjectId | null;
  deleteCommandId: Types.ObjectId | null;
  /** The person with their fingerprints, sealed to THIS removal. Null before the read and after a wipe. */
  backup: SealedValue | null;
  backupAt: Date | null;
  backupFingers: number | null;
  /** The `import_person` putting the person back, and who asked for it. */
  restoreCommandId: Types.ObjectId | null;
  restoredAt: Date | null;
  restoredByUserId: Types.ObjectId | null;
  restoredByName: string | null;
  /** The times it was put back before the last one: a second restore never overwrites the first. */
  earlierRestores: { at: Date; userId: Types.ObjectId | null; name: string | null }[];
  /** Who let the automatic mode have this person again after they were put back. */
  autoSkipClearedAt: Date | null;
  autoSkipClearedByUserId: Types.ObjectId | null;
  autoSkipClearedByName: string | null;
  requestedByName: string | null;
  finishedAt: Date | null;
}

const removalSchema = new Schema<ItFpRemovalDoc>(
  {
    machineKey: { type: String, required: true },
    serverId: { type: String, required: true },
    branchId: { type: Schema.Types.ObjectId, default: null },
    machineName: { type: String, required: true },
    userId: { type: String, required: true },
    personName: { type: String, default: null },
    employeeId: { type: Schema.Types.ObjectId, default: null },
    employeeCode: { type: String, default: null },
    matchedBy: { type: String, default: null },
    status: { type: String, required: true, default: 'waiting' },
    source: { type: String, required: true, default: 'manual' },
    message: { type: String, default: null },
    detail: { type: String, default: null },
    attempts: { type: Number, required: true, default: 0 },
    queuedAt: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    misses: { type: Number, required: true, default: 0 },
    missedAt: { type: Date, default: null },
    stopAskedAt: { type: Date, default: null },
    dueAt: { type: Date, default: null },
    exportCommandId: { type: Schema.Types.ObjectId, default: null },
    deleteCommandId: { type: Schema.Types.ObjectId, default: null },
    backup: { type: Schema.Types.Mixed, default: null },
    backupAt: { type: Date, default: null },
    backupFingers: { type: Number, default: null },
    restoreCommandId: { type: Schema.Types.ObjectId, default: null },
    restoredAt: { type: Date, default: null },
    restoredByUserId: { type: Schema.Types.ObjectId, default: null },
    restoredByName: { type: String, default: null },
    earlierRestores: {
      type: [{ at: Date, userId: { type: Schema.Types.ObjectId, default: null }, name: { type: String, default: null }, _id: false }],
      default: [],
    },
    autoSkipClearedAt: { type: Date, default: null },
    autoSkipClearedByUserId: { type: Schema.Types.ObjectId, default: null },
    autoSkipClearedByName: { type: String, default: null },
    requestedByName: { type: String, default: null },
    finishedAt: { type: Date, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);
// One OPEN removal per person per machine — `skipped` included, so a sweep cannot quietly re-queue
// somebody a person has taken out of the runs. A finished one does not block asking again later: a
// person re-added to the machine by mistake can be removed a second time.
removalSchema.index(
  { machineKey: 1, userId: 1 },
  {
    unique: true,
    name: 'ux_open_removal',
    partialFilterExpression: {
      status: { $in: ['scheduled', 'pendingApproval', 'skipped', 'waiting', 'backingUp', 'commanded'] },
    },
  },
);
removalSchema.index({ status: 1, serverId: 1 }, { name: 'ix_status_server' });
removalSchema.index({ status: 1, dueAt: 1 }, { name: 'ix_status_due' });
// One machine's queue in order, and one person's removals on it, newest first.
removalSchema.index({ machineKey: 1, status: 1, queuedAt: 1, _id: 1 }, { name: 'ix_machine_queue' });
removalSchema.index({ machineKey: 1, userId: 1, createdAt: -1 }, { name: 'ix_person_newest' });
// The last ones a machine finished, for its progress and its time left.
removalSchema.index({ machineKey: 1, finishedAt: -1 }, { name: 'ix_machine_finished' });
// What changed since the page last asked.
removalSchema.index({ updatedAt: 1 }, { name: 'ix_updated' });
removalSchema.index({ branchId: 1, createdAt: -1 }, { name: 'ix_branch_created' });
removalSchema.index({ employeeId: 1, status: 1 }, { name: 'ix_employee_status' });
// The backups kept, for the history's «a backup is held» column and for a restore.
removalSchema.index({ backupAt: 1 }, { name: 'ix_backup_taken' });

export const ItFpRemovalModel = model<ItFpRemovalDoc>('ItFpRemoval', removalSchema, 'it_fp_removals');

// ── The automatic mode's policy ─────────────────────────────────────────────────────────────
//
// One document, `scope: 'organization'`, and that is deliberate rather than lazy: the owner put
// this switch behind `itFingerprint.manage` («Only itFingerprint.manage can change it»), and the
// platform settings screen gates its writes on `setting.edit`. A knob that deletes people off doors
// belongs to whoever is trusted with the doors.
//
// `branchIds` is the per-branch switch, and EMPTY MEANS NOWHERE — the opposite of the usual «empty
// means everything». The master switch and the branch list are two decisions, and reading an empty
// list as «all of them» would make the first one turn on seven branches at once.
//
// It is read on every sweep and on every page load, so it is small on purpose. It ships OFF.

export interface ItFpLeaverPolicyDoc extends BaseDocFields {
  scope: string;
  enabled: boolean;
  graceDays: number;
  runLimit: number;
  dryRun: boolean;
  branchIds: Types.ObjectId[];
  updatedByName: string | null;
}

const policySchema = new Schema<ItFpLeaverPolicyDoc>(
  {
    scope: { type: String, required: true, default: 'organization' },
    enabled: { type: Boolean, required: true, default: false },
    graceDays: { type: Number, required: true, default: 3 },
    runLimit: { type: Number, required: true, default: 20 },
    dryRun: { type: Boolean, required: true, default: false },
    branchIds: { type: [Schema.Types.ObjectId], default: [] },
    updatedByName: { type: String, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);
policySchema.index({ scope: 1 }, { unique: true, name: 'ux_scope' });

export const ItFpLeaverPolicyModel = model<ItFpLeaverPolicyDoc>(
  'ItFpLeaverPolicy',
  policySchema,
  'it_fp_leaver_policy',
);
