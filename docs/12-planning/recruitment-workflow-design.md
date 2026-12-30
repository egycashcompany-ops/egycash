# Recruitment Workflow Refactor — Design

> **Note 2026-08-24 — P-ORG-1.** This design is frozen and shipped as written; it is kept as the
> record of that build. One thing in it no longer exists: the `jobPositionId` half of the placement
> (`Placement`, `OfferTerms`, the employee copy). P-ORG-1 merged Job Positions into Job Titles, so a
> placement now carries `jobTitleId` with its department, section and branch. The `positionChanged`
> event and the `placementLabel.position` field keep their names and their meaning — the label falls
> to the job title, which is what it already fell back to.

> Status: **FROZEN** (Revision 2.3, 2026-07-27 — reviewed and frozen by the approver;
> §20 records the implementation invariants I1–I15 added during the build. I11 supersedes the
> derived-`waiting` treatment in I10: `waiting` is an explicit persisted status and every stage
> always has a record; I12–I13 make stage ownership DB-enforced and route every transition through
> a single workflow engine; I14 keeps the applicant lifecycle separate from the stage workflow;
> I15 makes every transition publish one durable domain event and moves all side effects into
> consumers, which is how I4/I5 now achieve their guarantees).
> Approved for implementation as a **single PR** (§16), exactly as for Leave
> (`leave-management-design.md`), Auth (`auth-account-lifecycle-design.md`) and Contracts
> (`contracts-module-design.md`).
>
> Later sections supersede earlier ones wherever they conflict. Amendments after the freeze
> require a new recorded revision.
>
> **Revision 2 — approver decisions.** The three open questions are resolved and eight
> amendments (A1–A8) are incorporated throughout:
>
> | | Resolution |
> |---|---|
> | **OQ-1** | Evaluation phases run in real business order: **1 Security Check · 2 Driving Test · 3 Medical Check**. Medical stays last because it is normally the final external approval before hiring (RW6, §15 migration) |
> | **OQ-2** | Stage navigation is a **client-side provider fed by the counters endpoint**. Stages are dynamic business data and must **not** become Platform Applications (RW16) |
> | **OQ-3** | Placement editing stops at **Offer Acceptance**; afterwards changes go through the existing revise / withdraw / re-accept flow so the accepted snapshot stays the legal source of truth (RW3) |
>
> | Amendment | Incorporated in |
> |---|---|
> | **A1** Placement editable Screening → Offer Acceptance; board shows current, history shows snapshots | RW1, RW2, RW4, RW4a |
> | **A2** One chronological timeline for every movement, permanently auditable | RW14 |
> | **A3** Interview phases expose Waiting / Scheduled / In Progress / Completed; Start assigns the current user + `startedAt` automatically | RW11, RW12 |
> | **A4** Each evaluation phase is a full independent page with Waiting / Approved / Rejected + bulk decide with reason | RW6, RW9, RW10 |
> | **A5** Batches carry PDF list, applicant files, status, sent date, returned date, result files; history permanent; Medical never batched | RW8, RW9 |
> | **A6** Live counters on every recruitment nav item, one endpoint, permission-aware, incl. **Employees Ready** | RW15, RW16 |
> | **A7** Multi-select on **every** recruitment table with business-appropriate bulk actions | RW17 |
> | **A8** Return-to-stage supersedes + re-attempts, never modifies history | RW13 |

---

## 0. Scope — the eleven requests mapped to decisions

| # | Request | Decisions |
|---|---|---|
| 1 | Position & Branch editable until hiring | **RW1–RW5** |
| 2 | Evaluations → three independent phases, flat navigation | **RW6, RW7, RW16** |
| 3 | Security Check & Driving Test → batch workflows | **RW8** |
| 4 | Medical Check stays individual | **RW9** |
| 5 | Bulk approve / reject with reason | **RW10, RW17** |
| 6 | Interview flat navigation, page per phase | **RW11, RW16** |
| 7 | Start Interview (immediate, current user, now) | **RW12** |
| 8 | Global multi-selection in every DataTable | **RW17** |
| 9 | Candidate timeline | **RW14** |
| 10 | Return to previous stage | **RW13** |
| 11 | Live stage counters in navigation | **RW15, RW16** |

Out of scope (recorded in §19): job requisitions, candidate self-service portal, interview
scorecard templates, offer e-signature, scheduling calendars/room booking, AI ranking.

---

## 1. The architecture as it stands today

Reviewed before designing; this is what the refactor has to work with.

**Backend** — `apps/api/src/modules/hr/recruitment/`, one feature folder per stage behind an
ADR-003 barrel: `applicants/`, `screening/`, `interviews/`, `evaluations/`, `job-offers/`,
`hiring-documents/`. Employees and the Electronic Employee File moved out to
`employee-management/`. All wiring is declared in the `hrModule` manifest (`hr.module.ts`):
permissions, routes, collections, event subscriptions, scheduled tasks, seed.

**The pipeline is implicit.** There is no workflow engine and no stage field. An applicant's
position in the pipeline is *derived* from the existence and status of stage records:

```
Applicant(status: new) ──▶ Screening(pending→accepted) ──▶ Interview(stage 1..N, passed)
     ──▶ Evaluation(phase 1..M, approved) ──▶ Applicant.movedToOfferAt ──▶ JobOffer(accepted)
     ──▶ Employee ──▶ HiringDocuments ──▶ EmployeeFile
```

Entry gates are hard-coded reads across barrels:
`interviewService.schedule` requires an accepted screening (first stage) or a passed previous
stage; `evaluationService.open` requires `interviewService.hasClearedAllInterviews` **plus every
prior phase approved**; `jobOfferService` gates on `applicant.movedToOfferAt`;
`employeeService.create` gates on an accepted offer's frozen `acceptedSnapshot`.

**Facts that constrain this design:**

1. `ApplicantDoc` has **no position field at all**. It carries `jobRequisitionId` (nullable),
   `branchId` (nullable, the ADR-015 data-scope field), and `status: 'new' | 'rejected' | 'withdrawn'`.
   The first time a position is named is the Job Offer's `terms.jobTitleId` + `departmentId` +
   `branchId`.
2. `employeeService.create` copies employment from `acceptedSnapshot.terms` and hard-codes
   `jobPositionId: null` and `sectionId: null` — the seat never flows through from recruitment.
3. `hr_evaluation_phases` is already an admin catalog (key, name, order, active, `driversOnly`),
   seeded with Security Check (1), Medical Examination (2), Driving Test (3). Phases are
   currently **sequential** (`assertPriorPhasesCleared`).
4. `hr_interview_stages` is the same pattern, seeded with First/Second Interview.
5. Uniqueness is one-shot per stage: `ux_screening_applicant` (one screening per applicant),
   `ux_applicant_phase` (one evaluation per applicant × phase), one live interview per stage.
   **Nothing can be re-attempted** — which is exactly what "return to a previous stage" needs.
6. `InterviewDoc.status` is `scheduled | completed | cancelled`. Every evaluate/decide guard
   tests `status !== 'scheduled'`. There is no "in progress".
7. Decisions are already re-settable: `interview.redecide`, `evaluation.decide` with
   `decisionHistory[]`. Rejection is not terminal — `applicantService.reactivateFromRejection`
   exists.
8. Timeline exists in two unrelated places: the generic platform audit timeline
   (`platform/audit/audit.timeline.ts`, a merged view over audit + activity) and the Employee
   File's hand-rolled milestone list (`employee-file.service.ts` — applicant registered,
   screening accepted, interviews, offer accepted, hire). Neither is a recruitment history.
9. **Web** — `apps/web/src/modules/hr/recruitment/`, mounted at top-level routes
   (`/applicants`, `/screening`, `/interviews`, `/evaluations`, `/job-offers`,
   `/hiring-documents`), one queue page + one detail page per stage. The sidebar is fully
   data-driven from the Applications catalog (`seed-navigation.ts` → `GET /platform/me/applications`);
   it renders a flat list of apps per module with **no children and no counters**.
10. `shared/ui/DataTable.tsx` already accepts `selectable / selectedIds / onToggleRow /
    onToggleAll`, and `shared/ui/BulkActions.tsx` renders a selection bar — but each page owns
    its own `useState<Set<string>>`, and only `ApplicantsListPage` uses it. There is no shared
    selection hook and no shared bulk-mutation contract (the one server bulk endpoint,
    `applicantService.bulk`, supports a single action: withdraw).
11. Platform seams available for reuse: `platform/pdf` (`renderPdfFromHtml`, chromium seam,
    already used for contracts in the **worker**), `platform/files` (`fileService.upload`,
    categories), `platform/notifications`, `platform/audit`, `unitOfWork` transactions, and
    the `hr_sequences` atomic counter used for applicant and offer numbers.
12. There is **no ZIP dependency** in `apps/api/package.json` (§8 adds one).

**Conclusion.** The refactor is additive rather than a rewrite: the stage features, gates and
catalogs stay; what changes is (a) placement becomes a first-class mutable fact, (b) stage
records gain an `attempt` so history is append-only, (c) evaluations become independent and
typed, (d) a batch aggregate and a timeline collection are added, (e) navigation/queues become
per-stage with counters, and (f) selection/bulk moves into shared infrastructure.

---

## 2. Placement: Position & Branch stay editable until hire (RW1–RW5)

### RW1 — `placement` becomes a first-class field on the Applicant

```ts
interface Placement {
  jobPositionId: ObjectId | null;   // the seat (platform job_positions) — carries its department
  jobTitleId:    ObjectId | null;   // the role name (platform job_titles)
  departmentId:  ObjectId | null;
  branchId:      ObjectId | null;
  sectionId:     ObjectId | null;
}
```

Added to `hr_applicants` as `placement`, plus `placementHistory: PlacementChange[]`.
All fields stay nullable — direct intake with no requisition must keep working (ADR-016).

**The existing top-level `applicant.branchId` remains, as the data-scope field only**
(ADR-015 scoping, all existing indexes and queries untouched). The service is its single
writer and keeps it equal to `placement.branchId` on every reassignment. No query, index or
scope rule is rewritten by this design.

**Gate:** moving to the Job Offer stage requires `placement.branchId` and at least one of
`jobPositionId` / `jobTitleId`. Everything earlier tolerates a null placement, so intake stays
as fast as it is today.

### RW2 — Reassignment is an explicit audited action, not a field edit

`POST /hr/applicants/:id/reassign` — body `{ placement, reason (required), note?, version }`,
permission **`applicant.reassign`**. It is *not* part of `PATCH /hr/applicants/:id`, so a
routine data correction can never silently move a candidate.

One transaction does all of:

1. write `placement` on the applicant and sync the scope field `branchId`;
2. append to `placementHistory[]`: `{ from, to, reason, note, by, at, sourceRef }`;
3. sync the **scope field** `branchId` on the applicant's stage records (screenings,
   interviews, evaluations, batch items, offers) so a branch-scoped HR user keeps seeing the
   candidate's full history and queues follow the candidate — this touches the scope field
   **only**, never a decision, and never a `placementSnapshot`;
4. write a `reassigned` timeline event (RW14) and an audit record;
5. if an **active offer** (`draft` / `sent`) exists, drive `jobOfferService.revise` so the offer
   terms follow the placement — a normal, versioned offer revision with its own history entry.

**Editing window (A1).** Placement is *set* at intake (optional) and *editable* from **Screening
through Offer Acceptance** — screening, every interview phase, every evaluation phase, and while
an offer is `draft` or `sent`. It requires a live applicant (`status === 'new'`) and no accepted
offer. On acceptance the window closes (RW3).

