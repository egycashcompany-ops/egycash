# Database Design

MongoDB with Mongoose ([ADR-005](../03-decisions/ADR-005-mongodb-mongoose.md)). This document
defines the conventions every collection follows and the key schema designs for the Platform Core
and the Recruitment feature set. Visual relationships: [ER Diagrams](er-diagrams.md).

## 1. Conventions (apply to every collection)

### 1.1 Standard fields

```jsonc
{
  "_id": "ObjectId",
  "schemaVersion": 1,             // lazy-migration marker (ADR-005)
  "companyId": "ObjectId",        // scoping — on all scoped business data
  "branchId": "ObjectId",         // where branch-scoped
  "status": "active",             // lifecycle: entity-specific closed vocabulary
  "isDeleted": false,             // SOFT delete only for business data (audit integrity)
  "deletedAt": null, "deletedBy": null,
  "createdAt": "Date", "createdBy": "ObjectId",
  "updatedAt": "Date", "updatedBy": "ObjectId"
}
```

- **Soft delete** for all business data (hard delete only via explicit, permission-gated,
  audited purge jobs). BaseRepository filters `isDeleted: false` by default.
- **Localized names** use `LocalizedString`: `{ ar: string, en: string }`.
- **Denormalization policy:** store foreign *display* fields (e.g., `branchName`) only when
  list-rendering performance demands it, always alongside the ID, refreshed by event subscribers.
  IDs are the truth; names are cache.

### 1.2 Collection naming & ownership

- Platform: unprefixed (`users`, `roles`, `files`). Modules: prefixed (`hr_applicants`).
- A collection is written by exactly **one** feature's repository. No cross-module `$lookup`.

### 1.3 Indexing rules

- Every query path in a repository has a covering index, declared in the model file.
- Mandatory: scope compound indexes on business data (`{ companyId: 1, branchId: 1, status: 1 }`),
  unique indexes on natural keys (partial, excluding soft-deleted), text indexes for declared
  searchable fields.
- `autoIndex` off in production; index sync is a deploy step with diff review —
  `npm run db:sync-indexes -w apps/api`, the api service's Railway pre-deploy command
  (`infra/railway/services.json`). It reads every model's declared indexes, builds the missing
  ones one at a time (`INDEX_SYNC_MODE=apply`) or only lists them (`report`, the default), and
  never drops or changes an index. A unique index that existing rows violate is left unbuilt,
  naming the rows' ids in the log but never their values; a declaration whose keys are indexed
  under another name, or whose name exists with another definition, is reported as a conflict or
  as drift and left as it is (`shared/base/index-sync.ts`).
- **Replacing an index takes a new name and a retired entry.** The deploy step never changes an
  index in place: a same-name declaration with other options is reported as drift on every deploy
  and left as it is, and ATM's boot builder (`modules/atm/atm-indexes.ts`), which checks by name,
  counts it as present. What drops an index is a module's own boot step, by name, at every api and
  worker boot, whatever `INDEX_SYNC_MODE` says — ATM's `retiredIndexes`, recruitment's
  `REPLACED_INDEXES` (`modules/hr/recruitment/recruitment.migration.ts`) and the delegation grants'
  (`platform/rbac/delegation-indexes.ts`) among them. One exception rebuilds: `hr_employees` and the
  operations crew assignments run `reconcileDeclaredIndexes` (`shared/base/index-drift.ts`) at
  boot, which drops and rebuilds a live index whose `unique` or partial filter differs from its
  declaration. On the deploy that ships a replacement, the pre-deploy sync (in `apply` mode) builds
  the new index beside the old one before the api boots, and the boot then drops the old one. The
  worker has no pre-deploy step and may boot first: ATM's step runs its drops before its builds, so
  the worker drops the old index and builds the new one straight after, and for that moment the
  collection has neither. That order is acceptable only while the old index serves nothing the new
  one does not. A retired name stays listed for good, because a database restored from a backup
  brings it back. Example (2026-12): `atm_register_entries.ix_combination_keyId` (sparse), which the
  rotation sweep's `$ne` could never use, became `ix_sealed_combination_key` (partial).
- **An index made with Atlas's «Create Index» (the Performance Advisor's button) is undeclared.**
  The deploy step never lists or drops one, and a non-partial one sits beside a declared partial
  index on the same keys. Where it equals a declaration in keys, partial filter, `unique` and
  `sparse`, the deploy step reports a conflict (`conflictsWith`) and does not build the declared
  one, and ATM's boot step, which checks by name only, tries the build at every boot and logs
  `atm: index not built` (IndexOptionsConflict 85), counted as `failed`. On `hr_employees` and the
  operations crew assignments, `reconcileDeclaredIndexes` matches a declaration whose name is
  missing to a live index with the same keys, and drops and rebuilds that index at boot if its
  `unique` or partial filter differs. Ship an Advisor suggestion as a declaration under its own
  name. To build one ahead of a deploy, build it in Atlas with exactly the declared keys, name and
  options.
- A partial filter may use only what MongoDB builds: equality (null included), `$in`,
  `$exists: true`, `$type`, `$gt`/`$gte`/`$lt`/`$lte`, `$and`, `$or`. `$ne`, `$nin`, `$not`,
  `$exists: false`, `$regex` and `$nor` are refused at build time (CannotCreateIndex 67, measured
  on 7.0 and 8.0) — silently in development, where `autoIndex` swallows the refusal. Write «every
  status but X» as `$in` of the others, from one exported list the query spreads too: a partial
  index serves only a query whose predicate implies its filter. `$ne` in two filters
  (`hr_training_enrollments.ux_live_employee_session`, `security_incidents.ix_incident_open`) kept
  both out of production until 2026-12-13; `tests/integration/partial-index-filters.spec.ts` now
  builds every declared index on an empty database. «Has a subdocument» is `$type: 'object'`, and
  the query spreads the same exported filter (`atm_register_entries.ix_sealed_combination_key`,
  `sealedCombinationFilter`; `users.ix_totp_secret_key`, `sealedTotpFilter`;
  `fleet_fuel_cards.ix_sealed_pin_key`, `sealedPinFilter`).
- A list's index ends with `_id`. `BaseRepository.list` always closes its order with `_id`
  (`{ <field>, _id }`, one direction), so an index whose keys stop at the sort field narrows the
  read but never gives its order: the page is sorted in memory. Equality keys first, then the sort
  keys, then `_id`.
