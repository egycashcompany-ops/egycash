# Contracts Module — Architecture & Design

**Status: FROZEN (Revision 3, 2026-07-27 — freeze confirmed by the approver).**
Approved for implementation. Later sections supersede earlier ones wherever they
conflict (§10 > §9 > §8 > §2–§7). Amendments after the freeze require a new recorded
revision.

## 1. Purpose & scope

Employment contracts become a **first-class HR module** — not a tab inside Employees:

```
HR
├── Employees
├── Contracts        ← this module (/contracts)
├── Leave
└── …
```

Contracts have their own lifecycle (draft → active → amended/renewed/terminated/expired),
their own admin-editable **template system** (HR builds new contract templates without a
developer), and **immutable generated documents** (a printed contract can never change
retroactively, whatever happens to its template later).

In scope: contract aggregate + lifecycle, template management with a rich-text editor and
placeholders, render-on-create with live preview, printable PDF + immutable snapshot,
list/detail UI, permissions, audit, notifications, expiry sweep.
Out of scope (recorded in §12): e-signature, multi-step approval workflow, payroll math.

## 2. Decisions (D1–D12)

### D1 — First-class module placement

`apps/api/src/modules/hr/contracts/` with features `contract-templates/` and `contracts/`;
web app at `apps/web/src/modules/hr/contracts/` mounted at **`/contracts`** with its own
navigation entry (seeded into the navigation catalog like Leave was, so existing installs
receive it at boot). The module consumes Employees, Organization, Files and Notifications
strictly through their barrels/seams (ADR-003/ADR-017); Employees never imports Contracts.

### D2 — The Contract aggregate

One collection `hr_contracts`:

| Field | Notes |
|---|---|
| `code` | Immutable contract number `CN-YYYY-NNNNNN` (atomic sequence, like offers) |
| `employeeId` + denormalized `employeeName`, `employeeCode` | display without joins |
| `type` | admin catalog value (D4a): e.g. permanent / fixed-term / probation / part-time |
| `templateId` + `templateVersion` | **pinned** at generation (D9) |
| `status` | `draft → active → (amended \| renewed \| terminated \| expired)` (D3) |
| `version` + `parentContractId` / `supersededById` | the amendment/renewal chain (D3) |
| `startDate` / `endDate` | business dates (Cairo calendar, like Leave); `endDate` null for open-ended |
| `variables` | the **resolved placeholder values** frozen at generation (D9) |
| `renderedHtml` | the immutable rendered document snapshot (D9) |
| `pdfFileId` | the generated PDF in the platform Files service (D8) |
| `terminatedAt/By/Reason`, `generatedAt/By` | lifecycle bookkeeping |

### D3 — Lifecycle state machine

```
draft ──generate──▶ active ──amend────▶ amended   (superseded by the new version)
  │                   │  └──renew────▶ renewed    (superseded by the new contract)
  └──delete           ├──terminate──▶ terminated (reason + date, audited)
                      └──endDate passes──▶ expired (hourly sweep, D11)
```

- **Draft** holds employee + template + editable variable overrides; it renders a preview
  but has no snapshot yet and may be deleted.
- **Generate** freezes everything (D9): resolves variables, stores `renderedHtml`, queues
  the PDF, activates the contract. From that moment the document is immutable.
- **Amend** = a new contract **version** (same `code`, `version+1`, new effective dates
  and/or template) generated from current employee data; the old version becomes `amended`
  and keeps its snapshot. **Renew** = a new contract (new `code`, `version 1`) linked via
  `parentContractId` for a fresh period; the old one becomes `renewed`. **Terminate**
  records reason + date and revokes nothing retroactively (the snapshot stays).
- One **active** contract per employee per `type` (business rule; overridable types like
  allowances contracts are a catalog flag).

### D4 — Templates: admin-owned, versioned, clonable, archivable

Collection `hr_contract_templates`: `key` (stable id), `name` (ar/en), `language`
(`ar` | `en` — a template targets ONE language/direction; HR **clones** it to produce the
other), `contractTypeId`, `status` (`draft`/`active`/`archived`), `version` (append-only
version chain — editing an active template creates version N+1; existing contracts keep
their pinned version), structured **sections**:

- `header` (rich text) + `logoFileId` (uploaded via platform Files)
- `body` (rich text with placeholders)
- `footer` (rich text)
- `signatures[]`: labeled signature blocks (e.g. Employee / HR Manager / Company), each an
  optional name/title line + signing line

**D4a** — `hr_contract_types` admin catalog (name ar/en, `allowsEndDate`,
`multipleActiveAllowed`, status) so new contract kinds never need a developer either.

### D5 — Placeholder catalog (server-owned)

A single server-side **variable registry** drives both rendering and the editor's variable
browser (never two lists to keep in sync). Initial catalog:

| Placeholder | Source |
|---|---|
| `{{employee.fullName}}`, `{{employee.employeeCode}}`, `{{employee.nationalId}}`, `{{employee.address}}` | Employee aggregate |
| `{{job.title}}`, `{{department.name}}`, `{{branch.name}}` | employment placement (localized to the template language) |
| `{{salary.basic}}`, `{{salary.currency}}` | employment salary (formatted per language) |
| `{{contract.startDate}}`, `{{contract.endDate}}`, `{{contract.code}}` | the contract itself (localized date format) |
| `{{company.name}}` | Organization singleton |

Exposed as `GET /hr/contract-variables` (key, label ar/en, sample). Unknown placeholders
fail template save with a readable error; **missing values at generation** are listed to
the user (e.g. employee has no address) and block generation unless explicitly overridden
per-field in the draft.

### D6 — Rendering (server-side, one engine)

Rendering happens **server-side only** — one implementation, no client/server drift: the
sanitized rich-HTML sections + the resolved variable map go through the existing pure
`renderTemplate` substitution engine. The **live preview** in the create screen and the
template editor calls `POST /hr/contracts/preview` (template + employee [+ overrides]) —
debounced, returns rendered HTML displayed in a sandboxed iframe (print stylesheet
applied, A4 page box). Stored template HTML is sanitized on save (allow-listed tags/
attributes; no scripts/iframes/external URLs — images only via platform Files ids).

### D7 — Editor: TipTap, structured, variable-aware

The template editor uses **TipTap** (MIT, self-contained — CSP stays closed): toolbar
limited to print-sensible marks (headings, bold/italic/underline, lists, alignment,
tables), RTL/LTR per template language, plus a custom **variable node** — placeholders are
inserted from the **variable browser** side panel (click-to-insert, rendered as chips,
stored as `{{key}}` text). Header/footer/logo/signature blocks are the D4 structured
fields, not free-floating content — so every template prints consistently.

### D8 — PDF strategy

**Recommended:** server-side PDF via headless Chromium (`puppeteer-core` + a pinned
chromium) rendering the stored snapshot HTML — executed as a **BullMQ job in the worker
process** (never in a request), stored through the platform Files service, linked as
`pdfFileId`, downloadable via the existing signed-URL flow. Reasons: authoritative
identical output for every viewer, archivable artifact, auditable download.
- Until the PDF job lands (or if it fails), **Print** opens the snapshot HTML in a print
  view (`@media print` A4 stylesheet) — the browser's print-to-PDF gives the same layout;
  the action stays available forever as the fallback.
- Deployment note: chromium must be present in the worker image (documented in the
  Railway guide; the build adds the apt package). If the approver prefers to avoid the
  dependency, phase 1 ships with print-view only and `pdfFileId` stays null — the schema
  and UI don't change. **Approver choice requested (§13 Q1).**

