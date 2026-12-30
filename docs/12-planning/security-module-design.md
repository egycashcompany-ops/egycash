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
- ~~**Incident management.**~~ **Settled and built.** This read «the owner's report list names
  «المواقف الأمنية» with no page behind it (§9 Q2); until that is settled, no incident entity is
  designed» — and §9 Q2 settled it on 2026-11-30: a security INCIDENT, not a guard post. SEC-5b
  built `security_incidents` (§3.5) with its own screen. What remains a non-goal is INCIDENT
  WORKFLOW: no assignment, no escalation, no SLA. A log with three states and a resolution is what
  the report needed, and what the department asked for.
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

#### The register's filters (2026-12-08, owner)

«الفلتر على كل اللي يخص الموظف» — so every placement and identity column the register prints is a
filter, each taking SEVERAL answers:

| Filter | Shape |
|---|---|
| الفرع، الإدارة، الوظيفة، المؤهل العلمى، الموقف التجنيدى | lists of ticks, ORed within each and ANDed between them |
| الحالة | **unchanged** — three choices, one of which («الجميع») already means every state, so ticks would offer the same question twice |
| تاريخ التعيين | a **range** — «من / إلى», two day boxes (added 2026-12-08, same owner session) |
| تاريخ الميلاد، العنوان | **not filters** (the owner, explicitly) |

Four decisions inside that, each of which changes what the screen does:

- **A search box in every list, whatever its length.** The component holds its own back until
  seven options; the owner asked for all of them, so the threshold is set to one. Five military
  states are still five words to read when you already know which one you want.
- **A list offers only what the register HOLDS** — «على حسب بياناته اللي موجودة في الجدول» — under
  the reader's own scope, through a new `getDirectoryEmployeeFacets` seam that HR answers with one
  `$facet` over its own collection. A filter carrying a qualification nobody has is a filter whose
  every other pick empties the table, and the reader learns to distrust it rather than to read it.
  The lists are derived from everybody in scope, NOT from the rows the current filters leave:
  options that shrank under a filter would take away the pick somebody is reading.
