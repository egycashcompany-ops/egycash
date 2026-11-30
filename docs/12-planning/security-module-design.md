# Security Administration Module — Architecture & Domain Design

**Status:** **DRAFT v0.1** (2026-11-30) — not frozen. Written from the owner's «المطلوب فى إدارة
الأمن» sheet and the four professional-licence letters he supplied. §9 lists what still blocks a
freeze; §10 the decisions already taken.
**Methodology:** the same as HR, Fleet and IT — design first, owner approval, then delivery in
reviewed slices, each extending one module manifest ([Development Workflow](../09-guides/development-workflow.md) §3).
**Module id:** `security` · **Collections:** `security_*` · **Route prefix:** `/security`

---

## 0. Scope and non-goals

**In scope:**

- **Employee security card** — the security department's read of an employee: code, name, job,
  qualification, national ID, date of birth, address, military-service status, weapon status.
- **Attachments** — the security department's view of the documents an employee hands in
  (military card, qualification, CV, national ID card, birth certificate, conscription
  certificate, criminal-record check «الفيش والتشبيه»).
- **Professional-practice licences** («رخص مزاولة المهنة») — the licence record per employee, and
  the five police papers that produce it, the relatives form among them (§4.1).
- **Weapon licences** («رخص السلاح») — company-held and personal, their dates and renewals.
- **Visitor movement** («دخول / خروج الزائرين») — the gate log for people.
- **Equipment movement** («دخول / خروج المعدات») — the gate log for equipment.
- **Reports** — the seven totals the owner's sheet names (§8).

**Non-goals (this module, this phase):**

- **Employee master data.** Security does not store a name, a national ID, an address or a job.
  Every one of those is HR's, read through the platform directory seam (§2). The «بيانات الموظف
  الرئيسية» sheet is a *screen*, not a collection.
- **Attendance, shifts and guard rostering.** Who is on the gate tonight is Attendance's and
  Operations' question. This module records what passed the gate, not who staffed it.
- **CCTV, access-control hardware, alarm panels.** No device integration.
- **Incident management.** The owner's report list names «المواقف الأمنية» with no page behind it
  (§9 Q2). Until that is settled, no incident entity is designed.
- **Physical key and safe-combination custody.** Those live with the ATM register and its own
  secrecy rules; nothing here reads or stores a combination.
- **Vehicle gate movement.** A company vehicle leaving the yard is Fleet's trip, not an equipment
  movement. The boundary is the register: if it is in `fleet_vehicles`, it never appears here.

---

## 1. Platform study — what exists and is reused

Nothing below is rebuilt. This section exists because the module is unusually thin: most of what
it needs is already a platform service, and the design's job is to *not* duplicate it.

| Need | Already exists | How this module uses it |
|---|---|---|
| Employee identity (name, code, job, address, branch, status) | `platform/directory` — `DirectoryEmployee` | Read-only lookups; no employee row is stored here |
| National ID for a printed document | `platform/directory` — `getDirectoryIdentityFacts` | The one seam that returns an unmasked national ID, built precisely for documents an employee signs; its egress is gated by a sensitive-data grant |
| Document rendering | `platform/pdf` — `renderPdfFromHtml` | The four police letters and any batch cover sheet |
| File storage, categories, versioning, signed URLs | `platform/files` | Licence scans and gate-pass card images |
| Per-entity file authorization | `platform/files/file-authorizers` (ADR-023) | One authorizer per security entity type |
| Audit trail | `platform/audit` | Every mutation; licence issue/renew and every gate movement |
| Permissions, pages, navigation | `@ecms/contracts` `declarePermissions` + `PageDef` | §7 |
| Scheduled sweeps | `platform/scheduler` | Licence-expiry sweep, mirroring IT's `expirySweep` |
| Settings | `platform/settings` | Expiry warning windows, gate-log retention |

**The closest existing analogue is IT's custody receipt** (`it_custody_receipts`, FR-18): an
Arabic formal document, generated from employee facts, stored once in Files, with its own
authorizer. The licence letters are built the same way.

---

## 2. Reading HR without importing HR

Security is a Layer 2 module and may not import another Layer 2 module
([Module Hierarchy](../01-business/module-hierarchy.md) §1, enforced by `eslint-plugin-boundaries`).
Two reads are needed and each has a seam.

### 2.1 Employee facts — the existing seam, unchanged

`platform/directory` already answers everything the security card prints except two fields:

