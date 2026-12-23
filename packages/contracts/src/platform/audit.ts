import { z } from 'zod';
import { utf16Max } from '../common/zod-compat.js';
import { objectId, PaginationQuerySchema } from '../common/index.js';
import { type ActorSnapshotDto } from './directory.js';

export const AUDIT_ACTIONS = [
  'create',
  'update',
  'delete',
  'statusChange',
  'login',
  'loginFailed',
  'logout',
  'refreshReuse',
  'lockout',
  'passwordChanged',
  'passwordReset',
  'totpEnrolled',
  'totpDisabled',
  // ADR-035 — a passkey (fingerprint / Face ID) added to, renamed on or removed from an account.
  'passkeyRegistered',
  'passkeyRenamed',
  'passkeyRemoved',
  // ADR-043 — offline use turned on for a phone (its grant issued), and a grant revoked, with the
  // reason recorded. Renewals are not audited, as session refreshes are not: `lastContactAt` on
  // the grant is their record.
  'offlineGrantIssued',
  'offlineGrantRevoked',
  'sessionRevoked',
  'permissionDenied',
  // A break-glass permission was EXERCISED — the gate passed. `purge` says what was done; this row
  // says an emergency power was the authority for it, which is the fact an incident review filters
  // on. Written by `authorize()` and raised as a security signal the moment it lands, not on the
  // hourly sweep (Security Architecture §5).
  'breakGlassUsed',
  'export',
  'settingChanged',
  'roleAssigned',
  'roleRevoked',
  'loginCreated',
  'personnelAction',
  'personnelActionCancelled',
  'leaveRequest',
  'leaveDecision',
  'leaveCancellation',
  'leaveBalanceAdjustment',
  'accountAutoCreated',
  'credentialsDelivered',
  'firstLogin',
  'invitationCreated',
  'invitationResent',
  'invitationExpired',
  'invitationUsed',
  'invitationAttemptInvalid',
  'invitationRevoked',
  'totpReset',
  'totpRequiredChanged',
  'usernameChanged',
  'download',
  'archive',
  'restore',
  'purge',
  'alertRaised',
  'contractGenerated',
  // SEC-2a — one of the professional-licence packet's four letters was produced for somebody.
  'licenceLetterGenerated',
  // SEC-2b — somebody printed a relatives form. Its own action, as the letters have theirs, and
  // for a sharper reason: that sheet of paper carries the national IDs of a dozen people who do
  // not work here, so «who put this on paper, and when» is a question the trail has to answer.
  'relativesFormPrinted',
  'contractRendered',
  'contractSigned',
  'contractAmended',
  'contractRenewed',
  'templateCloned',
  'templatePublished',
  // Automation (A-3). Enabling is recorded separately from editing because it is the moment a
  // workflow starts acting in production, and ownership transfer separately again because it
  // changes the principal a workflow runs as.
  'automationEnabled',
  'automationDisabled',
  'automationSuspended',
  'automationTransferred',
  /** A credential was opened for an execution (A-4.1). The row carries traceability metadata,
   *  never the secret — which is the whole point of auditing usage rather than exposing it. */
  'automationCredentialUsed',
  // Fleet (FL-4): the odometer correction flow and the workshop custody transitions are distinct
  // audited acts, not generic updates — filtering the trail on them is how a dispute is settled.
  'correct',
  'checkOut',
  'reopen',
  // IT (design §10, ADR-021): the four custody transitions, for the same reason as Fleet's — a
  // dispute about who held an asset is settled by filtering the trail on the act, not by reading
  // change diffs on a generic `update`. The business record itself is `it_asset_events`; these
  // rows answer "who performed it", which is a different question with a different retention.
  'assign',
  'return',
  'transfer',
  'dispose',
  // P-HR-MED D14 — the only READ this platform audits.
  //
  // Everywhere else, «who changed it» is the question an audit answers and a read leaves no trace,
  // because the harm from an unauthorized read of a leave balance or a shift is recoverable and
  // small. A clinical record is neither: it cannot be un-seen, the person it describes may never
  // know, and the duty to be able to say who looked outlives any one employment.
  //
  // Recorded even when the read returns NOTHING. «Somebody went looking» is the fact worth having,
  // and a lookup that found no profile is the same act as one that found one.
  'medicalRecordRead',
  // IT-3 (design §10): resolving a ticket and a system-stamped SLA breach are distinct audited
  // acts. `slaBreached` is written by the sweep under the SYSTEM actor — the contract-generation
  // precedent for an audited act with no human behind it.
  'resolve',
  'slaBreached',
  // IT-4 (design §10): the maintenance transitions and the store's one inbound movement. Same
  // argument as the custody four — "when did this asset go under repair, and who released it" is
  // answered by filtering on the act, not by reading a diff on a generic `update`. `receive` is
  // audited because it is the only way stock enters the store without a maintenance order behind
  // it (ADR-024), so the audit row is the only record of who put it there.
  'start',
  'complete',
  'cancel',
  'activate',
  'deactivate',
  'receive',
  // System Administration (SA-2). Three administrative acts that had no name of their own.
  //
  // `unlock` is not a `statusChange`: the account's lifecycle status never moved. What changed is
  // the automatic lockout the failed-login counter armed, and "who cleared it, and when" is the
  // question an incident asks — a generic `update` diff cannot answer it.
  //
  // The link pair is recorded against BOTH entities, which is deliberate rather than duplication:
  // HR reads the employee's trail and an administrator reads the account's, neither can see the
  // other's, and "when did this login become this person's" is a question both are asked.
  'unlock',
  'employeeLinked',
  'employeeUnlinked',
  // SA-3. Moving a grant's validity window is neither a new grant nor a revocation: the role, the
  // user and the scope are unchanged, and expressing it as `roleRevoked` + `roleAssigned` would
  // split one decision into two rows and lose when the grant was first made.
  'roleAssignmentUpdated',
  // Attendance (v1.1). The import is one decision over thousands of rows, so it audits as one
  // record carrying the batch totals; a recompute rewrites derived data in bulk and deserves its
  // own verb rather than hiding under `update`. Individual punches audit as plain `create`.
  'attendancePunchImport',
  'attendanceRecompute',
  // Task 2: the history backfill. ONE verb for the whole run — started, cancelled, resumed,
  // finished — because what a reviewer asks about is the run, and the `act` field on the row
  // says which moment it was. Four verbs for one object would make that question four filters.
  'attendanceBackfill',
  // AT-4: freezing a period makes a month's rows immutable — the single most consequential
  // mutation of derived attendance data, so it audits under its own verb.
  'attendanceFreeze',
  // AT-5, the leave precedent (leaveRequest/leaveDecision): a correction request and each
  // decision step are filterable acts, and the overtime release is the moment recorded minutes
  // become payable quantity — three verbs a dispute filters on, not diffs on a generic update.
  'attendanceRegularization',
  'attendanceRegularizationDecision',
  'attendanceOvertimeApproval',
  // Stage 3 — a MANAGER judging a day, which is a different act from an employee requesting a
  // correction and must be filterable on its own. Three verbs because three different people are
  // accountable for three different things: the manager who decided, the HR approver who let an
  // old-day decision take effect, and whoever later undid one.
  'attendanceDecision',
  'attendanceDecisionApproval',
  'attendanceDecisionRevoke',
  // Gold vault (module port). `receive` and `transfer` already say exactly what confirming a
  // receiving receipt and an ownership transfer do, so only two verbs are new:
  //   · `deliver` — confirming a delivery order, the moment metal physically leaves the vault.
  //   · `revert`  — undoing a CONFIRMED gold document. It is not an `update`: reverting a receipt
  //     archives the bars it created, reverting a delivery puts them back in their drawers, and
  //     reverting a transfer hands ownership back. "Who reversed this, and when" is the question
  //     a vault dispute asks, and a diff on a status field cannot answer it.
  'deliver',
  'revert',
  // ATM Operations (module port). A maintenance mail ticket is DECIDED — accepted into a
  // maintenance operation or rejected — and the legacy log's whole purpose is "who accepted what,
  // who rejected what" (mail_maintenance_log.ejs:808-880). Filtering the trail on the act is that
  // page's question; a diff on a status field cannot answer it. Same argument as gold's verbs.
  'accept',
  'reject',
  // ATM efficiency register (docs/12-planning/atm-efficiency-register.md). Receipts, handovers and
  // edits audit under the verbs that already exist (create / statusChange / update / delete, the
  // transition named in `changes`), so only two acts are new:
  //   · `secretRevealed` — an audited READ of a sealed value (the safe-door combination). The
  //     `medicalRecordRead` rule: written even when nothing is recorded, because «somebody went
  //     looking» is the fact, and the row says that a value was shown — never the value.
  //   · `atmRegisterImport` — one row per applied workbook import, carrying the batch totals: the
  //     `attendancePunchImport` shape, one decision over thousands of rows.
  'secretRevealed',
  'atmRegisterImport',
  // ATM machine map (docs/12-planning/atm-map-zones.md, DM-15). The two batch acts write ONE run
  // row per call, carrying the counts and the changed machine ids — the `atmRegisterImport` shape,
  // one decision over thousands of documents. A batch that replaces a pin a PERSON set also writes
  // that machine's own `update` row, so such a pin is never replaced without its own trail:
  //   · `atmMapLocationSync` — locations re-derived from the register's AP/AV text;
  //   · `atmMapLinkResolve`  — Google short links opened once on the server (D-M4). No URL is
  //     recorded: a short link's path is its token.
  'atmMapLocationSync',
  'atmMapLinkResolve',
  // ATM settlements (docs/12-planning/atm-settlements-phase1.md §6.1). Layout, plan, preparation
  // and route writes audit under the verbs that already exist; two acts are new:
  //   · `atmLayoutImport`    — one row per applied Full list import, carrying the counts: the
  //     `atmRegisterImport` shape, one decision over a whole file;
  //   · `atmSettlementPrint` — one row per printed set (Notes, «بيان التغذية», «سيلزات», a route
  //     sheet), with `[{ lineId, serial, version }]` of every printed line (and each preparation's
  //     version on the seals and route sheets): a printed cash document is evidence of who printed
  //     which Notes, from which state, and when.
  'atmLayoutImport',
  'atmSettlementPrint',
  // ATM branch links (/atm/settings, 2026-10-28). `atmBranchMove` — one row per run that re-files
  // a linked source branch's ATM data under its target, carrying both branches, the counts per
  // collection and the merges: the `atmRegisterImport` shape, one administrator's decision over
  // thousands of rows. Not broadcast — the run signals each affected topic once, on the target.
  'atmBranchMove',
  // One row per legacy history import run (/atm/settings, 2026-11-25) — finished, failed or undone —
  // carrying the source, the branch, the cutover day, the time modes and the counts: the
  // `atmBranchMove` shape, one decision over tens of thousands of copied rows. Not broadcast.
  'atmLegacyImport',
  // The applicant documents folder, emptied (/hr/applicant-documents, 2026-11-02). One row per
  // applicant whose folder HR removed, carrying the code and how many files went — the question an
  // HR review asks is «who emptied this person's file, and how much of it», and reading the Files
  // service's own row per file never adds up to that answer.
  //
  // Its OWN verb rather than `delete`, for two reasons that are both visible in the product.
  // `delete` is labelled «حُذف الحساب» on the audit screen, and the applicant's account was not
  // deleted — the files were. And `delete` is in `REALTIME_BROADCAST_ACTIONS`, so a row on the
  // applicant would tell every open applicant screen that the candidate had been deleted, which
  // is the one thing this act does not do.
  'applicantFolderDeleted',
  // A decision on one rung of an approval chain (Administrative Affairs, OD-82 A;
  // docs/12-planning/administration-module-phase-2.md §10.2), by the rung's holder or by an
  // override. Its own verb, the `leaveDecision` precedent, rather than `statusChange` or `update`:
  // only the rung that settles the chain moves the document's status, so a status filter misses
  // every rung below it, and «who decided which rung, under what authority» is what a dispute
  // filters the trail on. The host writes it after its own commit, carrying the engine's
  // `auditChanges` (ADR-041 decision 7). Not in `REALTIME_BROADCAST_ACTIONS`: the document's own
  // branch signal refreshes its screens.
  //
  // It ships at least a release ahead of its first writer, or with the api and the worker deployed
  // together, because a worker that predates the verb refuses the audit job (RK-29).
  'approvalDecision',
  // «إضافة شخص للكشف» (HR › evaluation batches, security check). A person put on ONE security-check
  // list by hand, taken off it, and their national-ID card opened. Their own verbs, not `update`:
  // that sheet goes to the security authority with a stranger's name and card on it, so «who put
  // whom on it, who took them off, who looked at the card» is the question the trail must answer by
  // filtering on the act. The card view is an audited READ — the `medicalRecordRead` precedent: a
  // photo of somebody's ID cannot be un-seen. Each row carries the batch code, the entry id, the
  // name and the national ID MASKED at write time — never the whole number.
  //
  // Same deployment rule as `approvalDecision`: the api and the worker ship together (RK-29).
  'batchManualEntryAdded',
  'batchManualEntryRemoved',
  'batchManualEntryCardViewed',
  // A print of record of one of Administrative Affairs' papers (OD-59 A;
  // docs/12-planning/administration-module-phase-4.md §8.3, §10.2): the purchase order first, then
  // the receipts and issues of the later phases. Its own verb, never `export`: the audit's
  // `exportSpike` signal counts `export` rows, and a day of printing orders is no leak. The row
  // names the paper and the copy's number, so «who printed the third copy, and when» is answered by
  // filtering on the act; a preview writes none. Not in `REALTIME_BROADCAST_ACTIONS`: the
  // document's own branch signal refreshes its screens.
  //
  // Same deployment rule as `approvalDecision`: it ships ahead of its first writer (RK-29).
  'administrationPrint',
] as const;
export const AuditActionSchema = z.enum(AUDIT_ACTIONS);
export type AuditAction = z.infer<typeof AuditActionSchema>;