### D9 — Immutability of generated documents (hard invariant)

At generation the contract stores: the **pinned** `templateId+templateVersion`, the full
**resolved variable map**, the final **`renderedHtml`**, and (async) the PDF file. None of
these are ever updated afterwards — re-rendering an issued contract is **not implemented**
(no code path). Template edits create new template versions used only by future contracts.
Amendments generate a **new** version with its own snapshot. Preview/Print/Download always
serve the stored snapshot, never a fresh render.

### D10 — Permissions, audit, events

Permissions: `contract.view` (scoped like employees), `contract.create`,
`contract.generate`, `contract.amend`, `contract.renew`, `contract.terminate`,
`contract.print` (print/download — audited as `export`), `contractTemplate.manage`,
`contractType.manage`.
Audit: `create`, `contractGenerated`, `contractAmended`, `contractRenewed`,
`statusChange` (terminate/expire), `export` (print/PDF download), template
`create`/`update`/`statusChange` + `templateCloned`.
Events (reliable tier): `hr.contract.generated`, `hr.contract.terminated`,
`hr.contract.expired` — public integration surface for Payroll/Attendance later.

### D11 — Expiry sweep + notifications

Scheduled task `hr.contracts.expirySweep` (hourly, like offers): fixed-term contracts past
`endDate` → `expired` + event + audit. Setting `contracts.expiryNoticeDays` (default 30):
the sweep also notifies `contract.view` holders about contracts ending within the window
(template `hr.contract.expiringSoon`, admin-editable) — once per contract.

### D12 — Employee page & integrations

The Employee profile gains a read-only **Contracts tab** (list of that employee's
contracts, linking into the module) — the module remains the single writing surface.
Creation pre-fills salary from the employment record (which Stage-5 seeded from the
accepted offer snapshot). Payroll (future) consumes `hr.contract.*` events and the
active-contract query — no redesign expected.

## 3. API surface (summary)

| Endpoint | Permission | Purpose |
|---|---|---|
| `GET /hr/contracts` (+filters employee/type/status/date) | contract.view | list |
| `POST /hr/contracts` | contract.create | create **draft** (employee + template + type + dates + overrides) |
| `GET /hr/contracts/:id` | contract.view | detail incl. snapshot metadata |
| `POST /hr/contracts/preview` | contract.create | live render (draft or ad-hoc) — never persisted |
| `POST /hr/contracts/:id/generate` | contract.generate | freeze snapshot + activate + queue PDF |
| `GET /hr/contracts/:id/document` | contract.print | the stored snapshot HTML (print view) — audited |
| `GET /hr/contracts/:id/pdf` | contract.print | signed-URL redirect to the stored PDF — audited |
| `POST /hr/contracts/:id/amend` / `/renew` | contract.amend / contract.renew | new version / linked new contract (draft) |
| `POST /hr/contracts/:id/terminate` | contract.terminate | reason + date |
| `DELETE /hr/contracts/:id` | contract.create | drafts only |
| `GET/POST/PATCH /hr/contract-templates` + `/:id/clone` + `/:id/archive` | contractTemplate.manage | template CRUD (versioned) |
| `GET /hr/contract-variables` | contractTemplate.manage ∪ contract.create | the variable-browser catalog |
| `GET/POST/PATCH /hr/contract-types` | contractType.manage | contract-type catalog |

## 4. Web UX

- **`/contracts`** — list page per the requirement: Employee, Contract Type, Version,
  Status, Start Date, End Date + row actions **Preview / Print / Download PDF / Amend /
  Renew / Terminate** (permission- and state-gated); filters (employee, type, status,
  expiring-soon); create entry.
- **`/contracts/new`** — two-pane creation: left = employee picker (preselected when
  arriving from the employee profile), template + type + dates + per-variable overrides;
  right = **live preview** (debounced server render, A4 iframe). Generate = confirm dialog
  → snapshot → detail page.
- **`/contracts/:id`** — detail: snapshot viewer, lifecycle timeline (versions chain),
  actions.
- **`/contracts/templates`** — template list (status/language/type) with Create / Edit /
  **Clone** / **Archive**; **`/contracts/templates/:id`** — the D7 editor: structured
  sections, logo upload, signature blocks, variable browser, live sample preview (rendered
  with sample data).
- Full ar/en i18n; the RENDERED document follows its template's language/direction.

## 5. Test plan (integration, mirrors prior modules)

Template lifecycle (create → version-on-edit → clone → archive; sanitization; unknown
placeholder rejected) · contract flow (draft → preview → generate: snapshot frozen,
variables resolved, one-active rule) · **immutability proof**: edit the template after
generation → stored snapshot byte-identical, new contract uses the new version · amend/
renew chains · terminate + expiry sweep + expiring-soon notice · permission matrix ·
missing-variable blocking · print/download audit (`export`) · employee-tab read view.

## 6. Non-goals (this phase)

E-signature, approval chains (Workflow module later), payroll calculations, bulk
generation, DOCX import/export, historical back-dating rules beyond start/end dates.

## 7. Open questions for the approver — RESOLVED (Revision 1)

- **Q1 (D8): approved** — server-side PDF via headless Chromium in the worker.
- **Q2 (D4): confirmed** — one language per template; clone for other languages.
- **Q3 (D3): confirmed** — one active contract per employee per contract type.

## 8. Revision 1 — approver amendments (A1–A12)

### A1 — Configurable contract numbering

The number format becomes an org **setting** `contracts.numberFormat` — a pattern of
tokens `{prefix}`, `{year}`, `{seq}` with configurable prefix and sequence padding
(default `ECMS-CON-{year}-{seq:6}` → `ECMS-CON-2026-000001`). The sequence stays a single
atomic counter per year (`hr_sequences`, like offers/employees). A format change affects
**future** contracts only; every issued number remains immutable forever (D2). The
rendered number is also a placeholder (`{{contract.code}}`, D5).

### A2 — Template-version permanence (confirmed hard invariant)

Restates D9 as an approver requirement: a generated contract **permanently references the
exact template version** (`templateId` + `templateVersion`); editing a template creates a
new version consumed only by future generations — no code path can re-render or relink an
issued contract.

### A3 — Variable snapshots (confirmed hard invariant)

Besides `renderedHtml`, the contract permanently stores the **full resolved variable map**
used at generation (D2 `variables`), now with per-variable **provenance** — each entry
records its source (`employee` / `employment` / `organization` / `contract` / `manual
override` + who overrode). Future audits can explain where every printed value came from.

### A4 — Immutability of Signed / Archived contracts

The D3 machine gains two states:

```
draft ─(approve, A7)─▶ active ─sign─▶ signed ─archive─▶ archived
```

- **`signed`** — the manual signature record for phase 1 (A5): each D4 signature block is
  marked signed (who recorded it, when, optional scanned signed copy as an attachment —
  A6). All blocks signed ⇒ contract `signed`.
- **`archived`** — terminal filing state for superseded/terminated/expired contracts.
- From `signed` or `archived` the contract is **fully immutable** — document, metadata and
  dates. The only permitted operations are the lifecycle transitions themselves:
  **amend/renew produce a NEW version/contract** (each with its own snapshot); terminate
  records the termination on top without touching the document. Direct edits are refused
  (`CONTRACT_IMMUTABLE`, 422).

### A5 — Electronic-signature future-proofing