| Screen column | Source |
|---|---|
| كود الموظف | `DirectoryEmployee.code` |
| إسم الموظف | `DirectoryEmployee.fullNameAr` |
| الوظيفة | `DirectoryEmployee.jobTitleId` → organization catalogue |
| العنوان | `DirectoryEmployee.address` |
| الرقم القومى | `getDirectoryIdentityFacts().nationalId` |
| المؤهل العلمى | **not on the seam today** — see below |
| تاريخ الميلاد | **not on the seam today** — see below |
| الموقف التجنيدى | **not on the seam today** — HR stores it as `personal.military.status` |
| موقف السلاح | **this module's**, from §3.2 — so it is absent from SEC-1's DTO and arrives with SEC-3. A column that always says «—» teaches the reader to ignore it |

**Done in SEC-1.** `DirectoryIdentityFacts` carries `birthDate`, `educationLevel` and
`militaryStatus` beside the national ID it already held. That interface is the designated place
for facts a formal document prints and a list DTO must not carry. The three fields are optional,
like `DirectoryEmployee.jobTitleId`, so a source written before them reads as "HR did not answer"
rather than failing to compile — additive, read-only, no ADR.

**A batched twin came with them.** The register prints four identity facts on every row of a
paged list, and the seam had only a one-person lookup; resolving them a row at a time is an N+1
the first time somebody pages. `registerIdentityFactsLookup` now takes an optional batch
alongside the single lookup — the shape `registerLeaveLookup` already had — and
`getDirectoryIdentityFactsBatch` falls back to the single lookup concurrently when a deployment
registered none.

### 2.2 Hiring documents — a new seam

The owner's decision (§10 D2) is that the attachments screen shows **the same documents HR already
collects** («مستندات التعيين»), not a second copy. Those live in `hr_hiring_documents`, which
Security may not import.

**Proposed:** a new platform seam, `platform/directory/employee-documents`, following the exact
inversion `directory` and `auth/identity-seams` already use — HR registers closures at boot;
Security consumes them; neither imports the other.

```
registerEmployeeDocumentsProvider({
  list:   (employeeId)                   => Promise<EmployeeDocumentItem[]>,
  upload: (employeeId, typeKey, file)    => Promise<EmployeeDocumentItem>,
})
```

Fail-closed, like every other lookup on that seam: unregistered means an empty list and a refused
upload, never an invented success.

**Authorization is layered, not shared.** The Security route is gated by Security's own grant
(`security.employeeDocument.view` / `.upload`); HR's service still enforces its own invariants
(required types, completion immutability, versioning). A Security grant opens a *screen*, never
HR's rules.

---

## 3. Entities

Four collections. There is deliberately no `security_employees`.

### 3.1 `security_professional_licenses` — professional-practice licence

One row per employee per licence cycle.

| Field | Type | Notes |
|---|---|---|
| `employeeId` | ObjectId | The only employee fact stored; everything else is read |
| `employeeCode` | string | Denormalized for sorting and for the printed letter |
| `extractionStatus` | enum | «موقف إستخراج الرخصة» — see §9 Q3 for the values |
| `kind` | `'secured' \| 'temporary'` | «مؤمنة» / «مؤقتة» |
| `issuedAt` | Date \| null | تاريخ الإصدار |
| `renewedAt` | Date \| null | تاريخ التجديد |
| `expiresAt` | Date \| null | تاريخ الإنتهاء |
| `policeStation` | string | The station the packet was filed at |
| `documents` | subdoc[] | The generated letters, by `fileId` (§4) |
| `notes` | string \| null | |

Indexes: `{ employeeId: 1 }`, `{ expiresAt: 1 }` (the sweep), `{ kind: 1, extractionStatus: 1 }`
(the reports).

### 3.2 `security_weapon_licenses` — weapon licence

The owner's sheet splits this by ownership, and the two halves carry **different** fields.

| Field | Type | Applies to |
|---|---|---|
| `employeeId` | ObjectId | both |
| `employeeCode` | string | both |
| `ownership` | `'company' \| 'personal'` | «عهدة الشركة» / «شخصى» |
| `kind` | `'secured' \| 'temporary'` \| null | company only — مؤمنة / مؤقتة |
| `issuedAt` / `renewedAt` / `expiresAt` | Date \| null | company only |
| `militaryExemption` | boolean | personal only — «إعفاء ق م» |
| `renewed` | boolean | personal only — «تم التجديد» |
| `weaponRef` | string \| null | serial or company asset reference |

