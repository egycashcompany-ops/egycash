// The /atm/settings page — «إعدادات الصراف الآلي» — and the two things it administers (module
// `atm`): the Banque Misr maintenance mailbox the central reader polls, and the branches that work
// as one in ATM. Both are `atmSettings.manage`, held at ORGANIZATION scope (as `atmBank.*` is): one
// mailbox serves every branch, and which branch works as which is one fact about the company — a
// branch-scoped holder editing either would be editing it for everybody.
//
// The owner (2026-10-28): «عايز نبدأ فى موضوع الـ Automation بتاع الميلات اللى بيجي من بنك مصر
// لماكينات الصيانة — هنبدأ بفرع المهندسين حالياً وبعدين هنبقى نزود فرع فرع». Asked how, the owner
// answered: ONE shared mailbox for every branch, branches switched on one at a time, and the
// mailbox credentials typed on a screen with the secret stored encrypted — never in code.
import { z } from 'zod';
import {
  firstCheckedOption,
  integer,
  utf16Max,
  validBeforeTransform,
  zod3Datetime,
  zod3Number,
} from '../common/zod-compat.js';
import { EMAIL_RE, objectId, type LocalizedString } from '../common/index.js';
// `import type`: atm-register.ts imports atm.ts at runtime, and this file needs only the type.
import type { AtmBankCode } from './atm-register.js';

/**
 * A branch id, lower-cased. The server compares these with `String(ObjectId)` — lower-case hex —
 * so an id typed in capitals on the generic settings screen would otherwise never match anything.
 */
const branchRef = () =>
  objectId()
    .check(validBeforeTransform())
    .transform((id) => id.toLowerCase());

// ── The maintenance mailbox (`atm_mailbox_config`; GET/PUT /atm/mailbox, POST …/test, …/poll) ───
//
// ONE document. While none exists the reader keeps the deployment's `ATM_MAIL_GRAPH_*` environment
// exactly as before (every branch, the old category setting); once one exists it is the only
// source, and a disabled one reads nothing. THE MACHINE STILL DECIDES THE BRANCH (port doc §6): a
// mail is filed under its machine's branch, and — with a document — only when that branch is
// switched on in it. Otherwise it stays UNREAD in the mailbox — the owner's rule for every mail the
// system does not take on — so a branch switched on later picks up its backlog without anybody
// re-sending anything. The machine's branch is read as ATM resolves it (`atm.branchLinks`): a
// machine still filed under a linked source is its target's, so the target's row switches its
// mail on and files it under the target — the owner (2026-10-28) saw a Mohandessin machine's mail
// only under «كل الشركة»: mail filed under the linked October shows nowhere else.

/**
 * Branches one mailbox switches on — a ceiling on a hand-kept list, the one
 * `atm.mail.branchCategories` has.
 */
export const ATM_MAILBOX_BRANCHES_MAX = 100;

/** The unmatched reasons one poll record keeps — the first five, as the reader's log line does. */
export const ATM_MAIL_POLL_REASONS_MAX = 5;

/**
 * A directory (tenant) id as Microsoft writes it: a GUID or a verified domain
 * (`egycash.onmicrosoft.com`). It is interpolated into the token URL's PATH, so nothing that could
 * reshape a URL (`/`, `?`, `#`, `%`, a space) is accepted.
 */
const TENANT_ID = /^[A-Za-z0-9][A-Za-z0-9.-]*$/;

/** An application (client) id is always a GUID. */
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One switched-on branch and the Outlook category its mail is tagged with when the reader takes it
 * on — the legacy's one hard-coded "Green Category" (Automation/src/index.js:224) made per branch.
 * Blank or null = no category of its own: `atm.mail.branchCategories` answers for it, else the
 * message is marked read untagged (the ticket is the record, the colour a convenience).
 */
export const AtmMailboxBranchSchema = z
  .object({
    branchId: branchRef(),
    category: z
      .string()
      .trim()
      .check(utf16Max(64))
      .nullable()
      .check(validBeforeTransform())
      .transform((category) => (category === '' ? null : category)),
  })
  .strict();
export type AtmMailboxBranch = z.output<typeof AtmMailboxBranchSchema>;

const eachBranchOnce = (rows: readonly { branchId: string }[], ctx: z.RefinementCtx): void => {
  const seen = new Set<string>();
  rows.forEach((row, index) => {
    if (seen.has(row.branchId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [index, 'branchId'],
        message: 'duplicateBranch',
      });
    }
    seen.add(row.branchId);
  });
};

/**
 * PUT /atm/mailbox — the whole card in one save.
 *
 * `clientSecret` is the one field never read back: absent or blank keeps the stored secret (the
 * screen shows «محفوظ» and leaves the box empty); a value replaces it and is SEALED through the
 * platform secret store before anything is written — the plaintext is never stored, logged,
 * audited or answered. It carries a length rule only, whose message never quotes the input, so no
 * 400 can echo a secret back. `version` is the document's, or null for the first save (the GET
 * answered null: there is no document yet).
 */