Signature capture goes behind a **provider seam** (`signature-provider.ts`, mirroring the
storage/WhatsApp driver pattern): `manual` (phase 1 — HR records physical signatures) and
future `docusign` / `adobesign` drivers implementing `initiate(contract, signers)` +
`handleCallback(webhook)`. The contract's signer records (block, status
`pending`/`signed`/`declined`, method, `signedAt`, evidence file, provider envelope id)
are provider-agnostic, so integrating a provider changes **no lifecycle state or schema**
— only a new driver + its webhook route.

### A6 — Attachments (platform Files)

Contracts carry categorized attachments — NDA, annex, scanned signed copy, approval
document, other — through the **existing Files service** (upload validation, signing,
retention, audit all inherited; a seeded `hr.contract` file category). Attachments are
addable in every state (they never mutate the contract document); removal is blocked once
the contract is `signed`/`archived` except by `contract.terminate`-level permission, and
always audited.

### A7 — Approval compatible with the Workflow Engine (ADR-011)

Phase 1 ships a **single-step approval gate**: `draft → (submit) → pendingApproval →
(approve/reject: permission `contract.approve`) → approved → generate`, toggled by the
org setting `contracts.requireApproval` (default **on**; off ⇒ draft generates directly).
The approval record is stored as **workflow-shaped steps**
(`[{step, decidedBy, decision, note, at}]`) and emits `hr.contract.approvalRequested` /
`hr.contract.approvalDecided` — when the Workflow Engine lands, it replaces the
*driver* of this gate (who decides and in what order) while statuses, records and events
stay identical. No redesign.

### A8 — Employee timeline

Every lifecycle event — created, approved, signed, generated, renewed, amended,
terminated, expired, archived — is recorded **twice**: the audit entry on the contract
(D10) and an **activity entry on the Employee** (`hr.contract.*` message keys), exactly
how personnel actions surface. Contracts therefore appear in the Employee timeline and
the Electronic Employee File automatically.

### A9 — Leave boundary (read-only)

Leave Management **never** writes to contracts, and Contracts never mutates leave.
Contracts may *read* leave data solely for reporting/rendering (e.g. a future report
placeholder); the dependency direction is one-way and report-only.

### A10 — Payroll reads snapshots, never live data

Payroll (future) consumes **contract compensation snapshots** — the A3 frozen variable
values (`salary.basic`, `salary.currency`, allowances when added to the catalog) of the
relevant contract version — never mutable employee/employment records. The module exposes
`GET /hr/contracts/active-snapshot?employeeId&at=` (the contract version in force at a
date) plus the `hr.contract.*` events. Compensation used by a past payroll run stays
historically stable by construction: amendments create new versions; old snapshots never
change.

### A11 — Server-side PDF only (security invariant)

PDFs are generated **exclusively server-side** (worker, Q1) from the **stored, sanitized
snapshot** — the API accepts no client-supplied HTML anywhere: preview renders
server-side from the saved template + server-resolved variables (D6), generation freezes
the server render, and the PDF job reads only the stored snapshot. A browser can
therefore never alter contract content ahead of PDF generation.

### A12 — Search + reference number

The contract gains an optional **`referenceNumber`** (free external/manual reference,
searchable). `GET /hr/contracts` supports free-text `search` across **contract number,
employee name + employee code, and reference number** (indexed), combined with the
structured filters **contract type, status, start/end date ranges** — same pattern as the
employees/offers lists.

## 9. Revision 2 — final amendments (A13–A22)

### A13 — Asynchronous generation

`POST /hr/contracts/:id/generate` performs only the synchronous, cheap part — variable
resolution + validation (A16) and the snapshot freeze — then **enqueues** the document
job and returns immediately. The contract carries a **generation state**
(`generation.status`: `queued` → `rendering` → `completed` | `failed` + `error`), polled
by the UI to show progress; the PDF is produced in the **worker** (D8/A21). Large
templates never block an API request; a failed job is retryable (`/generate/retry`)
without touching the frozen snapshot.

### A14 — PDF integrity metadata

Every generated PDF embeds (document info + a footer line): generation timestamp,
**generator version** (platform version + renderer identifier), template version,
contract version, and the **SHA-256 hash of the stored snapshot HTML**. The same fields
are persisted on the contract (`generation.integrity`) so a future verification tool can
recompute and compare without opening the PDF.

### A15 — One immutable file per contract version

Each generation/amendment writes a **new** Files record — never a replacement. The
contract version keeps its `pdfFileId` forever; an amendment's new version gets its own
file. Files-service retention/immutability applies; nothing in the module can overwrite
a stored document.

### A16 — Variable validation (fail loud, never silent)

Generation resolves **every placeholder used by the pinned template version** and fails
with a structured **validation report** (`[{placeholder, source, reason}]`, error
`CONTRACT_VARIABLES_MISSING`, 422) when any required value is absent — an unresolved
`{{…}}` can never reach a rendered document. The create screen surfaces the report next
to the fields; manual per-variable overrides (A3) are the escape hatch.

### A17 — Template publishing gate

Template versions carry `draft → published → archived`. **Only a `published` version can
generate** (draft versions render sample previews only); editing a published version
creates the next `draft` version — publishing it never touches contracts generated from
earlier published versions (A2). Archiving hides a template from new drafts; history
stays.

### A18 — Preview ≡ final document

One rendering path (D6/A11): the preview endpoint and the PDF job consume the **same
server-side renderer and the same print stylesheet** — the PDF is chromium printing the
exact HTML the preview iframe shows (same page box, fonts, margins). Pixel parity is a
test-guarded invariant, not an aspiration: preview output and the PDF job's input are
byte-identical HTML.

### A19 — Template audit trail (recoverable history)

Every template edit records who/when/what: the append-only version chain (D4) keeps
every prior version **readable and restorable** (restore = clone an old version into a
new draft), and each version stores `changedBy`/`changedAt` + an audit entry with the
field-level diff. Nothing about a template's history is ever deleted.

### A20 — Storage layout (snapshot + PDF together)

The contract version stores the rendered **HTML snapshot** (source of truth) alongside
the generated **PDF file** (A15). Every future export — reprint, re-download, future
formats — reads the stored snapshot/PDF; **no export path regenerates from mutable
data**, ever.

### A21 — Deterministic, print-ready PDFs

A4 with fixed margins, **embedded fonts** (bundled Arabic + Latin faces shipped with the
renderer — no system-font dependence), deterministic chromium print settings
(`printBackground`, fixed scale, no headers/footers beyond the A14 integrity line) so the
same snapshot yields the same document on every environment.

### A22 — Stable query service (no direct table reads)

Consumers (Payroll, Employee Files, Workflow, Document Management) integrate ONLY
through the module's **query seam** (`contract-query.service.ts` behind the module
barrel) — `activeSnapshotAt(employeeId, date)`, `listForEmployee`, `getSnapshot(id)` —
plus the `hr.contract.*` events. The collections are module-private; the seam's DTOs are
the compatibility contract.

## 10. Revision 3 — approver freeze confirmation + additional requirements (R1–R8)

The approver confirmed the freeze of Revision 1 with all amendments A1–A12 and the three
decisions (Q1 chromium-from-day-one, Q2 single-language templates with independent
version histories, Q3 one active contract per employee per type — amendments/renewals/
replacements version, never mutate), and attached eight additional requirements. Six are
already frozen decisions; the mapping is recorded so nothing rests on memory:

| Req | Requirement | Status |
|---|---|---|
| R1 | Permanent contract number — independent of employee/template/contract version, never changes | **Frozen as A1**: the number is issued from the atomic per-year sequence at draft creation and is immutable (unique index as second defence). Per the approved D9/Q3 semantics, an *amendment* is the SAME contract at the next `contractVersion` — the number stays; a *renewal/replacement* is a NEW contract with a NEW number. |
| R2 | Verification QR in every generated PDF | **NEW — A23** below |
| R3 | Configurable company branding (logo/header/footer/watermark/colors) independent of the template body | **NEW — A24** below |
| R4 | Deterministic variable resolution; fail loud with a report | **Frozen as A16** (`CONTRACT_VARIABLES_MISSING` + structured issue list; broken referents resolve empty and surface the same way) |
| R5 | Strict immutability once Signed; corrections only via amendment | **Frozen as A4** (`CONTRACT_IMMUTABLE`) |
| R6 | Complete audit trail (template create/edit, rendering, generation, approvals, signatures, downloads, lifecycle) | Frozen across D10/A19 (+ platform Files audits every download individually); the one gap — the worker-side RENDERING step — closes as **A25** below |
| R7 | Draft/Published template workflow; editing Published forks a Draft | **Frozen as A17/A19** |
| R8 | Renderer abstraction; the domain never depends on Chromium | Already built as the `platform/pdf` seam; formalized as **A26** below |

### A23 — Verification QR (document authenticity)

Every PDF carries a QR encoding a verification URL:
`{WEB_PUBLIC_URL}/verify/contract?code={contractNumber}&key={sha256}` — the SHA-256 from
the A14 integrity metadata acts as the verification key (unguessable, bound to the exact
snapshot). A **public** endpoint `GET /hr/contracts/verify` answers with a minimal
non-PII verdict: `{ valid, code, contractVersion, status, generatedAt, templateVersion,
generatorVersion }` — never employee data. A public web page at `/verify/contract`
renders the verdict for anyone scanning the QR. The QR (like the A14 integrity line) is
injected at PDF-render time, so the stored snapshot's hash stays verifiable against the
snapshot bytes.

### A24 — Company branding profile

A module-owned singleton (`hr_contract_branding`, managed under
`contractTemplate.manage`, fully audited) configures branding INDEPENDENTLY of template
bodies: logo (uploaded via Files with public visibility), header line, footer line and
watermark (each ar+en — the rendered document picks its template's language), and the
primary brand color. The renderer applies branding around the template's own sections
(logo strip + header line above, footer line below, diagonal watermark behind, color on
headings/borders) at GENERATION and PREVIEW alike (A18 parity) — so branding is frozen
into each snapshot: changing branding later never alters issued documents (A2/A20).

### A25 — Rendering audit record

The worker-side PDF job records an audit entry (`contractRendered`) on completion —
including whether a PDF was stored or the no-driver fallback applied — and on failure
with the error. This closes the R6 audit inventory: template create/edit/publish/clone
(diffed), generation (sha + pinned version), approvals, signatures, downloads (platform
Files), exports, lifecycle transitions, and now rendering.

### A26 — Renderer abstraction (formalized)

The Contracts domain calls only `platform/pdf` (`pdfDriverEnabled()`,
`renderPdfFromHtml(html)`); the Chromium driver lives in `infrastructure/pdf` behind the
`CHROMIUM_PATH` env (empty = disabled → print-view fallback). Introducing another
renderer is an infrastructure swap — no business-logic change. This is a standing
architectural invariant, not an implementation detail.

## 11. Revision 4 — «مستندات التعيين»: the printed hiring set (A27)

The owner: «لما بدوس على إنشاء وتوليد مستندات … عاوز يجبلي كل الحاجه اللي هتتطبع للشخص دا علي حسب
وظيفتو … سواق كانت من العقد او نمازج التعيين الخاصة بيه». A new hire signs a contract and a handful
of company forms (declarations, the data sheet, the job description card, the bank letter), and
which forms depends on the job.

### A27 — Templates print as contracts or forms, for chosen jobs, as one set

- **Kind.** A template is a `contract` (everything above applies) or a `form`. A form is printed,
  never contracted: it has no contract type, no number, no snapshot and no approval. It cannot be
  the template of a contract (refused at create, update, amend and renew). A pre-A27 row reads as
  a contract for every job.
- **Jobs.** `allJobs`, or the `jobTitleIds` it prints for. A template for no job prints for nobody,
  never for everybody; publishing one is refused.
- **Print order.** Smaller first, within the set.
- **The set.** `POST /hr/contracts/hiring-pack {employeeId}` (`contract.print`) returns ONE A4
  document: the employee's contract, then every published form for the employee's job.
  - The contract printed is the employee's current one (`active`/`signed`), re-rendered from its
    PINNED template version and FROZEN variables — the snapshot's content (A2/A3/A21).
  - With none, the set finishes an in-progress one or makes one, through the ordinary create and
    generate: from the published contract template of the employee's job, starting on the
    employment's start date, for one year (to the day before the anniversary) when the type is
    fixed-term. Numbering, approval and A16 all apply. Making one needs `contract.create` and
    `contract.generate`.
  - Whatever keeps the contract out (`noTemplate`, `approvalRequired`, `notPermitted`,
    `missingValues`, `notCreated`) is returned beside the set; the forms print regardless.
  - The set is audited on the employee (`export`, format `hiringPack`).
- **Forms fail nothing.** A value the record lacks prints as a dotted line, to fill in by hand.
- **Layout.** A form wears the company letterhead (the company name and «إدارة الموارد البشرية»,
  the shared EGYCASH logo) inside a page frame, closed on every page it runs over; the contract keeps
  A24's branding. Each document of the set starts on a fresh page. The frame is the border of the
  named page `form` that every form is laid out on (`@page form`); the contract stays on the default
  page, unframed. (A table repeating its header and footer rows left a page open at the bottom when
  the text ran close to the foot of the page.)
- **Variables.** New catalog keys for the forms: mobile, birth date, marital and military status,
  qualification, graduation year and institution, hiring date, weapon-licence expiry, start date and
  its day, today's day, and the salary split (`salary.gross`, `salary.fixed` 70%,
  `salary.attendanceBonus` 30%, `salary.grossInWords`) — the same split the register screen shows,
  from one shared implementation. **Dates in an Arabic template render day/month/year**
  (`15/11/2026`), as the company's papers write them; English stays ISO. Contracts generated before
  keep their frozen values.
- **Screens.** «طباعة المستندات» heads the employee's «مستندات التعيين»; «تعيين» lands there (the set
  opened if missing, `POST /hr/hiring-documents/open`); a generated contract offers it too. The
  contract wizard offers the employee's job's contract template first and never a form.

### A27, stage 2 — the owner's papers, written on boot

- **What.** His contract (fixed-term, one year), the data sheet, the work-receipt and relatives
  declarations and the bank letter (every job), the weapon declaration (every job, ticked for crew
  leaders only — A28), and seven job
  description cards — `hiring-templates/hiring-papers.ts`, his words as he prints them (listed in
  `VERBATIM_PAPERS`). Where his paper leaves a line for the employee's facts it is a placeholder;
  lines filled by hand stay dotted. His sample bank letter's employee is not in it.
- **Which jobs.** By name, folded (`أخصائى عد و فرز` = `اخصائي عد وفرز`): a job named as the paper
  says, or that name followed by more words (`أمين خزينة أول`). The ATM crew leader's card goes to
  `قائد طاقم صراف آلي…` and to plain `قائد طاقم`. (The weapon declaration went to every `قائد طاقم…`
  and `أخصائي نقل أموال…`; A28 gives it to every job — the boot widens the row as it wrote it.)