Modelled as one collection with an `ownership` discriminator rather than two, because every
report, every expiry sweep and the employee's security card ask about *the employee's weapon
licence* without caring which kind it is.

**This collection becomes the single source of truth.** HR's `employee.officer.weaponLicense`
(type + expiry) is superseded — see §10 D1 and the ADR it requires.

### 3.3 `security_visitor_visits` — visitor movement

| Field | Notes |
|---|---|
| `serial` | «م» — a per-branch, per-year sequence from the platform sequence service |
| `visitorName` | Free text; a visitor is not an employee and gets no record of their own |
| `visitDate` | |
| `enteredAt` / `exitedAt` | Times; `exitedAt` null means still inside |
| `reason` | «سبب الزيارة» |
| `departmentId` | «الإدارة المختصة» — the organization catalogue |
| `cardHeld` | boolean + optional `fileId` — «رفع البطاقة» (see §9 Q4) |
| `guardEmployeeId` | «فرد الأمن» — the guard on the gate, by directory id |
| `branchId` | Scope |

Index `{ branchId: 1, visitDate: -1 }` and a partial index on `{ exitedAt: null }` — "who is
inside right now" is the question a guard asks most.

### 3.4 `security_equipment_movements` — equipment movement

| Field | Notes |
|---|---|
| `serial` | As above |
| `equipmentName` | Free text — this is not the IT asset register (§0 non-goals) |
| `movementDate` | |
| `direction` | `'in' \| 'out'` — and see §9 Q5 on «تحت الإصلاح» |
| `movedAt` | «سعت الدخول/الخروج» |
| `reason` | «سبب الدخول/الخروج» |
| `departmentId` | «الإدارة المختصة» |
| `authorizedBy` | «الآمر بالخروج/الدخول» — employee id |
| `responsibleEmployeeId` | «الشخص المسئول» |
| `cardHeld` | boolean + optional `fileId` |
| `guardEmployeeId` | «فرد الأمن» |
| `branchId` | Scope |

---

## 4. The professional-licence packet

The owner supplied four Word files. They are one workflow, not four features: the same employee
facts print on all of them.

| # | Document | From → To | Rows |
|---|---|---|---|
| 1 | Company request | EGYCASH → police station chief | Many (the sheet allows nine) |
| 2 | Company request | EGYCASH → police station chief | One, with two company signature blocks |
| 3 | Station referral | Police station → National Security sector director | One |
| 4 | Criminal-record check | Police station → Giza investigations / criminal registry | One |
| 5 | **Relatives form** «نموذج أقارب طالب الترخيص بمزاولة المهنة» | Applicant → police station | One per applicant, many rows |

**Documents 1–4 print exactly four facts per person:** `م`, الاسم, الرقم القومى, العنوان,
الوظيفة/المهنة. All four come from §2.1. Nothing new is collected to produce them.

### 4.1 Document 5 — the relatives form (what «وثيقة التعارف» turned out to be)

The owner's fifth file, received 2026-11-30, resolves §9 Q1: «وثيقة التعارف» is not a page of its
own. It is the **fifth paper of this packet**, and it is the only one that collects data the system
does not already hold.

**Owner's instruction:** «أنا عايزه يملا بيانات الوثيقة إلكترونياً بس تظهرلى بالشكل دا» — the data
is captured in a structured form, and the output is rendered in his layout, exactly as his Word
file prints it. That is the same treatment `hiring-papers.ts` gives his fourteen hiring papers.

What it collects, per licence applicant:

| Block | Fields |
|---|---|
| The applicant | Four-part name · date and place of birth · current job · place of residence · current residence · marital status · national ID |
| Father · mother · paternal grandfather · maternal grandfather · wife | Four-part name · date and place of birth · occupation · residence |
| Children | Four-part name · date and place of birth · occupation · residence |
| Brothers · paternal uncles · maternal uncles | Four-part name · **national ID** · current job · residence |
| Sisters · maternal aunts · paternal aunts | Her name · husband's name · **both national IDs** · husband's job · residence |
| Declaration | Signed by the applicant, who undertakes to report any change |

The form's own note — «يراعي عدم اغفال اي من الاقارب … وكذا كتابة المتوفيين إن وجد» — means the
model must allow a relative marked as deceased, and must not require a national ID for every row.