| Stage | Reassign allowed |
|---|---|
| Intake (before screening) | set on the applicant form (no reason required) |
| Screening · Interviews · Evaluations | **yes** — `applicant.reassign`, reason mandatory |
| Job Offer `draft` / `sent` | **yes** — drives an offer revision (step 5 above) |
| Offer `accepted` → hired | **no** — revise / withdraw → re-accept → hire |

### RW3 — Hiring always uses the final placement; acceptance freezes it

- `OfferTerms` gains **`jobPositionId` (nullable)** and **`sectionId` (nullable)**; the create
  form is pre-filled from the applicant's current placement and stays fully editable.
- `employeeService.create` stops hard-coding nulls and copies `jobPositionId` / `sectionId`
  from `acceptedSnapshot.terms`. The seat finally flows recruitment → employee.
- **Once an offer is `accepted`, reassignment is refused** with a business-rule error naming the
  path: withdraw or revise the offer, have it re-accepted, then hire. Rationale: the accepted
  snapshot is the contractual artifact the Employee, Contract and Payroll records descend from;
  silently changing the branch under an accepted offer would make the hire disagree with what
  the candidate accepted. **Approved (OQ-3)** — after acceptance every change goes through
  revise / withdraw → re-accept → hire, so the accepted snapshot always remains the legal
  source of truth.

### RW4 — Every stage record snapshots the placement it was created under

Every stage record gains an immutable `placementSnapshot: Placement` (+ denormalized display
names `placementLabel: { position, branch }` so historical rows render without joins even if a
position is later renamed or deactivated), written at creation and **never rewritten**.

| Record | Snapshot taken at |
|---|---|
| Screening | screening creation |
| Interview | round creation (schedule or start) |
| Evaluation | phase record opening |
| Batch item | batch item creation |
| Job Offer revision | each revision (already versioned) |

Immutable history + a mutable current placement, with the scope field as the only synced value
(RW2 step 3). "Previous stages are never rewritten" is enforced by the repository: the update
seam for these records rejects writes to `placementSnapshot`.

### RW4a — Display rule: board shows current, history shows original (A1)

One rule, applied everywhere, so nobody has to guess which placement they are looking at:

| Surface | Placement shown |
|---|---|
| Recruitment board, every stage queue, applicant list, counters, search/filters | **CURRENT** placement (`applicant.placement`) |
| Stage record detail (screening, interview round, evaluation, batch item), offer revision, timeline entry, exports of historical records | that record's **immutable `placementSnapshot`** |

Where a record's snapshot differs from the candidate's current placement, the detail view shows
both — `Recommended at the time: Cairo · Driver` next to `Current: Giza · Senior Driver` — with a
link to the timeline entry that moved it. Queue rows therefore always reflect where the candidate
stands *today*, while history never silently re-labels itself.

### RW5 — Stage-level recommendations are preserved forever

Interviews and evaluations gain an optional `recommendedPlacement: Placement | null` +
`recommendationNote: string | null`, set by the panel/reviewer when they think the candidate
fits a different seat or branch. Recommendations are **advisory data on the stage record** — they
never move the candidate by themselves.

A recommendation renders in the candidate view with an **Apply recommendation** action that
opens the RW2 reassign dialog pre-filled; accepting it records the reassignment with
`sourceRef = { kind: 'interview' | 'evaluation', id }` so the timeline shows *which* stage's
recommendation produced the move. The recommendation itself stays on the stage record forever,
accepted or not.

---

## 3. Evaluations: three independent, typed phases (RW6–RW10)

### RW6 — Independence and phase kinds

`hr_evaluation_phases` gains:

| Field | Meaning |
|---|---|
| `kind` | `'batch'` \| `'individual'` — drives the whole UX and the available actions |
| `permissionResource` | the permission resource that gates this phase (RW7); default `'evaluation'` |
| `appointmentEnabled` | the phase records an appointment date (`appointmentAt`) |
| `requiresResultDocument` | approval is blocked until a result file is attached |
| `applicability` | `'all'` \| `'driversOnly'` — replaces `driversOnly` (kept as a read alias) |

**`assertPriorPhasesCleared` is deleted.** Phases become independent: any applicable phase may
be opened, run and decided at any time once the applicant has cleared all interview rounds
(that one gate stays — evaluations are post-interview checks).

The offer gate `hasClearedRequiredEvaluations` is unchanged in meaning: every *applicable* phase
approved, driver-only phases only when opened for that applicant.

**Phase order (OQ-1, approved).** The seeded phases run in real business order, with Medical
last because it is normally the final external approval before hiring:

| # | Phase | `key` | `kind` | Permission resource |
|---|---|---|---|---|
| 1 | Security Check | `securityCheck` | `batch` | `securityCheck` |
| 2 | Driving Test | `drivingTest` | `batch` | `drivingTest` |
| 3 | Medical Check | `medicalExam` | `individual` | `medicalCheck` |

Keys are unchanged (no data moves); only `order` changes for the two swapped rows — `drivingTest`
3 → 2 and `medicalExam` 2 → 3 — which the migration performs in three steps because `order` is
uniquely indexed among active phases (§15). Since phases are now independent, `order` is display
order only and stays admin-editable.

### RW6a — Each phase is a full independent page (A4)

Every phase page is a complete workspace of its own — own route, queue, filters, actions,
permissions, export — organised into three buckets:

| Bucket | Contents |
|---|---|
| **Waiting** | applicable applicants with no decision yet at this phase (record `pending`, or eligible with no record) — the bucket the navigation counter reports |
| **Approved** | records `approved` at this phase |
| **Rejected** | records `rejected` at this phase |

Batch phases add a **Batches** strip above the buckets (open batches with their status);
Medical never shows one (RW9). Each bucket is a selectable table with the bulk actions of RW10
and RW17.

### RW7 — Per-phase permissions

Three concrete resources are declared in the HR manifest, one per business check:

| Resource | Actions |
|---|---|
| `securityCheck` | `view`, `manage`, `approve`, `reject`, `manageBatch`, `export`, `addToList`, `viewIdCard` |
| `drivingTest` | `view`, `manage`, `approve`, `reject`, `manageBatch`, `export` |
| `medicalCheck` | `view`, `manage`, `approve`, `reject`, `export` |

A phase row points at its resource through `permissionResource`. Admin-created phases keep the
generic `evaluation` resource, so adding a phase still needs no developer.

**Back-compat rule (no role migration):** the generic grants `evaluation.view` /
`evaluation.manage` are a **superset** — holding them satisfies any phase's check. Existing
roles keep working on day one; tightening is an admin choice, not a forced migration.

### RW8 — Batch workflow (Security Check, Driving Test)

New aggregate `hr_evaluation_batches` — permanent, never hard-deleted, excluded from retention
purge.

```ts
interface EvaluationBatch {
  code: string;                       // "SEC-2026-000001" / "DRV-2026-000001" (hr_sequences, atomic)
  phaseId, phaseKey, phaseName;
  branchId: ObjectId | null;          // data scope (ADR-015)
  status: 'draft' | 'issued' | 'closed' | 'cancelled';
  title: string | null;
  scheduledFor: Date | null;          // the phase's "scheduling"
  sentAt: Date | null;                // A5 — when the batch physically went out
  expectedReturnAt: Date | null;
  returnedAt: Date | null;            // A5 — when the results came back
  items: BatchItem[];                 // immutable membership once issued
  counts: { total, pending, approved, rejected, voided };   // denormalized for lists
  package: {                          // generated artifacts (RW8b)
    status: 'none' | 'queued' | 'building' | 'ready' | 'failed';
    listPdfFileId: ObjectId | null;   // the official PDF list
    archiveFileId: ObjectId | null;   // the export package (ZIP)
    manifestCsv: string | null;
    builtAt: Date | null; error: string | null;
  };
  returnedDocuments: { fileId, fileName, note, uploadedBy, uploadedAt }[];
  issuedAt/By, closedAt/By, cancelledAt/By/Reason;
}

interface BatchItem {
  applicantId, applicantCode, applicantName;
  evaluationId;                       // the per-applicant evaluation record this item drives
  placementSnapshot: Placement;       // RW4
  result: 'pending' | 'approved' | 'rejected' | 'voided';
  reason: string | null;              // mandatory on reject/void
  resultFileId: ObjectId | null;
  decidedBy, decidedAt;
}
```

**Lifecycle**

```
draft ──add/remove applicants──▶ draft
draft ──issue──▶ issued ──(results uploaded, items decided)──▶ closed
  │                 └── every item decided ⇒ "ready to close" (HR closes explicitly)
  └──cancel──▶ cancelled          issued ──cancel(reason)──▶ cancelled
```

**A5 — what a batch always carries:** the generated **PDF list**, the **attached applicant
files**, its **status**, its **sent date** (`sentAt`, set on issue or recorded later),
its **returned date** (`returnedAt`, set on the first results upload), and the **uploaded result
files** (`returnedDocuments[]` + per-item `resultFileId`). Batches are **never deleted and never
purged** — the complete batch history stays available permanently, including cancelled ones.

- Creating/issuing a batch **opens the underlying per-applicant evaluation record** for each
  item (existing idempotent `evaluationService.open`), so a batch never becomes a second source
  of truth: the evaluation record stays the applicant's phase result, and deciding a batch item
  decides that evaluation through the existing service (one writer, one audit trail, one event).
- **Membership is frozen at issue.** Afterwards an item may only be *voided* with a reason
  (e.g. the candidate withdrew) — nothing is removed, nothing is deleted, ever.
- Eligibility for inclusion: live applicant, all interviews cleared, phase applicable, no
  approved record for that phase, not already in another open batch of the same phase.

**RW8b — Generated package (async, worker-side, like contract PDFs)**

Issuing emits `hr.evaluationBatch.packageRequested`; the **worker** builds:

1. **Official PDF list** — rendered from an HTML template through the existing
   `renderPdfFromHtml` seam: company branding header, batch code, phase name, branch, issue
   date, and a numbered table (applicant code, name, national ID, position, branch, notes) plus
   a signature block. Stored via `fileService.upload` in a new `hr-evaluation-batches` category.
2. **Applicant attachments** — each item's relevant files (photo, national-ID scans, CV) pulled
   from the Files service.
3. **Export package** — one ZIP: `list.pdf`, `manifest.csv`, and `attachments/<applicantCode>/…`.
   Requires a new API dependency **`archiver`** (streaming, MIT) — the one new runtime dep in
   this design.

If the chromium driver is disabled (`pdfDriverEnabled === false`) the batch still issues: the
package reports `failed` with a readable reason and the print view remains the export path —
the same graceful degradation contracts uses. Package build is **retryable** from the UI.

**RW8c — Returning results.** `POST /hr/evaluation-batches/:id/results` uploads one or more
returned documents against the batch (multipart, Files service), then items are decided
individually or in bulk (RW10). A per-item result file may also be attached.

### RW9 — Medical Check stays individual

No batch surface at all for `kind: 'individual'`. The queue lists applicants awaiting the
phase; HR opens the record, optionally sets `appointmentAt`, uploads the medical result
directly onto the evaluation record (existing `uploadFile`), and approves/rejects with a
reason. Bulk approve/reject from the queue still applies (RW10).

### RW10 — Bulk approve / reject / single actions

One consistent server contract for all three phases:

| Endpoint | Body | Notes |
|---|---|---|
| `POST /hr/evaluations/:id/decide` | `{ decision, reason?, version }` | exists; reason mandatory on reject |
| `POST /hr/evaluations/bulk` | `{ phaseId, ids[], action: 'approve' \| 'reject', reason? }` | reason **mandatory** for reject |
| `POST /hr/evaluation-batches/:id/items/bulk` | `{ applicantIds[], action, reason? }` | same shape, batch-scoped |

