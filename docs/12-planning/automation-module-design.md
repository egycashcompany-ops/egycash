# Automation Module — Architecture & Design

**Status: FROZEN (Revision 1, 2026-07-29 — approved by the approver).**
Approved for implementation, starting at A-0. Later sections supersede earlier ones wherever they
conflict (§16 > §1–§15). Amendments after the freeze require a new recorded revision.

**Companion ADR:** [ADR-018 — a provider-backed Automation Service](../03-decisions/ADR-018-automation-engine.md)

> **What changed in Revision 1.** The approver resolved all four §14 blockers and added three
> structural requirements: an **Automation Service** that business modules talk to instead of n8n;
> an **`AutomationProvider` interface** so the engine is replaceable; and **templates as versioned,
> importable packages** rather than compiled-in seeds. §16 records the decisions; §2.1, §11 and §13
> are rewritten to match, and supersede their Draft text.

---

## 1. Purpose & scope

A first-class **Automation** module that lets business users automate processes across every ECMS
module, without a developer and without any module knowing automation exists.

```
ECMS
├── HR            ┐
├── Fleet         │  publish events (already do, via ADR-008)
├── Treasury      │
├── Contracts     ┘
└── Automation    ← this module (/automation) — subscribes, orchestrates, calls back
```

**In scope:** the Automation Service and its provider seam (§2.1), the Automation module
(registry, executions, credentials, variables, templates, scheduling, monitoring), the
event→trigger bridge, the callback API surface, credential encryption, the n8n deployment, and the
template catalogue.

**Out of scope, recorded here so it is not assumed:** replacing the Workflow Engine (ADR-011);
letting automations own entity state; exposing n8n's builder to anyone outside ECMS auth; automating
across organizations (ECMS is single-organization, ADR-015).

### 1.1 The boundary against ADR-011 — read this first

ADR-011's Workflow Engine and this Automation Engine are different machines and the difference is
not cosmetic:

- **Workflow Engine** answers *"what state is this entity in, and who may move it?"* It is on the
  write path, inside the transaction, and it is the source of truth.
- **Automation Engine** answers *"what should happen elsewhere because that already happened?"* It
  is strictly downstream of a committed event and owns nothing.

An automation may *request* a state transition by calling the same permissioned, audited endpoint a
human would. It never writes state itself. If this rule is relaxed later, the two engines will
start disagreeing about reality and the audit trail stops being trustworthy — so it is stated as
a rule, not a guideline, and §7 enforces it in the token scope.

---

## 2. Overall architecture

```
                       ┌───────────────────────────────────────────┐
                       │  Browser (React, ECMS session cookie)     │
                       └───────┬────────────────────────┬──────────┘
                    /automation│ REST              iframe│ /api/v1/automation/builder/*
                               ▼                         ▼
   ┌───────────────────────────────────────────────────────────────────┐
   │  ECMS API  (Railway: ecms-api)                                    │
   │                                                                   │
   │   modules/hr · fleet · treasury · …   ← depend ONLY on ▼          │
   │                                                                   │
   │   platform/automation/   ◀── the Automation Service (§2.1)        │
   │     automation.service.ts      the only door for modules          │
   │     automation.provider.ts     the AutomationProvider interface   │
   │     providers/n8n · providers/null                                │
   │                                                                   │
   │   modules/automation/     ◀── the user-facing module (registry)   │
   │     workflows/  executions/  credentials/                         │
   │     variables/  templates/   triggers/                            │
   │                                                                   │
   │   platform/kernel/event-bus.ts  ← already exists (ADR-008)        │
   │   platform/rbac, audit, notifications, files, pdf, scheduler      │
   └────┬──────────────────┬───────────────────────┬───────────────────┘
        │ Mongo            │ Redis (BullMQ)        │ private network only
        ▼                  ▼                       ▼
   ┌─────────┐      ┌──────────────┐      ┌──────────────────────────┐
   │ MongoDB │      │ Redis        │      │  n8n  (Railway: ecms-n8n)│
   │ ecms_*  │      │ queues:      │      │  ─ webhook  /webhook/... │
   │ auto_*  │      │  automation  │      │  ─ REST API /rest/...    │
   └─────────┘      └──────────────┘      │  ─ builder UI (proxied)  │
                                          └───────────┬──────────────┘
                                                      │ workflow storage
                                                      ▼
                                          ┌──────────────────────────┐
                                          │ PostgreSQL (Railway)     │
                                          │ n8n workflows/executions │
                                          └──────────────────────────┘
```

**Why PostgreSQL for n8n and Mongo for ECMS.** n8n supports Postgres or SQLite. SQLite on a Railway
volume cannot survive a replica change and makes backups a file-copy problem; Postgres is n8n's
own recommendation for production and Railway provisions it natively. ECMS's own data stays on
Mongo (ADR-005) — this is n8n's private store, not an ECMS datastore, and no ECMS code reads it.

### 2.1 The Automation Service and the provider seam (Revision 1)

Two components with deliberately different jobs. Collapsing them is the mistake this section
exists to prevent.

**`platform/automation/` — the Automation Service.** A platform service, peer to Files,
Notifications and PDF. It is *the only thing in ECMS that knows an automation runtime exists*.

```
apps/api/src/platform/automation/
  automation.provider.ts     the AutomationProvider interface + capability flags
  automation.service.ts      the facade every caller uses
  automation.registry.ts     provider selection + DI wiring
  providers/
    n8n/n8n.provider.ts      N8nAutomationProvider   (REST client, webhook dispatch)
    null/null.provider.ts    NullAutomationProvider  (feature flag off)
  index.ts                   the barrel — nothing else may be imported (ADR-003)
```

**`modules/automation/` — the Automation module.** The user-facing feature: registry collections,
REST surface, permissions, UI. It depends on `platform/automation`'s barrel exactly like any other
consumer. It has no privileged path to a provider either.

**The interface.** Shaped by what a runtime must do, not by what n8n happens to offer:

```ts
export interface AutomationProvider {
  readonly id: string;                        // 'n8n' | 'native' | 'null'
  readonly capabilities: AutomationCapabilities;

  createWorkflow(spec: WorkflowSpec): Promise<ProviderWorkflowRef>;
  updateWorkflow(ref: ProviderWorkflowRef, spec: WorkflowSpec): Promise<void>;
  deleteWorkflow(ref: ProviderWorkflowRef): Promise<void>;
  setEnabled(ref: ProviderWorkflowRef, enabled: boolean): Promise<void>;

  dispatch(ref: ProviderWorkflowRef, input: DispatchInput): Promise<ProviderExecutionRef>;
  cancel(exec: ProviderExecutionRef): Promise<void>;
  getExecution(exec: ProviderExecutionRef): Promise<ProviderExecutionState>;

  exportGraph(ref: ProviderWorkflowRef): Promise<WorkflowGraph>;
  importGraph(graph: WorkflowGraph): Promise<ProviderWorkflowRef>;

  builderUrl?(ref: ProviderWorkflowRef): Promise<string>;   // capability-gated
  health(): Promise<ProviderHealth>;
}

export interface AutomationCapabilities {
  visualBuilder: boolean;      // n8n true, a native runner false
  graphImportExport: boolean;
  cancellation: boolean;
  perNodeProgress: boolean;    // drives whether the execution timeline is available
}
```