- **A department is the COMPANY's, not one branch's copy of it.** «الصراف الآلى» is a separate
  record in each of the seven branches, so the list folds by group key (the same key HR's register
  folds by, from the contracts' `orgUnitGroupKeys`), the URL remembers the NAME, and one tick sends
  every copy behind it. A remembered key that no longer resolves sends a sentinel id, so the answer
  is «nobody» rather than «everybody» — the second reads as the screen having ignored the reader.
- **«الإدارة» sits immediately before «الوظيفة»** in the table (the owner), because the two read
  together. The department was already on the DTO and simply not shown.
- **The hire date is a RANGE, and the only one on the bar.** «تاريخ التعيين من / إلى» — the days
  between the bounds are not values anybody ticks, so it is two day boxes rather than a list. Each
  box caps the other (`max`/`min`), so the picker refuses a backwards span before one is sent, and
  either box works alone. The column sits **last in the table** (the owner: «ف اخر الجدول خالص مع
  المحافظه علي المسافات»); the table keeps `DataTable`'s per-column floor, so a twelfth column
  widens and scrolls rather than squeezing the eleven beside it.

  Two properties are load-bearing and both are pinned by tests. **The bounds are inclusive at both
  ends**, which is not free: `hiredAt` is not reliably midnight — a hire recorded without an
  explicit day carries the moment it was recorded — so the clause runs `$gte from` to
  `$lt to + 1 day`. An `$lte` on the end day would silently drop everybody hired after midnight on
  it, which is the row a reader goes looking for. **And the column prints the day the range
  compares against** (`ymdOf`, not `cairoYmd`): a column disagreeing with the filter beside it
  would look broken to the one person able to check it by eye.

And one thing that is deliberately NOT a filter: **the national ID is not searchable.** It is
masked for every reader without `securityEmployee.viewSensitive`, and a search that matched it
would hand back the digits a prefix at a time — the mask reduced to decoration by a filter. Pinned
by a test, because it is a property somebody could «improve» away in one line.

### 2.2 Hiring documents — a new seam

The owner's decision (§10 D2) is that the attachments screen shows **the same documents HR already
collects** («مستندات التعيين»), not a second copy. Those live in `hr_hiring_documents`, which
Security may not import.

**Delivered (SEC-4)** as `platform/directory/employee-documents`, following the exact inversion
`directory` and `auth/identity-seams` already use — HR registers closures at boot; Security
consumes them; neither imports the other. Two things came out differently from this sketch, and
both are worth reading before the next seam is written.

```
registerEmployeeDocumentsProvider({
  list:   (employeeId)                       => Promise<EmployeeDocumentSet>,
  upload: ({ ctx, employeeId, typeKey, … })  => Promise<EmployeeDocumentSet>,
})
```

**It hands over the SET, not the uploaded items.** A list of what was filed can only answer «ما
الموجود»; the question a clerk chasing a packet has is «ما الناقص», which needs a row for every
type the employee's job collects whether or not anything is on it. So the set carries one item per
applicable type with `file: null` for the outstanding ones, plus `setId` (null when HR has never
opened a set — true of everybody registered directly rather than through recruitment) and
`completed` (which decides whether a write is possible at all). The write answers with the set too,
so the screen never holds a stale `completed`.

**It is this platform's FIRST write-through seam.** Every registration that existed before it is a
read, a question (`registerFileEntityAuthorizer`), a job handler, or a route-prefix declaration.
Three properties are what make it sound rather than novel, and a second write seam should keep all
three: the closure is handed the CALLER'S `AuthContext`, exactly as a file authorizer is; every
invariant stays inside it, on the owning module's side; and the owning module's refusals cross
with their statuses intact — a 409 for a slot already filled, a 422 for a set HR has closed, a 400
for an unknown type key. A seam that flattened those into a 500 would be the failure worth fearing,
so it does not catch them. `tests/integration/security-employee-documents.spec.ts` runs both
modules in one process and pins each one.

**Filing is narrower than HR's own screen, on purpose.** A consumer may put a paper into an EMPTY
slot and nothing else: there is no `replace` and no `delete` on the seam or in the grant. The
papers are HR's, HR versions and removes them, and no owner decision authorises a second
department overwriting them — «صوّر الناقص» is what the screen is for. If that changes it needs a
permission of its own, not a wider closure.

Fail-closed, like every other lookup on that seam, but `null` rather than an empty set: «no papers
on file» and «we cannot ask» are different answers, and only one of them is safe to draw on this
screen. The consumer turns `null` into a 503 and the screen says so, rather than showing an empty
table that reads as «he owes none». `employee-documents.spec.ts` pins that half, which the
integration spec cannot reach.

**What SEC-4 deliberately did NOT do.** `hr:hiringDocuments` is not claimed by an ADR-023 file
authorizer, so the PDFs themselves keep the rule they have always had: private visibility, reached
by a holder of `file.download`. Claiming the type would tighten that — and should be considered —
but it is HR's entity type, it would change who can read files already filed, and every HR phase so
far avoided exactly that by minting new types instead. It is a follow-up for HR to take, not
something to fold into a Security slice.

**Authorization is layered, not shared.** The Security route is gated by Security's own grant
(`security.employeeDocument.view` / `.upload`); HR's service still enforces its own invariants
(required types, completion immutability, versioning). A Security grant opens a *screen*, never
HR's rules.

### 2.3 Operations' crew flags — a seam READ, not a second store

`operations_crew_requirements` carries ten manual booleans per crew member, and three of them are
this module's records spelled as ticks:

| Operations flag | Label | What owns the fact |
|---|---|---|
| `hasWeapon` | سلاح | `security_weapon_licenses` (§3.2) |
| `hasLicense` | مزاولة المهنة | `security_professional_licenses` (§3.1) |
| `hasTemporaryLicense` | مزاولة مؤقتة | the same collection, `kind: 'temporary'` |

They come from the legacy system's `selah` / `mozawla` / `mozawla_mo`, which the Operations import
deliberately did not bring across — so there are **14 rows in the collection, 3 with a licence flag,
2 with a weapon and 0 with a temporary one**, against 254 real weapon licences on the employee
records. The duplication is in the model and not yet in the data, which is why it is cheap to
resolve now and expensive after somebody fills those 14 rows into 2,600.

**Decision (owner, 2026-11-30, §9 Q10): the three flags become a READ.** Operations keeps showing
them and filtering by them; it stops storing them, and reads them from this module through the
platform directory seam — the same inversion ADR-042 established for HR's contract variable. A
guard whose licence expired yesterday loses the tick on the crew board by himself, and nobody has to
remember.

Two things make this safe to do rather than merely tidy. The flags **gate nothing** — the crew
board's own code says so: they narrow what is shown, and an unfiltered member is still assignable —
so switching them to a read changes no authorization. And `hasWeapon` can be served the day SEC-3
deploys, because that seam already exists; the two licence flags follow SEC-2.

---

## 3. Entities

Four collections. There is deliberately no `security_employees`.

### 3.1 `security_professional_licenses` — professional-practice licence

**Built in SEC-2.** What follows is what shipped, with two names corrected against the table below.

One row per employee per licence cycle. A cycle opens when somebody is appointed (§5.1), runs the
five steps, and ENDS when the licence is issued or refused — the next extraction is a new row, and
that is what keeps a refused attempt readable beside the one that replaced it. The service refuses
a second cycle while one is still running, because two live cycles would give «فين رخصة فلان؟» two
answers.

Two names differ from the table below, and both were deliberate:

- **`status`, not `extractionStatus`.** The platform's `BaseRepository.countByStatus` — what the
  register's stage counts and SEC-6's reports are built on — reads a field called `status`. A
  second name for the same idea would have meant hand-written aggregations for this one collection.
- **`policeStation` is nullable.** The table has it as a plain string, but a cycle opens before
  anybody has been to a station: it is filled in when the packet is filed.

`documents` LINKS SEC-2a's letters rather than copying them, and the letters file themselves — the
letter service attaches each one to the live cycle of everybody it names, after its PDF is stored,
so the packet assembles itself as a clerk produces it.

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

**Built in SEC-3.** What follows is what shipped, not a proposal.

The owner's sheet splits this by ownership, and the two halves carry **different** fields.

| Field | Type | Applies to |
|---|---|---|
| `employeeId` | ObjectId | both |
| `employeeCode` | string | both |
| `ownership` | `'company' \| 'personal'` | «عهدة الشركة» / «شخصى» |
| `kind` | `'secured' \| 'temporary'` \| null | company only — مؤمنة / مؤقتة, and **two stages of one licence**: «مؤقتة» first, «مؤمنة» when the full one comes through, so the value MOVES on a row (owner, 2026-11-30) |
| `expiresAt` | Date \| null | **both** — see below |
| `issuedAt` | Date \| null | **both** — see below |
| `renewedAt` | Date \| null | company only |
| `militaryExemption` | boolean | personal only — «إعفاء ق م» |
| `renewed` | boolean | personal only — «تم التجديد» |
| `weaponRef` | string \| null | serial or company asset reference |
| `notes` | string \| null | both |
| `branchId` | ObjectId \| null | both — denormalized, what scopes the read |

Modelled as one collection with an `ownership` discriminator rather than two, because every
report, every expiry sweep and the employee's security card ask about *the employee's weapon
licence* without caring which kind it is.

**The expiry belongs to both halves, and the live data is why.** The owner's sheet prints the
expiry column under «عهدة الشركة» alone, so the first draft made it company-only. Then the employee
records were counted: of **192 personal licences, 123 carry a recorded expiry date** — 83 of them
already past. A personal weapon licence is a government licence that expires and is renewed like any
other; the sheet's silence is about who *chases* the renewal (the employee, not the company), not
about whether the date exists. Owner confirmed 2026-11-30. Keeping it company-only would have
dropped 123 real dates in the ADR-042 backfill and left the expiry sweep blind to three quarters of
the register.

**The issue date belongs to both halves too, and the owner's own sheets are why.** The same
reasoning, learnt a second time and from the paper rather than the database. «تاريخ الاصدار» is
printed under «عهدة الشركة» alone, so it was company-only — until the four «بيان كشف السلاح» sheets
were counted for the import: of their **251 rows, 52 carry «إعفاء ق . م»** (or «إعفاء شرطة») in the
expiry column, and **33 of those 52 also carry an issue date**. An exemption is a personal-half fact
and the issue date was a company-half one, so those 33 rows could not be stored as written — one of
the two had to be dropped. Asked which, the owner refused the question: «انا عاوزها زي مهي كدا دي
مش اخطاء» (2026-12-28). He is right, and the sheet is not wrong: a weapon licence is *issued* on a
day as surely as it *expires* on one, and the column's place on his sheet says who **filed** for it,
not whether the date exists. `kind` and `renewedAt` stay company-only, because nothing refuses
them — not one of those 52 rows carries «مؤمنة»/«مؤقتة», and the sheets have no renewal column at
all. The rule earns its keep where the data does not argue with it.

Three things the implementation settled that the table cannot show:

- **A field of the wrong half is refused, not ignored** (400). A personal licence carrying
  «مؤمنة/مؤقتة», or a company one carrying «إعفاء ق م», is a mistake somebody should see; storing it
  would put a half-truth on a register. Correcting a row's `ownership` **clears** the half that no
  longer applies — but never the expiry or the issue date, which both halves carry.
- **`employeeCode` and `branchId` are denormalized** from the directory at write time and refreshed
  on every write. The code is what the register prints and sorts; the branch is what scopes the
  read. Neither can be joined, because the employee lives in HR's collection and this module may not
  reach it (ADR-003) — the same bargain IT's custody register takes. A holder who changes branch is
  corrected the next time their licence is touched.
- **A new licence is refused for somebody who has left** (422) — the department extracts a licence
  for a guard who works here. An existing one is still editable, and the backfill copies a leaver's
  licence, because a licence somebody held is a fact the register records.

Search matches the **employee code** and the weapon reference, this collection's own fields — not
the holder's name, which lives in HR. Matching the name here would mean either paging the directory
first (and silently keeping the first page of «محمد») or storing a copy that goes stale. The register
prints the name on every row all the same, resolved for the whole page in one directory read.

**This collection is the single source of truth.** HR's `employee.officer.weaponLicense`
(type + expiry) is superseded — see §10 D1 and
[ADR-042](../03-decisions/ADR-042-weapon-licences-leave-the-employee-record.md), which also holds
the expand → migrate → contract plan (SEC-3 / SEC-3b / SEC-3c) and names the drift window between
them. HR's contract template variable `employee.weaponLicenseExpiry` now reads this collection
through the `registerWeaponLicenceLookup` seam on `platform/directory`, so a printed contract shows
the authoritative expiry and HR never imports Security. Which licence the seam answers with, when
somebody holds more than one, is decided in one place — `liveWeaponLicence`: the latest expiry,
falling back to an undated row so `ownership` is still answerable.

### 3.3 `security_visitor_visits` — visitor movement

| Field | Notes |
|---|---|
| `serial` | «م» — a per-branch, per-year sequence from the platform sequence service |
| `visitorName` | Free text; a visitor is not an employee and gets no record of their own |
| `visitDate` | |
| `enteredAt` / `exitedAt` | Times; `exitedAt` null means still inside |
| `reason` | «سبب الزيارة» |
| `departmentId` | «الإدارة المختصة» — the organization catalogue |
| `cardHeld` | boolean — «رفع البطاقة». **A tick, and nothing more** (owner, 2026-11-30, §9 Q4): the guard takes the visitor's card and gives it back on the way out, so the system records that it is held and the report lists who has not collected theirs. **No scan is stored.** Storing images of non-employees' national ID cards would be the largest personal-data exposure in the product, for an operational need a checkbox already meets |
| `guardEmployeeId` | «فرد الأمن» — the guard on the gate, by directory id |
| `branchId` | Scope |

Index `{ branchId: 1, visitDate: -1 }` and a partial index on `{ exitedAt: null }` — "who is
inside right now" is the question a guard asks most.

**Retention: one year** (owner, 2026-11-30, §9 Q7). This is the only collection in the module that
grows without bound, and every row carries a visitor's name. A year covers an incident
investigation and lets «إجمالى عدد الزائرين» compare this year against last; beyond that the rows
are names of people who came once. Enforced by a scheduled sweep, not by a line in this document.

### 3.4 `security_equipment_movements` — equipment movement

| Field | Notes |
|---|---|
| `serial` | As above |
| `equipmentName` | Free text — this is not the IT asset register (§0 non-goals) |
| `movementDate` | |
| `direction` | `'in' \| 'out'` — exactly two, see below |
| `movedAt` | «سعت الدخول/الخروج» |
| `reason` | «سبب الدخول/الخروج». On an exit it is a **chosen** value, not free text: `repair \| transfer \| permanent`, because one of them is what the report counts |
| `departmentId` | «الإدارة المختصة» |
| `authorizedBy` | «الآمر بالخروج/الدخول» — employee id |
| `responsibleEmployeeId` | «الشخص المسئول» |
| `cardHeld` | boolean, as §3.3 |
| `guardEmployeeId` | «فرد الأمن» |
| `branchId` | Scope |

**«تحت الإصلاح» is not a third `direction`, and not a flag on the equipment** (owner, 2026-11-30,
§9 Q5). It is **the set of equipment currently out whose exit reason was `repair`** — a query over
the two directions this sheet already has, exactly as §5.4 writes one row and closes it on the way
back. The report therefore cannot go stale: there is no state for anybody to forget to update, and
no way for a machine to be "under repair" while the gate log says it never left.

**Two things SEC-5 added that this table did not name.** `returnedAt` — the field §5.4's «closes it
on the way back» implies and the list above left out, so the row can be closed rather than answered
by a second row; it is the other half of «تحت الإصلاح» (`returnedAt: null` AND
`exitReason: 'repair'`, on a partial index over exactly those rows). And **the equipment log is
deliberately NOT swept**, where the visitor log is: sweeping it would make a machine that left
fourteen months ago vanish from the one report the log feeds — the log would be saying it never
left — and its rows are the company's record of its own property rather than a stranger's name. The
asymmetry is written where somebody would look for it, in `gate-log.retention.ts` and in the
workforce-reset census.

### 3.5 `security_incidents` — «المواقف الأمنية»

**A new entity** (owner, 2026-11-30, resolving §9 Q2): «موقف أمنى» is a security *incident*, not a
guard post. The seventh report counts them over a period, which is the shape of a log rather than of
a standing figure — the other six all count things that accumulate or expire.

| Field | Notes |
|---|---|
| `serial` | As §3.3 |
| `occurredAt` | When it happened, not when it was filed |
| `kind` | `theft \| assault \| trespass \| falseAlarm \| other` — the owner's vocabulary is still to confirm, and `other` carries a note so nothing is lost while it is |
| `description` | What happened |
| `branchId` | Where, and the scope |
| `reportedByEmployeeId` | Who filed it, by directory id |
| `status` | `open \| underReview \| closed` |
| `resolution` | How it ended; null while open |

Deliberately NOT a gate-log row with a third direction, and not an attachment on a visit: an
incident may involve nobody who passed the gate at all.

**What SEC-5b added that this table did not name.** A `serial`, numbered per branch per year like
the gate logs' «م», so an incident has a handle somebody can read back over the phone. A
**transition map** rather than three free-standing values: `open → underReview → closed`, with a
reopen that lands on `underReview` and never on `open`, because somebody HAS looked and losing that
is losing the only thing the middle state exists to say. A **resolution required on closing**,
refused as a 400 with the field named rather than left as a rule in prose. A **minimum description
on `other`**, because the escape hatch this section deliberately kept is only worth keeping if the
row says what happened — a bare «other» is «something happened», which is the one thing an incident
log must not contain. And the **period filter reads `occurredAt`, not `createdAt`**: the report
counts incidents, so one typed up the next morning belongs to the night it happened, and the
window's upper bound is the start of the day AFTER the closing day, so the evening of a closing day
is inside it.

Its events are **reliable**, unlike the gate logs' best-effort three (§6): an incident is the one
thing in this module somebody has to be TOLD about, so the publish is not swallowed — a theft filed
at three in the morning that nobody hears about is the failure this log exists to prevent.

### 3.6 `security_weapons` — «عهدة السلاح» (SEC-7)

**A new entity** (owner, 2026-12-13, with «كشف بالقادة المخصص لهم السلاح»: 38 weapons, two models,
38 distinct serials, dated 29/12/2021).

NOT §3.2. The weapon-licence register answers «is this MAN licensed to carry one?»; this answers
«where is this WEAPON?». The owner keeps the two as separate documents and they key on different
things — the licence sheet on a person, this one on «رقم السلاح». A register that merged them would
have to invent an answer for a weapon in the safe that nobody holds, and for a licensed guard who
has been handed nothing.

| Field | Notes |
|---|---|
| `serial` | «رقم السلاح». The identity: unique among the live rows, and **not editable** |
| `model` | «البيان», free text («مسدس حلوان 9 مم طرز 910»). Suggested from what the register holds, never a closed list — the next purchase is a third model |
| `branchId` | Where the weapon is kept. This is what scopes the read: a weapon is an asset with a place |
| `notes` | |
| `handovers[]` | `{employeeId, employeeCode, at, returnedAt, note, returnNote}` — the custody history |

Four decisions, each of which changes what the register can be trusted to say:

- **The current holder is DERIVED, never stored.** There is no `holderId`: `state` and `holder` are
  read off the one entry with `returnedAt: null`. A denormalized holder is a second place for the
  same truth, and the one that stops agreeing with the history the first time a handover is
  corrected. The same reasoning §3.1 applies to «منتهية» and ADR-025 applies to sweeps.
- **Custody is a HISTORY, so a return closes an entry and never removes one.** A weapon moves
  between people over years and «who has it» is only the latest answer; the register's value is
  that the earlier ones survive. Embedded rather than a collection of its own because a weapon
  changes hands a handful of times in its life.
- **The day comes from the REQUEST, not the clock.** The first real input is a sheet dated
  29/12/2021 entered in 2026. A stamped «today» would turn every historical handover into this
  morning's, and the register would tell a reader a weapon has been out for a day when it has been
  out for five years. The column prints that date — «مُسلَّم من», not «الحالي» — so the reader
  judges for themselves how old the answer is.
- **The unique index on `serial` is PARTIAL over the live rows.** The serial is not editable (a
  changed serial is a different weapon, and the handovers and audit entries hanging off the row
  would silently follow the new number), so withdrawing a weapon has to free its number — that is
  the only way a mistyped one can ever be corrected.

Refused rather than guessed, each with a sentence the clerk can act on: handing over a weapon
somebody already has (one object, two hands), handing one to a leaver, returning one nobody holds,
a return earlier than its handover (one of the two dates is wrong and only a human knows which),
and withdrawing a weapon that is out with a man (it would lose the only record of who has it).

`weapon.handover` is **its own permission key**, declared as a special action because
`PERMISSION_ACTIONS` is a closed vocabulary. Correcting a typo in «البيان» and putting a pistol in
a man's hand are different acts with different consequences, and a company that wants a clerk to
keep the register tidy without letting them move weapons has no way to say so if both sit behind
`edit`.

**Not linked to §3.2 yet.** `security_weapon_licenses.weaponRef` is a free string that this
collection's `serial` is the natural join for; wiring them is its own change and the owner has
sequenced the licence work after this.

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
4. **Retention, answered** (owner, 2026-11-30, §9 Q7): the form is kept while the licence it was
   filed for is live, deleted as soon as a renewal's newer form replaces it, and in any case within
   **six months** of the employee leaving. The purpose it was collected for is one specific licence,
   so when that ends the justification ends — which is also what the Personal Data Protection Law
   151/2020 requires. Enforced by a sweep, like the gate log's year.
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
5. **A batch is a first-class thing.** Nine employees on one letter means the generated PDF has
   to be reachable from every employee it names. **Built in SEC-2a without a batch entity: the
   LETTER ROW is the batch.** `security_licence_letters` keeps `employeeIds` flat and indexed, so
   «every letter about this man» is one query and a nine-name sheet answers for all nine. SEC-2's
   licence rows point at these ids rather than re-rendering anything.

**What SEC-2b delivered, and the three things this section did not anticipate.**

1. **The applicant's seven cells are READ, not collected.** The table above lists them among «what
   it collects», and HR holds every one: his four-part name and both addresses, his national ID,
   his date and place of birth, his marital status, his job. So the form reads them at print time
   and the collection stores only the relatives. Re-typing them would be a second copy that drifts
   — the mistake D2 refused for the documents — and here the drift would surface as a police form
   carrying a national ID that disagrees with the employee record. It cost three more optional
   facts on `DirectoryIdentityFacts` (`placeOfBirth`, `maritalStatus`, `currentAddress`), which is
   the pattern that shape already describes for «facts a formal document prints».
2. **«تاريخ وجهة الميلاد» is ONE field.** His form gives the date and the place one cell, and for a
   relative — especially a dead one — «مواليد ١٩٥٨ القليوبية» is often the whole of what a family
   knows. A split date would make a clerk type a precision the paper does not ask for, and a
   `YYYY-MM-DD` there would be a guess formatted to look like a fact.
3. **A masked national ID is READ-ONLY on the screen.** Point 3 says masked by default; what it
   does not say is that a mask in an editable box is a save waiting to write «290*******4567» over
   a real number. The box is disabled for a reader without the key, the save drops every ID field
   for them, and the print button is absent — otherwise the paper is the way round the mask.

Retention is a declared scheduled task (`security.relativesRetention`, daily) over
`relatives.retention.ts`, and the other two halves of point 4 need no clock: a refile OVERWRITES
through the collection's partial unique index, so a superseded form never exists to delete. The
workforce reset purges the collection outright — of everything that census classifies, this is the
row where purging is the only defensible answer.

**What SEC-2a settled that this section did not say.**

- **The letter is a SNAPSHOT.** The four facts are frozen onto the row when it is generated, and
  nothing re-reads the directory to redraw an old letter. A letter asks a police station about a
  man at an address; if he moves next month, the paper they hold still says what it said. The
  stored render is kept for the same reason, and it is the export path wherever no PDF driver is
  configured — the posture `contract-pdf.ts` already takes.
- **Generating one needs the national-ID grant.** A letter prints fourteen unmasked digits per
  row, so `/security/licence-letters` demands `securityEmployee.viewSensitive` on top of its own
  `generate`, chained as `/operations/crew-board/attendance` chains HR's `attendance.view`.
  Otherwise producing a letter would be the way to read a column the register itself masks.
- **The signatories' NAMES are not in the repository.** His documents 2, 3 and 4 carry six typed
  names — two company officers and three from the station. The ranks and roles are the letter's
  structure and are reproduced; the names print as a line to sign, which is what every one of his
  fourteen hiring papers does.
- **A missing fact does not refuse the letter.** It prints as a dotted line, as his blank papers
  do, and the response names every gap (`incomplete`) so the clerk fixes it before the station
  does. A refusal would leave them with nothing and no list of what to fix.

---

## 5. Workflows

### 5.1 Right after appointment

The owner's phrase is «بعد تعيين الموظف على طول». HR already emits an employee-created event; this
module subscribes and opens the security file: an empty professional-licence row in
`extractionStatus: 'notStarted'`, and nothing else. No weapon licence is assumed — most employees
have none.

### 5.2 Licence lifecycle

```
notStarted → documentsGenerated → filedWithStation → underCriminalCheck → issued
                                                                       ↘ rejected
```

**Five stored states and `rejected`** (owner, 2026-11-30, §9 Q3): لم يبدأ ← المستندات جاهزة ←
مقدَّمة للقسم ← تحت الفحص الجنائى ← صادرة، ومرفوضة. Each is a real step with somebody holding it, so
«فين رخصة فلان؟» gets an answer that names where it is stuck.

**«منتهية» and «مُجدَّدة» are NOT states.** An expired licence is derived from `expiresAt` — a stored
"expired" is wrong the moment the clock passes midnight and nobody updates it. And a renewed licence
is still `issued`, with a later expiry: «مُجدَّدة» would mean "issued, and not for the first time",
which is history and belongs in the renewal trail, not in a status column.

**What SEC-2 added to this diagram.** The arrows above are what a licence does; the register also
has to survive what a clerk does.

- **One step back from each stage is a CORRECTION**, and it is allowed. A clerk who ticked «مقدَّمة
  للقسم» by mistake must be able to take it back, or the register collects one row per slip. One
  step and no further: jumping back three would be rewriting history.
- **A refusal and a correction must say WHY.** Both are what somebody asks about later, and
  «مرفوضة» with no reason is a dead end on a register whose purpose is saying where a licence is
  stuck. The server demands it (400), and the dialog shows the box before anything is pressed.
- **A refusal comes only from the two stages the STATION holds.** It is the station that refuses,
  so a licence cannot be refused before it was filed.
- **`issued` and `rejected` do not walk forward again.** They end the cycle; the next extraction is
  a new row.
- The map is one object, `PROFESSIONAL_LICENCE_TRANSITIONS`, read by the server to refuse an
  illegal move (422) and by the screen to offer only the legal ones — so a screen can never offer a
  step the server would refuse.

### 5.3 Expiry ✅

A scheduled sweep, the same shape as IT's `expirySweep`: licences inside the warning window raise
a notification and appear on the module dashboard. Nothing auto-renews.

Delivered with SEC-6, and three details were settled in the building:

- **Two facts per register, not one.** A licence entering its window and a licence that has run out
  are different things to be told — a guard standing a post on a lapsed weapon licence is what this
  module exists to prevent — so the sweep publishes `.expiring` and `.expired` separately rather
  than making every subscriber work out which it was handed from a date.
- **The window is a setting, at organization scope**: `security.weaponLicence.warnDays` and
  `security.practisingLicence.warnDays`, sixty days each by default, because a police-station
  extraction is a packet, a criminal-record check and a wait. Branch scope was refused: two
  branches with different windows would produce two renewal queues that disagree about the same
  licence. **A window of 0 switches off the EARLY warning only** — «انتهت» always fires.
- **Idempotency is a mark whose key embeds the day being announced**
  (`security_sweep_marks`, the IT and Fleet shape). A renewal is a new date, so it re-arms the
  announcement by itself and nobody has to remember to clear a flag. The sweep writes nothing else:
  it changes no business state and files no audit row, because nothing was decided and nobody
  decided it.

One rule is shared with the dashboard rather than written twice: `warnWindowEnd` is the single
definition of «inside the window», so the figure on the screen and the licences the sweep announces
cannot disagree — which, counted in instants on one side and Cairo days on the other, they would
have, by up to a day, with nothing to say which was right.

### 5.4 Gate movement

Entry and exit are **one row, written twice** — the entry creates it, the exit closes it. A
visitor with no `exitedAt` at end of day is what the "still inside" report is for. The guard is
recorded on both halves because night-shift handover means they are not always the same person.

---

## 6. Events

| Event | Tier | Consumers |
|---|---|---|
| `security.professionalLicense.issued` | reliable | Notifications, dashboard |
| `security.professionalLicence.expiring` / `.expired` ✅ | reliable | Notifications — the renewal queue (§5.3) |
| `security.weaponLicense.expiring` / `.expired` ✅ | reliable | Notifications — the same, for «رخص السلاح» |
| `security.weaponLicense.issued` | reliable | Notifications |
| `security.visitor.entered` / `.exited` ✅ | best-effort | Dashboard counters |
| `security.equipment.moved` ✅ | best-effort | Dashboard counters |
| `security.incident.filed` / `.closed` ✅ | **reliable** | Notifications, dashboard — somebody has to be told (§3.5) |

The two expiry pairs carry ONE payload: the licence, its holder's code and branch, the expiry as a
Cairo day, and `daysLeft` — negative once it has lapsed, so a subscriber can separate the two facts
with a filter rather than by parsing a date. The holder travels with the event for the reason IT's
licence events carry the product name: a subscriber rendering «رخصة فلان بتنتهى» would otherwise
need this module's read permissions to name the person.

The spelling of each name follows its own register — `weaponLicense` as its collection and
permission are spelled, `professionalLicence` as its own are. Two spellings of one word is not a
thing to be proud of; renaming either would break a grant or a published event name, and a
catalogue that disagrees with the code is worse than a catalogue that is inconsistent with itself.

---

## 7. Permissions and pages

Pages (`security.*`) — ✅ marks what is declared in the manifest today, 🖥 what has a screen. A page is declared when its
API exists, because that is when the company has keys to grant; it reaches **navigation** only when
its screen ships (the owner's rule, `seed-navigation.ts`), so `security.weapon-licenses` is grantable
now and appears in the menu with SEC-3w.

| Page | Route |
|---|---|
| `security.employees` ✅🖥 | `/security/employees` |
| `security.attachments` ✅🖥 | `/security/attachments` |
| `security.professional-licences` ✅🖥 | `/security/professional-licences` |
| `security.licence-relatives` ✅🖥 | `/security/licence-relatives` |
| `security.licence-letters` ✅🖥 | `/security/licence-letters` |
| `security.weapon-licenses` ✅🖥 | `/security/weapon-licenses` |
| `security.visitors` ✅🖥 | `/security/visitors` |
| `security.equipment` ✅🖥 | `/security/equipment` |
| `security.incidents` ✅🖥 | `/security/incidents` |
| `security.dashboard` ✅🖥 | `/security/dashboard` — first in the module's order, and where `/security` lands |

Permissions, by resource — ✅ declared today:

| Resource | Actions |
|---|---|
| `securityEmployee` ✅ | `view`, `viewSensitive` (unmasked national ID), `export` |
| `employeeDocument` ✅ | `view`, `upload` — and deliberately no `replace` or `delete`: §2.2 |
| `professionalLicence` ✅ | `view`, `create`, `edit`, `export`. No `delete` (a cycle that was filed at a station is a thing that happened) and no `print` — printing is `securityLicenceLetter.generate` |
| `securityLicenceLetter` ✅ | `view`, `generate` |
| `licenceRelatives` ✅ | `view`, `edit`, `viewSensitive`. A grant of its OWN, never the employee register's — §4.1 point 2. No `delete`: a form is replaced by the next filing and swept six months after the employee leaves |
| `weaponLicense` ✅ | `view`, `create`, `edit`, `delete`, `export` |
| `visitorVisit` ✅ | `view`, `create`, `edit`, `export` |
| `equipmentMovement` ✅ | `view`, `create`, `edit`, `export` |
| `securityIncident` ✅ | `view`, `create`, `edit`, `export`. `create` apart from `edit` on purpose: a guard files, a supervisor closes |
| `securityReport` ✅ | `view`, `export`. **No `print`**: printing the seven is the browser printing the screen the `view` key already opened, so a third key would gate nothing — and this module's real printing surface, the licence letters, is `securityLicenceLetter.generate`, which gates a REQUEST MADE IN THE COMPANY'S NAME rather than a sheet of totals. A grant of its own all the same, never the registers' `view`: a report is a number without the rows behind it, and a company must be able to let somebody read «كم رخصة» without opening the licence register |

**`securityEmployee.viewSensitive` is the national-ID gate.** Masked by default everywhere, as
[Security Architecture](../06-security/security-architecture.md) §3 requires; the licence letters
are the one surface that prints it unmasked, and printing one is audited individually.

Data scopes: everything is branch-scoped by default. The gate logs are meaningless company-wide.

---

## 8. Reports ✅

The owner's seven, and where each comes from. **All seven have a source** as of 2026-11-30 —
§9's answers closed the last two. Delivered with SEC-6, as one endpoint
(`GET /security/reports`) and one screen.

| Report | Query |
|---|---|
| إجمالى عدد رخص السلاح (عهدة الشركة) | `security_weapon_licenses` where `ownership: 'company'` |
| إجمالى عدد رخص السلاح الشخصى | `ownership: 'personal'` |
| إجمالى عدد رخص مزاولة المهنة المؤقتة | `security_professional_licenses` where `kind: 'temporary'` |
| إجمالى عدد رخص مزاولة المهنة المؤمنة | `kind: 'secured'` |
| إجمالى عدد المواقف الأمنية | `security_incidents` (§3.5) over a period |
| إجمالى عدد الزائرين | `security_visitor_visits` over a period |
| إجمالى موقف المعدات (دخول – خروج – تحت الإصلاح) | `security_equipment_movements`; «تحت الإصلاح» is `direction: 'out'` + `exitReason: 'repair'` + `returnedAt: null` (§3.4) |

**Nothing is stored and nothing is aggregated nightly.** Every figure is counted at read time from
the register that owns it, so the dashboard cannot disagree with the screen behind it — which is
the mistake a nightly totals table would make, silently, and which nobody reading either number
could detect. The cost is ten counts per load, each answered off an index.

**Four of them take no date and three do, and they are kept apart on the DTO and on the screen.**
«كم رخصة سلاح عندنا» is true today; «كم زائر» is meaningless without a period. One grid under one
date picker would make the licence totals move as a reader scrolled through months, which is the
quickest way to make somebody stop believing a dashboard.

Two rules inside the figures are worth stating, because both change a number:

- **A live practising licence is `issued` AND not lapsed.** A packet still at a police station holds
  no licence, and a licence whose date has passed holds none either, so counting rows by `kind`
  alone would report both as live — the figure the department would then act on.
- **An issued licence with no `kind` recorded counts as «مؤمنة».** The station issued something, and
  «he holds nothing» is the false answer; it is the same reading the crew board takes (§2.3). A
  figure that silently dropped the bucket would under-count the department's own licences.

The dashboard adds four figures that are not reports — the two renewal queues (§5.3), «من بالداخل
الآن» and «مواقف لم تُغلق» — and leads with them, because they are the only things on the screen
that are somebody's job today. Every tile links to the register it was counted from, carrying the
same period and branch: a number nobody can open is a number nobody can check.

The branch filter **narrows and cannot widen**. One scope selector is built from
`securityReport.view` and handed to all ten counts, and the chosen branch is ANDed with it — so a
reader who asks for a branch their key does not reach gets an empty figure rather than somebody
else's, and a figure a reader may not see is absent rather than zero.

---

## 9. What blocked a freeze — all answered

**Every question in this section was answered by the owner on 2026-11-30.** They are kept, with
their answers, because each one is now a rule somewhere in the code, and a reader who finds that
rule surprising should be able to see it was a decision and whose.

| # | Question | Answer |
|---|---|---|
| ~~Q1~~ | «وثيقة التعارف» | The relatives form, the fifth paper of the professional-licence packet, not a page of its own (§4.1) |
| ~~Q2~~ | «المواقف الأمنية» — a report total with no screen and no entity | A **security incident log** — a new entity, `security_incidents` (§3.5). The count is over a period, which is the shape of a log; a count of guard posts would be a standing figure, not a report |
| ~~Q3~~ | «موقف إستخراج الرخصة» — the column with no vocabulary | **Five stored states and `rejected`** (§5.2). «منتهية» and «مُجدَّدة» are derived, never stored |
| ~~Q4~~ | «رفع البطاقة» — held or scanned? | **Held: a tick, and no scan is stored** (§3.3) |
| ~~Q5~~ | «تحت الإصلاح» — a third movement or a state? | **Neither: an exit reason the report counts** (§3.4) |
| ~~Q6~~ | «مؤمنة» vs «مؤقتة» | **Two stages of one licence** — «مؤقتة» first, «مؤمنة» when the full one comes through, so `kind` moves on a row rather than splitting it in two (§3.2). The owner's legacy system carried `mozawla` and `mozawla_mo` as two flags on one person, which is the shape of a progression |
| ~~Q7~~ | Retention — the relatives form, and the gate log | Relatives form: kept while its licence is live, deleted when a newer form replaces it, and within **six months** of the employee leaving (§4.1). Gate log: **one year** (§3.3) |
| ~~Q8~~ | «motorcycle» on the employee record | **A data-entry slip** — one row in 254 (one employee, no expiry, no rank, no profession licence). Not copied by the backfill; SEC-3c removes the value with the field |
| ~~Q9~~ | Does a **personal** weapon licence carry an expiry? | **Yes, both halves do** (§3.2). Raised by the live data, not by the sheet: 123 of 192 personal licences hold one |
| ~~Q10~~ | Operations' three manual flags duplicate this module's records | **They read the Security register through the platform seam** (§2.3) rather than being maintained by hand |

Q9 and Q10 were not on the owner's sheet and were not in the first draft of this design. Both came
out of reading the live data and the existing code while building SEC-3, and both would have shipped
as defects: Q9 as 123 lost dates, Q10 as the same fact recorded in two places.

---

## 10. Decisions taken

| # | Decision | Date | Consequence |
|---|---|---|---|
| D1 | **The Security module owns weapon-licence data in full.** | 2026-11-30 (owner) | HR's `employee.officer.weaponLicense` is superseded. Needs an **ADR** and a migration note for existing rows — removing a field other code reads is exactly what [Development Workflow](../09-guides/development-workflow.md) §6 calls a breaking platform-contract change. |
| D2 | **The attachments screen reads HR's existing hiring documents; no second store.** | 2026-11-30 (owner) | Requires the new seam in §2.2. A document is uploaded once and seen by both departments. |
| D3 | **No employee master data is stored in this module.** | 2026-11-30 (design) | Everything on the security card is read through `platform/directory`. |
| D4 | **A weapon licence's expiry belongs to both halves, company and personal.** | 2026-11-30 (owner) | Corrects the owner's sheet, on the evidence of his own data: 123 of 192 personal licences carry an expiry. Without it the ADR-042 backfill drops those dates and the expiry sweep covers a quarter of the register (§3.2). |
| D5 | **Operations' `hasWeapon` / `hasLicense` / `hasTemporaryLicense` become reads of this module, not stored flags.** | 2026-11-30 (owner) | §2.3. Needs a seam entry per fact; `hasWeapon` can land as soon as SEC-3 deploys, the licences with SEC-2. |
| D6 | **No scan of a visitor's ID card is ever stored.** | 2026-11-30 (owner) | «رفع البطاقة» is a boolean (§3.3). The gate log therefore holds names and times, and no images of non-employees' documents. |
| D7 | **Retention is enforced by a sweep, not documented as a policy.** | 2026-11-30 (owner) | One year for the gate log, and the relatives form dies with the licence it was filed for (§3.3, §4.1). A retention rule nobody runs is a sentence in a document. |
| D8 | **Every date in this module is written `31/01/2027` — Latin, day first, for every reader.** | 2026-12-28 (owner) | «اي تواريخ مكتوبه هتبقا مكتوبه بال english», and asked where, «فال security فكل الجداول اللي موجوده و اي تاريخ موجود». The module's 15 date call sites leave `shared/lib/format` for `lib/security-date.ts`. The shared helper writes an `ar-EG` date, which carries a right-to-left mark (U+200F) before each separator; inside the `dir="ltr"` span every register wraps a date in, the browser re-orders that to «312027/01/», and without the span to «2027/01/31». `en-GB` carries no such mark, so the date reads the same in either. The reader's «الأرقام» choice no longer reaches a security date — the rest of the app is unaffected. |

---

## 11. Delivery slices

Each slice is a reviewed PR extending one manifest, in the order HR, Fleet and IT were delivered.

| Slice | Content | Depends on |
|---|---|---|
| **SEC-1** ✅ | Module skeleton, manifest, permissions, page, the `/security/employees` register read through the directory seam (§2.1 extension + its batched twin). API only — the module owns no collection yet, and `collections: []` in the manifest says so | — |
| **SEC-1b** ✅ | The «بيانات الموظف الرئيسية» screen over SEC-1's endpoint, its route, its navigation row and its bilingual strings | SEC-1 |
| **SEC-2a** ✅ | The packet's four letters (§4 documents 1–4): the owner's layouts verbatim, the `security-licence-documents` Files category, batch and single as one template, `security_licence_letters` keeping each letter as the SNAPSHOT it was printed from, and the «أوراق الترخيص» screen. It waited on nothing, as this row said — those letters print four facts SEC-1 already answers, and no licence state | SEC-1 |
| **SEC-2** ✅ | Professional licences: `security_professional_licenses`, one row per cycle, the five steps with their transition map, the «فتح ملف» on appointment (§5.1), the Files wiring to SEC-2a's output, and the «رخص مزاولة المهنة» screen | SEC-2a, Q3, Q6 |
| **SEC-2b** ✅ | The relatives form (§4.1): its own collection, its own grant, its structured entry, his layout rendered verbatim, and the retention sweep that enforces its six months | SEC-2, Q7 |
| **SEC-3** ✅ | Weapon licences: `security_weapon_licenses`, the register's API, [ADR-042](../03-decisions/ADR-042-weapon-licences-leave-the-employee-record.md), the `registerWeaponLicenceLookup` seam, HR's contract variable switched to it, and the re-runnable backfill. API only — the screen is SEC-3w | SEC-1, D1's ADR |
| **SEC-3w** ✅ | The «رخص السلاح» screen over SEC-3's endpoints: the register with the renewal queue as its default sort, the file/correct dialog that shows only the half that applies, the withdraw confirmation, the route, the navigation row and its bilingual strings | SEC-3 |
| **SEC-3b** ✅ | ADR-042 *migrate*: HR's officer card stops accepting the field, `workforce-import` writes the new collection, the backfill is re-run | SEC-3 |
| **SEC-3c** | ADR-042 *contract*: `officer.weaponLicense` is removed from the model, the DTO and the import vocabulary | SEC-3b |
| **SEC-4** ✅ | The attachments screen and the `employee-documents` seam (§2.2) — HR's hiring documents, read and filed through the platform's first write-through seam; no second store | SEC-1, D2 |
| **SEC-4b** ✅ | Operations' three crew flags switch from stored booleans to seam reads (§2.3, D5). The weapon half came with SEC-3's register, the two practising-licence flags with SEC-2's — the seam hands over the CYCLE and Operations derives the booleans | SEC-3 (weapon), SEC-2 (licences) |
| **SEC-4c** | Operations' three frozen columns are dropped — `hasWeapon`, `hasLicense`, `hasTemporaryLicense`; the consumer side's contract step, released with SEC-3c | SEC-4b |
| **SEC-5** ✅ | Visitor and equipment gate logs, with «رفع البطاقة» as a tick, «تحت الإصلاح» as a query over the open movements, and the one-year retention sweep on the visitor log | SEC-1 |
| **SEC-5b** ✅ | `security_incidents` (§3.5) — «المواقف الأمنية», the seventh report's source, with the three states, the period count over `occurredAt`, and `other` carrying its description until the vocabulary is confirmed | SEC-1 |
| **SEC-6** ✅ | The dashboard and the seven reports (§8): one endpoint for ten counts, the two licence warning windows as settings, the expiry sweep with its mark collection (§5.3), and «لوحة المتابعة والتقارير» leading the module's navigation | SEC-2…SEC-5b |
| **SEC-7** | The import of the ministry's own sheets into both registers — «استيراد الكشوف» on «رخص السلاح» and on «رخص مزاولة المهنة», reading the Word files the department already keeps, matching each row to a person by name and branch, and writing nothing until the rows it could not settle have been answered by one. Its own permission on each register, and its own design: [security-licence-import-design](security-licence-import-design.md) | SEC-2, SEC-3 |

Every slice except **SEC-3c**, **SEC-4c** and **SEC-7** is delivered. **Nothing waits on a question
any more** — §9 is closed.

What the two remaining slices wait on is not review and not each other: it is
**[ADR-042](../03-decisions/ADR-042-weapon-licences-leave-the-employee-record.md)'s backfill, which
has not been run on production.** Counted against the live database on 2026-12-01: 254 employee
records still carry `officer.weaponLicense`, and `security_weapon_licenses` holds **nothing**.
SEC-3c removes the field the backfill READS, so shipping it would strand those 254 licences and
remove the recovery path with them. SEC-4c is released with SEC-3c by the ADR, so it waits on the
same thing. Until the backfill runs, «سلاح» on the crew board reads false for everybody (SEC-4b is
live and reads the empty register), and the dashboard's weapon figures count an empty one.

The order, the owner's decision queue and the ADR-042 release sequence are in
[security-module-delivery-plan](security-module-delivery-plan.md) rather than here: this table says
what a slice contains, that one says when it happens and what it is waiting for.