Every bulk endpoint returns the shared partial-success envelope (RW17):
`{ requested, succeeded, failed, results: [{ id, ok, error? }] }`. Bulk is a loop over the
single-item service method — identical rules, identical audit, identical events, no second code
path. Rejection removes the applicant from the pipeline exactly as a single rejection does today.

---

## 4. Interviews (RW11–RW12)

### RW11 — A page per interview stage

Stages stay admin-configurable; the UI becomes flat and per-stage:

```
Interviews
├── First Interview   (18)
├── Second Interview  (7)
└── Final Interview   (3)      ← whatever the catalog holds, in `order`
```

Routes (chosen so existing deep links keep working):

| Route | Page |
|---|---|
| `/interviews` | redirects to the first active stage |
| `/interviews/stage/:stageKey` | that stage's queue — own filters, own actions, own export |
| `/interviews/stages` | stage catalog admin (unchanged) |
| `/interviews/:id` | round detail (**unchanged**; matched after the two literals above) |

Each stage page has its own filters (status, outcome, interviewer, branch, date range,
placement), its own scheduling and start actions, and its own selection + bulk actions —
organised into **four buckets (A3)**:

| Bucket | Contents | Primary actions |
|---|---|---|
| **Waiting** | applicants eligible for this stage with no round yet (derived: previous stage passed / screening accepted) — the bucket the navigation counter reports | Schedule · **Start now** |
| **Scheduled** | rounds `scheduled` at this stage | Start · Reschedule · Reassign panel · Cancel |
| **In Progress** | rounds `inProgress` at this stage | Open form · Submit evaluation · Decide |
| **Completed** | rounds `completed` (passed/failed) + `cancelled` | View · Re-decide · Start next phase |

The same four buckets are returned by the counters endpoint (RW15), so the tab badges and the
navigation number never disagree.

### RW12 — Start Interview

`INTERVIEW_STATUSES` becomes `scheduled | inProgress | completed | cancelled`, and the model
gains `startedAt` / `startedBy`.

| Action | Endpoint | Effect |
|---|---|---|
| **Start now** (no round yet) | `POST /hr/interviews/start` `{ applicantId, stageId, location?, notes?, interviewerIds? }` | creates the round with `status: 'inProgress'`, `scheduledAt = now`, `startedAt = now`, `startedBy = ctx.userId`, panel = **the authenticated user** (plus any extras), then the client opens the interview form immediately |
| **Start** (round already scheduled) | `POST /hr/interviews/:id/start` `{ version }` | `scheduled → inProgress`, records `startedAt/By`; adds the caller to the panel if absent |
| Schedule | `POST /hr/interviews` | unchanged — scheduling remains available separately |

**A3 — nothing is typed by hand.** Start assigns the **currently authenticated user** as the
interviewer, stamps `startedAt` with the server clock, and flips the round to **In Progress** in
one action. Interviewer, start time and status are **server-set and not editable in the form** —
the interviewer opens the evaluation form and records their assessment, nothing else.

- New permission **`interview.start`**.
- Entry gates are the existing ones, unchanged: Screening → first stage requires an accepted
  screening; Interview N → N+1 requires stage N passed. Start is available from the screening
  queue (Start First Interview) and from a passed round (Start Next Interview).
- Guards that currently demand `status === 'scheduled'` accept `scheduled | inProgress` for
  evaluate / skip / decide / reassign-panel; **reschedule stays `scheduled`-only** (a round in
  progress is not rescheduled, it is completed or cancelled).
- Emits `hr.interview.started` and a `interviewStarted` timeline event.

---

## 5. Return to a previous stage (RW13)

`POST /hr/applicants/:id/return-to-stage`, permission **`applicant.returnToStage`**.

```ts
{ target: { kind: 'screening' | 'interview' | 'evaluation' | 'jobOffer', refId?: string },
  reason: string,        // MANDATORY
  version: number }
```

**Mechanism — re-attempt, never rewrite.** Stage records gain `attempt: number` (default 1) and
`supersededAt / supersededBy / supersededByReturnId`. Returning to a stage:

1. records a `returnedToStage` timeline event (who, when, reason, from-stage → to-stage,
   placement) and an audit entry;
2. **supersedes** the applicant's active forward-stage records — scheduled/in-progress
   interviews after the target are cancelled with the return reason; an active offer is
   withdrawn with the return reason; decided evaluations/interviews after the target are flagged
   `supersededAt` so gating ignores them **while keeping every field, file and decision intact**;
3. **opens a new attempt** at the target stage (`attempt = max(attempt) + 1`) carrying the
   applicant's *current* placement as its `placementSnapshot`;
4. leaves the workflow to continue normally from there — the existing gates read the latest
   non-superseded attempt.

**Rules**