export const SaveAtmMailboxConfigSchema = z
  .object({
    tenantId: z.string().trim().min(1).check(utf16Max(100)).regex(TENANT_ID),
    clientId: z.string().trim().regex(GUID),
    clientSecret: z
      .string()
      .check(utf16Max(512))
      .check(validBeforeTransform())
      .transform((secret) => (secret.trim() === '' ? undefined : secret.trim()))
      .optional(),
    /** The mailbox read — Graph's `/users/{userEmail}/messages`, as the legacy reader did. */
    userEmail: z.string().trim().check(utf16Max(254)).regex(EMAIL_RE),
    /** «تفعيل القراءة» — off, the reader reads nothing at all, environment included. */
    enabled: z.boolean(),
    /**
     * A linked SOURCE on this list is saved as its target, or dropped when the target is on it too:
     * its mail is filed under the target, so a row of its own would switch nothing on. The card
     * marks such a row before the save.
     */
    branches: z
      .array(AtmMailboxBranchSchema)
      .max(ATM_MAILBOX_BRANCHES_MAX)
      .superRefine(eachBranchOnce),
    version: zod3Number().check(integer()).min(0).nullable(),
  })
  .strict();
export type SaveAtmMailboxConfigInput = z.input<typeof SaveAtmMailboxConfigSchema>;
export type SaveAtmMailboxConfig = z.output<typeof SaveAtmMailboxConfigSchema>;

/** One switched-on branch as the card lists it. */
export interface AtmMailboxBranchDto {
  branchId: string;
  /** Null when the branch no longer exists — the row still shows, so it can be removed. */
  branchName: LocalizedString | null;
  category: string | null;
}

/**
 * One run of the reader — the per-minute scheduled one, or «قراءة الآن» — as the document keeps
 * the latest. `read` is what the mailbox handed over; of those, `created` became tickets,
 * `duplicates` were tickets already (marked read again), `unmatched` were LEFT UNREAD (no machine,
 * an ambiguous code, or a branch not switched on — `unmatchedReasons` holds the first
 * `ATM_MAIL_POLL_REASONS_MAX` reasons), and `failed` threw and are retried on the next run.
 */
export interface AtmMailPollRunDto {
  /** When the run started (ISO). */
  at: string;
  read: number;
  created: number;
  duplicates: number;
  unmatched: number;
  failed: number;
  /** Why the run failed as a whole (the token refused, the mailbox unreachable); else null. */
  error: string | null;
  unmatchedReasons: string[];
}

/**
 * GET /atm/mailbox (and the PUT's answer) — the document, or `null` from the GET while there is
 * none. The secret is never in it, sealed or plain: `hasSecret` says whether one is stored.
 */
export interface AtmMailboxConfigDto {
  tenantId: string;
  clientId: string;
  hasSecret: boolean;
  userEmail: string;
  enabled: boolean;
  branches: AtmMailboxBranchDto[];
  /** Null until the reader has run on this document. */
  lastPoll: AtmMailPollRunDto | null;
  version: number;
}

/**
 * POST /atm/mailbox/test — a token is acquired and ONE unread message listed with the stored
 * settings; nothing is marked read or filed. `unreadSample` is how many came back (0 or 1);
 * `error` is the provider's refusal, never the secret.
 */
export interface AtmMailboxTestResultDto {
  ok: boolean;
  unreadSample: number;
  error: string | null;
}

// ── Branches that work as one in ATM (`atm.branchLinks`; GET/PUT /atm/branch-links) ────────────
//
// The owner (2026-10-28), for ATM only: «فرع أكتوبر شغال هو والمهندسين مع بعض بكل بياناتهم
// والبيانات دي متسجله إنها المهندسين — يعني أكتوبر هيشوف شغل المهندسين ويشتغل معاهم عادى
// والمهندسين شايف أكتوبر إنه شغال معاه بردو».
//
// So a link is DIRECTED: `branchId` (October) acts as `actsAsBranchId` (Mohandessin). On an ATM
// request a user placed in the source is answered as if placed in the target — they see the
// target's ATM data and what they write is filed under the target, which is how the target's own
// people see the source's work on the same rows. Saving a link copies or re-files nothing, and
// nothing outside ATM changes; what was filed under the source BEFORE — the workbook import's rows
// and their machines, their mail — is moved to the target by «نقل البيانات» (below), once, after a
// preview.

/** Links one list may hold — a ceiling on a hand-kept list, never reached by a real org chart. */
export const ATM_BRANCH_LINKS_MAX = 100;

export const AtmBranchLinkSchema = z
  .object({ branchId: branchRef(), actsAsBranchId: branchRef() })
  .strict();
export type AtmBranchLink = z.output<typeof AtmBranchLinkSchema>;

/**
 * Why a list of links is refused, per row:
 * · `sameBranch` — a branch cannot act as itself;
 * · `duplicateSource` — a branch acts as ONE other branch, so it is the source of one row at most;
 * · `chain` — the row's target is itself a source (A→B with B→C, or A→B with B→A). Refused, not
 *   followed: a user is moved once, so what "B's data" means never depends on another row.
 */
export const ATM_BRANCH_LINK_ISSUES = ['sameBranch', 'duplicateSource', 'chain'] as const;
export type AtmBranchLinkIssue = (typeof ATM_BRANCH_LINK_ISSUES)[number];

export interface AtmBranchLinkIssueAt {
  index: number;
  field: 'branchId' | 'actsAsBranchId';
  issue: AtmBranchLinkIssue;
}

