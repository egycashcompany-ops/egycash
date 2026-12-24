// IT › Fingerprint machines — every branch's ZKTeco machines on one dashboard (owner request,
// 2026-11-29: «dashboard on ECMS that includes every fingerprint device on every branch server … with
// the ip and sync button … copy fingerprint through branches … put this dashboard on IT module»).
//
// THE BRANCH SERVERS TALK, ECMS ANSWERS. ECMS is in the cloud and no branch server can be reached
// from it, so each branch server (the Egy Cash attendance program, v1.1+) reports its machines every
// few seconds as its ECMS link account, which holds `itFingerprint.agent`:
//
//   POST /it/fingerprint-fleet/agent/report  { server, machines, results }  →  { commands, wantPeople, everySeconds }
//   PUT  /it/fingerprint-fleet/agent/people  one machine's people, only when ECMS asks (its hash changed)
//
// A dashboard action is a COMMAND waiting for that server's next report. The server runs it on the
// machine (it knows the comm key; ECMS never does) and the outcome comes back on the report after.
// The kinds are a closed list on both sides: anything else is refused by the branch server unread.
//
// MOVING A PERSON BETWEEN BRANCHES is two commands: `export_person` at the old branch reads the
// person with their fingerprints; ECMS seals that payload (platform crypto, AES-256-GCM, bound to the
// transfer) and hands it to the new branch in `import_person`. The payload is wiped the moment the
// new machine has it, and after 24 hours whatever happened. The old machine is never changed: a move
// is a copy, and taking the person off the old branch is its own, separate action.
import { z } from 'zod';
import {
  integer,
  utf16Max,
  utf16Min,
  zod3CoercedNumber,
  zod3Number,
  zod3Record,
} from '../common/zod-compat.js';
import { objectId } from '../common/index.js';
import { type ItFpRemovalReason } from './it-fingerprint-removal-reason.js';

// ── Permissions (declared in apps/api/src/modules/it/it.module.ts) ───────────────────────────

/** Read the dashboard: machines, people on a machine, the activity. */
export const IT_FP_VIEW = 'itFingerprint.view';
/** Sync a machine now, set its clock. */
export const IT_FP_OPERATE = 'itFingerprint.operate';
/**
 * Change what is on a machine and the machine itself: add / rename / delete a person, register or
 * delete a fingerprint, make / unmake an admin, change the machine's name, address or on/off, add a
 * machine to a branch server, file a new branch server under its ECMS branch.
 */
export const IT_FP_MANAGE = 'itFingerprint.manage';
/** Copy a person (with fingerprints) to a machine at another branch. Moves biometric data. */
export const IT_FP_TRANSFER = 'itFingerprint.transfer';
/** The branch servers' link accounts only: report machines and take commands. */
export const IT_FP_AGENT = 'itFingerprint.agent';

// ── Vocabulary ──────────────────────────────────────────────────────────────────────────────

/** What the dashboard can ask a branch server to do. */
export const IT_FP_COMMAND_KINDS = [
  'sync',
  'make_admin',
  'remove_admin',
  'delete_person',
  'export_person',
  'import_person',
  // The machine page (one machine, full control):
  'add_person',
  'enroll_finger',
  // A person's fingerprint off a machine, the person kept (branch server 1.1.3+): `params.finger`
  // 0–9 for one finger, none for all of them. The branch server keeps a backup and answers
  // `{ fingers: [deleted], left: [still there], backup }`; it refuses a finger with no fingerprint,
  // and an admin's last fingerprint when that admin has no PIN or card. An older branch server
  // answers «doesn't know how to delete_finger. Update it», shown as it is.
  'delete_finger',
  'rename_person',
  'set_time',
  'update_machine',
  'remove_machine',
  // A branch server, not a machine (machineKey `<serverId>:new`):
  'add_machine',
  // «make modifications about the sync time that this branch put»: the branch server's sync times.
  'set_schedule',
] as const;
export type ItFpCommandKind = (typeof IT_FP_COMMAND_KINDS)[number];

/** The kinds a person asks for on a machine; export/import are made by a transfer, add_machine by its own form. */
export const IT_FP_DIRECT_KINDS = [
  'sync',
  'make_admin',
  'remove_admin',
  'delete_person',
  'add_person',
  'enroll_finger',
  'delete_finger',
  'rename_person',
  'set_time',
  'update_machine',
  'remove_machine',
] as const;
export type ItFpDirectKind = (typeof IT_FP_DIRECT_KINDS)[number];

/**
 * waiting  — made in ECMS, the server hasn't picked it up yet
 * sent     — handed to the server on a report, no word back yet
 * queued / running — the server has it
 * succeeded / failed / cancelled — the server's outcome
 * expired  — the server never picked it up (offline), so it was dropped
 */
export const IT_FP_COMMAND_STATUSES = [
  'waiting',
  'sent',
  'queued',
  'running',
  'succeeded',
  'failed',
  'cancelled',
  'expired',
] as const;
export type ItFpCommandStatus = (typeof IT_FP_COMMAND_STATUSES)[number];
export const IT_FP_FINAL_STATUSES: readonly ItFpCommandStatus[] = ['succeeded', 'failed', 'cancelled', 'expired'];

export const IT_FP_TRANSFER_STATUSES = ['exporting', 'importing', 'done', 'failed'] as const;
export type ItFpTransferStatus = (typeof IT_FP_TRANSFER_STATUSES)[number];

/** A branch server is online while its last report is this recent. */
export const IT_FP_SERVER_ONLINE_SECONDS = 60;
/** A command nobody picked up in this long is dropped (the server is off). */
export const IT_FP_COMMAND_EXPIRE_MINUTES = 15;
/** A sealed payload never outlives this, whatever happened to the transfer. */
export const IT_FP_PAYLOAD_TTL_HOURS = 24;
/** Fingerprint presses a registration needs (the terminal's rule). */
export const IT_FP_ENROLL_PRESSES = 3;
/** A machine's records of one day, as its branch server last sent them, are fresh this long. */
export const IT_FP_RECORDS_FRESH_SECONDS = 30;
/** The most records of one day one machine sends. */
export const IT_FP_RECORDS_MAX = 3000;
/** The terminal keeps a name of at most 24 bytes. */
export const IT_FP_NAME_MAX_BYTES = 24;
/**
 * «Sync now» (and «Set clock») on one machine, again, only this long after the last one ended. A sync
 * reads the whole machine on its branch server (about a minute for 68k records), so presses in a row
 * would pile up there: a press while one is still open is answered with that one, and a press inside
 * this window is refused (429, `IT_FP_COOLDOWN`).
 */
export const IT_FP_COOLDOWN_SECONDS = 30;

/** The machine's own person ID: digits, no leading zero (the terminal's rule). */
const personId = z.string().regex(/^[1-9][0-9]{0,8}$/, 'a machine person ID is 1–9 digits, not starting with 0');
const machineKey = z.string().trim().check(utf16Min(3)).check(utf16Max(120));
const isoOrNull = z.string().check(utf16Max(40)).nullable();
const ipOrHost = z
  .string()
  .trim()
  .min(1)
  .check(utf16Max(253))
  .regex(/^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/, 'an IP address such as 192.168.1.50')
  .refine((v) => !/^\d+(\.\d+){3}$/.test(v) || v.split('.').every((n) => Number(n) <= 255), 'that IP address is not valid');
