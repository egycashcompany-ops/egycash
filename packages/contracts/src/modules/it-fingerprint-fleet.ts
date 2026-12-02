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
import { objectId } from '../common/index.js';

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
const machineKey = z.string().trim().min(3).max(120);
const isoOrNull = z.string().max(40).nullable();
const ipOrHost = z
  .string()
  .trim()
  .min(1)
  .max(253)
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
const short = (n: number) => z.string().max(n);

// ── Agent: the report ─────────────────────────────────────────────────────────────────────────

const AgentPersonSchema = z
  .object({ id: z.string().min(1).max(32), name: short(80).nullable(), admin: z.boolean() })
  .strict();

const AgentMachineSchema = z
  .object({
    key: machineKey,
    configId: z.number().int().nonnegative(),
    name: short(80),
    ip: short(255),
    port: z.number().int().min(1).max(65535),
    role: z.enum(['attendance', 'enroll']),
    enabled: z.boolean(),
    serial: short(80).nullable(),
    deviceCode: short(100).nullable(),
    model: short(80).nullable(),
    firmware: short(80).nullable(),
    fpVersion: z.number().int().min(0).max(255).nullable(),
    lastSeenAt: isoOrNull,
    lastSync: z
      .object({ status: short(20), at: isoOrNull, message: short(500).nullable() })
      .strict()
      .nullable(),
    lastScanAt: isoOrNull,
    live: z.object({ state: short(30), message: short(500).nullable(), at: short(40) }).strict().nullable(),
    capacity: z
      .object({
        users: z.number().int().nonnegative(),
        usersCap: z.number().int().nonnegative(),
        fingers: z.number().int().nonnegative(),
        fingersCap: z.number().int().nonnegative(),
        records: z.number().int().nonnegative(),
        recordsCap: z.number().int().nonnegative(),
        at: short(40),
      })
      .strict()
      .nullable(),
    people: z.number().int().nonnegative(),
    admins: z.array(AgentPersonSchema).max(200),
    peopleHash: short(64),
    /**
     * How far the machine's clock was from the branch server's at its last sync, in seconds (+ = the
     * machine is ahead). Optional: a branch server older than this leaves it out.
     */
    clock: z
      .object({ driftSeconds: z.number().int().min(-1_000_000_000).max(1_000_000_000), at: short(40) })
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
    result: z.record(z.unknown()).nullish(),
  })
  .strict();

export const ItFpAgentReportSchema = z
  .object({
    serverId: z.string().uuid(),
    serverName: short(80).min(1),
    version: short(20).nullable(),
    connectorOnline: z.boolean(),
    reportedAt: z.string().max(40),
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
    serverId: z.string().uuid(),
    machineKey,
    peopleHash: short(64),
    people: z.array(AgentPersonSchema).max(5000),
  })
  .strict();
export type ItFpAgentPeople = z.infer<typeof ItFpAgentPeopleSchema>;

export const ItFpAgentRecordsSchema = z
  .object({
    serverId: z.string().uuid(),
    machineKey,
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    records: z
      .array(
        z
          .object({
            userId: z.string().min(1).max(32),
            name: short(80).nullable(),
            at: short(40),
            punch: z.number().int(),
            verify: z.number().int().nullable(),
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
  .object({ search: z.string().trim().max(80).optional() })
  .strict();
export type ItFpPeopleQuery = z.infer<typeof ItFpPeopleQuerySchema>;

export const ItFpSearchPeopleQuerySchema = z
  .object({ search: z.string().trim().min(2).max(80) })
  .strict();
export type ItFpSearchPeopleQuery = z.infer<typeof ItFpSearchPeopleQuerySchema>;

export const ItFpActivityQuerySchema = z
  .object({ machineKey: machineKey.optional(), limit: z.coerce.number().int().min(1).max(100).default(30) })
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
        finger: z.number().int().min(0).max(9).optional(),
        machineName: z.string().trim().min(1).max(60).optional(),
        ip: ipOrHost.optional(),
        port: z.number().int().min(1).max(65535).optional(),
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
    serverId: z.string().uuid(),
    name: z.string().trim().min(1).max(60),
    ip: ipOrHost,
    port: z.number().int().min(1).max(65535).default(4370),
    role: z.enum(['attendance', 'enroll']).default('attendance'),
    /** Use the comm key of this machine of the same server; null = the machine has none. */
    commKeyFrom: z.number().int().positive().nullable().default(null),
  })
  .strict();
export type CreateItFpMachine = z.infer<typeof CreateItFpMachineSchema>;

export const ItFpServerParamSchema = z.object({ serverId: z.string().uuid() }).strict();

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