/**
 * Every rule a list breaks, in row order — the setting's own refinement, shared so the screen's add
 * row can check `[...links, candidate]` before it sends anything. Ids are compared lower-cased.
 * Whether both branches exist and are active is the server's question, not this function's.
 */
export const atmBranchLinkIssues = (
  links: readonly { branchId: string; actsAsBranchId: string }[],
): AtmBranchLinkIssueAt[] => {
  const sources = new Set(links.map((link) => link.branchId.toLowerCase()));
  const seen = new Set<string>();
  const issues: AtmBranchLinkIssueAt[] = [];
  links.forEach((link, index) => {
    const source = link.branchId.toLowerCase();
    const target = link.actsAsBranchId.toLowerCase();
    if (seen.has(source)) issues.push({ index, field: 'branchId', issue: 'duplicateSource' });
    seen.add(source);
    if (source === target) issues.push({ index, field: 'actsAsBranchId', issue: 'sameBranch' });
    else if (sources.has(target)) issues.push({ index, field: 'actsAsBranchId', issue: 'chain' });
  });
  return issues;
};

/**
 * `atm.branchLinks` — organization scope, DEFAULT EMPTY: no branch acts as another until an
 * administrator links them. Each refusal is reported at its row and field with the issue as the
 * message (`body.links.0.actsAsBranchId` · `chain`).
 */
export const AtmBranchLinksSettingSchema = z
  .array(AtmBranchLinkSchema)
  .max(ATM_BRANCH_LINKS_MAX)
  .superRefine((links, ctx) => {
    for (const { index, field, issue } of atmBranchLinkIssues(links)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, field], message: issue });
    }
  });
export type AtmBranchLinksSetting = z.output<typeof AtmBranchLinksSettingSchema>;

/** PUT /atm/branch-links — the whole list, replacing the stored one. */
export const SaveAtmBranchLinksSchema = z.object({ links: AtmBranchLinksSettingSchema }).strict();
export type SaveAtmBranchLinks = z.output<typeof SaveAtmBranchLinksSchema>;

/** One link as the card lists it: «أكتوبر ← يعمل باسم المهندسين». */
export interface AtmBranchLinkDto {
  branchId: string;
  /** Null when the branch no longer exists — the row still shows, so it can be removed. */
  branchName: LocalizedString | null;
  actsAsBranchId: string;
  actsAsBranchName: LocalizedString | null;
}

/** GET /atm/branch-links, and the PUT's answer. */
export interface AtmBranchLinksDto {
  links: AtmBranchLinkDto[];
}

// ── «نقل البيانات» — a linked source's ATM data moved to its target ─────────────────────────────
//
// GET /atm/branch-links/:sourceBranchId/move previews, POST moves.
//
// A link answers the source's people AS the target from the moment it is saved, but it moves no
// row: whatever was filed under October before — the workbook rows of the code mapped to it, the
// machines coupled to them, the mail of those machines — stays under October, readable only under
// «كل الشركة». The owner's report (2026-10-28): a Mohandessin machine shown only under «كل الشركة»,
// its mail too — «أنا عايز كل ماكينه تظهر فى الفرع بتاعها طبقاً للفرع المتسجله فيه». So an
// administrator moves the source's ATM data to its target, from the links card: a PREVIEW first
// (what moves, what merges, what refuses the move), then the move.
//
// The pair is the STORED link — the path names the source, a source not stored is 404, and the
// target is never taken from the request. `atmSettings.manage` at organization scope, as the links
// save. The link stays: the source's people keep working as the target afterwards.

/** `:sourceBranchId` — the link's source, lower-cased as every stored link id is. */
export const AtmBranchMoveParamsSchema = z.object({ sourceBranchId: branchRef() }).strict();
export type AtmBranchMoveParams = z.output<typeof AtmBranchMoveParamsSchema>;

/**
 * `POST …/move` — the target the reader confirmed, from the preview they read (review finding):
 * a PRECONDITION, never an authority. The target is still the stored link's; when that is no
 * longer this one, the move is refused 409 `ATM_BRANCH_MOVE_TARGET_CHANGED` and nothing moves.
 * Optional, so a page loaded before this rule still moves as it did.
 */
export const AtmBranchMoveBodySchema = z.preprocess(
  // No body at all (that older page) reads as an empty one.
  (value) => value ?? {},
  z.object({ expectedTargetBranchId: branchRef().optional() }).strict(),
);
export type AtmBranchMoveBody = z.output<typeof AtmBranchMoveBodySchema>;

/**
 * What a move re-files, in the order the dialog lists it — every ATM collection whose rows carry a
 * `branchId`, but one: the source's zone-set document stays (the target's revision moves on, so an
 * open zone editor reloads). The bank catalog and the register import runs carry no branch; the note
 * counters hold it inside their key and are left behind, because the next Note issued in the target
 * raises its counter past every moved serial; the mailbox list is re-pointed (`mailboxRepointed`).
 */
export const ATM_BRANCH_MOVE_COLLECTIONS = [
  'machines',
  'registerEntries',
  'mailTickets',
  'maintenances',
  'replenishments',
  'refLabels',
  'machineLocations',
  'cassetteLayouts',
  'cassetteLayoutVersions',
  'mapZones',
  'dispatchRoutes',
  'routeAssignments',
  'standardLoads',
  'replenishmentPlans',
  'planLines',
  'linePreparations',
  'layoutImportRuns',
] as const;
export const AtmBranchMoveCollectionSchema = z.enum(ATM_BRANCH_MOVE_COLLECTIONS);
export type AtmBranchMoveCollection = z.infer<typeof AtmBranchMoveCollectionSchema>;

