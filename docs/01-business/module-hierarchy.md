# Module Hierarchy

This document defines the canonical hierarchy of the ECMS Platform: layers, platform services,
business modules, sub-modules, and features. Every identifier introduced here (module IDs,
feature IDs) is **stable** — it is used in permissions, routes, collection names, folder names,
and navigation, and must never be renamed casually.

## 1. The four layers

```mermaid
flowchart TB
    L2["Layer 2 — Business Modules<br/><i>hr · fleet · cash-transport · atm · vault · gold · marketing · administration · compliance · executive · accounting · security · it</i>"]
    L1["Layer 1 — Platform Core<br/><i>auth · users · rbac · organization · settings · notifications · files · audit · search · workflow · approvals · dashboards · reports · sequences · localization · integrations · ai</i>"]
    L3["Layer 3 — Shared Components<br/><i>errors · utils · base classes · UI kit · types · zod schemas</i>"]
    L4["Layer 4 — Infrastructure<br/><i>mongodb · redis · bullmq · socket.io · storage · mail · http</i>"]

    L2 -->|"may use"| L1
    L2 -->|"may use"| L3
    L1 -->|"may use"| L3
    L1 -->|"may use"| L4
    L3 -.->|"no dependencies upward"| L3
```

**Dependency rule (enforced by lint tooling):**

| From ↓ / To → | Platform Core | Business Module | Shared | Infrastructure |
|---|---|---|---|---|
| **Business Module** | ✅ | ❌ **never** | ✅ | ❌ (only via Platform) |
| **Platform Core** | ✅ (within core) | ❌ | ✅ | ✅ |
| **Shared** | ❌ | ❌ | ✅ | ❌ |
| **Infrastructure** | ❌ | ❌ | ✅ | ✅ |

- Modules talk to each other **only** through Platform events (`eventBus`) or Platform-registered
  contracts — never by importing another module's code.
- Business modules never touch Infrastructure directly; they use Platform services (e.g., the
  File service, not Multer/S3; the Notification service, not Socket.IO).

## 2. Platform Core services (Layer 1)

| Service ID | Name | Responsibility |
|---|---|---|
| `auth` | Authentication | Login, JWT access tokens, rotating refresh tokens, sessions, password policy |
| `users` | Users | User accounts, profiles, credentials lifecycle |
| `rbac` | Roles & Permissions | Permission registry, roles, role→permission grants, user→role assignments, data scopes |
| `organization` | Organization | Companies, branches, departments, sections, job titles |
| `settings` | Settings | Hierarchical settings (system → company → branch → user), typed & validated |
| `notifications` | Notifications | In-app (Socket.IO), email, future SMS/push; templates; per-user preferences |
| `files` | File Management | Upload, metadata, categories, versioning, preview, storage adapters |
| `audit` | Audit & Activity Logs | Audit trail (old/new values), activity feed, system logs |
| `search` | Search Engine | Cross-module indexed search with permission filtering |
| `workflow` | Workflow Engine | Configurable state machines per business entity |
| `approvals` | Approval Engine | Approval chains, delegation, escalation — used by workflows |
| `dashboards` | Dashboard Engine | Widget registry, per-role dashboards, module-contributed widgets |
| `reports` | Reports Engine | Report definitions, parameters, export (PDF/Excel), scheduling |
| `sequences` | Sequence Generator | Atomic, gap-controlled document numbering (`APP-2026-000123`) |
| `localization` | Localization | Locales (ar/en), translations, RTL, date/number formatting |
| `integrations` | Integrations | Outbound webhooks, inbound connectors, API keys for third parties |
| `ai` | AI Services | Future-ready facade: OCR, document intelligence, assistants |

Platform services may depend on each other **downward only** as documented in
[Platform Core](../02-architecture/platform-core.md) (e.g., `workflow` uses `approvals`,
everything uses `audit`).

## 3. Business modules (Layer 2)