- **How.** `syncHiringTemplates()` on every API boot, after the navigation sync. A paper is known by
  its template key (`egycash.hiring.*`) and written once: published when it is for every job or has a
  job, else a draft. A draft nobody has touched is matched again on each boot and published once a
  job carries its name; a published paper nobody has touched gains, on the next boot, a job carrying
  its name created since (stage 3 — none is ever taken away). Any edit, publish, archive or delete by
  a person is final. The contract gets
  the company's own «محدد المدة» type when there is one, else one is made. A failing paper is logged
  and never stops the boot.

### A27, stage 2b — his papers as he prints them: blank, his layout, his words

- **Blank.** «نموزج 1 و العقد و خطاب البنك هما الوحيدين اللي هيتملو … و الباقي لازم يكون فاضي
  الموظف هو اللي يكتب بياناته فيه و يمضي». Every form but the bank letter carries no placeholder:
  the data sheet, the work-receipt, relatives and weapon declarations and the seven cards print as
  his blank paper, a dotted line where the employee writes. On «عقد جديد» their «تعديل» shows the
  paper and says it prints blank.
- **As the original.** «رجعهم كلهم زي الاصل»: his type sizes and line spacing, his shaded heading
  boxes, label-and-dotted-line rows without borders, his signature lines as words only, each card in
  his own shape (four columns, or label and value in one cell, with that card's spelling), his
  document-control line at the foot of the page where his paper has one (gone since stage 2d) — and
  his spelling, the slips the first copy corrected put back.
- **How.** The sanitizer allows a fixed set of layout classes (`PAPER_CLASSES`: `plain`, `cols`,
  `dots`, `band`, `foot`, `rule`, `t10`–`t16`, `l15`/`l2`/`l3`), styled in the form stylesheet; any
  other class is dropped (A11). The template editor keeps them on save. A form's footer section sits
  at the foot of its page.
- **His contract too.** Bold 14pt at near-single spacing (his Normal style), the title at 20pt,
  clauses under starred bullets, his salary lines (no table), his spelling, and the page number at
  the top from the second page («- ٢ -»), as the page's own margin box (`@page @top-center`). His
  basmala and his document-control line were on it until stage 2d. Forms' pages carry no number.
- **Reaching a database written before.** Each paper has a `revision`; the row carries the
  `paperRevision` it was written at. The boot rewrites a row it wrote, and nobody has touched since,
  to a newer revision (its sections, placeholders and signatures). A row somebody edited keeps their
  edit.

### A27, stage 2c — «نموذج رقم (1)», the social-insurance registration

- **What.** «دا هنزودوا مع النمازج»: the authority's form (طلب اشتراك مؤمن عليه, two pages: the
  form, then the instructions and the declarations overleaf) is the fourteenth paper — every job,
  printed right after the contract (`egycash.hiring.insurance-form-1`, print order 5). His copy is a
  Legal-size scan; it prints on A4, tighter, in the same order.
- **On his own pages (revision 3, 2026-11-16).** «انا عاوز النموزج بردو شبه منا بعتو بظبط مفهوش اي
  تعديل خالص … بس الشكل اللي ادتولك بظبط». The form is no longer drawn again: its two pages ARE his
  scan (`contracts/form-one-scan.ts`, 1700 × 2800 pixels each, four greys), on the margin-less page
  `scan`, standing on the A4 page's full height. The values below are written on them, each at its
  place (`at` and one class per place, measured on the scan in its pixels and set in millimetres).
  An empty value writes nothing. «تحريراً في» takes today's day, month and year
  (`contract.currentDay` / `currentMonth` / `currentYear`) between the form's strokes.
- **Filled.** With the contract and the bank letter, the one form filled from the record: the
  category (عاملين لدى الغير, ticked), the company's name (twice), the employee's insurance number,
  national ID, name, nationality, qualification and job, the start date in its day / month / year
  boxes, the address, phone and email, the date it is written, and his name in the declaration
  overleaf. **The basic wage** the owner registers every new hire at («عاوزين نخلي رقم … دا يبقا
  الاجر الاساسي في نموزج 1»), written in its boxes. What the record does not hold — the codes, the
  signatures — stays for the hand. (Revision 4 fixed the establishment's number and address on the
  form, and A29 moved them and the wage into «بيانات الشركة في أوراق التعيين», §13.) New variables:
  `employee.nationality`, `employee.email`, `employee.insuranceNumber`,
  `employment.startDay/Month/Year`.
- **As drawn.** Digit boxes (`<span class="cells cN">`, one box per character, left to right — the
  renderer fills the N boxes from what the span holds), small boxed tables for the wages and codes,
  the section names in rounded boxes on a line, the authority's emblem (`nosi`, cropped from his
  copy). The form brings its own head (`ownhead`): no company letterhead, and it prints on the bare
  page without the forms' frame.

### A27, stage 2d — the salary, the figures and the copies of the contract (2026-12-31)