**This is the most data-protection-sensitive thing in the module, and it is not close.** Every
other collection here holds facts about employees. This one holds the **national IDs of people who
do not work here and never will** — an employee's brothers, uncles, and their sisters' husbands.
Consequences the design takes on:

1. It is its own collection (`security_licence_relatives`), never fields on the employee.
2. It is read behind a grant of its own, not `securityEmployee.view`: a clerk who may see a guard's
   file has no reason to see that guard's aunt's husband's national ID.
3. Masking is the default here too, and unmasking is the same `viewSensitive`-class decision.
4. Retention is a real question for it, not a formality — see §9 Q7, which this widens.
5. Nothing in it is ever an audit-log `change` value in the clear.

**Design consequences:**

1. **One template kind, four templates.** Rendered through `platform/pdf` exactly as
   `contract-pdf.ts` does; each generated document is stored once in Files under a
   `security-licence-documents` category and referenced from the licence row.
2. **Batch and single are the same template with a different row set.** Document 1 is document 2
   with more rows; they are not two code paths.
3. **The letterheads and signature blocks are the owner's, verbatim.** They are reproduced as he
   prints them, the way `hiring-papers.ts` treats his fourteen hiring papers — including the
   named signatories, which are data on a template and not prose of ours.
4. **Documents 3 and 4 are the police station's letters, prepared by us.** That is how the packet
   works today. It is worth recording explicitly so nobody later "fixes" them as a mistake.
5. **A batch is a first-class thing.** Nine employees on one letter means a
   `security_licence_batches` row (or a `batchId` on the licence) so the generated PDF is
   reachable from every employee it names. Deferred to slice 2 unless the owner wants it first.

---

## 5. Workflows

### 5.1 Right after appointment

The owner's phrase is «بعد تعيين الموظف على طول». HR already emits an employee-created event; this
module subscribes and opens the security file: an empty professional-licence row in
`extractionStatus: 'notStarted'`, and nothing else. No weapon licence is assumed — most employees
have none.

### 5.2 Licence lifecycle

```
notStarted → documentsGenerated → filedWithStation → underCriminalCheck → issued → renewed*
                                                                       ↘ rejected
```

Exact state names are §9 Q3 — the owner's sheet has one column («موقف إستخراج الرخصة») and no
vocabulary behind it.

### 5.3 Expiry

A scheduled sweep, the same shape as IT's `expirySweep`: licences inside the warning window raise
a notification and appear on the module dashboard. Nothing auto-renews.

### 5.4 Gate movement

Entry and exit are **one row, written twice** — the entry creates it, the exit closes it. A
visitor with no `exitedAt` at end of day is what the "still inside" report is for. The guard is
recorded on both halves because night-shift handover means they are not always the same person.

---

## 6. Events

| Event | Tier | Consumers |
|---|---|---|
| `security.professionalLicense.issued` | reliable | Notifications, dashboard |
| `security.professionalLicense.expiring` | reliable | Notifications |
| `security.weaponLicense.issued` / `.expiring` | reliable | Notifications |
| `security.visitor.entered` / `.exited` | best-effort | Dashboard counters |
| `security.equipment.moved` | best-effort | Dashboard counters |

---

## 7. Permissions and pages

Pages (`security.*`):

| Page | Route |
|---|---|
| `security.employees` | `/security/employees` |
| `security.attachments` | `/security/attachments` |
| `security.professional-licenses` | `/security/professional-licenses` |
| `security.weapon-licenses` | `/security/weapon-licenses` |
| `security.visitors` | `/security/visitors` |
| `security.equipment` | `/security/equipment` |
| `security.dashboard` | `/security/dashboard` |

Permissions, by resource:

| Resource | Actions |
|---|---|
| `securityEmployee` | `view`, `viewSensitive` (unmasked national ID), `export` |
| `employeeDocument` | `view`, `upload` |
| `professionalLicense` | `view`, `create`, `edit`, `delete`, `print`, `export` |
| `weaponLicense` | `view`, `create`, `edit`, `delete`, `export` |
| `visitorVisit` | `view`, `create`, `edit`, `export` |
| `equipmentMovement` | `view`, `create`, `edit`, `export` |
| `securityReport` | `view`, `export`, `print` |

**`securityEmployee.viewSensitive` is the national-ID gate.** Masked by default everywhere, as
[Security Architecture](../06-security/security-architecture.md) §3 requires; the licence letters
are the one surface that prints it unmasked, and printing one is audited individually.