/** A person's name as the terminal stores it. */
const personName = z
  .string()
  .trim()
  .min(1, 'enter the name')
  .refine((v) => new TextEncoder().encode(v).length <= 24, 'too long for the machine (24 letters in English, fewer in Arabic)')
  // \p{Cc}: the control characters (tab, newline, NUL, DEL…) — written as a class, not as raw codes.
  .refine((v) => !/\p{Cc}/u.test(v), 'the machine cannot store these characters');
const short = (n: number) => z.string().check(utf16Max(n));

// ── Agent: the report ─────────────────────────────────────────────────────────────────────────

const AgentPersonSchema = z
  .object({
    id: z.string().min(1).check(utf16Max(32)),
    name: short(80).nullable(),
    admin: z.boolean(),
  })
  .strict();

const AgentMachineSchema = z
  .object({
    key: machineKey,
    configId: zod3Number().check(integer()).nonnegative(),
    name: short(80),
    ip: short(255),
    port: zod3Number().check(integer()).min(1).max(65535),
    role: z.enum(['attendance', 'enroll']),
    enabled: z.boolean(),
    serial: short(80).nullable(),
    deviceCode: short(100).nullable(),
    model: short(80).nullable(),
    firmware: short(80).nullable(),
    fpVersion: zod3Number().check(integer()).min(0).max(255).nullable(),
    lastSeenAt: isoOrNull,
    lastSync: z
      .object({ status: short(20), at: isoOrNull, message: short(500).nullable() })
      .strict()
      .nullable(),
    lastScanAt: isoOrNull,
    live: z.object({ state: short(30), message: short(500).nullable(), at: short(40) }).strict().nullable(),
    capacity: z
      .object({
        users: zod3Number().check(integer()).nonnegative(),
        usersCap: zod3Number().check(integer()).nonnegative(),
        fingers: zod3Number().check(integer()).nonnegative(),
        fingersCap: zod3Number().check(integer()).nonnegative(),
        records: zod3Number().check(integer()).nonnegative(),
        recordsCap: zod3Number().check(integer()).nonnegative(),
        at: short(40),
      })
      .strict()
      .nullable(),
    people: zod3Number().check(integer()).nonnegative(),
    admins: z.array(AgentPersonSchema).max(200),
    peopleHash: short(64),
    /**
     * How far the machine's clock was from the branch server's at its last sync, in seconds (+ = the
     * machine is ahead). Optional: a branch server older than this leaves it out.
     */
    clock: z
      .object({
        driftSeconds: zod3Number().check(integer()).min(-1_000_000_000).max(1_000_000_000),
        at: short(40),
      })
      .strict()
      .nullish(),
  })
  .strict();

/** A branch server's automatic syncs: the times of day, after a reconnect, and live scans. */
const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'a time such as 09:30');
export const ItFpScheduleSchema = z
  .object({
    times: z.array(HHMM).max(12),
    onReconnect: z.boolean(),
    live: z.boolean(),
  })
  .strict();
export type ItFpSchedule = z.infer<typeof ItFpScheduleSchema>;

const AgentResultSchema = z
  .object({
    commandId: objectId(),
    status: z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled']),
    step: short(40).nullish(),
    message: short(1000).nullish(),
    // Open on purpose: each kind reports its own facts. `payload` (export_person only) is taken off
    // and sealed before anything is stored; the rest is kept as the command's outcome.
    result: zod3Record(z.string(), z.unknown()).nullish(),
  })
  .strict();

export const ItFpAgentReportSchema = z
  .object({
    serverId: z.string().guid(),
    serverName: short(80).min(1),
    version: short(20).nullable(),
    connectorOnline: z.boolean(),
    reportedAt: z.string().check(utf16Max(40)),
    machines: z.array(AgentMachineSchema).max(50),
    results: z.array(AgentResultSchema).max(50),
    /** Optional: a branch server older than the sync-times control leaves it out. */
    schedule: ItFpScheduleSchema.nullish(),
  })
  .strict();
export type ItFpAgentReport = z.infer<typeof ItFpAgentReportSchema>;
export type ItFpAgentMachine = z.infer<typeof AgentMachineSchema>;
export type ItFpAgentResult = z.infer<typeof AgentResultSchema>;
export type ItFpPerson = z.infer<typeof AgentPersonSchema>;

export const ItFpAgentPeopleSchema = z
  .object({
    serverId: z.string().guid(),
    machineKey,
    peopleHash: short(64),
    people: z.array(AgentPersonSchema).max(5000),
  })
  .strict();
export type ItFpAgentPeople = z.infer<typeof ItFpAgentPeopleSchema>;

export const ItFpAgentRecordsSchema = z
  .object({
    serverId: z.string().guid(),
    machineKey,
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    records: z
      .array(
        z
          .object({
            userId: z.string().min(1).check(utf16Max(32)),
            name: short(80).nullable(),
            at: short(40),
            punch: zod3Number().check(integer()),
            verify: zod3Number().check(integer()).nullable(),
          })
          .strict(),
      )
      .max(3000),
    truncated: z.boolean(),
  })
  .strict();
export type ItFpAgentRecords = z.infer<typeof ItFpAgentRecordsSchema>;

/** What some kinds carry besides the person's ID. Never a comm key: that never leaves the branch. */
export interface ItFpCommandParams {
  name?: string;
  admin?: boolean;
  finger?: number;
  ip?: string;
  port?: number;
  enabled?: boolean;
  role?: 'attendance' | 'enroll';
  /** add_machine: the branch server copies the comm key of this machine of its own. */
  commKeyFrom?: number | null;
  /** set_schedule: the branch server's new sync times. */
  schedule?: ItFpSchedule;
}

/** One command handed to a branch server. */
export interface ItFpAgentCommandDto {
  id: string;
  kind: ItFpCommandKind;
  machineKey: string;
  userId: string | null;
  params?: ItFpCommandParams | null;
  /** import_person only — the person exported at the other branch (opened from its seal for this reply). */
  payload?: unknown;
  /** Who asked, as the branch's activity log names them. */
  requestedBy: string | null;
}

export interface ItFpAgentAnswerDto {
  commands: ItFpAgentCommandDto[];
  /** Machines whose people list ECMS wants (their hash changed). */
  wantPeople: string[];
  /** A machine page is open on its Records tab: that machine's scans of that day. */
  wantRecords: { machineKey: string; date: string }[];
  /** When to report next: sooner while something is waiting or someone is watching. */
  everySeconds: number;
}

// ── Dashboard: reads ──────────────────────────────────────────────────────────────────────────

export interface ItFpBranchRefDto {
  id: string | null;
  name: { ar: string; en: string } | null;
}

/** Where a server's ECMS branch came from: picked on the dashboard, its name, or its link account. */
export type ItFpBranchSource = 'manual' | 'name' | 'account' | 'machines' | null;

