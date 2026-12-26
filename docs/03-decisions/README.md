# Architecture Decision Records (ADRs)

Every significant architectural decision is recorded here: the context, the decision, the
alternatives rejected, and the consequences we accept. ADRs are **immutable** — to change a
decision, write a new ADR that supersedes the old one.

**Format:** Status · Context · Decision · Alternatives considered · Consequences.
**Numbering:** sequential, never reused.

| ADR | Title | Status |
|---|---|---|
| [ADR-001](ADR-001-modular-monolith.md) | Modular monolith on a platform kernel | Accepted |
| [ADR-002](ADR-002-monorepo.md) | Monorepo with npm workspaces | Accepted |
| [ADR-003](ADR-003-layered-feature-architecture.md) | Feature-based structure with Controller → Service → Repository layers | Accepted |
| [ADR-004](ADR-004-permission-based-authorization.md) | Permission-based authorization (roles are only bundles) | Accepted |
| [ADR-005](ADR-005-mongodb-mongoose.md) | MongoDB + Mongoose with module-prefixed collections | Accepted |
| [ADR-006](ADR-006-jwt-refresh-tokens.md) | JWT access tokens + rotating refresh tokens with reuse detection | Accepted, amended 2026-12-23 (the previous token stays good until the new one is exchanged); its revocation bound, for data already on an enrolled phone, superseded in part by ADR-043 when accepted |
| [ADR-007](ADR-007-zod-validation.md) | Zod validation at every boundary; types inferred from schemas | Accepted |
| [ADR-008](ADR-008-event-bus.md) | Typed event bus + outbox for inter-module communication | Accepted |
| [ADR-009](ADR-009-bullmq-jobs.md) | BullMQ worker process for all long-running work | Accepted, amended 2026-12-23 (schedules are BullMQ job schedulers) |
| [ADR-010](ADR-010-file-storage.md) | File metadata in MongoDB, binaries behind a StorageAdapter | Accepted |
| [ADR-011](ADR-011-workflow-engine.md) | Configurable workflow engine as data, not code | Accepted; approval-integration bullet superseded by ADR-041 |
| [ADR-012](ADR-012-logging-audit.md) | Three log streams: audit, activity, system (Pino) | Accepted |
| [ADR-013](ADR-013-frontend-state.md) | TanStack Query for server state, Redux Toolkit for session/UI state | Accepted |
| [ADR-014](ADR-014-ocr-independent-service.md) | OCR as an independent, provider-pluggable service | Accepted |
| [ADR-015](ADR-015-single-organization-model.md) | Single-organization, multi-branch model (Branch is the primary scope) | Accepted |
| [ADR-016](ADR-016-optional-position-requisition-linkage.md) | Job Positions & Job Requisitions are OPTIONAL for applicants (Talent Pool) | Accepted, amended 2026-08-24 (P-ORG-1 merged Job Positions away; the requisition rule stands) |
| [ADR-017](ADR-017-platform-identity-and-access-control.md) | Platform Identity & Organizational Access Control (hierarchical scopes, employee-linked logins, branch-based employee code) | Accepted |
| [ADR-018](ADR-018-automation-engine.md) | A provider-backed Automation Service, alongside (not replacing) the Workflow Engine | Accepted |
| [ADR-019](ADR-019-reference-pickers-search-not-load-all.md) | Reference pickers search the server; they never load the whole catalog | Accepted; rules 4–5 superseded for vehicle-code pickers by ADR-037 |
| [ADR-020](ADR-020-shared-file-storage.md) | Shared file storage for a multi-service deployment (object store, not a local disk) | Accepted |
| [ADR-021](ADR-021-it-asset-custody-and-history.md) | IT asset custody is an append-only event chain, not a status field | Accepted, amended 2026-11-11 (a transfer — and the move to another branch — writes its audit after its commit) |
| ADR-022 | Help-desk SLA & ticket lifecycle placement | **Reserved, unwritten** |
| [ADR-023](ADR-023-entity-derived-file-authorization.md) | File authorization is derived from the owning entity, not from the file | Accepted |
| [ADR-024](ADR-024-minimal-spare-parts-ledger.md) | The spare-parts ledger is a store record, not inventory accounting | Accepted; its boundary section superseded in part by ADR-050 |
| [ADR-025](ADR-025-sweep-announcement-marks.md) | Sweep announcements are marked in their own collection, not on the record | Accepted |
| [ADR-026](ADR-026-role-administration-guards.md) | Administering roles cannot exceed the administrator | Accepted |
| [ADR-027](ADR-027-external-identities.md) | People outside the company get ECMS accounts, confined to one surface | Accepted |
| [ADR-028](ADR-028-active-branch-narrowing.md) | One control in the command bar narrows the whole application to a branch | Accepted |
| [ADR-029](ADR-029-realtime-invalidation-over-the-audit-chokepoint.md) | Realtime screens by invalidation signals over the audit chokepoint | Accepted |
| [ADR-030](ADR-030-requisition-names-its-placement.md) | A Job Requisition names the placement it wants filled — there is no vacancy entity | Accepted |
| [ADR-031](ADR-031-org-units-defined-once-declared-per-branch.md) | A department is defined once for the company and declared per branch — the rows stay, because `departments._id` is a data scope | Accepted; superseded in part by ADR-038 (new rows linked when created) |
| [ADR-032](ADR-032-delegated-grants-per-site.md) | A manager hands out, per unit, what they hold there — reach is a set of units (whole branches, department copies) per permission key; a delegated grant is a list of keys for one account over one department in one branch, or a whole branch, and the ceiling compares units, not ranks | Accepted (amended) |
| [ADR-033](ADR-033-outbound-http-one-door.md) | Outbound HTTP leaves through one guarded door — host allowlist, private-address refusal, redirects judged per hop, and a guard spec that forbids a bare `fetch` anywhere else | Accepted |
| [ADR-034](ADR-034-audited-reveal-of-a-sealed-value.md) | A sealed value a person may see is revealed by an audited `POST …/reveal` under its own key that must reach the record — never a `GET`, never a DTO field, never cached; every call audited, even when nothing is stored | Accepted; one open exception noted 2026-12-22: the fuel card's PIN (DB-6) is still read by an unaudited `GET` |
| [ADR-035](ADR-035-passkey-sign-in.md) | Sign-in with a passkey (fingerprint / Face ID): discoverable, user-verifying, attestation none; counts as the second factor (amends R13); staff and opted-in external modules (gold customers), never applicants; RP ID from configuration; password + TOTP step-up to add one; single-use server challenges; every password-path barrier kept; reset/suspend/archive remove passkeys | Accepted; §9 superseded by ADR-036; §6–§8, for the offline local unlock only, superseded in part by ADR-043 when accepted |
| [ADR-036](ADR-036-passkey-switch-keeps-own-list-and-removal.md) | With passkeys switched off, the server refuses sign-in, adding and renaming; people can still see and remove their own (`GET` answers `meta.enabled`) | Accepted |
| [ADR-037](ADR-037-vehicle-code-pickers-list-every-active-car.md) | A vehicle-code picker lists every car it may offer — the owner's «لازم تظهر كلها»; still paged on the wire (`fetchWholeCatalog`), `{ id, code }` rows outside Fleet | Accepted |
| [ADR-038](ADR-038-job-titles-placed-in-the-structure.md) | A job title names where it sits in the company structure — a department, or a section of it, several allowed — descriptively (enforces nothing, counts nothing), keyed on the company catalog entries, written from the job form and the org chart alike; filled once per department from where holders sit; new department and section rows are linked when created | Accepted; supersedes ADR-031 in part |
| [ADR-039](ADR-039-inactivity-window-is-a-setting.md) | The inactivity sign-out window is the organization setting `auth.session.idleMinutes` («الدخول وكلمات المرور»), default 30, from 10 to 1440 minutes, no off switch; a renewal is judged by the longer of the setting and the window its screen was last told (`sessions.idleMinutesTold`); only a person's renewal moves `lastUsedAt` (`presence: false` for a request's); the `SESSION_IDLE_MINUTES` variable is retired | Accepted |
| [ADR-040](ADR-040-supplier-registry-module-owned-with-a-seam.md) | The supplier registry is Administrative Affairs' own `administration_suppliers`, not a platform registry yet; IT and Fleet are untouched now and read it later through a platform seam on the directory pattern; `it_vendors` and Fleet's workshop rows join only on an owner GO, by an operator-run command that keeps the ObjectId of every row with no duplicate (a merged near-duplicate's references are re-pointed and it stays as a tombstone); insurers, fuel companies, the traffic authority and Fleet's free-text vehicle-contract suppliers stay where Fleet keeps them | Accepted |
| [ADR-041](ADR-041-money-approvals-on-the-platform-engine.md) | Money approvals on the platform engine: it records the approvals contract (a stateless engine over chains stored as data; the host owns its trail, status and write), replacing ADR-011's "the engine holds the transition"; no chain and no staffed rung are answers of their own (`noChain`, `unstaffed`), never "approved", and an empty rung is passed only on the way to a staffed one (OD-19); the host pins its chain at submission in `approvalWorkflowId` and `approvalChainShape` (the rungs in the chain row's own schema) and hands the pin to the engine; only grants in force decide; an override decides only within its reach, one rung at a time, by the rung's level; the after-commit audit is opt-in per request type, so HR leave keeps the engine's row; only `active` accounts staff a rung; a chain save names only its type's keys and the chain row and version it replaces, and a stored rung with another key is unstaffed; requests in flight read their chain live, with no backfill; the engine enforces no separation of duties; value bands need no engine change | Accepted |
| [ADR-042](ADR-042-weapon-licences-leave-the-employee-record.md) | Weapon licences leave the employee record: the Security module owns weapon-licence data in full, and HR's `officer.weaponLicense` fields are retired (expand → migrate → contract) | Accepted |
| [ADR-043](ADR-043-offline-copy-on-an-enrolled-phone.md) | Offline use on an enrolled phone: every employee, in the installed app, may turn on a locked, read-only copy of their own allow-listed data (plus the leave-type catalog that labels it), encrypted in IndexedDB `ecms-offline` (HPKE base mode, RFC 9180, built on WebCrypto), for 72 hours from the server's time at the last authenticated contact (`OFFLINE_MAX_HOURS`, a constant); each record carries its entry's shape version, not the build; the offline open is a local unlock (the passkey unlock by WebAuthn PRF, or a six-digit PIN set with the password and TOTP step-up), never a sign-in or a session; a per-phone offline grant, a record checked anonymously before any unlock, carries revocation to the phone at its next contact; only decisions about a phone or an account revoke a grant, never the close of one session by itself, and no wipe is decided from a refresh code; lock is not wipe, and each event removes a stated part of the copy; one copy per phone, one wipe function that spares `ecms-attendance`; the switch `auth.offline.enabled`, off until the phone trial passes (OM10); `sw.js` replaces its cached shell only once the new shell's assets are cached; one closed send queue («بانتظار الإرسال», "Waiting to send") holding only the self-service attendance regularization, sent from an open page with a live session and made replay-safe by a per-entity `clientRequestId` | Proposed — accepted once its S0 results show the passkey unlock working for at least half of the staff (its other two conditions hold: the owner answered the offline-mode design's §8 Q6 and confirmed how his Q1 and Q2 answers are read on 2026-12-01, and its design review has run with the design brought in line); supersedes ADR-006 (revocation bound) and ADR-035 §6–§8 (local unlock) in part when accepted |
| [ADR-044](ADR-044-mutations-fail-offline.md) | Every mutation fails at once when there is no network (`defaultOptions.mutations.networkMode = 'always'`), and is never paused or replayed; `OFFLINE` is said only for a request that never left, a write that lost its answer reads `OUTCOME_UNKNOWN` and is never worded as not done, both recorded by the api client as the request is sent; the session bootstrap query sets `'always'` itself, and so does every query with nothing cached, while a query that holds data pauses on it; a connectivity store (`offline`, `unreachable`, `online`) drives TanStack's `onlineManager`, and a request with no answer only starts the `/health/live` probe, whose silence alone leaves `online`; query error toasts give way to one banner while not online; no call site sets its own `networkMode` (a source guard); a write the page makes on its own declares its own `onError`; the only write that waits is ADR-043's send queue | Accepted 2026-12-01, after its design review — engineering-only (OM7, and groundwork for ADR-043); it did not wait for ADR-043 |
| [ADR-045](ADR-045-software-stack-checks-reach-public-registries.md) | The software check behind «البرمجيات والإصدارات» (`/system/stack`) reaches exactly three public sources — `registry.npmjs.org`, `pypi.org`, `endoflife.date` — from the worker only (nightly, after a deploy that changed the manifest, and on «فحص الآن»), under a per-call outbound policy no other caller shares; names and versions only leave the system; each call has its own deadline, body cap and one retry; a source that does not answer reads «لم يُفحص», never an error | Accepted 2026-12-14 — engineering-only, with the pull request that builds the page |
| [ADR-047](ADR-047-reporting-lines-on-job-places.md) | A job place on the org chart may carry a reporting line to one place or several, with exceptions per branch; a person's managers are whoever holds the places above theirs, computed when read; leave, absences, punch corrections, reviews and the profile ask one resolver. Supersedes in part ADR-038's «no other flow checks them» | Accepted |
| [ADR-048](ADR-048-client-registry-in-marketing-with-a-seam.md) | The shared Client Registry (BD-003) is owned by a new `marketing` module; Operations' banks, ATM's banks and Gold's companies stay as they are, and a client links to its rows in them through a read-only `platform/clients` seam; merging the lists waits for the owner's GO | Accepted |
| [ADR-049](ADR-049-marketing-prices-the-work.md) | Marketing owns the price list and the one pure rule that reads it, and later the exchange rates and the closed statements; Accounting, when it exists, bills closed statements and does not price again; Operations still computes no money | Accepted |
| [ADR-050](ADR-050-stock-is-a-movement-ledger-owned-by-warehouses.md) | Stock is an append-only movement ledger owned by Warehouses: one writer keeps the balance with the movements in one transaction, never below zero; a mistake is corrected by a later document; IT's two registers stay IT's (extends ADR-024 and supersedes its boundary section in part) | Accepted |