Data scopes: everything is branch-scoped by default. The gate logs are meaningless company-wide.

---

## 8. Reports

The owner's seven, and where each comes from:

| Report | Query |
|---|---|
| إجمالى عدد رخص السلاح (عهدة الشركة) | `security_weapon_licenses` where `ownership: 'company'` |
| إجمالى عدد رخص السلاح الشخصى | `ownership: 'personal'` |
| إجمالى عدد رخص مزاولة المهنة المؤقتة | `security_professional_licenses` where `kind: 'temporary'` |
| إجمالى عدد رخص مزاولة المهنة المؤمنة | `kind: 'secured'` |
| إجمالى عدد المواقف الأمنية | **no source — §9 Q2** |
| إجمالى عدد الزائرين | `security_visitor_visits` over a period |
| إجمالى موقف المعدات (دخول – خروج – تحت الإصلاح) | `security_equipment_movements` — **the third state has no column, §9 Q5** |

---

## 9. What blocks a freeze

| # | Question |
|---|---|
| ~~Q1~~ | ~~«وثيقة التعارف»~~ — **answered 2026-11-30.** It is the relatives form, the fifth paper of the professional-licence packet, not a page of its own. See §4.1. |
| Q2 | **«المواقف الأمنية»** — a report total with no screen and no entity behind it. Is it an incident log (a new entity), or a count of guard posts (an Operations/Attendance question)? |
| Q3 | **«موقف إستخراج الرخصة»** — the owner's sheet has the column, not its vocabulary. §5.2 proposes six states; they need his words. |
| Q4 | **«رفع البطاقة»** — does the guard *hold* the visitor's ID (a flag), or *scan* it (a file upload)? The column is modelled as both until he says. |
| Q5 | **«تحت الإصلاح»** — equipment under repair appears in the report but is not a column on the movement sheet. Is it a third `direction`, or a state the equipment carries between an out and an in? |
| Q6 | **«مؤمنة» vs «مؤقتة»** — assumed to mean a confirmed/permanent licence against a provisional one. Confirm before the enum is written into contracts. |
| Q7 | **Retention**, now two questions. How long is a gate log kept (visitor names are personal data, and it is the collection that grows without bound)? And — the heavier one — how long may the relatives form's data be kept, given it holds the national IDs of people who are not employees (§4.1)? A licence is renewed every few years; the form is filed once. |

---

## 10. Decisions taken

| # | Decision | Date | Consequence |
|---|---|---|---|
| D1 | **The Security module owns weapon-licence data in full.** | 2026-11-30 (owner) | HR's `employee.officer.weaponLicense` is superseded. Needs an **ADR** and a migration note for existing rows — removing a field other code reads is exactly what [Development Workflow](../09-guides/development-workflow.md) §6 calls a breaking platform-contract change. |
| D2 | **The attachments screen reads HR's existing hiring documents; no second store.** | 2026-11-30 (owner) | Requires the new seam in §2.2. A document is uploaded once and seen by both departments. |
| D3 | **No employee master data is stored in this module.** | 2026-11-30 (design) | Everything on the security card is read through `platform/directory`. |

---

## 11. Delivery slices

Each slice is a reviewed PR extending one manifest, in the order HR, Fleet and IT were delivered.

| Slice | Content | Depends on |
|---|---|---|
| **SEC-1** ✅ | Module skeleton, manifest, permissions, page, the `/security/employees` register read through the directory seam (§2.1 extension + its batched twin). API only — the module owns no collection yet, and `collections: []` in the manifest says so | — |
| **SEC-1b** ✅ | The «بيانات الموظف الرئيسية» screen over SEC-1's endpoint, its route, its navigation row and its bilingual strings | SEC-1 |
| **SEC-2** | Professional licences: the entity, the lifecycle, the five papers and the Files category | SEC-1, Q3, Q6 |
| **SEC-2b** | The relatives form (§4.1): its own collection, its own grant, its structured entry and its rendered output | SEC-2, Q7 |
| **SEC-3** | Weapon licences, the ADR and the HR migration | SEC-1, D1's ADR |
| **SEC-4** | The attachments screen and the `employee-documents` seam | SEC-1, D2 |
| **SEC-5** | Visitor and equipment gate logs | SEC-1, Q4, Q5, Q7 |
| **SEC-6** | Dashboard and the seven reports | SEC-2…SEC-5, Q2 |

SEC-1 can start now. SEC-2 onwards each wait on a question in §9.