- Target must be strictly *before* the applicant's furthest reached stage.
- Blocked once an **Employee exists** for the applicant (post-hire changes belong to the
  Employee module's personnel actions), and while the applicant is `withdrawn`.
- **Nothing is ever deleted or modified (A8).** Every previous decision, attachment, interview
  round, evaluation record, batch item and offer keeps every field exactly as it was; the only
  write to a superseded record is the `supersededAt/By/ByReturnId` marker. The candidate view
  and the timeline keep showing them, visibly flagged as superseded, with the attempt number and
  a link to the return event that superseded them — the complete history is always visible.
- Batch items belonging to a superseded evaluation are voided with the return reason (the batch
  itself and its history are untouched).

**Index changes this forces** (§8): `ux_screening_applicant` and `ux_applicant_phase` become
unique on `(applicantId, attempt)` / `(applicantId, phaseId, attempt)`, with a second partial
unique index guaranteeing **at most one non-superseded active record per stage**.

---

## 6. Candidate timeline (RW14)

New append-only collection **`hr_recruitment_timeline`** — the complete recruitment history.

```ts
interface RecruitmentTimelineEntry {
  applicantId, applicantCode;
  at: Date;
  actorUserId: ObjectId | null;  actorName: string;      // denormalized, survives user renames
  type: RecruitmentTimelineType;                          // closed enum, below
  stage: { kind, refId, name: LocalizedString } | null;   // which stage the event belongs to
  fromStatus: string | null;  toStatus: string | null;
  placement: Placement | null;  placementLabel: { position, branch } | null;
  entityRef: { entityType, entityId } | null;             // deep link target
  reason: string | null;  note: string | null;
  metadata: Record<string, unknown>;
  sourceKey: string;                                      // deterministic idempotency key
  branchId: ObjectId | null;                              // data scope
}
```

`type` covers: `applied`, `identityVerified`, `screeningOpened`, `screeningDecided`,
`interviewScheduled`, `interviewStarted`, `interviewCompleted`, `interviewCancelled`,
`evaluationOpened`, `evaluationScheduled`, `evaluationDecided`, `batchAdded`, `batchIssued`,
`batchResultRecorded`, `offerDrafted`, `offerSent`, `offerRevised`, `offerAccepted`,
`offerRejected`, `offerWithdrawn`, `offerExpired`, `hired`, **`positionChanged`**,
**`branchChanged`**, `returnedToStage`, `withdrawn`, `rejected`, `restored`, `note`.

**A2 — every movement, one chronological stream.** A reassignment writes **one entry per changed
dimension** (`positionChanged` and/or `branchChanged`), sharing a `correlationId` so the UI can
group them into a single "Reassigned" card while each dimension stays independently queryable.
Worked examples of what the stream reads like:

| Timeline row | Source |
|---|---|
| Screening completed — *accepted* | `screeningDecided`, from `pending` → `accepted` |
| Position changed — *Driver → Senior Driver* | `positionChanged` (reason mandatory) |
| Branch changed — *Cairo → Giza* | `branchChanged` (same `correlationId`) |
| Interview scheduled — *Second Interview, 12 Aug 10:00* | `interviewScheduled` |
| Interview started — *by Ahmed Samir* | `interviewStarted` (RW12) |
| Interview finished — *passed* | `interviewCompleted`, `scheduled`/`inProgress` → `completed` |
| Offer sent — *JO-2026-000123* | `offerSent` |
| Offer accepted | `offerAccepted` |
| Security approved | `evaluationDecided`, phase = Security Check → `approved` |
| Medical rejected — *reason* | `evaluationDecided`, phase = Medical Check → `rejected` |

The collection is **append-only and permanent**: entries are never updated or deleted, the
collection is excluded from retention purge, and superseded stages (RW13) keep their entries with
a `superseded` marker rather than losing them.

**Writing.** One helper, `recruitmentTimeline.record(...)`, called by every workflow transition —
the single writer. Where the operation already runs in `unitOfWork`, the entry is written inside
the same transaction; elsewhere it is written immediately after the state change, and a failure
is logged rather than failing the business operation. A unique index on `sourceKey` makes writes
idempotent, and a **nightly reconciliation task** (`hr.recruitment.timelineRepair`)
deterministically re-derives any missing entry from the aggregates — so a dropped write is
self-healing, and the timeline can never silently lose history.

**Reading.** `GET /hr/applicants/:id/timeline` (gated by `applicant.view` + data scope) returns
entries newest-first with resolved user, position and branch display names. Rendered with the
existing `shared/ui/Timeline` component on a **Timeline tab** of the applicant detail page, with
each entry showing date & time, user, action, previous → new status, position, branch and notes.

**Consolidation.** The Employee File's hand-rolled milestone derivation reads from this
collection instead (keeping its BD-007 graceful degradation), so recruitment history has exactly
one source. The platform audit timeline is unchanged and remains the technical/security trail —
this is the *business* history.

**Backfill.** The boot migration derives historical entries from existing applicants,
screenings, interviews, evaluations, offers and employees, keyed by `sourceKey` so it is
idempotent and re-runnable.

---

## 7. Stage counters (RW15)

**One aggregated endpoint**, never one request per stage:

`GET /hr/recruitment/stage-counts?branchId=` →

```jsonc
{ "stages": [
  { "key": "applicants",           "kind": "applicants", "refId": null, "count": 122,
    "buckets": { "new": 122 } },
  { "key": "screening",            "kind": "screening",  "refId": null, "count": 18,
    "buckets": { "waiting": 18, "accepted": 240, "rejected": 61 } },
  { "key": "interview:<stageId>",  "kind": "interview",  "refId": "…", "name": {…}, "count": 10,
    "buckets": { "waiting": 10, "scheduled": 6, "inProgress": 2, "completed": 143 } },
  { "key": "evaluation:<phaseId>", "kind": "evaluation", "refId": "…", "name": {…}, "count": 6,
    "buckets": { "waiting": 6, "approved": 88, "rejected": 12 } },
  { "key": "jobOffers",            "kind": "jobOffer",   "refId": null, "count": 5,
    "buckets": { "waiting": 5, "sent": 7, "accepted": 31 } },
  { "key": "employeesReady",       "kind": "employeesReady", "refId": null, "count": 2,
    "buckets": { "waiting": 2 } }
] }
```

**`count` is always the `waiting` bucket** — "applicants currently waiting there" — so the number
in the navigation is exactly the number of rows in the page's first tab. The other buckets ride
along in the same response to fill the tab badges, costing no extra round trip.

**Queue definitions** (`waiting` = the next action has not been taken):

| Stage | `waiting` counts |
|---|---|
| Applicants | live applicants (`status: new`) |
| Screening | screenings `waiting` (latest attempt) |
| Interview stage *S* | rounds at *S* with `status: waiting` (latest attempt) |
| Evaluation phase *P* | records at *P* with `status: waiting` (latest attempt) |
| Job Offers | offers `waiting` |
| **Employees Ready** (A6) | offers `accepted` with `hiredEmployeeId: null` — the hire queue, gated by `employee.create` |

Every one of these is a plain indexed count over **explicit status values** (I11) — no
eligibility derivation, no "rows that should exist but don't".

**Efficiency.** Six `$group` aggregations (one per collection) plus the derived-eligibility
counts, issued in parallel inside one request, all served by existing indexes
(`ix_status_createdAt`, `ix_applicant_stage`, `ix_phase_status`, `ix_branchId_status`). Results
are scoped by the caller's data scope and **filtered by permission** — a stage the caller cannot
view is omitted entirely, not returned as zero, so the navigation never advertises a queue the
user cannot open.

**Freshness.** The web keeps one React Query key `['recruitment', 'stage-counts', branchId]`
with a short `staleTime`; a shared `invalidateRecruitment()` helper is called by *every*
recruitment mutation (approve, reject, decide, schedule, start, move, hire, reassign, return,
bulk, batch issue/close), so counters update automatically after every action.

---

## 8. Navigation (RW16)

**Decision: the flat stage menus are rendered from one server source and shown in two places,
with no change to the platform Applications catalog.**

- The Applications catalog keeps exactly one entry per family (`Interviews`, `Evaluations`, …) —
  it stays the administrator's control over *which apps a user sees*, which is what it is for.
- The web sidebar gains a generic, client-side **nav-children provider registry**: a module may
  register a provider for an app route that returns `{ key, label, route, count }[]`. The
  recruitment module registers providers for `/interviews` and `/evaluations` fed by
  `GET /hr/recruitment/stage-counts` (one query, shared cache). The sidebar renders the counter
  on every recruitment item and nests the stage children under their family:

  ```
  Applicants        (122)
  Screening          (18)
  Interviews
  ├── Phase 1        (10)
  ├── Phase 2         (4)
  └── Final           (2)
  Evaluations
  ├── Security        (6)
  ├── Driving         (3)
  └── Medical         (1)
  Job Offers          (5)
  Employees Ready     (2)
  ```

- The **same hook** renders an in-page stage rail on every stage page, so the flat navigation is
  consistent whether the user is in the sidebar or already inside the module. One data source,
  two surfaces, zero duplication.
- Children respect permissions (the server omits stages the caller cannot view) and collapse to
  nothing when the provider has no data — the sidebar degrades to today's behaviour.

**Rejected alternative (OQ-2, decided):** storing stage children as catalog Applications.
Rejected by the approver — *the recruitment workflow is dynamic business data, not platform
navigation metadata*. Seeding stages as apps would fork the catalog every time HR adds a phase
or renames a stage, and every counter change would become a DB write.

Web routes added: `/interviews/stage/:stageKey`, `/evaluations/phase/:phaseKey`,
`/evaluations/phase/:phaseKey/batches`, `/evaluations/batches/:id`. `/evaluations` and
`/interviews` redirect to their first accessible stage.

---

## 9. Bulk-action infrastructure (RW17)

Built **once** in `apps/web/src/shared/ui/`, then adopted:

| Piece | Contract |
|---|---|
| `useTableSelection<T>({ rowKey, pageRows })` | `{ selectedIds, isSelected, toggleRow, toggleAllOnPage, clear, count, allOnPageSelected, someOnPageSelected }` — selection survives paging; explicit `clear()` |
| `DataTable` | gains one `selection?: TableSelection` prop that wires the header/row checkboxes; the current four loose props stay as deprecated aliases for one release |
| `BulkActionBar` | extends today's `BulkActions`: declarative `actions: { key, label, tone, permission, confirm?: { reasonRequired } }[]`, sticky, shows "N selected · Select all on page · Clear" |
| `useBulkMutation` | posts `{ ids, action, reason? }` to a module's bulk endpoint, renders the partial-success summary toast ("18 succeeded, 2 failed"), lists failures with their reasons, invalidates the module's queries |
| `BulkActionResultDto` (contracts) | `{ requested, succeeded, failed, results: [{ id, ok, error? }] }` — promoted from the existing applicant bulk shape, reused by every module |

Server side, the convention is fixed: `POST <resource>/bulk` with `{ ids, action, reason? }`,
looping the single-item service method (same permissions, same audit, same events), returning
the shared envelope. Partial success is normal and is reported per id — never an all-or-nothing
transaction across candidates.

**A7 — every recruitment table is multi-select, with the bulk actions that make business sense
there.** No recruitment surface requires repeating an action row by row:

| Table | Bulk actions | Endpoint |
|---|---|---|
| Applicants | move to screening · move to offer · export · withdraw · **reassign** (position/branch, one reason) | `POST /hr/applicants/bulk` |
| Screening queue | approve · reject (reason) · export | `POST /hr/screenings/bulk` |
| Interviews — Waiting | **schedule** (one date/panel for all) · **start** · export | `POST /hr/interviews/bulk-schedule`, `/bulk-start` |
| Interviews — Scheduled | **assign / reassign panel** · reschedule · cancel (reason) · export | `POST /hr/interviews/bulk` |
| Interviews — In Progress / Completed | decide (pass/fail + notes) · export | `POST /hr/interviews/bulk` |
| Evaluation phase — Waiting | approve · reject (reason) · **generate batch** (batch phases) · export | `POST /hr/evaluations/bulk`, `POST /hr/evaluation-batches` |
| Evaluation phase — Approved / Rejected | re-decide (reason) · export | `POST /hr/evaluations/bulk` |
| Batch items | approve · reject (reason) · void (reason) · export | `POST /hr/evaluation-batches/:id/items/bulk` |
| Job Offers | send · withdraw (reason) · export | `POST /hr/job-offers/bulk` |
| Employees Ready | hire · export | `POST /hr/employees/bulk-hire` |
| Batches list | export · close | `POST /hr/evaluation-batches/bulk` |

Every one of them is the same loop-the-single-service-method pattern with the same
partial-success envelope, the same permission checks, the same audit trail and the same timeline
entries — a bulk action can never do something its single-row equivalent could not.
**Generate batch** is the one bulk action that creates rather than mutates: it drafts a batch
from the current selection (RW8) and opens it.

Outside recruitment, every existing DataTable gains the selection capability from the shared
infrastructure; Employees, Leave and Contracts adopt their own bulk *operations* when next
touched — inventing bulk semantics for them here would be scope creep.

---

## 10. Domain model summary

| Collection | Change |
|---|---|
| `hr_applicants` | **+** `placement`, `placementHistory[]`; `branchId` documented as the synced scope mirror |
| `hr_screenings` | **+** `attempt`, `placementSnapshot`, `supersededAt/By/ByReturnId` |
| `hr_interviews` | **+** `attempt`, `placementSnapshot`, `recommendedPlacement`, `recommendationNote`, `startedAt/By`, `supersededAt/By/ByReturnId`; `status` gains `inProgress` |
| `hr_evaluations` | **+** `attempt`, `placementSnapshot`, `recommendedPlacement`, `recommendationNote`, `batchId`, `appointmentAt`, `supersededAt/By/ByReturnId` |
| `hr_evaluation_phases` | **+** `kind`, `permissionResource`, `appointmentEnabled`, `requiresResultDocument`, `applicability` |
| `hr_job_offers` | **+** `terms.jobPositionId`, `terms.sectionId` (nullable, in terms → revisions → accepted snapshot) |
| `hr_evaluation_batches` | **NEW** (RW8) |
| `hr_recruitment_timeline` | **NEW** (RW14) |
| `hr_employees` | no schema change — `jobPositionId`/`sectionId` now actually populated at hire |

**Index changes**

- `hr_screenings`: drop `ux_screening_applicant`; add `ux_applicant_attempt {applicantId, attempt}`
  and partial unique `ux_active_screening {applicantId}` where `supersededAt: null, isDeleted: false`.
- `hr_evaluations`: drop `ux_applicant_phase`; add `ux_applicant_phase_attempt
  {applicantId, phaseId, attempt}` and partial unique `ux_active_evaluation {applicantId, phaseId}`
  where `supersededAt: null, isDeleted: false`; add `ix_batchId`.
- `hr_interviews`: add `ix_stage_status {stageId, status}` (per-stage queues + counters),
  `ix_applicant_stage_attempt`.
- `hr_evaluation_batches`: `ux_code`, `ix_phase_status`, `ix_branchId_status`, `ix_items_applicantId`.
- `hr_recruitment_timeline`: `ux_sourceKey`, `ix_applicant_at {applicantId, at: -1}`, `ix_branchId_at`.

**New dependency:** `archiver` (API, for the batch export package). No other runtime dep.

---

## 11. Permissions

| Key | Purpose |
|---|---|
| `applicant.reassign` | change position/branch of a live candidate (RW2) |
| `applicant.returnToStage` | return a candidate to an earlier stage (RW13) |
| `interview.start` | start an interview immediately (RW12) |
| `securityCheck.{view,manage,approve,reject,manageBatch,export}` | Security Check phase |
| `securityCheck.addToList` | add a person BY HAND to one security-check list, or remove them — on top of `manageBatch` (or `evaluation.manage`), which still decides the batch and its scope |
| `securityCheck.viewIdCard` | open the national-ID card of a person added by hand — on top of seeing the batch; without it the file is «not found». Applicant cards are not governed by it |
| `drivingTest.{view,manage,approve,reject,manageBatch,export}` | Driving Test phase |
| `medicalCheck.{view,manage,approve,reject,export}` | Medical Check phase |

Unchanged and still authoritative: `applicant.*`, `screening.*`, `interview.*`,
`interviewStage.manage`, `evaluationPhase.manage`, `jobOffer.*`, `employee.*`. The generic
`evaluation.view` / `evaluation.manage` remain as the compatibility superset (RW7) — but not for
`addToList` / `viewIdCard`, which no superset stands in for: only the system administrator (who
holds the whole catalogue) has them until someone is granted them by hand. Every add, removal and
card view of a hand-added person is audited under its own verb (`batchManualEntryAdded`,
`batchManualEntryRemoved`, `batchManualEntryCardViewed`) with the national ID masked at write time,
and the batch page shows those acts as «السجل» to holders of either key or of `auditLog.view`. The
timeline is readable under `applicant.view`. `scripts/gen-permission-matrix.mjs` regenerates
`docs/06-security/permission-matrix.generated.md` as part of the PR.

Data scope is unchanged throughout: every new collection carries `branchId` and goes through the
existing scoped base repository (ADR-015).

---

## 12. Events

New (ADR-008 naming, versioned payloads):

| Event | Payload |
|---|---|
| `hr.applicant.reassigned` | applicantId, code, from, to, reason, sourceRef? |
| `hr.applicant.returnedToStage` | applicantId, code, fromStage, toStage, reason |
| `hr.interview.started` | interviewId, applicantId, applicantCode, stageOrder, startedBy |
| `hr.evaluationBatch.created` / `.issued` / `.closed` / `.cancelled` | batchId, code, phaseKey, itemCount |
| `hr.evaluationBatch.packageRequested` | batchId — **worker** subscription builds the PDF + ZIP |
| `hr.evaluationBatch.packageReady` / `.packageFailed` | batchId, fileIds \| error |
| `hr.evaluationBatch.resultsUploaded` | batchId, documentCount |

Existing events keep their names and payloads. Notifications: batch issued / results uploaded
(to the phase's viewers) reuse the existing template mechanism; interview start reuses the panel
notification path. All fire-and-forget, never blocking the business operation.

---

## 13. API surface

**Applicants**
```
POST   /hr/applicants/:id/reassign            { placement, reason, note?, version }
POST   /hr/applicants/:id/return-to-stage     { target, reason, version }
GET    /hr/applicants/:id/timeline            → RecruitmentTimelineEntryDto[]
POST   /hr/applicants/bulk                    { ids, action, reason? }   (existing; extended)
```
**Recruitment workflow**
```
GET    /hr/recruitment/stage-counts?branchId=  → aggregated counters (RW15)
```
**Interviews**
```
POST   /hr/interviews/start                    { applicantId, stageId, location?, notes?, interviewerIds? }
POST   /hr/interviews/:id/start                { version }
GET    /hr/interviews?stageId=…&bucket=…       (existing; per-stage queues, four buckets)
POST   /hr/interviews/bulk                     { ids, action: 'cancel'|'decide'|'reassignPanel', reason?, … }
POST   /hr/interviews/bulk-schedule            { applicantIds[], stageId, scheduledAt, interviewerIds[] }
POST   /hr/interviews/bulk-start               { applicantIds[], stageId }
PATCH  /hr/interviews/:id/recommendation       { recommendedPlacement, note, version }
```
**Screening · Job Offers · Employees Ready (bulk, A7)**
```
POST   /hr/screenings/bulk                     { ids, action: 'approve'|'reject', reason? }
POST   /hr/job-offers/bulk                     { ids, action: 'send'|'withdraw', reason? }
POST   /hr/job-offers/bulk-respond             { ids, action: 'accept'|'reject', reason?, placements? }
POST   /hr/employees/bulk-hire                 { jobOfferIds[], hiringDate? }
```
**Evaluations**
```
GET    /hr/evaluations?phaseId=…               (existing; per-phase queues)
POST   /hr/evaluations/bulk                    { phaseId, ids, action, reason? }
PATCH  /hr/evaluations/:id/appointment         { appointmentAt, version }
PATCH  /hr/evaluations/:id/recommendation      { recommendedPlacement, note, version }
GET    /hr/evaluations/export?phaseId=…        per-phase CSV report
```
**Batches**
```
POST   /hr/evaluation-batches                  { phaseId, title?, scheduledFor?, applicantIds[] }
GET    /hr/evaluation-batches?phaseId=&status= list (paged, scoped)
GET    /hr/evaluation-batches/:id              detail
POST   /hr/evaluation-batches/:id/items        { applicantIds[] }        (draft only)
DELETE /hr/evaluation-batches/:id/items/:applicantId                     (draft only)
PATCH  /hr/evaluation-batches/:id/items/:applicantId/mother-name { motherName, version }
                                               security check only; this item only, never the
                                               applicant; after issue it re-queues the package
POST   /hr/evaluation-batches/:id/issue        { version, sentAt? } → queues the package
PATCH  /hr/evaluation-batches/:id              { title?, scheduledFor?, sentAt?, expectedReturnAt?, version }
POST   /hr/evaluation-batches/:id/package/retry
GET    /hr/evaluation-batches/:id/package      → download (PDF / ZIP)
POST   /hr/evaluation-batches/:id/results      multipart: returned documents
POST   /hr/evaluation-batches/:id/items/bulk   { applicantIds[], action, reason? }
POST   /hr/evaluation-batches/:id/items/:applicantId/decide { result, reason?, version }
POST   /hr/evaluation-batches/:id/close        { version }
POST   /hr/evaluation-batches/:id/cancel       { reason, version }
```
All new endpoints: Zod-validated (`.strict()`), permission-gated, data-scoped, optimistic
`version`, audited.

---

## 14. UI inventory

| Page | Notes |
|---|---|
| Applicant detail — **Placement card** | current position/branch, Reassign action, placement history |
| Applicant detail — **Timeline tab** | RW14, full history with filters |
| Applicant detail — **Return to stage** action | reason-mandatory dialog with consequence preview |
| `/interviews/stage/:stageKey` | per-stage queue, filters, Schedule / **Start now**, selection + bulk |
| Interview detail | start button, in-progress state, recommendation panel |
| `/evaluations/phase/:phaseKey` | per-phase queue; batch phases show a Batches strip |
| `/evaluations/phase/:phaseKey/batches` | batch list; New Batch (multi-select applicants) |
| `/evaluations/batches/:id` | items table, package downloads, upload results, per-item + bulk approve/reject |
| Stage rail | flat stage navigation with counters, on every recruitment page |
| Sidebar | nested stage children with counters (RW16) |

All screens: RTL-safe, ar/en i18n keys added for every new string, permission-gated actions,
existing `ListView`/`FilterBar`/`DataTable`/`Dialog` kit — no new UI primitives beyond the
selection/bulk infrastructure in RW17.

---

## 15. Migration & backward compatibility

**Boot migration** (idempotent, extends `recruitment.migration.ts`, runs on every boot):

1. `attempt: 1` and `supersededAt: null` backfilled on screenings, interviews, evaluations.
2. `placement` backfilled on applicants from `branchId` (position/title null); `placementSnapshot`
   backfilled on stage records from the applicant's branch at that time; offers backfilled from
   their own terms.
3. Evaluation phases backfilled: `kind` (security/driving → `batch`, medical → `individual`,
   others → `individual`), `permissionResource`, `applicability` from `driversOnly`.
3b. **Phase reorder to business order (OQ-1)** — `drivingTest` 3 → 2, `medicalExam` 2 → 3.
   `ux_active_order` is unique among active phases, so the migration moves the two rows through
   a temporary high order in three steps (`medicalExam` → 900, `drivingTest` → 2,
   `medicalExam` → 3), guarded by a check that the current orders are the pre-migration values
   so an admin who has already reordered them is never overridden. Idempotent and logged.
4. Offer terms backfilled with `jobPositionId: null`, `sectionId: null`.
5. Index migration: drop the two one-shot unique indexes, create the attempt-based and
   active-partial replacements (guarded, logged, safe to re-run).
6. Timeline backfill from existing records, keyed by `sourceKey`.
7. New Files category `hr-evaluation-batches`; new notification templates ensured.

**Backward compatibility**

- Every existing endpoint keeps its path, shape and semantics. `GET /hr/evaluations` and
  `GET /hr/interviews` remain the unfiltered lists; per-stage pages are filtered views.
- `/evaluations` and `/interviews` web routes redirect instead of 404-ing; `/interviews/:id`
  detail links keep working.
- `INTERVIEW_STATUSES` gains a value — consumers are tolerant readers (ADR-008); the web handles
  the new state, and existing filters are unaffected.
- No role migration: generic `evaluation.*` grants satisfy the new per-phase checks (RW7).
- `driversOnly` remains readable as an alias of `applicability`.
- Sequential evaluation ordering is removed — the deliberate behaviour change in this refactor
  (RW6). Any applicant mid-pipeline simply gains access to the other phases; nothing is invalidated.
- The DataTable's four loose selection props stay as deprecated aliases for one release.

---

## 16. Implementation plan (single PR, ordered)

1. **Contracts** — placement types, DTOs/schemas for reassign, return-to-stage, timeline,
   batches, bulk envelope, stage counts; new permissions, events, statuses.
2. **API — placement & timeline core**: applicant placement + reassign, timeline collection +
   writer + reconciliation task, stage snapshots on all stage records.
3. **API — attempts & return-to-stage**: attempt fields, index migration, supersede semantics,
   gate updates.
4. **API — interviews**: `inProgress`, start endpoints, per-stage queries, recommendations.
5. **API — evaluations**: phase kinds + per-phase permissions, independence, appointments,
   bulk decide.
6. **API — batches**: aggregate, service, endpoints, worker package job (PDF + ZIP), Files
   category, notifications.
7. **API — stage counts** endpoint + manifest wiring (permissions, routes, collections,
   subscriptions, scheduled task, seed, migration).
8. **Web — shared infrastructure**: `useTableSelection`, `DataTable.selection`, `BulkActionBar`,
   `useBulkMutation`, nav-children provider registry, `invalidateRecruitment()`.
9. **Web — recruitment**: stage rail + sidebar children with counters, per-stage interview pages,
   per-phase evaluation pages, batch pages, placement card, timeline tab, return-to-stage dialog,
   ar/en i18n.
10. **Tests + docs** — §17, plus `docs/02-architecture/recruitment-*.md` updates, permission
    matrix regeneration, CHANGELOG.

### Implementation status

All ten steps above are implemented and merged into the recruitment module. Where reality differs
from the plan's wording, the reason is recorded here so the document and the code agree:

| Step | Where it landed | Note |
|---|---|---|
| 1 Contracts | `packages/contracts/src/modules/hr-*` | as planned |
| 2 Placement & timeline | `recruitment/placement/`, `recruitment/timeline/` | reassignment lives in its OWN feature, not inside Applicants — the stage features import Applicants, so composing them from inside it would close an import cycle. Applicants exposes a seam (`placement-seam.ts`) that the HR manifest wires, exactly as the queue materializer does, so `applicantService.reassign` stays the single public entry point |
| 3 Attempts & return-to-stage | `recruitment/return-to-stage/`, `workflow/stage-fields.ts` | as planned |
| 4 Interviews | `recruitment/interviews/` | as planned; `PATCH /:id/recommendation` carries RW5 |
| 5 Evaluations | `recruitment/evaluations/` | as planned; `PATCH /:id/appointment` carries RW9 |
| 6 Batches | `recruitment/evaluation-batches/` | as planned; `archiver` is the one new runtime dependency |
| 7 Stage counts + manifest | `recruitment/counters/`, `hr.module.ts` | as planned |
| 8 Web shared infrastructure | `shared/ui/useTableSelection.ts`, `BulkActionBar`, `useBulkMutation`, `platform/navigation/nav-children.ts` | as planned |
| 9 Web recruitment | `modules/hr/recruitment/**`, `employees/pages/EmployeesReadyPage.tsx` | as planned |
| 10 Tests + docs | `apps/api/tests/integration/hr-*.spec.ts`, CHANGELOG | integration suites require a real replica set and run in CI |

### I11 completion — the derived queues are gone

The first pass shipped the persisted `waiting` records but left the older derived read models
(`/hr/screenings/awaiting`, `/hr/interviews/awaiting`, `/hr/job-offers/awaiting`) in place, and the
three screens that used them. They have been removed — endpoints, services, contracts and panels —
so every queue in the product is a plain indexed read over rows.

Removing them exposed what those derived views had been hiding: they filtered by the applicant's
own status, while a `status=waiting` read does not. A withdrawn or rejected candidate would have
lingered in every queue **and in every counter** — the counters had that bug already.

The first attempt at a fix denormalized an `applicantLive` boolean onto every stage record. That
violated **I1** ("no status mirror", plus a closed list of permitted denormalizations that does not
include it) and **I10** ("no boolean state flags anywhere"), and it repeated exactly the pattern
I10 deleted `JobOfferDoc.active` for. It was removed rather than legitimized by amending the
invariants.

**What the design was missing, and how it is answered.** I14 states the lifecycle gate as "a
withdrawn candidate gets no NEW stage records" and says nothing about the records they already
hold; I11 forbids the read-time `$lookup` that would otherwise exclude them. The gap is closed the
way the rest of the module works — through status:

> **A lifecycle exit closes the candidate's open stage records.** The engine transitions each of
> them to a terminal status in the same transaction as the lifecycle change: screening and
> evaluation to `cancelled`, interviews to `cancelled`, a live offer to `withdrawn`. Decided
> records are never touched. Because each closure status is terminal, reactivation re-opens the
> stage on a **new attempt** (I11/I12) rather than reviving a closed row.

This adds one value to two frozen enums — `cancelled` on Screening and on Evaluation — which is
what I10 asks for: the vocabulary carries the state, and no flag can disagree with it. `cancelled`
is never a decision; the decisions stay `accepted`/`rejected` and `approved`/`rejected`.

The boot migration closes the open records of applicants who had already left before this existed.
It writes the terminal statuses directly rather than replaying transitions: there is no actor and
no moment to attribute for something that should have happened months ago, and inventing either
would put fiction on the timeline.

### I5 completion — one history, and only one

Three parallel histories survived the first pass. Each has been removed, not wrapped:

- **The Electronic Employee File re-derived the recruitment milestones.** It read the applicant,
  the screening, the interviews and the offer at assembly time and wrote its own
  `applicantRegistered` / `screeningAccepted` / `interviewPassed` / `offerAccepted` entries. Those
  four values are gone from `EMPLOYEE_TIMELINE_EVENT_TYPES`, the derivation is deleted, and a boot
  migration `$pull`s them from files already assembled. The file's own timeline now holds
  post-hire facts only (the hire, the completed hiring case, the file opening, notes), and the
  recruitment history arrives as `recruitmentTimeline` — a read of `hr_recruitment_timeline` at
  request time, on single-file responses only (a list row shows no history, so it pays nothing).
  The file still *links* the recruitment records; a link is not a history.
- **`EvaluationDoc.decisionHistory[]` logged every re-decision** — `at`, `from`, `to`, `reason`,
  `by` — which is field-for-field what the timeline's `evaluationDecided` entry already carries
  for the same act. Two records of one fact can only ever disagree, so the array is dropped from
  the model, the DTO and the mapper, and unset by the boot migration.
- **Screens that showed history without reading it.** The four stage detail pages, the Employee
  File and the employee profile's recruitment section now all render the canonical timeline
  through one component. `CandidateTimeline` keeps the fetch, the filter and the note dialog;
  `RecruitmentTimelineList` draws the entries and is what the Employee File reuses, fed from the
  entries its own response carried.

`ApplicantDoc.placementHistory[]` **stays**: RW1 defines it as the placement record, and it is
not a projection of workflow events.

**Two facts the timeline was silently missing.** Both were found by writing the assertion rather
than reading the code, which is why they are recorded here:

- **`applied` and `identityVerified` were declared but never written.** Registration and identity
  verification are candidate facts, not workflow transitions, so nothing downstream of the engine
  recorded them and every candidate's history began mid-pipeline at the first decision. Both are
  now written by `applicantService` through `recordSafe`, so a history failure cannot fail a
  registration and the deterministic `sourceKey` lets reconciliation repair it. Re-verifying
  discriminates on the verification instant, so a correction adds an entry rather than colliding
  with the first.
- **The event → entry-type mapping was not total.** `ScreeningCancelled` and `EvaluationCancelled`
  — added when a lifecycle exit began closing open stages — had no entry type, and an unmapped
  event does not fail: it lands as a generic `note`, so a real closure showed as a blank line in
  the candidate's history. The vocabulary gains `screeningCancelled` and `evaluationCancelled`
  (the distinction `interviewCancelled` already drew: a closure is not a decision), the mapping
  moved to a pure `workflow-timeline-map.ts` beside the rulebook, and `unmappedWorkflowEvents()`
  is asserted by a unit test so the next event cannot repeat this.

**Still open (batch history).** I5 lists batch detail among the screens that read the timeline,
and `RECRUITMENT_TIMELINE_TYPES` declares `batchAdded` / `batchIssued` / `batchResultRecorded` —
but nothing writes them: a batch deliberately drives the ordinary evaluation records, so only the
evaluation's own decisions reach the timeline. Adding the three entries is straightforward
(one per applicant in the batch, on their own history). Showing a batch's history *as a batch* is
not: the timeline is read per applicant, so a group screen would need either a new
correlation-scoped endpoint or a per-row drawer. That is a design decision, not an implementation
detail, so it is recorded here rather than answered unilaterally.

### I7 completion — one toolbar, one selection model

The kit had **two** bulk toolbars: `BulkActionBar` (used by nine recruitment tables) and an older
`BulkActions` with its own markup and its own `common.bulk.*` strings (used by the applicants list
and the phase board). `BulkActions` is **deleted** — not deprecated — and both call sites moved to
`BulkActionBar`; the orphaned i18n keys went with it.

The phase board also kept its own `useState<Set<string>>` selection and moved candidates with a
client-side loop of single-item requests. It now uses `useTableSelection` over the ids of its
selectable columns — so a card that leaves the board drops out of the selection by itself — and
one `POST /hr/applicants/bulk` with `action: 'moveToOffer'`, which is where the per-item
transaction, the partial-success envelope and the single audit record for the act already live.

The applicants list was the last page reporting a bulk result in its own words; it now uses the
shared `useBulkMutation` like every other table, so a mixed result reads identically everywhere.

Converging the toolbar surfaced a **server** bug behind it: `applicantService.bulk` handled
`withdraw` and fell through to `reassign` for everything else, so `moveToOffer` and
`moveToScreening` — both in the closed `BULK_APPLICANT_ACTIONS` vocabulary, and the former the
action the phase board now calls — ran a reassignment with an undefined placement instead of
moving anyone. The executor is exhaustive over its vocabulary now; `moveToScreening` opens the
screening row, which under I11 is exactly what "move to screening" can mean, and is idempotent.
Both actions are offered on the applicants table, completing RW17's row for it.

`BulkActionBar` and `useTableSelection` are now exported from the shared UI barrel, which is where
the kit says its surface lives. No bespoke selection state remains anywhere in the web app.

### Where the plan's wording did not match what shipped

Two corrections to this document, recorded rather than quietly fixed:

- Step 9 was previously marked "as planned" while the **return-to-stage dialog** it lists had not
  been built. It now exists (`applicants/components/ReturnToStageDialog.tsx`): target picker,
  server-rendered consequence preview, mandatory reason, and a confirm button that stays disabled
  until the preview has arrived.
- `applicantService.withdraw` and `restore` wrote `applicant.status` straight through the
  repository, despite `raiseLifecycleEvent`'s own comment claiming to be "the ONLY path that
  changes it". I13/I14 was therefore documented but not held for the two most common lifecycle
  moves. Both now go through the engine, which is what carries the change onto the candidate's
  stage records; the extra fields (`withdrawnReason`, `withdrawnAt`) and the caller's version
  check travel with it, so the act stays atomic and still answers 409 on a stale write.
- The web client called `POST /hr/interviews/start` — the single-candidate route, whose schema is
  `.strict()` — with a bulk body, so bulk "Start now" answered 400 on every click. The server was
  correct and tested throughout; only the client was wrong, which is why nothing caught it. There
  is now a test pinning that the single route refuses a bulk body.

Two implementation facts worth keeping visible, because both cost a debugging cycle:

- **A `required: true` String cannot carry `default: ''`.** Mongoose treats `''` as missing, so
  such a field can never save its own default. Every denormalized display name on a stage record
  is therefore declared `{ type: String, default: '' }` without `required`.
- **A schema-level `.refine()` answers 400, not 422.** A missing mandatory reason is a validation
  failure; only a rule the schema cannot express (an offer already accepted, a batch already
  closed) is a business-rule refusal.

## 17. Test plan

- **Unit**: placement transitions and guards; attempt/supersede resolution; queue-count
  derivations; timeline `sourceKey` determinism; batch state machine; bulk partial-success
  aggregation; PDF/ZIP builders with the driver disabled.
- **Integration**: reassign mid-pipeline → snapshots unchanged, active offer revised, scope
  follows, timeline recorded; reassign after acceptance → refused; return-to-stage → forward
  records superseded not deleted, new attempt opened, workflow resumes; start interview from
  screening and from stage N; independent phases run in parallel; batch issue → package →
  results → bulk decide → close; per-phase permission enforcement including the generic
  superset; stage-counts respects permissions and data scope; migration idempotency (run twice).
- **Web**: selection/bulk behaviour incl. partial failure reporting; counters refresh after every
  mutation; per-stage routing and redirects; RTL and ar/en rendering.

## 18. Risks & resolved questions

| Risk | Mitigation |
|---|---|
| Index migration on live data | Guarded, logged, re-runnable; old indexes dropped only after the new ones build |
| Timeline write loss | Deterministic `sourceKey` + nightly reconciliation rebuild |
| ZIP/PDF build cost on large batches | Worker-side, async, retryable; batch size limit (setting, default 200) |
| Removing sequential phase ordering surprises HR | Behaviour change called out in release notes; phase `order` still drives display |
| Phase reorder collides with the unique active-order index | Three-step migration through a temporary order, guarded against admin-reordered installs (§15 step 3b) |

**All open questions are resolved** (Revision 2, recorded in the header): OQ-1 → business order
Security · Driving · Medical, Medical last as the final external approval; OQ-2 → client-side
navigation provider fed by the counters endpoint, stages stay business data and never become
Platform Applications; OQ-3 → placement editing stops at Offer Acceptance, with revise / withdraw
/ re-accept as the only path afterwards so the accepted snapshot remains the legal source of truth.

## 19. Explicitly out of scope

Job requisitions; candidate self-service portal; interview scorecard/competency templates; offer
e-signature; calendar/room integration for scheduling; automated candidate ranking; bulk
operations for Employees/Leave/Contracts (infrastructure only, per RW17); post-hire changes
(owned by the Employee module's personnel actions).

---

## 20. Implementation rules — hard invariants (I1–I8)

Recorded with the freeze (Revision 2.1). These constrain **how** the approved design is built;
they change no decision above. Every one is verified by a test named in §17, and a violation is
a blocking review finding — not a judgement call.

### I1 — One source of truth

Workflow state is **never duplicated**. There is no `currentStage` field, no status mirror, no
cached stage cursor. The current state of any stage is **derived from the latest active attempt**
(`max(attempt)` where `supersededAt === null && isDeleted === false`), through one shared resolver
used by every gate, queue, counter and DTO — never re-implemented per feature.

Historical attempts are **read-only**: the repository update seam rejects any write to a record
carrying `supersededAt`, except the supersede marker itself (RW13/A8). The only intentionally
denormalized values remain the ones that already exist for display and scoping — `applicantCode`,
`applicantName`, `branchId` (scope), `placementLabel` — and each has exactly one writer.

### I2 — Everything is event-driven

**Every** workflow action emits its domain event, at the boundary of the service method that
performed it, after the state change, with a versioned payload (ADR-008):

| Action | Event |
|---|---|
| Placement changed | `hr.applicant.placementChanged` |
| Returned to a previous stage | `hr.applicant.returnedToStage` |
| Screening decided | `hr.screening.decided` |
| Interview scheduled / started / completed / cancelled | `hr.interview.scheduled` · `.started` · `.completed` · `.cancelled` |
| Evaluation approved / rejected | `hr.evaluation.approved` · `hr.evaluation.rejected` |
| Batch generated / issued / returned / closed | `hr.evaluationBatch.generated` · `.issued` · `.returned` · `.closed` |
| Offer created / sent / accepted / rejected / withdrawn | `hr.jobOffer.created` · `.sent` · `.accepted` · `.rejected` · `.withdrawn` |
| Applicant hired | `hr.applicant.hired` |

Existing event names are kept and **added to, never renamed** (`hr.evaluation.decided` continues
to fire alongside the new `approved`/`rejected` pair for one release, so current subscribers keep
working). Emission is fire-and-forget through the bus and never blocks or fails the business
operation; the timeline write (I5) is the durable record.

### I3 — Performance: one aggregation, no N+1

The recruitment dashboard and **all** navigation counters are produced by **one aggregation
pipeline** — a single round trip — rooted on `hr_applicants` with `$lookup` into screenings,
interviews, evaluations, offers and employees, and `$facet` fanning out every stage bucket at
once. No per-stage query, no per-phase query, no loop issuing queries.

Across the module: **no N+1 anywhere**. Queues resolve their display data through the existing
denormalized fields or one batched `$in` lookup per page — never one query per row. Bulk
operations load their targets in a single `$in` query before the per-item loop. Every new query
path is backed by an index named in §10, and the PR includes an `explain()` check that the
counters pipeline and every stage queue use one.

### I4 — Bulk operations are transactional and fully audited

Each item in a bulk operation executes **inside its own transaction** (`unitOfWork`): its state
change, audit entry, domain event and timeline entry all commit together, or none of them do.
A failing item rolls back completely and is reported in the partial-success envelope (RW17) —
it can never leave a half-applied record, an orphan audit row or an event without a state change.

The bulk operation **itself** also records one audit entry — actor, action, requested ids,
succeeded/failed counts, reason — so an approval of forty candidates is auditable both as forty
individual decisions and as the single administrative act that produced them.

> Per-item atomicity (not all-or-nothing across the selection) is the deliberate reading: it is
> what makes the approved partial-success envelope in RW10/RW17 possible. If a future decision
> wants a whole selection to fail as one unit, it is a one-line change to wrap the loop.

### I5 — The timeline is the single history

`hr_recruitment_timeline` is **the** chronological history of an applicant. Every screen that
shows history — applicant detail, stage details, batch detail, the Electronic Employee File,
the employee profile's recruitment section — **reads from it**. No screen keeps, derives or
re-assembles a parallel history, and the Employee File's hand-rolled milestone derivation is
deleted rather than left alongside (RW14).

One writer: `recruitmentTimeline.record(...)`. A workflow transition that does not write a
timeline entry is an incomplete implementation.

### I6 — API consistency: no follow-up refresh

Every workflow endpoint returns, in one response:

```ts
{ data: <the updated aggregate DTO>,
  workflow: WorkflowStateDto,        // derived current state (I1): stage, bucket, placement,
                                     // available actions, counters delta
  timeline: TimelineSummaryDto }     // the entries this action produced + the latest N entries
```

The frontend never issues an extra request to learn what just happened. Bulk endpoints return the
same envelope per succeeded id plus the aggregate result. Read endpoints (`GET`) are unchanged.

### I7 — UI consistency

Every recruitment table is the shared `DataTable` with the shared `useTableSelection` +
`BulkActionBar` (RW17). No bespoke table, no bespoke selection state, no per-page bulk toolbar.
A deviation requires a recorded justification in the PR description; "it was quicker" is not one.
Filters use the shared `FilterBar`, states use the shared empty/error/loading states, and every
new string ships with `ar` + `en` keys.

### I8 — Backward compatibility: automatic migration

Existing applicants migrate **automatically at boot** — the idempotent migration in §15, run by
the kernel on every start, with no manual step, no script to remember, no downtime window and no
operator action of any kind. Every applicant currently mid-pipeline keeps its exact position.

**Existing history stays accessible exactly as before**: no record is rewritten, no id changes,
every current endpoint keeps its path and response shape, every existing deep link resolves, and
every current permission keeps working (RW7's superset rule). The migration is verified by an
integration test that boots against a database seeded with pre-refactor documents, asserts the
pipeline still resolves to the same stage for every applicant, and re-runs the migration to prove
idempotency.

### I9 — Timeline identity and correlation

Every timeline entry carries **three** ids, each with exactly one job:

| Field | Job |
|---|---|
| `eventId` | The entry's own **immutable public identity** — assigned once at write, time-sortable, never reused, never changed, never recycled by a repair run. Deep links and client caches key on it. |
| `correlationId` + `correlationType` | The **episode** the entry belongs to. Entries that describe one business happening share them, so the UI groups and labels without inspecting event types. |
| `sourceKey` | Internal **idempotency/repair** key (deterministic from the source record + type). Uniquely indexed so the reconciliation task (I5) can rebuild a missing entry without ever duplicating one. Never shown. |

An episode is the subject the events are about, so `correlationId` is that subject's id and
`correlationType` names its kind:

```
correlationType: placementChange     correlationType: interview
correlationId:   <change id>         correlationId:   <interview round id>
├── branchChanged                    ├── interviewScheduled
└── positionChanged                  ├── interviewStarted
                                     └── interviewCompleted
```

The same holds for `evaluation` (opened → scheduled → decided), `batch` (added → issued →
resultRecorded), `offer` (drafted → sent → accepted), `screening`, `return` and `hire`. Filtering
by `correlationType` gives "show me all interview activity"; grouping by `correlationId` renders
one collapsible card per round, batch or offer — no client-side type-sniffing.

### I10 — One status enum per workflow object; no boolean state flags

Every workflow object exposes **exactly one** status enum. There are no `isScheduled` /
`isStarted` / `isCompleted` / `isActive` booleans anywhere — in the model, the DTO, or the query
layer — because they permit combinations the domain does not have.

| Object | The single enum |
|---|---|
| Interview | `waiting` · `scheduled` · `inProgress` · `completed` · `cancelled` |
| Evaluation | `waiting` · `approved` · `rejected` · `cancelled` |
| Job Offer | `waiting` · `draft` · `sent` · `accepted` · `rejected` · `withdrawn` · `expired` · `superseded` |
| Screening | `waiting` · `accepted` · `rejected` · `cancelled` |
| Applicant | `new` · `hired` · `rejected` · `withdrawn` |

> **Correction to this table.** It was written before I11 made `waiting` a real persisted record
> and before a lifecycle exit began closing open stages. `cancelled` on Screening and Evaluation
> is that closure (recorded under "I11 completion" above); `waiting` on Job Offer is the
> materialized record; `hired` on Applicant is the lifecycle terminal the engine writes. The
> enums below are what the code holds, and the two paragraphs that follow are corrected with them.

Consequences, all applied:

- **The status enum IS the queue vocabulary.** The separate bucket enums drafted in RW15 are
  deleted; stage tabs, list filters and counter buckets all use the status enum. `waiting` means
  *the next action has not been taken*, and — corrected by I11 — it is a REAL PERSISTED VALUE on a
  real row, not a derivation over rows that do not exist. The original wording here ("derived at
  the stage level and never persisted") is what I11 overturned.
- **`pending` → `waiting`** on both Evaluations and Screenings — across model, DTO and
  `decisionHistory[]` — with an idempotent boot migration rewriting stored values (I8: automatic,
  no manual step). `pending` is still accepted as a query-parameter alias for one release so
  existing links keep working.
- ~~**Where a value is derived, it is never persisted.**~~ **Superseded by I11.** This clause
  restricted the interview schema to `scheduled · inProgress · completed · cancelled` on the
  grounds that `waiting` meant "no round exists yet". I11 replaced that reading: the round is
  materialized the moment the candidate reaches the stage, so `waiting` is a stored value like any
  other and the schema enum is the full `INTERVIEW_STATUSES`. One vocabulary, all of it persisted.
- **Job Offer gains `superseded`** — what a return-to-stage sets on an active offer (RW13), which
  is more truthful than the withdrawal it used to record. `expired` is **kept**: the automatic
  expiry sweep is live behaviour, and the approver's list was illustrative, not a removal.
- **`JobOfferDoc.active` is deleted.** The "at most one live offer per applicant" invariant moves
  to a partial unique index on `status: { $in: ['waiting', 'draft', 'sent'] }` (the live set once
  I11 makes `waiting` a real record), so the invariant is enforced by the status itself rather
  than by a flag that could disagree with it. The `active` query filter is replaced by filtering
  on those statuses.
- **`placementEditable` is deleted** from the applicant and workflow DTOs. Capability belongs in
  `availableActions[]`, which already carries `enabled` + `reason`; a duplicate boolean would be a
  second source of truth (I1).
- **Supersede is a timestamp, not a flag**: `supersededAt` (with `supersededBy`,
  `supersededByReturnId`) carries when and by whom. No `isSuperseded` boolean is ever introduced;
  callers test the timestamp.

### I11 — `waiting` is an explicit, persisted status; every stage always has a record

**This supersedes the derived-`waiting` treatment in I10.** Absence of a record must never carry
meaning. The workflow engine, counters, bulk actions, reporting, timeline, permissions, filtering
and any future automation all read **explicit state in data**, never "no row found".

| Object | The single enum (all values persisted) |
|---|---|
| Screening | `waiting` · `accepted` · `rejected` |
| Interview | `waiting` · `scheduled` · `inProgress` · `completed` · `cancelled` |
| Evaluation | `waiting` · `approved` · `rejected` |
| Job Offer | `waiting` · `draft` · `sent` · `accepted` · `rejected` · `withdrawn` · `superseded` · `expired` |

**Materialization.** A stage record is created in `waiting` the moment the candidate reaches that
stage — by one engine method, `ensureStageRecord()`, which is the only creator:

| Trigger | Materializes |
|---|---|
| Applicant registered | the Screening record (`waiting`) |
| Screening accepted | the first interview stage's record (`waiting`) |
| Interview stage *N* passed | stage *N+1*'s record (`waiting`) |
| Interview round cancelled | a new attempt at the same stage (`waiting`) |
| All interview stages cleared | one record per **applicable** evaluation phase (`waiting`) |
| HR moves the candidate to Job Offer — or the candidate clears the last evaluation that applies to them (A28) | the Job Offer record (`waiting`) |
| Return to an earlier stage (RW13) | the target stage's new attempt (`waiting`) |

Materialization is idempotent — it is the attempt-unique index plus a find-or-create, so a retry,
a concurrent request and the migration all converge on the same single record.

**Clearing the checks is a move (A28, 2026-11-15).** The owner: «هنشيل الجزء اللي فوق دا خالص و
هنخلي الجزء اللي تحت هو البيدج … اي حد يخلص كشف الطبي يظهر فيه الحاله ك جاهزون لعرض العمل».
- **The move.** Approving an evaluation that leaves the candidate with every applicable check
  approved moves them to the Job Offer stage, exactly as HR's hand move does: `movedToOfferAt`,
  the audit, `ApplicantMovedToOffer`, and the `waiting` offer row. The move is recorded as made by
  whoever decided that last check (`applicantService.moveToOfferOnceCleared`).
- **The boot backfill.** `evaluationService.moveClearedApplicantsToOffer`, run from the HR seed,
  moves the candidates who cleared their checks before this release and were never moved. It is
  idempotent.
- **The page.** «عروض العمل» is one table. The «جاهزون لعرض عمل» queue above it is gone.
  - A `waiting` offer reads «جاهز لعرض العمل», with «عرض» («اكتب العرض» until 2026-12-30) on its row.
    That opens the form with the candidate fixed (`from=queue`).
  - «قبول» and «رفض» are on every row still under way (owner, 2026-12-30): `waiting`, `draft` and
    `sent` all move to `accepted`, or to `rejected` with a reason. An offer with terms is accepted as
    written. One without is written in the same transition from the offer defaults — starting that
    day, three months' probation — with the job, department or branch the placement lacks sent as
    `placement`; without them it is refused. That takes `jobOffer.create` too.
  - «قبول المحدد» and «رفض المحدد» do the same for everybody ticked: `POST /hr/job-offers/bulk-respond`
    (`jobOffer.respond`), `{ action: 'accept'|'reject', ids, reason?, placements? }`, partial success as
    every bulk action. The screen keeps accepting closed until each has a branch, a department and a job.
  - The table filters by status, department (the company's department, standing for its branch
    copies), job, branch, and «النشطة فقط» (`waiting`, `draft`, `sent`).
  - Until the offer is written, branch and department come from the candidate's placement, then
    from the applicant's mirrored axis; job comes from the placement.
  - `GET /hr/job-offers/awaiting` is still served, but the page no longer reads it.

**«اكتب العرض» opens filled in (A28, 2026-11-15).** The owner: «عاوزو يجيب المسمي الوظيفي و الاداره و
الفرع و المدير المباشر اوتوماتيك … نوع التوظيف هيبقا by default دوام كامل … الراتب … المسميات
الوظيفيه». `GET /hr/job-offers/defaults?applicantId=` (`jobOffer.create`) returns what the form
starts from, and every value stays editable.
- **Job, department, branch and section** come from the candidate's placement. Department and
  branch fall back to the applicant's own.
- **The direct manager** is the effective manager (an acting manager inside their window, else the
  manager) of the section, else the department, else the branch.
- **«دوام كامل»** is the starting employment type.
- **The salary** is the job's «الراتب الثابت». Every active job's fixed salary is sent too, so the
  salary follows the job when HR changes it, until the salary is typed by hand.
- **The job is a type-ahead** (`Combobox`): a few letters list the matching jobs. The department
  lists only the chosen branch's departments.
- **A manager with no account** is typed by name (`terms.managerName`) when no system user
  matches. The offer shows the name. It is never notified, and it is not linked as the employee's
  manager, which takes a `managerId`; a `managerId` set beside a name wins.
- The placement's section is carried into the terms while the department stays the placement's.

**Consequences, all applied:**

- **`INTERVIEW_RECORD_STATUSES` is deleted.** There is no persistable subset: `waiting` is stored
  like any other value, and the schema enum accepts the full list.
- **Fields a waiting record cannot yet have become nullable** — the same draft-permissive
  treatment the Contracts module already uses: `interview.scheduledAt`, and on the offer both
  `terms` and `code`. The offer number is allocated when the record leaves `waiting` for `draft`,
  and its unique index becomes partial on `code: { $type: 'string' }`. Completeness is enforced at
  the transition that needs it (schedule requires a date; send requires terms), never at creation.
- **The derived "awaiting" read models disappear.** `listAwaiting*` for screening, interviews and
  offers become ordinary `status: 'waiting'` queries against real rows, and their bespoke DTOs are
  retired. One list endpoint per stage, one vocabulary, one code path.
- **Counters get simpler and faster (I3).** The single aggregation now groups stage records by
  `status` — no eligibility derivation, no cross-collection `$lookup` to discover who *should*
  appear. `waiting` counts are a plain index-served count.
- **Employees Ready stays data-driven too**: it is `offer.status === 'accepted'` with
  `offer.hiredEmployeeId === null`, and the offer records `hiredEmployeeId` at hire. The queue is
  read from facts on the offer, not from the absence of an Employee.
- **Migration (I8) materializes the backlog.** The boot migration walks every live applicant,
  resolves the stage they currently stand at from their existing records, and creates the missing
  `waiting` rows — automatically, idempotently, with no manual step. An applicant mid-pipeline
  keeps their exact position and simply gains the explicit row that position always implied.

### I12 — Stage ownership: one active record per attempt, always idempotent

The invariant, enforced by the database rather than by application care:

```
(applicantId, stageId, attempt)  UNIQUE  where supersededAt = null AND isDeleted = false
```

Per collection, `stageId` is the stage's natural discriminator — the interview `stageId`, the
evaluation `phaseId`, and nothing at all for the two singleton stages (screening, offer), whose
index is `(applicantId, attempt)`. A completed attempt and the next `waiting` attempt coexist
happily; two live rows for the same attempt cannot exist at all.

**`ensureStageRecord()` is idempotent by construction.** It is a single atomic
`findOneAndUpdate(..., { upsert: true, $setOnInsert })` keyed on the invariant above — not a
read-then-write — so a retried request, two concurrent transitions and the boot migration all
converge on the same one row. The unique index is the second line of defence: on a duplicate key
the engine re-reads and returns the existing record rather than failing the operation. A record
is therefore never created by accident, and never twice.

### I13 — One workflow engine owns every transition

**No stage service may write a status.** Interview, Evaluation, Offer, Screening, Hiring — none of
them set `status`, `attempt` or `supersededAt`. Every transition goes through
`recruitmentWorkflowEngine.transition()`, which is the only component permitted to move a record
between states:

```
waiting → scheduled → inProgress → completed        (interview)
waiting → approved | rejected, approved → waiting    (evaluation)
waiting → draft → sent → accepted                    (offer)
new → hired                                          (applicant, at employee creation)
```

The engine owns the legal-transition table, and **every side effect originates there**: the
timeline entry, the audit record, the domain event, the counter invalidation, the notification,
and the automatic materialization of the next stage's `waiting` record (I11). A stage service
keeps its own domain work — panel membership, file uploads, offer terms, batch items — and calls
the engine for the state change.

**Enforcement is mechanical, not conventional.** The shared update seam on every stage repository
rejects `status`, `attempt`, `supersededAt` and `placementSnapshot`; the only path that may set
them is `applyTransition()`, which requires an engine-held token. A unit test asserts that a
direct status patch throws, so a future module cannot bypass the workflow rules even by mistake.

**Consequence — the applicant gains a `hired` status.** "Accepted → Hired" is a real workflow
transition, and today an applicant who became an employee stays `new` for ever: their outcome is
readable only by looking for an Employee row elsewhere, which is precisely the inference I11
removes. `APPLICANT_STATUSES` becomes `new · hired · rejected · withdrawn`; the engine performs
`new → hired` at employee creation, and the boot migration backfills candidates who already have
an Employee.

### I14 — Lifecycle is separate from workflow

The applicant's status is the **final business outcome**, nothing else:

```
Applicant   new · hired · rejected · withdrawn
```

Stage objects keep their own independent enums (I10/I11). The engine orchestrates stage
transitions, and touches `applicant.status` **only when a true lifecycle event occurs** — never as
a side effect of a stage moving.

**The complete set of lifecycle events.** Nothing else may write `applicant.status`:

| Event | Transition | Raised by |
|---|---|---|
| Employee created | `new → hired` | the hire (not a stage transition at all) |
| Permanent rejection | `new → rejected` | a stage decision that ends the candidacy |
| Withdrawal | `new → withdrawn` | the candidate withdrawing |
| Reactivation | `rejected \| withdrawn → new` | an explicit, reasoned HR action, or the correction of the last rejection that kept them out |

**Which stage transitions raise a lifecycle event — and which deliberately do not:**

| Stage transition | Lifecycle effect |
|---|---|
| screening → `rejected` | permanent rejection |
| interview → `completed` with outcome `failed` | permanent rejection |
| evaluation → `rejected` | permanent rejection |
| interview → `completed` with outcome `passed` | **none** |
| offer → `rejected` (the candidate declined) | **none** — declining an offer is not a rejection of the person; HR may re-offer |
| offer → `withdrawn` / `expired` / `superseded` | **none** |
| offer → `accepted` | **none** — the hire is its own event |
| **return to a previous stage (RW13)** | **none, ever** |

**Consequences, all applied:**

- **Return-to-stage never touches the lifecycle.** Where a returned candidate is currently
  `rejected`, the operation performs an explicit *reactivation* lifecycle event alongside the
  stage move — two separately validated, separately recorded transitions, never one dragging the
  other.
- **Correcting a rejection brings the candidate back** (owner, 2026-12-28: «عايز إمكانية تغيير القرار
  للمتقدمين إذا تم رفضه»). A correction used to change the stage record only and leave the candidate
  `rejected`, with no screen that could raise the reactivation. Now, at any of the three stages:
  - The correction is a stage transition with its reason, and the reactivation is a lifecycle event of
    its own beside it, with the same reason. The stages they were in reopen on a new attempt; a round
    or a check passed since is not asked for again, and the next stage opens if it never had.
  - Somebody rejected at more than one stage stays out until the last of those decisions is corrected.
    `WorkflowStateDto.rejections` lists the ones that stand.
  - It works however far they had gone. For a candidate the rejection put out, the closed stages after
    it are the rejection's own work, not somebody acting on the earlier decision (D7).
  - It is refused, with nothing changed, while the same person is active under another application
    (`APPLICANT_ALREADY_ACTIVE`).
  - Somebody a correction left `rejected` before this rule is returned with «استعادة». Like any
    reactivation, it moves them to the Job Offer stage if every check is already approved.
  - A check that was out in an open batch reopens in that batch: the item follows to the new attempt.
- **Stage services stop calling `markRejectedBy*`.** Those paths become engine-raised lifecycle
  events, so the applicant aggregate has exactly one writer for its status (I1/I13).
- **The dependency direction is one-way.** Workflow reads lifecycle to gate itself (a withdrawn
  candidate gets no new stage records); lifecycle never reads stage state to decide what it is.
  Reporting, analytics and rehire ask `applicant.status` and get an answer that does not shift
  because someone rescheduled an interview.

### I15 — Every transition publishes one immutable domain event; consumers do the rest

The engine's job is exactly three things: **validate** the transition, **update the aggregate
atomically**, **publish one event**. It performs no side effects of its own. Timeline, audit,
notifications, counters, navigation badges, file generation, integrations, analytics and any
future workflow or automation engine are **consumers** that react to the published fact.

**No consumer may modify workflow state.** Events are append-only facts, not commands; a consumer
that needs a state change raises a new intent through the engine like any other caller.

**One event per transition**, named for what happened:

| Transition | Event |
|---|---|
| a stage record is materialized (I11) | `hr.recruitment.stageEntered` |
| a stage record is superseded by a return (RW13) | `hr.recruitment.stageLeft` |
| screening decided | `hr.screening.accepted` · `.rejected` · `.redecided` |
| interview | `hr.interview.scheduled` · `.started` · `.completed` · `.cancelled` · `.redecided` |
| evaluation | `hr.evaluation.approved` · `.rejected` · `.redecided` · `.reopened` |
| offer | `hr.jobOffer.created` · `.sent` · `.accepted` · `.rejected` · `.withdrawn` · `.expired` · `.superseded` |
| lifecycle (I14) | `hr.applicant.hired` · `.rejected` · `.withdrawn` · `.reactivated` |

A transition never emits two events: the state it left travels as `from` in the payload, so
consumers never have to correlate a pair or dedupe. Several transitions may share one name when
they are the same fact (rejected→new and withdrawn→new are both a reactivation).

**How this preserves I4 and I5 — the transactional outbox.** Making the timeline a consumer would
otherwise weaken the guarantee that a state change and its history commit together. So the event
is itself durable: the engine writes **the aggregate change and the event record in one
transaction** to an append-only `hr_recruitment_events` collection, and a dispatcher publishes to
subscribers after commit.

- **I4 holds**: the atomic unit is (aggregate + event). A bulk item either commits both or
  neither; nothing can half-apply.
- **I5 holds**: the timeline is a projector over durable events, and because every event carries
  its immutable `eventId` the projection is idempotent and replayable. The reconciliation task
  becomes a replay of unprojected events rather than a re-derivation from aggregates.
- **A consumer failing never corrupts the workflow**: notifications or analytics can be down and
  the pipeline still advances, with their work replayed when they recover.

**The engine is deterministic**: given the same aggregate and the same command it always produces
the same transition and the same event, with no I/O beyond its own transaction. Everything that
varies — who gets notified, what gets rendered, which dashboard updates — lives in consumers and
can change without touching the recruitment domain.