export interface ItFpServerDto {
  serverId: string;
  name: string;
  version: string | null;
  online: boolean;
  connectorOnline: boolean;
  lastReportAt: string;
  firstReportAt: string;
  branch: ItFpBranchRefDto;
  branchSource: ItFpBranchSource;
  machines: number;
  /** The machines of this server (Settings › Devices ids and names), for «use the same comm key as». */
  machineChoices: { configId: number; name: string }[];
  /** Its automatic syncs, as it last reported them; null = a branch server too old to report them. */
  schedule: ItFpSchedule | null;
}

export interface ItFpMachineDto {
  key: string;
  serverId: string;
  serverName: string;
  serverOnline: boolean;
  branch: ItFpBranchRefDto;
  name: string;
  ip: string;
  port: number;
  role: 'attendance' | 'enroll';
  enabled: boolean;
  serial: string | null;
  deviceCode: string | null;
  /** Registered in HR › Attendance › Devices (its scans are filed in ECMS). */
  registered: boolean;
  model: string | null;
  firmware: string | null;
  fpVersion: number | null;
  lastSync: { status: string; at: string | null; message: string | null } | null;
  lastScanAt: string | null;
  live: { state: string; message: string | null; at: string } | null;
  capacity: ItFpAgentMachine['capacity'];
  /** The machine's clock against its branch server's, at its last sync (+ = ahead); null = not known yet. */
  clock: { driftSeconds: number; at: string } | null;
  people: number;
  admins: ItFpPerson[];
  lastReportAt: string;
  /** Commands not finished yet on this machine. */
  busy: number;
  /** The latest «Sync now» asked from ECMS for this machine in the last two hours; null = none. */
  syncRequest: ItFpSyncRequestDto | null;
}

/**
 * Where one «Sync now» is: waiting / sent / queued = waiting for the branch server, running = the
 * branch server is reading the machine, then its end. The branch server reports no percentage.
 */