**Capabilities are declared, not assumed.** A provider without a visual builder reports
`visualBuilder: false` and the UI hides the "Open builder" affordance rather than rendering a
broken iframe. Hard-coding "there is always a builder" is precisely the coupling this seam removes.

**What a business module is allowed to touch.** One function:

```ts
import { automationService } from '../../platform/automation';
await automationService.trigger('hr.employee.created', payload);   // that is the whole surface
```

In practice modules will rarely call even that — the event bus already carries everything, and
`trigger()` exists for the explicit-hook case in §4. **A module importing anything from
`providers/` is a lint failure**, enforced the same way ADR-003's other seam rules are.

**Feature flags.** `AUTOMATION_ENABLED` (default `false`) and `AUTOMATION_PROVIDER`
(`n8n` | `null`). With the flag off, `NullAutomationProvider` accepts and drops dispatches, records
them as `skipped` executions for visibility, and the module's navigation entry is hidden. This is
what lets A-0 through A-8 merge to `main` without any user seeing a half-built feature.

### 2.2 The two directions, and how each is secured

**Inbound (ECMS → n8n): an event fires an automation.**

```
module service
  └─ emit('hr.employee.created', payload, { reliable: true, session })   ← inside the txn
       └─ automation_outbox row committed with the business write
            └─ BullMQ 'outbox' → dispatchReliable → automation's handler
                 └─ handler looks up enabled workflows for this event + branch
                      └─ POST https://ecms-n8n.internal/webhook/<id>
                             headers: X-ECMS-Signature: sha256=<hmac>
                                      X-ECMS-Execution: <executionId>
```

Security: the n8n service has **no public ingress** (Railway private networking). The webhook body
is HMAC-signed with a per-workflow secret so n8n can reject anything not from ECMS. The execution
row is written *before* the POST, so a crash between the two leaves a `pending` execution that the
sweep retries rather than an invisible loss.

**Outbound (n8n → ECMS): an automation does something.**

```
n8n HTTP Request node
  └─ POST https://ecms-api.internal/api/v1/automation/actions/<action>
       headers: Authorization: Bearer <service token>
                X-ECMS-Execution: <executionId>
         └─ service-token middleware resolves the token → principal
              └─ SAME permission gate, SAME data-scope filter, SAME audit as a human request
```

Security: the token is minted per execution, expires with it, and carries exactly the permissions
and branch scope of the **workflow's owner at dispatch time** (§7). There is no automation
superuser. Every call it makes is audited with `actor.kind = 'automation'` and the execution id, so
"who changed this record" answers "workflow X, run Y, on behalf of user Z" rather than "the system".

---

## 3. Event system

### 3.1 What already exists

`apps/api/src/platform/kernel/event-bus.ts` is production-ready and does not need changing:

- Two tiers: `emit(name, payload)` in-process best-effort, and `emit(..., { reliable: true, session })`
  which writes an **outbox row inside the caller's transaction**, relayed to BullMQ and dispatched to
  idempotent consumers (`ProcessedEventModel` dedups on `${eventId}:${handlerId}`).
- Versioned envelopes (`EventEnvelopeSchema`), `EVENT_SCHEMA_VERSIONS`, tolerant (non-strict) payload
  parsing on the consumer side.

**Automation subscribes as an ordinary module consumer.** No new bus, no new delivery guarantee, no
change to any publisher. This is the single most important reuse decision in the design: it means
adding automation cannot destabilise any existing module.

### 3.2 Naming — the requested events, mapped to the existing convention

The brief lists events as `HR.Employee.Created`. The established convention in
`packages/contracts/src/events/index.ts` is lowercase `<module>.<entity>.<pastTenseEvent>`, with
platform events prefixed `platform.`. Automation adopts the existing convention rather than
introducing a second casing — mixed conventions in one catalogue is a permanent tax.

| Brief | ECMS event name | Publisher status |
|---|---|---|
| `HR.Employee.Created` | `hr.employee.created` | **exists** |
| `HR.Employee.Updated` | `hr.employee.statusChanged` / `hr.employee.actionApplied` | **exists** |
| `HR.Leave.Approved` | `hr.leave.decided` (filter `decision eq approved`) | **exists** |
| `Fleet.Vehicle.Assigned` | `fleet.vehicle.assigned` | module not built |
| `Fleet.Vehicle.Returned` | `fleet.vehicle.returned` | module not built |
| `Treasury.Transaction.Created` | `treasury.transaction.created` | module not built |
| `Treasury.Transaction.Approved` | `treasury.transaction.approved` | module not built |
| `Accounting.Invoice.Created` | `accounting.invoice.created` | module not built |
| `Accounting.Invoice.Paid` | `accounting.invoice.paid` | module not built |
| `Contract.Created` | `hr.contract.generated` | **exists** |
| `Contract.Expired` | `hr.contract.expired` | **exists** |
| `Document.Uploaded` | `platform.file.uploaded` | **exists** |
| `User.Created` | `platform.user.created` | **exists** |
| `User.Deactivated` | `platform.user.statusChanged` | **exists** |
| `Role.Changed` | `platform.role.changed` | **exists** |
| `Password.Reset` | `platform.auth.passwordReset` | to add |
| `Asset.Created` | `admin.asset.created` | module not built |
| `Purchase.Request.Approved` | `administration.purchaseRequest.approved` | **exists** |

**Corrected at A-2 / A-2.1.** The Draft recorded the HR rows as "to add"; building the catalogue
against the real code showed that HR declares 77 events and publishes 75 of them, including every
one requested here. The Draft was written from the platform event file
(`packages/contracts/src/events/index.ts`) without walking the module contract files, and it was
wrong.

What follows from the correction: **nine of eighteen already publish** (against six in the Draft),
one — `platform.auth.passwordReset` — remains a small addition, and **eight belong to modules that
do not exist yet**: Fleet, Treasury, Accounting, Purchasing, Administrative assets. A-14 shrinks
accordingly, to that single event. Automation still cannot subscribe to events nobody emits, so
the unbuilt eight arrive with their modules — the engine is built once and each module gets
automation for free when it lands.