export interface AuditChange {
  field: string;
  old: unknown;
  new: unknown;
}

export interface AuditLogDto {
  id: string;
  entityRef: { moduleId: string; entityType: string; entityId: string };
  action: AuditAction;
  /**
   * Field-level diff. Values pass through the same masking the CSV export applies (G-1) — the two
   * readers of this data must not disagree about what may be shown.
   */
  changes: AuditChange[];
  /**
   * Where the act came from. `userId` is kept as the join key; `ip`/`userAgent` are here because
   * an audit row is investigative data, and the screen shows them in the detail panel only.
   */
  actor: { userId: string | null; ip: string | null; userAgent: string | null };
  /**
   * WHO they were at the time (G-2). The row has stored this since actor snapshots shipped, and
   * `ActivityLogDto` and `TimelineEntryDto` have always returned it — this one did not, which left
   * a reader with an id and no way to name it except by resolving the User at read time. That is
   * precisely what the snapshot exists to prevent: a rename, a transfer or a deletion would
   * silently rewrite the past. `null` on rows written before snapshots existed.
   */
  actorSnapshot: ActorSnapshotDto | null;
  requestId: string | null;
  at: string;
}

export const ListAuditLogsQuerySchema = PaginationQuerySchema.extend({
  entityType: z.string().check(utf16Max(100)).optional(),
  entityId: z.string().check(utf16Max(100)).optional(),
  actorUserId: objectId().optional(),
  action: AuditActionSchema.optional(),
  /** F5 — filters `entityRef.moduleId` (owning module, e.g. `platform`). */
  moduleId: z.string().check(utf16Max(100)).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
}).strict();
export type ListAuditLogsQuery = z.infer<typeof ListAuditLogsQuerySchema>;

