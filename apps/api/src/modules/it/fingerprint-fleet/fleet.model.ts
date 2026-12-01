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
  lastReportAt: Date;
  /** No longer in its server's report (removed from that server's Settings). */
  isGone: boolean;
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
    lastReportAt: { type: Date, required: true },
    isGone: { type: Boolean, required: true, default: false },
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
  /** What the kind carries besides the person (name, role, finger, machine settings). Never a comm key. */
  params: Record<string, unknown> | null;
  requestedByName: string | null;
  sentAt: Date | null;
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
    params: { type: Schema.Types.Mixed, default: null },
    requestedByName: { type: String, default: null },
    sentAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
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