**Corrected at Administrative Affairs' P2.4.** Purchasing is that module's procurement: a purchase
request's approval is published as `administration.purchaseRequest.approved`, the module's reserved
prefix, not `purchasing.request.approved`, and it is emitted from P2.4 on
(`docs/12-planning/administration-module-design-integration.md` §8.7).

Two of the requested names map onto an existing event plus a filter rather than onto a new event:
"employee updated" is `hr.employee.statusChanged` / `hr.employee.actionApplied`, and "leave
approved" is `hr.leave.decided` filtered on `decision eq approved`. Adding duplicate coarse events
to match the brief's wording would mean publishing the same fact twice, and a workflow author
would have no way to tell which one to subscribe to.

### 3.3 The event catalogue as a first-class surface — delivered (A-2)

Automation needs to *show a user* what they can trigger on.
`packages/contracts/src/events/catalog.ts` exports, per event: the name, a localised label, the
owning module, a description of the payload's fields, and a sample payload. Everything structural
is derived by walking the Zod payload schemas the publishers already declare, so the catalogue
cannot drift from what is actually emitted — and the generated sample is *verified* to parse
against its own schema rather than assumed to.

The one thing a human writes is the name → schema link, typed `Record<<EventName union>, …>` per
module, so declaring a new event constant without cataloguing it **does not compile**. Labels
compose from two translated lexicons (entities, actions) the same way `declarePermissions`
composes an action with a resource; a drift test fails when an event introduces a word nobody has
translated.

**A-2.1 makes it a platform API rather than an internal detail**, so trigger selection, workflow
validation, event documentation, SDK generation and the API reference can all be built on it: a
stable identity per event (`name` permanent, `id` = `name@version`, `typeName` for codegen), three
levels of explicit versioning (payload `schemaVersion`, `EVENT_CATALOG_VERSION` for the entry
shape, a content `digest` for `ETag`), a lifecycle (`stable` / `planned` / `deprecated` with
`supersededBy`), and every payload emitted a second time as **JSON Schema 2020-12** beside the
flattened field list.

Coverage today: 99 events — 22 platform, 77 HR, all with declared payload schemas; 97 `stable`,
2 `planned`. A module contributes a source (`buildEventCatalog(PLATFORM_EVENT_SOURCE,
HR_EVENT_SOURCE, …)`); nothing in the automation engine changes when Fleet or Treasury lands.

The catalogue is checked against the code that publishes:
`apps/api/src/platform/kernel/event-publishers.spec.ts` resolves every `emit()` call site back to
an event name and fails when the catalogue and the source disagree.

Full write-up: [`docs/02-architecture/event-catalog.md`](../02-architecture/event-catalog.md).

`GET /api/v1/automation/events` serves it to the trigger picker.

---

## 4. Workflow triggers