ADR-001…014 were accepted with Milestone 1 approval (2026-07-08). ADR-015 records the
single-organization correction from [Architecture Review 01](../10-reviews/2026-07-architecture-review-01.md),
superseding the multi-company aspects of the Milestone 1 design. ADR-016 records the HR-Foundation
invariant that an applicant need not belong to any vacancy (the Talent Pool). ADR-017 records the
Platform-Identity foundation: hierarchical data scopes (Self→Company), employee-linked login accounts
(username-or-email), and the branch-based, globally-sequenced Employee Code. ADR-018 places the
Automation Service beside the Workflow Engine rather than in place of it. ADR-019 settles how a
picker reads a catalog — by searching it, never by loading it — and records the remaining
convert-to-search debt that the `pageSize` hotfix in PR #117 does not discharge. ADR-020 revisits the
one consequence ADR-010 accepted knowingly — that a local volume ties files to a single service —
which stopped holding when contract PDFs and evaluation-batch packages began being written by the
worker. **Accepted 2026-08-05**; the migration is designed in
[shared-file-storage-design.md](../12-planning/shared-file-storage-design.md) and is scheduled as a
platform sprint of its own, so the decision is settled while the implementation is still ahead.
ADR-021 records the IT custody chain delivered with slice IT-2 — an append-only business history
that is deliberately *not* the audit trail, because a record that settles a dispute must not inherit
a security log's retention policy. It carries the number the
[IT design](../12-planning/it-module-design.md) §14 reserved as 020 before that number was taken;
the module's remaining two ADRs shift to 022 and 023 with it. **ADR-022 is a deliberate, recorded
debt** — IT-3 shipped without it ([IT design](../12-planning/it-module-design.md) §13) — and the
number stays reserved rather than being reused, per the numbering rule above. ADR-023 settles that a
file's authorization comes from the entity it hangs off rather than from the file row. ADR-024 keeps
the spare-parts ledger a store record rather than inventory accounting. ADR-025 gives sweep
announcements a mark collection of their own, so idempotency does not become a flag inside a
business record. ADR-026 records the guards that had to exist before role administration could be
handed to a human: an administrator can neither put a permission into a role nor grant one at a
breadth they do not themselves hold, server-side and with no identity-based exemption. It also
writes down the department/section widening that ADR-017 §1 chose knowingly, which the roles screens
ADR-028 gives the shell the control the gold system had in its top bar and the port had left
behind: an account that sees the whole company can narrow itself to one branch, and the same choice
decides both what it reads and where a new document is filed. It narrows and never widens — the
caller's granted scope is the ceiling — which is why it is a preference rather than a permission.

ADR-027 is the platform's answer to a population it did not have: people who are not employees and
never will be. The gold vault's customers get ordinary ECMS accounts carrying an opaque
`externalSubject` back-reference — `employeeId` with its owner named — and are confined, before
authorization and by default-deny, to their own `/auth` self-service plus the single read surface
their module registered. It is written to be reused: a second module with external users of its own
writes one string. Its **2026-08-26 amendment** is the first exercise of that reuse and the first
dent in "read-only": a subject type may now also declare one WRITE prefix, because the applicant
portal exists so a candidate can upload their own documents. Deny-by-default is untouched — a
subject type that declares no write surface, the gold customer included, is exactly as read-only as
it was.

now warn about but do not change. ADR-026 carries **three appendices** rather than spawning further
ADRs, because each refines a decision it already owns: SA-4 records that effective permissions are a
projection of the enforced answer and never a second authority; SA-5/SA-6 record what "the last
Super Admin" counts — accounts that can sign in, not assignment rows, a correction to the rule as
first shipped — together with the permission matrix's third row state for a key the registry has
forgotten; and SA-7 records the page layer, which groups permissions and **grants nothing**, and why
duplicating a role is a create through the ordinary endpoint rather than an endpoint of its own.