/** Rows per collection, every key present — 0 when there are none. */
export type AtmBranchMoveCountsDto = Record<AtmBranchMoveCollection, number>;

/** No rows anywhere: the shape a count starts from. */
export const emptyAtmBranchMoveCounts = (): AtmBranchMoveCountsDto => ({
  machines: 0,
  registerEntries: 0,
  mailTickets: 0,
  maintenances: 0,
  replenishments: 0,
  refLabels: 0,
  machineLocations: 0,
  cassetteLayouts: 0,
  cassetteLayoutVersions: 0,
  mapZones: 0,
  dispatchRoutes: 0,
  routeAssignments: 0,
  standardLoads: 0,
  replenishmentPlans: 0,
  planLines: 0,
  linePreparations: 0,
  layoutImportRuns: 0,
});

/** Σ of the counts — a preview's and a result's `total`. */
export const atmBranchMoveTotal = (counts: AtmBranchMoveCountsDto): number =>
  ATM_BRANCH_MOVE_COLLECTIONS.reduce((sum, collection) => sum + counts[collection], 0);

/**
 * What a move merges or changes beyond re-filing rows — a count each, 0 for nothing:
 * · `labelsMerged` — a source bank spelling or area whose name the target also holds live: the
 *   target's row stays and takes only what it left empty (its bank, its display names) and the
 *   union of the former names; the source's row is retired and moved with the rest;
 * · `labelsRetired` — a live source name the target renamed away (in its `formerNames`): retired,
 *   so a renamed name never comes back (DEC-38) in the merged branch either;
 * · `machineTwinsRetired` — one code held by a master in each branch: the one that stays (the
 *   active one; of two active ones, the one holding the code's open register period; of two
 *   archived ones, the target's) keeps its id and history, the other is retired the legacy way
 *   (`<code>-D`, deleted) and keeps its own history on its own id;
 * · `zonesRenamed` — source zones whose name the target already uses, renamed with a suffix (within
 *   `ATM_MAP_ZONE_NAME_MAX`); every source zone's order follows the target's;
 * · `routesRenamed` — source dispatch lines whose name the target uses on the same day, renamed;
 * · `standardLoadDefaultsUnset` — a source default for a bank the target already has a default for
 *   is no longer the default; the target's stays;
 * · `layoutImportRunsAbandoned` — source Full list imports left `running` for over 30 minutes,
 *   closed first, as the import's own takeover does;
 * · `mailboxRepointed` — the source's row in the mailbox list, saved as the target's, or dropped
 *   when the target is switched on already (0 or 1);
 * · `settingsRepointed` — rows of `atm.mail.branchCategories` and `atm.register.branchCodes` that
 *   name the source, re-pointed to the target where the target has none of its own.
 */
export const ATM_BRANCH_MOVE_MERGES = [
  'labelsMerged',
  'labelsRetired',
  'machineTwinsRetired',
  'zonesRenamed',
  'routesRenamed',
  'standardLoadDefaultsUnset',
  'layoutImportRunsAbandoned',
  'mailboxRepointed',
  'settingsRepointed',
] as const;
export type AtmBranchMoveMerge = (typeof ATM_BRANCH_MOVE_MERGES)[number];
export type AtmBranchMoveMergesDto = Record<AtmBranchMoveMerge, number>;

/** Nothing merged: the shape the merges start from. */
export const emptyAtmBranchMoveMerges = (): AtmBranchMoveMergesDto => ({
  labelsMerged: 0,
  labelsRetired: 0,
  machineTwinsRetired: 0,
  zonesRenamed: 0,
  routesRenamed: 0,
  standardLoadDefaultsUnset: 0,
  layoutImportRunsAbandoned: 0,
  mailboxRepointed: 0,
  settingsRepointed: 0,
});

/**
 * What refuses a move — each one for the administrator to resolve first, listed with what it names
 * (the move never guesses past one):
 * · `machineActiveInBoth` — a machine code ACTIVE in both branches where the register does not
 *   decide which machine exists (D2: the one holding the code's open register period stays):
 *   neither holds it, or both do through exempt twins (DEC-11);
 * · `machineTwinOpen` — the twin the move would retire still holds an open register entry, an
 *   open replenishment or maintenance, or a draft or issued settlements plan line;
 * · `planSerialCollision` — Notes of the same bank issued in both branches: each branch's serials
 *   start at 1, and a serial printed on a «محضر جرد» Note is never renumbered;
 * · `planSameDay` — a replenishment plan of the same bank for the same day in both branches;
 * · `zoneCaps` — the target would pass a map cap (`ATM_MAP_ZONES_PER_BRANCH_MAX` zones or
 *   `ATM_MAP_ZONE_POINTS_PER_BRANCH_MAX` points), after which no zone save could pass again;
 *   `zones` and `points` are the target's totals after the move;
 * · `layoutImportRunning` — a Full list import of the source `running` for under 30 minutes;
 * · `registerImportRunning` — a register import `running` for under 30 minutes, anywhere: its rows
 *   file into whichever branch a code resolves to, the target included, so its couplings would land
 *   between the move's plan and its writes (one started while a move runs waits for it instead);
 * · `legacyImportRunning` — a legacy history import running (stepped within 30 minutes): it files
 *   rows under machines the move re-files and retires (one started while a move runs waits for it);
 * · `moveRunning` — another move holds the run lock (one at a time, 30 minutes before it is stale).
 */