| Trigger | Mechanism | Notes |
|---|---|---|
| Entity Created / Updated / Deleted | event subscription | `<module>.<entity>.created` etc. |
| Status Changed | event subscription + filter | listens to the module's status event, filters on `from`/`to` |
| Scheduled Time | `automation_schedules` + platform scheduler | one-shot at a timestamp |
| Cron | `automation_schedules` + platform scheduler | Cairo timezone by default (matches Leave's calendar) |
| Manual | `POST /workflows/:id/run` | permission-gated, audited, accepts an input payload |
| Webhook | `POST /automation/hooks/:token` | inbound from outside ECMS; token-scoped, rate-limited |
| API Call | any ECMS service calling `automationService.trigger()` | the seam for module code that wants an explicit hook |

**Filters.** A trigger may carry a declarative condition over the payload — the same restricted
expression form ADR-011 mandates for guards (field comparisons, no arbitrary code). Reusing that
form rather than inventing a second one means one parser, one test suite, one security review.

**Scheduling reuses the platform scheduler** (`ScheduledTaskDeclaration` in the module manifest)
rather than n8n's own cron. One place to see everything scheduled, one place it can be paused, and
schedules survive an n8n rebuild.

---

## 5. Actions

Actions are **n8n nodes**. Three families:

**a. ECMS actions** — a small set of first-party HTTP endpoints under
`/api/v1/automation/actions/*`, called with the execution's service token:

| Action | Endpoint | Reuses |
|---|---|---|
| Send Notification | `POST .../notify` | `platform/notifications` |
| Send Email | `POST .../notify` (channel `email`) | notifications' email transport |
| Create Task / Approval | `POST .../task`, `.../approval` | Workflow Engine's approval chain |
| Generate PDF | `POST .../pdf` | `platform/pdf` (already used by Contracts) |
| Upload File | `POST .../files` | `platform/files` |
| Generate Excel | `POST .../export` | existing CSV/export service, extended |
| Update Record | `POST .../records/:module/:id` | the module's own service + permission gate |
| Generate Report | `POST .../reports/:key` | reporting seam |

**b. Outbound connectors** — n8n's built-in nodes: WhatsApp (Business Cloud API), SMS, Slack,
Telegram, Microsoft Teams, Google Calendar, generic REST. Credentials come from ECMS (§7), not from
n8n's store.

**c. AI actions** — §6.

**Reuse rule.** No action re-implements a capability ECMS already has. "Send Email" is the
notifications service with a channel argument, not an SMTP client in a workflow. This keeps
templates, preferences, rate limits, retries and the delivery audit in one place.

---

## 6. AI integration

Providers: OpenAI, Anthropic (Claude), Google (Gemini) — behind one `AiProvider` seam in
`platform/ai/`, so a workflow names a *capability* and the deployment picks the model. Same shape as
`NationalIdOcrProvider`: the module never imports a vendor SDK directly.

Capabilities exposed as actions: summarise a document, classify a record, analyse a CV against a job
description, draft an email, detect an anomaly in a series, recommend an approval, answer a policy
question.

**The data-egress gate — non-negotiable.** Every AI action sends ECMS data to a third party.
Egyptian national IDs, salaries, medical leave reasons and contract terms are in scope of that data.
So:

1. AI actions are **off by default**. A settings flag per provider enables them.
2. Each AI action declares which fields it sends; the workflow builder shows this before saving.
3. A **redaction pass** strips national IDs, phone numbers and bank details unless the workflow
   explicitly opts in per field, with the opt-in recorded on the workflow and audited.
4. Every AI call is audited with provider, model, token counts, and a **hash** of the prompt — not
   the prompt itself, so the audit log does not become a second copy of the data.
5. `recommend an approval` and `detect an anomaly` produce **advice attached to a record for a
   human**. They never auto-approve. An LLM's output is not an authorisation.

---

## 7. Security

### 7.1 Permissions

Module id `automation`; keys follow `PERMISSION_KEY_PATTERN` (`<resource>.<action>`):

| Resource | Actions |
|---|---|
| `workflow` | `view`, `create`, `edit`, `delete`, `enable`, `run`, `transfer` |
| `execution` | `view`, `retry`, `cancel` |
| `credential` | `view`, `create`, `edit`, `delete` |
| `variable` | `view`, `edit` |
| `template` | `view`, `install` |
| `automation` | `admin` (settings, all-branch visibility, builder access) |

`credential.view` **never returns a secret value** — only metadata. There is no read path for a
stored secret anywhere in the API; §7.3 explains why.

### 7.2 Ownership, branch isolation, and the privilege question

Every workflow has an `ownerUserId` and a `branchScope`. Executions inherit both.

**The service token carries the owner's permissions, not the automation's.** This is the central
security decision and it deserves stating plainly: a workflow can do exactly what its owner could
do by hand, in the branches its owner can see, and no more. Consequences that follow, and are
accepted deliberately:

- If the owner's role is reduced, the workflow's power is reduced at the next run. It is not
  silently grandfathered.
- If the owner is deactivated, workflows they own are **suspended**, not orphaned into running with
  a dead principal. `workflow.transfer` moves them to a live owner, audited.
- A workflow cannot be used to escalate: an author who cannot approve a purchase order cannot build
  an automation that approves one.

Branch isolation is enforced at the ECMS boundary — registry filter on dispatch, data-scope filter
on every callback — because n8n Community has no tenancy model to enforce it in.

### 7.3 Secrets and credentials

- Stored in `automation_credentials`, encrypted with **AES-256-GCM envelope encryption**: a data key
  per credential, wrapped by a master key from `AUTOMATION_MASTER_KEY` (Railway secret, rotatable).
- **Write-only through the API.** Values can be set and replaced, never read back. The UI shows
  `••••` and a "replace" action. A stolen session cannot exfiltrate credentials, only use them.
- Injected into an execution at dispatch and held in memory for its duration; never persisted into
  n8n's own credential store, never logged, redacted from execution payload snapshots by key name
  and by value match.
- Rotation re-wraps data keys without re-entering secrets.

There is no crypto helper in the codebase today (only password hashing in `user.model.ts`), so this
is genuinely new code and gets its own PR and its own test suite.

### 7.4 Audit, history, rate limiting

- Every workflow mutation, every enable/disable, every manual run, every credential write → audit
  log with the actor.
- Every action a workflow performs → audited as the owner, tagged `via: automation:<executionId>`.
- Execution history in `automation_executions` with per-node timings and status; payload snapshots
  redacted and retained per the platform retention policy (they contain business data).
- Rate limits: per workflow (runs/minute), per execution (outbound calls), and a global concurrency
  cap. A runaway loop degrades one workflow, not the platform.
- **Loop protection**: an execution carries a `depth` header; an action that emits an event which
  re-triggers the same workflow is refused past depth 3. Without this, `employee.updated` →
  "update employee" is an infinite loop that writes to production.

---

## 8. Database

All collections carry the `automation_` prefix (manifest rule).

| Collection | Key fields |
|---|---|
| `automation_workflows` | `key`, `name{en,ar}`, `description`, `ownerUserId`, `branchScope`, `status` (draft/active/disabled/suspended), `trigger{kind,event,filters,cron,runAt,timezone,webhookTokenHash}`, `providerRef{providerId,ref}`, `hmacSecretRef`, `aiOptIn[]`, `templateKey`, `templateVersion`, `version`, timestamps |
| `automation_executions` | `workflowId`, `executionId`, `trigger{type,eventId}`, `status` (pending/running/success/failed/cancelled), `startedAt`, `finishedAt`, `durationMs`, `nodes[]{name,status,ms,error}`, `inputSnapshot` (redacted), `outputSnapshot` (redacted), `error`, `actorUserId`, `branchId`, `depth` |
| `automation_credentials` | `key`, `name`, `type` (http/smtp/whatsapp/slack/openai/…), `ciphertext`, `iv`, `authTag`, `wrappedDataKey`, `keyVersion`, `ownerUserId`, `branchScope`, `lastUsedAt` |
| `automation_variables` | `key`, `value`, `scope` (global/branch/workflow), `branchId?`, `workflowId?`, `secret` (bool → stored as credential instead) |
| `automation_templates` | `key`, `name{en,ar}`, `category`, `description`, `requiredCredentials[]`, `requiredEvents[]`, `graph` (n8n JSON), `version` |
| `automation_schedules` | `workflowId`, `kind` (once/cron), `cron`, `runAt`, `timezone`, `nextRunAt`, `lastRunAt`, `enabled` |
| `automation_logs` | `executionId`, `nodeName`, `level`, `message`, `at` — capped collection, short retention |

Indexes: `workflows{trigger.event, status, branchScope}` (the dispatch lookup — hot path),
`executions{workflowId, startedAt:-1}`, `executions{status, startedAt}` (the sweep),
`schedules{enabled, nextRunAt}`.

**Revised at A-2.** The Draft's `n8nWorkflowId` column is replaced by an opaque
`providerRef{providerId,ref}`, per D-A4: a vendor identifier in a persisted column and a DTO makes
replacing the provider a data migration rather than a configuration change. `status` also gains
`disabled` — the Draft's three values could not distinguish a workflow a human turned off from one
the platform suspended because its owner was deactivated (§7.2), and re-enabling those two is not
the same operation.

**No migration is required for existing data.** Every collection is new; nothing is altered. The
one platform-contract change is adding `'automation'` to the `QUEUES` tuple in
`infrastructure/queue/jobs.ts`, which bumps `PLATFORM_VERSION` to `2.2.0` under the ADR-governed
process.

---

## 9. REST API

Base `/api/v1/automation`. All routes authenticated; permissions as §7.1.

```http
GET /workflows?status=active&trigger=hr.employee.created&page=1
200 { "items": [ { "id": "...", "key": "hr-welcome-email",
                   "name": { "en": "Welcome email", "ar": "بريد ترحيبي" },
                   "status": "active", "trigger": { "type": "event",
                   "event": "hr.employee.created" }, "owner": { "id": "...", "name": "..." },
                   "lastRun": { "at": "2026-07-29T10:02:11Z", "status": "success" },
                   "stats": { "runs7d": 43, "failures7d": 1 } } ],
      "total": 12, "page": 1, "pageSize": 20 }
```

```http
POST /workflows
{ "key": "hr-welcome-email", "name": { "en": "Welcome email", "ar": "بريد ترحيبي" },
  "trigger": { "type": "event", "event": "hr.employee.created",
               "filter": { "field": "employmentType", "op": "eq", "value": "permanent" } },
  "branchScope": "branch", "templateKey": "hr.welcome-email" }
201 { "id": "66a1…", "n8nWorkflowId": "wf_8812", "status": "draft" }
```

```http
POST /workflows/:id/run          # manual trigger
{ "input": { "employeeId": "66b2…" } }
202 { "executionId": "ex_5561", "status": "pending" }

POST /workflows/:id/enable       # 200 { "status": "active" }
GET  /executions?workflowId=&status=failed&from=&to=
GET  /executions/:id             # nodes[], timings, redacted snapshots
POST /executions/:id/retry       # 202 — new executionId, links to the original
POST /executions/:id/cancel

GET    /credentials              # metadata only — never a value
POST   /credentials              # { key, type, value } → 201 (value write-only)
PUT    /credentials/:id          # replace value
DELETE /credentials/:id

GET  /variables?scope=global
PUT  /variables/:key
GET  /templates?category=hr
POST /templates/:key/install     # → creates a draft workflow
GET  /events                     # the trigger catalogue (§3.3)
GET  /metrics?window=7d          # dashboard counters
GET  /builder/*                  # authenticated reverse proxy to the n8n editor
```

**Callback surface, service-token only** (not reachable with a user session):

```http
POST /actions/notify | /actions/pdf | /actions/files | /actions/export
POST /actions/records/:module/:id
POST /actions/ai/:capability
POST /executions/:id/progress    # n8n reports node completion back
```

---

## 10. React UI

`apps/web/src/modules/automation/`, mounted at `/automation`, seeded into the navigation catalog so
existing installs receive it at boot (as Leave and Contracts were). Uses the existing design system
and the shared page layout — no new visual language.

| Page | Contents |
|---|---|
| **Dashboard** `/automation` | Runs today / success rate / failures, most-active workflows, recent failures, per-module trigger counts |
| **Workflows** `/automation/workflows` | Table: name, trigger, owner, branch, status toggle, last run, 7-day sparkline; filters by module/trigger/status |
| **Workflow detail** `/automation/workflows/:id` | Header + enable toggle, trigger configuration, run history, "Open builder" → the proxied n8n editor in a full-height iframe |
| **Executions** `/automation/executions` | Live monitor: status chips, duration, trigger source; auto-refresh via the existing socket channel |
| **Execution detail** `/automation/executions/:id` | Node timeline with per-node status/duration/error, redacted input/output, retry + cancel |
| **Credentials** `/automation/credentials` | Write-only manager; masked values, "replace" action, last-used, owning branch |
| **Variables** `/automation/variables` | Scoped key/value editor (global / branch / workflow) |
| **Templates** `/automation/templates` | Catalogue by category, prerequisites shown before install, one-click install → draft |
| **Logs** `/automation/logs` | Filterable stream by workflow/level/time |
| **Settings** `/automation/settings` | AI providers on/off, redaction defaults, rate limits, retention |

Components: `WorkflowStatusChip`, `TriggerPicker` (driven by `GET /events`), `FilterBuilder`
(the ADR-011 expression form), `ExecutionTimeline`, `NodeResultCard`, `CredentialField`,
`BuilderFrame`, `RunSparkline`.

Arabic/RTL throughout, matching the rest of the platform.

---

## 11. Workflow templates (Revision 1 — packages, not seeds)

**Templates are never compiled into the application.** They are versioned packages that are
imported, exported and updated at runtime, so the catalogue evolves without a deployment. This
supersedes the Draft text, which seeded them from application code.

### 11.1 The package format

A template package is a signed JSON document:

```jsonc
{
  "key": "hr.welcome-email",
  "version": "1.2.0",                       // semver — the catalogue keeps every version
  "name":  { "en": "Welcome email on hire", "ar": "بريد ترحيبي عند التعيين" },
  "category": "hr",
  "description": { "en": "…", "ar": "…" },
  "requires": {
    "events":       ["hr.employee.created"],
    "credentials":  [{ "type": "smtp", "label": "Outbound mail" }],
    "capabilities": ["graphImportExport"],
    "platform":     "^2.2"
  },
  "provider": { "id": "n8n", "minVersion": "1.40.0" },
  "graph": { /* provider-native workflow graph */ },
  "changelog": { "en": "Adds Arabic body", "ar": "…" },
  "signature": "…"                          // §11.4
}
```

`requires` is what makes installation safe: the installer resolves it against the live event
catalogue (§3.3), the provider's declared capabilities (§2.1) and the platform version. A template
whose event does not exist yet **installs as `draft` and cannot be enabled** — so a template can
never silently listen to nothing, and the eight not-yet-built modules (§3.2) are handled by data
rather than by branching in code.

### 11.2 Lifecycle

```
import ──▶ available ──▶ install ──▶ draft workflow ──▶ (author edits) ──▶ enabled
   ▲                        │
   └── update (new version) ┘   installed workflows are NOT auto-upgraded
```

**An installed workflow is a copy, not a live link.** Publishing v1.3.0 of a template never changes
a workflow already running in production — it surfaces "an update is available" on the workflow,
with a diff, and a human chooses. Silent upgrades of running automations would mean a catalogue
edit could change what happens to payroll on a Friday night.

`automation_templates` stores every version; `automation_workflows.templateKey` +
`templateVersion` records what a workflow was installed from, so the fleet is auditable ("which
workflows are still on the version with the bug").

### 11.3 Import and export

| Path | Mechanism |
|---|---|
| Export a workflow → package | `GET /workflows/:id/export` — provider `exportGraph` + registry metadata |
| Import a package | `POST /templates/import` (upload, or fetch from a catalogue URL) |
| Bulk sync from a source | `POST /templates/sync` against a configured catalogue source |
| Promote dev → staging → prod | export from one environment, import into the next |

A **catalogue source** is a URL or git reference in settings, holding an index plus packages. The
future internal marketplace is that source with a UI in front of it — the format and the installer
do not change, which is the point of designing it now rather than retrofitting.

### 11.4 Signing — the part that must not be skipped

**A template is an executable graph. Importing an untrusted one is remote code execution**, and it
would run with the importer's permissions and credentials. So:

1. Packages are signed; the platform verifies against configured public keys before storing.
2. Unsigned or unverifiable packages import only with `automation.admin`, land as `untrusted`, and
   must be reviewed and explicitly trusted before they can be installed.
3. Function/Code nodes are refused at import (§15) — the graph is checked, not just trusted.
4. Every import records who, what key/version, and the package digest.

Skipping this would make the marketplace a supply-chain hole into a system that holds payroll and
national IDs.

### 11.5 The 50-template catalogue

Delivered as packages in PR **A-9**, published to the catalogue source rather than embedded in the
image. Templates whose modules do not exist yet are shipped anyway and stay `draft` until their
events appear.

**HR (10)** — welcome email on hire · probation-end reminder (T-14) · contract-expiry escalation
(90/30/7) · leave-approved calendar entry + team notice · leave-balance monthly digest · CV
screening against a job description (AI) · interview reminders to panel + candidate · offer-expiry
chase · document-completeness check on hiring docs · birthday/anniversary greeting.

**Fleet (5)** — assignment notice to driver (WhatsApp) · licence/registration expiry alerts ·
maintenance-due scheduling · fuel-anomaly detection (AI) · return-checklist task on vehicle return.

**Treasury (5)** — transaction-created approval routing by amount band · large-transaction alert to
Finance + Security · daily cash-position report · unapproved-transaction escalation after SLA ·
vault-count reminder.

**Accounting (5)** — invoice-created → approval chain · payment-received receipt to customer ·
overdue-invoice reminder ladder (7/14/30) · monthly close checklist tasks · duplicate-invoice
detection (AI).

**Contracts (4)** — contract generated → PDF to employee + HR file · expiry notice ladder ·
renewal task 60 days out · termination → offboarding checklist.

**Purchasing (4)** — request submitted → approval by amount · approved → PO generation · supplier
delivery reminder · budget-threshold alert.

**Administration (4)** — asset assigned → acknowledgement task · asset warranty expiry · office
supplies reorder point · visitor pre-registration notice.

**Security (4)** — failed-login burst → alert (`platform.auth.loginFailed`) · role change →
notify security officer · break-glass permission used → immediate alert · after-hours access report.

**IT (4)** — user created → account provisioning checklist · user deactivated → access revocation
checklist · password reset → confirmation + audit note · system health digest.

**Documents (3)** — uploaded → OCR + classify (AI) · uploaded to a restricted folder → notify
owner · retention-expiry sweep notice.

**Approvals & notifications (2)** — generic approval-pending reminder ladder · daily "awaiting you"
digest per approver.

Full catalogue with trigger/actions/credentials per template lands with PR **A-9**; the list above
is the committed scope.

---

## 12. Deployment

| Service | Railway | Notes |
|---|---|---|
| `ecms-api` | existing (`Egycash ECMS`) | unchanged |
| `ecms-worker` | existing (`Worker`) | picks up the `automation` queue |
| `ecms-n8n` | **new**, its settings set on the service | `n8nio/n8n` image, **no public domain** |
| `ecms-n8n-db` | **new** | Railway PostgreSQL, n8n's private store |

Railway reads no configuration file from the repository: each service's settings are set on the
service ([guide](../09-guides/railway-deployment.md) §0). `ecms-n8n` runs the `n8nio/n8n` image
and `ecms-n8n-db` is a Railway database, so neither goes into `infra/railway/services.json`, which
records only the services Railway builds from this repository: their settings are kept on Railway
alone, and A-13's runbook lists them.

n8n environment: `DB_TYPE=postgresdb`, `N8N_ENCRYPTION_KEY` (separate from
`AUTOMATION_MASTER_KEY`), `N8N_PUBLIC_API_DISABLED=false` (ECMS uses the REST API),
`WEBHOOK_URL` set to the private hostname, `N8N_BASIC_AUTH_ACTIVE=true` as defence in depth behind
the private network, `GENERIC_TIMEZONE=Africa/Cairo`.

Environments: `dev` (docker-compose adds `n8n` + `postgres` alongside mongo/redis/mailpit),
`staging`, `production` — each with its own n8n instance and its own credential store. **Workflows
are promoted by exporting the graph and installing it as a template**, never by pointing staging at
production's n8n.

Backups: n8n's Postgres on Railway's managed backups; `automation_*` collections with the existing
Mongo backup. A restore needs both, and the runbook says so.

---

## 13. Implementation plan

Each PR is independently reviewable, independently mergeable, and leaves `main` releasable. No PR
after A-1 changes behaviour for a user who never opens `/automation`.

| PR | Goal | Key files | Tests | Migration |
|---|---|---|---|---|
| *(this PR)* | Architecture: this design + ADR-018, frozen | `docs/` | — | — |
| **A-0** ✅ | **Provider abstraction** (Revision 1): `AutomationProvider` + capabilities, `automationService` facade, provider registry/DI, `NullAutomationProvider`, feature flags, contracts, the ADR-003 seam rule, docs | `platform/automation/**`, `packages/contracts/src/platform/automation.ts`, `.eslintrc` seam rule | interface conformance suite runnable against ANY provider; null-provider behaviour; flag off ⇒ no dispatch; lint rule rejects a module importing `providers/` | none |
| **A-1** ✅ | Platform: `automation` queue (provider-agnostic), enriched job envelope (correlation/event/branch/principal/time/retry, all additive), `PLATFORM_VERSION` 2.2.0, envelope crypto as a **platform** service | `infrastructure/queue/jobs.ts`, `platform/crypto/`, `packages/contracts/src/platform/crypto.ts` | round-trip, tamper, context-move, rotation with overlap, retired key; envelope back/forward compatibility | none |
| **A-2** ✅ | Contracts: DTOs, schemas, permissions, generated event catalogue as a platform API (99 events; identity, versioning, JSON Schema, lifecycle) | `packages/contracts/src/modules/automation.ts`, `permissions/automation.ts`, `events/catalog.ts` | catalogue coverage + generated-sample-parses-its-schema + label drift; trigger completeness; credential DTO has no read path; permission-key collision | none |
| **A-3** ✅ | Registry: workflows + variables (model, repo, service, routes), module manifest behind the flag, catalogue-backed trigger validation, suspend-on-owner-deactivation, `GET /events` | `modules/automation/**`, `modules/index.ts` | trigger validation (19 unit); CRUD, ownership, enable gate, transfer, suspension, variables, catalogue ETag (integration) | `automation_workflows`, `automation_variables` |
| **A-4** ✅ | Credentials: write-only sealed store, pure redaction, unattended key rotation | `modules/automation/credentials/**` | redaction (17 unit); no read path incl. guessed routes, no plaintext in the collection, ciphertext-swap refused, rotation round-trip, permission split (integration) | `automation_credentials` |
| **A-5** ✅ | Trigger bridge: one subscription per cataloged event → **enqueue** → worker filter eval → idempotent execution rows → provider dispatch; a reusable `N8nClient` + `N8nAutomationProvider` (trigger path only) behind A-0; introduces `automation_executions` and the `ModuleManifest.jobHandlers` seam | `modules/automation/triggers/**`, `executions/**`, `platform/automation/providers/n8n/**` | filter eval (12 unit), n8n client transport (8 unit), n8n provider (6 unit); dispatch, filter miss, idempotency, depth guard, no-provider skip, snapshot redaction, async queue path (integration) | `automation_executions` |
| **A-6a** ✅ | n8n **authoring**: create/update/activate/delete + graph round-trip, capabilities on, signed triggers; enabling a workflow pushes it to the provider and stores the ref | `platform/automation/providers/n8n/`, `modules/automation/workflows/workflow-provider-sync.ts` | the A-0 conformance suite run against the n8n provider (n8n's REST contract stubbed); graph/ref/signing units; enable→push integration; opt-in live script | none |
| **A-6b** | Service tokens + callback action surface (n8n → ECMS) | `platform/automation/tokens/`, `modules/automation/actions/` | token scope = owner scope, no escalation; every callback audited as the owner | none |
| **A-7** | Executions: history, retry, cancel, progress callback, sweep (grows the `automation_executions` collection A-5 introduced) | `modules/automation/executions/` | retry idempotency, stuck-execution sweep | (collection exists) |
| **A-8** | Scheduling: cron/one-shot via the platform scheduler | `modules/automation/schedules/` | Cairo tz, pause/resume | new collection |
| **A-9** | Templates: package format, signing + verification, import/export/sync, installer, the 50 packages | `modules/automation/templates/`, `templates/packages/` | signature verification, unsigned ⇒ untrusted, prerequisite gate, install→draft, no auto-upgrade, code-node refusal | none (packages are data) |
| **A-9a** | The **first three packages** as data, ahead of the installer: account-activation follow-up, password-reset follow-up, job-offer onboarding — plus the shared n8n error-handler workflow and a package validator/previewer | `automation/templates/`, `automation/n8n/`, `scripts/automation-templates.mjs` | every package parses against `AutomationTemplatePackageSchema` and its graph is reachable from `ECMS Trigger` (CI) | none (packages are data) |
| **A-10** | AI seam + redaction + egress policy gate | `platform/ai/`, `actions/ai.ts` | redaction, opt-in enforcement, audit shape | none |
| **A-11** | Web: dashboard, workflows, detail, builder proxy | `apps/web/src/modules/automation/` | render + permission gating | nav seed |
| **A-12** | Web: executions monitor, credentials, variables, templates, logs, settings | as above | as above | none |
| **A-13** | Deployment: the `ecms-n8n` service's settings on Railway (an image service — not in `infra/railway/services.json`), compose, runbook, env docs | root, `docs/08-operations/` | smoke | infra |
| **A-14** | Module publishers: `platform.auth.passwordReset` (the HR publishers already exist — §3.2, corrected at A-2) | platform auth service | event emission in txn | none |

Sequencing: **A-0 first — it is the contract everything else is written against**, and reviewing
it before any n8n code exists is what keeps the seam honest. A-1→A-2 then unblock the rest.
A-3..A-8 are the engine and can be reviewed in order; A-6 is where n8n first appears in the
codebase, behind A-0's interface. A-11/A-12 can start once A-3 lands (against the real API). A-14
is independent and can go any time.

**Every PR from A-0 to A-13 ships behind `AUTOMATION_ENABLED=false`.** `main` stays releasable and
no user sees a partial feature; the flag flips once A-9 has templates and A-13 has the runtime.

**Each PR carries:** goal, files changed, tests, docs delta, migration steps — the format already
used by this repository.

---

## 14. Blockers — RESOLVED (Revision 1)

| # | Blocker | Resolution |
|---|---|---|
| 1 | **n8n licensing** | **Resolved.** ECMS is an internal enterprise system for a single company, not a multi-tenant SaaS, and is not being built as a workflow platform for external customers. Community edition is used within the Sustainable Use License. Recorded in ADR-018 §Licensing as a *scope condition*: if ECMS is later sold as a product where customers author their own automations, ADR-018 is revisited — and A-0's seam is what makes that revisit cheap. |
| 2 | **AI data egress** | **Accepted to proceed**, with §6's controls binding: AI off by default, per-field redaction, explicit per-field opt-in recorded on the workflow, prompt *hashes* in the audit rather than prompts, and no auto-approval. **Per-provider acceptance is still recorded at A-10**, when a provider is actually switched on — that is the point at which real data would first leave the deployment. |
| 3 | **Scope reality** | **Confirmed.** Build the engine now; modules subscribe as they land. Templates for unbuilt modules ship and stay `draft` until their events exist (§11.1). |
| 4 | **Two runtimes** | **Accepted.** n8n + Postgres on Railway, with the backup/restore runbook in A-13. |

## 15. Non-goals (this phase)

Multi-organization automation (ADR-015: single organization) · customer-facing workflow authoring ·
replacing the Workflow Engine · n8n's own user management (ECMS is the only identity) · arbitrary
code nodes in workflows (`N8N_BLOCK_ENV_ACCESS_IN_NODE`, Function nodes disabled and refused at
template import — code execution from stored graphs is the hazard ADR-011 already rejected) ·
**cross-provider graph portability** (see ADR-018 §Honest limit: the platform is
provider-independent, the graphs are not).

---

## 16. Revision 1 — approver decisions (D-A1 … D-A4)

These supersede any conflicting Draft text.

### D-A1 — Licensing scope
ECMS is an internal enterprise system for a single company, not a multi-tenant SaaS product, and is
not being built as a workflow platform for external customers. n8n Community is used on that basis.
Recorded in ADR-018 §Licensing, including the condition under which it must be revisited.

### D-A2 — The Automation Service is the only door
Business modules must never communicate with n8n, or any provider, directly:

```
ECMS modules → Automation Service → n8n / AI providers / email / WhatsApp / other integrations
```

The service exposes stable internal contracts so the provider can be replaced without affecting
business modules. Designed in §2.1; the import restriction is enforced by lint in A-0, not left to
convention.

### D-A3 — Templates are data
Versioned, importable, exportable, independently updatable, and ready for a future internal
catalogue/marketplace. **Not hardcoded into the application**, and changeable without a deployment.
Designed in §11 — including the signing requirement, which is not optional given that a template is
an executable graph.

### D-A4 — Provider abstraction before the engine
`AutomationProvider` / `N8nAutomationProvider`, with future providers (native, Temporal, Camunda)
addable without changing business modules. Delivered as **A-0, before A-1**, so every later slice is
written against a reviewed contract rather than against n8n.

## Review trail

| Date | Revision | Change |
|---|---|---|
| 2026-07-29 | Draft | Initial design + ADR-018. Awaiting approval; §14 blockers open. |
| 2026-07-30 | 2.0 — A-6a delta | A-6 **split** on size: authoring (A-6a) is delivered here; service tokens + the callback action surface (A-6b) get their own review, since a per-execution credential that carries the owner's permissions is a security surface that deserves not to ride along with a REST client. A-6a: the n8n provider implements the full authoring half of A-0's interface, `visualBuilder`/`graphImportExport` flip **on**, and `cancellation`/`perNodeProgress` stay **off** until A-7 wires execution state back — a capability is a promise. Enabling a workflow now pushes it to the provider and stores the ref, so `providerRef: null`/`skipped` stops being the universal outcome; enable propagates errors, delete swallows them, and both are no-ops without a runtime. The provider ref encodes n8n's workflow id **and** the webhook path (opaque to ECMS, meaningful to the provider that minted it); an update rewrites the same path so a trigger URL never moves. Per-workflow webhook signatures are **derived** — `HMAC(deployment secret, webhook path)` — giving §2.2's per-workflow secret with no new column. Conformance runs against the n8n provider with n8n's REST contract stubbed, per A-0's rule that a provider needing a live runtime to pass conformance has made the runtime part of the interface; `npm run check:n8n` is the operator's opt-in end-to-end check against a real instance. |
| 2026-07-29 | 1.9 — A-5 n8n-client delta | On the approver's instruction the bridge now targets a real deployed n8n. Added a reusable `N8nClient` (the single hardened HTTP transport — `N8N_BASE_URL`/`N8N_API_KEY`/timeout/retry, base URL **never hardcoded**, never logs the key or body) and an `N8nAutomationProvider` behind A-0's interface: `dispatch()` POSTs to the workflow webhook and `health()` reports reachability, capabilities all-false (authoring rejects with `N8nNotImplementedError` until A-6). Registration is opt-in (`AUTOMATION_PROVIDER=n8n` + `N8N_BASE_URL`) and does **not** probe n8n at boot. Best-effort preserved: an unreachable n8n costs one logged, `skipped` trigger, never the business transaction. Scope held to the trigger path — no workflows built in n8n, no business automation logic (that is A-6/A-9). `.env.example`, the Railway deploy guide (§4.1) and the trigger architecture doc updated. Client/provider stay behind `providers/**` (the module-boundary lint rule); modules reach n8n only through `automationService`. |
| 2026-07-29 | 1.8 — A-5 async delta | The event handler no longer dispatches inline — it enqueues one `automation`-queue job and returns, and the worker resolves/filters/dispatches under BullMQ's retry policy. Closes the reliable-tier gap (the bus marks an event processed *before* the handler, so a synchronous failure was never retried); BullMQ retries with backoff and the execution unique index keeps retries idempotent, with `jobId = trigger_<eventId>` as a second dedup layer. Added a small platform seam, `ModuleManifest.jobHandlers`, registered generically at boot like `eventSubscriptions`, so a module owns a worker handler without the kernel importing it. |
| 2026-07-29 | 1.7 — A-5 delta | Trigger bridge subscribes ONE handler per cataloged event (generated from the catalogue), so automation is an ordinary consumer with no bus change. `automation_executions` is introduced HERE (the "→ execution rows" in A-5's goal) with A-7 growing its lifecycle — the plan's migration columns are reconciled accordingly. Idempotency is a unique `(eventId, workflowId)` index caught as a duplicate-key, not a check-then-write. The depth guard is enforced now though depth propagation from automation-emitted events lands at A-6; until A-6 pushes graphs, every dispatch records `skipped` (no provider ref). |
| 2026-07-29 | 1.6 — A-4.1 delta | Two approver requests, folded into A-4 before merge. (1) **Credential usage audit**: every `resolveForExecution()` open — success AND failure — writes an `automationCredentialUsed` audit row with credential/workflow/execution/provider/principal/branch/time/outcome, never the secret. (2) **Secret-store abstraction**: credential storage now depends on a `SecretStore` seam (`platform/secrets/`) holding an opaque `SecretRef`, not on `SealedValue` directly — so a KMS/vault backend is a new store + one boot line, with no automation-contract change. `platformCrypto` is the default store. |
| 2026-07-29 | 1.5 — A-4 delta | Injection into a running execution deferred to A-6, where a provider first exists to inject into; `resolveForExecution` is the seam and is reachable from no HTTP route. Rotation is a declared scheduled task (`automation.rotateCredentialKeys`, nightly) rather than a manual operation, which is what §7.3's "rotation without re-entering secrets" requires in practice. |
| 2026-07-29 | 1.4 — scope ruling | Approver ruled the HR payload divergence found at A-2.1 **out of scope for Automation**: existing domain behaviour, not an automation concern, and unifying it inside this milestone would mix domain refactoring with platform implementation. Recorded as TD-001 in the technical-debt register; the Automation layer stays compatible with the event contracts as they stand. Suspend-on-deactivate reconciliation likewise confirmed for A-7. |
| 2026-07-29 | 1.3 — A-3 delta | Trigger validation lands at A-3 (save time) rather than A-5 (dispatch time): telling an author their filter is wrong while they write it beats recording a skipped run three weeks later. Workflow `status` gains the documented `draft → active/disabled/suspended` transitions, with editing a live trigger dropping back to `draft`. |
| 2026-07-29 | 1.2 — A-2.1 delta | The event catalogue promoted to a platform API on the approver's instruction: stable identity (`id`, `typeName`), explicit versioning (`EVENT_CATALOG_VERSION`, content digest), lifecycle (`stable`/`planned`/`deprecated`), JSON Schema 2020-12 per payload, and a self-describing document. Adding the publisher test found three further contract errors, all corrected: `hr.contract.amended`/`renewed` carry `sourceContractId`; the recruitment workflow ENGINE publishes 17 event names that `@ecms/contracts` never declared (now declared, catalogue 87 → 99); and ten names have two publishers with different payload shapes, recorded as `alsoPublishedBy` rather than changed. Two events are `planned` — declared with no publisher. |
| 2026-07-29 | 1.1 — A-2 delta | Corrections found by building against the real code, recorded rather than silently applied: §3.2 publisher statuses (HR already publishes 65 events, so ten of eighteen requested events exist today and A-14 shrinks to `platform.auth.passwordReset`); §8 `n8nWorkflowId` → opaque `providerRef` per D-A4, and workflow `status` gains `disabled` alongside `suspended`; §3.3 marked delivered with its coverage. No decision changed. |
| 2026-07-29 | **1 — FROZEN** | Approver resolved all four blockers (§14) and added D-A1…D-A4 (§16). Added the Automation Service + provider seam (§2.1), reworked templates into signed versioned packages (§11), inserted **A-0 Provider Abstraction** ahead of A-1 and moved n8n behind it at A-6 (§13). ADR-018 → Accepted. |