| Module ID | Name | Sub-modules |
|---|---|---|
| `hr` | Human Resources | `recruitment`, `employees`, `attendance`, `payroll`, `leaves`, `training`, `performance`, `medical`, `termination` |
| `fleet` | Fleet Management | *(designed later)* |
| `cash-transport` | Cash Transportation | *(designed later)* |
| `atm` | ATM Operations | *(designed later)* |
| `vault` | Vault Management | *(designed later)* |
| `gold` | Gold Vault | `companies`, `representatives`, `floors`, `vaults`, `bars`, `receiving`, `delivery`, `transfers`, `keys`, `dashboard`, `reports`, `portal`, `portal-accounts` |
| `marketing` | Marketing and Contracts (إدارة التسويق والتعاقدات) | `clients`, `lists`, `branch-areas`, `contracts`, `annexes`, `price-tables` — [design](../12-planning/marketing-module-design.md); its first two phases are built. M1: the shared client registry with each client's links to the older lists, the services, areas and document kinds, and the area each bank branch is in. M2: contracts, their annexes and their price tables, approved in two steps, signed, renewed and ended, and the one rule that prices a shipment from them ([ADR-049](../03-decisions/ADR-049-marketing-prices-the-work.md)). Reserved here as `contracts` until HR's own contracts took that name ([ADR-048](../03-decisions/ADR-048-client-registry-in-marketing-with-a-seam.md)) |
| `administration` | Administrative Affairs (الشئون الإدارية) | `catalog`, `warehouses`, `procurement` — [design](../12-planning/administration-module-design.md); Phases 1 to 4 delivered, with their screens: units, item categories, items, warehouses and suppliers; purchase requests; requests for quotation, the suppliers' quotations, the award and the procurement policy; purchase orders — awaiting the owner's acceptance. Phase 5, goods receipts and the stock ledger ([ADR-050](../03-decisions/ADR-050-stock-is-a-movement-ledger-owned-by-warehouses.md)), is built with its screens too, and a branch's warehouses start once their opening balances are posted. Phase 6, what departments ask the warehouses for, what is issued and what comes back, is being built: none of the module's ready-made roles holds it yet |
| `compliance` | Compliance and Risks (الالتزام والمخاطر) | `files` — [design](../12-planning/compliance-files-design.md); one page, «الملفات»: folders shown only to the people named on them, PDF/Word/Excel files of up to 20 MB, and who has seen each file; a folder may open on the table of the negative lists — [design](../12-planning/compliance-negative-lists-design.md) |
| `executive` | Senior management (الإدارة العليا) | `figures`, `decisions`, `appointments`, `follow-ups` — [design](../12-planning/executive-module-design.md); six pages for the general manager and the secretariat. It owns no figure: each module computes its own (`platform/company-figures`) |
| `accounting` | Accounting | *(designed later)* |
| `security` | Security | *(designed later)* |
| `it` | Information Technology | *(designed later)* |

`gold` was reserved here as `gold-vault` while it was still a plan. The delivered id is **`gold`**:
a page id reads `<moduleId>.<slug>` and the platform's `PAGE_ID_PATTERN` allows no hyphen in the
module part, so a hyphenated module could not declare pages at all — and widening that pattern is a
platform contract change, not something a module takes on its way past. It is the one module so far
that arrived as a PORT of an existing production system rather than as a fresh design; what was
carried across, what was dropped, and the three places it was deliberately changed are recorded in
[Gold module port](../12-planning/gold-module-port.md). `vault` above remains a separate, unstarted
module: cash vaults are not the precious-metals vault.

## 4. HR module hierarchy

```mermaid
flowchart TB
    HR["hr — Human Resources"]
    HR --> REC["recruitment ✅ first"]
    HR --> EMP["employees"]
    HR --> ATT["attendance"]
    HR --> PAY["payroll"]
    HR --> LEV["leaves"]
    HR --> TRN["training"]
    HR --> PRF["performance"]
    HR --> MED["medical"]
    HR --> TRM["termination"]

    REC --> A1["applicants"]
    REC --> A2["screening"]
    REC --> A3["interviews"]
    REC --> A4["offers"]
    REC --> A5["hiring"]
    REC --> A6["hiring-documents"]
    REC --> A7["employee-file"]
```

### Recruitment features

| Feature ID | Name | Notes |
|---|---|---|
| `applicants` | Applicants | OCR + manual entry, attachments, timeline, notes, sources, status history |
| `screening` | Initial Screening | Structured screening forms; pass/fail decisions |
| `interviews` | Interviews | Scheduling, panels, structured evaluation forms |
| `offers` | Offers | Offer letters, terms, approval chain, acceptance tracking |
| `hiring` | Hiring | Conversion of accepted applicant into hiring pipeline |
| `hiring-documents` | Hiring Documents | Required-document checklist, collection tracking |
| `employee-file` | Electronic Employee File | Consolidated digital file handed to the `employees` sub-module |

## 5. Identifier discipline

A single canonical ID scheme flows through the entire system:

| Concern | Pattern | Example |
|---|---|---|
| Module folder | `modules/<module-id>/` | `modules/hr/` |
| Feature folder | `modules/<module>/<sub-module>/<feature>/` | `modules/hr/recruitment/applicants/` |
| Permission | `<resource>.<action>` | `applicant.create` |
| API route | `/api/v1/<module>/<feature>` | `/api/v1/hr/applicants` |
| Mongo collection | `<module>_<entity>` (platform: no prefix) | `hr_applicants`, `users` |
| Event name | `<module>.<entity>.<event>` | `hr.applicant.hired` |
| Frontend route | `/<module>/<feature>` | `/hr/applicants` |

This 1:1 traceability is what keeps a 20-developer codebase navigable: given any permission,
URL, collection, or event name, the owning folder is unambiguous.