export const ATM_BRANCH_MOVE_BLOCKERS = [
  'machineActiveInBoth',
  'machineTwinOpen',
  'planSerialCollision',
  'planSameDay',
  'zoneCaps',
  'layoutImportRunning',
  'registerImportRunning',
  'legacyImportRunning',
  'moveRunning',
] as const;
export type AtmBranchMoveBlockerKind = (typeof ATM_BRANCH_MOVE_BLOCKERS)[number];

/** One refusal and what it names — machine codes, bank codes, (bank, `YYYY-MM-DD`) pairs. */
export type AtmBranchMoveBlockerDto =
  | { kind: 'machineActiveInBoth'; codes: string[] }
  | { kind: 'machineTwinOpen'; codes: string[] }
  | { kind: 'planSerialCollision'; bankCodes: AtmBankCode[] }
  | { kind: 'planSameDay'; items: { bankCode: AtmBankCode; replenishDate: string }[] }
  | { kind: 'zoneCaps'; zones: number; points: number }
  | { kind: 'layoutImportRunning'; bankCodes: AtmBankCode[] }
  | { kind: 'registerImportRunning' }
  | { kind: 'legacyImportRunning' }
  | { kind: 'moveRunning' };

/** `atm_branch_move_runs.state` — the run lock: one `running` at a time, 30 minutes to stale. */
export const ATM_BRANCH_MOVE_RUN_STATES = ['running', 'done', 'failed'] as const;
export type AtmBranchMoveRunState = (typeof ATM_BRANCH_MOVE_RUN_STATES)[number];

/** GET /atm/branch-links/:sourceBranchId/move — read-only: what a move would do now. */
export interface AtmBranchMovePreviewDto {
  sourceBranchId: string;
  /** The ECMS names, as the top bar shows them; null for a branch that no longer exists. */
  sourceBranchName: LocalizedString | null;
  targetBranchId: string;
  targetBranchName: LocalizedString | null;
  /** Rows filed under the source, per collection. */
  counts: AtmBranchMoveCountsDto;
  /** `atmBranchMoveTotal(counts)` — 0: nothing is filed under the source any more. */
  total: number;
  merges: AtmBranchMoveMergesDto;
  blockers: AtmBranchMoveBlockerDto[];
  /** `blockers.length === 0`. The dialog also holds «نقل» back while `total` is 0. */
  canMove: boolean;
}

/**
 * POST /atm/branch-links/:sourceBranchId/move — what the run did. Refused 409
 * `ATM_BRANCH_MOVE_BLOCKED` while the preview carries a blocker, before anything is written. A
 * blocker that appears while the run goes stops it at the step that meets it — 409
 * `ATM_BRANCH_MOVE_STOPPED`, what the earlier steps moved staying moved. A run stopped or cut off
 * part-way is continued by running it again: every step reads only the rows still filed under the
 * source.
 */
export interface AtmBranchMoveResultDto {
  /** The run (`atm_branch_move_runs`) — the run's one `atmBranchMove` audit row names it. */
  runId: string;
  sourceBranchId: string;
  sourceBranchName: LocalizedString | null;
  targetBranchId: string;
  targetBranchName: LocalizedString | null;
  /** Rows now filed under the target, per collection — a retired label or machine twin included. */
  moved: AtmBranchMoveCountsDto;
  /** `atmBranchMoveTotal(moved)`. */
  total: number;
  merges: AtmBranchMoveMergesDto;
  /** Rows still filed under the source after the run, per collection — all 0 once it completed. */
  remaining: AtmBranchMoveCountsDto;
}

// ── The legacy history — the old system's replenishments and maintenances (2026-11-25) ─────────
//
// The owner: «تقدر تشوفهم أنت من Mongo مباشرة جوا maintenance و replenishment — وللأفرع كلها مش بس
// المهندسين وأكتوبر .. ماعدا أسيوط — alex + portsaid + tanta + wsal + egycash ( المهندسين وأكتوبر)».
// Each legacy deployment is a database on the company's cluster, beside ECMS's own; its rows are
// COPIED into the branch it was, insert-only and keyed by their legacy ids, from a card on
// /atm/settings (docs/12-planning/atm-legacy-history-import.md). `atmSettings.manage` at
// organization scope, as the rest of the page.

/**
 * The legacy deployments, by database name, and the ECMS branch code each one was — the owner's
 * list. Never free text: the server reads only these databases. Asyut is left out by the owner;
 * October works as Mohandessin (`atm.branchLinks`), so `egycash` is Mohandessin's.
 */
export const ATM_LEGACY_SOURCES = [
  { source: 'alex', branchCode: '050' },
  { source: 'portsaid', branchCode: '060' },
  { source: 'tanta', branchCode: '020' },
  { source: 'wsal', branchCode: '070' },
  { source: 'egycash', branchCode: '010' },
] as const;
export type AtmLegacySource = (typeof ATM_LEGACY_SOURCES)[number]['source'];
export const ATM_LEGACY_SOURCE_NAMES = ATM_LEGACY_SOURCES.map((entry) => entry.source) as [
  AtmLegacySource,
  ...AtmLegacySource[],
];

