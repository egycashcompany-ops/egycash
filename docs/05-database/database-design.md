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
  `npm run db:sync-indexes -w apps/api`, Railway's pre-deploy command (`railway.json`). It reads
  every model's declared indexes, builds the missing ones one at a time (`INDEX_SYNC_MODE=apply`)
  or only lists them (`report`, the default), and never drops or changes an index. A unique index
  that existing rows violate is left unbuilt, naming the rows' ids in the log but never their
  values; a declaration whose keys are indexed under another name, or whose name exists with
  another definition, is reported as a conflict or as drift and left as it is
  (`shared/base/index-sync.ts`).

## 2. Platform Core — key schemas (abridged)

### users
```jsonc
{ "email": "unique", "phone": "…", "passwordHash": "argon2id",
  "profile": { "firstName": {"ar":"…","en":"…"}, "lastName": {…}, "avatarFileId": null },
  "locale": "ar", "status": "active|suspended|archived",
  "organization": { "companyId": "…", "branchId": "…", "departmentId": "…",
                    "sectionId": "…", "jobTitleId": "…" },
  "security": { "passwordChangedAt": "…", "failedLogins": 0, "lockedUntil": null,
                "permissionVersion": 7 } }
```
Indexes: `ux_email`, `ix_companyId_branchId_status`.

### sessions  *(auth)*
```jsonc
{ "userId": "…", "refreshTokenHash": "…", "family": "uuid",   // rotation family (ADR-006)
  "device": { "userAgent": "…", "ip": "…" },
  "expiresAt": "TTL index", "revokedAt": null, "revokedReason": null }
```
Also `ix_live_lastUsedAt` — `{ lastUsedAt: -1 }`, partial on `revokedAt: null` — for the active users
page, which reads every session renewed inside the idle window.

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
  /* branches add: */ "companyId": "…", "address": {…}, "geo": {…} }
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
Indexes: `ix_entityRef_at`; audit collection uses a restricted DB role (insert-only).

### workflow_definitions / workflow_instances / workflow_transitions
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

### outbox  *(kernel, ADR-008)*
```jsonc
{ "eventName": "hr.applicant.hired", "payload": {…}, "emittedAt": "…",
  "status": "pending|dispatched|failed", "attempts": 0, "requestId": "…" }
```

*(notifications, translations, integration connectors, dashboards follow the same conventions —
full field lists are specified at implementation-PR time per service.)*

## 3. Recruitment — key schemas

### hr_applicants
```jsonc
{ "code": "APP-2026-000123",                    // sequences service
  "companyId": "…", "branchId": "…",
  "person": {
    "fullName": { "ar": "…", "en": "…" },
    "nationalId": "29801011234567",             // validated: 14 digits + structure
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
  "keyId": "…", "publicKey": { "kty": "EC", "crv": "P-256", "x": "…", "y": "…" },
  "credentialId": "base64url", "credentialPublicKey": "base64url COSE", "counter": 0,
  "transports": ["internal"], "label": "Samsung SM-A546E · Chrome 131",
  "platform": "android|ios|other", "registeredAt": "…", "lastPunchAt": null,
  "revokedAt": null, "revokedBy": null, "reason": null, /* + standard fields */ }
```
No approval step: HR's one action is to remove a phone (`revoked`, with a reason), after which
the employee registers the next one. Indexes: `ux_active_employee` `{employeeId}` unique,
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
Indexes: `ttl_at` `{at}` expiring after `PUNCH_ATTEMPT_RETENTION_DAYS` (365);
`ix_employeeBranch_at`; `ix_employee_at`; `ix_reason_at`.

### hr_attendance_punches — the phone's evidence
A phone punch (`source: 'mobile'`) adds four optional fields, null on every other source:
`workDate` (the D3 work date it was written for), `areaId`, `mobileDeviceId`, and
`geo { lat, lng, accuracyMeters, fixedAt }`. Indexes: `ux_mobile_employee_workDate_direction`
`{employeeId, workDate, direction}` unique, partial on `{source: 'mobile', supersededBy: null}`
(one phone check-in and one check-out a work date — a repeat is answered as already recorded);
`ix_mobile_area_at` `{areaId, at}`, partial on `source: 'mobile'` (the areas page's 30-day count).

## 4. Data lifecycle & operations

- **Backups:** managed MongoDB provider with point-in-time recovery; restore drills quarterly.
- **Retention:** audit years-long; system logs weeks; soft-deleted business data purgeable only
  by explicit policy jobs.
- **Migrations:** versioned scripts + `schemaVersion` lazy migration (ADR-005); every migration
  has a rollback note.
- **PII:** national IDs and contact data are PII — encrypted at rest by the DB provider, redacted
  from system logs, exportable/erasable per future data-protection requirements (erasure =
  anonymization, preserving audit integrity).