- **The salary is one figure.** «عايز أشيل 4 خانات … وأجيب مكانه ( الراتب ) … وزود معاهم كمان أجر/دخل
  الاشتراك … مقسوماً على 1.3». On «تعديل», for the contract and for form 1, the gross is typed and the
  rest shows beside it, computed (`SalaryFields`, the register screen's own section). The resolver
  counts `salary.fixed`, `.attendanceBonus` and `.grossInWords`, and form 1's `salary.insurancePounds`
  / `insurancePiasters` (gross ÷ 1.3) and `grossPounds` / `grossPiasters`, from the gross typed for the
  person, else from their record (`GROSS_PART_KEYS`). A part typed on its own is dropped, one saved
  before is no longer read; the contract screen's own overrides (A16) still stand. The gross typed
  here is the papers', never the employee's file. A contract already held shows the figures it was
  issued with. The authority's yearly maximum for the subscription wage is not applied.
- **Form 1's two wages** were the job's «الراتب الثابت» from the organization chart
  (`job.fixedSalaryPounds` / `Piasters`, still in the catalog); they are the person's own now.
- **The contract's text.** No basmala; the second party's name is blank at the signatures; «البند
  الثالث» opens the second page: its heading carries the class `page2`, and the renderer gives the
  text before it a page's height (`withFirstPage`), so a first page that runs over in another font
  leaves no page half empty. A clause's title never stands alone at the foot of a page.
- **Arabic figures** in everything a contract in Arabic prints: the text, the values, numbered lists
  and page numbers (`arabicFigures`, form 1's own). A word with a Latin letter in it (an e-mail
  address, the contract's code) keeps its figures. The stored values are unchanged.
- **No document-control line** (`EGYCASH-HR-F-… · Issue / Rev. no. · Issue date`) on any paper. The
  renderer drops one from a template somebody edited too (`table.foot`).
- **Copies.** Four of the contract, two of form 1, one of every other paper (`paperCopies`), in one
  document. The number stands under the tile of the first two and is changed there for that print, 1
  to 10 (`copies: [{key, copies}]`, a list because the API drops a request's keys that hold a dot).
  A preview shows each paper once.
- **Both sides of the sheet.** A web page cannot choose «على الوجهين»; the screens say to, and the
  browser remembers it. One job is all on both sides or all on one, so the set is laid out for both:
  `print-sheets.ts` counts each paper's pages in the print tab, puts a blank page after a paper that
  ends on the front of a sheet, and numbers each contract from its own first page. The two-page job
  cards come out on one sheet.

### A27, stage 2e — «اعتماد وطباعة» (2026-12-31)

- **What.** With the approval gate on (`contracts.requireApproval`, the default), a print left the
  contract out and said so in a line the toast cut short; the approval was two presses away, on the
  contract's own page. «أضف زرار الاعتماد»: the employee's «طباعة العقد والمستندات» says before the
  print that the ticked contract awaits approval (`contractNeedsApproval`), and offers «اعتماد وطباعة
  المحدد» to whoever holds `contract.approve`, `contract.create` and `contract.generate`. Anybody else
  is told they may not approve it. The plain print beside it approves nothing. A draft whose approval
  was last refused says so there, with what was said (`contract.rejection`).
- **How.** `POST /hr/contracts/hiring-pack` takes `approve: true`. The contract, made first if there is
  none, goes through the gate's own steps (A7), submitted and approved, each audited and recorded as
  on its page, then is generated and printed. Without the permission the flag changes nothing: the
  note stays `approvalRequired`.
- **A contract that lacks a required value is not approved.** It is checked first and stays a draft,
  where the value can be typed; an approved contract is no longer edited.
- **The notes.** Why there is no contract is a short title, «لم يصدر العقد.», with the reason and what
  to do under it, on all three screens. When nothing printed because of the contract, that is said in
  place of «لا توجد مستندات منشورة لوظيفة هذا الموظف».
- The gate itself is unchanged, and so is the bulk print, which approves nothing.

### A27, stage 3 — the papers COLLECTED are the employee's job's too

- **What.** A hiring document type (the signed papers uploaded to «مستندات التعيين») is collected
  for every job (`allJobs`, the default and what every type written before reads as), or only for
  `jobTitleIds`. A type for chosen jobs with none chosen is refused (400): it would be collected from
  nobody.
- **The checklist.** Each set shows and requires only the active types its employee's job collects
  (`HiringDocumentsDto.typeKeys`; `missingRequired` and the completion gate follow it). An employee
  who cannot be read is treated as an unknown job: every-job types only. A document already uploaded
  under a type outside the list still shows.
- **The weapon declaration.** «اجباري لقائد الطقم بس اخصائي نقل اموال بتبقا اوبشن»: REQUIRED of
  crew leaders (`weaponDeclaration`), OPTIONAL for cash-in-transit specialists
  (`citWeaponDeclaration`, never holding a set's completion back), asked of no other job. Two rows
  of the one paper, both «إقرار حيازة سلاح» — a job is never both. Matched by name as the printed
  paper is (`hr/shared/job-match.ts`: `CREW_LEADERS`, `CIT_SPECIALISTS`). The
  boot seed writes each once a job carrying its name exists, for those jobs; while no person has
  edited it, a job of that name created since is added on the next boot. A person's edit is final.
- **Printed, unticked but for crew leaders** (A28: «حيازه السلاح هتبقا لكلو بس مطفيه وللقائد هتبقا
  معموله mark»). The printed «إقرار حيازة سلاح» is offered to EVERY job. On every print page («عقد
  جديد», «طباعة لكل المحدد», the employee's tab) it starts TICKED for a crew leader and UNTICKED for
  everyone else: `HiringPaper.tickedFor`, read through `optionalForJob(key, jobName)` into the
  papers' `optional` flag (a job whose name is unknown is offered it unticked). The signed copy
  collected stays as above: required of crew leaders, optional for the specialist.

## 12. Revision 5 — «عقد جديد» for a candidate: print, then hire (A28)

The owner: «هنستبدل زرار التعيين بزرار اسمو طباعه العقد و المستندات … جوه حتت عقد الجديد … toggle
buttoms للنمازج … و بعد ميختار هيبقا فيه 2 زرار … واحد للطباعه … و زرار جمبو علطول اللي هو التعيين …
الزرار ميبقاش active الا لما يطبع اول». And: «لو كنت بعمل عقد … و تلعط او جاهز قفل او سستم تايم اوت
يتعملو ريكورد».

- **Where.** «جاهزون للتعيين» no longer hires: its button is «طباعة العقد والمستندات», which opens
  `/contracts/new?offerId=…` — «عقد جديد» in the candidate's mode (`contract.print`).
- **The candidate is not an employee yet.** The papers print from the employee the accepted offer
  WOULD make (`employeeService.candidateFromOffer`): the offer's terms and the applicant's personal
  data, built exactly as the hire builds the record. Nothing is written by a preview.
- **The page.** The job's papers are ONE row beside the title — its contract (the first by print
  order), the forms every job signs, the forms of this job — each a tile to tick for printing (the
  owner's own tile pattern), with «تعديل» and «طباعة» under it («عاوز المستندات كلها تظهر ك line
  واحد … جمب كلمه عقد جديد»). Below: the form — the contract's term (start; end one year on when
  the type is fixed-term) and the hiring date, then the paper opened by its «تعديل» — and beside it
  that paper as it prints (the contract until another is opened). At the foot, «طباعة المحدد» and
  «تعيين».
- **«تعديل»** opens the paper's values in the form, each typed in for the candidate (A16
  overrides) and saved as its box is left. A value is kept on the record and used by every paper
  that prints it; no template changes. The employee code is not one of these values — the server
  drops an override of it — because it has a box of its own.
- **«كود الموظف»** (owner, 2026-12-30) is typed in the contract's details, the code of the employee
  registered last under it («xxx3069», `GET /hr/contracts/candidates/last-code`, re-read while the page is open). The hiring branch's three digits stand
  beside the box and only the number after them is typed. It must start with the hiring branch's code, and its
  number may be held by no employee and kept for no other candidate
  (`GET /hr/contracts/candidates/:offerId/code-check`, `contract.print`). Changing it after a print
  clears `printedAt`: the papers out carry the old code, so the hire waits for a new print. The
  number is checked again at the hire.
- **The same code on «جاهزون للتعيين»** (owner, 2026-12-30: «connect both of them together»). A column
  shows the code kept with «تعديل» beside it, or «إضافة الكود» where there is none; either
  (`contract.print`) opens the same box in a popup, saved by its button. Nothing is copied: the list reads the number off `hr_candidate_drafts` (`kept-codes.ts`) and
  composes it as the page does. Sorting (`sortBy=employeeCode`) joins that record before the page is
  cut and orders by the number, as the registry does; no code comes last in both directions. A code
  changed is audited on the offer, which makes the lists others have open read it again.
- **The record** (`hr_candidate_drafts`, one per offer) holds what HR ticked or unticked, the
  typed-in values, the term, the employee number kept, and the prints. Every change is saved as it
  is made, in sequence with the version each save returns; a stale save is refused (409) and the
  page reloads from the record.
- **The tiles start as the job ticks them** («مفروض تنور علي اساس الوظيفه اللي خاصه بيه فبينور علي
  النمازج الخاصه بالوظيفه»). The page sends every paper ticked, but the record keeps only how that
  differs from the job: the papers ticked beyond the job's (`added`) and those taken off them
  (`removed`). Every paper HR did not touch follows the job as it now stands, so one «مستندات
  الوظائف» gives the job later starts ticked for the candidate too. Drafts saved before kept the
  whole list (`selected`), ticked against papers since changed; the boot migration
  (`candidate-draft.migration.ts`) gives each the empty choice, so they follow their job again.
- **The first print**, when no code was typed, takes the next employee number from the sequence that no
  other candidate has kept (a typed one raises the sequence past itself instead) and keeps it for the
  candidate, so the bank letter carries the code the hire gives. A candidate never hired leaves that
  number unused. Every print is counted and audited on the offer (`export`, `candidatePapers`).
- **The hire** (`employee.create`) is refused until something was printed. It creates the employee
  with the kept number, then the contract — through the A27 path, from the job's contract template
  with the printed term and the typed-in values the contract prints. What stops the contract is
  returned as a note; the hire stands. The page then lands on the employee's «مستندات التعيين».
- **Many at once** («لو معايا 20 شخص و عاوز اطبعلهم كلهم فنفس الوقت»). «جاهزون للتعيين» ticks
  people (one by one, or all on the page) and offers «طباعة لكل المحدد». Its popup gives EACH PERSON A
  LINE OF THEIR OWN — «كل واحد ليه line جواه النمازج و العقود الخاصه بيه علي حسب وظيفتو، مش كله مع
  بعض فنفس الاختيارات»: their name, job and how many papers are ticked, then the tiles of their own
  job's papers, ticked for that person alone (all / none per line, and for everyone at once). Each
  line starts with every paper of the job ticked but one the job is only offered (`optional`).
  «تأكيد الطباعة» prints ONE document, person after person, each with what was ticked on their line.
  Each print is recorded as on the person's own page (the code kept, so «تعيين» opens there). A
  person who cannot be printed for is reported, not dropped; the others print. At most 50 at a time.
- **Only the person's papers, by department and job** («النمازج المخصصه بس للاداره او الوظائف هي
  اللي هتكون موجوده … فيه وظائف تتفتحلها نمازج معينه و وظائف تانيه ملهاش علاقه بنمازج معينه … علي
  حسب الاداره و الوظيفه»). «عقد جديد», each line of «طباعة لكل المحدد», the employee's tab, the
  printed set and the hire's contract offer a person THEIR papers only, in print order (contracts
  first): what the templates give their job — ticked, but one only offered —, as «مستندات الوظائف»
  changed it for their job in their department. A paper not theirs is never offered nor printed
  for them. One contract: the first ticked by print order. `job-papers/job-papers.rules.ts`.