/** The two legacy collections, in the order a run reads them. */
export const ATM_LEGACY_KINDS = ['replenishment', 'maintenance'] as const;
export type AtmLegacyKind = (typeof ATM_LEGACY_KINDS)[number];

/**
 * How a deployment wrote a kind's open times: `cairoLabelled` — Cairo wall-clock parts stamped as
 * UTC (the legacy replenishment path, port doc T1), repaired on the way in; `utc` — true instants.
 */
export const ATM_LEGACY_TIME_MODES = ['cairoLabelled', 'utc'] as const;
export type AtmLegacyTimeMode = (typeof ATM_LEGACY_TIME_MODES)[number];

/**
 * `POST /atm/legacy-import/preview` and `POST /atm/legacy-import/runs`. The branch is the source's
 * own (`ATM_LEGACY_SOURCES`), never the request's.
 */
export const AtmLegacyImportBodySchema = z
  .object({
    source: z.enum(ATM_LEGACY_SOURCE_NAMES),
    /**
     * The moment the branch began working in ECMS (ISO): a legacy row closed at or after it is the
     * branch's own and is not copied. Null: no cut. Only closed («Done») rows are ever copied —
     * the owner, 2026-11-25 (design §4.5) — so there is no switch for open ones.
     */
    cutoverAt: z
      .string()
      .check(zod3Datetime({ offset: true }))
      .nullable(),
  })
  .strict();
export type AtmLegacyImportBody = z.output<typeof AtmLegacyImportBodySchema>;

/** `:runId` of `POST /atm/legacy-import/runs/:runId/step`. */
export const AtmLegacyImportRunParamsSchema = z.object({ runId: objectId() }).strict();
export type AtmLegacyImportRunParams = z.output<typeof AtmLegacyImportRunParamsSchema>;

/** `:source` of `POST /atm/legacy-import/sources/:source/undo`. */
export const AtmLegacySourceParamsSchema = z
  .object({ source: z.enum(ATM_LEGACY_SOURCE_NAMES) })
  .strict();
export type AtmLegacySourceParams = z.output<typeof AtmLegacySourceParamsSchema>;

/**
 * `GET /atm/legacy-import/sources/:source/cutover` — the moment the source's branch began working in
 * ECMS (design §4.4): its first own row of the day's own work (opened for the Cairo day it was
 * written — a plan for the next day is not) on the first Cairo day with at least 20 such rows.
 * Null: no such day yet (nothing to cut). Asked when a source is opened, not for every source.
 */
export interface AtmLegacyCutoverDto {
  source: AtmLegacySource;
  suggestedCutoverAt: string | null;
}

/** Rows one undo call removes (design §4.8): the screen calls it until `remaining` is 0. */
export const ATM_LEGACY_UNDO_ROWS = 5_000;

/** `POST /atm/legacy-import/sources/:source/undo` — one batch of the source's copies removed. */
export interface AtmLegacyUndoResultDto {
  source: AtmLegacySource;
  removed: number;
  /** Copies of the source still in ECMS; 0 once the undo is complete. */
  remaining: number;
}

/**
 * Why a legacy row is left out — the first rule it fails (design §4.1). `open`: not closed in the
 * legacy system — not «Done» (`end: 1` with a close time) — and never copied.
 */
export const ATM_LEGACY_SKIP_REASONS = [
  'deleted',
  'noOpenTime',
  'open',
  'afterCutover',
  'unresolved',
] as const;
export type AtmLegacySkipReason = (typeof ATM_LEGACY_SKIP_REASONS)[number];
export type AtmLegacySkipCountsDto = Record<AtmLegacySkipReason, number>;

export const emptyAtmLegacySkipCounts = (): AtmLegacySkipCountsDto => ({
  deleted: 0,
  noOpenTime: 0,
  open: 0,
  afterCutover: 0,
  unresolved: 0,
});

/** A machine code the target branch's register lacks, with the rows it carries. */
export interface AtmLegacyUnresolvedCodeDto {
  code: string;
  rows: number;
}

/** Codes the preview lists, most rows first. */
export const ATM_LEGACY_UNRESOLVED_LISTED = 20;

/**
 * Design §4.3 — a legacy row's `_id` records the moment it was written, which for most rows is the
 * moment it was opened. Over a kind's rows: how many have an open time within 15 minutes of that
 * moment (written as UTC), and how many two to three hours after it (Cairo wall clock stamped as
 * UTC). The larger one names the mode.
 */
export interface AtmLegacyTimeEvidenceDto {
  /** Rows with an open time and an ObjectId `_id`. */
  rows: number;
  asWritten: number;
  cairoShifted: number;
}