/** Same filter set as the list, without pagination — export streams up to the row cap. */
export const ExportAuditLogsQuerySchema = z
  .object({
    entityType: z.string().check(utf16Max(100)).optional(),
    entityId: z.string().check(utf16Max(100)).optional(),
    actorUserId: objectId().optional(),
    action: AuditActionSchema.optional(),
    moduleId: z.string().check(utf16Max(100)).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  })
  .strict();
export type ExportAuditLogsQuery = z.infer<typeof ExportAuditLogsQuerySchema>;

export interface ActivityLogDto {
  id: string;
  entityRef: { moduleId: string; entityType: string; entityId: string };
  messageKey: string;
  params: Record<string, string>;
  actorId: string | null;
  /** Who did it, as recorded at write time. `null` on rows written before actor snapshots. */
  actor: ActorSnapshotDto | null;
  at: string;
}

export const ListActivityLogsQuerySchema = PaginationQuerySchema.extend({
  entityType: z.string().check(utf16Max(100)).optional(),
  entityId: z.string().check(utf16Max(100)).optional(),
}).strict();
export type ListActivityLogsQuery = z.infer<typeof ListActivityLogsQuerySchema>;

// ── Entity timeline (F1/F2, BD-007: graceful degradation) ───────────────────
// A merged VIEW over the two append-only streams — not a new entity or collection
// (Domain Model: Timeline is explicitly a view). Content is scoped to whichever of
// `activityLog.view` / `auditLog.view` the caller holds; neither ⇒ 403 (audited).

export const TIMELINE_SOURCES = ['activity', 'audit'] as const;
export const TimelineSourceSchema = z.enum(TIMELINE_SOURCES);
export type TimelineSource = z.infer<typeof TimelineSourceSchema>;

export interface TimelineEntryDto {
  source: TimelineSource;
  id: string;
  at: string;
  actorId: string | null;
  /** Who did it, as recorded at write time. `null` on rows written before actor snapshots. */
  actor: ActorSnapshotDto | null;
  /** `source: 'audit'` only. */
  action?: AuditAction;
  changes?: AuditChange[];
  /** `source: 'activity'` only. */
  messageKey?: string;
  params?: Record<string, string>;
}

export const TimelineQuerySchema = PaginationQuerySchema.extend({
  entityType: z.string().min(1).check(utf16Max(100)),
  entityId: z.string().min(1).check(utf16Max(100)),
}).strict();
export type TimelineQuery = z.infer<typeof TimelineQuerySchema>;

export interface TimelineDto {
  items: TimelineEntryDto[];
  /** Which stream(s) contributed, per the caller's permissions (BD-007). */
  included: TimelineSource[];
}