- **«مستندات الوظائف»** («اعرض الادارات كدا و الوظائف اللي جوه الادارات»). A button at the top of
  «جاهزون للتعيين» (`contractTemplate.manage`) opens every department, closed, with how many jobs are
  in it; opened, a line «كل وظائف الإدارة» that ticks or unticks a paper for all its jobs at once,
  then each job on a line of its own beside every paper — ticked, what a person of that job in that
  department prints. A job nobody holds there yet is added from the department's foot; «حفظ» saves
  the changed lines (audited on the job title, `hiringPapers.<department>`). A job prints one
  contract: ticking a contract unticks the line's other.
  - **A department** is the company's: a branch's department row is keyed by the catalog entry it
    declares (ADR-031), so «العمليات» in every branch is one; a row that declares none is its own.
  - **The jobs in it** are those its people hold — employees who have not exited and candidates
    accepted and not hired yet (the terms they accepted) — and any saved for it here. Job titles
    carry no department of their own.
  - **A line is kept** as what was ADDED to, and TAKEN OFF, what the templates tick for the job
    (`hr_job_papers`, one row per department and job), so a paper published later for every job
    still reaches it, and a line never saved follows its templates. A paper only offered (the
    weapon declaration) stays offered, unticked, unless the line ticks it. A row with no department
    is a job-wide line, as the first release of the popup saved them; a department's own line is
    read first.
- **«مسميات الوظائف لدى التأمينات»** («فيه مسميات وظائف … عندنا مختلفه عن مسميات الوظائف عند
  التامينات»; «هنحط كل الظائف بتاعتنا ك data اساسيه و جمب كل واحده زي زرار صغير كدا اسمو تعديل … مثبت
  فيه المسمي الوظيفي عندنا و التعديل عمتا هيكون ف مسمي الوظيفي لدي التامينات و كود المهنه بس»). A tab of
  «الإعدادات» beside «نموذج التقديم» (`insuranceJobTitle.manage`, its own page).
  - **Every active job of the company is a row**, by name, beside its title at the social-insurance
    authority and its occupation code. No row is added or taken off here: the jobs are the data.
  - **«تعديل»** beside a job opens a small popup with our job title fixed at its top. Only its
    insurance title and its occupation code (up to six digits, or «123/456») are typed. Both left
    empty, nothing is kept for the job.
  - **How it is kept:** `hr_insurance_job_titles`, one row per job, keyed by the job's name folded as
    job names are matched — so the rows the first release of the page saved by hand still reach their
    jobs. Each change is audited (`hr.insuranceJobTitle`).
  - **Form 1.** «نموذج رقم (1)» prints, for a person of the job, `job.insuranceTitle` (its title at the
    authority, else the job's own) in «المسمى», and `job.occupationCode1`/`2` in «كود المهنة»'s two
    groups of boxes (revision 2, so the boot rewrites the row it wrote). The contract keeps the
    company's own name for the job.
  - **Endpoints:** `GET /hr/contracts/insurance-job-titles` (every job) and
    `PATCH /hr/contracts/insurance-job-titles/:jobTitleId {insuranceTitle, occupationCode}`.
- **The employee's tab** («لما ادخل علي موظف … و عاوز اجدد عقد او اطبع نمازج … امكانيه سريعه ان
  اطبعلو»). «طباعة العقد والمستندات» beside «العقود» on the employee's profile (`contract.print`):
  the contract they hold (a generated one still theirs, else one on its way) with «تجديد العقد» —
  the contract's own renewal (`contract.renew`), opened from the day after it ends for one year — and
  their job's papers as the same tiles: tick, print one alone, or «طباعة المحدد». The set takes the
  chosen `keys`: a print that does not ask for the contract never makes one; one that does prints
  the contract held, or makes one as «مستندات التعيين» does.
- **«تعديل» on the employee's tab** («نخلي في امكانيه للتعديل زي معملنا قبل كدا تحت الtoggle تعديل و
  طباعه و تحت يظهر البيانات عشان التعديل و النص التاني الفورم»). Every tile has «تعديل» and «طباعة»
  under it, as on «عقد جديد». Below, side by side: the opened paper's values (the contract first),
  and the paper as it prints (`POST …/employee-papers/:employeeId/preview {key}` — nothing made,
  printed or recorded), redrawn with each change.
  - **What is typed** is kept per employee (`hr_employee_paper_values`, one row, made at the first
    change; `PATCH …/employee-papers/:employeeId/values {overrides, version}`, the whole list each
    time, 409 when stale, each change audited on the employee as `paperValues.<key>`). It is used by
    every paper of theirs that prints the value — on the tab and in «المعينون» — and by a contract
    made from the tab. The employee's file never changes; a blank value gives the record's back.
    Until something is typed, what was typed for them as a candidate on «عقد جديد» stands.
  - **Never typed here:** the employee code, the contract's number and term (`contract.code`,
    `contract.startDate`, `contract.endDate`) — the server drops them.
  - **The contract they hold** (`locked`) shows the values it carries (`contractValues`: frozen at
    generation, or those it would be generated with) and prints as issued — what its verification
    code checks is what is printed. They change only by renewing or amending it.
  - **«تاريخ بدء الاشتراك»** — form 1's start date, boxed in three rows — is one date in the form,
    on the employee's tab and on «عقد جديد»: the start of work unless another is chosen («نسبها by
    default التاريخ مع امكانيه التعديل»).