/** One kind of a preview. */
export interface AtmLegacyKindPreviewDto {
  /** Every row of the legacy collection. */
  total: number;
  skipped: AtmLegacySkipCountsDto;
  /** Rows the run would copy — those already in ECMS included (a run counts them as `existing`). */
  toImport: number;
  /** `skipped.unresolved` by code, most rows first, at most `ATM_LEGACY_UNRESOLVED_LISTED`. */
  unresolvedCodes: AtmLegacyUnresolvedCodeDto[];
  /** The mode chosen from the counts below (design §4.3). */
  timeMode: AtmLegacyTimeMode;
  evidence: AtmLegacyTimeEvidenceDto;
  /**
   * Whether the evidence decides the mode: the larger count at least ten times the smaller, and
   * above zero. A run refuses a source with a kind whose rows leave it undecided.
   */
  timeModeClear: boolean;
  /** The first and last open time of the rows to copy, as they will be stored; null when none. */
  firstOpenedAt: string | null;
  lastOpenedAt: string | null;
}

/** `POST /atm/legacy-import/preview` — read-only: what a run with this body would do now. */
export interface AtmLegacyImportPreviewDto {
  source: AtmLegacySource;
  branchId: string;
  branchName: LocalizedString | null;
  cutoverAt: string | null;
  /** False when the source holds no row of either kind (a missing database reads as empty). */
  sourceFound: boolean;
  replenishment: AtmLegacyKindPreviewDto;
  maintenance: AtmLegacyKindPreviewDto;
  /**
   * Both kinds' unresolved codes as one list — a code in both is one entry, its rows summed — most
   * rows first, at most `ATM_LEGACY_UNRESOLVED_LISTED`; and how many distinct codes there are in
   * all, so the screen's «و… أخرى» counts the codes not listed, not only those sent.
   */
  unresolvedCodes: AtmLegacyUnresolvedCodeDto[];
  unresolvedCodeCount: number;
}

/**
 * `atm_legacy_import_runs.state` — `running` until its last step (`done`), a takeover after 30
 * minutes without a step (`failed`, resumable no longer), or its source's undo (`undone`). One
 * `running` at a time, company-wide.
 */
export const ATM_LEGACY_RUN_STATES = ['running', 'done', 'failed', 'undone'] as const;
export type AtmLegacyRunState = (typeof ATM_LEGACY_RUN_STATES)[number];

/** One kind of a run, so far. */
export interface AtmLegacyKindRunDto {
  /** Legacy rows read. */
  read: number;
  /** Rows copied into ECMS. */
  written: number;
  /** Rows already in ECMS under their legacy id — never changed (design §4.6). */
  existing: number;
  skipped: AtmLegacySkipCountsDto;
  timeMode: AtmLegacyTimeMode;
}

/** A run (`atm_legacy_import_runs`). */
export interface AtmLegacyImportRunDto {
  id: string;
  source: AtmLegacySource;
  branchId: string;
  branchName: LocalizedString | null;
  cutoverAt: string | null;
  state: AtmLegacyRunState;
  /** The kind the next step reads; null once both are read. */
  nextKind: AtmLegacyKind | null;
  replenishment: AtmLegacyKindRunDto;
  maintenance: AtmLegacyKindRunDto;
  /** The preview's totals when the run started — the progress bar's denominator. */
  totals: Record<AtmLegacyKind, number>;
  actorName: string | null;
  startedAt: string;
  lastStepAt: string;
  finishedAt: string | null;
  /** A failed run's error code (never a message that could quote a row). */
  error: string | null;
  /**
   * Running, and stepped within the step lease — a window is driving it now. Read on the server's
   * clock: the screen offers «متابعة» only when it is false, so two windows never drive one run.
   */
  active: boolean;
  /**
   * Running, and left 30 minutes without a step: the next start or undo of any source ends it
   * `failed`. The screen then offers «معاينة» and «تراجع» beside «متابعة».
   */
  stale: boolean;
}

/** `GET /atm/legacy-import` — one entry per source, in `ATM_LEGACY_SOURCES` order. */
export interface AtmLegacySourceDto {
  source: AtmLegacySource;
  /** The branch whose code the source was; null when no live branch carries it. */
  branchId: string | null;
  branchName: LocalizedString | null;
  /** The source's latest run, any state; null: never run. */
  lastRun: AtmLegacyImportRunDto | null;
  /** Rows copied from this source now in ECMS — what its undo would remove. */
  copiedRows: number;
  /**
   * Of those, the ones changed in ECMS since they were copied (closed again, edited, reopened —
   * any write raises a row's version above the copy's 0). The undo removes them too, so its
   * confirmation names them.
   */
  changedRows: number;
}

// ── The leader list — whose names the leader pickers offer ───────────────────────────────────────
//
// The owner (2026-11-01): «تظهر أسماء الموظفين اللى فى ATM في Drop Down القائد في الصيانة والتغذية
// .. وخصوصاً عند تقفيل ماكينات الصيانة». The legacy list was every working employee of the
// department NAMED «الصراف الالى» (contad_app.js:1110-1112). Here it is the departments ticked on
// /atm/settings (`atm.maintenanceLeaderDepartmentIds`) — or, while none is ticked, every active
// department whose name is the ATM department's, which is the legacy rule itself. The same list
// feeds the maintenance close (an employee is required) and both kinds' edit dialogs (the leader).
//
// GET /atm/leaders/options — any ATM operations reader; GET/PUT /atm/leaders/departments —
// `atmSettings.manage` at organization scope, like the rest of /atm/settings.

/** A hand-kept list's ceiling — the setting's own schema. */
export const ATM_LEADER_DEPARTMENTS_MAX = 50;