- No declaration carries a collation (`shared/base/index-plan.ts` forwards none), and a read should
  not ask for one. An index serves a string bound or a string sort only under its own simple
  collation, so a `find` with another collation reads every row its non-string keys allow and
  sorts them in memory. The daily sheet's register asked for `en` with `numericOrdering` until
  2026-12-14. Order such values in code instead (`sheet-order.ts`, `employee-code-sort.ts`, and
  `listAllForSheet`'s `Intl.Collator` with `numeric`).

## 2. Platform Core — key schemas (abridged)

### users

> **Out of date (drift check, 2026-11-05).** There is no `profile.avatarFileId` or
> `organization.companyId` (the system is single-organization), `status` also has `invited` (the
> default), and `ix_companyId_branchId_status` does not exist. Read the model under `apps/api/src`
> until this block is rewritten.

```jsonc
{ "email": "unique", "phone": "…", "passwordHash": "argon2id",
  "profile": { "firstName": {"ar":"…","en":"…"}, "lastName": {…}, "avatarFileId": null },
  "locale": "ar", "status": "active|suspended|archived",
  "preferences": { "navLayout": "launchpad|rail", "theme": "light|dark|system",
                   "digits": "latn|arab" },   // «الأرقام» is `digits`. Each absent value reads
                                              // its default (launchpad, system, latn); no index,
                                              // no migration
  "organization": { "companyId": "…", "branchId": "…", "departmentId": "…",
                    "sectionId": "…", "jobTitleId": "…" },
  "security": { "passwordChangedAt": "…", "failedLogins": 0, "lockedUntil": null,
                "permissionVersion": 7 } }
```
Indexes: `ux_email`, `ix_companyId_branchId_status`.

**`security.totp` — two-step sign-in, the secret sealed at rest (DB-4).** `setTotp`, `resetTotp`
and `setTotpRequired(true)` each replace the whole subdocument, so a write that carries no ref (the
release before this one's) leaves none behind. `setTotpRequired(false)` sets only `required`, and a
used backup code only `$pull`s its hash: neither touches either copy of the secret.

```jsonc
"security": { "totp": {
  "enabled": true,
  "secret": "…",          // LEGACY plaintext, DB-4 step 1 of 2 only: written beside secretRef for
                          // one release so a rollback signs everybody in. Step 2 removes the path
                          // ($unset — never null on an enabled account, which the release before
                          // reads as "TOTP is off")
  "secretRef": { "provider": "platformCrypto", "keyId": "…", "ref": { … } },
                          // the secret sealed under `users:<id>:security.totp.secret`; null when
                          // TOTP is off; absent on an account last written before it existed
  "backupCodeHashes": ["…"],   // SHA-256
  "required": false } }
```

- `ix_totp_secret_key` on `security.totp.secretRef.keyId`, partial on `sealedTotpFilter()`
  (`{ 'security.totp.secretRef': { $type: 'object' } }`, `user.model.ts`). The nightly re-wrap
  `platform.users.rotateTotpSecretKeys` (02:55, deleted accounts included) reads "every sealed
  secret not on the current key" through it. Built by the pre-deploy index sync in `apply` mode
  (§1.3).
- The api seals every plaintext-only secret at each boot (`sealLegacyTotpSecrets`), keeping the
  plaintext, with a compare-and-set on "still a plaintext, still no ref" and `timestamps: false`.
  No plaintext is ever in a filter: the slow-query log and the profiler record filter values.
- The enrolment's pending secret lives in Redis (`totp:pending:<id>`, ten minutes), sealed under
  `users:<id>:security.totp.pending`.
- `secrets-at-rest.cli.ts` counts the states from the raw collection (`plaintextOnly`,
  `sealedOnly`, `both`, `bothMismatch`, `unopenable`, `enabledWithoutSecret`, `byKeyId`); counts
  and ObjectIds only ([deployment guide](../09-guides/railway-deployment.md) §4d).

### sessions  *(auth)*

```jsonc
{ "userId": "…", "family": "uuid",                       // rotation family (ADR-006)
  "currentTokenHash": "…",                               // unique; hashed refresh token
  "usedTokenHashes": ["…"],                              // bounded; the last is the previous token, still
                                                         // good; a replay of an older one revokes the family
  "rotatedAt": "…",           // when the current token was issued; exchanged at most once a minute
  "reuseReportedAt": "…",     // optional: a replay was reported after something else closed the session
  "device": { "userAgent": "…", "ip": "…" },
  "method": "password | passkey | portalChallenge",      // how it was opened (ADR-035)
  "createdAt": "…",
  "lastUsedAt": "…",          // the inactivity clock: moved only by a renewal a PERSON made (ADR-039)
  "idleMinutesTold": 30,      // the window this session's screen was last told (ADR-039)
  "expiresAt": "TTL index", "revokedAt": null, "revokedReason": null }
```
Indexes: `ux_currentTokenHash`, `ix_usedTokenHashes`, `ix_userId`, `ttl_expiresAt`.

A renewal is judged by the longer of `idleMinutesTold` and the current `auth.session.idleMinutes`.
A renewal by a person moves `lastUsedAt` and writes the current value back. A renewal sent with
`presence: false` (a request whose access token expired, not a person) rotates the token, leaves
`lastUsedAt` alone and keeps the window it was judged by.

Also `ix_live_lastUsedAt` — `{ lastUsedAt: -1 }`, partial on `revokedAt: null` — for the active users
page. It lists every session a renewal would still accept: `lastUsedAt` inside the longer of the
current window and `idleMinutesTold`.

### offline_grants  *(auth, ADR-043)*

One row per phone that holds a locked copy of its person's own data
([offline-mode design](../12-planning/offline-mode-design.md) §3.11). It is a record, not a
credential: nothing here signs anyone in or opens a session. A security collection like `sessions`
and `passkey_credentials`: strict, no base fields, no version key.

```jsonc
{ "userId": "…", "employeeId": "…",                     // the owner; only an employee's account
  "sessionId": "…",                                      // the session that last issued or renewed it
  "deviceLabel": "…", "userAgent": "…", "ip": "…",      // at issue, for the Security list
  "checkSecretHash": "hex",                              // SHA-256 of the 32-byte check secret, never the secret
  "unlockMethod": "passkey | pin",
  "boundCredentialId": "…",                              // the WebAuthn credential id (not the passkey's _id); null for a PIN
  "permissionVersion": 7,                                // the person's at the last renew
  "createdAt": "…",                                      // when the issuing request began
  "lastContactAt": "…",                                  // the last AUTHENTICATED contact; the anonymous check never moves it
  "expiresAt": "…",                                      // lastContactAt + 72 h (OFFLINE_MAX_HOURS), by the server's clock
  "revokedAt": null, "revokedReason": null, "revokedBy": null,  // outlive the session row; never cleared
  "purgeAt": "TTL index" }                               // expiresAt + 30 days, or revokedAt + 30 days
```
Indexes: `ix_userId_revokedAt` (the cap of three, the person's list, the account hooks),
`ix_sessionId` (the Security page's session close), `ix_boundCredentialId` (partial on strings: a
passkey's removal), `ttl_purgeAt`. `autoIndex` is off in production and the index sync only reports,
so `offlineGrantIndexesReady()` builds them all, once per process, before the first issue.

At most three unrevoked, unexpired grants per account, a session's counted once: issuing a fourth,
or renewing an expired one while three others are active, revokes the one with the oldest
`lastContactAt` as `replaced`. A session keeps one grant (one session, one phone): an issue first
revokes its session's others as `replaced`, all but the one whose request began last, which is why
`createdAt` is the time the request began. HR's
permanent delete and the workforce reset delete a person's grants (`purge` in
`workforce-reset/targets.ts`, by `employeeId`). Every
write that keeps a grant alive is conditional on `revokedAt: null`, so a revoked grant is never
revived and the first revocation's reason stays. Which decisions revoke a grant, with which reason:
[account lifecycle](../02-architecture/account-lifecycle.md). Issues and revocations are audited
(`offlineGrantIssued`, `offlineGrantRevoked`); renewals are not, `lastContactAt` being their record.

### user_activity_days  *(presence)*
```jsonc
// One person, one Cairo day. A heartbeat (at most once a minute, only while somebody is using
// the page) adds the minute of the day it landed in; the minutes are a SET ($addToSet), so two
// tabs or two devices never count the same minute twice. Time on the system = minutes.length.
{ "userId": "…", "day": "2026-11-03",
  "minutes": [480, 481, 482],              // 0‥1439, minute of the Cairo day
  "firstAt": "…", "lastAt": "…",           // first and last heartbeat ($min / $max)
  "expiresAt": "TTL index" }               // end of the Cairo day + PRESENCE_RETENTION_DAYS (90)
```
Indexes: `ux_userId_day` (the upsert key), `ix_day_lastAt`, `ttl_expiresAt`. Not audited and not
a session: a heartbeat never touches `sessions.lastUsedAt`, so the idle sign-out is unaffected.

### platform_messaging_config  *(messaging — «الرسائل التلقائية»)*
```jsonc
// ONE document (key 'default'): how the automatic text messages travel — login details and setup
// links, recruitment portal invitations, portal sign-in codes. No document = WhatsApp, as before.
{ "key": "default", "channel": "sms|whatsapp|both",
  "sms": { "enabled": false, "provider": "etisalat",
           "templateId": "12345",                       // Etisalat's API template ({Body})
           "tokenRef": { "provider": "platformCrypto", "keyId": "…", "ref": "opaque" },
           "tokenUpdatedAt": "…",                       // shown as «مضبوط منذ …»
           "lastTest": { "at": "…", "ok": false, "detail": "sms endpoint not configured" } } }
```
Index: `ux_messaging_config_key` (partial, `isDeleted: false`). `tokenRef` is the secret store's
sealed ref bound to the document (`platform_messaging_config:<id>:smsToken`): never returned,
logged or audited, re-wrapped nightly by `platform.messaging.rotateSmsTokenKey`. `lastTest` is
written outside the versioned path, so a test never makes the next save stale.

### software_stack_checks  *(software stack — /system/stack)*
```jsonc
// One run of the software check behind «البرمجيات والإصدارات»: the RAW facts the worker gathered
// from the npm registry, PyPI and endoflife.date — never a verdict. The page computes its statuses
// when it is read, from the newest run, the manifest bundled with the build and live probes
// (docs/12-planning/system-stack-page.md §1d, §2). System-written; never edited or soft-deleted,
// so no base fields.
{ "startedAt": "…", "finishedAt": "…",
  "requestedBy": "userId|null",            // «فحص الآن»; null: the nightly run, or after a deploy
  "manifestHash": "8207f8f123fbd3e7",      // the manifest this run checked ("versions changed")
  "worker": { "node": "22.…", "chromium": "…|null", "chromiumConfigured": true,
              "clamav": "…|null", "clamavConfigured": false },
  "sources": { "npmRegistry|npmAdvisories|pypi|endoflife":
               { "asked": 0, "answered": 0, "failed": 0, "lastError": "timeout|…|null" } },
  "latest": [{ "ecosystem": "npm|pypi", "name": "express", "version": "5.3.0|null",
               "latestDeprecated": false, "installedVersion": "4.22.3",
               "installedDeprecated": false, "yanked": false, "error": null }],
  "advisories": [{ "ecosystem": "npm|pypi", "package": "…", "version": "…",   // matching only
                   "id": "GHSA-…", "aliases": [], "title": "≤ 300 chars",
                   "severity": "critical|high|unrated|moderate|low",
                   "url": "https, advisory hosts only|null", "range": "≤ 300 chars|null",
                   "fixedIn": [] }],          // ≤ 20 aliases and fixed versions; ≤ 50 a package,
                                              // ≤ 1,000 a run (worst first)
  "checked": ["npm:express@4.22.3", "pypi:Pillow@11.1.0"],  // pairs an advisory source answered
  "eol": [{ "product": "nodejs", "error": null,
            "releases": [{ "cycle": "22", "eolFrom": "2027-04-30", "isEol": false,
                           "isLts": true, "latest": "22.…" }] }],   // ≤ 200 lines a product
  "expiresAt": "TTL index" }               // finishedAt + SOFTWARE_STACK_HISTORY_DAYS (90)
```
Indexes: `ix_finishedAt` (`{ finishedAt: -1 }`, the page reads the newest) and `ttl_expiresAt` (90
days). About 60 KB a run, so about 5 MB at the limit; the caps on every list keep one run under a
few MB whatever a source sends, far from the 16 MB document limit. Not audited (a «فحص الآن» request
is, on `platform.softwareStack`). While production index sync is in `report` mode neither index
exists: nothing expires (about 60 KB a day) and the newest-first read scans a few hundred documents,
which is harmless until `INDEX_SYNC_MODE=apply` builds them.

### permissions / roles / role_assignments  *(rbac)*
```jsonc
// permissions — synced from code at boot; read-only at runtime
{ "key": "applicant.create", "resource": "applicant", "action": "create",
  "moduleId": "hr", "name": {"ar":"…","en":"…"} }

// roles — admin-managed data
{ "name": {"ar":"…","en":"…"}, "companyId": null /* null = system role */,
  "isSystem": false, "permissionKeys": ["applicant.view", "applicant.create"] }

// role_assignments
{ "userId": "…", "roleId": "…", "scope": "own|branch|company|all",
  "scopeRef": { "companyId": "…", "branchId": "…" } }
```

### companies / branches / departments / sections / job_titles  *(organization)*
```jsonc
// shared shape; hierarchy via parent + materialized path
{ "code": "BR-0007",                       // sequence-generated
  "name": {"ar":"…","en":"…"}, "status": "active",
  "parentId": "…", "path": "comp1/br7",    // fast subtree queries
  /* branches add: */ "companyId": "…", "address": {…}, "geo": {…},
  "isHeadOffice": false }                  // true on one branch: it has an org chart of its own (org-chart §12)
```

### department_catalog / section_catalog  *(organization-wide, ADR-031)*
```jsonc
// The department the COMPANY has, named once. A row in `departments` declares that a branch has it.
{ "code": "DEP-0001",                      // unique among the living (ux_code)
  "name": {"ar":"…","en":"…"}, "description": {"ar":"…","en":"…"}|null,
  "status": "active|inactive" }

// A section entry belongs to a department ENTRY, never to one branch's copy of a department.
{ "…": "as above", "departmentCatalogId": "…" }
```
No `branchId`, no `managerId`, no `path` — a catalog entry is not a place anybody works.
Indexes: `ux_code` (partial on `isDeleted:false`), `ix_status`, and on sections
`ix_departmentCatalogId_status`.

`departments` and `sections` each carry a **nullable** `catalogId` naming their entry, with
`ux_branch_catalog` `{branchId, catalogId}` / `ux_department_catalog` `{departmentId, catalogId}` —
unique, and partial on `{isDeleted:false, catalogId:{$type:"objectId"}}` so that rows naming no entry
are outside the constraint. `departments._id` remains the department data scope; nothing moves.
Existing data is linked by `npm run migrate:org-catalog` (dry run by default), never at boot.
Since P-ORG-3 ([ADR-038](../03-decisions/ADR-038-job-titles-placed-in-the-structure.md)) a row
created through the department or section service without a `catalogId` is linked when created: to the
one active entry its name folds to, or to a new entry for a new name. It stays unlinked when that is
ambiguous, when an unlinked row of that name already exists, or when the step fails. Existing rows are
never linked by any write except the operator command.

### job_title_places  *(organization-wide, ADR-038)*
```jsonc
// A job title's place in the company structure. Descriptive: no headcount, no seat.
{ "jobTitleId": "…", "structure": "headOffice|branches", // whose chart it is in (org-chart §12)
  "departmentCatalogId": "…",
  "sectionCatalogId": "…" | null,         // null = directly under the department
  "position": 0 | null }                  // where it stands in its column; null until ordered (org-chart §5.7)
```
Indexes: `ux_jobTitleId_departmentCatalogId_sectionCatalogId_structure` (unique, partial on `isDeleted:false`),
`ix_departmentCatalogId`, `ix_sectionCatalogId` — built at boot (`migrateJobPlaceIndexes`).

### job_title_place_fills  *(organization-wide, ADR-038)*
```jsonc
// One row per company department filled once from where its holders sit.
{ "departmentCatalogId": "…", "at": "<Date>", "placed": 0 }
```
Index: `ux_departmentCatalogId` (unique) — the fill's race guard, built at boot.

### job_title_place_locks  *(organization-wide, ADR-047)*
```jsonc
// Two documents. "places": written by every change of a place or a line, so that two at once conflict.
// "divided": the places were divided between the head office and the branches, once (org-chart §12.4).
{ "_id": "places|divided", "writes": 12 }
```

### settings_values
```jsonc
{ "key": "auth.passwordPolicy.minLength", "scope": "system|company|branch|user",
  "scopeRef": "ObjectId|null", "value": "mixed (Zod-validated against declared type)" }
```
Unique: `ux_key_scope_scopeRef`.

### files / file_groups / file_categories
```jsonc
// files — metadata only (ADR-010)
{ "groupId": "…", "fileVersion": 3, "isLatest": true,
  "originalName": "id-front.jpg", "storedName": "3-<uuid>.jpg",
  "displayName": "National ID — front", "description": "…",
  "categoryId": "…", "tags": ["…"], "mime": "image/jpeg", "extension": ".jpg",
  "size": 482113, "checksum": "sha256:…",
  "visibility": "private|public", "status": "active|archived",
  "storage": { "driver": "local|railway|s3|minio|azure", "key": "files/<groupId>/…" },
  "entityRef": { "moduleId": "hr", "entityType": "applicant", "entityId": "…" },
  "uploadedBy": "…", "uploadedAt": "…",
  "scanStatus": "unscanned|pending|clean|blocked" }
```
Indexes: `ix_entityRef`, `ix_groupId_version`, `ix_checksum`.

### audit_logs *(append-only)* / activity_logs
```jsonc
// audit_logs
{ "entityRef": { "moduleId": "hr", "entityType": "applicant", "entityId": "…" },
  "action": "create|update|delete|transition|approve|login|…",
  "changes": [ { "field": "status", "old": "screening", "new": "interview" } ],
  "actor": { "userId": "…", "ip": "…", "userAgent": "…" },
  "requestId": "…", "at": "Date" }

// activity_logs — human timeline entries
{ "entityRef": {…}, "messageKey": "hr.applicants.activity.interviewScheduled",
  "params": { "interviewer": "…" }, "actorId": "…", "at": "Date" }
```
Indexes: `ix_entityRef_at`, `ix_actor_at`, `ix_moduleId_at`, `ix_action_at` `{action:1, at:-1}`
(the hourly security-signal detectors' `{action, at ≥ window}`) and `ix_at` `{at:-1}` (the audit
list's default order). Production runs with autoIndex off, so `ix_action_at` and `ix_at` are built
at boot by `platform/audit/audit-indexes.ts` when missing. An unfiltered audit or activity list
takes its total from the collection's metadata count (`estimatedDocumentCount`), not a scan. Rows
of one batch write (`auditService.recordMany`) carry instants a millisecond apart, so a list sorted
on `at` has one order for them. The audit collection uses a restricted DB role (insert-only).

### workflow_definitions / workflow_instances / workflow_transitions

> **Out of date (drift check, 2026-11-05).** The workflow, approval and sequence sections below
> describe the Milestone-1 plan: the ADR-011 workflow collections were never built, approvals are
> one `approval_workflows` collection, and counters are per module (`hr_sequences`,
> `it_sequences`). Read the models under `apps/api/src` until this section is rewritten; a
> `drift-check` run on this page lists the differences. The outbox section is current (2026-12).

```jsonc
// workflow_definitions — versioned (ADR-011)
{ "key": "hr.recruitment", "version": 3, "isActive": true,
  "entityType": "applicant", "moduleId": "hr",
  "states": [ { "key": "screening", "name": {…}, "sla": { "hours": 48, "escalateTo": "…" } } ],
  "transitions": [ { "from": "screening", "to": "interview",
                     "permission": "applicant.edit",
                     "guards": [ { "field": "screeningScore", "op": "gte", "value": 60 } ],
                     "approvalChainKey": null,
                     "actions": [ { "type": "notify", "template": "…" } ] } ] }

// workflow_instances
{ "definitionKey": "hr.recruitment", "definitionVersion": 3,
  "entityRef": {…}, "currentState": "interview", "startedAt": "…", "closedAt": null }

// workflow_transitions — the status history
{ "instanceId": "…", "from": "screening", "to": "interview",
  "actorId": "…", "comment": "…", "approvalRequestId": null, "at": "Date" }
```

### approval_chains / approval_requests / approval_decisions

> **Not built.** Approvals are one collection, `approval_workflows` (one chain per request type and
> place), and the engine stores no request and no decision: each host stores its own trail.
> See [ADR-041](../03-decisions/ADR-041-money-approvals-on-the-platform-engine.md).

```jsonc
{ // approval_chains — definition
  "key": "hr.offer-approval", "steps": [
    { "order": 1, "approverType": "jobTitle|role|orgManager|user", "approverRef": "…",
      "quorum": "all|any", "escalation": { "afterHours": 24, "to": "…" } } ] }
{ // approval_requests — one running chain
  "chainKey": "…", "entityRef": {…}, "status": "pending|approved|rejected|cancelled",
  "currentStep": 1, "requestedBy": "…" }
{ // approval_decisions
  "requestId": "…", "step": 1, "approverId": "…",
  "decision": "approved|rejected|returned", "comment": "…",
  "delegatedFrom": null, "at": "Date" }
```

### sequence_counters
```jsonc
{ "key": "hr.applicant", "scopeRef": "companyId|null", "period": "2026",
  "value": 1234 }   // findOneAndUpdate $inc — atomic
```
Unique: `ux_key_scopeRef_period`.

### outbox / processed_events  *(kernel, ADR-008)*
```jsonc
// outbox: one row per reliable event, written inside the emitter's transaction
{ "eventId": "uuid", "eventName": "hr.applicant.hired", "schemaVersion": 1,
  "payload": {…}, "actorId": "…|null", "requestId": "…|null", "occurredAt": "Date",
  "status": "pending|dispatched|failed",   // `failed` is declared and never set
  "attempts": 0 }
// processed_events: one row per (event, handler) a consumer has run
{ "_id": "<eventId>:<handlerId>", "at": "Date" }
```
Indexes (`platform/kernel/outbox.model.ts`):
- `outbox`: `eventId_1` (unique); `ix_status_occurredAt` (the relay: the oldest 100 `pending` rows,
  every minute and after each reliable emit); `ttl_dispatched_occurredAt` (`{ occurredAt: 1 }`,
  TTL 30 days, partial on `status: 'dispatched'`).
- `processed_events`: `at_1` (TTL, 30 days).

**Retention: 30 days** (`DELIVERED_EVENT_RETENTION_SECONDS`; owner, 2026-12-15). A dispatched row is
deleted 30 days after its event (`occurredAt`); a `pending` or `failed` row is never deleted, since
the partial index does not hold it. That is the same 30 days `processed_events` keeps, counted
there from when the handler ran (`at`). Nothing reads a dispatched row: the relay reads only
`pending` ones, and consumers reconcile from the records, not by replaying events. The pre-deploy
index sync builds both TTLs. Just before it builds `ttl_dispatched_occurredAt` it counts
`wouldRemoveNow`, the dispatched rows past 30 days that the first pass deletes, and it logs that
count on the `index sync: built` line when the run ends, after the build. To know the number
before any row goes, read it from a `report` run's `would build` line, or count it by hand
before the deploy. A rollback keeps the index, and it keeps deleting until it is dropped by hand.

*(notifications, translations, integration connectors, dashboards follow the same conventions —
full field lists are specified at implementation-PR time per service.)*

## 3. Recruitment — key schemas

> **Out of date (drift check, 2026-11-05).** This section is the Milestone-1 sketch of
> Recruitment: the applicant schema, the supporting collections' names and shapes, and the
> timeline (now the persisted `hr_recruitment_timeline`) no longer match the code. Read the models
> under `apps/api/src` until this section is rewritten; a `drift-check` run on this page lists the
> differences.


### hr_applicants
```jsonc
{ "code": "APP-2026-000123",                    // sequences service
  "companyId": "…", "branchId": "…",
  "person": {
    "fullName": { "ar": "…", "en": "…" },
    "nationalId": "29001010100001",             // validated: 14 digits + structure
    "birthDate": "…", "gender": "…", "address": {…}, "phone": "…", "email": "…" },
  "nationalIdOcr": {                             // provenance of OCR-prefilled data (ADR-014)
    "jobId": "…", "provider": "…", "confidence": { "fullName": 0.97, "nationalId": 0.99 },
    "confirmedBy": "…", "confirmedAt": "…" },
  "position": { "jobTitleId": "…", "departmentId": "…" },
  "sourceId": "…",                               // → hr_recruitment_sources
  "resumeFileGroupId": "…",                      // files service
  "workflow": { "instanceId": "…", "currentState": "screening" },  // denormalized read model
  "tags": ["…"], "isDeleted": false, /* + standard fields */ }
```
Indexes: `ux_code`, `ux_nationalId_companyId` (partial), `ix_companyId_state`,
text index on names + code.

### Supporting collections
| Collection | Purpose |
|---|---|
| `hr_recruitment_sources` | Catalog: referral, job board, walk-in… (localized names) |
| `hr_applicant_notes` | Free-form notes: `{ applicantId, body, authorId, at }` |
| `hr_applicant_activities` | Scheduled activities: calls, reminders `{ applicantId, type, dueAt, status, assigneeId }` |
| `hr_screenings` | Screening form instances: `{ applicantId, formVersion, answers, score, decision }` |
| `hr_interviews` | `{ applicantId, round, panel: [userId], scheduledAt, location, evaluations: [{ interviewerId, scores, comment }], result }` |
| `hr_offers` | `{ applicantId, terms: { salary, grade, startDate }, approvalRequestId, status, sentAt, respondedAt }` |
| `hr_hirings` | `{ applicantId, offerId, checklist: [{ documentTypeId, required, fileId, status }], completedAt }` |
| `hr_document_types` | Required-document catalog for hiring checklists |
| `hr_employee_files` | Electronic employee file: consolidated refs to person data + all documents, handed to the future `employees` sub-module |

**Timeline** is a *view*, not a collection: merged from `activity_logs`,
`workflow_transitions`, `hr_applicant_notes`, and file uploads for the applicant's `entityRef`,
sorted by time.

## 3A. Attendance — the phone check-in (D13)

The employee checks in and out from their own phone, inside an area HR draws, beside the
fingerprint device ([attendance design §18](../12-planning/attendance-module-design.md)). Three
collections and four optional fields on the punch. All four unique rules below are the
database's to keep, so they are built before the first write that relies on them
(`mobileAttendanceIndexesReady()`, `apps/api/src/modules/hr/attendance/mobile/mobile-indexes.ts`):
`autoIndex` is off in production.

### hr_attendance_areas  *(organization-wide, soft delete)*
```jsonc
{ "name": "المقر الرئيسي", "shape": "polygon|circle",
  "points": [{ "lat": 30.0444, "lng": 31.2357 }],   // polygon: an open ring, 6 decimals; else []
  "center": { "lat": 30.0444, "lng": 31.2357 },     // circle; null for a polygon
  "radiusMeters": 120,                              // circle, 20–2,000; null for a polygon
  "isActive": true, "note": null, /* + standard fields */ }
```
No branch: any employee may punch inside any active area. An outline is held to the ATM zones'
`zoneGeometryIssues` (no crossing side, no doubled point, at least 100 m²). Indexes:
`ix_live_active_name` `{isDeleted, isActive, name}`.

### hr_attendance_mobile_devices  *(the phone a person punches from)*
```jsonc
{ "employeeId": "…", "userId": "…", "employeeBranchId": "…",  // the reader's axis
  "status": "active|revoked",                    // active the moment the employee registers it
  "keyId": "…", "publicKey": { "kty": "EC", "crv": "P-256", "x": "…", "y": "…" },  // one browser's
  "credentialId": "base64url", "credentialPublicKey": "base64url COSE", "counter": 0,  // the phone's
  "transports": ["internal"], "label": "Samsung SM-A546E · Chrome 131",
  "platform": "android|ios|other", "registeredAt": "…", "lastPunchAt": null,
  "revokedAt": null, "revokedBy": null, "reason": null, /* + standard fields */ }
```
No approval step: HR's one action is to remove a phone (`revoked`, with a reason), after which
the employee registers the next one. `keyId`, `publicKey` and `label` are replaced, on the same
document, when the registered phone confirms itself in another browser with `credentialId`
(attendance design §18). Indexes: `ux_active_employee` `{employeeId}` unique,
partial on `status: 'active'` (one active phone a person); `ux_active_keyId` `{keyId}` unique,
partial on `status: 'active'` (one person a phone: the key is the phone's, so a phone registered
to somebody else is refused, and free again once HR removes that registration);
`ux_credentialId` unique; `ix_employee_registeredAt`; `ix_employeeBranch_status_registeredAt`;
`ix_status_registeredAt`.

### hr_attendance_punch_attempts  *(append-only, TTL)*
```jsonc
{ "employeeId": "…", "userId": "…", "employeeBranchId": "…",
  "at": "Date",                                  // the server's time
  "kind": "in|out",
  "reason": "outsideAreas",                      // a MobilePunchRefusal (contracts)
  "position": { "lat": 30.05, "lng": 31.24, "accuracyMeters": 12, "fixedAt": "…" },  // or null
  "nearestArea": { "id": "…", "name": "…", "distanceMeters": 340 },               // or null
  "deviceId": null, "deviceLabel": null, "keyId": null, "ip": "…", "userAgent": "…" }
```
Every refused phone punch, kept for HR's review — never in `hr_attendance_punches`, which the
engine reads as evidence of presence. Nothing updates a row; the TTL is the only removal.
`deviceId` / `deviceLabel` name the person's registered phone only when the attempt came from it —
it named that phone's key and was not refused as another phone (`deviceMismatch`); otherwise both
are null and the `keyId`, `ip` and `userAgent` it sent are the evidence. Indexes: `ttl_at` `{at}` expiring after `PUNCH_ATTEMPT_RETENTION_DAYS` (365);
`ix_employeeBranch_at`; `ix_employee_at`; `ix_reason_at`.

### hr_attendance_punches — the phone's evidence
A phone punch (`source: 'mobile'`) adds four optional fields:
`workDate` (the D3 work date it was written for; the engine counts the punch on that date and no
other, `attributePunches`), `areaId`, `mobileDeviceId`, and
`geo { lat, lng, accuracyMeters, fixedAt }`. An approved correction's two punches
(`source: 'regularization'`) carry `workDate` too, since 23 December 2026, read the same way. Indexes: `ux_mobile_employee_workDate_direction`
`{employeeId, workDate, direction}` unique, partial on `{source: 'mobile', supersededBy: null}`
(one phone check-in and one check-out a work date, counted or not — a repeat is answered
`alreadyRecorded`; a punch the engine would fold into the last scan it keeps, or one from a card
out of date, is never written, so it cannot take the slot);
`ix_mobile_area_at` `{areaId, at}`, partial on `source: 'mobile'` (the areas page's 30-day count).

## 3B. Attendance — the regularization's client request id (offline mode, S4)

### hr_attendance_regularizations › `clientRequestId`
```jsonc
{ "clientRequestId": "6f1c2a4e-8b3d-4c5e-9f60-718293a4b5c6" }  // the form's UUID; null when none
```
A self-service filing may carry the id its form made, so a send repeated with it — a lost reply, or
the phone's send queue sending again — is answered with the request it filed, never a second one
([attendance design §7](../12-planning/attendance-module-design.md),
[offline-mode design §3.11](../12-planning/offline-mode-design.md)). The same filer is answered 200
with the request, whatever was decided since; anyone else 409
`ATTENDANCE_REGULARIZATION_REQUEST_REUSED`. Null on a filing without one: HR's direct edit (the
contract refuses an id with `employeeId`) and every self-service filing sent without one. Rows
written before the field existed do not carry it at all, and read as null. **No migration and no
backfill.** Index: `ux_clientRequestId` `{clientRequestId}` unique, partial on
`{clientRequestId: {$type: 'string'}}`, so the rows with none are outside the rule. The service
reads an id with `{clientRequestId: {$eq: <id>, $type: 'string'}}` (`byClientRequestId`), which
MongoDB matches to the partial index; a bare equality would not imply its filter and would scan
the collection. `autoIndex` is
off in production and the index sync only reports, so `regularizationIndexesReady()`
(`regularization.model.ts`) builds this ONE index by name (`buildDeclaredIndex`,
`apps/api/src/shared/base/index-plan.ts`) before the first filing that carries an id, once per
process; `ix_employee_workDate` and `ix_status` stay the index sync's to report.

## 3C. Attendance — the enrolment map's indexes

### hr_attendance_enrollments

Indexes:
- `ux_device_enrollment` `{deviceId, enrollmentNo}`, unique and partial on `{isDeleted: false}`:
  one live answer per id per device, and the import's lookup (`findByEnrollmentSystem`).
- `ix_device_list` `{deviceId, enrollmentNo, _id}`, partial on `{isDeleted: false}`:
  `GET /hr/attendance/enrollments?deviceId=…`, a page in enrolment-number order without sorting
  the device's rows in memory (Atlas Performance Advisor, 2026-12-14).
- `ix_branch_enrollment` `{employeeBranchId, enrollmentNo}`: a branch reader's list.
- `ix_employee` `{employeeId}`.

`ix_device_list` is partial on purpose. The IT leavers check reads a device's enrolments in every
state, soft-deleted ones included, and keeps the last row per id (`leavers.service.ts`), relying
on the order the collection gives it. Partial, `ix_device_list` cannot serve that read, which stays
a collection scan in insertion order. A non-partial index with `isDeleted` before `enrollmentNo`
(`{deviceId, isDeleted, enrollmentNo, _id}`, the other shape that serves the list) would return a
device's live rows first and the unmapped ones last, and so name the person an id was taken from
rather than the one it is mapped to now; `tests/integration/it-fingerprint-leavers.spec.ts` guards
the result.

### it_fp_removals — people taken off a fingerprint machine

One document per removal, kept as history; the rules are in
[IT — Taking leavers off the fingerprint machines](../12-planning/it-fingerprint-removals.md).

- `ux_open_removal` `{machineKey, userId}`, unique while the removal is open: a finished one never
  refuses the next.
- `ix_machine_queue` `{machineKey, status, queuedAt, _id}`: who is next on a machine.
- `ix_person_newest` `{machineKey, userId, createdAt: -1}`: one person's removals on a machine.
- `ix_machine_finished` `{machineKey, finishedAt: -1}`: a machine's progress and its time left.
- `ix_updated` `{updatedAt}`: what changed since the page last asked.

## 4. Employee management — key schemas

### hr_employees — the list indexes

`ix_list_status_hired` `{isDeleted, status, hiredAt: -1, _id: -1}`: «الموظفين» as it opens (the
employed, newest hire first) and its total (2026-12-13). `ix_list_branch_created`
`{isDeleted, branchId, createdAt: -1, _id: -1}`: `GET /hr/employees` with no `sortBy`
(«التعيينات» and the employee pickers) for a reader scoped to a branch or a reach of branches. A
page is read in order, and a total with no other filter is counted from the keys (Atlas
Performance Advisor, 2026-12-14). An organization-wide reader of that list is still sorted in
memory.

The daily sheet's register (`listAllForSheet`) asks the database for no order and no collation,
so `ix_list_status_hired` (all branches), `ix_branchId_status` (a branch) or `ix_sectionId_status`
(a section) answers it and reads only the employed. The api then puts the rows in code order
itself, numbers compared as numbers (`Intl.Collator` with `numeric`, the ICU rule the `en` /
`numericOrdering` collation applied), so the sheet is ordered exactly as before. No collation
index was added.

### hr_employees › `operatingBranchId`  *(فرع التشغيل — where the person works)*
```jsonc
{ "branchId": "…",                       // فرع التعيين — the code, contract, pay and data scope
  "operatingBranchId": "…",              // → branches; the branch in force TODAY; equals branchId
                                         //   unless HR seconded the person («تغيير فرع التشغيل»)
  "operatingBranchMoves": [              // one entry per change, appended; the reader sorts by date
    { "from": "…", "to": "…", "effectiveDate": "…" } ] }   // the Cairo business date, UTC midnight
```
The branch on a given day is `departmentAt` applied to the moves (`hr/shared/operating-branch.ts`).
Written by the action, a transfer or rehire, and a roster import that changes `branchId`; each
emits `hr.employee.operatingBranchChanged` on the reliable tier. Index `ix_operatingBranchId_status`
`{operatingBranchId, status}` serves the employees list's «فرع التشغيل» filter. **Boot backfill**
(`migrateOperatingBranch`, idempotent, only rows without the field): `operatingBranchId = branchId`,
the moves rebuilt from the applied actions' `branchId` changes and closed at today's `branchId`
when the last one ends elsewhere. Design: `docs/12-planning/operating-branch-design.md` §4.

### hr_employees › `idCard`  *(the company ID card, كارنيه الشركة)*
```jsonc
{ "idCard": {                            // absent until the first print — every counter reads 0
    "printCount": 3,                     // prints: reprints, a jammed printer and second tries too
    "firstPrintedAt": "…", "lastPrintedAt": "…", "lastPrintedBy": "…",   // → users, null for a job
    "awaitingHandover": true,            // a printed card is waiting to be handed over
    "receiptPrintedAt": "…",             // إقرار الاستلام printed; cleared by the handover
    "receivedCount": 1,                  // CARDS RECEIVED — moved by the handover alone
    "firstReceivedAt": "…", "lastReceivedAt": "…", "lastReceivedBy": "…" } }
```
Indexes: `ix_idCard_receivedCount` on `hr_employees` — the «الكارنيه» filters and the «الأكثر
استلامًا أولًا» sort. **No migration and no backfill:** the sub-document is absent on everyone hired
before it existed, and reads as never received.

**Printing is not receiving.** `printCount` moves on every print; `receivedCount` moves only when
HR confirms the employee signed the receipt and took the card. That confirm is one conditional
`findOneAndUpdate` requiring `awaitingHandover`, so a double click, or two HR users at once, count
one card between them and the loser is a 409.

### hr_employee_id_card_prints
```jsonc
{ "employeeId": "…",                     // → hr_employees
  "printNumber": 2,                      // 1 for this person's first card, 2 for the second…
  "printedAt": "…", "printedBy": "…",    // → users; null for a system job
  "withPhoto": true,                     // whether the card went out with a photo or an empty frame
  "receivedNumber": 1,                   // set by the handover: its number among cards RECEIVED
  "receivedAt": "…", "receivedBy": "…" } // null until that card is handed over
```
Indexes: `ix_employee_printedAt`. No `versionKey`, and no standard soft-delete: a row is written
once per print and touched again only by the handover that marks it received. The profile's
«الكارنيه» tab is its only reader; the counters the list needs live on the employee above.

### hr_id_card_settings
```jsonc
{ "key": "default",                      // one row for the company; absent until the first save
  "signerName": "…", "signerTitle": "…", // printed under the signature; '' prints nothing
  "signatureFileId": "…",                // → a private Files entity (`idCardSignature`), or null
  "signatureUploadedAt": "…" }           // null while no signature is on file
```
Indexes: `ux_id_card_settings_key` (unique, partial on `isDeleted: false`), built before the first
write. «إعدادات الكارنيه» on the card's panel edits it (`/api/v1/hr/id-card/settings`,
`/signature`): reading takes `employee.editPersonal` at any scope, changing it that grant
company-wide, and a stale save is a 409. The card's public artwork is unsigned; the signature's
bytes are served `private, no-store` only to a print-grant holder, audited as a `download`, and
drawn onto the card in that session. No signature on file means the card prints unsigned. The
signer the cards printed until 2026-12 was copied in once by a one-off step of that month's deploy
(`hr_go_live_runs`, counts only), never over a value HR had set; the step was removed once
production had run it.

### hr_inquiry_notes  *(«استعلام عن أشخاص» — what a reader wrote about a person)*
```jsonc
{ "applicantId": "…",                    // exactly ONE of the three: the record it was written from
  "employeeId": null, "pastApplicationId": null,
  "text": "…",                           // up to 2000 characters
  "editedAt": null }                     // when its writer last changed the text; + base fields
```
Indexes: `ix_applicantId`, `ix_employeeId`, `ix_pastApplicationId`. `createdBy` is the writer, and the
only one who changes or deletes it (soft delete); their name is read from the directory. A note shows
on every record that is certainly the same person (`inquiry-people.ts`): the employee made from the
application, the same national ID, an old record HR confirmed. It is read by whoever may read the
record it is filed on, so it carries no branch of its own. Writes are audited as `hr.inquiryNote`.
The permanent delete of a person removes the notes filed on them (`workforce-reset/targets.ts`).

### hr_hiring_paper_settings
```jsonc
{ "key": "default",                          // one row for the company; absent until the first save
  "headOfficeAddress": "…",                  // the contract's first party (REQUIRED to generate)
  "legalRepresentativeName": "…", "signatoryName": "…",
  "insuranceNumber": "…",                    // form 1: Latin digits only, 1–7 (its seven boxes)
  "insuredBasicWage": "…",                   // form 1: exactly 4 Latin digits (pounds)
  "insuranceAddress": "…",                   // form 1, overleaf
  "payrollBankName": "…", "payrollBankCode": "…" } // the bank letter; the code 1–12 Latin digits
```
Indexes: `ux_hiring_paper_settings_key` (unique, partial on `isDeleted: false`), built before the
first write (A29). The company's facts the hiring papers print through their `{{company.*}}`
placeholders — never written in the code. '' prints a dotted line or empty boxes; an empty fact of
the contract's first party refuses the contract's generation. «بيانات الشركة في أوراق التعيين» on
«قوالب العقود» edits it (`/api/v1/hr/contract-templates/hiring-paper-settings`): reading takes
`contractTemplate.manage` at any scope, changing it that grant company-wide; every save carries
the version it read (a stale or racing first save is a 409) and is audited; a save that changes
nothing writes nothing. A text fact holds no `< > { } &` (it goes into the papers' HTML as it is);
values are stored without invisible direction marks. The resolver reads it
on every print (`contract-variables.ts`); a generated contract keeps the values it froze. The values
the papers printed until 2026-12 were copied in once from the template rows stored in the database
by a one-off step of that month's deploy (`go-live:hr-hiring-paper-facts-to-db:v1` in
`hr_go_live_runs`, counts only), never over a value HR had set; the step is removed in the release
after production ran it.

## 4A. ATM — the register's indexes

### atm_register_entries

Two of its nine indexes came from the Atlas Performance Advisor (2026-12-14):
- `ix_live_created` `{isDeleted, createdAt, _id}`, partial on `{isDeleted: false}`: «سجل
  الماكينات» in its default order (DEC-21) for a company-wide reader, whose filter is
  `{isDeleted: false}` alone — a page read in order, its total counted from the keys, and the CSV
  export's cursor (`register-export.ts`) with no sort first. `isDeleted` leads although every key
  holds false, because the total names no other field. A branch reader keeps its branch-led
  indexes where they win.
- `ix_sealed_combination_key` `{safeCombination.keyId}`, partial on
  `{safeCombination: {$type: 'object'}}`: the DEC-33 key rotation sweep, whose query spreads the
  same filter (`sealedCombinationFilter`, `register.model.ts`). It replaces the sparse
  `ix_combination_keyId`, which a `$ne` can never use; ATM's boot drops that name
  (`RETIRED_REGISTER_INDEX_NAMES`, §1.3).

Every index of the register, with its reader:
[ATM efficiency register §5.1](../12-planning/atm-efficiency-register.md).

## 4B. Fleet — the fuel card's sealed PIN

### fleet_fuel_cards

Only the PIN's fields are described here (DB-6); the rest is in `fuel-card.model.ts`.

```jsonc
{ "password": null,       // LEGACY: the PIN in the clear. No write of this release puts a string
                          // here. A string is a card the api's boot has not sealed yet, or a PIN
                          // typed on an earlier release after a rollback — either way it is the
                          // newest, and it wins over the ref until the boot seals it
  "passwordRef": { "provider": "platformCrypto", "keyId": "…", "ref": { … } },
                          // the PIN sealed under `fleet_fuel_cards:<id>:password`; null on a card
                          // with none; absent on a card last written before it existed
  "passwordKeptRefs": []  // the PINs the card had before, each a ref sealed under the same context,
                          // oldest first; empty on most cards. Not the card's PIN: nothing shows
                          // them, and `hasPassword` does not count them
}
```

- The context names the card, so a ref copied onto another card does not open. «تصحيح أرقام
  الكروت» therefore opens a PIN in memory and seals it again for the card that receives the number,
  the kept ones too; a PIN that will not open rolls its unit back.
- A ref that will not open is a server error at `GET /fleet/fuel-cards/:id/password`, never «no PIN».
  Typing the PIN again on the card replaces it, and drops any kept ref that will not open.
- `ix_sealed_pin_key` on `passwordRef.keyId`, partial on `sealedPinFilter()`
  (`{ passwordRef: { $type: 'object' } }`, `fuel-card.model.ts`). The nightly re-wrap
  `fleet.rotateFuelCardPinKeys` (02:40, deleted cards included) reads "every sealed PIN not on the
  current key" through it, then the kept refs with no index of their own: there are about 430 cards.
  Built by the pre-deploy index sync in `apply` mode (§1.3).
- **The api's boot seals every string in `password` and sets it to null** (`sealLegacyFuelCardPins`,
  every boot, not awaited, deleted cards included), with a compare-and-set on `__v` as read and
  `timestamps: false`; it does not move `__v`. Where the string is not the PIN already sealed, it
  becomes the card's PIN and the sealed one joins `passwordKeptRefs`. No PIN is ever in a filter.
- **A PIN that another replaces is kept, whichever release it was typed on.** An edit window loaded
  from the earlier release demands a PIN too, and can be saved on this one, so a typed PIN does not
  prove that the one before it was wrong. It is a list and not one slot because, after a restore or
  where the typed PIN was the right one, the next rollback replaces the right PIN. Each PIN is in it
  once, at its latest place, and the card's own never; it grows by one ref for each different PIN a
  card has had. `secrets-at-rest.cli.ts --restore-kept-pin <card id>` swaps the card's PIN and the
  last kept one that opens, putting the one it replaces first, so repeated runs reach each of them
  and come round to the start; that write does move `__v`.
- The same command counts the states from the raw collection (`withPin`, `plaintextOnly`,
  `sealedOnly`, `both`, `bothMismatch`, `kept`, `unopenable`, `byKeyId`); counts and ObjectIds only
  ([deployment guide](../09-guides/railway-deployment.md) §4d).

## 4C. Senior management — appointments, follow-ups and decision notes

Module `executive` ([design](../12-planning/executive-module-design.md) §5–§6). Three small
collections; every figure on its pages is computed by the module that owns it and stored nowhere.
Their indexes are built at boot (`modules/executive/executive-indexes.ts`), in every environment.

### executive_appointments
```
{ day: 'YYYY-MM-DD', time: 'HH:mm', title, detail: string|null, done: boolean, + base fields }
```
- `day` and `time` are Cairo's, kept as written: an appointment at ten is at ten whatever the offset.
- `{ day: 1, time: 1 }` — the page reads one day in order.

### executive_follow_ups
```
{ title, departmentId (department_catalog), responsible: string|null, dueOn: 'YYYY-MM-DD',
  status: notStarted|inProgress|done, completedAt: Date|null,
  source: { figure, branchId|null } | null, + base fields }
```
- `source` is set when the follow-up was made from a figure past its limit; while one is not done,
  that figure reads «قيد المتابعة». Late is computed from `dueOn` and never stored.
- `{ status: 1, dueOn: 1 }` — the open ones, nearest due first.

### executive_decision_notes  *(written once)*
```
{ requestType, subjectId, note, byName, + base fields }
```
- What the secretariat wrote on a request that another module owns. `byName` is the writer's name on
  the day it was written.
- `{ subjectId: 1, createdAt: -1 }`.

## 4D. Administrative Affairs — purchase orders, the stock ledger, material requests, stock issues and returns

Module `administration` ([design](../12-planning/administration-module-design.md) §2.5, §2.6; the fields one
by one in [Phase 4](../12-planning/administration-module-phase-4.md) §6,
[Phase 5](../12-planning/administration-module-phase-5.md) §6 and
[Phase 6](../12-planning/administration-module-phase-6.md) §6;
[ADR-050](../03-decisions/ADR-050-stock-is-a-movement-ledger-owned-by-warehouses.md)). Its collections are
prefixed `administration_` and their indexes are built at boot
(`modules/administration/administration-indexes.ts`), in every environment.

### administration_purchase_orders
```
{ number: 'PO-YYYY-NNNNNN'|null, status, receiptStatus, branchId, departmentId (reference only),
  rfqId, quotationId, awardedByUserId, supplierId, supplier (snapshot),
  lines: [{ quotationLineId, rfqLineId, sources: [{ purchaseRequestId, prLineId, qty }], itemId, qty,
            unitPriceMinor, lineTotalMinor, deliveryWarehouseId|null, receivedQty, cancelledQty }],
  totalMinor, adjustmentMinor, taxMinor, finalTotalMinor,
  closedAt|null, closedByUserId|null, closeReason|null, …, + base fields }
```
- Money is in minor units. `totalMinor` is the lines alone, which picks the approval band; what the
  supplier is paid is `finalTotalMinor`.
- A draft that was never submitted has no number, and no draft holds anything of a purchase request.
  From its submission until it is returned or ends without buying, what its lines hold is counted in
  the requests' `lines.orderedQty`.
- `lines.receivedQty` is what the stores accepted, less what a return gave back to the order: any return while the
  order is issued, and once it has closed only one that corrects a receipt entered in error. So goods sent back after
  the close stay counted in it. `purchase-order-receiving.ts` alone writes it, as goods receipts and returns are posted,
  and `receiptStatus` with it: `notReceived`, `partiallyReceived`, or `fullyReceived` once nothing is to come on any
  line (`qty − cancelledQty − receivedQty`).
- An order closes when nothing more is to come. The receipt that brings the last of it leaves `closedByUserId` and
  `closeReason` null; a person who ends it short is stored in them, what never came joins `lines.cancelledQty`, and
  `receiptStatus` reads `fullyReceived`. All three are absent on an order saved before P5.5 (2026-12-26).
- `ux_number` — unique, partial on `{ number: { $type: 'string' } }`, so any number of drafts has none.
- `{ branchId: 1, status: 1, createdAt: -1 }` the register; `{ supplierId: 1, status: 1 }` a supplier's;
  `{ 'lines.sources.purchaseRequestId': 1 }` a request's; `{ rfqId: 1 }`, partial on an object id, an
  award's; `{ 'lines.deliveryBranchId': 1, status: 1, receiptStatus: 1 }` what is still to come to a
  branch's stores: how much of an item, for the stock list, and the lines due, for whoever receives
  there. A reader of the whole company names no branch, so for them the lines due read every order.

### administration_stock_movements  *(append-only)*
```
{ warehouseId, itemId, branchId,
  kind: openingBalance|goodsReceipt|supplierReturn|issue|issueReturn|adjustmentIn|adjustmentOut|writeOff,
  bucket: 'onHand', direction: in|out, qty,
  source: { docType: goodsReceipt|supplierReturn|openingBalance|stockAdjustment|stockIssue|stockReturn, docId,
            docNumber, lineId },
  at, moveSeq, byUserId, reasonCode|null, reason|null, unitCostMinor|null, currency|null, + base fields }
```
- One row for each quantity that came into a store or went out of it, written by the posting of a document
  and never changed or deleted. `qty` is a whole number from 1, in the item's unit; `direction` follows
  from the kind and the bucket.
- `at` is the instant of the posting. `moveSeq` is the movement's place among those of its store and item,
  from 1: the order of an item's card in one store, since the clocks of two servers may disagree.
- `{ warehouseId: 1, itemId: 1, moveSeq: 1 }` an item's card in one store;
  `{ warehouseId: 1, itemId: 1, at: 1, _id: 1 }` what it opens with; the store's own card goes by either;
  `{ itemId: 1, at: 1 }` an item's card over several stores; `{ branchId: 1, at: -1 }` the list, and
  `{ at: -1, _id: -1 }` the same for a reader of every branch;
  `{ 'source.docType': 1, 'source.docId': 1 }` what a document moved. The last is not unique: a second
  posting is refused by its document's own status.

### administration_stock_balances  *(the ledger's projection)*
```
{ warehouseId, itemId, branchId, onHandQty, lastMovementAt|null, moveSeq, createdAt, updatedAt }
```
- What a store holds of an item: the sum of its movements, moved in the transaction that writes them and
  never edited, so it has no version and no base fields. A quantity going out is subtracted only while the
  row holds that much, so `onHandQty` is never below 0.
- `lastMovementAt: null`: the row was made before its first use and has never moved, so it still takes an
  opening balance.
- `ux_warehouse_item` — unique over the whole collection, `{ warehouseId: 1, itemId: 1 }`. `{ itemId: 1 }`
  an item's stock everywhere; `{ branchId: 1, itemId: 1 }` the stock list.

### administration_opening_balances
```
{ number: 'OB-YYYY-NNNNNN'|null, businessDate|null, status: draft|posted|cancelled,
  warehouseId, warehouse (snapshot), branchId, branch (snapshot), asOfDate, currency, notes|null,
  lines: [{ _id, itemId, itemCode, itemName, unitId, unitName|null, qty, unitCostMinor|null, notes|null }],
  attachments: [{ attachmentId, fileId, categoryKey, label, fileName, mime, size, addedByUserId, addedAt }],
  preparedByUserIds, postedAt|null, postedByUserId|null, cancelledAt|null, cancelledByUserId|null,
  + base fields }
```
- What a store held before its ledger began, as it was counted. A draft moves nothing: its lines become movements
  in the transaction of its posting, which takes the number, for good, and whose instant is `postedAt` and every
  movement's `at`. They never change afterwards.
- `asOfDate` is the Cairo day of the count, at UTC midnight and today at the latest. No movement is dated by it.
- `preparedByUserIds` is its writer, then whoever edited it, each once: none of them posts it.
- `warehouseId` is named at the create and never changes; `branchId` is that store's branch, the one scope field.
- An item stands on one line, and only as its first movement in the store: the ledger refuses any other. A store
  may take several openings, each of other items, so no index is unique over the store.
- `unitCostMinor` is what one unit cost before tax, in piasters; null when nobody knows it, and its movement then
  names no currency either.
- `ux_number` — unique, partial on `{ number: { $type: 'string' } }`: the number is taken by the posting.
  `{ branchId: 1, status: 1, createdAt: -1 }` the register; `{ warehouseId: 1, postedAt: -1 }` what was posted in
  a store.

### administration_goods_receipts
```
{ number: 'GRN-YYYY-NNNNNN'|null, businessDate|null, status: draft|posted|cancelled,
  warehouseId, warehouse (snapshot), branchId, branch (snapshot),
  purchaseOrderId, purchaseOrderNumber, purchaseOrderBranchId (reference only), supplierId, supplier (snapshot),
  currency, deliveryNoteNo|null, notes|null,
  lines: [{ _id, poLineId, itemId, itemCode, itemName, unitId, unitName|null, qty, acceptedQty, rejectedQty,
            reasonCode|null, reason|null, notes|null, returnedQty, unitPriceMinor, movedStock|null }],
  attachments: [{ attachmentId, fileId, categoryKey, label, fileName, mime, size, addedByUserId, addedAt }],
  signedCopy|null, postedAt|null, postedByUserId|null, postedByName|null, keeperEmployeeId|null,
  keeperName|null, printCount, lastPrintedAt|null, cancelledAt|null, cancelledByUserId|null, + base fields }
```
- What one store took in of one purchase order, in one delivery. A draft moves nothing and holds nothing of its
  order; it does hold its store from retiring, and its order from being cancelled or closed.
- Its posting takes the number, for good, in the one transaction that raises what the order received, closes the order
  once nothing more is to come of it, and with it each request that no order holds and that has nothing left to buy,
  and writes the movements of what was accepted, at the line's price. Its instant is `postedAt`, every movement's `at`
  and the `closedAt` of whatever it closed. The fields of the posting are null until then.
- Each print of a posted receipt raises `printCount` by one and sets `lastPrintedAt`, in one write that raises no
  version and names no editor; the preview of a draft writes nothing. `signedCopy` is null until the signed paper is
  filed, which only a posted receipt takes; it is replaced or withdrawn from then on, and each of these raises the
  version.
- `movedStock` is said on every line by the posting: true where what was accepted entered the stock, false where
  nothing was accepted or no store keeps the item. It is null on a draft, and on one that was cancelled.
- `postedByName` is whoever posted it and `keeperName` whoever kept the store that day, as they were called then. HR's
  permanent delete of a person rewrites their name in both, and leaves the id beside it. A store without a keeper leaves
  both fields of the keeper null.
- `purchaseOrderId` and `warehouseId` are named at the create and never change. `branchId` is the store's branch, the
  one scope field; `purchaseOrderBranchId` is the buyer's: it scopes nothing, and says who sees the prices.
- A line is copied from the order's, `poLineId`, once in a receipt: its item, its unit and its price as they were
  ordered. `qty` is what was delivered, `acceptedQty` what the store kept, and `rejectedQty` the difference, which the
  server works out. Only the record of a posted receipt says the price, to whoever may read the orders of the buyer's
  branch.
- `reasonCode` says why units were refused: `damaged`, `offSpec`, `expired`, `surplus` or `other`. A draft may leave it
  null, and is not posted so.
- `ux_number` — unique, partial on `{ number: { $type: 'string' } }`: the number is taken by the posting.
  `{ branchId: 1, status: 1, createdAt: -1 }` the register; `{ warehouseId: 1, postedAt: -1 }` what was posted in
  a store; `{ purchaseOrderId: 1 }` what stands on an order; `{ supplierId: 1, postedAt: -1 }` a supplier's, by
  which a delivery note entered twice is found too.
- `returnedQty` is what posted supplier returns took back of a line, never more than its `acceptedQty`. The posting of
  a return is its only writer, in its own transaction, and what is left to return is worked out from the two and stored
  nowhere.

### administration_supplier_returns
```
{ number: 'SRN-YYYY-NNNNNN'|null, businessDate|null, status: draft|posted|cancelled,
  warehouseId, warehouse (snapshot), branchId, branch (snapshot), goodsReceiptId, goodsReceiptNumber,
  purchaseOrderId, purchaseOrderNumber, purchaseOrderBranchId (reference only), supplierId, supplier (snapshot),
  currency, notes|null,
  lines: [{ _id, grnLineId, poLineId, itemId, itemCode, itemName, unitId, unitName|null, qty, reasonCode,
            reason|null, notes|null, unitPriceMinor, movedStock }],
  attachments: [{ attachmentId, fileId, categoryKey, label, fileName, mime, size, addedByUserId, addedAt }],
  signedCopy|null, gaveBack|null, postedAt|null, postedByUserId|null, postedByName|null, keeperEmployeeId|null,
  keeperName|null, cancelledAt|null, cancelledByUserId|null, + base fields }
```
- What goes back of one posted goods receipt: goods given to their supplier again, or a line of it that was entered
  wrongly corrected. A draft moves nothing and holds nothing of the receipt or its order; it does hold its store from
  retiring.
- Its posting takes the number, for good, in the one transaction that raises the receipt's `returnedQty`, gives the
  order back what it still can and its requests with it, and writes the movements, whose `at` is `postedAt`. The number,
  `businessDate` and `gaveBack` never change afterwards, nor do the two names, except that HR's permanent delete of a
  person rewrites theirs and leaves the id beside it. Until the posting they are null.
- `signedCopy` is null until the signed paper is filed, which only a posted return takes; it is replaced or withdrawn
  from then on, and each of these raises the version. A print is counted nowhere.
- `postedByName` is whoever posted it and `keeperName` whoever kept the store that day, as they were called then. A
  store without a keeper leaves both fields of the keeper null.
- `goodsReceiptId` is named at the create and never changes, and with it the store, the order, the supplier and the
  currency. `branchId` is the store's branch, the one scope field; `purchaseOrderBranchId` is the buyer's: it scopes
  nothing, and says who sees the prices.
- A line is copied from the receipt's, `grnLineId`, once in a return: its item, its unit, its price and `movedStock`,
  whether the receipt's posting moved the stock of it. What moved none in moves none out, whatever the item is now.
- `reasonCode` is `damaged`, `offSpec`, `expired`, `entryError` or `other`. `entryError` corrects the receipt, and
  stands on every line or on none.
- `gaveBack`: whether the order's received quantities went down at the posting. Goods sent back of an order that has
  closed change nothing of it; a correction always does.
- `ux_number` — unique, partial on `{ number: { $type: 'string' } }`: the number is taken by the posting.
  `{ branchId: 1, status: 1, createdAt: -1 }` the register; `{ warehouseId: 1, postedAt: -1 }` what was posted in
  a store; `{ goodsReceiptId: 1 }` what went back of a receipt; `{ purchaseOrderId: 1 }` of an order.

### administration_stock_adjustments
```
{ number: 'ADJ-YYYY-NNNNNN'|null, businessDate|null, status: draft|pendingApproval|posted|rejected|cancelled,
  warehouseId, warehouse (snapshot), branchId, branch (snapshot), departmentId|null (reference only), notes|null,
  lines: [{ _id, kind: adjustmentIn|adjustmentOut|writeOff, itemId, itemCode, itemName, unitId, unitName|null,
            qty, reasonCode, reason|null, notes|null }],
  attachments: [{ attachmentId, fileId, categoryKey, label, fileName, mime, size, addedByUserId, addedAt }],
  signedCopy|null, approvalRequestType|null, approvalWorkflowId|null, approvalChainShape, approvalSteps,
  approvalRounds, submittedAt|null, submittedBy|null, submittedByName|null, keeperEmployeeId|null,
  keeperName|null, …, + base fields }
```
- What puts a store's figures right. A draft moves nothing: its lines become movements in the transaction of its
  last approval, whose instant is `postedAt` and every movement's `at`, and never change afterwards.
- A submission takes the number, for good, and pins the chain; a return clears the pin and moves the steps
  into `approvalRounds`. The signed copy is filed while it waits and once it is posted, never on a draft.
- `warehouseId` is named at the create and never changes; `branchId` is that store's branch, the one scope
  field. `departmentId` is the store's, kept for the Unit its approval is read by.
- An item may stand on several lines, so a line's `_id` is what an edit keeps it by. The attachments change
  while it is a draft and never afterwards.
- `ux_number` — unique, partial on `{ number: { $type: 'string' } }`: the number is taken by the first
  submission. `{ branchId: 1, status: 1, createdAt: -1 }` the register; `{ warehouseId: 1, postedAt: -1 }`
  what was posted in a store.

### administration_material_requests
```
{ number: 'MR-YYYY-NNNNNN'|null, businessDate|null,
  status: draft|pendingApproval|approved|closed|rejected|cancelled, issueStatus: notIssued|partiallyIssued|fullyIssued,
  branchId, branch (snapshot), departmentId, requesterUserId, requesterEmployeeId, requesterName, requester (snapshot),
  warehouseId, warehouse (snapshot), notes|null,
  lines: [{ _id, itemId, itemCode, itemName, unitId, unitName|null, qty, issuedQty, cancelledQty, notes|null }],
  attachments: [{ attachmentId, fileId, categoryKey, label, fileName, mime, size, addedByUserId, addedAt }],
  approvalRequestType|null, approvalWorkflowId|null, approvalChainShape, approvalSteps, approvalRounds,
  submittedAt|null, …, cancelledAt|null, cancelledByUserId|null, cancelReason|null,
  remainderCancelledAt|null, remainderCancelledByUserId|null, remainderCancelReason|null,
  remainderCancelledAs: department|keeper|null, closedAt|null, + base fields }
```
- What a department asks a store of its own branch for. It says what is needed and moves no stock. Since P6.1 a request
  is written, edited and cancelled as a draft, since P6.2 submitted, decided, returned and cancelled, since P6.5a
  issued of, and since P6.5b what is left of it is cancelled.
- `branchId` and `departmentId` are where its requester worked when they wrote it, the department as that branch's copy
  of it: the two scope fields. They and `requesterUserId` never change. The names beside them, the store's, the
  items' and the requester's are copied again by each edit and each submission.
- A line is of an item kept in stock, and an item may stand on several lines, so a line's `_id` is what an edit keeps it
  by. `qty` is a whole number from 1, in the line's unit.
- The first submission gives it its number and its `businessDate`, which it keeps when it is returned and sent again;
  each submission pins the chain it waits on in `approvalWorkflowId` and `approvalChainShape`. A decision appends to
  `approvalSteps`, and adds what its approver cut to the lines' `cancelledQty` in the same write. A return files the
  round in `approvalRounds`, clears the chain, and folds the cuts: `qty` becomes what was left, `cancelledQty` zero, and
  a line cut to nothing goes.
- A line's `issuedQty` is what the posted issues gave out of it, and with its `cancelledQty` never passes its `qty`.
  Their posting alone writes it, in the transaction that moves the stock, raises the request's version as it does, and
  sets `issueStatus` from the lines. When nothing of any line is left the request is `closed`, and `closedAt` is that
  posting's instant. Nothing lowers `issuedQty`: what comes back is on the issue.
- The cancel of what is left adds to `cancelledQty`, in one write on the version it was judged at, no more than the
  line's `qty` less its `issuedQty`. It sets `issueStatus` from the lines, and the request is `closed` when nothing is
  left, `closedAt` being then the instant of the cancel. `remainderCancelledAs` says for whom it was done, the
  department or the store. The four `remainderCancelled…` fields say the last such cancel; the audit log has a row for
  each cancel.
- While a request stands, its items' units do not change; a cancelled draft lets go of them. A request that has not
  ended holds its store from retiring.
- The attachments change while it is a draft and never afterwards.
- `ux_number` — unique, partial on `{ number: { $type: 'string' } }`: the number is taken by the first submission.
  `{ branchId: 1, status: 1, createdAt: -1 }` the register; `{ departmentId: 1, status: 1 }` a department's;
  `{ requesterUserId: 1, createdAt: -1 }` what one person asked for; `{ warehouseId: 1, status: 1, issueStatus: 1 }`
  what asks a store; `{ status: 1, issueStatus: 1 }` the company's.

### administration_stock_issues
```
{ number: 'ISS-YYYY-NNNNNN'|null, businessDate|null, status: draft|posted|cancelled,
  warehouseId, warehouse (snapshot), branchId, branch (snapshot),
  materialRequestId, materialRequestNumber, department: { departmentId (reference only), departmentName|null },
  recipientEmployeeId, recipientName, recipient (snapshot), notes|null,
  lines: [{ _id, mrLineId, itemId, itemCode, itemName, unitId, unitName|null, qty, returnedQty, notes|null }],
  signedCopy|null, printCount, lastPrintedAt|null,
  postedAt|null, postedByUserId|null, postedByName|null, keeperEmployeeId|null, keeperName|null,
  cancelledAt|null, cancelledByUserId|null, + base fields }
```
- What a store gives out of one approved material request, into one person's hands. Since P6.3 an issue is written,
  edited and cancelled as a draft, and since P6.5a it is posted.
- Its posting is one transaction: the number of its year, `postedAt`, each line of its request's `issuedQty`, and a
  movement of the kind `issue` for each line, out, each of them only while the store holds that much. A posted issue
  never changes afterwards, but for what its lines say came back, its prints and its signed copy.
- Each print of a posted issue raises `printCount` by one and sets `lastPrintedAt`, in one write that raises no version
  and names no editor; the preview of a draft writes nothing. `signedCopy` is null until the signed paper is filed,
  which only a posted issue takes; it is replaced or withdrawn from then on, and each of these raises the version.
- `postedByName` is whoever posted it and `keeperName` whoever kept the store that day, as they were called then. A
  store without a keeper leaves both fields of the keeper null.
- `returnedQty` is what came back of a line by the returns posted of the issue, and never passes its `qty`. Their
  posting alone writes it, and raises the issue's version as it does (P6.4b). Nothing lowers it.
- A draft moves nothing and keeps nothing back of its request, so several may stand on one request and name the same
  line. What is left of each line is asked when its lines are saved.
- `materialRequestId` is named at the create and never changes, and with it the store, the department and the request's
  number. `branchId` is the store's branch, the one scope field; `department.departmentId` scopes nothing.
- A line is of the request's line, `mrLineId`, once in an issue: its item and its unit are that line's, whatever the
  item is now. `qty` is a whole number from 1.
- The store's name is copied again by each edit of a draft. The recipient's name, code, job title and department are
  HR's as of the save that named them, and then as of the posting; HR's permanent delete of a person rewrites the names
  and leaves the id beside them.
- While an issue is a draft its request is not cancelled and its store does not retire. A draft whose request ended all
  the same, because another issue gave out the last of it or by an act that met its create, is neither edited nor
  posted; it is cancelled.
- `ux_number` — unique, partial on `{ number: { $type: 'string' } }`: the number is taken by the posting.
  `{ branchId: 1, status: 1, createdAt: -1 }` the register; `{ warehouseId: 1, postedAt: -1 }` what was posted in a
  store; `{ materialRequestId: 1 }` what stands on a request; `{ recipientEmployeeId: 1, postedAt: -1 }` what one
  person took; `{ 'department.departmentId': 1, postedAt: -1 }` what one department was given.

### administration_stock_returns
```
{ number: 'RTN-YYYY-NNNNNN'|null, businessDate|null, status: draft|posted|cancelled,
  warehouseId, warehouse (snapshot), branchId, branch (snapshot),
  stockIssueId, stockIssueNumber, department: { departmentId (reference only), departmentName|null },
  returnedByEmployeeId, returnedByName, returnedBy (snapshot), notes|null,
  lines: [{ _id, issueLineId, itemId, itemCode, itemName, unitId, unitName|null, qty,
            condition: good|damaged, reasonCode: surplus|issuedInError|defective|other, reason|null, notes|null }],
  attachments: [{ attachmentId, fileId, categoryKey, label, fileName, mime, size, addedByUserId, addedAt }],
  signedCopy|null, postedAt|null, postedByUserId|null, postedByName|null,
  keeperEmployeeId|null, keeperName|null, cancelledAt|null, cancelledByUserId|null, + base fields }
```
- What comes back to a store of one posted issue. Since P6.4a a return is written, edited and cancelled as a draft, and
  since P6.4b it is posted.
- Its posting is one transaction: the number of its year, `postedAt`, each line of its issue's `returnedQty`, and a
  movement of the kind `issueReturn` for each line, in, whatever its `condition`. A posted return never changes
  afterwards, but for its signed copy. Its condition is on no movement.
- `signedCopy` is null until the signed paper is filed, which only a posted return takes; it is replaced or withdrawn
  from then on, and each of these raises the version. A print is counted nowhere.
- `postedByName` is whoever posted it and `keeperName` whoever kept the store that day, as they were called then. A
  store without a keeper leaves both fields of the keeper null.
- A draft moves nothing and keeps nothing back of its issue. What may still come back of a line, `qty` less
  `returnedQty` there, is asked when the draft's lines are saved.
- `stockIssueId` is named at the create and never changes, and with it the store, the department that had asked for the
  goods and the issue's number. `branchId` is the store's branch, the one scope field; `department.departmentId` scopes
  nothing.
- A line is of the issue's line, `issueLineId`, once in a return: its item and its unit are that line's, whatever the
  item is now. `qty` is a whole number from 1. Goods of one line that came back in two conditions are two returns.
- The store's name is copied again by each edit of a draft. The returner's name, code, job title and department are HR's
  as of the save that named them, and then as of the posting; HR's permanent delete of a person rewrites the names and
  leaves the id beside them.
- While a return is a draft its store does not retire. Its evidence changes while it is a draft and never afterwards.
- `ux_number` — unique, partial on `{ number: { $type: 'string' } }`: the number is taken by the posting.
  `{ branchId: 1, status: 1, createdAt: -1 }` the register; `{ warehouseId: 1, postedAt: -1 }` what was posted in a
  store; `{ stockIssueId: 1 }` the returns of an issue.

## 4E. Marketing and Contracts — clients, lists, the branches' areas, contracts and prices

Module `marketing` ([design](../12-planning/marketing-module-design.md) §5.1–§5.7,
[ADR-048](../03-decisions/ADR-048-client-registry-in-marketing-with-a-seam.md),
[ADR-049](../03-decisions/ADR-049-marketing-prices-the-work.md)). Its collections are
prefixed `marketing_` and their indexes are built at boot (`modules/marketing/marketing-indexes.ts`), in
every environment. A client or a row of a list is never deleted: `isActive: false` retires it. Of the
contracts and annexes only a draft is, softly, and its price table with it.

### marketing_clients
```
{ code: 'CL-NNNNN', name: { ar, en }, nameKey, kind: bank|company|fund, address|null, taxNumber|null,
  commercialRegistry|null, contacts: [{ name, role|null, phone|null, email|null }],
  links: [{ source: operationsBank|atmBank|goldCompany, sourceId }],
  papers: [{ paperId, kindId, fileId, label, fileName, mime, size, addedByUserId, addedAt }],
  notes|null, isActive, + base fields }
```
- `links` names a client's rows in the three older lists. Those rows belong to Operations, ATM and Gold,
  and their names are asked for through `platform/clients`, never stored here.
- `ux_code` — unique over every row: a code is never used again.
- `ux_name_key` — unique on the folded Arabic name, partial on `{ isDeleted: false }`.
- `ux_link` — unique on `{ 'links.source': 1, 'links.sourceId': 1 }`, so a row is one client's at most;
  partial on an object id, so any number of clients has no link.

### marketing_services / marketing_areas / marketing_paper_kinds
```
{ name: { ar, en }, nameKey, sortOrder, isActive, + base fields }   // a service also has its `line`
                                                                    // an area, `insideAreaId`|null
```
- `insideAreaId` is set when the area is added and never changes; a price for the area around it is this
  one's too, unless a row names it.
- `ux_name_key` in each, as above. The areas' fold also leaves out a leading «ال».

### marketing_branch_areas
```
{ branchId (operations_bank_branches), areaId|null, + base fields }
```
- One row a branch, made when an area is first set; an area taken off leaves the row with none.
- `ux_branch` — unique on `{ branchId: 1 }`.

### marketing_contracts
```
{ code: 'MC-NNNNN', clientId, serviceIds[], title, clientReference|null,
  startsOn, termMonths|null, endsOn, annexEndsOn|null, terminatedOn|null, terminationReason|null,
  renewal: { mode, noticeDays|null, increaseBasisPoints|null, note|null }, vatBasisPoints|null,
  paymentTerms|null, penalties|null, notes|null,
  ourSignatory|null, clientSignatories: [{ name, role|null }],
  // shared with an annex
  status: draft|underApproval|approved|active|terminated, signedOn|null,
  papers: [{ paperId, kindId|null, fileId, label, fileName, mime, size, isSignedCopy, … }],
  submittedByUserId|null, submittedByName|null, submittedAt|null,
  approvals[], approvalWorkflowId|null, approvalChainShape[], approvalRounds[],
  activationNo|null, registered, version, + base fields }
```
- Days are `YYYY-MM-DD` text. Percentages are whole hundredths of a percent.
- `activationNo` is the order in which documents became active, from one counter for both collections.
  Taking it is what makes two activations wait for each other, so two contracts of a client never cover
  one service on one day.
- Every write is held to `version`; a save of the price table moves its document's version too.
- `ux_code` — unique over every row. `ix_client_status`, `ix_status_submitted`.

### marketing_annexes
```
{ contractId, no, kind, subject, notes|null, effectiveFrom, newEndsOn|null, + what a contract shares }
```
- `ux_contract_no` — unique on `{ contractId: 1, no: 1 }`, partial on `{ isDeleted: false }`, so a
  deleted draft gives its number back. `ix_status_submitted`.

### marketing_price_tables
```
{ contractId, annexId|null, basedOnTableId|null,
  units: [{ key, name, roundUp, measure: amount|cartons, cartons|null, sizeMinor|null, currencyId|null,
            covers|null, coveredCurrencyIds[] }],
  rows: [{ key, name, serviceId, route: { fromAreaIds[], toAreaIds[], bothWays }|null,
           fixed: { amountMinor, currencyId }|null,
           lines: [{ unitKey, charge, priceMinor, currencyId, minimumUnits,
                     first: { units, priceMinor }|null }] }], + base fields }
```
- One complete table a document, with no state and no date of its own: both are its document's.
- Money is whole hundredths. A `route` of null is one price everywhere.
- `currencyId` names a row of Operations' currencies, read through `platform/currencies`.
- `ux_contract_annex` — unique on `{ contractId: 1, annexId: 1 }`, partial on `{ isDeleted: false }`.

### marketing_counters
- The counters of the clients' and the contracts' codes and of `activationNo`, on the shared shape
  (`shared/base/counter.ts`).

## 5. Data lifecycle & operations

- **Backups:** managed MongoDB provider with point-in-time recovery; restore drills quarterly.
- **Retention:** audit years-long; system logs weeks; soft-deleted business data purgeable only
  by explicit policy jobs.
- **Migrations:** versioned scripts + `schemaVersion` lazy migration (ADR-005); every migration
  has a rollback note.
- **PII:** national IDs and contact data are PII — encrypted at rest by the DB provider, redacted
  from system logs, exportable/erasable per future data-protection requirements (erasure =
  anonymization, preserving audit integrity). A national ID is masked in every DTO with one
  deliberate exception: `GET /hr/employees/:id/id-card` returns it whole, because it is printed on
  the card. That read takes `employee.editPersonal` within scope and is audited as a `download`
  every time.