- **«جاهزون للتعيين» | «المعينون», and «مستندات الوظائف».** A small sliding toggle (the HR
  settings bar, compact) in the head of both lists (`/employees/ready`, `/employees/ready/hired`),
  above the «مستندات الوظائف» button that opens its popup (`contractTemplate.manage`).
  «المعينون» (`contract.print`) lists everybody employed now —
  `employed=true`, `origin=recruitment,direct`: not an external person, not someone whose service
  ended — with search and branch / department / job ticks; ticked people print through the same
  popup as candidates, each on a line of their own with their tab's papers, ONE document, each print
  audited on the employee. A paper not theirs is never printed for them; a contract is made for one
  who holds none only when it is ticked, as their tab does.
- **Endpoints.** `POST /hr/contracts/candidates/:offerId/open`, `PATCH …/:offerId`,
  `POST …/:offerId/render {keys, print, copies?}`, `POST …/:offerId/hire {version}`;
  `POST …/candidates/bulk/open {offerIds}`, `POST …/candidates/bulk/render {people: [{offerId, keys, copies?}]}`;
  `GET /hr/contracts/employee-papers/:employeeId`, `PATCH …/:employeeId/values {overrides, version}`,
  `POST …/:employeeId/preview {key}`, `POST /hr/contracts/hiring-pack {employeeId, keys?, copies?, approve?}`;
  `POST …/employees/bulk/open {employeeIds}`, `POST …/employees/bulk/render {people: [{employeeId, keys, copies?}]}`;
  `GET /hr/contracts/job-papers`, `PATCH /hr/contracts/job-papers {lines: [{departmentId, jobTitleId, keys}]}`.

## 13. Revision 6 — the company's facts on the hiring papers are settings (A29)

Company data never goes into git (`docs/09-guides/railway-deployment.md` §4c). The owner's papers
carried some in their code: who signs for the company in the contract and its head office, the
establishment's social-insurance number and address and the insured basic wage on form 1, and the
payroll bank and the company's code there on the bank letter. They are settings now; the code keeps
the wording only. The owner's eleven decisions of 2026-12-07 took every recommended default.

- **One row** (`hr_hiring_paper_settings`, `key: 'default'`, the ID-card recipe): eight text fields,
  `''` until set (`HIRING_PAPER_SETTING_FIELDS` in `@ecms/contracts` is the one list). The unique
  partial index `ux_hiring_paper_settings_key` is built before the first write; every save carries
  the version it read (a racing first save or a stale one is `409 STALE_DOCUMENT`) and is audited
  (`hr/hiringPaperSettings`, realtime `hr.hiringPaperSettings`). Figures are folded to Latin before
  their rule: the establishment's number 1–7 digits (its seven boxes), the wage exactly 4, the bank
  code 1–12.
- **Who.** `contractTemplate.manage` reads; the same grant company-wide changes them (the people
  who can already rewrite what the papers say). No new permission.
- **Where.** `GET/PUT /hr/contract-templates/hiring-paper-settings`, edited on the card «بيانات
  الشركة في أوراق التعيين» on «قوالب العقود», above the branding card: three groups, a hint under
  each fact (the first party marked required), a notice while nothing was saved and whenever the
  first party is incomplete, read-only without the grant company-wide, and a stale save reads the
  latest copy again. The figures' boxes take the shared numbers-only rule; a text fact refuses
  `< > { } &` (it goes into the paper's HTML as it is); a save that changes nothing writes nothing.
  Its `usedBy` line names the published papers that print the facts, and warns about one whose text
  HR edited — that paper prints what is written in it — and, apart, about one still at its previous
  revision while the copy is held (`held`). The route's body never reaches Sentry.
- **The placeholders.** `company.headOfficeAddress`, `company.legalRepresentativeName`,
  `company.signatoryName` (REQUIRED: a contract without its first party is not generated —
  `CONTRACT_VARIABLES_MISSING`, each empty value a detail, worded on screen by its place on «قوالب
  العقود»; the hiring pack prints the forms with `missingCompanyFacts`; a toast's title is one line,
  cut short past its width, so the global failure toast (`companyFactsMissingToast` in
  `shared/lib/errors.ts`), «عقد جديد»'s draft toast, the hiring pack's note
  (`contract-note-toast.ts`) and the card's save are each a short title with the rest as its
  description, which wraps), and
  `company.insuranceNumber`, `company.insuranceAddress`,
  `company.insuredBasicWage`, `company.payrollBankName`, `company.payrollBankCode` (optional: a
  dotted line or empty boxes). They resolve from the row, read at most once per resolution.
  Scan pages still write them in Arabic figures.
- **What stays wording.** The offices («رئيس مجلس الإدارة», «المدير العام للشركة»), the
  company's name as each paper spells it, the document-control codes, the blank «الاسم/» under
  «(الطرف الأول بصفته)».
- **Never typed per person.** Every `source: 'company'` key (`company.name` included) is left out of
  «عقد جديد»'s and a draft's typed values and of the candidate's and the employee's paper values;
  the resolver ignores an override of one and records none, and a draft never stores one.
- **The rows.** The contract goes to revision 3, form 1 to 6, the bank letter to 3; the boot sync
  rewrites the rows it wrote, untouched since (`isBootRow`). `syncHiringTemplates({ hold })` leaves a
  paper's revision for a later boot. Rows HR edited keep their text. Generated contracts keep their
  frozen values; forms print the current facts every time.
- **The copy, once, from the DATABASE.** `go-live:hr-hiring-paper-facts-to-db:v1`
  (`hr/go-live/hiring-paper-facts-to-db.ts`, api only, AWAITED right before the sync, which would
  erase its source): each value is read from the stored row by matching the NEW sections, with the
  facts' placeholders as capture groups, against the OLD row, read shortest and longest (a row that
  reads two ways is a mismatch) — the source holds no value and no word of the papers (a spec pins
  it). It writes only empty facts, in one transaction with its run row
  (counts only), audited with a `source` line under the seeding admin. A database that never printed
  a hiring paper closes as `notLive`. A mismatch, a contract generated from the old contract row, no
  seeded admin or an error writes nothing and HOLDS the three revisions — the papers print as they
  did. The next release deletes the step.

## Review trail

**Revision 3 (2026-07-27) — FREEZE CONFIRMED BY THE APPROVER:** Q1–Q3 restated and
confirmed; requirements R1–R8 recorded with their mapping (R1/R4/R5/R6/R7/R8 already
frozen as A1/A16/A4/D10+A25/A17/A26); new amendments A23 (verification QR + public
verify endpoint/page), A24 (branding profile), A25 (rendering audit), A26 (renderer
abstraction formalized). Implementation proceeds in the SAME single PR; the PR stays
unmerged until explicit approval.

**Revision 2 (2026-07-26) — DESIGN FROZEN:** final amendments A13–A22 incorporated
(async generation with UI progress, PDF integrity metadata incl. SHA-256, one immutable
file per version, loud variable validation, template publishing gate, preview ≡ PDF
parity, recoverable template audit trail, snapshot+PDF storage with no regeneration on
export, deterministic A4/embedded-font output, stable query seam). Q1–Q3 re-confirmed.
Implementation approved.

**Revision 1 (2026-07-26):** Q1 approved (worker-side chromium PDF), Q2 confirmed
(one language per template + clone), Q3 confirmed (one active contract per employee per
type) — and twelve amendments incorporated (§8): configurable numbering format,
template-version permanence, variable snapshots with provenance, signed/archived
immutability, e-signature provider seam, Files-backed attachments, Workflow-compatible
approval gate, employee-timeline activity entries, read-only Leave boundary,
snapshot-based Payroll reads, server-side-only PDF, and full search + reference number.
**Awaiting the approver's freeze.**