/** PUT /atm/leaders/departments — the ticked departments; `[]` returns to the name rule. */
export const SaveAtmLeaderDepartmentsSchema = z
  .object({ departmentIds: z.array(objectId()).max(ATM_LEADER_DEPARTMENTS_MAX) })
  .strict();
export type SaveAtmLeaderDepartments = z.output<typeof SaveAtmLeaderDepartmentsSchema>;

/**
 * Where the list's departments come from now: the ones ticked (`configured`), the ATM department
 * found by name because none is ticked (`byName`), or neither (`none` — the pickers offer nobody).
 */
export type AtmLeaderDepartmentsSource = 'configured' | 'byName' | 'none';

/** One department as the card lists it — every active one, so any can be ticked. */
export interface AtmLeaderDepartmentDto {
  id: string;
  /** Null for a stored id that is no longer an active department — shown so it can be unticked. */
  name: LocalizedString | null;
  branchName: LocalizedString | null;
  /** In the list now — ticked, or found by name while none is. */
  selected: boolean;
  /** Its name is the ATM department's: what the list falls back to while none is ticked. */
  matchesName: boolean;
  /** Working employees in it. */
  employees: number;
}

/** GET /atm/leaders/departments, and the PUT's answer. */
export interface AtmLeaderDepartmentsDto {
  /** The stored setting — `[]` while the name rule applies. */
  configuredIds: string[];
  source: AtmLeaderDepartmentsSource;
  departments: AtmLeaderDepartmentDto[];
  /** The names the pickers offer now, each employee once. */
  employees: number;
}

// ── The ATM crew's job titles (docs/12-planning/atm-crew-board.md §21, S13) ─────────────────────────
//
// The owner (2026-12-08): «atm/crew-roles عاوز اى حد الوظيفة بتاعته فى الوظايف دى ما عدا مدير القطاع
// يظهر فى شاشة», the titles «أعلّم عليها في الإعدادات». `atm.crewJobTitleIds` holds HR job-title ids;
// while it holds any, «القادة والأخصائيون» (and so the ATM board) is every employed holder of one of
// them, each in their branch; empty, the leader list's departments decide as before.
//
// GET/PUT /atm/crew-job-titles — `atmSettings.manage` at organization scope, like the leader card.

/** A hand-kept list's ceiling on a flat company-wide catalogue (ADR-015) — the setting's schema. */
export const ATM_CREW_JOB_TITLES_MAX = 100;

/** PUT /atm/crew-job-titles — the ticked job titles; `[]` returns to the leader list's departments. */
export const SaveAtmCrewJobTitlesSchema = z
  .object({ jobTitleIds: z.array(objectId()).max(ATM_CREW_JOB_TITLES_MAX) })
  .strict();
export type SaveAtmCrewJobTitles = z.output<typeof SaveAtmCrewJobTitlesSchema>;

/**
 * A stored title that is not an active one (RT-3) — read as saved (its holders stay the crew) and
 * shown on the card so it can be unticked: `inactive` — a record not deleted whose status is
 * inactive, named; `missing` — a deleted record (its name kept) or no record at all (`name: null`).
 */
export interface AtmCrewRetiredJobTitleDto {
  id: string;
  name: LocalizedString | null;
  status: 'inactive' | 'missing';
}

/** GET /atm/crew-job-titles, and the PUT's answer. */
export interface AtmCrewJobTitlesDto {
  /** The stored ids, lower-cased — `[]` while the leader list's departments decide. */
  jobTitleIds: string[];
  /** Each stored id that is not an active job title (RT-3). */
  retired: AtmCrewRetiredJobTitleDto[];
  /** The employed holders of the stored titles, company-wide, each once. */
  employees: number;
}

// ── How the ATM pages read (2026-11-03) ────────────────────────────────────────────────────────
// The owner: «خلى حجم الكلام فى الصفحات وإذا كان Bold أو لأ + درجة لون خطوط الجداول .. أقدر أتحكم
// فيها من /atm/settings». One fact for the whole company, as the rest of /atm/settings is: every
// ATM page reads the same size, weight and table lines (`atm.display`). Nothing about the data
// changes — only how the page draws it.

/** The text sizes offered, as a percentage of the app's own — 100 is how the pages read today. */
export const ATM_TEXT_SIZES = [90, 100, 110, 125, 140] as const;
export type AtmTextSize = (typeof ATM_TEXT_SIZES)[number];

/**
 * How dark the tables' lines are drawn — `normal` is the app's own line, the others a step lighter
 * or one or two steps darker.
 */
export const ATM_TABLE_LINES = ['soft', 'normal', 'strong', 'stronger'] as const;
export type AtmTableLines = (typeof ATM_TABLE_LINES)[number];

export const AtmDisplaySettingSchema = z
  .object({
    textSize: z
      .union([z.literal(90), z.literal(100), z.literal(110), z.literal(125), z.literal(140)])
      .check(firstCheckedOption()),
    /** Every text on the pages drawn bold. */
    bold: z.boolean(),
    tableLines: z.enum(ATM_TABLE_LINES),
  })
  .strict();
export type AtmDisplaySetting = z.output<typeof AtmDisplaySettingSchema>;

/** The pages as they always read: nothing enlarged, nothing bold, the app's own lines. */
export const ATM_DEFAULT_DISPLAY: AtmDisplaySetting = {
  textSize: 100,
  bold: false,
  tableLines: 'normal',
};