export interface ItFpSyncRequestDto {
  id: string;
  status: ItFpCommandStatus;
  /** The branch server's own words when it failed (shown as they are). */
  message: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface ItFpFleetDto {
  servers: ItFpServerDto[];
  machines: ItFpMachineDto[];
  totals: { branches: number; servers: number; serversOnline: number; machines: number; machinesLive: number; people: number; admins: number };
  /** The crypto service is set up, so moving a person between branches is possible. */
  transfersAvailable: boolean;
  generatedAt: string;
}

export interface ItFpMachineDetailDto {
  machine: ItFpMachineDto;
  server: ItFpServerDto;
  /** Moving a person to another branch is possible (ECMS encryption is set up and the reader may). */
  transfersAvailable: boolean;
}

export interface ItFpRecordDto {
  userId: string;
  name: string | null;
  at: string;
  punch: number;
  verify: number | null;
}

export interface ItFpRecordsDto {
  machineKey: string;
  date: string;
  records: ItFpRecordDto[];
  truncated: boolean;
  /** When the branch server sent them; null = never for this day yet. */
  receivedAt: string | null;
  /** The branch server has been asked for a fresher copy and hasn't answered yet. */
  pending: boolean;
}

export interface ItFpPersonHitDto extends ItFpPerson {
  machineKey: string;
  machineName: string;
  serverName: string;
  branch: ItFpBranchRefDto;
  fpVersion: number | null;
}

export interface ItFpCommandDto {
  id: string;
  kind: ItFpCommandKind;
  machineKey: string;
  machineName: string;
  branch: ItFpBranchRefDto;
  userId: string | null;
  personName: string | null;
  status: ItFpCommandStatus;
  step: string | null;
  message: string | null;
  result: Record<string, unknown> | null;
  transferId: string | null;
  requestedBy: { id: string; name: string | null };
  createdAt: string;
  finishedAt: string | null;
}

export interface ItFpTransferDto {
  id: string;
  userId: string;
  personName: string | null;
  from: { machineKey: string; machineName: string; branch: ItFpBranchRefDto };
  to: { machineKey: string; machineName: string; branch: ItFpBranchRefDto };
  status: ItFpTransferStatus;
  message: string | null;
  fingers: number | null;
  requestedBy: { id: string; name: string | null };
  createdAt: string;
  finishedAt: string | null;
}

// ── Dashboard: queries and writes ─────────────────────────────────────────────────────────────

export const ItFpMachineKeyParamSchema = z.object({ key: machineKey }).strict();

export const ItFpPeopleQuerySchema = z
  .object({ search: z.string().trim().check(utf16Max(80)).optional() })
  .strict();
export type ItFpPeopleQuery = z.infer<typeof ItFpPeopleQuerySchema>;

export const ItFpSearchPeopleQuerySchema = z
  .object({ search: z.string().trim().check(utf16Min(2)).check(utf16Max(80)) })
  .strict();
export type ItFpSearchPeopleQuery = z.infer<typeof ItFpSearchPeopleQuerySchema>;

export const ItFpActivityQuerySchema = z
  .object({
    machineKey: machineKey.optional(),
    limit: zod3CoercedNumber().check(integer()).min(1).max(100).default(30),
  })
  .strict();
export type ItFpActivityQuery = z.infer<typeof ItFpActivityQuerySchema>;

export const ItFpRecordsQuerySchema = z
  .object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a day, YYYY-MM-DD') })
  .strict();
export type ItFpRecordsQuery = z.infer<typeof ItFpRecordsQuerySchema>;

const MACHINE_KINDS: readonly string[] = ['sync', 'set_time', 'update_machine', 'remove_machine'];

export const CreateItFpCommandSchema = z
  .object({
    kind: z.enum(IT_FP_DIRECT_KINDS),
    machineKey,
    userId: personId.optional(),
    params: z
      .object({
        name: personName.optional(),
        admin: z.boolean().optional(),
        finger: zod3Number().check(integer()).min(0).max(9).optional(),
        machineName: z.string().trim().min(1).check(utf16Max(60)).optional(),
        ip: ipOrHost.optional(),
        port: zod3Number().check(integer()).min(1).max(65535).optional(),
        enabled: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((v) => MACHINE_KINDS.includes(v.kind) || v.userId !== undefined, {
    message: 'a person ID is required for this action',
    path: ['userId'],
  })
  .refine((v) => !(v.kind === 'add_person' || v.kind === 'rename_person') || v.params?.name !== undefined, {
    message: 'enter the name',
    path: ['params', 'name'],
  })
  .refine((v) => v.kind !== 'enroll_finger' || v.params?.finger !== undefined, {
    message: 'choose a finger',
    path: ['params', 'finger'],
  })
  .refine(
    (v) => v.kind !== 'update_machine' || [v.params?.machineName, v.params?.ip, v.params?.port, v.params?.enabled].some((x) => x !== undefined),
    { message: 'nothing to change', path: ['params'] },
  );
export type CreateItFpCommand = z.infer<typeof CreateItFpCommandSchema>;

/** «adding machine»: a machine joins a branch server that already reports. */
export const CreateItFpMachineSchema = z
  .object({
    serverId: z.string().guid(),
    name: z.string().trim().min(1).check(utf16Max(60)),
    ip: ipOrHost,
    port: zod3Number().check(integer()).min(1).max(65535).default(4370),
    role: z.enum(['attendance', 'enroll']).default('attendance'),
    /** Use the comm key of this machine of the same server; null = the machine has none. */
    commKeyFrom: zod3Number().check(integer()).positive().nullable().default(null),
  })
  .strict();
export type CreateItFpMachine = z.infer<typeof CreateItFpMachineSchema>;

export const ItFpServerParamSchema = z.object({ serverId: z.string().guid() }).strict();

/** A branch server's new sync times, from the dashboard. The same time twice makes no sense. */
export const UpdateItFpScheduleSchema = ItFpScheduleSchema.refine((v) => new Set(v.times).size === v.times.length, {
  message: 'the same time is listed twice',
  path: ['times'],
});
export type UpdateItFpSchedule = z.infer<typeof UpdateItFpScheduleSchema>;

/** File a branch server under an ECMS branch (null = back to automatic). */
export const AssignItFpServerBranchSchema = z.object({ branchId: objectId().nullable() }).strict();
export type AssignItFpServerBranch = z.infer<typeof AssignItFpServerBranchSchema>;

export const CreateItFpTransferSchema = z
  .object({
    fromMachineKey: machineKey,
    toMachineKey: machineKey,
    userId: personId,
  })
  .strict()
  .refine((v) => v.fromMachineKey !== v.toMachineKey, {
    message: 'pick two different machines',
    path: ['toMachineKey'],
  });
export type CreateItFpTransfer = z.infer<typeof CreateItFpTransferSchema>;

/** Plain-language name of a command, for the activity list. */
export const itFpKindLabel: Record<ItFpCommandKind, { en: string; ar: string }> = {
  sync: { en: 'Sync now', ar: 'مزامنة الآن' },
  make_admin: { en: 'Make admin', ar: 'جعله مسؤولاً' },
  remove_admin: { en: 'Remove admin', ar: 'إلغاء صلاحية المسؤول' },
  delete_person: { en: 'Delete from machine', ar: 'حذف من الجهاز' },
  export_person: { en: 'Read for transfer', ar: 'قراءة للنقل' },
  import_person: { en: 'Copy from another branch', ar: 'نسخ من فرع آخر' },
  add_person: { en: 'Add person', ar: 'إضافة شخص' },
  enroll_finger: { en: 'Register fingerprint', ar: 'تسجيل بصمة' },
  delete_finger: { en: 'Delete fingerprint', ar: 'حذف بصمة' },
  rename_person: { en: 'Rename', ar: 'تغيير الاسم' },
  set_time: { en: 'Set clock', ar: 'ضبط الساعة' },
  update_machine: { en: 'Machine settings', ar: 'إعدادات الجهاز' },
  add_machine: { en: 'Add machine', ar: 'إضافة جهاز' },
  remove_machine: { en: 'Delete machine', ar: 'حذف الجهاز' },
  set_schedule: { en: 'Change sync times', ar: 'تغيير مواعيد المزامنة' },
};

// ── The leavers check (owner, 2026-12-08) ─────────────────────────────────────────────────────
//
// «A page where I run the leavers check myself any time, review the people it finds, remove them
// from the fingerprint machines with one click, and an automatic mode I can switch on or off.»
//
// THE LIST IS NEVER STORED. It is rebuilt at the moment the button is pressed, from each machine's
// latest people list, `hr_employees` and the attendance enrolments — because every one of those
// three moves on its own: an exit is corrected, a leaver is rehired, a branch syncs. The machine's
// own list is the truth about who is on the machine; ECMS's enrolment history is not (150
// enrolments on one device name people the machine itself no longer holds). A saved list would be
// a fourth version of the facts, stale the moment it was written, and it is what somebody would
// tick. Employee 100313 was rehired at 13:07 on the day the owner reviewed his list, while he was
// still on it.
//
// WHAT IS STORED is the act: one `it_fp_removals` row per person per machine, which outlives the
// commands that carry it out and holds the fingerprint backup taken before the deletion.

/**
 * Days a person must have gone without a scan before they may be taken off a machine.
 *
 * The owner's own instance of the danger: ids 101889 and 101261 are on a machine with no ECMS
 * record at all and scan every working day. The exit date says somebody left; the turnstile says
 * they walked in this morning, and the turnstile is about today. A scan inside this window stops
 * the removal outright — automatic and by hand alike — rather than warning about it.
 */
export const IT_FP_LEAVER_QUIET_DAYS = 14;
/**
 * An exit this recent is listed apart, with a warning, and is never in «select all».
 *
 * A wrong exit date and a same-week rehire both look exactly like a leaver on the day they happen,
 * and this is the window in which that is still likely. These rows can be ticked — one at a time,
 * with the warning in front of the person ticking them.
 */
export const IT_FP_LEAVER_RECENT_EXIT_DAYS = 30;
/** The grace period the automatic mode ships with: days after the exit date before it acts. */
export const IT_FP_LEAVER_GRACE_DAYS_DEFAULT = 3;
/** The automatic mode's own brake: a run that wants to remove more than this removes nobody. */
export const IT_FP_LEAVER_RUN_LIMIT_DEFAULT = 20;
/** A people list older than this is stale: the check says so and offers a sync first. */
export const IT_FP_PEOPLE_STALE_HOURS = 24;
/** The most rows one check returns. Reached only by a fleet far larger than today's: see `truncated`. */
export const IT_FP_CHECK_ROWS_MAX = 5000;

/** How a machine person was matched to an employee; null on an unknown person. */
export type ItFpMatchedByDto = 'enrollment' | 'code';

/**
 * Which section a row belongs to — and the sections are the whole point of the page.
 *
 * `leaver`      the employee is `exited` in ECMS, left longer ago than the recent window, and
 *               nothing about them says otherwise. «Select all» covers THIS group and no other.
 * `recentExit`  the same, but the exit is inside `IT_FP_LEAVER_RECENT_EXIT_DAYS`: shown with a
 *               warning, never ticked by default.
 * `unknown`     nobody has said who this id is. Ticked one at a time, with its own confirmation.
 */
export const IT_FP_LEAVER_GROUPS = ['leaver', 'recentExit', 'unknown'] as const;
export type ItFpLeaverGroup = (typeof IT_FP_LEAVER_GROUPS)[number];

/**
 * Why a row cannot be removed at all. An empty list is the only thing that makes a row removable,
 * and the server checks the same list again at the press — «every row says why it is or isn't
 * selectable» is a promise about the checkbox, not a substitute for the rule.
 *
 * The first four are about the PERSON and no amount of waiting changes them; the last two are about
 * the machine and name their own way out. A branch server merely being offline is NOT here: that
 * removal is accepted and waits in the queue, which is what the queue is for.
 */
export const IT_FP_LEAVER_BLOCKERS = [
  /** A machine admin. Deleting one is refused by the branch server: the role comes off first. */
  'admin',
  /** The employee's status is no longer `exited` — they work here today. */
  'employedNow',
  /** Another record with the same national id is not `exited`: the same person, rehired or moved. */
  'liveRecord',
  /** They scanned inside `IT_FP_LEAVER_QUIET_DAYS`. Whatever the file says, they are coming in. */
  'recentScan',
  /** The machine is turned off on its branch server. */
  'machineOff',
  /** ECMS has never read this machine's people list, so the row itself is a guess. */
  'neverSynced',
] as const;
export type ItFpLeaverBlockerDto = (typeof IT_FP_LEAVER_BLOCKERS)[number];

/**
 * What else is true about a row, for the person reading it. Tags never decide anything on their
 * own — `blockers` does that — they are what the owner asked to see before ticking.
 */
export const IT_FP_LEAVER_TAGS = [
  /** The exit is inside the recent window. */
  'leftRecently',
  /** There are scans dated after the exit date. Something is wrong with one of the two. */
  'scannedAfterExit',
  /** An unknown id that has scanned inside the quiet window: a real person, whoever they are. */
  'scanningNow',
  /** The name or the id reads as a test entry rather than a person. */
  'testEntry',
  /** No scan from this id has ever reached ECMS. */
  'neverScanned',
  /** The name on the machine matches an employee's name, though no enrolment or code does. */
  'possibleNameMatch',
  /** The employee record carries no national id, so «employed elsewhere?» could not be asked. */
  'noNationalId',
] as const;
export type ItFpLeaverTagDto = (typeof IT_FP_LEAVER_TAGS)[number];

/** The employee a machine person was matched to, as the list shows them. */
export interface ItFpLeaverEmployeeDto {
  id: string;
  code: string;
  name: { ar: string; en: string | null };
  /** The employee's own branch, which can differ from the branch of the machine they sit on. */
  branch: ItFpBranchRefDto;
  /** `probation | active | onLeave | suspended | exited` as it stands right now. */
  status: string;
  exitType: string | null;
  exitDate: string | null;
  daysSinceExit: number | null;
  nationalIdKnown: boolean;
}

/**
 * An employee an unknown person's NAME could mean — a lead, never a match.
 *
 * Offered because a machine holds names somebody typed at the terminal and a name is the only thing
 * left to go on once the enrolment and the code have both come up empty. It is shown so a person
 * can recognise the row; it never makes the row removable and the automatic mode cannot see it.
 */
export interface ItFpNameGuessDto {
  employeeId: string;
  code: string;
  name: string;
  status: string;
}

/** One person on one machine. The same person on two machines is two rows: two deletions. */
export interface ItFpLeaverRowDto {
  /** `<machineKey>|<personId>` — stable, so the page can key and tick rows. */
  rowKey: string;
  group: ItFpLeaverGroup;
  machineKey: string;
  machineName: string;
  serverName: string;
  serverOnline: boolean;
  /** The machine's branch. */
  branch: ItFpBranchRefDto;
  /** The person as the machine holds them. */
  personId: string;
  personName: string | null;
  admin: boolean;
  matchedBy: ItFpMatchedByDto | null;
  employee: ItFpLeaverEmployeeDto | null;
  /** The last scan from this id that reached ECMS, on this machine. */
  lastScanOnMachineAt: string | null;
  /** The last scan anywhere — what the quiet-window rule is judged on. */
  lastScanAt: string | null;
  blockers: ItFpLeaverBlockerDto[];
  tags: ItFpLeaverTagDto[];
  nameGuesses: ItFpNameGuessDto[];
  /** When this machine's people list was last read; null = never. */
  peopleAt: string | null;
  /**
   * The newest removal asked for this row, one on its way before any other. Null = none.
   *
   * HISTORY, NOT WHERE THE PERSON IS. A row is here because the machine's own list holds them, so
   * a removal that is over (put back, failed, or done and on the machine again) stops nothing.
   */
  removal: ItFpRemovalDto | null;
  /**
   * An admin put this person back on purpose, so the automatic mode leaves them there until
   * somebody removes them by hand or clears it («skip», off, on this removal). Null = it does not.
   */
  autoHold: { removalId: string; at: string | null; by: string | null } | null;
}

/** A machine the check could not look inside, and why — «skip machines … and say so». */
export interface ItFpCheckSkippedDto {
  machineKey: string;
  machineName: string;
  branch: ItFpBranchRefDto;
  /**
   * `gone` the branch server no longer reports it; `neverSynced` its people list has never been
   * read; `empty` it was read and holds nobody.
   */
  reason: 'gone' | 'neverSynced' | 'empty';
}

/** One machine's share of the check, for the per-machine counts and the staleness warning. */
export interface ItFpCheckMachineDto {
  machineKey: string;
  machineName: string;
  branch: ItFpBranchRefDto;
  serverOnline: boolean;
  people: number;
  leavers: number;
  recentExits: number;
  unknown: number;
  peopleAt: string | null;
  lastSyncAt: string | null;
  /** The people list is older than `IT_FP_PEOPLE_STALE_HOURS`: sync before trusting the row. */
  stale: boolean;
}

export interface ItFpCheckDto {
  /** Every listed row, all three groups together; `group` separates them. */
  rows: ItFpLeaverRowDto[];
  totals: {
    leavers: number;
    recentExits: number;
    unknown: number;
    /** Unknown ids that scanned inside the quiet window — real people with no ECMS record. */
    unknownScanning: number;
    testEntries: number;
    /** Rows nothing is blocking: what «select all» would really queue. */
    ready: number;
    blocked: number;
    machines: number;
    branches: number;
    byEnrollment: number;
    byCode: number;
  };
  /** How many leavers (both exit groups) left in each year, newest first. */
  exitYears: { year: number; count: number }[];
  machines: ItFpCheckMachineDto[];
  skipped: ItFpCheckSkippedDto[];
  /** True when the fleet held more rows than `IT_FP_CHECK_ROWS_MAX`; the page says so. */
  truncated: boolean;
  /** «Show checked at …» — the moment this answer was computed, not when the page loaded. */
  checkedAt: string;
  /** The automatic mode as it stands, so its state shows at the top of the page. */
  policy: ItFpLeaverPolicyDto;
}

// ── The automatic mode ─────────────────────────────────────────────────────────────────────────
//
// Its own record rather than a platform setting, for one reason: the owner put it behind
// `itFingerprint.manage` («Only itFingerprint.manage can change it»), and the settings screen's
// writes are gated on `setting.edit`. A knob that deletes people off doors belongs to whoever is
// trusted with the doors, not to whoever may edit settings.

export interface ItFpLeaverPolicyDto {
  /** OFF until somebody turns it on. Nothing in this module turns it on by itself. */
  enabled: boolean;
  /** Days after the exit date before the automatic mode acts. 0 = the same day. */
  graceDays: number;
  /** A run that wants more than this removes nobody and parks them all for approval. */
  runLimit: number;
  /** On: the sweep works out what it would remove and writes nothing to any machine. */
  dryRun: boolean;
  /**
   * The branches the automatic mode may act in — a switch PER BRANCH, and every one of them is off
   * until it is ticked.
   *
   * EMPTY MEANS NOWHERE, which is the opposite of the usual «empty means everything» and is
   * deliberate: the master switch and the branch list are two decisions, and reading an empty list
   * as «all of them» would make the first one turn on seven branches at once. A branch has to be
   * named before anything is taken off a door in it, and the page says so when the switch is on
   * with nothing ticked.
   */
  branchIds: string[];
  updatedAt: string | null;
  updatedBy: { id: string; name: string | null } | null;
}

export const UpdateItFpLeaverPolicySchema = z
  .object({
    enabled: z.boolean(),
    graceDays: zod3Number().check(integer()).min(0).max(180),
    runLimit: zod3Number().check(integer()).min(1).max(500),
    dryRun: z.boolean(),
    branchIds: z.array(objectId()).max(100).default([]),
  })
  .strict();
export type UpdateItFpLeaverPolicy = z.infer<typeof UpdateItFpLeaverPolicySchema>;

/**
 * What one run of the automatic mode came to.
 *
 * Returned by the nightly sweep's log and by «run a dry run now», which is the only way a person
 * can see what the sweep would do without waiting for 02:00.
 */
export interface ItFpSweepReportDto {
  enabled: boolean;
  /**
   * Whether this run was a dry run. TRUE for every run started from the page, whatever the policy
   * says — see `IT_FP_DRY_RUN_ONLY_NOTE`.
   */
  dryRun: boolean;
  /** Rows the run judged removable: the ones due from an exit, plus the ones it found itself. */
  considered: number;
  /** Rows written as «scheduled» or parked without being acted on. */
  scheduled: number;
  queued: number;
  parked: number;
  cancelled: number;
  /** Branches the run was allowed to act in. Zero means it could act nowhere. */
  branches: number;
}

/**
 * «A "run now" button that only does a dry run.»
 *
 * The button exists because the sweep is at 02:00 and the owner wants to watch it for a week before
 * trusting it — without a run-now, every trial costs a day. It is dry ON THE SERVER, not because
 * the page asks nicely: the handler forces the dry flag on regardless of the stored policy, so a
 * request crafted by hand cannot turn this into a real removal either. Nothing a person presses on
 * this page deletes anybody except «Remove selected», which names the people and makes them type
 * the count.
 */
export const IT_FP_DRY_RUN_ONLY_NOTE =
  'the run-now button is always a dry run: the server forces it, whatever the stored policy says';

// ── Removals: the act, and its backup ─────────────────────────────────────────────────────────
//
// A command nobody picks up in 15 minutes expires (`IT_FP_COMMAND_EXPIRE_MINUTES`), which is right
// for «Sync now» and wrong for this: a branch whose server is off for the night would silently drop
// every removal asked of it, and nobody would know until that person walked in. So a removal is its
// own row that OUTLIVES its commands — it waits, acts whenever that branch server is up, and keeps
// waiting if a command expires, until the machine says the person is gone or somebody cancels it.
//
// AND IT NEVER DELETES BLIND. The person's fingerprints are read off the machine with
// `export_person` and sealed here first (platform crypto, AES-256-GCM, bound to this removal, the
// same seal the branch-to-branch move uses). No backup, no deletion — so a rehire is put back on
// the machine instead of standing at the door while somebody registers their fingers again.
//
// THE BACKUP IS KEPT INDEFINITELY, by the owner's instruction: «keep fingerprint backups forever no
// expiry don't delete them automatically». Unlike a transfer's payload, which is wiped the moment
// the new machine has it and never outlives 24 hours, this one survives the restore that used it
// and every sweep. It is biometric data at rest, so it is sealed and never leaves the server; the
// one way it goes is somebody with `itFingerprint.manage` asking, which is audited and cannot be
// undone — the page says that in those words before it does it.

export const IT_FP_REMOVAL_STATUSES = [
  /** Automatic: waiting for its grace period to pass and the next sweep to pick it up. */
  'scheduled',
  /** The sweep's safety limit tripped: nobody was removed and this is waiting for a person. */
  'pendingApproval',
  /** A person said «not this one». Stays out of every run until the skip is undone. */
  'skipped',
  /** Accepted, and waiting for the branch server to come back. No command exists yet. */
  'waiting',
  /** `export_person` is with the branch server: the fingerprints are being read before the deletion. */
  'backingUp',
  /** The backup is sealed and `delete_person` is with the branch server. */
  'commanded',
  'done',
  'failed',
  'cancelled',
] as const;
export type ItFpRemovalStatus = (typeof IT_FP_REMOVAL_STATUSES)[number];

/** The states that hold a person's place: one open removal per person per machine, no more. */
export const IT_FP_REMOVAL_OPEN_STATUSES: readonly ItFpRemovalStatus[] = [
  'scheduled',
  'pendingApproval',
  'skipped',
  'waiting',
  'backingUp',
  'commanded',
];
/**
 * The states that are really on their way to a machine, and the only ones that lock a person's row:
 * asking for them again would ask the machine twice. A finished removal is history and locks
 * nobody, and neither does one that is only planned or skipped.
 */
export const IT_FP_REMOVAL_ACTIVE_STATUSES: readonly ItFpRemovalStatus[] = ['waiting', 'backingUp', 'commanded'];
/** The states that are over, one way or another. */
export const IT_FP_REMOVAL_FINAL_STATUSES: readonly ItFpRemovalStatus[] = ['done', 'failed', 'cancelled'];

/**
 * People one machine works on at once, their fingerprints being read or the person being deleted.
 * The rest wait in ECMS's own queue and start as these finish.
 *
 * A machine does one person at a time, several seconds each, and the branch program up to 1.1.3
 * gave up on whatever had waited more than two minutes: 500 people sent at once came back as a few
 * removed and hundreds failed (2026-12-24). Those servers are kept under what they finish in time.
 */
export const IT_FP_REMOVALS_AT_ONCE = 10;
export const IT_FP_REMOVALS_AT_ONCE_OLD = 3;
/** The last version of the branch program that drops what waited more than two minutes. */
export const IT_FP_REMOVALS_OLD_VERSION = '1.1.3';

/** How many people a branch server of this version is handed per machine at once. */
export const itFpRemovalsAtOnce = (version: string | null | undefined): number => {
  const parts = (v: string): number[] | null => /^v?(\d+)\.(\d+)(?:\.(\d+))?/u.exec(v.trim())?.slice(1).map((n) => Number(n ?? 0)) ?? null;
  const is = parts(version ?? '');
  const old = parts(IT_FP_REMOVALS_OLD_VERSION);
  // A server that does not say its version is taken for an old one: slower, and never dropped.
  if (is === null || old === null) return IT_FP_REMOVALS_AT_ONCE_OLD;
  const at = is.findIndex((n, i) => n !== old[i]);
  return at !== -1 && (is[at] ?? 0) > (old[at] ?? 0) ? IT_FP_REMOVALS_AT_ONCE : IT_FP_REMOVALS_AT_ONCE_OLD;
};

/** Who asked. `auto` is the automatic mode; `manual` is a person who ticked a row. */
export const IT_FP_REMOVAL_SOURCES = ['manual', 'auto'] as const;
export type ItFpRemovalSource = (typeof IT_FP_REMOVAL_SOURCES)[number];

export interface ItFpRemovalDto {
  id: string;
  machineKey: string;
  machineName: string;
  branch: ItFpBranchRefDto;
  /** The person's id ON THE MACHINE — what `delete_person` names. */
  userId: string;
  personName: string | null;
  employeeId: string | null;
  employeeCode: string | null;
  matchedBy: ItFpMatchedByDto | null;
  status: ItFpRemovalStatus;
  source: ItFpRemovalSource;
  /** The branch server's own words when it failed, or what ECMS is waiting for. */
  message: string | null;
  /** The same as a code, which the page says in the reader's language. Null = say `message` itself. */
  reason: ItFpRemovalReason | null;
  /** The branch server's own words, when `message` says it in others. Shown under «details». */
  detail: string | null;
  /** How many times a command for this removal expired before one was picked up. */
  attempts: number;
  /** When the machine was first asked, in this attempt. Null = still waiting for its turn. */
  startedAt: string | null;
  /** Automatic only: the day the grace period ends — «will be removed on …». */
  dueAt: string | null;
  /**
   * When the person's fingerprints were read off the machine and sealed. Null = no backup held.
   *
   * It does NOT expire. Nothing in this module wipes one — not the expiry sweep, not a restore
   * that used it, not the passage of time. A backup goes only when somebody with
   * `itFingerprint.manage` asks for it to go.
   */
  backupAt: string | null;
  /** How many fingerprints the backup holds. 0 is honest: a person with no fingerprint registered. */
  backupFingers: number | null;
  requestedBy: { id: string; name: string | null };
  /** Who put the person back, and when. */
  restoredAt: string | null;
  restoredBy: { id: string; name: string | null } | null;
  /** Being put back right now: asked of the branch server, no word yet. */
  restoring: boolean;
  /** The times this person was put back from this removal before the last one, oldest first. */
  earlierRestores: ItFpRestoreDto[];
  /** Who let the automatic mode have this person again after they were put back, and when. */
  autoSkipClearedAt: string | null;
  autoSkipClearedBy: { id: string; name: string | null } | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface ItFpRestoreDto {
  at: string;
  by: { id: string; name: string | null };
}

/**
 * Whether this removal's person was put back by an admin, which the automatic mode reads as
 * «skipped by an admin»: it leaves them on the machine until somebody removes them by hand or
 * clears the skip.
 *
 * To be asked of the removal `itFpPutBackFrom` names. Any other one says nothing about today.
 */
export const itFpPutBackByAdmin = (
  r: Pick<ItFpRemovalDto, 'status' | 'restoredAt' | 'restoring' | 'earlierRestores' | 'autoSkipClearedAt'>,
): boolean =>
  r.status === 'done' &&
  r.autoSkipClearedAt === null &&
  (r.restoredAt !== null || r.restoring || r.earlierRestores.length > 0);

/**
 * A removal that found its person off the machine already, and never touched them. It says nothing
 * about who took them off, so it never stands in for the removal that did.
 */
export const itFpTookNobodyOff = (r: Pick<ItFpRemovalDto, 'status' | 'reason' | 'backupAt'>): boolean =>
  r.status === 'done' && r.reason === 'alreadyOff' && r.backupAt === null;

/** When a removal's person was last put back, or null. One still under way is the latest there is. */
const putBackAt = (r: Pick<ItFpRemovalDto, 'restoredAt' | 'restoring' | 'earlierRestores'>): string | null =>
  r.restoring ? '9999' : (r.restoredAt ?? r.earlierRestores.at(-1)?.at ?? null);

type ItFpPersonHistory = Pick<
  ItFpRemovalDto,
  'status' | 'reason' | 'backupAt' | 'createdAt' | 'finishedAt' | 'restoredAt' | 'restoring' | 'earlierRestores'
>;

/** The last thing a removal that went through did: took its person off, or put them back. */
export const itFpLastDidAt = (r: ItFpPersonHistory): string => putBackAt(r) ?? r.finishedAt ?? r.createdAt;

/**
 * Of ONE person's removals on ONE machine, the one an admin put them back from, when nothing took
 * them off again after that. Null = they were never put back, or were removed since.
 *
 * By time, not by which removal is newest: somebody can be put back from an older one, when the
 * fingerprints of the newest were deleted by hand.
 */
export const itFpPutBackFrom = <R extends ItFpPersonHistory>(removals: Iterable<R>): R | null => {
  let from: R | null = null;
  let takenOffAt = '';
  for (const r of removals) {
    if (r.status !== 'done' || itFpTookNobodyOff(r)) continue;
    const off = r.finishedAt ?? r.createdAt;
    if (off > takenOffAt) takenOffAt = off;
    if (putBackAt(r) !== null && (from === null || itFpLastDidAt(r) > itFpLastDidAt(from))) from = r;
  }
  return from !== null && itFpLastDidAt(from) > takenOffAt ? from : null;
};

/** What one item of a bulk removal came to, in the same order the page sent them. */
export interface ItFpRemovalOutcomeDto {
  machineKey: string;
  userId: string;
  /**
   * `queued`  accepted: the backup has been asked for, or it is waiting for the branch.
   * `refused` nothing was written — `reason` says which rule stopped it.
   */
  outcome: 'queued' | 'refused';
  removal: ItFpRemovalDto | null;
  reason: string | null;
  blocker: ItFpLeaverBlockerDto | null;
}

/** Why a machine's queue is standing still. It goes on by itself when the reason ends. */
export const IT_FP_QUEUE_PAUSES = [
  /** The branch server has stopped reporting. */
  'branchOffline',
  /** The branch server says its own connector to the machines is not running. */
  'connectorOff',
  /** The branch server sent this machine's list with nobody on it, which proves nothing about anybody. */
  'emptyList',
  /** The branch server cannot reach the machine. */
  'machineOffline',
  /** The machine is turned off on its branch server. */
  'machineOff',
] as const;
export type ItFpQueuePause = (typeof IT_FP_QUEUE_PAUSES)[number];

/** One machine's removals: how far they are, worked out on the server on every read. */
export interface ItFpMachineQueueDto {
  machineKey: string;
  machineName: string;
  branch: ItFpBranchRefDto;
  serverName: string;
  serverVersion: string | null;
  /** The most people this machine is given at once (its branch server's version decides). */
  atOnce: number;
  waiting: number;
  inProgress: number;
  /** Of this run: since the queue last started from empty. */
  removed: number;
  failed: number;
  /** Stopped by hand, or by a rule (rehired, made an admin, scanned again). */
  stopped: number;
  startedAt: string | null;
  /** When the last one finished; null while anything is still on its way. */
  finishedAt: string | null;
  paused: { reason: ItFpQueuePause; since: string | null; detail: string | null } | null;
  /** From how long the last ones took. Null = too few to say, or the queue is paused. */
  secondsLeft: number | null;
}

/**
 * What the page keeps asking while it is open: every machine's progress, and the removals that
 * changed since it last asked, so five hundred of them are followed without sending them all again.
 */
export interface ItFpRemovalsLiveDto {
  machines: ItFpMachineQueueDto[];
  changed: ItFpRemovalDto[];
  /** Pass back as `since` next time. */
  at: string;
}

export const ItFpRemovalsLiveQuerySchema = z.object({ since: z.iso.datetime().optional() }).strict();
export type ItFpRemovalsLiveQuery = z.infer<typeof ItFpRemovalsLiveQuerySchema>;

/** «Stop»: people not started yet stay on the machine; the ones in progress finish. */
export const StopItFpRemovalsSchema = z
  .object({ machineKeys: z.array(machineKey).min(1, 'pick at least one machine').max(200) })
  .strict();
export type StopItFpRemovals = z.infer<typeof StopItFpRemovalsSchema>;
export interface ItFpRemovalsStoppedDto {
  stopped: number;
  /** Already started, so they finish. */
  finishing: number;
}

/**
 * «Retry all failed»: the failed removals the page is showing, by id. `preview` answers how many
 * would really be tried again, and why the others would not, and writes nothing.
 */
export const RetryItFpRemovalsSchema = z
  .object({
    ids: z.array(objectId()).min(1, 'there is nothing to try again').max(IT_FP_CHECK_ROWS_MAX),
    preview: z.boolean(),
  })
  .strict();
export type RetryItFpRemovals = z.infer<typeof RetryItFpRemovalsSchema>;

/** Why a failed removal is left as it is by «Retry all failed». */
export type ItFpRetrySkip =
  | ItFpLeaverBlockerDto
  /** No longer on the check: off the machine already, or back at work. */
  | 'notListed'
  /** A later removal of the same person on the same machine exists: that one counts. */
  | 'superseded'
  /** No longer failed: somebody else tried it again meanwhile. */
  | 'notFailed';
export interface ItFpRemovalsRetryDto {
  /** The removals that will be (or, without `preview`, were) put back in the queue. */
  ids: string[];
  skipped: { reason: ItFpRetrySkip; count: number }[];
}

export interface ItFpRemovalsDto {
  removals: ItFpRemovalDto[];
  totals: {
    open: number;
    waiting: number;
    failed: number;
    done: number;
    skipped: number;
    pendingApproval: number;
    cancelled: number;
  };
}

/**
 * «Tick who to remove, and press delete.» One item is one person on one machine.
 *
 * `confirmCount` is the number the owner types into the confirmation, sent back so the server can
 * refuse a press whose dialog disagreed with its own list — the one case where a person believes
 * they are deleting eleven people and the page is holding twelve.
 */
export const RemoveItFpLeaversSchema = z
  .object({
    items: z
      .array(z.object({ machineKey, userId: personId }).strict())
      .min(1, 'tick at least one person')
      .max(IT_FP_CHECK_ROWS_MAX),
    confirmCount: zod3Number().check(integer()).min(1).max(IT_FP_CHECK_ROWS_MAX),
    /**
     * The owner's answer to «the branch server is offline»: queue it, and delete when the branch
     * comes back. False refuses those rows instead, so a press meant for right now does not leave
     * work waiting that nobody expects.
     */
    queueOffline: z.boolean().default(true),
    /** Ticked an unknown person: the page's extra confirmation, asserted rather than assumed. */
    confirmUnknown: z.boolean().default(false),
  })
  .strict()
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    for (const [i, item] of v.items.entries()) {
      const key = `${item.machineKey}|${item.userId}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'the same person on the same machine is listed twice',
          path: ['items', i],
        });
      }
      seen.add(key);
    }
    if (v.confirmCount !== v.items.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'the number typed into the confirmation does not match the people ticked',
        path: ['confirmCount'],
      });
    }
  });
export type RemoveItFpLeavers = z.infer<typeof RemoveItFpLeaversSchema>;

export const ItFpRemovalParamSchema = z.object({ id: objectId() }).strict();

/**
 * «Skip this person» and the undo of it. One body, so the page cannot press the wrong one twice.
 * On a person an admin put back, off lets the automatic mode have them again and on undoes that.
 */
export const SkipItFpRemovalSchema = z.object({ on: z.boolean() }).strict();
export type SkipItFpRemoval = z.infer<typeof SkipItFpRemovalSchema>;

/** The history: what was removed, by whom, and whether a backup is still held. */
export const ItFpRemovalsQuerySchema = z
  .object({
    status: z.enum(IT_FP_REMOVAL_STATUSES).optional(),
    machineKey: machineKey.optional(),
    /** `open` = the queue and the pending list; `history` = what is over. Both by default. */
    phase: z.enum(['open', 'history']).optional(),
    /** Part of an id, a name or an ECMS code: how one person is found past the newest ones. */
    search: z.string().trim().check(utf16Max(80)).optional(),
    limit: zod3CoercedNumber().check(integer()).min(1).max(500).default(200),
  })
  .strict();
export type ItFpRemovalsQuery = z.infer<typeof ItFpRemovalsQuerySchema>;

/** Plain-language name of a removal's state, for the page and the export. */
export const itFpRemovalStatusLabel: Record<ItFpRemovalStatus, { en: string; ar: string }> = {
  scheduled: { en: 'Scheduled', ar: 'مُقرر' },
  pendingApproval: { en: 'Waiting for approval', ar: 'في انتظار الموافقة' },
  skipped: { en: 'Skipped', ar: 'مُستثنى' },
  waiting: { en: 'Waiting', ar: 'في الانتظار' },
  backingUp: { en: 'Saving the fingerprints', ar: 'جارٍ حفظ البصمات' },
  commanded: { en: 'Sent to the machine', ar: 'أُرسل إلى الجهاز' },
  done: { en: 'Removed', ar: 'تم الحذف' },
  failed: { en: 'Failed', ar: 'فشل' },
  cancelled: { en: 'Cancelled', ar: 'أُلغي' },
};

/** Why a row cannot go, in words — the page shows the way out beside each one. */
export const itFpLeaverBlockerLabel: Record<ItFpLeaverBlockerDto, { en: string; ar: string }> = {
  admin: {
    en: 'Machine admin — remove the admin role first',
    ar: 'مسؤول على الجهاز — يلزم إلغاء صلاحية المسؤول أولاً',
  },
  employedNow: {
    en: 'This employee works here now — the exit was undone or corrected',
    ar: 'الموظف على رأس العمل الآن — أُلغي انتهاء الخدمة أو عُدِّل',
  },
  liveRecord: {
    en: 'The same national ID holds a record that has not ended — rehired or moved',
    ar: 'الرقم القومي نفسه له سجل لم تنتهِ خدمته — إعادة تعيين أو نقل',
  },
  recentScan: {
    en: 'Scanned within the last 14 days — this person is still coming in',
    ar: 'سجّل بصمته خلال الأيام الأربعة عشر الماضية — ما زال يحضر',
  },
  machineOff: { en: 'The machine is turned off — turn it on first', ar: 'الجهاز مُطفأ — يلزم تشغيله أولاً' },
  neverSynced: {
    en: 'Never synced — sync the machine first',
    ar: 'لم تتم مزامنته — يلزم مزامنة الجهاز أولاً',
  },
};

/** What a tag says, for the page and the export. */
export const itFpLeaverTagLabel: Record<ItFpLeaverTagDto, { en: string; ar: string }> = {
  leftRecently: { en: 'Left in the last 30 days', ar: 'انتهت خدمته خلال ثلاثين يومًا' },
  scannedAfterExit: { en: 'Scanned after the exit date', ar: 'سجّل بصمته بعد تاريخ انتهاء الخدمة' },
  scanningNow: { en: 'Scanning now', ar: 'يسجّل بصمته حاليًا' },
  testEntry: { en: 'Test entry', ar: 'سجل تجريبي' },
  neverScanned: { en: 'Never scanned', ar: 'لم يسجّل بصمته قط' },
  possibleNameMatch: { en: 'Possible name match', ar: 'تشابه محتمل في الاسم' },
  noNationalId: { en: 'No national ID on file', ar: 'لا يوجد رقم قومي في الملف' },
};
